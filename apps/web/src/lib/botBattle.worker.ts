/// <reference lib="webworker" />
import { simulateTeam, wasmDecider, type BuffMode, type Fighter, type TeamBattleResult } from '@mydexpogo/shared';
import { SITE_BOT_ITERS, loadPvpBot } from './pvpBot.js';

/** A 3v3 played by the strong bot for the sides in `bot` (the built-in rules play the others), off the main thread. */
export interface BotBattleRequest {
  id: number;
  teamA: Fighter[];
  teamB: Fighter[];
  shields: [number, number];
  buffMode: BuffMode;
  bot: [boolean, boolean];
  seed: number;
  /** Hidden information: each side guesses the other's unseen Pokémon among `pools[side]` (see `wasmDecider`). */
  hidden?: { pools: [Fighter[], Fighter[]]; weights?: [number[], number[]] };
}

export type BotBattleResponse = { id: number; result: TeamBattleResult } | { id: number; error: string };

self.onmessage = async (event: MessageEvent<BotBattleRequest>) => {
  const req = event.data;
  try {
    const bot = await loadPvpBot();
    bot.loadTeams(req.teamA, req.teamB);
    const d = wasmDecider(bot, { iters: SITE_BOT_ITERS, seed: req.seed, buffMode: req.buffMode, ...(req.hidden ? { hidden: req.hidden } : {}) });
    const result = simulateTeam(req.teamA, req.teamB, {
      shields: req.shields,
      buffMode: req.buffMode,
      seed: req.seed,
      deciders: [req.bot[0] ? d : undefined, req.bot[1] ? d : undefined],
    });
    const msg: BotBattleResponse = { id: req.id, result };
    self.postMessage(msg);
  } catch (err) {
    const msg: BotBattleResponse = { id: req.id, error: err instanceof Error ? err.message : String(err) };
    self.postMessage(msg);
  }
};
