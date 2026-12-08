/**
 * Lightweight AlphaZero 3v3 Value Network inference (`32 -> 48 (ReLU) -> 24 (ReLU) -> 1 (sigmoid)`).
 * Mirrors `tools/pvp-rust/src/features.rs` and `tools/pvp-rust/src/nn.rs` feature-for-feature,
 * enforcing strict anti-symmetry: `predict(swap(A, B)) === 1 - predict(A, B)`.
 *
 * Weights are trained offline on multi-core Apple Silicon via iterative DUCT/PUCT self-play + Adam
 * and shipped as a compact ~12 KB pure JSON artifact (`./data/pvpNnWeights.json`) — zero WASM/runtime deps!
 */
import { damage, rawCmpAtk, type SideState } from './battle.js';
import { SWITCH_COOLDOWN_TURNS } from './battleTeam.js';

export const NN_FEATURES = 32;

export interface PvpNnWeights {
  schema: number;
  arch: [number, number, number, number];
  trainedAt: string;
  generations: number;
  games: number;
  positions: number;
  arenaWinPct: number;
  eloGain: number;
  blendAlpha: number;
  valBce: number;
  w1: number[];
  b1: number[];
  w2: number[];
  b2: number[];
  w3: number[];
  b3: number;
}

export interface PvpMeta3v3Entry {
  id: string;
  rank: number;
  pvpokeRank: number;
  delta: number;
  wr: number;
  leadWr: number;
  backWr: number;
  avgRating: number;
  games: number;
  partners: string[];
}

export interface PvpMeta3v3Data {
  schema: number;
  generatedAt: string;
  gamesPerLeague: number;
  totalGames: number;
  /** Sampling distribution used to generate the dataset (`zipf+spice` or `uniform`). */
  sampling?: string;
  /** Zipf exponent on PvPoke rank when `sampling === 'zipf+spice'`. */
  zipfAlpha?: number;
  /** Fraction of slots drawn uniformly across the entire playable pool (e.g. `0.2` = 20% spice picks). */
  spiceRatio?: number;
  /** Battle rollout policy (`alphazero-1ply+nash-bait` or `optimal-timing+nash-bait`). */
  policy?: string;
  poolSizes: {
    great: number;
    ultra: number;
    master: number;
  };
  leagues: {
    great: PvpMeta3v3Entry[];
    ultra: PvpMeta3v3Entry[];
    master: PvpMeta3v3Entry[];
  };
}

export interface NnTrainerView {
  team: SideState[];
  active: number;
  shields: number;
  switchCd: number;
}

function hasDisguise(s: SideState): boolean {
  const c = s.f.forms && s.f.form ? s.f.forms[s.f.form]?.change : undefined;
  return !!(c?.protect && c.trigger === 'charged_move_damage');
}

function isGulpArmed(s: SideState): boolean {
  return s.f.form === 'cramorant_gulping' || s.f.form === 'cramorant_gorging';
}

/** Exact mirror of Rust `static_matchup()` (`-1..+1`). */
export function nnStaticMatchup(me: SideState, op: SideState, myShields: number, opShields: number): number {
  if (me.hp <= 0) return -1;
  if (op.hp <= 0) return 1;
  const mft = Math.max(1, me.f.fast.turns);
  const oft = Math.max(1, op.f.fast.turns);
  const myFastDpt = damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast) / mft;
  const opFastDpt = damage(op.f, op.atkStage, me.f, me.defStage, op.f.fast) / oft;
  const myEpt = me.f.fast.energyGain / mft;
  const opEpt = op.f.fast.energyGain / oft;

  let myBestDpe = 0;
  for (const c of me.f.charged) {
    const d = damage(me.f, me.atkStage, op.f, op.defStage, c) / Math.max(1, c.energy);
    if (d > myBestDpe) myBestDpe = d;
  }
  let opBestDpe = 0;
  for (const c of op.f.charged) {
    const d = damage(op.f, op.atkStage, me.f, me.defStage, c) / Math.max(1, c.energy);
    if (d > opBestDpe) opBestDpe = d;
  }

  const ssMe = opShields === 0 ? 1.0 : opShields === 1 ? 0.65 : 0.45;
  const ssOp = myShields === 0 ? 1.0 : myShields === 1 ? 0.65 : 0.45;
  const myDps = myFastDpt + myEpt * myBestDpe * ssMe;
  const opDps = opFastDpt + opEpt * opBestDpe * ssOp;

  const myBurst = Math.min(op.hp, me.energy * myBestDpe * (opShields === 0 ? 0.85 : 0.35));
  const opBurst = Math.min(me.hp, op.energy * opBestDpe * (myShields === 0 ? 0.85 : 0.35));
  const tKillOp = Math.max(1, (op.hp - myBurst) / Math.max(0.25, myDps));
  const tKillMe = Math.max(1, (me.hp - opBurst) / Math.max(0.25, opDps));
  return (tKillMe - tKillOp) / (tKillMe + tKillOp);
}

/** Encode a 3v3 battle state into the exact 32 normalized `Float32` features trained by `tools/pvp-rust`. */
export function encode3v3Features(t0: NnTrainerView, t1: NnTrainerView, turn: number): Float32Array {
  const a0 = t0.team[t0.active]!;
  const a1 = t1.team[t1.active]!;

  let alive0 = 0;
  let hp0 = 0;
  let max0 = 0;
  let bestBenchHp0 = 0;
  let benchE0 = 0;
  for (let i = 0; i < t0.team.length; i++) {
    const m = t0.team[i]!;
    if (m.hp > 0) alive0++;
    hp0 += m.hp;
    max0 += m.hpMax;
    if (i !== t0.active && m.hp > 0) {
      const f = m.hp / Math.max(1, m.hpMax);
      if (f > bestBenchHp0) bestBenchHp0 = f;
      benchE0 += m.energy;
    }
  }

  let alive1 = 0;
  let hp1 = 0;
  let max1 = 0;
  let bestBenchHp1 = 0;
  let benchE1 = 0;
  for (let i = 0; i < t1.team.length; i++) {
    const m = t1.team[i]!;
    if (m.hp > 0) alive1++;
    hp1 += m.hp;
    max1 += m.hpMax;
    if (i !== t1.active && m.hp > 0) {
      const f = m.hp / Math.max(1, m.hpMax);
      if (f > bestBenchHp1) bestBenchHp1 = f;
      benchE1 += m.energy;
    }
  }

  const hpFrac0 = hp0 / Math.max(1, max0);
  const hpFrac1 = hp1 / Math.max(1, max1);
  const actHp0 = a0.hp / Math.max(1, a0.hpMax);
  const actHp1 = a1.hp / Math.max(1, a1.hpMax);
  const actMu = nnStaticMatchup(a0, a1, t0.shields, t1.shields);

  let bestAVsActB = -1;
  let bestBVsActA = -1;
  let sumMat = 0;
  let cntMat = 0;
  let bestBenchMu0 = -1;
  let bestBenchMu1 = -1;

  for (let i = 0; i < t0.team.length; i++) {
    const m0 = t0.team[i]!;
    if (m0.hp <= 0) continue;
    const va = nnStaticMatchup(m0, a1, t0.shields, t1.shields);
    if (va > bestAVsActB) bestAVsActB = va;
    let rSum = 0;
    let rCnt = 0;
    for (let j = 0; j < t1.team.length; j++) {
      const m1 = t1.team[j]!;
      if (m1.hp <= 0) continue;
      const mu = nnStaticMatchup(m0, m1, Math.min(1, t0.shields), Math.min(1, t1.shields));
      sumMat += mu;
      cntMat++;
      rSum += mu;
      rCnt++;
    }
    if (i !== t0.active && rCnt > 0) {
      const avg = rSum / rCnt;
      if (avg > bestBenchMu0) bestBenchMu0 = avg;
    }
  }
  for (let j = 0; j < t1.team.length; j++) {
    const m1 = t1.team[j]!;
    if (m1.hp <= 0) continue;
    const vb = nnStaticMatchup(m1, a0, t1.shields, t0.shields);
    if (vb > bestBVsActA) bestBVsActA = vb;
    if (j !== t1.active) {
      let rSum = 0;
      let rCnt = 0;
      for (let i = 0; i < t0.team.length; i++) {
        const m0 = t0.team[i]!;
        if (m0.hp <= 0) continue;
        rSum += nnStaticMatchup(m1, m0, Math.min(1, t1.shields), Math.min(1, t0.shields));
        rCnt++;
      }
      if (rCnt > 0) {
        const avg = rSum / rCnt;
        if (avg > bestBenchMu1) bestBenchMu1 = avg;
      }
    }
  }
  if (bestBenchMu0 < -0.999 && alive0 <= 1) bestBenchMu0 = actMu;
  if (bestBenchMu1 < -0.999 && alive1 <= 1) bestBenchMu1 = -actMu;

  const sw0 = t0.switchCd === 0 ? 1 : -t0.switchCd / SWITCH_COOLDOWN_TURNS;
  const sw1 = t1.switchCd === 0 ? 1 : -t1.switchCd / SWITCH_COOLDOWN_TURNS;
  const lock0 = t0.switchCd > 15 && actMu < 0 ? actMu * (t0.switchCd / SWITCH_COOLDOWN_TURNS) : 0;
  const lock1 = t1.switchCd > 15 && actMu > 0 ? -actMu * (t1.switchCd / SWITCH_COOLDOWN_TURNS) : 0;

  const canKo0 =
    a0.hp > 0 &&
    a1.hp > 0 &&
    a0.f.charged.some((c) => c.energy <= a0.energy && damage(a0.f, a0.atkStage, a1.f, a1.defStage, c) >= a1.hp)
      ? t1.shields === 0 && !hasDisguise(a1)
        ? 1
        : 0.4
      : 0;
  const canKo1 =
    a1.hp > 0 &&
    a0.hp > 0 &&
    a1.f.charged.some((c) => c.energy <= a1.energy && damage(a1.f, a1.atkStage, a0.f, a0.defStage, c) >= a0.hp)
      ? t0.shields === 0 && !hasDisguise(a0)
        ? 1
        : 0.4
      : 0;

  const ca = rawCmpAtk(a0.f);
  const cb = rawCmpAtk(a1.f);
  const cmpAdv = Math.abs(ca - cb) < 1e-6 ? 0 : ca > cb ? 1 : -1;
  const form0 = hasDisguise(a0) ? 1 : isGulpArmed(a0) ? 0.65 : 0;
  const form1 = hasDisguise(a1) ? 1 : isGulpArmed(a1) ? 0.65 : 0;
  const shAdv0 = Math.max(0, (t0.shields - t1.shields) * 0.5);
  const shAdv1 = Math.max(0, (t1.shields - t0.shields) * 0.5);

  const out = new Float32Array(NN_FEATURES);
  out[0] = (alive0 - alive1) / 3;
  out[1] = hpFrac0 - hpFrac1;
  out[2] = actHp0;
  out[3] = actHp1;
  out[4] = bestBenchHp0;
  out[5] = bestBenchHp1;
  out[6] = (t0.shields - t1.shields) / 2;
  out[7] = t0.shields / 2;
  out[8] = t1.shields / 2;
  out[9] = a0.energy / 100;
  out[10] = a1.energy / 100;
  out[11] = Math.min(1, benchE0 / 200);
  out[12] = Math.min(1, benchE1 / 200);
  out[13] = sw0;
  out[14] = sw1;
  out[15] = a0.atkStage / 4;
  out[16] = a0.defStage / 4;
  out[17] = a1.atkStage / 4;
  out[18] = a1.defStage / 4;
  out[19] = actMu;
  out[20] = (bestAVsActB - bestBVsActA) * 0.5;
  out[21] = lock0;
  out[22] = lock1;
  out[23] = cntMat > 0 ? sumMat / cntMat : 0;
  out[24] = bestBenchMu0 * (0.5 + 0.5 * shAdv0);
  out[25] = bestBenchMu1 * (0.5 + 0.5 * shAdv1);
  out[26] = canKo0;
  out[27] = canKo1;
  out[28] = cmpAdv;
  out[29] = Math.min(1, turn / 240);
  out[30] = form0;
  out[31] = form1;
  return out;
}

/** Swap Side A & Side B inside an encoded feature vector (exact inverse). */
export function swap3v3Features(x: ArrayLike<number>): Float32Array {
  const s = new Float32Array(NN_FEATURES);
  s[0] = -x[0]!;
  s[1] = -x[1]!;
  s[2] = x[3]!;
  s[3] = x[2]!;
  s[4] = x[5]!;
  s[5] = x[4]!;
  s[6] = -x[6]!;
  s[7] = x[8]!;
  s[8] = x[7]!;
  s[9] = x[10]!;
  s[10] = x[9]!;
  s[11] = x[12]!;
  s[12] = x[11]!;
  s[13] = x[14]!;
  s[14] = x[13]!;
  s[15] = x[17]!;
  s[16] = x[18]!;
  s[17] = x[15]!;
  s[18] = x[16]!;
  s[19] = -x[19]!;
  s[20] = -x[20]!;
  s[21] = x[22]!;
  s[22] = x[21]!;
  s[23] = -x[23]!;
  s[24] = x[25]!;
  s[25] = x[24]!;
  s[26] = x[27]!;
  s[27] = x[26]!;
  s[28] = -x[28]!;
  s[29] = x[29]!;
  s[30] = x[31]!;
  s[31] = x[30]!;
  return s;
}

function forwardRaw(net: PvpNnWeights, x: ArrayLike<number>): number {
  const [nIn, h1, h2] = net.arch;
  const { w1, b1, w2, b2, w3, b3 } = net;
  const a1 = new Float32Array(h1);
  for (let i = 0; i < h1; i++) {
    const off = i * nIn;
    let sum = b1[i]!;
    for (let j = 0; j < nIn; j++) sum += w1[off + j]! * x[j]!;
    a1[i] = sum > 0 ? sum : 0;
  }
  const a2 = new Float32Array(h2);
  for (let i = 0; i < h2; i++) {
    const off = i * h1;
    let sum = b2[i]!;
    for (let j = 0; j < h1; j++) sum += w2[off + j]! * a1[j]!;
    a2[i] = sum > 0 ? sum : 0;
  }
  let logit = b3;
  for (let i = 0; i < h2; i++) logit += w3[i]! * a2[i]!;
  const clamped = logit < -12 ? -12 : logit > 12 ? 12 : logit;
  return 1 / (1 + Math.exp(-clamped));
}

/** Strictly anti-symmetric AlphaZero value prediction in `(0, 1)`: `V(B, A) === 1 - V(A, B)`. */
export function predict3v3Value(net: PvpNnWeights, x: ArrayLike<number>): number {
  const p = forwardRaw(net, x);
  const q = forwardRaw(net, swap3v3Features(x));
  return 0.5 * (p + (1 - q));
}

/**
 * Exact Regret-Matching Nash equilibrium solver for any `M × N` zero-sum payoff matrix
 * (used for Show 6 `20×20` trio Pick-3 game-theory equilibrium right in the browser!).
 */
export function solveZeroSumMatrix(
  payoff: number[][],
  steps = 2500,
): { rowProbs: number[]; colProbs: number[]; value: number } {
  const m = payoff.length;
  const n = payoff[0]?.length ?? 0;
  if (!m || !n) return { rowProbs: [], colProbs: [], value: 0.5 };
  const regR = new Float64Array(m);
  const regC = new Float64Array(n);
  const sumR = new Float64Array(m);
  const sumC = new Float64Array(n);
  const p = new Float64Array(m);
  const q = new Float64Array(n);
  const evR = new Float64Array(m);

  for (let step = 0; step < steps; step++) {
    let sr = 0;
    for (let i = 0; i < m; i++) if (regR[i]! > 0) sr += regR[i]!;
    if (sr > 0) {
      for (let i = 0; i < m; i++) p[i] = regR[i]! > 0 ? regR[i]! / sr : 0;
    } else {
      p.fill(1 / m);
    }
    let sc = 0;
    for (let j = 0; j < n; j++) if (regC[j]! > 0) sc += regC[j]!;
    if (sc > 0) {
      for (let j = 0; j < n; j++) q[j] = regC[j]! > 0 ? regC[j]! / sc : 0;
    } else {
      q.fill(1 / n);
    }
    for (let i = 0; i < m; i++) sumR[i]! += p[i]!;
    for (let j = 0; j < n; j++) sumC[j]! += q[j]!;

    let v = 0;
    for (let i = 0; i < m; i++) {
      const row = payoff[i]!;
      let s = 0;
      for (let j = 0; j < n; j++) s += row[j]! * q[j]!;
      evR[i] = s;
      v += p[i]! * s;
    }
    for (let i = 0; i < m; i++) regR[i]! += evR[i]! - v;
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let i = 0; i < m; i++) s += p[i]! * payoff[i]![j]!;
      regC[j]! += v - s;
    }
  }

  let tr = 0;
  let tc = 0;
  for (let i = 0; i < m; i++) tr += sumR[i]!;
  for (let j = 0; j < n; j++) tc += sumC[j]!;
  const rowProbs = Array.from(sumR, (x) => (tr > 0 ? x / tr : 1 / m));
  const colProbs = Array.from(sumC, (x) => (tc > 0 ? x / tc : 1 / n));
  let value = 0;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) value += rowProbs[i]! * colProbs[j]! * payoff[i]![j]!;
  }
  return { rowProbs, colProbs, value };
}

export interface Show6NashPick {
  indices: [number, number, number];
  /** Optimal Pick-3 frequency in `%` (`0..100`, 1 decimal). */
  probPct: number;
  /** Average matchup rating across all 20 opponent trios (`0..1000`). */
  avgScore: number;
}

export interface Show6NashResult {
  /** Expected Show-6 series game score (`0..1000`, `>500` favors Team A) at the Nash equilibrium. */
  value: number;
  /** Top optimal Team A trio frequencies (summing to ~100 %). */
  mixA: Show6NashPick[];
  /** Top optimal Team B counter-trio frequencies (summing to ~100 %). */
  mixB: Show6NashPick[];
}

/**
 * Compute exact Regret-Matching **20×20 Nash equilibrium** over all 20 Pick-3 trios of each Show-6 roster
 * directly from the 6×6 pairwise 1v1 Battle Rating matrix (`O(400)` — runs in < 5 ms!).
 */
export function solveShow6NashFromMatrix(matrix6x6: number[][], steps = 2500): Show6NashResult | null {
  if (matrix6x6.length < 6 || matrix6x6.some((r) => r.length < 6)) return null;
  const trios: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) {
      for (let k = j + 1; k < 6; k++) trios.push([i, j, k]);
    }
  }
  // Score trio A vs trio B combining average 3×3 alignment, best lead/answer coverage, and corebreaker penalty.
  const payoff: number[][] = Array.from({ length: 20 }, (_, ia) => {
    const ta = trios[ia]!;
    return Array.from({ length: 20 }, (_, ib) => {
      const tb = trios[ib]!;
      let sum = 0;
      let aCover = 0;
      let bThreat = 0;
      for (const b of tb) {
        let bestAns = 0;
        for (const a of ta) {
          const r = matrix6x6[a]![b]!;
          sum += r;
          if (r > bestAns) bestAns = r;
        }
        aCover += bestAns;
        if (bestAns < 470) bThreat += 470 - bestAns;
      }
      let aThreat = 0;
      for (const a of ta) {
        let worst = 1000;
        for (const b of tb) {
          const r = matrix6x6[a]![b]!;
          if (r < worst) worst = r;
        }
        if (worst > 530) aThreat += worst - 530;
      }
      const avg = sum / 9;
      const cov = aCover / 3;
      const raw = 0.62 * avg + 0.38 * cov + (aThreat - bThreat) * 0.14;
      return Math.max(0, Math.min(1, raw / 1000));
    });
  });

  const { rowProbs, colProbs, value } = solveZeroSumMatrix(payoff, steps);
  const toMix = (probs: number[], isA: boolean): Show6NashPick[] =>
    trios
      .map((indices, idx) => {
        let s = 0;
        for (let k = 0; k < 20; k++) s += isA ? payoff[idx]![k]! : 1 - payoff[k]![idx]!;
        return {
          indices,
          probPct: Math.round(probs[idx]! * 1000) / 10,
          avgScore: Math.round((s / 20) * 1000),
        };
      })
      .filter((x) => x.probPct >= 1.5)
      .sort((a, b) => b.probPct - a.probPct || b.avgScore - a.avgScore)
      .slice(0, 6);

  return {
    value: Math.round(value * 1000),
    mixA: toMix(rowProbs, true),
    mixB: toMix(colProbs, false),
  };
}
