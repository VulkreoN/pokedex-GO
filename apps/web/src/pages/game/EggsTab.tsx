/** Game tab: what hatches from each egg. */

import { useState } from 'react';
import { normalize, useDataset } from '../../lib/dataset.js';
import { Sparkle } from '../../components/Sprite.js';
import { Chip, Empty, Spinner } from '../../components/ui.js';
import { useLang, useT } from '../../lib/i18n.js';
import { EventLegend, useEventMarks, useMissingHunts } from '../../components/GameTools.js';
import { dexFromImage, liveName, useEggs } from '../../lib/live.js';
import { LiveError, Mon, Section } from './shared.js';
import { HiddenLeaf } from '../../components/ViridianNotebook.js';

export function Eggs() {
  const t = useT();
  const { lang } = useLang();
  const q = useEggs();
  const idx = useDataset().data;
  const eventOf = useEventMarks('eggs');
  const { hasMissing, isWanted, matchOf } = useMissingHunts();
  const [distFilter, setDistFilter] = useState<string>('all');
  const [onlyHunts, setOnlyHunts] = useState(false);
  const [shinyOnly, setShinyOnly] = useState(false);
  const [query, setQuery] = useState('');
  if (q.isPending) return <Spinner />;
  if (q.isError) return <LiveError retry={() => void q.refetch()} />;

  type EggItem = NonNullable<typeof q.data>[number];
  const poolTitle = (e: EggItem) =>
    e.eggType + (e.isAdventureSync ? ` · ${t.adventure_sync}` : '') + (e.isGiftExchange ? ` · ${t.gift_egg}` : '');
  const poolSubtitle = (e: EggItem): string | undefined => {
    if (e.isAdventureSync) return t.egg_source_sync(e.eggType);
    if (e.isGiftExchange) return t.egg_source_mateo;
    if (e.eggType.startsWith('1 ')) return t.egg_source_daily;
    if (e.eggType.startsWith('7 ')) return t.egg_source_gifts;
    if (e.eggType.startsWith('12 ')) return t.egg_source_rocket;
    if (/^(2|5|10)\s/.test(e.eggType)) return t.egg_source_stops;
    return undefined;
  };

  // Distance chips keep 5 km / 7 km / 10 km unified (e.g. tapping 7 km shows friend gifts + Mateo Routes together).
  const distances = [...new Set(q.data.map((e) => e.eggType))];
  const normQ = normalize(query);
  const matchMon = (m: EggItem) => {
    if (distFilter !== 'all' && m.eggType !== distFilter) return false;
    if (onlyHunts && !isWanted(m.image, m.name, 'egg', m.canBeShiny)) return false;
    if (shinyOnly && !m.canBeShiny) return false;
    if (!normQ) return true;
    const localN = liveName(m.name, m.image, idx, lang);
    const dex = dexFromImage(m.image);
    return normalize(`${m.name} ${localN} ${dex ?? ''}`).includes(normQ);
  };

  const pools = new Map<string, { title: string; subtitle?: string; mons: EggItem[] }>();
  for (const e of q.data) {
    if (!matchMon(e)) continue;
    const key = `${e.eggType}|${Number(e.isAdventureSync)}|${Number(e.isGiftExchange)}`;
    const pool = pools.get(key) ?? pools.set(key, { title: poolTitle(e), subtitle: poolSubtitle(e), mons: [] }).get(key)!;
    pool.mons.push(e);
  }
  const shownPools = [...pools.values()];
  const anyWanted = hasMissing && q.data.some((m) => isWanted(m.image, m.name, 'egg', m.canBeShiny));

  const byTier = (mons: EggItem[]) => {
    const tiers = new Map<number, EggItem[]>();
    for (const m of mons) {
      const r = Math.max(0, Math.min(5, m.rarity || 0));
      (tiers.get(r) ?? tiers.set(r, []).get(r)!).push(m);
    }
    return [...tiers.entries()].sort((a, b) => a[0] - b[0]);
  };
  return (
    <>
      <div className="relative mb-2">
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.egg_search}
          aria-label={t.egg_search}
          className="min-h-10 w-full rounded-xl border border-field bg-card px-3 pr-9 text-[16px] placeholder:text-ink-3 focus:border-sky"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label={t.search_clear} className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2">
            ✕
          </button>
        )}
      </div>
      <div className="mb-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
        <Chip active={distFilter === 'all'} onClick={() => setDistFilter('all')} className="min-h-8 shrink-0 px-2.5 text-xs">{t.filter_all}</Chip>
        {distances.map((d) => (
          <Chip key={d} active={distFilter === d} onClick={() => setDistFilter(distFilter === d ? 'all' : d)} className="min-h-8 shrink-0 px-2.5 text-xs">
            {d}
          </Chip>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {anyWanted && (
          <Chip active={onlyHunts} onClick={() => setOnlyHunts((v) => !v)} className="min-h-8 px-2.5 text-xs">{t.game_my_hunts}</Chip>
        )}
        <Chip active={shinyOnly} onClick={() => setShinyOnly((v) => !v)} className="min-h-8 px-2.5 text-xs">
          <Sparkle className={shinyOnly ? 'text-shiny' : ''} /> {t.game_shiny_possible}
        </Chip>
      </div>
      <EventLegend marks={shownPools.flatMap((p) => p.mons.map((m) => eventOf(m.image, m.name)))} />
      {shownPools.length === 0 && <Empty>{t.nothing_here}</Empty>}
      {shownPools.map((pool) => {
        const tiers = byTier(pool.mons);
        const showTiers = tiers.length > 1;
        return (
          <Section key={pool.title} title={pool.title} count={pool.mons.length} subtitle={pool.subtitle}>
            {showTiers ? (
              <div className="space-y-3">
                {tiers.map(([tier, list]) => (
                  <div key={tier}>
                    {tier > 0 && (
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink-2">
                        <span aria-hidden="true">{'🥚'.repeat(tier)}</span>
                        <span>{t.egg_rarity_tier[tier] ?? (lang === 'fr' ? `Palier ${tier}` : `Tier ${tier}`)}</span>
                        <span className="tnum font-normal text-ink-3">{list.length}</span>
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {list.map((m, i) => (
                        <Mon key={`${m.name}-${i}`} p={m} event={eventOf(m.image, m.name)} wanted={matchOf(m.image, m.name, 'egg', m.canBeShiny)} regional={m.isRegional} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {pool.mons.map((m, i) => (
                  <Mon key={`${m.name}-${i}`} p={m} event={eventOf(m.image, m.name)} wanted={matchOf(m.image, m.name, 'egg', m.canBeShiny)} regional={m.isRegional} />
                ))}
              </div>
            )}
          </Section>
        );
      })}
      <div className="flex justify-end">
        <HiddenLeaf spot="eggs" />
      </div>
    </>
  );
}
