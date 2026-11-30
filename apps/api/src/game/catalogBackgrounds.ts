/**
 * Special backgrounds an event announces without showing them ("Location Backgrounds available"): found in our own
 * catalog (pokemongopro's trade tool, in the dataset) by the event's name, each with its picture and the Pokémon that
 * can carry it. Backgrounds sharing the same Pokémon make one group (every Pokémon Center of a stamp rally).
 */
import { variantImageUrl, type Dataset, type EventDetailMon, type EventHighlight, type RichGameEvent } from '@mydexpogo/shared';

/** Words that name nothing on their own. */
const STOP = new Set(['go', 'pokemon', 'event', 'events', 'day', 'the', 'of', 'and', 'in', 'at', 'dark', 'sky', 'skies', 'team', 'new', 'special', 'background', 'backgrounds', 'location']);
const MAX_MONS = 24;
/** Words too common to name a background family alone. */
const COMMON = new Set(['national', 'city', 'safari', 'great', 'wild', 'world', 'tour', 'fest', 'road', 'space', 'science', 'museum', 'park', 'center', 'expo', 'festival', 'party', 'celebration', 'adventure', 'area']);

/** "PokéPark KANTO" -> pokepark kanto; "Pokémon Center Stamp Rally" -> pokecenter stamp rally. */
export function nameTokens(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\bpoke(?:mon)?[\s-]+(center|lid|park)\b/g, 'poke$1')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w));
}

/** The catalog backgrounds an event's name points to: the background's first naming word is in the event's name. */
export function matchCatalogBackgrounds(eventName: string, catalog: NonNullable<Dataset['backgrounds']>): string[] {
  const words = new Set(nameTokens(eventName));
  const out: string[] = [];
  for (const [id, bg] of Object.entries(catalog)) {
    const tokens = nameTokens(id.replace(/_/g, ' '));
    const family = tokens[0];
    if (!family || !words.has(family)) continue;
    // A family named by a common word ("national") needs its second word too ("national trust").
    if (tokens.length > 1 && COMMON.has(family) && !words.has(tokens[1]!)) continue;
    if (bg.image) out.push(id);
  }
  return out;
}

/** Fills each background highlight that shows no picture from the catalog, when the event's name points to some. */
export function withCatalogBackgrounds(events: RichGameEvent[], ds: Dataset | null | undefined): RichGameEvent[] {
  const catalog = ds?.backgrounds;
  if (!ds || !catalog) return events;
  const speciesName = new Map(ds.species.map((s) => [s.dex, s.name.en]));
  return events.map((e) => {
    const bare = e.highlights.findIndex((h) => h.kind === 'background' && !h.pictures?.length);
    if (bare < 0) return e;
    const ids = matchCatalogBackgrounds(e.name, catalog);
    if (!ids.length) return e;
    // Each background's Pokémon (one per species and form picture), grouped by the same set.
    const groups: { pictures: { name: string; image: string }[]; mons: EventDetailMon[]; key: string }[] = [];
    for (const id of ids) {
      const mons: EventDetailMon[] = [];
      for (const v of ds.variants) {
        if (!v.backgrounds?.includes(id) || mons.length >= MAX_MONS) continue;
        const image = variantImageUrl(ds, v, false);
        if (!image || mons.some((m) => m.image === image)) continue;
        mons.push({ name: speciesName.get(v.dex) ?? `#${v.dex}`, image, canBeShiny: v.hasShiny && v.shinyReleased !== false });
      }
      const key = mons.map((m) => m.image).join('|');
      const pic = { name: catalog[id]!.label, image: catalog[id]!.image };
      const same = groups.find((g) => g.key === key);
      if (same) same.pictures.push(pic);
      else groups.push({ pictures: [pic], mons, key });
    }
    const base = e.highlights[bare]!;
    const filled: EventHighlight[] = groups.map((g) => ({
      kind: 'background',
      title: g.pictures.length === 1 ? g.pictures[0]!.name : base.title,
      text: base.text,
      pictures: g.pictures,
      ...(g.mons.length ? { mons: g.mons } : {}),
    }));
    return { ...e, highlights: [...e.highlights.slice(0, bare), ...filled, ...e.highlights.slice(bare + 1)] };
  });
}
