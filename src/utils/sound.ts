// Synthesized alert sounds ported from offscreen.js so OTP chimes and
// alarm bells play directly in the web console without external audio files.

export type SoundKind = 'otp' | 'siren' | 'alert' | 'success';

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function chimePcm(freqs: number[], noteSec: number, gapSec: number, sr: number): Float32Array {
  const step = Math.round((noteSec + gapSec) * sr);
  const len = Math.round(noteSec * 2.2 * sr);
  const out = new Float32Array(step * (freqs.length - 1) + len);
  freqs.forEach((f, k) => {
    const offset = k * step;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.006) * Math.exp(-t * 5.5);
      out[offset + i] += env * (0.72 * Math.sin(2 * Math.PI * f * t) + 0.18 * Math.sin(4 * Math.PI * f * t));
    }
  });
  return out;
}

function alarmBellPcm(bursts: number, sr: number): Float32Array {
  const RING = 1.4;
  const GAP = 0.24;
  const RATE = 19;
  const TAIL = 0.18;
  const partials = [
    [1150, 0.7, 3.0],
    [2290, 0.7, 4.0],
    [3170, 1.0, 5.0],
    [4480, 0.6, 7.0],
    [6200, 0.2, 12.0],
  ];
  const per = RING + GAP;
  const n = Math.round((per * (bursts - 1) + RING + TAIL) * sr);
  const out = new Float32Array(n);
  const ph = partials.map((_, k) => k * 1.7);
  const amp = partials.map(() => 0);
  const dec = partials.map((p) => Math.exp(-p[2] / sr));
  const damp = Math.exp(-1 / (0.045 * sr));
  const every = Math.round(sr / RATE);
  let seed = 12345;
  let click = 0;
  let lastN = 0;

  const rnd = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const b = Math.floor(t / per);
    const inB = t - b * per;
    const ringing = b < bursts && inB < RING;
    if (ringing && Math.round(inB * sr) % every === 0) {
      for (let k = 0; k < partials.length; k++) amp[k] += partials[k][1];
      click = 1;
    }
    let s = 0;
    for (let k = 0; k < partials.length; k++) {
      ph[k] += (2 * Math.PI * partials[k][0]) / sr;
      s += amp[k] * Math.sin(ph[k]);
      amp[k] *= ringing ? dec[k] : dec[k] * damp;
    }
    const nz = rnd();
    s += 1.5 * click * (nz - lastN);
    lastN = nz;
    click *= 0.93;
    out[i] = s;
  }

  let pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
  const atk = Math.exp(-1 / (0.005 * sr));
  const rel = Math.exp(-1 / (0.06 * sr));
  let e = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(out[i]);
    e = v > e ? atk * e + (1 - atk) * v : rel * e + (1 - rel) * v;
    out[i] /= Math.max(e, 0.5 * pk || 1);
  }
  pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
  const drive = 2.5;
  const norm = Math.tanh(drive);
  if (pk > 0) {
    for (let i = 0; i < n; i++) out[i] = Math.tanh((drive * out[i]) / pk) / norm;
  }
  const fade = Math.round(0.015 * sr);
  for (let i = 0; i < fade && i < n; i++) out[n - 1 - i] *= i / fade;
  return out;
}

export function playAlertSound(kind: SoundKind, times = 1, volume = 0.85, enabled = true): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  try {
    const sr = ctx.sampleRate;
    let pcm: Float32Array;
    if (kind === 'siren') {
      pcm = alarmBellPcm(Math.max(1, Math.min(3, times)), sr);
    } else if (kind === 'otp') {
      pcm = chimePcm([1046.5, 1318.5, 1568.0], 0.13, 0.03, sr);
    } else if (kind === 'success') {
      pcm = chimePcm([784, 988, 1175, 1568], 0.12, 0.02, sr);
    } else {
      pcm = chimePcm([880, 659.3], 0.17, 0.05, sr);
    }

    let pk = 0;
    for (let i = 0; i < pcm.length; i++) pk = Math.max(pk, Math.abs(pcm[i]));
    const scale = kind === 'siren' ? 0.55 : 0.45;
    if (pk > 0) {
      for (let i = 0; i < pcm.length; i++) pcm[i] *= scale / pk;
    }

    const buf = ctx.createBuffer(1, pcm.length, sr);
    buf.getChannelData(0).set(pcm);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.05, Math.min(1, volume));
    src.buffer = buf;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  } catch {
    // Ignore autoplay blocks until user gesture occurs
  }
}
