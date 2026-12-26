import { describe, expect, it } from 'vitest';
import type { Dataset } from '@mydexpogo/shared';
import { applyManualOverrides, kindOf } from './build.js';
import overrides from './overrides.json' with { type: 'json' };

function sampleDataset(): Dataset {
  return {
    schema: 1,
    version: '31',
    generatedAt: '2026-11-27T00:00:00.000Z',
    assetBase: 'https://example.com/',
    sources: {},
    species: [
      { dex: 52, id: 'MEOWTH', gen: 1, name: { en: 'Meowth', fr: 'Miaouss' }, types: ['normal'], rarity: 'normal', family: 'FAMILY_MEOWTH', genderDiff: false, released: true, shinyReleased: true },
    ],
    variants: [
      { key: '52', dex: 52, form: null, costume: null, gender: null, kind: 'base', label: null, img: 'pm52.icon.png', hasShiny: true, datamined: false, inGameMaster: true },
      { key: '52.fCUSTOM', dex: 52, form: 'CUSTOM', costume: null, gender: null, kind: 'mega', label: { en: 'Mega', fr: 'Méga' }, img: 'pm52.fCUSTOM.icon.png', hasShiny: true, datamined: false, inGameMaster: true },
      { key: '52.fCUSTOM.g2', dex: 52, form: 'CUSTOM', costume: null, gender: 'f', kind: 'mega', label: { en: 'Mega', fr: 'Méga' }, img: 'pm52.fCUSTOM.g2.icon.png', hasShiny: true, datamined: false, inGameMaster: true },
    ],
  };
}

describe('applyManualOverrides', () => {
  it('supports French-only display names and applies neutral-key overrides to gendered siblings', () => {
    const out = applyManualOverrides(sampleDataset(), {
      '52.fCUSTOM': { released: null, label: { en: '', fr: 'Costume spécial' } },
    });
    const neutral = out.variants.find((v) => v.key === '52.fCUSTOM');
    const female = out.variants.find((v) => v.key === '52.fCUSTOM.g2');
    expect(neutral?.label).toEqual({ en: 'Mega', fr: 'Costume spécial' });
    expect(female?.label).toEqual({ en: 'Mega', fr: 'Costume spécial' });
  });

  it('reclassifies a misdetected Mega form to regional and re-sorts variants by kind', () => {
    const out = applyManualOverrides(sampleDataset(), {
      '52.fCUSTOM': { released: null, kind: 'regional', label: { en: 'Galarian', fr: 'de Galar' } },
    });
    const v = out.variants.find((x) => x.key === '52.fCUSTOM');
    expect(v?.kind).toBe('regional');
    expect(v?.label).toEqual({ en: 'Galarian', fr: 'de Galar' });
    expect(out.variants.map((x) => x.kind)).toEqual(['base', 'regional', 'regional']);
  });

  it('keeps species shinyReleased in sync and hides gendered siblings together', () => {
    const ds = sampleDataset();
    const outNoShiny = applyManualOverrides(ds, {
      '52': { released: null, shinyReleased: false },
      '52.fCUSTOM': { released: null, shinyReleased: false },
    });
    expect(outNoShiny.species[0]?.shinyReleased).toBe(false);

    const outHidden = applyManualOverrides(ds, {
      '52.fCUSTOM': { released: null, hidden: true },
    });
    expect(outHidden.variants.map((v) => v.key)).toEqual(['52']);
  });
});

describe('overrides.json data integrity', () => {
  it('defines all three Mega Tatsugiri forms and keeps the legacy alias', () => {
    expect(overrides.upcoming.megas).toEqual(
      expect.arrayContaining(['978.fMEGA_CURLY', '978.fMEGA_DROOPY', '978.fMEGA_STRETCHY']),
    );
    expect(overrides.upcoming.megas).not.toContain('978.fMEGA');
    expect((overrides.aliases as Record<string, string>)['978.fMEGA']).toBe('978.fMEGA_CURLY');
    expect((overrides.labels as Record<string, { en: string; fr?: string }>)['978.fMEGA_CURLY']?.fr).toContain('Courbée');
    expect((overrides.labels as Record<string, { en: string; fr?: string }>)['978.fMEGA_DROOPY']?.fr).toContain('Affalée');
    expect((overrides.labels as Record<string, { en: string; fr?: string }>)['978.fMEGA_STRETCHY']?.fr).toContain('Raide');
  });

  it('defines Eternal Flower Floette (#670) with noEvolve and marks the 5 regular flowers as noMega', () => {
    expect((overrides.upcoming as { forms?: string[] }).forms).toContain('670.fETERNAL');
    expect((overrides.upcoming.artwork as Record<string, number>)['670.fETERNAL']).toBe(10061);
    expect((overrides.labels as Record<string, { en: string; fr?: string }>)['670.fETERNAL']).toEqual({
      en: 'Eternal Flower',
      fr: 'Éternelle',
    });
    expect((overrides as { noEvolve?: string[] }).noEvolve).toContain('670.fETERNAL');
    expect((overrides as { noMega?: string[] }).noMega).toEqual(
      expect.arrayContaining(['670.fBLUE', '670.fORANGE', '670.fRED', '670.fWHITE', '670.fYELLOW']),
    );
    expect((overrides.status as Record<string, string>)['771']).toBe('released');
  });

  it('defines Original Color Magearna & Mega Magearna Original Color (#801) and all Bloc 1/2 alternate forms', () => {
    const forms = (overrides.upcoming as { forms?: string[] }).forms ?? [];
    expect(forms).toEqual(
      expect.arrayContaining([
        '172.fSPIKY_EARED',
        '658.fASH',
        '670.fETERNAL',
        '801.fORIGINAL',
        '893.fDADA',
        '898.fICE_RIDER',
        '898.fSHADOW_RIDER',
        '901.fBLOODMOON',
        '902.fFEMALE',
        '999.fCHEST',
        '1017.fWELLSPRING',
        '1017.fHEARTHFLAME',
        '1017.fCORNERSTONE',
      ]),
    );
    expect(overrides.upcoming.megas).toEqual(
      expect.arrayContaining(['678.fMEGA', '678.fMEGA_FEMALE', '801.fMEGA', '801.fMEGA_ORIGINAL']),
    );
    expect((overrides.upcoming.artwork as Record<string, number>)['801.fORIGINAL']).toBe(10147);
    expect((overrides.upcoming.artwork as Record<string, number>)['801.fMEGA_ORIGINAL']).toBe(10318);
    expect((overrides.upcoming.artwork as Record<string, number>)['678.fMEGA_FEMALE']).toBe(10326);
    expect(overrides.upcoming.noShinyArtwork).toContain('801.fMEGA_ORIGINAL');
    expect((overrides.labels as Record<string, { en: string; fr?: string }>)['801.fORIGINAL']?.fr).toBe('Couleur du Passé');
    expect((overrides.labels as Record<string, { en: string; fr?: string }>)['801.fMEGA_ORIGINAL']?.fr).toBe('Méga (Couleur du Passé)');
  });

  it('provides French names for every late Gen 9 species (#1009-#1025)', () => {
    const names = overrides.speciesNames as Record<string, { en?: string; fr?: string }>;
    for (let dex = 1009; dex <= 1025; dex++) {
      expect(names[String(dex)]?.fr, `Missing FR name for #${dex}`).toBeTruthy();
    }
    expect(names['1009']?.fr).toBe('Serpente-Eau');
    expect(names['1025']?.fr).toBe('Pêchaminus');
  });

  it('tracks exact release status for all 7 Minior (#774) Cores so future showers auto-release unreleased ones', () => {
    const status = overrides.status as Record<string, string>;
    expect(status['774']).toBe('released');
    for (const key of ['774.fGREEN', '774.fYELLOW', '774.fRED', '774.fBLUE']) {
      expect(status[key], `${key} should be released`).toBe('released');
    }
    for (const key of ['774.fORANGE', '774.fINDIGO', '774.fVIOLET']) {
      expect(status[key], `${key} should remain datamined until its shower starts`).toBe('datamined');
    }
  });

  it('defines Winter Holiday 2026 costumes (Tangela, Tangrowth, Paldean Wooper, Clodsire) and classifies regional costumes correctly', () => {
    expect(kindOf('PALDEA_WINTER_2026_01', null, false, 194)).toBe('costume');
    expect(kindOf('PALDEA', null, false, 194)).toBe('regional');
    expect(kindOf('WINTER_2026_01', null, false, 114)).toBe('costume');
    const labels = overrides.labels as Record<string, { en: string; fr?: string }>;
    const status = overrides.status as Record<string, string>;
    const genders = overrides.genders as Record<string, string[]>;
    for (const key of ['114.fWINTER_2026_01', '465.fWINTER_2026_01', '194.fPALDEA_WINTER_2026_01', '980.fWINTER_2026_01']) {
      expect(status[key], `${key} should be released`).toBe('released');
      expect(labels[key]?.fr, `${key} should have a French label`).toBeTruthy();
      expect(genders[key], `${key} should have both genders`).toEqual(['m', 'f']);
    }
  });
});
