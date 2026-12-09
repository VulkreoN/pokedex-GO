/**
 * The strong bot (Rust MCTS as WebAssembly, `pnpm rust:wasm`) against the simulator's simple bot in Great League 3v3:
 * win rate and time per battle at a given number of MCTS iterations per decision.
 *
 *   pnpm --filter @mydexpogo/api exec tsx ../../scripts/bench-wasm-bot.ts [iterations=512]
 *
 * Needs the PvPoke cache of `pnpm bench:pvpoke` (gamemaster and Great League rankings).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PVP_NN_WEIGHTS } from '../packages/shared/src/data/pvpNnWeights.js';
import { buildFighter, defaultIvs, instantiatePvpBot, megaLevelOf, simulateTeam, wasmDecider, type PvpokeMove, type PvpokeSpecies } from '../packages/shared/src/index.js';
const D = join(tmpdir(), 'mydexpogo-pvpoke-bench');
const species = JSON.parse(readFileSync(join(D, 'gamemaster_pokemon.json'), 'utf8')) as PvpokeSpecies[];
const moves = new Map((JSON.parse(readFileSync(join(D, 'gamemaster_moves.json'), 'utf8')) as PvpokeMove[]).map((m) => [m.moveId, m]));
const ranks = JSON.parse(readFileSync(join(D, 'rankings_all_overall_rankings-1500.json'), 'utf8')) as { speciesId: string; moveset: string[] }[];
const cpm = (JSON.parse(readFileSync('../../packages/data/dist/pokedex.json', 'utf8')) as { pvp: { cpm: number[] } }).pvp.cpm;
const byId = new Map(species.map((s) => [s.speciesId, s]));
const mk = (r: { speciesId: string; moveset: string[] }) => {
  const sp = byId.get(r.speciesId)!;
  const [l, a, d, s] = defaultIvs(sp, 1500, cpm);
  return buildFighter({ species: sp, byId, moves, cpm, iv: { atk: a, def: d, sta: s }, level: l, fast: r.moveset[0]!, charged: r.moveset.slice(1, megaLevelOf(sp) > 0 ? 4 : 3), shields: 2, bait: true, strategy: 'optimal' })!;
};
const iters = Number(process.argv[2] ?? 512);
void (async () => {
const bot = await instantiatePvpBot(readFileSync('../../packages/shared/src/data/pvpBot.wasm'));
bot.loadNet(JSON.stringify(PVP_NN_WEIGHTS));
let seed = 7;
const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed % n);
let botWins = 0, games = 0, ms = 0;
for (let g = 0; g < 200; g++) {
  const pick = () => { const out: number[] = []; while (out.length < 3) { const x = rand(40); if (!out.includes(x)) out.push(x); } return out.map((i) => mk(ranks[i]!)); };
  const ta = pick(), tb = pick();
  bot.loadTeams(ta, tb);
  const botSide = (g % 2) as 0 | 1;
  const d = wasmDecider(bot, { iters, seed: g });
  const t0 = performance.now();
  const res = simulateTeam(ta, tb, { recordFrames: false, deciders: botSide === 0 ? [d, undefined] : [undefined, d] });
  ms += performance.now() - t0;
  games++;
  if (res.winner === botSide) botWins++;
  else if (res.winner === null) botWins += 0.5;
}
console.log(`MCTS${iters} wide (wasm) vs simple bot: ${(100 * botWins / games).toFixed(0)} % over ${games} battles, ${(ms / games).toFixed(0)} ms per battle`);
})();
