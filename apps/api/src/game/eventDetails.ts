/**
 * Rich event details scraped from ScrapedDuck events.json + Leek Duck event pages:
 * bonuses (free, GO Pass milestones, ticket), highlights (debuts, new shinies, special backgrounds,
 * new moves, Super Max, limited-time evolutions), spawns (including dated sub-groups), tiered raids
 * (1★/3★/5★/Mega/Shadow), eggs by distance, field research, moves, GO Pass and event ticket rewards.
 * Cached for 1 hour per page and for the full list; resettable from the admin panel.
 */
import type {
  EventBonusItem,
  EventDetailMon,
  EventHours,
  EventHighlight,
  EventMonGroup,
  EventMoveEntry,
  EventPaidOffer,
  EventTemplateKind,
  ResearchLine,
  ResearchReward,
  ResearchStep,
  RichGameEvent,
} from '@mydexpogo/shared';
import { tracked } from '../lib/health.js';
import {
  expandMiniorSpawns,
  extractConfirmedMiniorCores,
  isGenericMinior,
  isNonWildDebutText,
} from './eventSpawns.js';
import {
  getRegionalEvents,
  mergeRegionalEvents,
  resetRegionalEventsCache,
  type SpeciesSpriteLookup,
} from './regionalEvents.js';

interface LiveEvent {
  eventID: string;
  name: string;
  eventType: string;
  heading: string;
  link: string;
  image: string;
  start: string | null;
  end: string | null;
  extraData?: {
    generic?: { hasSpawns?: boolean; hasFieldResearchTasks?: boolean };
    raidbattles?: { bosses?: { name: string; image: string; canBeShiny?: boolean }[]; shinies?: { name: string; image: string }[] };
    spotlight?: { name: string; canBeShiny: boolean; image: string; bonus: string; list?: { name: string; image: string; canBeShiny?: boolean }[] };
    communityday?: {
      spawns?: { name: string; image: string; canBeShiny?: boolean }[];
      bonuses?: { text: string; image?: string }[];
      shinies?: { name: string; image: string }[];
    };
  };
}

/** Routine rotations that already have dedicated tabs (Raids, GBL) or noise without event content. */
const SKIP_TYPES = new Set(['raid-battles', 'go-battle-league', 'pokestop-showcase', 'season']);
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; mydexpogo/1.0)' };
const CACHE_MS = 3600_000;
const MAX_PAGE_CACHE = 200;

const pageCache = new Map<string, { at: number; event: Omit<RichGameEvent, 'eventID' | 'name' | 'eventType' | 'heading' | 'template' | 'link' | 'image' | 'start' | 'end'> }>();
const pageInFlight = new Map<string, Promise<Omit<RichGameEvent, 'eventID' | 'name' | 'eventType' | 'heading' | 'template' | 'link' | 'image' | 'start' | 'end'>>>();
let listCache: { at: number; events: RichGameEvent[] } | null = null;
let rawEventsCache: { at: number; events: LiveEvent[] } | null = null;

export function resetEventDetailsCache() {
  pageCache.clear();
  pageInFlight.clear();
  listCache = null;
  rawEventsCache = null;
  resetRegionalEventsCache();
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;|&#8217;|&apos;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&mdash;|&#8212;/g, '—')
    .replace(/&minus;|&#8722;/g, '−')
    .replace(/&times;|&#215;/g, '×')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

const stripTags = (s: string) => decode(s.replace(/<[^>]+>/g, ' '));

const isBoilerplate = (s: string) =>
  !s ||
  s.length < 4 ||
  /Hey, I’m LeekDuck|Hey, I'm LeekDuck|Source:\s*Official|Tickets can be gifted|non-refundable|subject to applicable law|cannot be purchased with PokéCoins|equivalent pricing tier|Tasks have not yet been announced|full rank-by-rank reward list|Available until/i.test(s);

export function templateOf(e: Pick<LiveEvent, 'eventType' | 'name'>): EventTemplateKind {
  if (e.eventType === 'community-day') return 'community_day';
  if (e.eventType === 'pokemon-spotlight-hour') return 'spotlight';
  if (e.eventType === 'raid-day' || e.eventType === 'raid-battles' || e.eventType === 'raid-hour') return 'raid_day';
  if (e.eventType === 'max-battles' || e.eventType === 'max-mondays' || /gigantamax|dynamax|max battle/i.test(e.name)) return 'max';
  return 'event';
}

function resolveAssetUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `https://leekduck.com${s}`;
  return s;
}

function readMons(body: string): EventDetailMon[] {
  const out: EventDetailMon[] = [];
  const plainSection = stripTags(body);
  // Detect Dusk Form Rockruff even when Leek Duck reuses the base pm744 icon and notes Dusk Form in the section prose.
  const duskRockruffNote = /dusk form\s+(?:lycanroc|rockruff)|rockruff.*dusk form/i.test(plainSection);
  for (const item of body.split('class="pkmn-list-item"').slice(1)) {
    const image = resolveAssetUrl(/<img[^>]+src="([^"]+)"/.exec(item)?.[1]);
    const rawName = /class="pkmn-name">([^<]*)</.exec(item)?.[1] ?? /alt="([^"]*)"/.exec(item)?.[1];
    if (!image || !rawName) continue;
    let name = decode(rawName);
    if (duskRockruffNote && /^Rockruff$/i.test(name)) {
      name = 'Rockruff (Dusk Form)';
    }
    if (!out.some((m) => m.image === image && m.name === name)) {
      out.push({ name, image, canBeShiny: /pokemon-cutout-shiny|shiny-icon/.test(item) });
    }
  }
  return out;
}

function readBonuses(body: string, defaultGroup?: string, paid = false): EventBonusItem[] {
  const out: EventBonusItem[] = [];
  // Track inline time-window intros like "The following bonuses will be active on Dec 5 from 12:00 a.m. to 5:00 p.m."
  const chunks = body.split(/(?=class="bonus-item")/);
  let windowGroup = defaultGroup;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    if (i === 0) {
      const m = /active[^<\n]*?from\s+([^\n<]+?(?:local time|PST|UTC))/i.exec(stripTags(c));
      if (m && !defaultGroup) windowGroup = m[1]!.replace(/\s+local time/i, '').trim();
      continue;
    }
    const img = resolveAssetUrl(/<img[^>]+src="([^"]+)"/.exec(c)?.[1]);
    const txt = /class="bonus-text"[^>]*>([\s\S]*?)<\/div>/.exec(c)?.[1];
    if (txt) {
      const clean = stripTags(txt);
      if (clean) {
        const isDeluxe = /^GO Pass Deluxe:/i.test(clean);
        out.push({
          text: clean,
          ...(img && !img.endsWith('/none.png') ? { image: img } : {}),
          ...(windowGroup ? { group: windowGroup } : {}),
          ...(paid || isDeluxe ? { paid: true } : {}),
        });
      }
    }
    // Check if the tail after this bonus item introduces a new time-window block for subsequent bonuses.
    const afterEnd = c.indexOf('</div>');
    if (afterEnd > 0) {
      const tail = stripTags(c.slice(afterEnd));
      const m = /following bonus(?:es)? will be active[^<\n]*?from\s+([^\n<]+?(?:local time|PST|UTC))/i.exec(tail);
      if (m) windowGroup = m[1]!.replace(/\s+local time/i, '').trim();
    }
  }
  return out;
}

function readBullets(body: string): string[] {
  return [...body.matchAll(/<li(?:\s+class="(?!pkmn-list-item)[^"]*")?>([\s\S]*?)<\/li>/g)]
    .map((m) => stripTags(m[1]!))
    .filter((s) => s.length > 1 && s.length < 180 && !/^and (even )?more!?$|^additional rewards$/i.test(s) && !isBoilerplate(s));
}

function readParagraphs(body: string): string[] {
  return [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
    .map((m) => stripTags(m[1]!))
    .filter((s) => s.length > 6 && s.length < 280 && !isBoilerplate(s));
}

/**
 * Extracts a concise sub-group label (plus optional rotating hours & ticket-only flag) from the prose immediately
 * preceding a `<ul class="pkmn-list-flex">` (e.g. Community Day Saturday vs Sunday blocks, GO Tour rotating hourly
 * habitats, "Saturday only" / "Sunday only" raid splits, "last 10 minutes of each hour", or rare/ticketed spawns).
 */
function labelFromPreamble(
  preambleHtml: string,
  activeDay: string | null,
): { label: string | null; nextDay: string | null; hours?: EventHours; paid?: boolean } {
  const candidates: { tag: string; txt: string }[] = [];
  for (const m of preambleHtml.matchAll(/<(h4|strong|p)[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const txt = stripTags(m[2]!);
    if (txt) candidates.push({ tag: m[1]!.toLowerCase(), txt });
  }
  const fullText = candidates.map((c) => c.txt).join(' ');
  const paid = /\b(?:ticket[-\s]?hold(?:ing|ers?)|event\s+ticket|paid\s+ticket)\b/i.test(fullText) || undefined;
  const multiHours = readHours(fullText);

  // Explicit <h4> sub-heading (e.g. GO Tour habitat "Masterful Training Ground" followed by its hours paragraph).
  for (let i = candidates.length - 1; i >= 0; i--) {
    const { tag, txt } = candidates[i]!;
    if (tag === 'h4' && txt.length <= 60 && !/shiny|background/i.test(txt)) {
      return {
        label: txt.replace(/[:.]+$/, '').trim(),
        nextDay: activeDay,
        ...(multiHours ? { hours: multiHours } : {}),
        ...(paid ? { paid: true } : {}),
      };
    }
  }

  // Check most recent strong/paragraph first.
  for (let i = candidates.length - 1; i >= 0; i--) {
    const { txt } = candidates[i]!;
    // "During the last 10 minutes of each hour..."
    if (/last\s+\d+\s+minutes\s+of\s+each\s+hour/i.test(txt)) {
      return { label: 'Last 10 minutes of each hour', nextDay: activeDay, ...(paid ? { paid: true } : {}) };
    }
    // "Saturday only" / "Sunday only" (e.g. GO Tour day-specific Legendary Raids)
    const dayOnly = /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+only\b|\bonly\s+(?:on\s+)?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.exec(txt);
    if (dayOnly) {
      const d = dayOnly[1] ?? dayOnly[2]!;
      return {
        label: `${d[0]!.toUpperCase()}${d.slice(1).toLowerCase()} only`,
        nextDay: activeDay,
        ...(multiHours ? { hours: multiHours } : {}),
        ...(paid ? { paid: true } : {}),
      };
    }
    // "The following Pokémon will be featured on Saturday, December 12, 2026, from 2:00 p.m. to 5:00 p.m. local time."
    const dayMatch = /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+([A-Z][a-z]+\s+\d{1,2})(?:,?\s+\d{4})?/i.exec(txt);
    const timeMatch = /(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s*(?:to|–|-)\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)/i.exec(txt);
    if (dayMatch) {
      const dayLabel = `${dayMatch[1]}, ${dayMatch[2]}`;
      const label = timeMatch ? `${dayLabel} · ${timeMatch[1]} – ${timeMatch[2]}` : dayLabel;
      return { label, nextDay: dayLabel, ...(paid ? { paid: true } : {}) };
    }
    // Pure time-window habitat ("10:00 a.m. to 11:00 a.m." / "2:00 p.m. – 3:00 p.m.")
    if (timeMatch && txt.length <= 90) {
      // If an earlier short heading in the same preamble names the habitat, keep that name and attach the hours!
      const earlierHeading = candidates.slice(0, i).reverse().find(
        (c) => c.txt.length <= 60 && !/\.\s+\w/.test(c.txt) && !/shiny|background|outside of these times/i.test(c.txt),
      );
      if (earlierHeading) {
        return {
          label: earlierHeading.txt.replace(/[:.]+$/, '').trim(),
          nextDay: activeDay,
          ...(multiHours ? { hours: multiHours } : {}),
          ...(paid ? { paid: true } : {}),
        };
      }
      const label = `${timeMatch[1]} – ${timeMatch[2]}`;
      return {
        label: activeDay ? `${activeDay} · ${label}` : label,
        nextDay: activeDay,
        ...(multiHours?.extra?.length ? { hours: multiHours } : {}),
        ...(paid ? { paid: true } : {}),
      };
    }
    // Rare / bonus follow-up ("You might even encounter Piplup!", "If you're lucky, you might encounter...")
    if (/\b(?:might even encounter|if you['’]re lucky|rare(?:ly)?|bonus spawns?)\b/i.test(txt)) {
      return { label: activeDay ? `${activeDay} · Rare spawns` : 'Rare spawns', nextDay: activeDay, ...(paid ? { paid: true } : {}) };
    }
    // Ticket-holding Trainers incense / spawn block
    if (/\bticket[-\s]?hold(?:ing|ers?)\b/i.test(txt)) {
      return { label: 'Ticket-holding Trainers', nextDay: activeDay, paid: true, ...(multiHours ? { hours: multiHours } : {}) };
    }
    // Short explicit heading (e.g. "Day 1", "Hour 1: Jungle", "Volcano Habitat", "All habitats")
    if (
      txt.length <= 60 &&
      !/\.\s+\w/.test(txt) &&
      !/shiny|background|outside of these times|^the following\b|^appearing\s+(?:throughout|during)\b|^you (?:can|will)\b/i.test(txt)
    ) {
      return {
        label: txt.replace(/[:.]+$/, '').trim(),
        nextDay: activeDay,
        ...(multiHours ? { hours: multiHours } : {}),
        ...(paid ? { paid: true } : {}),
      };
    }
  }
  return { label: null, nextDay: activeDay, ...(multiHours ? { hours: multiHours } : {}), ...(paid ? { paid: true } : {}) };
}

/**
 * Splits a section's HTML into labeled sub-groups whenever it contains multiple `<ul class="pkmn-list-flex">`
 * blocks (e.g. December Community Day Saturday / Rare / Sunday / Rare, or hourly spawns).
 * Falls back to a single group using `fallbackLabel` when there is only one list or plain `<li class="pkmn-list-item">`.
 */
/** "7:05 p.m." -> "19:05". */
function to24h(t: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$/i.exec(t.trim());
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3]!.toLowerCase() === 'p') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
}

/**
 * The hours a paragraph gives:
 * - Single range with optional exception ("from 6:00 a.m. to 9:00 p.m. local time, except during 2:00 p.m. to 5:00 p.m.")
 * - Rotating GO Tour habitats ("10:00 a.m. to 11:00 a.m. and 2:00 p.m. to 3:00 p.m.", or shorthand "10 - 11 am | 2 - 3 pm")
 */
export function readHours(text: string): EventHours | null {
  const timeReq = String.raw`(?:1[0-2]|0?[1-9])(?::\d{2})?\s*[ap]\.?\s*m\.?`;
  const timeStart = String.raw`(?:1[0-2]|0?[1-9])(?::\d{2})?(?:\s*[ap]\.?\s*m\.?)?`;
  const range = new RegExp(`(?<!\\d)(${timeStart})\\s*(?:to|–|-)\\s*(${timeReq})`, 'gi');
  const parsePair = (rawFrom: string, rawTo: string): { from: string; to: string } | null => {
    const to = to24h(rawTo);
    if (!to) return null;
    let from = to24h(rawFrom);
    if (!from) {
      const mer = /([ap])\.?\s*m\.?$/i.exec(rawTo.trim())?.[1]?.toLowerCase();
      if (!mer) return null;
      from = to24h(`${rawFrom.trim()} ${mer}m`);
      // Handle "11 - 12 pm" (11 a.m. to 12 p.m.) cleanly when inheriting "pm" would invert start > end.
      if (from && from >= to && mer === 'p') from = to24h(`${rawFrom.trim()} am`);
    }
    return from ? { from, to } : null;
  };
  const all = [...text.matchAll(range)];
  if (!all.length) return null;
  const first = parsePair(all[0]![1]!, all[0]![2]!);
  if (!first) return null;
  const exceptAt = text.search(/\bexcept\b/i);
  if (exceptAt >= 0) {
    const exMatch = all.find((m) => (m.index ?? 0) > exceptAt);
    const ex = exMatch ? parsePair(exMatch[1]!, exMatch[2]!) : null;
    return { from: first.from, to: first.to, ...(ex ? { except: ex } : {}) };
  }
  const extra: { from: string; to: string }[] = [];
  for (const m of all.slice(1)) {
    const p = parsePair(m[1]!, m[2]!);
    if (p && !(p.from === first.from && p.to === first.to) && !extra.some((e) => e.from === p.from && e.to === p.to)) {
      extra.push(p);
    }
  }
  return { from: first.from, to: first.to, ...(extra.length ? { extra } : {}) };
}

/**
 * Lists under their own plain titles ("<h3>Appearing in 3-Star Raids</h3>"), one group per title ("3-Star Raids");
 * empty when the lists have no such titles.
 */
export function readTitledGroups(content: string): EventMonGroup[] {
  const out: EventMonGroup[] = [];
  let cursor = 0;
  for (const um of content.matchAll(/<ul[^>]*class="[^"]*pkmn-list-flex[^"]*"[^>]*>[\s\S]*?<\/ul>/gi)) {
    const preamble = content.slice(cursor, um.index ?? 0);
    cursor = (um.index ?? 0) + um[0].length;
    const titles = [...preamble.matchAll(/<h3(?![^>]*\bid=)[^>]*>([\s\S]*?)<\/h3>/gi)];
    const label = titles.length ? stripTags(titles[titles.length - 1]![1]!).replace(/^Appearing in\s+/i, '') : null;
    if (!label) return [];
    const mons = readMons(um[0]);
    if (!mons.length) continue;
    const prev = out.find((g) => g.label === label);
    if (prev) for (const m of mons) { if (!prev.mons.some((x) => x.image === m.image)) prev.mons.push(m); }
    else out.push({ label, mons });
  }
  return out;
}

function readMonSubGroups(content: string, fallbackLabel: string): EventMonGroup[] {
  const ulMatches = [...content.matchAll(/<ul[^>]*class="[^"]*pkmn-list-flex[^"]*"[^>]*>[\s\S]*?<\/ul>/gi)];
  if (ulMatches.length < 2) {
    const mons = readMons(content);
    if (!mons.length) return [];
    const preamble = content.split(/<ul/i)[0] ?? '';
    const preambleText = stripTags(preamble);
    const hours = readHours(preambleText);
    const paid = /\b(?:ticket[-\s]?hold(?:ing|ers?)|event\s+ticket|paid\s+ticket)\b/i.test(preambleText) || undefined;
    return [{ label: fallbackLabel, mons, ...(hours ? { hours } : {}), ...(paid ? { paid: true } : {}) }];
  }
  const out: EventMonGroup[] = [];
  let cursor = 0;
  let activeDay: string | null = null;
  for (const um of ulMatches) {
    const startIdx = um.index ?? 0;
    const preamble = content.slice(cursor, startIdx);
    cursor = startIdx + um[0].length;
    const mons = readMons(um[0]);
    if (!mons.length) continue;
    const { label, nextDay, hours, paid } = labelFromPreamble(preamble, activeDay);
    activeDay = nextDay;
    const finalLabel = label ?? fallbackLabel;
    const prev = out[out.length - 1];
    if (prev && prev.label === finalLabel && !!prev.paid === !!paid) {
      for (const m of mons) if (!prev.mons.some((x) => x.image === m.image)) prev.mons.push(m);
    } else {
      out.push({ label: finalLabel, mons, ...(hours ? { hours } : {}), ...(paid ? { paid: true } : {}) });
    }
  }
  return out;
}

/** Parses one Leek Duck event page HTML into structured sections for the infographic templates. */
/** A research reward: first picture and words; an encounter when the picture is a Pokémon (not its Candy). */
function readResearchReward(html: string): ResearchReward | null {
  let label = '';
  const image = resolveAssetUrl(/<img[^>]+class="reward-image"[^>]+src="([^"]+)"/.exec(html)?.[1] ?? /<img[^>]+src="([^"]+)"/.exec(html)?.[1]);
  const labelHtml = /class="reward-label">([\s\S]*?)<\/(?:span|div)>\s*(?:<\/span>|<\/div>|$)/.exec(html)?.[1] ?? '';
  label = stripTags(labelHtml).replace(/\s+/g, ' ').trim();
  if (!label && !image) return null;
  // Candy and items show only their count ("×50"): say what they are, from the picture's name.
  if (image && /\/candy\//.test(image) && /^×/.test(label)) return { label: `Candy ${label}`, image };
  if (image && /\/items\//.test(image) && /^×/.test(label)) {
    const item = decodeURIComponent(image.split('/').pop()!.replace(/\.\w+$/, '')).replace(/[_-]+/g, ' ').trim();
    return { label: `${item} ${label}`, image };
  }
  const mon = !!image && /\/pokemon_icons/.test(image) && !/\/candy\//.test(html.slice(0, html.indexOf(image)));
  return { label, ...(image ? { image } : {}), ...(mon ? { mon: true } : {}) };
}

/**
 * Leek Duck's step-by-step research lists (Timed, Special, a "Choose a Path" research), wherever they sit on the page:
 * each step's tasks and rewards, then its page rewards. Titled by the heading above the list.
 */
export function readResearchLines(body: string): ResearchLine[] {
  const lines: ResearchLine[] = [];
  const re = /<div class="special-research-list">/g;
  for (const m of body.matchAll(re)) {
    const before = body.slice(0, m.index);
    const headings = [...before.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)];
    const head = headings.at(-1);
    const title = head ? stripTags(head[1]!).trim() : '';
    const between = head ? before.slice(head.index! + head[0].length) : '';
    const paras = [...between.matchAll(/<p(?![^>]*special-research-subtitle)[^>]*>([\s\S]*?)<\/p>/g)].map((p) => stripTags(p[1]!).trim()).filter(Boolean);
    const rest = body.slice(m.index! + m[0].length);
    const end = rest.search(/<h2[\s>]/);
    const list = end < 0 ? rest : rest.slice(0, end);
    const steps: ResearchStep[] = [];
    for (const step of list.split('<div class="step-item"').slice(1)) {
      const name = stripTags(/class="step-name">([\s\S]*?)<\/div>/.exec(step)?.[1] ?? '').trim();
      const tasks = step
        .split('<div class="task-reward">')
        .slice(1)
        .map((t) => ({ task: stripTags(/class="task-text"[^>]*>([\s\S]*?)<\/span>/.exec(t)?.[1] ?? '').trim(), reward: readResearchReward(t.split('<div class="page-reward-wrapper">')[0]!) }))
        .filter((t) => t.task);
      const rewardsHtml = step.split('<div class="page-reward-list">')[1] ?? '';
      const rewards = rewardsHtml
        .split('<div class="page-reward">')
        .slice(1)
        .map(readResearchReward)
        .filter((r): r is ResearchReward => !!r);
      if (tasks.length || rewards.length) steps.push({ name, tasks, rewards });
    }
    if (steps.length) lines.push({ title, text: paras.at(-1) ?? null, steps });
  }
  return lines;
}

/**
 * The event's times from the page's schedule block (data-start / data-end of each segment): first start, last end.
 * For events whose feed lost their dates (a Leek Duck event gone by keeps its page).
 */
export function readSchedule(html: string): { start: string | null; end: string | null } {
  const segs = [...html.matchAll(/data-segment[^>]*?data-start="([^"]+)"[^>]*?data-end="([^"]+)"/g)];
  if (!segs.length) return { start: null, end: null };
  const starts = segs.map((m) => m[1]!).sort();
  const ends = segs.map((m) => m[2]!).sort();
  return { start: starts[0]!, end: ends.at(-1)! };
}

export function parseEventHtml(html: string, base: LiveEvent): RichGameEvent {
  const startIdx = html.indexOf('class="event-description"');
  const endIdx = html.indexOf('<footer', startIdx > 0 ? startIdx : 0);
  const body = html.slice(startIdx > 0 ? startIdx : 0, endIdx > 0 ? endIdx : html.length);

  const sched = base.start && base.end ? { start: null, end: null } : readSchedule(html);
  // Split into sections delimited by <h2 id="..."> or <h3 id="...">.
  const parts = body.split(/(?=<h[23][^>]*id=")/);
  const introParas = readParagraphs(parts[0] ?? '');
  const summary = introParas.find((p) => p.length > 20 && !/^Raids Current/i.test(p)) ?? null;

  const bonuses: EventBonusItem[] = [];
  const highlights: EventHighlight[] = [];
  const featured: EventDetailMon[] = [];
  const spawnGroups: EventMonGroup[] = [];
  const spawnTexts: string[] = [];
  const incenseGroups: EventMonGroup[] = [];
  const raidGroups: EventMonGroup[] = [];
  const eggGroups: EventMonGroup[] = [];
  const research: EventDetailMon[] = [];
  let researchNote: string | null = null;
  const rocket: EventDetailMon[] = [];
  const newShinies: EventDetailMon[] = [];
  const moves: EventMoveEntry[] = [];
  let goPass: RichGameEvent['goPass'];
  let ticket: EventPaidOffer | undefined;
  let graphicUrl: string | null = null;

  let parentH2 = '';
  // The last real section ("Raids", "Spawns"...): Leek Duck sometimes puts plain h2 titles under it ("Clone Pokémon").
  let section = '';
  for (const part of parts.slice(1)) {
    const hm = /^<h([23])[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/h\1>/.exec(part);
    if (!hm) continue;
    const level = Number(hm[1]);
    const id = hm[2]!.toLowerCase();
    const title = stripTags(hm[3]!);
    const content = part.slice(hm[0].length);
    if (level === 2) {
      const isSection = /class="[^"]*event-section-header/.test(hm[0].slice(0, hm[0].indexOf('>') + 1));
      if (isSection) section = id;
      parentH2 = !isSection && ['raids', 'spawns', 'habitats', 'incense', 'eggs', 'moves'].includes(section) ? section : id;
    }

    // 1. Graphic
    if (id === 'graphic') {
      graphicUrl = resolveAssetUrl(/<img[^>]+src="([^"]+)"/.exec(content)?.[1]) ?? graphicUrl;
      continue;
    }

    // 2. Skip pure web-store upsells
    if (id === 'sales' || id.startsWith('pokémon-go-web-store') || id.startsWith('where-can-i-find')) continue;

    // 3. Bonuses & Tier milestones
    if (parentH2 === 'bonuses' || id === 'bonuses') {
      const group = level === 3 ? title : undefined;
      bonuses.push(...readBonuses(content, group, false));
      continue;
    }

    // 4. Paid Event Ticket / Paid Timed Research / Masterwork Research / Paid Special Research
    const isSpecialResearch = /special-research/.test(id);
    const isPaidSpecialResearch =
      isSpecialResearch && (/US\$\d|ticket[-\s]?hold(?:ing|ers?)|paid|purchase/i.test(content) || /paid/.test(id));
    const isMasterwork = /masterwork-research/.test(id);
    if (id === 'event-ticket' || id === 'paid-timed-research' || isMasterwork || (/ticket/.test(id) && !/free/.test(id)) || isPaidSpecialResearch) {
      const price = /US\$\d+(?:\.\d+)?/.exec(content)?.[0];
      const rewards = readBullets(content);
      const tBonuses = readBonuses(content, undefined, true);
      const mons = readMons(content);
      if (isMasterwork && !rewards.length) {
        const p = readParagraphs(content)[0];
        if (p) rewards.push(p);
      }
      for (const m of mons) if (!research.some((x) => x.image === m.image)) research.push(m);
      if (price || rewards.length || tBonuses.length) {
        if (!ticket) {
          ticket = { title, ...(price ? { price } : {}), rewards, bonuses: tBonuses };
        } else {
          if (!ticket.price && price) ticket.price = price;
          for (const r of rewards) if (!ticket.rewards.includes(r)) ticket.rewards.push(r);
          for (const b of tBonuses) if (!ticket.bonuses.some((x) => x.text === b.text)) ticket.bonuses.push(b);
        }
      }
      if (isMasterwork && mons.length) {
        const text = readParagraphs(content)[0] ?? '';
        highlights.push({ kind: /shiny/i.test(`${title} ${text}`) ? 'shiny' : 'info', title, text, mons });
      }
      continue;
    }

    // 4b. Free Special Research / Branching Research (e.g. Type: Null Special Research, Sun or Moon path)
    if (isSpecialResearch || /branching-research/.test(id)) {
      const mons = readMons(content);
      for (const m of mons) if (!research.some((x) => x.image === m.image)) research.push(m);
      const text = readParagraphs(content)[0] ?? '';
      if (text || mons.length) highlights.push({ kind: 'info', title, text, ...(mons.length ? { mons } : {}) });
      continue;
    }

    // 5. GO Pass section
    if (parentH2.startsWith('go-pass') || id.startsWith('go-pass') || id === 'featured-pokémon-and-rewards') {
      const price = /US\$\d+(?:\.\d+)?/.exec(content)?.[0];
      if (!goPass) goPass = { title: title.startsWith('GO Pass') ? title : 'GO Pass', freeRewards: [], deluxeRewards: [] };
      if (price && !goPass.price) goPass.price = price;
      // Split lists when Leek Duck separates free track vs Deluxe track via a paragraph mentioning "Deluxe".
      const ulParts = content.split(/<ul[^>]*>/i).slice(1);
      if (ulParts.length >= 2) {
        const free = readBullets(`<ul>${ulParts[0]}`);
        const deluxe = readBullets(`<ul>${ulParts[1]}`);
        for (const r of free) if (!goPass.freeRewards.includes(r)) goPass.freeRewards.push(r);
        for (const r of deluxe) if (!goPass.deluxeRewards.includes(r)) goPass.deluxeRewards.push(r);
      } else {
        const items = readBullets(content);
        for (const r of items) if (!goPass.freeRewards.includes(r)) goPass.freeRewards.push(r);
      }
      continue;
    }

    // 6. Debuts, Super Max, Special Backgrounds, New Attacks, Limited-time Evo, Global Challenge
    if (/debut/.test(id)) {
      const mons = readMons(content).map((m) => ({ ...m, debut: true }));
      const text = readParagraphs(content)[0] ?? '';
      if (mons.length || text) highlights.push({ kind: 'debut', title, text, ...(mons.length ? { mons } : {}) });
      continue;
    }
    if (id.includes('super-max')) {
      const mons = readMons(content);
      const text = readParagraphs(content)[0] ?? '';
      if (mons.length || text) highlights.push({ kind: 'super_max', title, text, ...(mons.length ? { mons } : {}) });
      continue;
    }
    if (id.includes('special-background')) {
      const text = readParagraphs(content)[0] ?? '';
      if (text) highlights.push({ kind: 'background', title, text });
      continue;
    }
    if (id.includes('attack-availability') || (/Trainer Battles:/i.test(content) && /Raid Battles:/i.test(content) && parentH2 !== 'moves')) {
      const paras = readParagraphs(content);
      const bullets = readBullets(content);
      const text = [paras[0], ...bullets.slice(0, 2)].filter(Boolean).join(' · ');
      if (text) highlights.push({ kind: 'move', title, text });
      continue;
    }
    if (/evolution/.test(id) && !id.includes('mega-evolution')) {
      const mons = readMons(content);
      const paras = readParagraphs(content);
      const bullets = readBullets(content);
      const text = [paras[0], ...bullets.slice(0, 4)].filter(Boolean).join(' · ');
      if (text || mons.length) highlights.push({ kind: 'evolution', title, text, ...(mons.length ? { mons } : {}) });
      continue;
    }
    if (id === 'global-challenge' || id.includes('adventure-effect')) {
      const mons = readMons(content);
      const paras = readParagraphs(content);
      const bullets = readBullets(content);
      const text = [paras[0], ...bullets.slice(0, 2)].filter(Boolean).join(' · ');
      if (text || mons.length) highlights.push({ kind: 'info', title, text, ...(mons.length ? { mons } : {}) });
      continue;
    }

    // 7. Featured Pokémon
    if (id === 'featured-pokémon') {
      for (const m of readMons(content)) if (!featured.some((x) => x.image === m.image)) featured.push(m);
      continue;
    }

    // 8a. Incense encounters (checked before Spawns so <h3 id="incense"> under Spawns routes here cleanly!)
    if (parentH2 === 'incense' || id === 'incense' || /\bincense\b/.test(id.replace(/-/g, ' '))) {
      const sectionPaid = /\bticket[-\s]?hold(?:ing|ers?)\b/i.test(title);
      const groups = readMonSubGroups(content, level === 3 ? title : 'Incense');
      incenseGroups.push(...groups.map((g) => (sectionPaid ? { ...g, paid: true } : g)));
      continue;
    }

    // 8b. Spawns & Rotating Habitats (dated h3 sub-groups, Day 1 / Day 2, Saturday / Sunday, or rotating GO Tour habitats)
    if (parentH2 === 'spawns' || parentH2 === 'habitats' || id === 'spawns' || id === 'wild-encounters' || id === 'habitats' || /habitat/.test(id)) {
      spawnTexts.push(...readParagraphs(content));
      spawnGroups.push(...readMonSubGroups(content, level === 3 || /habitat/.test(id) ? title : 'Spawns'));
      continue;
    }

    // 9. Raids (preserving 1★, 3★, 5★, Mega, Shadow sub-groups + Saturday/Sunday day splits!)
    if (parentH2 === 'raids' || id === 'raids') {
      // Each block of bosses may have its own hours (clones all day but 2–5 p.m., Armored Mewtwo 2–5 p.m.).
      const hours = readHours(readParagraphs(content.split(/<ul/i)[0] ?? '').join(' '));
      const tiers = readTitledGroups(content);
      const groups = tiers.length
        ? tiers
        : readMonSubGroups(content, title).map((g) =>
            g.label !== title && /star|mega|shadow|primal/i.test(title) && !/star|mega|shadow|primal|raid/i.test(g.label)
              ? { ...g, label: `${title} · ${g.label}` }
              : g,
          );
      raidGroups.push(...groups.map((g) => (hours && !g.hours ? { ...g, hours } : g)));
      continue;
    }

    // 10. Eggs (per distance)
    if (parentH2 === 'eggs' || /egg|hatch/.test(id)) {
      const mons = readMons(content);
      if (mons.length) eggGroups.push({ label: title, mons });
      continue;
    }

    // 11. Field Research
    if (/field-research/.test(id)) {
      const mons = readMons(content);
      for (const m of mons) if (!research.some((x) => x.image === m.image)) research.push(m);
      const p = readParagraphs(content)[0];
      if (p && !researchNote) researchNote = p;
      continue;
    }

    // 12. Rocket / Shadow
    if (/rocket|^shadow-pokémon$/.test(id)) {
      for (const m of readMons(content)) if (!rocket.some((x) => x.image === m.image)) rocket.push(m);
      continue;
    }

    // 13. Shiny section (debuts vs featured)
    if (parentH2 === 'shiny' || id === 'shiny') {
      const mons = readMons(content);
      const isNew = /will be released|for the first time|debut/i.test(content);
      if (mons.length && isNew) {
        for (const m of mons) {
          if (!newShinies.some((x) => x.image === m.image)) newShinies.push({ ...m, canBeShiny: true, newShiny: true });
        }
      }
      continue;
    }

    // 14. Community Day featured moves
    // (or a plain title under Moves named after the move: "Psystrike", "Armored Mewtwo caught from raids will know…")
    if (parentH2 === 'moves' && id !== 'moves' && (level === 3 || level === 2)) {
      const mons = readMons(content);
      const p = readParagraphs(content)[0] ?? '';
      const moveMatch = /(?:Charged|Fast) Attack\s+([A-Za-z0-9'’+\- ]+?)(?:\.|,| while| during|$)/.exec(p);
      const pokemon = level === 3 ? title : /^(.+?)\s+(?:caught|evolved|obtained|that|will)\b/i.exec(p)?.[1]?.trim() ?? title;
      if (mons.length || moveMatch) {
        moves.push({ pokemon, move: moveMatch?.[1]?.trim() ?? p.slice(0, 60), mons });
      }
    }
  }

  // Timed / Special Research step by step; its encounters join the research Pokémon (hunts see them).
  const researchLines = readResearchLines(body);
  for (const r of researchLines.flatMap((l) => l.steps.flatMap((st) => [...st.tasks.map((t) => t.reward), ...st.rewards]))) {
    if (r?.mon && r.image && !research.some((x) => x.image === r.image)) research.push({ name: r.label, image: r.image, canBeShiny: false });
  }

  // Pokémon listed in the opening description, before any section (Max Mondays list their Dynamax Pokémon there):
  // the event's featured Pokémon when no section names any.
  if (!featured.length && !spawnGroups.length && !raidGroups.length) {
    for (const m of readMons(parts[0] ?? '')) if (!featured.some((x) => x.image === m.image)) featured.push(m);
  }

  // Enrich from ScrapedDuck extraData for Spotlight Hours & Community Days when HTML sections are minimal.
  const template = templateOf(base);
  if (template === 'spotlight' && base.extraData?.spotlight) {
    const sp = base.extraData.spotlight;
    if (!bonuses.length && sp.bonus) bonuses.push({ text: sp.bonus });
    if (!featured.length && !spawnGroups.length) {
      const list = sp.list?.length ? sp.list : [{ name: sp.name, image: sp.image, canBeShiny: sp.canBeShiny }];
      for (const m of list) featured.push({ name: m.name, image: m.image, canBeShiny: !!m.canBeShiny });
    }
  }
  if (template === 'community_day' && base.extraData?.communityday) {
    const cd = base.extraData.communityday;
    if (!bonuses.length && cd.bonuses?.length) {
      for (const b of cd.bonuses) bonuses.push({ text: b.text, ...(b.image ? { image: b.image } : {}) });
    }
    if (!spawnGroups.length && !featured.length && cd.spawns?.length) {
      spawnGroups.push({
        label: 'Spawns',
        mons: cd.spawns.map((m) => ({ name: m.name, image: m.image, canBeShiny: m.canBeShiny !== false })),
      });
    }
  }
  if (!raidGroups.length && base.extraData?.raidbattles?.bosses?.length) {
    const label = /mega/i.test(base.name)
      ? 'Mega Raids'
      : /shadow/i.test(base.name)
        ? 'Shadow Raids'
        : /5-star/i.test(base.name)
          ? 'Five-Star Raids'
          : /3-star/i.test(base.name)
            ? 'Three-Star Raids'
            : /1-star/i.test(base.name)
              ? 'One-Star Raids'
              : 'Raids';
    raidGroups.push({
      label,
      mons: base.extraData.raidbattles.bosses.map((b) => ({ name: b.name, image: b.image, canBeShiny: !!b.canBeShiny })),
    });
  }

  // Replace generic Meteor Form Minior wild spawns with the event's confirmed Core forms (when known).
  if (spawnGroups.some((g) => g.mons.some(isGenericMinior))) {
    const wildDebuts = highlights.filter((h) => h.kind === 'debut' && !isNonWildDebutText(h.text));
    const debutMons = wildDebuts.flatMap((h) => h.mons ?? []);
    const cores = extractConfirmedMiniorCores(debutMons, [...wildDebuts.map((h) => h.text), ...spawnTexts]);
    if (cores.length) {
      for (const g of spawnGroups) g.mons = expandMiniorSpawns(g.mons, cores);
    }
  }

  // Flag newShiny across featured / spawns / incense / raids / eggs / highlights when present in newShinies.
  if (newShinies.length) {
    const newNames = new Set(newShinies.map((m) => m.name.toLowerCase()));
    const mark = (m: EventDetailMon) => (newNames.has(m.name.toLowerCase()) ? { ...m, canBeShiny: true, newShiny: true } : m);
    for (let i = 0; i < featured.length; i++) featured[i] = mark(featured[i]!);
    for (const g of spawnGroups) g.mons = g.mons.map(mark);
    for (const g of incenseGroups) g.mons = g.mons.map(mark);
    for (const g of raidGroups) g.mons = g.mons.map(mark);
    for (const g of eggGroups) g.mons = g.mons.map(mark);
    for (const h of highlights) if (h.mons) h.mons = h.mons.map(mark);
  }

  return {
    eventID: base.eventID,
    name: base.name,
    eventType: base.eventType,
    heading: base.heading,
    template,
    link: base.link,
    image: base.image,
    // The feed sometimes drops a past event's dates: the page's schedule still has them.
    start: base.start ?? sched.start,
    end: base.end ?? sched.end,
    summary,
    bonuses,
    highlights,
    featured,
    spawnGroups,
    ...(incenseGroups.length ? { incenseGroups } : {}),
    raidGroups,
    eggGroups,
    research,
    researchNote,
    ...(researchLines.length ? { researchLines } : {}),
    rocket,
    newShinies,
    moves,
    ...(goPass && (goPass.freeRewards.length || goPass.deluxeRewards.length || goPass.price) ? { goPass } : {}),
    ...(ticket ? { ticket } : {}),
    ...(graphicUrl ? { graphicUrl } : {}),
  };
}

/**
 * Leek Duck renames an event page and leaves a "Redirecting…" stub at the old address (an HTML redirect, not an HTTP
 * one), which the feed keeps for a while: where the stub points, on Leek Duck's events only.
 */
export function leekDuckRedirect(html: string, from: string): string | null {
  if (html.length > 4000 || !/<title>\s*Redirecting|http-equiv="refresh"/i.test(html)) return null;
  const to = /<link rel="canonical" href="([^"]+)"/i.exec(html)?.[1] ?? /http-equiv="refresh" content="\d+;\s*url=([^"]+)"/i.exec(html)?.[1];
  if (!to || to === from || !/^https:\/\/leekduck\.com\/events\/[\w-]+\/?$/.test(to)) return null;
  return to;
}

/** The event's own title on its page ("Clone Special Raid Day"). */
export function leekDuckTitle(html: string): string | null {
  const raw = /<h1 class="page-title">([^<]+)/i.exec(html)?.[1];
  const title = raw?.replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim();
  return title || null;
}

async function fetchOneEvent(base: LiveEvent): Promise<RichGameEvent> {
  type Rest = Omit<RichGameEvent, 'eventID' | 'name' | 'eventType' | 'heading' | 'template' | 'link' | 'image' | 'start' | 'end'> & {
    pageStart?: string | null;
    pageEnd?: string | null;
    /** The page moved: its new address and its own title (the feed still has the old ones). */
    moved?: { link: string; name: string | null };
  };
  const assemble = ({ pageStart, pageEnd, moved, ...rest }: Rest): RichGameEvent => ({
    eventID: base.eventID,
    name: moved?.name ?? base.name,
    eventType: base.eventType,
    heading: base.heading,
    template: templateOf(base),
    link: moved?.link ?? base.link,
    image: base.image,
    // The page's own schedule when the feed lost the dates.
    start: base.start ?? pageStart ?? null,
    end: base.end ?? pageEnd ?? null,
    ...rest,
  });
  const hit = pageCache.get(base.link);
  if (hit && Date.now() - hit.at < CACHE_MS) return assemble(hit.event);
  let pending = pageInFlight.get(base.link);
  if (!pending) {
    pending = (async () => {
      const get = async (url: string) => {
        if (!/^https:\/\/(?:www\.)?leekduck\.com\//i.test(url)) throw new Error(`event detail ${base.eventID}: invalid host`);
        const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error(`event detail ${base.eventID}: HTTP ${res.status}`);
        return res.text();
      };
      let html = await get(base.link);
      const to = leekDuckRedirect(html, base.link);
      let moved: Rest['moved'];
      if (to) {
        html = await get(to);
        moved = { link: to, name: leekDuckTitle(html) };
      }
      const parsed = parseEventHtml(html, base);
      const { eventID: _a, name: _b, eventType: _c, heading: _d, template: _e, link: _f, image: _g, start, end, ...others } = parsed;
      const rest: Rest = { ...others, pageStart: start, pageEnd: end, ...(moved ? { moved } : {}) };
      pageCache.delete(base.link);
      pageCache.set(base.link, { at: Date.now(), event: rest });
      while (pageCache.size > MAX_PAGE_CACHE) pageCache.delete(pageCache.keys().next().value!);
      return rest;
    })().finally(() => pageInFlight.delete(base.link));
    pageInFlight.set(base.link, pending);
  }
  return assemble(await pending);
}

type KnownDates = (eventID: string) => { start: string | null; end: string | null } | undefined;
let knownDates: KnownDates = () => undefined;
/** Where the dates of events already seen are kept (the archive): the server wires it at start. */
export function setKnownEventDates(fn: KnownDates) {
  knownDates = fn;
}

/**
 * Once an event is over, Leek Duck can drop its dates while still listing it: the dates seen before stay, so it
 * reads as past instead of current and undated forever.
 */
export function withKnownDates(events: LiveEvent[], known: KnownDates): LiveEvent[] {
  return events.map((e) => {
    if (e.start && e.end) return e;
    const k = known(e.eventID);
    return k ? { ...e, start: e.start ?? k.start, end: e.end ?? k.end } : e;
  });
}

async function loadRawEvents(): Promise<LiveEvent[]> {
  if (rawEventsCache && Date.now() - rawEventsCache.at < CACHE_MS) return rawEventsCache.events;
  const res = await fetch('https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json', { headers: UA, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`events.json: HTTP ${res.status}`);
  const all = withKnownDates((await res.json()) as LiveEvent[], knownDates);
  rawEventsCache = { at: Date.now(), events: all };
  return all;
}

function placeholderCategory(name: string): string | null {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (/^(?:max battle day|gigantamax battle day|dynamax battle day|max battle weekend|max monday)$/i.test(clean)) return 'max';
  if (/^(?:raid day|mega raid day|super mega raid day|shadow raid day|raid hour|raid weekend)$/i.test(clean)) return 'raid';
  if (/^(?:community day(?:\s+classic)?)$/i.test(clean)) return 'community_day';
  if (/^hatch day$/i.test(clean)) return 'hatch';
  if (/^research day$/i.test(clean)) return 'research';
  if (/^(?:pok[eé]mon\s+)?spotlight hour$/i.test(clean)) return 'spotlight';
  return null;
}

function eventCategoryForDedup(e: Pick<LiveEvent, 'name' | 'eventType'>): string | null {
  const t = `${e.eventType} ${e.name}`.toLowerCase();
  if (e.eventType === 'max-battles' || e.eventType === 'max-mondays' || /max battle|gigantamax|dynamax|max monday/.test(t)) return 'max';
  if (e.eventType === 'raid-day' || e.eventType === 'raid-hour' || /raid day|raid hour/.test(t)) return 'raid';
  if (e.eventType === 'community-day' || /community day/.test(t)) return 'community_day';
  if (/hatch day/.test(t)) return 'hatch';
  if (e.eventType === 'research-day' || /research day/.test(t)) return 'research';
  if (e.eventType === 'pokemon-spotlight-hour' || /spotlight hour/.test(t)) return 'spotlight';
  return null;
}

function dedupePlaceholders<T extends Pick<LiveEvent, 'name' | 'eventType' | 'start' | 'end'>>(events: T[]): T[] {
  const specifics = events.filter((e) => !placeholderCategory(e.name));
  return events.filter((e) => {
    const ph = placeholderCategory(e.name);
    if (!ph || !e.start) return true;
    const eDay = e.start.slice(0, 10);
    const a0 = new Date(e.start).getTime();
    const a1 = e.end ? new Date(e.end).getTime() : a0 + 3 * 3600_000;
    return !specifics.some((s) => {
      if (eventCategoryForDedup(s) !== ph || !s.start) return false;
      if (s.start.slice(0, 10) === eDay) return true;
      const b0 = new Date(s.start).getTime();
      const b1 = s.end ? new Date(s.end).getTime() : b0 + 3 * 3600_000;
      return !Number.isNaN(a0) && !Number.isNaN(b0) && a0 < b1 && b0 < a1;
    });
  });
}

/**
 * Leek Duck's Raid Hour pages usually carry only a short text paragraph with no Pokémon list.
 * Enrich them from matching/overlapping `raid-battles` rotations (preserving exact forms & shiny flags),
 * falling back to species lookup by name so Raid Hours display their boss sprites, CP and counters.
 */
export function enrichRaidHour(
  ev: RichGameEvent,
  rawEvents: readonly LiveEvent[],
  speciesLookup?: SpeciesSpriteLookup,
): RichGameEvent {
  if (ev.eventType !== 'raid-hour' || ev.featured.length > 0 || ev.raidGroups.length > 0) return ev;
  const cleanTitle = ev.name.trim();
  if (/^(?:unannounced\b|raid\s+hour$)/i.test(cleanTitle)) return ev;

  const isMega = /\bmega\b|primal/i.test(cleanTitle);
  const isShadow = /\bshadow\b/i.test(cleanTitle);
  const raidLabel = isMega ? 'Mega Raids' : isShadow ? 'Shadow Raids' : '5-Star Raids';
  const subject = cleanTitle.replace(/\s+raid\s+hour$/i, '').trim();
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const hay = ` ${norm(subject)} `;
  const evStartMs = ev.start ? Date.parse(ev.start) : Number.NaN;

  const raidEvents = rawEvents
    .filter((r) => {
      if (r.eventType !== 'raid-battles' || !r.extraData?.raidbattles?.bosses?.length) return false;
      const rMega = /\bmega\b|primal/i.test(r.name);
      const rShadow = /\bshadow\b/i.test(r.name);
      return rMega === isMega && rShadow === isShadow;
    })
    .sort((a, b) => {
      // Prefer raid rotations covering the Raid Hour's exact timestamp.
      const covers = (r: LiveEvent) => {
        if (!Number.isFinite(evStartMs)) return 0;
        const s = r.start ? Date.parse(r.start) : Number.NaN;
        const e = r.end ? Date.parse(r.end) : Number.NaN;
        if (Number.isFinite(s) && Number.isFinite(e) && evStartMs >= s - 86_400_000 && evStartMs <= e + 86_400_000) return 2;
        if (Number.isFinite(s) && Math.abs(evStartMs - s) <= 10 * 86_400_000) return 1;
        return 0;
      };
      return covers(b) - covers(a);
    });

  const bosses: EventDetailMon[] = [];
  const seen = new Set<string>();
  const addBoss = (m: EventDetailMon) => {
    const key = `${m.image}|${m.name.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      bosses.push(m);
    }
  };

  for (const r of raidEvents) {
    for (const b of r.extraData?.raidbattles?.bosses ?? []) {
      const full = norm(b.name);
      const base = norm(b.name.replace(/\s*\([^)]*\)\s*/g, ' '));
      const formInner = /\(([^)]+)\)/.exec(b.name)?.[1] ?? '';
      const formTokens = norm(formInner)
        .split(' ')
        .filter((w) => w.length >= 2 && !/^(?:form|forme|formes|of|the|and)$/.test(w));
      const baseOk = base.length >= 3 && hay.includes(` ${base} `);
      const formOk = formTokens.length === 0 || !/\([^)]+\)/.test(subject) || formTokens.every((w) => hay.includes(` ${w} `));
      const matched = (full.length >= 3 && hay.includes(` ${full} `)) || (baseOk && formOk);
      if (matched) addBoss({ name: b.name, image: b.image, canBeShiny: !!b.canBeShiny });
    }
    if (bosses.length > 0) break;
  }

  // Fallback: match species names from the dataset lookup (longest first so "Mewtwo" beats "Mew").
  if (bosses.length === 0 && speciesLookup && speciesLookup.size > 0) {
    const entries = [...speciesLookup.entries()].sort((a, b) => b[0].length - a[0].length);
    let remaining = hay;
    for (const [nameLower, info] of entries) {
      const token = norm(nameLower);
      if (token.length < 3) continue;
      if (remaining.includes(` ${token} `)) {
        const display = nameLower.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
        addBoss({ name: display, image: info.image, canBeShiny: false });
        remaining = remaining.replaceAll(` ${token} `, ' ');
      }
    }
  }

  if (!bosses.length) return ev;
  return {
    ...ev,
    featured: bosses,
    raidGroups: [{ label: raidLabel, mons: bosses }],
  };
}

/** Active and upcoming events (next 30 days) enriched from Leek Duck + regional/real-world wiki events, ordered soonest first. */
export async function getRichEvents(speciesLookup?: SpeciesSpriteLookup): Promise<RichGameEvent[]> {
  if (listCache && Date.now() - listCache.at < CACHE_MS) return listCache.events;
  return tracked('events', async () => {
    const [all, regional] = await Promise.all([
      loadRawEvents(),
      getRegionalEvents(speciesLookup).catch(() => [] as RichGameEvent[]),
    ]);
    const now = Date.now();
    const horizon = now + 30 * 86_400_000;
    const wanted = dedupePlaceholders(
      all.filter((e) => {
        if (!e.link || SKIP_TYPES.has(e.eventType)) return false;
        const start = e.start ? new Date(e.start).getTime() : now;
        const end = e.end ? new Date(e.end).getTime() : Infinity;
        return end >= now && start <= horizon;
      }),
    );
    const out: RichGameEvent[] = [];
    for (let i = 0; i < wanted.length; i += 4) {
      const batch = await Promise.all(
        wanted.slice(i, i + 4).map(async (e) => {
          try {
            return enrichRaidHour(await fetchOneEvent(e), all, speciesLookup);
          } catch {
            return enrichRaidHour(parseEventHtml('', e), all, speciesLookup);
          }
        }),
      );
      out.push(...batch);
    }
    const merged = mergeRegionalEvents(out, regional);
    merged.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
    listCache = { at: Date.now(), events: merged };
    return merged;
  });
}

/** On-demand rich detail for any event in the weekly timeline (raids, raid hours, GBL, regional, past or far-future events). */
export async function getRichEventById(
  eventID: string,
  archived?: LiveEvent | null,
  speciesLookup?: SpeciesSpriteLookup,
): Promise<RichGameEvent | null> {
  const fromList = listCache?.events.find((e) => e.eventID === eventID);
  if (fromList) return fromList;
  if (eventID.startsWith('regional-') || eventID.startsWith('serebii-')) {
    const reg = await getRegionalEvents(speciesLookup).catch(() => [] as RichGameEvent[]);
    const hit = reg.find((e) => e.eventID === eventID);
    if (hit) return hit;
  }
  const live = await loadRawEvents().catch(() => [] as LiveEvent[]);
  const base = live.find((e) => e.eventID === eventID) ?? archived ?? null;
  if (!base) return null;
  if (!base.link) return enrichRaidHour(parseEventHtml('', base), live, speciesLookup);
  try {
    return enrichRaidHour(await fetchOneEvent(base), live, speciesLookup);
  } catch {
    return enrichRaidHour(parseEventHtml('', base), live, speciesLookup);
  }
}
