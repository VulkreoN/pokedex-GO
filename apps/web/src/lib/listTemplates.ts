/**
 * Starter templates for creating or filling a collection in one tap (the whole Pokédex, Living Dex, Shinies, Lucky,
 * 100 %, Costumes, Megas, Gigantamax, Dynamax, Unown, Vivillon, Gen 1..9…),
 * with optional combinable tag presets (100 %, 0 %, Chanceux, Obscur, Purifié, XXL, XXS, or custom tags).
 * When Obscur or Purifié is selected, only Pokémon actually available as Shadow in Pokémon GO are included.
 */
import { canonicalEntryTag, hasEntryTag, makeTagRules, neutralKey, parseEntryTags, serializeEntryTags, type EntryTag, type ToolsData, type Variant } from '@mydexpogo/shared';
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

/** The tag a template puts on every entry by itself, before the player's own (Lucky for "Lucky", 100 % for "100 %"…). */
const TEMPLATE_TAGS: Partial<Record<ListTemplateId, string[]>> = {
  lucky_released: ['lucky'],
  lucky_costumes: ['lucky'],
  hundo: ['hundo'],
  shadow: ['shadow'],
  dynamax: ['dynamax'],
  sizes: ['xxl', 'xxs'], // one entry per size
};

/** Builds deduplicated gender-neutral entries for a collection template, with optional tag(s) and Shadow filtering. */
export function buildTemplateEntries(idx: DatasetIndex, id: ListTemplateId, opts: TemplateBuildOptions = {}): EntryInput[] {
  if (id === 'empty') return [];
  const genMatch = /^gen(\d)$/.exec(id);
  const targetGen = genMatch ? Number(genMatch[1]) : 0;

  const extraTag = opts.tag ? canonicalEntryTag(opts.tag) : '';
  // Several tags give one entry each (XXL and XXS); otherwise one tag, the template's and the player's together.
  const own = TEMPLATE_TAGS[id] ?? [];
  const extra = parseEntryTags(extraTag);
  const tags: EntryTag[] = own.length > 1 ? own.map((tg) => serializeEntryTags([tg, ...extra])) : [serializeEntryTags([...own, ...extra])];
  const allTags = tags.join('+');

  // Only the Pokémon the game lets carry the tag: Lucky ones can be traded, Shadow ones exist, Dynamax ones can Max.
  const requiresShadow = hasEntryTag(allTags, 'shadow') || hasEntryTag(allTags, 'purified');
  const shadowFallback =
    requiresShadow && opts.tools
      ? {
          keys: new Set(opts.tools.pokemon.filter((p) => p.shadow && p.released && !p.mega).map((p) => neutralKey(p.key))),
          dexes: new Set(opts.tools.pokemon.filter((p) => p.shadow && p.released && !p.mega).map((p) => p.dex)),
        }
      : undefined;
  const rules = makeTagRules(idx.ds.species);
  const isReleased = (v: Variant) => {
    const sp = idx.speciesByDex.get(v.dex);
    if (!sp?.released || v.datamined) return false;
    if (requiresShadow && !isShadowAvailable(idx, v, shadowFallback)) return false;
    if (hasEntryTag(allTags, 'lucky') && !rules.possible('lucky', v)) return false;
    if (hasEntryTag(allTags, 'dynamax') && !rules.possible('dynamax', v)) return false;
    return true;
  };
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
    case 'dynamax':
      picked = pickPerSpecies(isReleased);
      break;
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
