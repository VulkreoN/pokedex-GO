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

/** A wooden "tok" (hyōshigi clapper), tuned softly to the active Johto guardian's pentatonic pitch. */
function tok(a: AudioContext, at: number) {
  const [hi, lo] = JOHTO_TOK_PITCH[activeJohto()] ?? JOHTO_TOK_PITCH.hooh!;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(hi, at);
  osc.frequency.exponentialRampToValueAtTime(lo, at + 0.052);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.22, at + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.085);
  osc.connect(gain).connect(a.destination);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {}
  };
  osc.start(at);
  osc.stop(at + 0.105);
}

/** Soft Japanese shrine bell (suzu) chime for Johto bell selection and Burned Tower shadow reveals. */
export function playSuzu(guardian?: string) {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (!read('sounds')) return;
  const a = getOrCreateCtx();
  if (!a) return;
  const ring = (ctx: AudioContext) => {
    lastAudioTime = ctx.currentTime;
    lastPlayWall = Date.now();
    const gKey = guardian || activeJohto();
    const base = (JOHTO_TOK_PITCH[gKey]?.[0] ?? 880) * 1.5;
    const at = ctx.currentTime + 0.006;
    [
      { freq: base, vol: 0.09, dur: 0.42 },
      { freq: base * 1.503, vol: 0.045, dur: 0.32 },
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
  };
  if (a.state !== 'running') {
    void a.resume().then(() => { if (a.state === 'running') ring(a); }).catch(() => {});
    return;
  }
  ring(a);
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
