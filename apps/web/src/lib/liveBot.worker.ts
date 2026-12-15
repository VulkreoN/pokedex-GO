/// <reference lib="webworker" />
import {
  createLiveBattle,
  tieredWasmDecider,
  type BotTier,
  type BuffMode,
  type Fighter,
  type LiveBattleController,
  type LiveBattleSnapshot,
  type LivePlayerCommand,
  type PvpBot,
  type WasmDeciderOptions,
} from '@mydexpogo/shared';
import { SITE_BOT_ITERS, loadPvpBot } from './pvpBot.js';

/**
 * Dedicated Web Worker running interactive Player-vs-AI live battles (`createLiveBattle` + Rust WASM bot)
 * off the main thread so taps, animations, and 60 fps full-screen rendering never stutter on mobile or desktop.
 * Supports 1v1, 2v2, and 3v3 seamlessly by padding teams to 3 slots for the WASM engine (matching `botDuel`).
 */
export type LiveBotRequest =
  | {
      id: number;
      kind: 'init';
      teamA: Fighter[];
      teamB: Fighter[];
      shields: [number, number];
      buffMode: BuffMode;
      seed: number;
      /** Difficulty tier (rival = easy casual, veteran = solid Rust AI, legend = max Rust AI). */
      difficulty?: BotTier;
      /** Lower default iterations on 1v1/3v3 live play keep every turn well under 40 ms while still playing strongly. */
      iters?: number;
      hidden?: WasmDeciderOptions['hidden'];
    }
  | { id: number; kind: 'step'; cmd: LivePlayerCommand }
  | { id: number; kind: 'shield'; use: boolean }
  | { id: number; kind: 'switch'; toIndex: number };

export type LiveBotResponse =
  | { id: number; ok: true; snapshot: LiveBattleSnapshot; usingWasm: boolean }
  | { id: number; ok: false; error: string };

let ctrl: LiveBattleController | null = null;
let usingWasm = false;

const pad3 = (t: Fighter[]): Fighter[] => [t[0]!, t[1] ?? t[0]!, t[2] ?? t[0]!];

self.onmessage = async (event: MessageEvent<LiveBotRequest>) => {
  const req = event.data;
  try {
    if (req.kind === 'init') {
      const tier: BotTier = req.difficulty ?? 'legend';
      let bot: PvpBot | null = null;
      if (tier !== 'rival') {
        try {
          const raw = await loadPvpBot();
          bot = { ...raw, loadTeams: (ta, tb) => raw.loadTeams(pad3(ta), pad3(tb)) };
          bot.loadTeams(req.hidden?.assumed?.[1] ?? req.teamA, req.teamB);
        } catch {
          bot = null;
        }
      }
      usingWasm = bot !== null;
      const aiDecider = tieredWasmDecider(bot, tier, {
        ...(req.iters !== undefined && req.iters > 0 ? { iters: req.iters } : tier === 'legend' ? { iters: Math.min(SITE_BOT_ITERS, 1024) } : {}),
        buffMode: req.buffMode,
        seed: req.seed,
        ...(req.hidden ? { hidden: req.hidden } : {}),
      });
      ctrl = createLiveBattle(req.teamA, req.teamB, {
        shields: req.shields,
        buffMode: req.buffMode,
        seed: req.seed,
        ...(aiDecider ? { aiDecider } : {}),
      });
      const msg: LiveBotResponse = { id: req.id, ok: true, snapshot: ctrl.snapshot(), usingWasm };
      self.postMessage(msg);
      return;
    }

    if (!ctrl) {
      self.postMessage({ id: req.id, ok: false, error: 'Live battle not initialized' } satisfies LiveBotResponse);
      return;
    }

    let snapshot: LiveBattleSnapshot;
    if (req.kind === 'step') snapshot = ctrl.step(req.cmd);
    else if (req.kind === 'shield') snapshot = ctrl.answerShield(req.use);
    else snapshot = ctrl.chooseSwitch(req.toIndex);

    self.postMessage({ id: req.id, ok: true, snapshot, usingWasm } satisfies LiveBotResponse);
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies LiveBotResponse);
  }
};
