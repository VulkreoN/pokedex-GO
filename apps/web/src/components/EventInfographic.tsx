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
import { countdownOf, dedupeEventPlaceholders, dexFromImage, eventBucket, eventStatus, formatLocationBadge, formatUntil, isLocalEvent, liveName, type EventBucket, type GameEvent } from '../lib/live.js';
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

type EventCatFilter = 'all' | 'special' | 'events' | 'raids' | 'max' | 'recurring' | 'local';

interface FeedItem {
  e: RichGameEvent;
  status: 'current' | 'upcoming';
  bucket: EventBucket;
  hunts: number;
  isLocal: boolean;
}

const MAJOR_HERO_BG = 'linear-gradient(135deg, #1e1b4b 0%, #581c87 48%, #9a3412 100%)';

function sortFeedItems(items: FeedItem[], bucket?: EventBucket): FeedItem[] {
  const timeOf = (iso: string | null | undefined, fallback: number) => {
    if (!iso) return fallback;
    const ms = new Date(iso).getTime();
    return Number.isNaN(ms) ? fallback : ms;
  };
  const isLongTimed = (e: RichGameEvent) => {
    const s = e.start ? new Date(e.start).getTime() : NaN;
    const end = e.end ? new Date(e.end).getTime() : NaN;
    return Number.isFinite(s) && Number.isFinite(end) && end - s > 72 * 3600_000;
  };
  return [...items].sort((a, b) => {
    // Inside "Événements ponctuels", urgent short appointments (CD, Raid/Max/Hatch Days) always precede multi-week Timed Research.
    if (bucket === 'special_day') {
      const aLong = isLongTimed(a.e);
      const bLong = isLongTimed(b.e);
      if (aLong !== bLong) return aLong ? 1 : -1;
    }
    if (a.status !== b.status) return a.status === 'current' ? -1 : 1;
    if (a.status === 'current') {
      return timeOf(a.e.end, Number.POSITIVE_INFINITY) - timeOf(b.e.end, Number.POSITIVE_INFINITY);
    }
    return timeOf(a.e.start, Number.POSITIVE_INFINITY) - timeOf(b.e.start, Number.POSITIVE_INFINITY);
  });
}

function formatCompactDate(
  start: string | null,
  end: string | null,
  lang: string,
  untilLabel: string,
): { top?: string; day: string; month: string; hours: string | null } | null {
  if (!start) return null;
  const s = new Date(start);
  if (Number.isNaN(s.getTime())) return null;
  const rawE = end ? new Date(end) : null;
  const e = rawE && !Number.isNaN(rawE.getTime()) ? rawE : null;
  const monthFmt = new Intl.DateTimeFormat(lang, { month: 'short' });
  const fmtHm = (d: Date) => {
    const hh = d.getHours();
    const mm = d.getMinutes();
    if (lang === 'fr') return mm ? `${hh}h${String(mm).padStart(2, '0')}` : `${hh}h`;
    return new Intl.DateTimeFormat(lang, { hour: 'numeric', ...(mm ? { minute: '2-digit' } : {}) }).format(d);
  };
  const sameDay = !e || s.toDateString() === e.toDateString();
  const durationMs = e ? Math.max(0, e.getTime() - s.getTime()) : 0;
  // Multi-week or cross-month one-off events (e.g. Timed Research): show clear "Until 31 Dec" pillar.
  if (e && (durationMs > 72 * 3600_000 || s.getMonth() !== e.getMonth())) {
    return {
      top: untilLabel,
      day: String(e.getDate()),
      month: monthFmt.format(e).replace(/\.$/, ''),
      hours: null,
    };
  }
  const isAllDay = !!e && s.getHours() === 0 && s.getMinutes() === 0 && e.getHours() === 23 && e.getMinutes() >= 59;
  const day = sameDay ? String(s.getDate()) : `${s.getDate()}–${e.getDate()}`;
  const month = monthFmt.format(s).replace(/\.$/, '');
  const hours = isAllDay ? null : e ? `${fmtHm(s)}–${fmtHm(e)}` : fmtHm(s);
  return { day, month, hours };
}

function formatCompactRowWhen(e: RichGameEvent, lang: string, ongoingLabel: string): string {
  if (!e.start) return ongoingLabel;
  const s = new Date(e.start);
  if (Number.isNaN(s.getTime())) return ongoingLabel;
  const rawE = e.end ? new Date(e.end) : null;
  const endD = rawE && !Number.isNaN(rawE.getTime()) ? rawE : null;
  if (!endD) return ongoingLabel;
  const durationMs = Math.max(0, endD.getTime() - s.getTime());
  if (durationMs > 28 * 3600_000) return formatUntil(e.end!, lang);
  const dayFmt = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' });
  const timeFmt = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  return `${dayFmt.format(s)} · ${timeFmt.format(s)}–${timeFmt.format(endD)}`;
}

function SectionHeading({ title, count, sub }: { title: string; count: number; sub?: string }) {
  return (
    <div className="mb-2.5">
      <h2 className="flex items-baseline gap-1.5 text-base font-bold tracking-[-0.015em] text-ink">
        <span>{title}</span>
        <span className="tnum text-sm font-normal text-ink-3">{count}</span>
      </h2>
      {sub && <p className="mt-0.5 text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

/** Main Events feed: prioritized by urgency & scale (One-day -> Major -> Multi-day -> Recurring -> Local). */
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
  const [catFilter, setCatFilter] = useState<EventCatFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyHunts, setOnlyHunts] = useState(false);
  const [hideLocal, setHideLocal] = useState(() => readBoolPref(HIDE_LOCAL_KEY, false));
  const [showAllRecurring, setShowAllRecurring] = useState(false);
  const [showLocals, setShowLocals] = useState(false);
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

  const events = useMemo<FeedItem[]>(() => {
    const all = dedupeEventPlaceholders((q.data ?? []).filter((e) => eventStatus(e, now) !== 'past'));
    return all.map((e) => {
      const status = eventStatus(e, now) === 'current' ? 'current' : 'upcoming';
      const bucket = eventBucket(e);
      return { e, status, bucket, hunts: countHunts(e), isLocal: bucket === 'local' || isLocalEvent(e) };
    });
  }, [q.data, now, hasMissing, isWanted, isWantedKey, idx, tools.data, lang]);

  const anyHunts = events.some((x) => x.hunts > 0);
  const localFeedCount = events.filter((x) => x.isLocal).length;
  const normSearch = searchQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matchesCat = (item: FeedItem) => {
    const { e, bucket, isLocal } = item;
    if (catFilter === 'all') return true;
    if (catFilter === 'local') return isLocal;
    if (catFilter === 'special') return bucket === 'special_day';
    if (catFilter === 'events') return bucket === 'major' || bucket === 'multi_day';
    if (catFilter === 'recurring') return bucket === 'recurring';
    if (catFilter === 'raids') return e.template === 'raid_day' || e.eventType === 'raid-battles' || e.eventType === 'raid-hour' || e.raidGroups.length > 0;
    if (catFilter === 'max') return e.template === 'max' || e.eventType === 'max-mondays' || e.eventType === 'max-battles';
    return true;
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
      matchesCat(x) &&
      matchesSearch(x.e),
  );

  const specialDays = sortFeedItems(visible.filter((x) => x.bucket === 'special_day'), 'special_day');
  const majors = sortFeedItems(visible.filter((x) => x.bucket === 'major'), 'major');
  const multiDays = sortFeedItems(visible.filter((x) => x.bucket === 'multi_day'), 'multi_day');
  const recurring = sortFeedItems(visible.filter((x) => x.bucket === 'recurring'), 'recurring');
  const locals = sortFeedItems(visible.filter((x) => x.bucket === 'local'), 'local');

  const hasActiveFilter = statusFilter !== 'all' || catFilter !== 'all' || onlyHunts || !!normSearch;
  const recurringLimit = showAllRecurring || hasActiveFilter ? recurring.length : 6;
  const visibleRecurring = recurring.slice(0, recurringLimit);
  const localsExpanded = showLocals || catFilter === 'local' || !!normSearch || onlyHunts;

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

  const previewMonsOf = (e: RichGameEvent, max: number): EventDetailMon[] => {
    const out: EventDetailMon[] = [];
    const push = (list: EventDetailMon[]) => {
      for (const m of list) {
        if (out.length >= max) break;
        if (!out.some((x) => x.image === m.image)) out.push(m);
      }
    };
    push(e.featured.map((m) => {
      const h = resolveHeroMon(e, m, idx, tools.data, lang);
      return { ...m, image: h.image, name: h.label };
    }));
    for (const h of e.highlights) if (h.mons) push(h.mons);
    for (const g of e.spawnGroups) push(g.mons);
    for (const g of e.incenseGroups ?? []) push(g.mons);
    for (const g of e.raidGroups) push(g.mons);
    push(e.research);
    return out;
  };

  /** Tier 1: Unique 1-day / special weekend appointments — sleek, immediately scannable cards. */
  const renderSpecialDayCard = ({ e, status, hunts }: FeedItem) => {
    const theme = TEMPLATE_THEMES[e.template];
    const cd = countdownOf(e, lang, now);
    const title = eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID });
    const dateBadge = formatCompactDate(e.start, e.end, lang, t.events_until_short);
    const previewMons = previewMonsOf(e, 4);
    const hasDebut = e.highlights.some((h) => h.kind === 'debut');
    const hasNewShiny = e.newShinies.length > 0;
    const isLive = status === 'current';
    const isTimedResearch = e.eventType === 'timed-research' || e.eventType === 'research' || /\btimed\s+research\b/i.test(e.name);
    const isHatchDay = e.eventType === 'hatch-day' || /\bhatch\s+day\b/i.test(e.name);
    const kindIcon = isTimedResearch ? '📋' : isHatchDay ? '🥚' : theme.icon;
    const kindLabel = isTimedResearch
      ? t.events_timed_research_badge
      : isHatchDay
        ? t.events_hatch_day_badge
        : (t.events_templates[e.template] ?? e.heading);

    return (
      <li key={e.eventID}>
        <button
          type="button"
          onClick={() => setSelected({ event: e, needsFetch: false })}
          className={`card flex w-full items-stretch overflow-hidden p-0 text-left transition active:scale-[0.99] ${
            isLive ? 'ring-2 ring-emerald-500/75' : hunts > 0 ? 'ring-2 ring-go/70' : ''
          }`}
        >
          {/* Left date + hours pillar */}
          <div
            className="relative flex w-[4.65rem] shrink-0 flex-col items-center justify-center overflow-hidden px-1.5 py-2.5 text-center text-white"
            style={{ background: theme.heroBg }}
          >
            {e.image && !e.image.includes('default') && (
              <img
                src={e.image}
                alt=""
                loading="lazy"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-luminosity"
              />
            )}
            <div className="relative flex flex-col items-center">
              {dateBadge ? (
                <>
                  {dateBadge.top && (
                    <span className="mb-0.5 text-[9px] font-bold uppercase tracking-wide text-white/80">
                      {dateBadge.top}
                    </span>
                  )}
                  <span className="tnum text-lg font-black leading-none">{dateBadge.day}</span>
                  <span className="mt-0.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-300">
                    {dateBadge.month}
                  </span>
                  {dateBadge.hours && (
                    <span className="tnum mt-1.5 rounded bg-black/35 px-1 py-0.5 text-[10px] font-bold leading-none text-white/95">
                      {dateBadge.hours}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-lg" aria-hidden="true">{kindIcon}</span>
              )}
            </div>
          </div>

          {/* Right concise details */}
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 px-3 py-2.5">
            <div className="flex items-start gap-2">
              <h3 className="min-w-0 flex-1 text-[15px] font-bold leading-snug text-ink">{title}</h3>
              {isLive ? (
                <span className="tnum inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                  {cd?.kind === 'ends' ? t.countdown_ends_in(cd.text) : t.events_now}
                </span>
              ) : cd ? (
                <span className="tnum shrink-0 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-bold text-ink-2">
                  {t.countdown_starts_in(cd.text)}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2">
                <span aria-hidden="true">{kindIcon}</span>
                {kindLabel}
              </span>
              {hunts > 0 && (
                <span className="tnum rounded-full bg-go px-2 py-0.5 text-[11px] font-bold text-white">
                  ★ {t.events_hunts_count(hunts)}
                </span>
              )}
              {hasNewShiny && (
                <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[11px] font-bold text-shiny-ink">
                  ✨ {t.events_new_shiny}
                </span>
              )}
              {hasDebut && (
                <span className="rounded-full bg-go-soft px-1.5 py-0.5 text-[11px] font-bold text-go-ink">
                  {t.events_debut}
                </span>
              )}
              {previewMons.length === 0 && (
                <span className="ml-auto shrink-0 text-xs font-semibold text-sky">{t.events_open_sheet} ›</span>
              )}
            </div>

            {previewMons.length > 0 && (
              <div className="flex items-center gap-1.5 pt-0.5">
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
                  {previewMons.map((m) => (
                    <span key={m.image} className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-paper-2/70">
                      <img src={m.image} alt={liveName(m.name, m.image, idx, lang)} width={28} height={28} loading="lazy" className="h-7 w-7 object-contain" />
                      {m.canBeShiny && <Sparkle className="absolute right-0 top-0 text-shiny" />}
                    </span>
                  ))}
                </div>
                <span className="shrink-0 text-xs font-semibold text-sky">{t.events_open_sheet} ›</span>
              </div>
            )}
          </div>
        </button>
      </li>
    );
  };

  /** Tier 2: Major tentpoles (GO Fest, GO Tour, Wild Area) & Tier 3: Multi-day poster cards. */
  const renderPosterCard = ({ e, status, hunts, isLocal }: FeedItem, major: boolean) => {
    const theme = TEMPLATE_THEMES[e.template];
    const cd = countdownOf(e, lang, now);
    const title = eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID });
    const previewMons = previewMonsOf(e, major ? 8 : 6);
    const hasDebut = e.highlights.some((h) => h.kind === 'debut');
    const hasBg = e.highlights.some((h) => h.kind === 'background');
    const hasNewShiny = e.newShinies.length > 0;
    const isLive = status === 'current';
    const startMs = e.start ? new Date(e.start).getTime() : NaN;
    const daysAway = !isLive && major && Number.isFinite(startMs) && startMs > now
      ? Math.ceil((startMs - now) / 86_400_000)
      : null;
    const bonusLimit = major ? 3 : 2;

    return (
      <li key={e.eventID}>
        <button
          type="button"
          onClick={() => setSelected({ event: e, needsFetch: false })}
          className={`card w-full overflow-hidden border p-0 text-left transition active:scale-[0.99] ${
            isLive
              ? 'ring-2 ring-emerald-500/75 border-emerald-500/40'
              : hunts > 0
                ? 'ring-2 ring-go/70'
                : major
                  ? 'border-amber-400/50'
                  : theme.borderClass
          }`}
        >
          {/* Poster header band */}
          <div
            className={`relative overflow-hidden text-white ${major ? 'px-4 py-4' : 'px-3 py-3'}`}
            style={{ background: major ? MAJOR_HERO_BG : theme.heroBg }}
          >
            {e.image && !e.image.includes('default') && (
              <img
                src={e.image}
                alt=""
                loading="lazy"
                className={`pointer-events-none absolute inset-0 h-full w-full object-cover mix-blend-luminosity ${major ? 'opacity-30' : 'opacity-25'}`}
              />
            )}
            <div className="relative flex items-start gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {major ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/25 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-100 ring-1 ring-amber-300/55">
                      <span aria-hidden="true">🌟</span>
                      {t.events_major_badge}
                    </span>
                  ) : (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${theme.pillClass}`}>
                      <span aria-hidden="true">{theme.icon}</span>
                      {t.events_templates[e.template] ?? e.heading}
                    </span>
                  )}
                  {isLive && (
                    <span className="tnum inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
                      <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                      {cd?.kind === 'ends' ? t.countdown_ends_in(cd.text) : t.events_now}
                    </span>
                  )}
                  {!isLive && cd && (
                    <span className="tnum rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-bold text-white">
                      {t.countdown_starts_in(cd.text)}
                    </span>
                  )}
                  {!isLive && !cd && daysAway !== null && daysAway > 0 && (
                    <span className="tnum rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold text-slate-950">
                      {t.events_days_until(daysAway)}
                    </span>
                  )}
                  {isLocal && (
                    <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full bg-amber-400/25 px-2 py-0.5 text-[11px] font-bold text-amber-100 ring-1 ring-amber-300/45">
                      📍 {formatLocationBadge(e.location, lang) ?? t.weekly_local_badge}
                    </span>
                  )}
                  {hunts > 0 && (
                    <span className="tnum rounded-full bg-go px-2 py-0.5 text-[11px] font-bold text-white">
                      ★ {t.events_hunts_count(hunts)}
                    </span>
                  )}
                </div>
                <h3 className={`mt-1.5 font-extrabold leading-snug drop-shadow-sm ${major ? 'text-lg sm:text-xl' : 'text-base'}`}>{title}</h3>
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

          {/* Preview body: top Pokémon sprites + top bonuses */}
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
                  {e.bonuses.slice(0, bonusLimit).map((b, i) => {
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
                        {i === bonusLimit - 1 && e.bonuses.length > bonusLimit && (
                          <span className="tnum shrink-0 rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-bold text-ink-3">
                            +{e.bonuses.length - bonusLimit}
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

  /** Tier 4 & 5: Ultra-compact single-row entries for recurring slots (Spotlight Hour, Max Monday, GO Pass…) and local events. */
  const renderCompactRow = ({ e, status, hunts, isLocal }: FeedItem) => {
    const theme = TEMPLATE_THEMES[e.template];
    const cd = countdownOf(e, lang, now);
    const title = eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID });
    const hero = previewMonsOf(e, 1)[0];
    const when = formatCompactRowWhen(e, lang, t.weekly_ongoing);
    const firstBonus = e.bonuses[0] ? bonusFr(e.bonuses[0].text, idx?.speciesByDex, lang, { eventId: e.eventID }) : null;
    const locBadge = isLocal ? formatLocationBadge(e.location, lang) ?? t.weekly_local_badge : null;
    const isLive = status === 'current';

    return (
      <li key={e.eventID}>
        <button
          type="button"
          onClick={() => setSelected({ event: e, needsFetch: false })}
          className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-paper-2/50 active:bg-paper-2/75"
        >
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-paper-2/75">
            {hero ? (
              <>
                <img src={hero.image} alt={liveName(hero.name, hero.image, idx, lang)} width={34} height={34} loading="lazy" className="h-8 w-8 object-contain" />
                {hero.canBeShiny && <Sparkle className="absolute right-0 top-0 text-shiny" />}
              </>
            ) : (
              <span className="text-base" aria-hidden="true">{isLocal ? '📍' : theme.icon}</span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-ink">{title}</div>
            <div className="tnum mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
              <span className="shrink-0">{when}</span>
              {locBadge && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate text-ink-2">{locBadge}</span>
                </>
              )}
              {!locBadge && firstBonus && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{firstBonus}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isLive ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                {t.events_now}
              </span>
            ) : cd ? (
              <span className="tnum rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2">
                {t.countdown_starts_in(cd.text)}
              </span>
            ) : null}
            {hunts > 0 && (
              <span className="tnum rounded-full bg-go px-1.5 py-0.5 text-[11px] font-bold text-white">
                ★ {hunts}
              </span>
            )}
            <span className="text-sm text-ink-3" aria-hidden="true">›</span>
          </div>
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
        const currentCount = events.filter((x) => x.status === 'current' && (catFilter === 'local' ? x.isLocal : !x.isLocal)).length;
        const cats: readonly (readonly [EventCatFilter, string])[] = [
          ['all', t.events_cat_all],
          ['special', t.events_cat_special],
          ['events', t.events_cat_events],
          ['raids', t.events_cat_raids],
          ['max', t.events_cat_max],
          ['recurring', t.events_cat_recurring],
          ...(localFeedCount > 0 ? ([['local', `📍 ${t.events_cat_local} · ${localFeedCount}`]] as const) : []),
        ];
        return (
          <div className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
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

      {/* 1. Unique 1-day / special weekend appointments (CD, Raid Days, Max Battle Days, Hatch Days…) */}
      {specialDays.length > 0 && (
        <section className="mb-7">
          <SectionHeading title={t.events_sec_special_day} count={specialDays.length} sub={t.events_sec_special_day_sub} />
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">{specialDays.map(renderSpecialDayCard)}</ul>
        </section>
      )}

      {/* 2. Major tentpole events (GO Fest, GO Tour, Wild Area…) */}
      {majors.length > 0 && (
        <section className="mb-7">
          <SectionHeading title={t.events_sec_major} count={majors.length} sub={t.events_sec_major_sub} />
          <ul className={majors.length === 1 ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 lg:grid-cols-2'}>
            {majors.map((item) => renderPosterCard(item, true))}
          </ul>
        </section>
      )}

      {/* 3. Featured multi-day themed events */}
      {multiDays.length > 0 && (
        <section className="mb-7">
          <SectionHeading title={t.events_sec_multi_day} count={multiDays.length} sub={t.events_sec_multi_day_sub} />
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {multiDays.map((item) => renderPosterCard(item, false))}
          </ul>
        </section>
      )}

      {/* 4. Weekly recurring slots & ongoing passes / partner research — compact single card at the bottom */}
      {recurring.length > 0 && (
        <section className="mb-7">
          <SectionHeading title={t.events_sec_recurring} count={recurring.length} sub={t.events_sec_recurring_sub} />
          <div className="card overflow-hidden p-0">
            <ul className="divide-y divide-line">{visibleRecurring.map(renderCompactRow)}</ul>
            {!hasActiveFilter && recurring.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllRecurring((v) => !v)}
                className="flex w-full items-center justify-center gap-1 border-t border-line bg-paper-2/40 px-3 py-2 text-xs font-semibold text-sky transition hover:bg-paper-2/70"
              >
                {showAllRecurring ? t.events_recurring_less : t.events_recurring_more(recurring.length - 6)}
              </button>
            )}
          </div>
        </section>
      )}

      {/* 5. Local / regional events — quiet collapsible disclosure so venue tie-ins never drown the global feed */}
      {locals.length > 0 && (
        <section className="mb-7">
          <div className="card overflow-hidden p-0">
            <button
              type="button"
              aria-expanded={localsExpanded}
              onClick={() => setShowLocals((v) => !v)}
              className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left transition hover:bg-paper-2/50"
            >
              <span aria-hidden="true">📍</span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">
                {t.events_sec_local}
                <span className="tnum ml-1.5 font-normal text-ink-3">{locals.length}</span>
              </span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`shrink-0 text-ink-3 transition-transform ${localsExpanded ? 'rotate-180' : ''}`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {localsExpanded && <ul className="divide-y divide-line border-t border-line">{locals.map(renderCompactRow)}</ul>}
          </div>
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
