/** Game tab: this week's raid bosses, Raid Hours and the next bosses. */

import { useMemo, useState } from 'react';
import { useDataset } from '../../lib/dataset.js';
import { useSearchParams } from 'react-router';
import { Sparkle } from '../../components/Sprite.js';
import { Badge, Chip, Empty, Spinner } from '../../components/ui.js';
import { useLang, useT } from '../../lib/i18n.js';
import { CountersSheet, EVENT_MARK, EventLegend, useEventMarks, useFromImage, useKnownPokemon, useMissingHunts } from '../../components/GameTools.js';
import { liveKey, useTools } from '../../lib/tools.js';
import { inferRaidTier, raidBossSummary, weatherFr, type HuntSource, type RaidDifficultyTier, type ToolPokemon } from '@mydexpogo/shared';
import { TYPE_COLORS, TypeBadge } from '../../components/TypeBadge.js';
import { RAID_TIERS, announcedBosses, countdownOf, currentRaidBosses, formatHours, raidSchedule, type CurrentBoss, type RaidTier, dexFromImage, eventStatus, eventTitle, liveName, formatRange, formatUntil, useRaids, type GameEvent } from '../../lib/live.js';
import { useEventsWithPages } from '../../components/events/shared.js';
import { raidSource } from '../GamePage.js';
import { CountdownBadge, LiveError, Section, raidCatchCp } from './shared.js';

export function Raids({ now }: { now: number }) {
  const t = useT();
  const { lang } = useLang();
  const [params] = useSearchParams();
  // A boss opens its best counters.
  const tools = useTools();
  const fromImage = useFromImage(tools.data);
  const known = useKnownPokemon();
  const eventOf = useEventMarks('raids');
  const { hasMissing, isWanted, matchOf } = useMissingHunts();
  const [target, setTarget] = useState<{ mon: ToolPokemon; tier?: RaidDifficultyTier } | null>(null);
  const [tierFilter, setTierFilter] = useState<RaidTier | 'all'>('all');
  const [onlyHunts, setOnlyHunts] = useState(() => params.get('onlyHunts') === '1');
  const [shinyOnly, setShinyOnly] = useState(false);
  const raids = useRaids();
  const events = useEventsWithPages();
  const dataset = useDataset();
  const idx = dataset.data;
  // This week's bosses by level (the announcements win over Leek Duck's lagging list), then Raid Hours, then what comes.
  const bosses = useMemo(() => currentRaidBosses(raids.data ?? [], events.data ?? [], now), [raids.data, events.data, now]);
  const { moments, next } = useMemo(() => raidSchedule(events.data ?? [], now), [events.data, now]);
  const mapRaidTier = (tier: RaidTier, bossName: string): RaidDifficultyTier => {
    if (tier === 'shadow5') return 'shadow5';
    if (tier === 'shadow3' || tier === '3') return '3';
    if (tier === 'shadow1' || tier === '1') return '1';
    if (tier === 'mega') return /primal/i.test(bossName) ? 'primal' : 'mega';
    return '5';
  };
  const bossPlayers = useMemo(() => {
    const out = new Map<string, ReturnType<typeof raidBossSummary>>();
    if (!tools.data) return out;
    const cpm = idx?.ds.pvp?.cpm;
    for (const b of bosses) {
      const toolMon = fromImage(b.image, b.name) ?? tools.data.pokemon.find((p) => p.dex === dexFromImage(b.image) && !p.mega);
      if (!toolMon) continue;
      out.set(b.image + b.tier, raidBossSummary(tools.data, toolMon, mapRaidTier(b.tier, b.name), cpm));
    }
    return out;
  }, [bosses, tools.data, idx, fromImage]);
  if (raids.isPending) return <Spinner />;
  if (raids.isError && !bosses.length) return <LiveError retry={() => void raids.refetch()} />;
  const name = (n: string, image: string) => liveName(n, image, idx, lang);
  const pickTarget = (image: string, bossName: string, tier?: RaidDifficultyTier) => {
    const found = fromImage(image, bossName) ?? tools.data?.pokemon.find((p) => p.dex === dexFromImage(image) && !p.mega);
    if (found) setTarget({ mon: found, tier });
  };
  /** Unified types for every raid boss (Leek Duck types, else exact form/Mega from tools, else Pokédex). */
  const typesOf = (b: { image: string; name: string; types?: { name: string }[] }) => {
    const fromLd = (b.types ?? []).map((ty) => ty.name.toLowerCase()).filter((ty) => ty in TYPE_COLORS);
    if (fromLd.length) return fromLd;
    const fromTools = fromImage(b.image, b.name)?.types;
    if (fromTools?.length) return fromTools;
    const key = liveKey(b.image, b.name, known);
    const v = key ? idx?.variantByKey.get(key) ?? idx?.variantByKey.get(key.replace(/\.f(MEGA(?:_[A-Z0-9_]+)?|PRIMAL)$/, '')) : undefined;
    return v ? v.types ?? idx?.speciesByDex.get(v.dex)?.types ?? [] : [];
  };
  const cpLine = (b: { image: string; name: string; tier?: RaidTier; combatPower?: CurrentBoss['combatPower'] }, compact = false) => {
    const isShadow = b.tier?.startsWith('shadow') || /^shadow /i.test(b.name);
    const cp = b.combatPower
      ? { normal: [b.combatPower.normal.min, b.combatPower.normal.max], boosted: [b.combatPower.boosted.min, b.combatPower.boosted.max] }
      : idx
        ? raidCatchCp(idx, liveKey(b.image, b.name, known), isShadow)
        : null;
    if (!cp) return null;
    if (compact) {
      return (
        <div className="tnum mt-0.5 text-[11px] leading-tight text-ink-2">
          <div>
            {cp.normal[0]}–<strong className="font-bold text-ink">{cp.normal[1]}</strong>
          </div>
          <div className="text-ink-3">
            🌤️ {cp.boosted[0]}–{cp.boosted[1]}
          </div>
        </div>
      );
    }
    return (
      <div className="tnum flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-2">
        <span title={t.game_hundo}>
          💯 {cp.normal[0]}–<strong className="font-bold text-ink">{cp.normal[1]}</strong>
        </span>
        <span className="text-ink-3" title={t.boosted}>
          🌤️ {cp.boosted[0]}–<strong className="font-semibold text-ink-2">{cp.boosted[1]}</strong>
        </span>
      </div>
    );
  };
  const upcomingSource = (eventName: string, bossName: string): HuntSource =>
    /shadow/i.test(eventName) || /^shadow /i.test(bossName) ? 'shadowRaid' : /\bmega\b|primal/i.test(`${eventName} ${bossName}`) ? 'megaRaid' : 'raid';
  // "3-Star Raids" -> "3★", "Mega Raids" -> "Méga".
  const tierBadge = (label: string) => {
    const n = /(\d)-Star/i.exec(label)?.[1];
    if (n) return `${/shadow/i.test(label) ? (lang === 'fr' ? 'Obscur ' : 'Shadow ') : ''}${n}★`;
    if (/mega|méga/i.test(label)) return lang === 'fr' ? 'Méga' : 'Mega';
    return null;
  };
  // The bosses an event announces (a raid announcement, or a Raid Day read on its page), tappable for counters.
  const BossChips = ({ e }: { e: GameEvent }) => {
    const list = announcedBosses(e);
    if (!list.length) return null;
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        {list.map((b, i) => {
          const context = `${e.name} ${b.tierLabel ?? ''}`;
          const match = matchOf(b.image, b.name, upcomingSource(context, b.name), b.canBeShiny);
          return (
            <button
              key={`${b.name}-${i}`}
              type="button"
              onClick={() => pickTarget(b.image, b.name, inferRaidTier(`${context} ${b.name}`))}
              title={match === 'exact' ? t.game_wanted_badge : match === 'maybe' ? t.game_maybe_badge : undefined}
              className={`flex w-24 flex-col items-center rounded-lg p-1 text-center hover:bg-paper-2 ${
                match === 'exact' ? 'bg-go-soft/50 ring-2 ring-go/70' : match === 'maybe' ? 'bg-amber-500/12 ring-2 ring-amber-500/65' : ''
              }`}
            >
              <span className="relative">
                <img src={b.image} alt="" width={56} height={56} loading="lazy" className="object-contain" />
                {b.canBeShiny && <Sparkle className="absolute -right-1 top-0 text-shiny" />}
                {match === 'exact' && <span className="absolute -left-1 top-0 rounded-full bg-go px-1 text-[8px] font-bold leading-3.5 text-white">★</span>}
                {match === 'maybe' && <span className="absolute -left-1 top-0 rounded-full bg-amber-500 px-1 text-[9px] font-black leading-3.5 text-slate-950">?</span>}
              </span>
              <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{name(b.name, b.image)}</span>
              {b.tierLabel && <span className="text-[10px] text-ink-3">{tierBadge(b.tierLabel)}</span>}
              {b.hours && <span className="text-[10px] leading-tight text-ink-3">{formatHours(b.hours, lang)}</span>}
              {cpLine({ image: b.image, name: b.name, tier: /shadow/i.test(`${context} ${b.name}`) ? 'shadow5' : undefined }, true)}
            </button>
          );
        })}
      </div>
    );
  };
  const allTiers = RAID_TIERS.filter((tier) => bosses.some((b) => b.tier === tier));
  const anyWanted = hasMissing && bosses.some((b) => isWanted(b.image, b.name, raidSource(b), b.canBeShiny));
  const anyShiny = bosses.some((b) => b.canBeShiny);
  const visibleBosses = bosses.filter(
    (b) =>
      (tierFilter === 'all' || b.tier === tierFilter) &&
      (!onlyHunts || isWanted(b.image, b.name, raidSource(b), b.canBeShiny)) &&
      (!shinyOnly || b.canBeShiny),
  );
  const tiers = allTiers.filter((tier) => visibleBosses.some((b) => b.tier === tier));

  return (
    <>
      {(allTiers.length > 1 || anyWanted || anyShiny) && (
        <div className="mb-3 flex gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
          {anyWanted && (
            <Chip active={onlyHunts} onClick={() => setOnlyHunts((v) => !v)} className="min-h-8 shrink-0 px-2.5 text-xs">
              {t.game_my_hunts}
            </Chip>
          )}
          {anyShiny && (
            <Chip active={shinyOnly} onClick={() => setShinyOnly((v) => !v)} className="min-h-8 shrink-0 px-2.5 text-xs">
              <Sparkle className={shinyOnly ? 'text-shiny' : ''} /> {t.game_shiny_possible}
            </Chip>
          )}
          {allTiers.length > 1 && (
            <>
              <Chip active={tierFilter === 'all'} onClick={() => setTierFilter('all')} className="min-h-8 shrink-0 px-2.5 text-xs">{t.filter_all}</Chip>
              {allTiers.map((tier) => (
                <Chip key={tier} active={tierFilter === tier} onClick={() => setTierFilter(tierFilter === tier ? 'all' : tier)} className="min-h-8 shrink-0 px-2.5 text-xs">
                  {t.raid_tier[tier]}
                </Chip>
              ))}
            </>
          )}
        </div>
      )}
      <EventLegend marks={visibleBosses.map((b) => eventOf(b.image, b.name))} />
      {tiers.length === 0 && <Empty>{t.nothing_here}</Empty>}
      {tiers.map((tier) => {
        const list = visibleBosses.filter((b) => b.tier === tier);
        return (
          <Section key={tier} title={t.raid_tier[tier]} count={list.length}>
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {list.map((b) => {
                const match = matchOf(b.image, b.name, raidSource(b), b.canBeShiny);
                const summary = bossPlayers.get(b.image + b.tier);
                const playersLabel = summary
                  ? summary.recommendedPlayers === 1
                    ? t.raid_players_solo
                    : t.raid_players_range(summary.minPlayers, summary.recommendedPlayers)
                  : null;
                return (
                  <li key={b.image + b.tier}>
                    <button
                      type="button"
                      onClick={() => pickTarget(b.image, b.name, mapRaidTier(b.tier, b.name))}
                      aria-label={t.counters_title(name(b.name, b.image))}
                      className={`card flex w-full items-center gap-3 p-2 text-left transition active:scale-[0.99] ${
                        match === 'exact' ? 'ring-2 ring-go/65' : match === 'maybe' ? 'ring-2 ring-amber-500/65' : eventOf(b.image, b.name) ? EVENT_MARK : ''
                      }`}
                    >
                      <span className="relative shrink-0">
                        <img src={b.image} alt="" width={56} height={56} loading="lazy" className="object-contain" />
                        <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-card px-0.5 text-[10px] shadow-sm" aria-hidden="true">⚔️</span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span className="truncate">{name(b.name, b.image)}</span>
                          {b.canBeShiny && <Sparkle className="shrink-0 text-shiny" />}
                          {match === 'exact' && <Badge tone="grass">{t.game_wanted_badge}</Badge>}
                          {match === 'maybe' && <Badge tone="datamined">? {t.game_maybe_short}</Badge>}
                        </div>
                        {cpLine(b)}
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                          {playersLabel && (
                            <span className="tnum inline-flex items-center rounded-md bg-paper-2 px-1.5 py-0.5 text-[11px] font-semibold text-ink-2">
                              👥 {playersLabel}
                            </span>
                          )}
                          {b.end && (
                            <span className="flex flex-wrap items-center gap-1.5 font-medium text-go-ink" title={formatUntil(b.end, lang)}>
                              {countdownOf({ end: b.end }, lang, now) ? (
                                <CountdownBadge e={{ end: b.end }} now={now} />
                              ) : (
                                <span>{formatUntil(b.end, lang)}</span>
                              )}
                            </span>
                          )}
                        </div>
                        {eventOf(b.image, b.name) && <div className="truncate text-xs font-semibold text-sky">{eventOf(b.image, b.name)}</div>}
                      </div>
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        {typesOf(b).map((ty) => <TypeBadge key={ty} type={ty} small />)}
                        {b.boostedWeather?.map((w) => {
                          const wLabel = weatherFr(w.name, lang);
                          return <img key={w.name} src={w.image} alt={wLabel} title={wLabel} width={20} height={20} loading="lazy" decoding="async" className="opacity-70" />;
                        })}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
        );
      })}

      {moments.length > 0 && (
        <Section title={t.raid_moments} count={moments.length}>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {moments.map((e) => (
              <li key={e.eventID} className="card p-3">
                <div className="flex items-center gap-3">
                <span className="text-xl" aria-hidden="true">{e.eventType === 'raid-hour' ? '⏰' : '📅'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID })}</span>
                  <span className="block text-xs text-ink-2">{formatRange(e.start, e.end, lang)}</span>
                </span>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {eventStatus(e, now) === 'current' && <Badge tone="grass">{t.raid_moment_now}</Badge>}
                  <CountdownBadge e={e} now={now} />
                </div>
                </div>
                <BossChips e={e} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={t.raids_upcoming} count={next.length}>
        {next.length === 0 && <p className="text-sm text-ink-3">{t.nothing_here}</p>}
        <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {next.map((e) => (
            <li key={e.eventID} className="card p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                <span>{formatRange(e.start, e.end, lang)}</span>
                <CountdownBadge e={e} now={now} />
              </div>
              <div className="mt-1 font-semibold">{eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID })}</div>
              <BossChips e={e} />
            </li>
          ))}
        </ul>
      </Section>
      <CountersSheet target={target?.mon ?? null} initialTier={target?.tier} onClose={() => setTarget(null)} />
    </>
  );
}
