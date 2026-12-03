import { describe, expect, it } from 'vitest';
import type { DatasetIndex } from './dataset.js';
import {
  buildCryPool,
  CRY_QUIZ_SPECIAL_STREAK,
  isExpertMatch,
  normalizeCryGuess,
  pickCryQuestion,
  searchCryCandidates,
} from './cryQuiz.js';

function fakeIndex(): DatasetIndex {
  const species = [
    { dex: 3, gen: 1, name: { en: 'Venusaur', fr: 'Florizarre' } },
    { dex: 6, gen: 1, name: { en: 'Charizard', fr: 'Dracaufeu' } },
    { dex: 9, gen: 1, name: { en: 'Blastoise', fr: 'Tortank' } },
    { dex: 25, gen: 1, name: { en: 'Pikachu', fr: 'Pikachu' } },
    { dex: 94, gen: 1, name: { en: 'Gengar', fr: 'Ectoplasma' } },
    { dex: 122, gen: 1, name: { en: 'Mr. Mime', fr: 'M. Mime' } },
    { dex: 402, gen: 4, name: { en: 'Kricketune', fr: 'Mélokrik' } },
    { dex: 772, gen: 7, name: { en: 'Type: Null', fr: 'Type:0' } },
  ];
  const variantsByDex = new Map<number, any[]>([
    [3, [{ key: '3', dex: 3, kind: 'base', form: null }, { key: '3.fMEGA', dex: 3, kind: 'mega', form: 'MEGA' }, { key: '3.fGIGANTAMAX', dex: 3, kind: 'gmax', form: 'GIGANTAMAX' }]],
    [6, [{ key: '6', dex: 6, kind: 'base', form: null }, { key: '6.fMEGA_X', dex: 6, kind: 'mega', form: 'MEGA_X' }, { key: '6.fMEGA_Y', dex: 6, kind: 'mega', form: 'MEGA_Y' }, { key: '6.fGIGANTAMAX', dex: 6, kind: 'gmax', form: 'GIGANTAMAX' }]],
    [9, [{ key: '9', dex: 9, kind: 'base', form: null }, { key: '9.fGIGANTAMAX', dex: 9, kind: 'gmax', form: 'GIGANTAMAX' }]],
    [25, [{ key: '25', dex: 25, kind: 'base', form: null }, { key: '25.fGIGANTAMAX', dex: 25, kind: 'gmax', form: 'GIGANTAMAX' }]],
    [94, [{ key: '94', dex: 94, kind: 'base', form: null }, { key: '94.fMEGA', dex: 94, kind: 'mega', form: 'MEGA' }]],
  ]);
  return {
    ds: { species, variants: [], baseUrl: 'https://img/' },
    variantsByDex,
    coverOf: new Map(),
  } as unknown as DatasetIndex;
}

describe('cry quiz engine', () => {
  it('builds base species plus Mega & Gigantamax special cry entries with localized labels', () => {
    const pool = buildCryPool(fakeIndex(), 'fr');
    expect(pool.base).toHaveLength(8);
    expect(pool.special.map((e) => e.label)).toEqual([
      'Méga-Florizarre',
      'Florizarre (Gigamax)',
      'Méga-Dracaufeu X',
      'Méga-Dracaufeu Y',
      'Dracaufeu (Gigamax)',
      'Tortank (Gigamax)',
      'Pikachu (Gigamax)',
      'Méga-Ectoplasma',
    ]);
    expect(pool.special.find((e) => e.label === 'Pikachu (Gigamax)')?.cryId).toBe('/sounds/gmax/25.mp3');
    expect(pool.special.find((e) => e.label === 'Méga-Dracaufeu X')?.cryId).toBe('charizard-megax');
  });

  it('keeps base cries before streak 10 and unlocks Mega/Gigantamax with matching distractors at streak 10+', () => {
    const pool = buildCryPool(fakeIndex(), 'fr');
    // Before threshold: never picks a special form even when rng() returns 0.
    const early = pickCryQuestion(pool, CRY_QUIZ_SPECIAL_STREAK - 1, new Set(), () => 0);
    expect(early.answer.isSpecial).toBe(false);
    expect(early.choices).toHaveLength(4);
    expect(early.choices.every((c) => !c.isSpecial)).toBe(true);
    expect(early.choices.some((c) => c.id === early.answer.id)).toBe(true);

    // At streak >= 10 with low rng: picks a special form AND all 4 distractors are special forms (no label giveaway!).
    const late = pickCryQuestion(pool, CRY_QUIZ_SPECIAL_STREAK, new Set(), () => 0.05);
    expect(late.answer.isSpecial).toBe(true);
    expect(late.choices).toHaveLength(4);
    expect(late.choices.every((c) => c.isSpecial)).toBe(true);
  });

  it('matches FR, EN, accent-free, and punctuation-free guesses cleanly in Expert mode', () => {
    const pool = buildCryPool(fakeIndex(), 'fr');
    const melokrik = pool.base.find((e) => e.dex === 402)!;
    const mrmime = pool.base.find((e) => e.dex === 122)!;
    const typenull = pool.base.find((e) => e.dex === 772)!;
    const gmaxPika = pool.special.find((e) => e.label === 'Pikachu (Gigamax)')!;

    expect(normalizeCryGuess('Mélokrik')).toBe('melokrik');
    expect(isExpertMatch(melokrik, 'melokrik')).toBe(true);
    expect(isExpertMatch(melokrik, 'Kricketune')).toBe(true);
    expect(isExpertMatch(mrmime, 'm mime')).toBe(true);
    expect(isExpertMatch(typenull, 'type 0')).toBe(true);
    expect(isExpertMatch(gmaxPika, 'pikachu gigamax')).toBe(true);
    expect(isExpertMatch(gmaxPika, 'Gigantamax Pikachu')).toBe(true);

    expect(searchCryCandidates(pool, 'melo', false).map((e) => e.dex)).toEqual([402]);
    expect(searchCryCandidates(pool, 'dracaufeu giga', false).map((e) => e.label)).toEqual(['Dracaufeu (Gigamax)']);
    expect(searchCryCandidates(pool, '25', true).map((e) => e.dex)).toEqual([25, 25]);
  });
});
