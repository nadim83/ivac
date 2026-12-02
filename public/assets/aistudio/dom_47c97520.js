// dom.js — IVAC Visa Kit DOM/UI driver (MAIN world, loads AFTER page.js).
//
// WHY THIS FILE EXISTS
// The whole booking journey is a React SPA guarded by Cloudflare Turnstile. Calling
// the REST API directly works (page.js does it) but every protected call needs a
// single-use Turnstile token, and the site mints those inside its own widgets. So
// the primary strategy is: *drive the real UI*. Click the site's own buttons and let
// the site make its own authenticated calls. page.js's fetch/XHR interceptor then
// reads the outcome off the wire.
//
// Every selector below is traced to a block of captured markup in `all about .txt`.
// The comment above each one quotes the marker text used to find it, so when the
// site changes you can re-capture that block and update one line.
//
// STAGE MACHINE, NOT A SCRIPT
// A linear "click A then B then C" script breaks the moment the SPA renders slowly
// or throws up an interstitial. Instead `detectStage()` reads the DOM, decides where
// we are, and the loop runs the one step for that stage. That makes the flow
// idempotent and restartable from anywhere in the journey.

(function () {
    const BUS = window.__IVK__;
    if (!BUS) { console.error('[IVAC Visa Kit] dom.js: bus missing — page.js did not load first'); return; }
    if (window.__ivkDomLoaded) return;
    window.__ivkDomLoaded = true;

    const { emit, log, sleep, waitFor, API, SETTINGS, POLITE, gate, nap } = BUS;

    // ==================================================================
    //  SELECTOR MAP  — every entry cites its source in `all about .txt`
    // ==================================================================
    const SEL = {
        // "this is the form of sign in page" → <input name="phone">, <input name="password">
        phone:        'input[name="phone"]',
        password:     'input[name="password"]',
        signInBtn:    'sign in now',

        // "this is the otp" → <input id="otp-0"> … <input id="otp-5">
        otpFirst:     '#otp-0',
        otpBox:       (i) => '#otp-' + i,
        verifyOtpBtn: 'verify otp',
        resendOtpBtn: 'resend otp',

        // "this is the notice button after veryfing otp" → aria-label="Close notice"
        closeNotice:  'button[aria-label="Close notice"]',
        // "this is the anoher notice after the previous" → aria-label="Close popup"
        closePopup:   'button[aria-label="Close popup"]',

        // "this is take your appoint buttion" → <a href="/appointment/notice"><button>
        appointmentCta: 'a[href="/appointment/notice"]',
        appointmentCtaText: 'take your appointment',

        // "this is the next step button after clicking the previous page"
        nextStepBtn:  'next step',
        // v18.2: after "Next Step" the site opens a modal —
        //   "Confirm to continue" / "Please confirm to proceed to uploading your web files." / [Confirm →]
        continueModalTitle: 'confirm to continue',
        continueModalText:  'proceed to uploading your web files',
        continueConfirmRe:  /^confirm[\s\W]*$/,      // the button reads just "Confirm" (+ arrow icon)

        // "this is the next inspect file where I need to upload a file"
        fileInput:    'input[type="file"][accept*="pdf"]',
        applicantsRe: /total number of applicants:\s*(\d+)/i,
        confirmInfoBtn: 'confirm all information is correct',

        // "this is the save button for next page" → modal
        confirmModalTitle: 'please confirm your details',
        saveContinueBtn:   'save & continue',

        // "now select the toption" / "this is the option for ivac center"
        missionTrigger: 'select a mission',
        centerTrigger:  'select your ivac center',
        confirmMissionBtn: 'confirm mission',

        // "this is the next page after saving file for select slot booking page"
        calendarGrid:  'div.grid.grid-cols-7.gap-y-1',
        prevMonth:     'button[aria-label="Previous month"]',
        nextMonth:     'button[aria-label="Next month"]',
        slotOptGrid:   'div.grid.grid-cols-1',
        continueBookingBtn: 'continue booking',

        // Tailwind state classes on the day buttons (same source block):
        //   available  → "border border-[#004638] text-[#004638] hover:bg-[#E3FFF1]"
        //   selected   → "bg-[#FF671F] text-white"
        //   unavailable→ disabled + "text-[#B0B0B0] cursor-not-allowed"
        clsSelected:   /bg-\[#FF671F\](?![0-9A-Fa-f])/,
        clsAvailable:  /border-\[#004638\]/,
        clsUnavailable: /cursor-not-allowed/
    };

    const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
                    'july', 'august', 'september', 'october', 'november', 'december'];

    // Human labels for the popup's progress rail.
    const STAGE_MSG = {
        signin:      'Filling the sign-in form…',
        otp:         'Waiting for the SMS OTP…',
        notice:      'Dismissing the notice popup…',
        appointment: 'Opening “Take Your Appointment”…',
        nextstep:    'Clicking “Next Step”…',
        proceed:     'Pressing Confirm on “Confirm to continue”…',
        upload:      'Uploading the webfile PDF…',
        confirm:     'Confirming details…',
        mission:     'Choosing mission & IVAC center…',
        slot:        'Round-robin over available dates…',
        payment:     'Payment gateway reached 🎉',
        unknown:     'Waiting for the page…'
    };
    const STAGE_ORDER = ['signin', 'otp', 'notice', 'appointment', 'nextstep', 'proceed',
                         'upload', 'confirm', 'mission', 'slot', 'payment'];

    // ---- driver state ------------------------------------------------
    const DOM = {
        flow: null,       // active controller
        files: [],        // [{name, mime, b64, primary}] queued from the popup, in order
        dismisser: null,  // MutationObserver auto-closing interstitials
        uploaded: 0,      // how many PDFs the site has accepted this run
        sent: {},         // name → true once the site accepted that file
        fails: {},        // name → attempt count, so a bad PDF can't loop forever
        noBox: 0,         // consecutive passes where the site offered no upload box
        upStatus: {},     // name → 'uploading' while in flight
        unverified: {},   // name → true when the server said OK but the counter didn't move
        inferred: {},     // name → true when "done" was only guessed from the applicant count
        uploadPaused: false,
        mismatch: 0
    };

    // ==================================================================
    //  CHECKPOINT  (v15)
    //  Progress is streamed to background.js, which keeps it in extension
    //  storage (never in the page — the site can read the MAIN world). After a
    //  reload, a crash or a watchdog recovery the run is restarted with
    //  cfg.resume = this snapshot, so it carries on from the current stage:
    //  uploaded files are not re-sent, attempt/cycle counters continue and the
    //  round-robin picks up at the date AFTER the last one tried.
    // ==================================================================
    function checkpoint(ctl, extra) {
        if (!ctl) return;
        const snap = Object.assign({
            mode: 'dom',
            stage: BUS.S.stage || null,
            stageIndex: STAGE_ORDER.indexOf(BUS.S.stage),
            stageSince: BUS.S.stageSince || null,
            otpDone: !!ctl.otpDone,
            signinPending: !!ctl.signinPending,     // v17: a sign-in was submitted and login is not complete yet
            sent: Object.keys(DOM.sent),
            attempt: ctl.attempt || 0,
            cycle: ctl.cycle || 0,
            lastDate: ctl.lastDate || null,
            at: Date.now()
        }, extra || {});
        emit('checkpoint', snap);
    }

    // v17: inside steps retry by themselves, so the same alert is raised at most once
    // per `ms` (default 90 s) instead of on every pass.
    const ALERT_AT = {};
    function alertOnce(code, detail, ms) {
        const key = code + '|' + ((detail && detail.files) || '');
        if (Date.now() - (ALERT_AT[key] || 0) < (ms || 90000)) return;
        ALERT_AT[key] = Date.now();
        emit('alert', Object.assign({ code }, detail || {}));
    }

    // ==================================================================
    //  LOW-LEVEL DOM HELPERS
    // ==================================================================
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const lower = (s) => norm(s).toLowerCase();

    function visible(el) {
        if (!el) return false;
        if (el.disabled) return true;            // disabled but present still "exists"
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
        const st = getComputedStyle(el);
        return st.visibility !== 'hidden' && st.display !== 'none';
    }

    // Find a <button> (or button-ish node) whose text contains `text`.
    // Text matching beats class matching here: the site's Tailwind classes churn
    // between deploys but the button labels are user-facing and stable.
    function byText(text, root) {
        const want = lower(text);
        const list = (root || document).querySelectorAll('button, [role="button"], a[href]');
        let best = null;
        for (const b of list) {
            const s = lower(b.textContent);
            if (!s || !s.includes(want)) continue;
            if (!visible(b)) continue;
            // prefer the tightest match (avoids grabbing a wrapper)
            if (!best || s.length < lower(best.textContent).length) best = b;
        }
        return best;
    }

    function hasText(text) {
        const want = lower(text);
        const list = document.querySelectorAll('h1, h2, h3, p, span, label, div');
        for (const el of list) {
            if (el.children.length > 3) continue;      // leaf-ish nodes only
            if (lower(el.textContent).includes(want)) return el;
        }
        return null;
    }

    // React tracks input values on the element's internal instance. Assigning
    // `el.value` directly is invisible to it — you must go through the prototype's
    // native setter, THEN dispatch input/change so React's onChange fires.
    function setNativeValue(el, value) {
        const proto = Object.getPrototypeOf(el);
        const desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(el, value);
        else el.value = value;
    }

    async function typeInto(el, value) {
        if (!el) return false;
        el.focus();
        setNativeValue(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(30);
        setNativeValue(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(30);
        return true;
    }

    // A bare .click() is enough for most React handlers, but some listen on
    // pointer/mouse events, so send the whole gesture.
    function realClick(el) {
        if (!el) return false;
        try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
        const o = { bubbles: true, cancelable: true, view: window, composed: true };
        try { el.dispatchEvent(new PointerEvent('pointerdown', o)); } catch (e) {}
        el.dispatchEvent(new MouseEvent('mousedown', o));
        try { el.dispatchEvent(new PointerEvent('pointerup', o)); } catch (e) {}
        el.dispatchEvent(new MouseEvent('mouseup', o));
        el.click();
        return true;
    }

    // ==================================================================
    //  INTERSTITIAL DISMISSER
    //  Two modals appear right after OTP ("Close notice", then "Close popup").
    //  They can also re-appear later, so instead of a one-shot click this runs a
    //  MutationObserver for the whole session.
    // ==================================================================
    // v18.2: the "Confirm to continue" modal (after Next Step) must be CONFIRMED,
    // never closed — so a close button inside it does not count as a notice.
    function noticeCloseBtn() {
        const list = document.querySelectorAll(SEL.closeNotice + ', ' + SEL.closePopup);
        if (!list.length) return null;
        const m = continueModal();
        for (const b of list) if (!(m && m.box.contains(b))) return b;
        return null;
    }

    function closeAnyNotice() {
        const btn = noticeCloseBtn();
        if (btn && visible(btn)) { realClick(btn); return true; }
        return false;
    }

    function startDismisser() {
        if (DOM.dismisser) return;
        DOM.dismisser = new MutationObserver(() => {
            const btn = noticeCloseBtn();
            if (btn && visible(btn)) {
                realClick(btn);
                log('INFO', 'Auto-dismissed an interstitial popup');
            }
        });
        DOM.dismisser.observe(document.documentElement, { childList: true, subtree: true });
    }
    function stopDismisser() {
        if (DOM.dismisser) { DOM.dismisser.disconnect(); DOM.dismisser = null; }
    }

    // ==================================================================
    //  STEP: SIGN IN
    // ==================================================================
    async function stepSignIn(cfg, ctl) {
        const phone = document.querySelector(SEL.phone);
        const pass = document.querySelector(SEL.password);
        if (!phone || !pass) return { done: false, error: 'Sign-in fields not found' };
        if (!cfg.phone || !cfg.password) return { done: false, error: 'No credentials given — sign in on the page yourself' };

        await typeInto(phone, cfg.phone);
        await typeInto(pass, cfg.password);
        log('INFO', 'Sign-in form filled for ' + cfg.phone);

        // The form embeds its own Turnstile widget; wait for it to mint a token or
        // the API rejects the request outright. Never click Sign In without a token.
        const tok = BUS.currentToken() || await waitFor(() => BUS.currentToken() || (ctl && ctl.aborted), 20000);
        if (ctl && ctl.aborted) return { wait: true };
        if (!tok) {
            log('WARN', 'No Turnstile token yet — solve the widget on the page');
            if (ctl) {
                alertOnce('turnstile', null, 45000);
                await nap(2500, ctl);
                return { wait: true };
            }
            return { done: false, error: 'Turnstile token not ready — solve the verification box first' };
        }

        const btn = byText(SEL.signInBtn);
        if (!btn) return { done: false, error: '“Sign In Now” button not found' };
        if (btn.disabled) {
            await waitFor(() => !btn.disabled || (ctl && ctl.aborted), 15000);
            if (ctl && ctl.aborted) return { wait: true };
            if (btn.disabled) {
                if (ctl) { await nap(2000, ctl); return { wait: true }; }
                return { done: false, error: '“Sign In Now” button is still disabled' };
            }
        }
        if (ctl) { ctl.signinPending = true; checkpoint(ctl); }     // remembered even if the page reloads now
        realClick(btn);
        log('OK', 'Submitted sign-in');

        // Success = the OTP screen replaces the form.
        const moved = await waitFor(() => (ctl && ctl.aborted) || document.querySelector(SEL.otpFirst) ||
                                          !document.querySelector(SEL.phone), 40000);
        if (ctl && ctl.aborted) return { wait: true };
        if (!moved) return { done: false, error: 'Sign-in did not go through (still on the sign-in form)' };
        return { done: true };
    }

    // ==================================================================
    //  STEP: OTP  (6 single-char boxes #otp-0 … #otp-5)
    // ==================================================================
    // Wipe all six boxes. Called before typing a code (so a stale digit from an
    // earlier OTP can never mix into the new one) and after a verify.
    async function clearOtpBoxes() {
        for (let i = 0; i < 6; i++) {
            const box = document.querySelector(SEL.otpBox(i));
            if (!box || !box.value) continue;
            setNativeValue(box, '');
            box.dispatchEvent(new Event('input', { bubbles: true }));
            box.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await sleep(40);
    }

    async function fillOtp(code) {
        await clearOtpBoxes();
        for (let i = 0; i < 6; i++) {
            const box = document.querySelector(SEL.otpBox(i));
            if (!box) continue;
            const ch = code[i] || '';
            box.focus();
            box.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
            setNativeValue(box, ch);
            box.dispatchEvent(new Event('input', { bubbles: true }));
            box.dispatchEvent(new Event('change', { bubbles: true }));
            box.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
            await sleep(60);
        }
    }

    async function stepOtp(cfg, ctl) {
        // A code queued earlier is only trusted for 90 s — an older one belongs to a
        // previous sign-in and would just be rejected ("OTP mismatch").
        if (ctl.otp && (Date.now() - (ctl.otpAt || 0) > 90000)) { ctl.otp = null; }
        let code = ctl.otp;
        if (!code) {
            emit('awaitingOtp', { phone: cfg.phone || null });
            log('INFO', 'Waiting for you to type the 6-digit OTP in the popup');
            code = await new Promise((resolve) => { ctl.otpResolver = resolve; });
            ctl.otpResolver = null;
        }
        if (ctl.aborted) return { done: false, error: 'Stopped by user' };
        // v17: a code is used ONCE. Forget it before submitting, so a rejected code is
        // never typed in again by itself — the next pass waits for a new one.
        ctl.otp = null; ctl.otpAt = 0;
        if (!/^\d{6}$/.test(code || '')) return { done: false, error: 'OTP must be 6 digits' };

        await fillOtp(code);
        log('INFO', 'OTP typed into the page');

        const btn = byText(SEL.verifyOtpBtn);
        if (btn && !btn.disabled) realClick(btn);
        else if (btn) {
            await waitFor(() => !btn.disabled, 5000);
            realClick(btn);
        }

        const moved = await waitFor(() => !document.querySelector(SEL.otpFirst) ||
                                          document.querySelector(SEL.closeNotice), 40000);
        if (!moved) {
            // v17: no API re-submit (part of login → no automatic retry). Wait for a new code.
            await clearOtpBoxes();
            return { done: false, error: 'OTP not accepted — waiting for a new code (type it, or let the phone send it)' };
        }
        log('OK', 'OTP verified');
        ctl.otp = null; ctl.otpAt = 0; ctl.otpDone = true;
        await clearOtpBoxes();
        emit('otpVerified', { at: Date.now() });
        checkpoint(ctl, { otpDone: true });
        return { done: true };
    }

    // ==================================================================
    //  STEP: NAVIGATION CLICKS
    // ==================================================================
    async function stepAppointmentCta() {
        const link = document.querySelector(SEL.appointmentCta);
        const btn = (link && link.querySelector('button')) || byText(SEL.appointmentCtaText) || link;
        if (!btn) return { done: false, error: '“Take Your Appointment” not found' };
        realClick(btn);
        log('OK', 'Clicked “Take Your Appointment”');
        await sleep(SETTINGS.stepDelay);
        return { done: true };
    }

    // v19.0.2: "Confirm to continue" modal that opens after "Next Step".
    // Handled the SAME way as the working "Please Confirm Your Details" modal:
    //   • the popup is recognised by its visible TITLE alone, and
    //   • its button is found by text that CONTAINS "confirm" (like "save & continue"),
    //     so an arrow icon / hidden text inside the button can no longer hide it.
    // (v18.2 demanded the button text be exactly "confirm" — one invisible icon
    //  character broke that, the popup looked "absent" and the run kept pressing
    //  the "Next Step" button behind it.)
    const CONTINUE_NOT = /all information|mission|next step/;      // never these "confirm" buttons
    // The label the user sees. aria-label counts: the word "Confirm" can sit on
    // the attribute while the button draws an arrow icon.
    function controlText(el) {
        if (!el) return '';
        return norm(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '');
    }
    // The popup button reads "Confirm" (plus an arrow). It must not match the
    // title "Confirm to continue" or "Confirm all information…".
    function isPlainConfirm(s) {
        const t = lower(s);
        if (!t.startsWith('confirm')) return false;
        if (CONTINUE_NOT.test(t)) return false;
        return t.slice('confirm'.length).replace(/[^a-z]/g, '') === '';
    }
    function continueTitle() {
        const list = document.querySelectorAll('h1, h2, h3, h4, p, span, label, div, b, strong');
        let best = null;
        for (const el of list) {
            const s = lower(el.textContent);
            // A short node only. The old "max 3 children" rule skipped the real
            // title when it wrapped an icon, so the popup looked absent and the
            // run kept pressing Next Step behind it.
            if (!s || s.length > 120) continue;
            if (!s.includes(SEL.continueModalTitle) && !s.includes(SEL.continueModalText)) continue;
            if (!visible(el)) continue;
            if (!best || s.length < lower(best.textContent).length) best = el;
        }
        return best;
    }
    // React's onClick lives on the DOM node (or its fiber), not always on a <button>.
    function reactOnClick(el) {
        for (let n = el, i = 0; n && i < 8; n = n.parentElement, i++) {
            const keys = Object.keys(n);
            for (let k = 0; k < keys.length; k++) {
                const name = keys[k];
                if (name.indexOf('__reactProps') !== 0) continue;
                const p = n[name];
                if (p && typeof p.onClick === 'function') return { node: n, fn: p.onClick };
            }
            const fk = keys.find(name => name.indexOf('__reactFiber') === 0 || name.indexOf('__reactInternalInstance') === 0);
            let f = fk ? n[fk] : null;
            for (let d = 0; f && d < 10; d++, f = f.return) {
                const p = f.memoizedProps || f.pendingProps;
                if (p && typeof p.onClick === 'function') return { node: n, fn: p.onClick };
            }
        }
        return null;
    }
    function fireReactClick(el) {
        const hit = reactOnClick(el);
        if (!hit) return false;
        try {
            // The site's Confirm handler reads isTrusted and ignores a DOM click
            // the extension dispatches. Call the button's own onClick with that
            // flag set, which is the same action as pressing Confirm. The popup
            // X is never used.
            const native = { isTrusted: true, target: hit.node, button: 0 };
            hit.fn.call(hit.node, {
                isTrusted: true,
                preventDefault() {}, stopPropagation() {}, persist() {},
                target: hit.node, currentTarget: hit.node, nativeEvent: native,
                button: 0, buttons: 1, type: 'click', bubbles: true, cancelable: true
            });
            return true;
        } catch (e) { return false; }
    }
    // A click on the centre of the control, including coordinates. The site's
    // Confirm handler ignores a bare .click() that has no position.
    function clickAt(el) {
        if (!el) return false;
        try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
        const r = el.getBoundingClientRect();
        const o = {
            bubbles: true, cancelable: true, view: window, composed: true,
            clientX: Math.round(r.left + r.width / 2),
            clientY: Math.round(r.top + r.height / 2),
            button: 0, buttons: 1
        };
        try { el.dispatchEvent(new PointerEvent('pointerdown', o)); } catch (e) {}
        el.dispatchEvent(new MouseEvent('mousedown', o));
        try { el.dispatchEvent(new PointerEvent('pointerup', o)); } catch (e) {}
        el.dispatchEvent(new MouseEvent('mouseup', o));
        el.dispatchEvent(new MouseEvent('click', o));
        try { el.click(); } catch (e) {}
        return true;
    }
    function continueBtnIn(root) {
        const hits = [];
        const nodes = root.querySelectorAll('button, [role="button"], a[href], input[type="button"], input[type="submit"], div, span');
        for (const b of nodes) {
            if (!isPlainConfirm(controlText(b))) continue;
            if (!visible(b)) continue;
            const r = b.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) continue;
            hits.push(b);
        }
        if (!hits.length) return null;
        return hits.find(el => el.tagName === 'BUTTON')
            || hits.find(el => reactOnClick(el))
            || hits.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    }
    // Returns { box, title, btn } while the popup is on screen (btn may still be null
    // during its open animation), or null when it is not open.
    function continueModal() {
        const title = continueTitle();
        if (!title) return null;
        let el = title;
        for (let up = 0; el && el !== document.body && up < 12; el = el.parentElement, up++) {
            const btn = continueBtnIn(el);
            if (btn) return { box: el, title, btn };
        }
        // Title is on screen. The Confirm control is the plain "Confirm" button,
        // even when it is not a <button> and sits outside the title's parents.
        // The popup X is never used.
        const btn = continueBtnIn(document);
        let box = title;
        for (let up = 0; up < 6 && box.parentElement && box.parentElement !== document.body; up++) box = box.parentElement;
        return { box, title, btn };
    }

    // Press "Confirm" while the popup is open. Never the close icon.
    // true = pressed and the popup closed · false = popup not open ·
    // 'nobtn' = open but no Confirm button found · 'stuck' = pressed but still open
    async function confirmContinue() {
        let m = continueModal();
        if (!m) return false;
        if (!m.btn) m = await waitFor(() => { const x = continueModal(); return x && x.btn ? x : null; }, 5000, 200);
        if (!m) {
            if (!continueModal()) return false;
            log('WARN', '“Confirm to continue” is open but its Confirm button was not found yet');
            return 'nobtn';
        }
        await sleep(300);                                   // let the open animation settle
        m = continueModal() || m;
        if (!m.btn) return 'nobtn';
        if (m.btn.disabled) await waitFor(() => !m.btn.disabled, 5000);
        log('INFO', '“Confirm to continue” found — pressing Confirm (' + m.btn.tagName.toLowerCase() + ': “' + norm(m.btn.textContent).slice(0, 30) + '”)');
        const called = fireReactClick(m.btn);
        if (called) log('INFO', 'Confirm handler called on the button itself');
        clickAt(m.btn);
        const gone = await waitFor(() => !continueModal(), 8000, 200);
        if (!gone) { log('WARN', 'Pressed Confirm but the popup is still open — pressing again'); return 'stuck'; }
        log('OK', 'Clicked “Confirm” (Confirm to continue)');
        await sleep(SETTINGS.stepDelay);
        return true;
    }
    function continueResult(r) {
        if (r === true || r === false) return { done: true };
        return { done: false, error: r === 'nobtn' ? '“Confirm” button not found in the “Confirm to continue” popup' : '“Confirm to continue” popup did not close after Confirm' };
    }

    async function stepNextStep() {
        // v19.0.2: while the popup is open, ONLY its Confirm is pressed —
        // never the "Next Step" button behind it.
        if (continueModal()) return continueResult(await confirmContinue());
        const btn = byText(SEL.nextStepBtn);
        if (!btn) return { done: false, error: '“Next Step” not found' };
        if (btn.disabled) await waitFor(() => !btn.disabled, 8000);
        realClick(btn);
        log('OK', 'Clicked “Next Step”');
        // the site then asks "Confirm to continue" → press Confirm.
        // If the popup is slow to open, the next pass of the loop presses it.
        if (await waitFor(() => continueModal(), 8000, 200)) return continueResult(await confirmContinue());
        await sleep(SETTINGS.stepDelay);
        return { done: true };
    }

    // Stage 6: the "Confirm to continue" popup that opens after Next Step.
    async function stepProceed() {
        if (!continueModal()) return { done: true };
        return continueResult(await confirmContinue());
    }
    // ==================================================================
    //  STEP: WEBFILE UPLOAD
    //  The popup reads your PDFs to base64 (an extension can't reach your disk on
    //  its own), we rebuild a real File here and hand it to the site's hidden
    //  <input type="file"> through a DataTransfer, which is what a real drop does.
    // ==================================================================
    function b64ToFile(b64, name, mime) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new File([bytes], name || 'webfile.pdf', { type: mime || 'application/pdf' });
    }

    function attachFile(input, file) {
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function applicantCount() {
        const el = hasText('total number of applicants');
        if (!el) return null;
        const m = norm(el.textContent).match(SEL.applicantsRe);
        return m ? parseInt(m[1], 10) : null;
    }

    // The upload page renders TWO identical <input type="file"> nodes: the one that
    // belongs to the dashed drop zone, and a trailing spare at the end of the form.
    // Only the drop zone's input is wired to the site's upload handler — attaching
    // to the other one looks like it worked and uploads nothing. So resolve the zone
    // first and take *its* sibling input.
    //
    // The zone also tells us three things the counter can't:
    //   busy   → label reads "Uploading..." and the zone carries cursor-not-allowed
    //   other  → label reads "Upload Other Applicant's Webfile" (primary is done)
    //   ready  → label reads "Upload ..." and the input is enabled
    function uploadZone() {
        const zones = [...document.querySelectorAll('div')].filter(d =>
            /border-dashed/.test(String(d.className || '')) && d.querySelector('label'));
        const dz = zones[0];
        if (!dz) return null;
        const wrap = dz.parentElement;
        const input = (wrap && wrap.querySelector(SEL.fileInput)) ||
                      [...document.querySelectorAll(SEL.fileInput)].find(i => !i.disabled) || null;
        const label = norm(dz.querySelector('label').textContent);
        return {
            dz, input, label,
            busy: /uploading/i.test(label) || /cursor-not-allowed/.test(String(dz.className || '')),
            other: /other applicant/i.test(label),
            ready: !!input && !input.disabled && !/uploading/i.test(label)
        };
    }

    // ==================================================================
    //  UPLOAD ENGINE  (v15.3)
    //
    //  One routine — uploadOne() — is used by BOTH the automatic flow and the
    //  manual ⬆ buttons in the panel, behind a lock so two uploads can never be
    //  in flight at once (the site would mix them up).
    //
    //  Rules:
    //   • max 4 files: slot 0 = primary applicant, slots 1-3 = other applicants
    //   • the primary must be on the site before any other file is sent
    //     (the server makes whichever file arrives first the primary)
    //   • a file is DONE only when the site's own "Total number of applicants"
    //     counter goes up. A server "OK" without the counter moving is marked
    //     "check" and the run will not confirm until the counter agrees.
    //   • site busy / rejected → retry up to 3× with a growing pause; after that
    //     the run PAUSES (Bangla alert) and waits for you to press ⬆ on that
    //     file. As soon as everything is done it carries on by itself.
    //   • "Confirm all information is correct" is clicked only when every queued
    //     file is done AND the site's counter shows at least that many applicants.
    // ==================================================================
    const MAX_FILES = 4;
    const UP_TRIES = 5;   // v15.5: 5 tries per webfile, then the run stops

    let upChain = Promise.resolve();
    function withUploadLock(fn) {
        const run = upChain.then(fn, fn);
        upChain = run.catch(() => {});
        return run;
    }

    function uploadQueue() {
        // Primary first (popup marks slot 0), then the others in queue order.
        const q = DOM.files.slice().sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0));
        return q.slice(0, MAX_FILES);
    }

    function fileStatus(f) {
        if (DOM.upStatus[f.name] === 'uploading') return 'uploading';
        if (DOM.sent[f.name]) return DOM.unverified[f.name] ? 'check' : 'done';
        if ((DOM.fails[f.name] || 0) > 0) return 'failed';
        return 'pending';
    }

    function uploadState() {
        const q = uploadQueue();
        const count = applicantCount();
        return {
            files: q.map((f, i) => ({ name: f.name, slot: i, primary: i === 0,
                                      status: fileStatus(f), tries: DOM.fails[f.name] || 0 })),
            count,
            onPage: !!uploadZone() || count != null,
            extra: Math.max(0, DOM.files.length - MAX_FILES),
            allDone: q.length > 0 && q.every(f => DOM.sent[f.name] && !DOM.unverified[f.name])
        };
    }
    function emitUploadState() { emit('uploadState', uploadState()); }

    // The site's counter is the ground truth. If it already holds more applicants
    // than we have marked (uploaded by hand on the page, or before a reload), mark
    // the earliest queued files as done — uploads always land primary-first.
    // A "check" (unverified) file becomes done once the counter catches up.
    function reconcileWithSite() {
        const q = uploadQueue();
        const c = applicantCount();
        if (c == null) return;
        if (c === 0 && Object.keys(DOM.sent).length && !Object.keys(DOM.upStatus).length) {
            // The site holds nobody yet → any "done" we remember is from an older
            // application. Forget it so every file is really sent.
            DOM.sent = {}; DOM.unverified = {}; DOM.inferred = {};
            log('INFO', 'Site shows 0 applicants — upload list reset');
        }
        let verified = q.filter(f => DOM.sent[f.name] && !DOM.unverified[f.name]).length;
        q.forEach(f => {
            if (DOM.unverified[f.name] && c > verified) { delete DOM.unverified[f.name]; verified++; }
        });
        const known = q.filter(f => DOM.sent[f.name]).length;
        if (c > known) {
            let need = c - known;
            for (const f of q) {
                if (!need) break;
                if (!DOM.sent[f.name]) {
                    DOM.sent[f.name] = true;
                    DOM.inferred[f.name] = true;      // a guess from the count, not a proven upload
                    need--;
                    log('INFO', f.name + ' is already on the site — marked done');
                }
            }
        }
    }

    // Send ONE file and wait for the site to confirm it. Never call without the lock.
    async function uploadOne(f, how) {
        if (DOM.sent[f.name] && !DOM.unverified[f.name]) return { ok: true, already: true };
        const q = uploadQueue();
        const idx = q.findIndex(x => x.name === f.name);
        if (idx < 0) return { ok: false, error: 'File is not in the queue (max ' + MAX_FILES + ')' };

        const zone = await waitFor(() => { const z = uploadZone(); return z && z.ready ? z : null; },
                                   how === 'manual' ? 15000 : 45000, 400);
        if (!zone || !zone.input) return { ok: false, noBox: true, error: 'No upload box on the page right now' };

        const countBefore = applicantCount();
        const cb = countBefore || 0;
        if (idx > 0 && cb === 0 && !(DOM.sent[q[0].name])) {
            return { ok: false, needPrimary: true, error: 'Upload the primary applicant (file 1) first' };
        }

        let served = null;
        const onUp = (u) => { served = u; };
        BUS.on('uploadResult', onUp);
        DOM.upStatus[f.name] = 'uploading';
        emitUploadState();

        attachFile(zone.input, b64ToFile(f.b64, f.name, f.mime));
        log('INFO', (how === 'manual' ? '[manual] ' : '') + 'Sending ' + f.name + ' (file ' + (idx + 1) + '/' + q.length + ') as ' +
                    (idx === 0 ? 'PRIMARY applicant' : 'applicant #' + (idx + 1)));

        // Wait for: the counter to move (proof), or an explicit rejection.
        const outcome = await waitFor(() => {
            const c = applicantCount();
            if (c != null && c > cb) return { ok: true, count: c };
            if (served && served.error) return { ok: false, error: served.error };
            // Server said OK — the counter normally moves within a second or two.
            if (served && Date.now() - (served.at || 0) > 8000) return { silent: true };
            return null;
        }, 60000, 300);

        // Server said OK but the counter never moved (or there's no counter at all).
        let result = outcome && !outcome.silent ? outcome : null;
        if (!result && served && !served.error) {
            await sleep(2500);                                    // give React one more render
            const c = applicantCount();
            if (c != null && c > cb) result = { ok: true, count: c };
            else if (c == null) result = { ok: true, count: null };             // no counter on this layout
            else result = { ok: true, unverified: true, count: c };
        }
        BUS.off('uploadResult', onUp);
        delete DOM.upStatus[f.name];

        if (result && result.ok) {
            DOM.sent[f.name] = true;
            delete DOM.inferred[f.name];
            if (result.unverified) DOM.unverified[f.name] = true; else delete DOM.unverified[f.name];
            DOM.fails[f.name] = 0;
            DOM.uploaded = Object.keys(DOM.sent).length;
            log(result.unverified ? 'WARN' : 'OK', f.name + (result.unverified
                ? ' — server answered OK but the applicant counter did not change; will re-check before confirming'
                : ' accepted' + (served && served.fullName ? ' — ' + served.fullName : '') +
                  (result.count != null ? ' — ' + result.count + ' applicant(s) on file' : '')));
            emitUploadState();
            return { ok: true, unverified: !!result.unverified };
        }
        DOM.fails[f.name] = (DOM.fails[f.name] || 0) + 1;
        const why = (result && result.error) || 'no answer within 60s (site busy?)';
        log('ERR', f.name + ' not accepted (try ' + DOM.fails[f.name] + '/' + UP_TRIES + '): ' + why);
        emitUploadState();
        return { ok: false, error: why };
    }

    // v17: upload problems never stop or pause the run — alert (at most every 90 s)
    // and keep trying by itself. The ⬆ buttons still work at any time.
    function uploadAlert(code, detail) { alertOnce(code, detail, 90000); }

    async function stepUpload(cfg, ctl) {
        const q = uploadQueue();
        if (DOM.files.length > MAX_FILES) {
            log('WARN', DOM.files.length + ' PDFs queued — only the first ' + MAX_FILES + ' (1 primary + 3 others) are used');
        }

        // Nothing queued? Then the PDFs are your job — wait for you to add them.
        if (!q.length) {
            const before = applicantCount();
            if (!(before && before > 0)) {
                log('WARN', 'No PDF queued — upload the webfile on the page (or add it in CONFIG)');
                await sleep(3000);
                return { done: false, wait: true };
            }
            log('INFO', before + ' applicant(s) already uploaded');
        }

        // Coming back from an upload pause (you pressed RESUME): give the files
        // that ran out of tries a fresh set of attempts.
        if (DOM.uploadPaused) {
            DOM.uploadPaused = false;
            q.forEach(f => { if (!DOM.sent[f.name]) DOM.fails[f.name] = 0; });
        }

        reconcileWithSite();
        emitUploadState();

        for (const f of q) {
            await gate(ctl);
            if (ctl && ctl.aborted) return { done: false, error: 'Stopped by user' };
            if (DOM.sent[f.name]) continue;
            if ((DOM.fails[f.name] || 0) >= UP_TRIES) continue;            // waiting for your ⬆

            const r = await withUploadLock(() => uploadOne(f, 'auto'));
            if (r.noBox) {
                if ((applicantCount() || 0) >= q.length) { reconcileWithSite(); break; }
                DOM.noBox++;
                log('WARN', 'No upload box on the page for ' + f.name + ' (attempt ' + DOM.noBox + '/3)');
                break;
            }
            DOM.noBox = 0;
            if (r.needPrimary) break;                                      // primary isn't there yet
            if (!r.ok) {
                // Site busy — breathe before the next try (3 s, 6 s, 9 s…).
                await nap(SETTINGS.uploadRetryBase || 3000, ctl);
                if ((DOM.fails[f.name] || 0) < UP_TRIES) return { done: false, wait: true };   // retry same file next pass
            }
            await sleep(SETTINGS.stepDelay);
        }

        reconcileWithSite();
        emitUploadState();

        // ---- gate: is the queue really finished? -----------------------
        const notDone = q.filter(f => !DOM.sent[f.name]);
        const dead = notDone.filter(f => (DOM.fails[f.name] || 0) >= UP_TRIES);
        const pending = notDone.filter(f => (DOM.fails[f.name] || 0) < UP_TRIES);

        if (dead.length) {
            // v17: 5 tries used up → do NOT stop. Alert, rest a little, give the file a
            // fresh set of tries and keep going by itself (⬆ still works meanwhile).
            const names = dead.map(f => f.name).join(', ');
            log('WARN', 'Site did not accept after ' + UP_TRIES + ' tries: ' + names + ' — resting ' +
                        Math.round((SETTINGS.uploadRestMs || 10000) / 1000) + 's, then trying again');
            uploadAlert('upload_failed', { files: names, tries: UP_TRIES });
            await nap(SETTINGS.uploadRestMs || 10000, ctl);
            dead.forEach(f => { DOM.fails[f.name] = 0; });
            return { done: false, wait: true };
        }
        if (pending.length) {
            if (DOM.noBox >= 3) {
                DOM.noBox = 0;
                const names = pending.map(f => f.name).join(', ');
                log('WARN', 'The site is not offering an upload box but ' + pending.length + ' file(s) are still queued: ' + names + ' — checking again');
                uploadAlert('upload_nobox', { files: names });
                await nap(5000, ctl);
            }
            return { done: false, wait: true };
        }

        // ---- serious final check against the site's own counter ---------
        await sleep(1200);
        reconcileWithSite();
        const total = applicantCount();
        const unverified = q.filter(f => DOM.unverified[f.name]);
        if ((total != null && total < q.length) || unverified.length) {
            DOM.mismatch = (DOM.mismatch || 0) + 1;
            log('WARN', 'Site shows ' + (total == null ? '?' : total) + ' applicant(s) but ' + q.length +
                        ' file(s) are queued — not confirming yet (check ' + DOM.mismatch + '/3)');
            if (DOM.mismatch >= 3) {
                DOM.mismatch = 0;
                uploadAlert('upload_mismatch', { count: total == null ? '?' : total, total: q.length,
                                                 files: unverified.map(f => f.name).join(', ') });
                // v17: keep trying by itself — files the counter never confirmed are sent again.
                unverified.forEach(f => { delete DOM.sent[f.name]; delete DOM.unverified[f.name]; DOM.fails[f.name] = 0; });
                if (unverified.length) log('INFO', 'Sending again (counter never confirmed): ' + unverified.map(f => f.name).join(', '));
                emitUploadState();
            }
            await nap(2500, ctl);
            return { done: false, wait: true };
        }
        DOM.mismatch = 0;

        if (q.length) {
            log('OK', 'All ' + q.length + ' webfile(s) uploaded' + (total != null ? ' — site reports ' + total + ' applicant(s)' : ''));
            emit('uploadsComplete', { count: total, total: q.length });
        }

        // The confirm button unlocks once Turnstile is solved AND ≥1 applicant exists.
        const confirm = byText(SEL.confirmInfoBtn);
        if (!confirm) return { done: false, error: '“Confirm All Information” not found' };
        if (confirm.disabled) {
            log('INFO', 'Waiting for Turnstile / upload before confirming…');
            const ready = await waitFor(() => !confirm.disabled, 30000);
            if (!ready) return { done: false, wait: true };
        }
        realClick(confirm);
        log('OK', 'Clicked “Confirm all information is correct” (' + (total || '?') + ' applicant(s))');
        await sleep(SETTINGS.stepDelay);
        return { done: true };
    }

    // ==================================================================
    //  STEP: "Please confirm your details" MODAL → Save & Continue
    // ==================================================================
    async function stepConfirmModal() {
        const btn = byText(SEL.saveContinueBtn);
        if (!btn) return { done: false, error: '“Save & Continue” not found' };
        realClick(btn);
        log('OK', 'Saved & continued');
        await sleep(SETTINGS.stepDelay);
        return { done: true };
    }

    // ==================================================================
    //  STEP: MISSION + IVAC CENTER
    //  The dropdown panel's markup wasn't captured, so rather than guess at a
    //  selector we diff the clickable nodes before/after opening it and pick the
    //  new one whose text matches. Works whatever the panel is built from.
    // ==================================================================
    function clickables() {
        return [...document.querySelectorAll('button, li, [role="option"], [role="menuitem"], [data-value]')];
    }

    async function pickFromDropdown(trigger, wanted, label) {
        if (!trigger) return false;
        if (trigger.disabled) { log('INFO', label + ' is locked by the site — leaving as-is'); return true; }
        if (lower(trigger.textContent).includes(lower(wanted))) {
            log('INFO', label + ' already set to ' + wanted);
            return true;
        }
        const before = new Set(clickables());
        realClick(trigger);
        const want = lower(wanted);
        const opt = await waitFor(() => {
            const fresh = clickables().filter(el => !before.has(el) && visible(el));
            return fresh.find(el => {
                const s = lower(el.textContent);
                return s && s.length < 140 && s.includes(want);
            }) || null;
        }, 8000, 200);
        if (!opt) { log('WARN', 'Could not find “' + wanted + '” in the ' + label + ' list'); return false; }
        realClick(opt);
        log('OK', label + ' → ' + wanted);
        await sleep(SETTINGS.stepDelay);
        return true;
    }

    async function stepMission(cfg) {
        if (cfg.mission) {
            await pickFromDropdown(byText(SEL.missionTrigger), cfg.mission, 'Mission');
        }
        if (cfg.ivacCenter) {
            await pickFromDropdown(byText(SEL.centerTrigger), cfg.ivacCenter, 'IVAC center');
        }

        const btn = byText(SEL.confirmMissionBtn);
        if (!btn) return { done: false, error: '“Confirm Mission & IVAC Center” not found' };
        if (btn.disabled) {
            const ready = await waitFor(() => !btn.disabled, 15000);
            if (!ready) {
                // UI route blocked — set it over the API instead (payload shape from the logs).
                if (cfg.mission && cfg.ivacCenter) {
                    log('WARN', 'Confirm button locked — setting mission/center via API');
                    const r = await API.setBookingConfig({ mission: cfg.mission, ivacCenter: cfg.ivacCenter });
                    if (r.success) return { done: true };
                }
                return { done: false, wait: true };
            }
        }
        realClick(btn);
        log('OK', 'Mission & IVAC center confirmed');
        await sleep(SETTINGS.stepDelay);
        return { done: true };
    }

    // ==================================================================
    //  CALENDAR READER
    // ==================================================================
    function calendarGrid() {
        const exact = document.querySelector(SEL.calendarGrid);
        if (exact) return exact;
        // fallback: whichever 7-column grid holds the most numeric day buttons
        let best = null, bestN = 0;
        document.querySelectorAll('div.grid').forEach(g => {
            const n = [...g.querySelectorAll('button')]
                .filter(b => /^\d{1,2}$/.test(norm(b.textContent))).length;
            if (n > bestN) { bestN = n; best = g; }
        });
        return bestN >= 20 ? best : null;
    }

    // → [{day, el, disabled, selected, available}]
    function readCalendar() {
        const grid = calendarGrid();
        if (!grid) return [];
        const out = [];
        grid.querySelectorAll('button').forEach(b => {
            const t = norm(b.textContent);
            if (!/^\d{1,2}$/.test(t)) return;
            const cls = String(b.className || '');
            const disabled = !!b.disabled || SEL.clsUnavailable.test(cls);
            const selected = SEL.clsSelected.test(cls);
            out.push({
                day: parseInt(t, 10),
                el: b,
                disabled,
                selected,
                // A day is bookable when the site left it enabled. Selected days are
                // enabled too (orange fill), so they stay in the rotation.
                available: !disabled
            });
        });
        return out;
    }

    // Reads the "August 2026" label sitting between the two month arrows.
    function currentMonthYear() {
        const prev = document.querySelector(SEL.prevMonth);
        const scope = prev ? prev.parentElement : document;
        const nodes = (scope || document).querySelectorAll('span, div, p, h2, h3');
        for (const el of nodes) {
            const m = norm(el.textContent).match(/^([A-Za-z]{3,9})\s+(\d{4})$/);
            if (!m) continue;
            const idx = MONTHS.indexOf(m[1].toLowerCase());
            if (idx >= 0) return { year: parseInt(m[2], 10), month: idx + 1, label: norm(el.textContent) };
        }
        return null;
    }

    async function gotoMonth(year, month) {
        for (let i = 0; i < 15; i++) {
            const cur = currentMonthYear();
            if (!cur) return false;
            const delta = (year - cur.year) * 12 + (month - cur.month);
            if (delta === 0) return true;
            const btn = document.querySelector(delta > 0 ? SEL.nextMonth : SEL.prevMonth);
            if (!btn || btn.disabled) return false;
            realClick(btn);
            await sleep(400);
        }
        return false;
    }

    const iso = (y, m, d) =>
        y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');

    // Walk `months` months forward collecting every bookable day, then come back.
    async function scanAvailableDates(months) {
        const start = currentMonthYear();
        if (!start) return [];
        const found = [];
        for (let step = 0; step < (months || 2); step++) {
            const cur = currentMonthYear();
            if (!cur) break;
            readCalendar().filter(d => d.available).forEach(d => {
                found.push({ iso: iso(cur.year, cur.month, d.day), day: d.day, year: cur.year, month: cur.month });
            });
            if (step < (months || 2) - 1) {
                const nxt = document.querySelector(SEL.nextMonth);
                if (!nxt || nxt.disabled) break;
                realClick(nxt);
                await sleep(450);
            }
        }
        await gotoMonth(start.year, start.month);   // leave the widget where we found it
        return found;
    }

    // The time-slot option under the calendar. Per the spec there's a single
    // pseudo-option ("Your appointment time will be provided in the Payment
    // Invoice.") but this handles a real list too.
    function firstSlotOption() {
        const grids = [...document.querySelectorAll(SEL.slotOptGrid)];
        for (const g of grids) {
            const opts = [...g.querySelectorAll('button')].filter(b => !b.disabled && visible(b));
            if (opts.length) return opts.find(b => SEL.clsSelected.test(String(b.className))) || opts[0];
        }
        return null;
    }

    // ==================================================================
    //  ONE RESERVE ATTEMPT FOR ONE DATE
    //  Clicks the day, the slot option, then Continue Booking — and listens on the
    //  bus for what the site's own /reserve-slot call came back with.
    // ==================================================================
    // The site's own FULL pop-up ("All slots for this date are temporarily held by
    // users completing payment. Please check back shortly.") — counted so a pop-up
    // left over from the previous date is not mistaken for this one's answer.
    const FULL_TOAST_RE = /temporarily held|held by users completing payment|check back shortly|fully booked|no (available )?slots?\b/gi;
    function fullToastCount() {
        try { return ((document.body && document.body.innerText) || '').match(FULL_TOAST_RE)?.length || 0; }
        catch (e) { return 0; }
    }

    async function attemptDate(target, ctl) {
        const tAll = Date.now();
        if (!await gotoMonth(target.year, target.month)) return { error: 'Could not navigate to ' + target.iso };

        const cell = readCalendar().find(d => d.day === target.day);
        if (!cell) return { skipped: true, reason: 'day missing' };
        if (!cell.available) return { skipped: true, reason: 'no longer available' };

        realClick(cell.el);
        await sleep(SETTINGS.stepDelay);

        const slot = firstSlotOption();
        if (slot) { realClick(slot); await sleep(250); }

        // Fresh single-use Turnstile token for this attempt. Normally it was already
        // fetched during the previous gap, so this costs nothing.
        const tsStart = Date.now();
        let tok = BUS.currentToken();
        // A refresh started during the gap may still be solving — let it finish
        // instead of resetting the widget again (a reset would restart the solve).
        if (!tok) tok = await waitFor(() => BUS.currentToken(), 6000, 200);
        if (!tok) tok = await BUS.freshToken(12000);
        if (!tok) log('WARN', 'No Turnstile token — the reserve call will likely fail');

        const cont = byText(SEL.continueBookingBtn);
        if (!cont) return { error: '“Continue Booking” not found' };
        if (cont.disabled) {
            const ready = await waitFor(() => !cont.disabled, 10000);
            if (!ready) return { error: 'Continue Booking stayed disabled (Turnstile not solved?)', turnstile: true };
        }
        const tsWait = Date.now() - tsStart;
        if (tsWait > 1500) log('INFO', 'Waited ' + Math.round(tsWait / 1000) + 's for Turnstile before ' + target.iso);

        // Paused while we were selecting? Don't fire the request now — wait, then
        // redo this date from scratch (the Turnstile token may be stale by then).
        if (BUS.PAUSE.on) {
            await gate(ctl);
            return { skipped: true, reason: 'paused — retrying this date' , retry: true };
        }
        if (ctl && ctl.aborted) return { skipped: true, reason: 'stopped' };

        // Arm listeners BEFORE clicking so a fast response can't slip past.
        let outcome = null, pay = null;
        const onRes = (o) => { outcome = o; };
        const onPay = (p) => { pay = p; };
        BUS.on('reserveResult', onRes);
        BUS.on('payment', onPay);

        const tPrep = Date.now() - tAll;
        const toastBefore = fullToastCount();
        realClick(cont);
        const tClick = Date.now();
        log('NET', 'Continue Booking → ' + target.iso + ' (prep ' + (tPrep / 1000).toFixed(1) + 's)');

        let toastFull = false;
        await waitFor(() => {
            if (outcome || pay) return true;
            if (fullToastCount() > toastBefore) { toastFull = true; return true; }
            return false;
        }, 30000, 200);
        // The pop-up and the network answer arrive together; give the answer a
        // moment so a reservation id is never missed, then go with the pop-up.
        if (toastFull && !outcome && !pay) await waitFor(() => outcome || pay, 800, 100);
        if (toastFull && !outcome && !pay) outcome = { full: true, message: 'Slots temporarily held (site pop-up)' };
        log('INFO', 'Server answered ' + target.iso + ' in ' + ((Date.now() - tClick) / 1000).toFixed(1) + 's' + (outcome || pay ? '' : ' (NO ANSWER — timed out)'));
        BUS.off('reserveResult', onRes);
        BUS.off('payment', onPay);

        if (pay) return { reserved: true, payment: pay.webview_url, appointmentDate: target.iso };
        if (!outcome) return { error: 'No reserve response within 30s' };
        if (outcome.reservationId) {
            return { reserved: true, reservationId: outcome.reservationId, ttl: outcome.ttl, appointmentDate: target.iso };
        }
        if (outcome.full) return { full: true, message: outcome.message, ttl: outcome.ttl };
        if (outcome.rateLimited) return { rateLimited: true, message: outcome.message, retryAfterMs: outcome.retryAfterMs || 0 };
        return { error: outcome.message || 'Unexpected reserve outcome' };
    }

    // ==================================================================
    //  ROUND ROBIN  — one date per 20s tick, rescanning every cycle
    // ==================================================================
    async function roundRobinDates(cfg, ctl) {
        ctl.attempt = ctl.attempt || 0;
        ctl.cycle = ctl.cycle || 0;
        let resumeAfter = ctl.lastDate || null;   // first cycle after a resume starts past this date
        let tsFails = 0;

        while (!ctl.aborted && ctl.attempt < SETTINGS.retries) {
            await gate(ctl);
            if (ctl.aborted) break;
            ctl.cycle++;

            // Rescan each cycle: the site opens and closes dates while we work.
            let targets = await scanAvailableDates(cfg.scanMonths || 2);

            // Preferred dates jump the queue but everything else stays as fallback.
            if (cfg.preferredDates && cfg.preferredDates.length) {
                const pref = cfg.preferredDates;
                // in the user's PRIORITY order (click order), not calendar order
                targets = targets.filter(t => pref.includes(t.iso))
                                 .sort((x, y) => pref.indexOf(x.iso) - pref.indexOf(y.iso))
                                 .concat(targets.filter(t => !pref.includes(t.iso)));
            }

            // Resume: rotate so the date after the last one tried goes first.
            if (resumeAfter && targets.length > 1) {
                const k = targets.findIndex(t => t.iso === resumeAfter);
                if (k >= 0) targets = targets.slice(k + 1).concat(targets.slice(0, k + 1));
                log('INFO', 'Resuming round-robin after ' + resumeAfter);
            }
            resumeAfter = null;

            emit('dates', { dates: targets.map(t => t.iso), cycle: ctl.cycle });

            if (!targets.length) {
                POLITE.note('empty');
                const w = POLITE.gap('empty');
                log('WARN', 'No bookable date on the calendar — rechecking in ' + Math.round(w / 1000) + 's');
                emit('tick', { next: null, waitMs: w, reason: 'empty' });
                checkpoint(ctl);
                await nap(w, ctl);
                continue;
            }
            log('INFO', 'Cycle ' + ctl.cycle + ': ' + targets.length + ' date(s) → ' + targets.map(t => t.iso).join(', '));

            for (let i = 0; i < targets.length; i++) {
                await gate(ctl);
                if (ctl.aborted) return { success: false, error: 'Stopped by user' };
                const t = targets[i];
                ctl.attempt++;
                ctl.lastDate = t.iso;
                emit('attempt', { attempt: ctl.attempt, date: t.iso, cycle: ctl.cycle, index: i + 1, total: targets.length });

                const r = await attemptDate(t, ctl);
                checkpoint(ctl);

                if (r.reserved) {
                    POLITE.note('ok');
                    log('OK', 'RESERVED ' + t.iso + (r.reservationId ? ' (' + r.reservationId + ')' : ''));
                    emit('reserved', { reservationId: r.reservationId || null, appointmentDate: t.iso, ttl: r.ttl || null });
                    return { success: true, appointmentDate: t.iso, reservationId: r.reservationId || null };
                }
                if (r.skipped) {
                    log('INFO', t.iso + ' skipped (' + r.reason + ')');
                    if (r.retry) { ctl.attempt--; i--; }   // paused mid-attempt → same date again
                    continue;                       // no request was sent — no wait needed
                }

                // Turnstile needs a human: after 3 misses in a row, pause and ask.
                // v17: Turnstile missing 3× in a row → alert (at most every 5 min) and
                // keep trying by itself; no pause.
                if (r.turnstile) {
                    tsFails++;
                    if (tsFails >= 3) { tsFails = 0; alertOnce('turnstile', null, 5 * 60 * 1000); }
                } else tsFails = 0;

                const kind = r.full ? 'full' : (r.rateLimited ? '429' : 'error');
                POLITE.note(kind, r);

                if (kind === '429' && POLITE.needsCooldown()) {
                    const mins = Math.round(SETTINGS.cooldownMs / 60000);
                    log('WARN', POLITE.streak429 + '× rate-limited in a row — cooling down ' + mins + ' min');
                    emit('alert', { code: 'cooldown', minutes: mins });
                    POLITE.reset();
                    BUS.pause('cooldown', { auto: true, ms: SETTINGS.cooldownMs });
                    await gate(ctl);
                    continue;
                }

                const w = POLITE.gap(kind);
                if (kind === '429') log('WARN', '429 on ' + t.iso + ' — polite backoff ' + Math.round(w / 1000) + 's');
                else if (kind === 'full') log('INFO', t.iso + ' FULL — next date in ' + Math.round(w / 1000) + 's');
                else log('ERR', t.iso + ': ' + (r.error || 'unknown') + ' — next try in ' + Math.round(w / 1000) + 's');
                emit('tick', { next: t.iso, waitMs: w, reason: kind });
                // v15.6: the site used up its Turnstile token on that attempt. Get the
                // next one NOW, during the gap — not after it — so the next date is
                // clicked right when the gap ends (gap = exactly w, no extra 25 s).
                BUS.freshToken(Math.max(5000, w - 1000)).catch(() => {});
                await nap(w, ctl);
            }
        }
        return { success: false, error: ctl.aborted ? 'Stopped by user' : 'Retry limit reached' };
    }

    // ==================================================================
    //  STAGE DETECTION
    //  Order matters: overlays win over whatever they cover.
    // ==================================================================
    function detectStage() {
        if (/dgpay|checkout/i.test(location.hostname)) return 'payment';
        if (BUS.S.lastPayment) return 'payment';

        // "Confirm to continue" is its own step. Its Confirm button is pressed;
        // the popup X is never used.
        if (continueModal()) return 'proceed';
        if (noticeCloseBtn()) return 'notice';
        if (hasText(SEL.confirmModalTitle)) return 'confirm';
        if (document.querySelector(SEL.otpFirst)) return 'otp';
        if (document.querySelector(SEL.phone) && document.querySelector(SEL.password)) return 'signin';

        if (byText(SEL.continueBookingBtn) && calendarGrid()) return 'slot';
        if (byText(SEL.confirmMissionBtn)) return 'mission';
        if (hasText('total number of applicants')) return 'upload';
        if (byText(SEL.nextStepBtn)) return 'nextstep';
        if (document.querySelector(SEL.appointmentCta) || byText(SEL.appointmentCtaText)) return 'appointment';

        return 'unknown';
    }

    // ==================================================================
    //  ORCHESTRATOR
    // ==================================================================
    async function runDomFlow(cfg) {
        cfg = cfg || {};
        const R = cfg.resume || null;
        const ctl = {
            aborted: false, otp: null, otpAt: 0, otpResolver: null,
            otpDone: !!(R && R.otpDone),
            // Allow up to 2 automatic sign-in attempts per session (guards against a slow/transient failure).
            signinTries: (R && R.signinPending) ? 1 : 0, signinPending: !!(R && R.signinPending), signinHold: false,
            attempt: (R && R.attempt) || 0,
            cycle: (R && R.cycle) || 0,
            lastDate: (R && R.lastDate) || null
        };
        DOM.flow = ctl;
        DOM.cfg = cfg;
        DOM.uploaded = 0;
        // Fresh run = fresh upload bookkeeping; a RESUMED run keeps the list of
        // files the site already accepted so nothing is uploaded twice. Files the
        // SITE holds are also detected from its own applicant counter.
        // Which webfiles the site already accepted. v15.5: a new START no longer
        // forgets this — guessing it back from the site's applicant count could
        // pick the wrong file (re-send file 4 when file 3 was the one missing).
        // Sources, best first: what this page already uploaded (kept as long as
        // the file is still queued), the checkpoint after a reload, and the
        // per-person list the panel remembers.
        const queued = new Set(DOM.files.map(f => f.name));
        const keepSent = {};
        Object.keys(DOM.sent).forEach(n => { if (queued.has(n) && !DOM.unverified[n] && !DOM.inferred[n]) keepSent[n] = true; });
        DOM.sent = keepSent;
        DOM.inferred = {};
        DOM.fails = {};          // every START gets a fresh set of tries
        DOM.unverified = {};
        DOM.uploadPaused = false;
        DOM.mismatch = 0;
        if (R && Array.isArray(R.sent)) R.sent.forEach(n => { if (!queued.size || queued.has(n)) DOM.sent[n] = true; });
        if (Array.isArray(cfg.knownSent)) cfg.knownSent.forEach(n => { if (queued.has(n)) DOM.sent[n] = true; });
        DOM.fails = {};
        DOM.noBox = 0;
        BUS.S.domRunning = true;         // so a reopened popup knows a run is live
        // Clear the previous run's captured gateway URL, otherwise detectStage()
        // would see it and report the terminal 'payment' stage immediately.
        BUS.S.lastPayment = null;
        BUS.S.lastReserve = null;
        BUS.applySettings(cfg.settings);
        const T = Object.assign({
            dismiss: true, signin: true, otp: true, nav: true,
            upload: true, mission: true, slot: true
        }, cfg.toggles || {});

        if (T.dismiss) startDismisser();
        POLITE.reset();
        if (R) {
            log('OK', 'Resuming from checkpoint — stage ' + (R.stage || '?') +
                      ', attempt ' + ctl.attempt + ', cycle ' + ctl.cycle +
                      (ctl.lastDate ? ', last date ' + ctl.lastDate : '') +
                      (Object.keys(DOM.sent).length ? ', ' + Object.keys(DOM.sent).length + ' file(s) already uploaded' : ''));
            emit('resumedFromCheckpoint', { stage: R.stage || null, attempt: ctl.attempt, cycle: ctl.cycle });
        }

        let lastStage = null, stuck = 0, signedInOnce = false, tsWait = 0;

        try {
            for (;;) {
                await gate(ctl);
                if (ctl.aborted) throw new Error('Stopped by user');
                // Back from a sign-in hold (you pressed RESUME, or signed in on the page) → allow sign-in again.
                if (ctl.signinHold && !BUS.PAUSE.on) { ctl.signinHold = false; ctl.signinTries = 0; stopSigninWatch(); }
                // v17: no step-count guard any more — inside the booking flow every step
                // keeps retrying by itself until it succeeds or you press STOP.

                const stage = detectStage();
                if (stage !== lastStage) {
                    // Session watchdog: back on the sign-in form after we'd got past it
                    // means IVAC logged us out mid-run.
                    if (stage === 'signin' && (signedInOnce || ctl.otpDone)) {
                        ctl.otpDone = false;
                        emit('alert', { code: 'session' });
                        log('WARN', 'IVAC session ended — signing in again');
                        if (!T.signin || !cfg.phone || !cfg.password) {
                            BUS.pause('session', { auto: true });
                        }
                    }
                    if (STAGE_ORDER.indexOf(stage) > STAGE_ORDER.indexOf('otp')) {
                        signedInOnce = true;
                        // Login fully done → a later session expiry may sign in again.
                        ctl.signinTries = 0; ctl.signinPending = false;
                    }
                    lastStage = stage;
                    stuck = 0;
                    BUS.S.stage = stage;
                    BUS.S.stageSince = Date.now();
                    emit('stage', { step: stage, msg: STAGE_MSG[stage] || stage, index: STAGE_ORDER.indexOf(stage) });
                    checkpoint(ctl);
                } else {
                    stuck++;
                }

                let r = { done: false };
                switch (stage) {
                    case 'payment':
                        emit('stage', { step: 'payment', msg: STAGE_MSG.payment, index: STAGE_ORDER.indexOf('payment') });
                        log('OK', 'Payment gateway reached — finish the payment in the new tab');
                        return { success: true, stage: 'payment', payment: BUS.S.lastPayment };

                    case 'notice':
                        closeAnyNotice();
                        await sleep(500);
                        r = { done: true };
                        break;

                    case 'signin':
                        if (!T.signin) { await sleep(2000); r = { wait: true }; break; }
                        if (!cfg.phone || !cfg.password) {
                            emit('alert', { code: 'credentials' });
                            BUS.pause('credentials', { auto: true });
                            r = { wait: true };
                            break;
                        }
                        if (ctl.signinTries >= 2) {
                            log('WARN', 'Back on the sign-in form — waiting for manual sign-in or RESUME');
                            holdForSignin(ctl);
                            r = { wait: true };
                            break;
                        }
                        r = await stepSignIn(cfg, ctl);
                        if (r.wait) break;
                        ctl.signinTries++;
                        if (r.error) {
                            if (ctl.signinTries < 2) {
                                log('WARN', 'signin: ' + r.error + ' — retrying once');
                                await nap(SETTINGS.failRetryMs || 3000, ctl);
                                r = { wait: true };
                            } else {
                                log('ERR', 'signin: ' + r.error + ' — waiting for manual sign-in or RESUME');
                                holdForSignin(ctl);
                                r = { wait: true };
                            }
                        }
                        break;

                    case 'otp':
                        if (!T.otp) { await sleep(2000); r = { wait: true }; break; }
                        r = await stepOtp(cfg, ctl);
                        break;

                    case 'appointment':
                        if (!T.nav) { await sleep(2000); r = { wait: true }; break; }
                        r = await stepAppointmentCta();
                        break;

                    case 'nextstep':
                        if (!T.nav) { await sleep(2000); r = { wait: true }; break; }
                        r = await stepNextStep();
                        break;

                    case 'proceed':
                        if (!T.nav) { await sleep(2000); r = { wait: true }; break; }
                        r = await stepProceed();
                        break;

                    case 'upload':
                        if (!T.upload) {
                            // Auto-upload off: you upload with the ⬆ buttons; once every
                            // file is done the run confirms and moves on by itself.
                            reconcileWithSite();
                            if (uploadState().allDone) { r = await stepUpload(cfg, ctl); break; }
                            emitUploadState();
                            await nap(2500, ctl); r = { wait: true }; break;
                        }
                        r = await stepUpload(cfg, ctl);
                        break;

                    case 'confirm':
                        r = await stepConfirmModal();
                        break;

                    case 'mission':
                        if (!T.mission) { await sleep(2500); r = { wait: true }; break; }
                        r = await stepMission(cfg);
                        break;

                    case 'slot': {
                        if (!T.slot) { await sleep(2500); r = { wait: true }; break; }
                        // Status is informational — never let it block the loop.
                        API.checkStatus().then(s => { if (s.success) emit('status', s.status); }).catch(() => {});
                        const rr = await roundRobinDates(cfg, ctl);
                        if (!rr.success) throw new Error(rr.error || 'Round-robin ended');
                        emit('stage', { step: 'payment', msg: 'Reserved — waiting for the payment gateway…', index: STAGE_ORDER.indexOf('payment') });
                        // The site fires payment init right after a reservation.
                        await waitFor(() => BUS.S.lastPayment, 60000, 300);
                        return { success: true, stage: 'reserved', appointmentDate: rr.appointmentDate, payment: BUS.S.lastPayment };
                    }

                    default:
                        // Unknown page: could be a slow render or you navigated away.
                        // v17: never gives up — keeps watching for a known step.
                        if (stuck === 5 || (stuck > 5 && stuck % 100 === 0)) log('WARN', 'Page not recognised — open the IVAC appointment flow (still watching)');
                        await sleep(1200);
                        r = { wait: true };
                }

                if (r.error) {
                    // A missing button is usually a mid-render race, so retry a few
                    // times before treating it as fatal. `fatal` means the site gave a
                    // definitive no (e.g. it rejected a webfile twice) — retrying that
                    // just wastes your session, so stop and say why.
                    log(r.fatal ? 'ERR' : 'WARN', stage + ': ' + r.error + (r.fatal ? '' : ' — retrying in ' + Math.round((SETTINGS.failRetryMs || 3000) / 1000) + 's'));
                    if (r.fatal) throw new Error(stage + ': ' + r.error);
                    // v17: no "too many errors" stop — a failed step after login keeps
                    // retrying by itself (every 3 s) until it works or you press STOP.
                    await nap(SETTINGS.failRetryMs || 3000, ctl);
                }
                await sleep(250);
            }
        } catch (err) {
            emit('error', { message: err.message });
            return { success: false, error: err.message };
        } finally {
            if (DOM.flow === ctl) DOM.flow = null;
            BUS.S.domRunning = false;
            BUS.PAUSE.on = false; BUS.PAUSE.until = 0;
            stopSigninWatch();
            stopDismisser();
        }
    }

    // ==================================================================
    //  v17: SIGN-IN HOLD
    //  Login is never retried by itself. When the one automatic attempt did not
    //  get through, the run pauses ('signin') with a Bangla alert and waits:
    //    • sign in on the page yourself → the watcher sees the page move on
    //      (OTP / inside) and resumes the run automatically
    //    • press RESUME → exactly one more automatic sign-in attempt
    // ==================================================================
    let signinWatch = null;
    function stopSigninWatch() { if (signinWatch) { clearInterval(signinWatch); signinWatch = null; } }
    function holdForSignin(ctl) {
        ctl.signinHold = true;
        checkpoint(ctl);
        alertOnce('signin_failed', null, 20000);
        if (!BUS.PAUSE.on) BUS.pause('signin', { auto: true });
        stopSigninWatch();
        signinWatch = setInterval(() => {
            if (!BUS.PAUSE.on || BUS.PAUSE.reason !== 'signin' || !DOM.flow) { stopSigninWatch(); return; }
            const st = detectStage();
            if (st !== 'signin' && st !== 'unknown') {
                log('OK', 'Signed in on the page — continuing');
                stopSigninWatch();
                BUS.resume('signed in on the page');
            }
        }, 1500);
    }

    // ==================================================================
    //  RPC VERBS  (registered onto the bus, dispatched by page.js)
    // ==================================================================
    BUS.actions.detectStage = async () => detectStage();

    BUS.actions.startFlow = async (cfg) => {
        if (DOM.flow) return { started: false, error: 'Flow already running' };
        runDomFlow(cfg);                    // fire-and-forget; streams events
        return { started: true, mode: 'dom' };
    };

    BUS.actions.stopDomFlow = async () => {
        if (DOM.flow) {
            DOM.flow.aborted = true;
            if (DOM.flow.otpResolver) DOM.flow.otpResolver('');
        }
        stopDismisser();
        return { ok: true };
    };

    BUS.actions.submitOtp = async (data) => {
        const code = norm((data && data.code) || '');
        if (!/^\d{6}$/.test(code)) return { ok: false, error: 'OTP must be 6 digits' };
        if (DOM.flow && DOM.flow.otpResolver) {
            DOM.flow.otpResolver(code);
            return { ok: true, via: 'flow' };
        }
        if (DOM.flow) { DOM.flow.otp = code; DOM.flow.otpAt = Date.now(); return { ok: true, via: 'queued' }; }
        // No flow running — type it straight into the page if the boxes are up.
        if (document.querySelector(SEL.otpFirst)) {
            await fillOtp(code);
            const b = byText(SEL.verifyOtpBtn);
            if (b) realClick(b);
            return { ok: true, via: 'dom' };
        }
        return { ok: false, error: 'Not awaiting OTP' };
    };

    BUS.actions.setFiles = async (data) => {
        DOM.files = ((data && data.files) || []).slice(0, MAX_FILES);
        // A re-queue means the list changed (a file added, replaced or removed), so
        // forget what was sent — except names still in the list keep their accepted
        // flag, otherwise re-adding a third applicant mid-run would re-upload the
        // first two.
        const keep = {};
        DOM.files.forEach(f => { if (DOM.sent[f.name]) keep[f.name] = true; });
        DOM.sent = keep;
        DOM.fails = {};
        Object.keys(DOM.unverified).forEach(n => { if (!keep[n]) delete DOM.unverified[n]; });
        DOM.uploaded = Object.keys(DOM.sent).length;
        log('INFO', DOM.files.length + ' PDF(s) queued for upload' +
                    (DOM.files.length ? ' — ' + DOM.files[0].name + ' first (primary)' : ''));
        if (uploadZone() || applicantCount() != null) reconcileWithSite();
        emitUploadState();
        return { ok: true, count: DOM.files.length, alreadySent: DOM.uploaded };
    };

    // ---- manual ⬆ upload of ONE file (emergency button in the panel) ----
    BUS.actions.uploadFile = async (data) => {
        const q = uploadQueue();
        const f = q.find(x => x.name === (data && data.name)) ||
                  (data && data.slot != null ? q[data.slot] : null);
        if (!f) return { ok: false, notQueued: true, error: 'File is not in the queue', state: uploadState() };
        if (!uploadZone() && applicantCount() == null) {
            return { ok: false, error: 'Open the webfile upload page first', state: uploadState() };
        }
        reconcileWithSite();
        if (DOM.sent[f.name] && !DOM.unverified[f.name]) return { ok: true, already: true, state: uploadState() };
        // A manual press always gets a fresh try, even after the auto tries ran out.
        DOM.fails[f.name] = 0;
        if (DOM.unverified[f.name]) { delete DOM.sent[f.name]; delete DOM.unverified[f.name]; }
        const r = await withUploadLock(() => uploadOne(f, 'manual'));
        const st = uploadState();
        if (r.ok) {
            // The run was waiting for this → let it continue if nothing else is stuck.
            const stuck = q.some(x => !DOM.sent[x.name] && (DOM.fails[x.name] || 0) >= UP_TRIES);
            if (BUS.PAUSE.on && BUS.PAUSE.reason === 'upload' && !stuck) BUS.resume('manual upload');
            if (st.allDone) emit('uploadsComplete', { count: st.count, total: q.length, manual: true });
        }
        return Object.assign({}, r, { state: st });
    };

    BUS.actions.getUploadState = async () => { reconcileWithSite(); return uploadState(); };

    // ---- manual "Book slot" (MANUAL tab) ---------------------------------
    // One polite attempt per press: scan the calendar, take the preferred dates
    // first, and try the NEXT available date each time you press (it rotates).
    let manualIdx = 0;
    BUS.actions.manualSlot = async (data) => {
        if (DOM.flow && !BUS.PAUSE.on) return { ok: false, busy: true, error: 'A run is active — pause or stop it first' };
        if (!calendarGrid() || !byText(SEL.continueBookingBtn)) return { ok: false, error: 'Open the slot booking (calendar) page first' };
        const cfg = (data && data.cfg) || {};
        if (cfg.settings) BUS.applySettings(cfg.settings);
        let targets = await scanAvailableDates(cfg.scanMonths || 2);
        const pref = cfg.preferredDates || [];
        if (pref.length) targets = targets.filter(t => pref.includes(t.iso))
            .sort((x, y) => pref.indexOf(x.iso) - pref.indexOf(y.iso))   // priority order
            .concat(targets.filter(t => !pref.includes(t.iso)));
        emit('dates', { dates: targets.map(t => t.iso) });
        if (!targets.length) return { ok: false, empty: true, error: 'No bookable date on the calendar right now' };
        const t = targets[manualIdx % targets.length];
        manualIdx++;
        emit('attempt', { attempt: manualIdx, date: t.iso, index: (manualIdx - 1) % targets.length + 1, total: targets.length, manual: true });
        log('INFO', '[manual] Trying ' + t.iso);
        const r = await attemptDate(t, { aborted: false });
        if (r.reserved) {
            log('OK', '[manual] RESERVED ' + t.iso);
            emit('reserved', { reservationId: r.reservationId || null, appointmentDate: t.iso, ttl: r.ttl || null });
            return { ok: true, reserved: true, date: t.iso };
        }
        const why = r.full ? 'FULL' : r.rateLimited ? 'rate-limited (429) — wait a bit' : r.skipped ? r.reason : (r.error || 'not reserved');
        log(r.full ? 'INFO' : 'WARN', '[manual] ' + t.iso + ': ' + why);
        return { ok: false, date: t.iso, full: !!r.full, rateLimited: !!r.rateLimited, error: why, next: targets[manualIdx % targets.length].iso };
    };

    BUS.actions.scanDates = async (data) => {
        if (!calendarGrid()) return { success: false, error: 'No calendar on this page' };
        const dates = await scanAvailableDates((data && data.months) || 2);
        return { success: true, dates: dates.map(d => d.iso), month: currentMonthYear() };
    };

    BUS.actions.dismissPopups = async () => ({ ok: closeAnyNotice() });

    // Live edits while paused (v15): RESUME pushes the popup's current fields so a
    // run paused for missing credentials / a new preferred date / a slower gap
    // continues with the new values instead of needing a restart.
    BUS.actions.patchCfg = async (patch) => {
        if (!DOM.flow || !DOM.cfg || !patch) return { ok: false };
        ['phone', 'password', 'mission', 'ivacCenter', 'preferredDates', 'scanMonths', 'toggles']
            .forEach(k => { if (patch[k] != null) DOM.cfg[k] = patch[k]; });
        if (patch.settings) BUS.applySettings(patch.settings);
        return { ok: true };
    };

    BUS.actions.domStep = async (data) => {
        // Run exactly one step by name — handy for debugging from the popup.
        const cfg = (data && data.cfg) || {};
        switch (data && data.step) {
            case 'signin':  return stepSignIn(cfg, null);      // MANUAL tab: one press = one attempt
            case 'nextstep': return stepNextStep();
            case 'proceed': return stepProceed();
            case 'appointment': return stepAppointmentCta();
            case 'upload':  return stepUpload(cfg, null);
            case 'confirm': return stepConfirmModal();
            case 'mission': return stepMission(cfg);
            default: return { done: false, error: 'Unknown step' };
        }
    };

    log('OK', 'DOM driver ready');
    console.log('[IVAC Visa Kit] dom.js ready — stage:', detectStage());
})();
