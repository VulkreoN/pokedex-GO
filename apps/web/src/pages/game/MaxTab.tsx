/** Game tab: Max Battles. */

import { useMemo, useState } from 'react';
import { EventDetailModal } from '../../components/EventInfographic.js';
import { useDataset } from '../../lib/dataset.js';
import { Link } from 'react-router';
import { Sprite } from '../../components/Sprite.js';
import { Badge, Chip, Spinner } from '../../components/ui.js';
import { localized, useLang, useT } from '../../lib/i18n.js';
import { useMissingHunts } from '../../components/GameTools.js';
import { dedupeEventPlaceholders, eventStatus, eventTitle, formatRange, isMaxEvent, useEvents, type GameEvent } from '../../lib/live.js';
import { CountdownBadge, LiveError, Section, useNowMinute } from './shared.js';

/** Max Battles: current and upcoming Dynamax / Gigantamax events, with the Pokémon named in them. */
export function MaxBattles() {
  const t = useT();
  const { lang } = useLang();
  const nowMs = useNowMinute();
  const events = useEvents();
  const dataset = useDataset();
  const { hasMissing, isWantedKey } = useMissingHunts();
  const [onlyHunts, setOnlyHunts] = useState(false);
  const [openEvent, setOpenEvent] = useState<GameEvent | null>(null);
  const list = useMemo(() => dedupeEventPlaceholders(events.data ?? []).filter((e) => isMaxEvent(e) && eventStatus(e) !== 'past').sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')), [events.data]);
  if (events.isPending) return <Spinner />;
  if (events.isError) return <LiveError retry={() => void events.refetch()} />;
  const idx = dataset.data;
  /** Species named in an event title, matched on English names (Leek Duck writes English). */
  const named = (name: string) => {
    if (!idx) return [];
    const hay = ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
    return idx.ds.species.filter((s) => s.name.en.length >= 3 && hay.includes(` ${s.name.en.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `));
  };
  const isMaxSpeciesWanted = (dex: number, gmax: boolean) => {
    const v = gmax ? idx?.variantsByDex.get(dex)?.find((x) => x.kind === 'gmax') : undefined;
    return isWantedKey(gmax ? (v?.key ?? `${dex}.fGIGANTAMAX`) : String(dex), gmax ? 'gmax' : 'max');
  };
  const eventHasWanted = (e: GameEvent) => {
    const gmax = /gigantamax/i.test(e.name);
    return named(e.name).some((sp) => isMaxSpeciesWanted(sp.dex, gmax));
  };
  const anyWanted = hasMissing && list.some(eventHasWanted);
  const visible = onlyHunts ? list.filter(eventHasWanted) : list;
  const now = visible.filter((e) => eventStatus(e) === 'current');
  const upcoming = visible.filter((e) => eventStatus(e) === 'upcoming');
  const block = (title: string, items: GameEvent[]) => (
    <Section title={title} count={items.length}>
      {items.length === 0 && <p className="text-sm text-ink-3">{t.max_empty}</p>}
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {items.map((e) => {
          const species = named(e.name);
          const gmax = /gigantamax/i.test(e.name);
          return (
            <li key={e.eventID} className="card p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                <Badge tone={gmax ? 'shiny' : 'datamined'}>{gmax ? t.kinds.gmax : t.tag_dynamax}</Badge>
                <CountdownBadge e={e} now={nowMs} />
                <span>{formatRange(e.start, e.end, lang)}</span>
              </div>
              <div className="mt-1 font-semibold">{eventTitle(e.name, dataset.data?.speciesByDex, lang)}</div>
              {species.length > 0 && idx && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {species.map((sp) => {
                    const cover = idx.coverOf.get(sp.dex);
                    const v = gmax ? idx.variantsByDex.get(sp.dex)?.find((x) => x.kind === 'gmax') ?? cover : cover;
                    const wanted = isMaxSpeciesWanted(sp.dex, gmax);
                    return v ? (
                      <Link key={sp.dex} to={`/dex/${sp.dex}`} title={wanted ? t.game_wanted_badge : undefined} className={`flex flex-col items-center rounded-lg p-0.5 text-center ${wanted ? 'bg-go-soft/50 ring-2 ring-go/70' : ''}`}>
                        <span className="relative">
                          <Sprite idx={idx} variant={v} size={56} />
                          {wanted && <span className="absolute -left-1 top-0 rounded-full bg-go px-1 text-[8px] font-bold leading-3.5 text-white">★</span>}
                        </span>
                        <span className="w-[4.5rem] truncate text-[11px] font-semibold">{localized(sp.name, lang)}</span>
                      </Link>
                    ) : null;
                  })}
                </div>
              )}
              <button type="button" onClick={() => setOpenEvent(e)} className="mt-2 inline-block text-xs font-semibold text-sky hover:underline">
                {t.events_open_sheet} ›
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
  return (
    <>
      {anyWanted && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          <Chip active={onlyHunts} onClick={() => setOnlyHunts((v) => !v)} className="min-h-8 px-2.5 text-xs">{t.game_my_hunts}</Chip>
        </div>
      )}
      {block(t.max_now, now)}
      {block(t.max_upcoming, upcoming)}
      <EventDetailModal event={openEvent} now={nowMs} onClose={() => setOpenEvent(null)} />
    </>
  );
}
