/**
 * Combinable multi-tag + custom-tag picker shared by collection adding, retagging, Quick Add presets, and Living Dex templates.
 */
import { useMemo, useState } from 'react';
import {
  BUILTIN_ENTRY_TAGS,
  MAX_ENTRY_TAG_TOKENS,
  customTagLabelOf,
  isCustomTag,
  makeCustomTag,
  parseEntryTags,
  serializeEntryTags,
  makeTagRules,
  type BuiltinEntryTag,
  type EntryTag,
  type TagRuleVariant,
} from '@mydexpogo/shared';
import { useDataset } from '../lib/dataset.js';
import { useMe } from '../lib/auth.js';
import { useT } from '../lib/i18n.js';
import { useMembership } from '../lib/lists.js';
import { Chip } from './ui.js';

/** Mutually exclusive tag pairs in Pokémon GO (cannot be both Shadow and Purified, 100% and 0%, or XXL and XXS). */
const CONFLICTS: Record<string, string> = {
  hundo: 'nundo',
  nundo: 'hundo',
  shadow: 'purified',
  purified: 'shadow',
  xxl: 'xxs',
  xxs: 'xxl',
};

const TAG_ICONS: Partial<Record<BuiltinEntryTag, string>> = {
  hundo: '💯',
  nundo: '0️⃣',
  lucky: '🍀',
  shadow: '😈',
  purified: '🪽',
  dynamax: '⚡',
  background: '🎴',
};

/** Collects every distinct custom tag ("c:...") already present across the signed-in user's collections. */
export function useMyCustomTags(extraEntries?: { tag: string }[]): string[] {
  const me = useMe();
  const membership = useMembership(!!me.data);
  return useMemo(() => {
    const out = new Set<string>();
    for (const e of membership.data ?? []) {
      for (const tok of parseEntryTags(e.tag)) if (isCustomTag(tok)) out.add(tok);
    }
    for (const e of extraEntries ?? []) {
      for (const tok of parseEntryTags(e.tag)) if (isCustomTag(tok)) out.add(tok);
    }
    return [...out].sort((a, b) => a.localeCompare(b));
  }, [membership.data, extraEntries]);
}

export function toggleTagToken(current: EntryTag, token: string): EntryTag {
  if (!token) return '';
  const tokens = parseEntryTags(current);
  const next = new Set(tokens);
  if (token === 'background') {
    const hasBg = [...next].some((x) => x === 'background' || x.startsWith('bg:'));
    if (hasBg) {
      for (const x of [...next]) if (x === 'background' || x.startsWith('bg:')) next.delete(x);
    } else if (next.size < MAX_ENTRY_TAG_TOKENS) {
      next.add('background');
    }
    return serializeEntryTags(next);
  }
  if (next.has(token)) {
    next.delete(token);
  } else {
    const conflict = CONFLICTS[token];
    if (conflict) next.delete(conflict);
    if (next.size < MAX_ENTRY_TAG_TOKENS) next.add(token);
  }
  return serializeEntryTags(next);
}

export function TagPicker({
  value,
  onChange,
  includeBackground = true,
  allowCustom = true,
  extraCustomTags,
  showHint = false,
  compact = false,
  variants,
}: {
  value: EntryTag;
  onChange: (next: EntryTag) => void;
  includeBackground?: boolean;
  allowCustom?: boolean;
  extraCustomTags?: string[];
  showHint?: boolean;
  compact?: boolean;
  /**
   * The Pokémon being tagged: a game tag none of them can carry (Lucky for Mew, Shadow for Pikachu, Dynamax for most)
   * is greyed out; one only some can carry goes on those only (the server leaves it out for the others too).
   */
  variants?: readonly TagRuleVariant[];
}) {
  const t = useT();
  const species = useDataset().data?.ds.species;
  const rules = useMemo(() => (species ? makeTagRules(species) : null), [species]);
  const fits = (tg: string) => (!rules || !variants?.length ? variants?.length ?? 1 : variants.filter((v) => rules.possible(tg, v)).length);
  const savedCustom = useMyCustomTags();
  const [draft, setDraft] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);

  const activeTokens = useMemo(() => parseEntryTags(value), [value]);
  const activeSet = useMemo(() => new Set(activeTokens), [activeTokens]);
  const hasBg = activeTokens.some((tok) => tok === 'background' || tok.startsWith('bg:'));

  const customChoices = useMemo(() => {
    const set = new Set<string>([...savedCustom, ...(extraCustomTags ?? [])]);
    for (const tok of activeTokens) if (isCustomTag(tok)) set.add(tok);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [savedCustom, extraCustomTags, activeTokens]);

  const builtins = includeBackground
    ? BUILTIN_ENTRY_TAGS
    : BUILTIN_ENTRY_TAGS.filter((tg) => tg !== 'background');

  const submitCustom = () => {
    const tok = makeCustomTag(draft);
    if (!tok) return;
    if (!activeSet.has(tok) && activeTokens.length < MAX_ENTRY_TAG_TOKENS) {
      onChange(serializeEntryTags([...activeTokens, tok]));
    }
    setDraft('');
    setAddingCustom(false);
  };

  const chipCls = compact ? 'min-h-7 px-2 text-[11px]' : 'min-h-8 px-2.5 text-xs';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <Chip active={activeTokens.length === 0} onClick={() => onChange('')} className={chipCls}>
          {t.tag_}
        </Chip>
        {builtins.map((tg) => {
          const active = tg === 'background' ? hasBg : activeSet.has(tg);
          const icon = TAG_ICONS[tg];
          return (
            <Chip
              key={tg}
              active={active}
              disabled={!active && activeTokens.length >= MAX_ENTRY_TAG_TOKENS && !CONFLICTS[tg]}
              onClick={() => onChange(toggleTagToken(value, tg))}
              className={chipCls}
            >
              {icon ? `${icon} ` : ''}{t[`tag_${tg}`]}
            </Chip>
          );
        })}
        {customChoices.map((tok) => {
          const active = activeSet.has(tok);
          return (
            <Chip
              key={tok}
              active={active}
              disabled={!active && activeTokens.length >= MAX_ENTRY_TAG_TOKENS}
              onClick={() => onChange(toggleTagToken(value, tok))}
              className={chipCls}
            >
              🏷️ {customTagLabelOf(tok)}
            </Chip>
          );
        })}
        {allowCustom && !addingCustom && activeTokens.length < MAX_ENTRY_TAG_TOKENS && (
          <button
            type="button"
            onClick={() => setAddingCustom(true)}
            className={`inline-flex items-center gap-1 rounded-full border border-dashed border-line bg-card font-semibold text-ink-2 transition hover:border-sky hover:text-sky ${chipCls}`}
          >
            + {t.tag_custom_add}
          </button>
        )}
      </div>

      {/* A game tag the game does not allow (yet) on this Pokémon is kept, and said so: it counts once allowed. */}
      {variants?.length ? (() => {
        const name = (tok: string) => t[`tag_${tok}` as 'tag_lucky'] ?? tok;
        const none = activeTokens.filter((tok) => fits(tok) === 0);
        const some = activeTokens.filter((tok) => { const n = fits(tok); return n > 0 && n < variants.length; });
        return none.length || some.length ? (
          <p className="text-xs text-ink-2">
            ⚠️ {none.length > 0 && t.tag_not_yet(none.map(name).join(', '), new Set(variants.map((v) => v.dex)).size > 1)}
            {none.length > 0 && some.length > 0 && ' '}
            {some.length > 0 && t.tag_not_yet_some(some.map(name).join(', '))}
          </p>
        ) : null;
      })() : null}
      {allowCustom && addingCustom && (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitCustom();
              } else if (e.key === 'Escape') {
                setAddingCustom(false);
                setDraft('');
              }
            }}
            maxLength={24}
            placeholder={t.tag_custom_placeholder}
            aria-label={t.tag_custom}
            autoFocus
            className="min-h-9 flex-1 rounded-xl border border-field bg-card px-2.5 text-sm text-ink placeholder:text-ink-3 focus:border-sky"
          />
          <button
            type="button"
            disabled={!makeCustomTag(draft)}
            onClick={submitCustom}
            className="min-h-9 shrink-0 rounded-xl bg-go px-3 text-xs font-bold text-white disabled:opacity-40"
          >
            {t.add}
          </button>
          <button
            type="button"
            onClick={() => { setAddingCustom(false); setDraft(''); }}
            aria-label={t.cancel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper-2 text-xs text-ink-2 hover:text-ink"
          >
            ✕
          </button>
        </div>
      )}

      {showHint && <p className="text-[11px] text-ink-3">{t.tag_combine_hint}</p>}
    </div>
  );
}
