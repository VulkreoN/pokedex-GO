/**
 * Starter templates for creating or filling a collection in one tap (the whole Pokédex, Living Dex, Shinies, Lucky,
 * 100 %, Costumes, Megas, Gigantamax, Dynamax, Unown, Vivillon, Gen 1..9…),
 * with optional combinable tag presets (100 %, 0 %, Chanceux, Obscur, Purifié, XXL, XXS, or custom tags).
 * Every Pokémon goes in, whatever the tag; the collection marks the ones the game does not allow it on yet.
 */
import { canonicalEntryTag, hasEntryTag, neutralKey, parseEntryTags, serializeEntryTags, type EntryTag, type Variant } from '@mydexpogo/shared';
import type { DatasetIndex } from './dataset.js';
import type { EntryInput } from './lists.js';

export type ListTemplateId =
  | 'empty'
  // The Pokédex
  | 'everything'
  | 'living_released'
  | 'all_forms'
  // Hunts
  | 'shiny_released'
  | 'lucky_released'
  | 'hundo'
  | 'shadow'
  | 'sizes'
  | 'legendary'
  // Forms and costumes
  | 'costumes'
  | 'shiny_costumes'
  | 'lucky_costumes'
  | 'regional'
  | 'mega'
  | 'gmax'
  | 'shiny_gmax'
  | 'dynamax'
  | 'unown'
  | 'vivillon'
  // Regions
  | 'gen1'
  | 'gen2'
  | 'gen3'
  | 'gen4'
  | 'gen5'
  | 'gen6'
  | 'gen7'
  | 'gen8'
  | 'gen9';

/** The templates by theme, in the order they are offered (what players actually collect, from their collections). */
export const LIST_TEMPLATE_GROUPS: readonly { id: 'dex' | 'hunts' | 'forms' | 'regions'; templates: readonly ListTemplateId[] }[] = [
  { id: 'dex', templates: ['everything', 'living_released', 'all_forms'] },
  { id: 'hunts', templates: ['shiny_released', 'lucky_released', 'hundo', 'shadow', 'sizes', 'legendary'] },
  { id: 'forms', templates: ['costumes', 'shiny_costumes', 'lucky_costumes', 'regional', 'mega', 'gmax', 'shiny_gmax', 'dynamax', 'unown', 'vivillon'] },
  { id: 'regions', templates: ['gen1', 'gen2', 'gen3', 'gen4', 'gen5', 'gen6', 'gen7', 'gen8', 'gen9'] },
];

export const LIST_TEMPLATES: readonly ListTemplateId[] = ['empty', ...LIST_TEMPLATE_GROUPS.flatMap((g) => g.templates)];

/**
 * What an existing collection can start following: the templates where new releases still come out. Not the closed
 * regions (no new Kanto species), Unown or Vivillon (complete), nor sizes.
 */
export const FOLLOWABLE_TEMPLATES: readonly ListTemplateId[] = [
  'costumes', 'shiny_costumes', 'lucky_costumes',
  'living_released', 'shiny_released', 'lucky_released', 'hundo', 'shadow', 'legendary',
  'mega', 'gmax', 'shiny_gmax', 'dynamax', 'regional', 'all_forms', 'everything',
];

export interface TemplateBuildOptions {
  /** The tag(s) for every entry (e.g. 'hundo', 'hundo+lucky', 'xxl+xxs' for both sizes, 'c:Top'); the template's own when left out. */
  tag?: EntryTag;
}

/** The tags a template starts with (Lucky for "Lucky", 100 % for "100 %"…), pre-selected in the tag picker. */
const TEMPLATE_TAGS: Partial<Record<ListTemplateId, string[]>> = {
  lucky_released: ['lucky'],
  lucky_costumes: ['lucky'],
  hundo: ['hundo'],
  shadow: ['shadow'],
  dynamax: ['dynamax'],
  sizes: ['xxl', 'xxs'], // one entry per size
};

export const templateDefaultTag = (id: ListTemplateId): EntryTag => serializeEntryTags(TEMPLATE_TAGS[id] ?? []);

/** Builds deduplicated gender-neutral entries for a collection template, with optional tag(s). */
export function buildTemplateEntries(idx: DatasetIndex, id: ListTemplateId, opts: TemplateBuildOptions = {}): EntryInput[] {
  if (id === 'empty') return [];
  const genMatch = /^gen(\d)$/.exec(id);
  const targetGen = genMatch ? Number(genMatch[1]) : 0;

  // The tags picked (the template's own when none were given). XXL and XXS together mean one entry for each size.
  const chosen = parseEntryTags(opts.tag !== undefined ? canonicalEntryTag(opts.tag) : templateDefaultTag(id));
  const bothSizes = chosen.includes('xxl') && chosen.includes('xxs');
  const tags: EntryTag[] = bothSizes
    ? ['xxl', 'xxs'].map((size) => serializeEntryTags(chosen.filter((tok) => tok !== (size === 'xxl' ? 'xxs' : 'xxl'))))
    : [serializeEntryTags(chosen)];

  // Every Pokémon goes in, whatever its tag: one the game does not allow yet (a Lucky Mew…) gets an hourglass in the
  // collection, gone by itself the day the game allows it.
  const isReleased = (v: Variant) => !!idx.speciesByDex.get(v.dex)?.released && !v.datamined;
  const isShinyOut = (v: Variant) => {
    const sp = idx.speciesByDex.get(v.dex);
    return isReleased(v) && v.hasShiny && v.shinyReleased !== false && sp?.shinyReleased !== false;
  };

  const pickPerSpecies = (pred: (v: Variant) => boolean, speciesFilter: (dex: number, gen: number) => boolean = () => true): Variant[] => {
    const out: Variant[] = [];
    for (const sp of idx.ds.species) {
      if (!speciesFilter(sp.dex, sp.gen)) continue;
      const vs = idx.variantsByDex.get(sp.dex) ?? [];
      const base = vs.find((v) => v.kind === 'base' && pred(v));
      if (base) {
        out.push(base);
        continue;
      }
      // Form-only species (Giratina, Kyurem, Zygarde, Unown, Vivillon, Tatsugiri…) have no 'base' variant: pick cover or first released form.
      const cover = idx.coverOf.get(sp.dex);
      const chosen = (cover && cover.kind === 'form' && pred(cover) ? cover : null) ?? vs.find((v) => v.kind === 'form' && pred(v));
      if (chosen) out.push(chosen);
    }
    return out;
  };
  const allOf = (kinds: Variant['kind'][], pred = isReleased) => idx.ds.variants.filter((v) => kinds.includes(v.kind) && pred(v));

  let shiny = false;
  let picked: Variant[] = [];
  switch (id) {
    case 'everything':
      picked = allOf(['base', 'form', 'regional', 'costume', 'mega', 'gmax']);
      break;
    case 'all_forms':
      picked = allOf(['base', 'form', 'regional']);
      break;
    case 'living_released':
    case 'lucky_released':
    case 'hundo':
    case 'shadow':
    case 'sizes':
      picked = pickPerSpecies(isReleased);
      break;
    case 'dynamax': {
      // Only those that can Dynamax today (58 of ~1,000, added a few at a time): the rest would be a wall of hourglasses.
      const knows = idx.ds.species.some((s) => s.dynamax);
      picked = pickPerSpecies(isReleased, (dex) => !knows || !!idx.speciesByDex.get(dex)?.dynamax);
      break;
    }
    case 'legendary':
      picked = pickPerSpecies(isReleased, (dex) => idx.speciesByDex.get(dex)?.rarity !== 'normal');
      break;
    case 'shiny_released':
      shiny = true;
      picked = pickPerSpecies(isShinyOut);
      break;
    case 'costumes':
    case 'lucky_costumes':
      picked = allOf(['costume']);
      break;
    case 'shiny_costumes':
      shiny = true;
      picked = allOf(['costume'], isShinyOut);
      break;
    case 'regional':
      picked = allOf(['regional']);
      break;
    case 'mega':
      picked = allOf(['mega']);
      break;
    case 'gmax':
      picked = allOf(['gmax']);
      break;
    case 'shiny_gmax':
      shiny = true;
      picked = allOf(['gmax'], isShinyOut);
      break;
    case 'unown':
      picked = allOf(['form', 'base']).filter((v) => v.dex === 201);
      break;
    case 'vivillon':
      picked = allOf(['form', 'base']).filter((v) => v.dex === 666);
      break;
    default:
      if (targetGen > 0) picked = pickPerSpecies(isReleased, (_dex, gen) => gen === targetGen);
  }

  // Deduplicate on neutralKey (male + female art share one neutral key; server expands genders per game master).
  const keys = new Set<string>();
  const out: EntryInput[] = [];
  for (const v of picked) {
    const key = neutralKey(v.key);
    if (keys.has(key)) continue;
    keys.add(key);
    for (const tag of tags) out.push({ variantKey: key, shiny, tag, done: false });
  }
  return out;
}

/** The dataset version a template-made collection was last brought up to date with, on this device. */
const syncedKey = (listId: string) => `templateSynced:${listId}`;
export function templateSyncedWith(listId: string): string | null {
  try {
    return localStorage.getItem(syncedKey(listId));
  } catch {
    return null;
  }
}
export function markTemplateSynced(listId: string, version: string) {
  try {
    localStorage.setItem(syncedKey(listId), version);
  } catch {}
}
