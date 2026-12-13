import { describe, expect, it } from 'vitest';
import { eventLabelFr } from '@mydexpogo/shared';
import { enrichRaidHour, leekDuckRedirect, leekDuckTitle, parseEventHtml, readHours, readResearchLines, readSchedule, templateOf, withKnownDates } from './eventDetails.js';

const baseEvent = (overrides: Partial<Parameters<typeof parseEventHtml>[1]> = {}) => ({
  eventID: 'test-event',
  name: 'Test Event',
  eventType: 'event',
  heading: 'Event',
  link: 'https://leekduck.com/events/test-event/',
  image: 'https://cdn.leekduck.com/banner.jpg',
  start: '2026-12-01T10:00:00.000',
  end: '2026-12-07T20:00:00.000',
  ...overrides,
});

describe('eventDetails parser', () => {
  it('picks the right visual template for each event type', () => {
    expect(templateOf({ eventType: 'max-battles', name: 'Gigantamax Inteleon Max Battle Day' })).toBe('max');
    expect(templateOf({ eventType: 'community-day', name: 'December Community Day' })).toBe('community_day');
    expect(templateOf({ eventType: 'pokemon-spotlight-hour', name: 'Noibat Spotlight Hour' })).toBe('spotlight');
    expect(templateOf({ eventType: 'raid-day', name: 'Clefable Super Mega Raid Day' })).toBe('raid_day');
    expect(templateOf({ eventType: 'event', name: 'Tropical Paradise' })).toBe('event');
  });

  it('reads Timed Research step by step: tasks and their rewards, page rewards, encounters for hunts', () => {
    const html = `<div class="event-description"><h2 id="research" class="event-section-header research">Research</h2><h2 class="special-research-header">adidas Timed Research</h2>
      <p class="special-research-subtitle">Event-exclusive Timed Research</p><p>This Timed Research has three pages.</p>
      <div class="special-research-list"><div class="step-item"><div class="task-reward-wrapper"><div class="step-name">adidas Timed Research (1/3)</div>
      <div class="task-reward"><span class="task-text"> Spin 10 PokéStops or Gyms </span><span class="reward-text"><span class="reward-bubble resource-reward"><img class="reward-image" src="https://cdn.leekduck.com/assets/img/items/Razz Berry.png" /><div class="item-quantity">×5</div></span><span class="reward-label">Razz Berry <span>×5</span></span></span></div>
      <div class="task-reward"><span class="task-text"> Catch a Pokémon </span><span class="reward-text"><span class="reward-bubble grass"><img class="reward-image" src="https://cdn.leekduck.com/assets/img/pokemon_icons_crop/pokemon_icon_650_00.png" /></span><span class="reward-label"><span>Chespin</span></span></span></div></div>
      <div class="page-reward-wrapper"><div class="reward-banner"><p>REWARDS</p></div><div class="page-reward-list"><div class="page-reward"><span class="page-reward-item"><img class="reward-image" src="https://cdn.leekduck.com/assets/img/icons/xp.png" /></span><div class="reward-label"><span>1000 XP</span></div></div>
      <div class="page-reward"><span class="page-reward-item"><img class="reward-image" src="https://cdn.leekduck.com/assets/img/candy/regular/448.png" /><div class="resource-info"><img class="reward-image" src="https://cdn.leekduck.com/assets/img/pokemon_icons_crop/pokemon_icon_448_00.png" /></div></span><div class="reward-label"><span>×50</span></div></div></div></div></div></div>
      </div><footer></footer>`;
    expect(readResearchLines(html)).toEqual([
      {
        title: 'adidas Timed Research',
        text: 'This Timed Research has three pages.',
        steps: [
          {
            name: 'adidas Timed Research (1/3)',
            tasks: [
              { task: 'Spin 10 PokéStops or Gyms', reward: { label: 'Razz Berry ×5', image: 'https://cdn.leekduck.com/assets/img/items/Razz Berry.png' } },
              { task: 'Catch a Pokémon', reward: { label: 'Chespin', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons_crop/pokemon_icon_650_00.png', mon: true } },
            ],
            rewards: [
              { label: '1000 XP', image: 'https://cdn.leekduck.com/assets/img/icons/xp.png' },
              { label: 'Candy ×50', image: 'https://cdn.leekduck.com/assets/img/candy/regular/448.png' },
            ],
          },
        ],
      },
    ]);
    const e = parseEventHtml(html, baseEvent({ eventType: 'timed-research', name: 'adidas × Pokémon Timed Research' }));
    expect(e.research.map((m) => m.name)).toEqual(['Chespin']);
    expect(e.researchLines).toHaveLength(1);
  });

  it('takes the dates from the page schedule when the feed lost them (a past event is not "current" forever)', () => {
    const html = `<section class="event-schedule -single" data-event-schedule><div class="times"><div class="schedule-row" data-segment data-kind="single" data-start="2026-11-28T14:00:00" data-end="2026-11-28T17:00:00"></div></div></section>
      <div class="event-description"><p>Mega Clefable makes its debut.</p></div><footer></footer>`;
    expect(readSchedule(html)).toEqual({ start: '2026-11-28T14:00:00', end: '2026-11-28T17:00:00' });
    const e = parseEventHtml(html, baseEvent({ start: null, end: null } as never));
    expect([e.start, e.end]).toEqual(['2026-11-28T14:00:00', '2026-11-28T17:00:00']);
    expect(parseEventHtml(html, baseEvent()).start).toBe('2026-12-01T10:00:00.000');
  });

  it('takes the Pokémon listed in the opening description when no section names any (Max Mondays)', () => {
    const html = `<div class="event-description"><p>Dynamax Deino may appear in Max Battles from December 7, 2026 through December 13, 2026.</p>
      <ul class="pkmn-list-flex -dmax"><li class="pkmn-list-item"><div class="pkmn-list-img dark wild-area-dmax-frame">
      <img src="https://cdn.leekduck.com/assets/img/pokemon_icons_crop_dmax/pokemon_icon_633_00.png" alt="" />
      <img class="shiny-icon" src="https://cdn.leekduck.com/assets/img/icons/shiny-icon.png" alt="shiny" /></div><div class="pkmn-name">Deino</div></li></ul>
      </div><footer></footer>`;
    const e = parseEventHtml(html, baseEvent({ eventID: 'max-mondays-2026-12-07', eventType: 'max-mondays', name: 'Dynamax Deino during Max Monday' }));
    expect(e.featured).toEqual([{ name: 'Deino', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons_crop_dmax/pokemon_icon_633_00.png', canBeShiny: true }]);
  });

  it('extracts Gigantamax free bonuses, time-window bonuses, paid ticket rewards and new shiny', () => {
    const html = `<div class="event-description">
      <p>Gigantamax Inteleon arrives on December 5 from 2 pm to 5 pm.</p>
      <h2 id="bonuses">Bonuses</h2>
      <div class="bonus-item"><img src="https://cdn/maxparticles.png" /><div class="bonus-text">Max Particle collection limit increased to 1,600</div></div>
      <div class="bonus-item"><img src="https://cdn/trade.png" /><div class="bonus-text">Up to three Special Trades for the day</div></div>
      <p>The following bonuses will be active on December 5, 2026, from 12:00 a.m. to 5:00 p.m. local time.</p>
      <div class="bonus-item"><img src="https://cdn/maxparticle.png" /><div class="bonus-text">2× Max Particles from exploring*</div></div>
      <h2 id="event-ticket">Event Ticket</h2>
      <p>For US$4.99, access Paid Timed Research.</p>
      <ul><li>1 Max Mushroom</li><li>25,000 XP</li><li>6,400 Max Particles</li></ul>
      <div class="bonus-item"><img src="https://cdn/xp.png" /><div class="bonus-text">2× XP from Max Battles</div></div>
      <h2 id="featured-pokémon">Featured Pokémon</h2>
      <li class="pkmn-list-item"><img src="https://cdn/pm818.fGIGANTAMAX.icon.png" /><div class="pkmn-name">Gigantamax Inteleon</div></li>
      <h2 id="shiny">Shiny</h2>
      <p>Shiny Gigantamax Inteleon will be released with the start of the event.</p>
      <li class="pkmn-list-item"><img src="https://cdn/pm818.fGIGANTAMAX.s.icon.png" /><div class="pkmn-name">Gigantamax Inteleon</div></li>
    </div><footer></footer>`;

    const ev = parseEventHtml(html, baseEvent({ eventType: 'max-battles', name: 'Gigantamax Inteleon Max Battle Day' }));
    expect(ev.template).toBe('max');
    expect(ev.bonuses).toHaveLength(3);
    expect(ev.bonuses[0]?.text).toBe('Max Particle collection limit increased to 1,600');
    expect(ev.bonuses[2]?.group).toContain('12:00 a.m. to 5:00 p.m.');
    expect(ev.ticket?.price).toBe('US$4.99');
    expect(ev.ticket?.rewards).toEqual(['1 Max Mushroom', '25,000 XP', '6,400 Max Particles']);
    expect(ev.ticket?.bonuses[0]?.text).toBe('2× XP from Max Battles');
    expect(ev.featured[0]?.newShiny).toBe(true);
    expect(ev.newShinies).toHaveLength(1);
  });

  it('extracts long event GO Pass milestones, tiered raids, dated spawns, debut and special backgrounds', () => {
    const html = `<div class="event-description">
      <p>Pyukumuku makes its Pokémon GO debut in Tropical Paradise!</p>
      <h2 id="bonuses">Bonuses</h2>
      <div class="bonus-item"><img src="https://cdn/pokestop.png" /><div class="bonus-text">Increased chance to encounter Kecleon at PokéStops</div></div>
      <h3 id="tier-1--rank-10">Tier 1 – Rank 10</h3>
      <div class="bonus-item"><img src="https://cdn/xp.png" /><div class="bonus-text">2× Raid XP</div></div>
      <h3 id="tier-2--rank-20">Tier 2 – Rank 20</h3>
      <div class="bonus-item"><img src="https://cdn/pass.png" /><div class="bonus-text">GO Pass Deluxe: Receive up to two free Raid Passes per day from spinning Gym Photo Discs</div></div>
      <h2 id="pokémon-debut">Pokémon Debut</h2>
      <p>Pyukumuku debuts in three-star raids.</p>
      <li class="pkmn-list-item"><img src="https://cdn/pm771.icon.png" /><div class="pkmn-name">Pyukumuku</div></li>
      <h2 id="special-backgrounds">Special Backgrounds</h2>
      <p>Pokémon encountered from raids during the event may have a Special Background.</p>
      <h2 id="spawns">Spawns</h2>
      <li class="pkmn-list-item"><img src="https://cdn/pm143.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Snorlax</div></li>
      <h3 id="dec-4-7">December 4 to December 7</h3>
      <li class="pkmn-list-item"><img src="https://cdn/pm285.icon.png" /><div class="pkmn-name">Shroomish</div></li>
      <h2 id="raids">Raids</h2>
      <h3 id="one-star-raids">One-Star Raids</h3>
      <li class="pkmn-list-item"><img src="https://cdn/pm371.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Bagon</div></li>
      <h3 id="five-star-raids">Five-Star Raids*</h3>
      <li class="pkmn-list-item"><img src="https://cdn/pm380.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Latias</div></li>
      <h2 id="go-pass">GO Pass</h2>
      <p>For US$4.99, upgrade to GO Pass Deluxe.</p>
      <h2 id="featured-pokémon-and-rewards">Featured Pokémon and Rewards</h2>
      <ul><li>Lucky Egg</li><li>Rare Candy</li></ul>
      <ul><li>Premium Battle Pass</li></ul>
    </div><footer></footer>`;

    const ev = parseEventHtml(html, baseEvent({ name: 'Tropical Paradise' }));
    expect(ev.bonuses.map((b) => [b.group ?? null, !!b.paid])).toEqual([
      [null, false],
      ['Tier 1 – Rank 10', false],
      ['Tier 2 – Rank 20', true],
    ]);
    expect(ev.highlights.map((h) => h.kind)).toEqual(['debut', 'background']);
    expect(ev.spawnGroups.map((g) => g.label)).toEqual(['Spawns', 'December 4 to December 7']);
    expect(ev.raidGroups.map((g) => g.label)).toEqual(['One-Star Raids', 'Five-Star Raids*']);
    expect(ev.goPass?.price).toBe('US$4.99');
    expect(ev.goPass?.freeRewards).toEqual(['Lucky Egg', 'Rare Candy']);
    expect(ev.goPass?.deluxeRewards).toEqual(['Premium Battle Pass']);
  });

  it('splits multi-day Community Day spawns by Saturday / Sunday, rare bonuses, and hourly windows', () => {
    const html = `<div class="event-description">
      <p>December Community Day features Pokémon from 2026.</p>
      <h2 id="spawns">Spawns</h2>
      <p><strong>The following Pokémon will be featured on Saturday, December 12, 2026, from 2:00 p.m. to 5:00 p.m. local time.</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm810.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Grookey</div></li>
      </ul>
      <p><strong>You might even encounter Piplup!</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm393.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Piplup</div></li>
      </ul>
      <hr />
      <p><br /><strong>The following Pokémon will be featured on Sunday, December 13, 2026, from 2:00 p.m. to 5:00 p.m. local time.</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm813.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Scorbunny</div></li>
      </ul>
      <p><strong>During the last 10 minutes of each hour between 2:00 p.m. and 5:00 p.m.</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm133.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Eevee</div></li>
      </ul>
    </div><footer></footer>`;

    const ev = parseEventHtml(html, baseEvent({ eventType: 'community-day', name: 'December Community Day 2026' }));
    expect(ev.template).toBe('community_day');
    expect(ev.spawnGroups.map((g) => g.label)).toEqual([
      'Saturday, December 12 · 2:00 p.m. – 5:00 p.m.',
      'Saturday, December 12 · Rare spawns',
      'Sunday, December 13 · 2:00 p.m. – 5:00 p.m.',
      'Last 10 minutes of each hour',
    ]);
    expect(ev.spawnGroups.map((g) => g.mons.map((m) => m.name))).toEqual([
      ['Grookey'],
      ['Piplup'],
      ['Scorbunny'],
      ['Eevee'],
    ]);
    expect(ev.spawnGroups.map((g) => eventLabelFr(g.label, 'fr'))).toEqual([
      'Samedi 12 décembre · 14h00 – 17h00',
      'Samedi 12 décembre · Apparitions rares',
      'Dimanche 13 décembre · 14h00 – 17h00',
      '10 dernières minutes de chaque heure',
    ]);
  });
});

describe('a renamed Leek Duck page', () => {
  const stub = `<!DOCTYPE html><html lang="en-US"><meta charset="utf-8"><title>Redirecting&hellip;</title><link rel="canonical" href="https://leekduck.com/events/clone-special-raid-day-2026/">
<script>location="https://leekduck.com/events/clone-special-raid-day-2026/"</script>
<meta http-equiv="refresh" content="0; url=https://leekduck.com/events/clone-special-raid-day-2026/"><meta name="robots" content="noindex"><h1>Redirecting&hellip;</h1></html>`;

  it('follows the redirect stub left at the old address', () => {
    expect(leekDuckRedirect(stub, 'https://leekduck.com/events/raid-day-december-2026/')).toBe('https://leekduck.com/events/clone-special-raid-day-2026/');
  });

  it('leaves real pages and other sites alone', () => {
    expect(leekDuckRedirect('<html><title>Raid Day - Leek Duck</title>' + 'x'.repeat(5000), 'https://leekduck.com/events/a/')).toBeNull();
    expect(leekDuckRedirect(stub.replaceAll('https://leekduck.com/events/clone-special-raid-day-2026/', 'https://evil.example/'), 'https://leekduck.com/events/a/')).toBeNull();
    expect(leekDuckRedirect(stub, 'https://leekduck.com/events/clone-special-raid-day-2026/')).toBeNull();
  });

  it('reads the event title of the new page', () => {
    expect(leekDuckTitle('<h1 class="page-title">Clone Special Raid&nbsp;Day\n  </h1>')).toBe('Clone Special Raid Day');
    expect(leekDuckTitle('<h1>Nope</h1>')).toBeNull();
  });
});

describe('plain titles under a section (Clone Special Raid Day)', () => {
  const html = `<div class="page-content"><h2 id="raids" class="event-section-header raids">Raids</h2><h2 id="clone-pokémon">Clone Pokémon</h2><p>Clone Pokémon appear in raids.</p><h3>Appearing in 1-Star Raids</h3><ul class="pkmn-list-flex"><li class="pkmn-list-item"><div class="pkmn-list-img electric"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/pokemon_icon_pm0025_00_pgo_copy2019.png" /></div><div class="pkmn-name">Pikachu</div></li></ul><h3>Appearing in 3-Star Raids</h3><ul class="pkmn-list-flex"><li class="pkmn-list-item"><div class="pkmn-list-img grass"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/pokemon_icon_pm0003_00_pgo_copy2019.png" /></div><div class="pkmn-name">Venusaur</div></li></ul><hr /><h2 id="armored-mewtwo">Armored Mewtwo</h2><h3>Appearing in 5-Star Raids</h3><ul class="pkmn-list-flex"><li class="pkmn-list-item"><div class="pkmn-list-img psychic"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/pokemon_icon_pm0150_00_pgo_a.png" /></div><div class="pkmn-name">Armored Mewtwo</div></li></ul><h2 id="moves" class="event-section-header moves">Moves</h2><h2 id="psystrike">Psystrike</h2><p>Armored Mewtwo caught from five-star raids will know the Charged Attack <strong>Psystrike</strong>.</p><h2 id="shiny" class="event-section-header shiny">Shiny</h2></div>`;
  const e = parseEventHtml(html, { eventID: 'x', name: 'Raid Day', eventType: 'raid-day', heading: 'Raid Day', link: '', image: '', start: null, end: null });

  it('keeps the raid tiers of titles without an id', () => {
    expect(e.raidGroups.map((g) => [g.label, g.mons.map((m) => m.name)])).toEqual([
      ['1-Star Raids', ['Pikachu']],
      ['3-Star Raids', ['Venusaur']],
      ['5-Star Raids', ['Armored Mewtwo']],
    ]);
  });

  it('reads a move titled by its name', () => {
    expect(e.moves).toEqual([{ pokemon: 'Armored Mewtwo', move: 'Psystrike', mons: [] }]);
  });
});

describe('hours of a group of raid bosses', () => {
  it('reads a range, its exception, and double rotating GO Tour habitat windows', () => {
    expect(readHours('Clone Pokémon appear in raids on December 19, 2026 from approximately 6:00 a.m. to 9:00 p.m. local time, except during 2:00 p.m. to 5:00 p.m.')).toEqual({ from: '06:00', to: '21:00', except: { from: '14:00', to: '17:00' } });
    expect(readHours('Armored Mewtwo appears in five-star raids from 2:00 p.m. to 5:00 p.m. local time.')).toEqual({ from: '14:00', to: '17:00' });
    expect(readHours('10:00 a.m. – 11:00 a.m. and 2:00 p.m. – 3:00 p.m. local time')).toEqual({ from: '10:00', to: '11:00', extra: [{ from: '14:00', to: '15:00' }] });
    expect(readHours('10 - 11 am | 2 - 3 pm')).toEqual({ from: '10:00', to: '11:00', extra: [{ from: '14:00', to: '15:00' }] });
    expect(readHours('11 - 12 pm | 3 - 4 pm')).toEqual({ from: '11:00', to: '12:00', extra: [{ from: '15:00', to: '16:00' }] });
    expect(readHours('No hours here.')).toBeNull();
  });
});

describe('GO Tour / GO Fest mega-event parsing (Alola Global)', () => {
  it('parses rotating habitats with double hours, free & ticketed Incense, day-split raids, free vs paid research, limited evolutions, and shiny egg debuts', () => {
    const html = `<div class="event-description">
      <p>Pokémon GO Tour: Alola – Global arrives February 27 and 28, 2027.</p>
      <h2 id="pokémon-debut">Pokémon Debut</h2>
      <p>Type: Null and Silvally make their Pokémon GO debut!</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm772.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Type: Null</div></li>
        <li class="pkmn-list-item"><img src="https://cdn/pm773.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Silvally</div></li>
      </ul>
      <h2 id="shiny">Shiny</h2>
      <p>Shiny Comfey will be released for the first time in Pokémon GO.</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm764.s.icon.png" /><div class="pkmn-name">Comfey</div></li>
      </ul>
      <h2 id="habitats" class="event-section-header habitats">Habitats</h2>
      <h3 id="masterful-training-ground">Masterful Training Ground</h3>
      <p>10:00 a.m. – 11:00 a.m. and 2:00 p.m. – 3:00 p.m. local time</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm89.fALOLA.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Alolan Muk</div></li>
      </ul>
      <h3 id="abundant-rocky-reef">Abundant Rocky Reef</h3>
      <p>11:00 a.m. – 12:00 p.m. and 3:00 p.m. – 4:00 p.m. local time</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm779.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Bruxish</div></li>
      </ul>
      <h3 id="all-habitats">All habitats</h3>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm722.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Rowlet</div></li>
      </ul>
      <h2 id="incense" class="event-section-header incense">Incense</h2>
      <p>The following Pokémon will be attracted to Incense during the event.</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm785.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Tapu Koko</div></li>
      </ul>
      <p><strong>Ticket-holding Trainers will encounter the following Pokémon via Incense.</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm201.fUNOWN_A.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Unown A</div></li>
        <li class="pkmn-list-item"><img src="https://cdn/pm201.fUNOWN_L.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Unown L</div></li>
      </ul>
      <h2 id="raids" class="event-section-header raids">Raids</h2>
      <h3 id="five-star-raids">Five-Star Raids</h3>
      <p>Appearing throughout the event.</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm788.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Tapu Fini</div></li>
      </ul>
      <p><strong>Saturday only</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm792.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Lunala</div></li>
      </ul>
      <p><strong>Sunday only</strong></p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm791.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Solgaleo</div></li>
      </ul>
      <h2 id="eggs" class="event-section-header eggs">Eggs</h2>
      <h3 id="10-km-eggs">10 km Eggs</h3>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm764.icon.png" /><span class="shiny-icon"></span><div class="pkmn-name">Comfey</div></li>
      </ul>
      <h2 id="special-research">Free Special Research</h2>
      <p>Complete free Special Research to encounter Type: Null.</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm772.icon.png" /><div class="pkmn-name">Type: Null</div></li>
      </ul>
      <h2 id="event-ticket">Event Ticket</h2>
      <p>For US$15.00, enjoy exclusive bonuses and branching Sun or Moon research.</p>
      <ul><li>Branching Research: Sun or Moon?</li><li>Up to 9 free Raid Passes per day</li></ul>
      <div class="bonus-item"><div class="bonus-text">Increased Shiny Chance</div></div>
      <div class="bonus-item"><div class="bonus-text">2× Incense duration</div></div>
      <h2 id="masterwork-research">Shiny Poipole Masterwork Research</h2>
      <p>Ticket-holding Trainers unlock Masterwork Research leading to Shiny Poipole.</p>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn/pm803.s.icon.png" /><div class="pkmn-name">Poipole</div></li>
      </ul>
      <h2 id="limited-evolutions">Limited Evolutions</h2>
      <p>Evolve these Pokémon during the event for their Alolan forms:</p>
      <ul><li>Evolve Pikachu into Alolan Raichu</li><li>Evolve Exeggcute into Alolan Exeggutor</li><li>Evolve Cubone into Alolan Marowak</li></ul>
      <h2 id="adventure-effect">Necrozma Adventure Effect</h2>
      <p>Necrozma Adventure Effect will last for twice as long during event hours.</p>
    </div><footer></footer>`;

    const ev = parseEventHtml(html, baseEvent({ name: 'Pokémon GO Tour: Alola – Global' }));
    expect(ev.spawnGroups.map((g) => [g.label, g.hours])).toEqual([
      ['Masterful Training Ground', { from: '10:00', to: '11:00', extra: [{ from: '14:00', to: '15:00' }] }],
      ['Abundant Rocky Reef', { from: '11:00', to: '12:00', extra: [{ from: '15:00', to: '16:00' }] }],
      ['All habitats', undefined],
    ]);
    expect(ev.incenseGroups).toHaveLength(2);
    expect(ev.incenseGroups?.[0]).toMatchObject({ label: 'Incense', mons: [{ name: 'Tapu Koko' }] });
    expect(ev.incenseGroups?.[0]?.paid).toBeUndefined();
    expect(ev.incenseGroups?.[1]).toMatchObject({ label: 'Ticket-holding Trainers', paid: true });
    expect(ev.incenseGroups?.[1]?.mons.map((m) => m.name)).toEqual(['Unown A', 'Unown L']);
    expect(ev.raidGroups.map((g) => [g.label, g.mons.map((m) => m.name)])).toEqual([
      ['Five-Star Raids', ['Tapu Fini']],
      ['Five-Star Raids · Saturday only', ['Lunala']],
      ['Five-Star Raids · Sunday only', ['Solgaleo']],
    ]);
    // Comfey in 10 km Eggs gets flagged newShiny automatically!
    expect(ev.eggGroups[0]?.mons[0]).toMatchObject({ name: 'Comfey', newShiny: true });
    // Free Special Research stayed out of paid ticket, while Masterwork merged cleanly into ticket + highlights!
    expect(ev.ticket?.price).toBe('US$15.00');
    expect(ev.ticket?.rewards).toContain('Branching Research: Sun or Moon?');
    expect(ev.ticket?.rewards.some((r) => /Poipole/.test(r))).toBe(true);
    expect(ev.ticket?.rewards.some((r) => /Type: Null/.test(r))).toBe(false);
    expect(ev.research.map((m) => m.name)).toEqual(['Type: Null', 'Poipole']);
    expect(ev.highlights.map((h) => h.kind)).toEqual(['debut', 'info', 'shiny', 'evolution', 'info']);
  });
});

describe('withKnownDates', () => {
  const base = { eventID: 'twilight-wishes-2026', name: 'Twilight Wishes', eventType: 'event', heading: 'Event', link: '', image: '' };
  it('keeps the dates seen before when the feed drops them', () => {
    const known = (id: string) => (id === base.eventID ? { start: '2026-11-25T10:00:00.000', end: '2026-11-30T20:00:00.000' } : undefined);
    expect(withKnownDates([{ ...base, start: null, end: null }], known)[0]).toMatchObject({ start: '2026-11-25T10:00:00.000', end: '2026-11-30T20:00:00.000' });
    // The feed's own dates win; an event never seen stays as it is.
    expect(withKnownDates([{ ...base, start: '2026-12-01T10:00:00.000', end: null }], known)[0]).toMatchObject({ start: '2026-12-01T10:00:00.000', end: '2026-11-30T20:00:00.000' });
    expect(withKnownDates([{ ...base, eventID: 'new', start: null, end: null }], known)[0]).toMatchObject({ start: null, end: null });
  });
});

describe('enrichRaidHour', () => {
  const rawRaids = [
    {
      eventID: 'mega-skarmory',
      name: 'Mega Skarmory in Mega Raids',
      eventType: 'raid-battles',
      heading: 'Raid Battles',
      link: '',
      image: '',
      start: '2026-12-16T06:00:00.000',
      end: '2026-12-22T22:00:00.000',
      extraData: { raidbattles: { bosses: [{ name: 'Mega Skarmory', image: 'https://cdn/pm227.fMEGA.icon.png', canBeShiny: true }] } },
    },
    {
      eventID: 'ho-oh-raids',
      name: 'Ho-Oh in 5-star Raid Battles',
      eventType: 'raid-battles',
      heading: 'Raid Battles',
      link: '',
      image: '',
      start: '2026-12-16T06:00:00.000',
      end: '2026-12-22T22:00:00.000',
      extraData: { raidbattles: { bosses: [{ name: 'Ho-Oh', image: 'https://cdn/pm250.icon.png', canBeShiny: true }] } },
    },
    {
      eventID: 'forces-raids',
      name: 'Tornadus (Therian Forme), Thundurus (Therian Forme), and Landorus (Therian Forme) in 5-star Raid Battles',
      eventType: 'raid-battles',
      heading: 'Raid Battles',
      link: '',
      image: '',
      start: '2026-12-30T06:00:00.000',
      end: '2027-01-05T22:00:00.000',
      extraData: {
        raidbattles: {
          bosses: [
            { name: 'Tornadus (Therian Forme)', image: 'https://cdn/pm641.fTHERIAN.icon.png', canBeShiny: true },
            { name: 'Thundurus (Therian Forme)', image: 'https://cdn/pm642.fTHERIAN.icon.png', canBeShiny: true },
            { name: 'Landorus (Therian Forme)', image: 'https://cdn/pm645.fTHERIAN.icon.png', canBeShiny: true },
          ],
        },
      },
    },
    {
      eventID: 'deoxys-raids',
      name: 'Deoxys in 5-star Raid Battles',
      eventType: 'raid-battles',
      heading: 'Raid Battles',
      link: '',
      image: '',
      start: '2026-11-24T06:00:00.000',
      end: '2026-12-01T22:00:00.000',
      extraData: {
        raidbattles: {
          bosses: [
            { name: 'Deoxys (Normal Forme)', image: 'https://cdn/pm386.icon.png', canBeShiny: true },
            { name: 'Deoxys (Attack Forme)', image: 'https://cdn/pm386.fATTACK.icon.png', canBeShiny: true },
          ],
        },
      },
    },
  ];

  it('fills Raid Hour boss sprites and 5-Star group from the matching raid-battles rotation', () => {
    const hoOh = parseEventHtml(
      '<div class="event-description"><p>A Raid Hour featuring Ho-Oh is scheduled from 6:00 p.m. to 7:00 p.m. local time.</p></div><footer></footer>',
      baseEvent({ eventID: 'raidhour20261216', eventType: 'raid-hour', name: 'Ho-Oh Raid Hour', start: '2026-12-16T18:00:00.000', end: '2026-12-16T19:00:00.000' }),
    );
    const enriched = enrichRaidHour(hoOh, rawRaids);
    expect(enriched.featured).toEqual([{ name: 'Ho-Oh', image: 'https://cdn/pm250.icon.png', canBeShiny: true }]);
    expect(enriched.raidGroups).toEqual([{ label: '5-Star Raids', mons: [{ name: 'Ho-Oh', image: 'https://cdn/pm250.icon.png', canBeShiny: true }] }]);
  });

  it('handles multi-boss Therian Formes, multi-form Deoxys, species fallback, and leaves Unannounced empty', () => {
    const trio = enrichRaidHour(
      parseEventHtml('', baseEvent({ eventType: 'raid-hour', name: 'Tornadus (Therian Forme), Thundurus (Therian Forme), and Landorus (Therian Forme) Raid Hour', start: '2026-12-30T18:00:00.000', end: '2026-12-30T19:00:00.000' })),
      rawRaids,
    );
    expect(trio.featured.map((m) => m.name)).toEqual([
      'Tornadus (Therian Forme)',
      'Thundurus (Therian Forme)',
      'Landorus (Therian Forme)',
    ]);

    const deoxys = enrichRaidHour(
      parseEventHtml('', baseEvent({ eventType: 'raid-hour', name: 'Deoxys (Normal, Defense, Attack, and Speed Formes) Raid Hour', start: '2026-11-25T18:00:00.000', end: '2026-11-25T19:00:00.000' })),
      rawRaids,
    );
    expect(deoxys.featured.map((m) => m.name)).toEqual(['Deoxys (Normal Forme)', 'Deoxys (Attack Forme)']);

    const fallback = enrichRaidHour(
      parseEventHtml('', baseEvent({ eventType: 'raid-hour', name: 'Regidrago Raid Hour', start: '2026-12-02T18:00:00.000', end: '2026-12-02T19:00:00.000' })),
      rawRaids,
      new Map([['regidrago', { dex: 895, image: 'https://cdn/pm895.icon.png' }]]),
    );
    expect(fallback.featured).toEqual([{ name: 'Regidrago', image: 'https://cdn/pm895.icon.png', canBeShiny: false }]);

    const unannounced = enrichRaidHour(
      parseEventHtml('', baseEvent({ eventType: 'raid-hour', name: 'Unannounced Raid Hour', start: '2026-12-09T18:00:00.000', end: '2026-12-09T19:00:00.000' })),
      rawRaids,
    );
    expect(unannounced.featured).toEqual([]);
    expect(unannounced.raidGroups).toEqual([]);
  });
});

describe('Minior Showers Core wild-spawn resolution', () => {
  it('replaces Meteor Form wild spawns with debut and returning Cores while skipping explicitly excluded ones', () => {
    const html = `<div class="event-description">
      <p>Explore by starlight during Minior Showers: Geminids 2026.</p>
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
      <p><strong>Minior (Yellow Core)</strong> may also appear in the wild during the Geminids. <strong>Minior (Green Core)</strong> is another possibility, and its availability remains unconfirmed.</p>
    </div><footer></footer>`;
    const ev = parseEventHtml(html, baseEvent({ eventID: 'minior-showers-geminids-2026', name: 'Minior Showers: Geminids 2026' }));
    expect(ev.spawnGroups).toHaveLength(1);
    expect(ev.spawnGroups[0]!.mons).toEqual([
      { name: 'Minior (Red Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_007_uk_n_00000000_f_n.png', canBeShiny: false },
      { name: 'Minior (Blue Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_011_uk_n_00000000_f_n.png', canBeShiny: false },
      { name: 'Minior (Yellow Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_009_uk_n_00000000_f_n.png', canBeShiny: false },
      { name: 'Minior (Green Core)', image: 'https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_010_uk_n_00000000_f_n.png', canBeShiny: false },
    ]);
  });

  it('keeps Meteor Form Minior untouched when no Core forms are revealed yet', () => {
    const html = `<div class="event-description">
      <h2 id="spawns" class="event-section-header spawns">Spawns</h2>
      <ul class="pkmn-list-flex">
        <li class="pkmn-list-item"><img src="https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_000_uk_n_00000000_f_n.png" /><div class="pkmn-name">Minior (Meteor Form)</div></li>
      </ul>
    </div><footer></footer>`;
    const ev = parseEventHtml(html, baseEvent({ eventID: 'minior-showers-quadrantids-2027', name: 'Minior Showers: Quadrantids 2027' }));
    expect(ev.spawnGroups[0]!.mons.map((m) => m.name)).toEqual(['Minior (Meteor Form)']);
  });
});
