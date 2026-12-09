import { useEffect, useRef, useState } from 'react';
import {
  SHOW6_LINES,
  loadShow6Model,
  show6FaceoffTable,
  show6ModelContext,
  show6Row,
  solveShow6Plan,
  type BuffMode,
  type Fighter,
  type Show6Plan,
} from '@mydexpogo/shared';
import { SHOW6_MODEL_LEAGUES, loadShow6ModelFile } from './show6Models.js';
import type { Show6WorkerRequest, Show6WorkerResponse } from './show6.worker.js';

/** Plans already worked out this session, so going back to a pair of rosters is instant. */
const cache = new Map<string, Show6Plan>();
const CACHE_MAX = 20;

const signature = (team: Fighter[]) =>
  team
    .map((f) =>
      [f.name, f.shadow ? 1 : 0, f.level, f.iv?.atk, f.iv?.def, f.iv?.sta, f.fast.id, f.charged.map((c) => c.id).join('+'), f.atk.toFixed(2), f.def.toFixed(2), f.hp].join('|'),
    )
    .join(';');

interface PlanState {
  key: string | null;
  plan: Show6Plan | null;
  /** Share of the 60 lines worked out (0..1). */
  progress: number;
  error: string | null;
  /** `model`: the league's line model, trained on games of the strong bot; `sim`: the simulator's own 3v3 battles. */
  source: 'model' | 'sim';
}

/**
 * The Show 6 pick equilibrium of two rosters of six: every line (trio + lead) of one side against every line of the
 * other. With a line model for the league, the 60×60 table comes from it (trained on millions of games played by the
 * strong bot); otherwise from 3 600 battles of the simulator. The work is spread over web workers.
 */
export function useShow6Plan(teamA: Fighter[] | null, teamB: Fighter[] | null, buffMode: BuffMode, league: string): PlanState {
  const source: PlanState['source'] = SHOW6_MODEL_LEAGUES.includes(league) ? 'model' : 'sim';
  const key = teamA && teamB ? `${source}#${source === 'model' ? league : buffMode}#${signature(teamA)}#${signature(teamB)}` : null;
  const [state, setState] = useState<PlanState>({ key: null, plan: null, progress: 0, error: null, source });
  const teams = useRef({ teamA, teamB });
  teams.current = { teamA, teamB };

  useEffect(() => {
    const { teamA: a, teamB: b } = teams.current;
    if (!key || !a || !b) {
      setState({ key: null, plan: null, progress: 0, error: null, source });
      return;
    }
    const cached = cache.get(key);
    if (cached) {
      setState({ key, plan: cached, progress: 1, error: null, source });
      return;
    }
    let cancelled = false;
    const n = SHOW6_LINES.length;
    const rows: number[][] = new Array(n);
    let done = 0;
    setState({ key, plan: null, progress: 0, error: null, source });

    const onRow = (line: number, row: number[]) => {
      if (cancelled || rows[line]) return;
      rows[line] = row;
      done++;
      if (done < n) {
        setState((s) => (s.key === key ? { ...s, progress: done / n } : s));
        return;
      }
      const plan = solveShow6Plan(rows);
      cache.set(key, plan);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
      setState({ key, plan, progress: 1, error: null, source });
    };
    const onError = (message: string) => {
      if (!cancelled) setState((s) => (s.key === key ? { ...s, error: message } : s));
    };

    // The model reads a table of the 36 face-offs (324 1v1 battles): worked out once here, shared by the workers.
    const table = source === 'model' ? show6FaceoffTable(a, b) : null;
    const workers: Worker[] = [];
    if (typeof Worker !== 'undefined') {
      try {
        const count = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
        for (let w = 0; w < count; w++) {
          const worker = new Worker(new URL('./show6.worker.ts', import.meta.url), { type: 'module' });
          workers.push(worker);
          worker.onmessage = (ev: MessageEvent<Show6WorkerResponse>) => {
            const msg = ev.data;
            if (msg.type === 'row') onRow(msg.line, msg.row);
            else onError(msg.message);
          };
          worker.onerror = () => onError('Worker error');
          // Lines dealt in turn, so every worker gets the same mix of cheap and long battles.
          const lines = SHOW6_LINES.map((_, i) => i).filter((i) => i % count === w);
          const req: Show6WorkerRequest = table ? { mode: 'model', league, table, lines } : { mode: 'sim', teamA: a, teamB: b, buffMode, lines };
          worker.postMessage(req);
        }
      } catch {
        workers.forEach((w) => w.terminate());
        workers.length = 0;
      }
    }

    let timer: number | undefined;
    if (!workers.length) {
      // No workers: a few lines at a time, so the page stays responsive.
      let next = 0;
      const run = async () => {
        const file = table ? await loadShow6ModelFile(league) : null;
        const rowsOf = table && file ? show6ModelContext(loadShow6Model(file), table) : null;
        const step = () => {
          if (cancelled) return;
          for (let k = 0; k < 3 && next < n; k++, next++) onRow(next, rowsOf ? rowsOf([next])[0]! : show6Row(a, b, next, buffMode));
          if (next < n) timer = window.setTimeout(step, 0);
        };
        step();
      };
      timer = window.setTimeout(() => void run().catch((e: unknown) => onError(String(e))), 0);
    }

    return () => {
      cancelled = true;
      workers.forEach((w) => w.terminate());
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [key, buffMode, league, source]);

  if (state.key !== key) return { key, plan: key ? (cache.get(key) ?? null) : null, progress: 0, error: null, source };
  return state;
}
