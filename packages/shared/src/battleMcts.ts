/**
 * Simultaneous-Move Monte Carlo Tree Search (DUCT — Decoupled UCT) for Pokémon GO 3v3 Trainer Battles.
 *
 * Unlike fixed heuristics (PvPoke) that follow rigid "shield if >X% / swap if <Y rating" rules,
 * DUCT explores hundreds to thousands of full 3v3 games simultaneously choosing actions for BOTH
 * trainers at every critical decision point without peeking at the opponent's same-turn input:
 *   - Simultaneous turn decisions: Fast (hold/farm), Charged moves (bait vs nuke / Throw & Dip),
 *     and Voluntary Switches (safe-swap, counter-swap, sac-swap / catch).
 *   - Non-peeking Shield decisions: when a charged move is launched against remaining shields,
 *     the defender branches on Shield vs Call using an ε-greedy / DUCT policy.
 *   - Post-KO Forced Bring-Ins: chooses the optimal replacement among surviving bench Pokémon.
 *
 * Designed for instant execution inside a Web Worker (~800–1600 full 3v3 rollouts in < 300 ms)
 * by reusing the exact `battle.ts` damage/form/CMP physics with O(1) static tactical rollout scoring
 * and forced-turn fast-forwarding.
 */
import {
  MAX_BATTLE_TURNS,
  checkHpFormChange,
  createRng,
  damage,
  decideChargedMove,
  decideShield,
  effTagOf,
  initSide,
  moveBuffDeltas,
  cmpFirst,
  resetFormOnSwitch,
  resolveChargedMove,
  tacticalUndercharge,
  type BattleMove,
  type BuffMode,
  type Fighter,
  type SideState,
} from './battle.js';
import {
  CHARGED_ANIM_SWITCH_TICKS,
  SWITCH_COOLDOWN_TURNS,
  simulateTeam,
  type TeamBattleEvent,
  type TeamBattleFrame,
  type TeamBattleResult,
  type TeamFrameAction,
} from './battleTeam.js';
import { effectiveness } from './typeChart.js';
import { encode3v3Features, predict3v3Value } from './battleNn.js';
import { PVP_NN_WEIGHTS } from './data/pvpNnWeights.js';

export type MctsAction =
  | { kind: 'fast' }
  | { kind: 'charged'; index: number; moveId: string }
  | { kind: 'switch'; toIndex: number }
  | { kind: 'shield'; use: boolean };

export interface MctsOption {
  action: MctsAction;
  /** Rollout visits exploring this option. */
  visits: number;
  /** Share of total parent visits (`0..100`). */
  sharePct: number;
  /** Side 0 win probability when `side === 0`, or Side 1 win probability when `side === 1` (`0..100`). */
  winPct: number;
  /** Expected normalized Battle Rating (`0..1000`) from `side`'s perspective. */
  avgRating: number;
}

export interface MctsDecisionStep {
  turn: number;
  phase: 'simultaneous' | 'shield' | 'forced_switch';
  side: 0 | 1;
  activeSlot: number;
  best: MctsOption;
  alternatives: MctsOption[];
}

export interface MctsResult {
  iterations: number;
  elapsedMs: number;
  nodesCreated: number;
  /** Estimated true win probability `[side0, side1]` in `%` (`0..100`, 1 decimal). */
  winRate: [number, number];
  drawRate: number;
  /** Expected 3v3 Battle Rating `[side0, side1]` (`0..1000`). */
  expectedRating: [number, number];
  /** Baseline fixed-heuristic `simulateTeam()` rating for instant comparison. */
  heuristicRating: [number, number];
  /** `expectedRating[0] - heuristicRating[0]`. */
  deltaVsHeuristic: number;
  /** Turn-0 opening action breakdown for Team A (Stay Lead vs Safe Swap B vs Safe Swap C). */
  openingOptions: MctsOption[];
  /** Turn-0 opening action breakdown for Team B. */
  oppOpeningOptions: MctsOption[];
  /** Most-visited Principal Variation key decision steps (up to 6). */
  keyDecisions: MctsDecisionStep[];
  /** Full recorded 3v3 battle replay following the learned MCTS Principal Variation! */
  bestReplay: TeamBattleResult;
  /** True when the AlphaZero self-play Value Network guided leaf evaluations. */
  usedNn: boolean;
}

export interface MctsOptions {
  shields?: [number, number];
  buffMode?: BuffMode;
  /** Number of full 3v3 MCTS rollout simulations (default `800`, clamped `100..5000`). */
  iterations?: number;
  /** UCB1 exploration constant (default `0.95`). */
  exploration?: number;
  /** Maximum tree depth in decision plies before falling into fast tactical rollout (default `16`). */
  maxTreeDepth?: number;
  /** Blend leaf evaluation with the trained AlphaZero 3v3 Value Network (default `true`, +153 Elo in Arena Gate). */
  useNn?: boolean;
  /** Weight of the AlphaZero Value Network in `[0, 1]` (defaults to `PVP_NN_WEIGHTS.blendAlpha`). */
  nnAlpha?: number;
  seed?: number;
  /** Optional progress hook fired periodically (used by the Web Worker to stream live updates). */
  onProgress?: (done: number, total: number, winRateA: number) => void;
  /** Optional cancellation check (checked between batches). */
  shouldCancel?: () => boolean;
}

interface SimTrainer {
  team: SideState[];
  active: number;
  shields: number;
  shieldsUsed: number;
  switchCd: number;
  switches: number;
  justSwitchedIn: number;
}

interface SimState {
  tr: [SimTrainer, SimTrainer];
  turn: number;
  clock: number;
  afterCharged: boolean;
  /** When set, we are paused right inside a charged-move shield prompt (non-peeking!). */
  pendingShield: {
    attacker: 0 | 1;
    defender: 0 | 1;
    move: BattleMove;
    energyBefore: number;
    cmp: boolean;
    freeTurns: number;
    startedFast: boolean;
    caught: boolean;
    /** Second CMP charged move queued behind this throw, if any. */
    queuedCmpMove: BattleMove | null;
  } | null;
}

interface ActionStat {
  key: string;
  action: MctsAction;
  n: number;
  /** Sum of Side-0 blended rewards (`0..1`). */
  rewardSum: number;
  /** Sum of Side-0 win points (`1` win, `0.5` draw, `0` loss). */
  winSum: number;
  /** Sum of Side-0 Battle Ratings (`0..1000`). */
  ratingSum: number;
}

interface DuctNode {
  phase: 'simultaneous' | 'shield' | 'forced_switch';
  /** Only set for single-actor nodes (`shield` / single `forced_switch`). */
  actor?: 0 | 1;
  turn: number;
  activeSlots: [number, number];
  visits: number;
  statsA: ActionStat[];
  statsB: ActionStat[];
  children: Map<string, DuctNode>;
}

function actionKey(a: MctsAction): string {
  if (a.kind === 'fast') return 'f';
  if (a.kind === 'charged') return `c${a.index}`;
  if (a.kind === 'switch') return `s${a.toIndex}`;
  return a.use ? 'sh1' : 'sh0';
}

function cloneSide(s: SideState): SideState {
  return { ...s, f: { ...s.f } };
}

function cloneTrainer(t: SimTrainer): SimTrainer {
  return {
    team: t.team.map(cloneSide),
    active: t.active,
    shields: t.shields,
    shieldsUsed: t.shieldsUsed,
    switchCd: t.switchCd,
    switches: t.switches,
    justSwitchedIn: t.justSwitchedIn,
  };
}

function cloneState(st: SimState): SimState {
  return {
    tr: [cloneTrainer(st.tr[0]), cloneTrainer(st.tr[1])],
    turn: st.turn,
    clock: st.clock,
    afterCharged: st.afterCharged,
    pendingShield: st.pendingShield ? { ...st.pendingShield } : null,
  };
}

function hasAlive(t: SimTrainer): boolean {
  for (let i = 0; i < t.team.length; i++) if (t.team[i]!.hp > 0) return true;
  return false;
}

function aliveIndices(t: SimTrainer, excludeActive: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < t.team.length; i++) {
    if (excludeActive && i === t.active) continue;
    if (t.team[i]!.hp > 0) out.push(i);
  }
  return out;
}

function isTerminal(st: SimState): boolean {
  return st.clock >= MAX_BATTLE_TURNS || st.turn >= MAX_BATTLE_TURNS || !hasAlive(st.tr[0]) || !hasAlive(st.tr[1]);
}

function evalTerminal(st: SimState): { winner: 0 | 1 | null; rating0: number; win0: number; reward0: number } {
  const a0 = hasAlive(st.tr[0]);
  const a1 = hasAlive(st.tr[1]);
  let c0 = 0;
  let c1 = 0;
  let hp0 = 0;
  let max0 = 0;
  let hp1 = 0;
  let max1 = 0;
  for (const m of st.tr[0].team) {
    if (m.hp > 0) c0++;
    hp0 += m.hp;
    max0 += m.hpMax;
  }
  for (const m of st.tr[1].team) {
    if (m.hp > 0) c1++;
    hp1 += m.hp;
    max1 += m.hpMax;
  }
  const s0 = hp0 / (max0 || 1);
  const s1 = hp1 / (max1 || 1);
  const rating0 = Math.round(500 * (1 - s1) + 500 * s0);
  const winner: 0 | 1 | null =
    !a0 && a1 ? 1 : a0 && !a1 ? 0 : c0 !== c1 ? (c0 > c1 ? 0 : 1) : s0 === s1 ? null : s0 > s1 ? 0 : 1;
  const win0 = winner === 0 ? 1 : winner === 1 ? 0 : 0.5;
  // Blend strict win/loss (78 %) with normalized rating (22 %) so MCTS wins first and picks cleaner wins second.
  const reward0 = 0.78 * win0 + 0.22 * (rating0 / 1000);
  return { winner, rating0, win0, reward0 };
}

/**
 * Ultra-fast O(1) static matchup heuristic (~0.0005 ms, zero nested simulations!)
 * used inside MCTS rollouts to pick sensible switches and evaluate bad leads.
 */
function staticMatchup(me: SideState, op: SideState, myShields: number, opShields: number): number {
  // Both knocked out the same turn: even (as in the Rust engine's `static_matchup`).
  if (me.hp <= 0 && op.hp <= 0) return 0;
  if (me.hp <= 0) return -1000;
  if (op.hp <= 0) return 1000;
  const myFastDpt = damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast) / Math.max(1, me.f.fast.turns);
  const opFastDpt = damage(op.f, op.atkStage, me.f, me.defStage, op.f.fast) / Math.max(1, op.f.fast.turns);
  const myEpt = me.f.fast.energyGain / Math.max(1, me.f.fast.turns);
  const opEpt = op.f.fast.energyGain / Math.max(1, op.f.fast.turns);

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

  const shieldScaleMe = opShields === 0 ? 1.0 : opShields === 1 ? 0.65 : 0.45;
  const shieldScaleOp = myShields === 0 ? 1.0 : myShields === 1 ? 0.65 : 0.45;
  const myDps = myFastDpt + myEpt * myBestDpe * shieldScaleMe;
  const opDps = opFastDpt + opEpt * opBestDpe * shieldScaleOp;

  const myBurst = Math.min(op.hp, me.energy * myBestDpe * (opShields === 0 ? 0.85 : 0.35));
  const opBurst = Math.min(me.hp, op.energy * opBestDpe * (myShields === 0 ? 0.85 : 0.35));
  const turnsToKillOp = Math.max(1, (op.hp - myBurst) / Math.max(0.25, myDps));
  const turnsToKillMe = Math.max(1, (me.hp - opBurst) / Math.max(0.25, opDps));
  return (turnsToKillMe - turnsToKillOp) / (turnsToKillMe + turnsToKillOp); // -1..+1
}

function doSwitch(t: SimTrainer, toIndex: number, forced: boolean): { fromIndex: number; toIndex: number } {
  const fromIndex = t.active;
  const leaving = t.team[fromIndex]!;
  leaving.atkStage = 0;
  leaving.defStage = leaving.disguiseBroken ? -1 : 0;
  resetFormOnSwitch(leaving);
  leaving.busy = 0;
  t.active = toIndex;
  const entering = t.team[toIndex]!;
  entering.busy = 0;
  t.justSwitchedIn = 0;
  t.switches++;
  if (!forced) t.switchCd = SWITCH_COOLDOWN_TURNS;
  return { fromIndex, toIndex };
}

function tickTimers(st: SimState, chargedAnim: boolean) {
  const step = chargedAnim ? 1 + CHARGED_ANIM_SWITCH_TICKS : 1;
  st.clock += step;
  for (const i of [0, 1] as const) {
    if (st.tr[i].switchCd > 0) st.tr[i].switchCd = Math.max(0, st.tr[i].switchCd - step);
    st.tr[i].justSwitchedIn++;
  }
}

interface TraceSink {
  events: TeamBattleEvent[];
  frames: TeamBattleFrame[];
}

function pushFrame(st: SimState, actions: TeamFrameAction[], sink?: TraceSink) {
  if (!sink) return;
  const a = st.tr[0].team[st.tr[0].active]!;
  const b = st.tr[1].team[st.tr[1].active]!;
  sink.frames.push({
    turn: st.turn,
    clock: st.clock,
    active: [st.tr[0].active, st.tr[1].active],
    roster: [
      st.tr[0].team.map((m) => ({ hp: m.hp, hpMax: m.hpMax, energy: m.energy, form: m.f.form })),
      st.tr[1].team.map((m) => ({ hp: m.hp, hpMax: m.hpMax, energy: m.energy, form: m.f.form })),
    ],
    hp: [a.hp, b.hp],
    hpMax: [a.hpMax, b.hpMax],
    energy: [a.energy, b.energy],
    shields: [st.tr[0].shields, st.tr[1].shields],
    switchCd: [st.tr[0].switchCd, st.tr[1].switchCd],
    atkStage: [a.atkStage, b.atkStage],
    defStage: [a.defStage, b.defStage],
    busy: [a.busy, b.busy],
    fastHits: [a.fastHits, b.fastHits],
    forms: [a.f.form, b.f.form],
    actions,
  });
}

function hasDisguise(s: SideState): boolean {
  const c = s.f.forms && s.f.form ? s.f.forms[s.f.form]?.change : undefined;
  return !!(c?.protect && c.trigger === 'charged_move_damage');
}

function resolvePendingShield(st: SimState, useShield: boolean, buffMode: BuffMode, rng: () => number, sink?: TraceSink) {
  const ps = st.pendingShield;
  if (!ps) return;
  st.pendingShield = null;
  const actions: TeamFrameAction[] = [];
  const pair: [SideState, SideState] = [st.tr[0].team[st.tr[0].active]!, st.tr[1].team[st.tr[1].active]!];
  pair[0].shields = st.tr[0].shields;
  pair[1].shields = st.tr[1].shields;

  const atk = ps.attacker;
  const def = ps.defender;
  const defHasBench = aliveIndices(st.tr[def], true).length > 0;
  const uc = useShield ? 1 : tacticalUndercharge(pair[atk], pair[def], ps.move, defHasBench);
  const res = resolveChargedMove(pair, atk, ps.move, st.turn, {
    buffMode,
    rng,
    cmp: ps.cmp,
    freeTurns: ps.freeTurns,
    chargeMult: uc,
    shieldOverride: useShield && st.tr[def].shields > 0,
    caught: ps.caught,
  });
  st.tr[0].shields = pair[0].shields;
  st.tr[1].shields = pair[1].shields;
  st.tr[0].shieldsUsed = Math.max(st.tr[0].shieldsUsed, pair[0].shieldsUsed);
  st.tr[1].shieldsUsed = Math.max(st.tr[1].shieldsUsed, pair[1].shieldsUsed);

  if (sink) {
    for (const fe of res.formEvents) {
      sink.events.push({ turn: st.turn, side: fe.side, slot: st.tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
    }
    sink.events.push({ ...res.event, slot: st.tr[atk].active });
    actions.push(...res.formActions, res.action);
  }

  // Complete defender's in-progress fast move if not a CMP tie and defender survived.
  if (!ps.cmp && pair[def].hp > 0 && pair[def].busy > 0) {
    const fd = damage(pair[def].f, pair[def].atkStage, pair[atk].f, pair[atk].defStage, pair[def].f.fast);
    const feff = effectiveness(pair[def].f.fast.type, pair[atk].f.types);
    pair[atk].hp = Math.max(0, pair[atk].hp - fd);
    pair[def].energy = Math.min(100, pair[def].energy + pair[def].f.fast.energyGain);
    pair[def].fastHits++;
    pair[def].busy = 0;
    if (sink) {
      actions.push({
        side: def,
        kind: 'fast',
        move: pair[def].f.fast.id,
        moveType: pair[def].f.fast.type,
        damage: fd,
        eff: feff,
        effTag: effTagOf(feff),
        energyGain: pair[def].f.fast.energyGain,
        turns: pair[def].f.fast.turns,
        sneak: ps.startedFast,
        ...(ps.freeTurns > 0 ? { freeTurns: ps.freeTurns } : {}),
      });
    }
  } else if (pair[def].hp <= 0) {
    pair[def].busy = 0;
  }

  st.turn++;
  tickTimers(st, true);
  for (const side of [0, 1] as const) {
    const hpShift = checkHpFormChange(pair[side]);
    if (hpShift && sink) {
      sink.events.push({ turn: st.turn, side, slot: st.tr[side].active, kind: 'form', ...hpShift });
      actions.push({ side, kind: 'form', ...hpShift });
    }
    if (pair[side].hp <= 0 && sink) {
      sink.events.push({ turn: st.turn, side, slot: st.tr[side].active, kind: 'fainted' });
      actions.push({ side, kind: 'fainted' });
    }
  }
  pushFrame(st, actions, sink);

  // Queue the second CMP charged move immediately if both fighters survived.
  if (ps.queuedCmpMove && pair[0].hp > 0 && pair[1].hp > 0 && st.clock < MAX_BATTLE_TURNS && st.turn < MAX_BATTLE_TURNS) {
    st.afterCharged = false;
    const second = def;
    const first = atk;
    const canShield2 = st.tr[first].shields > 0 && !hasDisguise(pair[first]);
    st.pendingShield = {
      attacker: second,
      defender: first,
      move: ps.queuedCmpMove,
      energyBefore: pair[second].energy,
      cmp: true,
      freeTurns: 0,
      startedFast: false,
      caught: false,
      queuedCmpMove: null,
    };
    if (!canShield2) {
      resolvePendingShield(st, false, buffMode, rng, sink);
    }
  } else {
    st.afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
  }
}

/** Auto-advance single-option forced switches & pure fast-move turns until the next real decision point or terminal state. */
function fastForward(st: SimState, buffMode: BuffMode, rng: () => number, sink?: TraceSink) {
  while (!isTerminal(st)) {
    if (st.pendingShield) {
      const def = st.tr[st.pendingShield.defender];
      const defAct = def.team[def.active]!;
      if (def.shields > 0 && !hasDisguise(defAct)) return; // Real shield choice!
      resolvePendingShield(st, false, buffMode, rng, sink);
      continue;
    }

    // Forced switches after KO: auto-enter if only 1 bench Pokémon alive; pause if 2 alive!
    const dead0 = st.tr[0].team[st.tr[0].active]!.hp <= 0;
    const dead1 = st.tr[1].team[st.tr[1].active]!.hp <= 0;
    if (dead0 || dead1) {
      st.afterCharged = false;
      const opt0 = dead0 ? aliveIndices(st.tr[0], true) : [];
      const opt1 = dead1 ? aliveIndices(st.tr[1], true) : [];
      if (opt0.length > 1 || opt1.length > 1) return; // Real forced-switch choice!
      const actions: TeamFrameAction[] = [];
      if (dead0 && opt0.length === 1) {
        const sw = doSwitch(st.tr[0], opt0[0]!, true);
        if (sink) {
          sink.events.push({ turn: st.turn, side: 0, slot: opt0[0]!, kind: 'switch', ...sw, forced: true });
          actions.push({ side: 0, kind: 'switch', ...sw, forced: true, name: st.tr[0].team[opt0[0]!]!.f.name });
        }
      }
      if (dead1 && opt1.length === 1) {
        const sw = doSwitch(st.tr[1], opt1[0]!, true);
        if (sink) {
          sink.events.push({ turn: st.turn, side: 1, slot: opt1[0]!, kind: 'switch', ...sw, forced: true });
          actions.push({ side: 1, kind: 'switch', ...sw, forced: true, name: st.tr[1].team[opt1[0]!]!.f.name });
        }
      }
      pushFrame(st, actions, sink);
      continue;
    }

    const a0 = legalTurnActions(st, 0);
    const a1 = legalTurnActions(st, 1);
    if (a0.length > 1 || a1.length > 1) return; // Real simultaneous decision point!

    // Pure forced fast-move tick.
    stepFastTick(st, [false, false], sink);
  }
}

function stepFastTick(st: SimState, switched: [boolean, boolean], sink?: TraceSink, preActions?: TeamFrameAction[]) {
  const actions: TeamFrameAction[] = preActions ? [...preActions] : [];
  const p0 = st.tr[0].team[st.tr[0].active]!;
  const p1 = st.tr[1].team[st.tr[1].active]!;
  const pair: [SideState, SideState] = [p0, p1];

  for (const i of [0, 1] as const) {
    if (!switched[i] && pair[i].busy === 0) {
      pair[i].busy = Math.max(1, pair[i].f.fast.turns);
      if (sink && pair[i].f.fast.turns > 1) {
        actions.push({ side: i, kind: 'fast_start', move: pair[i].f.fast.id, moveType: pair[i].f.fast.type, turns: pair[i].f.fast.turns });
      }
    }
  }
  const land0 = !switched[0] && p0.busy > 0 && --p0.busy === 0;
  const land1 = !switched[1] && p1.busy > 0 && --p1.busy === 0;
  const d0 = land0 ? damage(p0.f, p0.atkStage, p1.f, p1.defStage, p0.f.fast) : 0;
  const d1 = land1 ? damage(p1.f, p1.atkStage, p0.f, p0.defStage, p1.f.fast) : 0;

  if (land0) {
    p1.hp = Math.max(0, p1.hp - d0);
    p0.energy = Math.min(100, p0.energy + p0.f.fast.energyGain);
    p0.fastHits++;
    if (sink) {
      const eff = effectiveness(p0.f.fast.type, p1.f.types);
      actions.push({
        side: 0,
        kind: 'fast',
        move: p0.f.fast.id,
        moveType: p0.f.fast.type,
        damage: d0,
        eff,
        effTag: effTagOf(eff),
        energyGain: p0.f.fast.energyGain,
        turns: p0.f.fast.turns,
      });
    }
  }
  if (land1) {
    p0.hp = Math.max(0, p0.hp - d1);
    p1.energy = Math.min(100, p1.energy + p1.f.fast.energyGain);
    p1.fastHits++;
    if (sink) {
      const eff = effectiveness(p1.f.fast.type, p0.f.types);
      actions.push({
        side: 1,
        kind: 'fast',
        move: p1.f.fast.id,
        moveType: p1.f.fast.type,
        damage: d1,
        eff,
        effTag: effTagOf(eff),
        energyGain: p1.f.fast.energyGain,
        turns: p1.f.fast.turns,
      });
    }
  }

  st.turn++;
  tickTimers(st, false);
  st.afterCharged = false;
  for (const side of [0, 1] as const) {
    const hpShift = checkHpFormChange(pair[side]);
    if (hpShift && sink) {
      sink.events.push({ turn: st.turn, side, slot: st.tr[side].active, kind: 'form', ...hpShift });
      actions.push({ side, kind: 'form', ...hpShift });
    }
    if (pair[side].hp <= 0 && sink) {
      sink.events.push({ turn: st.turn, side, slot: st.tr[side].active, kind: 'fainted' });
      actions.push({ side, kind: 'fainted' });
    }
  }
  pushFrame(st, actions, sink);
}

/**
 * Curated tactical legal action set for side `i` on a simultaneous turn.
 * Always keeps branching tight (`1..5` actions) while covering EVERY real GBL skill move:
 *   - `fast` (stay & farm / hold energy)
 *   - Every ready `charged` move (bait vs nuke / Throw & Dip)
 *   - `switch` on Turn 0 (opening safe-swap), right after opponent switches (counter-swap),
 *     right after self-debuff (Throw & Dip exit), when opponent hits charged energy (Sac Swap / Catch!),
 *     or periodically when losing the matchup.
 */
function legalTurnActions(st: SimState, side: 0 | 1): MctsAction[] {
  const me = st.tr[side];
  const op = st.tr[(1 - side) as 0 | 1];
  const act = me.team[me.active]!;
  const opp = op.team[op.active]!;
  const actions: MctsAction[] = [{ kind: 'fast' }];
  if (act.busy > 0) return actions;

  // Ready charged moves.
  for (let ci = 0; ci < act.f.charged.length; ci++) {
    const m = act.f.charged[ci]!;
    if (m.energy <= act.energy) actions.push({ kind: 'charged', index: ci, moveId: m.id });
  }

  // Voluntary switches at strategically meaningful moments (prevents pointless turn-by-turn swap spam!).
  if (me.switchCd === 0) {
    const bench = aliveIndices(me, true);
    if (bench.length > 0) {
      const oppMinCost = opp.f.charged.reduce((mn, c) => Math.min(mn, c.energy), 100);
      const isOpening = st.turn === 0;
      const isCounterSwap = op.justSwitchedIn === 1;
      const isDebuffed = act.atkStage <= -2 || act.defStage <= -2;
      const isCatchWindow = opp.busy === 0 && opp.energy >= oppMinCost && opp.energy - opp.f.fast.energyGain < oppMinCost;
      const isBadCheck = st.turn > 0 && st.turn % 12 === 0 && staticMatchup(act, opp, me.shields, op.shields) < -0.1;
      if (isOpening || isCounterSwap || isDebuffed || isCatchWindow || isBadCheck || st.afterCharged) {
        for (const bi of bench) actions.push({ kind: 'switch', toIndex: bi });
      }
    }
  }
  return actions;
}

function applySimultaneous(
  st: SimState,
  act0: MctsAction,
  act1: MctsAction,
  buffMode: BuffMode,
  rng: () => number,
  sink?: TraceSink,
) {
  const zeroTurnSw = st.afterCharged;
  st.afterCharged = false;
  const actions: TeamFrameAction[] = [];
  const switched: [boolean, boolean] = [false, false];
  const chosen: [MctsAction, MctsAction] = [act0, act1];

  // 1. Apply switches first (both players committed simultaneously BEFORE seeing the other's switch!).
  for (const i of [0, 1] as const) {
    const a = chosen[i];
    if (a.kind === 'switch' && st.tr[i].switchCd === 0 && st.tr[i].team[a.toIndex]?.hp && a.toIndex !== st.tr[i].active) {
      const sw = doSwitch(st.tr[i], a.toIndex, false);
      switched[i] = true;
      if (sink) {
        sink.events.push({ turn: st.turn, side: i, slot: a.toIndex, kind: 'switch', ...sw, forced: false });
        actions.push({ side: i, kind: 'switch', ...sw, forced: false, name: st.tr[i].team[a.toIndex]!.f.name });
      }
    }
  }
  const swBusy: [boolean, boolean] = [switched[0] && !zeroTurnSw, switched[1] && !zeroTurnSw];

  const pair: [SideState, SideState] = [st.tr[0].team[st.tr[0].active]!, st.tr[1].team[st.tr[1].active]!];
  const moveOf = (i: 0 | 1): BattleMove | null => {
    const a = chosen[i];
    if (switched[i] || a.kind !== 'charged' || pair[i].busy > 0) return null;
    const m = pair[i].f.charged[a.index];
    return m && m.energy <= pair[i].energy ? m : null;
  };
  const m0 = moveOf(0);
  const m1 = moveOf(1);

  // 2. CMP tie: raw effective Attack decides priority; second queued move executes right after.
  if (m0 && m1) {
    // An exact tie is the game's coin flip (pure in the turn, so every rollout of a line agrees).
    const first = cmpFirst(pair[0].f, pair[1].f, st.turn).first;
    const second: 0 | 1 = (1 - first) as 0 | 1;
    const firstMove = first === 0 ? m0 : m1;
    const secondMove = second === 0 ? m0 : m1;
    st.pendingShield = {
      attacker: first,
      defender: second,
      move: firstMove,
      energyBefore: pair[first].energy,
      cmp: true,
      freeTurns: 0,
      startedFast: false,
      caught: false,
      queuedCmpMove: secondMove,
    };
    if (st.tr[second].shields === 0 || hasDisguise(pair[second])) {
      resolvePendingShield(st, false, buffMode, rng, sink);
    }
    return;
  }

  // 3. Single charged move (opponent may have just swapped in -> `caught: true`!).
  if (m0 || m1) {
    const c: 0 | 1 = m0 ? 0 : 1;
    const o: 0 | 1 = (1 - c) as 0 | 1;
    const cm = (m0 ?? m1)!;
    const startedFast = !swBusy[o] && pair[o].busy === 0;
    if (startedFast) pair[o].busy = Math.max(1, pair[o].f.fast.turns);
    const freeTurns = pair[o].busy > 0 ? Math.max(0, pair[o].busy - 1) : 0;
    if (sink && actions.length) {
      // Preserve switch visual action alongside the caught charged move on the next frame via a 0-turn snapshot.
      pushFrame(st, actions, sink);
    }
    st.pendingShield = {
      attacker: c,
      defender: o,
      move: cm,
      energyBefore: pair[c].energy,
      cmp: false,
      freeTurns,
      startedFast,
      caught: switched[o],
      queuedCmpMove: null,
    };
    if (st.tr[o].shields === 0 || hasDisguise(pair[o])) {
      resolvePendingShield(st, false, buffMode, rng, sink);
    }
    return;
  }

  // 4. Both threw fast moves (or swapped; 0-turn post-charged switch immediately starts its fast move!).
  stepFastTick(st, swBusy, sink, actions);
}

/**
 * 100% NON-PEEKING public bait-vs-nuke distribution derived strictly from `atkEnergyBefore`
 * and the attacker's known moveset (mirrors `public_bait_nuke_dist` in `tools/pvp-rust/src/mcts.rs`).
 */
function publicBaitNukeDist(
  atk: SideState,
  def: SideState,
  atkEnergyBefore: number,
): { baitIdx: number; nukeIdx: number; pBait: number } | null {
  const cs = atk.f.charged;
  const aff: number[] = [];
  for (let i = 0; i < cs.length; i++) {
    if (cs[i]!.energy <= atkEnergyBefore) aff.push(i);
  }
  if (aff.length < 2) return null;
  let nukeIdx = aff[0]!;
  let nukeDmg = damage(atk.f, atk.atkStage, def.f, def.defStage, cs[nukeIdx]!);
  for (let k = 1; k < aff.length; k++) {
    const i = aff[k]!;
    const d = damage(atk.f, atk.atkStage, def.f, def.defStage, cs[i]!);
    if (d > nukeDmg) {
      nukeDmg = d;
      nukeIdx = i;
    }
  }
  let baitIdx = -1;
  for (const i of aff) {
    if (i === nukeIdx) continue;
    const m = cs[i]!;
    const d = moveBuffDeltas(m);
    const harsh = d.chance >= 1 && d.self && (d.self[0] <= -2 || d.self[1] <= -2);
    if (!harsh && m.energy + 5 <= cs[nukeIdx]!.energy && (baitIdx < 0 || m.energy < cs[baitIdx]!.energy)) {
      baitIdx = i;
    }
  }
  if (baitIdx < 0) return null;
  const baitDmg = damage(atk.f, atk.atkStage, def.f, def.defStage, cs[baitIdx]!);
  if (nukeDmg < baitDmg * 1.12) return null;
  const bd = moveBuffDeltas(cs[baitIdx]!);
  const isUtil =
    bd.chance >= 1 &&
    ((bd.self?.[0] ?? 0) > 0 || (bd.self?.[1] ?? 0) > 0 || (bd.opponent?.[0] ?? 0) < 0 || (bd.opponent?.[1] ?? 0) < 0);
  const nd = moveBuffDeltas(cs[nukeIdx]!);
  const nukeHarsh = nd.chance >= 1 && nd.self && (nd.self[0] <= -2 || nd.self[1] <= -2);
  const pBait = isUtil && nukeHarsh ? 0.74 : isUtil || nukeHarsh ? 0.64 : 0.54;
  return { baitIdx, nukeIdx, pBait };
}

/** Fast optimal-timing + Nash bait/nuke tactical rollout policy (turn-count-neutral: never penalizes 1t/2t moves!). */
function rolloutTurnAction(st: SimState, side: 0 | 1, legal: MctsAction[], rng: () => number): MctsAction {
  if (legal.length === 1) return legal[0]!;

  const me = st.tr[side];
  const op = st.tr[(1 - side) as 0 | 1];
  const act = me.team[me.active]!;
  const opp = op.team[op.active]!;

  // Voluntary tactical switch checks (Throw & Dip, counter-swap, bad opening lead, low-HP sac swap).
  const swaps = legal.filter((a): a is Extract<MctsAction, { kind: 'switch' }> => a.kind === 'switch');
  if (swaps.length > 0) {
    const curScore = staticMatchup(act, opp, me.shields, op.shields);
    let bestSw = swaps[0]!;
    let bestScore = -99;
    for (const sw of swaps) {
      const sc = staticMatchup(me.team[sw.toIndex]!, opp, me.shields, op.shields);
      if (sc > bestScore) {
        bestScore = sc;
        bestSw = sw;
      }
    }
    if ((act.atkStage <= -2 || act.defStage <= -2) && act.hp > act.hpMax * 0.2 && act.energy < 45) {
      return bestSw;
    }
    if (op.switchCd > 40 && curScore < -0.08 && bestScore > curScore + 0.28) return bestSw;
    if (st.turn === 0 && curScore < -0.22 && bestScore > curScore + 0.25) return bestSw;
    if (me.shields === 0 && opp.busy === 0) {
      const oppThreat = opp.f.charged
        .filter((c) => c.energy <= opp.energy)
        .reduce((mx, c) => Math.max(mx, damage(opp.f, opp.atkStage, act.f, act.defStage, c)), 0);
      if (oppThreat >= act.hp && (act.hp > act.hpMax * 0.25 || act.energy >= 35)) {
        const sac = swaps.find((s) => me.team[s.toIndex]!.hp <= me.team[s.toIndex]!.hpMax * 0.18);
        if (sac) return sac;
      }
    }
  }

  const chargeds = legal.filter((a): a is Extract<MctsAction, { kind: 'charged' }> => a.kind === 'charged');
  if (!chargeds.length) return legal[0]!;

  // Reuse the exact optimal-timing, buff-aware `decideChargedMove` AI (zero 4t/5t free-turn leakage!).
  act.shields = me.shields;
  opp.shields = op.shields;
  const pick = decideChargedMove(act, opp);
  if (!pick) return legal[0]!;

  // Turn-count-neutral 2×2 Nash bait/nuke mix when throwing into shields.
  if (op.shields > 0 && chargeds.length >= 2 && !hasDisguise(opp)) {
    const dist = publicBaitNukeDist(act, opp, act.energy);
    if (dist) {
      const chosenIdx = rng() < dist.pBait ? dist.baitIdx : dist.nukeIdx;
      const found = chargeds.find((c) => c.index === chosenIdx);
      if (found) return found;
    }
  }
  return chargeds.find((c) => act.f.charged[c.index] === pick) ?? chargeds[0]!;
}

function rolloutShield(st: SimState, rng: () => number): boolean {
  const ps = st.pendingShield!;
  const defTr = st.tr[ps.defender];
  const atkTr = st.tr[ps.attacker];
  const def = defTr.team[defTr.active]!;
  const atk = atkTr.team[atkTr.active]!;
  def.shields = defTr.shields;
  if (def.shields <= 0 || hasDisguise(def)) return false;
  let sh = decideShield(def, atk, ps.move, ps.energyBefore);
  const dist = publicBaitNukeDist(atk, def, ps.energyBefore);
  if (sh && dist) {
    const baitDmg = damage(atk.f, atk.atkStage, def.f, def.defStage, atk.f.charged[dist.baitIdx]!);
    const nukeDmg = damage(atk.f, atk.atkStage, def.f, def.defStage, atk.f.charged[dist.nukeIdx]!);
    const baitHurts = baitDmg >= def.hp || baitDmg >= def.hpMax * 0.34 || baitDmg >= def.hp * 0.45;
    if (!baitHurts) {
      const baseCall = nukeDmg >= def.hp ? (def.shields >= 2 ? 0.24 : 0.3) : def.shields >= 2 ? 0.38 : 0.46;
      const pCall = Math.max(0.18, Math.min(0.58, baseCall + (dist.pBait - 0.54) * 0.45));
      sh = rng() >= pCall;
    }
  }
  return rng() < 0.05 ? !sh : sh;
}

function rolloutForcedSwitch(t: SimTrainer, opp: SimTrainer, rng: () => number): number {
  const opts = aliveIndices(t, true);
  if (opts.length <= 1) return opts[0] ?? t.active;
  if (rng() < 0.2) return opts[Math.floor(rng() * opts.length)]!;
  const oppAct = opp.team[opp.active]!;
  return staticMatchup(t.team[opts[0]!]!, oppAct, t.shields, opp.shields) >=
    staticMatchup(t.team[opts[1]!]!, oppAct, t.shields, opp.shields)
    ? opts[0]!
    : opts[1]!;
}

function makeStats(list: MctsAction[]): ActionStat[] {
  return list.map((action) => ({ key: actionKey(action), action, n: 0, rewardSum: 0, winSum: 0, ratingSum: 0 }));
}

function createNode(st: SimState): DuctNode {
  const activeSlots: [number, number] = [st.tr[0].active, st.tr[1].active];
  if (st.pendingShield) {
    const def = st.pendingShield.defender;
    const shOpts: MctsAction[] = [{ kind: 'shield', use: true }, { kind: 'shield', use: false }];
    const noop: MctsAction[] = [{ kind: 'fast' }];
    return {
      phase: 'shield',
      actor: def,
      turn: st.turn,
      activeSlots,
      visits: 0,
      statsA: def === 0 ? makeStats(shOpts) : makeStats(noop),
      statsB: def === 1 ? makeStats(shOpts) : makeStats(noop),
      children: new Map(),
    };
  }
  const dead0 = st.tr[0].team[st.tr[0].active]!.hp <= 0;
  const dead1 = st.tr[1].team[st.tr[1].active]!.hp <= 0;
  if (dead0 || dead1) {
    const o0: MctsAction[] = dead0
      ? aliveIndices(st.tr[0], true).map((toIndex) => ({ kind: 'switch', toIndex }))
      : [{ kind: 'fast' }];
    const o1: MctsAction[] = dead1
      ? aliveIndices(st.tr[1], true).map((toIndex) => ({ kind: 'switch', toIndex }))
      : [{ kind: 'fast' }];
    return {
      phase: 'forced_switch',
      ...(dead0 && !dead1 ? { actor: 0 as const } : !dead0 && dead1 ? { actor: 1 as const } : {}),
      turn: st.turn,
      activeSlots,
      visits: 0,
      statsA: makeStats(o0),
      statsB: makeStats(o1),
      children: new Map(),
    };
  }
  return {
    phase: 'simultaneous',
    turn: st.turn,
    activeSlots,
    visits: 0,
    statsA: makeStats(legalTurnActions(st, 0)),
    statsB: makeStats(legalTurnActions(st, 1)),
    children: new Map(),
  };
}

function selectUcb(stats: ActionStat[], parentVisits: number, isMax: boolean, c: number, rng: () => number): ActionStat {
  if (stats.length === 1) return stats[0]!;
  // Try unvisited actions first (in random order for symmetry).
  const unvisited: ActionStat[] = [];
  for (const s of stats) if (s.n === 0) unvisited.push(s);
  if (unvisited.length > 0) return unvisited[Math.floor(rng() * unvisited.length)]!;

  const logN = Math.log(Math.max(1, parentVisits));
  let best = stats[0]!;
  let bestScore = -Infinity;
  for (const s of stats) {
    const mean = s.rewardSum / s.n;
    const exploit = isMax ? mean : 1 - mean;
    const ucb = exploit + c * Math.sqrt(logN / s.n);
    if (ucb > bestScore) {
      bestScore = ucb;
      best = s;
    }
  }
  return best;
}

function toOptions(stats: ActionStat[], totalVisits: number, side: 0 | 1): MctsOption[] {
  const denom = Math.max(1, totalVisits);
  return [...stats]
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n || (side === 0 ? b.winSum / b.n - a.winSum / a.n : a.winSum / a.n - b.winSum / b.n))
    .map((s) => {
      const wr0 = s.winSum / s.n;
      const rt0 = s.ratingSum / s.n;
      return {
        action: s.action,
        visits: s.n,
        sharePct: Math.round((100 * s.n) / denom),
        winPct: Math.round((side === 0 ? wr0 : 1 - wr0) * 1000) / 10,
        avgRating: Math.round(side === 0 ? rt0 : 1000 - rt0),
      };
    });
}

function applyNodeStep(
  st: SimState,
  node: DuctNode,
  a0: MctsAction,
  a1: MctsAction,
  buffMode: BuffMode,
  rng: () => number,
  sink?: TraceSink,
) {
  if (node.phase === 'shield') {
    const use = node.actor === 0 ? a0.kind === 'shield' && a0.use : a1.kind === 'shield' && a1.use;
    resolvePendingShield(st, use, buffMode, rng, sink);
    return;
  }
  if (node.phase === 'forced_switch') {
    st.afterCharged = false;
    const actions: TeamFrameAction[] = [];
    if (a0.kind === 'switch' && st.tr[0].team[st.tr[0].active]!.hp <= 0) {
      const sw = doSwitch(st.tr[0], a0.toIndex, true);
      if (sink) {
        sink.events.push({ turn: st.turn, side: 0, slot: a0.toIndex, kind: 'switch', ...sw, forced: true });
        actions.push({ side: 0, kind: 'switch', ...sw, forced: true, name: st.tr[0].team[a0.toIndex]!.f.name });
      }
    }
    if (a1.kind === 'switch' && st.tr[1].team[st.tr[1].active]!.hp <= 0) {
      const sw = doSwitch(st.tr[1], a1.toIndex, true);
      if (sink) {
        sink.events.push({ turn: st.turn, side: 1, slot: a1.toIndex, kind: 'switch', ...sw, forced: true });
        actions.push({ side: 1, kind: 'switch', ...sw, forced: true, name: st.tr[1].team[a1.toIndex]!.f.name });
      }
    }
    pushFrame(st, actions, sink);
    return;
  }
  applySimultaneous(st, a0, a1, buffMode, rng, sink);
}

/**
 * Run a full Simultaneous-Move Monte Carlo Tree Search (DUCT) on a 3v3 matchup.
 */
export function solveMcts3v3(teamA: Fighter[], teamB: Fighter[], options: MctsOptions = {}): MctsResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const shields: [number, number] = options.shields ?? [2, 2];
  const buffMode: BuffMode = options.buffMode ?? 'guaranteed';
  const targetIters = Math.max(100, Math.min(5000, Math.round(options.iterations ?? 800)));
  const c = options.exploration ?? 0.95;
  const maxTreeDepth = Math.max(4, Math.min(32, options.maxTreeDepth ?? 16));
  const useNn = options.useNn ?? true;
  const nnAlpha = Math.max(0, Math.min(1, options.nnAlpha ?? PVP_NN_WEIGHTS.blendAlpha));
  const rng = createRng(options.seed ?? 202607);

  // Baseline fixed-heuristic rating for direct comparison.
  const baseline = simulateTeam(teamA, teamB, { shields, buffMode, recordFrames: false });

  const mkTrainer = (list: Fighter[], sh: number): SimTrainer => ({
    team: list.slice(0, 3).map((f) => initSide({ ...f, shields: sh, strategy: 'optimal' })),
    active: 0,
    shields: Math.max(0, Math.min(2, sh)),
    shieldsUsed: 0,
    switchCd: 0,
    switches: 0,
    justSwitchedIn: 99,
  });

  const baseState: SimState = {
    tr: [mkTrainer(teamA, shields[0]), mkTrainer(teamB, shields[1])],
    turn: 0,
    clock: 0,
    afterCharged: false,
    pendingShield: null,
  };
  fastForward(baseState, buffMode, rng);

  const root = createNode(baseState);
  let nodesCreated = 1;
  let totalWin0 = 0;
  let totalDraw = 0;
  let totalRating0 = 0;
  let completed = 0;
  const reportEvery = Math.max(40, Math.floor(targetIters / 12));

  for (let iter = 0; iter < targetIters; iter++) {
    if (iter > 0 && iter % reportEvery === 0) {
      if (options.shouldCancel?.()) break;
      options.onProgress?.(iter, targetIters, Math.round((totalWin0 / iter) * 1000) / 10);
    }

    const st = cloneState(baseState);
    const path: { node: DuctNode; sA: ActionStat; sB: ActionStat }[] = [];
    let node = root;
    let depth = 0;

    // 1. Selection & Expansion (DUCT simultaneous decoupled UCB1).
    while (!isTerminal(st) && depth < maxTreeDepth) {
      const sA = selectUcb(node.statsA, node.visits, true, c, rng);
      const sB = selectUcb(node.statsB, node.visits, false, c, rng);
      path.push({ node, sA, sB });
      applyNodeStep(st, node, sA.action, sB.action, buffMode, rng);
      fastForward(st, buffMode, rng);
      if (isTerminal(st)) break;

      const jointKey = `${sA.key}|${sB.key}`;
      const existing = node.children.get(jointKey);
      if (!existing) {
        if (nodesCreated < 45000) {
          const child = createNode(st);
          node.children.set(jointKey, child);
          nodesCreated++;
        }
        break;
      }
      node = existing;
      depth++;
    }

    // 2. Hybrid AlphaZero leaf evaluation (blend self-play Value Net with fast tactical rollout!).
    const leafNnVal = useNn && !isTerminal(st) ? predict3v3Value(PVP_NN_WEIGHTS, encode3v3Features(st.tr[0], st.tr[1], st.turn)) : null;
    while (!isTerminal(st)) {
      if (st.pendingShield) {
        resolvePendingShield(st, rolloutShield(st, rng), buffMode, rng);
      } else {
        const d0 = st.tr[0].team[st.tr[0].active]!.hp <= 0;
        const d1 = st.tr[1].team[st.tr[1].active]!.hp <= 0;
        if (d0 || d1) {
          st.afterCharged = false;
          if (d0) doSwitch(st.tr[0], rolloutForcedSwitch(st.tr[0], st.tr[1], rng), true);
          if (d1) doSwitch(st.tr[1], rolloutForcedSwitch(st.tr[1], st.tr[0], rng), true);
        } else {
          const l0 = legalTurnActions(st, 0);
          const l1 = legalTurnActions(st, 1);
          const a0 = rolloutTurnAction(st, 0, l0, rng);
          const a1 = rolloutTurnAction(st, 1, l1, rng);
          applySimultaneous(st, a0, a1, buffMode, rng);
        }
      }
      fastForward(st, buffMode, rng);
    }

    // 3. Backpropagation along visited DUCT node/action stats.
    const outcome = evalTerminal(st);
    const backpropReward = leafNnVal !== null ? nnAlpha * leafNnVal + (1 - nnAlpha) * outcome.reward0 : outcome.reward0;
    totalWin0 += outcome.win0;
    if (outcome.winner === null) totalDraw++;
    totalRating0 += outcome.rating0;
    completed++;

    for (let k = path.length - 1; k >= 0; k--) {
      const step = path[k]!;
      step.node.visits++;
      step.sA.n++;
      step.sA.rewardSum += backpropReward;
      step.sA.winSum += outcome.win0;
      step.sA.ratingSum += outcome.rating0;
      step.sB.n++;
      step.sB.rewardSum += backpropReward;
      step.sB.winSum += outcome.win0;
      step.sB.ratingSum += outcome.rating0;
    }
  }

  // Extract Principal Variation key decisions & record a full playable 3v3 replay!
  const keyDecisions: MctsDecisionStep[] = [];
  const replayState: SimState = {
    tr: [mkTrainer(teamA, shields[0]), mkTrainer(teamB, shields[1])],
    turn: 0,
    clock: 0,
    afterCharged: false,
    pendingShield: null,
  };
  const sink: TraceSink = { events: [], frames: [] };
  pushFrame(replayState, [], sink);
  const detRng = createRng((options.seed ?? 202607) + 99);
  fastForward(replayState, buffMode, detRng, sink);

  let pvNode: DuctNode | undefined = root;
  while (!isTerminal(replayState)) {
    if (pvNode && pvNode.visits >= 8) {
      const bestA = [...pvNode.statsA].sort((a, b) => b.n - a.n || b.rewardSum / Math.max(1, b.n) - a.rewardSum / Math.max(1, a.n))[0]!;
      const bestB = [...pvNode.statsB].sort((a, b) => b.n - a.n || a.rewardSum / Math.max(1, a.n) - b.rewardSum / Math.max(1, b.n))[0]!;

      if (keyDecisions.length < 6) {
        if (pvNode.phase === 'shield' && pvNode.actor !== undefined) {
          const opts = toOptions(pvNode.actor === 0 ? pvNode.statsA : pvNode.statsB, pvNode.visits, pvNode.actor);
          if (opts.length >= 2) {
            keyDecisions.push({
              turn: pvNode.turn,
              phase: 'shield',
              side: pvNode.actor,
              activeSlot: pvNode.activeSlots[pvNode.actor],
              best: opts[0]!,
              alternatives: opts.slice(1, 3),
            });
          }
        } else if (pvNode.phase === 'forced_switch' && pvNode.actor !== undefined) {
          const opts = toOptions(pvNode.actor === 0 ? pvNode.statsA : pvNode.statsB, pvNode.visits, pvNode.actor);
          if (opts.length >= 2) {
            keyDecisions.push({
              turn: pvNode.turn,
              phase: 'forced_switch',
              side: pvNode.actor,
              activeSlot: pvNode.activeSlots[pvNode.actor],
              best: opts[0]!,
              alternatives: opts.slice(1, 3),
            });
          }
        } else if (pvNode.phase === 'simultaneous' && pvNode.statsA.length >= 2) {
          const opts = toOptions(pvNode.statsA, pvNode.visits, 0);
          if (opts.length >= 2 && (pvNode.turn === 0 || opts[0]!.action.kind !== 'fast')) {
            keyDecisions.push({
              turn: pvNode.turn,
              phase: 'simultaneous',
              side: 0,
              activeSlot: pvNode.activeSlots[0],
              best: opts[0]!,
              alternatives: opts.slice(1, 3),
            });
          }
        }
      }

      applyNodeStep(replayState, pvNode, bestA.action, bestB.action, buffMode, detRng, sink);
      fastForward(replayState, buffMode, detRng, sink);
      pvNode = pvNode.children.get(`${bestA.key}|${bestB.key}`);
      continue;
    }

    // Beyond explored tree: play deterministic zero-exploration greedy tactical policy.
    const noExploreRng = () => 0.99;
    if (replayState.pendingShield) {
      resolvePendingShield(replayState, rolloutShield(replayState, noExploreRng), buffMode, detRng, sink);
    } else {
      const d0 = replayState.tr[0].team[replayState.tr[0].active]!.hp <= 0;
      const d1 = replayState.tr[1].team[replayState.tr[1].active]!.hp <= 0;
      if (d0 || d1) {
        replayState.afterCharged = false;
        const acts: TeamFrameAction[] = [];
        if (d0) {
          const to = rolloutForcedSwitch(replayState.tr[0], replayState.tr[1], noExploreRng);
          const sw = doSwitch(replayState.tr[0], to, true);
          sink.events.push({ turn: replayState.turn, side: 0, slot: to, kind: 'switch', ...sw, forced: true });
          acts.push({ side: 0, kind: 'switch', ...sw, forced: true, name: replayState.tr[0].team[to]!.f.name });
        }
        if (d1) {
          const to = rolloutForcedSwitch(replayState.tr[1], replayState.tr[0], noExploreRng);
          const sw = doSwitch(replayState.tr[1], to, true);
          sink.events.push({ turn: replayState.turn, side: 1, slot: to, kind: 'switch', ...sw, forced: true });
          acts.push({ side: 1, kind: 'switch', ...sw, forced: true, name: replayState.tr[1].team[to]!.f.name });
        }
        pushFrame(replayState, acts, sink);
      } else {
        const a0 = rolloutTurnAction(replayState, 0, legalTurnActions(replayState, 0), noExploreRng);
        const a1 = rolloutTurnAction(replayState, 1, legalTurnActions(replayState, 1), noExploreRng);
        applySimultaneous(replayState, a0, a1, buffMode, detRng, sink);
      }
    }
    fastForward(replayState, buffMode, detRng, sink);
  }

  const end = evalTerminal(replayState);
  const hpPct = (side: 0 | 1) => {
    const cur = replayState.tr[side].team.reduce((s, m) => s + m.hp, 0);
    const max = replayState.tr[side].team.reduce((s, m) => s + m.hpMax, 0) || 1;
    return Math.round((100 * cur) / max);
  };
  const bestReplay: TeamBattleResult = {
    winner: end.winner,
    turns: replayState.turn,
    clock: replayState.clock,
    rating: [end.rating0, 1000 - end.rating0],
    alive: [
      replayState.tr[0].team.filter((m) => m.hp > 0).length,
      replayState.tr[1].team.filter((m) => m.hp > 0).length,
    ],
    hpPercent: [hpPct(0), hpPct(1)],
    shieldsUsed: [
      shields[0] - replayState.tr[0].shields,
      shields[1] - replayState.tr[1].shields,
    ],
    shieldsLeft: [replayState.tr[0].shields, replayState.tr[1].shields],
    fastHits: [
      replayState.tr[0].team.reduce((s, m) => s + m.fastHits, 0),
      replayState.tr[1].team.reduce((s, m) => s + m.fastHits, 0),
    ],
    switches: [replayState.tr[0].switches, replayState.tr[1].switches],
    events: sink.events,
    frames: sink.frames,
  };

  const denom = Math.max(1, completed);
  // Use the best root action's value when available? Actually DUCT converges to the minimax/Nash value via average over root visits!
  const wr0 = Math.round((totalWin0 / denom) * 1000) / 10;
  const dr = Math.round((totalDraw / denom) * 1000) / 10;
  const expR0 = Math.round(totalRating0 / denom);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  options.onProgress?.(completed, targetIters, wr0);

  return {
    iterations: completed,
    elapsedMs: Math.round(t1 - t0),
    nodesCreated,
    winRate: [wr0, Math.round((100 - wr0) * 10) / 10],
    drawRate: dr,
    expectedRating: [expR0, 1000 - expR0],
    heuristicRating: baseline.rating,
    deltaVsHeuristic: expR0 - baseline.rating[0],
    openingOptions: toOptions(root.statsA, root.visits, 0),
    oppOpeningOptions: toOptions(root.statsB, root.visits, 1),
    keyDecisions,
    bestReplay,
    usedNn: useNn,
  };
}
