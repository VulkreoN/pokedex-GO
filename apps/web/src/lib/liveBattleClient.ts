import {
  casualDecider,
  createLiveBattle,
  type BotTier,
  type BuffMode,
  type Fighter,
  type LiveBattleController,
  type LiveBattleSnapshot,
  type LivePlayerCommand,
  type WasmDeciderOptions,
} from '@mydexpogo/shared';
import type { LiveBotRequest, LiveBotResponse } from './liveBot.worker.js';

export interface LiveBattleClient {
  init(params: {
    teamA: Fighter[];
    teamB: Fighter[];
    shields: [number, number];
    buffMode: BuffMode;
    seed: number;
    difficulty?: BotTier;
    iters?: number;
    hidden?: WasmDeciderOptions['hidden'];
  }): Promise<{ snapshot: LiveBattleSnapshot; usingWasm: boolean }>;
  step(cmd: LivePlayerCommand): Promise<LiveBattleSnapshot>;
  answerShield(use: boolean): Promise<LiveBattleSnapshot>;
  chooseSwitch(toIndex: number): Promise<LiveBattleSnapshot>;
  dispose(): void;
}

/**
 * Off-main-thread live battle client backed by `liveBot.worker.ts` (Rust WASM bot for 1v1 & 3v3).
 * Falls back transparently to synchronous `createLiveBattle` when Web Workers are unavailable (e.g. unit tests).
 */
export function createLiveBattleClient(): LiveBattleClient {
  let worker: Worker | null = null;
  let fallback: LiveBattleController | null = null;
  let seq = 0;
  const pending = new Map<number, { resolve: (v: { snapshot: LiveBattleSnapshot; usingWasm: boolean }) => void; reject: (e: Error) => void }>();

  const ensureWorker = (): Worker | null => {
    if (worker) return worker;
    if (typeof Worker === 'undefined') return null;
    try {
      worker = new Worker(new URL('./liveBot.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (ev: MessageEvent<LiveBotResponse>) => {
        const msg = ev.data;
        const slot = pending.get(msg.id);
        if (!slot) return;
        pending.delete(msg.id);
        if (msg.ok) slot.resolve({ snapshot: msg.snapshot, usingWasm: msg.usingWasm });
        else slot.reject(new Error(msg.error));
      };
      worker.onerror = (err) => {
        const e = new Error(err.message || 'Live battle worker error');
        for (const p of pending.values()) p.reject(e);
        pending.clear();
      };
      return worker;
    } catch {
      worker = null;
      return null;
    }
  };

type LiveBotPayload = LiveBotRequest extends infer R ? (R extends LiveBotRequest ? Omit<R, 'id'> : never) : never;

  const call = (req: LiveBotPayload): Promise<{ snapshot: LiveBattleSnapshot; usingWasm: boolean }> => {
    const w = ensureWorker();
    if (!w) return Promise.reject(new Error('No worker'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      w.postMessage({ ...req, id } as LiveBotRequest);
    });
  };

  return {
    async init(params) {
      const w = ensureWorker();
      if (w) {
        fallback = null;
        return call({ kind: 'init', ...params });
      }
      fallback = createLiveBattle(params.teamA, params.teamB, {
        shields: params.shields,
        buffMode: params.buffMode,
        seed: params.seed,
        ...(params.difficulty === 'rival' ? { aiDecider: casualDecider(params.seed) } : {}),
      });
      return { snapshot: fallback.snapshot(), usingWasm: false };
    },
    async step(cmd) {
      if (fallback) return fallback.step(cmd);
      return (await call({ kind: 'step', cmd })).snapshot;
    },
    async answerShield(use) {
      if (fallback) return fallback.answerShield(use);
      return (await call({ kind: 'shield', use })).snapshot;
    },
    async chooseSwitch(toIndex) {
      if (fallback) return fallback.chooseSwitch(toIndex);
      return (await call({ kind: 'switch', toIndex })).snapshot;
    },
    dispose() {
      for (const p of pending.values()) p.reject(new Error('Disposed'));
      pending.clear();
      if (worker) {
        worker.terminate();
        worker = null;
      }
      fallback = null;
    },
  };
}
