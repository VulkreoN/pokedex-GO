import { describe, expect, it } from 'vitest';
import { VIVILLON_PATTERNS } from '@mydexpogo/shared';
import rawMap from '../data/vivillonMap.json' with { type: 'json' };
import { OVERSEAS_FRANCE_JUMPS, lookupVivillonAt, searchBuiltInPlaces, wrapLon, type VivillonMapData } from './vivillonGeo.js';

const mapData = rawMap as unknown as VivillonMapData;

describe('vivillonGeo & vivillonMap.json', () => {
  it('covers all 18 regional patterns with zero invalid antimeridian jumps', () => {
    const seen = new Set(mapData.regions.map((r) => r.p));
    for (const p of VIVILLON_PATTERNS) expect(seen.has(p)).toBe(true);
    for (const reg of mapData.regions) {
      for (const ring of reg.r) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!;
          const b = ring[(i + 1) % ring.length]!;
          if (Math.abs(a[1] - b[1]) > 180) {
            // Only the North Pole closing chord of Icy Snow spans -180..+180 at ~84.5°N.
            expect(reg.p).toBe('ICY_SNOW');
            expect(Math.abs(a[0])).toBeGreaterThan(80);
          }
        }
      }
    }
  });

  it('splits mainland France & overseas territories accurately across 7 Vivillon patterns', () => {
    expect(lookupVivillonAt(mapData, 48.857, 2.352)).toEqual(['MEADOW']); // Paris
    expect(lookupVivillonAt(mapData, 45.764, 4.836)).toEqual(['MEADOW']); // Lyon
    expect(lookupVivillonAt(mapData, 47.218, -1.554)).toEqual(['MARINE']); // Nantes
    expect(lookupVivillonAt(mapData, 44.838, -0.579)).toEqual(['MARINE']); // Bordeaux
    expect(lookupVivillonAt(mapData, 51.034, 2.377)).toEqual(['CONTINENTAL']); // Dunkerque
    // Lille sits right on the crowdsourced Meadow/Continental S2 border overlap!
    expect(lookupVivillonAt(mapData, 50.629, 3.057).sort()).toEqual(['CONTINENTAL', 'MEADOW']);

    const overseasPatterns = new Set<string>();
    for (const o of OVERSEAS_FRANCE_JUMPS) {
      const hits = lookupVivillonAt(mapData, o.lat, o.lon);
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) overseasPatterns.add(h);
    }
    expect(overseasPatterns.has('ARCHIPELAGO')).toBe(true); // Guadeloupe / Martinique
    expect(overseasPatterns.has('OCEAN')).toBe(true); // Réunion / Tahiti / Nouvelle-Calédonie
    expect(overseasPatterns.has('JUNGLE')).toBe(true); // Guyane
    expect(overseasPatterns.has('SUN')).toBe(true); // Mayotte
    expect(overseasPatterns.has('POLAR')).toBe(true); // Saint-Pierre-et-Miquelon
  });

  it('wraps out-of-range longitudes cleanly and resolves polar & Pacific cities', () => {
    expect(wrapLon(362)).toBeCloseTo(2, 5);
    expect(wrapLon(-358)).toBeCloseTo(2, 5);
    expect(lookupVivillonAt(mapData, 60.17, 24.938)).toEqual(['ICY_SNOW']); // Helsinki
    expect(lookupVivillonAt(mapData, 52.52, 13.405)).toEqual(['CONTINENTAL']); // Berlin (not polar!)
    expect(lookupVivillonAt(mapData, 21.307, -157.858)).toEqual(['OCEAN']); // Honolulu
    expect(lookupVivillonAt(mapData, 48.857, 362.352)).toEqual(['MEADOW']); // Paris wrapped +360
  });

  it('finds built-in cities regardless of accents or case', () => {
    expect(searchBuiltInPlaces('reunion')[0]?.name).toBe('La Réunion');
    expect(searchBuiltInPlaces('montreal')[0]?.name).toBe('Montréal');
    expect(searchBuiltInPlaces('stras')[0]?.name).toBe('Strasbourg');
  });
});
