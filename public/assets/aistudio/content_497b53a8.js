// content.js — ISOLATED-world bridge between the extension and the MAIN-world engine.
//
// The extension's own scripts can't touch `window.__IVK__` (separate JS world) and
// the MAIN-world scripts can't touch `chrome.runtime`. So this file sits in the
// middle: it relays requests down via postMessage and pushes events back up via
// chrome.runtime.

(function () {
    // Verbs the MAIN world understands. page.js handles the API ones itself and
    // falls through to dom.js's registered actions for the rest.
    const PAGE_ACTIONS = new Set([
        'ping',
        'getToken', 'freshToken', 'applySettings',
        // REST client (fallback / read-only queries)
        'apiSignIn', 'apiVerifyOtp', 'apiCheckStatus', 'apiOverview',
        'apiHighCommissions', 'apiIvacCenters',
        'apiSetBookingConfig', 'apiGetBookingConfig', 'apiReserveSlot',
        'startApiFlow',
        // DOM driver (dom.js)
        'startFlow', 'stopFlow', 'stopDomFlow', 'submitOtp',
        'detectStage', 'setFiles', 'scanDates', 'dismissPopups', 'domStep',
        // v15: pause / resume (checkpoint + watchdog live in background.js)
        'pauseFlow', 'resumeFlow',
        // v15.3: manual ⬆ upload of one webfile + live upload status
        'uploadFile', 'getUploadState', 'manualSlot'
    ]);

    const pending = new Map();
    let seq = 0;

    window.addEventListener('message', (ev) => {
        if (ev.source !== window || !ev.data) return;
        if (ev.data.__ivk !== 'res' && ev.data.__ivk !== 'evt') return;

        if (ev.data.__ivk === 'res') {
            const p = pending.get(ev.data.id);
            if (!p) return;
            pending.delete(ev.data.id);
            clearTimeout(p.timer);
            if (ev.data.error) p.reject(new Error(ev.data.error));
            else p.resolve(ev.data.result);
            return;
        }

        // Engine event → forward to popup / service worker. The popup may be shut,
        // so swallow "no receiving end".
        try {
            chrome.runtime.sendMessage({
                action: 'pageEvent',
                type: ev.data.type,
                payload: ev.data.payload
            }, () => void chrome.runtime.lastError);
        } catch (e) { /* extension context reloaded */ }
    });

    function callPage(action, data, timeout) {
        return new Promise((resolve, reject) => {
            const id = 'v' + (++seq);
            const timer = setTimeout(() => {
                pending.delete(id);
                reject(new Error('Page engine timed out on "' + action + '"'));
            }, timeout || 60000);
            pending.set(id, { resolve, reject, timer });
            window.postMessage({ __ivk: 'req', id, action, data: data || {} }, '*');
        });
    }

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (!msg || !PAGE_ACTIONS.has(msg.action)) return false;
        // startFlow/startApiFlow return immediately; OTP waits can be long.
        const timeout = msg.action === 'submitOtp' ? 120000 : (msg.timeout || 60000);
        callPage(msg.action, msg.data, timeout)
            .then(result => sendResponse({ success: true, result }))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;   // keep the channel open for the async reply
    });
})();
