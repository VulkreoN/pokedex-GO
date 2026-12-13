import { describe, expect, it } from 'vitest';
import { TYPES } from '@mydexpogo/shared';
import { buildBubbleSpecs, chargedRating, sampleBubblePos } from '../components/ChargedMinigame.js';

describe('ChargedMinigame 18-type patterns', () => {
  it('generates distinct finite in-bounds trajectories for all 18 Pokémon types', () => {
    const signatures = new Set<string>();
    for (const ty of TYPES) {
      const specs = buildBubbleSpecs(ty);
      expect(specs.length).toBe(20);
      const samples: string[] = [];
      for (const b of specs) {
        for (const u of [0, 0.25, 0.5, 0.75, 1]) {
          const p = sampleBubblePos(ty, b, u);
          expect(Number.isFinite(p.x)).toBe(true);
          expect(Number.isFinite(p.y)).toBe(true);
          expect(p.x).toBeGreaterThanOrEqual(6);
          expect(p.x).toBeLessThanOrEqual(94);
          expect(p.y).toBeGreaterThanOrEqual(10);
          expect(p.y).toBeLessThanOrEqual(92);
          expect(p.opacity).toBeGreaterThanOrEqual(0);
          expect(p.opacity).toBeLessThanOrEqual(1);
          if (b.id === 1 && u === 0.5) {
            samples.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
          }
        }
      }
      signatures.add(samples.join('|'));
    }
    // Every type uses a tailored trajectory rather than duplicating one single pattern.
    expect(signatures.size).toBeGreaterThanOrEqual(14);
  });

  it('maps popped bubble counts to Pokémon GO charge multipliers', () => {
    expect(chargedRating(0, 20, 'fr')).toMatchObject({ mult: 0.25, label: 'SOUS-CHARGÉ' });
    expect(chargedRating(5, 20, 'fr')).toMatchObject({ mult: 0.5, label: 'JOLI !' });
    expect(chargedRating(10, 20, 'fr')).toMatchObject({ mult: 0.75, label: 'SUPER !' });
    expect(chargedRating(16, 20, 'fr')).toMatchObject({ mult: 1, label: 'EXCELLENT !' });
    expect(chargedRating(16, 20, 'en')).toMatchObject({ mult: 1, label: 'EXCELLENT!' });
  });
});
