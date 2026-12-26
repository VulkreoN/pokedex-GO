/**
 * Small rewards for actions: soft synthesized sounds (no files to download), a short vibration where phones allow
 * it, and confetti when a collection is complete. Sounds and vibrations can be switched off in Me; confetti follows
 * the device's "reduce motion" setting.
 */
import { useSyncExternalStore } from 'react';

type Pref = 'sounds' | 'haptics';
const listeners = new Set<() => void>();
const read = (k: Pref) => {
  try {
    return localStorage.getItem(`fx-${k}`) !== '0';
  } catch {
    return true;
  }
};
export function setFeedbackPref(k: Pref, on: boolean) {
  try {
    localStorage.setItem(`fx-${k}`, on ? '1' : '0');
  } catch {}
  listeners.forEach((l) => l());
  // A sample of what was just switched on.
  if (on) feedback('tick');
}
export function useFeedbackPref(k: Pref): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => read(k),
    () => true,
  );
}

type AudioCtxCtor = typeof AudioContext;
function audioCtor(): AudioCtxCtor | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtxCtor }).webkitAudioContext ?? null;
}

let audio: AudioContext | null = null;
let lastAudioTime = -1;
let lastPlayWall = 0;
let lastCueQueuedAt = 0;

function resetAudio() {
  if (audio) {
    try {
      if (audio.state !== 'closed') void audio.close().catch(() => {});
    } catch {}
  }
  audio = null;
  lastAudioTime = -1;
  lastPlayWall = 0;
  lastCueQueuedAt = 0;
}

function getOrCreateCtx(): AudioContext | null {
  const Ctor = audioCtor();
  if (!Ctor) return null;
  // iOS Safari moves AudioContext to "interrupted" after switching apps (e.g. Pokémon GO) and often cannot resume it.
  if (audio && (audio.state === 'closed' || (audio.state as string) === 'interrupted')) {
    resetAudio();
  }
  if (!audio) {
    try {
      audio = new Ctor({ latencyHint: 'interactive' });
    } catch {
      audio = new Ctor();
    }
  }
  return audio;
}

/**
 * Wakes Web Audio inside a real user gesture (touchend / click / keydown).
 * - Never detaches permanently: returning from another app (iOS 'interrupted') or re-enabling sounds in Me re-arms it.
 * - Plays a 1-sample silent buffer when resuming (required on iOS WebKit so subsequent async feedback() calls play).
 */
export function unlockAudio(): AudioContext | null {
  if (!read('sounds')) return null;
  const a = getOrCreateCtx();
  if (!a) return null;
  if (a.state !== 'running') {
    void a.resume().catch(() => {});
    try {
      const silent = a.createBuffer(1, 1, 22050);
      const src = a.createBufferSource();
      src.buffer = silent;
      src.connect(a.destination);
      src.start(0);
    } catch {}
  }
  return a;
}

/** Test helper to reset module-level AudioContext state between unit tests. */
export function _resetFeedbackAudioForTest() {
  resetAudio();
}

/** Where the player last tapped, so the Caterpie theme can drop crumbs on the Pokémon just ticked. */
let lastTap: { x: number; y: number; at: number } | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { lastTap = { x: e.clientX, y: e.clientY, at: Date.now() }; }, { capture: true, passive: true });
  const wake = () => {
    if (!read('sounds')) return;
    if (!audio || audio.state !== 'running') unlockAudio();
  };
  // Use real user-activation gestures (NOT pointerdown, which iOS Safari ignores for AudioContext.resume()).
  window.addEventListener('touchend', wake, { capture: true, passive: true });
  window.addEventListener('click', wake, { capture: true, passive: true });
  window.addEventListener('keydown', wake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && read('sounds') && audio) {
      if ((audio.state as string) === 'interrupted') resetAudio();
      else if (audio.state !== 'running') void audio.resume().catch(() => {});
    }
  });
}

/** One soft note: a sine with a quick attack and a short fade, optionally gliding to another pitch. */
function note(a: AudioContext, at: number, from: number, to: number, dur: number, volume: number) {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

export type FeedbackKind = 'tick' | 'untick' | 'drop' | 'milestone' | 'success';
const VIBRATIONS: Record<FeedbackKind, number | number[]> = { tick: 12, untick: 8, drop: 18, milestone: [15, 40, 15], success: [20, 60, 30] };

const isHungry = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'caterpie';
const isPrint = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'hooh';
const isGlitch = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'missingno';
const isCosmic = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'deoxys';
const isSinnoh = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'sinnoh';
const activeSinnohPole = () => (typeof document !== 'undefined' && document.documentElement?.dataset?.sinnohPole) || 'creation';
const isUnova = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'unova';
const activeUnovaPole = () => (typeof document !== 'undefined' && document.documentElement?.dataset?.unovaPole) || 'tao';
const isRocket = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'rocket';
const isGameboy = () => typeof document !== 'undefined' && document.documentElement?.dataset?.team === 'gameboy';
const isDarkMode = () => typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('dark');
const isFrench = () => typeof document !== 'undefined' && (document.documentElement?.lang || 'fr').startsWith('fr');
const DEOXYS_FORMS = new Set(['normal', 'attack', 'defense', 'speed']);
const activeDeoxysForm = () => {
  const raw = typeof document !== 'undefined' ? document.documentElement?.dataset?.deoxysForm : undefined;
  return raw && DEOXYS_FORMS.has(raw) ? raw : 'normal';
};

const canBurstAtTap = () =>
  !!lastTap &&
  Date.now() - lastTap.at <= 1500 &&
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Caterpie theme: a few crumbs fly off where the player just ticked something. */
function crumbs() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  for (let i = 0; i < 7; i++) {
    const d = document.createElement('i');
    d.className = 'cat-crumb';
    d.setAttribute('aria-hidden', 'true');
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.style.setProperty('--dx', `${(Math.random() - 0.5) * 56}px`);
    d.style.setProperty('--dy', `${-14 + Math.random() * 46}px`);
    d.style.background = i % 3 === 0 ? '#f5e287' : i % 2 === 0 ? '#a4dc50' : '#6cb32e';
    document.body.appendChild(d);
    window.setTimeout(() => d.remove(), 800);
  }
}

/** MissingNo. theme: stepped 8-bit VRAM pixel blocks glitch out from the tap point. */
function glitchPixels() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  const palette = isDarkMode()
    ? ['#a855f7', '#f97316', '#e9d5ff', '#ffffff']
    : ['#2dd4bf', '#e879f9', '#0d1018', '#ffffff'];
  for (let i = 0; i < 7; i++) {
    const p = document.createElement('i');
    const sliver = i % 3 === 0;
    p.className = 'mno-px';
    p.setAttribute('aria-hidden', 'true');
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.width = sliver ? `${8 + (i % 2) * 4}px` : `${4 + (i % 3)}px`;
    p.style.height = sliver ? '3px' : `${4 + (i % 2)}px`;
    p.style.background = palette[i % palette.length]!;
    p.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 68)}px`);
    p.style.setProperty('--dy', `${Math.round((Math.random() - 0.62) * 56)}px`);
    document.body.appendChild(p);
    window.setTimeout(() => p.remove(), 620);
  }
}

/** Deoxys theme: amethyst & DNA crystal sparks radiate from the tap point (streaks in Speed forme). */
function cosmicSparks() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  const speed = activeDeoxysForm() === 'speed';
  const palette = isDarkMode()
    ? ['#c084fc', '#38bdf8', '#f97316', '#e0f2fe']
    : ['#a855f7', '#10b981', '#eab308', '#fef08a'];
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('i');
    const ang = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.45;
    const dist = (speed ? 32 : 22) + Math.random() * 22;
    s.className = speed ? 'dx-spark dx-spark--streak' : 'dx-spark';
    s.setAttribute('aria-hidden', 'true');
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.width = speed ? '11px' : `${5.5 + (i % 3) * 1.5}px`;
    s.style.height = speed ? '4px' : `${5.5 + (i % 3) * 1.5}px`;
    s.style.background = palette[i % palette.length]!;
    s.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    s.style.setProperty('--dy', `${Math.sin(ang) * dist}px`);
    s.style.setProperty('--rot', `${Math.round((ang * 180) / Math.PI)}deg`);
    document.body.appendChild(s);
    window.setTimeout(() => s.remove(), 680);
  }
}

/** Sinnoh Legends theme: Gen 4 crystal / distortion / eclipse / aura shards flying from the tap point. */
function sinnohSparks() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  const pole = activeSinnohPole();
  const dark = isDarkMode();
  const palette =
    pole === 'distortion'
      ? ['#f43f5e', '#fbbf24', '#a855f7', '#ffe4e6']
      : pole === 'lakes'
        ? dark
          ? ['#38bdf8', '#fde047', '#f472b6', '#e0f2fe']
          : ['#0284c7', '#f59e0b', '#ec4899', '#bae6fd']
        : pole === 'eclipse'
          ? dark
            ? ['#e11d48', '#38bdf8', '#818cf8', '#f8fafc']
            : ['#ec4899', '#2dd4bf', '#fbbf24', '#fdf2f8']
          : pole === 'aura'
            ? ['#38bdf8', '#0284c7', '#facc15', '#e0f2fe']
            : ['#60a5fa', '#e879f9', '#fbbf24', '#f8fafc'];
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('i');
    const ang = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.45;
    const dist = 22 + Math.random() * 24;
    s.className = 'sn-spark';
    s.setAttribute('aria-hidden', 'true');
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.width = `${5 + (i % 3) * 2}px`;
    s.style.height = `${5 + (i % 3) * 2}px`;
    s.style.background = palette[i % palette.length]!;
    s.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    s.style.setProperty('--dy', `${Math.sin(ang) * dist - (pole === 'distortion' ? 14 : 6)}px`);
    s.style.setProperty('--rot', `${Math.round((ang * 180) / Math.PI)}deg`);
    document.body.appendChild(s);
    window.setTimeout(() => s.remove(), 680);
  }
}

/** Unova Legends theme: crisp B&W hexagonal sparks matching the active Gen 5 Pole. */
function unovaSparks() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  const pole = activeUnovaPole();
  const dark = isDarkMode();
  const palette =
    pole === 'plasma'
      ? dark
        ? ['#38bdf8', '#f43f5e', '#94a3b8', '#e0f2fe']
        : ['#10b981', '#eab308', '#0f172a', '#d1fae5']
      : pole === 'swords'
        ? ['#0ea5e9', '#10b981', '#fbbf24', '#e0f2fe']
        : pole === 'forces'
          ? ['#10b981', '#38bdf8', '#f59e0b', '#fef3c7']
          : pole === 'mythicals'
            ? dark
              ? ['#e879f9', '#22d3ee', '#f43f5e', '#f5d0fe']
              : ['#f59e0b', '#fb7185', '#34d399', '#fffbeb']
            : dark
              ? ['#22d3ee', '#818cf8', '#f8fafc', '#0284c7']
              : ['#f97316', '#38bdf8', '#111827', '#fef3c7'];
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('i');
    const ang = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.4;
    const dist = 22 + Math.random() * 24;
    s.className = 'sn-spark';
    s.setAttribute('aria-hidden', 'true');
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.width = `${5 + (i % 3) * 2}px`;
    s.style.height = `${5 + (i % 3) * 2}px`;
    s.style.background = palette[i % palette.length]!;
    s.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    s.style.setProperty('--dy', `${Math.sin(ang) * dist - 8}px`);
    s.style.setProperty('--rot', `${Math.round((ang * 180) / Math.PI)}deg`);
    document.body.appendChild(s);
    window.setTimeout(() => s.remove(), 660);
  }
}

/** Team GO Rocket theme: Shadow-violet flame wisps & crimson tactical sparks. */
function rocketSparks() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  const palette = isDarkMode()
    ? ['#ef4444', '#a855f7', '#fca5a5', '#7c3aed']
    : ['#dc2626', '#7c3aed', '#1a1322', '#ef4444'];
  for (let i = 0; i < 7; i++) {
    const s = document.createElement('i');
    const ang = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.4;
    const dist = 20 + Math.random() * 24;
    s.className = 'rkt-spark';
    s.setAttribute('aria-hidden', 'true');
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.width = `${5 + (i % 2) * 2}px`;
    s.style.height = `${8 + (i % 3) * 2}px`;
    s.style.background = palette[i % palette.length]!;
    s.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    s.style.setProperty('--dy', `${Math.sin(ang) * dist - 8}px`);
    s.style.setProperty('--rot', `${Math.round((ang * 180) / Math.PI)}deg`);
    document.body.appendChild(s);
    window.setTimeout(() => s.remove(), 640);
  }
}

/** Game Boy theme: crisp stepped 4-shade DMG pixel dust squares. */
function gameboySparks() {
  if (!canBurstAtTap() || !lastTap) return;
  const { x, y } = lastTap;
  const palette = isDarkMode()
    ? ['#9be870', '#4ca83e', '#2f7039', '#b5f58e']
    : ['#0f380f', '#306230', '#8bac0f', '#0f380f'];
  for (let i = 0; i < 6; i++) {
    const s = document.createElement('i');
    const ang = (Math.PI * 2 * i) / 6 + 0.35;
    const dist = 18 + (i % 2) * 14;
    const sz = i % 2 === 0 ? 5 : 4;
    s.className = 'gb-spark';
    s.setAttribute('aria-hidden', 'true');
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.width = `${sz}px`;
    s.style.height = `${sz}px`;
    s.style.background = palette[i % palette.length]!;
    s.style.setProperty('--dx', `${Math.round(Math.cos(ang) * dist)}px`);
    s.style.setProperty('--dy', `${Math.round(Math.sin(ang) * dist)}px`);
    document.body.appendChild(s);
    window.setTimeout(() => s.remove(), 540);
  }
}

export function feedback(kind: FeedbackKind) {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (kind === 'tick' || kind === 'milestone' || kind === 'success') {
    if (isHungry()) crumbs();
    else if (isGlitch()) glitchPixels();
    else if (isCosmic()) cosmicSparks();
    else if (isSinnoh()) sinnohSparks();
    else if (isUnova()) unovaSparks();
    else if (isRocket()) rocketSparks();
    else if (isGameboy()) gameboySparks();
  }
  if (read('haptics')) navigator.vibrate?.(VIBRATIONS[kind]);
  if (!read('sounds')) return;
  let a = getOrCreateCtx();
  if (!a) return;
  // Detect a frozen iOS WebKit AudioContext (reports 'running' after app switch, yet currentTime stopped advancing).
  const now = Date.now();
  lastCueQueuedAt = now;
  if (a.state === 'running' && lastPlayWall > 0 && now - lastPlayWall > 500 && a.currentTime === lastAudioTime) {
    resetAudio();
    a = getOrCreateCtx();
    if (!a) return;
  }
  if (a.state !== 'running') {
    const requestedAt = now;
    void a
      .resume()
      .then(() => {
        if (a && a.state === 'running' && Date.now() - requestedAt < 1000) play(a, kind);
      })
      .catch(() => {});
    return;
  }
  play(a, kind);
}

/** Three quick bursts of filtered noise: a bite into a leaf. */
function crunch(a: AudioContext, at: number, volume = 0.3) {
  if (typeof a.createBiquadFilter !== 'function' || !a.sampleRate) return;
  [0, 0.06, 0.11].forEach((d, i) => {
    const len = Math.ceil(a.sampleRate * 0.05);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const ch = buf.getChannelData(0);
    for (let j = 0; j < len; j++) ch[j] = (Math.random() * 2 - 1) * (1 - j / len);
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1500 + i * 450;
    f.Q.value = 1.1;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, at + d);
    g.gain.exponentialRampToValueAtTime(volume, at + d + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + d + 0.05);
    src.connect(f).connect(g).connect(a.destination);
    src.onended = () => {
      try {
        src.disconnect();
        f.disconnect();
        g.disconnect();
      } catch {}
    };
    src.start(at + d);
  });
}

/** Japanese Hirajoshi pentatonic tuning per Johto guardian for the wooden hyōshigi clapper (`tok`). */
const JOHTO_TOK_PITCH: Record<string, readonly [number, number]> = {
  hooh: [880, 600],
  entei: [659.25, 440],
  suicune: [783.99, 523.25],
  raikou: [987.77, 698.46],
  celebi: [1046.5, 783.99],
  lugia: [587.33, 392],
};

function activeJohto(): string {
  if (typeof document === 'undefined') return 'hooh';
  return document.documentElement?.dataset?.johto || 'hooh';
}

/** Soft Viridian Forest woodwind / dewdrop chirp for the Caterpie theme. */
function leafVoice(a: AudioContext, at: number, from: number, to: number, dur: number, volume: number, wave: OscillatorType = 'triangle') {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** A wooden "tok" (hyōshigi clapper), tuned softly to the active Johto guardian's pentatonic pitch. */
function tok(a: AudioContext, at: number, volume = 0.22, pitchMult = 1, dur = 0.085) {
  const [hi, lo] = JOHTO_TOK_PITCH[activeJohto()] ?? JOHTO_TOK_PITCH.hooh!;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(hi * pitchMult, at);
  osc.frequency.exponentialRampToValueAtTime(lo * pitchMult, at + dur * 0.62);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** Plucked Edo koto string voice (warm triangle body + delicate octave overtone). */
function kotoPluck(a: AudioContext, at: number, freq: number, dur: number, volume: number) {
  [
    { mult: 1, wave: 'triangle' as OscillatorType, vol: volume, d: dur },
    { mult: 2, wave: 'sine' as OscillatorType, vol: volume * 0.24, d: dur * 0.62 },
  ].forEach(({ mult, wave, vol, d }) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq * mult, at);
    osc.frequency.exponentialRampToValueAtTime(freq * mult * 0.997, at + d);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + d);
    osc.connect(gain).connect(a.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(at);
    osc.stop(at + d + 0.025);
  });
}

function suzuRing(ctx: AudioContext, at: number, guardian?: string, scale = 1) {
  const gKey = guardian || activeJohto();
  const base = (JOHTO_TOK_PITCH[gKey]?.[0] ?? 880) * 1.5;
  [
    { freq: base, vol: 0.09 * scale, dur: 0.42 },
    { freq: base * 1.503, vol: 0.045 * scale, dur: 0.32 },
  ].forEach(({ freq, vol, dur }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(at);
    osc.stop(at + dur + 0.02);
  });
}

/** Soft Japanese shrine bell (suzu) chime for Johto bell selection, guardian shifts, and Burned Tower reveals. */
export function playSuzu(guardian?: string, scale = 1) {
  runAudioCue((ctx, at) => suzuRing(ctx, at, guardian, scale));
}

/** A crunch on its own (the Caterpie unlock eats the screen with these), when sounds are on. */
export function playCrunch(volume = 0.25) {
  if (!read('sounds')) return;
  const a = getOrCreateCtx();
  if (!a || a.state !== 'running') return;
  crunch(a, a.currentTime + 0.005, volume);
}

/** MissingNo. theme: stepped 8-bit square-wave chiptune voice (softened so headphones stay comfortable). */
function chipNote(a: AudioContext, at: number, freqs: readonly number[], stepDur: number, volume: number) {
  const total = freqs.length * stepDur;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'square';
  freqs.forEach((f, i) => osc.frequency.setValueAtTime(f, at + i * stepDur));
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.004);
  gain.gain.setValueAtTime(volume * 0.85, at + Math.max(0.008, total - 0.018));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + total + 0.014);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + total + 0.03);
}

/** Tiny bit-crushed static burst for MissingNo. drops and 100% VRAM overflow fanfare. */
function glitchStatic(a: AudioContext, at: number, dur: number, volume: number) {
  if (typeof a.createBiquadFilter !== 'function' || !a.sampleRate) return;
  try {
    const len = Math.max(1, Math.ceil(a.sampleRate * dur));
    const buf = a.createBuffer(1, len, a.sampleRate);
    const ch = buf.getChannelData(0);
    let hold = 0;
    for (let i = 0; i < len; i++) {
      if (i % 6 === 0) hold = Math.random() * 2 - 1;
      ch[i] = hold * (1 - i / len);
    }
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2100;
    f.Q.value = 1.6;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(a.destination);
    src.onended = () => {
      try {
        src.disconnect();
        f.disconnect();
        g.disconnect();
      } catch {}
    };
    src.start(at);
  } catch {}
}

/** Deoxys theme: crystalline cosmic sonar pitched distinctly to each of the 4 Formes. */
const DEOXYS_SYNTH: Record<string, { hi: number; lo: number; wave: OscillatorType; dur: number; chord: readonly number[] }> = {
  normal: { hi: 880, lo: 587.33, wave: 'sine', dur: 0.135, chord: [523.25, 659.25, 783.99, 1174.66] },
  attack: { hi: 1174.66, lo: 698.46, wave: 'triangle', dur: 0.105, chord: [587.33, 880, 1174.66, 1567.98] },
  defense: { hi: 523.25, lo: 392.0, wave: 'sine', dur: 0.185, chord: [329.63, 440, 523.25, 659.25] },
  speed: { hi: 1567.98, lo: 987.77, wave: 'triangle', dur: 0.082, chord: [783.99, 1046.5, 1318.5, 1760] },
};

function cosmicPing(a: AudioContext, at: number, from: number, to: number, dur: number, wave: OscillatorType, volume: number) {
  [
    { mult: 1, vol: volume, d: dur },
    { mult: 1.503, vol: volume * 0.38, d: dur * 0.8 },
  ].forEach(({ mult, vol, d }) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = mult === 1 ? wave : 'sine';
    osc.frequency.setValueAtTime(from * mult, at);
    osc.frequency.exponentialRampToValueAtTime(to * mult, at + d);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + d);
    osc.connect(gain).connect(a.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(at);
    osc.stop(at + d + 0.025);
  });
}

/** Crystalline meteorite resonance pulse when selecting or shifting to a Deoxys Forme. */
export function playDeoxysPulse(form?: string, scale = 1) {
  runAudioCue((ctx, at) => {
    const spec = DEOXYS_SYNTH[form || activeDeoxysForm()] ?? DEOXYS_SYNTH.normal!;
    cosmicPing(ctx, at, spec.lo, spec.hi, spec.dur * 1.45, spec.wave, 0.085 * scale);
    cosmicPing(ctx, at + 0.065, spec.hi, spec.hi * 1.01, spec.dur * 1.8, 'sine', 0.055 * scale);
  });
}

/** Modal root & crystalline interval per Sinnoh Gen 4 pole (Creation, Distortion tritone, Eclipse sixth, Aura fifth). */
const SINNOH_FLUTE_MODES: Record<string, { root: number; interval: number }> = {
  creation: { root: 587.33, interval: 1.4983 },
  distortion: { root: 440.0, interval: 1.4142 },
  eclipse: { root: 493.88, interval: 1.5874 },
  aura: { root: 523.25, interval: 1.3348 },
  lakes: { root: 659.25, interval: 1.2599 },
  coronet: { root: 587.33, interval: 1.4983 },
  origin: { root: 440.0, interval: 1.4142 },
};

/** Crisp Nintendo DS Pokétch LCD piezo chirp (soft dual-step triangle pulse). */
function poketchChirp(a: AudioContext, at: number, f1: number, f2: number, volume = 0.048) {
  [
    { f: f1, off: 0, d: 0.032 },
    { f: f2, off: 0.034, d: 0.048 },
  ].forEach(({ f, off, d }) => {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, at + off);
    g.gain.setValueAtTime(0.0001, at + off);
    g.gain.exponentialRampToValueAtTime(volume, at + off + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + off + d);
    osc.connect(g).connect(a.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {}
    };
    osc.start(at + off);
    osc.stop(at + off + d + 0.015);
  });
}

/** Public Pokémontre (Pokétch) button press beep (up/down app switch or screen tap). */
export function playPoketchBeep(dir: 'next' | 'prev' | 'tap' = 'tap', scale = 1) {
  runAudioCue((ctx, at) => {
    if (dir === 'next') poketchChirp(ctx, at, 1046.5, 1396.91, 0.05 * scale);
    else if (dir === 'prev') poketchChirp(ctx, at, 1174.66, 880.0, 0.048 * scale);
    else poketchChirp(ctx, at, 1318.51, 1567.98, 0.042 * scale);
  });
}

/** Percussive acoustic-style WebAudio piano key (layered triangle fundamental + bright hammer overtone + crisp decay). */
function pianoKey(a: AudioContext, at: number, freq: number, dur: number, volume: number) {
  [
    { mult: 1, type: 'triangle' as OscillatorType, v: volume, d: dur },
    { mult: 2, type: 'sine' as OscillatorType, v: volume * 0.34, d: dur * 0.58 },
    { mult: 3, type: 'sine' as OscillatorType, v: volume * 0.14, d: dur * 0.3 },
  ].forEach(({ mult, type, v, d }) => {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * mult, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(v, at + 0.006);
    g.gain.exponentialRampToValueAtTime(v * 0.28, at + Math.min(0.11, d * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, at + d);
    osc.connect(g).connect(a.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {}
    };
    osc.start(at);
    osc.stop(at + d + 0.02);
  });
}

/**
 * Plays Champion Cynthia's unmistakable rapid tense piano encounter arpeggio!
 * Returns a `stop` callback that cancels any scheduled follow-up phrases cleanly.
 */
export function playCynthiaPiano(opts?: { phrases?: number; tempoMs?: number }): () => void {
  const phrases = opts?.phrases ?? 2;
  const stepSec = (opts?.tempoMs ?? 108) / 1000;
  let cancelled = false;
  const timers: number[] = [];

  const motif: readonly number[] = [
    311.13, 369.99, 466.16, 493.88, 622.25, 493.88, 466.16, 369.99,
    329.63, 392.0, 493.88, 523.25, 659.25, 523.25, 493.88, 392.0,
  ];
  const bassRoots = [155.56, 164.81, 146.83, 138.59];

  const schedulePhrase = (idx: number) => {
    if (cancelled) return;
    runAudioCue((ctx, at) => {
      if (cancelled) return;
      const root = bassRoots[idx % bassRoots.length]!;
      pianoKey(ctx, at, root, stepSec * 8.5, 0.085);
      pianoKey(ctx, at + stepSec * 8, bassRoots[(idx + 1) % bassRoots.length]!, stepSec * 8.5, 0.085);
      motif.forEach((f, i) => {
        const accent = i % 4 === 0 ? 0.08 : 0.056;
        pianoKey(ctx, at + i * stepSec, f, stepSec * 2.1, accent);
      });
      if (idx === phrases - 1) {
        const endAt = at + motif.length * stepSec;
        pianoKey(ctx, endAt, 155.56, 0.72, 0.095);
        pianoKey(ctx, endAt, 311.13, 0.72, 0.075);
        pianoKey(ctx, endAt, 466.16, 0.72, 0.07);
        pianoKey(ctx, endAt, 622.25, 0.78, 0.08);
      }
    });
  };

  for (let p = 0; p < phrases; p++) {
    const ms = Math.round(p * motif.length * stepSec * 1000);
    if (ms === 0) schedulePhrase(p);
    else timers.push(window.setTimeout(() => schedulePhrase(p), ms));
  }

  return () => {
    cancelled = true;
    timers.forEach((id) => window.clearTimeout(id));
  };
}

/** Airy Azure Flute / Spear Pillar crystal harmonic breath (warm triangle body + delicate octave chime). */
function sinnohFlute(a: AudioContext, at: number, freq: number, dur: number, volume: number) {
  [
    { mult: 1, wave: 'triangle' as OscillatorType, vol: volume, d: dur },
    { mult: 2, wave: 'sine' as OscillatorType, vol: volume * 0.34, d: dur * 0.78 },
  ].forEach(({ mult, wave, vol, d }) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq * mult * 0.994, at);
    osc.frequency.exponentialRampToValueAtTime(freq * mult, at + Math.min(0.03, d * 0.35));
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + d);
    osc.connect(gain).connect(a.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(at);
    osc.stop(at + d + 0.025);
  });
}

/** Plays a crystalline Azure Flute / Spear Pillar motif tuned to the chosen Sinnoh pole. */
export function playSinnohFlute(pole?: string, scale = 1) {
  runAudioCue((ctx, at) => {
    const mode = SINNOH_FLUTE_MODES[pole || activeSinnohPole()] ?? SINNOH_FLUTE_MODES.creation!;
    sinnohFlute(ctx, at + 0.008, mode.root, 0.22, 0.068 * scale);
    sinnohFlute(ctx, at + 0.082, mode.root * mode.interval, 0.34, 0.064 * scale);
  });
}

/** Crisp Pokémon Black & White C-Gear hexagonal touch-panel beep. */
export function playCgearBeep(dir: 'next' | 'prev' | 'ok' = 'next') {
  runAudioCue((ctx, at) => {
    if (dir === 'ok') {
      poketchChirp(ctx, at, 987.77, 1479.98, 0.045);
      poketchChirp(ctx, at + 0.04, 1479.98, 1975.53, 0.065);
    } else if (dir === 'next') {
      poketchChirp(ctx, at, 1174.66, 1567.98, 0.036);
    } else {
      poketchChirp(ctx, at, 1318.51, 987.77, 0.036);
    }
  });
}

/** Harmonic Gen 5 chime tuned per Unova Pole (Tao, Plasma, Swords, Forces, Mythicals). */
export function playUnovaChime(pole?: string, scale = 1) {
  const roots: Record<string, [number, number]> = {
    tao: [587.33, 880.0],
    plasma: [523.25, 783.99],
    swords: [659.25, 987.77],
    forces: [493.88, 739.99],
    mythicals: [739.99, 1108.73],
  };
  const [f1, f2] = roots[pole || activeUnovaPole()] ?? roots.tao!;
  runAudioCue((ctx, at) => {
    sinnohFlute(ctx, at + 0.006, f1, 0.19, 0.06 * scale);
    sinnohFlute(ctx, at + 0.07, f2, 0.28, 0.056 * scale);
  });
}

/** Team GO Rocket theme: crisp stealth radar blip / spy-synth pulse. */
function rocketBlip(a: AudioContext, at: number, from: number, to: number, dur: number, volume: number, wave: OscillatorType = 'triangle') {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/**
 * Game Boy DMG-01 (LR35902 APU) pulse-wave cache for authentic 12.5%, 25% & 50% duty cycles.
 * Pokémon Red/Blue SFX rely heavily on 25% & 12.5% duty waves (not plain 50% square) + 4-bit stepped envelopes.
 */
const dmgWaveCache = new WeakMap<AudioContext, Map<number, PeriodicWave>>();
function dmgPulseWave(a: AudioContext, duty: 0.125 | 0.25 | 0.5): PeriodicWave | null {
  if (typeof a.createPeriodicWave !== 'function') return null;
  let map = dmgWaveCache.get(a);
  if (!map) {
    map = new Map();
    dmgWaveCache.set(a, map);
  }
  const hit = map.get(duty);
  if (hit) return hit;
  const harmonics = 24;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
  }
  const wave = a.createPeriodicWave(real, imag);
  map.set(duty, wave);
  return wave;
}

/** Connects a Game Boy voice through a subtle 5.2 kHz DMG plastic-speaker lowpass when available. */
function connectDmgOut(a: AudioContext, node: AudioNode): BiquadFilterNode | null {
  if (typeof a.createBiquadFilter === 'function') {
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5200;
    lp.Q.value = 0.7;
    node.connect(lp).connect(a.destination);
    return lp;
  }
  node.connect(a.destination);
  return null;
}

/** LR35902 pulse/wave note with discrete 4-bit hardware stepped envelope decay (no smooth analog glide). */
function dmgTone(
  a: AudioContext,
  at: number,
  freq: number,
  dur: number,
  volume: number,
  duty: 0.125 | 0.25 | 0.5 | 'wave' = 0.25,
  envSteps = 6,
  vibratoHz = 0,
) {
  const osc = a.createOscillator();
  const gain = a.createGain();
  if (duty === 'wave') {
    osc.type = 'triangle';
  } else {
    osc.type = 'square';
    const pw = dmgPulseWave(a, duty);
    if (pw && typeof osc.setPeriodicWave === 'function') osc.setPeriodicWave(pw);
  }
  osc.frequency.setValueAtTime(freq, at);
  if (vibratoHz > 0 && dur > 0.14) {
    const step = 1 / (vibratoHz * 2);
    for (let t = 0.08, flip = 1; t < dur - 0.02; t += step, flip = -flip) {
      osc.frequency.setValueAtTime(freq * (flip > 0 ? 1.008 : 0.994), at + t);
    }
  }
  const steps = Math.max(1, envSteps);
  const stepDur = dur / steps;
  gain.gain.setValueAtTime(0.0001, at);
  for (let i = 0; i < steps; i++) {
    const level = Math.max(0.0001, volume * ((steps - i) / steps));
    gain.gain.setValueAtTime(level, at + 0.002 + i * stepDur);
  }
  gain.gain.setValueAtTime(0.0001, at + dur + 0.004);
  osc.connect(gain);
  const lp = connectDmgOut(a, gain);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
      lp?.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + dur + 0.018);
}

/** LR35902 Channel 4 polynomial LFSR noise (authentic R/B wall-bump thud & Poké Ball snap click). */
function dmgNoise(a: AudioContext, at: number, dur: number, volume: number, clockHz: number, cutoffHz: number, short7Bit = false) {
  if (!a.sampleRate || typeof a.createBuffer !== 'function') return;
  try {
    const len = Math.max(1, Math.ceil(a.sampleRate * dur));
    const buf = a.createBuffer(1, len, a.sampleRate);
    const ch = buf.getChannelData(0);
    const holdSamples = Math.max(1, Math.round(a.sampleRate / clockHz));
    let lfsr = 0x7fff;
    let out = 1;
    for (let i = 0; i < len; i++) {
      if (i % holdSamples === 0) {
        const xor = (lfsr & 1) ^ ((lfsr >> 1) & 1);
        lfsr = (lfsr >> 1) | (xor << 14);
        if (short7Bit) lfsr = (lfsr & ~(1 << 6)) | (xor << 6);
        out = (lfsr & 1) === 0 ? 1 : -1;
      }
      // 4-bit stepped decay matching NR42 hardware envelope.
      const env = Math.ceil((1 - i / len) * 6) / 6;
      ch[i] = out * env;
    }
    const src = a.createBufferSource();
    src.buffer = buf;
    const gain = a.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.setValueAtTime(0.0001, at + dur);
    let flt: BiquadFilterNode | null = null;
    if (typeof a.createBiquadFilter === 'function') {
      flt = a.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = cutoffHz;
      src.connect(flt).connect(gain).connect(a.destination);
    } else {
      src.connect(gain).connect(a.destination);
    }
    src.onended = () => {
      try {
        src.disconnect();
        flt?.disconnect();
        gain.disconnect();
      } catch {}
    };
    src.start(at);
  } catch {}
}

/** Authentic 1989 Game Boy DMG-01 boot ROM "ba-DING!" (registers 0x783 -> 0x7C1, NR11=0x80, NR12=0xF3). */
function playDmgBoot(a: AudioContext, at: number) {
  dmgTone(a, at, 1048.58, 0.095, 0.056, 0.5, 1);
  dmgTone(a, at + 0.095, 2080.5, 0.54, 0.052, 0.5, 12);
}

/** Helper to run a one-shot themed cue inside user gesture while respecting `fx-sounds` & visibility. */
function runAudioCue(fn: (ctx: AudioContext, at: number) => void) {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (!read('sounds')) return;
  const a = getOrCreateCtx();
  if (!a) return;
  lastCueQueuedAt = Date.now();
  const fire = (ctx: AudioContext) => {
    lastAudioTime = ctx.currentTime;
    lastPlayWall = Date.now();
    fn(ctx, ctx.currentTime + 0.005);
  };
  if (a.state !== 'running') {
    void a.resume().then(() => { if (a.state === 'running') fire(a); }).catch(() => {});
    return;
  }
  fire(a);
}

/** Subtle themed UI cursor tap when navigating tabs, chips, switches, or top-bar controls across the 8 secret themes. */
export function playThemeCursor(team: string) {
  if (Date.now() - lastCueQueuedAt < 90) return;
  if (team === 'gameboy') {
    runAudioCue((ctx, at) => {
      dmgTone(ctx, at, 1174.66, 0.022, 0.024, 0.125, 2);
    });
  } else if (team === 'sinnoh') {
    runAudioCue((ctx, at) => {
      poketchChirp(ctx, at, 1174.66, 1479.98, 0.028);
    });
  } else if (team === 'unova') {
    runAudioCue((ctx, at) => {
      poketchChirp(ctx, at, 1318.51, 1760.0, 0.024);
    });
  } else if (team === 'rocket') {
    runAudioCue((ctx, at) => {
      rocketBlip(ctx, at, 1108.73, 1244.51, 0.03, 0.032, 'triangle');
    });
  } else if (team === 'missingno') {
    runAudioCue((ctx, at) => {
      chipNote(ctx, at, [1046.5, 1396.91], 0.014, 0.022);
    });
  } else if (team === 'deoxys') {
    runAudioCue((ctx, at) => {
      const spec = DEOXYS_SYNTH[activeDeoxysForm()] ?? DEOXYS_SYNTH.normal!;
      cosmicPing(ctx, at, spec.hi * 0.88, spec.hi, 0.044, 'sine', 0.028);
    });
  } else if (team === 'caterpie') {
    runAudioCue((ctx, at) => {
      leafVoice(ctx, at, 783.99, 987.77, 0.04, 0.032, 'triangle');
    });
  } else if (team === 'hooh') {
    runAudioCue((ctx, at) => {
      tok(ctx, at, 0.058, 1.16, 0.042);
    });
  }
}

/** Signature short sound cue when selecting any of the 8 unlockable secret themes in Me. */
export function playThemePreview(team: string) {
  if (team === 'gameboy') {
    runAudioCue((ctx, at) => playDmgBoot(ctx, at));
  } else if (team === 'sinnoh') {
    runAudioCue((ctx, at) => {
      const mode = SINNOH_FLUTE_MODES[activeSinnohPole()] ?? SINNOH_FLUTE_MODES.creation!;
      poketchChirp(ctx, at, 1046.5, 1396.91, 0.048);
      [1, mode.interval, 1.5, 2].forEach((m, i) => sinnohFlute(ctx, at + 0.04 + i * 0.075, mode.root * m, 0.36, 0.064));
    });
  } else if (team === 'unova') {
    runAudioCue((ctx, at) => {
      // Crisp B&W C-Gear harmonic triad
      [659.25, 987.77, 1318.51, 1567.98].forEach((f, i) => poketchChirp(ctx, at + i * 0.055, f, f * 1.015, 0.095));
    });
  } else if (team === 'rocket') {
    runAudioCue((ctx, at) => {
      [554.37, 830.61, 1108.73].forEach((f, i) => rocketBlip(ctx, at + i * 0.065, f, f * 1.03, 0.1, 0.08));
    });
  } else if (team === 'missingno') {
    runAudioCue((ctx, at) => {
      chipNote(ctx, at, [659.25, 987.77, 1318.5, 932.33, 1567.98], 0.036, 0.064);
      glitchStatic(ctx, at + 0.095, 0.065, 0.062);
    });
  } else if (team === 'deoxys') {
    runAudioCue((ctx, at) => {
      const spec = DEOXYS_SYNTH[activeDeoxysForm()] ?? DEOXYS_SYNTH.normal!;
      cosmicPing(ctx, at, spec.lo, spec.hi, spec.dur * 1.5, spec.wave, 0.085);
      cosmicPing(ctx, at + 0.075, spec.hi, spec.hi * 1.25, spec.dur * 2.0, 'sine', 0.06);
    });
  } else if (team === 'caterpie') {
    runAudioCue((ctx, at) => {
      crunch(ctx, at, 0.24);
      leafVoice(ctx, at + 0.15, 783.99, 880.0, 0.12, 0.095, 'triangle');
      leafVoice(ctx, at + 0.23, 1046.5, 1060.0, 0.2, 0.085, 'sine');
    });
  } else if (team === 'hooh') {
    runAudioCue((ctx, at) => {
      const g = activeJohto();
      const root = (JOHTO_TOK_PITCH[g]?.[0] ?? 880) * 0.5;
      tok(ctx, at, 0.19);
      kotoPluck(ctx, at + 0.06, root, 0.28, 0.075);
      kotoPluck(ctx, at + 0.125, root * 1.4983, 0.34, 0.068);
      suzuRing(ctx, at + 0.14, g, 0.92);
    });
  }
}

function play(a: AudioContext, kind: FeedbackKind) {
  lastAudioTime = a.currentTime;
  lastPlayWall = Date.now();
  const t = a.currentTime + 0.005;
  if (isGameboy()) {
    // Pokémon Red/Blue & DMG-01 hardware-accurate SFX!
    if (kind === 'tick') {
      // SFX_PRESS_AB ("pling!" dialogue / Pokédex A-button)
      dmgTone(a, t, 1318.51, 0.024, 0.056, 0.25, 2);
      dmgTone(a, t + 0.024, 1760.0, 0.058, 0.054, 0.25, 5);
    } else if (kind === 'untick') {
      // Classic B-button cancel blip
      dmgTone(a, t, 880.0, 0.026, 0.048, 0.25, 2);
      dmgTone(a, t + 0.026, 659.25, 0.052, 0.046, 0.25, 4);
    } else if (kind === 'drop') {
      // SFX_COLLISION (iconic Pokémon Red/Blue walking-into-a-wall thud!)
      dmgTone(a, t, 158, 0.024, 0.058, 0.5, 1);
      dmgTone(a, t + 0.024, 112, 0.024, 0.046, 0.5, 1);
      dmgTone(a, t + 0.048, 74, 0.032, 0.036, 0.5, 2);
      dmgNoise(a, t, 0.082, 0.075, 1150, 480, false);
    } else if (kind === 'milestone') {
      // Exact DMG-01 boot chime ("ba-DING!")
      playDmgBoot(a, t);
    } else {
      // 3-channel Gen 1 Pokémon Caught / Level-Up fanfare + Poké Ball latch click
      dmgNoise(a, t, 0.018, 0.055, 8800, 3800, true);
      const lead: readonly [number, number, number, number][] = [
        [0.02, 783.99, 0.072, 0],
        [0.098, 987.77, 0.072, 0],
        [0.176, 1174.66, 0.072, 0],
        [0.254, 1567.98, 0.136, 0],
        [0.415, 1318.51, 0.076, 0],
        [0.498, 1567.98, 0.42, 11],
      ];
      const harm: readonly [number, number, number][] = [
        [0.02, 587.33, 0.068],
        [0.098, 783.99, 0.068],
        [0.176, 987.77, 0.068],
        [0.254, 1174.66, 0.13],
        [0.415, 1046.5, 0.072],
        [0.498, 1174.66, 0.39],
      ];
      const bass: readonly [number, number, number][] = [
        [0.02, 196.0, 0.07],
        [0.098, 196.0, 0.07],
        [0.176, 246.94, 0.07],
        [0.254, 293.66, 0.135],
        [0.415, 261.63, 0.074],
        [0.498, 392.0, 0.41],
      ];
      lead.forEach(([off, f, d, vib]) => dmgTone(a, t + off, f, d, 0.052, 0.25, vib ? 10 : 3, vib));
      harm.forEach(([off, f, d]) => dmgTone(a, t + off, f, d, 0.026, 0.125, d > 0.2 ? 9 : 3));
      bass.forEach(([off, f, d]) => dmgTone(a, t + off, f, d, 0.064, 'wave', d > 0.2 ? 8 : 2));
    }
    return;
  }
  if (isSinnoh()) {
    const mode = SINNOH_FLUTE_MODES[activeSinnohPole()] ?? SINNOH_FLUTE_MODES.creation!;
    if (kind === 'tick') {
      poketchChirp(a, t, 1046.5, 1396.91, 0.045);
      sinnohFlute(a, t + 0.03, mode.root * mode.interval, 0.18, 0.052);
    } else if (kind === 'untick') {
      poketchChirp(a, t, 1174.66, 880.0, 0.04);
    } else if (kind === 'drop') {
      sinnohFlute(a, t + 0.008, mode.root * 0.5, 0.22, 0.075);
    } else if (kind === 'milestone') {
      [1, mode.interval, 1.5, 2].forEach((m, i) => sinnohFlute(a, t + 0.01 + i * 0.072, mode.root * m, 0.3, 0.068));
    } else {
      // Azure Flute & Sinnoh Hall of Fame fanfare
      [1, 1.1892, mode.interval, 1.5, 1.7818, 2].forEach((m, i) =>
        sinnohFlute(a, t + 0.015 + i * 0.082, mode.root * m, i === 5 ? 0.62 : 0.34, i === 5 ? 0.082 : 0.066),
      );
    }
    return;
  }
  if (isUnova()) {
    const roots: Record<string, number> = { tao: 587.33, plasma: 523.25, swords: 659.25, forces: 493.88, mythicals: 739.99 };
    const root = roots[activeUnovaPole()] ?? 587.33;
    if (kind === 'tick') {
      poketchChirp(a, t, root * 1.5, root * 2, 0.042);
    } else if (kind === 'untick') {
      poketchChirp(a, t, root * 1.5, root, 0.036);
    } else if (kind === 'drop') {
      poketchChirp(a, t, root, root * 0.75, 0.09);
    } else if (kind === 'milestone') {
      [1, 1.25, 1.5, 2].forEach((m, i) => poketchChirp(a, t + i * 0.055, root * m, root * m * 1.01, 0.11));
    } else {
      [1, 1.25, 1.5, 1.875, 2].forEach((m, i) => poketchChirp(a, t + i * 0.065, root * m, root * m * 1.02, i === 4 ? 0.24 : 0.11));
    }
    return;
  }
  if (isRocket()) {
    if (kind === 'tick') {
      rocketBlip(a, t, 740.0, 1108.73, 0.075, 0.095, 'triangle');
      rocketBlip(a, t + 0.02, 1480.0, 1480.0, 0.055, 0.04, 'sine');
    } else if (kind === 'untick') {
      rocketBlip(a, t, 440.0, 277.18, 0.085, 0.082, 'triangle');
    } else if (kind === 'drop') {
      rocketBlip(a, t, 185.0, 92.5, 0.14, 0.115, 'sawtooth');
    } else if (kind === 'milestone') {
      [554.37, 830.61, 1108.73].forEach((f, i) => rocketBlip(a, t + i * 0.068, f, f * 1.02, 0.11, 0.085, 'triangle'));
    } else {
      // Stealth HQ Takeover minor spy-brass arpeggio + final radar lock ping
      [329.63, 392.0, 466.16, 493.88, 659.25].forEach((f, i) =>
        rocketBlip(a, t + i * 0.082, f, f * 1.01, i === 4 ? 0.34 : 0.14, 0.082, i === 0 || i === 4 ? 'sawtooth' : 'triangle'),
      );
      rocketBlip(a, t + 0.42, 1479.98, 1520.0, 0.24, 0.058, 'sine');
    }
    return;
  }
  if (isGlitch()) {
    if (kind === 'tick') chipNote(a, t, [987.77, 1318.5, 1479.98], 0.022, 0.068);
    else if (kind === 'untick') chipNote(a, t, [587.33, 440, 349.23], 0.024, 0.055);
    else if (kind === 'drop') {
      chipNote(a, t, [220, 146.83, 110], 0.03, 0.068);
      glitchStatic(a, t, 0.055, 0.06);
    } else if (kind === 'milestone') {
      chipNote(a, t, [523.25, 659.25, 783.99, 1046.5], 0.044, 0.068);
    } else {
      chipNote(a, t, [523.25, 659.25, 783.99, 740, 1046.5, 1318.5, 1567.98], 0.055, 0.068);
      glitchStatic(a, t + 0.15, 0.07, 0.075);
      glitchStatic(a, t + 0.36, 0.09, 0.055);
    }
    return;
  }
  if (isCosmic()) {
    const spec = DEOXYS_SYNTH[activeDeoxysForm()] ?? DEOXYS_SYNTH.normal!;
    if (kind === 'tick') cosmicPing(a, t, spec.lo, spec.hi, spec.dur, spec.wave, 0.095);
    else if (kind === 'untick') cosmicPing(a, t, spec.hi * 0.7, spec.lo * 0.65, spec.dur * 0.9, 'sine', 0.075);
    else if (kind === 'drop') cosmicPing(a, t, spec.lo * 0.55, spec.lo * 0.3, 0.16, 'sine', 0.11);
    else if (kind === 'milestone') {
      cosmicPing(a, t, spec.lo, spec.hi * 0.92, spec.dur * 1.15, spec.wave, 0.085);
      cosmicPing(a, t + 0.09, spec.hi, spec.hi * 1.25, spec.dur * 1.35, 'sine', 0.085);
    } else {
      cosmicPing(a, t, spec.lo * 0.5, spec.lo, 0.18, 'sine', 0.08);
      spec.chord.forEach((f, i) => cosmicPing(a, t + 0.09 + i * 0.075, f, f * 1.01, 0.28, i === 3 ? 'sine' : spec.wave, 0.08));
    }
    return;
  }
  if (isHungry()) {
    // Viridian Forest / Caterpie: crispy leaf bites + sunlit woodwind chirps + Butterfree pentatonic flutter.
    if (kind === 'tick') {
      crunch(a, t);
      leafVoice(a, t + 0.02, 659.25, 880.0, 0.068, 0.042, 'sine');
    } else if (kind === 'untick') {
      leafVoice(a, t, 587.33, 415.3, 0.095, 0.09, 'triangle');
    } else if (kind === 'drop') {
      leafVoice(a, t, 246.94, 130.81, 0.145, 0.135, 'triangle');
    } else if (kind === 'milestone') {
      crunch(a, t);
      [783.99, 880.0, 1046.5].forEach((f, i) => leafVoice(a, t + 0.15 + i * 0.075, f, f * 1.012, 0.17, 0.095, i === 2 ? 'sine' : 'triangle'));
    } else {
      crunch(a, t, 0.22);
      [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1318.51].forEach((f, i) =>
        leafVoice(a, t + 0.14 + i * 0.068, f, f * 1.01, i === 6 ? 0.46 : 0.2, i === 6 ? 0.11 : 0.085, i % 2 === 0 ? 'triangle' : 'sine'),
      );
    }
    return;
  }
  if (isPrint()) {
    // Johto Legends: wooden hyōshigi clapper, deep taiko thump, Hirajoshi pentatonic koto & shrine suzu bell.
    const g = activeJohto();
    const [hi, lo] = JOHTO_TOK_PITCH[g] ?? JOHTO_TOK_PITCH.hooh!;
    if (kind === 'tick') {
      tok(a, t);
    } else if (kind === 'untick') {
      leafVoice(a, t, lo, lo * 0.76, 0.08, 0.14, 'triangle');
    } else if (kind === 'drop') {
      note(a, t, 155, 76, 0.19, 0.18);
    } else if (kind === 'milestone') {
      tok(a, t, 0.18);
      tok(a, t + 0.072, 0.21, 1.12);
      suzuRing(a, t + 0.095, g, 0.8);
    } else {
      const root = hi * 0.5;
      // Traditional Japanese Hirajoshi pentatonic (1, M2, m3, P5, m6, P8).
      const ratios = [1, 1.1225, 1.1892, 1.4983, 1.5874, 2.0];
      tok(a, t, 0.2);
      ratios.forEach((r, i) => kotoPluck(a, t + 0.06 + i * 0.078, root * r, i === 5 ? 0.54 : 0.3, i === 5 ? 0.1 : 0.082));
      suzuRing(a, t + 0.46, g, 1.05);
    }
    return;
  }
  if (kind === 'tick') note(a, t, 880, 1320, 0.09, 0.16);
  else if (kind === 'untick') note(a, t, 520, 360, 0.09, 0.13);
  else if (kind === 'drop') note(a, t, 220, 140, 0.12, 0.18);
  // Two rising notes: a step taken.
  else if (kind === 'milestone') [659.25, 987.77].forEach((f, i) => note(a, t + i * 0.09, f, f * 1.01, 0.16, 0.15));
  // C, E, G, high C: a little "done".
  else [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(a, t + i * 0.08, f, f * 1.01, 0.22, 0.15));
}

/** Caterpie theme: a cocoon comes down on its silk thread, swings, bursts, and Butterfree flies away. */
function caterpieHatch() {
  const el = document.createElement('div');
  el.className = 'cat-hatch';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="cat-pod"><img src="/icons/team-metapod.png" alt=""></div><span class="cat-flash"></span><div class="cat-butter"><img src="/icons/team-butterfree.png" alt=""></div>';
  document.body.appendChild(el);
  const at = (ms: number, cls: string) => window.setTimeout(() => { el.className = `cat-hatch ${cls}`; }, ms);
  at(40, 'drop');
  at(1040, 'drop shake');
  at(2640, 'drop shake burst');
  at(3040, 'fly');
  window.setTimeout(() => el.remove(), 5700);
}

function spawnFeather(el: HTMLElement, color: string, spine: string, delay: number) {
  const f = document.createElement('span');
  f.className = 'hooh-feather';
  f.style.left = `${8 + Math.random() * 84}%`;
  f.style.top = `${6 + Math.random() * 22}%`;
  f.style.animationDelay = `${delay}s`;
  f.style.setProperty('--dx', `${(Math.random() - 0.5) * 90}px`);
  f.innerHTML = `<svg viewBox="0 0 18 34" width="18" height="34"><path d="M9 2C16 8 16 22 9 30C2 22 2 8 9 2Z" fill="${color}"/><path d="M9 33V5M9 12l4-3M9 17l4-3M9 22l4-3M9 12L5 9M9 17L5 14M9 22L5 19" stroke="${spine}" stroke-width="0.8" fill="none"/></svg>`;
  el.appendChild(f);
}

let celSeq = 0;

function bokashiArcSvg(
  id: string,
  cls: string,
  cx: number,
  cy: number,
  r: number,
  stops: readonly [string, string, number][],
  delay = '0s',
) {
  const s = stops.map(([off, col, op]) => `<stop offset="${off}" stop-color="${col}" stop-opacity="${op}"/>`).join('');
  return `<svg class="${cls}" style="animation-delay:${delay}" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice"><defs><radialGradient id="${id}-g" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">${s}</radialGradient><linearGradient id="${id}-f" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="3%" stop-color="white" stop-opacity="0"/><stop offset="22%" stop-color="white" stop-opacity="0.82"/><stop offset="52%" stop-color="white" stop-opacity="1"/><stop offset="82%" stop-color="white" stop-opacity="0.78"/><stop offset="98%" stop-color="white" stop-opacity="0"/></linearGradient><mask id="${id}-m"><rect width="1200" height="600" fill="url(#${id}-f)"/></mask></defs><rect width="1200" height="600" fill="url(#${id}-g)" mask="url(#${id}-m)"/></svg>`;
}

/** Johto Legends theme: unique bokashi woodblock celebration + signature choreography per guardian. */
function johtoCelebrate() {
  const g = activeJohto();
  const uid = `jc${++celSeq}`;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const el = document.createElement('div');
  el.className = 'hooh-fly';
  el.setAttribute('aria-hidden', 'true');
  const band = Math.max(5, Math.min(W, H) / 70);

  if (g === 'lugia') {
    const [x0, y0, cx, cy, x1, y1] = [1.1 * W, 0.34 * H, 0.48 * W, 0.08 * H, -0.1 * W, 0.44 * H];
    const veil = bokashiArcSvg(`${uid}-l`, 'johto-bokashi-rtl', 560, 1020, 890, [
      ['76%', '#6489c4', 0],
      ['81%', '#6489c4', 0.34],
      ['85%', '#93c5fd', 0.4],
      ['88.5%', '#f8fafc', 0.54],
      ['92%', '#cbd5e1', 0.34],
      ['96%', '#cbd5e1', 0],
    ]);
    el.innerHTML = `<span class="johto-cel-flash" style="background:radial-gradient(circle at 75% 22%,rgb(241 245 249 / 0.42),rgb(59 102 166 / 0.14) 55%,transparent 78%)"></span>${veil}<img class="hooh-bird" src="/icons/team-lugia.png" alt="">`;
    el.querySelector('img')?.style.setProperty('offset-path', `path('M${x0} ${y0 - band * 4} Q${cx} ${cy - band * 4} ${x1} ${y1 - band * 4}')`);
    ['#f8fafc', '#e2e8f0', '#cbd5e1', '#bfdbfe', '#f1f5f9', '#cbd5e1', '#e2e8f0'].forEach((c, i) =>
      spawnFeather(el, c, 'rgb(30 53 94 / 0.45)', 0.7 + i * 0.2),
    );
  } else if (g === 'celebi') {
    // Ilex Shrine time-warp: jade -> sun-gold -> sakura bokashi veil + twin expanding time rings + fluttering loop-glide + petals & fireflies.
    const veil = bokashiArcSvg(`${uid}-c`, 'johto-bokashi-rtl', 600, 990, 870, [
      ['72%', '#2dd4bf', 0],
      ['77%', '#5eead4', 0.36],
      ['82%', '#a7f3d0', 0.44],
      ['86.5%', '#fde68a', 0.54],
      ['91%', '#f4a7c1', 0.46],
      ['96%', '#f4a7c1', 0],
    ]);
    const echoVeil = bokashiArcSvg(`${uid}-c2`, 'johto-bokashi-ltr', 590, 1080, 895, [
      ['78%', '#f4a7c1', 0],
      ['84%', '#f9a8d4', 0.24],
      ['89%', '#fde68a', 0.28],
      ['95%', '#6ee7b7', 0],
    ], '0.24s');
    el.innerHTML = `<span class="johto-cel-flash" style="background:radial-gradient(circle at 50% 42%,rgb(254 240 138 / 0.34),rgb(110 231 183 / 0.16) 46%,transparent 76%)"></span>${veil}${echoVeil}<span class="johto-cel-ring" style="border-color:#fde68a"></span><span class="johto-cel-ring" style="border-color:#5eead4;animation-delay:0.24s"></span><span class="johto-cel-ring" style="border-color:#f4a7c1;animation-delay:0.48s"></span><img class="hooh-bird hooh-bird--grace" style="width:108px" src="/icons/team-celebi.png" alt="">`;
    el.querySelector('img')?.style.setProperty(
      'offset-path',
      `path('M${1.08 * W} ${0.44 * H} C${0.76 * W} ${0.1 * H}, ${0.58 * W} ${0.54 * H}, ${0.44 * W} ${0.26 * H} S${0.16 * W} ${0.14 * H}, ${-0.08 * W} ${0.32 * H}')`,
    );
    ['#f4a7c1', '#8fd4be', '#f8bfd3', '#fde68a', '#f4a7c1', '#a7e3cf', '#f8bfd3', '#8fd4be', '#f4a7c1', '#fde68a', '#f8bfd3', '#6ee7b7'].forEach((c, i) => {
      const p = document.createElement('span');
      p.className = 'hooh-feather';
      p.style.left = `${6 + Math.random() * 88}%`;
      p.style.top = `${8 + Math.random() * 26}%`;
      p.style.animationDelay = `${0.38 + i * 0.12}s`;
      p.style.setProperty('--dx', `${(Math.random() - 0.5) * 115}px`);
      p.innerHTML = `<svg viewBox="0 0 14 18" width="14" height="18"><path d="M7 1C12 5 12.5 13 7 17C1.5 13 2 5 7 1Z" fill="${c}"/></svg>`;
      el.appendChild(p);
    });
    for (let i = 0; i < 8; i++) {
      const ff = document.createElement('span');
      ff.className = 'johto-cel-ember';
      const sz = 10 + (i % 3) * 3;
      const core = i % 2 === 0 ? '#fef08a' : '#a7f3d0';
      const halo = i % 2 === 0 ? 'rgb(250 204 21 / 0.42)' : 'rgb(94 234 212 / 0.4)';
      ff.style.cssText = `left:${10 + Math.random() * 80}%;width:${sz}px;height:${sz}px;background:radial-gradient(circle,${core} 0%,${core} 26%,${halo} 54%,transparent 75%);animation-delay:${0.15 + i * 0.14}s`;
      ff.style.setProperty('--dx', `${(Math.random() - 0.5) * 90}px`);
      el.appendChild(ff);
    }
  } else if (g === 'raikou') {
    // Raijin thundercloud blitz: violet -> electric-cyan -> lightning-gold bokashi storm arc + triple forked bolts + fast prowling dash + falling sparks.
    const veil = bokashiArcSvg(`${uid}-r`, 'johto-bokashi-rtl', 620, 960, 860, [
      ['74%', '#7c3aed', 0],
      ['79%', '#8b5cf6', 0.34],
      ['83.5%', '#38bdf8', 0.42],
      ['87.5%', '#fde047', 0.58],
      ['91.5%', '#fef9c3', 0.44],
      ['96%', '#fde047', 0],
    ]);
    const b1 = `M${W * 0.78} 0 L${W * 0.67} ${H * 0.21} L${W * 0.72} ${H * 0.23} L${W * 0.57} ${H * 0.56}`;
    const b2 = `M${W * 0.48} 0 L${W * 0.41} ${H * 0.18} L${W * 0.46} ${H * 0.2} L${W * 0.36} ${H * 0.46}`;
    const b3 = `M${W * 0.25} 0 L${W * 0.2} ${H * 0.16} L${W * 0.24} ${H * 0.18} L${W * 0.16} ${H * 0.38}`;
    const bolts = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path class="johto-cel-bolt" pathLength="1" d="${b1}" stroke="rgb(253 224 71 / 0.34)" stroke-width="14"/><path class="johto-cel-bolt" pathLength="1" d="${b1}" stroke="#fef08a" stroke-width="5"/><path class="johto-cel-bolt" pathLength="1" d="${b2}" stroke="rgb(56 189 248 / 0.34)" stroke-width="11" style="animation-delay:0.12s"/><path class="johto-cel-bolt" pathLength="1" d="${b2}" stroke="#bae6fd" stroke-width="3.6" style="animation-delay:0.12s"/><path class="johto-cel-bolt" pathLength="1" d="${b3}" stroke="#fde047" stroke-width="3" style="animation-delay:0.24s"/></svg>`;
    el.innerHTML = `<span class="johto-cel-flash" style="background:radial-gradient(circle at 66% 16%,rgb(254 240 138 / 0.54),rgb(56 189 248 / 0.22) 48%,transparent 76%)"></span>${veil}${bolts}<img class="hooh-bird hooh-bird--fast" src="/icons/team-raikou.png" alt="">`;
    el.querySelector('img')?.style.setProperty(
      'offset-path',
      `path('M${1.08 * W} ${0.42 * H} L${0.72 * W} ${0.22 * H} L${0.56 * W} ${0.34 * H} L${0.28 * W} ${0.18 * H} L${-0.1 * W} ${0.36 * H}')`,
    );
    for (let i = 0; i < 12; i++) {
      const s = document.createElement('span');
      s.className = 'johto-cel-spark';
      const sz = 10 + (i % 3) * 3;
      const core = i % 3 === 0 ? '#bae6fd' : '#fef08a';
      const halo = i % 3 === 0 ? 'rgb(56 189 248 / 0.48)' : 'rgb(250 204 21 / 0.48)';
      s.style.cssText = `left:${10 + Math.random() * 82}%;width:${sz}px;height:${sz}px;background:radial-gradient(circle,${core} 0%,${core} 28%,${halo} 54%,transparent 76%);animation-delay:${0.06 + i * 0.08}s`;
      s.style.setProperty('--dx', `${-60 - Math.random() * 110}px`);
      el.appendChild(s);
    }
  } else if (g === 'entei') {
    // Burned Tower volcanic eruption: rising horizon bokashi glow + blazing crimson-amber-gold bokashi arc + shockwave ring + radial-gradient embers.
    const veil = bokashiArcSvg(`${uid}-e`, 'johto-bokashi-rtl', 580, 1000, 880, [
      ['72%', '#991b1b', 0],
      ['77.5%', '#dc2626', 0.42],
      ['82.5%', '#f97316', 0.48],
      ['87%', '#facc15', 0.56],
      ['91%', '#fef08a', 0.4],
      ['96%', '#fb923c', 0],
    ]);
    const plume = `<svg class="johto-bokashi-up" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice"><defs><radialGradient id="${uid}-ep" cx="50%" cy="100%" r="68%"><stop offset="0%" stop-color="#fde047" stop-opacity="0.34"/><stop offset="32%" stop-color="#f97316" stop-opacity="0.28"/><stop offset="62%" stop-color="#dc2626" stop-opacity="0.18"/><stop offset="100%" stop-color="#dc2626" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="600" fill="url(#${uid}-ep)"/></svg>`;
    el.innerHTML = `<span class="johto-cel-flash" style="background:radial-gradient(ellipse at 50% 96%,rgb(224 65 40 / 0.56),rgb(245 158 66 / 0.24) 50%,transparent 76%)"></span>${plume}${veil}<span class="johto-cel-ring" style="top:68%;border-color:#fb923c;animation-duration:1.55s"></span><img class="hooh-bird" src="/icons/team-entei.png" alt="">`;
    el.querySelector('img')?.style.setProperty(
      'offset-path',
      `path('M${1.08 * W} ${0.52 * H} Q${0.52 * W} ${0.06 * H} ${-0.1 * W} ${0.46 * H}')`,
    );
    for (let i = 0; i < 16; i++) {
      const m = document.createElement('span');
      m.className = 'johto-cel-ember';
      const sz = 10 + (i % 4) * 3.5;
      const core = i % 3 === 0 ? '#fca5a5' : i % 3 === 1 ? '#fdba74' : '#fef08a';
      const halo = i % 3 === 0 ? 'rgb(220 38 38 / 0.5)' : i % 3 === 1 ? 'rgb(249 115 22 / 0.46)' : 'rgb(250 204 21 / 0.46)';
      m.style.cssText = `left:${4 + Math.random() * 92}%;width:${sz}px;height:${sz}px;background:radial-gradient(circle,${core} 0%,${core} 26%,${halo} 52%,transparent 75%);animation-delay:${i * 0.08}s`;
      m.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
      el.appendChild(m);
    }
  } else if (g === 'suicune') {
    // North Wind aurora borealis: twin overlapping teal -> glacier-cyan -> lotus-violet bokashi ribbons + graceful wave S-curve glide + frost diamonds.
    const veil1 = bokashiArcSvg(`${uid}-s1`, 'johto-bokashi-rtl', 560, 1020, 895, [
      ['72%', '#0284c7', 0],
      ['77%', '#0ea5e9', 0.36],
      ['82%', '#2dd4bf', 0.44],
      ['86.5%', '#e0f2fe', 0.5],
      ['91%', '#c084fc', 0.4],
      ['96%', '#c084fc', 0],
    ]);
    const veil2 = bokashiArcSvg(`${uid}-s2`, 'johto-bokashi-rtl', 650, 940, 840, [
      ['76%', '#2dd4bf', 0],
      ['82%', '#5eead4', 0.24],
      ['88%', '#bae6fd', 0.3],
      ['94%', '#a855f7', 0],
    ], '0.2s');
    el.innerHTML = `<span class="johto-cel-flash" style="background:radial-gradient(circle at 64% 24%,rgb(186 230 253 / 0.38),rgb(45 212 191 / 0.16) 48%,transparent 76%)"></span>${veil1}${veil2}<img class="hooh-bird hooh-bird--grace" src="/icons/team-suicune.png" alt="">`;
    el.querySelector('img')?.style.setProperty(
      'offset-path',
      `path('M${1.08 * W} ${0.42 * H} C${0.8 * W} ${0.14 * H}, ${0.62 * W} ${0.44 * H}, ${0.44 * W} ${0.22 * H} C${0.28 * W} ${0.06 * H}, ${0.14 * W} ${0.38 * H}, ${-0.1 * W} ${0.28 * H}')`,
    );
    for (let i = 0; i < 12; i++) {
      const c = document.createElement('span');
      c.className = 'hooh-feather';
      c.style.left = `${6 + Math.random() * 88}%`;
      c.style.top = `${4 + Math.random() * 24}%`;
      c.style.animationDelay = `${0.32 + i * 0.12}s`;
      c.style.setProperty('--dx', `${-65 - Math.random() * 60}px`);
      c.innerHTML = `<svg viewBox="0 0 14 14" width="12" height="12"><polygon points="7,0 14,7 7,14 0,7" fill="${i % 3 === 0 ? '#d8b4fe' : i % 3 === 1 ? '#5eead4' : '#e0f2fe'}"/></svg>`;
      el.appendChild(c);
    }
  } else {
    const [x0, y0, cx, cy, x1, y1] = [-0.1 * W, 0.42 * H, 0.5 * W, 0.02 * H, 1.1 * W, 0.36 * H];
    const COLORS = ['#f87171', '#f19a3a', '#fcd36a', '#52d1a0', '#4fc3f7', '#5b6bc9', '#b388ff'];
    const veil = bokashiArcSvg(`${uid}-h`, 'johto-bokashi-ltr', 620, 1020, 890, [
      ['71%', '#c084fc', 0],
      ['76%', '#b388ff', 0.38],
      ['79.5%', '#4fc3f7', 0.42],
      ['83.5%', '#52d1a0', 0.42],
      ['87%', '#fcd36a', 0.54],
      ['91%', '#f87171', 0.46],
      ['95.5%', '#f87171', 0],
    ]);
    el.innerHTML = `${veil}<img class="hooh-bird" src="/icons/team-hooh.png" alt="">`;
    const lift = band * 6;
    el.querySelector('img')?.style.setProperty('offset-path', `path('M${x0} ${y0 - lift} Q${cx} ${cy - lift} ${x1} ${y1 - lift}')`);
    [...COLORS, '#e0b94a'].forEach((c, i) => spawnFeather(el, c, 'rgb(60 30 10 / 0.45)', 1 + i * 0.18));
  }

  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 5200);
}

/** MissingNo. theme: Gen 1 Cinnabar VRAM glitch burst with rapid sprite swaps, CRT tears, hex tags & pixel rain. */
function missingnoCelebrate() {
  const dark = isDarkMode();
  const cA = dark ? '#a855f7' : '#2dd4bf';
  const cB = dark ? '#f97316' : '#e879f9';
  const palette = dark
    ? ['#a855f7', '#f97316', '#e9d5ff', '#ffffff', '#1a0f2e']
    : ['#2dd4bf', '#e879f9', '#0d1018', '#ffffff', '#99f6e4'];

  const el = document.createElement('div');
  el.className = 'mno-cel';
  el.setAttribute('aria-hidden', 'true');

  const wash = `<span class="mno-cel-wash" style="background:linear-gradient(125deg,${cA}44 0%,transparent 42%,${cB}44 100%),repeating-linear-gradient(0deg,rgb(0 0 0 / 0.18) 0 2px,transparent 2px 5px)"></span>`;
  const tears = [
    { top: '14%', h: 8, delay: '0s', bg: `linear-gradient(90deg,transparent,${cA} 22%,#fff 50%,${cB} 78%,transparent)` },
    { top: '34%', h: 14, delay: '0.1s', bg: `linear-gradient(90deg,transparent,${cB} 18%,transparent 48%,${cA} 80%,transparent)` },
    { top: '52%', h: 6, delay: '0.24s', bg: `linear-gradient(90deg,transparent,#fff 32%,${cA} 66%,transparent)` },
    { top: '71%', h: 11, delay: '0.38s', bg: `linear-gradient(90deg,transparent,${cA} 26%,${cB} 70%,transparent)` },
    { top: '26%', h: 5, delay: '0.72s', bg: `linear-gradient(90deg,transparent,${cB} 30%,#fff 54%,${cA} 76%,transparent)` },
  ]
    .map((t) => `<span class="mno-cel-tear" style="top:${t.top};height:${t.h}px;background:${t.bg};animation-delay:${t.delay}"></span>`)
    .join('');

  const hero = dark ? '/icons/team-missingno-spectre.png' : '/icons/team-missingno.png';
  const alt = dark ? '/icons/team-missingno.png' : '/icons/team-missingno-spectre.png';
  const shadow = `filter:drop-shadow(-5px 0 0 ${cA}) drop-shadow(5px 0 0 ${cB})`;
  const sprites = [
    `<img class="mno-cel-sprite mno-cel-sprite--px" src="/icons/missingno.png" alt="" style="--delay:0s;--dur:0.46s;--ox:10px;${shadow}">`,
    `<img class="mno-cel-sprite" src="/icons/team-missingno-kabutops.png" alt="" style="left:30%;top:35%;width:min(28vw,112px);--delay:0.18s;--dur:0.48s;--ox:-12px;${shadow}">`,
    `<img class="mno-cel-sprite" src="/icons/team-missingno-ptera.png" alt="" style="left:70%;top:35%;width:min(28vw,116px);--delay:0.34s;--dur:0.48s;--ox:12px;${shadow}">`,
    `<img class="mno-cel-sprite" src="${alt}" alt="" style="--delay:0.5s;--dur:0.4s;--ox:-14px;${shadow}">`,
    `<img class="mno-cel-sprite" src="${hero}" alt="" style="--delay:0.78s;--dur:1.55s;--ox:6px;${shadow}">`,
  ].join('');

  const tags = [
    { txt: '0x00', left: '12%', top: '24%', delay: '0.12s', dx: -10 },
    { txt: 'OBJ#6 ×128', left: '66%', top: '20%', delay: '0.26s', dx: 12 },
    { txt: 'BIRD/NORMAL', left: '9%', top: '66%', delay: '0.42s', dx: 10 },
    { txt: 'VRAM: 0xFF', left: '65%', top: '68%', delay: '0.52s', dx: -12 },
    { txt: '№000', left: '22%', top: '48%', delay: '0.68s', dx: -8 },
    { txt: '128%', left: '74%', top: '46%', delay: '0.8s', dx: 8 },
  ]
    .map((t) => `<span class="mno-cel-tag" style="left:${t.left};top:${t.top};--delay:${t.delay};--dx:${t.dx}px">${t.txt}</span>`)
    .join('');

  el.innerHTML = `${wash}${tears}${sprites}<span class="mno-cel-banner">ERR_100% · OBJ#6 ×128 ▒</span>${tags}`;

  for (let i = 0; i < 28; i++) {
    const bit = document.createElement('span');
    const bar = i % 4 === 0;
    const w = bar ? 16 + (i % 3) * 10 : 6 + (i % 3) * 4;
    const h = bar ? 4 : 6 + (i % 2) * 4;
    bit.className = 'mno-cel-bit';
    bit.style.left = `${(i * 19 + Math.random() * 9) % 96}%`;
    bit.style.width = `${w}px`;
    bit.style.height = `${h}px`;
    bit.style.background = palette[i % palette.length]!;
    bit.style.setProperty('--dur', `${1.45 + (i % 5) * 0.28}s`);
    bit.style.setProperty('--delay', `${(i % 10) * 0.08}s`);
    bit.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 48)}px`);
    el.appendChild(bit);
  }

  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3500);
}

/** Deoxys theme: Birth Island triangle shatters into 4 distinct Forme choreographies (Shiny in Light, Normal in Dark). */
function deoxysCelebrate() {
  const form = activeDeoxysForm();
  const dark = isDarkMode();
  const W = window.innerWidth;
  const H = window.innerHeight;
  const sprite = `/icons/team-deoxys-${form}${dark ? '' : '-shiny'}.png`;
  const cA = dark ? '#f97316' : '#eab308';
  const cB = dark ? '#38bdf8' : '#10b981';
  const core = dark ? '#c084fc' : '#9333ea';
  const hi = dark ? '#e0f2fe' : '#fef9c3';
  const shardColors = [core, cA, cB, hi, '#ef4444'];

  const el = document.createElement('div');
  el.className = 'dx-cel';
  el.setAttribute('aria-hidden', 'true');

  const tri = `<span class="dx-cel-tri" style="background:linear-gradient(180deg,${hi} 0%,#ef4444 52%,${core} 100%)"></span>`;
  let body = '';

  if (form === 'attack') {
    // Psycho Boost: blazing diagonal plasma beam + twin impact rings + aggressive diagonal lunge.
    const beamGrad = `linear-gradient(180deg,transparent 0%,${cA}aa 16%,${hi} 50%,#ef4444cc 84%,transparent 100%)`;
    const subBeam = `linear-gradient(180deg,transparent 0%,${core}99 35%,${hi} 50%,${cB}99 65%,transparent 100%)`;
    body =
      `<span class="dx-cel-wash" style="background:radial-gradient(circle at 50% 42%,${cA}52 0%,#ef44442a 42%,transparent 74%)"></span>` +
      `<span class="dx-cel-beam" style="background:${beamGrad}"></span>` +
      `<span class="dx-cel-beam" style="height:18px;animation-delay:0.54s;background:${subBeam}"></span>` +
      `<span class="dx-cel-ring" style="border-color:#ef4444;border-width:3px;--delay:0.46s"></span>` +
      `<span class="dx-cel-ring" style="border-color:${cA};--delay:0.62s"></span>` +
      `<img class="dx-cel-hero dx-cel-hero--atk" src="${sprite}" alt="" style="filter:drop-shadow(0 0 14px ${cA}aa)">`;
  } else if (form === 'defense') {
    // Cosmic Aegis: concentric geometric hexagonal crystal dome locking into place around Defense Deoxys.
    const hex = (r: number) =>
      Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        return `${(200 + Math.cos(a) * r).toFixed(1)},${(200 + Math.sin(a) * r).toFixed(1)}`;
      }).join(' ');
    const dome =
      `<svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid meet" style="top:-6%">` +
      `<polygon class="dx-cel-aegis" pathLength="1" points="${hex(142)}" fill="${cB}14" stroke="${cB}" stroke-width="3" style="--delay:0.42s"/>` +
      `<polygon class="dx-cel-aegis" pathLength="1" points="${hex(114)}" fill="${core}18" stroke="${core}" stroke-width="2.5" style="--delay:0.54s"/>` +
      `<polygon class="dx-cel-aegis" pathLength="1" points="${hex(86)}" fill="none" stroke="${cA}" stroke-width="1.8" style="--delay:0.66s"/>` +
      `<line class="dx-cel-aegis" pathLength="1" x1="200" y1="58" x2="200" y2="342" stroke="${hi}55" stroke-width="1.2" style="--delay:0.6s"/>` +
      `<line class="dx-cel-aegis" pathLength="1" x1="77" y1="129" x2="323" y2="271" stroke="${hi}55" stroke-width="1.2" style="--delay:0.68s"/>` +
      `<line class="dx-cel-aegis" pathLength="1" x1="323" y1="129" x2="77" y2="271" stroke="${hi}55" stroke-width="1.2" style="--delay:0.74s"/>` +
      `</svg>`;
    body =
      `<span class="dx-cel-wash" style="background:radial-gradient(circle at 50% 42%,${cB}44 0%,${core}22 46%,transparent 76%)"></span>` +
      dome +
      `<span class="dx-cel-ring" style="border-color:${cB};--delay:0.5s"></span>` +
      `<img class="dx-cel-hero" src="${sprite}" alt="" style="filter:drop-shadow(0 0 14px ${cB}99)">`;
  } else if (form === 'speed') {
    // Supersonic Warp: streak trails + Z-zig dash with twin translucent afterimages.
    const trails = Array.from({ length: 8 }, (_, i) => {
      const top = 14 + i * 8.5;
      const col = i % 3 === 0 ? core : i % 2 === 0 ? cB : cA;
      return `<span class="dx-cel-trail" style="top:${top}%;background:linear-gradient(90deg,transparent,${col} 45%,${hi} 88%,transparent);--delay:${0.34 + i * 0.06}s"></span>`;
    }).join('');
    body =
      `<span class="dx-cel-wash" style="background:radial-gradient(circle at 55% 40%,${cB}40 0%,${cA}26 45%,transparent 76%)"></span>` +
      trails +
      `<span class="dx-cel-ring" style="border-color:${core};--delay:0.44s"></span>` +
      `<img class="dx-cel-dash" src="${sprite}" alt="" style="--delay:0.56s;--max-op:0.24;filter:drop-shadow(0 0 10px ${cB})">` +
      `<img class="dx-cel-dash" src="${sprite}" alt="" style="--delay:0.48s;--max-op:0.48;filter:drop-shadow(0 0 10px ${core})">` +
      `<img class="dx-cel-dash" src="${sprite}" alt="" style="--delay:0.4s;--max-op:1;filter:drop-shadow(0 0 12px ${cA})">`;
  } else {
    // Normal: twin DNA double-helix curves unspooling across the viewport + amethyst chest-core rings.
    const s1 = 'M-40 270 C140 130, 260 410, 440 270 C620 130, 740 410, 920 270 C1060 165, 1150 320, 1240 270';
    const s2 = 'M-40 270 C140 410, 260 130, 440 270 C620 410, 740 130, 920 270 C1060 375, 1150 220, 1240 270';
    const rungs: readonly [number, number][] = [
      [74, 52],
      [130, 34],
      [270, 34],
      [326, 52],
      [554, 52],
      [610, 34],
      [750, 34],
      [806, 52],
      [1036, 38],
    ];
    const rungSvg = rungs
      .map(([x, half], i) => `<line class="dx-cel-helix" pathLength="1" x1="${x}" y1="${270 - half}" x2="${x}" y2="${270 + half}" stroke="${core}" stroke-width="2.5" stroke-opacity="0.68" style="--delay:${0.42 + i * 0.04}s"/>`)
      .join('');
    const helix =
      `<svg viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice">` +
      `<path class="dx-cel-helix" pathLength="1" d="${s1}" stroke="${cA}44" stroke-width="14" style="--delay:0.36s"/>` +
      `<path class="dx-cel-helix" pathLength="1" d="${s2}" stroke="${cB}44" stroke-width="14" style="--delay:0.4s"/>` +
      rungSvg +
      `<path class="dx-cel-helix" pathLength="1" d="${s1}" stroke="${cA}" stroke-width="4.5" style="--delay:0.36s"/>` +
      `<path class="dx-cel-helix" pathLength="1" d="${s2}" stroke="${cB}" stroke-width="4.5" style="--delay:0.4s"/>` +
      `</svg>`;
    body =
      `<span class="dx-cel-wash" style="background:radial-gradient(circle at 50% 42%,${core}42 0%,${cB}24 46%,transparent 76%)"></span>` +
      helix +
      `<span class="dx-cel-ring" style="border-color:${core};--delay:0.45s"></span>` +
      `<span class="dx-cel-ring" style="border-color:${cB};--delay:0.65s"></span>` +
      `<span class="dx-cel-ring" style="border-color:${cA};--delay:0.85s"></span>` +
      `<img class="dx-cel-hero" src="${sprite}" alt="" style="filter:drop-shadow(0 0 14px ${core}aa)">`;
  }

  el.innerHTML = `${body}${tri}`;

  if (form === 'speed') {
    const path = `path('M${1.12 * W} ${0.46 * H} L${0.68 * W} ${0.22 * H} L${0.52 * W} ${0.46 * H} L${0.28 * W} ${0.22 * H} L${-0.14 * W} ${0.38 * H}')`;
    el.querySelectorAll<HTMLImageElement>('.dx-cel-dash').forEach((img) => img.style.setProperty('offset-path', path));
  }

  // Birth Island crystal shards bursting when the triangle shatters.
  const shardCount = form === 'attack' ? 16 : 12;
  for (let i = 0; i < shardCount; i++) {
    const sh = document.createElement('span');
    const ang = (Math.PI * 2 * i) / shardCount + (Math.random() - 0.5) * 0.28;
    const dist = Math.min(W, H) * (0.28 + Math.random() * 0.28);
    const sz = 7 + (i % 3) * 4;
    sh.className = 'dx-cel-shard';
    sh.style.width = `${sz}px`;
    sh.style.height = `${sz * 1.25}px`;
    sh.style.background = shardColors[i % shardColors.length]!;
    sh.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    sh.style.setProperty('--dy', `${Math.sin(ang) * dist}px`);
    sh.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 360)}deg`);
    sh.style.setProperty('--dur', `${1.1 + (i % 4) * 0.2}s`);
    sh.style.setProperty('--delay', `${0.44 + (i % 3) * 0.04}s`);
    el.appendChild(sh);
  }

  // Soft rising DNA aura motes for Normal & Defense (reusing zero-blur radial gradients).
  if (form === 'normal' || form === 'defense') {
    for (let i = 0; i < 10; i++) {
      const m = document.createElement('span');
      const sz = 9 + (i % 3) * 3.5;
      const col = i % 3 === 0 ? core : i % 2 === 0 ? cB : cA;
      m.className = 'dx-cel-mote';
      m.style.cssText = `left:${12 + Math.random() * 76}%;width:${sz}px;height:${sz}px;background:radial-gradient(circle,${hi} 0%,${col} 36%,transparent 74%);--delay:${0.42 + i * 0.1}s;--dx:${Math.round((Math.random() - 0.5) * 70)}px`;
      el.appendChild(m);
    }
  }

  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3600);
}

/** Official PokeAPI artwork helper shared by Sinnoh & Unova bespoke pole celebrations. */
const POKE_ART = (id: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;

/** Helper to spawn radial bursting shards cleanly around viewport center (100% GPU transform/opacity). */
function appendBurstShards(el: HTMLElement, count: number, cols: readonly string[], clip?: string, delayBase = 0.14) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  for (let i = 0; i < count; i++) {
    const sh = document.createElement('span');
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.24;
    const dist = Math.min(W, H) * (0.28 + Math.random() * 0.34);
    const sz = 7 + (i % 3) * 4;
    sh.className = 'sn-cel-shard';
    sh.style.width = `${sz}px`;
    sh.style.height = `${sz * 1.3}px`;
    sh.style.background = cols[i % cols.length]!;
    if (clip) sh.style.clipPath = clip;
    sh.style.setProperty('--dx', `${Math.round(Math.cos(ang) * dist)}px`);
    sh.style.setProperty('--dy', `${Math.round(Math.sin(ang) * dist)}px`);
    sh.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 420)}deg`);
    sh.style.setProperty('--dur', `${1.25 + (i % 4) * 0.2}s`);
    sh.style.setProperty('--delay', `${delayBase + (i % 4) * 0.04}s`);
    el.appendChild(sh);
  }
}

/** Helper to spawn upward-drifting glowing motes/ribbons across the viewport. */
function appendRisingMotes(el: HTMLElement, count: number, cols: readonly string[], shape: 'diamond' | 'orb' | 'feather' = 'diamond') {
  for (let i = 0; i < count; i++) {
    const m = document.createElement('span');
    m.className = 'rkt-cel-orb';
    const sz = 6 + (i % 3) * 3.5;
    const col = cols[i % cols.length]!;
    const br = shape === 'orb' ? '50%' : shape === 'feather' ? '50% 0 50% 0' : '2px';
    const w = shape === 'feather' ? sz * 0.75 : sz;
    const h = shape === 'feather' ? sz * 1.85 : sz;
    m.style.cssText = `left:${6 + Math.random() * 88}%;width:${w}px;height:${h}px;border-radius:${br};background:${col};box-shadow:0 0 10px ${col};--dur:${1.6 + (i % 4) * 0.28}s;--delay:${0.1 + i * 0.05}s;--dx:${Math.round((Math.random() - 0.5) * 110)}px`;
    el.appendChild(m);
  }
}

/**
 * Sinnoh Legends theme: 5 radically unique Gen 4 Platinum 100% completion choreographies
 * (plus distinct Light/Dark hero stagings for Eclipse & Aura!).
 */
function sinnohCelebrate() {
  const pole = activeSinnohPole();
  const dark = isDarkMode();
  const fr = isFrench();
  const el = document.createElement('div');
  el.className = 'sn-cel';
  el.setAttribute('aria-hidden', 'true');

  if (pole === 'distortion') {
    // ── POLE 2: MONDE DISTORSION — Jagged Antimatter Reality Rift + Giratina Crown & Solid Crimson Eyes + Anti-Gravity Shards! ──
    const wash = `radial-gradient(circle at 50% 42%, rgb(136 19 55 / 0.55) 0%, rgb(12 4 14 / 0.94) 50%, rgb(2 2 4 / 0.98) 100%)`;
    const svg =
      `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      `<path class="sn-cel-stroke" pathLength="1" d="M22 36 L142 104 L112 132 L230 148 L348 118 L314 166 L438 256" stroke="#f43f5e" stroke-width="11" stroke-opacity="0.34" style="--delay:0.02s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M22 36 L142 104 L112 132 L230 148 L348 118 L314 166 L438 256" stroke="#fbbf24" stroke-width="3.2" style="--delay:0.04s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M160 72 L182 32 L212 60 L230 22 L248 60 L278 32 L300 72 L272 86 L230 68 L188 86 Z" stroke="#f59e0b" stroke-width="2.6" fill="#f59e0b" fill-opacity="0.22" style="--delay:0.08s"/>` +
      `<polygon class="sn-cel-stroke" pathLength="1" points="184,104 216,112 204,122 180,114" fill="#ef4444" stroke="#ef4444" stroke-width="1.5" style="--delay:0.14s"/>` +
      `<polygon class="sn-cel-stroke" pathLength="1" points="276,104 244,112 256,122 280,114" fill="#ef4444" stroke="#ef4444" stroke-width="1.5" style="--delay:0.14s"/>` +
      `</svg>`;
    const label = fr ? '✦ MONDE DISTORSION · 100% ✦' : '✦ DISTORTION WORLD · 100% ✦';
    el.innerHTML =
      `<span class="sn-cel-wash" style="background:${wash}"></span>` +
      `<span class="sn-cel-flash" style="background:radial-gradient(circle at 50% 42%,rgb(244 63 94 / 0.55),transparent 65%)"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#f43f5e;--delay:0.14s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#fbbf24;--delay:0.32s"></span>` +
      svg +
      `<img class="sn-cel-art" src="/icons/team-giratina.png" alt="" style="--cel-glow:rgb(244 63 94 / 0.92)">` +
      `<span class="sn-cel-banner" style="border-color:#f43f5e;color:#ffe4e6;background:linear-gradient(135deg,#070308,#1f0713)">${label}</span>`;
    appendBurstShards(el, 18, ['#f43f5e', '#fbbf24', '#7c3aed', '#1e1b2e'], 'polygon(50% 0%,100% 62%,42% 100%,0% 45%)');
    appendRisingMotes(el, 14, ['#f43f5e', '#fbbf24', '#a855f7'], 'diamond');
  } else if (pole === 'eclipse') {
    if (dark) {
      // ── POLE 3 DARK: DARKRAI NOUVELLE LUNE — Total Crimson-Cyan Eclipse Snap + Dark Void Vortex Rings! ──
      const wash = `radial-gradient(circle at 50% 41%, rgb(159 18 57 / 0.52) 0%, rgb(9 8 24 / 0.95) 54%, rgb(2 3 9 / 0.98) 100%)`;
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
        `<circle cx="230" cy="148" r="90" fill="#03050d" stroke="#f43f5e" stroke-width="4" class="sn-cel-stroke" pathLength="1" style="--delay:0.04s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M196 66 A92 92 0 0 1 320 132" stroke="#38bdf8" stroke-width="5.5" style="--delay:0.12s"/>` +
        `<g class="sn-cel-spin" style="--dur:11s"><circle cx="230" cy="148" r="118" stroke="#c084fc" stroke-width="2" stroke-dasharray="22 14" stroke-opacity="0.85"/></g>` +
        `<g class="sn-cel-spin-rev" style="--dur:8s"><circle cx="230" cy="148" r="138" stroke="#f43f5e" stroke-width="1.6" stroke-dasharray="14 18" stroke-opacity="0.72"/></g>` +
        `</svg>`;
      const label = fr ? '✦ ÎLE NOUVELLE LUNE · DARKRAI 100% ✦' : '✦ NEWMOON ISLAND · DARKRAI 100% ✦';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#f43f5e;--delay:0.12s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#38bdf8;--delay:0.28s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#c084fc;--delay:0.44s"></span>` +
        svg +
        `<img class="sn-cel-art" src="${POKE_ART(491)}" alt="" style="--cel-glow:rgb(244 63 94 / 0.9)">` +
        `<span class="sn-cel-banner" style="border-color:#f43f5e;color:#e0f2fe;background:linear-gradient(135deg,#070510,#2b091c)">${label}</span>`;
      appendBurstShards(el, 16, ['#f43f5e', '#38bdf8', '#c084fc', '#0f172a'], 'circle(50% at 50% 50%)');
      appendRisingMotes(el, 14, ['#f43f5e', '#38bdf8', '#c084fc'], 'orb');
    } else {
      // ── POLE 3 LIGHT: CRESSELIA PLEINE LUNE — Sweeping Rose-Jade Fullmoon Aurora Ribbons + Lunar Feathers! ──
      const wash = `radial-gradient(circle at 50% 40%, rgb(244 114 182 / 0.48) 0%, rgb(20 83 102 / 0.88) 54%, rgb(15 16 38 / 0.94) 100%)`;
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
        `<path class="sn-cel-stroke" pathLength="1" d="M12 192 Q120 76 230 148 T448 92" stroke="#f472b6" stroke-width="10" stroke-opacity="0.45" style="--delay:0.04s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M12 212 Q125 98 230 164 T448 112" stroke="#2dd4bf" stroke-width="7" stroke-opacity="0.72" style="--delay:0.1s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M196 58 A92 92 0 1 0 196 238 A72 72 0 1 1 196 58 Z" stroke="#fde047" stroke-width="3" fill="#fde047" fill-opacity="0.18" style="--delay:0.12s"/>` +
        `</svg>`;
      const label = fr ? '✦ ÎLE PLEINE LUNE · CRESSELIA 100% ✦' : '✦ FULLMOON ISLAND · CRESSELIA 100% ✦';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#f472b6;--delay:0.14s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#2dd4bf;--delay:0.32s"></span>` +
        svg +
        `<img class="sn-cel-art" src="${POKE_ART(488)}" alt="" style="--cel-glow:rgb(244 114 182 / 0.9)">` +
        `<span class="sn-cel-banner" style="border-color:#f472b6;color:#fdf2f8;background:linear-gradient(135deg,#1e1136,#0f3a47)">${label}</span>`;
      appendRisingMotes(el, 22, ['#f472b6', '#2dd4bf', '#fde047', '#e9d5ff'], 'feather');
    }
  } else if (pole === 'aura') {
    if (dark) {
      // ── POLE 4 DARK: MAÎTRE CYNTHIA & CARCHACROK — Champion Spotlight Beams + Draco Meteor Slashes + Twin Heroes! ──
      const wash = `radial-gradient(circle at 50% 42%, rgb(202 138 4 / 0.44) 0%, rgb(14 16 28 / 0.94) 56%, rgb(4 5 10 / 0.98) 100%)`;
      const beamG = 'linear-gradient(180deg,transparent,rgb(250 204 21 / 0.8) 40%,#ffffff 50%,rgb(244 63 94 / 0.78) 65%,transparent)';
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
        `<polygon class="sn-cel-stroke" pathLength="1" points="230,24 264,96 344,106 284,160 300,240 230,200 160,240 176,160 116,106 196,96" stroke="#facc15" stroke-width="2.6" fill="#facc15" fill-opacity="0.12" style="--delay:0.06s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M68 250 L392 48 M88 268 L412 66" stroke="#f43f5e" stroke-width="4" style="--delay:0.14s"/>` +
        `</svg>`;
      const label = fr ? '✦ MAÎTRE DE SINNOH · CYNTHIA 100% ✦' : '✦ SINNOH CHAMPION · CYNTHIA 100% ✦';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-beam" style="--rot:-24deg;--bh:28px;--delay:0.08s;background:${beamG}"></span>` +
        `<span class="sn-cel-beam" style="--rot:24deg;--bh:20px;--delay:0.22s;background:${beamG}"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#facc15;--delay:0.14s"></span>` +
        svg +
        `<img class="sn-cel-side" src="/icons/team-cynthia.png" alt="" style="left:calc(50% - 134px);--sx:-56px;--delay:0.14s;--cel-glow:rgb(250 204 21 / 0.85)">` +
        `<img class="sn-cel-side" src="${POKE_ART(445)}" alt="" style="right:calc(50% - 144px);--sx:56px;--delay:0.22s;--cel-glow:rgb(56 189 248 / 0.85)">` +
        `<span class="sn-cel-banner" style="border-color:#facc15;color:#fef9c3;background:linear-gradient(135deg,#09090b,#271f09)">${label}</span>`;
      appendBurstShards(el, 18, ['#facc15', '#f43f5e', '#38bdf8', '#ffffff'], 'polygon(50% 0%,100% 50%,50% 100%,0% 50%)');
      appendRisingMotes(el, 16, ['#facc15', '#fde047', '#f43f5e', '#38bdf8'], 'diamond');
    } else {
      // ── POLE 4 LIGHT: LUCARIO ÎLE DE FER — Charging Cobalt Aura Sphere + Concentric Wave Pulses! ──
      const wash = `radial-gradient(circle at 50% 41%, rgb(14 165 233 / 0.56) 0%, rgb(15 36 68 / 0.92) 52%, rgb(7 13 28 / 0.96) 100%)`;
      const beamA = 'linear-gradient(180deg,transparent,rgb(56 189 248 / 0.75) 35%,#e0f2fe 50%,rgb(2 132 199 / 0.75) 65%,transparent)';
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
        `<circle cx="230" cy="148" r="78" fill="#38bdf8" fill-opacity="0.18" stroke="#38bdf8" stroke-width="3.4" class="sn-cel-stroke" pathLength="1" style="--delay:0.04s"/>` +
        `<g class="sn-cel-spin" style="--dur:5s"><circle cx="230" cy="148" r="106" stroke="#38bdf8" stroke-width="2.4" stroke-dasharray="28 16"/></g>` +
        `<g class="sn-cel-spin-rev" style="--dur:7s"><circle cx="230" cy="148" r="130" stroke="#facc15" stroke-width="1.8" stroke-dasharray="14 20"/></g>` +
        `</svg>`;
      const label = fr ? '✦ SPHÈRE AURA · LUCARIO 100% ✦' : '✦ AURA SPHERE · LUCARIO 100% ✦';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-beam" style="--rot:0deg;--bh:24px;--delay:0.1s;background:${beamA}"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#38bdf8;--delay:0.12s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#e0f2fe;--delay:0.28s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#facc15;--delay:0.44s"></span>` +
        svg +
        `<img class="sn-cel-art" src="${POKE_ART(448)}" alt="" style="--cel-glow:rgb(56 189 248 / 0.95)">` +
        `<span class="sn-cel-banner" style="border-color:#38bdf8;color:#e0f2fe;background:linear-gradient(135deg,#071a33,#0c4a6e)">${label}</span>`;
      appendBurstShards(el, 18, ['#38bdf8', '#e0f2fe', '#facc15', '#0284c7'], 'circle(50% at 50% 50%)');
    }
  } else if (pole === 'lakes') {
    // ── POLE 5: LES TROIS LACS — Tri-Guardian Amber/Ruby/Sapphire Red Chain Triangle + All 3 Lake Guardians! ──
    const wash = `radial-gradient(circle at 50% 42%, rgb(56 189 248 / 0.42) 0%, rgb(24 22 64 / 0.92) 54%, rgb(6 12 28 / 0.96) 100%)`;
    const svg =
      `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      `<polygon class="sn-cel-stroke" pathLength="1" points="230,36 356,222 104,222" stroke="#f43f5e" stroke-width="3.5" fill="#f43f5e" fill-opacity="0.08" style="--delay:0.04s"/>` +
      `<polygon class="sn-cel-stroke" pathLength="1" points="230,66 326,204 134,204" stroke="#38bdf8" stroke-width="2" stroke-dasharray="8 6" style="--delay:0.12s"/>` +
      `<circle cx="230" cy="36" r="11" fill="#fde047" stroke="#ffffff" stroke-width="2"/>` +
      `<circle cx="104" cy="222" r="11" fill="#f472b6" stroke="#ffffff" stroke-width="2"/>` +
      `<circle cx="356" cy="222" r="11" fill="#38bdf8" stroke="#ffffff" stroke-width="2"/>` +
      `</svg>`;
    const label = fr ? '✦ TRINITÉ DES LACS · CHAÎNE ROUGE 100% ✦' : '✦ LAKE GUARDIANS · RED CHAIN 100% ✦';
    el.innerHTML =
      `<span class="sn-cel-wash" style="background:${wash}"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#fde047;--delay:0.1s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#f472b6;--delay:0.26s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#38bdf8;--delay:0.42s"></span>` +
      svg +
      `<img class="sn-cel-side" src="${POKE_ART(480)}" alt="" style="left:calc(50% - 168px);--sx:-44px;--delay:0.16s;--cel-glow:rgb(253 224 71 / 0.9)">` +
      `<img class="sn-cel-art" src="${POKE_ART(481)}" alt="" style="top:37%;--cel-glow:rgb(244 114 182 / 0.92)">` +
      `<img class="sn-cel-side" src="${POKE_ART(482)}" alt="" style="right:calc(50% - 168px);--sx:44px;--delay:0.22s;--cel-glow:rgb(56 189 248 / 0.9)">` +
      `<span class="sn-cel-banner" style="border-color:#f472b6;color:#f0f9ff;background:linear-gradient(135deg,#0c1e3a,#3b0d30)">${label}</span>`;
    appendRisingMotes(el, 20, ['#fde047', '#f472b6', '#38bdf8', '#f43f5e'], 'orb');
  } else {
    // ── POLE 1: COLONNES LANCES & CRÉATION — Spinning Dialga Time-Gear + Palkia Space-Orbit + Arceus Judgment Halo! ──
    const wash = `radial-gradient(circle at 50% 41%, rgb(251 191 36 / 0.42) 0%, rgb(20 26 70 / 0.92) 50%, rgb(5 8 20 / 0.96) 100%)`;
    const svg =
      `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      `<g class="sn-cel-spin" style="--dur:14s"><circle cx="144" cy="148" r="78" stroke="#60a5fa" stroke-width="2.4" stroke-dasharray="14 8"/><circle cx="144" cy="148" r="56" stroke="#93c5fd" stroke-width="1.4" stroke-dasharray="6 6"/></g>` +
      `<g class="sn-cel-spin-rev" style="--dur:12s"><circle cx="316" cy="148" r="78" stroke="#e879f9" stroke-width="2.4" stroke-dasharray="18 10"/><circle cx="316" cy="148" r="56" stroke="#f5d0fe" stroke-width="1.4" stroke-dasharray="6 6"/></g>` +
      `<circle class="sn-cel-stroke" pathLength="1" cx="230" cy="148" r="92" stroke="#fbbf24" stroke-width="3.2" style="--delay:0.04s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M230 34 L248 130 L344 148 L248 166 L230 262 L212 166 L116 148 L212 130 Z" stroke="#fbbf24" stroke-width="2.4" fill="#fbbf24" fill-opacity="0.14" style="--delay:0.1s"/>` +
      `</svg>`;
    const label = fr ? '✦ COLONNES LANCES · CRÉATION 100% ✦' : '✦ SPEAR PILLAR · CREATION 100% ✦';
    el.innerHTML =
      `<span class="sn-cel-wash" style="background:${wash}"></span>` +
      `<span class="sn-cel-flash" style="background:radial-gradient(circle at 50% 41%,rgb(253 224 71 / 0.52),transparent 65%)"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#fbbf24;--delay:0.12s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#60a5fa;--delay:0.28s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#e879f9;--delay:0.42s"></span>` +
      svg +
      `<img class="sn-cel-side" src="${POKE_ART(483)}" alt="" style="left:calc(50% - 178px);--sx:-52px;--delay:0.18s;--cel-glow:rgb(96 165 250 / 0.88)">` +
      `<img class="sn-cel-art" src="/icons/team-arceus.png" alt="" style="--cel-glow:rgb(251 191 36 / 0.95)">` +
      `<img class="sn-cel-side" src="${POKE_ART(484)}" alt="" style="right:calc(50% - 178px);--sx:52px;--delay:0.24s;--cel-glow:rgb(232 121 249 / 0.88)">` +
      `<span class="sn-cel-banner">${label}</span>`;
    appendRisingMotes(el, 22, ['#fbbf24', '#60a5fa', '#e879f9', '#ffffff'], 'diamond');
  }

  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3600);
}

/**
 * Unova Legends theme: 5 radically unique Gen 5 B&W / B2W2 100% completion choreographies
 * (plus distinct Light/Dark stagings for Tao, Plasma & Mythicals, with authentic Team Plasma colors!).
 */
function unovaCelebrate() {
  const pole = activeUnovaPole();
  const dark = isDarkMode();
  const fr = isFrench();
  const el = document.createElement('div');
  el.className = 'sn-cel';
  el.setAttribute('aria-hidden', 'true');

  if (pole === 'plasma') {
    if (dark) {
      // ── POLE 2 DARK: FRÉGATE PLASMA (GHETIS) — Sweeping Cryo-Cannon Cyan Beam + Authentic Official Team Plasma Crest! ──
      const wash = `radial-gradient(circle at 50% 42%, rgb(14 116 144 / 0.5) 0%, rgb(8 14 28 / 0.95) 54%, rgb(2 4 10 / 0.98) 100%)`;
      const cryoBeam = 'linear-gradient(180deg,transparent,rgb(56 189 248 / 0.8) 35%,#e0f2fe 50%,rgb(2 132 199 / 0.85) 68%,transparent)';
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
        `<polygon class="sn-cel-stroke" pathLength="1" points="230,28 336,88 336,208 230,268 124,208 124,88" stroke="#38bdf8" stroke-width="2.8" style="--delay:0.05s"/>` +
        `<g class="sn-cel-spin" style="--dur:9s"><polygon points="230,52 314,100 314,196 230,244 146,196 146,100" stroke="#f43f5e" stroke-width="1.8" stroke-dasharray="14 10"/></g>` +
        `</svg>`;
      const label = fr ? '◆ FRÉGATE PLASMA · GHETIS 100% ◆' : '◆ PLASMA FRIGATE · GHETSIS 100% ◆';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-beam" style="--rot:-12deg;--bh:34px;--delay:0.08s;background:${cryoBeam}"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#38bdf8;--delay:0.16s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#f43f5e;--delay:0.32s"></span>` +
        svg +
        `<img class="sn-cel-crest-img pk-pixel" src="/icons/unova-plasma-crest.png" alt="" style="filter:drop-shadow(0 0 18px rgb(56 189 248 / 0.9))">` +
        `<img class="sn-cel-art" src="/icons/team-ghetsis.png" alt="" style="top:46%;--cel-glow:rgb(56 189 248 / 0.85)">` +
        `<span class="sn-cel-banner" style="border-color:#38bdf8;color:#e0f2fe;background:linear-gradient(135deg,#050811,#102542)">${label}</span>`;
      appendBurstShards(el, 18, ['#38bdf8', '#e0f2fe', '#0284c7', '#f43f5e'], 'polygon(50% 0%,100% 50%,50% 100%,0% 50%)');
    } else {
      // ── POLE 2 LIGHT: PALAIS DE N — Gothic Emerald-Gold Stained-Glass Arch + Authentic Official Team Plasma Crest! ──
      const wash = `radial-gradient(circle at 50% 42%, rgb(16 185 129 / 0.44) 0%, rgb(6 40 31 / 0.92) 54%, rgb(4 16 14 / 0.96) 100%)`;
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
        `<path class="sn-cel-stroke" pathLength="1" d="M124 276 V126 Q124 44 230 24 Q336 44 336 126 V276" stroke="#10b981" stroke-width="3.4" fill="#10b981" fill-opacity="0.1" style="--delay:0.04s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M150 276 V134 Q150 68 230 50 Q310 68 310 134 V276" stroke="#facc15" stroke-width="2.2" style="--delay:0.1s"/>` +
        `<g class="sn-cel-spin" style="--dur:12s"><rect x="190" y="108" width="80" height="80" stroke="#facc15" stroke-width="2" stroke-dasharray="10 6"/></g>` +
        `</svg>`;
      const label = fr ? '◆ PALAIS DE N · HARMONIE 100% ◆' : '◆ N’S CASTLE · HARMONY 100% ◆';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#10b981;--delay:0.14s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#facc15;--delay:0.3s"></span>` +
        svg +
        `<img class="sn-cel-crest-img pk-pixel" src="/icons/unova-plasma-crest.png" alt="" style="filter:drop-shadow(0 0 18px rgb(56 189 248 / 0.85))">` +
        `<img class="sn-cel-art" src="/icons/team-n.png" alt="" style="top:46%;--cel-glow:rgb(16 185 129 / 0.88)">` +
        `<span class="sn-cel-banner" style="border-color:#10b981;color:#ecfdf5;background:linear-gradient(135deg,#05261d,#0c4a37)">${label}</span>`;
      appendRisingMotes(el, 20, ['#10b981', '#facc15', '#38bdf8', '#ffffff'], 'diamond');
    }
  } else if (pole === 'swords') {
    // ── POLE 3: LES LAMES DE LA JUSTICE — Quadruple Sacred Sword Cross-Slash + Golden Seal! ──
    const wash = `radial-gradient(circle at 50% 41%, rgb(13 148 136 / 0.48) 0%, rgb(7 24 38 / 0.93) 54%, rgb(4 10 20 / 0.97) 100%)`;
    const slash = (c: string) => `linear-gradient(180deg,transparent,${c} 32%,#ffffff 50%,${c} 68%,transparent)`;
    const svg =
      `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
      `<polygon class="sn-cel-stroke" pathLength="1" points="230,36 334,148 230,260 126,148" stroke="#fbbf24" stroke-width="2.8" fill="#fbbf24" fill-opacity="0.1" style="--delay:0.12s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M64 252 L396 42" stroke="#38bdf8" stroke-width="5" style="--delay:0.04s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M64 42 L396 252" stroke="#10b981" stroke-width="5" style="--delay:0.1s"/>` +
      `</svg>`;
    const label = fr ? '⚔ LAMES DE LA JUSTICE · 100% ⚔' : '⚔ SWORDS OF JUSTICE · 100% ⚔';
    el.innerHTML =
      `<span class="sn-cel-wash" style="background:${wash}"></span>` +
      `<span class="sn-cel-beam" style="--rot:-32deg;--bh:18px;--delay:0.05s;background:${slash('#38bdf8')}"></span>` +
      `<span class="sn-cel-beam" style="--rot:32deg;--bh:18px;--delay:0.13s;background:${slash('#10b981')}"></span>` +
      `<span class="sn-cel-beam" style="--rot:-10deg;--bh:14px;--delay:0.21s;background:${slash('#f59e0b')}"></span>` +
      `<span class="sn-cel-beam" style="--rot:10deg;--bh:22px;--delay:0.29s;background:${slash('#67e8f9')}"></span>` +
      `<span class="sn-cel-flash" style="--delay:0.26s;background:radial-gradient(circle at 50% 41%,rgb(255 255 255 / 0.5),transparent 62%)"></span>` +
      svg +
      `<img class="sn-cel-side" src="${POKE_ART(640)}" alt="" style="left:calc(50% - 172px);--sx:-48px;--delay:0.18s;--cel-glow:rgb(16 185 129 / 0.85)">` +
      `<img class="sn-cel-art" src="${POKE_ART(dark ? 10024 : 638)}" alt="" style="--cel-glow:rgb(56 189 248 / 0.95)">` +
      `<img class="sn-cel-side" src="${POKE_ART(639)}" alt="" style="right:calc(50% - 172px);--sx:48px;--delay:0.24s;--cel-glow:rgb(245 158 11 / 0.85)">` +
      `<span class="sn-cel-banner" style="border-color:#38bdf8;color:#f0fdfa;background:linear-gradient(135deg,#072427,#0c3b5e)">${label}</span>`;
    appendBurstShards(el, 20, ['#38bdf8', '#10b981', '#fbbf24', '#ffffff'], 'polygon(50% 0%,100% 50%,50% 100%,0% 50%)', 0.24);
  } else if (pole === 'forces') {
    // ── POLE 4: LES FORCES DE LA NATURE — Reveal Glass Prism Ignition + 3 Elemental Storm Ribbons! ──
    const wash = `radial-gradient(circle at 50% 42%, rgb(16 185 129 / 0.44) 0%, rgb(10 28 48 / 0.93) 54%, rgb(5 10 22 / 0.97) 100%)`;
    const svg =
      `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      `<path class="sn-cel-stroke" pathLength="1" d="M22 224 Q130 88 230 156 T438 78" stroke="#10b981" stroke-width="5.5" style="--delay:0.04s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M22 92 Q130 222 230 144 T438 228" stroke="#38bdf8" stroke-width="5" style="--delay:0.1s"/>` +
      `<polygon class="sn-cel-stroke" pathLength="1" points="230,28 290,148 230,268 170,148" stroke="#fde047" stroke-width="3.2" fill="#f59e0b" fill-opacity="0.22" style="--delay:0.08s"/>` +
      `<path class="sn-cel-stroke" pathLength="1" d="M96 42 L134 104 L106 124 L148 192 M364 42 L326 104 L354 124 L312 192" stroke="#7dd3fc" stroke-width="3" style="--delay:0.16s"/>` +
      `</svg>`;
    const label = fr ? '🌪 FORCES DE LA NATURE · 100% 🌪' : '🌪 FORCES OF NATURE · 100% 🌪';
    el.innerHTML =
      `<span class="sn-cel-wash" style="background:${wash}"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#10b981;--delay:0.1s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#38bdf8;--delay:0.24s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:#f59e0b;--delay:0.38s"></span>` +
      svg +
      `<img class="sn-cel-side" src="${POKE_ART(dark ? 10019 : 641)}" alt="" style="left:calc(50% - 176px);--sx:-48px;--delay:0.18s;--cel-glow:rgb(16 185 129 / 0.88)">` +
      `<img class="sn-cel-art" src="${POKE_ART(dark ? 10020 : 645)}" alt="" style="--cel-glow:rgb(245 158 11 / 0.92)">` +
      `<img class="sn-cel-side" src="${POKE_ART(dark ? 10021 : 642)}" alt="" style="right:calc(50% - 176px);--sx:48px;--delay:0.22s;--cel-glow:rgb(56 189 248 / 0.88)">` +
      `<span class="sn-cel-banner" style="border-color:#f59e0b;color:#fef3c7;background:linear-gradient(135deg,#08271d,#113254)">${label}</span>`;
    appendRisingMotes(el, 22, ['#10b981', '#38bdf8', '#f59e0b', '#fde047'], 'feather');
  } else if (pole === 'mythicals') {
    if (dark) {
      // ── POLE 5 DARK: GENESECT LABO P2 — Rotating Reticle + 4 Elemental Drive Lock-On + Techno Blast Orbital Laser! ──
      const wash = `radial-gradient(circle at 50% 41%, rgb(168 85 247 / 0.5) 0%, rgb(18 8 34 / 0.95) 52%, rgb(5 3 12 / 0.98) 100%)`;
      const beamT = 'linear-gradient(180deg,transparent,#f97316 18%,#e879f9 36%,#ffffff 50%,#22d3ee 66%,#3b82f6 82%,transparent)';
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round">` +
        `<g class="sn-cel-spin" style="--dur:6s"><circle cx="230" cy="148" r="106" stroke="#e879f9" stroke-width="2.8" stroke-dasharray="28 14"/></g>` +
        `<g class="sn-cel-spin-rev" style="--dur:4.5s"><circle cx="230" cy="148" r="72" stroke="#22d3ee" stroke-width="2.4" stroke-dasharray="18 12"/></g>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M84 148 H162 M298 148 H376 M230 22 V82 M230 214 V274" stroke="#f43f5e" stroke-width="2.8" style="--delay:0.06s"/>` +
        `<circle cx="230" cy="42" r="9" fill="#f97316" stroke="#fff" stroke-width="2"/>` +
        `<circle cx="336" cy="148" r="9" fill="#38bdf8" stroke="#fff" stroke-width="2"/>` +
        `<circle cx="230" cy="254" r="9" fill="#facc15" stroke="#fff" stroke-width="2"/>` +
        `<circle cx="124" cy="148" r="9" fill="#3b82f6" stroke="#fff" stroke-width="2"/>` +
        `</svg>`;
      const label = fr ? '◎ TECHNO-BUSTER · GENESECT 100% ◎' : '◎ TECHNO BLAST · GENESECT 100% ◎';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-beam" style="--rot:0deg;--bh:46px;--delay:0.22s;background:${beamT}"></span>` +
        `<span class="sn-cel-flash" style="--delay:0.22s;background:radial-gradient(circle at 50% 41%,rgb(232 121 249 / 0.56),transparent 65%)"></span>` +
        svg +
        `<img class="sn-cel-art" src="${POKE_ART(649)}" alt="" style="--cel-glow:rgb(232 121 249 / 0.95)">` +
        `<span class="sn-cel-banner" style="border-color:#e879f9;color:#fdf4ff;background:linear-gradient(135deg,#0d061c,#3b0d4f)">${label}</span>`;
      appendBurstShards(el, 20, ['#f97316', '#38bdf8', '#facc15', '#3b82f6', '#e879f9'], 'polygon(50% 0%,100% 50%,50% 100%,0% 50%)', 0.22);
    } else {
      // ── POLE 5 LIGHT: VICTINI & MELOETTA — Blazing V-Create Giant Flame V + Floating Relic Song Musical Notes! ──
      const wash = `radial-gradient(circle at 50% 41%, rgb(245 158 11 / 0.52) 0%, rgb(124 45 18 / 0.9) 52%, rgb(36 14 7 / 0.96) 100%)`;
      const svg =
        `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
        `<path class="sn-cel-stroke" pathLength="1" d="M116 42 L230 248 L344 42" stroke="#f97316" stroke-width="20" stroke-opacity="0.4" style="--delay:0.04s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M116 42 L230 248 L344 42" stroke="#fde047" stroke-width="8" style="--delay:0.08s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M24 198 Q134 128 230 178 T436 142" stroke="#34d399" stroke-width="3" style="--delay:0.14s"/>` +
        `<path class="sn-cel-stroke" pathLength="1" d="M24 216 Q134 146 230 196 T436 160" stroke="#fb7185" stroke-width="2.6" style="--delay:0.18s"/>` +
        `</svg>`;
      const label = fr ? '★ V-CRÉATION · VICTINI & MELOETTA 100% ★' : '★ V-CREATE · VICTINI & MELOETTA 100% ★';
      el.innerHTML =
        `<span class="sn-cel-wash" style="background:${wash}"></span>` +
        `<span class="sn-cel-flash" style="--delay:0.1s;background:radial-gradient(circle at 50% 41%,rgb(253 224 71 / 0.52),transparent 62%)"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#fde047;--delay:0.14s"></span>` +
        `<span class="sn-cel-ring" style="--ring-col:#fb7185;--delay:0.3s"></span>` +
        svg +
        `<img class="sn-cel-side" src="${POKE_ART(494)}" alt="" style="left:calc(50% - 146px);--sx:-48px;--delay:0.14s;--cel-glow:rgb(251 191 36 / 0.95)">` +
        `<img class="sn-cel-side" src="${POKE_ART(648)}" alt="" style="right:calc(50% - 146px);--sx:48px;--delay:0.22s;--cel-glow:rgb(52 211 153 / 0.9)">` +
        `<span class="sn-cel-banner" style="border-color:#fde047;color:#fffbeb;background:linear-gradient(135deg,#431407,#9a3412)">${label}</span>`;
      const notes = ['♪', '♫', '★', '♪', '♫'];
      const nCols = ['#fde047', '#34d399', '#fb7185', '#fb923c', '#ffffff'];
      for (let i = 0; i < 16; i++) {
        const n = document.createElement('span');
        n.className = 'sn-cel-note';
        n.textContent = notes[i % notes.length]!;
        const col = nCols[i % nCols.length]!;
        n.style.cssText = `left:${8 + Math.random() * 84}%;color:${col};text-shadow:0 0 12px ${col};--dur:${1.7 + (i % 4) * 0.25}s;--delay:${0.1 + i * 0.06}s;--dx:${Math.round((Math.random() - 0.5) * 110)}px`;
        el.appendChild(n);
      }
    }
  } else {
    // ── POLE 1: TAO (KYUREM BLANC FEU GLACÉ LIGHT <-> KYUREM NOIR ÉCLAIR GELÉ DARK) — Giant Rotating Yin-Yang Seal + Split Elemental Overdrive! ──
    const wash = dark
      ? `linear-gradient(125deg, rgb(6 24 48 / 0.95) 0%, rgb(10 18 46 / 0.94) 50%, rgb(24 18 68 / 0.95) 100%)`
      : `linear-gradient(125deg, rgb(12 52 92 / 0.92) 0%, rgb(20 28 52 / 0.92) 50%, rgb(124 45 18 / 0.92) 100%)`;
    const c1 = dark ? '#22d3ee' : '#38bdf8';
    const c2 = dark ? '#818cf8' : '#f97316';
    const fillDark = dark ? '#030712' : '#0b203a';
    const fillLight = dark ? '#e0f2fe' : '#fff7ed';
    const eyeTop = dark ? '#22d3ee' : '#f97316';
    const eyeBot = dark ? '#030712' : '#0284c7';
    const svg =
      `<svg class="sn-cel-svg" viewBox="0 0 460 310" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
      `<g class="sn-cel-spin" style="--dur:10s">` +
      `<circle cx="230" cy="148" r="106" stroke="${c1}" stroke-width="2.4" stroke-dasharray="14 8" stroke-opacity="0.72"/>` +
      `<circle cx="230" cy="148" r="88" fill="${fillDark}" stroke="${c2}" stroke-width="3.2"/>` +
      `<path d="M230 60 A88 88 0 0 1 230 236 A44 44 0 0 1 230 148 A44 44 0 0 0 230 60 Z" fill="${fillLight}"/>` +
      `<circle cx="230" cy="104" r="13" fill="${eyeTop}"/>` +
      `<circle cx="230" cy="192" r="13" fill="${eyeBot}"/>` +
      `</g>` +
      (dark
        ? `<path class="sn-cel-stroke" pathLength="1" d="M32 64 L118 112 L94 134 L172 184 M428 232 L342 184 L366 162 L288 112" stroke="#67e8f9" stroke-width="4.2" style="--delay:0.08s"/>`
        : `<path class="sn-cel-stroke" pathLength="1" d="M36 226 Q116 144 176 92 M424 72 Q344 154 284 206" stroke="#fb923c" stroke-width="4.4" style="--delay:0.08s"/>`) +
      `</svg>`;
    const label = dark
      ? fr
        ? '☯ KYUREM NOIR · IDÉAL 100% ☯'
        : '☯ BLACK KYUREM · IDEAL 100% ☯'
      : fr
        ? '☯ KYUREM BLANC · VÉRITÉ 100% ☯'
        : '☯ WHITE KYUREM · TRUTH 100% ☯';
    el.innerHTML =
      `<span class="sn-cel-wash" style="background:${wash}"></span>` +
      `<span class="sn-cel-flash" style="background:radial-gradient(circle at 50% 41%,${dark ? 'rgb(34 211 238 / 0.5)' : 'rgb(251 146 60 / 0.5)'},transparent 64%)"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:${c1};--delay:0.12s"></span>` +
      `<span class="sn-cel-ring" style="--ring-col:${c2};--delay:0.28s"></span>` +
      svg +
      `<img class="sn-cel-art" src="${POKE_ART(dark ? 10022 : 10023)}" alt="" style="--cel-glow:${dark ? 'rgb(34 211 238 / 0.95)' : 'rgb(249 115 22 / 0.95)'}">` +
      `<span class="sn-cel-banner" style="border-color:${c1};color:#f0f9ff;background:linear-gradient(135deg,${dark ? '#030816,#13204a' : '#0b223d,#5c2208'})">${label}</span>`;
    appendBurstShards(el, 22, [c1, c2, '#ffffff', '#e0f2fe'], 'polygon(50% 0%,100% 50%,50% 100%,0% 50%)');
  }

  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3600);
}

/** Team GO Rocket theme: PokéStop Takeover stamp slam + radar shockwaves + Shadow wisps. */
function rocketCelebrate() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const el = document.createElement('div');
  el.className = 'rkt-cel';
  el.setAttribute('aria-hidden', 'true');
  const label = isFrench() ? 'R · PRISE DE CONTRÔLE · 100%' : 'R · TAKEOVER COMPLETE · 100%';
  el.innerHTML =
    `<span class="rkt-cel-wash"></span>` +
    `<span class="rkt-cel-ring" style="--delay:0.2s"></span>` +
    `<span class="rkt-cel-ring" style="border-color:#a855f7;border-width:2px;--delay:0.38s"></span>` +
    `<img class="rkt-cel-stamp" src="/icons/team-rocket.png" alt="">` +
    `<span class="rkt-cel-banner">${label}</span>`;

  const shardCols = ['#ef4444', '#a855f7', '#dc2626', '#1a1322', '#fca5a5'];
  for (let i = 0; i < 16; i++) {
    const sh = document.createElement('span');
    const ang = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.25;
    const dist = Math.min(W, H) * (0.26 + Math.random() * 0.28);
    sh.className = 'rkt-cel-shard';
    sh.style.cssText = `width:${7 + (i % 3) * 3}px;height:${4 + (i % 2) * 3}px;background:${shardCols[i % shardCols.length]};--dx:${Math.cos(ang) * dist}px;--dy:${Math.sin(ang) * dist}px;--rot:${Math.round((Math.random() - 0.5) * 320)}deg;--dur:${1.05 + (i % 4) * 0.18}s;--delay:${0.2 + (i % 3) * 0.04}s`;
    el.appendChild(sh);
  }
  for (let i = 0; i < 10; i++) {
    const w = document.createElement('span');
    w.className = 'rkt-cel-orb';
    w.style.cssText = `left:${8 + Math.random() * 84}%;width:${12 + (i % 3) * 4}px;height:${20 + (i % 3) * 6}px;background:radial-gradient(ellipse at 50% 60%,${i % 3 === 0 ? '#ef4444' : '#a855f7'} 0%,transparent 72%);--dur:${1.6 + (i % 4) * 0.28}s;--delay:${0.16 + i * 0.08}s;--dx:${Math.round((Math.random() - 0.5) * 70)}px`;
    el.appendChild(w);
  }
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3200);
}

/** Game Boy theme: 8-bit pixel Poké Ball capture wobble + click stars + R/B/Y dialogue box. */
function gameboyCelebrate() {
  const dark = isDarkMode();
  const pDark = dark ? '#9be870' : '#0f380f';
  const pMid = dark ? '#4ca83e' : '#306230';
  const pBg = dark ? '#06180b' : '#9bbc0f';
  const bits = dark ? ['#9be870', '#4ca83e', '#2f7039', '#b5f58e'] : ['#0f380f', '#306230', '#8bac0f', '#c4dc46'];
  const el = document.createElement('div');
  el.className = 'gb-cel';
  el.setAttribute('aria-hidden', 'true');
  const ballSvg =
    `<svg class="gb-cel-ball" viewBox="0 0 16 16" shape-rendering="crispEdges">` +
    `<path fill="${pDark}" d="M5 1h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1V5h1V3h1V2h2z"/>` +
    `<path fill="${pMid}" d="M5 2h6v1h2v2h1v2h-4V6H6v1H2V5h1V3h2z"/>` +
    `<rect x="4" y="3" width="2" height="1" fill="${pBg}"/>` +
    `<path fill="${pBg}" d="M2 9h4v1h4V9h4v2h-1v2h-2v1H5v-1H3v-2H2z"/>` +
    `<rect x="7" y="7" width="2" height="2" fill="${pBg}"/>` +
    `</svg>`;
  const stars = [
    { dx: -42, dy: -36, delay: '1.85s' },
    { dx: 0, dy: -52, delay: '1.92s' },
    { dx: 42, dy: -36, delay: '1.99s' },
  ]
    .map((s) => `<span class="gb-cel-star" style="color:${pDark};--dx:${s.dx}px;--dy:${s.dy}px;--delay:${s.delay}">★</span>`)
    .join('');
  const label = isFrench() ? 'GOTCHA !  100% COMPLÉTÉ ! ▼' : 'GOTCHA!  100% COMPLETE! ▼';
  el.innerHTML =
    `<span class="gb-cel-flash" style="background:${pDark}"></span>` +
    ballSvg +
    stars +
    `<span class="gb-cel-box">${label}</span>`;

  for (let i = 0; i < 20; i++) {
    const b = document.createElement('span');
    const sz = i % 3 === 0 ? 10 : 7;
    b.className = 'gb-cel-bit';
    b.style.cssText = `left:${(i * 19 + 4) % 94}%;width:${sz}px;height:${sz}px;background:${bits[i % bits.length]};--dur:${1.6 + (i % 4) * 0.3}s;--delay:${(i % 8) * 0.09}s;--dx:${Math.round((Math.random() - 0.5) * 44)}px`;
    el.appendChild(b);
  }
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 3300);
}

/** A burst of confetti over the page, gone in about two seconds. */
export function celebrate() {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (isHungry()) {
    caterpieHatch();
    return;
  }
  if (isPrint()) {
    johtoCelebrate();
    return;
  }
  if (isGlitch()) {
    missingnoCelebrate();
    return;
  }
  if (isCosmic()) {
    deoxysCelebrate();
    return;
  }
  if (isSinnoh()) {
    sinnohCelebrate();
    return;
  }
  if (isUnova()) {
    unovaCelebrate();
    return;
  }
  if (isRocket()) {
    rocketCelebrate();
    return;
  }
  if (isGameboy()) {
    gameboyCelebrate();
    return;
  }
  const canvas = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '60' });
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  const colors = ['#2a9d5c', '#40c2d6', '#3f8fe0', '#e0a91b', '#ef6f6c', '#ffffff'];
  const W = window.innerWidth;
  const H = window.innerHeight;
  const bits = Array.from({ length: 110 }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3,
    y: H * 0.35,
    vx: (Math.random() - 0.5) * 12,
    vy: -6 - Math.random() * 9,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    w: 6 + Math.random() * 6,
    h: 4 + Math.random() * 4,
    c: colors[Math.floor(Math.random() * colors.length)]!,
  }));
  const start = performance.now();
  const frame = (now: number) => {
    const life = (now - start) / 2200;
    g.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += 0.35;
      b.vx *= 0.99;
      b.x += b.vx;
      b.y += b.vy;
      b.r += b.vr;
      g.save();
      g.globalAlpha = Math.max(0, 1 - life);
      g.translate(b.x, b.y);
      g.rotate(b.r);
      g.fillStyle = b.c;
      g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
    if (life < 1) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
