import { describe, expect, it } from 'vitest';
import {
  VIVILLON_META,
  VIVILLON_PATTERNS,
  claimVivillonPin,
  parseVivillonPins,
  stepVivillonPin,
  vivillonPatternFromKey,
} from './vivillon.js';

describe('vivillon metadata & postcard pin tracker', () => {
  it('defines distinct wing colours and valid Leaflet focus coords for all 18 patterns', () => {
    expect(VIVILLON_PATTERNS).toHaveLength(18);
    const colors = new Set<string>();
    for (const p of VIVILLON_PATTERNS) {
      const m = VIVILLON_META[p];
      expect(m.variantKey).toBe(`666.f${p}`);
      expect(m.color).toMatch(/^#[0-9a-f]{6}$/i);
      colors.add(m.color.toLowerCase());
      const [lat, lon, zoom] = m.focus;
      expect(lat).toBeGreaterThanOrEqual(-85);
      expect(lat).toBeLessThanOrEqual(85);
      expect(lon).toBeGreaterThanOrEqual(-180);
      expect(lon).toBeLessThanOrEqual(180);
      expect(zoom).toBeGreaterThanOrEqual(2);
    }
    expect(colors.size).toBe(18);
  });

  it('extracts regional patterns and excludes event-only patterns', () => {
    expect(vivillonPatternFromKey('666.fMEADOW')).toBe('MEADOW');
    expect(vivillonPatternFromKey('666.fOCEAN.g2')).toBe('OCEAN');
    expect(vivillonPatternFromKey('666.fPOKEBALL')).toBeNull();
    expect(vivillonPatternFromKey('666.fFANCY')).toBeNull();
  });

  it('steps and claims pins through the exact 3 -> 9 -> 15 repeatable Scatterbug tiers', () => {
    let s = stepVivillonPin(undefined, 1);
    expect(s).toEqual({ count: 1, tier: 3, encounters: 0 });
    s = stepVivillonPin(s, 10);
    expect(s).toEqual({ count: 3, tier: 3, encounters: 0 });
    s = claimVivillonPin(s);
    expect(s).toEqual({ count: 0, tier: 9, encounters: 1 });
    s = stepVivillonPin(s, -2);
    expect(s).toEqual({ count: 0, tier: 9, encounters: 1 });
    s = stepVivillonPin(s, 9);
    s = claimVivillonPin(s);
    expect(s).toEqual({ count: 0, tier: 15, encounters: 2 });
    s = claimVivillonPin(stepVivillonPin(s, 15));
    expect(s).toEqual({ count: 0, tier: 15, encounters: 3 });
  });

  it('sanitizes persisted pin maps and drops unknown keys or default zeros', () => {
    const parsed = parseVivillonPins({
      MEADOW: { count: 99, tier: 3, encounters: 0 },
      OCEAN: { count: 0, tier: 3, encounters: 0 },
      MARINE: { count: 5, tier: 9, encounters: 2 },
      POKEBALL: { count: 2, tier: 3, encounters: 0 },
      TUNDRA: { count: -4, tier: 99, encounters: 1.9 },
    });
    expect(parsed).toEqual({
      MEADOW: { count: 3, tier: 3, encounters: 0 },
      MARINE: { count: 5, tier: 9, encounters: 2 },
      TUNDRA: { count: 0, tier: 3, encounters: 1 },
    });
  });
});
