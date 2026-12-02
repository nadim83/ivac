// panel.js — the movable, always-on console (ISOLATED world).
//
// WHY THIS FILE EXISTS
// A Chrome action popup cannot be moved, resized, or kept open: it is anchored under
// the toolbar icon and the browser destroys it the instant focus leaves. That is a
// real problem for this extension, because the run is long and the OTP arrives
// minutes in — every click on the page killed the console mid-run.
//
// So the same UI is also mounted *inside the page* as a floating panel:
//   • an <iframe> of popup.html — no second UI to maintain, no duplicated logic.
//     The iframe document runs on the extension origin, so popup.js keeps its
//     chrome.runtime access and every message path works unchanged.
//   • wrapped in a Shadow DOM host so the site's Tailwind cannot bleed into it and
//     our styles cannot break the site.
//   • dragged by its own title bar. The bar has to be OUR element, not part of the
//     iframe: an iframe swallows mouse events, so a drag started inside it never
//     reaches this document.
//
// Position, size, open/closed and collapsed state persist in chrome.storage.local, so
// the panel comes back where — and as big as — you left it after a reload.
//
// v19 RESIZE: drag either bottom corner — the UI reflows to the new size. (v18.1 scaled it.)
// v18.1 RESIZE: drag either bottom corner. The whole UI scales with the panel's
// width (the layout itself never changes — it is the same 420-px design, drawn
// smaller or bigger), and the height is free: taller shows more of the page with
// less scrolling, shorter covers less of the site. Double-click a corner to go back
// to the original size.

(function () {
    if (window.__ivkPanelLoaded) return;
    window.__ivkPanelLoaded = true;

    const W = 420;          // matches popup.css's fixed body width  (the UI at scale 1)
    const H = 600;          // matches popup.css's fixed body height (default panel height)
    const BAR = 30;         // title bar height
    const PAD = 12;         // keep this much of the panel on screen when dragging
    const KEY = 'panelState';
    const MIN_W = 340, MAX_W = 900;   // v19: the UI reflows to this width (no scaling)
    const MIN_LH = 300;     // smallest unscaled UI height: header, steps and tabs stay visible

    let host = null, root = null, frame = null, bar = null, shell = null, dot = null, bodyEl = null;
    const state = { left: null, top: null, open: false, collapsed: false, w: W, h: H };

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    function save() {
        try { chrome.storage.local.set({ [KEY]: { ...state } }); } catch (e) { /* worker gone */ }
    }

    // ---------------------------------------------------------------
    //  styles (scoped to the shadow root)
    // ---------------------------------------------------------------
    const CSS = `
    :host { all: initial; }
    .shell {
        position: fixed; z-index: 2147483000;
        width: ${W}px;          /* v18.1: set from state.w by applySize() */
        border-radius: 10px; overflow: hidden;
        background: #0a1311;
        border: 1px solid #2f453d;
        border-radius: 14px;
        box-shadow: 0 22px 56px rgba(0,0,0,.6), 0 0 0 1px rgba(52,211,153,.22), 0 0 28px rgba(16,185,129,.12);
        font: 12px/1.45 "Segoe UI", "Nirmala UI", system-ui, sans-serif;
        color: #e4e7eb;
        display: none;
    }
    .shell.open { display: block; }
    .shell.dragging { box-shadow: 0 24px 60px rgba(0,0,0,.7); }

    .bar {
        height: ${BAR}px; display: flex; align-items: center; gap: 8px;
        padding: 0 6px 0 10px;
        background: linear-gradient(90deg, rgba(16,185,129,.18), rgba(18,27,41,.95) 40%, #0d141f);
        border-bottom: 1px solid #1b2636;
        cursor: grab; user-select: none;
        touch-action: none;
    }
    .bar.grabbing { cursor: grabbing; }
    .grip { color: #4b5360; letter-spacing: 1px; font-size: 11px; }
    .ttl { font-weight: 700; font-size: 10.5px; letter-spacing: 1.5px; color: #e4e7eb; }
    .ttl { display: flex; align-items: center; }
    .ttl img { width: 16px; height: 16px; border-radius: 4px; margin-right: 6px; }
    .ttl b { color: #facc15; margin-left: 4px; }
    .dot img { width: 16px; height: 16px; border-radius: 4px; }
    .hint { font-size: 9px; color: #6b7480; letter-spacing: .4px; }
    .sp { margin-left: auto; }
    .ico {
        width: 22px; height: 20px; display: grid; place-items: center;
        background: none; border: 1px solid transparent; border-radius: 5px;
        color: #9aa3ae; font: 700 12px/1 inherit; cursor: pointer;
    }
    .ico:hover { background: #1c2129; border-color: #303744; color: #e4e7eb; }
    .ico.x:hover { background: #2a1a19; border-color: #d9645c; color: #d9645c; }

    .body { height: ${H}px; transition: height .16s ease; overflow: hidden; }
    .shell.collapsed .body { height: 0 !important; }
    /* The iframe always lays the UI out at its own 420-px width; a CSS scale draws it
       at the panel's size, so nothing inside reflows or breaks when resizing. */
    iframe { width: ${W}px; height: ${H}px; border: 0; display: block; background: #0a1311; }

    /* v18.1: resize grips in both bottom corners */
    .rs {
        position: absolute; bottom: 0; z-index: 3; width: 22px; height: 22px;
        touch-action: none; opacity: .7; transition: opacity .15s;
        --g: #56667e;
    }
    .rs.r { right: 0; cursor: nwse-resize;
        background: linear-gradient(135deg, transparent 35%, var(--g) 35% 41%, transparent 41% 51%, var(--g) 51% 57%, transparent 57% 67%, var(--g) 67% 73%, transparent 73%); }
    .rs.l { left: 0; cursor: nesw-resize;
        background: linear-gradient(225deg, transparent 35%, var(--g) 35% 41%, transparent 41% 51%, var(--g) 51% 57%, transparent 57% 67%, var(--g) 67% 73%, transparent 73%); }
    .rs:hover, .shell.resizing .rs { opacity: 1; --g: #34d399; }
    .shell.collapsed .rs { display: none; }
    .shell.resizing .body { transition: none; }

    /* Launcher — a small pill that brings the panel back once it is closed. */
    .dot {
        position: fixed; z-index: 2147483000;
        right: 16px; bottom: 16px;
        display: flex; align-items: center; gap: 6px;
        padding: 8px 12px; border-radius: 20px;
        background: linear-gradient(180deg, #fde047, #eab308);
        color: #1a1203; border: none;
        font: 700 10.5px/1 "Segoe UI", Inter, system-ui, sans-serif; letter-spacing: 1px;
        box-shadow: 0 8px 22px rgba(0,0,0,.45), 0 0 18px rgba(250,204,21,.35);
        cursor: pointer;
    }
    .dot:hover { filter: brightness(1.08); }
    .dot.hide { display: none; }
    `;

    // ---------------------------------------------------------------
    //  build
    // ---------------------------------------------------------------
    function build() {
        if (host) return;

        host = document.createElement('div');
        host.id = 'ivk-automator-panel';
        // At document_start there is no <body> yet, so fall back to <html>; once the
        // document is parsed, move into <body> where a fixed-position child belongs.
        (document.body || document.documentElement).appendChild(host);
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', () => {
                if (document.body && host.parentNode !== document.body) document.body.appendChild(host);
            }, { once: true });
        }
        root = host.attachShadow({ mode: 'open' });

        const style = document.createElement('style');
        style.textContent = CSS;

        shell = document.createElement('div');
        shell.className = 'shell';

        bar = document.createElement('div');
        bar.className = 'bar';
        bar.innerHTML =
            '<span class="grip">⣿</span>' +
            '<span class="ttl"><img src="' + chrome.runtime.getURL('icons/icon32.png') + '" alt="">IVAC VISA <b>KIT</b></span>' +
            '<span class="hint">drag me</span>' +
            '<span class="sp"></span>' +
            '<button class="ico min" title="Collapse / expand (or double-click the bar)">–</button>' +
            '<button class="ico x"   title="Close panel">✕</button>';

        const body = bodyEl = document.createElement('div');
        body.className = 'body';
        frame = document.createElement('iframe');
        // #panel tells popup.js it is running as the in-page panel rather than the
        // toolbar popup, so it can swap the DETACH button for a hint.
        frame.src = chrome.runtime.getURL('popup.html') + '#panel';
        frame.setAttribute('allow', 'clipboard-read; clipboard-write');
        body.appendChild(frame);

        shell.appendChild(bar);
        shell.appendChild(body);

        // v18.1: corner grips. They are OUR elements laid over the iframe's corners,
        // for the same reason the title bar is: the iframe would swallow the drag.
        const tip = 'Drag to resize · double-click: original size';
        ['l', 'r'].forEach(side => {
            const g = document.createElement('div');
            g.className = 'rs ' + side;
            g.title = tip;
            g.addEventListener('pointerdown', (e) => onResize(e, side));
            g.addEventListener('dblclick', (e) => { e.stopPropagation(); resetSize(); });
            shell.appendChild(g);
        });

        dot = document.createElement('button');
        dot.className = 'dot';
        dot.innerHTML = '<img src="' + chrome.runtime.getURL('icons/icon32.png') + '" alt="">VISA KIT';
        dot.title = 'Open the IVAC Visa Kit console';

        root.appendChild(style);
        root.appendChild(shell);
        root.appendChild(dot);

        // ---- wiring
        bar.querySelector('.min').addEventListener('click', (e) => { e.stopPropagation(); collapse(); });
        bar.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); show(false); });
        bar.addEventListener('dblclick', collapse);
        dot.addEventListener('click', () => show(true));
        bar.addEventListener('pointerdown', onGrab);
        window.addEventListener('resize', () => place(state.left, state.top));
    }

    // ---------------------------------------------------------------
    //  position
    // ---------------------------------------------------------------
    function height() {
        return BAR + (state.collapsed ? 0 : state.h);
    }

    // ---------------------------------------------------------------
    //  size (v18.1)
    // ---------------------------------------------------------------
    // state.w = panel width on screen, state.h = height of the UI area on screen.
    // The UI is scaled by w / 420; its unscaled height is h / scale.
    // v19: the iframe takes the panel's real size and the layout reflows inside it —
    // wider shows fields side by side, taller shows more without scrolling.
    function applySize() {
        shell.style.width = state.w + 'px';
        bodyEl.style.height = state.h + 'px';
        frame.style.width = state.w + 'px';
        frame.style.height = state.h + 'px';
        frame.style.transform = '';
    }

    // Keep a size inside the allowed range and (optionally) inside the window.
    function fitSize(w, h, top, fitWindow) {
        w = clamp(w, MIN_W, MAX_W);
        if (fitWindow) w = Math.min(w, Math.max(MIN_W, window.innerWidth));
        const minH = MIN_LH;
        let maxH = 4000;
        if (fitWindow) maxH = Math.max(minH, window.innerHeight - (top || 0) - BAR);
        return { w: Math.round(w), h: Math.round(clamp(h, minH, maxH)) };
    }

    function onResize(e, side) {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const x0 = e.clientX, y0 = e.clientY, w0 = state.w, h0 = state.h;
        const l0 = state.left, r0 = state.left + state.w, top = state.top;
        shell.classList.add('resizing');
        frame.style.pointerEvents = 'none';      // the iframe would eat pointermove

        const move = (ev) => {
            const dx = ev.clientX - x0, dy = ev.clientY - y0;
            let w = side === 'r' ? w0 + dx : w0 - dx;
            // stay inside the window: the right grip grows rightwards, the left one leftwards
            const room = side === 'r' ? window.innerWidth - l0 : r0;
            w = clamp(w, MIN_W, Math.max(MIN_W, Math.min(MAX_W, room)));
            const h = clamp(h0 + dy, MIN_LH, Math.max(MIN_LH, window.innerHeight - top - BAR));
            state.w = Math.round(w); state.h = Math.round(h);
            if (side === 'l') { state.left = r0 - state.w; shell.style.left = state.left + 'px'; }
            applySize();
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            shell.classList.remove('resizing');
            frame.style.pointerEvents = '';
            save();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    }

    function resetSize() {
        const right = state.left + state.w;
        state.w = W; state.h = H;
        applySize();
        // keep the panel's right edge where it was when it sits on the right half
        place(right > window.innerWidth / 2 ? right - W : state.left, state.top);
        save();
    }

    // Always leaves PAD pixels of the panel on screen, so it can never be dragged
    // somewhere you cannot grab it back from.
    function place(left, top) {
        const maxL = Math.max(0, window.innerWidth - state.w);
        const maxT = Math.max(0, window.innerHeight - height());
        const l = (left == null) ? maxL - 16 : clamp(left, -(state.w - 120), maxL + PAD);
        const t = (top == null) ? 70 : clamp(top, 0, maxT + PAD);
        state.left = l; state.top = t;
        shell.style.left = l + 'px';
        shell.style.top = t + 'px';
    }

    function onGrab(e) {
        if (e.button !== 0) return;
        const r = shell.getBoundingClientRect();
        const dx = e.clientX - r.left, dy = e.clientY - r.top;
        bar.classList.add('grabbing');
        shell.classList.add('dragging');
        // The iframe would eat pointermove the moment the cursor crossed into it.
        frame.style.pointerEvents = 'none';

        const move = (ev) => place(ev.clientX - dx, ev.clientY - dy);
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            bar.classList.remove('grabbing');
            shell.classList.remove('dragging');
            frame.style.pointerEvents = '';
            save();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        e.preventDefault();
    }

    // ---------------------------------------------------------------
    //  visibility
    // ---------------------------------------------------------------
    function show(on) {
        build();
        state.open = !!on;
        shell.classList.toggle('open', state.open);
        dot.classList.toggle('hide', state.open);
        if (state.open) place(state.left, state.top);
        save();
    }

    function collapse(force) {
        state.collapsed = (force == null) ? !state.collapsed : !!force;
        shell.classList.toggle('collapsed', state.collapsed);
        bar.querySelector('.min').textContent = state.collapsed ? '□' : '–';
        place(state.left, state.top);
        save();
    }

    // ---------------------------------------------------------------
    //  messages
    // ---------------------------------------------------------------
    // From the toolbar popup's DETACH button, relayed by background.js.
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (!msg || !msg.action) return false;
        if (msg.action === 'panelOpen')   { show(true);  sendResponse({ success: true }); return true; }
        if (msg.action === 'panelClose')  { show(false); sendResponse({ success: true }); return true; }
        if (msg.action === 'panelToggle') { show(!state.open); sendResponse({ success: true, open: state.open }); return true; }
        return false;
    });

    // From popup.js running inside our iframe (cross-origin, so postMessage only).
    window.addEventListener('message', (ev) => {
        const d = ev.data;
        // Only our own iframe may drive the panel.
        if (!d || d.__visaPanel !== 1 || !frame || ev.source !== frame.contentWindow) return;
        if (d.cmd === 'close') show(false);
        if (d.cmd === 'collapse') collapse();
    });

    // ---------------------------------------------------------------
    //  boot — restore where the panel was last time
    // ---------------------------------------------------------------
    (async function boot() {
        let saved = {};
        try { saved = (await chrome.storage.local.get([KEY]))[KEY] || {}; } catch (e) {}
        build();
        state.left = (typeof saved.left === 'number') ? saved.left : null;
        state.top = (typeof saved.top === 'number') ? saved.top : null;
        // v18.1: size the user chose last time (first ever visit: the original 420 × 600)
        if (typeof saved.w === 'number' && typeof saved.h === 'number') {
            const f = fitSize(saved.w, saved.h, state.top || 0, true);
            state.w = f.w; state.h = f.h;
        }
        applySize();
        collapse(!!saved.collapsed);
        show(saved.open !== false);      // first ever visit: show it
    })();
})();
