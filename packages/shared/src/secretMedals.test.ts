import { describe, expect, it } from 'vitest';
import { collectionLevel, computeSecretCollections, makeSecretMedal } from './secretMedals.js';
import type { Species, Variant } from './types.js';

const sp = (dex: number): Species => ({ dex, released: true, shinyReleased: true } as unknown as Species);
const form = (key: string, dex: number, extra: Partial<Variant> = {}): Variant =>
  ({ key, dex, form: key.split('.f')[1] ?? null, costume: null, gender: null, kind: 'form', label: null, img: null, hasShiny: true, datamined: false, inGameMaster: true, ...extra }) as Variant;

const ds = {
  species: [sp(327)],
  variants: [form('327.f00', 327), form('327.f01', 327), form('327.f02', 327, { hasShiny: false }), form('327.f09', 327, { datamined: true })],
};
const caught = (key: string, shiny = false) => ({ variantKey: key, shiny, done: true });

describe('secret collections', () => {
  it('counts released forms only, and shinies only where they are out', () => {
    const p = computeSecretCollections(ds, [caught('327.f00'), caught('327.f01', true)]).dizzy;
    expect(p).toEqual({ done: 2, total: 3, shinyDone: 1, shinyTotal: 2 });
    expect(collectionLevel(p)).toBe(0);
  });

  it('is Platinum with every form, Legend with every shiny too', () => {
    const all = [caught('327.f00'), caught('327.f01'), caught('327.f02')];
    const platinum = computeSecretCollections(ds, all).dizzy;
    expect(makeSecretMedal('dizzy', collectionLevel(platinum)).tier).toBe(4);
    const legend = computeSecretCollections(ds, [...all, caught('327.f00', true), caught('327.f01', true)]).dizzy;
    expect(makeSecretMedal('dizzy', collectionLevel(legend)).tier).toBe(5);
  });

  it('never wins an empty collection', () => {
    expect(collectionLevel(computeSecretCollections(ds, []).alphabet)).toBe(0);
  });
});

describe('secret medal tiers', () => {
  it('makes one-of-a-kind medals Legend at once', () => {
    const m = makeSecretMedal('pioneer', 1);
    expect(m.tier).toBe(5);
    expect(m.unique).toBe(true);
    expect(makeSecretMedal('pioneer', 0).tier).toBe(0);
  });

  it('climbs Polyglot up to Legend at 100', () => {
    expect(makeSecretMedal('polyglot', 4).tier).toBe(0);
    expect(makeSecretMedal('polyglot', 30).tier).toBe(3);
    expect(makeSecretMedal('polyglot', 100).tier).toBe(5);
  });
});

describe('maxed trainers', () => {
  it('has every secret medal at its top tier', async () => {
    const { allSecretMedalsMaxed, SECRET_MEDALS_TOTAL } = await import('./secretMedals.js');
    const all = allSecretMedalsMaxed();
    expect(all).toHaveLength(SECRET_MEDALS_TOTAL);
    expect(all.every((m) => m.tier === m.thresholds.length && m.next === null)).toBe(true);
  });

  it('registers all v1.8 secret eggs and secret themes', async () => {
    const { isSecretEggId, SECRET_THEMES } = await import('./secretMedals.js');
    for (const id of ['ditto', 'inkay', 'jigglypuff', 'eevee_names', 'electrode', 'bidoof', 'giratina', 'snorlax', 'gholdengo', 'jirachi', 'mimikyu', 'cry_quiz', 'deoxys', 'caterpie', 'johto', 'sinnoh', 'unova'] as const) {
      expect(isSecretEggId(id)).toBe(true);
      const m = makeSecretMedal(id, 1);
      expect(m.tier).toBe(5);
      expect(m.unique).toBe(true);
    }
    expect(SECRET_THEMES).toMatchObject({ gameboy: 'mew_truck', rocket: 'team_rocket', missingno: 'missingno', deoxys: 'deoxys', caterpie: 'caterpie', hooh: 'johto', sinnoh: 'sinnoh', unova: 'unova' });
    expect(SECRET_THEMES).not.toHaveProperty('arceus');
    expect(SECRET_THEMES).not.toHaveProperty('giratina');
  });
});
