import { describe, expect, it } from 'vitest';
import { ALCREMIE_CREAMS, ALCREMIE_SWEETS, alcremieVariantKey, isCreamId, isSweetId } from './alcremie.js';

describe('alcremie matrix', () => {
  it('defines all 63 unique Cream × Sweet variant keys', () => {
    expect(ALCREMIE_CREAMS).toHaveLength(9);
    expect(ALCREMIE_SWEETS).toHaveLength(7);
    const keys = new Set<string>();
    for (const c of ALCREMIE_CREAMS) {
      for (const s of ALCREMIE_SWEETS) keys.add(alcremieVariantKey(c.id, s.id));
    }
    expect(keys.size).toBe(63);
    expect(alcremieVariantKey('VANILLA_CREAM', 'STRAWBERRY')).toBe('869');
    expect(alcremieVariantKey('MATCHA_CREAM', 'LOVE')).toBe('869.fMATCHA_CREAM_LOVE');
    expect(alcremieVariantKey('RAINBOW_SWIRL', 'RIBBON')).toBe('869.fRAINBOW_SWIRL_RIBBON');
  });

  it('validates cream and sweet query param ids', () => {
    expect(isCreamId('MATCHA_CREAM')).toBe(true);
    expect(isCreamId('NOPE')).toBe(false);
    expect(isSweetId('RIBBON')).toBe(true);
    expect(isSweetId(null)).toBe(false);
  });
});
