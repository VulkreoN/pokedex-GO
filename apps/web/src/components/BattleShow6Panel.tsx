import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  PLAY_POKEMON_BANNED_DEX,
  computeRosterMatrix,
  SHOW6_LINES,
  adaptShow6Mix,
  drawShow6Index,
  show6LineIndex,
  show6SideB,
  simulateTeam,
  speciesClauseDuplicates,
  type BuffMode,
  type Fighter,
  type PvpData,
  type PvpPokemon,
} from '@mydexpogo/shared';
import type { DatasetIndex } from '../lib/dataset.js';
import { useMe } from '../lib/auth.js';
import { localized, useLang, useT } from '../lib/i18n.js';
import { usePvpTeams } from '../lib/myPvp.js';
import { LEAGUE_CP, formOf, moveName, usePvpMeta, type League } from '../lib/pvpoke.js';
import { picture } from '../pages/PvpPage.js';
import { BattleArena, type LiveCompletedBattle } from './BattleArena.js';
import { BattleTimeline } from './BattleTimeline.js';
import { TeamResultSummary, useResolvedRoster, type SlotSpec } from './BattleTeamArenaPanel.js';
import { readSlots, writeSlots } from '../lib/pvpSlotsUrl.js';
import { useShow6Plan } from '../lib/useShow6Plan.js';
import { runBotBattle } from '../lib/useBotBattle.js';
import { PickSheet, type PickedPokemon } from './PvpPickSheet.js';
import { PvpokeCsvSheet, SaveTeamSheet, SavedTeamBar, SlotEditorSheet, snapshotTeamSlots } from './PvpSlotEditorSheet.js';
import { ShadowIcon } from './PvpTypeIcon.js';
import { Sprite } from './Sprite.js';
import { useToast } from './toast.js';
import { Chip, CopyButton, HoldButton, Spinner } from './ui.js';

interface GameRecord {
  game: number;
  pickA: [number, number, number];
  pickB: [number, number, number];
  winner: 0 | 1 | null;
  rating: [number, number];
}

/**
 * Play! Pokémon Regional format — Show 6, Pick 3 (BO3 / BO5):
 * - Two 6-Pokémon team sheets with Species Clause validation & export.
 * - Live 6×6 1v1 Battle Rating matrix across 0-0 / 1-1 / 2-2 shields.
 * - Pick-3 equilibrium from real 3v3 battles: every trio with each lead (60 lines) against every opposing line.
 * - Full BO3 (first to 2) or BO5 (first to 3) series with locked 6-rosters, game-by-game trio swaps,
 *   adaptive AI counter-picking, and animated 3v3 arena (Full-Auto OR Interactive Play!).
 */
export function BattleShow6Panel({
  league,
  pvp,
  byKey,
  idx,
  buffMode,
  cup = 'all',
}: {
  league: League;
  pvp: PvpData;
  byKey: Map<string, PvpPokemon>;
  idx: DatasetIndex;
  buffMode: BuffMode;
  /** The cup the simulator is set to: random rosters and the meta come from it, not from the open league. */
  cup?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const [rosterA, setRosterA] = useState<(SlotSpec | null)[]>(() => readSlots(params, 's6a', 6));
  const [rosterB, setRosterB] = useState<(SlotSpec | null)[]>(() => readSlots(params, 's6b', 6));
  const [format, setFormat] = useState<'bo3' | 'bo5'>('bo3');
  const [matrixShields, setMatrixShields] = useState<0 | 1 | 2>(1);
  const [picking, setPicking] = useState<{ side: 0 | 1; slot: number } | null>(null);
  const [editing, setEditing] = useState<{ side: 0 | 1; slot: number } | null>(null);
  const [csvSide, setCsvSide] = useState<0 | 1 | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const toast = useToast();

  // Series state
  const [pickA, setPickA] = useState<number[]>([]);
  const [pickB, setPickB] = useState<[number, number, number] | null>(null);
  const [history, setHistory] = useState<GameRecord[]>([]);
  const [activeGameResult, setActiveGameResult] = useState<ReturnType<typeof simulateTeam> | null>(null);
  const [liveOutcome, setLiveOutcome] = useState<LiveCompletedBattle | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);

  useEffect(() => {
    setLiveOutcome(null);
    setFrameIdx(0);
  }, [activeGameResult]);

  const metaQ = usePvpMeta(league, { cup });
  const savedTeams = usePvpTeams();
  const popLeague: League = league;
  const saved6 = (savedTeams.data ?? []).filter((x) => x.league === popLeague && x.members.length >= 4);

  const seriesLocked = history.length > 0 || activeGameResult !== null;
  const winsToTake = format === 'bo5' ? 3 : 2;
  const scoreA = history.filter((g) => g.winner === 0).length;
  const scoreB = history.filter((g) => g.winner === 1).length;
  const seriesWinner: 0 | 1 | null = scoreA >= winsToTake ? 0 : scoreB >= winsToTake ? 1 : null;

  // Keep Show-6 rosters shareable in URL.
  useEffect(() => {
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev);
        writeSlots(n, 's6a', rosterA);
        writeSlots(n, 's6b', rosterB);
        return n;
      },
      { replace: true },
    );
  }, [rosterA, rosterB, setParams]);

  const resA = useResolvedRoster(rosterA, league, pvp, byKey, idx, lang, t.tag_shadow, 2, 'all', 'Mega', true);
  const resB = useResolvedRoster(rosterB, league, pvp, byKey, idx, lang, t.tag_shadow, 2, 'all', 'Mega', true);
  const fullA = useMemo(() => resA.resolved.filter((x): x is NonNullable<typeof x> => !!x), [resA.resolved]);
  const fullB = useMemo(() => resB.resolved.filter((x): x is NonNullable<typeof x> => !!x), [resB.resolved]);
  const ready = fullA.length === 6 && fullB.length === 6;

  const dupA = useMemo(
    () => speciesClauseDuplicates(rosterA.flatMap((s) => (s ? (byKey.get(s.key)?.dex ?? []) : []))),
    [rosterA, byKey],
  );
  const dupB = useMemo(
    () => speciesClauseDuplicates(rosterB.flatMap((s) => (s ? (byKey.get(s.key)?.dex ?? []) : []))),
    [rosterB, byKey],
  );
  const cap = LEAGUE_CP[league];
  const legalityIssues = (resolvedList: typeof fullA) => {
    const banned = resolvedList.filter((m) => PLAY_POKEMON_BANNED_DEX.has(m.form.dex) || /_(mega(_[xy])?|primal)$/i.test(m.speciesId));
    const overCp = cap < 10000 ? resolvedList.filter((m) => (m.fighter.cp ?? 0) > cap) : [];
    return { banned, overCp };
  };
  const issuesA = useMemo(() => legalityIssues(fullA), [fullA, cap]);
  const issuesB = useMemo(() => legalityIssues(fullB), [fullB, cap]);

  // Live 6×6 matrix & Pick-3 recommendations
  const matrix = useMemo(() => {
    if (!fullA.length || !fullB.length) return [];
    return computeRosterMatrix(
      fullA.map((x) => x.fighter),
      fullB.map((x) => x.fighter),
      matrixShields,
    );
  }, [fullA, fullB, matrixShields]);

  // One source of advice: the pick equilibrium of the 3 600 battles (each side's 20 trios × 3 leads against the
  // other's). Your suggested lines, the opponent's and the AI's pick all come from it, so they never contradict.
  const fightersA = useMemo(() => (ready ? fullA.map((x) => x.fighter) : null), [ready, fullA]);
  const fightersB = useMemo(() => (ready ? fullB.map((x) => x.fighter) : null), [ready, fullB]);
  const stdFightersA = useMemo(() => (ready ? fullA.map((x) => x.standard ?? x.fighter) : null), [ready, fullA]);
  const stdFightersB = useMemo(() => (ready ? fullB.map((x) => x.standard ?? x.fighter) : null), [ready, fullB]);
  const s6 = useShow6Plan(fightersA, fightersB, buffMode, league);
  const plan = s6.plan;
  // How often each of a side's six is brought at the equilibrium: what the other side expects in its unseen slots.
  const presence = useMemo(() => {
    if (!plan) return null;
    const of = (probs: number[]) => {
      const out = [0, 0, 0, 0, 0, 0];
      SHOW6_LINES.forEach((l, k) => l.forEach((i) => (out[i]! += probs[k]!)));
      return out;
    };
    return { a: of(plan.rowProbs), b: of(plan.colProbs) };
  }, [plan]);
  // What each side has picked so far in the series, per line: what an adaptive opponent reads.
  const seen = useMemo(() => {
    const a = new Array<number>(SHOW6_LINES.length).fill(0);
    const b = new Array<number>(SHOW6_LINES.length).fill(0);
    for (const g of history) {
      const ia = show6LineIndex(g.pickA);
      const ib = show6LineIndex(g.pickB);
      if (ia >= 0) a[ia]!++;
      if (ib >= 0) b[ib]!++;
    }
    return { a, b };
  }, [history]);
  // Your picks against what the AI has shown: the equilibrium leaning toward what beats its habits, within a margin
  // that keeps you safe from a counter. Empty before the first game (the equilibrium is the advice then).
  const counterMix = useMemo(() => {
    if (!plan || !history.length) return [];
    const x = adaptShow6Mix(plan.payoff, plan.rowProbs, plan.colProbs, plan.value, seen.b);
    return x
      .map((p, k) => ({ line: SHOW6_LINES[k]!, probPct: Math.round(p * 1000) / 10 }))
      .filter((r) => r.probPct >= 1.5)
      .sort((u, v) => v.probPct - u.probPct)
      .slice(0, 3);
  }, [plan, history.length, seen.b]);
  const oppWinCons = useMemo(() => {
    if (!ready) return [];
    return fullB
      .map((mb, j) => {
        const beats = matrix.filter((row) => row[j]! < 500).length;
        const avgLoss = Math.round(matrix.reduce((s, row) => s + (1000 - row[j]!), 0) / matrix.length);
        return { j, mb, beats, avgLoss };
      })
      .sort((a, b) => b.beats - a.beats || b.avgLoss - a.avgLoss)
      .slice(0, 3);
  }, [ready, fullB, matrix]);

  const fillRandom6 = (side: 0 | 1) => {
    const entries = metaQ.data?.entries ?? [];
    if (entries.length < 6) return;
    // Slight shuffle inside top 28 so teams look like realistic Regional Show-6 rosters with zero duplicate species.
    const pool = [...entries.slice(0, 32)].sort(() => Math.random() - 0.5);
    const chosen: SlotSpec[] = [];
    const seenDex = new Set<number>();
    for (const e of pool) {
      // Play! Pokémon bans Megas, even when the simulator is set to a Mega Edition cup.
      if (seenDex.has(e.dex) || /_(mega(_[xy])?|primal)$/i.test(e.speciesId)) continue;
      const f = formOf(pvp, e);
      if (!f) continue;
      seenDex.add(e.dex);
      chosen.push({ key: f.key, shadow: e.shadow, moves: e.moveset });
      if (chosen.length === 6) break;
    }
    if (chosen.length === 6) {
      (side === 0 ? setRosterA : setRosterB)(chosen);
      resetSeries();
    }
  };

  const resetSeries = () => {
    setHistory([]);
    setPickA([]);
    setPickB(null);
    setActiveGameResult(null);
    setFrameIdx(0);
  };

  const togglePickA = (slotIdx: number) => {
    if (activeGameResult || seriesWinner !== null) return;
    setPickA((prev) => {
      if (prev.includes(slotIdx)) return prev.filter((x) => x !== slotIdx);
      if (prev.length >= 3) return prev;
      return [...prev, slotIdx];
    });
  };

  const [launching, setLaunching] = useState(false);
  const launchGame = async () => {
    if (!ready || pickA.length !== 3 || seriesWinner !== null || launching) return;
    // The AI plays the equilibrium, leaning toward what punishes the habits you have shown in this series, but never
    // so far that a counter-pick would cost it much: unreadable against a varied player, ruthless against a habit.
    if (!plan) return;
    const mixB = adaptShow6Mix(show6SideB(plan.payoff), plan.colProbs, plan.rowProbs, 1 - plan.value, seen.a);
    const chosenAi = [...SHOW6_LINES[drawShow6Index(mixB)]!] as [number, number, number];

    const orderA = pickA as [number, number, number];
    const teamAFighters = orderA.map((i) => fullA[i]!.fighter);
    const teamBFighters = chosenAi.map((i) => fullB[i]!.fighter);
    // Both sides played by the strong bot (Rust MCTS in WebAssembly, in a worker): the game the picks were made for.
    setLaunching(true);
    // Hidden information: each side knows the other's six and sheet movesets, never their exact IVs or which three they brought.
    const hidden =
      stdFightersA && stdFightersB && presence
        ? {
            pools: [stdFightersB, stdFightersA] as [Fighter[], Fighter[]],
            weights: [presence.b, presence.a] as [number[], number[]],
            assumed: [
              chosenAi.map((i) => fullB[i]!.standard ?? fullB[i]!.fighter),
              orderA.map((i) => fullA[i]!.standard ?? fullA[i]!.fighter),
            ] as [Fighter[], Fighter[]],
            openMovesets: true,
          }
        : undefined;
    const { result: res } = await runBotBattle(teamAFighters, teamBFighters, { shields: [2, 2], buffMode, ...(hidden ? { hidden } : {}) });
    setLaunching(false);
    setPickB(chosenAi);
    setActiveGameResult(res);
    setFrameIdx(0);
  };

  const recordGame = (overrideWinner?: 0 | 1 | null) => {
    if (!activeGameResult || pickA.length !== 3 || !pickB) return;
    const w = overrideWinner !== undefined ? overrideWinner : activeGameResult.winner;
    setHistory((prev) => [
      ...prev,
      {
        game: prev.length + 1,
        pickA: [pickA[0]!, pickA[1]!, pickA[2]!],
        pickB,
        winner: w,
        rating: activeGameResult.rating,
      },
    ]);
    setActiveGameResult(null);
    setPickB(null);
    setFrameIdx(0);
  };

  const activeTrioA = useMemo(() => (pickA.length === 3 ? pickA.map((i) => fullA[i]!).filter(Boolean) : []), [pickA, fullA]);
  const activeTrioB = useMemo(() => (pickB ? pickB.map((i) => fullB[i]!).filter(Boolean) : []), [pickB, fullB]);

  const moveLabel = (side: 0 | 1, slot: number, id: string) => {
    const meta = (side === 0 ? activeTrioA : activeTrioB)[slot];
    const found = meta?.data.moves.find((m) => m.moveId === id);
    const fb = id.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    return moveName(pvp, { id, name: found?.name ?? fb }, lang);
  };

  const sheetText = useMemo(() => {
    if (!fullA.length) return '';
    return fullA
      .map((m, i) => {
        const fast = moveName(pvp, { id: m.fighter.fast.id, name: m.data.moves.find((x) => x.moveId === m.fighter.fast.id)?.name ?? m.fighter.fast.id }, lang);
        const ch = m.fighter.charged
          .map((c) => moveName(pvp, { id: c.id, name: m.data.moves.find((x) => x.moveId === c.id)?.name ?? c.id }, lang))
          .join(' / ');
        return `${i + 1}. ${m.name} (${m.fighter.cp ?? '?'} ${lang === 'fr' ? 'PC' : 'CP'}) — ${fast} + ${ch}`;
      })
      .join('\n');
  }, [fullA, pvp, lang]);

  const savedSnapshotA = useMemo(() => snapshotTeamSlots(rosterA, resA.resolved, 'all'), [rosterA, resA.resolved]);
  const defaultRosterNameA = useMemo(
    () =>
      fullA
        .slice(0, 3)
        .map((m) => m.shortName ?? m.name)
        .join(' · ')
        .concat(fullA.length > 3 ? ` +${fullA.length - 3}` : '')
        .slice(0, 60),
    [fullA],
  );

  const renderRoster = (
    side: 0 | 1,
    slots: (SlotSpec | null)[],
    setSlots: (next: (SlotSpec | null)[]) => void,
    dups: number[],
    title: string,
  ) => (
    <section className="card p-2.5">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <h2 className="mr-auto text-xs font-extrabold sm:text-sm">
          {title} {seriesLocked && <span className="ml-1 text-[10px] font-semibold text-ink-3">🔒</span>}
        </h2>
        {!seriesLocked && (
          <>
            {side === 0 && me.data && savedSnapshotA.length >= 4 && (
              <button
                type="button"
                onClick={() => setSaveOpen(true)}
                className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
                title={t.pvp_save_team}
              >
                💾 {t.save}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCsvSide(side)}
              className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
            >
              ⇄ CSV
            </button>
            <button
              type="button"
              onClick={() => fillRandom6(side)}
              className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-semibold hover:brightness-95"
            >
              🎲 {t.battle_random_meta}
            </button>
          </>
        )}
        {side === 0 && sheetText && <CopyButton text={sheetText} label={t.battle_s6_copy_sheet} className="min-h-6 px-2 text-[10px]" />}
      </div>

      {dups.length > 0 && (
        <p className="mb-2 rounded-lg bg-berry/12 px-2 py-1 text-[11px] font-semibold text-berry">
          ⚠️ {t.battle_species_clause}
        </p>
      )}
      {(side === 0 ? issuesA : issuesB).banned.length > 0 && (
        <p className="mb-2 rounded-lg bg-berry/12 px-2 py-1 text-[11px] font-semibold text-berry">
          🚫 {t.battle_play_pokemon_banned((side === 0 ? issuesA : issuesB).banned.map((m) => m.shortName ?? m.name).join(', '))}
        </p>
      )}
      {(side === 0 ? issuesA : issuesB).overCp.length > 0 && (
        <p className="mb-2 rounded-lg bg-berry/12 px-2 py-1 text-[11px] font-semibold text-berry">
          ⚠️ {t.battle_over_cp((side === 0 ? issuesA : issuesB).overCp.map((m) => `${m.shortName ?? m.name} (${m.fighter.cp})`).join(', '), cap)}
        </p>
      )}

      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 md:grid-cols-3">
        {slots.map((s, i) => {
          const form = s ? byKey.get(s.key) : undefined;
          const v = form ? picture(idx, form) : undefined;
          const isDup = !!(form && dups.includes(form.dex));
          const pickPos = side === 0 ? pickA.indexOf(i) : -1;
          const aiPicked = side === 1 && pickB ? pickB.indexOf(i) : -1;
          return (
            <div
              key={i}
              className={`relative flex flex-col items-center rounded-xl border p-1 transition ${
                pickPos >= 0
                  ? 'border-go bg-go-soft/55 ring-1 ring-go'
                  : aiPicked >= 0
                    ? 'border-berry bg-berry/10 ring-1 ring-berry/50'
                    : isDup
                      ? 'border-berry bg-berry/10'
                      : 'border-line/80 bg-paper-2/40'
              }`}
            >
              {pickPos >= 0 && (
                <span className="tnum absolute left-1 top-0.5 rounded bg-go px-1 text-[9px] font-black text-white">
                  {pickPos === 0 ? 'LEAD' : `#${pickPos + 1}`}
                </span>
              )}
              {aiPicked >= 0 && (
                <span className="tnum absolute left-1 top-0.5 rounded bg-berry px-1 text-[9px] font-black text-white">
                  {aiPicked === 0 ? 'LEAD' : `#${aiPicked + 1}`}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  if (side === 0 && ready && !activeGameResult && seriesWinner === null && seriesLocked) {
                    togglePickA(i);
                  } else if (!seriesLocked) {
                    setPicking({ side, slot: i });
                  }
                }}
                className="flex w-full flex-col items-center rounded-lg py-0.5 hover:bg-paper-2/70"
                aria-label={
                  side === 0 && ready && seriesLocked
                    ? `${pickPos >= 0 ? t.team_remove : t.battle_s6_pick_btn} ${form ? localized(form.name, lang) : `#${i + 1}`}`
                    : `${t.team_change} ${form ? localized(form.name, lang) : `#${i + 1}`}`
                }
              >
                {v ? <Sprite idx={idx} variant={v} size={44} /> : <span className="flex h-[44px] items-center text-xl text-ink-3">+</span>}
                <span className="w-full truncate text-center text-[11px] font-semibold">
                  {form ? localized(form.name, lang).replace(/ \(.*\)$/, '') : `#${i + 1}`}
                </span>
              </button>
              <div className="mt-1 flex w-full flex-wrap items-center justify-center gap-1">
                {s && !seriesLocked && (
                  <>
                    <button
                      type="button"
                      aria-pressed={!!s.shadow}
                      onClick={() => {
                        const next = [...slots];
                        next[i] = { ...s, shadow: !s.shadow };
                        setSlots(next);
                      }}
                      className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-[11px] font-bold transition ${s.shadow ? 'bg-shadow-ink/15 text-shadow-ink' : 'bg-card/80 text-ink-3 hover:bg-paper-2'}`}
                      title={t.tag_shadow}
                      aria-label={t.tag_shadow}
                    >
                      <ShadowIcon size={14} className={s.shadow ? '' : 'opacity-40 grayscale'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing({ side, slot: i })}
                      className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg px-2 text-[11px] font-bold transition hover:bg-paper-2 ${s.moves?.length || s.iv ? 'bg-info-soft text-info-ink' : 'bg-card/80 text-ink-2'}`}
                      title={t.battle_slot_edit}
                      aria-label={t.battle_slot_edit}
                    >
                      {lang === 'fr' ? 'Édit.' : 'Edit'}
                    </button>
                  </>
                )}
                {side === 0 && ready && !activeGameResult && seriesWinner === null && (
                  <button
                    type="button"
                    aria-pressed={pickPos >= 0}
                    onClick={() => togglePickA(i)}
                    className={`min-h-8 w-full rounded-lg px-2 text-[11px] font-extrabold transition ${
                      pickPos >= 0 ? 'bg-go text-white' : 'bg-card text-ink-2 ring-1 ring-line hover:bg-paper-2'
                    }`}
                  >
                    {pickPos >= 0 ? (pickPos === 0 ? '✓ LEAD' : `✓ #${pickPos + 1}`) : t.battle_s6_pick_btn}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!seriesLocked && (
        <SavedTeamBar
          teams={saved6}
          prefix="🏆 "
          onPick={(loadedSlots) => {
            setSlots(
              Array.from({ length: 6 }, (_, i) => {
                const s = loadedSlots[i];
                return s ? { ...s, mega: undefined } : null;
              }),
            );
            resetSeries();
          }}
        />
      )}
    </section>
  );

  return (
    <div className="mt-3 space-y-3">
      {/* Header & BO3/BO5 scoreboard bar */}
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <div className="mr-auto">
          <h2 className="text-sm font-extrabold sm:text-base">🏆 Show 6, Pick 3</h2>
          <p className="text-xs text-ink-3">{t.battle_s6_intro}</p>
        </div>
        <div
          className="flex items-center gap-1 rounded-full border border-line bg-paper-2 p-0.5 text-xs font-bold"
          role="group"
          aria-label={lang === 'fr' ? 'Format de la série' : 'Series format'}
        >
          {(['bo3', 'bo5'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              aria-pressed={format === fmt}
              disabled={seriesLocked}
              onClick={() => setFormat(fmt)}
              className={`rounded-full px-2.5 py-1 uppercase transition ${format === fmt ? 'bg-ink text-card' : 'text-ink-2'} disabled:opacity-50`}
            >
              {fmt}
            </button>
          ))}
        </div>
        {seriesLocked ? (
          <HoldButton small ms={700} onConfirm={resetSeries}>
            ↺ {t.battle_s6_reset}
          </HoldButton>
        ) : (
          (fullA.length === 0 || fullB.length === 0) && (
            <button
              type="button"
              onClick={() => {
                fillRandom6(0);
                fillRandom6(1);
              }}
              className="min-h-8 rounded-full bg-paper-2 px-3 py-1.5 text-xs font-bold hover:brightness-95"
            >
              🎲 {t.battle_s6_demo}
            </button>
          )
        )}
      </div>

      {/* Live Series Scoreboard when ready */}
      {ready && (
        <div className="card flex flex-wrap items-center justify-between gap-2 bg-paper-2/50 px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-go-ink">{t.battle_you}</span>
            <span className="flex gap-1">
              {Array.from({ length: winsToTake }, (_, i) => (
                <span key={i} className={`h-3 w-3 rounded-full ring-1 ring-line ${i < scoreA ? 'bg-go' : 'bg-card'}`} />
              ))}
            </span>
          </div>
          <div className="tnum text-center">
            <span className="text-base font-black">
              {scoreA} – {scoreB}
            </span>
            <span className="ml-2 text-xs font-semibold text-ink-3">
              {seriesWinner !== null
                ? seriesWinner === 0
                  ? `🏆 ${t.battle_s6_series_win}`
                  : t.battle_s6_series_loss
                : t.battle_s6_game_n(history.length + 1, format === 'bo5' ? 5 : 3)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex gap-1">
              {Array.from({ length: winsToTake }, (_, i) => (
                <span key={i} className={`h-3 w-3 rounded-full ring-1 ring-line ${i < scoreB ? 'bg-berry' : 'bg-card'}`} />
              ))}
            </span>
            <span className="text-xs font-bold text-berry">{t.battle_opponent}</span>
          </div>
        </div>
      )}

      {/* Two 6-Pokémon rosters */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {renderRoster(0, rosterA, setRosterA, dupA, t.battle_s6_your_6)}
        {renderRoster(1, rosterB, setRosterB, dupB, t.battle_s6_opp_6)}
      </div>

      {(resA.loading || resB.loading) && <Spinner />}

      {/* Pick-3 action bar (between games) */}
      {ready && !activeGameResult && seriesWinner === null && (
        <section className="card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-auto">
              <h3 className="text-sm font-extrabold">
                {t.battle_s6_pick_title(history.length + 1)} ({pickA.length}/3)
              </h3>
              <p className="text-xs text-ink-3">{t.battle_s6_pick_hint}</p>
            </div>
            {plan?.mixA[0] && (
              <button
                type="button"
                onClick={() => setPickA([...plan.mixA[0]!.line])}
                className="rounded-xl border border-line bg-paper-2 px-3 py-1.5 text-xs font-bold hover:brightness-95"
              >
                ⚡ {t.battle_s6_auto_pick}
              </button>
            )}
            <button
              type="button"
              disabled={pickA.length !== 3 || !plan || launching}
              onClick={() => void launchGame()}
              className="rounded-xl bg-go px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:brightness-95 disabled:opacity-40"
            >
              {launching ? '⏳' : '⚔️'} {t.battle_s6_start_game(history.length + 1)}
            </button>
          </div>

          {/* Selected trio order preview */}
          {pickA.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {pickA.map((idxA, pos) => {
                const m = fullA[idxA]!;
                return (
                  <button
                    key={idxA}
                    type="button"
                    onClick={() => togglePickA(idxA)}
                    className="flex items-center gap-1.5 rounded-full bg-go-soft px-2.5 py-1 text-xs font-bold text-go-ink"
                    title={t.team_remove}
                  >
                    <span className="text-[10px] font-black">{pos === 0 ? 'LEAD' : `#${pos + 1}`}</span>
                    {m.variant && <Sprite idx={idx} variant={m.variant} size={22} />}
                    <span>{m.shortName ?? m.name}</span>
                    <span className="opacity-60">✕</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* The 60×60 pick equilibrium: the only pick advice, also what the AI plays */}
          <div className="mt-3 border-t border-line pt-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold">
              <span>⚖️ {t.battle_s6_nash_title}</span>
              {plan && (
                <span
                  title={t.battle_s6_nash_value}
                  className={`tnum rounded px-1.5 py-px text-[10px] font-black ${plan.winPct >= 52 ? 'bg-go-soft text-go-ink' : plan.winPct <= 48 ? 'bg-berry/15 text-berry' : 'bg-card text-ink-2'}`}
                >
                  {plan.winPct.toFixed(0)} %
                </span>
              )}
            </div>
            <p className="mt-1 text-[10px] text-ink-3">{s6.source === 'model' ? t.battle_s6_nash_hint_model : t.battle_s6_nash_hint}</p>
            {s6.error ? (
              <p className="mt-2 text-[11px] font-semibold text-berry">{s6.error}</p>
            ) : !plan ? (
              <div className="mt-2">
                <p className="tnum text-[11px] font-semibold text-ink-2">{(s6.source === 'model' ? t.battle_s6_nash_computing_model : t.battle_s6_nash_computing)(Math.round(s6.progress * 100))}</p>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper-2">
                  <div className="h-full rounded-full bg-go transition-[width]" style={{ width: `${Math.round(s6.progress * 100)}%` }} />
                </div>
              </div>
            ) : (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-[10px] font-bold text-go-ink">{t.battle_s6_nash_yours}</p>
                  {plan.mixA.map((row, ri) => (
                    <button
                      key={ri}
                      type="button"
                      onClick={() => setPickA([...row.line])}
                      className="tnum flex w-full items-center justify-between gap-2 rounded-lg bg-card px-2 py-1 text-left text-[11px] ring-1 ring-line/60 hover:bg-paper-2"
                    >
                      <span className="truncate font-semibold">
                        <strong className="font-extrabold">{fullA[row.line[0]]?.shortName ?? fullA[row.line[0]]?.name}</strong>
                        {' / '}
                        {row.line.slice(1).map((i) => fullA[i]?.shortName ?? fullA[i]?.name ?? i).join(' / ')}
                      </span>
                      <span className="shrink-0 font-extrabold text-go-ink">{row.probPct.toFixed(1)}%</span>
                    </button>
                  ))}
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] font-bold text-berry">{t.battle_s6_nash_opp}</p>
                  {plan.mixB.map((row, ri) => (
                    <div
                      key={ri}
                      className="tnum flex items-center justify-between gap-2 rounded-lg bg-card/80 px-2 py-1 text-[11px] ring-1 ring-line/50"
                    >
                      <span className="truncate font-semibold text-ink-2">
                        <strong className="font-extrabold text-ink">{fullB[row.line[0]]?.shortName ?? fullB[row.line[0]]?.name}</strong>
                        {' / '}
                        {row.line.slice(1).map((j) => fullB[j]?.shortName ?? fullB[j]?.name ?? j).join(' / ')}
                      </span>
                      <span className="shrink-0 font-extrabold text-berry">{row.probPct.toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
                {counterMix.length > 0 && (
                  <div className="space-y-1 sm:col-span-2">
                    <p className="text-[10px] font-bold text-go-ink">
                      🎯 {t.battle_s6_counter_title} <span className="font-normal text-ink-3">· {t.battle_s6_counter_hint}</span>
                    </p>
                    {counterMix.map((row, ri) => (
                      <button
                        key={ri}
                        type="button"
                        onClick={() => setPickA([...row.line])}
                        className="tnum flex w-full items-center justify-between gap-2 rounded-lg bg-go-soft/50 px-2 py-1 text-left text-[11px] ring-1 ring-go/30 hover:bg-go-soft"
                      >
                        <span className="truncate font-semibold">
                          <strong className="font-extrabold">{fullA[row.line[0]]?.shortName ?? fullA[row.line[0]]?.name}</strong>
                          {' / '}
                          {row.line.slice(1).map((i) => fullA[i]?.shortName ?? fullA[i]?.name ?? i).join(' / ')}
                        </span>
                        <span className="shrink-0 font-extrabold text-go-ink">{row.probPct.toFixed(1)}%</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Scout: the opponent's Pokémon that beat most of your six */}
          {oppWinCons.length > 0 && (
            <div className="mt-3 border-t border-line pt-2.5">
              <div>
                <p className="mb-1 text-[11px] font-bold text-berry">🎯 {t.battle_s6_opp_threats}</p>
                <div className="flex flex-wrap gap-1.5">
                  {oppWinCons.map(({ j, mb, beats }) => (
                    <span key={j} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${beats >= 4 ? 'bg-berry/18 text-berry' : 'bg-paper-2 text-ink-2'}`}>
                      {mb.variant && <Sprite idx={idx} variant={mb.variant} size={20} />}
                      <span>{mb.shortName ?? mb.name}</span>
                      <span className="tnum text-[10px]">({beats}/6)</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Active Game Live Arena */}
      {activeGameResult && activeTrioA.length === 3 && activeTrioB.length === 3 && (
        <div className="space-y-2.5">
          <div className="card flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="text-xs font-extrabold">
              ⚔️ {t.battle_s6_game_n(history.length + 1, format === 'bo5' ? 5 : 3)}
              {liveOutcome && (
                <span className="ml-2 rounded-full bg-go-soft px-2 py-0.5 text-[11px] font-bold text-go-ink">
                  {lang === 'fr'
                    ? `Joué : ${liveOutcome.winner === 0 ? 'Victoire' : liveOutcome.winner === 1 ? 'Défaite' : 'Égalité'}`
                    : `Live: ${liveOutcome.winner === 0 ? 'Win' : liveOutcome.winner === 1 ? 'Loss' : 'Draw'}`}
                </span>
              )}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {liveOutcome ? (
                <button
                  type="button"
                  onClick={() => {
                    const w = liveOutcome.winner;
                    setLiveOutcome(null);
                    recordGame(w);
                  }}
                  className="min-h-8 rounded-lg bg-go px-3 py-1.5 text-xs font-extrabold text-white"
                >
                  ✓ {lang === 'fr' ? 'Enregistrer cette manche' : 'Record live game'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => recordGame()}
                  className="min-h-8 rounded-lg bg-go px-3 py-1.5 text-xs font-extrabold text-white"
                >
                  ✓ {t.battle_s6_confirm_auto}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setLiveOutcome(null);
                  recordGame(0);
                }}
                className="min-h-8 rounded-lg border border-go/40 bg-go-soft px-2.5 py-1 text-[11px] font-bold text-go-ink"
                title={t.battle_s6_manual_hint}
              >
                +1 {t.battle_you}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLiveOutcome(null);
                  recordGame(1);
                }}
                className="min-h-8 rounded-lg border border-berry/40 bg-berry/10 px-2.5 py-1 text-[11px] font-bold text-berry"
                title={t.battle_s6_manual_hint}
              >
                +1 {t.battle_opponent}
              </button>
            </div>
          </div>

          <BattleArena
            league={league}
            battleFormat="s6p3"
            rosterA={activeTrioA}
            rosterB={activeTrioB}
            openMovesets
            {...(stdFightersA && presence ? { aiGuessPool: { fighters: stdFightersA, weights: presence.a } } : {})}
            frames={activeGameResult.frames}
            winner={activeGameResult.winner}
            rating={activeGameResult.rating}
            frameIdx={frameIdx}
            onFrameChange={setFrameIdx}
            idx={idx}
            moveLabel={moveLabel}
            shields={[2, 2]}
            buffMode={buffMode}
            onLiveComplete={setLiveOutcome}
          />
          <BattleTimeline
            frames={activeGameResult.frames}
            frameIdx={frameIdx}
            onSeek={setFrameIdx}
            names={[
              activeTrioA[activeGameResult.frames[frameIdx]?.active[0] ?? 0]?.shortName ?? t.battle_you,
              activeTrioB[activeGameResult.frames[frameIdx]?.active[1] ?? 0]?.shortName ?? t.battle_opponent,
            ]}
            moveLabel={moveLabel}
          />
          <TeamResultSummary
            result={activeGameResult}
            validA={activeTrioA}
            validB={activeTrioB}
            moveLabel={moveLabel}
            onJumpTurn={(trn) => {
              const found = activeGameResult.frames.findIndex((f) => f.turn >= trn);
              if (found >= 0) setFrameIdx(found);
            }}
          />
        </div>
      )}

      {/* Series History */}
      {history.length > 0 && (
        <section className="card p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold">{t.battle_s6_history}</h3>
            {seriesWinner !== null && (
              <button type="button" onClick={resetSeries} className="rounded-lg bg-ink px-3 py-1 text-xs font-bold text-card">
                ↺ {t.battle_s6_new_series}
              </button>
            )}
          </div>
          <ul className="space-y-1.5 text-xs">
            {history.map((g) => (
              <li key={g.game} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper-2/60 px-2.5 py-1.5">
                <span className="tnum font-bold text-ink-3">{lang === 'fr' ? `M${g.game}` : `G${g.game}`}</span>
                <div className="flex items-center gap-0.5">
                  {g.pickA.map((s) => fullA[s]?.variant && <Sprite key={s} idx={idx} variant={fullA[s]!.variant!} size={26} />)}
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${g.winner === 0 ? 'bg-go-soft text-go-ink' : g.winner === 1 ? 'bg-berry/15 text-berry' : 'bg-paper-2 text-ink-2'}`}>
                  {g.winner === 0 ? t.battle_victory : g.winner === 1 ? t.battle_defeat : t.battle_draw}
                </span>
                <div className="flex items-center gap-0.5">
                  {g.pickB.map((s) => fullB[s]?.variant && <Sprite key={s} idx={idx} variant={fullB[s]!.variant!} size={26} />)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Live 6×6 Matchup Matrix */}
      {matrix.length > 0 && (
        <section className="card p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-bold">{t.battle_s6_matrix}</h3>
            {([0, 1, 2] as const).map((sh) => (
              <Chip key={sh} active={matrixShields === sh} onClick={() => setMatrixShields(sh)} className="tnum min-h-7 px-2 text-xs">
                🛡️ {sh}–{sh}
              </Chip>
            ))}
          </div>
          <div className="overflow-x-auto">
            <div
              className="grid min-w-[340px] items-center gap-1 text-center text-[11px]"
              style={{ gridTemplateColumns: `minmax(64px, 1fr) repeat(${fullB.length}, minmax(42px, 1fr))` }}
            >
              <span className="text-left text-[10px] text-ink-3">{t.battle_you} \ {t.battle_opponent}</span>
              {fullB.map((mb, j) => (
                <div key={j} className="flex flex-col items-center">
                  {mb.variant && <Sprite idx={idx} variant={mb.variant} size={28} />}
                  <span className="w-full truncate text-[9px] font-semibold">{mb.shortName ?? mb.name}</span>
                </div>
              ))}
              {fullA.map((ma, i) => (
                <div key={i} className="contents">
                  <div className="flex min-w-0 items-center gap-1 text-left">
                    {ma.variant && <Sprite idx={idx} variant={ma.variant} size={26} />}
                    <span className="truncate text-[10px] font-bold">{ma.shortName ?? ma.name}</span>
                  </div>
                  {fullB.map((mb, j) => {
                    const val = matrix[i]?.[j] ?? 500;
                    const qs = new URLSearchParams({
                      l: league,
                      a: ma.form.key,
                      ...(ma.shadow ? { ash: '1' } : {}),
                      as: String(matrixShields),
                      b: mb.form.key,
                      ...(mb.shadow ? { bsh: '1' } : {}),
                      bs: String(matrixShields),
                    });
                    const tone =
                      val >= 600
                        ? 'bg-go text-white'
                        : val > 500
                          ? 'bg-go-soft text-go-ink'
                          : val <= 400
                            ? 'bg-berry text-white'
                            : val < 500
                              ? 'bg-berry/18 text-berry'
                              : 'bg-paper-2 text-ink-2';
                    return (
                      <Link
                        key={j}
                        to={`/pvp/battle?${qs.toString()}`}
                        className={`tnum flex h-8 items-center justify-center rounded-md font-extrabold transition hover:brightness-95 ${tone}`}
                        title={`${ma.name} vs ${mb.name} : ${val}`}
                      >
                        {val}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <PickSheet
        open={picking !== null}
        league={league}
        onClose={() => setPicking(null)}
        onPick={() => {}}
        onPickDetail={(picked: PickedPokemon) => {
          if (!picking) return;
          const setFn = picking.side === 0 ? setRosterA : setRosterB;
          const cur = picking.side === 0 ? rosterA : rosterB;
          const next = [...cur];
          next[picking.slot] = { key: picked.key, shadow: picked.shadow, iv: picked.iv, level: picked.level ?? undefined };
          setFn(next);
          setPicking(null);
        }}
        onClear={
          picking && (picking.side === 0 ? rosterA : rosterB)[picking.slot]
            ? () => {
                const setFn = picking.side === 0 ? setRosterA : setRosterB;
                const cur = picking.side === 0 ? rosterA : rosterB;
                const next = [...cur];
                next[picking.slot] = null;
                setFn(next);
                setPicking(null);
              }
            : undefined
        }
      />

      <SaveTeamSheet
        open={saveOpen}
        league={league}
        defaultName={defaultRosterNameA}
        slots={savedSnapshotA}
        onClose={() => setSaveOpen(false)}
      />

      <SlotEditorSheet
        open={editing !== null}
        slot={editing ? (editing.side === 0 ? rosterA : rosterB)[editing.slot] ?? null : null}
        form={editing ? byKey.get((editing.side === 0 ? rosterA : rosterB)[editing.slot]?.key ?? '') : undefined}
        league={league}
        pvp={pvp}
        onClose={() => setEditing(null)}
        onSave={(nextSlot) => {
          if (!editing) return;
          const setFn = editing.side === 0 ? setRosterA : setRosterB;
          const cur = editing.side === 0 ? rosterA : rosterB;
          const next = [...cur];
          next[editing.slot] = nextSlot;
          setFn(next);
        }}
      />

      <PvpokeCsvSheet
        open={csvSide !== null}
        maxSlots={6}
        currentResolved={csvSide === 1 ? fullB : fullA}
        pvp={pvp}
        onClose={() => setCsvSide(null)}
        onImport={(imported) => {
          if (csvSide === 1) setRosterB(imported);
          else setRosterA(imported);
          resetSeries();
          toast(t.battle_csv_loaded);
        }}
      />
    </div>
  );
}
