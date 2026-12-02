// Generates the upgraded Multi-Tab Concurrent Chrome Extension
// (auto-launches N tabs with Proxy-based per-tab localStorage isolation).

export interface ExtensionFileBundle {
  filename: string;
  description: string;
  content: string;
}

export function buildMultiTabExtensionBundle(appOrigin: string): ExtensionFileBundle[] {
  const safeOrigin = appOrigin.replace(/\/+$/, '');
  const originPattern = safeOrigin.startsWith('http') ? `${safeOrigin}/*` : 'http://localhost:3000/*';
  const peerOrigin = safeOrigin.includes('ais-dev-')
    ? safeOrigin.replace('ais-dev-', 'ais-pre-')
    : safeOrigin.includes('ais-pre-')
      ? safeOrigin.replace('ais-pre-', 'ais-dev-')
      : '';
  const extraMatches = [
    originPattern,
    ...(peerOrigin ? [`${peerOrigin}/*`] : []),
    'http://localhost:3000/*',
    'https://*.vercel.app/*',
    'https://*.asia-southeast1.run.app/*',
    'https://*.run.app/*',
  ];
  const uniqueMatches = Array.from(new Set(extraMatches));

  const manifestJson = `{
  "manifest_version": 3,
  "name": "IVAC MultiDesk Bridge",
  "version": "20.2.0",
  "description": "Auto-launches and runs unlimited concurrent appointment.ivacbd.com tabs with per-tab session isolation.",
  "permissions": [
    "storage",
    "cookies",
    "notifications",
    "alarms",
    "tabs",
    "scripting",
    "unlimitedStorage",
    "offscreen",
    "clipboardWrite"
  ],
  "host_permissions": [
    "https://api.ivacbd.com/*",
    "https://ivacbd.com/*",
    "https://appointment.ivacbd.com/*"
  ],
  "externally_connectable": {
    "matches": ${JSON.stringify(uniqueMatches, null, 6).replace(/\n/g, '\n    ')}
  },
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": [
        "https://ivacbd.com/*",
        "https://appointment.ivacbd.com/*"
      ],
      "js": [
        "tab_isolate.js",
        "page.js",
        "dom.js"
      ],
      "world": "MAIN",
      "run_at": "document_start"
    },
    {
      "matches": [
        "https://ivacbd.com/*",
        "https://appointment.ivacbd.com/*"
      ],
      "js": [
        "content.js",
        "panel.js"
      ],
      "world": "ISOLATED",
      "run_at": "document_start"
    }
  ],
  "web_accessible_resources": [
    {
      "resources": [
        "popup.html",
        "popup.css",
        "popup.js"
      ],
      "matches": [
        "https://ivacbd.com/*",
        "https://appointment.ivacbd.com/*"
      ]
    }
  ],
  "action": {
    "default_popup": "popup.html",
    "default_title": "IVAC MultiDesk Bridge"
  }
}`;

  // Proxy-isolates localStorage inside each tab's own sessionStorage so 5+ tabs
  // in the same Chrome window never overwrite each other's IVAC Bearer token.
  const tabIsolateJs = `// tab_isolate.js — Runs BEFORE React & page.js at document_start (MAIN world).
// Proxies window.localStorage to window.sessionStorage so every tab keeps its own
// IVAC login session and Bearer token without colliding with other open tabs.
(function () {
  if (window.__ivkTabIsolated) return;
  window.__ivkTabIsolated = true;
  const PREFIX = '__ivk_ls_tab__:';
  const ss = window.sessionStorage;

  const getAllKeys = () => {
    const keys = [];
    for (let i = 0; i < ss.length; i++) {
      const k = ss.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k.slice(PREFIX.length));
    }
    return keys;
  };

  const base = {
    get length() {
      return getAllKeys().length;
    },
    key(index) {
      const keys = getAllKeys();
      return index >= 0 && index < keys.length ? keys[index] : null;
    },
    getItem(k) {
      return ss.getItem(PREFIX + String(k));
    },
    setItem(k, v) {
      ss.setItem(PREFIX + String(k), String(v));
    },
    removeItem(k) {
      ss.removeItem(PREFIX + String(k));
    },
    clear() {
      getAllKeys().forEach((k) => ss.removeItem(PREFIX + k));
    }
  };

  const isolatedProxy = new Proxy(base, {
    get(target, prop) {
      if (prop in target) {
        const val = target[prop];
        return typeof val === 'function' ? val.bind(target) : val;
      }
      if (typeof prop === 'symbol') return undefined;
      return ss.getItem(PREFIX + prop);
    },
    set(target, prop, value) {
      if (prop === 'length' || typeof prop === 'symbol') return false;
      ss.setItem(PREFIX + String(prop), String(value));
      return true;
    },
    deleteProperty(_target, prop) {
      if (typeof prop === 'symbol') return false;
      ss.removeItem(PREFIX + String(prop));
      return true;
    },
    has(target, prop) {
      if (prop in target) return true;
      if (typeof prop === 'symbol') return false;
      return ss.getItem(PREFIX + prop) !== null;
    },
    ownKeys() {
      return getAllKeys();
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === 'symbol') return undefined;
      const val = ss.getItem(PREFIX + prop);
      if (val === null) return undefined;
      return { enumerable: true, configurable: true, writable: true, value: val };
    }
  });

  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      enumerable: true,
      get() {
        return isolatedProxy;
      }
    });
  } catch (err) {
    console.warn('[IVAC MultiDesk] Could not isolate localStorage:', err);
  }
})();`;

  const backgroundJs = `// background.js — Auto-Launching Multi-Tab Concurrent Orchestrator (v20.2.0)
// Receives a batch of N profiles from IVAC MultiDesk, automatically opens N isolated
// appointment.ivacbd.com tabs, binds each profile to its own tab, and runs all N concurrently.

const TAB_MATCH = ['https://appointment.ivacbd.com/*', 'https://ivacbd.com/*'];
const PAY_TAB_RE = /^https:\\/\\/checkout\\.dgpay\\.net\\/payment\\/payment-methods/i;
const SESSIONS = new Map(); // tabId -> { profileId, cfg, running, paused, stage, progress, resuming }
const EVENT_SUBSCRIBERS = new Set();

async function listIvacTabs() {
  const tabs = await chrome.tabs.query({ url: TAB_MATCH });
  return tabs.map((t) => {
    const sess = SESSIONS.get(t.id);
    return {
      tabId: t.id,
      windowId: t.windowId,
      incognito: !!t.incognito,
      url: t.url || '',
      title: t.title || 'IVAC Tab #' + t.id,
      boundProfileId: sess ? sess.profileId : null,
      running: sess ? !!sess.running : false
    };
  });
}

async function forwardToTab(tabId, action, data, timeout) {
  try {
    const res = await chrome.tabs.sendMessage(Number(tabId), { action, data, timeout });
    return res || { success: false, error: 'No response from tab #' + tabId };
  } catch (err) {
    return { success: false, error: 'Tab #' + tabId + ' unreachable: ' + err.message };
  }
}

function waitForTabReady(tabId, timeoutMs = 30000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpd);
      clearTimeout(timer);
      setTimeout(resolve, 1400);
    };
    const onUpd = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpd);
  });
}

function broadcastToWebConsole(payload) {
  for (const port of EVENT_SUBSCRIBERS) {
    try { port.postMessage(payload); }
    catch (_) { EVENT_SUBSCRIBERS.delete(port); }
  }
}

async function resumeTabSession(tabId) {
  const sess = SESSIONS.get(tabId);
  if (!sess || !sess.running || sess.paused || !sess.cfg || sess.resuming) return;
  sess.resuming = true;
  try {
    const ping = await forwardToTab(tabId, 'ping', {}, 6000);
    if (ping?.success && ping.result?.running) return;
    if (Array.isArray(sess.cfg.files) && sess.cfg.files.length) {
      await forwardToTab(tabId, 'setFiles', { files: sess.cfg.files }, 30000);
    }
    const cfg = Object.assign({}, sess.cfg, { resume: Object.assign({}, sess.progress || {}) });
    const verb = cfg?.toggles?.apiMode ? 'startApiFlow' : 'startFlow';
    await forwardToTab(tabId, verb, cfg, 20000);
  } finally {
    setTimeout(() => {
      const cur = SESSIONS.get(tabId);
      if (cur) cur.resuming = false;
    }, 3000);
  }
}

// Watch gateway tabs opened by the IVAC site and map them back to the opener's profile
chrome.tabs.onUpdated.addListener((_tabId, info, tab) => {
  const url = info.url || (info.status === 'complete' && tab?.url) || '';
  if (!url || !PAY_TAB_RE.test(url)) return;
  const openerId = tab?.openerTabId;
  const sess = openerId != null ? SESSIONS.get(openerId) : null;
  if (sess && sess.profileId) {
    sess.running = false;
    broadcastToWebConsole({
      action: 'tabEvent',
      tabId: openerId,
      profileId: sess.profileId,
      type: 'payment',
      payload: { webview_url: url, source: 'tab' }
    });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  SESSIONS.delete(tabId);
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.action !== 'pageEvent') return false;
  const tabId = sender?.tab?.id;
  if (tabId == null) return false;

  const sess = SESSIONS.get(tabId) || {};
  if (msg.type === 'ready' && sess.running && !sess.paused) {
    setTimeout(() => resumeTabSession(tabId), 1800);
  }
  if (msg.type === 'stage' && msg.payload) {
    sess.stage = msg.payload.step;
    SESSIONS.set(tabId, sess);
  } else if (msg.type === 'checkpoint' && msg.payload) {
    sess.progress = Object.assign({}, sess.progress || {}, msg.payload);
    SESSIONS.set(tabId, sess);
  } else if (msg.type === 'paused') {
    sess.paused = true;
    SESSIONS.set(tabId, sess);
  } else if (msg.type === 'resumed') {
    sess.paused = false;
    SESSIONS.set(tabId, sess);
  } else if (msg.type === 'payment' || msg.type === 'reserved') {
    sess.running = false;
    SESSIONS.set(tabId, sess);
  }

  broadcastToWebConsole({
    action: 'tabEvent',
    tabId,
    profileId: sess.profileId || null,
    type: msg.type,
    payload: msg.payload || {}
  });
  return false;
});

chrome.runtime.onConnectExternal.addListener((port) => {
  EVENT_SUBSCRIBERS.add(port);
  port.onDisconnect.addListener(() => EVENT_SUBSCRIBERS.delete(port));
});

chrome.runtime.onMessageExternal.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.action) return false;

  (async () => {
    switch (msg.action) {
      case 'bridge_ping': {
        sendResponse({ ok: true, version: '20.2.0', tabs: await listIvacTabs() });
        return;
      }
      case 'bridge_listTabs': {
        sendResponse({ ok: true, tabs: await listIvacTabs() });
        return;
      }
      case 'bridge_bindTab': {
        const { tabId, profileId } = msg.data || {};
        const prev = SESSIONS.get(Number(tabId)) || {};
        SESSIONS.set(Number(tabId), { ...prev, profileId: profileId || null });
        sendResponse({ ok: true, tabs: await listIvacTabs() });
        return;
      }
      // Auto-launch N isolated tabs for N profiles in one shot
      case 'bridge_launchBatch': {
        const items = Array.isArray(msg.data?.items) ? msg.data.items : [];
        const results = [];
        for (let i = 0; i < items.length; i++) {
          const { profileId, cfg, existingTabId } = items[i];
          let tabId = existingTabId ? Number(existingTabId) : null;
          if (tabId) {
            try {
              const t = await chrome.tabs.get(tabId);
              if (!t || !/ivacbd\\.com/i.test(t.url || '')) tabId = null;
            } catch (_) { tabId = null; }
          }
          if (!tabId) {
            const created = await chrome.tabs.create({
              url: 'https://appointment.ivacbd.com/',
              active: i === 0
            });
            tabId = created.id;
            await waitForTabReady(tabId);
          }
          SESSIONS.set(tabId, { profileId, cfg, running: true, paused: false, progress: {} });
          if (Array.isArray(cfg?.files) && cfg.files.length) {
            await forwardToTab(tabId, 'setFiles', { files: cfg.files }, 30000);
          }
          const verb = cfg?.toggles?.apiMode ? 'startApiFlow' : 'startFlow';
          const res = await forwardToTab(tabId, verb, cfg, 20000);
          results.push({ profileId, tabId, ok: !!res.success, error: res.error || null });
          if (i < items.length - 1) await new Promise((r) => setTimeout(r, 1200));
        }
        sendResponse({ ok: true, results, tabs: await listIvacTabs() });
        return;
      }
      case 'bridge_startProfile': {
        const { tabId, profileId, cfg } = msg.data || {};
        if (!tabId) { sendResponse({ ok: false, error: 'Missing tabId' }); return; }
        SESSIONS.set(Number(tabId), { profileId, cfg, running: true, paused: false, progress: {} });
        if (Array.isArray(cfg?.files) && cfg.files.length) {
          await forwardToTab(tabId, 'setFiles', { files: cfg.files }, 30000);
        }
        const verb = cfg?.toggles?.apiMode ? 'startApiFlow' : 'startFlow';
        const res = await forwardToTab(tabId, verb, cfg, 20000);
        sendResponse({ ok: !!res.success, result: res.result, error: res.error });
        return;
      }
      case 'bridge_tabCommand': {
        const { tabId, command, data, timeout } = msg.data || {};
        if (!tabId || !command) { sendResponse({ ok: false, error: 'Missing tabId or command' }); return; }
        const sess = SESSIONS.get(Number(tabId));
        if (sess) {
          if (command === 'stopFlow') sess.running = false;
          else if (command === 'pauseFlow') sess.paused = true;
          else if (command === 'resumeFlow') sess.paused = false;
        }
        const res = await forwardToTab(tabId, command, data || {}, timeout || 30000);
        sendResponse({ ok: !!res.success, result: res.result, error: res.error });
        return;
      }
      default:
        sendResponse({ ok: false, error: 'Unknown bridge action: ' + msg.action });
    }
  })();

  return true;
});`;

  return [
    {
      filename: 'manifest.json',
      description: 'Loads tab_isolate.js first + connects IVAC MultiDesk website directly to Chrome.',
      content: manifestJson,
    },
    {
      filename: 'tab_isolate.js',
      description: 'Proxy-isolates localStorage per tab so 5+ concurrent IVAC accounts never collide.',
      content: tabIsolateJs,
    },
    {
      filename: 'background.js',
      description: 'Auto-opens N tabs via bridge_launchBatch and runs all N profiles simultaneously.',
      content: backgroundJs,
    },
  ];
}
