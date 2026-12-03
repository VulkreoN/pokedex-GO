import { describe, expect, it } from 'vitest';
import { announcedBosses, currentRaidBosses, dedupeEventPlaceholders, dexFromImage, formatHours, raidSchedule, withRichEvents, type GameEvent, type RaidBoss } from './live.js';

const boss = (tier: string, name: string, dex: string): RaidBoss => ({
  tier, name, image: `https://cdn/pm${dex}.icon.png`, canBeShiny: true,
  combatPower: { normal: { min: 1, max: 2 }, boosted: { min: 3, max: 4 } }, types: [], boostedWeather: [],
});
const event = (name: string, start: string | null, end: string | null, bosses: [string, string][], type = 'raid-battles'): GameEvent => ({
  eventID: name, name, eventType: type, heading: '', link: '', image: '', start, end,
  extraData: { raidbattles: { bosses: bosses.map(([n, d]) => ({ name: n, image: `https://cdn/pm${d}.icon.png`, canBeShiny: true })) } },
});
const now = Date.parse('2026-11-25T12:00:00');

describe('raids on a change day', () => {
  // Leek Duck's list still has last week's 5-star and Mega bosses; the announcements are this week's.
  const raids = [boss('5-Star Raids', 'Cresselia', '488'), boss('5-Star Raids', 'Darkrai', '491'), boss('Mega Raids', 'Mega Beedrill', '15.fMEGA'), boss('Mega Raids', 'Mega Banette', '354.fMEGA'), boss('3-Star Raids', 'Espeon', '196'), boss('5-Star Raids', 'Shadow Tornadus (Incarnate)', '641.fINCARNATE')];
  const events = [
    event('Cresselia and Darkrai in 5-star Raid Battles', null, null, []), // over: Leek Duck cleared its dates
    event('Mega Banette in Mega Raids', null, null, [['Mega Banette', '354.fMEGA']]),
    event('Deoxys in 5-star Raid Battles', '2026-11-25T06:00:00', '2026-12-01T22:00:00', [['Deoxys', '410']]),
    event('Mega Metagross in Mega Raids', '2026-11-25T06:00:00', '2026-12-01T22:00:00', [['Mega Metagross', '376.fMEGA']]),
    event('Shadow Tornadus (Incarnate Forme) in Shadow Raids', '2026-11-16T06:00:00', '2026-12-01T22:00:00', [['Tornadus (Incarnate)', '641.fINCARNATE']]),
    event('Deoxys Raid Hour', '2026-11-25T18:00:00', '2026-11-25T19:00:00', [], 'raid-hour'),
    event('Regidrago in 5-star Raid Battles', '2026-12-02T06:00:00', '2026-12-08T22:00:00', [['Regidrago', '895']]),
  ];

  it("this week's bosses only, the list's CP kept where it has them", () => {
    const bosses = currentRaidBosses(raids, events, now);
    expect(bosses.map((b) => `${b.tier} ${b.name}`)).toEqual(['5 Deoxys', 'shadow5 Shadow Tornadus (Incarnate)', 'mega Mega Metagross', 'mega Mega Beedrill', '3 Espeon']);
    expect(bosses.find((b) => b.tier === 'shadow5')!.combatPower).toBeTruthy(); // from the list
    expect(bosses.find((b) => b.tier === '5')!.combatPower).toBeUndefined(); // the page works it out
    expect(bosses.find((b) => b.tier === '5')!.end).toBe('2026-12-01T22:00:00');
  });

  it('Raid Hours apart, and the next weeks', () => {
    const s = raidSchedule(events, now);
    expect(s.moments.map((e) => e.name)).toEqual(['Deoxys Raid Hour']);
    expect(s.next.map((e) => e.name)).toEqual(['Regidrago in 5-star Raid Battles']);
  });
});

describe('a Raid Day whose page was renamed (Clone Special Raid Day)', () => {
  const mon = (name: string, dex: string) => ({ name, image: `https://cdn/pm${dex}.icon.png`, canBeShiny: false });
  const feed: GameEvent = { eventID: 'raid-day-december-2026', name: 'Raid Day', eventType: 'raid-day', heading: 'Raid Day', link: 'https://leekduck.com/events/raid-day-december-2026/', image: '', start: '2026-12-19T14:00:00', end: '2026-12-19T17:00:00' };
  const rich = [{
    eventID: 'raid-day-december-2026', name: 'Clone Special Raid Day', link: 'https://leekduck.com/events/clone-special-raid-day-2026/',
    raidGroups: [
      { label: '3-Star Raids', mons: [mon('Charizard', '6.cCOPY_2019')], hours: { from: '06:00', to: '21:00', except: { from: '14:00', to: '17:00' } } },
      { label: '5-Star Raids', mons: [mon('Armored Mewtwo', '150.fA')], hours: { from: '14:00', to: '17:00' } },
    ],
  }];
  const [e] = withRichEvents([feed], rich);

  it('takes the real name, link and bosses from the server', () => {
    expect(e!.name).toBe('Clone Special Raid Day');
    expect(e!.link).toBe('https://leekduck.com/events/clone-special-raid-day-2026/');
    expect(announcedBosses(e!).map((b) => `${b.tierLabel} ${b.name}`)).toEqual(['3-Star Raids Charizard', '5-Star Raids Armored Mewtwo']);
  });

  it('shows its bosses among the next ones while more than two weeks away', () => {
    expect(raidSchedule([e!], Date.parse('2026-11-30T12:00:00')).next.map((x) => x.name)).toEqual(['Clone Special Raid Day']);
    expect(raidSchedule([e!], Date.parse('2026-12-10T12:00:00')).moments.map((x) => x.name)).toEqual(['Clone Special Raid Day']);
  });

  it('fills the raids of its levels, each group at its own hours', () => {
    const list = [boss('5-Star Raids', 'Regidrago', '895'), boss('3-Star Raids', 'Espeon', '196'), boss('1-Star Raids', 'Shinx', '403')];
    const at = (t: string) => currentRaidBosses(list, [e!], Date.parse(`2026-12-19T${t}:00`)).map((b) => `${b.tier} ${b.name}`);
    // Morning: the clones, not Mewtwo yet.
    expect(at('10:00')).toEqual(['5 Regidrago', '3 Charizard', '1 Shinx']);
    expect(currentRaidBosses(list, [e!], Date.parse('2026-12-19T10:00:00')).find((b) => b.name === 'Charizard')!.end).toBe('2026-12-19T14:00:00');
    // 2–5 p.m.: Armored Mewtwo only, the clones are away.
    expect(at('15:00')).toEqual(['5 Armored Mewtwo', '3 Espeon', '1 Shinx']);
    // Evening: the clones again until 9 p.m., then the usual list.
    expect(at('18:00')).toEqual(['5 Regidrago', '3 Charizard', '1 Shinx']);
    expect(at('22:00')).toEqual(['5 Regidrago', '3 Espeon', '1 Shinx']);
  });

  it('writes the hours short', () => {
    expect(formatHours({ from: '06:00', to: '21:00', except: { from: '14:00', to: '17:00' } }, 'fr')).toBe('6h–21h, sauf 14h–17h');
    expect(formatHours({ from: '14:00', to: '17:30' }, 'en')).toBe('2 p.m.–5:30 p.m.');
    expect(formatHours({ from: '10:00', to: '11:00', extra: [{ from: '14:00', to: '15:00' }] }, 'fr')).toBe('10h–11h · 14h–15h');
    expect(formatHours({ from: '10:00', to: '11:00', extra: [{ from: '14:00', to: '15:00' }] }, 'en')).toBe('10 a.m.–11 a.m. · 2 p.m.–3 p.m.');
  });

  it('does not double while the feed has the new page and the server still the old one', () => {
    const renamed: GameEvent = { ...feed, eventID: 'clone-special-raid-day-2026', name: 'Clone Special Raid Day' };
    const merged = withRichEvents([{ ...feed, archived: true }, renamed], rich);
    expect(dedupeEventPlaceholders(merged).map((x) => x.eventID)).toEqual(['clone-special-raid-day-2026']);
    expect(raidSchedule(merged, Date.parse('2026-11-30T12:00:00')).next).toEqual([]);
  });

  it('does not double once the feed has the new page and the archive the old one', () => {
    const renamed: GameEvent = { ...feed, eventID: 'clone-special-raid-day-2026', name: 'Clone Special Raid Day' };
    expect(dedupeEventPlaceholders([{ ...feed, archived: true }, renamed]).map((x) => x.eventID)).toEqual(['clone-special-raid-day-2026']);
  });
});

it("reads the Pokémon of Leek Duck's clone pictures", () => {
  expect(dexFromImage('https://cdn.leekduck.com/assets/img/pokemon_icons/pokemon_icon_pm0003_00_pgo_copy2019.png')).toBe(3);
  expect(dexFromImage('https://cdn.leekduck.com/assets/img/pokemon_icons/pokemon_icon_pm0150_00_pgo_a.png')).toBe(150);
  expect(dexFromImage('https://x/pokemon_icon_025_00.png')).toBe(25);
});
