import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetOstPlayerForTest, ostSoundsAllowed, primeOstAudio, startOstTrack, stopOstTrack } from './ostPlayer.js';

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
  playCalls = 0;
  pauseCalls = 0;
  attrs: Record<string, string> = {};
  nextPlayImpl: (() => Promise<void>) | null = null;

  constructor() {
    FakeAudio.instances.push(this);
  }

  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }

  load() {}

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

describe('ostPlayer gesture-resilient audio engine', () => {
  const storage = new Map<string, string>();
  const winListeners = new Map<string, Set<EventListener>>();
  const origWindow = globalThis.window;
  const origAudio = globalThis.Audio;
  const origLocal = globalThis.localStorage;

  beforeEach(() => {
    storage.clear();
    winListeners.clear();
    FakeAudio.instances = [];
    _resetOstPlayerForTest();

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
    });
  });

  afterEach(() => {
    _resetOstPlayerForTest();
    vi.stubGlobal('window', origWindow);
    vi.stubGlobal('Audio', origAudio);
    vi.stubGlobal('localStorage', origLocal);
  });

  const fireWindow = (ev: string) => {
    for (const fn of [...(winListeners.get(ev) ?? [])]) fn({} as Event);
  };

  it('primes and reuses a single HTMLAudioElement across lazy quest opens', async () => {
    primeOstAudio();
    await Promise.resolve();
    expect(FakeAudio.instances).toHaveLength(1);
    const el = FakeAudio.instances[0]!;
    expect(el.src.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(el.muted).toBe(false);

    const onPlay = vi.fn();
    startOstTrack({ owner: 'unova', src: '/sounds/unova/ferris-wheel.mp3', loop: true, volume: 0.7, onPlay });
    await Promise.resolve();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(el.src).toBe('/sounds/unova/ferris-wheel.mp3');
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it('retries automatically on next user tap when autoplay rejects with NotAllowedError', async () => {
    const onPlay = vi.fn();
    const onError = vi.fn();
    primeOstAudio();
    const el = FakeAudio.instances[0]!;
    await Promise.resolve();

    el.nextPlayImpl = () => Promise.reject(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }));
    startOstTrack({ owner: 'sinnoh', src: '/sounds/sinnoh/underground.mp3', loop: true, volume: 0.6, onPlay, onError });
    await Promise.resolve();
    await Promise.resolve();

    expect(onPlay).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(winListeners.get('pointerdown')?.size).toBe(1);

    fireWindow('pointerdown');
    await Promise.resolve();
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(winListeners.get('pointerdown')?.size).toBe(0);
  });

  it('cancels armed gesture retries when the sheet stops the track before next tap', async () => {
    const onPlay = vi.fn();
    primeOstAudio();
    const el = FakeAudio.instances[0]!;
    await Promise.resolve();

    el.nextPlayImpl = () => Promise.reject(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }));
    startOstTrack({ owner: 'sinnoh', src: '/sounds/sinnoh/distortion.mp3', loop: true, volume: 0.6, onPlay });
    await Promise.resolve();
    await Promise.resolve();

    stopOstTrack('sinnoh');
    fireWindow('pointerdown');
    await Promise.resolve();
    expect(onPlay).not.toHaveBeenCalled();
    expect(winListeners.get('pointerdown')?.size).toBe(0);
  });

  it('honors the shared fx-sounds preference for both Sinnoh and Unova', () => {
    expect(ostSoundsAllowed()).toBe(true);
    storage.set('fx-sounds', '0');
    expect(ostSoundsAllowed()).toBe(false);
  });
});
