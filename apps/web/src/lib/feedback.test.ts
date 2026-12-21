import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetFeedbackAudioForTest, feedback, playDeoxysPulse, playSinnohFlute, playThemeCursor, playThemePreview, setFeedbackPref, unlockAudio } from './feedback.js';

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: string = 'suspended';
  currentTime = 0;
  destination = {};
  oscillatorsStarted = 0;
  oscTypes: string[] = [];
  oscFreqs: number[] = [];
  resumes = 0;
  closed = false;

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  resume = vi.fn(async () => {
    this.resumes++;
    this.state = 'running';
    this.currentTime += 0.05;
  });

  close = vi.fn(async () => {
    this.closed = true;
    this.state = 'closed';
  });

  createBuffer = vi.fn(() => ({}));
  createBufferSource = vi.fn(() => ({
    buffer: null as unknown,
    connect: vi.fn(),
    start: vi.fn(),
  }));

  createOscillator = vi.fn(() => {
    const osc = {
      type: 'sine',
      frequency: {
        setValueAtTime: vi.fn((f: number) => {
          this.oscFreqs.push(f);
        }),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn((node: unknown) => node),
      disconnect: vi.fn(),
      onended: null as (() => void) | null,
      start: vi.fn(() => {
        this.oscillatorsStarted++;
        this.oscTypes.push(osc.type);
      }),
      stop: vi.fn(),
    };
    return osc;
  });

  createGain = vi.fn(() => ({
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn((node: unknown) => node),
    disconnect: vi.fn(),
  }));
}

describe('feedback audio lifecycle', () => {
  const storage = new Map<string, string>();
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    storage.clear();
    FakeAudioContext.instances = [];
    _resetFeedbackAudioForTest();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    });
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.stubGlobal('document', { visibilityState: 'visible' });
  });

  afterEach(() => {
    _resetFeedbackAudioForTest();
    vi.stubGlobal('window', origWindow);
    vi.stubGlobal('document', origDocument);
    vi.stubGlobal('localStorage', origLocalStorage);
  });

  it('resumes a suspended AudioContext and plays notes cleanly', async () => {
    feedback('tick');
    expect(FakeAudioContext.instances).toHaveLength(1);
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.resumes).toBe(1);
    await Promise.resolve();
    expect(ctx.oscillatorsStarted).toBe(1);

    // Subsequent sound plays synchronously while running.
    ctx.currentTime += 0.2;
    feedback('milestone');
    expect(ctx.oscillatorsStarted).toBe(3); // 1 + 2 notes
  });

  it('recreates AudioContext after iOS interrupted state instead of staying silent', async () => {
    const first = unlockAudio() as unknown as FakeAudioContext;
    await Promise.resolve();
    expect(first.state).toBe('running');

    // Simulate switching to Pokémon GO and back on iOS Safari.
    first.state = 'interrupted';
    feedback('tick');
    await Promise.resolve();

    expect(first.closed).toBe(true);
    expect(FakeAudioContext.instances).toHaveLength(2);
    const fresh = FakeAudioContext.instances[1]!;
    expect(fresh.state).toBe('running');
    expect(fresh.oscillatorsStarted).toBe(1);
  });

  it('respects the sounds toggle and still unlocks when re-enabled later', async () => {
    setFeedbackPref('sounds', false);
    expect(unlockAudio()).toBeNull();
    feedback('tick');
    expect(FakeAudioContext.instances).toHaveLength(0);

    // Turning sounds back on unlocks and plays the sample tick.
    setFeedbackPref('sounds', true);
    await Promise.resolve();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(FakeAudioContext.instances[0]!.oscillatorsStarted).toBe(1);
  });

  it('plays stepped 8-bit square chiptune ticks for the missingno theme', async () => {
    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'missingno' } } });
    feedback('tick');
    await Promise.resolve();
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.oscTypes).toEqual(['square']);
    expect(ctx.oscFreqs.length).toBe(3);
  });

  it('tunes deoxys harmonic sonar pulses distinctly per forme', async () => {
    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'deoxys', deoxysForm: 'defense' } } });
    feedback('tick');
    await Promise.resolve();
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.oscillatorsStarted).toBe(2);
    const defBase = ctx.oscFreqs[0]!;

    ctx.oscFreqs = [];
    ctx.currentTime += 0.2;
    playDeoxysPulse('speed');
    expect(ctx.oscFreqs[0]!).toBeGreaterThan(defBase * 2);
  });

  it('plays authentic DMG-01 / Pokémon Red & Blue pulse SFX and boot chime for gameboy', async () => {
    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'gameboy' } } });
    feedback('tick');
    await Promise.resolve();
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.oscTypes).toEqual(['square', 'square']);
    expect(ctx.oscFreqs[0]).toBeCloseTo(1318.51, 1);
    expect(ctx.oscFreqs[1]).toBeCloseTo(1760.0, 1);

    ctx.oscFreqs = [];
    ctx.currentTime += 0.2;
    playThemePreview('gameboy');
    expect(ctx.oscFreqs[0]).toBeCloseTo(1048.58, 1);
    expect(ctx.oscFreqs[1]).toBeCloseTo(2080.5, 1);
  });

  it('voices sinnoh Pokétch chirps + Azure Flute harmonics per pole and contrasts with rocket radar blips', async () => {
    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'sinnoh', sinnohPole: 'creation' } } });
    feedback('tick');
    await Promise.resolve();
    const ctx = FakeAudioContext.instances[0]!;
    // Pokétch dual-step chirp (2 triangles) + crystalline flute harmonic (triangle + sine)
    expect(ctx.oscTypes).toEqual(['triangle', 'triangle', 'triangle', 'sine']);
    expect(ctx.oscFreqs[0]).toBeCloseTo(1046.5, 1);

    ctx.oscTypes = [];
    ctx.oscFreqs = [];
    ctx.currentTime += 0.2;
    playSinnohFlute('distortion');
    expect(ctx.oscTypes).toEqual(['triangle', 'sine', 'triangle', 'sine']);
    // Distortion pole uses the tritone interval (ratio ≈ sqrt(2)).
    expect(ctx.oscFreqs[2]! / ctx.oscFreqs[0]!).toBeCloseTo(Math.SQRT2, 2);

    ctx.oscTypes = [];
    ctx.oscFreqs = [];
    ctx.currentTime += 0.2;
    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'rocket' } } });
    feedback('tick');
    expect(ctx.oscTypes).toEqual(['triangle', 'sine']);
  });

  it('plays signature previews and debounced cursor cues for all 7 secret themes', async () => {
    let now = 10_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const secrets = ['sinnoh', 'gameboy', 'rocket', 'missingno', 'deoxys', 'caterpie', 'hooh'] as const;
      const ctx = unlockAudio() as unknown as FakeAudioContext;
      await Promise.resolve();

      for (const tm of secrets) {
        vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: tm } } });
        const before = ctx.oscillatorsStarted;
        now += 200;
        ctx.currentTime += 0.2;
        playThemePreview(tm);
        expect(ctx.oscillatorsStarted, `preview for ${tm}`).toBeGreaterThan(before);

        // Immediately following cursor tap is deduplicated against the richer cue.
        const afterPreview = ctx.oscillatorsStarted;
        now += 10;
        playThemeCursor(tm);
        expect(ctx.oscillatorsStarted, `cursor debounce for ${tm}`).toBe(afterPreview);

        // After the debounce window, cursor cue fires softly.
        now += 120;
        ctx.currentTime += 0.12;
        playThemeCursor(tm);
        expect(ctx.oscillatorsStarted, `cursor cue for ${tm}`).toBeGreaterThan(afterPreview);
      }

      // Standard teams stay silent on cursor taps.
      const beforeStd = ctx.oscillatorsStarted;
      now += 200;
      playThemeCursor('mystic');
      expect(ctx.oscillatorsStarted).toBe(beforeStd);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('provides full bespoke feedback cues for caterpie and hooh themes', async () => {
    const ctx = unlockAudio() as unknown as FakeAudioContext;
    await Promise.resolve();

    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'caterpie' } } });
    ctx.oscTypes = [];
    ctx.oscillatorsStarted = 0;
    feedback('success');
    expect(ctx.oscillatorsStarted).toBe(7);
    expect(ctx.oscTypes).toContain('triangle');

    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { dataset: { team: 'hooh', johto: 'suicune' } } });
    ctx.oscTypes = [];
    ctx.oscillatorsStarted = 0;
    ctx.currentTime += 0.5;
    feedback('success');
    // 1 tok + 6 Hirajoshi koto plucks (2 oscillators each) + 2 suzu bell harmonics = 15.
    expect(ctx.oscillatorsStarted).toBe(15);
    expect(ctx.oscTypes).toContain('triangle');
    expect(ctx.oscTypes).toContain('sine');
  });
});
