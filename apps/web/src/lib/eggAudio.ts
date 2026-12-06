/**
 * Iconic audio clips for Easter egg cutscenes (Poké Flute for Snorlax, anime lullaby for Jigglypuff).
 * Honors the user's `fx-sounds` setting and stops any active Pokémon cry so tracks never overlap.
 */
import { stopPokemonCry } from './cry.js';
import { detectLang } from './i18n.js';

const EGG_SOUNDS: Record<string, { src: string | (() => string); volume: number }> = {
  snorlax: { src: '/sounds/pokeflute.mp3', volume: 0.65 },
  caterpie: { src: 'https://play.pokemonshowdown.com/audio/cries/caterpie.mp3', volume: 0.6 },
  jigglypuff: {
    src: () => (detectLang() === 'en' ? '/sounds/jigglypuff.mp3' : '/sounds/jigglypuff-fr.mp3'),
    volume: 0.72,
  },
};

let activeEggAudio: HTMLAudioElement | null = null;
let synthCtx: AudioContext | null = null;
let activeSynthStop: (() => void) | null = null;

function soundsEnabled(): boolean {
  try {
    return localStorage.getItem('fx-sounds') !== '0';
  } catch {
    return true;
  }
}

/** Synthesized FNAF-2-inspired cosmic animatronic shriek + sub-bass slam for Deoxys's jumpscare! */
function playDeoxysJumpscare() {
  if (typeof window === 'undefined') return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    synthCtx ??= new Ctor();
    if (synthCtx.state === 'suspended') void synthCtx.resume();
    const ctx = synthCtx;
    const now = ctx.currentTime + 0.14; // Brief hallway beat right before the lunge hits!
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.24, now + 0.03);
    master.gain.setValueAtTime(0.22, now + 0.72);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 1.18);
    master.connect(ctx.destination);

    const nodes: AudioScheduledSourceNode[] = [];

    // 1. Sub-bass impact slam
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.45);
    sub.connect(master);
    sub.start(now);
    sub.stop(now + 0.52);
    nodes.push(sub);

    // 2. Twin detuned metallic shriek oscillators with rapid 28 Hz FM screech wobble
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.setValueAtTime(29, now);
    lfoGain.gain.setValueAtTime(140, now);
    lfo.connect(lfoGain);
    lfo.start(now);
    lfo.stop(now + 1.18);
    nodes.push(lfo);

    for (const [f0, f1, f2] of [
      [1180, 620, 1460],
      [1310, 790, 1610],
    ] as const) {
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + 0.28);
      osc.frequency.exponentialRampToValueAtTime(f2, now + 0.65);
      osc.frequency.exponentialRampToValueAtTime(520, now + 1.15);
      lfoGain.connect(osc.frequency);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1600, now);
      filt.Q.setValueAtTime(2.2, now);
      osc.connect(filt);
      filt.connect(master);
      osc.start(now);
      osc.stop(now + 1.18);
      nodes.push(osc);
    }

    // 3. Static burst noise for authentic FNAF 2 screech grit
    const len = Math.floor(ctx.sampleRate * 1.15);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * 0.65;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const nFilt = ctx.createBiquadFilter();
    nFilt.type = 'bandpass';
    nFilt.frequency.setValueAtTime(2100, now);
    nFilt.Q.setValueAtTime(1.4, now);
    noise.connect(nFilt);
    nFilt.connect(master);
    noise.start(now);
    noise.stop(now + 1.16);
    nodes.push(noise);

    activeSynthStop = () => {
      try {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        for (const n of nodes) {
          try { n.stop(); } catch {}
        }
      } catch {}
    };
  } catch {}
}

/** Stops any currently playing Easter egg audio clip. */
export function stopEggSound() {
  if (activeSynthStop) {
    activeSynthStop();
    activeSynthStop = null;
  }
  if (!activeEggAudio) return;
  const a = activeEggAudio;
  activeEggAudio = null;
  try {
    a.pause();
    a.currentTime = 0;
  } catch {}
}

/**
 * Plays the iconic sound for an Easter egg effect, if one exists.
 * Must be invoked synchronously inside the triggering gesture so mobile Safari allows playback.
 */
export function playEggSound(effect: string) {
  stopEggSound();
  stopPokemonCry();
  if (!soundsEnabled()) return;
  if (effect === 'deoxys') {
    playDeoxysJumpscare();
    return;
  }
  const entry = EGG_SOUNDS[effect];
  if (!entry || typeof Audio === 'undefined') return;
  const src = typeof entry.src === 'function' ? entry.src() : entry.src;
  const audio = new Audio(src);
  audio.preload = 'auto';
  audio.volume = entry.volume;
  activeEggAudio = audio;
  const clear = () => {
    if (activeEggAudio === audio) activeEggAudio = null;
  };
  audio.onended = clear;
  audio.onerror = clear;
  void audio.play().catch(clear);
}
