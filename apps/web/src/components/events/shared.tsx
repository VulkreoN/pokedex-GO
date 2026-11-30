/** What the event feed, the weekly schedule and the event sheet share: live events, themes, dates, preferences. */

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { EventBonusItem, EventDetailMon, EventTemplateKind, HuntSource, RichGameEvent } from '@mydexpogo/shared';
import { api } from '../../lib/api.js';
import { useEvents, withRichEvents, type GameEvent } from '../../lib/live.js';
import { TEMPLATE_THEMES } from '../EventInfographic.js';

export function useRichEvents() {
  return useQuery({
    queryKey: ['live', 'rich-events'],
    queryFn: () => api<{ events: RichGameEvent[] }>('/game/events').then((r) => r.events),
    staleTime: 15 * 60_000,
    retry: 1,
  });
}

/** The feed's events (and the archive), with what the server read on their pages: renamed pages, Raid Day bosses. */
export function useEventsWithPages() {
  const events = useEvents();
  const rich = useRichEvents();
  const data = useMemo(() => (events.data ? withRichEvents(events.data, rich.data ?? []) : undefined), [events.data, rich.data]);
  return { ...events, data };
}

export interface TemplateTheme {
  heroBg: string;
  accentBg: string;
  accentText: string;
  pillClass: string;
  borderClass: string;
  icon: string;
}

export function DateTiles({ start, end, lang, ongoingLabel }: { start: string | null; end: string | null; lang: string; ongoingLabel?: string }) {
  if (!start) return null;
  const s = new Date(start);
  if (Number.isNaN(s.getTime())) return null;
  const rawE = end ? new Date(end) : null;
  const e = rawE && !Number.isNaN(rawE.getTime()) ? rawE : null;
  if (!e && ongoingLabel) {
    return (
      <div className="flex shrink-0 flex-col items-center overflow-hidden rounded-lg bg-white text-slate-900 shadow-sm">
        <span className="px-2 py-1 text-xs font-black">📍</span>
        <span className="w-full bg-amber-400 px-2 py-0.5 text-center text-[11px] font-extrabold uppercase tracking-wide text-slate-900">
          {ongoingLabel}
        </span>
      </div>
    );
  }
  const monthFmt = new Intl.DateTimeFormat(lang, { month: 'short' });
  const timeFmt = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const sameDay = !e || s.toDateString() === e.toDateString();

  const tile = (d: Date, sub?: string) => (
    <div className="flex min-w-[3.1rem] flex-col items-center overflow-hidden rounded-lg bg-white text-slate-900 shadow-sm">
      <span className="tnum px-1.5 pt-0.5 text-base font-black leading-tight">{d.getDate()}</span>
      <span className="w-full bg-amber-400 px-1 py-0.5 text-center text-[11px] font-extrabold uppercase tracking-wide text-slate-900">
        {monthFmt.format(d).replace(/\.$/, '')}
      </span>
      {sub && <span className="tnum bg-slate-900/90 px-1 py-0.5 text-[11px] font-bold text-white w-full text-center">{sub}</span>}
    </div>
  );

  if (sameDay) {
    return (
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        {tile(s)}
        <span className="tnum text-[11px] font-bold text-white/90">
          {timeFmt.format(s)}{e ? ` – ${timeFmt.format(e)}` : ''}
        </span>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 items-start gap-1">
      {tile(s, timeFmt.format(s))}
      {e && tile(e, timeFmt.format(e))}
    </div>
  );
}

export function raidSourceOf(label: string, monName: string): HuntSource {
  if (/shadow/i.test(label) || /^shadow /i.test(monName)) return 'shadowRaid';
  if (/mega|primal/i.test(label) || /\bmega\b|primal/i.test(monName)) return 'megaRaid';
  return 'raid';
}

export function maxSourceOf(ev: RichGameEvent, monName: string): HuntSource {
  return /gigantamax/i.test(`${ev.name} ${monName}`) ? 'gmax' : 'max';
}

export const DAY_MS = 86_400_000;

/** Local Monday 00:00 of the week containing `ms` + `weekOffset` weeks. */
export function startOfWeekMonday(ms: number, weekOffset: number): Date {
  const d = new Date(ms);
  const diffToMon = (d.getDay() + 6) % 7;
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - diffToMon + weekOffset * 7, 0, 0, 0, 0);
  return mon;
}

export function weekKindStyle(ev: GameEvent, rich?: RichGameEvent): { icon: string; badge: string; pill: string; bar: string } {
  const t = `${ev.eventType} ${ev.name}`.toLowerCase();
  if (rich?.template === 'max' || /max-mondays|max-battles|dynamax|gigantamax/.test(t)) {
    return { icon: '⚡', badge: 'bg-fuchsia-500/30 text-fuchsia-100', pill: 'border-fuchsia-400/40 bg-fuchsia-950/60', bar: TEMPLATE_THEMES.max.heroBg };
  }
  if (rich?.template === 'spotlight' || /spotlight/.test(t)) {
    return { icon: '✨', badge: 'bg-amber-400/30 text-amber-100', pill: 'border-amber-400/45 bg-amber-950/55', bar: TEMPLATE_THEMES.spotlight.heroBg };
  }
  if (rich?.template === 'community_day' || /community-day/.test(t)) {
    return { icon: '🌿', badge: 'bg-emerald-400/30 text-emerald-100', pill: 'border-emerald-400/45 bg-emerald-950/55', bar: TEMPLATE_THEMES.community_day.heroBg };
  }
  if (rich?.template === 'raid_day' || /raid-day|raid-hour/.test(t)) {
    return { icon: '⚔️', badge: 'bg-rose-400/30 text-rose-100', pill: 'border-rose-400/45 bg-rose-950/55', bar: TEMPLATE_THEMES.raid_day.heroBg };
  }
  if (/go-battle-league/.test(t)) {
    return { icon: '🏆', badge: 'bg-indigo-400/30 text-indigo-100', pill: 'border-indigo-400/45 bg-indigo-950/60', bar: 'linear-gradient(135deg, #312e81, #4338ca)' };
  }
  return { icon: '🗓️', badge: 'bg-sky/30 text-sky-100', pill: 'border-sky/40 bg-slate-900/60', bar: TEMPLATE_THEMES.event.heroBg };
}

export function previewSpriteOf(ev: GameEvent, rich?: RichGameEvent): string | null {
  if (rich?.featured[0]?.image) return rich.featured[0].image;
  if (ev.extraData?.spotlight?.image) return ev.extraData.spotlight.image;
  if (ev.extraData?.raidbattles?.bosses?.[0]?.image) return ev.extraData.raidbattles.bosses[0].image;
  if (ev.extraData?.communityday?.spawns?.[0]?.image) return ev.extraData.communityday.spawns[0].image;
  if (rich?.spawnGroups[0]?.mons[0]?.image) return rich.spawnGroups[0].mons[0].image;
  if (rich?.raidGroups[0]?.mons[0]?.image) return rich.raidGroups[0].mons[0].image;
  return null;
}

/** Synthesizes an immediate in-app infographic view from a basic calendar event while richer details load. */
export function fallbackRichEvent(ev: GameEvent): RichGameEvent {
  const t = `${ev.eventType} ${ev.name}`.toLowerCase();
  const template: EventTemplateKind =
    ev.eventType === 'max-mondays' || ev.eventType === 'max-battles' || /dynamax|gigantamax/.test(t)
      ? 'max'
      : ev.eventType === 'community-day'
        ? 'community_day'
        : ev.eventType === 'pokemon-spotlight-hour'
          ? 'spotlight'
          : ev.eventType === 'raid-day' || ev.eventType === 'raid-hour' || ev.eventType === 'raid-battles'
            ? 'raid_day'
            : 'event';

  const featured: EventDetailMon[] = [];
  const bonuses: EventBonusItem[] = [];
  const spawnGroups: RichGameEvent['spawnGroups'] = [];
  const raidGroups: RichGameEvent['raidGroups'] = [];

  if (ev.extraData?.spotlight) {
    const sp = ev.extraData.spotlight;
    if (sp.bonus) bonuses.push({ text: sp.bonus });
    const list = sp.list?.length ? sp.list : [{ name: sp.name, image: sp.image, canBeShiny: sp.canBeShiny }];
    for (const m of list) featured.push({ name: m.name, image: m.image, canBeShiny: !!m.canBeShiny });
  }
  if (ev.extraData?.communityday) {
    const cd = ev.extraData.communityday;
    for (const b of cd.bonuses ?? []) bonuses.push({ text: b.text, ...(b.image ? { image: b.image } : {}) });
    if (cd.spawns?.length) {
      spawnGroups.push({
        label: 'Spawns',
        mons: cd.spawns.map((m) => ({ name: m.name, image: m.image, canBeShiny: m.canBeShiny !== false })),
      });
    }
  }
  if (ev.extraData?.raidbattles?.bosses?.length) {
    const label = /mega/i.test(ev.name)
      ? 'Mega Raids'
      : /shadow/i.test(ev.name)
        ? 'Shadow Raids'
        : /5-star/i.test(ev.name)
          ? 'Five-Star Raids'
          : /3-star/i.test(ev.name)
            ? 'Three-Star Raids'
            : /1-star/i.test(ev.name)
              ? 'One-Star Raids'
              : 'Raids';
    raidGroups.push({
      label,
      mons: ev.extraData.raidbattles.bosses.map((b) => ({ name: b.name, image: b.image, canBeShiny: !!b.canBeShiny })),
    });
  }

  return {
    eventID: ev.eventID,
    name: ev.name,
    eventType: ev.eventType,
    heading: ev.heading,
    link: ev.link,
    image: ev.image,
    start: ev.start,
    end: ev.end,
    summary: null,
    template,
    featured,
    highlights: [],
    bonuses,
    spawnGroups,
    raidGroups,
    eggGroups: [],
    research: [],
    researchNote: null,
    rocket: [],
    newShinies: [],
    moves: [],
  };
}

export const HIDE_LOCAL_KEY = 'events-hide-local';

export const SHOW_DAILY_KEY = 'weekly-show-daily';

export function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
  } catch { /* private mode / sandbox */ }
  return fallback;
}

export function writeBoolPref(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch { /* ignore */ }
}
