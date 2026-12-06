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

function resetAudio() {
  if (audio) {
    try {
      if (audio.state !== 'closed') void audio.close().catch(() => {});
    } catch {}
  }
  audio = null;
  lastAudioTime = -1;
  lastPlayWall = 0;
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

/** Caterpie theme: a few crumbs fly off where the player just ticked something. */
function crumbs() {
  if (!lastTap || Date.now() - lastTap.at > 1500 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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

export function feedback(kind: FeedbackKind) {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if ((kind === 'tick' || kind === 'milestone' || kind === 'success') && isHungry()) crumbs();
  if (read('haptics')) navigator.vibrate?.(VIBRATIONS[kind]);
  if (!read('sounds')) return;
  let a = getOrCreateCtx();
  if (!a) return;
  // Detect a frozen iOS WebKit AudioContext (reports 'running' after app switch, yet currentTime stopped advancing).
  const now = Date.now();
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

/** A wooden "tok", like the clappers of a print workshop (Ho-Oh theme). */
function tok(a: AudioContext, at: number) {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(880, at);
  osc.frequency.exponentialRampToValueAtTime(600, at + 0.05);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.22, at + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.08);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + 0.1);
}

/** A crunch on its own (the Caterpie unlock eats the screen with these), when sounds are on. */
export function playCrunch(volume = 0.25) {
  if (!read('sounds')) return;
  const a = getOrCreateCtx();
  if (!a || a.state !== 'running') return;
  crunch(a, a.currentTime + 0.005, volume);
}

function play(a: AudioContext, kind: FeedbackKind) {
  lastAudioTime = a.currentTime;
  lastPlayWall = Date.now();
  const t = a.currentTime + 0.005;
  // Caterpie theme: every tick is a bite.
  if (isHungry() && (kind === 'tick' || kind === 'milestone')) crunch(a, t);
  if (kind === 'tick') {
    if (isPrint()) tok(a, t);
    else if (!isHungry()) note(a, t, 880, 1320, 0.09, 0.16);
  } else if (kind === 'untick') note(a, t, 520, 360, 0.09, 0.13);
  else if (kind === 'drop') note(a, t, 220, 140, 0.12, 0.18);
  // Two rising notes: a step taken.
  else if (kind === 'milestone') [659.25, 987.77].forEach((f, i) => note(a, t + (isHungry() ? 0.16 : 0) + i * 0.09, f, f * 1.01, 0.16, 0.15));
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

/** Ho-Oh theme: Ho-Oh crosses the sky, a rainbow drawn behind it, and rainbow feathers drift down. */
function hoohRainbow() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const el = document.createElement('div');
  el.className = 'hooh-fly';
  el.setAttribute('aria-hidden', 'true');
  const [x0, y0, cx, cy, x1, y1] = [-0.1 * W, 0.42 * H, 0.5 * W, 0.02 * H, 1.1 * W, 0.36 * H];
  const COLORS = ['#e8473a', '#f19a3a', '#f5d34a', '#7cc46a', '#4fa3d9', '#5b6bc9', '#9a62c9'];
  const band = Math.max(5, Math.min(W, H) / 70);
  const arcs = COLORS.map((c, i) => {
    const o = (i - 3) * band;
    return `<path class="arc" pathLength="1" d="M${x0} ${y0 + o} Q${cx} ${cy + o} ${x1} ${y1 + o}" stroke="${c}" stroke-width="${band + 0.6}"/>`;
  }).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${arcs}</svg><img class="hooh-bird" src="/icons/team-hooh.png" alt="">`;
  const lift = band * 6;
  el.querySelector('img')?.style.setProperty('offset-path', `path('M${x0} ${y0 - lift} Q${cx} ${cy - lift} ${x1} ${y1 - lift}')`);
  [...COLORS, '#e0b94a'].forEach((c, i) => {
    const f = document.createElement('span');
    f.className = 'hooh-feather';
    f.style.left = `${8 + Math.random() * 84}%`;
    f.style.top = `${6 + Math.random() * 22}%`;
    f.style.animationDelay = `${1 + i * 0.18}s`;
    f.style.setProperty('--dx', `${(Math.random() - 0.5) * 90}px`);
    f.innerHTML = `<svg viewBox="0 0 18 34" width="18" height="34"><path d="M9 2C16 8 16 22 9 30C2 22 2 8 9 2Z" fill="${c}"/><path d="M9 33V5M9 12l4-3M9 17l4-3M9 22l4-3M9 12L5 9M9 17L5 14M9 22L5 19" stroke="rgb(60 30 10 / 0.45)" stroke-width="0.8" fill="none"/></svg>`;
    el.appendChild(f);
  });
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 5400);
}

/** A burst of confetti over the page, gone in about two seconds. */
export function celebrate() {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (isHungry()) {
    caterpieHatch();
    return;
  }
  if (isPrint()) {
    hoohRainbow();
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
