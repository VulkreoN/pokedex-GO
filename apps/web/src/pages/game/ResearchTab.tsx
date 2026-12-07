/** Game tab: field research tasks and their rewards. */

import { useState } from 'react';
import { normalize, useDataset } from '../../lib/dataset.js';
import { useSearchParams } from 'react-router';
import { Sparkle } from '../../components/Sprite.js';
import { Chip, Empty, Spinner } from '../../components/ui.js';
import { localized, useLang, useT } from '../../lib/i18n.js';
import { EventLegend, useEventMarks, useMissingHunts } from '../../components/GameTools.js';
import { eventLabelFr, researchTaskFr } from '@mydexpogo/shared';
import { eventTitle, liveName, formatUntil, useResearch, type ResearchCategory, type ResearchReward } from '../../lib/live.js';
import { LiveError, Mon, Section } from './shared.js';

export function Research() {
  const t = useT();
  const { lang } = useLang();
  const [params] = useSearchParams();
  const q = useResearch();
  const dataset = useDataset();
  const { hasMissing, isWanted, matchOf } = useMissingHunts();
  const [items, setItems] = useState(true);
  const [encountersOnly, setEncountersOnly] = useState(false);
  const [shinyOnly, setShinyOnly] = useState(false);
  const [onlyHunts, setOnlyHunts] = useState(() => params.get('onlyHunts') === '1');
  const [query, setQuery] = useState('');
  const eventOf = useEventMarks('research');
  if (q.isPending) return <Spinner />;
  if (q.isError) return <LiveError retry={() => void q.refetch()} />;
  const idx = dataset.data;
  const speciesName = (dex: number | undefined, fallback: string) => (dex && idx ? localized(idx.speciesByDex.get(dex)?.name, lang) || fallback : fallback);
  /** French names for items, candy and Mega Energy; Leek Duck writes English. */
  const rewardName = (r: ResearchReward) => {
    const candy = /^(.*) Candy( XL)?$/.exec(r.name);
    if (r.kind === 'resource' && candy) return t.candy_of(speciesName(r.dex, candy[1]!), !!candy[2]);
    const energy = /^(.*) Mega Energy$/.exec(r.name);
    if (r.kind === 'resource' && energy) return t.mega_energy_of(speciesName(r.dex, energy[1]!));
    return t.items[r.name] ?? (lang === 'fr' ? r.nameFr : undefined) ?? r.name;
  };
  const normQ = normalize(query);
  const anyWanted = hasMissing && q.data.some((c) => c.tasks.some((task) => task.rewards.some((r) => r.kind === 'encounter' && isWanted(r.image, r.name, 'research', r.canBeShiny))));
  const filterCategory = (c: ResearchCategory): ResearchCategory => ({
    ...c,
    tasks: c.tasks.filter((task) => {
      const encs = task.rewards.filter((r) => r.kind === 'encounter');
      if (encountersOnly && !encs.length) return false;
      if (shinyOnly && !encs.some((r) => r.canBeShiny)) return false;
      if (onlyHunts && !encs.some((r) => isWanted(r.image, r.name, 'research', r.canBeShiny))) return false;
      if (!normQ) return true;
      const taskLabel = lang === 'fr' ? (task.textFr ?? researchTaskFr(task.text, idx?.speciesByDex, 'fr')) : task.text;
      const hay = normalize([task.text, task.textFr ?? '', taskLabel, ...task.rewards.map((r) => `${r.name} ${r.kind === 'encounter' ? liveName(r.name, r.image, idx, lang) : rewardName(r)}`)].join(' '));
      return hay.includes(normQ);
    }),
  });
  const block = (c: ResearchCategory) => (
    <Section key={c.title} title={c.event ? eventTitle(c.title.replace(/ Tasks$/, ''), idx?.speciesByDex, lang) : (t.research_types[c.title] ?? eventLabelFr(c.title.replace(/ Tasks$/, ''), lang, idx?.speciesByDex))} count={c.tasks.length}>
      {c.end && <p className="-mt-1 mb-2 text-xs text-ink-3">{formatUntil(c.end, lang)}</p>}
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {c.tasks.map((task, ti) => (
          <li key={`${task.text}-${ti}`} className="card p-3">
            <div className="text-sm font-semibold">{lang === 'fr' ? (task.textFr ?? researchTaskFr(task.text, idx?.speciesByDex, 'fr')) : task.text}</div>
            <div className="mt-2 flex flex-wrap items-start gap-2">
              {task.rewards.map((r, i) =>
                r.kind === 'encounter' ? (
                  <Mon
                    key={`${r.name}-${i}`}
                    p={r}
                    size={48}
                    event={eventOf(r.image, r.name)}
                    wanted={matchOf(r.image, r.name, 'research', r.canBeShiny)}
                    sub={r.combatPower?.max ? `${t.game_hundo} ${r.combatPower.max}` : undefined}
                  />
                ) : items && !encountersOnly ? (
                  <span key={`${r.name}-${i}`} className="flex flex-col items-center text-center">
                    <span className="relative">
                      <img src={r.image} alt="" width={40} height={40} loading="lazy" className="h-10 w-10 object-contain" />
                      {r.quantity && <span className="tnum absolute -bottom-1 -right-2 rounded-md bg-paper-2 px-1 text-[11px] font-bold leading-tight">×{r.quantity.toLocaleString(lang)}</span>}
                    </span>
                    <span className="mt-1 line-clamp-2 w-[4.5rem] text-[11px] leading-tight text-ink-2">{rewardName(r)}</span>
                  </span>
                ) : null,
              )}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
  const filtered = q.data.map(filterCategory).filter((c) => c.tasks.length > 0);
  const events = filtered.filter((c) => c.event);
  const regular = filtered.filter((c) => !c.event);
  const hasItems = q.data.some((c) => c.tasks.some((task) => task.rewards.some((r) => r.kind !== 'encounter')));
  return (
    <>
      <div className="relative mb-2">
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.research_search}
          aria-label={t.research_search}
          className="min-h-10 w-full rounded-xl border border-field bg-card px-3 pr-9 text-[16px] placeholder:text-ink-3 focus:border-sky"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label={t.search_clear} className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-paper-2">✕</button>
        )}
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {anyWanted && <Chip active={onlyHunts} onClick={() => setOnlyHunts((v) => !v)} className="min-h-8 px-2.5 text-xs">{t.game_my_hunts}</Chip>}
        <Chip active={encountersOnly} onClick={() => setEncountersOnly((v) => !v)} className="min-h-8 px-2.5 text-xs">{t.research_encounters_only}</Chip>
        <Chip active={shinyOnly} onClick={() => setShinyOnly((v) => !v)} className="min-h-8 px-2.5 text-xs">
          <Sparkle className={shinyOnly ? 'text-shiny' : ''} /> {t.game_shiny_possible}
        </Chip>
        {hasItems && !encountersOnly && (
          <Chip active={items} onClick={() => setItems((v) => !v)} className="min-h-8 px-2.5 text-xs">{t.research_items}</Chip>
        )}
      </div>
      <EventLegend marks={filtered.flatMap((c) => c.tasks.flatMap((task) => task.rewards.map((r) => (r.kind === 'encounter' ? eventOf(r.image, r.name) : undefined))))} />
      {filtered.length === 0 && <Empty>{t.nothing_here}</Empty>}
      {events.length > 0 && (
        <>
          <h2 className="mb-3 text-lg font-extrabold">{t.research_event}</h2>
          {events.map(block)}
          {regular.length > 0 && <h2 className="mb-3 text-lg font-extrabold">{t.research_regular}</h2>}
        </>
      )}
      {regular.map(block)}
    </>
  );
}
