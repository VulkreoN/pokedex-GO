/**
 * Tiered Trainer Medals (Bronze / Silver / Gold / Platinum) & Collection Progress Stats.
 */
import { useMemo, useState } from 'react';
import {
  MEDAL_MIN_LIST_ENTRIES,
  computeCollectionStats,
  computeMedals,
  maxAllMedals,
  type ListDetail,
  type Medal,
  type MedalId,
  type MedalTier,
  type SecretMedal,
} from '@mydexpogo/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { Badge, Button, Progress, Sheet } from './ui.js';
import { effectForMedal, playEffect } from './EasterEggs.js';
import { openBirthIsland, openCryQuiz } from '../lib/eggBus.js';
import { playSinnohTrack, startCynthiaEncounterMusic } from '../lib/cynthiaAudio.js';
import { openCynthiaBattle, openSinnohUnderground } from '../lib/sinnohQuest.js';
import { playUnovaTrack } from '../lib/unovaAudio.js';
import { openUnovaBattle, openUnovaFerrisWheel } from '../lib/unovaQuest.js';
import { useMe } from '../lib/auth.js';
import { singleTagLabel, useDataset, type DatasetIndex } from '../lib/dataset.js';
import { useLang, useT } from '../lib/i18n.js';
import { useLists, useMembership } from '../lib/lists.js';

const TIER_STYLES: Record<MedalTier, { bg: string; rim: string; text: string; dot: string }> = {
  0: { bg: 'linear-gradient(145deg, #cbd5e1, #94a3b8)', rim: '#94a3b8', text: 'text-ink-3', dot: 'bg-ink-3/40' },
  1: { bg: 'linear-gradient(145deg, #e09854, #9c5221)', rim: '#b45309', text: 'text-amber-700 dark:text-amber-400', dot: 'bg-amber-700' },
  2: { bg: 'linear-gradient(145deg, #f1f5f9, #94a3b8)', rim: '#64748b', text: 'text-slate-600 dark:text-slate-300', dot: 'bg-slate-400' },
  3: { bg: 'linear-gradient(145deg, #fde047, #ca8a04)', rim: '#eab308', text: 'text-yellow-700 dark:text-yellow-400', dot: 'bg-yellow-500' },
  4: { bg: 'linear-gradient(145deg, #e0f2fe 0%, #c4b5fd 52%, #38bdf8 100%)', rim: '#6366f1', text: 'text-indigo-700 dark:text-sky-300', dot: 'bg-indigo-400' },
  // Legend: the secret tier above Platinum, everything of a nearly impossible collection.
  5: { bg: 'conic-gradient(from 200deg, #f43f5e, #f59e0b, #facc15, #22c55e, #38bdf8, #a855f7, #f43f5e)', rim: '#a855f7', text: 'text-fuchsia-700 dark:text-fuchsia-300', dot: 'bg-fuchsia-500' },
};

export const MEDAL_GLYPHS: Record<MedalId, string> = {
  national_dex: '📖',
  shiny_dex: '✨',
  variants_dex: '🎭',
  lucky_dex: '🍀',
  shadow_dex: '😈',
  purified_dex: '🪽',
  mega_dex: '🧬',
  max_dex: '⚡',
  gmax_dex: '☁️',
  costume_dex: '🎩',
  unown: '🔤',
  vivillon: '🦋',
  regional_dex: '🌍',
  legendary: '👑',
  shiny_legendary: '🌟',
  shiny_costume: '🎀',
  size_dex: '📏',
  hundo_dex: '💯',
  gen_1: 'I',
  gen_2: 'II',
  gen_3: 'III',
  gen_4: 'IV',
  gen_5: 'V',
  gen_6: 'VI',
  gen_7: 'VII',
  gen_8: 'VIII',
  gen_9: 'IX',
  polyglot: '🗣️',
  corrector: '✏️',
  whistleblower: '📣',
  network: '🤝',
  loyal: '📅',
  first_on_it: '⏱️',
  soulmate: '💞',
  retro: '📜',
  pioneer: '🚩',
  night_owl: '🦉',
  alphabet: '🔠',
  dizzy: '🌀',
  stamped: '📮',
  florist: '💐',
  groomer: '✂️',
  missingno: '▒',
  arceus: '☀️',
  mew_truck: '🚚',
  magikarp: '🐟',
  pokemon_day: '🎂',
  prof_oak: '🧪',
  gengar: '👻',
  team_rocket: '🚀',
  magikarp_team: '🎣',
  pokeball: '⚾',
  kecleon: '🦎',
  rotom: '🔔',
  mirror: '🪞',
  slowpoke: '🥱',
  christmas: '🎄',
  halloween: '🎃',
  anniversary: '🎂',
  shedinja_team: '🪲',
  ditto: '🟣',
  inkay: '🙃',
  jigglypuff: '🎤',
  eevee_names: '🌈',
  electrode: '💥',
  bidoof: '👑',
  giratina: '🌌',
  snorlax: '🪈',
  gholdengo: '🪙',
  jirachi: '🌠',
  mimikyu: '👁️',
  cry_quiz: '🎧',
  deoxys: '🔺',
  caterpie: '🐛',
  johto: '🔔',
  sinnoh: '🏔️',
  unova: '⚡',
};

export interface SecretMedalsData {
  medals: SecretMedal[];
  /** Anonymous tiers of secret medals this friend unlocked that the viewer hasn't discovered yet. */
  hiddenTiers?: MedalTier[];
  total: number;
}

const isSecret = (m: Medal): m is SecretMedal => m.category === 'secret';

/** The count under a medal in the grids: next step, or a star when nothing is left (shinies left for a collection). */
function medalCount(m: Medal): string {
  if (isSecret(m) && m.collection) return m.tier === 4 ? `✨ ${m.collection.shinyDone} / ${m.collection.shinyTotal}` : '★';
  if (isSecret(m) && m.unique) return '★';
  return `${m.value}${m.next !== null ? ` / ${m.next}` : ' ★'}`;
}

/** Pokémon GO gym-style hexagonal/shield medal emblem colored by tier (Locked / Bronze / Silver / Gold / Platinum). */
function MedalEmblem({ medal, size = 48 }: { medal: Medal; size?: number }) {
  const s = TIER_STYLES[medal.tier];
  const glyph = MEDAL_GLYPHS[medal.id];
  const isRoman = medal.category === 'region';
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full shadow-sm ${medal.tier === 0 ? 'opacity-45 grayscale' : ''}`}
      style={{
        width: size,
        height: size,
        background: s.bg,
        boxShadow: medal.tier === 5 ? `0 0 0 2px ${s.rim}, 0 0 16px rgba(168,85,247,0.55)` : medal.tier === 4 ? `0 0 0 2px ${s.rim}, 0 0 12px rgba(99,102,241,0.35)` : `0 0 0 2px ${s.rim}`,
      }}
    >
      <span
        className={`flex items-center justify-center rounded-full bg-black/15 font-black text-white drop-shadow-sm ${isRoman ? 'text-xs tracking-tight' : 'text-lg'}`}
        style={{ width: size - 10, height: size - 10 }}
      >
        {glyph}
      </span>
      {medal.tier > 0 && (
        <span
          className="absolute -bottom-1 flex gap-0.5 rounded-full bg-card px-1 py-0.5 shadow"
          style={{ border: `1px solid ${s.rim}` }}
        >
          {(medal.tier === 5 ? [1, 2, 3, 4, 5] : [1, 2, 3, 4]).map((lv) => (
            <span
              key={lv}
              className={`h-1.5 w-1.5 rounded-full ${lv <= medal.tier ? s.dot : 'bg-line'}`}
            />
          ))}
        </span>
      )}
    </span>
  );
}

/** Masked mystery medal orb for secret medals a friend unlocked that the viewer hasn't found yet. */
function HiddenMedalEmblem({ tier, size = 48 }: { tier: MedalTier; size?: number }) {
  const s = TIER_STYLES[tier];
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center rounded-full shadow-sm"
      style={{
        width: size,
        height: size,
        background: s.bg,
        boxShadow: tier === 5 ? `0 0 0 2px ${s.rim}, 0 0 16px rgba(168,85,247,0.45)` : tier === 4 ? `0 0 0 2px ${s.rim}, 0 0 12px rgba(99,102,241,0.3)` : `0 0 0 2px ${s.rim}`,
      }}
    >
      <span
        className="flex items-center justify-center rounded-full bg-black/35 font-black text-white/95 drop-shadow-sm text-lg"
        style={{ width: size - 10, height: size - 10 }}
      >
        ?
      </span>
      {tier > 0 && (
        <span
          className="absolute -bottom-1 flex gap-0.5 rounded-full bg-card px-1 py-0.5 shadow"
          style={{ border: `1px solid ${s.rim}` }}
        >
          {(tier === 5 ? [1, 2, 3, 4, 5] : [1, 2, 3, 4]).map((lv) => (
            <span
              key={lv}
              className={`h-1.5 w-1.5 rounded-full ${lv <= tier ? s.dot : 'bg-line'}`}
            />
          ))}
        </span>
      )}
    </span>
  );
}

export type MedalsSummaryData = ReturnType<typeof computeMedals>;

/** Reusable medals card + interactive modal sheet (used on MePage and Friend profile pages). */
export function MedalsCard({
  data,
  title,
  secret,
  readOnly = false,
}: {
  data: MedalsSummaryData;
  title?: string;
  secret?: SecretMedalsData | null;
  /** True on friend profiles: disables personal action buttons (replay animation, open Cry Quiz) and shows masked-secret copy. */
  readOnly?: boolean;
}) {
  const t = useT();
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState<MedalId | null>(null);
  const [focusedHidden, setFocusedHidden] = useState<{ index: number; tier: MedalTier } | null>(null);

  const heading = title ?? t.medals_title;
  const secretMedals = secret?.medals ?? [];
  const hiddenTiers = secret?.hiddenTiers ?? [];
  const secretFoundCount = secretMedals.length + hiddenTiers.length;
  const allMedals: Medal[] = [...data.pokedex, ...data.challenges, ...data.regions, ...secretMedals];
  const summary = { ...data.summary };
  for (const m of secretMedals) summary[m.tier]++;
  for (const tier of hiddenTiers) summary[tier]++;
  // Preview top 4 medals: highest tier first, then highest progress toward next tier.
  const preview = [...allMedals]
    .sort((a, b) => b.tier - a.tier || b.progress - a.progress || b.value - a.value)
    .slice(0, 4);
  const selected = (focused ? allMedals.find((m) => m.id === focused) : null) ?? preview[0] ?? data.pokedex[0]!;

  const selectMedal = (id: MedalId) => {
    setFocusedHidden(null);
    setFocused(id);
  };

  const medalDesc = (m: Medal) =>
    m.category === 'region'
      ? `${t.medal_names[m.id] ?? m.id} · ${m.value} / ${m.thresholds[3]}`
      : t.medal_descs[m.id] ?? '';

  return (
    <>
      <section className="card p-4" aria-label={heading}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-base font-bold">{heading}</h2>
          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
            {([5, 4, 3, 2, 1] as MedalTier[]).map((tier) =>
              summary[tier] > 0 ? (
                <span key={tier} className="tnum inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-ink-2">
                  <span className={`h-2 w-2 rounded-full ${TIER_STYLES[tier].dot}`} aria-hidden="true" />
                  {summary[tier]}
                </span>
              ) : null,
            )}
          </div>
        </div>

        <ul className="mt-3 grid grid-cols-4 gap-2">
          {preview.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => { selectMedal(m.id); setOpen(true); }}
                className="flex w-full flex-col items-center rounded-xl py-1.5 text-center transition hover:bg-paper-2 active:scale-[0.98]"
              >
                <MedalEmblem medal={m} size={46} />
                <span className="mt-2 w-full truncate text-[11px] font-semibold leading-tight">{t.medal_names[m.id] ?? m.id}</span>
                <span className={`tnum text-[11px] font-bold ${TIER_STYLES[m.tier].text}`}>{t.medals_tiers[m.tier]}</span>
              </button>
            </li>
          ))}
        </ul>

        <Button tone="quiet" className="mt-3 min-h-10 w-full text-sm" onClick={() => setOpen(true)}>
          {t.medals_all}
        </Button>
      </section>

      <Sheet open={open} onClose={() => { setOpen(false); setFocusedHidden(null); }} title={heading}>
        {open && (
          <div className="space-y-4">
            {/* Selected medal detail card — stays pinned while scrolling through the medal grids */}
            <div className="sticky top-0 z-10 bg-card pb-2">
              <div className="rounded-card border border-line bg-paper-2/50 p-3 shadow-sm">
              {focusedHidden ? (
                <div className="flex items-center gap-3">
                  <HiddenMedalEmblem tier={focusedHidden.tier} size={56} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold">???</span>
                      <Badge tone={focusedHidden.tier >= 4 ? 'datamined' : focusedHidden.tier === 3 ? 'shiny' : focusedHidden.tier > 0 ? 'grass' : 'muted'}>
                        {t.medals_tiers[focusedHidden.tier]}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-2">{t.medals_secret_friend_locked}</p>
                  </div>
                </div>
              ) : (
              <>
              <div className="flex items-center gap-3">
                <MedalEmblem medal={selected} size={56} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold">{t.medal_names[selected.id] ?? selected.id}</span>
                    <Badge tone={selected.tier >= 4 ? 'datamined' : selected.tier === 3 ? 'shiny' : selected.tier > 0 ? 'grass' : 'muted'}>
                      {t.medals_tiers[selected.tier]}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-2">{medalDesc(selected)}</p>
                </div>
              </div>
              {isSecret(selected) && (selected.unique || selected.collection) ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-2">
                  <div className="space-y-1">
                    {selected.collection && (
                      <p className="tnum">{t.medals_collection(selected.collection.done, selected.collection.total, selected.collection.shinyDone, selected.collection.shinyTotal)}</p>
                    )}
                    {selected.collection && selected.tier === 4 && <p>{t.medals_collection_legend}</p>}
                    <p className="text-ink-3">
                      {selected.unique ? `${t.medals_unique} · ` : ''}
                      {selected.unlockedAt ? t.medals_unlocked_on(new Date(selected.unlockedAt).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })) : ''}
                    </p>
                  </div>
                  {!readOnly && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {selected.tier > 0 && selected.id === 'cry_quiz' && (
                      <Button
                        tone="primary"
                        className="min-h-8 shrink-0 px-3 text-xs"
                        onClick={() => {
                          setOpen(false);
                          window.setTimeout(() => openCryQuiz(), 120);
                        }}
                      >
                        🎧 {t.cry_quiz_open_btn}
                      </Button>
                    )}
                    {selected.tier > 0 && selected.id === 'deoxys' && (
                      <Button
                        tone="primary"
                        className="min-h-8 shrink-0 px-3 text-xs"
                        onClick={() => {
                          setOpen(false);
                          window.setTimeout(() => openBirthIsland(), 120);
                        }}
                      >
                        🔺 {t.deoxys_puzzle_open_btn}
                      </Button>
                    )}
                    {selected.tier > 0 && selected.id === 'sinnoh' && (
                      <>
                        <Button
                          tone="primary"
                          className="min-h-8 shrink-0 px-3 text-xs"
                          onClick={() => {
                            playSinnohTrack('underground', { keepIfSame: true });
                            setOpen(false);
                            window.setTimeout(() => openSinnohUnderground('free'), 120);
                          }}
                        >
                          ⛏️ {lang === 'fr' ? 'Souterrains' : 'Underground'}
                        </Button>
                        <Button
                          tone="quiet"
                          className="min-h-8 shrink-0 px-3 text-xs"
                          onClick={() => {
                            startCynthiaEncounterMusic();
                            setOpen(false);
                            window.setTimeout(() => openCynthiaBattle('rematch'), 120);
                          }}
                        >
                          🎹 Cynthia
                        </Button>
                      </>
                    )}
                    {selected.tier > 0 && selected.id === 'unova' && (
                      <>
                        <Button
                          tone="primary"
                          className="min-h-8 shrink-0 px-3 text-xs"
                          onClick={() => {
                            playUnovaTrack('league-besieged', { keepIfSame: true });
                            setOpen(false);
                            window.setTimeout(() => openUnovaBattle('replay'), 120);
                          }}
                        >
                          ⚔️ {lang === 'fr' ? 'Combat 3v3' : '3v3 Battle'}
                        </Button>
                        <Button
                          tone="quiet"
                          className="min-h-8 shrink-0 px-3 text-xs"
                          onClick={() => {
                            playUnovaTrack('ferris-wheel', { keepIfSame: true });
                            setOpen(false);
                            window.setTimeout(() => openUnovaFerrisWheel('replay'), 120);
                          }}
                        >
                          🎡 {lang === 'fr' ? 'Grande Roue' : 'Ferris Wheel'}
                        </Button>
                      </>
                    )}
                    {selected.tier > 0 && effectForMedal(selected.id) && (
                      <Button
                        tone="quiet"
                        className="min-h-8 shrink-0 px-3 text-xs"
                        onClick={() => {
                          const fx = effectForMedal(selected.id);
                          if (!fx) return;
                          setOpen(false);
                          window.setTimeout(() => playEffect(fx), 120);
                        }}
                      >
                        ▶ {t.medals_replay}
                      </Button>
                    )}
                  </div>
                  )}
                </div>
              ) : (
              <>
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                  <span className="tnum text-ink-2">
                    {selected.next === null ? t.medals_maxed : selected.tier === 4 ? t.medals_next_secret(selected.value) : t.medals_next(selected.value, selected.next)}
                  </span>
                  <span className="tnum font-bold text-ink">{selected.value}</span>
                </div>
                <Progress
                  done={selected.next === null ? 1 : Math.round(selected.progress * 100)}
                  total={selected.next === null ? 1 : 100}
                  label={selected.next === null ? t.medals_maxed : selected.tier === 4 ? t.medals_next_secret(selected.value) : t.medals_next(selected.value, selected.next)}
                />
              </div>
              <div className={`mt-2.5 grid gap-1 text-center text-[11px] font-semibold ${selected.thresholds.length === 5 ? 'grid-cols-5' : 'grid-cols-4'}`}>
                {selected.thresholds.map((th, i) => {
                  const lv = (i + 1) as MedalTier;
                  const reached = selected.value >= th;
                  // The Legend tier stays a secret until reached.
                  const secret = lv === 5 && !reached;
                  return (
                    <div key={lv} className={`tnum rounded-lg py-1 ${reached ? (lv === 5 ? 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300' : 'bg-go-soft text-go-ink') : 'bg-card text-ink-3'}`}>
                      <div>{secret ? '???' : t.medals_tiers[lv]}</div>
                      <div className="font-bold">{secret ? '???' : th}</div>
                    </div>
                  );
                })}
              </div>
              </>
              )}
              </>
              )}
              </div>
            </div>

            <MedalGrid title={t.medals_pokedex} medals={data.pokedex} selectedId={focusedHidden ? null : selected.id} onSelect={selectMedal} />
            <MedalGrid title={t.medals_challenges} medals={data.challenges} selectedId={focusedHidden ? null : selected.id} onSelect={selectMedal} />
            <MedalGrid title={t.medals_regions} medals={data.regions} selectedId={focusedHidden ? null : selected.id} onSelect={selectMedal} />
            {secret && (
              <MedalGrid
                title={`${t.medals_secret} · ${t.medals_secret_found(secretFoundCount, secret.total)}`}
                hint={
                  readOnly && hiddenTiers.length > 0
                    ? t.medals_secret_friend_hint
                    : secretFoundCount < secret.total
                      ? t.medals_secret_hint
                      : undefined
                }
                medals={secretMedals}
                hiddenTiers={hiddenTiers}
                selectedId={focusedHidden ? null : selected.id}
                selectedHiddenIndex={focusedHidden?.index ?? null}
                onSelect={selectMedal}
                onSelectHidden={(index, tier) => setFocusedHidden({ index, tier })}
              />
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

/** Compact summary card on MePage + full modal sheet showing all 26 Pokédex, challenge & regional medals. */
export function TrainerMedalsCard() {
  const me = useMe();
  const dataset = useDataset();
  const membership = useMembership(!!me.data);
  const lists = useLists();

  const data = useMemo(() => {
    if (!dataset.data) return null;
    const completedLists = (lists.data ?? []).filter((l) => l.entryCount >= MEDAL_MIN_LIST_ENTRIES && l.doneCount === l.entryCount).length;
    const data = computeMedals(dataset.data.ds, {
      entries: membership.data ?? [],
      completedLists,
    });
    return me.data?.medalsMaxed ? maxAllMedals(data) : data;
  }, [dataset.data, membership.data, lists.data, me.data?.medalsMaxed]);
  // Counted by the server (translations, friends, visits...) and kept once won.
  const secret = useQuery({
    queryKey: ['me', 'medals', membership.dataUpdatedAt],
    queryFn: () => api<SecretMedalsData>('/auth/me/medals'),
    enabled: !!me.data,
    staleTime: 60_000,
  });

  if (!me.data || !data) return null;
  return <MedalsCard data={data} secret={secret.data ?? null} />;
}

function MedalGrid({
  title,
  hint,
  medals,
  hiddenTiers = [],
  selectedId,
  selectedHiddenIndex = null,
  onSelect,
  onSelectHidden,
}: {
  title: string;
  hint?: string;
  medals: Medal[];
  hiddenTiers?: MedalTier[];
  selectedId: MedalId | null;
  selectedHiddenIndex?: number | null;
  onSelect: (id: MedalId) => void;
  onSelectHidden?: (index: number, tier: MedalTier) => void;
}) {
  const t = useT();
  return (
    <section>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-3">{title}</h3>
      {hint && <p className="-mt-1 mb-2 text-xs text-ink-3">{hint}</p>}
      <ul className="grid grid-cols-3 gap-2">
        {medals.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              aria-pressed={m.id === selectedId}
              onClick={() => onSelect(m.id)}
              className={`flex w-full flex-col items-center rounded-xl border p-2 text-center transition active:scale-[0.98] ${
                m.id === selectedId ? 'border-go bg-go-soft/40' : 'border-line bg-card hover:bg-paper-2'
              }`}
            >
              <MedalEmblem medal={m} size={44} />
              <span className="mt-2 w-full truncate text-[11px] font-bold leading-tight">{t.medal_names[m.id] ?? m.id}</span>
              <span className="tnum text-[11px] font-semibold text-ink-3">
                {medalCount(m)}
              </span>
            </button>
          </li>
        ))}
        {hiddenTiers.map((tier, i) => (
          <li key={`hidden-${i}`}>
            <button
              type="button"
              aria-pressed={selectedHiddenIndex === i}
              aria-label={`??? · ${t.medals_tiers[tier]}`}
              onClick={() => onSelectHidden?.(i, tier)}
              className={`flex w-full flex-col items-center rounded-xl border p-2 text-center transition active:scale-[0.98] ${
                selectedHiddenIndex === i ? 'border-go bg-go-soft/40' : 'border-line bg-card hover:bg-paper-2'
              }`}
            >
              <HiddenMedalEmblem tier={tier} size={44} />
              <span className="mt-2 w-full truncate text-[11px] font-bold leading-tight text-ink-2">???</span>
              <span className="tnum text-[11px] font-semibold text-ink-3">★</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Collection statistics sheet opened from a collection's TopBar: overall %, shiny progress, Gen 1–9, categories, tags. */
export function CollectionStatsSheet({ open, onClose, idx, list }: { open: boolean; onClose: () => void; idx: DatasetIndex; list: ListDetail }) {
  const t = useT();
  const stats = useMemo(() => (open ? computeCollectionStats(idx.ds, list.entries) : null), [open, idx.ds, list.entries]);

  return (
    <Sheet open={open} onClose={onClose} title={t.stats_title}>
      {stats && (
        <div className="space-y-5">
          <div className="rounded-card bg-paper-2/60 p-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="tnum text-3xl font-black text-go-ink">{stats.pct} %</span>
              <span className="tnum text-sm font-semibold text-ink-2">{t.progress(stats.done, stats.total)}</span>
            </div>
            <div className="mt-2">
              <Progress done={stats.done} total={stats.total} />
            </div>
            {stats.shinyTotal > 0 && (
              <div className="mt-3 border-t border-line pt-2.5">
                <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                  <span>✨ {t.stats_shiny_progress}</span>
                  <span className="tnum text-ink-2">{stats.shinyDone} / {stats.shinyTotal} ({Math.round((stats.shinyDone / stats.shinyTotal) * 100)} %)</span>
                </div>
                <Progress done={stats.shinyDone} total={stats.shinyTotal} label={`${t.stats_shiny_progress} : ${stats.shinyDone} / ${stats.shinyTotal}`} />
              </div>
            )}
          </div>

          {stats.byGen.length > 0 && (
            <StatBars
              title={t.stats_by_gen}
              rows={stats.byGen.map((g) => ({
                key: String(g.gen),
                label: `${t.medal_names[`gen_${g.gen}`] ?? `Gen ${g.gen}`}`,
                sub: `Gen ${g.gen}`,
                done: g.done,
                total: g.total,
              }))}
            />
          )}

          {stats.byKind.length > 1 && (
            <StatBars
              title={t.stats_by_kind}
              rows={stats.byKind.map((k) => ({
                key: k.kind,
                label: t.kinds[k.kind] ?? k.kind,
                done: k.done,
                total: k.total,
              }))}
            />
          )}

          {stats.byTag.length > 0 && (
            <StatBars
              title={t.stats_by_tag}
              rows={stats.byTag.map((tg) => ({
                key: tg.tag,
                label: tg.tag === 'background' ? t.tag_background : singleTagLabel(idx, tg.tag, t),
                done: tg.done,
                total: tg.total,
              }))}
            />
          )}
        </div>
      )}
    </Sheet>
  );
}

function StatBars({ title, rows }: { title: string; rows: { key: string; label: string; sub?: string; done: number; total: number }[] }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-3">{title}</h3>
      <ul className="space-y-2">
        {rows.map((r) => {
          const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
          return (
            <li key={r.key}>
              <div className="mb-1 flex items-baseline gap-2 text-xs">
                <span className="font-semibold text-ink">{r.label}</span>
                {r.sub && <span className="text-ink-3">{r.sub}</span>}
                <span className="tnum ml-auto font-semibold text-ink-2">{r.done} / {r.total} ({pct} %)</span>
              </div>
              <Progress done={r.done} total={r.total} label={`${r.label} : ${r.done} / ${r.total}`} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
