/**
 * Starter templates for creating or filling a collection in one tap (Living Dex, Shinies, Costumes, Megas, Gen 1..9…),
 * with optional combinable tag presets (100 %, 0 %, Chanceux, Obscur, Purifié, XXL, XXS, or custom tags).
 * When Obscur or Purifié is selected, only Pokémon actually available as Shadow in Pokémon GO are included.
 */
import { canonicalEntryTag, hasEntryTag, neutralKey, serializeEntryTags, type EntryTag, type ToolsData, type Variant } from '@mydexpogo/shared';
import type { DatasetIndex } from './dataset.js';
import type { EntryInput } from './lists.js';

export type ListTemplateId =
  | 'empty'
  | 'living_released'
  | 'shiny_released'
  | 'costumes'
  | 'regional'
  | 'mega_gmax'
  | 'lucky_released'
  | 'gen1'
  | 'gen2'
  | 'gen3'
  | 'gen4'
  | 'gen5'
  | 'gen6'
  | 'gen7'
  | 'gen8'
  | 'gen9';

export const LIST_TEMPLATES: readonly ListTemplateId[] = [
  'empty',
  'living_released',
  'shiny_released',
  'costumes',
  'regional',
  'mega_gmax',
  'lucky_released',
  'gen1',
  'gen2',
  'gen3',
  'gen4',
  'gen5',
  'gen6',
  'gen7',
  'gen8',
  'gen9',
];

export interface TemplateBuildOptions {
  /** Optional tag(s) stamped onto every generated entry (e.g. 'hundo', 'hundo+lucky', 'shadow', 'xxl', 'c:Top'). */
  tag?: EntryTag;
  /** Optional tools.json fallback for Shadow availability when running against a pre-v32 cached dataset. */
  tools?: ToolsData | null;
}

/** True when a variant is genuinely available as a Shadow Pokémon in Pokémon GO. */
export function isShadowAvailable(idx: DatasetIndex, v: Variant, shadowFallback?: { keys: Set<string>; dexes: Set<number> }): boolean {
  if (v.kind === 'mega' || v.kind === 'gmax' || v.kind === 'costume' || v.datamined) return false;
  if (v.shadow === true) return true;
  const sp = idx.speciesByDex.get(v.dex);
  if (!sp?.released) return false;
  // If the dataset carries explicit shadow flags (pipeline >= v32), trust them per variant (or base species).
  const datasetHasShadow = idx.ds.species.some((s) => s.shadow === true);
  if (datasetHasShadow) return v.kind === 'base' && sp.shadow === true;
  // Fallback to tools.json when viewing an older cached dataset.
  if (shadowFallback) {
    const nk = neutralKey(v.key);
    return shadowFallback.keys.has(nk) || (v.kind === 'base' && shadowFallback.dexes.has(v.dex));
  }
  return false;
}

/** Builds deduplicated gender-neutral entries for a collection template, with optional tag(s) and Shadow filtering. */
export function buildTemplateEntries(idx: DatasetIndex, id: ListTemplateId, opts: TemplateBuildOptions = {}): EntryInput[] {
  if (id === 'empty') return [];
  const genMatch = /^gen(\d)$/.exec(id);
  const targetGen = genMatch ? Number(genMatch[1]) : 0;

  const extraTag = opts.tag ? canonicalEntryTag(opts.tag) : '';
  const tag: EntryTag =
    id === 'lucky_released'
      ? serializeEntryTags(['lucky', extraTag])
      : extraTag;

  const requiresShadow = hasEntryTag(tag, 'shadow') || hasEntryTag(tag, 'purified');
  const shadowFallback =
    requiresShadow && opts.tools
      ? {
          keys: new Set(opts.tools.pokemon.filter((p) => p.shadow && p.released && !p.mega).map((p) => neutralKey(p.key))),
          dexes: new Set(opts.tools.pokemon.filter((p) => p.shadow && p.released && !p.mega).map((p) => p.dex)),
        }
      : undefined;

  const isReleased = (v: Variant) => {
    const sp = idx.speciesByDex.get(v.dex);
    if (!sp?.released || v.datamined) return false;
    if (requiresShadow && !isShadowAvailable(idx, v, shadowFallback)) return false;
    return true;
  };
  const isShinyOut = (v: Variant) => {
    const sp = idx.speciesByDex.get(v.dex);
    return isReleased(v) && v.hasShiny && v.shinyReleased !== false && sp?.shinyReleased !== false;
  };

  const pickPerSpecies = (pred: (v: Variant) => boolean, genFilter = 0): Variant[] => {
    const out: Variant[] = [];
    for (const sp of idx.ds.species) {
      if (genFilter && sp.gen !== genFilter) continue;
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

  let shiny = false;
  let picked: Variant[] = [];

  if (id === 'living_released' || id === 'lucky_released') {
    picked = pickPerSpecies(isReleased);
  } else if (id === 'shiny_released') {
    shiny = true;
    picked = pickPerSpecies(isShinyOut);
  } else if (id === 'costumes') {
    picked = idx.ds.variants.filter((v) => v.kind === 'costume' && isReleased(v));
  } else if (id === 'regional') {
    picked = idx.ds.variants.filter((v) => v.kind === 'regional' && isReleased(v));
  } else if (id === 'mega_gmax') {
    picked = idx.ds.variants.filter((v) => (v.kind === 'mega' || v.kind === 'gmax') && isReleased(v));
  } else if (targetGen > 0) {
    picked = pickPerSpecies(isReleased, targetGen);
  }

  // Deduplicate on neutralKey (male + female art share one neutral key; server expands genders per game master).
  const keys = new Set<string>();
  const out: EntryInput[] = [];
  for (const v of picked) {
    const key = neutralKey(v.key);
    if (keys.has(key)) continue;
    keys.add(key);
    out.push({ variantKey: key, shiny, tag, done: false });
  }
  return out;
}
