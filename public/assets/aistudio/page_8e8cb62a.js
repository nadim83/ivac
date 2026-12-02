// page.js — IVAC Visa Kit MAIN-world API engine + shared bus.
//
// Injected directly into the page's MAIN world by the browser via the manifest
// `"world": "MAIN"` content-script declaration. Two reasons it must live here
// rather than being injected as an inline <script> from content.js:
//   1. It runs on the page's own origin (https://appointment.ivacbd.com), so its
//      fetches match the API's CORS allow-origin. Calls OMIT cookies (credentials
//      'omit') to mirror the site's own non-credentialed API calls — auth is via
//      the Bearer token + the Turnstile 'c' token in the body, not a session
//      cookie. Sending cookies ('include') turns these into credentialed
//      cross-origin requests, which the API's CORS (no allow-credentials) blocks
//      with an opaque "Failed to fetch".
//   2. The IVAC site's Content Security Policy (script-src 'self', no
//      'unsafe-inline') BLOCKS inline <script> injection — declaring the file in
//      the manifest sidesteps CSP because the browser, not the page, injects it.
//
// LOADS FIRST. Publishes `window.__IVK__` — the shared bus that dom.js (the
// DOM/UI driver, loaded second) builds on:
//     emit/log        event stream out to the popup
//     sleep/waitFor   timing helpers
//     API             typed REST client (the fallback path)
//     turnstile       currentToken() / freshToken()
//     hooks           reserveResult / payment callbacks dom.js subscribes to
//     actions         extra RPC verbs dom.js registers
//     settings        live copy of the delays chosen in the popup
//
// Talks to the isolated-world bridge (content.js) purely via window.postMessage.

(function () {
    if (window.__ivkAutomatorLoaded) return;
    window.__ivkAutomatorLoaded = true;

    const API_BASE = 'https://api.ivacbd.com';
    const PFX = '/iams/api/v1';
    const EP = {
        signin:           PFX + '/auth/v2677-sign-in',
        verifyOtp:        PFX + '/otp/verifySigninOtp',
        fileSlotStatus:   PFX + '/file/file-confirmation-and-slot-status',
        appointment:      PFX + '/appointment',
        uploadFile:       PFX + '/file/upload_file_v2232',
        overview:         PFX + '/file/over-view-v566',
        highCommissions:  PFX + '/high-commissions',
        ivacCenters:      PFX + '/ivac-centers/',                 // + commissionId
        setBookingConfig: PFX + '/appointment/appointment-booking-config',
        getBookingConfig: PFX + '/appointment/get-booking-config',
        reserveSlot:      (id) => PFX + '/slots/' + id + '/reserve-slot'
    };

    // ---- shared mutable state --------------------------------------
    const S = {
        authToken: null,      // Bearer token captured from signin or observed traffic
        requestId: null,      // from signin, needed for OTP verify
        phone: null,
        flow: null,           // active API-only flow controller
        lastReserve: null,    // last observed reserve-slot response
        lastPayment: null     // last captured webview_url
    };

    // Delays the popup can tune. roundRobinDelay is the headline one: the spec is
    // "check all available dates round-robin, one attempt every 20s".
    const SETTINGS = {
        roundRobinDelay: 20000,   // gap between two date attempts
        rateLimitDelay: 25000,    // extra backoff after an HTTP 429
        stepDelay: 700,           // pause between UI steps so React can re-render
        retries: 999999,
        minGap: 8000,             // POLITE floor — never fire two reserve calls closer than this
        maxBackoff: 300000,       // POLITE cap — exponential backoff never waits longer than 5 min
        cooldownAfter429: 4,      // this many 429s in a row → automatic cool-down pause
        cooldownMs: 180000,       // length of that cool-down (3 min)
        uploadRetryBase: 3000,    // site busy on a webfile → wait 3 s before the next try
        failRetryMs: 3000         // any other step that fails (sign-in, OTP, next step…) → retry after 3 s
    };

    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    // Poll `fn` until it returns something truthy. Resolves with that value, or
    // null on timeout — callers decide whether a timeout is fatal.
    async function waitFor(fn, timeout, interval) {
        const deadline = Date.now() + (timeout || 10000);
        const step = interval || 150;
        for (;;) {
            let v = null;
            try { v = fn(); } catch (e) { v = null; }
            if (v) return v;
            if (Date.now() >= deadline) return null;
            await sleep(step);
        }
    }

    // ==================================================================
    //  POLITE REQUEST HANDLING  (v15)
    //  One place that decides how long to wait before the next request:
    //    • never below SETTINGS.minGap, whatever the popup says
    //    • ±15% jitter so attempts don't land on an exact metronome
    //    • 429 → exponential backoff (rateLimitDelay × 2^n), honouring Retry-After
    //    • network / 5xx errors → linear slow-down
    //    • empty calendar → the gap stretches up to 4× instead of re-polling hard
    //    • N×429 in a row → automatic cool-down pause (with a Bangla alert)
    // ==================================================================
    const POLITE = {
        streak429: 0, streakErr: 0, emptyStreak: 0, retryAfter: 0, total: 0,
        note(kind, info) {
            this.total++;
            if (kind === '429') {
                this.streak429++; this.streakErr = 0;
                if (info && info.retryAfterMs) this.retryAfter = info.retryAfterMs;
            } else if (kind === 'error') {
                this.streakErr++;
            } else if (kind === 'empty') {
                this.emptyStreak++;
            } else {                       // ok / full / skipped → the server is answering normally
                this.streak429 = 0; this.streakErr = 0; this.emptyStreak = 0; this.retryAfter = 0;
            }
        },
        jitter(ms) { return Math.round(ms * (0.85 + Math.random() * 0.3)); },
        // v15.5: slot checks run on a FIXED beat — exactly the round-robin gap
        // (20 s by default) after a FULL / error / empty calendar. Only a 429
        // ("too many requests" from the server) waits longer, because hitting the
        // site again in 20 s after a 429 just earns another 429.
        gap(kind) {
            const base = Math.max(Number(SETTINGS.roundRobinDelay) || 20000, SETTINGS.minGap);
            // v15.6: a single 429 keeps the normal beat (no extra wait). Only when
            // 429s REPEAT does it back off: 2nd → rateLimitDelay, 3rd → ×2, 4th → cool-down.
            if (kind === '429' && this.streak429 >= 2) {
                const exp = (Number(SETTINGS.rateLimitDelay) || 25000) * Math.pow(2, this.streak429 - 2);
                return Math.min(Math.max(exp, base, this.retryAfter || 0), SETTINGS.maxBackoff);
            }
            return base;
        },
        needsCooldown() { return this.streak429 >= (SETTINGS.cooldownAfter429 || 4); },
        reset() { this.streak429 = 0; this.streakErr = 0; this.emptyStreak = 0; this.retryAfter = 0; }
    };

    // ==================================================================
    //  PAUSE  (v15) — manual from the popup, or automatic (cool-down,
    //  Turnstile needs a human, session lost…). Every engine loop calls
    //  gate(ctl) between steps and nap() instead of a bare sleep, so a pause
    //  takes effect within ~¼ s and the run continues from the same spot.
    // ==================================================================
    const PAUSE = { on: false, reason: '', auto: false, until: 0, since: 0 };
    function pause(reason, opts) {
        opts = opts || {};
        PAUSE.on = true; PAUSE.reason = reason || 'manual'; PAUSE.auto = !!opts.auto;
        PAUSE.until = opts.ms ? Date.now() + opts.ms : 0; PAUSE.since = Date.now();
        emit('paused', { reason: PAUSE.reason, auto: PAUSE.auto, until: PAUSE.until, detail: opts.detail || '' });
        log('WARN', 'Paused (' + PAUSE.reason + ')' + (PAUSE.until ? ' for ' + Math.round(opts.ms / 1000) + 's' : ' — press RESUME'));
    }
    function resume(by) {
        if (!PAUSE.on) return false;
        PAUSE.on = false; PAUSE.until = 0;
        emit('resumed', { by: by || 'user', reason: PAUSE.reason });
        log('OK', 'Resumed' + (by ? ' (' + by + ')' : ''));
        return true;
    }
    async function gate(ctl) {
        while (PAUSE.on && !(ctl && ctl.aborted)) {
            if (PAUSE.until && Date.now() >= PAUSE.until) { resume('cool-down over'); break; }
            await sleep(250);
        }
    }
    // Interruptible, pause-aware sleep: returns early on abort, and the clock
    // stops while paused.
    async function nap(ms, ctl) {
        let left = ms;
        while (left > 0) {
            if (ctl && ctl.aborted) return;
            if (PAUSE.on) { await gate(ctl); continue; }
            const step = Math.min(250, left);
            await sleep(step);
            left -= step;
        }
    }

    // ---- event + rpc plumbing (page -> content script) ------------
    function emit(type, payload) {
        window.postMessage({ __ivk: 'evt', type, payload }, '*');
    }
    function log(kind, message, extra) {
        emit('log', { kind, message, extra: extra || null, ts: Date.now() });
    }

    // ==================================================================
    //  fetch / XHR INTERCEPTION  (network monitor + token + payment capture)
    // ==================================================================
    function inspectRequest(url, method, headers, bodyText) {
        try {
            // capture Bearer token the real page attaches to its own calls
            if (headers) {
                const auth = headers['authorization'] || headers['Authorization'];
                if (auth && /^Bearer /.test(auth)) S.authToken = auth.replace(/^Bearer /, '');
            }
            // capture turnstile 'c' token from any request body that carries it
            if (bodyText && bodyText.indexOf('"c"') !== -1) {
                try {
                    const j = JSON.parse(bodyText);
                    if (j && typeof j.c === 'string' && j.c.length > 20) {
                        emit('turnstile', { token: j.c });
                    }
                } catch (e) {}
            }
        } catch (e) {}
    }

    let last401 = 0;
    function inspectResponse(url, status, respText, retryAfterHdr) {
        // ---- session watchdog: the API stopped accepting our Bearer token ----
        if (status === 401 && url.indexOf('sign-in') === -1 && url.indexOf('verifySigninOtp') === -1 &&
            Date.now() - last401 > 15000) {
            last401 = Date.now();
            S.authToken = null;
            emit('sessionExpired', { url: url.replace(API_BASE, ''), at: Date.now() });
            log('WARN', 'Session expired (401) — the run will sign in again');
        }
        if (!respText) {
            if (url.indexOf('upload_file') !== -1 && status >= 400) {
                log('ERR', 'Webfile upload HTTP ' + status);
                fire('uploadResult', { error: 'site busy (HTTP ' + status + ')', at: Date.now() });
            }
            return;
        }

        // ---- payment gateway (step 12) --------------------------------
        // Ground truth (response.png):
        //   { data: { webview_url: "https://checkout.dgpay.net/payment/payment-methods?data=..." },
        //     statusCode: 201, message: "Initiated" }
        // Captured by shape, not by endpoint, so it survives an endpoint rename.
        if (respText.indexOf('webview_url') !== -1 || respText.indexOf('checkout.dgpay.net') !== -1) {
            let u = null;
            try { u = JSON.parse(respText); } catch (e) {}
            const wv = (u && u.data && u.data.webview_url) ||
                       (respText.match(/https?:\/\/[^"'\s\\]*dgpay[^"'\s\\]*/) || [])[0] || null;
            if (wv && wv !== S.lastPayment) {
                S.lastPayment = wv;
                log('PAY', 'Payment gateway captured');
                emit('payment', { webview_url: wv, source: url });
                fire('payment', { webview_url: wv });
            }
        }

        // ---- webfile upload outcome ----------------------------------
        // Ground truth (ivac-api-logs.json entry 6):
        //   request  { files: {type:"File", name:"BGDCV146AA26DA010125.pdf", size:303739,
        //                     mime:"application/pdf"}, isPrimary: "true" }
        //   response { data: { overview: { applicationId, fullName, primary:true,
        //                                  visaType, commissionName, … }, error: [] } }
        // The server — not the page — decides primary vs. additional, so this is the
        // only authoritative answer about which slot a file landed in.
        if (url.indexOf('upload_file') !== -1) {
            let j = null;
            try { j = JSON.parse(respText); } catch (e) {}
            const ov = j && j.data && j.data.overview;
            if (ov) {
                const out = {
                    fullName: ov.fullName || null,
                    primary: !!ov.primary,
                    applicationId: ov.applicationId || null,
                    visaType: ov.visaType || null,
                    commissionName: ov.commissionName || null,
                    at: Date.now()
                };
                S.lastUpload = out;
                log('OK', 'Webfile accepted: ' + (out.fullName || '?') +
                          (out.primary ? ' (primary)' : ' (additional)'));
                emit('upload', out);
                fire('uploadResult', out);
            } else if (j && j.successFlag === false) {
                log('ERR', 'Webfile rejected: ' + (j.message || 'unknown reason'));
                emit('upload', { error: j.message || 'rejected' });
                fire('uploadResult', { error: j.message || 'rejected by the site', at: Date.now() });
            } else if (status >= 400) {
                // Site busy / gateway error — tell the uploader now instead of a 60 s wait.
                log('ERR', 'Webfile upload HTTP ' + status);
                fire('uploadResult', { error: 'site busy (HTTP ' + status + ')', at: Date.now() });
            }
        }

        // ---- reserve-slot outcome ------------------------------------
        // Lets the DOM driver learn what the *page's own* Continue Booking click
        // produced: reservationId / FULL / 429. Shapes from ivac-api-logs.json.
        if (url.indexOf('reserve-slot') !== -1) {
            let j = null;
            try { j = JSON.parse(respText); } catch (e) {}
            if (!j) j = { message: String(respText || '').slice(0, 200) };   // still report it
            if (j) {
                let ra = parseFloat(retryAfterHdr);
                const d = j.data || {};
                const st = String(j.status || d.status || '').toUpperCase();
                const isFull = st === 'FULL' || /\b(full|fully booked|no (available )?slot|not available)\b|temporarily held|held by users|completing payment|check back shortly/i.test(String(j.message || d.message || ''));
                if (isFull) j.status = 'FULL';
                const out = {
                    reservationId: j.reservationId || d.reservationId || null,
                    full: isFull,
                    // FULL wins: the site may answer a full date with a 429 code,
                    // which must not trigger the rate-limit backoff.
                    rateLimited: j.status !== 'FULL' && (j.code === 429 || j.http_status === 429 || status === 429),
                    retryAfterMs: isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 600000) : 0,
                    serverError: status >= 500,
                    appointmentDate: j.appointmentDate || null,
                    ttl: j.reserveTtlSeconds || null,
                    message: j.message || null,
                    at: Date.now()
                };
                S.lastReserve = out;
                emit('slotResult', out);
                fire('reserveResult', out);
            }
        }

        // ---- session tokens ------------------------------------------
        try {
            const j = JSON.parse(respText);
            if (j && j.data) {
                if (j.data.accessToken) S.authToken = j.data.accessToken;
                if (j.data.requestId) S.requestId = j.data.requestId;
            }
        } catch (e) {}
    }

    function isIvac(url) {
        return typeof url === 'string' && url.indexOf('ivacbd.com') !== -1;
    }

    // -- patch fetch --
    const _fetch = window.fetch;
    window.fetch = async function (input, init) {
        const url = (typeof input === 'string') ? input : (input && input.url) || '';
        const method = (init && init.method) || (input && input.method) || 'GET';
        let headers = {};
        try {
            const h = (init && init.headers) || (input && input.headers);
            if (h) {
                if (h.forEach) h.forEach((v, k) => headers[k.toLowerCase()] = v);
                else headers = Object.keys(h).reduce((a, k) => (a[k.toLowerCase()] = h[k], a), {});
            }
        } catch (e) {}
        const bodyText = (init && typeof init.body === 'string') ? init.body : null;
        if (isIvac(url)) inspectRequest(url, method, headers, bodyText);

        const res = await _fetch.apply(this, arguments);
        if (isIvac(url)) {
            try {
                const clone = res.clone();
                const txt = await clone.text();
                log('NET', method + ' ' + url.replace(API_BASE, '') + '  ' + res.status, { status: res.status });
                inspectResponse(url, res.status, txt, res.headers && res.headers.get('retry-after'));
            } catch (e) {}
        }
        return res;
    };

    // -- patch XHR --
    const _open = XMLHttpRequest.prototype.open;
    const _send = XMLHttpRequest.prototype.send;
    const _setHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.open = function (method, url) {
        this.__ivk = { method, url, headers: {} };
        return _open.apply(this, arguments);
    };
    XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
        if (this.__ivk) this.__ivk.headers[String(k).toLowerCase()] = v;
        return _setHeader.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
        const info = this.__ivk;
        if (info && isIvac(info.url)) {
            inspectRequest(info.url, info.method, info.headers, typeof body === 'string' ? body : null);
            this.addEventListener('load', () => {
                try {
                    log('NET', info.method + ' ' + info.url.replace(API_BASE, '') + '  ' + this.status, { status: this.status });
                    // v15.5.1: api.ivacbd.com does not expose Retry-After to the page, and
                    // asking for a hidden header makes Chrome log "Refused to get unsafe
                    // header" on every request. So only read it on the replies that use it
                    // (reserve-slot / webfile upload), and only if the server lists it.
                    let ra = null;
                    if (/reserve-slot|upload_file/.test(info.url)) {
                        try {
                            const exposed = this.getAllResponseHeaders() || '';
                            if (/^retry-after:/im.test(exposed)) ra = this.getResponseHeader('retry-after');
                        } catch (e) {}
                    }
                    // v15.6: responseText THROWS when the site asks for responseType 'json'
                    // (axios/XHR) — that silently hid every FULL answer and made the run
                    // wait ~30 s. Read the body in whatever form it came.
                    let body = null;
                    try {
                        const rt = this.responseType;
                        if (rt === '' || rt === 'text') body = this.responseText;
                        else if (rt === 'json') body = this.response == null ? null : JSON.stringify(this.response);
                    } catch (e) { body = null; }
                    inspectResponse(info.url, this.status, body, ra);
                } catch (e) {}
            });
        }
        return _send.apply(this, arguments);
    };

    // ==================================================================
    //  LOW-LEVEL API HELPERS  (use page-origin fetch)
    // ==================================================================
    function authHeaders(extra) {
        const h = Object.assign({ 'Content-Type': 'application/json', 'Accept': 'application/json' }, extra || {});
        if (S.authToken) h['Authorization'] = 'Bearer ' + S.authToken;
        return h;
    }
    // A cross-origin fetch that never receives a response rejects with an opaque
    // "TypeError: Failed to fetch". Wrap it so the popup shows *why* (CORS / CSP /
    // unreachable) instead of that dead-end string.
    async function rawFetch(url, opts) {
        try {
            return await _fetch(url, opts);
        } catch (e) {
            const where = url.replace(API_BASE, '') || url;
            throw new Error(
                'Network/CORS error reaching ' + where +
                ' — blocked before any response (CORS policy, connect-src CSP, or server unreachable). [' +
                ((e && e.message) || e) + ']'
            );
        }
    }
    async function apiPost(ep, body, opts) {
        const r = await rawFetch(API_BASE + ep, {
            method: 'POST', headers: authHeaders((opts || {}).headers),
            body: body == null ? undefined : JSON.stringify(body),
            credentials: 'omit'
        });
        const j = await r.json().catch(() => ({}));
        return { http: r.status, json: j, retryAfter: r.headers && r.headers.get('retry-after') };
    }
    async function apiGet(ep) {
        const r = await rawFetch(API_BASE + ep, { method: 'GET', headers: authHeaders(), credentials: 'omit' });
        const j = await r.json().catch(() => ({}));
        return { http: r.status, json: j };
    }

    // ==================================================================
    //  CLOUDFLARE TURNSTILE
    // ==================================================================
    // Spec (`all about .txt`): every protected step renders
    //   <input type="hidden" name="cf-turnstile-response" id="cf-chl-widget-XXXX_response">
    // Several may exist at once (one per mounted widget) — the live one is the
    // last with a value.
    function tokenInput() {
        const list = document.querySelectorAll('input[name="cf-turnstile-response"], [id*="cf-chl-widget"][id$="_response"]');
        let best = null;
        list.forEach(el => { if (el && el.value) best = el; });
        return best || list[list.length - 1] || null;
    }
    function currentToken() {
        const el = tokenInput();
        return el && el.value ? el.value : null;
    }
    // Force a brand-new token (they are single-use); resolve when a fresh value
    // appears. Falls back to whatever is there so a caller is never blocked.
    async function freshToken(timeout) {
        timeout = timeout || 15000;
        const prev = currentToken();
        try { if (window.turnstile && window.turnstile.reset) window.turnstile.reset(); } catch (e) {}
        const start = Date.now();
        while (Date.now() - start < timeout) {
            const v = currentToken();
            if (v && v !== prev && v.length > 20) return v;
            await sleep(200);
        }
        return currentToken();
    }

    // ==================================================================
    //  TYPED API  (returns {success, ...})   — the FALLBACK path
    // ==================================================================
    const API = {
        async signIn({ phone, password, c }) {
            S.phone = phone;
            const token = c || currentToken();
            const { json } = await apiPost(EP.signin, { phone, password, c: token });
            if (json.successFlag && json.data && json.data.accessToken) {
                S.authToken = json.data.accessToken;
                S.requestId = json.data.requestId;
                return { success: true, requestId: json.data.requestId, userId: json.data.userId };
            }
            return { success: false, error: json.message || 'Sign-in failed', code: json.code };
        },

        async verifyOtp({ requestId, phone, code, otpChannel }) {
            const { json } = await apiPost(EP.verifyOtp, {
                requestId: requestId || S.requestId,
                phone: phone || S.phone,
                code,
                otpChannel: otpChannel || 'PHONE'
            });
            if (json.successFlag && json.data && json.data.verified) {
                return { success: true, verified: true, expiresAt: json.data.expiresAt };
            }
            return { success: false, error: json.message || 'OTP verification failed' };
        },

        async checkStatus() {
            const { json } = await apiGet(EP.fileSlotStatus);
            if (json.successFlag) return { success: true, status: json.data };
            return { success: false, error: json.message || 'Status check failed' };
        },

        async initAppointment() {
            const { json } = await apiPost(EP.appointment, null);
            return { success: !!json.successFlag, data: json.data };
        },

        async overview() {
            const { json } = await apiPost(EP.overview, null);
            if (json.successFlag) return { success: true, applicants: json.data || [] };
            return { success: false, error: json.message || 'Overview failed', code: json.code };
        },

        async highCommissions() {
            const { json } = await apiGet(EP.highCommissions);
            if (json.successFlag) return { success: true, missions: json.data || [] };
            return { success: false, error: json.message || 'High commissions failed' };
        },

        async ivacCenters({ commissionId }) {
            const { json } = await apiGet(EP.ivacCenters + commissionId);
            if (json.successFlag) return { success: true, centers: json.data || [] };
            return { success: false, error: json.message || 'IVAC centers failed' };
        },

        async setBookingConfig({ mission, ivacCenter }) {
            const { json } = await apiPost(EP.setBookingConfig, { mission, ivacCenter });
            if (json.successFlag) return { success: true };
            return { success: false, error: json.message || 'Set booking config failed' };
        },

        async getBookingConfig() {
            const { json } = await apiGet(EP.getBookingConfig);
            if (json.successFlag && json.data) return { success: true, config: json.data };
            return { success: false, error: json.message || 'Get booking config failed' };
        },

        // Single reserve attempt for one date with a fresh turnstile token.
        async reserveSlot({ appointmentId, appointmentDate, c }) {
            const token = c || await freshToken();
            const { http, json, retryAfter } = await apiPost(EP.reserveSlot(appointmentId), { c: token, appointmentDate });
            // FULL first — the site may tag a full date with a 429 code too.
            if (json.status === 'FULL') {
                return { success: false, full: true, message: json.message, ttl: json.reserveTtlSeconds };
            }
            if (json.code === 429 || http === 429 || json.http_status === 429) {
                const ra = parseFloat(retryAfter);
                return { success: false, rateLimited: true, message: json.message,
                         retryAfterMs: isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 600000) : 0 };
            }
            if (http >= 500) return { success: false, error: 'Server busy (' + http + ')', serverError: true };
            if (json.reservationId) {
                return { success: true, reservationId: json.reservationId, appointmentDate, ttl: json.reserveTtlSeconds };
            }
            return { success: false, error: json.message || ('Unexpected reserve response (' + http + ')'), raw: json };
        }
    };

    // ==================================================================
    //  SHARED BUS  — published before dom.js runs
    // ==================================================================
    const hooks = { reserveResult: [], payment: [] };
    function fire(name, payload) {
        (hooks[name] || []).forEach(fn => { try { fn(payload); } catch (e) {} });
    }

    const BUS = {
        version: '19.1.0',
        API, S, SETTINGS, EP, API_BASE,
        emit, log, sleep, waitFor,
        POLITE, PAUSE, pause, resume, gate, nap,
        currentToken, freshToken, tokenInput,
        actions: {},                                   // dom.js registers RPC verbs here
        on(name, fn) { (hooks[name] = hooks[name] || []).push(fn); },
        off(name, fn) { hooks[name] = (hooks[name] || []).filter(f => f !== fn); },
        applySettings(s) { Object.assign(SETTINGS, s || {}); }
    };
    window.__IVK__ = BUS;

    // ==================================================================
    //  API-ONLY ORCHESTRATOR  (fallback / headless mode)
    //  Round-robins every available date, one attempt per roundRobinDelay tick.
    // ==================================================================
    function waitForOtp(controller) {
        return new Promise((resolve) => { controller.otpResolver = resolve; });
    }

    async function runApiFlow(cfg) {
        cfg = cfg || {};
        const controller = { aborted: false, otpResolver: null };
        S.flow = controller;
        BUS.applySettings(cfg.settings);
        const stopIfAborted = () => { if (controller.aborted) throw new Error('Stopped by user'); };

        try {
            // -- 1. authenticate (skip if page already has a token) ------
            if (!S.authToken && cfg.phone && cfg.password) {
                emit('stage', { step: 'signin', msg: 'Signing in (API)…' });
                const c = cfg.turnstileToken || await freshToken();
                const r = await API.signIn({ phone: cfg.phone, password: cfg.password, c });
                if (!r.success) throw new Error('Sign-in: ' + r.error);
                log('OK', 'Signed in, OTP sent');
            } else if (S.authToken) {
                log('OK', 'Using existing session token');
            }
            stopIfAborted();

            // -- 2. OTP (only if we just signed in and got a requestId) --
            if (S.requestId && !cfg.skipOtp) {
                emit('stage', { step: 'otp', msg: 'Waiting for OTP…' });
                emit('awaitingOtp', { phone: S.phone });
                const otp = cfg.otp || await waitForOtp(controller);
                stopIfAborted();
                const v = await API.verifyOtp({ code: otp, otpChannel: cfg.otpChannel || 'PHONE' });
                if (!v.success) throw new Error('OTP: ' + v.error);
                log('OK', 'OTP verified');
            }
            stopIfAborted();

            // -- 3. status ----------------------------------------------
            const st = await API.checkStatus();
            if (st.success) {
                emit('status', st.status);
                log('INFO', 'Slot ' + (st.status.slotOpen ? 'OPEN' : 'closed') +
                            ', file ' + (st.status.fileUploadConfirmed ? 'confirmed' : 'not confirmed'));
            }

            // -- 4. best-effort appointment init + overview -------------
            await API.initAppointment().catch(() => {});
            await API.overview().catch(() => {});
            stopIfAborted();

            // -- 5. mission / center (only if provided) -----------------
            if (cfg.mission && cfg.ivacCenter) {
                emit('stage', { step: 'config', msg: 'Setting mission & center…' });
                const sc = await API.setBookingConfig({ mission: cfg.mission, ivacCenter: cfg.ivacCenter });
                if (!sc.success) log('WARN', 'Booking config: ' + sc.error);
            }

            // -- 6. booking config -> appointmentId + dates -------------
            const bc = await API.getBookingConfig();
            if (!bc.success) throw new Error('Booking config: ' + bc.error);
            const appointmentId = bc.config.appointmentId;
            let dates = (bc.config.appointmentDate || []).slice();
            if (cfg.preferredDates && cfg.preferredDates.length) {
                const pref = cfg.preferredDates.filter(d => dates.includes(d));
                dates = pref.concat(dates.filter(d => !pref.includes(d)));
            }
            emit('config', { appointmentId, dates, totalAmount: bc.config.totalAmount, slot: bc.config.appointmentSlot });
            log('INFO', 'appointmentId ' + appointmentId + ', ' + dates.length + ' date(s)');
            if (!appointmentId || dates.length === 0) throw new Error('No appointment id / dates available yet');

            // -- 7. ROUND ROBIN: one date per tick, 20s apart -----------
            emit('stage', { step: 'reserve', msg: 'Round-robin reserving…' });
            let attempt = 0, cycle = 0;
            while (!controller.aborted && attempt < SETTINGS.retries) {
                cycle++;
                // refresh the date list each cycle so newly-opened dates join in
                if (cycle > 1) {
                    const rc = await API.getBookingConfig().catch(() => null);
                    if (rc && rc.success && (rc.config.appointmentDate || []).length) {
                        const fresh = rc.config.appointmentDate;
                        const pref = (cfg.preferredDates || []).filter(d => fresh.includes(d));
                        dates = pref.concat(fresh.filter(d => !pref.includes(d)));
                        emit('config', { appointmentId, dates, totalAmount: rc.config.totalAmount });
                    }
                }
                for (let i = 0; i < dates.length; i++) {
                    const date = dates[i];
                    await gate(controller);
                    stopIfAborted();
                    attempt++;
                    emit('attempt', { attempt, date, cycle, index: i + 1, total: dates.length });
                    const r = await API.reserveSlot({ appointmentId, appointmentDate: date });
                    emit('checkpoint', { mode: 'api', attempt, cycle, lastDate: date, dates, stage: 'slot' });
                    if (r.success) {
                        log('OK', 'RESERVED ' + date + ' (' + r.reservationId + ')');
                        emit('reserved', { reservationId: r.reservationId, appointmentDate: date, ttl: r.ttl });
                        emit('stage', { step: 'payment', msg: 'Reserved — awaiting payment gateway…' });
                        return { success: true, reservationId: r.reservationId, appointmentDate: date };
                    }
                    const kind = r.full ? 'full' : (r.rateLimited ? '429' : 'error');
                    POLITE.note(kind, r);
                    if (kind === '429' && POLITE.needsCooldown()) {
                        emit('alert', { code: 'cooldown', minutes: Math.round(SETTINGS.cooldownMs / 60000) });
                        pause('cooldown', { auto: true, ms: SETTINGS.cooldownMs });
                        POLITE.reset();
                        await gate(controller);
                        continue;
                    }
                    const w = POLITE.gap(kind);
                    if (kind === '429') log('WARN', '429 on ' + date + ' — polite backoff ' + Math.round(w / 1000) + 's');
                    else if (kind === 'full') log('INFO', date + ' FULL — next date in ' + Math.round(w / 1000) + 's');
                    else log('ERR', 'Reserve ' + date + ': ' + (r.error || 'unknown') + ' — retry in ' + Math.round(w / 1000) + 's');
                    emit('tick', { next: date, waitMs: w, reason: kind });
                    await nap(w, controller);
                }
            }
            throw new Error(controller.aborted ? 'Stopped by user' : 'Retry limit reached');
        } catch (err) {
            emit('error', { message: err.message });
            return { success: false, error: err.message };
        } finally {
            if (S.flow === controller) S.flow = null;
        }
    }

    // ==================================================================
    //  RPC DISPATCH  (content script -> page)
    // ==================================================================
    async function handle(action, data) {
        switch (action) {
            case 'ping':            return {
                ready: true,
                hasToken: !!S.authToken,
                hasTurnstile: !!currentToken(),
                token: currentToken(),
                running: !!S.flow || !!S.domRunning,
                paused: PAUSE.on, pauseReason: PAUSE.reason, pauseUntil: PAUSE.until,
                stage: (BUS.actions.detectStage ? await BUS.actions.detectStage() : null),
                url: location.href,
                version: BUS.version
            };
            case 'getToken':        return { token: currentToken() };
            case 'freshToken':      return { token: await freshToken() };
            case 'applySettings':   BUS.applySettings(data.settings); return { ok: true };
            case 'apiSignIn':       return API.signIn(data);
            case 'apiVerifyOtp':    return API.verifyOtp(data);
            case 'apiCheckStatus':  return API.checkStatus();
            case 'apiOverview':     return API.overview();
            case 'apiHighCommissions': return API.highCommissions();
            case 'apiIvacCenters':  return API.ivacCenters(data);
            case 'apiSetBookingConfig': return API.setBookingConfig(data);
            case 'apiGetBookingConfig': return API.getBookingConfig();
            case 'apiReserveSlot':  return API.reserveSlot(data);
            case 'startApiFlow':
                if (S.flow) return { started: false, error: 'Flow already running' };
                runApiFlow(data);            // fire-and-forget; streams events
                return { started: true };
            case 'submitOtp':
                // dom.js takes priority: it owns the on-page OTP boxes.
                if (BUS.actions.submitOtp) {
                    const r = await BUS.actions.submitOtp(data);
                    if (r && r.ok) return r;
                }
                if (S.flow && S.flow.otpResolver) { S.flow.otpResolver(data.code); return { ok: true }; }
                return { ok: false, error: 'Not awaiting OTP' };
            case 'pauseFlow':
                if (!S.flow && !S.domRunning) return { ok: false, error: 'Nothing is running' };
                // v17: a timed pause (watchdog rest) resumes by itself after `ms`.
                if (!PAUSE.on) {
                    const ms = Number(data && data.ms) || 0;
                    pause((data && data.reason) || 'manual', { auto: ms > 0, ms });
                }
                return { ok: true, paused: true };
            case 'resumeFlow':
                if (data && data.cfg) {
                    if (BUS.actions.patchCfg) await BUS.actions.patchCfg(data.cfg);
                    else if (data.cfg.settings) BUS.applySettings(data.cfg.settings);
                }
                return { ok: true, resumed: resume('user') };
            case 'stopFlow':
                PAUSE.on = false; PAUSE.until = 0;
                if (S.flow) { S.flow.aborted = true; if (S.flow.otpResolver) S.flow.otpResolver(''); }
                if (BUS.actions.stopDomFlow) await BUS.actions.stopDomFlow();
                return { ok: true };
            case 'exportSession': {
                // Read this (logged-in) page's storages + the live Bearer token so
                // the popup can copy the whole session. Runs in the page MAIN world.
                const dump = (st) => { const o = {}; try { for (let i = 0; i < st.length; i++) { const k = st.key(i); o[k] = st.getItem(k); } } catch (_) {} return o; };
                return {
                    origin: location.origin,
                    href: location.href,
                    token: S.authToken || null,
                    local: dump(window.localStorage),
                    session: dump(window.sessionStorage)
                };
            }
            case 'importSession': {
                // Restore a copied session into this page, then hand the token to
                // the engine so it is signed in without a reload race.
                const st = data || {};
                let n = 0;
                try { for (const [k, v] of Object.entries(st.local || {})) { localStorage.setItem(k, v); n++; } } catch (_) {}
                try { for (const [k, v] of Object.entries(st.session || {})) { sessionStorage.setItem(k, v); n++; } } catch (_) {}
                if (st.token) S.authToken = st.token;
                return { ok: true, n, origin: location.origin };
            }
            default:
                if (typeof BUS.actions[action] === 'function') return BUS.actions[action](data);
                throw new Error('Unknown action: ' + action);
        }
    }

    window.addEventListener('message', async (e) => {
        if (e.source !== window) return;
        const m = e.data;
        if (!m || m.__ivk !== 'req') return;
        try {
            const result = await handle(m.action, m.data || {});
            window.postMessage({ __ivk: 'res', id: m.id, ok: true, result }, '*');
        } catch (err) {
            window.postMessage({ __ivk: 'res', id: m.id, ok: false, error: err.message }, '*');
        }
    });

    // ---- watchdog heartbeat (v15) ------------------------------------
    // While a run is live the engine says "still alive" every 10 s. background.js
    // watches these; silence (frozen / crashed / navigated-away tab) triggers an
    // automatic recovery that resumes from the last checkpoint.
    setInterval(() => {
        if (!S.flow && !S.domRunning) return;
        emit('heartbeat', {
            ts: Date.now(),
            stage: S.stage || null, stageSince: S.stageSince || null,
            paused: PAUSE.on, pauseReason: PAUSE.reason,
            mode: S.flow ? 'api' : 'dom'
        });
    }, 10000);

    emit('ready', { hasToken: !!S.authToken, version: BUS.version });
    console.log('[IVAC Visa Kit] API engine + bus ready (MAIN world) v' + BUS.version);
})();
