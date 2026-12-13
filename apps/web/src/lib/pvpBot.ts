import botUrl from '../../../../packages/shared/src/data/pvpBot.wasm?url';
import { PVP_POLICY_WEIGHTS, PVP_VALUE_V2_WEIGHTS, instantiatePvpBot, type PvpBot } from '@mydexpogo/shared';

/**
 * The strong bot (the Rust MCTS built as WebAssembly, ~160 KB), fetched and started once per page or worker, with the
 * 3v3 value net and the policy net loaded. One instance plays one battle at a time (`loadTeams` sets its six fighters).
 */
let bot: Promise<PvpBot> | null = null;

export function loadPvpBot(): Promise<PvpBot> {
  bot ??= fetch(botUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then((bytes) => instantiatePvpBot(bytes))
    .then((b) => {
      b.loadNet(JSON.stringify(PVP_VALUE_V2_WEIGHTS));
      b.loadPolicy(JSON.stringify(PVP_POLICY_WEIGHTS));
      return b;
    })
    .catch((err: unknown) => {
      bot = null;
      throw err;
    });
  return bot;
}

/** MCTS iterations per decision on the site: about half a second for a whole 3v3 played by both sides. */
export const SITE_BOT_ITERS = 2048;
