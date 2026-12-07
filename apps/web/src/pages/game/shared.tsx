/** Pieces every tab of the Game page uses: a Pokémon tile, a section, the live clock, an error. */

import { useEffect, useState, type ReactNode } from 'react';
import { useDataset, type DatasetIndex } from '../../lib/dataset.js';
import { Button } from '../../components/ui.js';
import { Link } from 'react-router';
import { Sparkle } from '../../components/Sprite.js';
import { Badge, Empty } from '../../components/ui.js';
import { useLang, useT } from '../../lib/i18n.js';
import { EVENT_MARK } from '../../components/GameTools.js';
import { cpmAt, cpOf, type HuntMatchKind } from '@mydexpogo/shared';
import { countdownOf, dexFromImage, liveName, type LivePokemon } from '../../lib/live.js';
import { Raids } from './RaidsTab.js';

/** Ticks every 60 s so live countdown badges stay fresh while the Game tab stays open. */
export function useNowMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function CountdownBadge({ e, now }: { e: { start?: string | null; end?: string | null }; now: number }) {
  const t = useT();
  const { lang } = useLang();
  const cd = countdownOf(e, lang, now);
  if (!cd) return null;
  return (
    <Badge tone={cd.kind === 'ends' ? 'grass' : 'datamined'}>
      {cd.kind === 'ends' ? t.countdown_ends_in(cd.text) : t.countdown_starts_in(cd.text)}
    </Badge>
  );
}

export const ENDING_SOON_MS = 24 * 3600_000;

/** Small Pokémon picture from Leek Duck, linked to our Pokédex entry when the file name tells us the species. */
/** A Pokémon from Leek Duck; `event` names the event that brings it (blue), `wanted` highlights missing collection entries (green for confirmed, amber `?` for uncertain hidden forms like Meteor Minior). */
export function Mon({ p, size = 56, caption = true, event, wanted = false, regional = false, sub }: { p: LivePokemon; size?: number; caption?: boolean; event?: string; wanted?: boolean | HuntMatchKind | null; regional?: boolean; sub?: string }) {
  const t = useT();
  const { lang } = useLang();
  const idx = useDataset().data;
  const dex = dexFromImage(p.image);
  const isMaybe = wanted === 'maybe';
  const isExact = wanted === true || wanted === 'exact';
  const body = (
    <span className="flex flex-col items-center text-center">
      <span className="relative">
        <img src={p.image} alt="" width={size} height={size} loading="lazy" className="object-contain" style={{ width: size, height: size }} />
        {p.canBeShiny && <Sparkle className="absolute -right-1 top-0 text-shiny" />}
        {isExact && (
          <span className="absolute -left-1 top-0 rounded-full bg-go px-1 text-[8px] font-bold leading-3.5 text-white" title={t.game_wanted_badge}>
            ★
          </span>
        )}
        {isMaybe && (
          <span className="absolute -left-1 top-0 rounded-full bg-amber-500 px-1 text-[9px] font-black leading-3.5 text-slate-950" title={t.game_maybe_badge}>
            ?
          </span>
        )}
        {regional && (
          <span className="absolute -bottom-0.5 -right-1 text-[11px] leading-none" title={t.egg_regional} aria-label={t.egg_regional}>
            🌍
          </span>
        )}
      </span>
      {caption && <span className="mt-0.5 line-clamp-2 w-[4.5rem] text-[11px] font-semibold leading-tight">{liveName(p.name, p.image, idx, lang)}</span>}
      {sub && <span className="tnum w-[4.5rem] truncate text-[11px] font-semibold leading-tight text-ink-3">{sub}</span>}
    </span>
  );
  const look = `inline-flex flex-col items-center rounded-lg p-0.5 ${
    isExact ? 'bg-go-soft/50 ring-2 ring-go/70' : isMaybe ? 'bg-amber-500/12 ring-2 ring-amber-500/65' : event ? EVENT_MARK : ''
  }`;
  const title = [isExact ? t.game_wanted_badge : isMaybe ? t.game_maybe_badge : '', regional ? t.egg_regional : '', event ?? ''].filter(Boolean).join(' · ') || undefined;
  return dex ? (
    <Link to={`/dex/${dex}`} title={title} className={`${look} hover:bg-paper-2`}>{body}</Link>
  ) : (
    <span title={title} className={look}>{body}</span>
  );
}

export function Section({ title, count, subtitle, action, children }: { title: ReactNode; count?: number; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-6">
      <div className={`${subtitle ? 'mb-0.5' : 'mb-2'} flex items-baseline gap-2`}>
        <h2 className="min-w-0 flex-1 text-base font-bold">
          {title} {count !== undefined && <span className="tnum font-normal text-ink-3">{count}</span>}
        </h2>
        {action}
      </div>
      {subtitle && <p className="mb-2 text-xs text-ink-3">{subtitle}</p>}
      {children}
    </section>
  );
}

/** Live data that did not come: say so, and let the player try again. */
export function LiveError({ retry }: { retry: () => void }) {
  const t = useT();
  return (
    <Empty>
      {t.live_error}
      <br />
      <Button tone="ghost" className="mt-3" onClick={retry}>{t.retry}</Button>
    </Empty>
  );
}

/**
 * The CP range of a raid catch, as the game gives it: level 20 (25 when weather boosted), IVs 10 to 15 (or 6 to 15 for Shadow Raids).
 * A Mega or Primal boss is caught in its normal form.
 */
export function raidCatchCp(idx: DatasetIndex, liveKeyOf: string | null, shadow = false): { normal: [number, number]; boosted: [number, number] } | null {
  const key = liveKeyOf?.replace(/\.f(MEGA(?:_[A-Z0-9_]+)?|PRIMAL)$/, '');
  const p = key ? idx.pvpByKey.get(key) ?? idx.pvpByKey.get(key.split('.')[0]!) : undefined;
  const cpm = idx.ds.pvp?.cpm;
  if (!p || !cpm) return null;
  const minIv = shadow ? 6 : 10;
  const at = (level: number, iv: number) => cpOf(p, { atk: iv, def: iv, sta: iv }, cpmAt(cpm, level));
  return { normal: [at(20, minIv), at(20, 15)], boosted: [at(25, minIv), at(25, 15)] };
}
