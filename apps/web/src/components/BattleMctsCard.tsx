import { useEffect, useRef, useState } from 'react';
import {
  PVP_NN_WEIGHTS,
  solveMcts3v3,
  type BuffMode,
  type MctsAction,
  type MctsOption,
  type MctsResult,
  type TeamBattleResult,
} from '@mydexpogo/shared';
import { useLang, useT } from '../lib/i18n.js';
import type { MctsWorkerRequest, MctsWorkerResponse } from '../lib/mcts.worker.js';
import type { ArenaFighterMeta } from './BattleArena.js';

const BUDGETS = [400, 800, 1600, 3000] as const;

/**
 * Interactive 3v3 Simultaneous-Move MCTS (DUCT) card powered by a dedicated Web Worker
 * so hundreds/thousands of full 3v3 rollouts never block the UI thread.
 */
export function BattleMctsCard({
  rosterA,
  rosterB,
  shields,
  buffMode,
  moveLabel,
  showingMctsReplay,
  onToggleReplay,
}: {
  rosterA: ArenaFighterMeta[];
  rosterB: ArenaFighterMeta[];
  shields: [number, number];
  buffMode: BuffMode;
  moveLabel: (side: 0 | 1, slot: number, id: string) => string;
  showingMctsReplay: boolean;
  onToggleReplay: (replay: TeamBattleResult | null) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [iterations, setIterations] = useState<number>(800);
  const [useNn, setUseNn] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; winRateA: number } | null>(null);
  const [result, setResult] = useState<MctsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef(0);

  const sig = [
    shields.join('-'),
    buffMode,
    ...rosterA.map((x) => `${x.speciesId}:${x.fighter.cp}:${x.fighter.fast.id}:${x.fighter.charged.map((c) => c.id).join(',')}`),
    '|',
    ...rosterB.map((x) => `${x.speciesId}:${x.fighter.cp}:${x.fighter.fast.id}:${x.fighter.charged.map((c) => c.id).join(',')}`),
  ].join('/');

  const stopWorker = () => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setRunning(false);
    setProgress(null);
  };

  useEffect(() => {
    stopWorker();
    setResult(null);
    setError(null);
    onToggleReplay(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  useEffect(() => () => stopWorker(), []);

  const runSearch = () => {
    stopWorker();
    setError(null);
    const runId = ++runIdRef.current;
    const teamA = rosterA.map((x) => x.fighter);
    const teamB = rosterB.map((x) => x.fighter);
    const seed = ((Date.now() ^ (runId * 2654435761)) >>> 0) || 202607;

    if (typeof Worker !== 'undefined') {
      try {
        const w = new Worker(new URL('../lib/mcts.worker.ts', import.meta.url), { type: 'module' });
        workerRef.current = w;
        setRunning(true);
        setProgress({ done: 0, total: iterations, winRateA: 50 });
        w.onmessage = (ev: MessageEvent<MctsWorkerResponse>) => {
          const msg = ev.data;
          if (msg.runId !== runIdRef.current) return;
          if (msg.type === 'progress') {
            setProgress({ done: msg.done, total: msg.total, winRateA: msg.winRateA });
          } else if (msg.type === 'done') {
            setResult(msg.result);
            setRunning(false);
            setProgress(null);
            w.terminate();
            if (workerRef.current === w) workerRef.current = null;
          } else if (msg.type === 'error') {
            setError(msg.message);
            stopWorker();
          }
        };
        w.onerror = () => {
          setError('Worker error');
          stopWorker();
        };
        const req: MctsWorkerRequest = { runId, teamA, teamB, shields, buffMode, iterations, useNn, seed };
        w.postMessage(req);
        return;
      } catch {
        // Fallback synchronously below if Worker fails to spawn.
      }
    }

    setRunning(true);
    window.setTimeout(() => {
      if (runId !== runIdRef.current) return;
      const res = solveMcts3v3(teamA, teamB, { shields, buffMode, iterations, useNn, seed });
      setResult(res);
      setRunning(false);
    }, 0);
  };

  const nameOf = (side: 0 | 1, slot: number) => {
    const list = side === 0 ? rosterA : rosterB;
    return list[slot]?.shortName ?? list[slot]?.name ?? `#${slot + 1}`;
  };

  const labelAction = (side: 0 | 1, activeSlot: number, action: MctsAction, isOpening = false): string => {
    if (action.kind === 'fast') {
      return isOpening ? `${t.battle_mcts_stay} (${nameOf(side, activeSlot)})` : t.battle_sb_fast;
    }
    if (action.kind === 'switch') {
      return `⇄ ${nameOf(side, action.toIndex)}`;
    }
    if (action.kind === 'charged') {
      return `⚡ ${moveLabel(side, activeSlot, action.moveId)}`;
    }
    return action.use ? `🛡️ Shield` : `✕🛡️ Call`;
  };

  const renderOpening = (title: string, side: 0 | 1, options: MctsOption[]) => {
    if (!options.length) return null;
    return (
      <div className="space-y-1">
        <p className="text-[10px] font-extrabold uppercase tracking-wide text-ink-3">{title}</p>
        {options.map((opt, idx) => {
          const isBest = idx === 0;
          return (
            <div key={idx} className="tnum rounded-lg bg-paper-2/65 px-2 py-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className={`truncate ${isBest ? 'font-extrabold text-ink' : 'font-semibold text-ink-2'}`}>
                  {isBest ? '★ ' : ''}
                  {labelAction(side, 0, opt.action, true)}
                </span>
                <span className={`shrink-0 font-extrabold ${opt.winPct > 50 ? 'text-go-ink' : opt.winPct < 50 ? 'text-berry' : 'text-ink-2'}`}>
                  {opt.winPct.toFixed(1)} % <span className="text-[10px] font-normal text-ink-3">(n={opt.visits})</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-card">
                <div
                  className={`h-full rounded-full transition-all ${
                    isBest ? (side === 0 ? 'bg-go' : 'bg-berry') : 'bg-ink-3/40'
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, opt.winPct))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const pctDone = progress ? Math.round((100 * progress.done) / Math.max(1, progress.total)) : 0;

  return (
    <section className="card p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-extrabold">🧠 {t.battle_mcts_title}</h3>
        <button
          type="button"
          disabled={running}
          aria-pressed={useNn}
          onClick={() => setUseNn((v) => !v)}
          title={t.battle_mcts_nn_tip(PVP_NN_WEIGHTS.games, PVP_NN_WEIGHTS.arenaWinPct, PVP_NN_WEIGHTS.eloGain)}
          className={`tnum rounded-lg px-2 py-1 text-[10px] font-extrabold ring-1 transition ${
            useNn ? 'bg-shiny-soft text-shiny-ink ring-shiny/50' : 'bg-paper-2 text-ink-3 ring-line'
          }`}
        >
          ⚡ NN {useNn ? `+${PVP_NN_WEIGHTS.eloGain} Elo` : 'OFF'}
        </button>
        <div className="inline-flex rounded-lg bg-paper-2 p-0.5 text-[10px] font-bold">
          {BUDGETS.map((b) => (
            <button
              key={b}
              type="button"
              disabled={running}
              onClick={() => setIterations(b)}
              className={`tnum rounded-md px-1.5 py-0.5 transition ${
                iterations === b ? 'bg-card text-ink shadow-xs' : 'text-ink-3 hover:text-ink'
              }`}
            >
              {b}
            </button>
          ))}
        </div>
        {running ? (
          <button
            type="button"
            onClick={stopWorker}
            className="min-h-8 rounded-lg bg-berry px-3 text-xs font-bold text-white transition active:scale-95"
          >
            ⏹ Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={runSearch}
            className="min-h-8 rounded-lg bg-ink px-3 text-xs font-bold text-card transition hover:brightness-110 active:scale-95"
          >
            {result ? t.battle_nash_rerun : t.battle_mcts_run}
          </button>
        )}
      </div>

      {running && progress && (
        <div className="tnum mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-ink-2">
            <span>
              {progress.done} / {progress.total} rollouts ({pctDone} %)
            </span>
            <span className="text-go-ink">~{progress.winRateA.toFixed(1)} % W</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-paper-2">
            <div className="h-full rounded-full bg-sky transition-all duration-150" style={{ width: `${Math.max(4, pctDone)}%` }} />
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-[11px] font-semibold text-berry">{error}</p>}

      {!running && !result && <p className="mt-1.5 text-[11px] text-ink-3">{t.battle_mcts_hint}</p>}

      {result && !running && (
        <div className="mt-2.5 space-y-3">
          {/* True MCTS win probability bar */}
          <div className="tnum rounded-xl bg-paper-2/60 p-2.5">
            <div className="flex items-baseline justify-between gap-2 text-xs font-extrabold">
              <span className="text-go-ink">
                {t.battle_team_a} · {result.winRate[0].toFixed(1)} %
              </span>
              {result.drawRate > 0 && <span className="text-[10px] font-semibold text-ink-3">= {result.drawRate} %</span>}
              <span className="text-berry">
                {result.winRate[1].toFixed(1)} % · {t.battle_team_b}
              </span>
            </div>
            <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-card">
              <div className="bg-go transition-all" style={{ width: `${result.winRate[0]}%` }} />
              <div className="bg-berry transition-all" style={{ width: `${result.winRate[1]}%` }} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-2">
              <span>
                {t.battle_mcts_expected} :{' '}
                <strong className={result.expectedRating[0] > 500 ? 'text-go-ink' : result.expectedRating[0] < 500 ? 'text-berry' : 'text-ink'}>
                  {result.expectedRating[0]}
                </strong>
                {result.deltaVsHeuristic !== 0 && (
                  <span className={`ml-1 font-bold ${result.deltaVsHeuristic > 0 ? 'text-go-ink' : 'text-berry'}`}>
                    ({result.deltaVsHeuristic > 0 ? `+${result.deltaVsHeuristic}` : result.deltaVsHeuristic} vs IA)
                  </span>
                )}
              </span>
              <span className="text-[10px] text-ink-3">
                {result.usedNn ? `⚡ AlphaZero NN · ` : ''}
                {result.iterations} rollouts · {result.nodesCreated} {lang === 'fr' ? 'nœuds' : 'nodes'} · {Math.max(1, result.elapsedMs)} ms
              </span>
            </div>
          </div>

          {/* Replay optimal Principal Variation line straight inside the live BattleArena! */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleReplay(showingMctsReplay ? null : result.bestReplay)}
              className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition active:scale-95 ${
                showingMctsReplay
                  ? 'bg-info-soft text-info-ink ring-1 ring-info-ink/30'
                  : 'bg-go text-white hover:brightness-105'
              }`}
            >
              {showingMctsReplay ? `↩ ${t.battle_mcts_back_heur}` : `🎬 ${t.battle_mcts_replay}`}
            </button>
            <span className="tnum text-[11px] text-ink-3">
              {t.battle_mcts_pv_score(result.bestReplay.rating[0], result.bestReplay.alive[0], result.bestReplay.alive[1])}
            </span>
          </div>

          {/* Opening action comparison for both sides */}
          {(result.openingOptions.length > 1 || result.oppOpeningOptions.length > 1) && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {renderOpening(`${t.battle_mcts_opening} (${t.battle_team_a})`, 0, result.openingOptions)}
              {renderOpening(`${t.battle_mcts_opening} (${t.battle_team_b})`, 1, result.oppOpeningOptions)}
            </div>
          )}

          {/* Key Principal Variation decision steps */}
          {result.keyDecisions.length > 0 && (
            <details className="rounded-xl border border-line/80 bg-paper-2/35 px-2.5 py-2">
              <summary className="cursor-pointer text-[11px] font-extrabold text-sky">
                🗺️ {t.battle_mcts_gameplan} ({result.keyDecisions.length})
              </summary>
              <ol className="tnum mt-2 space-y-1.5 text-[11px]">
                {result.keyDecisions.map((step, i) => (
                  <li key={i} className="rounded-lg bg-card px-2 py-1.5 ring-1 ring-line/60">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span>
                        <span className="font-bold text-ink-3">{(step.turn / 2).toFixed(1)} s</span> ·{' '}
                        <span className={`font-extrabold ${step.side === 0 ? 'text-go-ink' : 'text-berry'}`}>
                          {nameOf(step.side, step.activeSlot)}
                        </span>{' '}
                        → <strong>{labelAction(step.side, step.activeSlot, step.best.action, step.turn === 0)}</strong>
                      </span>
                      <span className="font-extrabold text-go-ink">
                        {step.best.winPct.toFixed(0)} % ({step.best.sharePct} %)
                      </span>
                    </div>
                    {step.alternatives.length > 0 && (
                      <p className="mt-0.5 text-[10px] text-ink-3">
                        vs{' '}
                        {step.alternatives
                          .map((alt) => `${labelAction(step.side, step.activeSlot, alt.action, step.turn === 0)} (${alt.winPct.toFixed(0)} %)`)
                          .join(' · ')}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
