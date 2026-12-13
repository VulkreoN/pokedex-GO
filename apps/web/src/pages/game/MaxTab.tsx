/** Game tab: Max Battles. */

import { useMemo, useState } from 'react';
import { bonusFr, type EventDetailMon, type RichGameEvent } from '@mydexpogo/shared';
import { EventDetailModal } from '../../components/EventInfographic.js';
import { useEventsWithPages } from '../../components/events/shared.js';
import { fallbackBonusIcon, resolveBonusIcon } from '../../lib/bonusIcons.js';
import { useDataset } from '../../lib/dataset.js';
import { Link } from 'react-router';
import { Sparkle, Sprite } from '../../components/Sprite.js';
import { Badge, Chip, Spinner } from '../../components/ui.js';
import { localized, useLang, useT } from '../../lib/i18n.js';
import { useMissingHunts } from '../../components/GameTools.js';
import { dedupeEventPlaceholders, dexFromImage, eventStatus, eventTitle, formatRange, isMaxEvent, liveName, splitLiveLabel, useRichEvents, type GameEvent } from '../../lib/live.js';
import { CountdownBadge, LiveError, Section } from './shared.js';

/** Max Battles: current and upcoming Dynamax / Gigantamax events, enriched with parsed page Pokémon & bonuses. */
export function MaxBattles({ now: nowMs }: { now: number }) {
  const t = useT();
  const { lang } = useLang();
  const events = useEventsWithPages();
  const richQuery = useRichEvents();
  const dataset = useDataset();
  const { hasMissing, isWanted, isWantedKey } = useMissingHunts();
  const [onlyHunts, setOnlyHunts] = useState(false);
  const [openEvent, setOpenEvent] = useState<GameEvent | null>(null);

  const richById = useMemo(() => new Map((richQuery.data ?? []).map((r) => [r.eventID, r])), [richQuery.data]);
  const richByLink = useMemo(() => new Map((richQuery.data ?? []).filter((r) => r.link).map((r) => [r.link, r])), [richQuery.data]);

  const list = useMemo(() => {
    const map = new Map<string, GameEvent>();
    for (const e of events.data ?? []) {
      if (isMaxEvent(e)) map.set(e.eventID, e);
    }
    const links = new Set([...map.values()].map((e) => e.link).filter(Boolean));
    for (const r of richQuery.data ?? []) {
      if (r.template !== 'max' && !isMaxEvent(r)) continue;
      if (!map.has(r.eventID) && !(r.link && links.has(r.link))) {
        map.set(r.eventID, {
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
    return dedupeEventPlaceholders([...map.values()])
      .filter((e) => eventStatus(e, nowMs) !== 'past')
      .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
  }, [events.data, richQuery.data, nowMs]);

  if (events.isPending && richQuery.isPending) return <Spinner />;
  if (events.isError && !list.length) return <LiveError retry={() => void events.refetch()} />;

  const idx = dataset.data;
  const richOf = (e: GameEvent): RichGameEvent | undefined => richById.get(e.eventID) ?? (e.link ? richByLink.get(e.link) : undefined);

  /** Deduplicated featured / boss Pokémon parsed from the event's page. */
  const richMonsOf = (rich?: RichGameEvent): EventDetailMon[] => {
    if (!rich) return [];
    const out: EventDetailMon[] = [];
    for (const m of [...rich.featured, ...rich.raidGroups.flatMap((g) => g.mons)]) {
      if (!out.some((x) => x.image === m.image)) out.push(m);
    }
    return out;
  };

  /** Fallback: species named in an event title when the page has no parsed Pokémon yet. */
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
    const rich = richOf(e);
    const gmax = /gigantamax/i.test(`${e.name} ${rich?.name ?? ''}`);
    const mons = richMonsOf(rich);
    if (mons.length > 0) {
      return mons.some((m) => isWanted(m.image, m.name, /gigantamax/i.test(`${e.name} ${m.name}`) ? 'gmax' : gmax ? 'gmax' : 'max', m.canBeShiny));
    }
    return named(e.name).some((sp) => isMaxSpeciesWanted(sp.dex, gmax));
  };

  const anyWanted = hasMissing && list.some(eventHasWanted);
  const visible = onlyHunts ? list.filter(eventHasWanted) : list;
  const current = visible.filter((e) => eventStatus(e, nowMs) === 'current');
  const upcoming = visible.filter((e) => eventStatus(e, nowMs) === 'upcoming');

  const block = (title: string, items: GameEvent[]) => (
    <Section title={title} count={items.length}>
      {items.length === 0 && <p className="text-sm text-ink-3">{t.max_empty}</p>}
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {items.map((e) => {
          const rich = richOf(e);
          const gmax = /gigantamax/i.test(`${e.name} ${rich?.name ?? ''}`);
          const mons = richMonsOf(rich);
          const species = mons.length === 0 ? named(e.name) : [];
          const allBonuses = (rich?.bonuses ?? []).filter((b) => !b.paid);
          const bonuses = allBonuses.slice(0, 2);
          return (
            <li key={e.eventID} className="card p-3">
              <button
                type="button"
                onClick={() => setOpenEvent(e)}
                className="flex w-full items-start gap-2 text-left transition hover:opacity-85"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
                    <Badge tone={gmax ? 'shiny' : 'datamined'}>{gmax ? t.kinds.gmax : t.tag_dynamax}</Badge>
                    <CountdownBadge e={e} now={nowMs} />
                    <span className="tnum text-ink-3">{formatRange(e.start, e.end, lang)}</span>
                  </div>
                  <div className="mt-1 font-semibold text-ink">{eventTitle(e.name, idx?.speciesByDex, lang, { eventId: e.eventID })}</div>
                </div>
                <span className="mt-0.5 shrink-0 text-base text-ink-3" aria-hidden="true">›</span>
              </button>
              {mons.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {mons.map((m) => {
                    const src = /gigantamax/i.test(`${e.name} ${m.name}`) || gmax ? 'gmax' : 'max';
                    const wanted = isWanted(m.image, m.name, src, m.canBeShiny);
                    const dex = dexFromImage(m.image);
                    const { main, form } = splitLiveLabel(liveName(m.name, m.image, idx, lang));
                    const tile = (
                      <>
                        <span className="relative">
                          <img src={m.image} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 object-contain" />
                          {m.canBeShiny && <Sparkle className="absolute -right-1 top-0 text-shiny" />}
                          {wanted && <span className="absolute -left-1 top-0 rounded-full bg-go px-1 text-[8px] font-bold leading-3.5 text-white">★</span>}
                        </span>
                        <span className="w-[4.8rem] truncate text-[11px] font-semibold">{main}</span>
                        {form && <span className="w-[4.8rem] truncate text-[10px] font-medium text-sky">{form}</span>}
                      </>
                    );
                    const cls = `flex flex-col items-center rounded-lg p-0.5 text-center ${wanted ? 'bg-go-soft/50 ring-2 ring-go/70' : ''}`;
                    return dex ? (
                      <Link key={m.image} to={`/dex/${dex}`} title={wanted ? t.game_wanted_badge : undefined} className={cls}>
                        {tile}
                      </Link>
                    ) : (
                      <span key={m.image} title={wanted ? t.game_wanted_badge : undefined} className={cls}>
                        {tile}
                      </span>
                    );
                  })}
                </div>
              ) : (
                species.length > 0 &&
                idx && (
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
                )
              )}
              {bonuses.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {bonuses.map((b, i) => {
                    const iconSrc = resolveBonusIcon(b.image, b.text);
                    const fallbackSrc = fallbackBonusIcon(b.text);
                    return (
                      <span key={i} className="inline-flex max-w-full items-center gap-1 rounded-full bg-paper-2/80 px-2 py-0.5 text-[11px] font-medium text-ink-2">
                        {iconSrc && (
                          <img
                            src={iconSrc}
                            alt=""
                            width={14}
                            height={14}
                            loading="lazy"
                            className="h-3.5 w-3.5 shrink-0 object-contain"
                            onError={(ev) => {
                              const img = ev.currentTarget;
                              if (fallbackSrc && img.getAttribute('src') !== fallbackSrc) {
                                img.src = fallbackSrc;
                              } else {
                                img.style.display = 'none';
                              }
                            }}
                          />
                        )}
                        <span className="truncate">{bonusFr(b.text, idx?.speciesByDex, lang, { eventId: e.eventID })}</span>
                      </span>
                    );
                  })}
                  {allBonuses.length > bonuses.length && (
                    <span className="tnum rounded-full bg-paper-2 px-1.5 py-0.5 text-[11px] font-bold text-ink-3">
                      +{allBonuses.length - bonuses.length}
                    </span>
                  )}
                </div>
              )}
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
      {block(t.max_now, current)}
      {block(t.max_upcoming, upcoming)}
      <EventDetailModal event={openEvent} now={nowMs} onClose={() => setOpenEvent(null)} />
    </>
  );
}
