/**
 * Shared gesture-resilient HTMLAudioElement engine for full-length OST MP3 playback
 * (Sinnoh DPPt & Unova B&W/B2W2 quests and Jukeboxes).
 *
 * Why a single shared element + gesture priming + NotAllowedError retry:
 * - Quest sheets are lazy-loaded (`React.lazy`) and sometimes chained via `setTimeout`, so their
 *   `useEffect` runs AFTER the browser's synchronous user-activation gesture expires.
 * - On Safari/iOS and strict Chrome sessions, user-gesture unlock belongs to a specific
 *   `HTMLAudioElement` instance: priming this singleton synchronously inside the `open*()` click
 *   unlocks it for the subsequent async `useEffect` playback.
 * - If `play()` is still blocked with `NotAllowedError`, the track stays armed and automatically
 *   starts on the player's very next tap, click, or keypress instead of silently dying.
 */

const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let sharedEl: HTMLAudioElement | null = null;
let primed = false;
let seq = 0;
let activeOwner: string | null = null;
let activeSrc: string | null = null;
let clearRetryListeners: (() => void) | null = null;

export function ostSoundsAllowed(): boolean {
  try {
    return localStorage.getItem('fx-sounds') !== '0';
  } catch {
    return true;
  }
}

function getSharedEl(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedEl) {
    sharedEl = new Audio();
    sharedEl.preload = 'auto';
    // Prevent fullscreen takeover on iOS Safari.
    sharedEl.setAttribute('playsinline', '');
  }
  return sharedEl;
}

function detachRetry() {
  clearRetryListeners?.();
  clearRetryListeners = null;
}

/**
 * Call synchronously inside a click/tap handler right before opening a lazy-loaded quest sheet
 * so Safari / iOS / Chrome unlock the shared `HTMLAudioElement` for the async `useEffect` play call.
 */
export function primeOstAudio() {
  if (primed || activeOwner !== null || !ostSoundsAllowed()) return;
  const el = getSharedEl();
  if (!el) return;
  const mySeq = seq;
  try {
    el.muted = true;
    el.loop = false;
    el.src = SILENT_WAV;
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        primed = true;
        if (seq === mySeq && activeOwner === null) {
          try {
            el.pause();
            el.muted = false;
          } catch {}
        }
      }).catch(() => {
        if (seq === mySeq && activeOwner === null) {
          el.muted = false;
        }
      });
    } else {
      primed = true;
      el.pause();
      el.muted = false;
    }
  } catch {
    el.muted = false;
  }
}

export interface OstPlayOptions {
  owner: string;
  src: string;
  loop: boolean;
  volume: number;
  playbackRate?: number;
  onPlay?: () => void;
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

/** Starts (or arms with gesture-retry) a full-length OST track on the shared element. */
export function startOstTrack(opts: OstPlayOptions): OstHandle | null {
  const el = getSharedEl();
  if (!el) return null;

  detachRetry();
  const token = ++seq;
  activeOwner = opts.owner;
  activeSrc = opts.src;

  el.onended = null;
  el.onerror = null;
  el.muted = false;
  el.loop = opts.loop;
  el.volume = Math.max(0, Math.min(1, opts.volume));
  if (opts.playbackRate !== undefined) {
    try {
      el.playbackRate = Math.max(0.5, Math.min(2, opts.playbackRate));
    } catch {}
  } else {
    try {
      el.playbackRate = 1;
    } catch {}
  }

  el.onended = () => {
    if (token !== seq) return;
    if (!el.loop) {
      activeOwner = null;
      activeSrc = null;
      detachRetry();
      opts.onEnded?.();
    }
  };

  el.onerror = () => {
    if (token !== seq) return;
    activeOwner = null;
    activeSrc = null;
    detachRetry();
    opts.onError?.();
  };

  el.src = opts.src;
  try {
    el.load();
  } catch {}

  const armGestureRetry = () => {
    if (token !== seq || clearRetryListeners) return;
    const retry = () => {
      detachRetry();
      if (token !== seq || !ostSoundsAllowed()) return;
      attemptPlay();
    };
    const evs: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'click', 'touchend'];
    evs.forEach((ev) => window.addEventListener(ev, retry, { capture: true, passive: true }));
    clearRetryListeners = () => {
      evs.forEach((ev) => window.removeEventListener(ev, retry, { capture: true }));
    };
  };

  const attemptPlay = () => {
    if (token !== seq) return;
    let p: Promise<void> | undefined;
    try {
      p = el.play();
    } catch (err) {
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name === 'NotAllowedError') {
        armGestureRetry();
      } else {
        activeOwner = null;
        activeSrc = null;
        opts.onError?.();
      }
      return;
    }

    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (token !== seq) return;
        primed = true;
        detachRetry();
        opts.onPlay?.();
      }).catch((err: unknown) => {
        if (token !== seq) return;
        const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
        if (name === 'NotAllowedError') {
          armGestureRetry();
          return;
        }
        if (name === 'AbortError') return;
        activeOwner = null;
        activeSrc = null;
        detachRetry();
        opts.onError?.();
      });
    } else {
      primed = true;
      detachRetry();
      opts.onPlay?.();
    }
  };

  attemptPlay();

  return {
    token,
    stop: () => stopOstTrack(opts.owner, token),
    setVolume: (v: number) => {
      if (token === seq && sharedEl) sharedEl.volume = Math.max(0, Math.min(1, v));
    },
    setPlaybackRate: (r: number) => {
      if (token === seq && sharedEl && !sharedEl.ended) {
        try {
          sharedEl.playbackRate = Math.max(0.5, Math.min(2, r));
        } catch {}
      }
    },
    resumeIfPaused: () => {
      if (token === seq && sharedEl && sharedEl.paused && !sharedEl.ended) {
        attemptPlay();
      }
    },
    isEnded: () => token !== seq || !sharedEl || sharedEl.ended || activeSrc !== opts.src,
  };
}

/** Stops the shared OST element if it belongs to `owner` (and optionally matches `token`). */
export function stopOstTrack(owner?: string, token?: number) {
  if (token !== undefined && token !== seq) return;
  if (owner !== undefined && activeOwner !== owner) return;
  seq += 1;
  activeOwner = null;
  activeSrc = null;
  detachRetry();
  if (!sharedEl) return;
  sharedEl.onended = null;
  sharedEl.onerror = null;
  try {
    sharedEl.pause();
  } catch {}
}

/** Test-only reset for unit tests. */
export function _resetOstPlayerForTest() {
  stopOstTrack();
  sharedEl = null;
  primed = false;
  seq = 0;
}
