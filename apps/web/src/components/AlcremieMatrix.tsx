/**
 * Interactive Alcremie (#869 Charmilly) 9 Creams × 7 Sweets explorer:
 * - On phones (`< 768px`): defaults to a thumb-friendly `By cream` (7 big cards) / `By sweet` (3×3 grid) picker
 *   with zero horizontal scrolling, plus a compact `9×7` full overview that also fits a 360px screen!
 * - On desktop (`>= 768px`): defaults to the full Poképédia-style `9×7` interactive matrix (with crosshair hover,
 *   arrow-key navigation, and 1-click row/column selection in multi-select mode).
 */
import { Fragment, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import {
  ALCREMIE_CREAMS,
  ALCREMIE_SWEETS,
  CREAM_BY_ID,
  SWEET_BY_ID,
  alcremieFallbackUrl,
  alcremieVariantKey,
  type CreamDef,
  type CreamId,
  type SweetId,
} from '../lib/alcremie.js';
import { imageUrl, normalize, type DatasetIndex } from '../lib/dataset.js';
import { useLang, useT } from '../lib/i18n.js';
import type { VariantGroup } from './AddToList.js';
import { Sprite } from './Sprite.js';
import { Button, Chip, Empty, Progress } from './ui.js';

type StatusFilter = 'all' | 'missing' | 'caught';
type ExploreTab = 'cream' | 'sweet' | 'table';

/** Crisp inline SVG icons for the 7 Alcremie Sweets (consistent across OS, retina-sharp, light & dark ready). */
export function SweetIcon({ id, size = 18 }: { id: SweetId; size?: number }) {
  switch (id) {
    case 'STRAWBERRY':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="M12 21c-4.5 0-8-5.2-8-10a6 6 0 0 1 8-5.6A6 6 0 0 1 20 11c0 4.8-3.5 10-8 10Z" fill="#ef4444" stroke="#991b1b" strokeWidth="1.4" />
          <path d="M7.5 7.2c1.5-2.6 3-3.2 4.5-4.2 1.5 1 3 1.6 4.5 4.2-1.8-.3-3-.9-4.5-.1-1.5-.8-2.7-.2-4.5.1Z" fill="#22c55e" stroke="#166534" strokeWidth="1.2" strokeLinejoin="round" />
          <g fill="#fef08a">
            <circle cx="9.2" cy="11.5" r="0.9" />
            <circle cx="14.8" cy="11.5" r="0.9" />
            <circle cx="12" cy="14" r="0.9" />
            <circle cx="10.2" cy="16.8" r="0.85" />
            <circle cx="13.8" cy="16.8" r="0.85" />
          </g>
        </svg>
      );
    case 'BERRY':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="M12 4.5c2.2-1.6 4.5-1.2 5.4.6-2 .8-3.8.5-5.4-.6Z" fill="#22c55e" stroke="#166534" strokeWidth="1" />
          <circle cx="8.2" cy="15" r="4.8" fill="#2563eb" stroke="#1e3a8a" strokeWidth="1.3" />
          <circle cx="15.8" cy="15" r="4.8" fill="#1d4ed8" stroke="#1e3a8a" strokeWidth="1.3" />
          <circle cx="12" cy="10.2" r="4.8" fill="#3b82f6" stroke="#1e3a8a" strokeWidth="1.3" />
          <circle cx="10.5" cy="8.7" r="1.2" fill="#bfdbfe" />
          <circle cx="6.8" cy="13.6" r="1.1" fill="#93c5fd" />
          <circle cx="14.6" cy="13.6" r="1" fill="#93c5fd" />
        </svg>
      );
    case 'LOVE':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="M12 20.5S4 15.2 4 9.6A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 8 2.8c0 5.6-8 10.9-8 10.9Z" fill="#ec4899" stroke="#9d174d" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M7.6 9.5a2 2 0 0 1 2.2-2" stroke="#fbcfe8" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'STAR':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="m12 2.8 2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.2 6-.9L12 2.8Z" fill="#facc15" stroke="#a16207" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="m12 6.2 1.2 2.5" stroke="#fef9c3" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'CLOVER':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="M12 13v7.5" stroke="#15803d" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="9" cy="8.8" r="3.8" fill="#22c55e" stroke="#166534" strokeWidth="1.2" />
          <circle cx="15" cy="8.8" r="3.8" fill="#22c55e" stroke="#166534" strokeWidth="1.2" />
          <circle cx="9" cy="14.2" r="3.8" fill="#16a34a" stroke="#166534" strokeWidth="1.2" />
          <circle cx="15" cy="14.2" r="3.8" fill="#16a34a" stroke="#166534" strokeWidth="1.2" />
          <circle cx="12" cy="11.5" r="1.4" fill="#bbf7d0" />
        </svg>
      );
    case 'FLOWER':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <g fill="#f97316" stroke="#9a3412" strokeWidth="1.15">
            <circle cx="12" cy="6.2" r="3.4" />
            <circle cx="17.5" cy="10.2" r="3.4" />
            <circle cx="15.4" cy="16.6" r="3.4" />
            <circle cx="8.6" cy="16.6" r="3.4" />
            <circle cx="6.5" cy="10.2" r="3.4" />
          </g>
          <circle cx="12" cy="12" r="3.1" fill="#fde047" stroke="#b45309" strokeWidth="1.1" />
        </svg>
      );
    case 'RIBBON':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <path d="M10.5 11.5 4.2 6.8a1.6 1.6 0 0 0-1.9 2.4l1.5 2.3-1.5 2.3a1.6 1.6 0 0 0 1.9 2.4l6.3-4.7Z" fill="#a855f7" stroke="#6b21a8" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="m13.5 11.5 6.3-4.7a1.6 1.6 0 0 1 1.9 2.4l-1.5 2.3 1.5 2.3a1.6 1.6 0 0 1-1.9 2.4l-6.3-4.7Z" fill="#a855f7" stroke="#6b21a8" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="m10 13.5-2.2 6m6.2-6 2.2 6" stroke="#7e22ce" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="11.5" r="2.7" fill="#d8b4fe" stroke="#6b21a8" strokeWidth="1.3" />
        </svg>
      );
  }
}

function CreamSwatch({ cream, size = 20 }: { cream: CreamDef; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full border border-black/15 shadow-xs dark:border-white/25"
      style={{ width: size, height: size, background: cream.swatch }}
    />
  );
}

function AlcremieArt({
  idx,
  group,
  cream,
  sweet,
  shiny,
  size,
  fill = false,
  className = '',
}: {
  idx: DatasetIndex;
  group?: VariantGroup;
  cream: CreamId;
  sweet: SweetId;
  shiny: boolean;
  size: number;
  /** Responsive fill inside fixed-size grid cells (avoids inline `width/height` overflowing tight mobile cells). */
  fill?: boolean;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const v = group?.variants[0];
  if (fill) {
    const url = (v ? imageUrl(idx, v, shiny) ?? imageUrl(idx, v, false) : null) ?? alcremieFallbackUrl(cream, sweet, shiny);
    if (!url || failedUrl === url) {
      return (
        <span className="pointer-events-none flex h-7 w-7 items-center justify-center rounded-full bg-paper-2" aria-hidden="true">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-line" />
        </span>
      );
    }
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailedUrl(url)}
        className={`pointer-events-none h-full w-full max-h-full max-w-full select-none object-contain ${className}`}
      />
    );
  }
  if (v) {
    return <Sprite idx={idx} variant={v} shiny={shiny} size={size} className={`pointer-events-none scale-100! ${className}`} />;
  }
  return (
    <img
      src={alcremieFallbackUrl(cream, sweet, shiny)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={`pointer-events-none select-none object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

const defaultTab = (): ExploreTab =>
  typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches ? 'table' : 'cream';

export function AlcremieMatrix({
  idx,
  groupsByKey,
  shiny,
  variantStatus,
  multi,
  selectedKeys,
  quickMode,
  searchQuery,
  initialCream = 'VANILLA_CREAM',
  initialSweet = 'STRAWBERRY',
  onAdd,
  onToggleBatch,
  onManage,
}: {
  idx: DatasetIndex;
  groupsByKey: Map<string, VariantGroup>;
  shiny: boolean;
  variantStatus: Map<string, 'caught' | 'present'>;
  multi: boolean;
  selectedKeys: Set<string>;
  quickMode: boolean;
  searchQuery: string;
  initialCream?: CreamId;
  initialSweet?: SweetId;
  onAdd: (g: VariantGroup) => void;
  onToggleBatch: (groups: VariantGroup[]) => void;
  onManage?: (g: VariantGroup) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [tab, setTab] = useState<ExploreTab>(defaultTab);
  const [cream, setCream] = useState<CreamId>(initialCream);
  const [sweet, setSweet] = useState<SweetId>(initialSweet);
  const [hover, setHover] = useState<{ cream: CreamId; sweet: SweetId } | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const creamDef = CREAM_BY_ID.get(cream)!;
  const activeKey = alcremieVariantKey(cream, sweet);
  const activeGroup = groupsByKey.get(activeKey);
  const activeStatus = variantStatus.get(activeKey);
  const activeSelected = selectedKeys.has(activeKey);
  const pickCream = setCream;

  const counts = useMemo(() => {
    let caught = 0;
    let tracked = 0;
    const byCream = new Map<CreamId, number>();
    const bySweet = new Map<SweetId, number>();
    for (const c of ALCREMIE_CREAMS) {
      let rc = 0;
      for (const s of ALCREMIE_SWEETS) {
        const st = variantStatus.get(alcremieVariantKey(c.id, s.id));
        if (st) tracked += 1;
        if (st === 'caught') {
          caught += 1;
          rc += 1;
          bySweet.set(s.id, (bySweet.get(s.id) ?? 0) + 1);
        }
      }
      byCream.set(c.id, rc);
    }
    return { caught, tracked, byCream, bySweet };
  }, [variantStatus]);

  const creamLabel = (c: CreamDef, short = false) =>
    lang === 'fr' ? (short ? c.frShort : c.fr) : (short ? c.enShort : c.en);
  const sweetLabel = (id: SweetId, short = false) => {
    const s = SWEET_BY_ID.get(id)!;
    return lang === 'fr' ? (short ? s.frShort : s.fr) : (short ? s.enShort : s.en);
  };

  const q = normalize(searchQuery);
  const matchesCell = (c: CreamDef, sId: SweetId) => {
    const st = variantStatus.get(alcremieVariantKey(c.id, sId));
    if (filter === 'caught' && st !== 'caught') return false;
    if (filter === 'missing' && st === 'caught') return false;
    if (!q) return true;
    const s = SWEET_BY_ID.get(sId)!;
    return normalize(`${c.fr} ${c.en} ${s.fr} ${s.en}`).includes(q);
  };

  const searchMatches = useMemo(() => {
    if (!q || tab === 'table') return [];
    const out: { cream: CreamDef; sweet: SweetId }[] = [];
    for (const c of ALCREMIE_CREAMS) {
      for (const s of ALCREMIE_SWEETS) {
        if (matchesCell(c, s.id)) out.push({ cream: c, sweet: s.id });
      }
    }
    return out;
  }, [q, tab, filter, variantStatus]);

  const toggleRow = (cId: CreamId) => {
    const list = ALCREMIE_SWEETS.map((s) => groupsByKey.get(alcremieVariantKey(cId, s.id))).filter((g): g is VariantGroup => !!g);
    if (list.length) onToggleBatch(list);
  };

  const toggleCol = (sId: SweetId) => {
    const list = ALCREMIE_CREAMS.map((c) => groupsByKey.get(alcremieVariantKey(c.id, sId))).filter((g): g is VariantGroup => !!g);
    if (list.length) onToggleBatch(list);
  };

  const onCellKeyDown = (e: KeyboardEvent<HTMLButtonElement>, ci: number, si: number) => {
    let nci = ci;
    let nsi = si;
    if (e.key === 'ArrowUp') nci = (ci + ALCREMIE_CREAMS.length - 1) % ALCREMIE_CREAMS.length;
    else if (e.key === 'ArrowDown') nci = (ci + 1) % ALCREMIE_CREAMS.length;
    else if (e.key === 'ArrowLeft') nsi = (si + ALCREMIE_SWEETS.length - 1) % ALCREMIE_SWEETS.length;
    else if (e.key === 'ArrowRight') nsi = (si + 1) % ALCREMIE_SWEETS.length;
    else return;
    e.preventDefault();
    const nc = ALCREMIE_CREAMS[nci]!.id;
    const ns = ALCREMIE_SWEETS[nsi]!.id;
    pickCream(nc);
    setSweet(ns);
    cellRefs.current.get(`${nc}:${ns}`)?.focus();
  };

  const hiCream = hover?.cream ?? cream;
  const hiSweet = hover?.sweet ?? sweet;

  const renderComboCard = (c: CreamDef, sId: SweetId, subtitleMode: 'sweet' | 'cream' | 'both') => {
    const key = alcremieVariantKey(c.id, sId);
    const grp = groupsByKey.get(key);
    const st = variantStatus.get(key);
    const picked = selectedKeys.has(key);
    const visible = matchesCell(c, sId);
    const fullName = `${creamLabel(c)} — ${sweetLabel(sId)}`;
    return (
      <li key={key}>
        <button
          type="button"
          data-mon
          data-caught={st === 'caught' || undefined}
          aria-label={fullName}
          aria-pressed={multi ? picked : undefined}
          onClick={() => {
            pickCream(c.id);
            setSweet(sId);
            if (grp) onAdd(grp);
          }}
          className={`card relative flex h-full w-full flex-col items-center px-1.5 pb-2 pt-2.5 text-center transition hover:brightness-[0.98] active:scale-[0.97] ${
            picked ? 'ring-[3px] ring-go' : quickMode && st === 'caught' ? 'ring-2 ring-go' : quickMode && st === 'present' ? 'ring-2 ring-sky' : ''
          } ${visible ? '' : 'opacity-25 grayscale-[0.5]'}`}
        >
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-1 -z-0 rounded-full opacity-70"
              style={{ background: shiny ? 'rgb(90 96 112 / 0.25)' : c.glow }}
            />
            <AlcremieArt idx={idx} group={grp} cream={c.id} sweet={sId} shiny={shiny} size={68} className="relative z-1" />
            {st && (
              <span
                className={`absolute -right-1 top-0 z-2 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[9px] font-bold text-white shadow-xs ${
                  st === 'caught' ? 'bg-go' : 'bg-sky'
                }`}
              >
                {st === 'caught' ? '✓' : '•'}
              </span>
            )}
          </div>
          {subtitleMode === 'sweet' && (
            <span className="mt-1 inline-flex max-w-full items-center gap-1 text-xs font-bold leading-tight text-ink">
              <SweetIcon id={sId} size={14} />
              <span className="truncate">{sweetLabel(sId, true)}</span>
            </span>
          )}
          {subtitleMode === 'cream' && (
            <span className="mt-1 inline-flex max-w-full items-center gap-1 text-xs font-bold leading-tight text-ink">
              <CreamSwatch cream={c} size={12} />
              <span className="truncate">{creamLabel(c, true)}</span>
            </span>
          )}
          {subtitleMode === 'both' && (
            <>
              <span className="mt-1 inline-flex max-w-full items-center gap-1 text-[11px] font-bold leading-tight text-ink">
                <CreamSwatch cream={c} size={11} />
                <span className="truncate">{creamLabel(c, true)}</span>
              </span>
              <span className="mt-0.5 inline-flex max-w-full items-center gap-1 text-[10px] font-semibold leading-tight text-ink-2">
                <SweetIcon id={sId} size={12} />
                <span className="truncate">{sweetLabel(sId, true)}</span>
              </span>
            </>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="mb-5 space-y-3">
      {/* Sub-mode switcher (By cream / By sweet / 9×7 chart) + status filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t.alcremie_view_label}>
          {(['cream', 'sweet', 'table'] as const).map((m) => (
            <Chip key={m} role="tab" aria-selected={tab === m} active={tab === m} onClick={() => { setHover(null); setTab(m); }} className="min-h-8 px-2.5 text-xs">
              {t.alcremie_tab[m]}
            </Chip>
          ))}
        </div>
        {counts.tracked > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label={t.alcremie_progress_label}>
            {(['all', 'missing', 'caught'] as const).map((f) => (
              <Chip key={f} active={filter === f} onClick={() => setFilter(f)} className="min-h-7 px-2 text-[11px]">
                {t.alcremie_filter[f]}
              </Chip>
            ))}
          </div>
        )}
      </div>

      {/* Collection progress bar when user tracks at least one form */}
      {counts.tracked > 0 && (
        <div className="card space-y-1 px-3 py-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-ink-2">{t.alcremie_progress_label}</span>
            <span className="tnum font-bold text-ink">{counts.caught} / 63</span>
          </div>
          <Progress done={counts.caught} total={63} label={`${counts.caught} / 63`} />
        </div>
      )}

      {shiny && <p className="px-0.5 text-xs text-ink-3">✨ {t.alcremie_shiny_note}</p>}

      {/* Active search in card modes: show matching combos straight away */}
      {q && tab !== 'table' ? (
        searchMatches.length ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {searchMatches.map(({ cream: c, sweet: sId }) => renderComboCard(c, sId, 'both'))}
          </ul>
        ) : (
          <Empty>{t.nothing_here}</Empty>
        )
      ) : tab === 'cream' ? (
        /* ── BY CREAM: 9 swatches -> 7 big Sweet cards (zero horizontal scroll on phones!) ── */
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 md:grid-cols-9" role="radiogroup" aria-label={t.alcremie_tab.cream}>
            {ALCREMIE_CREAMS.map((c) => {
              const active = cream === c.id;
              const rc = counts.byCream.get(c.id) ?? 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickCream(c.id)}
                  className={`flex min-h-10 items-center gap-1.5 rounded-xl border px-2 py-1.5 text-left text-xs font-semibold transition active:scale-[0.97] ${
                    active ? 'border-go bg-go-soft text-go-ink ring-1 ring-go' : 'border-line bg-card text-ink hover:bg-paper-2/60'
                  }`}
                >
                  <CreamSwatch cream={c} size={16} />
                  <span className="min-w-0 flex-1 truncate leading-tight">{creamLabel(c, true)}</span>
                  {counts.tracked > 0 && <span className="tnum shrink-0 text-[10px] opacity-75">{rc}/7</span>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <CreamSwatch cream={creamDef} size={18} />
              <span>{creamLabel(creamDef)}</span>
              <span className="tnum text-xs font-normal text-ink-3">7</span>
            </div>
            {multi && (
              <button type="button" onClick={() => toggleRow(cream)} className="text-xs font-bold text-sky hover:underline">
                {t.alcremie_toggle_all_group(7)}
              </button>
            )}
          </div>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-7">
            {ALCREMIE_SWEETS.map((s) => renderComboCard(creamDef, s.id, 'sweet'))}
          </ul>
        </div>
      ) : tab === 'sweet' ? (
        /* ── BY SWEET: 7 SVG pills -> 3×3 grid of 9 Creams (zero horizontal scroll on phones!) ── */
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.alcremie_tab.sweet}>
            {ALCREMIE_SWEETS.map((s) => {
              const active = sweet === s.id;
              const sc = counts.bySweet.get(s.id) ?? 0;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSweet(s.id)}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition active:scale-[0.97] ${
                    active ? 'border-go bg-go-soft text-go-ink ring-1 ring-go' : 'border-line bg-card text-ink hover:bg-paper-2/60'
                  }`}
                >
                  <SweetIcon id={s.id} size={17} />
                  <span>{sweetLabel(s.id, true)}</span>
                  {counts.tracked > 0 && <span className="tnum text-[10px] opacity-75">{sc}/9</span>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <SweetIcon id={sweet} size={18} />
              <span>{sweetLabel(sweet)}</span>
              <span className="tnum text-xs font-normal text-ink-3">9</span>
            </div>
            {multi && (
              <button type="button" onClick={() => toggleCol(sweet)} className="text-xs font-bold text-sky hover:underline">
                {t.alcremie_toggle_all_group(9)}
              </button>
            )}
          </div>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-9">
            {ALCREMIE_CREAMS.map((c) => renderComboCard(c, sweet, 'cream'))}
          </ul>
        </div>
      ) : (
        /* ── FULL 9×7 INTERACTIVE MATRIX (fits 360px phone WITHOUT horizontal scroll & full labels on desktop!) ── */
        <div className="space-y-2.5">
          {/* Compact selected-combo preview bar */}
          <div className="card flex items-center gap-3 p-2.5 sm:p-3">
            <div
              className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line/70 sm:h-20 sm:w-20"
              style={{
                background: shiny
                  ? 'radial-gradient(circle at 50% 42%, rgb(110 115 130 / 0.36), rgb(24 26 32 / 0.14) 72%)'
                  : `radial-gradient(circle at 50% 42%, ${creamDef.glow}, transparent 76%)`,
              }}
            >
              <AlcremieArt key={`${activeKey}-${shiny ? 's' : 'n'}`} idx={idx} group={activeGroup} cream={cream} sweet={sweet} shiny={shiny} size={72} />
              {activeStatus && (
                <span
                  className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-0.5 text-[10px] font-bold text-white shadow-xs ${activeStatus === 'caught' ? 'bg-go' : 'bg-sky'}`}
                >
                  {activeStatus === 'caught' ? '✓' : '•'}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <CreamSwatch cream={creamDef} size={14} />
                <span className="truncate text-sm font-extrabold text-ink">{creamLabel(creamDef)}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-ink-2">
                <SweetIcon id={sweet} size={14} />
                <span className="truncate">{sweetLabel(sweet)}</span>
              </div>
              <p className="mt-0.5 hidden text-[11px] text-ink-3 sm:block">
                {multi ? t.alcremie_matrix_multi_hint : quickMode ? t.alcremie_matrix_quick_hint : t.alcremie_matrix_hint}
              </p>
            </div>
            {activeGroup && (
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  tone={activeSelected ? 'quiet' : 'primary'}
                  className="min-h-9 px-3 text-xs"
                  onClick={() => onAdd(activeGroup)}
                >
                  {multi
                    ? (activeSelected ? `✓ ${t.alcremie_selected}` : t.alcremie_select)
                    : quickMode
                      ? (activeStatus ? t.alcremie_toggle_remove : `+ ${t.add}`)
                      : `+ ${t.add}`}
                </Button>
                {onManage && !multi && (
                  <Button tone="ghost" className="min-h-9 px-2 text-xs" onClick={() => onManage(activeGroup)} aria-label={t.entry_options}>
                    ⚙
                  </Button>
                )}
              </div>
            )}
          </div>

          <section
            className="card overflow-hidden p-0"
            aria-label={t.alcremie_view_matrix}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null);
            }}
          >
            <div
              role="grid"
              aria-label={t.alcremie_view_matrix}
              className="grid grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] gap-px bg-line/45 text-center md:grid-cols-[10.5rem_repeat(7,minmax(0,1fr))]"
            >
              {/* Header row */}
              <div role="columnheader" className="flex items-center bg-card px-1 py-1.5 text-left text-[11px] font-bold text-ink-3 md:px-3">
                <span className="hidden md:inline">{t.alcremie_corner_label}</span>
              </div>
              {ALCREMIE_SWEETS.map((s) => {
                const colHi = hiSweet === s.id;
                const colCaught = counts.bySweet.get(s.id) ?? 0;
                return (
                  <div key={s.id} role="columnheader" className={colHi ? 'bg-go-soft/75' : 'bg-paper-2/70'}>
                    <button
                      type="button"
                      onClick={() => {
                        setHover(null);
                        if (multi) toggleCol(s.id);
                        else setSweet(s.id);
                      }}
                      aria-label={multi ? t.alcremie_toggle_col(sweetLabel(s.id)) : sweetLabel(s.id)}
                      title={multi ? t.alcremie_toggle_col(sweetLabel(s.id)) : sweetLabel(s.id)}
                      className="flex h-full w-full touch-manipulation select-none flex-col items-center justify-center gap-0.5 overflow-hidden py-1.5 text-[11px] font-bold text-ink transition-colors hover:bg-paper-2/80 active:bg-go-soft"
                    >
                      <SweetIcon id={s.id} size={18} />
                      <span className="hidden leading-tight md:inline">{sweetLabel(s.id, true)}</span>
                      {counts.tracked > 0 && (
                        <span className={`tnum hidden text-[10px] font-semibold md:inline ${colCaught === 9 ? 'text-go-ink' : 'text-ink-3'}`}>
                          {colCaught}/9
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}

              {/* 9 Cream rows × 7 Sweet cells (explicit fixed heights prevent mobile WebKit table/aspect-square hit drift) */}
              {ALCREMIE_CREAMS.map((c, ci) => {
                const rowHi = hiCream === c.id;
                const rowCaught = counts.byCream.get(c.id) ?? 0;
                return (
                  <Fragment key={c.id}>
                    <div
                      role="rowheader"
                      className={`h-11 sm:h-14 md:h-[66px] ${rowHi ? 'bg-go-soft/80 dark:bg-paper-2' : 'bg-card'}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setHover(null);
                          if (multi) toggleRow(c.id);
                          else pickCream(c.id);
                        }}
                        aria-label={multi ? t.alcremie_toggle_row(creamLabel(c)) : creamLabel(c)}
                        title={multi ? t.alcremie_toggle_row(creamLabel(c)) : creamLabel(c)}
                        className="flex h-full w-full touch-manipulation select-none items-center justify-center gap-2 overflow-hidden px-0.5 text-left transition-colors hover:bg-paper-2/60 active:bg-go-soft md:justify-start md:px-2.5"
                      >
                        <CreamSwatch cream={c} size={20} />
                        <span className="hidden min-w-0 flex-1 md:block">
                          <span className="block truncate text-xs font-bold leading-tight text-ink">{creamLabel(c)}</span>
                          {counts.tracked > 0 && (
                            <span className={`tnum block text-[10px] font-medium ${rowCaught === 7 ? 'text-go-ink' : 'text-ink-3'}`}>
                              {rowCaught}/7
                            </span>
                          )}
                        </span>
                      </button>
                    </div>
                    {ALCREMIE_SWEETS.map((s, si) => {
                      const key = alcremieVariantKey(c.id, s.id);
                      const grp = groupsByKey.get(key);
                      const st = variantStatus.get(key);
                      const picked = selectedKeys.has(key);
                      const isActive = cream === c.id && sweet === s.id;
                      const colHi = hiSweet === s.id;
                      const visible = matchesCell(c, s.id);
                      const label = `${creamLabel(c)} — ${sweetLabel(s.id)}`;
                      return (
                        <div
                          key={s.id}
                          role="gridcell"
                          className={`h-11 overflow-hidden sm:h-14 md:h-[66px] ${
                            rowHi || colHi ? 'bg-go-soft/30' : 'bg-card'
                          }`}
                        >
                          <button
                            ref={(el) => {
                              const rk = `${c.id}:${s.id}`;
                              if (el) cellRefs.current.set(rk, el);
                              else cellRefs.current.delete(rk);
                            }}
                            type="button"
                            aria-label={label}
                            aria-pressed={multi ? picked : isActive}
                            title={label}
                            onPointerEnter={(e) => {
                              if (e.pointerType === 'mouse') setHover({ cream: c.id, sweet: s.id });
                            }}
                            onKeyDown={(e) => onCellKeyDown(e, ci, si)}
                            onClick={() => {
                              const wasActive = cream === c.id && sweet === s.id;
                              setHover(null);
                              pickCream(c.id);
                              setSweet(s.id);
                              if (!grp) return;
                              if (multi || quickMode || wasActive) onAdd(grp);
                            }}
                            className={`group relative flex h-full w-full touch-manipulation select-none items-center justify-center overflow-hidden p-0.5 transition-colors active:bg-go-soft sm:p-1 ${
                              picked
                                ? 'bg-go-soft ring-2 ring-inset ring-go'
                                : isActive
                                  ? 'bg-go-soft/80 ring-2 ring-inset ring-go'
                                  : 'hover:bg-paper-2/70'
                            } ${visible ? '' : 'opacity-20 grayscale-[0.55]'}`}
                          >
                            <AlcremieArt
                              idx={idx}
                              group={grp}
                              cream={c.id}
                              sweet={s.id}
                              shiny={shiny}
                              size={56}
                              fill
                              className="md:transition-transform md:duration-150 md:group-hover:scale-105"
                            />
                            {st && (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute right-0.5 top-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full text-[7px] font-bold text-white md:right-1 md:top-1 md:h-4 md:min-w-4 md:text-[9px] ${
                                  st === 'caught' ? 'bg-go' : 'bg-sky'
                                }`}
                              >
                                <span className="hidden md:inline">{st === 'caught' ? '✓' : '•'}</span>
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </Fragment>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/** Compact Cream × Sweet preview shown on #868 Milcery, linking straight into #869's explorer. */
export function AlcremieMiniGuide({
  idx,
  shiny,
  targetListId,
}: {
  idx: DatasetIndex;
  shiny: boolean;
  targetListId?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const [cream, setCream] = useState<CreamId>('VANILLA_CREAM');
  const [sweet, setSweet] = useState<SweetId>('STRAWBERRY');
  const cDef = CREAM_BY_ID.get(cream)!;
  const sDef = SWEET_BY_ID.get(sweet)!;
  const v = idx.variantByKey.get(alcremieVariantKey(cream, sweet));

  const params = new URLSearchParams({ cream, sweet });
  if (targetListId) params.set('to', targetListId);

  return (
    <section className="card mb-4 p-3" aria-label={t.alcremie_mini_title}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-ink">{t.alcremie_mini_title}</h2>
          <p className="text-[11px] text-ink-3">{t.alcremie_go_pending}</p>
        </div>
        <Link to={`/dex/869?${params.toString()}`} className="text-xs font-bold text-sky hover:underline">
          {t.alcremie_open_matrix} →
        </Link>
      </div>
      <div className="flex items-center gap-3">
        <Link
          to={`/dex/869?${params.toString()}`}
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line bg-paper-2/40 transition hover:brightness-[0.98]"
          aria-label={`${lang === 'fr' ? cDef.fr : cDef.en} — ${lang === 'fr' ? sDef.fr : sDef.en}`}
        >
          {v ? (
            <Sprite idx={idx} variant={v} shiny={shiny} size={58} className="scale-100!" />
          ) : (
            <img src={alcremieFallbackUrl(cream, sweet, shiny)} alt="" width={58} height={58} className="object-contain" />
          )}
        </Link>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t.alcremie_tab.cream}>
            {ALCREMIE_CREAMS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={lang === 'fr' ? c.fr : c.en}
                aria-pressed={cream === c.id}
                title={lang === 'fr' ? c.fr : c.en}
                onClick={() => setCream(c.id)}
                className={`rounded-full p-0.5 transition ${cream === c.id ? 'ring-2 ring-go' : 'opacity-80 hover:opacity-100'}`}
              >
                <CreamSwatch cream={c} size={18} />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t.alcremie_tab.sweet}>
            {ALCREMIE_SWEETS.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-label={lang === 'fr' ? s.fr : s.en}
                aria-pressed={sweet === s.id}
                title={lang === 'fr' ? s.fr : s.en}
                onClick={() => setSweet(s.id)}
                className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
                  sweet === s.id ? 'border-go bg-go-soft ring-1 ring-go' : 'border-line bg-card hover:bg-paper-2'
                }`}
              >
                <SweetIcon id={s.id} size={15} />
              </button>
            ))}
          </div>
          <p className="truncate text-[11px] font-semibold text-ink-2">
            {lang === 'fr' ? `${cDef.fr} · ${sDef.fr}` : `${cDef.en} · ${sDef.en}`}
          </p>
        </div>
      </div>
    </section>
  );
}
