/**
 * Real WebAssembly (`pvpBot.wasm`) benchmark in Node/V8:
 *  1. Measures wall-clock ms/decision and win rate of PUCT (with `PVP_POLICY_WEIGHTS`) vs plain UCB
 *     in Great League 3v3 with `wide = true` (the real site setting), including equal-time comparison!
 *  2. Also benchmarks strong bot vs simple bot and `buffMode: 'random'` sanity check.
 *
 *   pnpm --filter @mydexpogo/api exec tsx ../../scripts/bench-wasm-bot.ts [iters=512] [pairs=30]
 *
 * Needs the PvPoke cache of `pnpm bench:pvpoke` (gamemaster and Great League rankings).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PVP_VALUE_V2_WEIGHTS } from '../packages/shared/src/data/pvpValueV2Weights.js';
import { PVP_POLICY_WEIGHTS } from '../packages/shared/src/data/pvpPolicyWeights.js';
import {
  buildFighter,
  defaultIvs,
  instantiatePvpBot,
  megaLevelOf,
  simulateTeam,
  wasmDecider,
  type BuffMode,
  type Fighter,
  type PvpokeMove,
  type PvpokeSpecies,
} from '../packages/shared/src/index.js';

const D = join(tmpdir(), 'mydexpogo-pvpoke-bench');
const species = JSON.parse(readFileSync(join(D, 'gamemaster_pokemon.json'), 'utf8')) as PvpokeSpecies[];
const moves = new Map((JSON.parse(readFileSync(join(D, 'gamemaster_moves.json'), 'utf8')) as PvpokeMove[]).map((m) => [m.moveId, m]));
const ranks = JSON.parse(readFileSync(join(D, 'rankings_all_overall_rankings-1500.json'), 'utf8')) as { speciesId: string; moveset: string[] }[];
const cpm = (JSON.parse(readFileSync('../../packages/data/dist/pokedex.json', 'utf8')) as { pvp: { cpm: number[] } }).pvp.cpm;
const byId = new Map(species.map((s) => [s.speciesId, s]));
const mk = (r: { speciesId: string; moveset: string[] }) => {
  const sp = byId.get(r.speciesId)!;
  const [l, a, d, s] = defaultIvs(sp, 1500, cpm);
  return buildFighter({
    species: sp,
    byId,
    moves,
    cpm,
    iv: { atk: a, def: d, sta: s },
    level: l,
    fast: r.moveset[0]!,
    charged: r.moveset.slice(1, megaLevelOf(sp) > 0 ? 4 : 3),
    shields: 2,
    bait: true,
    strategy: 'optimal',
  })!;
};

const iters = Number(process.argv[2] ?? 512);
const pairs = Number(process.argv[3] ?? 30);
const wasmBytes = readFileSync('../../packages/shared/src/data/pvpBot.wasm');

async function makeBot(withPolicy: boolean) {
  const bot = await instantiatePvpBot(wasmBytes);
  bot.loadNet(JSON.stringify(PVP_VALUE_V2_WEIGHTS));
  if (withPolicy) bot.loadPolicy(JSON.stringify(PVP_POLICY_WEIGHTS));
  return bot;
}

function drawTeams(count: number): [Fighter[], Fighter[]][] {
  let seed = 2026_9999;
  const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed % n);
  const pick = () => {
    const out: number[] = [];
    while (out.length < 3) {
      const x = rand(60);
      if (!out.includes(x)) out.push(x);
    }
    return out.map((i) => mk(ranks[i]!));
  };
  return Array.from({ length: count }, () => [pick(), pick()]);
}

async function benchHeadToHead(label: string, teams: [Fighter[], Fighter[]][], itersA: number, polA: boolean, itersB: number, polB: boolean, buffMode: BuffMode = 'guaranteed') {
  const botA = await makeBot(polA);
  const botB = await makeBot(polB);
  let msA = 0;
  let msB = 0;
  let decA = 0;
  let decB = 0;
  const pairScores: number[] = [];

  for (let g = 0; g < teams.length; g++) {
    const [ta, tb] = teams[g]!;
    let pairScore = 0;
    for (const aSide of [0, 1] as const) {
      botA.loadTeams(ta, tb);
      botB.loadTeams(ta, tb);
      const rawA = wasmDecider(botA, { iters: itersA, wide: true, buffMode, seed: g * 17 + aSide });
      const rawB = wasmDecider(botB, { iters: itersB, wide: true, buffMode, seed: g * 17 + aSide + 1000 });
      const timed = (d: typeof rawA, isA: boolean): typeof rawA => ({
        turn: (v, s) => {
          const t0 = performance.now();
          const r = d.turn(v, s);
          const dt = performance.now() - t0;
          if (isA) { msA += dt; decA++; } else { msB += dt; decB++; }
          return r;
        },
        shield: (v, s, m, e, c) => {
          const t0 = performance.now();
          const r = d.shield(v, s, m, e, c);
          const dt = performance.now() - t0;
          if (isA) { msA += dt; decA++; } else { msB += dt; decB++; }
          return r;
        },
        forced: (v, s) => {
          const t0 = performance.now();
          const r = d.forced(v, s);
          const dt = performance.now() - t0;
          if (isA) { msA += dt; decA++; } else { msB += dt; decB++; }
          return r;
        },
      });
      const dA = timed(rawA, true);
      const dB = timed(rawB, false);
      const res = simulateTeam(ta, tb, {
        recordFrames: false,
        buffMode,
        seed: g * 31 + aSide,
        deciders: aSide === 0 ? [dA, dB] : [dB, dA],
      });
      pairScore += (res.winner === aSide ? 1 : res.winner === null ? 0.5 : 0) / 2;
    }
    pairScores.push(pairScore);
  }
  const n = pairScores.length;
  const mean = pairScores.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(pairScores.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1));
  const ci = (196 * sd) / Math.sqrt(n);
  console.log(
    `${label}: ${(100 * mean).toFixed(1)} % ± ${ci.toFixed(1)} (${n} pairs × 2) | A ${(msA / Math.max(1, decA)).toFixed(2)} ms/dec (${msA.toFixed(0)} ms), B ${(msB / Math.max(1, decB)).toFixed(2)} ms/dec (${msB.toFixed(0)} ms) | time ratio ${(msA / Math.max(1, msB)).toFixed(2)}×`,
  );
  return { mean, msPerDecA: msA / Math.max(1, decA), msPerDecB: msB / Math.max(1, decB) };
}

void (async () => {
  const teams = drawTeams(pairs);
  console.log(`=== Real WebAssembly Benchmark (pvpBot.wasm, wide=true, GL top-60, ${pairs} mirrored pairs) ===`);
  const eqSims = await benchHeadToHead(`PUCT(${iters}) vs UCB(${iters}) [equal sims]`, teams, iters, true, iters, false);
  // Adjust UCB budget to match PUCT's real WASM wall-clock time!
  const ratio = eqSims.msPerDecA / Math.max(1e-6, eqSims.msPerDecB);
  const ucbEqIters = Math.max(32, Math.round(iters * ratio));
  if (Math.abs(ucbEqIters - iters) >= 16) {
    await benchHeadToHead(`PUCT(${iters}) vs UCB(${ucbEqIters}) [WASM equal time]`, teams, iters, true, ucbEqIters, false);
  }
  await benchHeadToHead(`PUCT(${iters}, random buffs) vs UCB(${iters}, random buffs)`, teams.slice(0, Math.min(15, pairs)), iters, true, iters, false, 'random');
})();
