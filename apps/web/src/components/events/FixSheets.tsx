/**
 * Managers fix what the sources say ("trad maison"): the French of a text, or which Pokémon a picture really is.
 * A text fix may be a sentence model with tags ($(pokemon), $(heure)...) so it serves every sentence of that shape.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  UNKNOWN_FORM,
  findTextFix,
  fixFiller,
  fixTagsProblem,
  houseMon,
  previewFix,
  resolveLiveKey,
  suggestModel,
  withoutHouseFixes,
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
import { Button, Sheet } from '../ui.js';
import { FixGuideLink, FixGuideSheet } from './FixGuide.js';

const fold = (s: string) => s.replace(/\s+/g, ' ').trim();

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
  const [existing, setExisting] = useState<HouseFix | null>(null);
  const [busy, setBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  // Each time a text is opened: the correction in force for it (exact or model), else the rules' French to start from.
  useEffect(() => {
    if (!item) return;
    const found = findTextFix(item.raw, { eventId: item.eventId });
    setExisting(found?.fix ?? null);
    setSource(found?.fix.source ?? fold(item.raw));
    setValue(found?.fix.value ?? withoutHouseFixes(() => item.translate(item.raw)));
    setOnlyHere(!!found?.fix.eventId);
  }, [item]);

  const auto = useMemo(() => (item ? withoutHouseFixes(() => item.translate(item.raw)) : ''), [item]);
  const fill = useMemo(() => fixFiller(idx?.speciesByDex, moveNames), [idx, moveNames]);
  const missing = fixTagsProblem(source, value);
  const preview = item && value.trim() ? previewFix(source, value, item.raw, fill) : null;
  const isPokemon = (words: string) => !!idx?.hunt.dexOf?.(words);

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
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-2">{t.fix_source}</span>
            <textarea value={source} onChange={(e) => setSource(e.target.value)} rows={3} className={fieldCls} />
            <span className="mt-1 flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-xs text-ink-3">{t.fix_source_hint}</span>
              <Button className="min-h-9 shrink-0 text-sm" onClick={() => setSource(suggestModel(source, isPokemon))}>
                {t.fix_make_model}
              </Button>
            </span>
          </label>
          <p className="text-xs leading-relaxed text-ink-2">
            {t.fix_tags} <FixGuideLink onOpen={() => setGuideOpen(true)} />
          </p>
          <FixGuideSheet open={guideOpen} onClose={() => setGuideOpen(false)} />
          <div>
            <p className="mb-1 text-sm font-semibold text-ink-2">{t.fix_auto}</p>
            <p className="rounded-xl bg-paper-2 px-3 py-2 text-sm text-ink-2">{auto}</p>
          </div>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-2">{t.fix_value}</span>
            <textarea value={value} onChange={(e) => setValue(e.target.value)} rows={3} className={fieldCls} />
          </label>
          {missing.length > 0 ? (
            <p role="alert" className="text-sm font-semibold text-berry">{t.fix_tags_missing(missing.map((m) => `$(${m})`).join(', '))}</p>
          ) : value.trim() && !preview ? (
            <p role="alert" className="text-sm font-semibold text-berry">{t.fix_no_match}</p>
          ) : (
            preview && preview !== value && <p className="text-sm text-ink-2">{t.fix_preview(preview)}</p>
          )}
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

