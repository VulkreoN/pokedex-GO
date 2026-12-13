/** "This week": each day's events, Raid Hours, recurring daily bonuses and the season, at a glance. */

import { useMemo, useState } from 'react';
import { eventTitle, type RichGameEvent } from '@mydexpogo/shared';
import { useDataset } from '../../lib/dataset.js';
import { resolveHeroMon } from '../../lib/eventInfographicExport.js';
import { exportWeeklyInfographicPdf, renderWeeklyInfographicImage } from '../../lib/infographic/weekly.js';
import { useLang, useT } from '../../lib/i18n.js';
import { DAILY_DISCOVERIES, dedupeEventPlaceholders, formatLocationBadge, isLocalEvent, type GameEvent } from '../../lib/live.js';
import { canCopyPicture, canSharePictures, copyPicture, downloadBlob, sharePictures } from '../../lib/shareImage.js';
import { useToast } from '../toast.js';
import { Button, Sheet } from '../ui.js';
import { DAY_MS, SHOW_DAILY_KEY, fallbackRichEvent, previewSpriteOf, readBoolPref, startOfWeekMonday, useEventsWithPages, weekKindStyle, writeBoolPref } from './shared.js';

/**
 * Automatic Monday → Sunday weekly calendar ("Ma semaine") inspired by GO Weekly infographics.
 * Includes recurring Daily Discoveries, Raids row, Daily Events, Global Multi-Day spanning bars,
 * long-running global highlights, and hideable Local & exclusive events.
 * Desktop: aligned 7-column Mon–Sun bands.
 * Mobile: compact 7-day picker strip (zero horizontal overflow) + selected day details + stacked bars.
 */
export function WeeklySchedule({
  now,
  richEvents,
  countHunts,
  hideLocal,
  onToggleHideLocal,
  onSelectEvent,
}: {
  now: number;
  richEvents: RichGameEvent[];
  countHunts: (e: RichGameEvent) => number;
  hideLocal: boolean;
  onToggleHideLocal: () => void;
  onSelectEvent: (ev: GameEvent, rich?: RichGameEvent) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const toast = useToast();
  const idx = useDataset().data;
  const liveEvents = useEventsWithPages();
  const [weekOffset, setWeekOffset] = useState(0);
  const todayDow = (new Date(now).getDay() + 6) % 7;
  const [mobileDay, setMobileDay] = useState(todayDow);
  const [showDaily, setShowDaily] = useState(() => readBoolPref(SHOW_DAILY_KEY, false));
  const [localOpen, setLocalOpen] = useState(false);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exporting, setExporting] = useState<'image' | 'pdf' | 'copy' | 'share' | null>(null);

  const toggleDaily = () => {
    setShowDaily((prev) => {
      const next = !prev;
      writeBoolPref(SHOW_DAILY_KEY, next);
      return next;
    });
  };

  const richById = useMemo(() => new Map(richEvents.map((e) => [e.eventID, e])), [richEvents]);
  const richByLink = useMemo(() => new Map(richEvents.filter((e) => e.link).map((e) => [e.link, e])), [richEvents]);

  const { days, rangeLabel, seasonName, dailyByDay, raidsByDay, multiDay, alsoGlobal, alsoLocal } = useMemo(() => {
    const mon = startOfWeekMonday(now, weekOffset);
    const todayStr = new Date(now).toDateString();
    const currentYear = mon.getFullYear();

    const wdFmt = new Intl.DateTimeFormat(lang, { weekday: 'short' });
    const monthFmt = new Intl.DateTimeFormat(lang, { month: 'short' });
    const endSameYearFmt = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' });
    const endDiffYearFmt = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' });
    const fmtEndDate = (ms: number | null): string | null => {
      if (!ms || Number.isNaN(ms)) return null;
      const d = new Date(ms);
      return d.getFullYear() === currentYear ? endSameYearFmt.format(d) : endDiffYearFmt.format(d);
    };

    const daysArr = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
      const nextDay = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i + 1);
      const start = d.getTime();
      const end = nextDay.getTime() - 1;
      const wd = wdFmt.format(d).replace(/\.$/, '');
      return {
        index: i,
        date: d,
        start,
        end,
        isToday: d.toDateString() === todayStr,
        wdShort: wd.charAt(0).toUpperCase() + wd.slice(1),
        wdLetter: wd.charAt(0).toUpperCase(),
        dayNum: d.getDate(),
        monthShort: monthFmt.format(d).replace(/\.$/, ''),
      };
    });
    const weekStart = daysArr[0]!.start;
    const weekEnd = daysArr[6]!.end;
    const dayIndexOf = (ms: number) => {
      const found = daysArr.findIndex((d) => ms >= d.start && ms <= d.end);
      return found >= 0 ? found : ms < weekStart ? 0 : 6;
    };

    const first = daysArr[0]!;
    const last = daysArr[6]!;
    const label =
      first.monthShort === last.monthShort
        ? `${first.dayNum} – ${last.dayNum} ${last.monthShort}`
        : `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort}`;

    // Merge ScrapedDuck live events + richEvents so mocked/server-only rich events also show up cleanly!
    const mergedMap = new Map<string, GameEvent>();
    for (const e of liveEvents.data ?? []) mergedMap.set(e.eventID, e);
    // A page the server read under a renamed address the feed already has (old and new ids of one event): once only.
    const links = new Set([...mergedMap.values()].map((e) => e.link).filter(Boolean));
    for (const r of richEvents) {
      if (!mergedMap.has(r.eventID) && !(r.link && links.has(r.link))) {
        mergedMap.set(r.eventID, {
          eventID: r.eventID,
          name: r.name,
          eventType: r.eventType,
          heading: r.heading,
          link: r.link,
          image: r.image,
          start: r.start,
          end: r.end,
          location: r.location ?? null,
        });
      }
    }
    const merged = new Map(dedupeEventPlaceholders([...mergedMap.values()]).map((e) => [e.eventID, e]));

    interface DayEntry {
      ev: GameEvent;
      rich?: RichGameEvent;
      startMs: number;
      endMs: number;
      sprite: string | null;
      hunts: number;
    }
    interface MultiEntry extends DayEntry {
      startCol: number; // 1..7
      endCol: number;   // 1..7
      startsBefore: boolean;
      endsAfter: boolean;
      sprites: string[];
    }
    interface AlsoEntry {
      ev: GameEvent;
      rich?: RichGameEvent;
      startMs: number;
      endMs: number;
      endLabel: string | null;
      ongoing?: boolean;
      locationLabel?: string | null;
      sprite: string | null;
      hunts: number;
      local: boolean;
    }

    const daily: DayEntry[][] = Array.from({ length: 7 }, () => []);
    const raids: DayEntry[][] = Array.from({ length: 7 }, () => []);
    const multi: MultiEntry[] = [];
    const globalLong: AlsoEntry[] = [];
    const localList: AlsoEntry[] = [];
    let activeSeason: string | null = null;

    for (const ev of merged.values()) {
      if (!ev.start) continue;
      const rich = richById.get(ev.eventID) ?? (ev.link ? richByLink.get(ev.link) : undefined);
      const local = isLocalEvent({ ...ev, summary: rich?.summary, location: rich?.location ?? ev.location });
      const sMs = new Date(ev.start).getTime();
      const eMs = ev.end ? new Date(ev.end).getTime() : local ? Number.POSITIVE_INFINITY : sMs + 3600_000;
      if (Number.isNaN(sMs) || Number.isNaN(eMs)) continue;
      if (sMs > weekEnd || eMs < weekStart) continue;

      if (ev.eventType === 'season') {
        if (!activeSeason) activeSeason = eventTitle(ev.name, idx?.speciesByDex, lang, { eventId: ev.eventID });
        continue;
      }

      const durationMs = Number.isFinite(eMs) ? Math.max(0, eMs - sMs) : Number.POSITIVE_INFINITY;
      const hunts = countHunts(rich ?? fallbackRichEvent(ev));
      const sprite = rich?.featured[0]
        ? resolveHeroMon(rich, rich.featured[0], idx, undefined, lang).image
        : previewSpriteOf(ev, rich);

      // Local / in-person / venue-exclusive events live in their own hideable band so the global calendar stays crisp.
      if (local) {
        localList.push({
          ev,
          rich,
          startMs: sMs,
          endMs: eMs,
          endLabel: ev.end ? fmtEndDate(eMs) : null,
          ongoing: !ev.end,
          locationLabel: formatLocationBadge(rich?.location ?? ev.location, lang),
          sprite,
          hunts,
          local: true,
        });
        continue;
      }

      // Raid rotations: new rotations starting this week go to the Raids row; ongoing monthly/carry-over raids go to "Also happening".
      if (ev.eventType === 'raid-battles') {
        if (sMs >= weekStart && sMs <= weekEnd) {
          const dayIdx = dayIndexOf(sMs);
          raids[dayIdx]!.push({ ev, rich, startMs: sMs, endMs: eMs, sprite, hunts });
        } else {
          globalLong.push({
            ev,
            rich,
            startMs: sMs,
            endMs: eMs,
            endLabel: fmtEndDate(ev.end ? eMs : null),
            sprite,
            hunts,
            local: false,
          });
        }
        continue;
      }

      // Long-running global events (GO Pass, month-long Timed Research / collabs > 14d) go to "Also happening · Global".
      const isLongGlobal =
        ev.eventType === 'go-pass' ||
        durationMs > 14 * DAY_MS ||
        ((ev.eventType === 'timed-research' || ev.eventType === 'research') && durationMs > 10 * DAY_MS);

      if (isLongGlobal) {
        globalLong.push({
          ev,
          rich,
          startMs: sMs,
          endMs: eMs,
          endLabel: fmtEndDate(ev.end ? eMs : null),
          sprite,
          hunts,
          local: false,
        });
        continue;
      }

      const isSingleDay =
        durationMs <= 28 * 3600_000 ||
        ['raid-hour', 'pokemon-spotlight-hour', 'max-mondays', 'raid-day', 'community-day', 'research-day', 'go-battle-league'].includes(ev.eventType);

      if (isSingleDay) {
        const clamped = Math.max(weekStart, Math.min(weekEnd, sMs));
        const dayIdx = dayIndexOf(clamped);
        daily[dayIdx]!.push({ ev, rich, startMs: sMs, endMs: eMs, sprite, hunts });
      } else {
        const startCol = dayIndexOf(Math.max(sMs, weekStart)) + 1;
        const endCol = Math.max(startCol, dayIndexOf(Math.min(eMs, weekEnd)) + 1);
        const sprites: string[] = [];
        const addImg = (url?: string | null) => {
          if (url && !sprites.includes(url) && sprites.length < 4) sprites.push(url);
        };
        for (const m of rich?.featured ?? []) addImg(m.image);
        for (const g of rich?.spawnGroups ?? []) for (const m of g.mons) addImg(m.image);
        for (const g of rich?.incenseGroups ?? []) for (const m of g.mons) addImg(m.image);
        for (const g of rich?.raidGroups ?? []) for (const m of g.mons) addImg(m.image);
        addImg(sprite);
        multi.push({
          ev,
          rich,
          startMs: sMs,
          endMs: eMs,
          sprite,
          hunts,
          startCol,
          endCol,
          startsBefore: sMs < weekStart,
          endsAfter: eMs > weekEnd,
          sprites,
        });
      }
    }

    for (const arr of daily) arr.sort((a, b) => a.startMs - b.startMs);
    for (const arr of raids) arr.sort((a, b) => a.startMs - b.startMs);
    multi.sort((a, b) => a.startCol - b.startCol || b.endCol - a.endCol);
    globalLong.sort((a, b) => a.endMs - b.endMs);
    localList.sort((a, b) => a.endMs - b.endMs || a.startMs - b.startMs);

    return {
      days: daysArr,
      rangeLabel: label,
      seasonName: activeSeason,
      dailyByDay: daily,
      raidsByDay: raids,
      multiDay: multi,
      alsoGlobal: globalLong,
      alsoLocal: localList,
    };
  }, [now, weekOffset, lang, liveEvents.data, richEvents, richById, richByLink, countHunts, idx]);

  const timeFmt = useMemo(() => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }), [lang]);
  const fmtTimeWindow = (sMs: number, eMs: number) => {
    const s = new Date(sMs);
    const e = new Date(eMs);
    if (s.getHours() === 0 && s.getMinutes() === 0 && eMs - sMs >= 22 * 3600_000) return t.weekly_all_day;
    return `${timeFmt.format(s)} – ${timeFmt.format(e)}`;
  };

  const openEntry = (ev: GameEvent, rich?: RichGameEvent) => {
    onSelectEvent(ev, rich);
  };

  const exportWeek = async (kind: 'image' | 'pdf' | 'copy' | 'share') => {
    setExporting(kind);
    const payload = {
      rangeLabel,
      seasonName,
      showDaily,
      days,
      raidsByDay,
      dailyByDay,
      multiDay,
      alsoGlobal,
      alsoLocal: hideLocal ? [] : alsoLocal,
    };
    try {
      if (kind === 'pdf') {
        await exportWeeklyInfographicPdf(payload, idx, lang, t);
        toast(t.events_export_saved_pdf);
      } else {
        const { blob, filename } = await renderWeeklyInfographicImage(payload, idx, lang, t);
        if (kind === 'image') {
          downloadBlob(blob, filename);
          toast(t.events_export_saved_img);
        } else if (kind === 'copy') {
          await copyPicture(blob);
          toast(t.image_copied);
        } else {
          const res = await sharePictures([blob], [filename], `${t.weekly_title} · ${rangeLabel}`);
          if (res === 'needs-gesture') {
            downloadBlob(blob, filename);
            toast(t.events_export_saved_img);
          }
        }
      }
      setShareOpen(false);
    } catch {
      toast(t.err_generic);
    } finally {
      setExporting(null);
    }
  };

  const hasRaidsRow = raidsByDay.some((d) => d.length > 0);
  const hasAnything =
    dailyByDay.some((d) => d.length > 0) ||
    hasRaidsRow ||
    multiDay.length > 0 ||
    alsoGlobal.length > 0 ||
    alsoLocal.length > 0;
  if (!hasAnything && liveEvents.isPending) return null;

  const selectedDay = days[Math.min(6, Math.max(0, mobileDay))]!;
  const selectedRaids = raidsByDay[selectedDay.index] ?? [];
  const selectedDaily = dailyByDay[selectedDay.index] ?? [];
  const selectedDiscovery = DAILY_DISCOVERIES[selectedDay.index] ?? null;
  const visibleLocal = hideLocal ? [] : alsoLocal;
  const hasLocalSection = alsoLocal.length > 0;

  const renderRaidPill = (item: (typeof raidsByDay)[number][number], compact = false) => {
    const isMega = /mega/i.test(item.ev.name);
    const isShadow = /shadow/i.test(item.ev.name);
    const bosses = item.ev.extraData?.raidbattles?.bosses ?? [];
    const fullTitle = eventTitle(item.ev.name, idx?.speciesByDex, lang, { eventId: item.ev.eventID });
    const shortTitle = fullTitle.replace(/\s+(?:dans les (?:Méga-)?Raids(?: \d+ étoiles| obscurs)?|in (?:Mega |Shadow |\d-star )?Raid(?:s| Battles))$/i, '');
    return (
      <button
        key={item.ev.eventID}
        type="button"
        title={fullTitle}
        onClick={() => openEntry(item.ev, item.rich)}
        className={`flex w-full items-center gap-1.5 rounded-lg border px-1.5 py-1 text-left transition hover:brightness-110 ${
          isMega ? 'border-cyan-400/45 bg-cyan-950/60' : isShadow ? 'border-purple-400/45 bg-purple-950/60' : 'border-rose-400/45 bg-rose-950/55'
        } ${item.hunts > 0 ? 'ring-1 ring-emerald-400' : ''}`}
      >
        <div className="flex shrink-0 -space-x-2">
          {(bosses.length ? bosses.slice(0, 2) : item.sprite ? [{ image: item.sprite, name: item.ev.name }] : []).map((b, i) => (
            <img key={i} src={b.image} alt="" width={26} height={26} loading="lazy" className="h-6 w-6 object-contain drop-shadow" />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-white/75">
            <span className="truncate">
              {isMega ? (lang === 'fr' ? 'Méga' : 'Mega') : isShadow ? (lang === 'fr' ? 'Obscur' : 'Shadow') : '5★'}
            </span>
            {item.hunts > 0 && <span className="ml-auto shrink-0 rounded-full bg-go px-1 text-[10px] font-bold text-white">★{item.hunts}</span>}
          </div>
          <div className={`font-bold leading-tight text-white ${compact ? 'line-clamp-2 text-[11px]' : 'truncate text-xs'}`}>{shortTitle}</div>
        </div>
      </button>
    );
  };

  const renderDailyCard = (item: (typeof dailyByDay)[number][number], compact = false) => {
    const st = weekKindStyle(item.ev, item.rich);
    const fullTitle = eventTitle(item.ev.name, idx?.speciesByDex, lang, { eventId: item.ev.eventID });
    const isGbl = item.ev.eventType === 'go-battle-league';
    const headline = isGbl ? t.weekly_gbl_rotation : fullTitle;
    return (
      <button
        key={item.ev.eventID}
        type="button"
        title={fullTitle}
        onClick={() => openEntry(item.ev, item.rich)}
        className={`flex w-full flex-col rounded-xl border p-1.5 text-left transition hover:brightness-110 ${st.pill} ${item.hunts > 0 ? 'ring-1 ring-emerald-400' : ''}`}
      >
        <div className="flex items-center gap-1">
          <span className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-bold ${st.badge}`}>
            <span aria-hidden="true">{st.icon}</span>
            <span className="tnum">{timeFmt.format(new Date(item.startMs))}</span>
          </span>
          {item.hunts > 0 && <span className="ml-auto rounded-full bg-go px-1 text-[11px] font-bold text-white">★{item.hunts}</span>}
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          {item.sprite && (
            <img src={item.sprite} alt="" width={compact ? 30 : 38} height={compact ? 30 : 38} loading="lazy" className={`${compact ? 'h-7 w-7' : 'h-9 w-9'} shrink-0 object-contain drop-shadow`} />
          )}
          <div className="min-w-0 flex-1">
            <div className={`font-bold leading-tight text-white ${compact ? 'line-clamp-2 text-[11px]' : 'text-xs'}`}>{headline}</div>
            {isGbl && <div className="mt-0.5 line-clamp-1 text-[11px] text-indigo-200/85">{fullTitle}</div>}
            {!compact && <div className="tnum mt-0.5 text-[11px] text-white/75">{fmtTimeWindow(item.startMs, item.endMs)}</div>}
          </div>
        </div>
      </button>
    );
  };

  const renderAlsoCard = (item: (typeof alsoGlobal)[number]) => {
    const title = eventTitle(item.ev.name, idx?.speciesByDex, lang, { eventId: item.ev.eventID });
    const datePart = item.endLabel ? t.weekly_until(item.endLabel) : item.ongoing ? t.weekly_ongoing : null;
    return (
      <button
        key={item.ev.eventID}
        type="button"
        onClick={() => openEntry(item.ev, item.rich)}
        className={`flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition hover:brightness-110 ${
          item.local
            ? 'border-amber-300/35 bg-amber-950/35'
            : 'border-sky-300/25 bg-white/[0.06]'
        } ${item.hunts > 0 ? 'ring-1 ring-emerald-400' : ''}`}
      >
        {item.sprite ? (
          <img src={item.sprite} alt="" width={32} height={32} loading="lazy" className="h-8 w-8 shrink-0 object-contain drop-shadow" />
        ) : (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sm" aria-hidden="true">
            {item.local ? '📍' : '🌍'}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate text-xs font-bold leading-tight text-white">{title}</span>
            {item.hunts > 0 && <span className="ml-auto shrink-0 rounded-full bg-go px-1 text-[11px] font-bold text-white">★{item.hunts}</span>}
          </div>
          {item.locationLabel && (
            <div className="mt-0.5 truncate text-[11px] font-medium text-amber-100/90">{item.locationLabel}</div>
          )}
          {datePart && (
            <div className="tnum mt-0.5 truncate text-[11px] text-sky-200/80">{datePart}</div>
          )}
        </div>
      </button>
    );
  };

  return (
    <section
      aria-label={t.weekly_title}
      className="mb-5 overflow-hidden rounded-2xl border border-sky/30 p-3 text-white shadow-card sm:p-4"
      style={{ background: 'linear-gradient(155deg, #091736 0%, #12285a 58%, #0c1d42 100%)' }}
    >
      {/* Header: title + inline week nav on left, compact action toggles on right */}
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <h2 className="text-base font-black tracking-tight sm:text-lg">{t.weekly_title}</h2>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-label={t.weekly_prev}
              onClick={() => { setWeekOffset((w) => w - 1); setMobileDay(0); }}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-sm font-bold text-white transition hover:bg-white/20"
            >
              ‹
            </button>
            <span className="tnum px-0.5 text-xs font-semibold text-sky-200 sm:text-sm">{rangeLabel}</span>
            <button
              type="button"
              aria-label={t.weekly_next}
              onClick={() => { setWeekOffset((w) => w + 1); setMobileDay(0); }}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-sm font-bold text-white transition hover:bg-white/20"
            >
              ›
            </button>
          </div>
          {weekOffset !== 0 && (
            <button
              type="button"
              onClick={() => { setWeekOffset(0); setMobileDay(todayDow); }}
              className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-white/25"
            >
              {t.weekly_this_week}
            </button>
          )}
          {seasonName && (
            <span className="max-w-full truncate rounded-full border border-sky-300/25 bg-sky-400/10 px-2 py-0.5 text-[11px] font-semibold text-sky-100">
              {seasonName}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-pressed={showDaily}
            onClick={toggleDaily}
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
              showDaily
                ? 'bg-sky-400/25 text-white ring-1 ring-sky-300/60 hover:bg-sky-400/35'
                : 'bg-white/10 text-white/75 hover:bg-white/20 hover:text-white'
            }`}
          >
            {t.weekly_daily_title}
          </button>
          {hasLocalSection && (
            <button
              type="button"
              aria-pressed={hideLocal}
              onClick={onToggleHideLocal}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                hideLocal
                  ? 'bg-amber-400/25 text-amber-100 ring-1 ring-amber-300/60 hover:bg-amber-400/35'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
            >
              📍 {hideLocal ? t.weekly_show_local : t.weekly_hide_local}
              <span className="tnum ml-1 opacity-75">({alsoLocal.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-white/25"
          >
            {t.weekly_export_btn}
          </button>
        </div>
      </div>

      {/* DESKTOP: Aligned 7-column Mon → Sun bands (Days -> Daily Discoveries -> Raids -> Events) */}
      <div className="hidden space-y-2 md:block">
        {/* Day headers */}
        <div className="grid grid-cols-7 gap-1.5">
          {days.map((d) => (
            <div
              key={d.index}
              className={`flex items-center justify-between gap-1 rounded-xl border px-2 py-1.5 ${
                d.isToday ? 'border-amber-300/80 bg-amber-400/15 ring-1 ring-amber-300/40' : 'border-white/10 bg-white/[0.06]'
              }`}
            >
              <span className="text-[11px] font-extrabold uppercase tracking-wide text-white/85">{d.wdShort}</span>
              <span className={`tnum rounded-md px-1.5 py-0.5 text-[11px] font-black leading-none ${d.isToday ? 'bg-amber-400 text-slate-950' : 'bg-white/15 text-white'}`}>
                {d.dayNum}
              </span>
            </div>
          ))}
        </div>

        {/* Band 1: Recurring weekly Daily Discoveries (collapsed by default to keep calendar visual) */}
        {showDaily && (
          <div className="grid grid-cols-7 gap-1.5">
            {DAILY_DISCOVERIES.map((dd, i) => {
              if (!dd) {
                return (
                  <div
                    key={i}
                    aria-hidden="true"
                    className="rounded-xl border border-dashed border-white/10 bg-white/[0.02]"
                  />
                );
              }
              const copy = lang === 'fr' ? dd.fr : dd.en;
              return (
                <div
                  key={i}
                  className={`flex flex-col rounded-xl border px-2 py-1.5 ${dd.accent} ${days[i]?.isToday ? 'ring-1 ring-amber-300/60' : ''}`}
                >
                  <div className="flex items-center gap-1 text-[11px] font-extrabold leading-tight text-white">
                    <span aria-hidden="true">{dd.icon}</span>
                    <span className="truncate">{copy.title}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-white/80">
                    {copy.lines.join(' · ')}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* Band 2: Raids rotations starting this week */}
        {hasRaidsRow && (
          <div className="grid grid-cols-7 gap-1.5">
            {days.map((d) => {
              const dRaids = raidsByDay[d.index] ?? [];
              return (
                <div
                  key={d.index}
                  className={`flex min-h-[44px] flex-col gap-1 rounded-xl border p-1 ${
                    d.isToday ? 'border-amber-300/50 bg-white/[0.07]' : 'border-white/[0.08] bg-white/[0.03]'
                  }`}
                >
                  {dRaids.map((r) => renderRaidPill(r, true))}
                </div>
              );
            })}
          </div>
        )}

        {/* Band 3: Global events (single-day grid + multi-day spanning bars + ongoing global events) */}
        <div className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1.5">
            {days.map((d) => {
              const dEvents = dailyByDay[d.index] ?? [];
              return (
                <div
                  key={d.index}
                  className={`flex min-h-[96px] flex-col gap-1.5 rounded-xl border p-1.5 ${
                    d.isToday ? 'border-amber-300/75 bg-white/10 ring-1 ring-amber-300/35' : 'border-white/10 bg-white/[0.04]'
                  }`}
                >
                  {dEvents.map((e) => renderDailyCard(e, true))}
                </div>
              );
            })}
          </div>

          {multiDay.length > 0 && (
            <div className="grid grid-cols-7 gap-1.5">
              {multiDay.map((m) => {
                const st = weekKindStyle(m.ev, m.rich);
                const title = eventTitle(m.ev.name, idx?.speciesByDex, lang, { eventId: m.ev.eventID });
                return (
                  <button
                    key={m.ev.eventID}
                    type="button"
                    onClick={() => openEntry(m.ev, m.rich)}
                    style={{ gridColumn: `${m.startCol} / ${m.endCol + 1}`, background: st.bar }}
                    className={`flex items-center gap-2 rounded-xl border border-white/20 px-2.5 py-1.5 text-left shadow-sm transition hover:brightness-110 ${m.hunts > 0 ? 'ring-1 ring-emerald-400' : ''}`}
                  >
                    {m.startsBefore && <span className="text-xs opacity-70" aria-hidden="true">‹</span>}
                    {!m.startsBefore && (
                      <span className="tnum shrink-0 rounded bg-black/30 px-1.5 py-0.5 text-[11px] font-bold text-white/90">
                        {timeFmt.format(new Date(m.startMs))}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-extrabold text-white">{title}</span>
                        {m.hunts > 0 && <span className="shrink-0 rounded-full bg-go px-1.5 py-0.5 text-[11px] font-bold text-white">★{m.hunts}</span>}
                      </div>
                    </div>
                    {m.sprites.length > 0 && (
                      <div className="flex shrink-0 -space-x-1.5">
                        {m.sprites.slice(0, 3).map((src, i) => (
                          <img key={i} src={src} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 object-contain drop-shadow" />
                        ))}
                      </div>
                    )}
                    {m.endsAfter && <span className="text-xs opacity-70" aria-hidden="true">›</span>}
                  </button>
                );
              })}
            </div>
          )}

          {alsoGlobal.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
              {alsoGlobal.map(renderAlsoCard)}
            </div>
          )}
        </div>
      </div>

      {/* MOBILE: compact 7-day pill selector + selected day feed + global events (fits 360px cleanly with 0 overflow) */}
      <div className="md:hidden">
        <div className="grid grid-cols-7 gap-1" role="tablist" aria-label={t.weekly_title}>
          {days.map((d) => {
            const count = (raidsByDay[d.index]?.length ?? 0) + (dailyByDay[d.index]?.length ?? 0);
            const hasHunts = (dailyByDay[d.index] ?? []).some((x) => x.hunts > 0) || (raidsByDay[d.index] ?? []).some((x) => x.hunts > 0);
            const active = d.index === selectedDay.index;
            return (
              <button
                key={d.index}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileDay(d.index)}
                className={`relative flex flex-col items-center rounded-xl border py-1.5 transition ${
                  active
                    ? 'border-amber-300 bg-white text-slate-950 shadow-sm'
                    : d.isToday
                      ? 'border-amber-300/60 bg-white/15 text-white'
                      : 'border-white/10 bg-white/[0.05] text-white/85'
                }`}
              >
                {hasHunts && (
                  <span className="absolute right-0.5 top-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-go text-[7px] font-bold text-white" aria-hidden="true">★</span>
                )}
                <span className="text-[11px] font-bold uppercase opacity-75">{d.wdLetter}</span>
                <span className="tnum text-sm font-black leading-tight">{d.dayNum}</span>
                <span className="mt-0.5 flex h-1.5 items-center gap-0.5">
                  {count > 0 && <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-go' : 'bg-amber-300'}`} />}
                  {count > 1 && <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-sky' : 'bg-fuchsia-300'}`} />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-2.5 space-y-2 rounded-xl border border-white/10 bg-white/[0.06] p-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-white/90">
            <span>{selectedDay.wdShort} {selectedDay.dayNum} {selectedDay.monthShort}</span>
            {selectedDay.isToday && <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-black text-slate-950">{t.weekly_today}</span>}
          </div>
          {showDaily && selectedDiscovery && (
            <div className={`rounded-xl border px-2.5 py-2 ${selectedDiscovery.accent}`}>
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-white">
                <span aria-hidden="true">{selectedDiscovery.icon}</span>
                <span>{lang === 'fr' ? selectedDiscovery.fr.title : selectedDiscovery.en.title}</span>
                <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-white/65">{t.weekly_daily_short}</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-white/85">
                {(lang === 'fr' ? selectedDiscovery.fr.lines : selectedDiscovery.en.lines).join(' · ')}
              </p>
            </div>
          )}
          {selectedRaids.length === 0 && selectedDaily.length === 0 ? (
            <p className="text-xs text-white/65">{t.weekly_empty_day}</p>
          ) : (
            <div className="space-y-1.5">
              {selectedRaids.map((r) => renderRaidPill(r, false))}
              {selectedDaily.map((e) => renderDailyCard(e, false))}
            </div>
          )}
        </div>

        {(multiDay.length > 0 || alsoGlobal.length > 0) && (
          <div className="mt-2 space-y-1.5">
            {multiDay.map((m) => {
              const st = weekKindStyle(m.ev, m.rich);
              const title = eventTitle(m.ev.name, idx?.speciesByDex, lang, { eventId: m.ev.eventID });
              const sDay = days[m.startCol - 1]!;
              const eDay = days[m.endCol - 1]!;
              return (
                <button
                  key={m.ev.eventID}
                  type="button"
                  onClick={() => openEntry(m.ev, m.rich)}
                  style={{ background: st.bar }}
                  className={`flex w-full items-center gap-2 rounded-xl border border-white/20 px-2.5 py-2 text-left shadow-sm ${m.hunts > 0 ? 'ring-1 ring-emerald-400' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-extrabold text-white">{title}</span>
                      {m.hunts > 0 && <span className="shrink-0 rounded-full bg-go px-1.5 py-0.5 text-[11px] font-bold text-white">★{m.hunts}</span>}
                    </div>
                    <div className="tnum text-[11px] text-white/75">
                      {m.startsBefore ? '‹ ' : ''}{sDay.wdShort} {sDay.dayNum} → {eDay.wdShort} {eDay.dayNum}{m.endsAfter ? ' ›' : ''}
                    </div>
                  </div>
                  {m.sprites.length > 0 && (
                    <div className="flex shrink-0 -space-x-1.5">
                      {m.sprites.slice(0, 3).map((src, i) => (
                        <img key={i} src={src} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 object-contain drop-shadow" />
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
            {alsoGlobal.length > 0 && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  aria-expanded={globalOpen}
                  onClick={() => setGlobalOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-sky-300/20 bg-white/[0.04] px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-sky-200/90 transition hover:bg-white/[0.08]"
                >
                  <span>
                    {t.weekly_also_global} <span className="tnum opacity-75">({alsoGlobal.length})</span>
                  </span>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={`shrink-0 opacity-80 transition-transform ${globalOpen ? 'rotate-180' : ''}`}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
                {globalOpen && (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {alsoGlobal.map(renderAlsoCard)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Also happening: hideable Local & exclusive events */}
      {hasLocalSection && (
        <div className="mt-3 space-y-1.5 border-t border-white/10 pt-2.5">
          {visibleLocal.length > 0 ? (
            <>
              <button
                type="button"
                aria-expanded={localOpen}
                onClick={() => setLocalOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300/20 bg-white/[0.04] px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-amber-200/90 transition hover:bg-white/[0.08]"
              >
                <span>
                  📍 {t.weekly_also_local} <span className="tnum opacity-75">({visibleLocal.length})</span>
                </span>
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`shrink-0 opacity-80 transition-transform ${localOpen ? 'rotate-180' : ''}`}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {localOpen && (
                <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2 lg:grid-cols-4">
                  {visibleLocal.map(renderAlsoCard)}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/25 bg-amber-400/10 px-3 py-1.5 text-xs text-amber-100">
              <span>📍 {t.weekly_local_hidden(alsoLocal.length)}</span>
              <button
                type="button"
                onClick={onToggleHideLocal}
                className="font-bold text-white underline underline-offset-2 hover:text-amber-200"
              >
                {t.weekly_show_local}
              </button>
            </div>
          )}
        </div>
      )}

      <Sheet open={shareOpen} onClose={() => setShareOpen(false)} title={`📅 ${t.weekly_export_title}`}>
        {shareOpen && (
          <div className="space-y-2.5">
            <p className="text-xs text-ink-2">{t.weekly_title} · {rangeLabel}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button tone="primary" disabled={!!exporting} onClick={() => exportWeek('image')}>
                {exporting === 'image' ? t.events_export_working : `🖼️ ${t.events_export_image}`}
              </Button>
              <Button disabled={!!exporting} onClick={() => exportWeek('pdf')}>
                {exporting === 'pdf' ? t.events_export_working : `📄 ${t.events_export_pdf}`}
              </Button>
              {canCopyPicture() && (
                <Button tone="ghost" className="bg-paper-2" disabled={!!exporting} onClick={() => exportWeek('copy')}>
                  {exporting === 'copy' ? t.events_export_working : `📋 ${t.events_export_copy}`}
                </Button>
              )}
              {canSharePictures() && (
                <Button tone="ghost" className="bg-paper-2" disabled={!!exporting} onClick={() => exportWeek('share')}>
                  {exporting === 'share' ? t.events_export_working : `↗ ${t.events_export_share}`}
                </Button>
              )}
            </div>
          </div>
        )}
      </Sheet>
    </section>
  );
}
