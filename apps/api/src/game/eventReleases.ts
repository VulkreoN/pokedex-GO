/**
 * What an event that has started shows is out in the game: a Pokémon form (Mega Clefable on its raid day) or its shiny
 * still marked "not out yet" (the game master lags behind) becomes out by itself. Managers who said otherwise win.
 */
import { resolveLiveKey, type EventDetailMon, type HuntIndex, type RichGameEvent, type Variant } from '@mydexpogo/shared';
import { dataService } from '../data/service.js';
import { getRichEvents } from './eventDetails.js';
import { audit } from '../lib/audit.js';

const EVERY_MS = 30 * 60_000;

/**
 * Pokémon a page says debut, by name, as Leek Duck writes it: "Mega Clefable makes its Pokémon GO debut…",
 * "… will make its Pokémon GO debut…", "Dynamax X debuts…", or a heading "Mega Clefable Debut".
 */
export function debutNames(texts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  const res = [/^(.+?)\s+(?:makes?|will make)\s+(?:its|their)\s+Pok[eé]mon GO debut/i, /^(.+?)\s+(?:will\s+)?debuts?\b/i, /^(.+?)\s+Debut$/i];
  const compoundSplit = /(?:,\s+and\s+|;\s+)(?=[^,.!?]+\s+(?:(?:will\s+)?makes?\s+(?:its|their)\s+Pok[eé]mon GO debut|(?:will\s+)?debuts?\b))/i;
  for (const text of texts) {
    for (const sentence of (text ?? '').split(/(?<=[.!?])\s+/)) {
      for (const clause of sentence.split(compoundSplit)) {
        const clean = clause.replace(/,\s+(?:an?|the)\s+[^,]+,/gi, '').trim();
        for (const re of res) {
          const m = re.exec(clean);
          if (!m) continue;
          for (const name of m[1]!.split(/\s*(?:,|\band\b|&)\s*/)) if (name && name.split(' ').length <= 4) out.add(name.trim());
          break;
        }
      }
    }
  }
  return [...out];
}

/** The forms and shinies the started events show that the Pokédex does not count as out yet. */
export function releasesFromEvents(events: RichGameEvent[], index: HuntIndex, variants: Map<string, Variant>, now = Date.now()): { released: string[]; shiny: string[]; why: Map<string, RichGameEvent> } {
  const released = new Set<string>();
  const shiny = new Set<string>();
  /** The event each one was seen in, for the admin journal. */
  const why = new Map<string, RichGameEvent>();
  for (const e of events) {
    if (!e.start || new Date(e.start).getTime() > now) continue;
    const mons: EventDetailMon[] = [
      ...e.featured,
      ...e.spawnGroups.flatMap((g) => g.mons),
      ...(e.incenseGroups ?? []).flatMap((g) => g.mons),
      ...e.raidGroups.flatMap((g) => g.mons),
      ...e.eggGroups.flatMap((g) => g.mons),
      ...e.research,
      ...e.highlights.filter((h) => h.kind === 'debut' || h.kind === 'shiny').flatMap((h) => h.mons ?? []),
    ];
    // Named as debuting in the summary or a debut heading, with no picture of its own.
    for (const name of debutNames([e.summary, ...e.highlights.filter((h) => h.kind === 'debut').flatMap((h) => [h.title, h.text])])) {
      const key = resolveLiveKey('', name, index, { eventId: e.eventID });
      const v = key ? variants.get(key) : undefined;
      if (v?.datamined) (released.add(v.key), why.set(v.key, e));
    }
    for (const m of mons) {
      const key = resolveLiveKey(m.image, m.name, index, { eventId: e.eventID });
      const v = key ? variants.get(key) : undefined;
      if (!v) continue;
      if (v.datamined) (released.add(v.key), why.has(v.key) || why.set(v.key, e));
      if ((m.canBeShiny || m.newShiny) && v.hasShiny && v.shinyReleased === false) (shiny.add(v.key), why.has(v.key) || why.set(v.key, e));
    }
  }
  return { released: [...released], shiny: [...shiny], why };
}

async function run(lookup: () => Parameters<typeof getRichEvents>[0]) {
  const [index, variants] = await Promise.all([dataService.huntIndex(), dataService.variants()]);
  if (!index || !variants) return;
  const events = await getRichEvents(lookup());
  const { released, shiny, why } = releasesFromEvents(events, index, variants);
  const added = await dataService.noteSeenInEvents(released, shiny);
  // Each one in the admin journal, with the event it was seen in: a manager can see why, and set it back.
  for (const [kind, keys] of [['released', added.released], ['shiny', added.shiny]] as const) {
    for (const key of keys) {
      const e = why.get(key);
      await audit(null, 'release.event', 'variant', key, { kind, event: e?.name ?? null, eventId: e?.eventID ?? null });
    }
  }
  const n = added.released.length + added.shiny.length;
  if (n) console.log(`events: ${n} forms or shinies seen in started events, now out`);
}

export function startEventReleases(lookup: () => Parameters<typeof getRichEvents>[0]): void {
  const tick = () => void run(lookup).catch((e) => console.error('event releases', e));
  tick();
  setInterval(tick, EVERY_MS).unref();
}
