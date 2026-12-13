/** "For me": the hunted Pokémon found in raids, eggs, research, events right now. */

import { useEventsWithPages } from '../../components/events/shared.js';
import { useMemo, useState } from 'react';
import { useMe } from '../../lib/auth.js';
import { tagLabel, useDataset, type DatasetIndex } from '../../lib/dataset.js';
import { buttonClass } from '../../components/ui.js';
import { Link } from 'react-router';
import { Sparkle, Sprite } from '../../components/Sprite.js';
import { Badge, Empty, Spinner } from '../../components/ui.js';
import { localized, typeName, useLang, useT } from '../../lib/i18n.js';
import { CountersSheet, useEventSpawns, useFromImage, useMissingHunts, useWantedMatches, type WantedMatchGroup } from '../../components/GameTools.js';
import { rocketName, useRockets, useTools } from '../../lib/tools.js';
import { researchTaskFr, type RaidDifficultyTier, type ToolPokemon } from '@mydexpogo/shared';
import { countdownOf, currentRaidBosses, dedupeEventPlaceholders, dexFromImage, eventStatus, eventTitle, liveName, formatRange, formatUntil, isMaxEvent, useEggs, useRaids, useResearch, useRichEvents, type GameEvent, type LivePokemon, type RaidTier } from '../../lib/live.js';
import { type Tab, raidSource } from '../GamePage.js';
import { CountdownBadge, ENDING_SOON_MS, Mon, Section } from './shared.js';

function mapRaidTier(tier: RaidTier, bossName: string): RaidDifficultyTier {
  if (tier === 'shadow5') return 'shadow5';
  if (tier === 'shadow3' || tier === '3') return '3';
  if (tier === 'shadow1' || tier === '1') return '1';
  if (tier === 'mega') return /primal/i.test(bossName) ? 'primal' : 'mega';
  return '5';
}

/** Shared live-hunts computation powering both the "For me" tab counter badge, Events banner, and MyHuntsOverview. */
export function useLiveHunts(now: number) {
  const { lang } = useLang();
  const me = useMe();
  const dataset = useDataset();
  const idx = dataset.data;
  const { hasMissing, isWanted, isWantedKey } = useMissingHunts();
  const active = !!me.data && hasMissing;
  const raids = useRaids(active);
  const events = useEventsWithPages(active);
  const richEvents = useRichEvents(active);
  const spawns = useEventSpawns(active);
  const rockets = useRockets(active);
  const research = useResearch(active);
  const eggs = useEggs(active);

  const wantedRaids = useMemo(() => {
    if (!active) return [];
    return currentRaidBosses(raids.data ?? [], events.data ?? [], now)
      .filter((b) => isWanted(b.image, b.name, raidSource(b), b.canBeShiny))
      .sort((a, b) => {
        const aEnd = a.end ? Date.parse(a.end) : Number.MAX_SAFE_INTEGER;
        const bEnd = b.end ? Date.parse(b.end) : Number.MAX_SAFE_INTEGER;
        return aEnd - bEnd;
      });
  }, [active, raids.data, events.data, now, isWanted]);

  const wantedSpawns = useMemo(() => {
    if (!active) return [];
    const out = new Map<string, { m: LivePokemon; event: string; end: string | null }>();
    for (const e of spawns.data ?? []) {
      if (eventStatus(e, now) !== 'current') continue;
      const evTitle = eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID });
      for (const m of [...e.featured, ...e.spawns]) {
        if (!out.has(m.image) && isWanted(m.image, m.name, 'wild', m.canBeShiny)) {
          out.set(m.image, { m, event: evTitle, end: e.end });
        }
      }
    }
    return [...out.values()].sort((a, b) => (dexFromImage(a.m.image) ?? 9999) - (dexFromImage(b.m.image) ?? 9999));
  }, [active, spawns.data, now, idx, lang, isWanted]);

  const wantedMax = useMemo(() => {
    if (!active || !idx) return [];
    const richById = new Map((richEvents.data ?? []).map((r) => [r.eventID, r]));
    const richByLink = new Map((richEvents.data ?? []).filter((r) => r.link).map((r) => [r.link, r]));
    const list = dedupeEventPlaceholders(events.data ?? [])
      .filter((e) => isMaxEvent(e) && eventStatus(e, now) !== 'past')
      .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
    const out: { event: GameEvent; gmax: boolean; species: typeof idx.ds.species }[] = [];
    for (const e of list) {
      const rich = richById.get(e.eventID) ?? (e.link ? richByLink.get(e.link) : undefined);
      const gmax = /gigantamax/i.test(`${e.name} ${rich?.name ?? ''}`);
      const richDexes = new Set<number>();
      for (const m of [...(rich?.featured ?? []), ...(rich?.raidGroups.flatMap((g) => g.mons) ?? [])]) {
        const d = dexFromImage(m.image);
        if (d) richDexes.add(d);
      }
      const hay = ` ${e.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
      const candidates =
        richDexes.size > 0
          ? idx.ds.species.filter((sp) => richDexes.has(sp.dex))
          : idx.ds.species.filter((sp) => sp.name.en.length >= 3 && hay.includes(` ${sp.name.en.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `));
      const matched = candidates.filter((sp) => {
        const v = gmax ? idx.variantsByDex.get(sp.dex)?.find((x) => x.kind === 'gmax') : undefined;
        return isWantedKey(gmax ? (v?.key ?? `${sp.dex}.fGIGANTAMAX`) : String(sp.dex), gmax ? 'gmax' : 'max');
      });
      if (matched.length) out.push({ event: e, gmax, species: matched });
    }
    return out;
  }, [active, events.data, richEvents.data, idx, now, isWantedKey]);

  const wantedRockets = useMemo(() => {
    if (!active) return [];
    const out: { trainer: string; mons: LivePokemon[] }[] = [];
    for (const r of rockets.data ?? []) {
      const mons = [r.firstPokemon, r.secondPokemon, r.thirdPokemon]
        .flat()
        .filter((m) => m.isEncounter && isWanted(m.image, m.name, 'rocket', m.canBeShiny));
      if (mons.length) out.push({ trainer: rocketName(r.name, lang, (ty) => typeName(ty, lang)), mons });
    }
    return out;
  }, [active, rockets.data, lang, isWanted]);

  const wantedResearch = useMemo(() => {
    if (!active) return [];
    const out: { text: string; rewards: LivePokemon[] }[] = [];
    for (const c of research.data ?? []) {
      for (const task of c.tasks) {
        const rewards = task.rewards.filter((r) => r.kind === 'encounter' && isWanted(r.image, r.name, 'research', r.canBeShiny));
        if (rewards.length) {
          out.push({ text: lang === 'fr' ? (task.textFr ?? researchTaskFr(task.text, idx?.speciesByDex, 'fr')) : task.text, rewards });
        }
      }
    }
    return out;
  }, [active, research.data, lang, idx, isWanted]);

  const wantedEggs = useMemo(
    () => (active ? (eggs.data ?? []).filter((m) => isWanted(m.image, m.name, 'egg', m.canBeShiny)) : []),
    [active, eggs.data, isWanted],
  );

  const total =
    wantedRaids.length +
    wantedSpawns.length +
    wantedMax.length +
    wantedRockets.length +
    wantedResearch.length +
    wantedEggs.length;
  const allLoading = active && raids.isPending && spawns.isPending && events.isPending && rockets.isPending && research.isPending && eggs.isPending;

  return { hasMissing, wantedRaids, wantedSpawns, wantedMax, wantedRockets, wantedResearch, wantedEggs, total, allLoading };
}

/**
 * Compact collection pills shown inside "For me" hunts. Wanted in more collections than fit, "+N" unfolds them all,
 * each linking straight to its collection.
 */
function HuntLists({
  idx,
  matches,
  compact = false,
}: {
  idx?: DatasetIndex;
  matches: WantedMatchGroup[];
  compact?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!matches.length) return null;
  const shown = compact ? 1 : 2;
  const key = (m: WantedMatchGroup) => `${m.listId}-${m.shiny ? 1 : 0}-${m.tag}-${m.maybe ? 1 : 0}`;
  const pill = (m: WantedMatchGroup) => (
    <Link
      key={key(m)}
      to={`/lists/${m.listId}`}
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex min-w-0 max-w-[9.5rem] items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold hover:text-ink ${
        m.maybe ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-paper-2 text-ink-2'
      }`}
      title={m.maybe ? `${m.listName} — ${t.game_maybe_badge}` : m.listName}
    >
      {m.maybe && <span className="shrink-0 font-black">?</span>}
      {m.shiny && <Sparkle className="h-2.5 w-2.5 shrink-0 text-shiny" />}
      <span className="truncate">{m.listName}</span>
      {m.tag && <span className="shrink-0 opacity-75">· {tagLabel(idx, m.tag, t)}</span>}
    </Link>
  );
  const toggle = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    setOpen((o) => !o);
  };
  return (
    <div className={compact ? 'mt-1' : 'mt-1.5'}>
      <div className={`flex flex-wrap items-center gap-1 ${compact ? 'justify-center' : ''}`}>
        {!open && matches.slice(0, shown).map(pill)}
        {(matches.length > shown || open) && (
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-label={open ? t.hunts_lists_hide : t.hunts_lists_show(matches.length)}
            className="tnum inline-flex min-h-6 items-center rounded-full px-1.5 text-[11px] font-semibold text-ink-3 hover:bg-paper-2 hover:text-ink"
          >
            {open ? `${t.hunts_lists_count(matches.length)} ▴` : `+${matches.length - shown} ▾`}
          </button>
        )}
      </div>
      {open && (
        <ul className="mt-1 space-y-1 text-left">
          {matches.map((m) => (
            <li key={key(m)}>{pill(m)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Aggregated "For me" summary of everything currently active in the game that matches the player's missing hunts. */
export function MyHuntsOverview({
  now,
  hunts,
  onGoTab,
}: {
  now: number;
  hunts: ReturnType<typeof useLiveHunts>;
  onGoTab: (tab: Tab) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const me = useMe();
  const dataset = useDataset();
  const idx = dataset.data;
  const tools = useTools();
  const fromImage = useFromImage(tools.data);
  const wantedMatches = useWantedMatches();
  const [target, setTarget] = useState<{ mon: ToolPokemon; tier?: RaidDifficultyTier } | null>(null);

  if (me.isPending || dataset.isPending) return <Spinner />;
  if (!me.data) {
    return (
      <Empty>
        {t.hunts_login}
        <br />
        <Link to="/login" className={buttonClass('primary', 'mt-3')}>{t.login}</Link>
      </Empty>
    );
  }
  if (hunts.allLoading) return <Spinner />;

  const { hasMissing, wantedRaids, wantedSpawns, wantedMax, wantedRockets, wantedResearch, wantedEggs, total } = hunts;

  const isEndingSoon = (end?: string | null) => {
    if (!end) return false;
    const ms = Date.parse(end) - now;
    return ms > 0 && ms <= ENDING_SOON_MS;
  };

  const pickTarget = (image: string, bossName: string, tier?: RaidDifficultyTier) => {
    const found = fromImage(image, bossName) ?? tools.data?.pokemon.find((p) => p.dex === dexFromImage(image) && !p.mega);
    if (found) setTarget({ mon: found, tier });
  };
  const goBtn = (tab: Tab) => (
    <button type="button" onClick={() => onGoTab(tab)} className="shrink-0 text-xs font-semibold text-sky hover:underline">
      {t.hunts_see_tab} ›
    </button>
  );

  return (
    <>
      {(!hasMissing || total === 0) && <Empty>{t.hunts_empty}</Empty>}

      {wantedRaids.length > 0 && (
        <Section title={t.tab_raids} count={wantedRaids.length} action={goBtn('raids')}>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {wantedRaids.map((b) => {
              const label = liveName(b.name, b.image, idx, lang);
              const matches = wantedMatches.forLive(b.image, b.name, raidSource(b), b.canBeShiny);
              const tier = mapRaidTier(b.tier, b.name);
              return (
                <li key={b.image + b.tier} className="card flex items-start gap-3 p-2.5 ring-2 ring-go/60">
                  <button
                    type="button"
                    onClick={() => pickTarget(b.image, b.name, tier)}
                    aria-label={t.counters_title(label)}
                    className="relative shrink-0 rounded-lg p-0.5 hover:bg-paper-2"
                  >
                    <img src={b.image} alt="" width={50} height={50} loading="lazy" className="object-contain" />
                    <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-card px-0.5 text-[11px] shadow-sm" aria-hidden="true">⚔️</span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                      <button type="button" onClick={() => pickTarget(b.image, b.name, tier)} className="truncate text-left hover:underline">{label}</button>
                      {b.canBeShiny && <Sparkle className="shrink-0 text-shiny" />}
                      <Badge tone="muted">{t.raid_tier[b.tier]}</Badge>
                      {isEndingSoon(b.end) && <Badge tone="shiny">{t.hunts_ending_soon}</Badge>}
                    </div>
                    {b.end && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-2" title={formatUntil(b.end, lang)}>
                        {countdownOf({ end: b.end }, lang, now) ? (
                          <CountdownBadge e={{ end: b.end }} now={now} />
                        ) : (
                          <span>{formatUntil(b.end, lang)}</span>
                        )}
                      </div>
                    )}
                    <HuntLists idx={idx} matches={matches} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {wantedSpawns.length > 0 && (
        <Section title={t.tab_spawns} count={wantedSpawns.length} action={goBtn('spawns')}>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {wantedSpawns.map(({ m, event, end }) => {
              const matches = wantedMatches.forLive(m.image, m.name, 'wild', m.canBeShiny);
              return (
                <li key={m.image} className="card flex flex-col items-center p-2 text-center ring-2 ring-go/60">
                  <Mon p={m} wanted />
                  <span className="mt-0.5 line-clamp-1 w-full text-[11px] text-ink-3">
                    {isEndingSoon(end) ? `⏳ ${event}` : event}
                  </span>
                  <HuntLists idx={idx} matches={matches} compact />
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {wantedMax.length > 0 && idx && (
        <Section title={t.tab_max} count={wantedMax.length} action={goBtn('max')}>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {wantedMax.map(({ event: e, gmax, species }) => (
              <li key={e.eventID} className="card p-3 ring-2 ring-go/60">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                  <Badge tone={gmax ? 'shiny' : 'datamined'}>{gmax ? t.kinds.gmax : t.tag_dynamax}</Badge>
                  <CountdownBadge e={e} now={now} />
                  {isEndingSoon(e.end) && <Badge tone="shiny">{t.hunts_ending_soon}</Badge>}
                  <span>{formatRange(e.start, e.end, lang)}</span>
                </div>
                <div className="mt-1 font-semibold">{eventTitle(e.name, idx.speciesByDex, lang, { eventId: e.eventID })}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {species.map((sp) => {
                    const cover = idx.coverOf.get(sp.dex);
                    const v = gmax ? idx.variantsByDex.get(sp.dex)?.find((x) => x.kind === 'gmax') ?? cover : cover;
                    const key = gmax ? (v?.key ?? `${sp.dex}.fGIGANTAMAX`) : String(sp.dex);
                    const label = localized(sp.name, lang);
                    const matches = wantedMatches.forKey(key, gmax ? 'gmax' : 'max');
                    return v ? (
                      <div key={sp.dex} className="flex flex-col items-center rounded-xl bg-go-soft/45 p-1.5 text-center ring-1 ring-go/50">
                        <Link to={`/dex/${sp.dex}`} className="flex flex-col items-center">
                          <Sprite idx={idx} variant={v} size={48} />
                          <span className="w-[5rem] truncate text-[11px] font-semibold">{label}</span>
                        </Link>
                        <HuntLists idx={idx} matches={matches} compact />
                      </div>
                    ) : null;
                  })}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {wantedRockets.length > 0 && (
        <Section title={t.tab_rocket} count={wantedRockets.length} action={goBtn('rocket')}>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {wantedRockets.map((r) => (
              <li key={r.trainer} className="card p-2.5 ring-2 ring-go/60">
                <p className="mb-1.5 text-sm font-bold">{r.trainer}</p>
                <div className="flex flex-wrap gap-2">
                  {r.mons.map((m, i) => {
                    const label = liveName(m.name, m.image, idx, lang);
                    const matches = wantedMatches.forLive(m.image, m.name, 'rocket', m.canBeShiny);
                    return (
                      <div key={`${m.image}-${i}`} className="flex flex-col items-center rounded-xl bg-paper-2/40 p-1.5">
                        <div className="relative inline-flex">
                          <Mon p={m} size={48} wanted />
                          <button
                            type="button"
                            onClick={() => pickTarget(m.image, m.name)}
                            aria-label={t.counters_title(label)}
                            title={t.counters_title(label)}
                            className="absolute -right-1.5 top-[30px] z-10 flex h-5 w-5 items-center justify-center rounded-full bg-card text-[11px] shadow ring-1 ring-line hover:bg-paper-2"
                          >
                            ⚔️
                          </button>
                        </div>
                        <HuntLists idx={idx} matches={matches} compact />
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {wantedResearch.length > 0 && (
        <Section title={t.tab_research} count={wantedResearch.length} action={goBtn('research')}>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {wantedResearch.map((task, ti) => (
              <li key={`${task.text}-${ti}`} className="card p-3 ring-2 ring-go/60">
                <div className="text-sm font-semibold">{task.text}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {task.rewards.map((r, i) => {
                    const matches = wantedMatches.forLive(r.image, r.name, 'research', r.canBeShiny);
                    return (
                      <div key={`${r.image}-${i}`} className="flex flex-col items-center rounded-xl bg-paper-2/40 p-1.5">
                        <Mon p={r} size={48} wanted />
                        <HuntLists idx={idx} matches={matches} compact />
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {wantedEggs.length > 0 && (
        <Section title={t.tab_eggs} count={wantedEggs.length} action={goBtn('eggs')}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {wantedEggs.map((m, i) => {
              const matches = wantedMatches.forLive(m.image, m.name, 'egg', m.canBeShiny);
              return (
                <div key={`${m.name}-${m.eggType}-${i}`} className="card flex flex-col items-center p-2 text-center ring-2 ring-go/60">
                  <Mon p={m} wanted regional={m.isRegional} sub={m.eggType} />
                  <HuntLists idx={idx} matches={matches} compact />
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <CountersSheet target={target?.mon ?? null} initialTier={target?.tier} onClose={() => setTarget(null)} />
    </>
  );
}
