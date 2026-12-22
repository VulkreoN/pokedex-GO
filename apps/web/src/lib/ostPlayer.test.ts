import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetOstPlayerForTest, ostSoundsAllowed, startOstTrack, stopOstTrack } from './ostPlayer.js';
import { playSinnohTrack, stopSinnohMusic } from './cynthiaAudio.js';

class FakeAudio {
  static instances: FakeAudio[] = [];
  src = '';
  preload = '';
  loop = false;
  muted = false;
  volume = 1;
  playbackRate = 1;
  paused = true;
  ended = false;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onplaying: (() => void) | null = null;
  playCalls = 0;
  pauseCalls = 0;
  loadCalls = 0;
  attrs: Record<string, string> = {};
  nextPlayImpl: (() => Promise<void>) | null = null;

  constructor(src?: string) {
    if (src) this.src = src;
    FakeAudio.instances.push(this);
  }

  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }

  load() {
    this.loadCalls += 1;
  }

  play(): Promise<void> {
    this.playCalls += 1;
    if (this.nextPlayImpl) {
      const fn = this.nextPlayImpl;
      this.nextPlayImpl = null;
      return fn();
    }
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.pauseCalls += 1;
    this.paused = true;
  }
}

describe('ostPlayer direct gesture-safe audio engine', () => {
  const storage = new Map<string, string>();
  const winListeners = new Map<string, Set<EventListener>>();
  const origWindow = globalThis.window;
  const origAudio = globalThis.Audio;
  const origLocal = globalThis.localStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    winListeners.clear();
    FakeAudio.instances = [];
    _resetOstPlayerForTest();
    stopSinnohMusic();

    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('window', {
      addEventListener: (ev: string, fn: EventListener) => {
        const set = winListeners.get(ev) ?? new Set<EventListener>();
        set.add(fn);
        winListeners.set(ev, set);
      },
      removeEventListener: (ev: string, fn: EventListener) => {
        winListeners.get(ev)?.delete(fn);
      },
      dispatchEvent: () => true,
    });
  });

  afterEach(() => {
    stopSinnohMusic();
    _resetOstPlayerForTest();
    vi.useRealTimers();
    vi.stubGlobal('window', origWindow);
    vi.stubGlobal('Audio', origAudio);
    vi.stubGlobal('localStorage', origLocal);
  });

  const fireWindow = (ev: string) => {
    for (const fn of [...(winListeners.get(ev) ?? [])]) fn({} as Event);
  };

  it('starts a clean new Audio(src) directly without calling el.load() or muted WAV hacks', async () => {
    const onPlay = vi.fn();
    startOstTrack({ owner: 'unova', src: '/sounds/unova/ferris-wheel.mp3', loop: true, volume: 0.7, onPlay });
    await Promise.resolve();

    expect(FakeAudio.instances).toHaveLength(1);
    const el = FakeAudio.instances[0]!;
    expect(el.src).toBe('/sounds/unova/ferris-wheel.mp3');
    expect(el.muted).toBe(false);
    expect(el.loadCalls).toBe(0);
    expect(el.playCalls).toBe(1);
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it('adopts an already-started synchronous track via keepIfSame without restarting, and scopes stop()', async () => {
    // 1. Launcher starts track synchronously on click
    const stopLauncher = playSinnohTrack('underground', { keepIfSame: true });
    await Promise.resolve();
    expect(FakeAudio.instances).toHaveLength(1);
    const firstEl = FakeAudio.instances[0]!;
    expect(firstEl.src).toBe('/sounds/sinnoh/underground.mp3');

    // 2. Lazy sheet mounts and adopts the active track seamlessly
    const stopSheet = playSinnohTrack('underground', { keepIfSame: true });
    await Promise.resolve();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(firstEl.playCalls).toBe(1);

    // 3. Chaining to the next act starts a fresh track; old sheet unmount stop() must NOT kill the new track!
    const stopNext = playSinnohTrack('spear-pillar', { keepIfSame: true });
    await Promise.resolve();
    expect(FakeAudio.instances).toHaveLength(2);
    const secondEl = FakeAudio.instances[1]!;
    expect(firstEl.paused).toBe(true);
    expect(secondEl.paused).toBe(false);

    stopLauncher();
    stopSheet();
    expect(secondEl.paused).toBe(false);

    stopNext();
    expect(secondEl.paused).toBe(true);
  });

  it('retries on click/touchend/keydown (never pointerdown) when autoplay rejects with NotAllowedError', async () => {
    const onPlay = vi.fn();
    const onBlocked = vi.fn();
    const onError = vi.fn();

    let first = true;
    const OrigCtor = FakeAudio;
    class BlockedOnceAudio extends OrigCtor {
      override play(): Promise<void> {
        if (first) {
          first = false;
          this.playCalls += 1;
          return Promise.reject(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }));
        }
        return super.play();
      }
    }
    vi.stubGlobal('Audio', BlockedOnceAudio);

    startOstTrack({ owner: 'sinnoh', src: '/sounds/sinnoh/underground.mp3', loop: true, volume: 0.6, onPlay, onBlocked, onError });
    await Promise.resolve();
    await Promise.resolve();

    expect(onPlay).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(winListeners.get('pointerdown')?.size ?? 0).toBe(0);
    expect(winListeners.get('click')?.size).toBe(1);

    fireWindow('click');
    await Promise.resolve();
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(winListeners.get('click')?.size).toBe(0);
  });

  it('recovers automatically from AbortError instead of silently dying', async () => {
    const onPlay = vi.fn();
    const onError = vi.fn();

    let first = true;
    class AbortOnceAudio extends FakeAudio {
      override play(): Promise<void> {
        if (first) {
          first = false;
          this.playCalls += 1;
          return Promise.reject(Object.assign(new Error('Interrupted'), { name: 'AbortError' }));
        }
        return super.play();
      }
    }
    vi.stubGlobal('Audio', AbortOnceAudio);

    startOstTrack({ owner: 'sinnoh', src: '/sounds/sinnoh/distortion.mp3', loop: true, volume: 0.6, onPlay, onError });
    await Promise.resolve();
    await Promise.resolve();
    expect(onPlay).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    vi.advanceTimersByTime(85);
    await Promise.resolve();
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('cancels armed gesture retries when the sheet stops the track before next click', async () => {
    const onPlay = vi.fn();
    class AlwaysBlockedAudio extends FakeAudio {
      override play(): Promise<void> {
        this.playCalls += 1;
        return Promise.reject(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }));
      }
    }
    vi.stubGlobal('Audio', AlwaysBlockedAudio);

    startOstTrack({ owner: 'sinnoh', src: '/sounds/sinnoh/distortion.mp3', loop: true, volume: 0.6, onPlay });
    await Promise.resolve();
    await Promise.resolve();

    stopOstTrack('sinnoh');
    fireWindow('click');
    await Promise.resolve();
    expect(onPlay).not.toHaveBeenCalled();
    expect(winListeners.get('click')?.size).toBe(0);
  });

  it('still plays full-length OST tracks even when UI click sounds (fx-sounds) are disabled', async () => {
    expect(ostSoundsAllowed()).toBe(true);
    storage.set('fx-sounds', '0');
    expect(ostSoundsAllowed()).toBe(false);

    playSinnohTrack('underground', { keepIfSame: true });
    await Promise.resolve();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0]!.src).toBe('/sounds/sinnoh/underground.mp3');
  });
});
