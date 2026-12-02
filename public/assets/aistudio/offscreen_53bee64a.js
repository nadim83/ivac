// offscreen.js — alert-sound player (v15.1) + clipboard helper (v17).
//
// Chrome lets an extension's offscreen document (reason AUDIO_PLAYBACK) play
// audio with no user gesture, so these sounds ring even when the popup / panel
// is closed or the IVAC tab is in the background. background.js creates this
// document on demand and sends { target:'offscreen', action:'play', sound, times }.
//
// Every sound is synthesised here into a WAV — no audio files to ship.
//   otp     — bright three-note chime        (OTP was sent to your phone)
//   siren   — loud warning alarm bell        (slot check started ×1, payment page ×3)
//   alert   — two-tone attention beep        (pause, cool-down, watchdog, errors)
//   success — four-note rising chime         (test / reserved)

const SR = 44100;

function toWavUrl(samples) {
    const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
        const x = Math.max(-1, Math.min(1, samples[i]));
        v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

// Plucked-bell notes: sine + a little 2nd harmonic, exponential decay.
function chime(freqs, noteSec, gapSec) {
    const step = Math.round((noteSec + gapSec) * SR), len = Math.round(noteSec * 2.2 * SR);
    const out = new Float32Array(step * (freqs.length - 1) + len);
    freqs.forEach((f, k) => {
        const o = k * step;
        for (let i = 0; i < len; i++) {
            const t = i / SR;
            const env = Math.min(1, t / 0.006) * Math.exp(-t * 5.5);
            out[o + i] += env * (0.72 * Math.sin(2 * Math.PI * f * t) + 0.18 * Math.sin(4 * Math.PI * f * t));
        }
    });
    return out;
}

// v18.1: loud warning bell — an electric alarm bell (fire / school bell). A clapper
// strikes a steel gong 19 times a second, so the gong never stops ringing:
// "BRRRRING". When a burst ends the clapper rests on the gong and stops it fast,
// so ×3 is three distinct rings. The partials sit at 1–6 kHz, where the ear is
// most sensitive, and are spread over many hearing bands — it sounds much louder
// than the old siren at the same volume setting.
function alarmBell(bursts) {
    const RING = 1.6, GAP = 0.26, RATE = 19, TAIL = 0.2;        // seconds, seconds, strikes/s, seconds
    const P = [                                                  // [Hz, strike level, decay per second]
        [1150, 0.70, 3.0], [2290, 0.70, 4.0], [3170, 1.00, 5.0], [4480, 0.60, 7.0], [6200, 0.20, 12.0]
    ];
    const per = RING + GAP, n = Math.round((per * (bursts - 1) + RING + TAIL) * SR);
    const out = new Float32Array(n);
    const ph = P.map((_, k) => k * 1.7), amp = P.map(() => 0);
    const dec = P.map(p => Math.exp(-p[2] / SR)), damp = Math.exp(-1 / (0.045 * SR));
    const every = Math.round(SR / RATE);
    let seed = 12345, click = 0, lastN = 0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
    for (let i = 0; i < n; i++) {
        const t = i / SR, b = Math.floor(t / per), inB = t - b * per;
        const ringing = b < bursts && inB < RING;
        if (ringing && Math.round(inB * SR) % every === 0) {     // clapper hits the gong
            for (let k = 0; k < P.length; k++) amp[k] += P[k][1];
            click = 1;
        }
        let s = 0;
        for (let k = 0; k < P.length; k++) {
            ph[k] += 2 * Math.PI * P[k][0] / SR;
            s += amp[k] * Math.sin(ph[k]);
            amp[k] *= ringing ? dec[k] : dec[k] * damp;
        }
        const nz = rnd(); s += 1.5 * click * (nz - lastN); lastN = nz; click *= 0.93;   // metallic clack
        out[i] = s;
    }
    // Level it: a fast AGC evens out the strike ripple, then soft clipping raises the
    // average level (loudness) without hard digital clipping.
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
    const atk = Math.exp(-1 / (0.005 * SR)), rel = Math.exp(-1 / (0.06 * SR));
    let e = 0;
    for (let i = 0; i < n; i++) {
        const v = Math.abs(out[i]);
        e = v > e ? atk * e + (1 - atk) * v : rel * e + (1 - rel) * v;
        out[i] /= Math.max(e, 0.5 * pk);
    }
    pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
    const drive = 2.5, norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) out[i] = Math.tanh(drive * out[i] / pk) / norm;
    const fade = Math.round(0.015 * SR);
    for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
    return out;
}

const CACHE = {};
function urlFor(sound, times) {
    const key = sound + ':' + times;
    if (CACHE[key]) return CACHE[key];
    let pcm;
    // 'siren' keeps its name (background.js sends it) but is now the loud alarm bell.
    if (sound === 'siren') pcm = alarmBell(Math.max(1, Math.min(5, times || 1)));
    else if (sound === 'otp') pcm = chime([1046.5, 1318.5, 1568.0], 0.13, 0.03);
    else if (sound === 'success') pcm = chime([784, 988, 1175, 1568], 0.12, 0.02);
    else pcm = chime([880, 659.3], 0.17, 0.05);              // 'alert'
    // Normalise: the alarm bell hits 0.97 (it's an emergency), chimes 0.8 — never clip.
    let pk = 0; for (let i = 0; i < pcm.length; i++) pk = Math.max(pk, Math.abs(pcm[i]));
    const target = sound === 'siren' ? 0.97 : 0.8;
    if (pk > 0) for (let i = 0; i < pcm.length; i++) pcm[i] *= target / pk;
    return (CACHE[key] = toWavUrl(pcm));
}

let current = null;
function play(sound, times, volume) {
    try { if (current) { current.pause(); current = null; } } catch (_) {}
    const a = new Audio(urlFor(sound, times));
    a.volume = Math.max(0.05, Math.min(1, volume == null ? 0.9 : volume));
    current = a;
    return a.play().then(() => true).catch(() => false);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'offscreen') return false;
    if (msg.action === 'play') {
        play(msg.sound, msg.times, msg.volume).then(ok => sendResponse({ ok }));
        return true;
    }
    // v17: copy text (the payment link) to the clipboard. The offscreen document has
    // the CLIPBOARD reason, so execCommand('copy') works with no user click.
    if (msg.action === 'copy') {
        let ok = false;
        try {
            const ta = document.createElement('textarea');
            ta.value = String(msg.text || '');
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed'; ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            ta.remove();
        } catch (_) { ok = false; }
        sendResponse({ ok });
        return true;
    }
    if (msg.action === 'stop') {
        try { if (current) current.pause(); } catch (_) {}
        sendResponse({ ok: true });
        return true;
    }
    return false;
});
