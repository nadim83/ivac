// background.js — IVAC Visa Kit v19 service worker. Routes popup ⇄ page, records and
// COPIES the payment link, fires desktop notifications, and runs the phone OTP relay poll (auto-fill).

// config.js publishes self.VA_WORKER_URL — your Cloudflare worker (OTP relay).
importScripts('config.js');

// The OTP relay lives on the Cloudflare worker (routes /v1/otp/push and
// /v1/otp/poll). One source of truth — config.js — so nothing to keep in sync.
const OTP_BASE = self.VA_WORKER_URL;

const PAGE_ACTIONS = new Set([
    'ping',
    'getToken', 'freshToken', 'applySettings',
    'apiSignIn', 'apiVerifyOtp', 'apiCheckStatus', 'apiOverview',
    'apiHighCommissions', 'apiIvacCenters',
    'apiSetBookingConfig', 'apiGetBookingConfig', 'apiReserveSlot',
    'startApiFlow',
    'startFlow', 'stopFlow', 'stopDomFlow', 'submitOtp',
    'detectStage', 'setFiles', 'scanDates', 'dismissPopups', 'domStep',
    'pauseFlow', 'resumeFlow',
    'uploadFile', 'getUploadState', 'manualSlot'
]);

const TAB_MATCH = ['https://appointment.ivacbd.com/*', 'https://ivacbd.com/*'];

async function findTab() {
    const tabs = await chrome.tabs.query({ url: TAB_MATCH });
    if (!tabs.length) return null;
    // Prefer the active one so a background tab doesn't hijack the run.
    return tabs.find(t => t.active) || tabs[0];
}

async function forwardToTab(tabId, action, data, timeout) {
    try {
        const res = await chrome.tabs.sendMessage(tabId, { action, data, timeout });
        return res || { success: false, error: 'No response' };
    } catch (err) {
        return { success: false, error: 'Bridge unreachable (' + err.message + ')' };
    }
}

async function forwardToPage(action, data, timeout) {
    const tab = await findTab();
    if (!tab) {
        return { success: false, error: 'Open https://appointment.ivacbd.com in a tab first' };
    }
    try {
        const res = await chrome.tabs.sendMessage(tab.id, { action, data, timeout });
        if (!res) return { success: false, error: 'No response — reload the IVAC tab' };
        return res;
    } catch (err) {
        return { success: false, error: 'Bridge unreachable (' + err.message + ') — reload the IVAC tab' };
    }
}

function notify(title, message) {
    try {
        chrome.notifications.create({
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title,
            message,
            priority: 2
        });
    } catch (e) { /* icons missing in dev */ }
}

// ==================================================================
//  BANGLA / ENGLISH ALERTS  (v15)
//  Every important moment raises a desktop notification in the chosen alert
//  language (Bangla by default) and an in-panel banner + sound via toUi('alert').
// ==================================================================
const ALERTS = {
    otp: {
        bn: ['📲 OTP দরকার', 'ফোনে আসা ৬ সংখ্যার কোডটি প্যানেলে লিখুন — অথবা পেয়ার করা ফোন থেকে নিজে থেকেই বসে যাবে।'],
        en: ['📲 OTP needed', 'Type the 6-digit code in the panel — or let the paired phone fill it in.']
    },
    otp_auto: {
        bn: ['✅ OTP বসানো হয়েছে', 'ফোন থেকে আসা কোডটি নিজে থেকেই জমা দেওয়া হয়েছে।'],
        en: ['✅ OTP auto-filled', 'The code from your phone was entered automatically.']
    },
    reserved: {
        bn: ['✅ স্লট বুক হয়েছে!', '{date} — পেমেন্ট উইন্ডো খোলা আছে, দ্রুত পেমেন্ট সম্পন্ন করুন।'],
        en: ['✅ Slot reserved!', '{date} — the payment window is open.']
    },
    payment: {
        bn: ['💳 পেমেন্ট পেজ এসেছে', '{copy} অ্যাপয়েন্টমেন্ট নিশ্চিত করতে দ্রুত পেমেন্ট সম্পন্ন করুন।'],
        en: ['💳 Payment page reached', '{copyEn} Complete the payment to lock your appointment.']
    },
    cooldown: {
        bn: ['⏸ সাময়িক বিরতি', 'সার্ভার বারবার "অনেক অনুরোধ" (429) বলছে — {minutes} মিনিট বিরতি নিয়ে নিজে থেকেই আবার চলবে।'],
        en: ['⏸ Cooling down', 'Rate-limited repeatedly (429) — pausing {minutes} min, then continuing automatically.']
    },
    turnstile: {
        bn: ['🧩 যাচাই টোকেন আসছে না', 'Cloudflare যাচাই টোকেন পাওয়া যাচ্ছে না — নিজে থেকেই আবার চেষ্টা চলছে। পেজে "আমি মানুষ" বক্স দেখালে টিক দিন।'],
        en: ['🧩 No verification token', 'The Cloudflare token is not arriving — it keeps trying by itself. If the page shows the "I am human" box, tick it.']
    },
    session: {
        bn: ['🔐 সেশন শেষ হয়েছে', 'IVAC থেকে লগআউট হয়ে গেছে — আবার সাইন ইন করা হচ্ছে।'],
        en: ['🔐 Session ended', 'IVAC logged you out — signing in again.']
    },
    signin_failed: {
        bn: ['🔑 লগইন হয়নি', 'লগইন নিজে থেকে আবার চেষ্টা করা হয় না। পেজে নিজে সাইন ইন করুন (তারপর নিজে থেকেই চলবে), অথবা আরেকবার চেষ্টা করাতে RESUME চাপুন।'],
        en: ['🔑 Sign-in not completed', 'Login is never retried automatically. Sign in on the page yourself (the run then continues by itself), or press RESUME to try once more.']
    },
    credentials: {
        bn: ['⏸ লগইন তথ্য নেই', 'প্যানেলে ফোন নম্বর ও পাসওয়ার্ড দিয়ে RESUME চাপুন।'],
        en: ['⏸ Credentials missing', 'Enter phone + password in the panel, then press RESUME.']
    },
    paused: {
        bn: ['⏸ বিরতি', 'অটোমেশন থেমে আছে — আবার চালাতে RESUME চাপুন।'],
        en: ['⏸ Paused', 'Automation is paused — press RESUME to continue.']
    },
    resumed_ckpt: {
        bn: ['▶ আগের ধাপ থেকে চলছে', 'চেকপয়েন্ট ({stage}) থেকে কাজ আবার শুরু হয়েছে — শুরু থেকে নয়।'],
        en: ['▶ Resumed from checkpoint', 'Continuing from {stage} — not from the beginning.']
    },
    watchdog: {
        bn: ['🛡 ওয়াচডগ রিকভারি', 'পেজ সাড়া দিচ্ছিল না — রিলোড করে আগের ধাপ থেকে আবার চালু করা হচ্ছে।'],
        en: ['🛡 Watchdog recovery', 'The page stopped responding — reloading and resuming from the checkpoint.']
    },
    watchdog_tab: {
        bn: ['🛡 ট্যাব বন্ধ', 'IVAC ট্যাব পাওয়া যায়নি — নতুন ট্যাব খুলে আগের ধাপ থেকে চালু করা হচ্ছে।'],
        en: ['🛡 Tab missing', 'No IVAC tab — opening one and resuming from the checkpoint.']
    },
    watchdog_stuck: {
        bn: ['🛡 একই ধাপে আটকে', '"{stage}" ধাপে অনেকক্ষণ আটকে ছিল — ধাপটি আবার চেষ্টা করা হচ্ছে।'],
        en: ['🛡 Stuck step', 'Stuck on "{stage}" too long — retrying that step.']
    },
    watchdog_limit: {
        bn: ['⚠️ বারবার সমস্যা', 'অনেকবার রিকভারি চেষ্টা হয়েছে — {minutes} মিনিট বিরতি, তারপর নিজে থেকেই আবার চেষ্টা করবে।'],
        en: ['⚠️ Too many recoveries', 'Many recoveries in a row — resting {minutes} min, then it tries again by itself.']
    },
    upload_failed: {
        bn: ['⬆ ফাইল এখনো নেয়নি', 'সাইট ব্যস্ত — {tries} বার চেষ্টাতেও নেয়নি: {files}। নিজে থেকেই আবার চেষ্টা চলছে; চাইলে ম্যানুয়াল ট্যাবে ফাইলের পাশে ⬆ চাপুন।'],
        en: ['⬆ Upload not accepted yet', 'Site busy — not accepted after {tries} tries: {files}. It keeps trying by itself; you can also press ⬆ next to the file (MANUAL tab).']
    },
    upload_stopped: {
        bn: ['⛔ অটোমেশন বন্ধ — ফাইল নেয়নি', '{tries} বার চেষ্টা করেও সাইট নেয়নি: {files}। ম্যানুয়াল ট্যাবে ফাইলের পাশে ⬆ চাপুন, অথবা START চাপুন — যে ধাপে আছেন সেখান থেকেই আবার চলবে।'],
        en: ['⛔ Automation stopped — file not accepted', 'Not accepted after {tries} tries: {files}. Press ⬆ next to the file (MANUAL tab), or press START — it continues from the page you are on.']
    },
    upload_nobox: {
        bn: ['⬆ আপলোড বক্স নেই', 'সাইট এখন আপলোড বক্স দেখাচ্ছে না, বাকি: {files}। নিজে থেকেই আবার দেখছে।'],
        en: ['⬆ No upload box', 'The site is not offering an upload box right now. Still queued: {files}. It keeps checking by itself.']
    },
    upload_mismatch: {
        bn: ['⬆ আবেদনকারীর সংখ্যা মিলছে না', 'সাইটে {count} জন দেখাচ্ছে কিন্তু {total}টি ফাইল দেওয়া হয়েছে — CONFIRM করা হয়নি। নিজে থেকেই আবার চেষ্টা চলছে।'],
        en: ['⬆ Applicant count mismatch', 'Site shows {count} applicant(s) but {total} file(s) are queued — not confirmed yet. It keeps trying by itself.']
    },
    error: {
        bn: ['⚠️ সমস্যা', '{message}'],
        en: ['⚠️ Problem', '{message}']
    }
};
let ALERT_LANG = 'bn';     // 'bn' | 'en' | 'both' — set from the popup, persisted
chrome.storage.local.get(['visaAlertLang']).then(s => { if (s.visaAlertLang) ALERT_LANG = s.visaAlertLang; }).catch(() => { });

function fillT(str, vars) {
    return String(str).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
}
function alertText(code, vars) {
    const a = ALERTS[code] || ALERTS.error;
    const bn = a.bn.map(x => fillT(x, vars)), en = a.en.map(x => fillT(x, vars));
    if (ALERT_LANG === 'en') return { title: en[0], message: en[1] };
    if (ALERT_LANG === 'both') return { title: bn[0] + ' · ' + en[0].replace(/^\S+\s/, ''), message: bn[1] + '\n' + en[1] };
    return { title: bn[0], message: bn[1] };
}
// ==================================================================
//  ALERT SOUNDS  (v15.1)
//  Played from an offscreen document so they ring even when the popup/panel
//  is closed and the IVAC tab is in the background (no user gesture needed).
//    OTP sent to your phone      → 'otp' chime
//    slot-date checking starts   → loud alarm bell ×1 (once per run)  [sound key 'siren']
//    payment page opens          → loud alarm bell ×3
//    pause / cool-down / watchdog / errors → short two-tone alert
// ==================================================================
const SOUND_KEYS = ['visaAlertSound', 'visaAlertVolume'];
let offscreenCreating = null;
async function ensureOffscreen() {
    if (!chrome.offscreen) return false;
    try {
        if (chrome.runtime.getContexts) {
            const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
            if (ctx && ctx.length) return true;
        }
        if (!offscreenCreating) {
            offscreenCreating = chrome.offscreen.createDocument({
                url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK', 'CLIPBOARD'],
                justification: 'Play OTP, slot and payment alert sounds, and copy the payment link'
            }).catch(e => { if (!/single offscreen|already/i.test(String(e && e.message))) throw e; })
                .finally(() => { offscreenCreating = null; });
        }
        await offscreenCreating;
        return true;
    } catch (_) { return false; }
}
const lastSound = {};
async function playSound(sound, times, opts) {
    const key = (opts && opts.key) || sound;
    const dedupeMs = (opts && opts.dedupeMs) || 0;
    if (dedupeMs && Date.now() - (lastSound[key] || 0) < dedupeMs) return;
    lastSound[key] = Date.now();
    let pref = {};
    try { pref = await chrome.storage.local.get(SOUND_KEYS); } catch (_) { }
    if (pref.visaAlertSound === false && !(opts && opts.test)) return;
    const volume = pref.visaAlertVolume != null ? Number(pref.visaAlertVolume) : 0.9;
    const msg = { target: 'offscreen', action: 'play', sound, times: times || 1, volume };
    if (await ensureOffscreen()) {
        // The fresh document may not be listening yet — retry briefly until it answers.
        for (let i = 0; i < 8; i++) {
            try { const r = await chrome.runtime.sendMessage(msg); if (r && r.ok) return; } catch (_) { }
            await new Promise(r => setTimeout(r, 150));
        }
    }
    toUi('sound', { sound, times: times || 1, volume });     // fallback: an open panel plays it
}

// v17: copy text to the clipboard from the offscreen document. Works with the popup
// and panel closed and the IVAC tab in the background (no user click needed).
async function copyText(text) {
    if (!text) return false;
    if (await ensureOffscreen()) {
        for (let i = 0; i < 8; i++) {
            try {
                const r = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'copy', text });
                if (r && typeof r.ok === 'boolean') return r.ok;
            } catch (_) { }
            await new Promise(r => setTimeout(r, 150));
        }
    }
    return false;
}

// Codes that get the short attention tone (OTP / slot / payment have their own).
const TONE_CODES = new Set(['cooldown', 'turnstile', 'credentials', 'session', 'signin_failed', 'watchdog', 'watchdog_tab',
    'watchdog_stuck', 'watchdog_limit', 'error',
    'upload_failed', 'upload_nobox', 'upload_mismatch', 'upload_stopped']);

// Raise an alert: desktop notification (optional) + banner in the panel + tone.
function raise(code, vars, opts) {
    const t = alertText(code, vars);
    if (!opts || opts.notify !== false) notify(t.title, t.message);
    toUi('alert', { code, vars: vars || {}, title: t.title, message: t.message, level: (opts && opts.level) || 'warn' });
    if (TONE_CODES.has(code) && !(opts && opts.silent)) playSound('alert', 1, { dedupeMs: 4000 });
}

// Broadcast an event to any open popup/panel. They already listen for
// {action:'pageEvent', type, payload}; swallow "no receiving end".
function toUi(type, payload) {
    try { chrome.runtime.sendMessage({ action: 'pageEvent', type, payload: payload || {} }, () => void chrome.runtime.lastError); }
    catch (_) { /* no listener */ }
}

// ==================================================================
//  Phone OTP relay
//
//  The paired Android app reads the login SMS, converts the word-form code
//  ("Four-Two-…") to digits, and pushes it to OTP_BASE/v1/otp/push keyed by
//  (phone, pairCode). While the IVAC page waits on the OTP screen, we poll
//  OTP_BASE/v1/otp/poll for the same (phone, pairCode); the first hit is filled
//  and submitted through the very same `submitOtp` path the manual boxes use.
//
//  All fetching happens HERE (the worker owns host permission + CORS), never in a
//  content script. The OTP digits are held only in this closure while submitting
//  and are never stored or logged.
// ==================================================================
const OTP = {
    phone: '',
    pairCode: '',
    relay: false,
    polling: false,
    timer: null,
    startedAt: 0,
    lastCode: '',       // v15: the code we already used — never submit it twice
    lastCodeAt: 0
};
const OTP_POLL_MS = 2000;             // ~1 poll / 2s
const OTP_MAX_MS = 4 * 60 * 1000;    // give up after 4 min — the code has expired anyway

function stopOtpRelay(reason) {
    if (OTP.timer) { clearTimeout(OTP.timer); OTP.timer = null; }
    if (OTP.polling && reason) toUi('otpRelay', { state: 'off', msg: '' });
    OTP.polling = false;
}

async function otpPollOnce() {
    if (!OTP_BASE || !OTP.relay) return null;
    const body = JSON.stringify({
        phone: OTP.phone, pairCode: OTP.pairCode, since: OTP.startedAt
    });
    const res = await fetch(OTP_BASE + '/v1/otp/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body
    });
    let data = null;
    try { data = await res.json(); } catch (_) { }
    if (res.ok && data && data.ok && typeof data.otp === 'string') {
        const digits = data.otp.replace(/\D/g, '');
        // The relay can hand back the PREVIOUS login's code (it is still sitting in
        // the store). Submitting that is exactly the "OTP mismatch" — skip it and
        // keep polling for the fresh one.
        if (digits && digits === OTP.lastCode && Date.now() - OTP.lastCodeAt < 15 * 60 * 1000) return null;
        return digits.length >= 4 ? digits : null;
    }
    return null;
}

function startOtpRelay(phone) {
    if (phone) OTP.phone = String(phone).replace(/[^\d]/g, '');
    if (!OTP.relay || !OTP_BASE) return;                      // auto-fill disabled / no relay server configured
    if (!OTP.phone) { toUi('otpRelay', { state: 'error', msg: 'Add a phone number to auto-fill the OTP.' }); return; }
    if (!OTP.pairCode) { toUi('otpRelay', { state: 'error', msg: 'Open CONFIG and set up the phone pair code.' }); return; }
    if (OTP.polling) return;                                  // already running

    OTP.polling = true;
    OTP.startedAt = Date.now();
    toUi('otpRelay', { state: 'waiting', msg: 'Waiting for the OTP from your paired phone…' });

    const tick = async () => {
        if (!OTP.polling) return;
        if (Date.now() - OTP.startedAt > OTP_MAX_MS) {
            toUi('otpRelay', { state: 'error', msg: 'No OTP from the phone — type it in manually.' });
            stopOtpRelay();
            return;
        }
        let code = null;
        try { code = await otpPollOnce(); }
        catch (_) { toUi('otpRelay', { state: 'polling', msg: 'Relay unreachable — retrying…' }); }

        if (!OTP.polling) return;                             // stopped mid-flight (manual submit / stop)
        if (code) {
            OTP.polling = false;
            if (OTP.timer) { clearTimeout(OTP.timer); OTP.timer = null; }
            toUi('otpRelay', { state: 'polling', msg: 'OTP received — submitting…' });
            const r = await forwardToPage('submitOtp', { code }, 120000);
            OTP.lastCode = code; OTP.lastCodeAt = Date.now();
            if (r && r.success && r.result && r.result.ok) {
                toUi('otpAutoFilled', {});           // no digits sent to the UI — boxes stay blank
                raise('otp_auto');
            } else {
                // Submit failed (page not ready / rejected) — let the user finish by hand.
                toUi('otpRelay', { state: 'error', msg: 'Got the OTP but couldn\'t submit — type it in.' });
            }
            return;
        }
        OTP.timer = setTimeout(tick, OTP_POLL_MS);
    };
    OTP.timer = setTimeout(tick, 400);   // first look almost immediately
}

// The IVAC site opens the payment gateway in its OWN new tab when you continue to
// payment, so we must not open a second one (that was the double-tab bug). Find a
// gateway tab that is already open — the site's, or one we opened earlier — so we
// can focus it instead of duplicating it.
async function findPaymentTab() {
    try {
        const tabs = await chrome.tabs.query({});
        return tabs.find(t => t.url && /dgpay/i.test(t.url)) || null;
    } catch (e) { return null; }
}

async function focusTab(tab) {
    try {
        await chrome.tabs.update(tab.id, { active: true });
        if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
    } catch (e) { /* the tab or window was closed — nothing to focus */ }
}

// v15.6: the extension NEVER opens, clicks or switches to the payment page.
// After Continue Booking the IVAC site opens the gateway in its own tab; a second
// tab from us started a second payment session and blocked the payment.
//
// v17: when the payment link appears it is recorded, COPIED to the clipboard
// automatically, shown in the panel (COPY button) and announced (alarm bell ×3).
// It is caught two ways: from the site's own API answer (webview_url), and — as a
// backup — from the gateway tab the site opens (checkout.dgpay.net).
const PAY = { url: '', at: 0 };
const PAY_TAB_RE = /^https:\/\/checkout\.dgpay\.net\/payment\/payment-methods/i;
async function onPaymentLink(url, source) {
    if (!url) return;
    if (!PAY.url) {
        try { const st = await chrome.storage.local.get(['lastPaymentUrl', 'lastPaymentAt']); PAY.url = st.lastPaymentUrl || ''; PAY.at = st.lastPaymentAt || 0; } catch (_) { }
    }
    const now = Date.now();
    if (url === PAY.url && now - PAY.at < 30 * 60 * 1000) return;              // already handled
    // The tab is only a backup: if the API already gave us this run's link, keep it.
    if (source === 'tab' && PAY.at && now - PAY.at < 15 * 60 * 1000) return;
    PAY.url = url; PAY.at = now;
    let profile = null;
    try { await cpLoad(); profile = (CP && CP.profile) || null; } catch (_) { }
    await chrome.storage.local.set({ lastPaymentUrl: url, lastPaymentAt: now, lastPaymentProfile: profile });
    playSound('siren', 3, { key: 'pay:' + url, dedupeMs: 5 * 60 * 1000 });
    const copied = await copyText(url);
    toUi('paymentLink', { url, copied, source, profile });
    raise('payment', {
        copy: copied ? 'পেমেন্ট লিংক নিজে থেকেই কপি হয়েছে (প্যানেলেও আছে)।' : 'পেমেন্ট লিংক প্যানেলে আছে — COPY চাপুন।',
        copyEn: copied ? 'The payment link was copied automatically (also shown in the panel).' : 'The payment link is in the panel — press COPY.'
    }, { level: 'ok' });
}
// Kept for the popup's older "openPayment" verb: record + copy, never open a tab.
async function openPaymentGateway(url) { return onPaymentLink(url, 'popup'); }

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    const u = info.url || (info.status === 'complete' && tab && tab.url) || '';
    if (u && PAY_TAB_RE.test(u)) onPaymentLink(u, 'tab');
});

// ==================================================================
//  CHECKPOINT + RESUME  (v15)
//
//  The run's config (incl. credentials and PDFs) and its progress live HERE,
//  in extension storage — never in the page, whose MAIN world the site can read.
//  When the IVAC tab reloads (manually, by the site, or by the watchdog) the
//  fresh page announces 'ready'; if a checkpoint is active we re-queue the PDFs
//  and restart the flow with cfg.resume, so it continues from the CURRENT stage
//  instead of starting over.
// ==================================================================
const CP_KEY = 'visaCheckpoint';
const CP_MAX_AGE = 12 * 3600 * 1000;          // forget a checkpoint after 12 h
let CP = null;                                 // in-memory mirror (SW may restart → reload from storage)
let cpSaveTimer = null;

async function cpLoad() {
    if (CP) return CP;
    try { CP = (await chrome.storage.local.get([CP_KEY]))[CP_KEY] || null; } catch (_) { CP = null; }
    return CP;
}
function cpSave(now) {
    if (!CP) return;
    clearTimeout(cpSaveTimer);
    const write = () => chrome.storage.local.set({ [CP_KEY]: CP }).catch(() => { });
    if (now) write(); else cpSaveTimer = setTimeout(write, 400);
}
// Progress view for the popup (never includes the password or PDF bytes).
function cpPublic(cp) {
    if (!cp) return null;
    return {
        active: !!cp.active, done: !!cp.done, verb: cp.verb,
        profile: cp.profile || null, startedAt: cp.startedAt,
        progress: cp.progress || {}, lastBeat: cp.lastBeat || 0,
        paused: !!cp.paused, pauseReason: cp.pauseReason || '',
        lastError: cp.lastError || null, recoveries: (cp.recoveries || []).length
    };
}
async function cpStart(verb, cfg, opts) {
    const keep = opts && opts.keepProgress ? ((await cpLoad()) || {}).progress : null;
    CP = {
        active: true, done: false, verb, cfg,
        profile: (opts && opts.profile) || null,
        startedAt: Date.now(), lastBeat: Date.now(),
        progress: keep || {}, recoveries: [], paused: false, pauseReason: '',
        slotSounded: !!(opts && opts.keepProgress && CP && CP.slotSounded),
        lastError: null, tabId: (opts && opts.tabId) || null
    };
    cpSave(true);
}
async function cpEnd(reason, extra) {
    await cpLoad();
    if (!CP) return;
    CP.active = false;
    CP.endedAt = Date.now();
    CP.endReason = reason;
    Object.assign(CP, extra || {});
    cpSave(true);
    toUi('checkpoint', cpPublic(CP));
}

const RUN_FLAGS = { slotSounded: false };   // fallback when no checkpoint exists
const RESUMING = new Set();    // tab ids with a resume in flight (dedupe)
async function resumeInTab(tabId, why) {
    await cpLoad();
    if (!CP || !CP.active || !CP.cfg) return { ok: false, error: 'No active checkpoint' };
    if (Date.now() - (CP.startedAt || 0) > CP_MAX_AGE) { await cpEnd('expired'); return { ok: false, error: 'Checkpoint too old' }; }
    if (RESUMING.has(tabId)) return { ok: false, error: 'Already resuming' };
    RESUMING.add(tabId);
    try {
        // Is the page already running (e.g. SPA re-announced 'ready')? Then leave it.
        const ping = await forwardToTab(tabId, 'ping', {}, 8000);
        if (ping && ping.success && ping.result && ping.result.running) return { ok: true, already: true };

        if (Array.isArray(CP.cfg.files) && CP.cfg.files.length) {
            await forwardToTab(tabId, 'setFiles', { files: CP.cfg.files }, 30000);
        }
        const cfg = Object.assign({}, CP.cfg, { resume: Object.assign({}, CP.progress || {}) });
        const r = await forwardToTab(tabId, CP.verb || 'startFlow', cfg, 20000);
        if (r && r.success && r.result && r.result.started !== false) {
            CP.tabId = tabId; CP.lastBeat = Date.now(); CP.paused = false;
            cpSave(true);
            const st = (CP.progress && CP.progress.stage) || 'start';
            raise('resumed_ckpt', { stage: st }, { notify: why !== 'popup', level: 'info' });
            toUi('checkpoint', cpPublic(CP));
            return { ok: true };
        }
        return { ok: false, error: (r && (r.error || (r.result && r.result.error))) || 'Resume failed' };
    } finally {
        setTimeout(() => RESUMING.delete(tabId), 4000);
    }
}

// ==================================================================
//  SESSION WATCHDOG  (v15)
//  An alarm every 30 s checks that a live run is still breathing:
//    • no IVAC tab            → open one, resume from checkpoint
//    • no heartbeat for 2.5 min → ping; dead → reload tab → resume; idle → resume
//    • same non-waiting stage for 6 min → restart that step from the checkpoint
//  Recoveries are capped (6 per 30 min); past that the run is paused with a
//  Bangla alert instead of looping forever.
// ==================================================================
const WD_ALARM = 'visaWatchdog';
const WD_SILENT_MS = 150 * 1000;
const WD_STUCK_MS = 6 * 60 * 1000;
const WD_WAITING = new Set(['slot', 'otp', 'payment', 'unknown']);   // long by design
const WD_MAX = 6, WD_WINDOW = 30 * 60 * 1000;
const WD_REST_MS = 5 * 60 * 1000;       // v17: after too many recoveries, rest 5 min, then carry on

function wdArm() { try { chrome.alarms.create(WD_ALARM, { periodInMinutes: 0.5 }); } catch (_) { } }
function wdDisarm() { try { chrome.alarms.clear(WD_ALARM); } catch (_) { } }

function wdBudget() {
    CP.recoveries = (CP.recoveries || []).filter(t => Date.now() - t < WD_WINDOW);
    if (CP.recoveries.length >= WD_MAX) return false;
    CP.recoveries.push(Date.now());
    cpSave(true);
    return true;
}

async function wdTick() {
    await cpLoad();
    if (!CP || !CP.active) { wdDisarm(); return; }
    if (CP.paused && !CP.pauseUntil) return;              // a human-held pause: leave it alone
    if (CP.paused && CP.pauseUntil && Date.now() < CP.pauseUntil) return;   // timed rest / cool-down
    if (RESUMING.size) return;

    let tab = null;
    if (CP.tabId != null) { try { tab = await chrome.tabs.get(CP.tabId); } catch (_) { tab = null; } }
    if (!tab || !/ivacbd\.com/.test(tab.url || '')) tab = await findTab();

    if (!tab) {
        if (!wdBudget()) return wdGiveUp();
        raise('watchdog_tab');
        const t = await chrome.tabs.create({ url: 'https://appointment.ivacbd.com/', active: true });
        CP.tabId = t.id; CP.lastBeat = Date.now(); cpSave(true);
        return;                                            // 'ready' from the new tab resumes it
    }

    const silentFor = Date.now() - (CP.lastBeat || 0);
    if (silentFor > WD_SILENT_MS) {
        const ping = await forwardToTab(tab.id, 'ping', {}, 8000);
        if (ping && ping.success && ping.result) {
            if (ping.result.running) { CP.lastBeat = Date.now(); cpSave(); return; }   // throttled tab, still alive
            if (!wdBudget()) return wdGiveUp();
            return resumeInTab(tab.id, 'watchdog');         // page alive but run gone → resume in place
        }
        if (!wdBudget()) return wdGiveUp();
        raise('watchdog');
        CP.lastBeat = Date.now(); cpSave(true);
        try { await chrome.tabs.reload(tab.id); } catch (_) { }
        return;                                            // 'ready' after reload resumes it
    }

    const pg = CP.progress || {};
    if (pg.stage && !WD_WAITING.has(pg.stage) && pg.stageSince && !CP.paused &&
        Date.now() - pg.stageSince > WD_STUCK_MS) {
        if (!wdBudget()) return wdGiveUp();
        raise('watchdog_stuck', { stage: pg.stage }, { notify: false });
        await forwardToTab(tab.id, 'stopFlow', {}, 10000);
        pg.stageSince = Date.now();
        await new Promise(r => setTimeout(r, 1500));
        // Second time stuck on the same stage → a clean reload usually unsticks React.
        if ((CP.recoveries || []).length >= 2) { try { await chrome.tabs.reload(tab.id); } catch (_) { } return; }
        return resumeInTab(tab.id, 'watchdog');
    }
}
// v17: inside the booking flow everything keeps trying by itself, so the watchdog
// never parks the run for good: it rests WD_REST_MS with a fresh recovery budget.
async function wdGiveUp() {
    if (CP.pauseUntil && Date.now() < CP.pauseUntil) return;
    raise('watchdog_limit', { minutes: Math.round(WD_REST_MS / 60000) }, { level: 'err' });
    CP.paused = true; CP.pauseReason = 'watchdog_limit'; CP.pauseUntil = Date.now() + WD_REST_MS;
    CP.recoveries = []; cpSave(true);
    const tab = await findTab();
    if (tab) await forwardToTab(tab.id, 'pauseFlow', { reason: 'watchdog_limit', ms: WD_REST_MS }, 8000);
    toUi('checkpoint', cpPublic(CP));
}

const FATAL_RE = /stopped by user|webfile rejected|no upload box|retry limit reached/i;

async function handlePageEvent(type, payload, sender) {
    payload = payload || {};
    const tabId = sender && sender.tab && sender.tab.id;
    switch (type) {
        case 'ready':
            await cpLoad();
            // v17: a run waiting at the sign-in hold also comes back after a reload —
            // it will NOT sign in by itself (the checkpoint remembers the attempt);
            // it only continues once you have signed in on the page.
            if (CP && CP.active && tabId != null && (!CP.paused || CP.pauseReason === 'signin')) {
                // Give the SPA a moment to render before the stage detector looks.
                setTimeout(() => resumeInTab(tabId, 'reload'), 2500);
            }
            break;
        case 'heartbeat':
            await cpLoad();
            if (CP && CP.active) {
                CP.lastBeat = Date.now();
                if (tabId != null) CP.tabId = tabId;
                CP.paused = !!payload.paused; CP.pauseReason = payload.pauseReason || '';
                cpSave();
            }
            break;
        case 'checkpoint':
            await cpLoad();
            if (CP && CP.active) {
                CP.progress = Object.assign({}, CP.progress || {}, payload);
                CP.lastBeat = Date.now();
                if (tabId != null) CP.tabId = tabId;
                cpSave();
                toUi('checkpoint', cpPublic(CP));
            }
            break;
        case 'paused':
            await cpLoad();
            if (CP && CP.active) { CP.paused = true; CP.pauseReason = payload.reason; CP.pauseUntil = payload.until || 0; cpSave(true); }
            if (!payload.auto) raise('paused', {}, { level: 'info' });
            break;
        case 'resumed':
            await cpLoad();
            if (CP && CP.active) { CP.paused = false; CP.pauseReason = ''; CP.pauseUntil = 0; CP.lastBeat = Date.now(); cpSave(true); }
            break;
        case 'alert':
            raise(payload.code, payload, { level: payload.code === 'session' ? 'info' : 'warn' });
            break;
        case 'sessionExpired':
            break;      // the DOM driver raises the 'session' alert when it lands on sign-in
        case 'turnstile':
            chrome.storage.local.set({ lastToken: payload.token, lastTokenAt: Date.now() });
            break;
        case 'stage':
            chrome.storage.local.set({ lastStage: payload.step, lastStageMsg: payload.msg || '' });
            await cpLoad();
            // Slot-date checking just started → one alarm bell, once per run
            // (a resume or re-entry into the slot page does not ring again).
            if (payload.step === 'slot' || payload.step === 'reserve') {
                const useCp = !!(CP && CP.active);
                const already = useCp ? CP.slotSounded : RUN_FLAGS.slotSounded;
                if (!already) {
                    if (useCp) { CP.slotSounded = true; cpSave(true); } else RUN_FLAGS.slotSounded = true;
                    playSound('siren', 1, { key: 'slot:' + ((useCp && CP.startedAt) || 0), dedupeMs: 10000 });
                }
            }
            if (CP && CP.active && payload.step && (CP.progress || {}).stage !== payload.step) {
                CP.progress = Object.assign({}, CP.progress || {}, { stage: payload.step, stageSince: Date.now() });
                CP.lastBeat = Date.now();
                cpSave();
            }
            break;
        case 'awaitingOtp':
            raise('otp');
            playSound('otp', 1, { dedupeMs: 20000 });
            // Kick off the phone relay poll for the run's phone.
            startOtpRelay(payload && payload.phone);
            break;
        case 'otpVerified':
            stopOtpRelay(true);
            break;
        case 'dates':
            chrome.storage.local.set({ lastDates: payload.dates || [] });
            break;
        case 'reserved':
            stopOtpRelay();
            raise('reserved', { date: payload.appointmentDate || '' }, { level: 'ok' });
            await cpEnd('reserved', { done: true });
            wdDisarm();
            break;
        case 'payment':
            // Payment page is opening → record + auto-copy the link + alarm bell ×3.
            await onPaymentLink(payload.webview_url, 'wire');
            await cpEnd('payment', { done: true });
            wdDisarm();
            break;
        case 'error': {
            chrome.storage.local.set({ lastError: payload.message || '' });
            const msg = payload.message || '';
            await cpLoad();
            if (CP && CP.active) {
                if (FATAL_RE.test(msg)) {
                    // (the upload stop already raised its own Bangla alert)
                    if (!/stopped by user|webfile rejected after/i.test(msg)) raise('error', { message: msg }, { level: 'err' });
                    await cpEnd(/stopped by user/i.test(msg) ? 'stopped' : 'fatal', { lastError: msg });
                } else {
                    // Recoverable crash (guard tripped, page never recognised, …):
                    // keep the checkpoint — the watchdog resumes it on its next tick.
                    CP.lastError = msg; CP.lastBeat = 0; cpSave(true);
                }
            }
            break;
        }
    }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.action) return false;

    // Events flow upward from content.js — just observe, the popup listens too.
    if (msg.action === 'pageEvent') {
        handlePageEvent(msg.type, msg.payload || {}, sender);
        return false;
    }

    // ---- checkpoint surface (v15) ----
    if (msg.action === 'checkpoint_get') {
        cpLoad().then(cp => sendResponse({ success: true, result: cpPublic(cp) }));
        return true;
    }
    if (msg.action === 'checkpoint_clear') {
        cpEnd('cleared').then(() => { CP = null; chrome.storage.local.remove(CP_KEY); wdDisarm(); sendResponse({ success: true }); });
        return true;
    }
    if (msg.action === 'checkpoint_resume') {
        (async () => {
            await cpLoad();
            if (!CP || !CP.cfg) { sendResponse({ success: false, error: 'No checkpoint to resume' }); return; }
            CP.active = true; CP.paused = false; CP.recoveries = []; CP.startedAt = Date.now();
            if (msg.data && msg.data.cfg) {           // fields edited since → use them, keep the PDFs
                const files = CP.cfg.files;
                CP.cfg = Object.assign({}, msg.data.cfg, { files: msg.data.cfg.files || files });
            }
            cpSave(true);
            const tab = await findTab();
            if (!tab) { sendResponse({ success: false, error: 'Open https://appointment.ivacbd.com in a tab first' }); return; }
            const r = await resumeInTab(tab.id, 'popup');
            if (r.ok) wdArm();
            sendResponse(r.ok ? { success: true, result: cpPublic(CP) } : { success: false, error: r.error });
        })();
        return true;
    }
    if (msg.action === 'alert_lang') {
        ALERT_LANG = (msg.data && msg.data.lang) || 'bn';
        chrome.storage.local.set({ visaAlertLang: ALERT_LANG });
        sendResponse({ success: true });
        return true;
    }
    if (msg.action === 'alert_test') {
        raise((msg.data && msg.data.code) || 'paused', { minutes: 3, stage: 'slot', date: '2026-10-20' }, { level: 'info' });
        sendResponse({ success: true });
        return true;
    }
    if (msg.action === 'sound_test') {
        const d = msg.data || {};
        playSound(d.sound || 'alert', d.times || 1, { test: true, key: 'test' + Math.random() });
        sendResponse({ success: true });
        return true;
    }

    if (msg.action === 'openPayment') {
        openPaymentGateway(msg.data && msg.data.url);
        sendResponse({ success: true });
        return true;
    }
    // v17: the panel's COPY button falls back to this when its own clipboard is blocked.
    if (msg.action === 'copy_text') {
        copyText(msg.data && msg.data.text).then(ok => sendResponse({ success: !!ok }));
        return true;
    }

    if (msg.action === 'getState') {
        chrome.storage.local.get(null).then(s => sendResponse({ success: true, result: s }));
        return true;
    }

    // ---- OTP relay surface (handled here; never goes to the page) ----
    if (msg.action === 'otp_relay_base') {
        sendResponse({ success: true, result: OTP_BASE });
        return true;
    }
    if (msg.action === 'otp_relay_config') {
        const d = msg.data || {};
        if (d.phone != null) OTP.phone = String(d.phone).replace(/[^\d]/g, '');
        if (d.pairCode != null) OTP.pairCode = String(d.pairCode).trim();
        if (d.relay != null) OTP.relay = !!d.relay;
        if (!OTP.relay) stopOtpRelay(true);
        sendResponse({ success: true });
        return true;
    }
    if (msg.action === 'otp_relay_stop') {
        stopOtpRelay(true);
        sendResponse({ success: true });
        return true;
    }

    // Mount / unmount the movable in-page panel. Not a PAGE_ACTION: it is handled by
    // panel.js in the isolated world, and never reaches the MAIN-world engine.
    if (msg.action === 'openPanel' || msg.action === 'closePanel' || msg.action === 'togglePanel') {
        const verb = msg.action === 'openPanel' ? 'panelOpen'
            : msg.action === 'closePanel' ? 'panelClose' : 'panelToggle';
        (async () => {
            const tab = await findTab();
            if (!tab) {
                sendResponse({ success: false, error: 'Open https://appointment.ivacbd.com in a tab first' });
                return;
            }
            try {
                await chrome.tabs.sendMessage(tab.id, { action: verb });
                if (verb === 'panelOpen') {
                    chrome.tabs.update(tab.id, { active: true });
                    if (tab.windowId != null) chrome.windows.update(tab.windowId, { focused: true });
                }
                sendResponse({ success: true });
            } catch (err) {
                sendResponse({ success: false, error: 'Reload the IVAC tab, then try again' });
            }
        })();
        return true;
    }

    if (PAGE_ACTIONS.has(msg.action)) {
        // A manual OTP submit (or a stop) ends the relay poll first.
        if (msg.action === 'submitOtp' || msg.action === 'stopFlow' || msg.action === 'stopDomFlow') {
            stopOtpRelay();
        }
        if (msg.action === 'startFlow' || msg.action === 'startApiFlow') {
            (async () => {
                const res = await forwardToPage(msg.action, msg.data, msg.timeout);
                // A fresh START opens a new checkpoint (credentials + PDFs stay in
                // extension storage, never the page) and arms the watchdog.
                if (res && res.success && res.result && res.result.started) {
                    const d = msg.data || {};
                    const cfg = Object.assign({}, d); delete cfg.resume;
                    const tab = await findTab();
                    RUN_FLAGS.slotSounded = false;
                    await cpStart(msg.action, cfg, { profile: d.profileName || null, tabId: tab && tab.id, keepProgress: !!d.resume });
                    wdArm();
                }
                sendResponse(res);
            })();
            return true;
        }
        if (msg.action === 'stopFlow' || msg.action === 'stopDomFlow') {
            (async () => {
                await cpEnd('stopped');
                wdDisarm();
                sendResponse(await forwardToPage(msg.action, msg.data, msg.timeout));
            })();
            return true;
        }
        forwardToPage(msg.action, msg.data, msg.timeout).then(sendResponse);
        return true;
    }

    return false;
});

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === WD_ALARM) wdTick();
});

chrome.runtime.onStartup.addListener(() => {
    try { chrome.alarms.clear('ivk2LicenseTick'); } catch (_) { }
    // Browser restarted mid-run → the watchdog will reopen/resume the tab.
    cpLoad().then(cp => { if (cp && cp.active) { cp.lastBeat = 0; cpSave(true); wdArm(); } });
});

chrome.runtime.onInstalled.addListener(() => {
    try { chrome.alarms.clear('ivk2LicenseTick'); } catch (_) { }
    chrome.storage.local.remove(['lastPaymentUrl', 'lastPaymentAt', 'lastError']);
});
