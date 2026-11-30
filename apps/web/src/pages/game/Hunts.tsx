/** "For me": the hunted Pokémon found in raids, eggs, research, events right now. */

import { useEventsWithPages } from '../../components/events/shared.js';
import { useMemo, useState } from 'react';
import { useToast } from '../../components/toast.js';
import { useMe } from '../../lib/auth.js';
import { tagLabel, useDataset, type DatasetIndex } from '../../lib/dataset.js';
import { errorMessage } from '../../lib/errors.js';
import { feedback } from '../../lib/feedback.js';
import { useUpsertEntries } from '../../lib/lists.js';
import { buttonClass } from '../../components/ui.js';
import { Link } from 'react-router';
import { Sparkle, Sprite } from '../../components/Sprite.js';
import { Badge, Empty, Spinner } from '../../components/ui.js';
import { localized, typeName, useLang, useT } from '../../lib/i18n.js';
import { CountersSheet, useEventSpawns, useFromImage, useMissingHunts, useWantedMatches, type WantedMatchGroup } from '../../components/GameTools.js';
import { rocketName, useRockets, useTools } from '../../lib/tools.js';
import { researchTaskFr, type ToolPokemon } from '@mydexpogo/shared';
import { currentRaidBosses, dedupeEventPlaceholders, dexFromImage, eventStatus, eventTitle, liveName, formatRange, formatUntil, isMaxEvent, useEggs, useRaids, useResearch, type GameEvent, type LivePokemon } from '../../lib/live.js';
import { type Tab, raidSource } from '../GamePage.js';
import { Events } from './EventsTab.js';
import { CountdownBadge, ENDING_SOON_MS, Mon, Section } from './shared.js';

/** Shared live-hunts computation powering both the "For me" tab counter badge, Events banner, and MyHuntsOverview. */
export function useLiveHunts(now: number) {
  const { lang } = useLang();
  const me = useMe();
  const dataset = useDataset();
  const idx = dataset.data;
  const { hasMissing, isWanted, isWantedKey } = useMissingHunts();
  const raids = useRaids();
  const events = useEventsWithPages();
  const spawns = useEventSpawns();
  const rockets = useRockets();
  const research = useResearch();
  const eggs = useEggs();

  const wantedRaids = useMemo(() => {
    if (!me.data || !hasMissing) return [];
    return currentRaidBosses(raids.data ?? [], events.data ?? [])
      .filter((b) => isWanted(b.image, b.name, raidSource(b), b.canBeShiny))
      .sort((a, b) => {
        const aEnd = a.end ? Date.parse(a.end) : Number.MAX_SAFE_INTEGER;
        const bEnd = b.end ? Date.parse(b.end) : Number.MAX_SAFE_INTEGER;
        return aEnd - bEnd;
      });
  }, [me.data, hasMissing, raids.data, events.data, isWanted]);

  const wantedSpawns = useMemo(() => {
    if (!me.data || !hasMissing) return [];
    const out = new Map<string, { m: LivePokemon; event: string; end: string | null }>();
    for (const e of spawns.data ?? []) {
      if (eventStatus(e, now) !== 'current') continue;
      const evTitle = eventTitle(e.name, idx?.speciesByDex, lang);
      for (const m of [...e.featured, ...e.spawns]) {
        if (!out.has(m.image) && isWanted(m.image, m.name, 'wild', m.canBeShiny)) {
          out.set(m.image, { m, event: evTitle, end: e.end });
        }
      }
    }
    return [...out.values()].sort((a, b) => (dexFromImage(a.m.image) ?? 9999) - (dexFromImage(b.m.image) ?? 9999));
  }, [me.data, hasMissing, spawns.data, now, idx, lang, isWanted]);

  const wantedMax = useMemo(() => {
    if (!me.data || !hasMissing || !idx) return [];
    const list = dedupeEventPlaceholders(events.data ?? [])
      .filter((e) => isMaxEvent(e) && eventStatus(e, now) !== 'past')
      .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
    const out: { event: GameEvent; gmax: boolean; species: typeof idx.ds.species }[] = [];
    for (const e of list) {
      const gmax = /gigantamax/i.test(e.name);
      const hay = ` ${e.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
      const matched = idx.ds.species.filter((sp) => {
        if (sp.name.en.length < 3 || !hay.includes(` ${sp.name.en.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `)) return false;
        const v = gmax ? idx.variantsByDex.get(sp.dex)?.find((x) => x.kind === 'gmax') : undefined;
        return isWantedKey(gmax ? (v?.key ?? `${sp.dex}.fGIGANTAMAX`) : String(sp.dex), gmax ? 'gmax' : 'max');
      });
      if (matched.length) out.push({ event: e, gmax, species: matched });
    }
    return out;
  }, [me.data, hasMissing, events.data, idx, now, isWantedKey]);

  const wantedRockets = useMemo(() => {
    if (!me.data || !hasMissing) return [];
    const out: { trainer: string; mons: LivePokemon[] }[] = [];
    for (const r of rockets.data ?? []) {
      const mons = [r.firstPokemon, r.secondPokemon, r.thirdPokemon]
        .flat()
        .filter((m) => m.isEncounter && isWanted(m.image, m.name, 'rocket', m.canBeShiny));
      if (mons.length) out.push({ trainer: rocketName(r.name, lang, (ty) => typeName(ty, lang)), mons });
    }
    return out;
  }, [me.data, hasMissing, rockets.data, lang, isWanted]);

  const wantedResearch = useMemo(() => {
    if (!me.data || !hasMissing) return [];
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
  }, [me.data, hasMissing, research.data, lang, idx, isWanted]);

  const wantedEggs = useMemo(
    () => (me.data && hasMissing ? (eggs.data ?? []).filter((m) => isWanted(m.image, m.name, 'egg', m.canBeShiny)) : []),
    [me.data, hasMissing, eggs.data, isWanted],
  );

  const total =
    wantedRaids.length +
    wantedSpawns.length +
    wantedMax.length +
    wantedRockets.length +
    wantedResearch.length +
    wantedEggs.length;
  const allLoading = raids.isPending && spawns.isPending && events.isPending && rockets.isPending && research.isPending && eggs.isPending;

  return { hasMissing, wantedRaids, wantedSpawns, wantedMax, wantedRockets, wantedResearch, wantedEggs, total, allLoading };
}

/**
 * Compact collection pills + 1-tap "Caught ✓" action (with Undo) shown inside "For me" hunts. Wanted in more
 * collections than fit, "+N" unfolds them all, each with its own link and "Caught" (one catch fills one of them).
 */
function HuntActions({
  idx,
  matches,
  monName,
  compact = false,
  onMarkCaught,
  busy,
}: {
  idx?: DatasetIndex;
  matches: WantedMatchGroup[];
  monName: string;
  compact?: boolean;
  onMarkCaught: (m: WantedMatchGroup, monName: string) => void;
  busy: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!matches.length) return null;
  const shown = compact ? 1 : 2;
  const exact = matches.filter((m) => m.exact);
  const key = (m: WantedMatchGroup) => `${m.listId}-${m.shiny ? 1 : 0}-${m.tag}`;
  const pill = (m: WantedMatchGroup) => (
    <Link
      key={key(m)}
      to={`/lists/${m.listId}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex min-w-0 max-w-[9.5rem] items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2 hover:text-ink"
      title={m.listName}
    >
      {m.shiny && <Sparkle className="h-2.5 w-2.5 shrink-0 text-shiny" />}
      <span className="truncate">{m.listName}</span>
      {m.tag && <span className="shrink-0 opacity-75">· {tagLabel(idx, m.tag, t)}</span>}
    </Link>
  );
  const caught = (m: WantedMatchGroup, label: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        onMarkCaught(m, monName);
      }}
      aria-label={`${t.hunts_mark_caught} · ${m.listName}`}
      className="inline-flex min-h-6 shrink-0 items-center gap-0.5 rounded-full bg-go px-2 py-0.5 text-[11px] font-bold text-white transition hover:brightness-110 active:scale-95 disabled:opacity-50"
    >
      {label}
    </button>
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
        {/* One collection: caught there. Several: the list opens so the player picks which one. */}
        {!open && exact.length === 1 && caught(exact[0]!, `✓ ${t.hunts_mark_caught}`)}
        {!open && exact.length > 1 && (
          <button
            type="button"
            onClick={toggle}
            className="inline-flex min-h-6 items-center gap-0.5 rounded-full bg-go px-2 py-0.5 text-[11px] font-bold text-white transition hover:brightness-110 active:scale-95"
          >
            ✓ {t.hunts_mark_caught} ▾
          </button>
        )}
      </div>
      {open && (
        <ul className="mt-1 space-y-1 text-left">
          {matches.map((m) => (
            <li key={key(m)} className="flex items-center gap-1">
              {pill(m)}
              <span className="flex-1" />
              {m.exact && caught(m, '✓')}
            </li>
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
  const toast = useToast();
  const me = useMe();
  const dataset = useDataset();
  const idx = dataset.data;
  const tools = useTools();
  const fromImage = useFromImage(tools.data);
  const wantedMatches = useWantedMatches();
  const upsert = useUpsertEntries();
  const [target, setTarget] = useState<ToolPokemon | null>(null);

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

  const markCaught = async (m: WantedMatchGroup, monName: string) => {
    const payload = m.entries.map((e) => ({ variantKey: e.variantKey, gender: e.gender, shiny: e.shiny, tag: e.tag, done: true }));
    const undoPayload = m.entries.map((e) => ({ variantKey: e.variantKey, gender: e.gender, shiny: e.shiny, tag: e.tag, done: false }));
    try {
      await upsert.mutateAsync({ id: m.listId, entries: payload });
      feedback('tick');
      toast(t.hunts_caught_toast(monName, m.listName), {
        action: { label: t.undo, onClick: () => void upsert.mutateAsync({ id: m.listId, entries: undoPayload }) },
      });
    } catch (err) {
      toast(errorMessage(t, err));
    }
  };

  const isEndingSoon = (end?: string | null) => {
    if (!end) return false;
    const ms = Date.parse(end) - now;
    return ms > 0 && ms <= ENDING_SOON_MS;
  };

  const pickTarget = (image: string, bossName: string) => {
    const found = fromImage(image, bossName) ?? tools.data?.pokemon.find((p) => p.dex === dexFromImage(image) && !p.mega);
    if (found) setTarget(found);
  };
  const goBtn = (tab: Tab) => (
    <button type="button" onClick={() => onGoTab(tab)} className="shrink-0 text-xs font-semibold text-sky hover:underline">
      {t.hunts_see_tab} ›
    </button>
  );

  return (
    <>
      <p className="mb-3 text-sm text-ink-2">{t.hunts_intro}</p>
      {(!hasMissing || total === 0) && <Empty>{t.hunts_empty}</Empty>}

      {wantedRaids.length > 0 && (
        <Section title={t.tab_raids} count={wantedRaids.length} action={goBtn('raids')}>
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {wantedRaids.map((b) => {
              const label = liveName(b.name, b.image, idx, lang);
              const matches = wantedMatches.forLive(b.image, b.name, raidSource(b), b.canBeShiny);
              return (
                <li key={b.image + b.tier} className="card flex items-start gap-3 p-2.5 ring-2 ring-go/60">
                  <button
                    type="button"
                    onClick={() => pickTarget(b.image, b.name)}
                    aria-label={t.counters_title(label)}
                    className="relative shrink-0 rounded-lg p-0.5 hover:bg-paper-2"
                  >
                    <img src={b.image} alt="" width={50} height={50} loading="lazy" className="object-contain" />
                    <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-card px-0.5 text-[11px] shadow-sm" aria-hidden="true">⚔️</span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                      <button type="button" onClick={() => pickTarget(b.image, b.name)} className="truncate text-left hover:underline">{label}</button>
                      {b.canBeShiny && <Sparkle className="shrink-0 text-shiny" />}
                      <Badge tone="muted">{t.raid_tier[b.tier]}</Badge>
                      {isEndingSoon(b.end) && <Badge tone="shiny">{t.hunts_ending_soon}</Badge>}
                    </div>
                    {b.end && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                        <span>{formatUntil(b.end, lang)}</span>
                        <CountdownBadge e={{ end: b.end }} now={now} />
                      </div>
                    )}
                    <HuntActions idx={idx} matches={matches} monName={label} onMarkCaught={markCaught} busy={upsert.isPending} />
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
              const label = liveName(m.name, m.image, idx, lang);
              const matches = wantedMatches.forLive(m.image, m.name, 'wild', m.canBeShiny);
              return (
                <li key={m.image} className="card flex flex-col items-center p-2 text-center ring-2 ring-go/60">
                  <Mon p={m} wanted />
                  <span className="mt-0.5 line-clamp-1 w-full text-[11px] text-ink-3">
                    {isEndingSoon(end) ? `⏳ ${event}` : event}
                  </span>
                  <HuntActions idx={idx} matches={matches} monName={label} compact onMarkCaught={markCaught} busy={upsert.isPending} />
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
                <div className="mt-1 font-semibold">{eventTitle(e.name, idx.speciesByDex, lang)}</div>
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
                        <HuntActions idx={idx} matches={matches} monName={label} compact onMarkCaught={markCaught} busy={upsert.isPending} />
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
                        <HuntActions idx={idx} matches={matches} monName={label} compact onMarkCaught={markCaught} busy={upsert.isPending} />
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
                    const label = liveName(r.name, r.image, idx, lang);
                    const matches = wantedMatches.forLive(r.image, r.name, 'research', r.canBeShiny);
                    return (
                      <div key={`${r.image}-${i}`} className="flex flex-col items-center rounded-xl bg-paper-2/40 p-1.5">
                        <Mon p={r} size={48} wanted />
                        <HuntActions idx={idx} matches={matches} monName={label} compact onMarkCaught={markCaught} busy={upsert.isPending} />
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
              const label = liveName(m.name, m.image, idx, lang);
              const matches = wantedMatches.forLive(m.image, m.name, 'egg', m.canBeShiny);
              return (
                <div key={`${m.name}-${m.eggType}-${i}`} className="card flex flex-col items-center p-2 text-center ring-2 ring-go/60">
                  <Mon p={m} wanted regional={m.isRegional} sub={m.eggType} />
                  <HuntActions idx={idx} matches={matches} monName={label} compact onMarkCaught={markCaught} busy={upsert.isPending} />
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <CountersSheet target={target} onClose={() => setTarget(null)} />
    </>
  );
}
