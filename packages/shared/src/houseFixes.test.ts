import { afterEach, describe, expect, it } from 'vitest';
import { bonusFr, eventTextFr, eventTitle } from './eventNames.js';
import { fixTagsProblem, houseMon, houseText, setHouseFixes, suggestModel, withoutHouseFixes, type HouseFix } from './houseFixes.js';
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

  it('suggests a model from a sentence: Pokémon names, times and numbers become tags', () => {
    const isPokemon = (w: string) => names.has(w.toLowerCase());
    expect(suggestModel('Increased chance to encounter Minior from 5:00 p.m. to 9:00 p.m. local time each day', isPokemon)).toBe(
      'Increased chance to encounter $(pokemon) from $(heure) to $(heure) local time each day',
    );
    expect(suggestModel('Catch Pikachu and Eevee, earn 2,000 Stardust', isPokemon)).toBe('Catch $(pokemon), earn $(nombre) Stardust');
    expect(suggestModel('Mr. Mime appears', isPokemon)).toBe('$(pokemon) appears');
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
});
