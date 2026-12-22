/**
 * Direct, gesture-safe HTMLAudioElement engine for full-length OST MP3 playback
 * (Sinnoh DPPt & Unova B&W/B2W2 quests and Jukeboxes).
 *
 * Design principles (matching `cry.ts`, proven across Opera, Chrome, Arc, Safari & Firefox):
 * - Always creates a clean `new Audio(src)` per track — zero `data:audio/wav` muted priming hacks
 *   and zero redundant `el.load()` calls that trigger `AbortError` races on Chromium/Opera.
 * - Callers launch the opening OST synchronously inside the user's `onClick` handler (before lazy
 *   quest sheets even mount), and the sheet adopts the active track seamlessly via `keepIfSame`.
 * - If a browser still rejects `play()` with `AbortError` or `NotAllowedError`, the engine retries
 *   automatically (short micro-retry for `AbortError`, and real user-activation listeners
 *   `click` / `touchend` / `keydown` — never `pointerdown` — for `NotAllowedError`).
 */

let activeEl: HTMLAudioElement | null = null;
let seq = 0;
let activeOwner: string | null = null;
let activeSrc: string | null = null;
let clearRetryListeners: (() => void) | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

export function ostSoundsAllowed(): boolean {
  try {
    return localStorage.getItem('fx-sounds') !== '0';
  } catch {
    return true;
  }
}

function detachRetry() {
  clearRetryListeners?.();
  clearRetryListeners = null;
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function silenceEl(el: HTMLAudioElement | null) {
  if (!el) return;
  el.onended = null;
  el.onerror = null;
  el.onplaying = null;
  try {
    el.pause();
  } catch {}
}

export interface OstPlayOptions {
  owner: string;
  src: string;
  loop: boolean;
  volume: number;
  playbackRate?: number;
  /** Ignore global `fx-sounds === '0'` when the player explicitly clicks Play / Unmute. */
  force?: boolean;
  onPlay?: () => void;
  onBlocked?: () => void;
  onEnded?: () => void;
  onError?: () => void;
}

export interface OstHandle {
  token: number;
  stop: () => void;
  setVolume: (vol: number) => void;
  setPlaybackRate: (rate: number) => void;
  resumeIfPaused: () => void;
  isEnded: () => boolean;
}

/** Starts (or arms with gesture-retry) a full-length OST track on a clean `HTMLAudioElement`. */
export function startOstTrack(opts: OstPlayOptions): OstHandle | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;

  detachRetry();
  silenceEl(activeEl);

  const token = ++seq;
  const el = new Audio(opts.src);
  el.preload = 'auto';
  el.setAttribute('playsinline', '');
  el.muted = false;
  el.loop = opts.loop;
  el.volume = Math.max(0, Math.min(1, opts.volume));
  if (opts.playbackRate !== undefined) {
    try {
      el.playbackRate = Math.max(0.5, Math.min(2, opts.playbackRate));
    } catch {}
  }

  activeEl = el;
  activeOwner = opts.owner;
  activeSrc = opts.src;

  let playInFlight = false;
  let abortRetries = 0;

  el.onended = () => {
    if (token !== seq) return;
    if (!el.loop) {
      activeEl = null;
      activeOwner = null;
      activeSrc = null;
      detachRetry();
      opts.onEnded?.();
    }
  };

  el.onerror = () => {
    if (token !== seq) return;
    activeEl = null;
    activeOwner = null;
    activeSrc = null;
    detachRetry();
    opts.onError?.();
  };

  const armGestureRetry = () => {
    if (token !== seq || clearRetryListeners) return;
    opts.onBlocked?.();
    const retry = () => {
      if (token !== seq) {
        detachRetry();
        return;
      }
      if (!opts.force && !ostSoundsAllowed()) {
        detachRetry();
        return;
      }
      // Keep listeners attached until play() actually resolves (detached inside attemptPlay on success).
      attemptPlay();
    };
    // Use real media-unlocking gestures (NOT pointerdown, which Safari/iOS & strict Chromium ignore).
    const evs: (keyof WindowEventMap)[] = ['click', 'touchend', 'keydown'];
    evs.forEach((ev) => window.addEventListener(ev, retry, { capture: true, passive: true }));
    clearRetryListeners = () => {
      evs.forEach((ev) => window.removeEventListener(ev, retry, { capture: true }));
    };
  };

  const handleFailure = (err: unknown) => {
    if (token !== seq) return;
    const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
    if (name === 'NotAllowedError') {
      armGestureRetry();
      return;
    }
    if (name === 'AbortError') {
      if (abortRetries < 1 && el.paused) {
        abortRetries += 1;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (token === seq && el.paused) attemptPlay();
        }, 80);
      } else {
        armGestureRetry();
      }
      return;
    }
    activeEl = null;
    activeOwner = null;
    activeSrc = null;
    detachRetry();
    opts.onError?.();
  };

  const attemptPlay = () => {
    if (token !== seq || playInFlight) return;
    playInFlight = true;
    let p: Promise<void> | undefined;
    try {
      p = el.play();
    } catch (err) {
      playInFlight = false;
      handleFailure(err);
      return;
    }

    if (p && typeof p.then === 'function') {
      p.then(() => {
        playInFlight = false;
        if (token !== seq) {
          silenceEl(el);
          return;
        }
        detachRetry();
        opts.onPlay?.();
      }).catch((err: unknown) => {
        playInFlight = false;
        handleFailure(err);
      });
    } else {
      playInFlight = false;
      detachRetry();
      opts.onPlay?.();
    }
  };

  attemptPlay();

  return {
    token,
    stop: () => stopOstTrack(opts.owner, token),
    setVolume: (v: number) => {
      if (token === seq && activeEl === el) el.volume = Math.max(0, Math.min(1, v));
    },
    setPlaybackRate: (r: number) => {
      if (token === seq && activeEl === el && !el.ended) {
        try {
          el.playbackRate = Math.max(0.5, Math.min(2, r));
        } catch {}
      }
    },
    resumeIfPaused: () => {
      if (token === seq && activeEl === el && el.paused && !el.ended && !playInFlight) {
        attemptPlay();
      }
    },
    isEnded: () => token !== seq || activeEl !== el || el.ended || activeSrc !== opts.src,
  };
}

/** Stops the active OST element if it belongs to `owner` (and optionally matches `token`). */
export function stopOstTrack(owner?: string, token?: number) {
  if (token !== undefined && token !== seq) return;
  if (owner !== undefined && activeOwner !== owner) return;
  seq += 1;
  activeOwner = null;
  activeSrc = null;
  detachRetry();
  silenceEl(activeEl);
  activeEl = null;
}

/** Test-only reset for unit tests. */
export function _resetOstPlayerForTest() {
  stopOstTrack();
  seq = 0;
}
