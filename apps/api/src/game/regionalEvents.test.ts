import { describe, expect, it } from 'vitest';
import type { RichGameEvent } from '@mydexpogo/shared';
import {
  mergeRegionalEvents,
  parseCurrentEventsTemplate,
  parseFandomRegionalPage,
  parseSerebiiEventPage,
  parseSerebiiRealLifeHtml,
  type SpeciesSpriteLookup,
} from './regionalEvents.js';

const NOW = new Date('2026-11-27T12:00:00Z').getTime();
const species: SpeciesSpriteLookup = new Map([
  ['pikachu', { dex: 25, image: 'https://sprites/pm25.icon.png' }],
  ['hoppip', { dex: 187, image: 'https://sprites/pm187.icon.png' }],
  ['clefairy', { dex: 35, image: 'https://sprites/pm35.icon.png' }],
]);

describe('regionalEvents parser', () => {
  it('parses multi-venue Mall Exploration (Malaysia, Philippines, Singapore, Hong Kong, Thailand) line-by-line', () => {
    const ev = parseFandomRegionalPage(
      {
        title: 'Pokémon 30th Anniversary Mall Exploration',
        thumbnail: 'https://static.wikia.nocookie.net/pokemongo/images/mall.jpg',
        categories: ['Category:Regional events', 'Category:Asian events'],
        wikitext: `{{Infobox/Event
 | image      = Pokémon 30th Anniversary Mall Exploration.jpg
 | start-date = Various
 | end-date   = Various
 | location   = Select malls in Malaysia, Philippines, Singapore, Hong Kong, Thailand
}}
'''Pokémon 30th Anniversary Mall Exploration''' was a [[:Category:Regional events|regional]] [[event]] in [[Pokémon GO]].<ref>[https://pokemongo.com/en/news/apac-mall-exploration-2026 Official news].</ref>

* Malaysia
** Ombak KLCC: October {{nth|1}} - December {{Nth|31}}, 2026
* Philippines
** SM Mall of Asia: October {{nth|1}}, 2026 - January {{nth|31}}, 2027
** SM CDO Downtown: March {{nth|13}} - {{nth|28}}, 2027

==Features==
{{BI|Lure|4-hour [[Lure Modules]] duration}}
{{BI|Research|[[Timed Research]] available}}
`,
      },
      species,
      NOW,
    );

    expect(ev).not.toBeNull();
    expect(ev!.eventType).toBe('local-event');
    expect(ev!.start).toBe('2026-10-01T00:00:00.000');
    expect(ev!.end).toBe('2027-03-28T23:59:59.000');
    expect(ev!.location).toContain('Philippines');
    expect(ev!.link).toBe('https://pokemongo.com/en/news/apac-mall-exploration-2026');
    expect(ev!.bonuses.map((b) => b.text)).toEqual(['4-hour Lure Modules duration', 'Timed Research available']);
  });

  it('parses extended end dates (UK National Trust) and raid bosses with Location Backgrounds', () => {
    const ev = parseFandomRegionalPage(
      {
        title: 'National Trust collaboration',
        categories: ['Category:Regional events'],
        wikitext: `{{Infobox/Event
 | title      = Pokémon GO: National Trust
 | start-date = July {{nth|18}}, 2026
 | end-date   = Originally September {{nth|6}}, 2026.
On July {{nth|31}}, 2026 it was announced that the partnership has been extended until December {{nth|31}}, 2026
 | location   = National Trust locations across England, Wales, and Northern Ireland
}}
The '''National Trust collaboration''' was a sponsored regional event.

==Features==
{{BI|General|[[Location Background]]s available}}
{{RB|Hoppip|Grass|Flying|s=t}}
`,
      },
      species,
      NOW,
    );

    expect(ev).not.toBeNull();
    expect(ev!.name).toBe('Pokémon GO: National Trust');
    expect(ev!.start).toBe('2026-07-18T00:00:00.000');
    expect(ev!.end).toBe('2026-12-31T23:59:59.000');
    expect(ev!.raidGroups[0]?.mons[0]).toEqual({ name: 'Hoppip', image: 'https://sprites/pm187.icon.png', canBeShiny: true });
    expect(ev!.highlights.some((h) => h.kind === 'background')).toBe(true);
  });

  it('keeps permanent/ongoing venues (PokéPark KANTO) and skips redirects, expired, and global events', () => {
    const park = parseFandomRegionalPage(
      {
        title: 'PokéPark KANTO',
        categories: ['Category:Real-world events'],
        wikitext: `{{Infobox/Event
 | start-date = February {{nth|5}}, 2026
 | end-date   = None
 | location   = PokéPark KANTO at the Yomiuriland Amusement Park in Inagi, Tokyo, Japan
}}
'''PokéPark KANTO''' is a permanent regional event in Japan.`,
      },
      species,
      NOW,
    );
    expect(park).not.toBeNull();
    expect(park!.end).toBeNull();

    const redirect = parseFandomRegionalPage(
      { title: 'Red Jet', wikitext: '#REDIRECT [[Pokémon Jet Collaboration Events]]', categories: ['Category:Regional events'] },
      species,
      NOW,
    );
    expect(redirect).toBeNull();

    const expired = parseFandomRegionalPage(
      {
        title: 'Old Event',
        categories: ['Category:Regional events'],
        wikitext: `{{Infobox/Event
 | start-date = March {{nth|1}}, 2026
 | end-date   = March {{nth|5}}, 2026
 | location   = India
}}`,
      },
      species,
      NOW,
    );
    expect(expired).toBeNull();

    const globalEv = parseFandomRegionalPage(
      {
        title: 'Pokémon GO Wild Area 2026: Global',
        categories: ['Category:Real-world events'],
        wikitext: `{{Infobox/Event
 | start-date = November {{nth|25}}, 2026
 | end-date   = November {{nth|30}}, 2026
 | location   = Worldwide
}}`,
      },
      species,
      NOW,
    );
    expect(globalEv).toBeNull();
  });

  it('parses Template:CurrentEvents entries and Serebii Real-Life table', () => {
    const ce = parseCurrentEventsTemplate(
      `{{EI|European Space Agency partnership|Oct|4|Apr|30|European Space Agency.jpg|European Space Agency partnership|y1=2026|y2=2027}}
{{EI|PokéXciting! (Manila, Philippines)|Jan|23|Jan|24|PokéXciting.jpg|PokéXciting!|y1=2027|y2=2027}}`,
      2026,
    );
    expect(ce).toHaveLength(2);
    expect(ce[0]?.page).toBe('European Space Agency partnership');
    expect(ce[1]?.start.getUTCFullYear()).toBe(2027);

    const serebii = parseSerebiiRealLifeHtml(
      `<table>
        <tr><td><img src="/pokemongo/obs.jpg"></td><td><a href="reallifeevents/obs.shtml"><u>Pokemon Astronomical Observatory</u></a></td><td>November 1st 2025 - ???</td><td>Kanagawa, Japan</td></tr>
        <tr><td><img src="/pokemongo/old.jpg"></td><td><a href="reallifeevents/old.shtml"><u>Old Festival</u></a></td><td>March 4th - March 8th 2026</td><td>India</td></tr>
      </table>`,
      NOW,
    );
    expect(serebii).toHaveLength(1);
    expect(serebii[0]?.name).toBe('Pokemon Astronomical Observatory');
    expect(serebii[0]?.end).toBeNull();
    expect(serebii[0]?.location).toBe('Kanagawa, Japan');
  });

  it('deduplicates regional events against Leek Duck events while enriching missing locations', () => {
    const stub = (over: Partial<RichGameEvent>): RichGameEvent => ({
      eventID: 'id',
      name: 'Event',
      eventType: 'event',
      heading: 'Event',
      template: 'event',
      link: 'https://example.com',
      image: '',
      start: '2026-11-20T00:00:00.000',
      end: '2026-12-20T00:00:00.000',
      summary: null,
      bonuses: [],
      highlights: [],
      featured: [],
      spawnGroups: [],
      raidGroups: [],
      eggGroups: [],
      research: [],
      researchNote: null,
      rocket: [],
      newShinies: [],
      moves: [],
      ...over,
    });

    const base = [stub({ eventID: 'ld-esa', name: 'European Space Agency partnership' })];
    const reg = [
      stub({ eventID: 'serebii-esa', name: 'Pokemon GO x ESA', location: 'London, Toulouse', eventType: 'local-event' }),
      stub({ eventID: 'regional-mall', name: 'Pokémon 30th Anniversary Mall Exploration', location: 'Philippines', eventType: 'local-event' }),
    ];
    const merged = mergeRegionalEvents(base, reg);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.location).toBe('London, Toulouse');
    expect(merged[1]?.eventID).toBe('regional-mall');
  });
});

describe('Serebii real-life event page', () => {
  // Trimmed from serebii.net/pokemongo/reallifeevents/pokemonastronomicalobservatory.shtml
  const html = `<table class="tab"><tr><td class="fooleft" colspan="2"><h1>Pokemon Astronomical Observatory</h1></td></tr>
    <tr><td class="foocontent" valign="top"><b>Event Dates</b>:<br /> November 1st 2025 - ???<br /><b>Location</b>:<br /> Kanagawa, Japan<br />
    <p>This event is a special tie-in event to the <a href="/museums/x.shtml"><u>Pok&eacute;mon Astronomical Observatory</u></a> in Japan<br />The event ran repeated at multiple locations</p></td></tr></table>
    <p><h2><a name="spawn"></a>Spawn Increases In Event</h2></p><p><h3>Specific Pok&eacute;mon</h3></p><table class="dextab">
    <tr><td class="cen"> #0025 </td><td class="cen"><a href="/pokemongo/pokemon/025.shtml"><img src="/pokemongo/pokemon/025.png" /></a></td>
    <td class="fooinfo"><a href="/pokemongo/pokemon/025.shtml">Pikachu</a><br /><img src="/pokemongo/icons/shiny.png" alt="Shiny Capable" /></td></tr>
    <tr><td class="cen"> #0605 </td><td class="cen"><a href="/pokemongo/pokemon/605.shtml"><img src="/pokemongo/pokemon/605.png" /></a></td>
    <td class="fooinfo"><a href="/pokemongo/pokemon/605.shtml">Elgyem</a><br /></td></tr></table>
    <p><h2><a name="research"></a>Event Exclusive Field Research</h2></p><table class="dextab"><tr><td class="fooevo"> Task </td><td class="fooevo"> Reward </td></tr><tr>
    <tr><td class="fooinfo" valign="top">Catch 10 Pok&eacute;mon</td><td class="fooinfo"><table><tr><td class="pkmn"><a href="/pokemongo/pokemon/035.shtml"><img src="/pokemongo/pokemon/035.png" /></a></td><td><a href="/pokemongo/pokemon/035.shtml">Clefairy</a> Encounter</td></tr><tr><td class="pkmn"><a href="/pokemongo/pokemon/337.shtml"><img src="/pokemongo/pokemon/337.png" /></a></td><td><a href="/pokemongo/pokemon/337.shtml">Lunatone</a> Encounter</td></tr></table></td></tr></table>
    <p><h2><a name="card"></a>Event Exclusive Location Backgrounds</h2></p><table class="dextab"><tr><td class="fooinfo"><img src="/pokemongo/locationcard/th/x.jpg" loading="lazy" alt="Pokemon Astronomical Observatory" width="300" height="300" /></td>
    <td class="fooinfo" valign="top"><b>Eligible Pok&eacute;mon</b><br /><a href="/pokemongo/pokemon/035.shtml"><u>Clefairy</u></a></td></tr></table></main>`;

  it('reads its description, spawns, research tasks and rewards, and location backgrounds', () => {
    const lookup = new Map([['pikachu', { dex: 25, image: 'https://ours/pm25.icon.png' }]]);
    const d = parseSerebiiEventPage(html, lookup);
    expect(d.summary).toBe('This event is a special tie-in event to the Pokémon Astronomical Observatory in Japan. The event ran repeated at multiple locations.');
    expect(d.spawnGroups).toEqual([
      { label: 'Spawns', mons: [{ name: 'Pikachu', image: 'https://ours/pm25.icon.png', canBeShiny: true }, { name: 'Elgyem', image: 'https://www.serebii.net/pokemongo/pokemon/605.png', canBeShiny: false }] },
    ]);
    expect(d.research.map((m) => m.name)).toEqual(['Clefairy', 'Lunatone']);
    expect(d.researchNote).toBe('Catch 10 Pokémon : Clefairy, Lunatone');
    expect(d.highlights).toEqual([
      { kind: 'background', title: 'Pokemon Astronomical Observatory', text: '', pictures: [{ name: 'Pokemon Astronomical Observatory', image: 'https://www.serebii.net/pokemongo/locationcard/th/x.jpg' }], mons: [expect.objectContaining({ name: 'Clefairy' })] },
    ]);
  });
});
