/**
 * Which of the game's tags a Pokémon can carry: Lucky only if it can be traded, Shadow and Purified only if it exists
 * as a Shadow, Dynamax only if it can Dynamax. Custom tags, 100 %, sizes and backgrounds go anywhere. A dataset that
 * does not say (built before these flags) allows everything rather than nothing.
 */
import { parseEntryTags, serializeEntryTags, type EntryTag, type Species, type Variant } from './types.js';

/** The game's tags this file decides on. */
export type RestrictedTag = 'lucky' | 'shadow' | 'purified' | 'dynamax';
export const RESTRICTED_TAGS: readonly RestrictedTag[] = ['lucky', 'shadow', 'purified', 'dynamax'];

export type TagRuleSpecies = Pick<Species, 'dex' | 'released' | 'shadow' | 'tradable' | 'dynamax'>;
export type TagRuleVariant = Pick<Variant, 'dex' | 'kind' | 'shadow'> & Partial<Pick<Variant, 'datamined'>>;

export interface TagRules {
  /** Whether this tag token can go on this variant. */
  possible: (token: string, v: TagRuleVariant) => boolean;
  /** The tag without the tokens this variant cannot carry (canonical order). */
  clean: (tag: string, v: TagRuleVariant) => EntryTag;
}

export function makeTagRules(species: readonly TagRuleSpecies[]): TagRules {
  const byDex = new Map(species.map((s) => [s.dex, s]));
  const knowsShadow = species.some((s) => s.shadow === true);
  const knowsDynamax = species.some((s) => s.dynamax === true);
  const possible = (token: string, v: TagRuleVariant): boolean => {
    const sp = byDex.get(v.dex);
    switch (token) {
      case 'lucky':
        return sp?.tradable !== false;
      case 'shadow':
      case 'purified':
        if (!knowsShadow) return true;
        if (v.kind === 'mega' || v.kind === 'gmax' || v.kind === 'costume' || v.datamined) return false;
        return v.shadow === true || (v.kind === 'base' && sp?.shadow === true);
      case 'dynamax':
        if (!knowsDynamax) return true;
        return sp?.dynamax === true && v.kind !== 'mega' && v.kind !== 'gmax';
      default:
        return true;
    }
  };
  return { possible, clean: (tag, v) => serializeEntryTags(parseEntryTags(tag).filter((tok) => possible(tok, v))) };
}
