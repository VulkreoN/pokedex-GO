/**
 * Show 6 / Pick 3 from real 3v3 battles: each side has 60 choices (20 trios × 3 leads), every choice of one side is
 * played against every choice of the other (3 600 battles), and the pick is the equilibrium of that table. The two
 * in the back are not ordered: who comes in after a faint is decided during the battle, so it never changes a result.
 */
import { damage, moveBuffDeltas, rawCmpAtk, simulate, type BattleMove, type BuffMode, type Fighter } from './battle.js';
import { solveZeroSumMatrix } from './battleNn.js';
import { simulateTeam } from './battleTeam.js';

/** Indices into a roster of six: lead first, then the two in the back. */
export type Show6Line = [number, number, number];

/** The 60 lines of a roster of six: every trio, once with each of its members leading. */
export const SHOW6_LINES: readonly Show6Line[] = (() => {
  const out: Show6Line[] = [];
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) {
      for (let k = j + 1; k < 6; k++) {
        out.push([i, j, k], [j, i, k], [k, i, j]);
      }
    }
  }
  return out;
})();

/**
 * Win chance of side A from a 3v3 battle rating (above 500 only when A wins, further above for a wider margin). A narrow
 * win in a simulation is close to a coin flip in a real game, a sweep is not.
 */
export function show6WinChance(rating: number): number {
  return 1 / (1 + Math.exp(-(rating - 500) / 50));
}

/** Side A's win chance for one of its lines against each of side B's 60 lines. */
export function show6Row(teamA: Fighter[], teamB: Fighter[], lineA: number, buffMode: BuffMode = 'guaranteed'): number[] {
  const a = SHOW6_LINES[lineA]!.map((i) => teamA[i]!);
  return SHOW6_LINES.map((lb) => {
    const res = simulateTeam(
      a,
      lb.map((j) => teamB[j]!),
      { shields: [2, 2], buffMode, recordFrames: false },
    );
    return show6WinChance(res.rating[0]);
  });
}

export interface Show6Pick {
  line: Show6Line;
  /** How often to play it at the equilibrium, in % (1 decimal). */
  probPct: number;
  /** Its win chance against what the other side plays at the equilibrium, in % (1 decimal). */
  winPct: number;
}

export interface Show6Plan {
  /** Side A's win chance when both sides play the equilibrium, in % (1 decimal). */
  winPct: number;
  /** The 60×60 table it was solved from (side A's win chance, rows A's lines, columns B's). */
  payoff: number[][];
  /** Both sides' full equilibrium mixes over their 60 lines, and A's value (0..1). */
  rowProbs: number[];
  colProbs: number[];
  value: number;
  /** Side A's lines to play, most frequent first (those at 1.5 % or more, at most six). */
  mixA: Show6Pick[];
  /** Side B's lines, same rules. */
  mixB: Show6Pick[];
}

/** Equilibrium of the 60×60 win chance table (rows: side A's lines, columns: side B's). */
export function solveShow6Plan(payoff: number[][], steps = 4000): Show6Plan {
  const { rowProbs, colProbs, value } = solveZeroSumMatrix(payoff, steps);
  const n = SHOW6_LINES.length;
  const pct = (x: number) => Math.round(x * 1000) / 10;
  const mix = (probs: number[], winOf: (k: number) => number): Show6Pick[] =>
    probs
      .map((p, k) => ({ line: SHOW6_LINES[k]!, probPct: pct(p), winPct: pct(winOf(k)) }))
      .filter((x) => x.probPct >= 1.5)
      .sort((a, b) => b.probPct - a.probPct || b.winPct - a.winPct)
      .slice(0, 6);
  return {
    winPct: pct(value),
    payoff,
    rowProbs,
    colProbs,
    value,
    mixA: mix(rowProbs, (i) => {
      let s = 0;
      for (let j = 0; j < n; j++) s += payoff[i]![j]! * colProbs[j]!;
      return s;
    }),
    mixB: mix(colProbs, (j) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += (1 - payoff[i]![j]!) * rowProbs[i]!;
      return s;
    }),
  };
}

/** The line index of a pick (lead first, the back in any order), or -1. */
export function show6LineIndex(pick: readonly number[]): number {
  const back = [...pick.slice(1)].sort((a, b) => a - b);
  return SHOW6_LINES.findIndex((l) => l[0] === pick[0] && l[1] === back[0] && l[2] === back[1]);
}

/** The table seen from side B: B's win chance, rows B's lines, columns A's. */
export function show6SideB(payoff: number[][]): number[][] {
  return payoff[0]!.map((_, j) => payoff.map((row) => 1 - row[j]!));
}

export interface Show6AdaptOptions {
  /** How many games the opponent is first assumed to have played at its equilibrium (default 1). */
  prior?: number;
  /** How far below the equilibrium value a counter-pick may take us, 0..1 (default 0.25). */
  margin?: number;
}

/**
 * Our mix over the 60 lines once the opponent's picks are known (`seen`: games per opponent line), from our side's
 * table `m` (rows ours). The opponent's mix is guessed as its equilibrium mix counted as `prior` games plus what it
 * played; we move from our equilibrium toward the best response to that guess, as far as a counter-pick would not
 * cost more than `margin`. Against an unpredictable opponent this stays at the equilibrium; against a predictable one
 * it punishes the habit. Mirrors `adaptive_mix` in tools/pvp-train/eval_show6.py.
 */
export function adaptShow6Mix(m: number[][], ours: number[], theirs: number[], value: number, seen: number[], opts: Show6AdaptOptions = {}): number[] {
  const prior = opts.prior ?? 1;
  const margin = opts.margin ?? 0.25;
  const n = seen.reduce((a, b) => a + b, 0);
  if (n === 0) return ours;
  const q = theirs.map((y, j) => (prior * y + (seen[j] ?? 0)) / (prior + n));
  const vsQ = m.map((row) => row.reduce((s, v, j) => s + v * q[j]!, 0));
  const best = vsQ.indexOf(Math.max(...vsQ));
  const worst = (x: number[]) => Math.min(...m[0]!.map((_, j) => x.reduce((s, xi, i) => s + xi * m[i]![j]!, 0)));
  const val = (x: number[]) => x.reduce((s, xi, i) => s + xi * vsQ[i]!, 0);
  let pick = ours;
  let pickVal = val(ours);
  for (let k = 1; k <= 10; k++) {
    const lam = k / 10;
    const x = ours.map((xi, i) => (1 - lam) * xi + (i === best ? lam : 0));
    if (worst(x) >= value - margin && val(x) > pickVal) {
      pick = x;
      pickVal = val(x);
    }
  }
  return pick;
}

/** A line index drawn from a mix over the 60 lines. */
export function drawShow6Index(probs: number[], rand: () => number = Math.random): number {
  const total = probs.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let k = 0; k < probs.length; k++) {
    r -= probs[k]!;
    if (r <= 0) return k;
  }
  return probs.length - 1;
}

/** One line drawn in its equilibrium proportion: how the AI plays so that it can't be read. */
export function drawShow6Line(mix: Show6Pick[], rand: () => number = Math.random): Show6Line | null {
  const total = mix.reduce((s, m) => s + m.probPct, 0);
  if (!mix.length || total <= 0) return null;
  let r = rand() * total;
  for (const m of mix) {
    r -= m.probPct;
    if (r <= 0) return m.line;
  }
  return mix[mix.length - 1]!.line;
}

/* ---------- The Show 6 line model (trained in tools/pvp-train on games played by the strong bot) ---------- */

/** Values describing one face-off (one of A's six against one of B's). Mirrors `PAIR_FEATURES` in show6data.rs. */
export const SHOW6_PAIR_FEATURES = 41;

function mechanics(a: Fighter, b: Fighter, out: Float32Array, o: number): void {
  const hpB = Math.max(1, b.hp);
  out[o] = damage(a, 0, b, 0, a.fast) / hpB;
  out[o + 1] = a.fast.turns / 5;
  out[o + 2] = a.fast.energyGain / Math.max(1, a.fast.turns) / 10;
  const charged = [...a.charged].sort((x, y) => x.energy - y.energy).slice(0, 3);
  charged.forEach((m: BattleMove, k) => {
    const q = o + 3 + k * 4;
    const { self, opponent, chance } = moveBuffDeltas(m);
    out[q] = damage(a, 0, b, 0, m) / hpB;
    out[q + 1] = m.energy / 100;
    out[q + 2] = (((self?.[0] ?? 0) + (self?.[1] ?? 0)) * chance) / 2;
    out[q + 3] = (((opponent?.[0] ?? 0) + (opponent?.[1] ?? 0)) * chance) / 2;
  });
}

/**
 * The 36 face-offs of two rosters of six (A's slot i against B's slot j at `(i * 6 + j) * 41`), mirroring `pair_table`
 * in tools/pvp-rust/src/show6data.rs: battle ratings / 1000 at the 9 shield settings, what each side's moves do to
 * the other, CMP order and the HP ratio.
 */
export function show6FaceoffTable(teamA: Fighter[], teamB: Fighter[]): Float32Array {
  const t = new Float32Array(36 * SHOW6_PAIR_FEATURES);
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      const a = teamA[i]!;
      const b = teamB[j]!;
      const o = (i * 6 + j) * SHOW6_PAIR_FEATURES;
      for (let sa = 0; sa < 3; sa++) {
        for (let sb = 0; sb < 3; sb++) {
          t[o + sa * 3 + sb] =
            simulate(
              { ...a, shields: sa, strategy: 'optimal', bait: true },
              { ...b, shields: sb, strategy: 'optimal', bait: true },
              { buffMode: 'guaranteed', recordFrames: false },
            ).rating[0] / 1000;
        }
      }
      mechanics(a, b, t, o + 9);
      mechanics(b, a, t, o + 24);
      const d = rawCmpAtk(a) - rawCmpAtk(b);
      t[o + 39] = d > 0 ? 1 : d < 0 ? -1 : 0;
      t[o + 40] = Math.log(Math.max(1, a.hp) / Math.max(1, b.hp));
    }
  }
  return t;
}

/** How a face-off reads from the other side (`swap_faceoff_index` in tools/pvp-train/show6data.py). */
function swapFaceoff(x: Float32Array, o: number, out: Float32Array, q: number): void {
  for (let sa = 0; sa < 3; sa++) {
    for (let sb = 0; sb < 3; sb++) out[q + sa * 3 + sb] = 1 - x[o + sb * 3 + sa]!;
  }
  for (let k = 0; k < 15; k++) {
    out[q + 9 + k] = x[o + 24 + k]!;
    out[q + 24 + k] = x[o + 9 + k]!;
  }
  out[q + 39] = -x[o + 39]!;
  out[q + 40] = -x[o + 40]!;
}

/**
 * Model inputs of line `la` against line `lb` (9 face-offs × 41): lead first, the two in the back sorted best first
 * against the other line at 1-1 (integer ratings, ties by roster order). `swap` reads the same position from B's side.
 * Mirrors `assemble` in tools/pvp-train/show6data.py.
 */
export function show6ModelInputs(t: Float32Array, la: Show6Line, lb: Show6Line, swap = false): Float32Array {
  const F = SHOW6_PAIR_FEATURES;
  const r11 = (i: number, j: number) => Math.round(t[(i * 6 + j) * F + 4]! * 1000);
  const order = (line: Show6Line, rows: boolean): Show6Line => {
    const [lead, x, y] = line;
    const score = (m: number) => (rows ? lb.reduce((s, o) => s + r11(m, o), 0) : la.reduce((s, o) => s + 1000 - r11(o, m), 0));
    const [sx, sy] = [score(x), score(y)];
    return sy > sx || (sy === sx && y < x) ? [lead, y, x] : [lead, x, y];
  };
  const a = order(la, true);
  const b = order(lb, false);
  const out = new Float32Array(9 * F);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const o = (a[i]! * 6 + b[j]!) * F;
      if (swap) swapFaceoff(t, o, out, (j * 3 + i) * F);
      else out.set(t.subarray(o, o + F), (i * 3 + j) * F);
    }
  }
  return out;
}

/** The exported line model (tools/pvp-train/train_show6.py `export`): ReLU layers, float16 weights in base64. */
export interface Show6ModelFile {
  schema: number;
  kind: string;
  league: string;
  inputs: number;
  layers: { rows: number; cols: number; w: string; b: string }[];
  valBce?: number;
  games?: number;
  trainedAt?: string;
}

export interface Show6Model {
  layers: { rows: number; cols: number; w: Float32Array; b: Float32Array }[];
}

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

function decodeHalf(b64: string): Float32Array {
  const bin = atob(b64);
  const out = new Float32Array(bin.length / 2);
  for (let k = 0; k < out.length; k++) out[k] = halfToFloat(bin.charCodeAt(2 * k) | (bin.charCodeAt(2 * k + 1) << 8));
  return out;
}

export function loadShow6Model(file: Show6ModelFile): Show6Model {
  return { layers: file.layers.map((l) => ({ rows: l.rows, cols: l.cols, w: decodeHalf(l.w), b: decodeHalf(l.b) })) };
}

/** Raw model output (win chance of A, 0..1) for one input. */
export function show6ModelForward(model: Show6Model, x: Float32Array): number {
  let v: Float32Array = x;
  model.layers.forEach((l, k) => {
    const out = new Float32Array(l.rows);
    for (let r = 0; r < l.rows; r++) {
      let s = l.b[r]!;
      const off = r * l.cols;
      for (let c = 0; c < l.cols; c++) s += l.w[off + c]! * v[c]!;
      out[r] = k < model.layers.length - 1 && s < 0 ? 0 : s;
    }
    v = out;
  });
  return 1 / (1 + Math.exp(-v[0]!));
}

/** Win chance of A's line `la` against B's line `lb`, read from both sides and averaged. */
export function show6ModelCell(model: Show6Model, t: Float32Array, la: Show6Line, lb: Show6Line): number {
  const p = show6ModelForward(model, show6ModelInputs(t, la, lb));
  const q = show6ModelForward(model, show6ModelInputs(t, la, lb, true));
  return 0.5 * (p + 1 - q);
}

/**
 * Rows of the 60×60 table (A's lines `rows` against each of B's), from the line model, fast: the first layer only
 * ever sees the 36 face-offs in 9 positions, so its products are computed once per face-off and position, then
 * added up per cell. Same results as `show6ModelCell` (both sides read and averaged).
 */
export function show6ModelRows(model: Show6Model, t: Float32Array, rows: readonly number[]): number[][] {
  return show6ModelContext(model, t)(rows);
}

/** `show6ModelRows` in two steps: the per-roster-pair work once, then any rows (a worker computes its share). */
export function show6ModelContext(model: Show6Model, t: Float32Array): (rows: readonly number[]) => number[][] {
  const F = SHOW6_PAIR_FEATURES;
  const [l1, ...rest] = model.layers;
  if (!l1) return (rows) => rows.map(() => SHOW6_LINES.map(() => 0.5));
  const h1 = l1.rows;
  // P[(k * 36 + f) * h1 + r]: first-layer row r times face-off f placed in position k; S: the same, face-off swapped.
  const P = new Float32Array(9 * 36 * h1);
  const S = new Float32Array(9 * 36 * h1);
  const sw = new Float32Array(F);
  for (let f = 0; f < 36; f++) {
    swapFaceoff(t, f * F, sw, 0);
    for (let k = 0; k < 9; k++) {
      for (let r = 0; r < h1; r++) {
        const off = r * l1.cols + k * F;
        let p = 0;
        let q = 0;
        for (let c = 0; c < F; c++) {
          const w = l1.w[off + c]!;
          p += w * t[f * F + c]!;
          q += w * sw[c]!;
        }
        P[(k * 36 + f) * h1 + r] = p;
        S[(k * 36 + f) * h1 + r] = q;
      }
    }
  }
  const widest = Math.max(h1, ...rest.map((l) => l.rows));
  const bufA = new Float32Array(widest);
  const bufB = new Float32Array(widest);
  const r11 = (i: number, j: number) => Math.round(t[(i * 6 + j) * F + 4]! * 1000);
  const order = (line: Show6Line, other: Show6Line, rows_: boolean): Show6Line => {
    const [lead, x, y] = line;
    const score = (m: number) => (rows_ ? other.reduce((s, o) => s + r11(m, o), 0) : other.reduce((s, o) => s + 1000 - r11(o, m), 0));
    const [sx, sy] = [score(x), score(y)];
    return sy > sx || (sy === sx && y < x) ? [lead, y, x] : [lead, x, y];
  };
  // One pass: first layer from the sums, then the remaining layers; returns the win chance of the reading side.
  const pass = (a: Show6Line, b: Show6Line, swapped: boolean): number => {
    const T = swapped ? S : P;
    for (let r = 0; r < h1; r++) {
      let z = l1.b[r]!;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) z += T[((swapped ? j * 3 + i : i * 3 + j) * 36 + a[i]! * 6 + b[j]!) * h1 + r]!;
      }
      bufA[r] = z > 0 ? z : 0;
    }
    let src = bufA;
    let dst = bufB;
    for (let k = 0; k < rest.length; k++) {
      const l = rest[k]!;
      const last = k === rest.length - 1;
      for (let r = 0; r < l.rows; r++) {
        let z = l.b[r]!;
        const off = r * l.cols;
        for (let c = 0; c < l.cols; c++) z += l.w[off + c]! * src[c]!;
        dst[r] = last || z > 0 ? z : 0;
      }
      [src, dst] = [dst, src];
    }
    return 1 / (1 + Math.exp(-src[0]!));
  };
  return (rows) =>
    rows.map((ia) => {
      const la = SHOW6_LINES[ia]!;
      return SHOW6_LINES.map((lb) => {
        const a = order(la, lb, true);
        const b = order(lb, la, false);
        return 0.5 * (pass(a, b, false) + 1 - pass(a, b, true));
      });
    });
}

/** One row of the 60×60 table: A's line `lineA` against each of B's lines, from the line model. */
export function show6ModelRow(model: Show6Model, t: Float32Array, lineA: number): number[] {
  return show6ModelRows(model, t, [lineA])[0]!;
}
