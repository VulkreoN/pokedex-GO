import { afterEach, describe, expect, it } from 'vitest';
import { bonusFr, eventTextFr, eventTitle, fixFiller } from './eventNames.js';
import { applyModelToFrench, fixModelProblem, fixTagsProblem, houseMon, houseText, sampleModelPreview, setHouseFixes, suggestModel, unusedSourceTags, withoutHouseFixes, type HouseFix } from './houseFixes.js';
import { resolveLiveKey } from './huntMatch.js';

const species = new Map(
  [
    [774, 'Minior', 'Météno'],
    [25, 'Pikachu', 'Pikachu'],
    [133, 'Eevee', 'Évoli'],
    [122, 'Mr. Mime', 'M. Mime'],
  ].map(([dex, en, fr]) => [dex as number, { name: { en: en as string, fr: fr as string } }]),
);
const names = new Set([...species.values()].map((s) => s.name.en.toLowerCase()));
const text = (source: string, value: string, eventId = ''): HouseFix => ({ kind: 'text', source, value, eventId });

afterEach(() => setHouseFixes([]));

describe('house fixes (trad maison)', () => {
  it('an exact sentence wins over the rules, the one made for this event over the one for every event', () => {
    setHouseFixes([text('Explore by starlight', 'Explore sous les étoiles'), text('Explore by starlight', 'Balade nocturne', 'minior-geminids')]);
    expect(eventTextFr('Explore  by starlight', species, 'fr')).toBe('Explore sous les étoiles');
    expect(eventTextFr('explore by starlight', species, 'fr', undefined, { eventId: 'minior-geminids' })).toBe('Balade nocturne');
    expect(eventTextFr('Explore by starlight', species, 'fr', undefined, { eventId: 'another' })).toBe('Explore sous les étoiles');
    // English stays the source.
    expect(eventTextFr('Explore by starlight', species, 'en')).toBe('Explore by starlight');
  });

  it('a sentence model with tags covers every Pokémon, time and number, each translated', () => {
    setHouseFixes([
      text('Increased Stardust for catching $(pokemon)', 'Plus de Poussières Étoile en attrapant $(pokemon)'),
      text('Increased chance to encounter $(pokemon) from $(heure) to $(heure) local time each day', '$(pokemon) plus fréquent chaque jour de $(heure) à $(heure)'),
      text('$(nombre)× Stardust', '$(nombre)× Poussières'),
    ]);
    expect(bonusFr('Increased Stardust for catching Minior', species, 'fr')).toBe('Plus de Poussières Étoile en attrapant Météno');
    expect(bonusFr('Increased Stardust for catching Pikachu and Eevee', species, 'fr')).toBe('Plus de Poussières Étoile en attrapant Pikachu et Évoli');
    expect(bonusFr('Increased chance to encounter Minior from 5:00 p.m. to 9:00 p.m. local time each day', species, 'fr')).toBe('Météno plus fréquent chaque jour de 17h00 à 21h00');
    expect(bonusFr('2× Stardust', species, 'fr')).toBe('2× Poussières');
  });

  it('the most precise model wins, and an exact sentence beats any model', () => {
    setHouseFixes([
      text('$(texte) for catching $(pokemon)', 'générique'),
      text('Increased Stardust for catching $(pokemon)', 'précis $(pokemon)'),
      text('Increased Stardust for catching Pikachu', 'exact'),
    ]);
    expect(bonusFr('Increased Stardust for catching Minior', species, 'fr')).toBe('précis Météno');
    expect(bonusFr('Increased Stardust for catching Pikachu', species, 'fr')).toBe('exact');
    expect(bonusFr('More XP for catching Minior', species, 'fr')).toBe('générique');
  });

  it('a French tag the English does not catch is reported', () => {
    expect(fixTagsProblem('Catch $(pokemon)', 'Attrape $(pokemon) à $(heure)')).toEqual(['heure']);
    expect(fixTagsProblem('Catch $(pokemon)', 'Attrape $(pokemon)')).toEqual([]);
  });

  it('suggests a model from a sentence: Pokémon names, times, numbers (including English words) and types become tags', () => {
    const isPokemon = (w: string) => names.has(w.toLowerCase());
    expect(suggestModel('Increased chance to encounter Minior from 5:00 p.m. to 9:00 p.m. local time each day', isPokemon)).toBe(
      'Increased chance to encounter $(pokemon) from $(heure) to $(heure) local time each day',
    );
    expect(suggestModel('Catch Pikachu and Eevee, earn 2,000 Stardust', isPokemon)).toBe('Catch $(pokemon), earn $(nombre) Stardust');
    expect(suggestModel('Mr. Mime appears', isPokemon)).toBe('$(pokemon) appears');
    expect(suggestModel('Up to six Special Trades per day', isPokemon)).toBe('Up to $(nombre) Special Trades per day');
    expect(suggestModel('Catch three Fairy-type Pokémon to get one that knows it', isPokemon)).toBe(
      'Catch $(nombre) $(type)-type Pokémon to get one that knows it',
    );
  });

  it('supports written English numbers in $(nombre) plus $(attaque), $(type) and $(objet)', () => {
    const moveNames = { MOONBLAST: { en: 'Moonblast', fr: 'Pouvoir Lunaire' }, HYDRO_CANNON: { en: 'Hydro Cannon', fr: 'Hydroblast' } };
    setHouseFixes([
      text('Up to $(nombre) Special Trades per day', 'Jusqu’à $(nombre) échanges spéciaux par jour'),
      text('Evolve $(pokemon) to learn $(attaque)', 'Fais évoluer $(pokemon) pour apprendre $(attaque)'),
      text('Catch $(nombre) $(type)-type Pokémon for $(objet)', 'Attrape $(nombre) Pokémon de type $(type) pour $(objet)'),
    ]);
    expect(bonusFr('Up to six Special Trades per day', species, 'fr')).toBe('Jusqu’à 6 échanges spéciaux par jour');
    expect(bonusFr('Up to 3 Special Trades per day', species, 'fr')).toBe('Jusqu’à 3 échanges spéciaux par jour');
    expect(eventTextFr('Evolve Eevee to learn Hydro Cannon', species, 'fr', moveNames)).toBe('Fais évoluer Évoli pour apprendre Hydroblast');
    expect(eventTextFr('Evolve Minior to learn Moonblast+', species, 'fr', moveNames)).toBe('Fais évoluer Météno pour apprendre Pouvoir Lunaire +');
    expect(eventTextFr('Catch five Fairy-type Pokémon for Lure Module', species, 'fr', moveNames)).toBe(
      'Attrape 5 Pokémon de type Fée pour Module Leurre',
    );
    expect(eventTextFr('Catch three Water- and Flying-type Pokémon for 2 Incense', species, 'fr', moveNames)).toBe(
      'Attrape 3 Pokémon de type Eau et Vol pour 2 Encens',
    );
  });

  it('syncs the French translation when making a sentence generic and flags unused source tags', () => {
    const fill = fixFiller(species);
    expect(
      applyModelToFrench(
        'Increased chance to encounter $(pokemon) from $(heure) to $(heure)',
        'Increased chance to encounter Eevee from 5:00 p.m. to 9:00 p.m.',
        'Évoli apparaît plus souvent de 17h00 à 21h00',
        fill,
      ),
    ).toBe('$(pokemon) apparaît plus souvent de $(heure) à $(heure)');
    expect(
      applyModelToFrench('Up to $(nombre) Special Trades per day', 'Up to six Special Trades per day', 'Jusqu’à 6 échanges spéciaux par jour', fill),
    ).toBe('Jusqu’à $(nombre) échanges spéciaux par jour');
    expect(unusedSourceTags('Catch $(pokemon) at $(heure)', 'Attrape $(pokemon)')).toEqual(['heure']);
    expect(unusedSourceTags('Catch $(pokemon)', 'Attrape $(pokemon)')).toEqual([]);
    expect(sampleModelPreview('$(pokemon) apparaît à $(heure)')).toBe('Pikachu apparaît à 14h00');
  });

  it('titles follow too, and the rules alone can still be read', () => {
    setHouseFixes([text('Minior Showers: $(texte)', 'Pluie d’étoiles filantes : $(texte)')]);
    expect(eventTitle('Minior Showers: Geminids 2026', species, 'fr')).toBe('Pluie d’étoiles filantes : Geminids 2026');
    expect(withoutHouseFixes(() => eventTitle('Minior Showers: Geminids 2026', species, 'fr'))).toBe('Pluie de Météno : Geminids 2026');
    expect(houseText('Minior Showers: Geminids 2026')).toBe('Pluie d’étoiles filantes : Geminids 2026');
  });

  it('a Pokémon fix says what a picture really is, before any automatic reading', () => {
    const img = 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_000_uk_n_00000000_f_n.png';
    setHouseFixes([{ kind: 'mon', source: `${img}|Minior (Meteor Form)`, value: '774.fUNKNOWN', eventId: '' }]);
    expect(houseMon(img, 'Minior  (Meteor Form)')).toBe('774.fUNKNOWN');
    expect(resolveLiveKey(img, 'Minior (Meteor Form)')).toBe('774.fUNKNOWN');
    expect(resolveLiveKey(img, 'Minior (Blue Core)')).not.toBe('774.fUNKNOWN');
  });

  it('rejects ReDoS-prone sentence models (too many tags or adjacent wildcards) and skips oversized inputs', () => {
    expect(fixModelProblem('$(pokemon) $(texte)')).toBe('adjacent_tags');
    expect(fixModelProblem('$(pokemon)$(forme)')).toBe('adjacent_tags');
    expect(fixModelProblem('$(nombre) $(type)-type')).toBeNull();
    expect(fixModelProblem('a $(pokemon) b $(pokemon) c $(pokemon) d $(pokemon) e $(pokemon) f $(pokemon)')).toBe('too_many_tags');
    setHouseFixes([
      text('$(pokemon) $(texte)', 'ignored'),
      text('Catch $(pokemon)', 'Attrape $(pokemon)'),
    ]);
    expect(houseText('Pikachu something')).toBeUndefined();
    expect(houseText(`Catch ${'a'.repeat(600)}`)).toBeUndefined();
    expect(houseText('Catch Pikachu')).toBe('Attrape Pikachu');
  });
});
