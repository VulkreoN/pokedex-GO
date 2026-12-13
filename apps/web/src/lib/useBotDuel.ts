import { useEffect, useRef, useState } from 'react';
import type { BotDuelResult, BuffMode, CmpTie, Fighter, SandboxOverride } from '@mydexpogo/shared';
import type { BotDuelRequest, BotDuelResponse } from './botDuel.worker.js';

/** Games behind the duel's verdict, and behind each other cell of the shield matrix. */
export const BOT_DUEL_GAMES = 16;
const MATRIX_GAMES = 8;
/** A fixed seed: the same duel gives the same games every time. */
const SEED = 2026;

interface QueuedJob {
  id: number;
  priority: 'main' | 'matrix';
  req: Omit<BotDuelRequest, 'id'>;
  resolve: (r: BotDuelResult) => void;
  reject: (e: Error) => void;
}

let worker: Worker | null = null;
let seq = 0;
let inflight: QueuedJob | null = null;
const queue: QueuedJob[] = [];

function pumpQueue() {
  if (inflight || !queue.length) return;
  // Main duel always jumps ahead of background matrix cells so changing shields/IVs feels instant.
  const mainIdx = queue.findIndex((j) => j.priority === 'main');
  const next = queue.splice(mainIdx >= 0 ? mainIdx : 0, 1)[0]!;
  inflight = next;
  getWorker().postMessage({ id: next.id, ...next.req } satisfies BotDuelRequest);
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./botDuel.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<BotDuelResponse>) => {
      const w = inflight && inflight.id === ev.data.id ? inflight : null;
      if (!w) return;
      inflight = null;
      if ('duel' in ev.data) w.resolve(ev.data.duel);
      else w.reject(new Error(ev.data.error));
      pumpQueue();
    };
    worker.onerror = () => {
      const err = new Error('Worker error');
      inflight?.reject(err);
      inflight = null;
      for (const j of queue.splice(0)) j.reject(err);
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function runBotDuel(
  a: Fighter,
  b: Fighter,
  opts: BotDuelRequest['opts'],
  priority: 'main' | 'matrix' = 'main',
): Promise<BotDuelResult> {
  if (typeof Worker === 'undefined') return Promise.reject(new Error('no web workers'));
  const id = ++seq;
  return new Promise<BotDuelResult>((resolve, reject) => {
    if (priority === 'main') {
      // Drop any still-queued superseded main request so rapid clicks never pile up.
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i]!.priority === 'main') {
          queue.splice(i, 1)[0]!.reject(new Error('superseded'));
        }
      }
    }
    queue.push({ id, priority, req: { a, b, opts }, resolve, reject });
    pumpQueue();
  });
}

export interface BotDuelState {
  /** The strong bot's games of this duel; null while they are played, or when the bot failed. */
  duel: BotDuelResult | null;
  loading: boolean;
  /** The bot couldn't run (no workers, the file didn't load…): callers fall back to the simple AI. */
  failed: boolean;
  /** A's mean rating for every shield scenario (rows: A's shields), filled cell by cell; null cells still playing. */
  matrix: (number | null)[][] | null;
}

/**
 * The 1v1 page's duel as the strong bot plays it: `BOT_DUEL_GAMES` games of the chosen scenario (with the player's
 * forced actions), then the eight other shield scenarios. Played again only when the duel itself changes.
 */
export function useBotDuel(
  a: Fighter | null,
  b: Fighter | null,
  opts: { buffMode: BuffMode; cmpTie: CmpTie; forced: SandboxOverride[]; usual?: [Fighter, Fighter] | null },
): BotDuelState {
  const key = a && b ? JSON.stringify([a, b, opts.buffMode, opts.cmpTie, opts.forced, opts.usual ?? null]) : null;
  // The matrix doesn't depend on the chosen shields, the CMP coin or the forced actions.
  const matrixKey = a && b ? JSON.stringify([{ ...a, shields: 0 }, { ...b, shields: 0 }, opts.buffMode, opts.usual ?? null]) : null;
  const latest = useRef({ a, b, opts });
  latest.current = { a, b, opts };

  const [main, setMain] = useState<{ key: string | null; duel: BotDuelResult | null; failed: boolean }>({ key: null, duel: null, failed: false });
  const [cells, setCells] = useState<{ key: string | null; m: (number | null)[][] }>({ key: null, m: [] });

  useEffect(() => {
    const { a: fa, b: fb, opts: o } = latest.current;
    if (!key || !fa || !fb) return;
    let cancelled = false;
    // A short pause, so that dragging a slider doesn't queue a duel per step.
    const timer = setTimeout(() => {
      runBotDuel(fa, fb, { games: BOT_DUEL_GAMES, seed: SEED, buffMode: o.buffMode, cmpTie: o.cmpTie, forced: o.forced, ...(o.usual ? { usual: o.usual } : {}) }).then(
        (duel) => !cancelled && setMain({ key, duel, failed: false }),
        (err: unknown) => !cancelled && (!(err instanceof Error) || err.message !== 'superseded') && setMain({ key, duel: null, failed: true }),
      );
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  useEffect(() => {
    const { a: fa, b: fb, opts: o } = latest.current;
    if (!matrixKey || !fa || !fb) return;
    let cancelled = false;
    const m: (number | null)[][] = [0, 1, 2].map(() => [null, null, null]);
    setCells({ key: matrixKey, m: m.map((r) => [...r]) });
    const run = async () => {
      // After the main duel has had its turn in the worker.
      await new Promise((r) => setTimeout(r, 400));
      for (let sa = 0; sa < 3; sa++) {
        for (let sb = 0; sb < 3; sb++) {
          if (cancelled) return;
          try {
            const d = await runBotDuel({ ...fa, shields: sa }, { ...fb, shields: sb }, { games: MATRIX_GAMES, seed: SEED, buffMode: o.buffMode, ...(o.usual ? { usual: o.usual } : {}) }, 'matrix');
            if (cancelled) return;
            m[sa]![sb] = d.mean;
            setCells({ key: matrixKey, m: m.map((r) => [...r]) });
          } catch {
            return;
          }
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [matrixKey]);

  const current = main.key === key;
  return {
    duel: current ? main.duel : null,
    loading: !!key && !current,
    failed: current && main.failed,
    matrix: cells.key === matrixKey && matrixKey ? cells.m : null,
  };
}
