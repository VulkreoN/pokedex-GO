import { describe, expect, it } from 'vitest';
import { buildHuntIndex, type Dataset, type RichGameEvent, type Variant } from '@mydexpogo/shared';
import { debutNames, releasesFromEvents } from './eventReleases.js';

const v = (key: string, extra: Partial<Variant> = {}): Variant =>
  ({ key, dex: Number(key.split('.')[0]), form: key.includes('.f') ? key.split('.f')[1] : null, costume: null, gender: null, kind: key.includes('MEGA') ? 'mega' : 'base', label: null, img: null, hasShiny: true, datamined: false, inGameMaster: true, ...extra }) as Variant;
const ds = {
  species: [{ dex: 36, id: 'CLEFABLE', name: { en: 'Clefable' }, gen: 1, types: ['fairy'], rarity: 'normal', family: 'F', genderDiff: false, shinyReleased: true, released: true }],
  variants: [v('36'), v('36.fMEGA', { datamined: true, shinyReleased: false })],
} as unknown as Dataset;
const index = buildHuntIndex(ds);
const variants = new Map(ds.variants.map((x) => [x.key, x]));
const event = (start: string | null): RichGameEvent =>
  ({ eventID: 'clefable-day', start, featured: [], spawnGroups: [], eggGroups: [], research: [], highlights: [], raidGroups: [{ label: 'Super Mega Raids', mons: [{ name: 'Mega Clefable', image: 'https://cdn/pm36.fMEGA.icon.png', canBeShiny: true }] }] }) as unknown as RichGameEvent;
const NOW = new Date('2026-11-28T15:00:00').getTime();

describe('releases from started events', () => {
  it('a form a started event shows becomes out, and its shiny when the event offers it', () => {
    const r = releasesFromEvents([event('2026-11-28T14:00:00')], index, variants, NOW);
    expect([r.released, r.shiny, r.why.get('36.fMEGA')?.eventID]).toEqual([['36.fMEGA'], ['36.fMEGA'], 'clefable-day']);
  });
  it('an event not started yet, or with no date, changes nothing', () => {
    const r = releasesFromEvents([event('2026-11-29T14:00:00'), event(null)], index, variants, NOW);
    expect([r.released, r.shiny]).toEqual([[], []]);
  });
  it('reads who debuts from the page words, as Leek Duck writes it', () => {
    expect(debutNames(['Mega Clefable makes its Pokémon GO debut during Clefable Super Mega Raid Day on Saturday!'])).toEqual(['Mega Clefable']);
    expect(debutNames(['Mega Clefable, a Fairy- and Flying-type Pokémon, will make its Pokémon GO debut in Super Mega Raids.', 'Mega Clefable Debut'])).toEqual(['Mega Clefable']);
    expect(debutNames(['Pikachu and Eevee make their Pokémon GO debut wearing hats.'])).toEqual(['Pikachu', 'Eevee']);
    expect(debutNames(['Explore by starlight during the Geminids meteor shower.'])).toEqual([]);
  });
  it('a Pokémon named as debuting, with no picture, becomes out once the event has started', () => {
    const e = { ...event('2026-11-28T14:00:00'), raidGroups: [], summary: 'Mega Clefable makes its Pokémon GO debut during Clefable Super Mega Raid Day!' } as unknown as RichGameEvent;
    expect(releasesFromEvents([e], index, variants, NOW).released).toEqual(['36.fMEGA']);
  });
  it('auto-releases dual-hemisphere Minior Core debuts from both highlight pictures and compound debut sentences', () => {
    expect(
      debutNames([
        'Minior (Red Core) makes its Pokémon GO debut in the Northern Hemisphere, and Minior (Blue Core) debuts in the Southern Hemisphere.',
      ]),
    ).toEqual(['Minior (Red Core)', 'Minior (Blue Core)']);
    const miniorDs = {
      species: [{ dex: 774, id: 'MINIOR', name: { en: 'Minior', fr: 'Météno' }, gen: 7, types: ['rock', 'flying'], rarity: 'normal', family: 'FAMILY_MINIOR', genderDiff: false, shinyReleased: false, released: true }],
      variants: [
        v('774.fRED', { kind: 'form', datamined: true }),
        v('774.fBLUE', { kind: 'form', datamined: true }),
        v('774.fORANGE', { kind: 'form', datamined: true }),
      ],
    } as unknown as Dataset;
    const mIdx = buildHuntIndex(miniorDs);
    const mVars = new Map(miniorDs.variants.map((x) => [x.key, x]));
    const shower = {
      eventID: 'minior-showers-geminids-2026',
      name: 'Minior Showers: Geminids 2026',
      start: '2026-12-11T17:00:00',
      featured: [],
      spawnGroups: [],
      raidGroups: [],
      eggGroups: [],
      research: [],
      highlights: [
        {
          kind: 'debut',
          title: 'Pokémon Debut',
          text: 'Minior (Red Core) makes its Pokémon GO debut in the Northern Hemisphere, and Minior (Blue Core) debuts in the Southern Hemisphere.',
        },
      ],
    } as unknown as RichGameEvent;
    const r = releasesFromEvents([shower], mIdx, mVars, new Date('2026-12-13T12:00:00').getTime());
    expect(r.released.sort()).toEqual(['774.fBLUE', '774.fRED']);
    expect(r.released).not.toContain('774.fORANGE');
  });
});
