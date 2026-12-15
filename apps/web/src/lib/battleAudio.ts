/**
 * Lightweight Web Audio synthesizer for the PvP Battle Arena:
 * fast hits (super / neutral / resisted), charged impacts, hexagonal shield block,
 * stat buffs/debuffs, switch chirp, form shift, KO sweep, and victory fanfare.
 * Automatically respects the global `sounds` preference and switches to crisp 8-bit square waves
 * when the retro Game Boy theme is active.
 */

export type BattleSfx =
  | 'fast_super'
  | 'fast_neutral'
  | 'fast_resisted'
  | 'charged_super'
  | 'charged_neutral'
  | 'charged_resisted'
  | 'shield'
  | 'buff_up'
  | 'buff_down'
  | 'switch'
  | 'form'
  | 'ko'
  | 'win'
  | 'lose'
  | 'draw'
  | 'ready'
  | 'countdown'
  | 'go';

let ctx: AudioContext | null = null;
let lastFastAt = 0;

function globalSoundsEnabled(): boolean {
  try {
    return localStorage.getItem('sounds') !== '0';
  } catch {
    return true;
  }
}

function isRetroTheme(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement?.dataset?.team === 'gameboy';
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx || ctx.state === 'closed') {
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }
  return ctx;
}

function tone(
  a: AudioContext,
  at: number,
  from: number,
  to: number,
  dur: number,
  vol: number,
  wave: OscillatorType,
) {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(Math.max(20, from), at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + Math.min(0.006, dur * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + dur + 0.015);
}

function noiseBurst(a: AudioContext, at: number, dur: number, freq: number, q: number, vol: number) {
  if (typeof a.createBiquadFilter !== 'function' || !a.sampleRate) return;
  const len = Math.max(1, Math.ceil(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const filt = a.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = freq;
  filt.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(filt).connect(g).connect(a.destination);
  src.onended = () => {
    try {
      src.disconnect();
      filt.disconnect();
      g.disconnect();
    } catch {}
  };
  src.start(at);
}

function render(a: AudioContext, kind: BattleSfx, retro: boolean) {
  const t = a.currentTime + 0.004;
  const w: OscillatorType = retro ? 'square' : 'triangle';
  const s: OscillatorType = retro ? 'square' : 'sine';

  switch (kind) {
    case 'fast_super':
      tone(a, t, 560, 290, 0.065, retro ? 0.06 : 0.1, w);
      tone(a, t + 0.025, 880, 1080, 0.055, retro ? 0.045 : 0.06, s);
      break;
    case 'fast_neutral':
      tone(a, t, 280, 130, 0.055, retro ? 0.05 : 0.085, w);
      noiseBurst(a, t, 0.035, 1100, 1.4, retro ? 0.04 : 0.05);
      break;
    case 'fast_resisted':
      tone(a, t, 145, 78, 0.05, retro ? 0.04 : 0.065, s);
      break;
    case 'charged_super':
      tone(a, t, 340, 110, 0.16, retro ? 0.08 : 0.14, retro ? 'square' : 'sawtooth');
      tone(a, t + 0.03, 740, 1180, 0.12, retro ? 0.06 : 0.09, s);
      tone(a, t + 0.07, 988, 1318, 0.14, retro ? 0.05 : 0.07, s);
      noiseBurst(a, t, 0.14, 1700, 0.9, 0.1);
      break;
    case 'charged_neutral':
      tone(a, t, 260, 88, 0.14, retro ? 0.075 : 0.13, w);
      tone(a, t + 0.03, 520, 320, 0.1, retro ? 0.05 : 0.07, s);
      noiseBurst(a, t, 0.11, 1100, 1.0, 0.09);
      break;
    case 'charged_resisted':
      tone(a, t, 170, 68, 0.12, retro ? 0.06 : 0.1, w);
      noiseBurst(a, t, 0.08, 600, 1.6, 0.055);
      break;
    case 'shield':
      // Crisp crystalline hexagonal barrier clang + shimmer.
      tone(a, t, 1046, 1568, 0.07, retro ? 0.06 : 0.09, s);
      tone(a, t + 0.02, 1318, 988, 0.16, retro ? 0.045 : 0.08, w);
      tone(a, t + 0.05, 2093, 1976, 0.18, retro ? 0.03 : 0.05, s);
      noiseBurst(a, t, 0.07, 3200, 2.5, 0.06);
      break;
    case 'buff_up':
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(a, t + i * 0.042, f, f * 1.02, 0.08, retro ? 0.045 : 0.065, s));
      break;
    case 'buff_down':
      [587.33, 493.88, 392.0, 311.13].forEach((f, i) => tone(a, t + i * 0.046, f, f * 0.97, 0.085, retro ? 0.045 : 0.065, w));
      break;
    case 'switch':
      tone(a, t, 440, 740, 0.07, retro ? 0.05 : 0.07, s);
      tone(a, t + 0.07, 660, 990, 0.085, retro ? 0.045 : 0.065, s);
      break;
    case 'form':
      [587.33, 880, 1174.66].forEach((f, i) => tone(a, t + i * 0.05, f, f * 1.12, 0.12, retro ? 0.045 : 0.065, s));
      break;
    case 'ko':
      tone(a, t, 310, 62, 0.34, retro ? 0.08 : 0.13, retro ? 'square' : 'sawtooth');
      noiseBurst(a, t + 0.02, 0.22, 520, 0.8, 0.09);
      break;
    case 'win':
      [
        [523.25, 0, 0.09],
        [659.25, 0.08, 0.09],
        [783.99, 0.16, 0.09],
        [1046.5, 0.25, 0.28],
      ].forEach(([f, d, dur]) => tone(a, t + d!, f!, f!, dur!, retro ? 0.055 : 0.08, w));
      break;
    case 'lose':
      [
        [392.0, 0, 0.12],
        [349.23, 0.12, 0.12],
        [311.13, 0.24, 0.24],
      ].forEach(([f, d, dur]) => tone(a, t + d!, f!, f! * 0.98, dur!, retro ? 0.05 : 0.07, w));
      break;
    case 'draw':
      [440, 440].forEach((f, i) => tone(a, t + i * 0.13, f, f, 0.1, retro ? 0.045 : 0.06, s));
      break;
    case 'ready':
      tone(a, t, 880, 1174, 0.05, retro ? 0.035 : 0.045, s);
      break;
    case 'countdown':
      tone(a, t, 587.33, 587.33, 0.075, retro ? 0.045 : 0.06, s);
      break;
    case 'go':
      tone(a, t, 783.99, 1046.5, 0.14, retro ? 0.06 : 0.085, w);
      tone(a, t + 0.04, 1046.5, 1318.5, 0.16, retro ? 0.045 : 0.065, s);
      break;
  }
}

/** Play a battle sound effect when both global app audio and the arena sound toggle are enabled. */
export function playBattleSfx(kind: BattleSfx, enabled = true) {
  if (!enabled || !globalSoundsEnabled()) return;
  if (kind.startsWith('fast_')) {
    const now = Date.now();
    if (now - lastFastAt < 90) return; // avoid harsh buzzing at 4x replay speed
    lastFastAt = now;
  }
  const a = getCtx();
  if (!a) return;
  const retro = isRetroTheme();
  if (a.state !== 'running') {
    const req = Date.now();
    void a
      .resume()
      .then(() => {
        if (a.state === 'running' && Date.now() - req < 600) render(a, kind, retro);
      })
      .catch(() => {});
    return;
  }
  render(a, kind, retro);
}
