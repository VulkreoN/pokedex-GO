import { describe, expect, it } from 'vitest';
import { resolvePageSpawns, sectionMons, unreadSpawns } from './eventSpawns.js';

const html = `<h2 id="featured-pokémon">Featured Pokémon</h2><ul class="pkmn-list-flex"><li class="pkmn-list-item"><div class="pkmn-list-img"><img src="https://cdn/pm744.icon.png" alt="Rockruff" /><span class="pokemon-cutout-shiny" role="img"></span></div><div class="pkmn-name">Rockruff</div></li></ul>
<h2 id="spawns" class="event-section-header spawns">Spawns</h2><ul><li class="pkmn-list-item"><img src="https://cdn/pokemon_icon_035_00.png" alt="Clefairy" /><div class="pkmn-name">Clefairy</div></li><li class="pkmn-list-item"><img src="https://cdn/pm605.icon.png" alt="Elgyem" /><span class="pokemon-cutout-shiny"></span><div class="pkmn-name">Elgyem</div></li></ul><h2 id="field-research" class="event-section-header research">Research</h2><li class="pkmn-list-item"><img src="https://cdn/x.png" /><div class="pkmn-name">Not a spawn</div></li>`;

describe('event spawns from a Leek Duck page', () => {
  it('reads one section, up to the next heading, with the shiny badge', () => {
    expect(sectionMons(html, 'spawns')).toEqual([
      { name: 'Clefairy', image: 'https://cdn/pokemon_icon_035_00.png', canBeShiny: false },
      { name: 'Elgyem', image: 'https://cdn/pm605.icon.png', canBeShiny: true },
    ]);
    expect(sectionMons(html, 'featured-pokémon').map((m) => [m.name, m.canBeShiny])).toEqual([['Rockruff', true]]);
    expect(sectionMons(html, 'missing')).toEqual([]);
  });

  it('reads every section whose heading matches: eggs by distance, field research', () => {
    const page = `<h2 id="eggs" class="event-section-header eggs">Eggs</h2><h2 id="in-2-km-eggs">2 km</h2><li class="pkmn-list-item"><img src="https://cdn/pm1.icon.png" /><div class="pkmn-name">Bulbasaur</div></li><h2 id="in-5-km-eggs">5 km</h2><li class="pkmn-list-item"><img src="https://cdn/pm4.icon.png" /><div class="pkmn-name">Charmander</div></li><h2 id="sales" class="event-section-header sales">Sales</h2><li class="pkmn-list-item"><img src="https://cdn/pm7.icon.png" /><div class="pkmn-name">Squirtle</div></li>`;
    expect(sectionMons(page, /egg|hatch/).map((m) => m.name)).toEqual(['Bulbasaur', 'Charmander']);
    expect(sectionMons(html, /field-research/).map((m) => m.name)).toEqual(['Not a spawn']);
  });

  it('reads a top-level section with its sub-headings, and tells words-only from unreadable', () => {
    const minior = `<h2 id="spawns" class="event-section-header spawns">Spawns</h2><h2 id="wild-encounters">Wild encounters</h2><li class="pkmn-list-item"><img src="https://cdn/pm774.icon.png" /><div class="pkmn-name">Minior</div></li><h2 id="raids" class="event-section-header raids">Raids</h2><li class="pkmn-list-item"><img src="https://cdn/pm1.icon.png" /><div class="pkmn-name">Bulbasaur</div></li>`;
    expect(sectionMons(minior, 'spawns').map((m) => m.name)).toEqual(['Minior']);
    expect(sectionMons(minior, 'raids').map((m) => m.name)).toEqual(['Bulbasaur']);
    const season = `<h2 id="spawns" class="event-section-header spawns">Spawns</h2><h2 id="wild-pokémon-encounters">Wild</h2><p>Explore to see what awaits!</p><h2 id="eggs" class="event-section-header eggs">Eggs</h2><li class="pkmn-list-item"><img src="https://cdn/pm1.icon.png" /><div class="pkmn-name">Bulbasaur</div></li>`;
    expect(unreadSpawns(season, sectionMons(season, 'spawns'))).toBe(false);
    expect(unreadSpawns(minior.replace('class="pkmn-name"', 'class="other"').replace('<img src="https://cdn/pm774.icon.png" />', ''), [])).toBe(true);
  });

  it('replaces Meteor Form Minior wild spawns with all available Core forms and skips explicitly excluded ones', () => {
    const geminids = `
      <h2 id="pokémon-debut">Pokémon Debut</h2>
      <p><strong>Minior (Red Core)</strong> makes its Pokémon GO debut in the <strong>Northern Hemisphere</strong>, and <strong>Minior (Blue Core)</strong> debuts in the <strong>Southern Hemisphere</strong>.</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_007_uk_n_00000000_f_n.png" /><div class="pkmn-name">Minior (Red Core)</div></li>
        <li class="pkmn-list-item"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_011_uk_n_00000000_f_n.png" /><div class="pkmn-name">Minior (Blue Core)</div></li>
      </ul>
      <h2 id="spawns" class="event-section-header spawns">Spawns</h2>
      <h2 id="wild-encounters">Wild Encounters</h2>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_000_uk_n_00000000_f_n.png" /><div class="pkmn-name">Minior (Meteor Form)</div></li>
      </ul>
      <p><strong>Minior (Yellow Core)</strong> may also appear in the wild during the Geminids. <strong>Minior (Green Core)</strong> is another possibility, and its availability remains unconfirmed. <strong>Minior (Orange Core)</strong> will not appear during this event.</p>
    `;
    expect(resolvePageSpawns(geminids)).toEqual([
      { name: 'Minior (Red Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_007_uk_n_00000000_f_n.png', canBeShiny: false },
      { name: 'Minior (Blue Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_011_uk_n_00000000_f_n.png', canBeShiny: false },
      { name: 'Minior (Yellow Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_009_uk_n_00000000_f_n.png', canBeShiny: false },
      { name: 'Minior (Green Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_010_uk_n_00000000_f_n.png', canBeShiny: false },
    ]);

    // Unrevealed future shower: keeps Meteor Form untouched so players still get a soft "?" hint.
    const unrevealed = `<h2 id="spawns" class="event-section-header spawns">Spawns</h2><ul class="pkmn-list-flex"><li class="pkmn-list-item"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_000_uk_n_00000000_f_n.png" /><div class="pkmn-name">Minior (Meteor Form)</div></li></ul>`;
    expect(resolvePageSpawns(unrevealed).map((m) => m.name)).toEqual(['Minior (Meteor Form)']);
  });
});
