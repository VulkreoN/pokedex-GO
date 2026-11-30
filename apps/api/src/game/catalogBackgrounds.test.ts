import { describe, expect, it } from 'vitest';
import type { Dataset } from '@mydexpogo/shared';
import { matchCatalogBackgrounds, withCatalogBackgrounds } from './catalogBackgrounds.js';

const catalog: NonNullable<Dataset['backgrounds']> = Object.fromEntries(
  ['pokepark_kanto', 'pokelid_nagano', 'pokecenter_kyoto', 'pokecenter_osaka', 'national_trust_lyme_park', 'national_park_x', 'dark_skies', '25_observatory'].map((id) => [id, { id, label: id, image: `https://bg/${id}.webp` }]),
);

describe('catalog backgrounds for an event', () => {
  it('finds the backgrounds an event name points to, not the ones sharing a common word', () => {
    expect(matchCatalogBackgrounds('PokéPark KANTO', catalog)).toEqual(['pokepark_kanto']);
    expect(matchCatalogBackgrounds('Poké Lid Stamp Rally', catalog)).toEqual(['pokelid_nagano']);
    expect(matchCatalogBackgrounds('Pokémon Center Stamp Rally', catalog)).toEqual(['pokecenter_kyoto', 'pokecenter_osaka']);
    expect(matchCatalogBackgrounds('Pokémon GO: National Trust', catalog)).toEqual(['national_trust_lyme_park']);
    expect(matchCatalogBackgrounds('Pokemon Astronomical Observatory', catalog)).toEqual(['25_observatory']);
    expect(matchCatalogBackgrounds('Dark Skies over Tropical Paradise', catalog)).toEqual([]);
    expect(matchCatalogBackgrounds('December Community Day', catalog)).toEqual([]);
  });

  it('fills a background line that shows nothing, grouping backgrounds with the same Pokémon', () => {
    const ds = {
      assetBase: 'https://img/',
      backgrounds: catalog,
      species: [{ dex: 25, name: { en: 'Pikachu' } }],
      variants: [{ key: '25', dex: 25, img: 'pm25.icon.png', hasShiny: true, backgrounds: ['pokecenter_kyoto', 'pokecenter_osaka'] }],
    } as unknown as Dataset;
    const event = { name: 'Pokémon Center Stamp Rally', highlights: [{ kind: 'background', title: 'Location Backgrounds', text: 'At Pokémon Centers.' }] } as never;
    const [out] = withCatalogBackgrounds([event], ds);
    expect(out!.highlights).toEqual([
      {
        kind: 'background',
        title: 'Location Backgrounds',
        text: 'At Pokémon Centers.',
        pictures: [
          { name: 'pokecenter_kyoto', image: 'https://bg/pokecenter_kyoto.webp' },
          { name: 'pokecenter_osaka', image: 'https://bg/pokecenter_osaka.webp' },
        ],
        mons: [{ name: 'Pikachu', image: 'https://img/pm25.icon.png', canBeShiny: true }],
      },
    ]);
  });
});
