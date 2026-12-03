/**
 * Iconic audio clips for Easter egg cutscenes (Poké Flute for Snorlax, anime lullaby for Jigglypuff).
 * Honors the user's `fx-sounds` setting and stops any active Pokémon cry so tracks never overlap.
 */
import { stopPokemonCry } from './cry.js';
import { detectLang } from './i18n.js';

const EGG_SOUNDS: Record<string, { src: string | (() => string); volume: number }> = {
  snorlax: { src: '/sounds/pokeflute.mp3', volume: 0.65 },
  jigglypuff: {
    src: () => (detectLang() === 'en' ? '/sounds/jigglypuff.mp3' : '/sounds/jigglypuff-fr.mp3'),
    volume: 0.72,
  },
};

let activeEggAudio: HTMLAudioElement | null = null;

function soundsEnabled(): boolean {
  try {
    return localStorage.getItem('fx-sounds') !== '0';
  } catch {
    return true;
  }
}

/** Stops any currently playing Easter egg audio clip. */
export function stopEggSound() {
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
  const entry = EGG_SOUNDS[effect];
  if (!entry) return;
  stopEggSound();
  stopPokemonCry();
  if (!soundsEnabled() || typeof Audio === 'undefined') return;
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
