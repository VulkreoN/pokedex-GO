import { recordSource } from '../lib/health.js';

/**
 * What appears during Leek Duck's events (their "Spawns" and "Featured Pokémon" sections), and what the event puts
 * in raids, eggs, field research and Team GO Rocket's hands: ScrapedDuck only lists spawns for Community Days and
 * Spotlight Hours. Current events and those starting within three weeks; each page is read at most once an hour.
 */

export interface EventMon {
  name: string;
  image: string;
  canBeShiny: boolean;
}
export interface EventSpawns {
  eventID: string;
  name: string;
  link: string;
  image: string;
  start: string | null;
  end: string | null;
  eventType: string;
  featured: EventMon[];
  spawns: EventMon[];
  raids: EventMon[];
  eggs: EventMon[];
  research: EventMon[];
  rocket: EventMon[];
}
type PageMons = Pick<EventSpawns, 'featured' | 'spawns' | 'raids' | 'eggs' | 'research' | 'rocket'>;

/** The weekly rotations and passes have their own pages elsewhere (Raids tab, GO Pass…): their pages are not read. */
const NOT_READ = new Set(['raid-battles', 'raid-hour', 'go-battle-league', 'season', 'go-pass', 'max-mondays', 'max-battles', 'pokemon-go-tour-paid', 'timed-research', 'research', 'pokestop-showcase']);

interface LiveEvent {
  eventID: string;
  name: string;
  eventType: string;
  link: string;
  image: string;
  start: string | null;
  end: string | null;
  extraData?: { generic?: { hasSpawns?: boolean } };
}

const UA = { 'user-agent': 'Mozilla/5.0 (compatible; mydexpogo/1.0)' };
const MAX_PAGES = 200;
const pages = new Map<string, { at: number } & PageMons>();
const pagesInFlight = new Map<string, Promise<PageMons>>();
let list: { at: number; events: EventSpawns[] } | null = null;

/** Admin: read the event pages again on the next request. */
export function resetEventSpawnsCache() {
  pages.clear();
  list = null;
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&quot;/g, '"').trim();

const MINIOR_CORES: Record<string, { label: string; code: string }> = {
  red: { label: 'Red', code: '007' },
  orange: { label: 'Orange', code: '008' },
  yellow: { label: 'Yellow', code: '009' },
  green: { label: 'Green', code: '010' },
  blue: { label: 'Blue', code: '011' },
  indigo: { label: 'Indigo', code: '012' },
  violet: { label: 'Violet', code: '013' },
};
const MINIOR_CODE_TO_COLOR: Record<string, string> = Object.fromEntries(
  Object.entries(MINIOR_CORES).map(([color, info]) => [info.code, color]),
);
const MINIOR_CORE_NAME_RE = /\bMinior\s*\((Red|Orange|Yellow|Green|Blue|Indigo|Violet)\s+Core\)/gi;
const EXCLUDED_SENTENCE_RE =
  /\b(?:not\s+available|won['’]t\s+appear|will\s+not\s+appear|cannot\s+be\s+encountered|will\s+not\s+be\s+available)\b/i;

function miniorCoreColorOf(mon: Pick<EventMon, 'name' | 'image'>): string | null {
  const byName = /\bMinior\s*\((Red|Orange|Yellow|Green|Blue|Indigo|Violet)\s+Core\)/i.exec(mon.name);
  if (byName) return byName[1]!.toLowerCase();
  const byCapture = /poke_capture_0774_(00[7-9]|01[0-3])_/i.exec(mon.image);
  if (byCapture) return MINIOR_CODE_TO_COLOR[byCapture[1]!] ?? null;
  const byPm = /\/pm774\.f(RED|ORANGE|YELLOW|GREEN|BLUE|INDIGO|VIOLET)\./i.exec(mon.image);
  if (byPm) return byPm[1]!.toLowerCase();
  return null;
}

/** True when a live spawn entry is an unspecified Minior shell (Meteor Form or plain Minior). */
export function isGenericMinior(mon: Pick<EventMon, 'name' | 'image'>): boolean {
  if (miniorCoreColorOf(mon)) return false;
  return (
    /^Minior(?:\s*\(Meteor(?:\s+Form)?\))?$/i.test(mon.name.trim()) ||
    /poke_capture_0774_000_/i.test(mon.image) ||
    /\/pm774(?:\.fMETEOR)?(?:\.s)?\.icon\.png(?:$|[?#])/i.test(mon.image)
  );
}

/** True when a debut blurb explicitly limits the debut to non-wild sources (raids, eggs, or research only). */
export function isNonWildDebutText(text: string): boolean {
  return (
    /\b(?:in|from)\s+(?:\w+-star\s+)?raids?\b|\b(?:in|from)\s+\d+-?km\s+eggs?\b|\b(?:in|from)\s+(?:field|timed|special)\s+research\b/i.test(text) &&
    !/\b(?:wild|hemisphere)\b/i.test(text)
  );
}

function miniorCoreIconUrl(color: string): string {
  const code = MINIOR_CORES[color]!.code;
  return `https://cdn.leekduck.com/assets/img/pokemon_icons/poke_capture_0774_${code}_uk_n_00000000_f_n.png`;
}

function htmlToPlainLines(raw: string): string {
  return decode(
    raw
      .replace(/<\/?(?:p|div|li|br|h[1-6]|tr)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/[ \t]+/g, ' '),
  );
}

/**
 * Collects Minior Core forms mentioned on a Minior Shower page (debut pictures first, then
 * Core mentions in debut/spawn prose, ignoring only explicitly excluded sentences like "will not appear").
 */
export function extractConfirmedMiniorCores(debutMons: EventMon[], proseTexts: string[]): EventMon[] {
  const byColor = new Map<string, EventMon>();
  for (const m of debutMons) {
    const color = miniorCoreColorOf(m);
    if (!color || byColor.has(color)) continue;
    const info = MINIOR_CORES[color]!;
    byColor.set(color, { name: `Minior (${info.label} Core)`, image: m.image, canBeShiny: m.canBeShiny });
  }
  for (const raw of proseTexts) {
    if (!raw) continue;
    const plain = htmlToPlainLines(raw);
    for (const chunk of plain.split(/(?<=[.!?])\s+|\n+/)) {
      const sentence = chunk.trim();
      if (!sentence || EXCLUDED_SENTENCE_RE.test(sentence)) continue;
      for (const m of sentence.matchAll(MINIOR_CORE_NAME_RE)) {
        const color = m[1]!.toLowerCase();
        if (byColor.has(color)) continue;
        const info = MINIOR_CORES[color]!;
        byColor.set(color, { name: `Minior (${info.label} Core)`, image: miniorCoreIconUrl(color), canBeShiny: false });
      }
    }
  }
  return [...byColor.values()];
}

/**
 * Replaces generic `Minior (Meteor Form)` wild spawn entries with the event's confirmed Core forms.
 * Keeps `Minior (Meteor Form)` intact when no confirmed Core is known yet (unrevealed future showers).
 */
export function expandMiniorSpawns<T extends EventMon>(mons: T[], cores: EventMon[]): T[] {
  if (!cores.length || !mons.some(isGenericMinior)) return mons;
  const seen = new Set<string>();
  for (const m of mons) {
    const c = miniorCoreColorOf(m);
    if (c) seen.add(c);
  }
  const out: T[] = [];
  for (const m of mons) {
    if (!isGenericMinior(m)) {
      out.push(m);
      continue;
    }
    for (const core of cores) {
      const c = miniorCoreColorOf(core);
      if (c && seen.has(c)) continue;
      if (c) seen.add(c);
      out.push({ ...m, name: core.name, image: core.image, canBeShiny: m.canBeShiny || core.canBeShiny });
    }
  }
  return out;
}

/** Reads an event page's wild spawns and expands Meteor Form Minior into its confirmed Core forms when known. */
export function resolvePageSpawns(html: string): EventMon[] {
  const spawns = sectionMons(html, /^(?:spawns|wild-encounters|habitats|incense)$/);
  if (!spawns.some(isGenericMinior)) return spawns;
  const debutBodies = sectionBodies(html, /debut/).filter((b) => !isNonWildDebutText(htmlToPlainLines(b)));
  const debutMons: EventMon[] = [];
  for (const b of debutBodies) readMons(b, debutMons);
  const spawnBodies = sectionBodies(html, /^(?:spawns|wild-encounters|habitats|incense)$/);
  const cores = extractConfirmedMiniorCores(debutMons, [...debutBodies, ...spawnBodies]);
  return expandMiniorSpawns(spawns, cores);
}

/**
 * The Pokémon of one section of the page: from its <h2 id="…"> to the next <h2>; or of every section whose id
 * matches. A top-level section ("Spawns", "Raids": class event-section-header) runs on to the next top-level one,
 * its sub-headings included ("Spawns" then "Wild encounters").
 */
export function sectionMons(html: string, id: string | RegExp): EventMon[] {
  const out: EventMon[] = [];
  readMons(sectionBodies(html, id).join(''), out);
  return out;
}

function sectionBodies(html: string, id: string | RegExp): string[] {
  const bodies: string[] = [];
  const re = new RegExp(`<h2([^>]*)id="(${typeof id === 'string' ? id : '[^"]*'})"([^>]*)>`, 'g');
  for (const m of html.matchAll(re)) {
    if (id instanceof RegExp && !id.test(m[2]!)) continue;
    const top = /event-section-header/.test(m[1]! + m[3]!);
    const rest = html.slice(m.index! + m[0].length);
    const end = rest.search(top ? /<h2[^>]*class="[^"]*event-section-header/ : /<h2[\s>]/);
    bodies.push(end < 0 ? rest : rest.slice(0, end));
  }
  return bodies;
}

/** Pokémon listed in a page's Spawns block that could not be read: Leek Duck's markup changed. */
export function unreadSpawns(html: string, read: EventMon[]): boolean {
  return !read.length && sectionBodies(html, 'spawns').some((b) => b.includes('pkmn-list-item'));
}

function readMons(body: string, out: EventMon[]) {
  for (const item of body.split('class="pkmn-list-item"').slice(1)) {
    const image = /<img[^>]+src="([^"]+)"/.exec(item)?.[1];
    const name = /class="pkmn-name">([^<]*)</.exec(item)?.[1] ?? /alt="([^"]*)"/.exec(item)?.[1];
    if (!image || !name) continue;
    if (!out.some((m) => m.image === image)) out.push({ name: decode(name), image, canBeShiny: /pokemon-cutout-shiny|shiny-icon/.test(item) });
  }
  return out;
}

async function pageOf(link: string): Promise<PageMons> {
  if (!/^https:\/\/(?:www\.)?leekduck\.com\//i.test(link)) return { featured: [], spawns: [], raids: [], eggs: [], research: [], rocket: [] };
  const hit = pages.get(link);
  if (hit && Date.now() - hit.at < 3600_000) return hit;
  let pending = pagesInFlight.get(link);
  if (!pending) {
    pending = (async () => {
      const res = await fetch(link, { headers: UA, signal: AbortSignal.timeout(15_000) }).catch((e) => {
        recordSource('eventPages', e);
        throw e;
      });
      // One missing page is that event's business (Leek Duck renamed it); a server error is the source's.
      if (!res.ok) {
        if (res.status >= 500 || res.status === 403 || res.status === 429) recordSource('eventPages', new Error(`HTTP ${res.status} on ${link}`));
        throw new Error(`event page: HTTP ${res.status}`);
      }
      const html = await res.text();
      const parsed = {
        at: Date.now(),
        featured: sectionMons(html, 'featured-pokémon'),
        spawns: resolvePageSpawns(html),
        raids: sectionMons(html, 'raids'),
        eggs: sectionMons(html, /egg|hatch/),
        research: sectionMons(html, /field-research/),
        rocket: sectionMons(html, /rocket|^shadow-pokémon$/),
      };
      // Pokémon in the Spawns block but none read: Leek Duck's markup probably changed. (A Spawns block with words
      // only, like a season's "explore to find out", is not one.)
      if (unreadSpawns(html, parsed.spawns)) {
        console.warn(`event spawns: nothing read on ${link}, markup changed?`);
        recordSource('eventPages', new Error(`Pokémon listed but none read on ${link}, markup changed?`));
      } else recordSource('eventPages');
      pages.delete(link);
      pages.set(link, parsed);
      while (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value!);
      return parsed;
    })().finally(() => pagesInFlight.delete(link));
    pagesInFlight.set(link, pending);
  }
  return pending;
}

export async function getEventSpawns(): Promise<EventSpawns[]> {
  if (list && Date.now() - list.at < 3600_000) return list.events;
  const res = await fetch('https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json', { headers: UA, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`events: HTTP ${res.status}`);
  const events = (await res.json()) as LiveEvent[];
  const now = Date.now();
  const soon = now + 21 * 86400_000;
  const wanted = events.filter((e) => {
    if (!e.link || (!e.extraData?.generic?.hasSpawns && NOT_READ.has(e.eventType))) return false;
    const start = e.start ? new Date(e.start).getTime() : now;
    const end = e.end ? new Date(e.end).getTime() : Infinity;
    return end >= now && start <= soon;
  });
  const out: EventSpawns[] = [];
  // A few pages at a time, politely.
  for (let i = 0; i < wanted.length; i += 3) {
    const batch = await Promise.all(
      wanted.slice(i, i + 3).map(async (e) => {
        try {
          const p = await pageOf(e.link);
          const { featured, spawns, raids, eggs, research, rocket } = p;
          return { eventID: e.eventID, name: e.name, eventType: e.eventType, link: e.link, image: e.image, start: e.start, end: e.end, featured, spawns, raids, eggs, research, rocket };
        } catch {
          return null;
        }
      }),
    );
    for (const b of batch) if (b && [b.featured, b.spawns, b.raids, b.eggs, b.research, b.rocket].some((l) => l.length)) out.push(b);
  }
  out.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
  list = { at: Date.now(), events: out };
  return out;
}
