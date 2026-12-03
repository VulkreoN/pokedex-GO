/**
 * Managers fix what the sources say ("trad maison"): the French of a text, or which Pokémon a picture really is.
 * A text fix may be a sentence model with tags ($(pokemon), $(heure)...) so it serves every sentence of that shape.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FIX_TAGS,
  UNKNOWN_FORM,
  applyModelToFrench,
  findTextFix,
  fixFiller,
  fixTagsProblem,
  houseMon,
  previewFix,
  resolveLiveKey,
  sampleModelPreview,
  suggestModel,
  tagsOf,
  unusedSourceTags,
  withoutHouseFixes,
  type FixTag,
  type HouseFix,
  type MoveNamesMap,
} from '@mydexpogo/shared';
import type { DatasetIndex } from '../../lib/dataset.js';
import { ApiError } from '../../lib/api.js';
import { useFixActions, useHouseFixes } from '../../lib/houseFixes.js';
import { localized, useLang, useT } from '../../lib/i18n.js';
import { dexFromImage } from '../../lib/live.js';
import { Sprite } from '../Sprite.js';
import { useToast } from '../toast.js';
import { Badge, Button, Sheet } from '../ui.js';
import { FixGuideLink, FixGuideSheet } from './FixGuide.js';

const fold = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Inserts `$(tag)` at the current selection/cursor of a textarea and keeps focus there. */
function insertTagIn(
  el: HTMLTextAreaElement | null,
  current: string,
  tag: FixTag,
): { next: string; caret: number } {
  const token = `$(${tag})`;
  if (!el) return { next: `${current}${current && !current.endsWith(' ') ? ' ' : ''}${token}`, caret: current.length + token.length + 1 };
  const start = el.selectionStart ?? current.length;
  const end = el.selectionEnd ?? start;
  const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
  return { next, caret: start + token.length };
}

/** A text to fix: as the source writes it, the event it shows in, and how the rules translate it. */
export interface TextToFix {
  raw: string;
  eventId?: string;
  translate: (raw: string) => string;
}

export function FixTextSheet({ item, idx, moveNames, onClose }: { item: TextToFix | null; idx: DatasetIndex | undefined; moveNames?: MoveNamesMap; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const { save, reset } = useFixActions();
  useHouseFixes();
  const [source, setSource] = useState('');
  const [value, setValue] = useState('');
  const [onlyHere, setOnlyHere] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [existing, setExisting] = useState<HouseFix | null>(null);
  const [busy, setBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const sourceRef = useRef<HTMLTextAreaElement | null>(null);
  const valueRef = useRef<HTMLTextAreaElement | null>(null);

  // Each time a text is opened: the correction in force for it (exact or model), else the rules' French to start from.
  useEffect(() => {
    if (!item) return;
    const found = findTextFix(item.raw, { eventId: item.eventId });
    const src = found?.fix.source ?? fold(item.raw);
    setExisting(found?.fix ?? null);
    setSource(src);
    setValue(found?.fix.value ?? withoutHouseFixes(() => item.translate(item.raw)));
    setOnlyHere(!!found?.fix.eventId);
    setModelOpen(tagsOf(src).length > 0);
  }, [item]);

  const auto = useMemo(() => (item ? withoutHouseFixes(() => item.translate(item.raw)) : ''), [item]);
  const fill = useMemo(() => fixFiller(idx?.speciesByDex, moveNames), [idx, moveNames]);
  const sourceTags = useMemo(() => [...new Set(tagsOf(source))], [source]);
  const isModel = sourceTags.length > 0;
  const missing = fixTagsProblem(source, value);
  const unused = unusedSourceTags(source, value);
  const preview = item && value.trim() ? previewFix(source, value, item.raw, fill) : null;
  const sample = isModel && preview ? sampleModelPreview(value) : null;
  const isPokemon = (words: string) => !!idx?.hunt.dexOf?.(words);

  const makeGeneric = () => {
    if (!item) return;
    const nextSource = suggestModel(source, isPokemon);
    const nextValue = applyModelToFrench(nextSource, item.raw, value, fill);
    setSource(nextSource);
    setValue(nextValue);
  };

  const insertInSource = (tag: FixTag) => {
    if (!item) return;
    const { next, caret } = insertTagIn(sourceRef.current, source, tag);
    setSource(next);
    setValue((prev) => applyModelToFrench(next, item.raw, prev, fill));
    requestAnimationFrame(() => {
      sourceRef.current?.focus();
      sourceRef.current?.setSelectionRange(caret, caret);
    });
  };

  const insertInValue = (tag: FixTag) => {
    const { next, caret } = insertTagIn(valueRef.current, value, tag);
    setValue(next);
    requestAnimationFrame(() => {
      valueRef.current?.focus();
      valueRef.current?.setSelectionRange(caret, caret);
    });
  };

  const submit = async () => {
    if (!item) return;
    setBusy(true);
    try {
      const target = { kind: 'text' as const, source, ...(onlyHere && item.eventId ? { eventId: item.eventId } : {}) };
      // Saved under another sentence or scope: the old correction goes, so only one remains for this text.
      if (existing && (fold(existing.source) !== fold(source) || existing.eventId !== (target.eventId ?? ''))) {
        await reset({ kind: 'text', source: existing.source, ...(existing.eventId ? { eventId: existing.eventId } : {}) });
      }
      await save(target, value);
      toast(t.fix_saved);
      onClose();
    } catch (e) {
      toast(e instanceof ApiError && e.code === 'fix_tags' ? t.fix_tags_missing(String((e.data.tags as string[] | undefined)?.join(', ') ?? '')) : t.err_generic);
    } finally {
      setBusy(false);
    }
  };

  const backToAuto = async () => {
    if (!existing) return;
    setBusy(true);
    try {
      await reset({ kind: 'text', source: existing.source, ...(existing.eventId ? { eventId: existing.eventId } : {}) });
      toast(t.fix_reset_done);
      onClose();
    } catch {
      toast(t.err_generic);
    } finally {
      setBusy(false);
    }
  };

  const fieldCls = 'w-full rounded-xl border border-field bg-card px-3 py-2 text-[16px] leading-snug text-ink focus:border-sky';
  const tagChipCls =
    'inline-flex min-h-7 items-center rounded-full border border-line bg-card px-2.5 text-xs font-semibold text-ink-2 transition hover:border-sky hover:text-sky active:scale-95';

  return (
    <Sheet
      open={!!item}
      onClose={onClose}
      title={t.fix_text_title}
      footer={
        <div className="flex flex-wrap gap-2">
          {existing && (
            <Button tone="danger" className="shrink-0" disabled={busy} onClick={backToAuto}>
              {t.fix_reset}
            </Button>
          )}
          <Button tone="primary" className="flex-1" disabled={busy || !value.trim() || missing.length > 0 || !preview} onClick={submit}>
            {t.fix_save}
          </Button>
        </div>
      }
    >
      {item && (
        <div className="space-y-4">
          {/* Read-only original English sentence so managers cannot break matching by mistake */}
          {!modelOpen && (
            <div className="rounded-xl bg-paper-2/70 px-3 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-3">{t.fix_source}</p>
              <p className="mt-0.5 text-sm leading-snug text-ink">{fold(item.raw)}</p>
            </div>
          )}

          {/* Main French translation input, front and center */}
          <div>
            <label className="block">
              <span className="mb-1 flex items-center justify-between gap-2 text-sm font-semibold text-ink-2">
                <span>{t.fix_value}</span>
                {isModel && <Badge tone="grass">{t.fix_model_badge}</Badge>}
              </span>
              <textarea ref={valueRef} value={value} onChange={(e) => setValue(e.target.value)} rows={3} className={fieldCls} />
            </label>
            {sourceTags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-ink-3">{t.fix_insert_tag}</span>
                {sourceTags.map((tag) => (
                  <button key={tag} type="button" onClick={() => insertInValue(tag)} className={tagChipCls}>
                    + {t.fix_tag_labels[tag] ?? tag}
                  </button>
                ))}
              </div>
            )}
            {auto && auto.trim() !== value.trim() && (
              <div className="mt-2 flex items-start justify-between gap-2 rounded-xl bg-paper-2/50 px-2.5 py-1.5 text-xs text-ink-3">
                <span className="min-w-0 flex-1">
                  <strong className="font-semibold text-ink-2">{t.fix_auto} :</strong> {auto}
                </span>
                <button type="button" onClick={() => setValue(auto)} className="shrink-0 font-semibold text-sky hover:underline">
                  {t.fix_auto_use}
                </button>
              </div>
            )}
          </div>

          {/* Live validation & preview */}
          {missing.length > 0 ? (
            <p role="alert" className="rounded-xl border border-berry/30 bg-berry/10 px-3 py-2 text-sm font-semibold text-berry">
              {t.fix_tags_missing(missing.map((m) => t.fix_tag_labels[m] ?? `$(${m})`).join(', '))}
            </p>
          ) : value.trim() && !preview ? (
            <p role="alert" className="rounded-xl border border-berry/30 bg-berry/10 px-3 py-2 text-sm font-semibold text-berry">
              {t.fix_no_match}
            </p>
          ) : (
            <>
              {unused.length > 0 && (
                <p role="status" className="rounded-xl border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-ink">
                  ⚠️ {t.fix_tags_unused(unused.map((m) => t.fix_tag_labels[m] ?? `$(${m})`).join(', '))}
                </p>
              )}
              {isModel && preview && (
                <div className="space-y-1 rounded-xl border border-go/35 bg-go-soft/45 px-3 py-2 text-xs">
                  <p className="font-semibold text-go-ink">✓ {t.fix_preview(preview)}</p>
                  {sample && sample !== preview && <p className="text-ink-2">{t.fix_preview_sample(sample)}</p>}
                </div>
              )}
            </>
          )}

          {/* Collapsible advanced model section: hidden by default for simple 1-sentence fixes */}
          <div className="overflow-hidden rounded-xl border border-line bg-paper-2/35">
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <button
                type="button"
                aria-expanded={modelOpen}
                onClick={() => setModelOpen((o) => !o)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-bold text-ink-2 hover:text-ink"
              >
                <span aria-hidden="true">🔁</span>
                <span className="truncate">{t.fix_model_toggle}</span>
                <span className="text-ink-3" aria-hidden="true">{modelOpen ? '▴' : '▾'}</span>
              </button>
              <FixGuideLink onOpen={() => setGuideOpen(true)} className="shrink-0" />
            </div>
            {modelOpen && (
              <div className="space-y-2.5 border-t border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button className="min-h-8 px-2.5 text-xs" onClick={makeGeneric}>
                    {t.fix_make_model}
                  </Button>
                  {fold(source) !== fold(item.raw) && (
                    <button
                      type="button"
                      onClick={() => setSource(fold(item.raw))}
                      className="text-xs font-semibold text-ink-3 hover:text-ink hover:underline"
                    >
                      {t.fix_source_reset}
                    </button>
                  )}
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-ink-2">{t.fix_source_model}</span>
                  <textarea ref={sourceRef} value={source} onChange={(e) => setSource(e.target.value)} rows={3} className={fieldCls} />
                </label>
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-ink-3">{t.fix_insert_source_tag}</p>
                  <div className="flex flex-wrap gap-1">
                    {FIX_TAGS.map((tag) => (
                      <button key={tag} type="button" onClick={() => insertInSource(tag)} className={tagChipCls}>
                        {t.fix_tag_labels[tag] ?? tag}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-ink-3">{t.fix_source_hint}</p>
              </div>
            )}
          </div>
          <FixGuideSheet open={guideOpen} onClose={() => setGuideOpen(false)} />

          {item.eventId && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={onlyHere} onChange={(e) => setOnlyHere(e.target.checked)} className="h-5 w-5" />
              {t.fix_scope_event}
            </label>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** A Pokémon picture to fix: as the source shows it. */
export interface MonToFix {
  image: string;
  name: string;
}

export function FixMonSheet({ item, idx, onClose }: { item: MonToFix | null; idx: DatasetIndex | undefined; onClose: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const { save, reset } = useFixActions();
  useHouseFixes();
  const [busy, setBusy] = useState(false);
  if (!item) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;

  const current = idx ? resolveLiveKey(item.image, item.name, idx.hunt) : null;
  const fixed = houseMon(item.image, item.name);
  const dex = dexFromImage(item.image) ?? (current ? Number(current.split('.')[0]) : null);
  const variants = (dex && idx?.variantsByDex.get(dex)) || [];
  const species = dex ? idx?.speciesByDex.get(dex) : undefined;
  const target = { kind: 'mon' as const, image: item.image, name: item.name };

  const pick = async (key: string) => {
    setBusy(true);
    try {
      await save(target, key);
      toast(t.fix_saved);
      onClose();
    } catch {
      toast(t.err_generic);
    } finally {
      setBusy(false);
    }
  };
  const backToAuto = async () => {
    setBusy(true);
    try {
      await reset(target);
      toast(t.fix_reset_done);
      onClose();
    } catch {
      toast(t.err_generic);
    } finally {
      setBusy(false);
    }
  };

  const unknownKey = dex ? `${dex}.f${UNKNOWN_FORM}` : null;
  const currentVariant = current ? idx?.variantByKey.get(current) : undefined;
  // What the app reads now, in words: a form of the Pokédex, the unknown form, or nothing it knows.
  const readAs = currentVariant
    ? `${localized(species?.name, lang)} ${localized(currentVariant.label, lang)}`.trim()
    : current && current === unknownKey
      ? t.fix_mon_unknown
      : current
        ? t.fix_mon_not_in_dex
        : '—';
  const tileCls = (on: boolean) => `flex w-[5.5rem] flex-col items-center gap-1 rounded-xl border p-1.5 text-center text-xs font-semibold transition ${on ? 'border-go bg-go-soft text-go-ink' : 'border-line hover:bg-paper-2'}`;
  return (
    <Sheet
      open
      onClose={onClose}
      title={t.fix_mon_title}
      footer={fixed ? <Button tone="danger" className="w-full" disabled={busy} onClick={backToAuto}>{t.fix_reset}</Button> : undefined}
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3 rounded-xl bg-paper-2 p-2.5">
          <img src={item.image} alt="" width={56} height={56} className="h-14 w-14 shrink-0 object-contain" />
          <div className="min-w-0">
            <p className="font-bold">{item.name}</p>
            <p className="text-xs text-ink-2">
              {t.fix_mon_current} : {readAs}
            </p>
          </div>
        </div>
        <p className="text-sm text-ink-2">{t.fix_mon_hint}</p>
        {!idx || !dex || !variants.length ? (
          <p className="text-sm font-semibold text-berry">{t.fix_mon_unrecognised}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {variants.map((v) => (
              <button key={v.key} type="button" disabled={busy} onClick={() => pick(v.key)} className={tileCls(current === v.key)} aria-pressed={current === v.key}>
                <Sprite idx={idx} variant={v} size={48} />
                <span className="line-clamp-2 leading-tight">{localized(v.label, lang) || localized(species?.name, lang)}</span>
              </button>
            ))}
            {unknownKey && (
              <button type="button" disabled={busy} onClick={() => pick(unknownKey)} className={tileCls(current === unknownKey)} aria-pressed={current === unknownKey}>
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-paper-2 text-xl font-black text-ink-3" aria-hidden="true">?</span>
                <span className="line-clamp-2 leading-tight">{t.fix_mon_unknown}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

