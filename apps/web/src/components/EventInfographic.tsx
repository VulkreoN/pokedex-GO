/**
 * Automatic multi-template Event Infographics (Max Battle, Community Day, Spotlight Hour, Raid Day, Long Event).
 * Built directly from Leek Duck + ScrapedDuck live data, localized in French, linked to Pokédex & Raid Counters,
 * and integrated with "My hunts" (missing collection entries highlighted in green ★).
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { bonusFr, eventTitle, type EventDetailMon, type EventTemplateKind, type HuntSource, type RaidDifficultyTier, type RichGameEvent, type ToolPokemon } from '@mydexpogo/shared';
import { api } from '../lib/api.js';
import { fallbackBonusIcon, resolveBonusIcon } from '../lib/bonusIcons.js';
import { useDataset } from '../lib/dataset.js';
import { resolveHeroMon } from '../lib/eventInfographicExport.js';
import { useLang, useT } from '../lib/i18n.js';
import { countdownOf, dedupeEventPlaceholders, dexFromImage, eventStatus, formatLocationBadge, isLocalEvent, liveName, type GameEvent } from '../lib/live.js';
import { useTools } from '../lib/tools.js';
import { CountersSheet, useFromImage, useMissingHunts } from './GameTools.js';
import { Sparkle } from './Sprite.js';
import { Button, Chip, Empty, Spinner } from './ui.js';
import { EventInfographicSheet } from './events/EventSheet.js';
import { WeeklySchedule } from './events/WeeklySchedule.js';
import { DateTiles, HIDE_LOCAL_KEY, type TemplateTheme, fallbackRichEvent, maxSourceOf, raidSourceOf, readBoolPref, useRichEvents, writeBoolPref } from './events/shared.js';

export const TEMPLATE_THEMES: Record<EventTemplateKind, TemplateTheme> = {
  max: {
    heroBg: 'linear-gradient(145deg, #2e0842 0%, #701a75 55%, #3b0764 100%)',
    accentBg: 'bg-fuchsia-500/20',
    accentText: 'text-fuchsia-200',
    pillClass: 'bg-fuchsia-500/25 text-fuchsia-100 ring-1 ring-fuchsia-300/40',
    borderClass: 'border-fuchsia-500/35',
    icon: '⚡',
  },
  community_day: {
    heroBg: 'linear-gradient(145deg, #064e3b 0%, #0f766e 60%, #115e59 100%)',
    accentBg: 'bg-emerald-400/20',
    accentText: 'text-emerald-100',
    pillClass: 'bg-emerald-400/25 text-emerald-50 ring-1 ring-emerald-300/40',
    borderClass: 'border-emerald-500/35',
    icon: '🌿',
  },
  spotlight: {
    heroBg: 'linear-gradient(145deg, #78350f 0%, #b45309 65%, #92400e 100%)',
    accentBg: 'bg-amber-300/20',
    accentText: 'text-amber-100',
    pillClass: 'bg-amber-300/25 text-amber-50 ring-1 ring-amber-200/40',
    borderClass: 'border-amber-500/40',
    icon: '✨',
  },
  raid_day: {
    heroBg: 'linear-gradient(145deg, #7f1d1d 0%, #991b1b 55%, #450a0a 100%)',
    accentBg: 'bg-rose-400/20',
    accentText: 'text-rose-100',
    pillClass: 'bg-rose-400/25 text-rose-50 ring-1 ring-rose-300/40',
    borderClass: 'border-rose-500/40',
    icon: '⚔️',
  },
  event: {
    heroBg: 'linear-gradient(145deg, #0b1e49 0%, #173473 55%, #0f2557 100%)',
    accentBg: 'bg-amber-400/20',
    accentText: 'text-amber-100',
    pillClass: 'bg-amber-400/25 text-amber-50 ring-1 ring-amber-300/40',
    borderClass: 'border-sky/35',
    icon: '🗓️',
  },
};

/** Reusable modal for opening any event's MyDexPoGo infographic from other tabs (Max Battles, Spawns, etc.). */
export function EventDetailModal({
  event,
  now,
  onClose,
}: {
  event: (Omit<GameEvent, 'heading'> & { heading?: string }) | null;
  now: number;
  onClose: () => void;
}) {
  const richList = useRichEvents();
  const tools = useTools();
  const fromImage = useFromImage(tools.data);
  const [counterTarget, setCounterTarget] = useState<{ target: ToolPokemon; tier?: RaidDifficultyTier } | null>(null);

  const cached = event
    ? richList.data?.find((r) => r.eventID === event.eventID || (!!event.link && r.link === event.link))
    : undefined;
  const needsFetch = !!event && !cached;
  const detailQuery = useQuery({
    queryKey: ['live', 'rich-event', event?.eventID],
    queryFn: () => api<{ event: RichGameEvent }>(`/game/events/${encodeURIComponent(event!.eventID)}`).then((r) => r.event),
    enabled: needsFetch,
    staleTime: 15 * 60_000,
    retry: false,
  });

  const activeEvent = event
    ? (cached ?? detailQuery.data ?? fallbackRichEvent({ ...event, heading: event.heading ?? '' }))
    : null;
  const loadingDetails = needsFetch && detailQuery.isFetching && !detailQuery.data;

  const pickCounter = (m: EventDetailMon, resolved?: ToolPokemon | null, tier?: RaidDifficultyTier) => {
    const found = resolved ?? fromImage(m.image, m.name) ?? tools.data?.pokemon.find((p) => p.dex === dexFromImage(m.image) && !p.mega);
    if (found) setCounterTarget({ target: found, tier });
  };

  return (
    <>
      <EventInfographicSheet
        event={activeEvent}
        loadingDetails={loadingDetails}
        now={now}
        onClose={onClose}
        onPickCounter={pickCounter}
      />
      <CountersSheet target={counterTarget?.target ?? null} initialTier={counterTarget?.tier} onClose={() => setCounterTarget(null)} />
    </>
  );
}

/** Main Events feed: automatic multi-template visual cards + full interactive infographic sheet on tap. */
export function EventFeed({ now }: { now: number }) {
  const t = useT();
  const { lang } = useLang();
  const q = useRichEvents();
  const dataset = useDataset();
  const idx = dataset.data;
  const tools = useTools();
  const fromImage = useFromImage(tools.data);
  const { hasMissing, isWanted, isWantedKey } = useMissingHunts();
  const [statusFilter, setStatusFilter] = useState<'all' | 'current' | 'upcoming'>('all');
  const [catFilter, setCatFilter] = useState<'all' | 'raids' | 'max' | 'spotlight' | 'events' | 'local'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyHunts, setOnlyHunts] = useState(false);
  const [hideLocal, setHideLocal] = useState(() => readBoolPref(HIDE_LOCAL_KEY, false));
  const [selected, setSelected] = useState<{ event: RichGameEvent; needsFetch: boolean } | null>(null);
  const [counterTarget, setCounterTarget] = useState<{ target: ToolPokemon; tier?: RaidDifficultyTier } | null>(null);

  const toggleHideLocal = () => {
    setHideLocal((prev) => {
      const next = !prev;
      writeBoolPref(HIDE_LOCAL_KEY, next);
      if (next && catFilter === 'local') setCatFilter('all');
      return next;
    });
  };

  const detailQuery = useQuery({
    queryKey: ['live', 'rich-event', selected?.event.eventID],
    queryFn: () =>
      api<{ event: RichGameEvent }>(`/game/events/${encodeURIComponent(selected!.event.eventID)}`).then((r) => r.event),
    enabled: !!selected?.needsFetch,
    staleTime: 15 * 60_000,
    retry: false,
  });
  const activeEvent = selected
    ? (selected.needsFetch ? (detailQuery.data ?? selected.event) : selected.event)
    : null;
  const loadingDetails = !!selected?.needsFetch && detailQuery.isFetching && !detailQuery.data;

  const countHunts = (e: RichGameEvent): number => {
    if (!hasMissing) return 0;
    const seen = new Set<string>();
    const check = (m: EventDetailMon, src: HuntSource) => {
      if (!seen.has(m.image) && isWanted(m.image, m.name, src, m.canBeShiny)) seen.add(m.image);
    };
    for (const m of e.featured) {
      const featSrc: HuntSource =
        e.template === 'max'
          ? maxSourceOf(e, m.name)
          : e.template === 'raid_day'
            ? raidSourceOf(e.name, m.name)
            : 'wild';
      const hero = resolveHeroMon(e, m, idx, tools.data, lang);
      if (
        !seen.has(m.image) &&
        (isWanted(m.image, m.name, featSrc, m.canBeShiny) ||
          (hero.counterTarget && isWantedKey(hero.counterTarget.key, featSrc, m.canBeShiny)))
      ) {
        seen.add(m.image);
      }
    }
    for (const g of e.spawnGroups) for (const m of g.mons) check(m, 'wild');
    for (const g of e.incenseGroups ?? []) for (const m of g.mons) check(m, 'wild');
    for (const g of e.raidGroups) for (const m of g.mons) check(m, raidSourceOf(g.label, m.name));
    for (const g of e.eggGroups) for (const m of g.mons) check(m, 'egg');
    for (const m of e.research) check(m, 'research');
    for (const m of e.rocket) check(m, 'rocket');
    return seen.size;
  };

  const events = useMemo(() => {
    const all = dedupeEventPlaceholders((q.data ?? []).filter((e) => eventStatus(e, now) !== 'past'));
    return all.map((e) => ({ e, status: eventStatus(e, now), hunts: countHunts(e), isLocal: isLocalEvent(e) }));
  }, [q.data, now, hasMissing, isWanted, isWantedKey, idx, tools.data, lang]);

  const anyHunts = events.some((x) => x.hunts > 0);
  const localFeedCount = events.filter((x) => x.isLocal).length;
  const normSearch = searchQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matchesCat = (e: RichGameEvent, isLocal: boolean) => {
    if (catFilter === 'all') return true;
    if (catFilter === 'local') return isLocal;
    if (catFilter === 'raids') return e.template === 'raid_day' || e.eventType === 'raid-battles' || e.eventType === 'raid-hour' || e.raidGroups.length > 0;
    if (catFilter === 'max') return e.template === 'max' || e.eventType === 'max-mondays' || e.eventType === 'max-battles';
    if (catFilter === 'spotlight') return e.template === 'spotlight' || e.template === 'community_day';
    return e.template === 'event' && !isLocal;
  };
  const matchesSearch = (e: RichGameEvent) => {
    if (!normSearch) return true;
    const title = eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID });
    const locText = `${e.location ?? ''} ${formatLocationBadge(e.location, lang) ?? ''}`;
    const mons = [...e.featured, ...e.spawnGroups.flatMap((g) => g.mons), ...(e.incenseGroups ?? []).flatMap((g) => g.mons), ...e.raidGroups.flatMap((g) => g.mons), ...e.research]
      .map((m) => `${m.name} ${liveName(m.name, m.image, idx, lang)}`)
      .join(' ');
    const hay = `${title} ${e.name} ${locText} ${mons}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return hay.includes(normSearch);
  };
  const visible = events.filter(
    (x) =>
      (!hideLocal || !x.isLocal || catFilter === 'local') &&
      (statusFilter === 'all' || x.status === statusFilter) &&
      (!onlyHunts || x.hunts > 0) &&
      matchesCat(x.e, x.isLocal) &&
      matchesSearch(x.e),
  );
  const current = visible.filter((x) => x.status === 'current');
  const upcoming = visible.filter((x) => x.status === 'upcoming');

  const pickCounter = (m: EventDetailMon, resolved?: ToolPokemon | null, tier?: RaidDifficultyTier) => {
    const found = resolved ?? fromImage(m.image, m.name) ?? tools.data?.pokemon.find((p) => p.dex === dexFromImage(m.image) && !p.mega);
    if (found) setCounterTarget({ target: found, tier });
  };

  if (q.isPending) return <Spinner />;
  if (q.isError && !events.length) {
    return (
      <Empty>
        {t.live_error}
        <br />
        <Button tone="ghost" className="mt-3" onClick={() => void q.refetch()}>{t.retry}</Button>
      </Empty>
    );
  }

  const renderCard = ({ e, hunts, isLocal }: { e: RichGameEvent; hunts: number; isLocal: boolean }) => {
    const theme = TEMPLATE_THEMES[e.template];
    const cd = countdownOf(e, lang, now);
    const title = eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID });
    const previewMons: EventDetailMon[] = [];
    const pushPreview = (list: EventDetailMon[]) => {
      for (const m of list) {
        if (previewMons.length >= 6) break;
        if (!previewMons.some((x) => x.image === m.image)) previewMons.push(m);
      }
    };
    pushPreview(e.featured.map((m) => {
      const h = resolveHeroMon(e, m, idx, tools.data, lang);
      return { ...m, image: h.image, name: h.label };
    }));
    for (const h of e.highlights) if (h.mons) pushPreview(h.mons);
    for (const g of e.spawnGroups) pushPreview(g.mons);
    for (const g of e.incenseGroups ?? []) pushPreview(g.mons);
    for (const g of e.raidGroups) pushPreview(g.mons);
    pushPreview(e.research);

    const hasDebut = e.highlights.some((h) => h.kind === 'debut');
    const hasBg = e.highlights.some((h) => h.kind === 'background');
    const hasNewShiny = e.newShinies.length > 0;

    return (
      <li key={e.eventID}>
        <button
          type="button"
          onClick={() => setSelected({ event: e, needsFetch: false })}
          className={`card w-full overflow-hidden border p-0 text-left transition active:scale-[0.99] ${hunts > 0 ? 'ring-2 ring-go/70' : theme.borderClass}`}
        >
          {/* Poster header band */}
          <div className="relative overflow-hidden px-3 py-3 text-white" style={{ background: theme.heroBg }}>
            {e.image && !e.image.includes('default') && (
              <img
                src={e.image}
                alt=""
                loading="lazy"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25 mix-blend-luminosity"
              />
            )}
            <div className="relative flex items-start gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${theme.pillClass}`}>
                    <span aria-hidden="true">{theme.icon}</span>
                    {t.events_templates[e.template] ?? e.heading}
                  </span>
                  {isLocal && (
                    <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full bg-amber-400/25 px-2 py-0.5 text-[11px] font-bold text-amber-100 ring-1 ring-amber-300/45">
                      📍 {formatLocationBadge(e.location, lang) ?? t.weekly_local_badge}
                    </span>
                  )}
                  {cd && (
                    <span className="tnum rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-bold text-white">
                      {cd.kind === 'ends' ? t.countdown_ends_in(cd.text) : t.countdown_starts_in(cd.text)}
                    </span>
                  )}
                  {hunts > 0 && (
                    <span className="tnum rounded-full bg-go px-2 py-0.5 text-[11px] font-bold text-white">
                      ★ {t.events_hunts_count(hunts)}
                    </span>
                  )}
                </div>
                <h3 className="mt-1.5 text-base font-extrabold leading-snug drop-shadow-sm">{title}</h3>
                {/* Highlight quick tags */}
                {(hasDebut || hasNewShiny || hasBg || !!e.goPass) && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {hasDebut && <span className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-bold">{t.events_debut}</span>}
                    {hasNewShiny && <span className="rounded bg-amber-400/90 px-1.5 py-0.5 text-[11px] font-extrabold text-slate-950">✨ {t.events_new_shiny}</span>}
                    {hasBg && <span className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-bold">🎴 {t.events_special_bg}</span>}
                    {e.goPass && <span className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-bold">🎫 {t.events_gopass}</span>}
                  </div>
                )}
              </div>
              <DateTiles start={e.start} end={e.end} lang={lang} ongoingLabel={isLocal && !e.end ? t.weekly_ongoing : undefined} />
            </div>
          </div>

          {/* Preview body: top Pokémon sprites + top 2 bonuses */}
          {(previewMons.length > 0 || e.bonuses.length > 0) && (
            <div className="space-y-2 px-3 py-2.5">
              {previewMons.length > 0 && (
                <div className="flex items-center gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
                    {previewMons.map((m) => (
                      <span key={m.image} className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-paper-2/70">
                        <img src={m.image} alt={liveName(m.name, m.image, idx, lang)} width={40} height={40} loading="lazy" className="h-10 w-10 object-contain" />
                        {m.canBeShiny && <Sparkle className="absolute right-0 top-0 text-shiny" />}
                      </span>
                    ))}
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-sky">{t.events_open_sheet} ›</span>
                </div>
              )}
              {e.bonuses.length > 0 && (
                <ul className="space-y-1 text-xs text-ink-2">
                  {e.bonuses.slice(0, 2).map((b, i) => {
                    const iconSrc = resolveBonusIcon(b.image, b.text);
                    const fallbackSrc = fallbackBonusIcon(b.text);
                    return (
                      <li key={i} className="flex items-center gap-1.5">
                        {iconSrc ? (
                          <img
                            src={iconSrc}
                            alt=""
                            width={16}
                            height={16}
                            loading="lazy"
                            className="h-4 w-4 shrink-0 object-contain"
                            onError={(ev) => {
                              const img = ev.currentTarget;
                              if (fallbackSrc && img.getAttribute('src') !== fallbackSrc) {
                                img.src = fallbackSrc;
                              } else {
                                img.style.display = 'none';
                              }
                            }}
                          />
                        ) : (
                          <span className="text-go" aria-hidden="true">•</span>
                        )}
                        <span className="min-w-0 flex-1 truncate">{bonusFr(b.text, idx?.speciesByDex, lang, { eventId: e.eventID })}</span>
                        {i === 1 && e.bonuses.length > 2 && (
                          <span className="tnum shrink-0 rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-bold text-ink-3">
                            +{e.bonuses.length - 2}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </button>
      </li>
    );
  };

  return (
    <>
      <WeeklySchedule
        now={now}
        richEvents={q.data ?? []}
        countHunts={countHunts}
        hideLocal={hideLocal}
        onToggleHideLocal={toggleHideLocal}
        onSelectEvent={(ev, rich) =>
          setSelected(rich ? { event: rich, needsFetch: false } : { event: fallbackRichEvent(ev), needsFetch: true })
        }
      />

      {events.length > 4 && (
        <div className="relative mb-2">
          <input
            type="search"
            inputMode="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.events_search}
            aria-label={t.events_search}
            className="min-h-10 w-full rounded-xl border border-field bg-card px-3 pr-9 text-[16px] placeholder:text-ink-3 focus:border-sky"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} aria-label={t.search_clear} className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2">
              ✕
            </button>
          )}
        </div>
      )}

      {(() => {
        const currentCount = events.filter((x) => x.status === 'current' && (!hideLocal || !x.isLocal)).length;
        const cats: readonly (readonly [typeof catFilter, string])[] = [
          ['all', t.events_cat_all],
          ['events', t.events_cat_events],
          ['spotlight', t.events_cat_spotlight],
          ['raids', t.events_cat_raids],
          ['max', t.events_cat_max],
          ...(localFeedCount > 0 ? ([['local', `📍 ${t.events_cat_local} · ${localFeedCount}`]] as const) : []),
        ];
        return (
          <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
            <div className="inline-flex shrink-0 items-center rounded-full border border-line bg-paper-2/60 p-0.5">
              <button
                type="button"
                aria-pressed={statusFilter === 'current'}
                onClick={() => setStatusFilter((s) => (s === 'current' ? 'all' : 'current'))}
                className={`min-h-7 rounded-full px-2.5 text-xs font-semibold transition ${
                  statusFilter === 'current' ? 'bg-go text-white shadow-sm' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {t.events_now}
                {currentCount > 0 && <span className="tnum opacity-80"> · {currentCount}</span>}
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === 'upcoming'}
                onClick={() => setStatusFilter((s) => (s === 'upcoming' ? 'all' : 'upcoming'))}
                className={`min-h-7 rounded-full px-2.5 text-xs font-semibold transition ${
                  statusFilter === 'upcoming' ? 'bg-go text-white shadow-sm' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {t.events_upcoming}
              </button>
            </div>
            <span className="hidden h-4 w-px shrink-0 bg-line sm:inline-block" aria-hidden="true" />
            {anyHunts && (
              <Chip active={onlyHunts} onClick={() => setOnlyHunts((v) => !v)} className="min-h-8 shrink-0 px-2.5 text-xs">
                {t.game_my_hunts}
              </Chip>
            )}
            {cats.map(([cid, label]) => (
              <Chip
                key={cid}
                active={cid === 'all' ? catFilter === 'all' && statusFilter === 'all' && !onlyHunts : catFilter === cid}
                onClick={() => {
                  if (cid === 'all') {
                    setCatFilter('all');
                    setStatusFilter('all');
                    setOnlyHunts(false);
                  } else {
                    setCatFilter((prev) => (prev === cid ? 'all' : cid));
                    if (cid === 'local' && hideLocal) {
                      setHideLocal(false);
                      writeBoolPref(HIDE_LOCAL_KEY, false);
                    }
                  }
                }}
                className="min-h-8 shrink-0 px-2.5 text-xs"
              >
                {label}
              </Chip>
            ))}
            {localFeedCount > 0 && catFilter !== 'local' && (
              <Chip
                active={hideLocal}
                onClick={toggleHideLocal}
                className="min-h-8 shrink-0 px-2.5 text-xs"
              >
                {hideLocal ? `📍 ${t.weekly_local_hidden(localFeedCount)}` : `🚫 ${t.weekly_hide_local}`}
              </Chip>
            )}
          </div>
        );
      })()}

      {visible.length === 0 && <Empty>{t.nothing_here}</Empty>}

      {current.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-base font-bold">{t.events_now} <span className="tnum font-normal text-ink-3">{current.length}</span></h2>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">{current.map(renderCard)}</ul>
        </section>
      )}

      {upcoming.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-base font-bold">{t.events_upcoming} <span className="tnum font-normal text-ink-3">{upcoming.length}</span></h2>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">{upcoming.map(renderCard)}</ul>
        </section>
      )}

      <EventInfographicSheet
        event={activeEvent}
        loadingDetails={loadingDetails}
        now={now}
        onClose={() => setSelected(null)}
        onPickCounter={pickCounter}
      />
      <CountersSheet target={counterTarget?.target ?? null} initialTier={counterTarget?.tier} onClose={() => setCounterTarget(null)} />
    </>
  );
}
