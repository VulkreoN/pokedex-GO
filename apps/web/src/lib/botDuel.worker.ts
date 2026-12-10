/// <reference lib="webworker" />
import { botDuel, type BotDuelOptions, type BotDuelResult, type Fighter } from '@mydexpogo/shared';
import { SITE_BOT_ITERS, loadPvpBot } from './pvpBot.js';

/** A 1v1 played several times by the strong bot on both sides (`botDuel`), off the main thread. */
export interface BotDuelRequest {
  id: number;
  a: Fighter;
  b: Fighter;
  opts: BotDuelOptions;
}

export type BotDuelResponse = { id: number; duel: BotDuelResult } | { id: number; error: string };

self.onmessage = async (event: MessageEvent<BotDuelRequest>) => {
  const { id, a, b, opts } = event.data;
  try {
    const bot = await loadPvpBot();
    const msg: BotDuelResponse = { id, duel: botDuel(bot, a, b, { iters: SITE_BOT_ITERS, ...opts }) };
    self.postMessage(msg);
  } catch (err) {
    const msg: BotDuelResponse = { id, error: err instanceof Error ? err.message : String(err) };
    self.postMessage(msg);
  }
};
