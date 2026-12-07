/** Game tab: what pops during events. */

import { useState } from 'react';
import { EventDetailModal } from '../../components/EventInfographic.js';
import { useDataset } from '../../lib/dataset.js';
import { useSearchParams } from 'react-router';
import { Sparkle } from '../../components/Sprite.js';
import { Chip, Spinner } from '../../components/ui.js';
import { useLang, useT } from '../../lib/i18n.js';
import { useEventSpawns, useMissingHunts, type EventSpawns } from '../../components/GameTools.js';
import { dexFromImage, eventStatus, eventTitle, type LivePokemon } from '../../lib/live.js';
import { CountdownBadge, LiveError, Mon, Section } from './shared.js';

/**
 * What pops in the wild during the events (Leek Duck's event pages): all of it now in one grid, each Pokémon once
 * with its event; or event by event, with the ones starting soon.
 */
export function EventSpawnsTab({ now: nowMs }: { now: number }) {
  const t = useT();
  const { lang } = useLang();
  const [params] = useSearchParams();
  const dataset = useDataset();
  const q = useEventSpawns();
  const { hasMissing, isWanted, matchOf } = useMissingHunts();
  const [view, setView] = useState<'all' | 'events'>('all');
  const [onlyHunts, setOnlyHunts] = useState(() => params.get('onlyHunts') === '1');
  const [shinyOnly, setShinyOnly] = useState(false);
  const [openEvent, setOpenEvent] = useState<EventSpawns | null>(null);
  if (q.isPending) return <Spinner />;
  if (q.isError) return <LiveError retry={() => void q.refetch()} />;
  const title = (e: EventSpawns) => eventTitle(e.name, dataset.data?.speciesByDex, lang, { eventId: e.eventID });
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const wild = q.data.filter((e) => e.featured.length || e.spawns.length);
  const now = wild.filter((e) => eventStatus(e, nowMs) === 'current');
  const soon = wild.filter((e) => eventStatus(e, nowMs) === 'upcoming');
  // Everything that pops now, each Pokémon once: featured first, then by Pokédex number.
  const all = new Map<string, { m: LivePokemon; event: string; featured: boolean }>();
  for (const e of now) {
    for (const m of e.featured) if (!all.has(m.image)) all.set(m.image, { m, event: title(e), featured: true });
    for (const m of e.spawns) if (!all.has(m.image)) all.set(m.image, { m, event: title(e), featured: false });
  }
  const allGrid = [...all.values()].sort((a, b) => Number(b.featured) - Number(a.featured) || (dexFromImage(a.m.image) ?? 9999) - (dexFromImage(b.m.image) ?? 9999));
  const anyWanted = hasMissing && wild.some((e) => [...e.featured, ...e.spawns].some((m) => isWanted(m.image, m.name, 'wild', m.canBeShiny)));
  const grid = allGrid.filter(({ m }) => (!onlyHunts || isWanted(m.image, m.name, 'wild', m.canBeShiny)) && (!shinyOnly || !!m.canBeShiny));
  const matchMon = (m: LivePokemon) => (!onlyHunts || isWanted(m.image, m.name, 'wild', m.canBeShiny)) && (!shinyOnly || !!m.canBeShiny);
  const filterEvents = (list: EventSpawns[]) =>
    list
      .map((e) => ({ e, feat: e.featured.filter(matchMon), spw: e.spawns.filter(matchMon) }))
      .filter((x) => x.feat.length > 0 || x.spw.length > 0);
  const nowFiltered = filterEvents(now);
  const soonFiltered = filterEvents(soon);
  const card = ({ e, feat, spw }: { e: EventSpawns; feat: LivePokemon[]; spw: LivePokemon[] }) => (
    <li key={e.eventID} className="card overflow-hidden">
      <button type="button" onClick={() => setOpenEvent(e)} className="flex w-full items-center gap-3 p-3 text-left transition hover:bg-paper-2/40">
        {e.image && <img src={e.image} alt="" width={64} height={36} loading="lazy" className="h-9 w-16 shrink-0 rounded-md object-cover" />}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5 font-bold leading-tight">
            <span>{title(e)}</span>
            <CountdownBadge e={e} now={nowMs} />
          </span>
          <span className="block text-xs text-ink-3">{e.start && `${date(e.start)} → `}{date(e.end)}</span>
        </span>
        <span className="shrink-0 text-sm text-ink-3" aria-hidden="true">›</span>
      </button>
      {feat.length > 0 && (
        <div className="border-t border-line px-3 py-2">
          <p className="mb-1 text-xs font-semibold text-ink-3">{t.spawns_featured}</p>
          <div className="flex flex-wrap gap-2">{feat.map((m, i) => <Mon key={`${m.image}-${i}`} p={m} wanted={matchOf(m.image, m.name, 'wild', m.canBeShiny)} />)}</div>
        </div>
      )}
      {spw.length > 0 && (
        <div className="border-t border-line px-3 py-2">
          <p className="mb-1 text-xs font-semibold text-ink-3">{t.spawns_wild}</p>
          <div className="flex flex-wrap gap-2">{spw.map((m, i) => <Mon key={`${m.image}-${i}`} p={m} wanted={matchOf(m.image, m.name, 'wild', m.canBeShiny)} />)}</div>
        </div>
      )}
    </li>
  );
  return (
    <>
      <p className="mb-3 text-sm text-ink-2">{t.spawns_help}</p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <Chip active={view === 'all'} onClick={() => setView('all')}>{t.spawns_view_all}</Chip>
        <Chip active={view === 'events'} onClick={() => setView('events')}>{t.spawns_view_events}</Chip>
        {anyWanted && <Chip active={onlyHunts} onClick={() => setOnlyHunts((v) => !v)}>{t.game_my_hunts}</Chip>}
        <Chip active={shinyOnly} onClick={() => setShinyOnly((v) => !v)}>
          <Sparkle className={shinyOnly ? 'text-shiny' : ''} /> {t.game_shiny_possible}
        </Chip>
      </div>
      {view === 'all' ? (
        <Section title={t.spawns_now} count={grid.length}>
          {grid.length === 0 && <p className="text-sm text-ink-3">{t.nothing_here}</p>}
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
            {grid.map(({ m, event, featured }) => (
              <li key={m.image} className="flex flex-col items-center">
                <Mon p={m} wanted={matchOf(m.image, m.name, 'wild', m.canBeShiny)} />
                <span className={`mt-0.5 line-clamp-1 w-[4.5rem] text-center text-[11px] leading-tight ${featured ? 'font-semibold text-sky' : 'text-ink-3'}`}>{featured ? `★ ${event}` : event}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : (
        <>
          <Section title={t.spawns_now} count={nowFiltered.length}>
            {nowFiltered.length === 0 && <p className="text-sm text-ink-3">{t.nothing_here}</p>}
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">{nowFiltered.map(card)}</ul>
          </Section>
          {soonFiltered.length > 0 && (
            <Section title={t.spawns_soon} count={soonFiltered.length}>
              <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">{soonFiltered.map(card)}</ul>
            </Section>
          )}
        </>
      )}
      <EventDetailModal event={openEvent} now={nowMs} onClose={() => setOpenEvent(null)} />
    </>
  );
}
