import { useEffect, useRef, useState } from 'react';
import { simulateTeam, type BuffMode, type Fighter, type TeamBattleResult } from '@mydexpogo/shared';
import type { BotBattleRequest, BotBattleResponse } from './botBattle.worker.js';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { resolve: (r: TeamBattleResult) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./botBattle.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<BotBattleResponse>) => {
      const w = waiting.get(ev.data.id);
      if (!w) return;
      waiting.delete(ev.data.id);
      if ('result' in ev.data) w.resolve(ev.data.result);
      else w.reject(new Error(ev.data.error));
    };
    worker.onerror = () => {
      for (const w of waiting.values()) w.reject(new Error('Worker error'));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

export interface BotBattleOptions {
  shields?: [number, number];
  buffMode?: BuffMode;
  /** Which sides the strong bot plays (default both); the built-in rules play the others. */
  bot?: [boolean, boolean];
  seed?: number;
  /** Hidden information: each side only knows the other's Pokémon once seen, and guesses the rest among `pools[side]`. */
  hidden?: { pools: [Fighter[], Fighter[]]; weights?: [number[], number[]] };
}

/**
 * A 3v3 played by the strong bot (the Rust MCTS in WebAssembly) in a web worker. It needs three Pokémon a side; with
 * fewer, no workers or any failure, the battle is played by the built-in rules instead, so a battle always comes back.
 */
export async function runBotBattle(teamA: Fighter[], teamB: Fighter[], opts: BotBattleOptions = {}): Promise<{ result: TeamBattleResult; bot: boolean }> {
  const shields = opts.shields ?? [2, 2];
  const buffMode = opts.buffMode ?? 'guaranteed';
  const fallback = () => ({ result: simulateTeam(teamA, teamB, { shields, buffMode }), bot: false });
  if (teamA.length !== 3 || teamB.length !== 3 || typeof Worker === 'undefined') return fallback();
  try {
    const id = ++seq;
    const req: BotBattleRequest = {
      id,
      teamA,
      teamB,
      shields,
      buffMode,
      bot: opts.bot ?? [true, true],
      seed: opts.seed ?? Math.floor(Math.random() * 1e9),
      ...(opts.hidden ? { hidden: opts.hidden } : {}),
    };
    const result = await new Promise<TeamBattleResult>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      getWorker().postMessage(req);
    });
    return { result, bot: true };
  } catch {
    return fallback();
  }
}

const signature = (team: Fighter[]) =>
  team
    .map((f) =>
      [f.name, f.shadow ? 1 : 0, f.level, f.iv?.atk, f.iv?.def, f.iv?.sta, f.fast.id, f.charged.map((c) => c.id).join('+'), f.atk.toFixed(3), f.def.toFixed(3), f.hp, f.startHp ?? '', f.startEnergy ?? ''].join('|'),
    )
    .join(';');

/**
 * `runBotBattle` for a component: the battle of these teams, re-played only when what they are changes (callers
 * often rebuild equal arrays on every render, so the arrays themselves can't be the trigger).
 */
export function useBotBattle(
  teamA: Fighter[] | null,
  teamB: Fighter[] | null,
  shields: [number, number],
  buffMode: BuffMode,
  hidden?: BotBattleOptions['hidden'],
) {
  const [state, setState] = useState<{ result: TeamBattleResult | null; loading: boolean; bot: boolean }>({ result: null, loading: false, bot: false });
  const key = teamA?.length && teamB?.length
    ? `${signature(teamA)}#${signature(teamB)}#${shields.join(',')}#${buffMode}#${hidden ? hidden.pools.map((p) => p.length).join(',') : 'open'}`
    : null;
  const latest = useRef({ teamA, teamB, shields, buffMode, hidden });
  latest.current = { teamA, teamB, shields, buffMode, hidden };
  useEffect(() => {
    const { teamA: a, teamB: b, shields: sh, buffMode: bm, hidden: hd } = latest.current;
    if (!key || !a || !b) {
      setState({ result: null, loading: false, bot: false });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    // A fixed seed: the same battle comes back when nothing changed.
    void runBotBattle(a, b, { shields: sh, buffMode: bm, seed: 2026, ...(hd ? { hidden: hd } : {}) }).then(({ result, bot }) => {
      if (!cancelled) setState({ result, loading: false, bot });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return state;
}
