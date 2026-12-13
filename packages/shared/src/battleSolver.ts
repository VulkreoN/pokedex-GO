/**
 * Game-theoretic 1v1 Pokémon GO battle solver (Minimax + exact 2×2 zero-sum Nash equilibria).
 *
 * Unlike fixed heuristics ("always bait" or "never bait"), when an attacker holds enough energy for TWO distinct
 * charged moves against a defender with Protect Shields left, the defender cannot peek at which move was thrown.
 * This is a simultaneous imperfect-information zero-sum game:
 *   - Pure Nash equilibrium (saddle point) when one line dominates, OR
 *   - Exact mixed-strategy Nash equilibrium: optimal `bait % / nuke %` vs optimal `shield % / call %`!
 *
 * Uses exact turn fast-forwarding across forced fast-move turns, state memoization, and heuristic leaf rollouts
 * (calling `simulate(..., { recordFrames: false })`) so any 1v1 solves in ~10–40 ms right inside the browser.
 */
import {
  CHARGED_ANIM_TICKS,
  MAX_BATTLE_TURNS,
  damage,
  initSide,
  rawCmpAtk,
  resolveChargedMove,
  simulate,
  type BattleMove,
  type BuffMode,
  type Fighter,
  type SideState,
} from './battle.js';

export interface ZeroSum2x2 {
  /** Probability row player (maximizer) plays row 0 (`0..1`). Row 1 gets `1 - p0`. */
  p0: number;
  /** Probability column player (minimizer) plays col 0 (`0..1`). Col 1 gets `1 - q0`. */
  q0: number;
  /** Expected game value at the Nash equilibrium. */
  value: number;
  /** True when the equilibrium is a pure-strategy saddle point (`p0, q0 ∈ {0, 1}`). */
  pure: boolean;
}

/**
 * Solve a 2×2 zero-sum matrix game (row player MAXIMIZES, column player MINIMIZES):
 * ```
 *          col 0   col 1
 * row 0: [  a00     a01  ]
 * row 1: [  a10     a11  ]
 * ```
 */
export function solveZeroSum2x2(a00: number, a01: number, a10: number, a11: number): ZeroSum2x2 {
  // Check exact pure-strategy saddle points: max of row-min === min of col-max.
  const rMin0 = Math.min(a00, a01);
  const rMin1 = Math.min(a10, a11);
  const maximin = Math.max(rMin0, rMin1);
  const cMax0 = Math.max(a00, a10);
  const cMax1 = Math.max(a01, a11);
  const minimax = Math.min(cMax0, cMax1);

  if (maximin >= minimax - 1e-9) {
    if (a00 >= rMin1 - 1e-9 && a00 === rMin0 && a00 === cMax0) return { p0: 1, q0: 1, value: a00, pure: true };
    if (a01 >= rMin1 - 1e-9 && a01 === rMin0 && a01 === cMax1) return { p0: 1, q0: 0, value: a01, pure: true };
    if (a10 >= rMin0 - 1e-9 && a10 === rMin1 && a10 === cMax0) return { p0: 0, q0: 1, value: a10, pure: true };
    return { p0: 0, q0: 0, value: a11, pure: true };
  }

  // Unique completely-mixed Nash equilibrium.
  const denom = a00 - a01 - a10 + a11;
  if (Math.abs(denom) < 1e-9) {
    return rMin0 >= rMin1
      ? { p0: 1, q0: a00 <= a01 ? 1 : 0, value: rMin0, pure: true }
      : { p0: 0, q0: a10 <= a11 ? 1 : 0, value: rMin1, pure: true };
  }
  const p0 = Math.max(0, Math.min(1, (a11 - a10) / denom));
  const q0 = Math.max(0, Math.min(1, (a11 - a01) / denom));
  const value = p0 * q0 * a00 + p0 * (1 - q0) * a01 + (1 - p0) * q0 * a10 + (1 - p0) * (1 - q0) * a11;
  return { p0, q0, value, pure: p0 <= 1e-6 || p0 >= 1 - 1e-6 || q0 <= 1e-6 || q0 >= 1 - 1e-6 };
}

export interface NashBluffSpot {
  turn: number;
  attacker: 0 | 1;
  cheapMoveId: string;
  nukeMoveId: string;
  /** Optimal probability (0..100 %) attacker throws the cheap bait move. */
  baitPct: number;
  /** Optimal probability (0..100 %) attacker throws the nuke move. */
  nukePct: number;
  /** Optimal probability (0..100 %) defender shields the incoming move. */
  shieldPct: number;
  /** True when one pure line dominates (no mixing required). */
  pure: boolean;
  /** Side 0's Battle Rating in each corner: `[cheap+shield, cheap+call, nuke+shield, nuke+call]`. */
  matrix: {
    cheapShield: number;
    cheapCall: number;
    nukeShield: number;
    nukeCall: number;
  };
  /** Expected Side-0 rating at this exact Nash decision. */
  value: number;
}

export interface NashResult {
  /** Expected Battle Rating `[side0, side1]` under mathematically optimal (Nash) play from both sides. */
  rating: [number, number];
  /** Baseline heuristic `simulate()` rating `[side0, side1]` for instant comparison. */
  heuristicRating: [number, number];
  /** Difference `nashRating[0] - heuristicRating[0]`. */
  deltaVsHeuristic: number;
  /** Winner under Nash expected value (`null` if 500). */
  winner: 0 | 1 | null;
  /** First imperfect-information bait-vs-shield spot found (if any). */
  keyBluff: NashBluffSpot | null;
  /** All distinct bluff spots discovered on the upper levels (up to 3). */
  bluffs: NashBluffSpot[];
  /** Number of decision nodes evaluated. */
  nodesExplored: number;
  /** True when budget was tight and heuristic rollouts evaluated deeper branches. */
  truncated: boolean;
  elapsedMs: number;
}

export interface NashOptions {
  /** Maximum decision plies before rolling out with the heuristic simulator (default 6). */
  maxDepth?: number;
  /** Node budget to stay instant on phones (default 2800). */
  maxNodes?: number;
  buffMode?: BuffMode;
}

function clonePair(s: [SideState, SideState]): [SideState, SideState] {
  return [
    { ...s[0], f: { ...s[0].f } },
    { ...s[1], f: { ...s[1].f } },
  ];
}

function ratingOf(s: [SideState, SideState]): number {
  const l0 = s[0].hp / s[0].hpMax;
  const l1 = s[1].hp / s[1].hpMax;
  return 500 * (1 - l1) + 500 * l0;
}

const CM_CLOCK_STEP = 1 + CHARGED_ANIM_TICKS;

function rollout(s: [SideState, SideState], clock: number, buffMode: BuffMode): number {
  if (s[0].hp <= 0 || s[1].hp <= 0 || clock >= MAX_BATTLE_TURNS) return ratingOf(s);
  const mk = (st: SideState): Fighter => ({
    ...st.f,
    hp: st.hpMax,
    startHp: st.hp,
    startEnergy: st.energy,
    startBuffs: [st.atkStage, st.defStage],
    shields: st.shields,
    strategy: 'optimal',
  });
  return simulate(mk(s[0]), mk(s[1]), {
    recordFrames: false,
    buffMode: buffMode === 'random' ? 'guaranteed' : buffMode,
    maxTurns: Math.max(1, MAX_BATTLE_TURNS - clock),
  }).rating[0];
}

function stepFastTurn(s: [SideState, SideState]): void {
  for (const i of [0, 1] as const) {
    if (s[i].busy === 0) s[i].busy = Math.max(1, s[i].f.fast.turns);
  }
  const landing = ([0, 1] as const).filter((i) => s[i].busy > 0 && --s[i].busy === 0);
  const hits = landing.map((i) => ({
    i,
    d: damage(s[i].f, s[i].atkStage, s[(1 - i) as 0 | 1].f, s[(1 - i) as 0 | 1].defStage, s[i].f.fast),
  }));
  for (const { i, d } of hits) {
    const me = s[i];
    const op = s[(1 - i) as 0 | 1];
    op.hp = Math.max(0, op.hp - d);
    me.energy = Math.min(100, me.energy + me.f.fast.energyGain);
    me.fastHits++;
  }
}

function applySingleThrow(
  base: [SideState, SideState],
  turn: number,
  c: 0 | 1,
  move: BattleMove,
  defShield: boolean,
  buffMode: BuffMode,
): { next: [SideState, SideState]; nextTurn: number } {
  const s = clonePair(base);
  const o = (1 - c) as 0 | 1;
  const op = s[o];
  const me = s[c];
  if (op.busy === 0) op.busy = Math.max(1, op.f.fast.turns);
  resolveChargedMove(s, c, move, turn, {
    buffMode,
    rng: () => 0.5,
    shieldOverride: defShield,
  });
  if (op.hp > 0 && op.busy > 0) {
    const fd = damage(op.f, op.atkStage, me.f, me.defStage, op.f.fast);
    me.hp = Math.max(0, me.hp - fd);
    op.energy = Math.min(100, op.energy + op.f.fast.energyGain);
    op.fastHits++;
    op.busy = 0;
  } else if (op.hp <= 0) {
    op.busy = 0;
  }
  return { next: s, nextTurn: turn + 1 };
}

function canThrowAny(st: SideState): boolean {
  return st.busy === 0 && st.f.charged.some((m) => m.energy <= st.energy);
}

/**
 * Compute the game-theoretic Nash Battle Rating & optimal bait/shield mix percentages for a 1v1 matchup.
 */
export function solveNash1v1(a: Fighter, b: Fighter, options: NashOptions = {}): NashResult {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maxDepth = options.maxDepth ?? 6;
  const maxNodes = options.maxNodes ?? 2600;
  const buffMode: BuffMode = options.buffMode === 'random' ? 'guaranteed' : (options.buffMode ?? 'guaranteed');

  const heuristic = simulate(a, b, { recordFrames: false, buffMode }).rating;
  const memo = new Map<string, number>();
  const bluffs: NashBluffSpot[] = [];
  const seenBluffKeys = new Set<string>();
  let nodes = 0;
  let truncated = false;

  const stateKey = (s: [SideState, SideState], depth: number) =>
    `${depth}|${s[0].hp}|${s[1].hp}|${s[0].energy}|${s[1].energy}|${s[0].shields}|${s[1].shields}|${s[0].atkStage}|${s[0].defStage}|${s[1].atkStage}|${s[1].defStage}|${s[0].busy}|${s[1].busy}|${s[0].f.form ?? ''}|${s[1].f.form ?? ''}`;

  const solve = (state: [SideState, SideState], turn: number, clock: number, depth: number): number => {
    const s = clonePair(state);
    let t = turn;
    let clk = clock;
    // Fast-forward forced turns with zero branching.
    while (clk < MAX_BATTLE_TURNS && t < MAX_BATTLE_TURNS && s[0].hp > 0 && s[1].hp > 0 && !canThrowAny(s[0]) && !canThrowAny(s[1])) {
      stepFastTurn(s);
      t++;
      clk++;
    }
    if (s[0].hp <= 0 || s[1].hp <= 0 || clk >= MAX_BATTLE_TURNS || t >= MAX_BATTLE_TURNS) return ratingOf(s);
    if (depth >= maxDepth) {
      truncated = true;
      return rollout(s, clk, buffMode);
    }
    if (nodes >= maxNodes) {
      truncated = true;
      return rollout(s, clk, buffMode);
    }

    const key = stateKey(s, depth);
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    nodes++;

    const r0 = canThrowAny(s[0]);
    const r1 = canThrowAny(s[1]);

    let val: number;

    if (r0 && !r1) {
      val = solveSingle(s, t, clk, depth, 0);
    } else if (r1 && !r0) {
      val = solveSingle(s, t, clk, depth, 1);
    } else {
      // Both ready simultaneously (CMP possibility): compare [fast, bestThrow] for each side as a 2×2 game.
      const m0 = [...s[0].f.charged].filter((m) => m.energy <= s[0].energy).sort((x, y) => damage(s[0].f, s[0].atkStage, s[1].f, s[1].defStage, y) - damage(s[0].f, s[0].atkStage, s[1].f, s[1].defStage, x))[0]!;
      const m1 = [...s[1].f.charged].filter((m) => m.energy <= s[1].energy).sort((x, y) => damage(s[1].f, s[1].atkStage, s[0].f, s[0].defStage, y) - damage(s[1].f, s[1].atkStage, s[0].f, s[0].defStage, x))[0]!;

      const bothFast = clonePair(s);
      stepFastTurn(bothFast);
      const canFast0 = s[0].energy < 100;
      const canFast1 = s[1].energy < 100;

      const evalCmp = () => {
        const sc = clonePair(s);
        const first: 0 | 1 = rawCmpAtk(sc[1].f) > rawCmpAtk(sc[0].f) ? 1 : 0;
        const second: 0 | 1 = (1 - first) as 0 | 1;
        const mf = first === 0 ? m0 : m1;
        const ms = second === 0 ? m0 : m1;
        const shOptsF = sc[second].shields > 0 ? [true, false] : [false];
        // Defender of `first` chooses shield minimizing `first`'s payoff.
        let bestF = first === 0 ? Infinity : -Infinity;
        for (const shF of shOptsF) {
          const s1 = clonePair(sc);
          resolveChargedMove(s1, first, mf, t, { buffMode, rng: () => 0.5, cmp: true, shieldOverride: shF });
          let vAfter: number;
          if (s1[second].hp <= 0 || clk + CM_CLOCK_STEP >= MAX_BATTLE_TURNS || t + 1 >= MAX_BATTLE_TURNS) {
            vAfter = ratingOf(s1);
          } else {
            const shOptsS = s1[first].shields > 0 ? [true, false] : [false];
            let bestS = second === 0 ? Infinity : -Infinity;
            for (const shS of shOptsS) {
              const s2 = clonePair(s1);
              resolveChargedMove(s2, second, ms, t + 1, { buffMode, rng: () => 0.5, cmp: true, shieldOverride: shS });
              const vv = solve(s2, t + 2, clk + 2 * CM_CLOCK_STEP, depth + 2);
              bestS = second === 0 ? Math.min(bestS, vv) : Math.max(bestS, vv);
            }
            vAfter = bestS;
          }
          bestF = first === 0 ? Math.min(bestF, vAfter) : Math.max(bestF, vAfter);
        }
        return bestF;
      };

      const evalThrowOnly = (c: 0 | 1, mv: BattleMove) => {
        const o = (1 - c) as 0 | 1;
        if (s[o].shields <= 0) {
          const { next, nextTurn } = applySingleThrow(s, t, c, mv, false, buffMode);
          return solve(next, nextTurn, clk + CM_CLOCK_STEP, depth + 1);
        }
        const aSh = applySingleThrow(s, t, c, mv, true, buffMode);
        const aNo = applySingleThrow(s, t, c, mv, false, buffMode);
        const vSh = solve(aSh.next, aSh.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
        const vNo = solve(aNo.next, aNo.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
        return c === 0 ? Math.min(vSh, vNo) : Math.max(vSh, vNo);
      };

      if (!canFast0 && !canFast1) {
        val = evalCmp();
      } else {
        const a00 = canFast0 && canFast1 ? solve(bothFast, t + 1, clk + 1, depth + 1) : evalCmp();
        const a01 = canFast0 ? evalThrowOnly(1, m1) : evalCmp();
        const a10 = canFast1 ? evalThrowOnly(0, m0) : evalCmp();
        const a11 = evalCmp();
        val = solveZeroSum2x2(a00, a01, a10, a11).value;
      }
    }

    memo.set(key, val);
    return val;
  };

  const solveSingle = (s: [SideState, SideState], t: number, clk: number, depth: number, c: 0 | 1): number => {
    const o = (1 - c) as 0 | 1;
    const isMax = c === 0;
    const usable = [...s[c].f.charged]
      .filter((m) => m.energy <= s[c].energy)
      .sort((x, y) => x.energy - y.energy || damage(s[c].f, s[c].atkStage, s[o].f, s[o].defStage, x) - damage(s[c].f, s[c].atkStage, s[o].f, s[o].defStage, y));

    // Option 1: hold and throw 1 more fast move (strictly when below 100 energy).
    let holdVal = isMax ? -Infinity : Infinity;
    if (s[c].energy < 100) {
      const nextF = clonePair(s);
      stepFastTurn(nextF);
      holdVal = solve(nextF, t + 1, clk + 1, depth + 1);
    }

    // Option 2: throw a charged move.
    let throwVal: number;
    if (s[o].shields === 0 || usable.length === 1) {
      throwVal = isMax ? -Infinity : Infinity;
      for (const mv of usable) {
        let vMv: number;
        if (s[o].shields === 0) {
          const { next, nextTurn } = applySingleThrow(s, t, c, mv, false, buffMode);
          vMv = solve(next, nextTurn, clk + CM_CLOCK_STEP, depth + 1);
        } else {
          const rSh = applySingleThrow(s, t, c, mv, true, buffMode);
          const rNo = applySingleThrow(s, t, c, mv, false, buffMode);
          const vSh = solve(rSh.next, rSh.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
          const vNo = solve(rNo.next, rNo.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
          // Defender chooses whether to shield.
          vMv = isMax ? Math.min(vSh, vNo) : Math.max(vSh, vNo);
        }
        throwVal = isMax ? Math.max(throwVal, vMv) : Math.min(throwVal, vMv);
      }
    } else {
      // TWO distinct moves affordable vs shield(s): true 2×2 imperfect-information bluff game!
      const cheap = usable[0]!;
      const nuke = usable[usable.length - 1]!;
      const cSh = applySingleThrow(s, t, c, cheap, true, buffMode);
      const cNo = applySingleThrow(s, t, c, cheap, false, buffMode);
      const nSh = applySingleThrow(s, t, c, nuke, true, buffMode);
      const nNo = applySingleThrow(s, t, c, nuke, false, buffMode);
      const m00 = solve(cSh.next, cSh.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
      const m01 = solve(cNo.next, cNo.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
      const m10 = solve(nSh.next, nSh.nextTurn, clk + CM_CLOCK_STEP, depth + 1);
      const m11 = solve(nNo.next, nNo.nextTurn, clk + CM_CLOCK_STEP, depth + 1);

      // Flip payoffs when side 1 is attacking (so row player in solveZeroSum2x2 always maximizes).
      const eq = isMax
        ? solveZeroSum2x2(m00, m01, m10, m11)
        : solveZeroSum2x2(1000 - m00, 1000 - m01, 1000 - m10, 1000 - m11);
      throwVal = isMax ? eq.value : 1000 - eq.value;

      const bk = `${c}:${cheap.id}:${nuke.id}:${s[o].shields}`;
      const spread = Math.max(m00, m01, m10, m11) - Math.min(m00, m01, m10, m11);
      if (depth <= 2 && spread >= 15 && !seenBluffKeys.has(bk) && bluffs.length < 3) {
        seenBluffKeys.add(bk);
        bluffs.push({
          turn: t,
          attacker: c,
          cheapMoveId: cheap.id,
          nukeMoveId: nuke.id,
          baitPct: Math.round(eq.p0 * 100),
          nukePct: Math.round((1 - eq.p0) * 100),
          shieldPct: Math.round(eq.q0 * 100),
          pure: eq.pure,
          matrix: {
            cheapShield: Math.round(m00),
            cheapCall: Math.round(m01),
            nukeShield: Math.round(m10),
            nukeCall: Math.round(m11),
          },
          value: Math.round(throwVal),
        });
      }
    }

    return isMax ? Math.max(holdVal, throwVal) : Math.min(holdVal, throwVal);
  };

  const root = solve([initSide(a), initSide(b)], 0, 0, 0);
  const r0 = Math.max(0, Math.min(1000, Math.round(root)));
  const r1 = 1000 - r0;
  const elapsedMs = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 10) / 10;

  // Prefer mixed-strategy bluff spots first (most informative!), then earliest turn.
  bluffs.sort((x, y) => Number(x.pure) - Number(y.pure) || x.turn - y.turn);

  return {
    rating: [r0, r1],
    heuristicRating: heuristic,
    deltaVsHeuristic: r0 - heuristic[0],
    winner: r0 > 500 ? 0 : r0 < 500 ? 1 : null,
    keyBluff: bluffs[0] ?? null,
    bluffs,
    nodesExplored: nodes,
    truncated,
    elapsedMs,
  };
}
