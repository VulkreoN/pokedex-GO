/**
 * Full 3v3 Pokémon GO trainer battle engine (auto-battle + interactive player-vs-AI live controller)
 * plus fast team-vs-meta analyzer (coverage / bulk / safety / consistency grades A–F & teammate suggestions).
 */
import {
  CHARGED_ANIM_TICKS,
  MAX_BATTLE_TURNS,
  checkHpFormChange,
  createRng,
  damage,
  decideChargedMove,
  decideShield,
  effTagOf,
  initSide,
  moveBuffDeltas,
  rawCmpAtk,
  cmpFirst,
  CMP_TIE_SEED,
  type CmpTie,
  resetFormOnSwitch,
  resolveChargedMove,
  simulate,
  tacticalUndercharge,
  type BattleMove,
  type BuffDelta,
  type BuffMode,
  type EffectivenessTag,
  type Fighter,
  type FrameAction,
  type SideState,
} from './battle.js';
import { effectiveness } from './typeChart.js';

/** Current Pokémon GO Battle League switch cooldown since Sept. 2025: 45 seconds = 90 turns. */
export const SWITCH_COOLDOWN_TURNS = 90;
/** Extra half-second ticks during Charged Move minigame + animation (+1 turn + 19 = 20 ticks = 10.0 s, verified on 60 fps VODs). */
export const CHARGED_ANIM_SWITCH_TICKS = CHARGED_ANIM_TICKS;

export type TeamFrameAction =
  | FrameAction
  | {
      side: 0 | 1;
      kind: 'switch';
      fromIndex: number;
      toIndex: number;
      forced: boolean;
      name: string;
    };

export interface TeamMemberSnapshot {
  hp: number;
  hpMax: number;
  energy: number;
  form?: string;
}

export interface TeamBattleFrame {
  turn: number;
  /** Real elapsed match clock in half-second ticks (+1 fast turn, +20 = 10.0 s charged move). */
  clock?: number;
  active: [number, number];
  /** HP, energy & form of every member on each side (length 1..3). */
  roster: [TeamMemberSnapshot[], TeamMemberSnapshot[]];
  /** Active fighter HP / energy / stages / busy (mirrors BattleFrame for shared rendering). */
  hp: [number, number];
  hpMax: [number, number];
  energy: [number, number];
  shields: [number, number];
  switchCd: [number, number];
  atkStage: [number, number];
  defStage: [number, number];
  busy: [number, number];
  fastHits: [number, number];
  forms: [string | undefined, string | undefined];
  actions: TeamFrameAction[];
}

export type TeamBattleEvent =
  | {
      turn: number;
      side: 0 | 1;
      slot: number;
      kind: 'charged';
      move: string;
      moveType: BattleMove['type'];
      damage: number;
      actualDamage: number;
      shielded: boolean;
      absorbed?: boolean;
      chargeMult?: number;
      caught?: boolean;
      eff: number;
      effTag: EffectivenessTag;
      cmp?: boolean;
      freeTurns?: number;
      buffs?: BuffDelta[];
    }
  | {
      turn: number;
      side: 0 | 1;
      slot: number;
      kind: 'switch';
      fromIndex: number;
      toIndex: number;
      forced: boolean;
    }
  | {
      turn: number;
      side: 0 | 1;
      slot: number;
      kind: 'form';
      from: string;
      to: string;
    }
  | {
      turn: number;
      side: 0 | 1;
      slot: number;
      kind: 'fainted';
    };

export interface TeamBattleResult {
  winner: 0 | 1 | null;
  turns: number;
  /** Real elapsed match clock in half-second ticks (+1 fast turn, +20 = 10.0 s charged move; timeout at 540 = 270 s). */
  clock: number;
  alive: [number, number];
  hpPercent: [number, number];
  shieldsUsed: [number, number];
  shieldsLeft: [number, number];
  fastHits: [number, number];
  switches: [number, number];
  rating: [number, number];
  events: TeamBattleEvent[];
  frames: TeamBattleFrame[];
}

export interface TeamSimulateOptions {
  shields?: [number, number];
  buffMode?: BuffMode;
  /** Exact CMP ties: the game's coin flip (default), or a forced side. */
  cmpTie?: CmpTie;
  seed?: number;
  recordFrames?: boolean;
  maxTurns?: number;
  /** Who decides for each side; a side without one plays the built-in rules. */
  deciders?: [TeamDecider | undefined, TeamDecider | undefined];
}

/** One side's choice for a turn, committed against the board before either side acts. */
export type TeamTurnChoice = { kind: 'fast' } | { kind: 'charged'; move: number } | { kind: 'switch'; to: number };

/** The board a decider reads: both trainers, the turn, real clock, and post-charged 0-turn switch window. */
export interface TeamDecisionView {
  turn: number;
  /** Real elapsed match clock in half-second ticks (`clock >= 540` = 270 s timeout). */
  clock?: number;
  /** True on the turn immediately following a Charged Move sequence when both sides survived (0-turn switch window). */
  afterCharged?: boolean;
  tr: readonly [TeamTrainerState, TeamTrainerState];
  /** What happened so far (charged moves thrown, swaps, faints): what each side has seen of the other. */
  events?: readonly TeamBattleEvent[];
}

/**
 * Makes one side's decisions in a 3v3 instead of the built-in rules (e.g. the strong bot). An invalid choice (a
 * fainted or unknown Pokémon, a swap still on cooldown, an unaffordable move) is played as a fast move.
 */
export interface TeamDecider {
  /** This turn's action: fast move, charged move `move` (index in the active's charged moves) or swap to `to`. */
  turn(view: TeamDecisionView, side: 0 | 1): TeamTurnChoice;
  /**
   * Whether `side` shields `move` thrown at it; `attackerEnergyBefore` is the thrower's energy before paying. `cmp`:
   * both threw this turn (CMP decided the order); `queued`: the move `side` itself will throw right after.
   */
  shield(view: TeamDecisionView, side: 0 | 1, move: BattleMove, attackerEnergyBefore: number, ctx: { cmp: boolean; queued?: BattleMove }): boolean;
  /** Which Pokémon comes in after `side`'s active fainted. */
  forced(view: TeamDecisionView, side: 0 | 1): number;
}

export type TeamTrainerState = TrainerState;

interface TrainerState {
  team: SideState[];
  active: number;
  shields: number;
  shieldsUsed: number;
  switchCd: number;
  switches: number;
  /** Turns since opponent last switched (gives a realistic 1-turn delay before counter-swapping). */
  justSwitchedIn: number;
}

function quickMatchup(me: SideState, op: SideState, myShields: number, opShields: number): number {
  if (me.hp <= 0) return 0;
  if (op.hp <= 0) return 1000;
  const res = simulate(
    {
      ...me.f,
      hp: me.hpMax,
      startHp: me.hp,
      startEnergy: me.energy,
      startBuffs: [me.atkStage, me.defStage],
      shields: Math.min(1, myShields),
      strategy: 'optimal',
    },
    {
      ...op.f,
      hp: op.hpMax,
      startHp: op.hp,
      startEnergy: op.energy,
      startBuffs: [op.atkStage, op.defStage],
      shields: Math.min(1, opShields),
      strategy: 'optimal',
    },
    { recordFrames: false, maxTurns: 180 },
  );
  return res.rating[0];
}

function pickBestSwitchIn(me: TrainerState, op: TrainerState, excludeActive = true): { idx: number; score: number } | null {
  const oppActive = op.team[op.active]!;
  const oppAlive = op.team.filter((m) => m.hp > 0);
  let best: { idx: number; score: number } | null = null;
  for (let i = 0; i < me.team.length; i++) {
    if (excludeActive && i === me.active) continue;
    const cand = me.team[i]!;
    if (cand.hp <= 0) continue;
    // Blend score vs active opponent with general safety against the remaining bench.
    const vsActive = quickMatchup(cand, oppActive, me.shields, op.shields);
    const vsBench =
      oppAlive.length > 1
        ? oppAlive.reduce((s, o) => s + quickMatchup(cand, o, Math.min(1, me.shields), Math.min(1, op.shields)), 0) / oppAlive.length
        : vsActive;
    const blended = op.switchCd > 20 ? vsActive * 0.85 + vsBench * 0.15 : vsActive * 0.65 + vsBench * 0.35;
    if (!best || blended > best.score) best = { idx: i, score: blended };
  }
  return best;
}

/**
 * Fair (non-peeking) intentional Sac Swap / Catch detector for 3v3 AI:
 * reads the opponent's *public* energy & move-count tempo to catch a predicted lethal/heavy nuke
 * on either a low-HP sacrifice (<= 18 % HP) or a resistant bench absorber (`eff <= 0.625`).
 */
function findSacOrCatchSwap(me: TrainerState, op: TrainerState): number | null {
  const act = me.team[me.active]!;
  const opp = op.team[op.active]!;
  if (me.switchCd > 0 || act.busy > 0 || opp.busy > 0) return null;

  const oppAffordable = opp.f.charged.filter((m) => m.energy <= opp.energy);
  if (!oppAffordable.length) return null;
  const worstMove = [...oppAffordable].sort(
    (x, y) => damage(opp.f, opp.atkStage, act.f, act.defStage, y) - damage(opp.f, opp.atkStage, act.f, act.defStage, x),
  )[0]!;
  const threatOnAct = damage(opp.f, opp.atkStage, act.f, act.defStage, worstMove);

  // Only attempt a catch when the active Pokémon is genuinely threatened AND worth saving.
  const actWorthSaving = act.hp > act.hpMax * 0.24 || act.energy >= 35;
  const justReached = opp.energy - opp.f.fast.energyGain < worstMove.energy;
  const isLethalNoShield = threatOnAct >= act.hp && me.shields === 0;
  if (!actWorthSaving || (!isLethalNoShield && !justReached) || threatOnAct < act.hp * 0.48) return null;

  // Don't swap out if we can outright KO an unshielded opponent right now via CMP/charged move.
  const myLethal = op.shields === 0 && act.f.charged.some((c) => c.energy <= act.energy && damage(act.f, act.atkStage, opp.f, opp.defStage, c) >= opp.hp);
  if (myLethal && rawCmpAtk(act.f) > rawCmpAtk(opp.f)) return null;

  // Priority A: Low-HP Sac Swap (<= 18 % HP bench mon with no stored charged move left).
  if (isLethalNoShield || threatOnAct >= act.hp * 0.65) {
    let bestSac: { idx: number; hpPct: number } | null = null;
    for (let i = 0; i < me.team.length; i++) {
      if (i === me.active) continue;
      const cand = me.team[i]!;
      if (cand.hp <= 0) continue;
      const hpPct = cand.hp / cand.hpMax;
      const minCost = cand.f.charged.reduce((mn, c) => Math.min(mn, c.energy), 100);
      if (hpPct <= 0.18 && cand.energy < minCost && (!bestSac || hpPct < bestSac.hpPct)) {
        bestSac = { idx: i, hpPct };
      }
    }
    if (bestSac) return bestSac.idx;
  }

  // Priority B: Resistant Catch (bench mon resists/double-resists the move and takes <= 28 % HP).
  if (isLethalNoShield || threatOnAct >= act.hp * 0.58) {
    let bestCatch: { idx: number; score: number } | null = null;
    for (let i = 0; i < me.team.length; i++) {
      if (i === me.active) continue;
      const cand = me.team[i]!;
      if (cand.hp <= cand.hpMax * 0.3) continue;
      const eff = effectiveness(worstMove.type, cand.f.types);
      if (eff > 0.63) continue;
      const hitOnCand = damage(opp.f, opp.atkStage, cand.f, cand.defStage, worstMove);
      if (hitOnCand > cand.hp * 0.28 || hitOnCand > cand.hpMax * 0.25) continue;
      const mu = quickMatchup(cand, opp, me.shields, op.shields);
      if (mu >= 410 && (!bestCatch || mu > bestCatch.score)) {
        bestCatch = { idx: i, score: mu };
      }
    }
    if (bestCatch) return bestCatch.idx;
  }
  return null;
}

/**
 * 3v3-aware charged move decision: supports "Throw & Dip" (fire a heavy self-debuff nuke like
 * Brave Bird / Close Combat / Wild Charge immediately when switch clock is up, then bail next turn).
 */
function decideTeamChargedMove(me: TrainerState, op: TrainerState): BattleMove | null {
  const act = me.team[me.active]!;
  const opp = op.team[op.active]!;
  const base = decideChargedMove(act, opp);
  if (base) return base;

  // Throw & Dip: only when switch is ready and we have a healthy bench teammate to pivot to!
  if (me.switchCd > 0 || act.hp <= act.hpMax * 0.25 || act.strategy !== 'optimal') return null;
  const hasHealthyBench = me.team.some((m, idx) => idx !== me.active && m.hp > m.hpMax * 0.35);
  if (!hasHealthyBench) return null;

  const readySelfDebuff = act.f.charged
    .filter((m) => {
      if (m.energy > act.energy) return false;
      const d = moveBuffDeltas(m);
      return d.chance >= 1 && !!d.self && (d.self[0] <= -2 || d.self[1] <= -2);
    })
    .sort((x, y) => damage(act.f, act.atkStage, opp.f, opp.defStage, y) - damage(act.f, act.atkStage, opp.f, opp.defStage, x))[0];
  if (!readySelfDebuff) return null;

  const hit = damage(act.f, act.atkStage, opp.f, opp.defStage, readySelfDebuff);
  const meaningful = hit >= opp.hp * 0.44 || hit >= opp.hpMax * 0.38;
  // Don't throw & dip early on an opponent we already comfortably beat without debuffing.
  if (meaningful && (opp.shields > 0 || hit >= opp.hp * 0.55) && act.energy < readySelfDebuff.energy * 1.7) {
    const safeAlt = act.f.charged.find((m) => {
      if (m.id === readySelfDebuff.id) return false;
      const d = moveBuffDeltas(m);
      return !(d.chance >= 1 && d.self && (d.self[0] < 0 || d.self[1] < 0));
    });
    const safeHit = safeAlt ? damage(act.f, act.atkStage, opp.f, opp.defStage, safeAlt) : 0;
    if (!safeAlt || hit >= safeHit * 1.25) return readySelfDebuff;
  }
  return null;
}

/**
 * Team-level Protect Shield economy: banks the final shield for a loaded bench closer instead of
 * wasting it on a doomed active, and protects high-energy alignment anchors.
 */
function decideTeamShield(defTr: TrainerState, atkTr: TrainerState, incomingMove: BattleMove, atkEnergyBefore: number): boolean {
  const def = defTr.team[defTr.active]!;
  const atk = atkTr.team[atkTr.active]!;
  if (defTr.shields <= 0) return false;
  // Never auto-shield over Mimikyu's unbroken Disguise.
  const dis = def.f.forms && def.f.form ? def.f.forms[def.f.form]?.change : undefined;
  if (dis?.protect && dis.trigger === 'charged_move_damage') return false;

  def.shields = defTr.shields;
  const base = decideShield(def, atk, incomingMove, atkEnergyBefore);
  const myBench = defTr.team.filter((m, idx) => idx !== defTr.active && m.hp > 0);
  if (!myBench.length) return base;

  const oppBenchAlive = atkTr.team.some((m, idx) => idx !== atkTr.active && m.hp > 0);
  const myMinCost = def.f.charged.reduce((mn, c) => Math.min(mn, c.energy), 100);
  const canRetaliate = def.energy >= myMinCost;

  // Save our final shield for a healthy/loaded closer when active is nearly down with no energy to fire back.
  if (base && defTr.shields === 1 && oppBenchAlive && !canRetaliate && def.hp < def.hpMax * 0.34) {
    const hasLoadedCloser = myBench.some((m) => m.hp > m.hpMax * 0.55 && (m.energy >= 35 || m.hp > m.hpMax * 0.78));
    if (hasLoadedCloser) return false;
  }

  // Invest a shield to preserve a high-energy active Pokémon that threatens the remaining enemy team.
  if (!base && def.energy >= 45 && def.f.form !== 'aegislash_shield' && def.f.form !== 'cramorant_gulping' && def.f.form !== 'cramorant_gorging') {
    const affordable = atk.f.charged.filter((m) => m.energy <= atkEnergyBefore);
    const perceived = affordable.length
      ? Math.max(...affordable.map((m) => damage(atk.f, atk.atkStage, def.f, def.defStage, m)))
      : damage(atk.f, atk.atkStage, def.f, def.defStage, incomingMove);
    if (perceived >= def.hp * 0.34 && (defTr.shields >= 2 || perceived >= def.hp * 0.55)) {
      return true;
    }
  }
  return base;
}

function maybeAiVoluntarySwitch(me: TrainerState, op: TrainerState, turn: number): number | null {
  if (me.switchCd > 0) return null;
  const aliveBench = me.team.filter((m, idx) => idx !== me.active && m.hp > 0);
  if (!aliveBench.length) return null;

  const act = me.team[me.active]!;
  const opp = op.team[op.active]!;
  if (act.busy > 0) return null;

  // 1. Throw & Dip: bail immediately after heavy self-debuff (-2/-3 ATK or DEF) to purge stages cleanly!
  if ((act.atkStage <= -2 || act.defStage <= -2) && act.hp > act.hpMax * 0.18 && act.energy < 45) {
    const pick = pickBestSwitchIn(me, op, true);
    if (pick && pick.score >= 340) return pick.idx;
  }

  // 2. Intentional Sac Swap / Resistant Catch on opponent's move-count tempo.
  const catchSlot = findSacOrCatchSwap(me, op);
  if (catchSlot !== null) return catchSlot;

  // 3. Bad-lead safe-swap / counter-swap (checked at lead, right after opponent swap, or periodically).
  const shouldCheck = turn === 0 || turn === 2 || op.justSwitchedIn === 1 || (turn > 0 && turn % 16 === 0);
  if (!shouldCheck) return null;

  const curScore = quickMatchup(act, opp, me.shields, op.shields);

  // Counter-swap hard if opponent is switch-locked and we have a clear answer.
  if (op.switchCd > 40 && curScore < 470) {
    const pick = pickBestSwitchIn(me, op, true);
    if (pick && pick.score >= curScore + 115 && pick.score >= 540) return pick.idx;
  }

  // Safe-swap out of a hard losing lead/matchup (don't swap away a near-dead Pokémon unless carrying a nuke).
  if (curScore < 395 && act.hp > act.hpMax * 0.38) {
    const pick = pickBestSwitchIn(me, op, true);
    if (pick && pick.score >= curScore + 110) return pick.idx;
  }

  return null;
}

function performSwitch(t: TrainerState, toIndex: number, forced: boolean): { fromIndex: number; toIndex: number } {
  const fromIndex = t.active;
  const leaving = t.team[fromIndex]!;
  // Pokémon GO resets stat stages on switch-out, EXCEPT Mimikyu's broken Disguise (−1 DEF persists all match!).
  leaving.atkStage = 0;
  leaving.defStage = leaving.disguiseBroken ? -1 : 0;
  // Reset forms with `resetOnSwitch: true` (Aegislash -> Shield, Morpeko -> Full Belly, Cramorant -> base).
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

/** A decider's choice as the engine can play it: a swap or charged move that isn't possible becomes a fast move. */
function validChoice(t: TrainerState, c: TeamTurnChoice): TeamTurnChoice {
  const me = t.team[t.active]!;
  if (c.kind === 'switch') {
    const ok = c.to !== t.active && (t.team[c.to]?.hp ?? 0) > 0 && t.switchCd === 0;
    return ok ? c : { kind: 'fast' };
  }
  if (c.kind === 'charged') {
    const m = me.f.charged[c.move];
    return m && me.busy === 0 && me.energy >= m.energy ? c : { kind: 'fast' };
  }
  return c;
}

function makeTeamFrame(tr: [TrainerState, TrainerState], turn: number, actions: TeamFrameAction[], clock = turn): TeamBattleFrame {
  const a = tr[0].team[tr[0].active]!;
  const b = tr[1].team[tr[1].active]!;
  return {
    turn,
    clock,
    active: [tr[0].active, tr[1].active],
    roster: [
      tr[0].team.map((m) => ({ hp: m.hp, hpMax: m.hpMax, energy: m.energy, form: m.f.form })),
      tr[1].team.map((m) => ({ hp: m.hp, hpMax: m.hpMax, energy: m.energy, form: m.f.form })),
    ],
    hp: [a.hp, b.hp],
    hpMax: [a.hpMax, b.hpMax],
    energy: [a.energy, b.energy],
    shields: [tr[0].shields, tr[1].shields],
    switchCd: [tr[0].switchCd, tr[1].switchCd],
    atkStage: [a.atkStage, b.atkStage],
    defStage: [a.defStage, b.defStage],
    busy: [a.busy, b.busy],
    fastHits: [
      tr[0].team.reduce((s, m) => s + m.fastHits, 0),
      tr[1].team.reduce((s, m) => s + m.fastHits, 0),
    ],
    forms: [a.f.form, b.f.form],
    actions,
  };
}

/** Sync shared trainer shield pool onto the active SideState before calling 1v1 resolvers, then copy back. */
function syncShieldsIn(tr: [TrainerState, TrainerState]): [SideState, SideState] {
  const a = tr[0].team[tr[0].active]!;
  const b = tr[1].team[tr[1].active]!;
  a.shields = tr[0].shields;
  b.shields = tr[1].shields;
  return [a, b];
}

function syncShieldsOut(tr: [TrainerState, TrainerState], pair: [SideState, SideState]) {
  for (const i of [0, 1] as const) {
    const spent = tr[i].shields - pair[i].shields;
    if (spent > 0) tr[i].shieldsUsed += spent;
    tr[i].shields = pair[i].shields;
  }
}

/** Run a full 3v3 (or 1–3 per side) full-auto Pokémon GO trainer battle with optimal switching & shield use. */
export function simulateTeam(teamA: Fighter[], teamB: Fighter[], options: TeamSimulateOptions = {}): TeamBattleResult {
  const shields = options.shields ?? [2, 2];
  const buffMode: BuffMode = options.buffMode ?? 'guaranteed';
  const recordFrames = options.recordFrames ?? true;
  const maxTurns = options.maxTurns ?? MAX_BATTLE_TURNS;
  const rng = buffMode === 'random' ? createRng(options.seed ?? 2026) : () => 0;

  const mkTrainer = (fighters: Fighter[], sh: number): TrainerState => ({
    team: fighters.slice(0, 3).map((f) => initSide({ ...f, shields: sh, strategy: f.strategy ?? 'optimal' })),
    active: 0,
    shields: Math.max(0, Math.min(2, sh)),
    shieldsUsed: 0,
    switchCd: 0,
    switches: 0,
    justSwitchedIn: 99,
  });

  const tr: [TrainerState, TrainerState] = [mkTrainer(teamA, shields[0]), mkTrainer(teamB, shields[1])];
  const events: TeamBattleEvent[] = [];
  const frames: TeamBattleFrame[] = [];
  const hasAlive = (i: 0 | 1) => tr[i].team.some((m) => m.hp > 0);

  if (recordFrames) frames.push(makeTeamFrame(tr, 0, [], 0));

  let turn = 0;
  let clock = 0;
  let afterCharged = false;
  while (clock < MAX_BATTLE_TURNS && turn < maxTurns && hasAlive(0) && hasAlive(1)) {
    const actions: TeamFrameAction[] = [];

    // Forced switches after KO.
    let didForced = false;
    for (const i of [0, 1] as const) {
      if (tr[i].team[tr[i].active]!.hp <= 0) {
        const pick = options.deciders?.[i]?.forced({ turn, clock, afterCharged: false, tr, events }, i);
        const next =
          pick !== undefined && pick !== tr[i].active && (tr[i].team[pick]?.hp ?? 0) > 0
            ? { idx: pick }
            : pickBestSwitchIn(tr[i], tr[(1 - i) as 0 | 1], true);
        if (next) {
          const sw = performSwitch(tr[i], next.idx, true);
          events.push({ turn, side: i, slot: next.idx, kind: 'switch', ...sw, forced: true });
          actions.push({ side: i, kind: 'switch', ...sw, forced: true, name: tr[i].team[next.idx]!.f.name });
          didForced = true;
        }
      }
    }
    if (didForced) {
      afterCharged = false;
      if (recordFrames) {
        frames.push(makeTeamFrame(tr, turn, actions, clock));
        continue;
      }
    }

    // True simultaneous 0.5 s GBL tick: both trainers commit their switch or charged decision
    // against the PRE-TURN board state (neither can peek at a same-turn swap -> authentic CATCH! plays).
    const prePair = syncShieldsIn(tr);
    const zeroTurnSw = afterCharged;
    // A decider's choice for each side, read before either side acts.
    const chosen = ([0, 1] as const).map((i) => {
      const d = options.deciders?.[i];
      return d ? validChoice(tr[i], d.turn({ turn, clock, afterCharged, tr, events }, i)) : null;
    });
    afterCharged = false;
    const wantSwitch: [number | null, number | null] = [
      chosen[0] ? (chosen[0].kind === 'switch' ? chosen[0].to : null) : maybeAiVoluntarySwitch(tr[0], tr[1], turn),
      chosen[1] ? (chosen[1].kind === 'switch' ? chosen[1].to : null) : maybeAiVoluntarySwitch(tr[1], tr[0], turn),
    ];
    const chargedOf = (i: 0 | 1): BattleMove | null => {
      if (wantSwitch[i] !== null || prePair[i].busy !== 0) return null;
      const c = chosen[i];
      if (!c) return decideTeamChargedMove(tr[i], tr[(1 - i) as 0 | 1]);
      return c.kind === 'charged' ? prePair[i].f.charged[c.move]! : null;
    };
    const charged: [BattleMove | null, BattleMove | null] = [chargedOf(0), chargedOf(1)];
    const shieldOf = (def: 0 | 1, move: BattleMove, energyBefore: number, ctx: { cmp: boolean; queued?: BattleMove } = { cmp: false }) => {
      const d = options.deciders?.[def];
      if (d && tr[def].shields > 0) return d.shield({ turn, clock, afterCharged: false, tr, events }, def, move, energyBefore, ctx);
      return decideTeamShield(tr[def], tr[(1 - def) as 0 | 1], move, energyBefore);
    };

    const switched: [boolean, boolean] = [false, false];
    for (const i of [0, 1] as const) {
      const target = wantSwitch[i];
      if (target !== null) {
        const sw = performSwitch(tr[i], target, false);
        switched[i] = true;
        events.push({ turn, side: i, slot: target, kind: 'switch', ...sw, forced: false });
        actions.push({ side: i, kind: 'switch', ...sw, forced: false, name: tr[i].team[target]!.f.name });
      }
    }
    const swBusy: [boolean, boolean] = [switched[0] && !zeroTurnSw, switched[1] && !zeroTurnSw];
    const pair = syncShieldsIn(tr);

    const tickTimers = (chargedAnim = false) => {
      const cdStep = chargedAnim ? 1 + CHARGED_ANIM_SWITCH_TICKS : 1;
      clock += cdStep;
      for (const i of [0, 1] as const) {
        if (tr[i].switchCd > 0) tr[i].switchCd = Math.max(0, tr[i].switchCd - cdStep);
        tr[i].justSwitchedIn++;
      }
    };
    const hasBench = (i: 0 | 1) => tr[i].team.some((m, idx) => idx !== tr[i].active && m.hp > 0);

    if (charged[0] && charged[1]) {
      const first = cmpFirst(pair[0].f, pair[1].f, turn, options.cmpTie, options.seed ?? CMP_TIE_SEED).first;
      const second: 0 | 1 = (1 - first) as 0 | 1;

      const uc1 = tacticalUndercharge(pair[first], pair[second], charged[first]!, hasBench(second));
      const sh1 = shieldOf(second, charged[first]!, pair[first].energy, { cmp: true, queued: charged[second]! });
      const r1 = resolveChargedMove(pair, first, charged[first]!, turn, {
        buffMode,
        rng,
        cmp: true,
        chargeMult: uc1,
        shieldOverride: sh1,
      });
      syncShieldsOut(tr, pair);
      for (const fe of r1.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
      events.push({ ...r1.event, slot: tr[first].active });
      actions.push(...r1.formActions, r1.action);
      turn++;
      tickTimers(true);
      if (pair[0].hp <= 0 || pair[1].hp <= 0) {
        afterCharged = false;
        for (const side of [0, 1] as const) {
          if (pair[side].hp <= 0) {
            events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
            actions.push({ side, kind: 'fainted' });
          }
        }
        if (recordFrames) frames.push(makeTeamFrame(tr, turn, actions, clock));
        continue;
      }
      if (recordFrames) frames.push(makeTeamFrame(tr, turn, actions, clock));

      if (clock < MAX_BATTLE_TURNS && turn < maxTurns && pair[0].hp > 0 && pair[1].hp > 0) {
        const actions2: TeamFrameAction[] = [];
        syncShieldsIn(tr);
        const uc2 = tacticalUndercharge(pair[second], pair[first], charged[second]!, hasBench(first));
        const sh2 = shieldOf(first, charged[second]!, pair[second].energy, { cmp: true });
        const r2 = resolveChargedMove(pair, second, charged[second]!, turn, {
          buffMode,
          rng,
          cmp: true,
          chargeMult: uc2,
          shieldOverride: sh2,
        });
        syncShieldsOut(tr, pair);
        for (const fe of r2.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
        events.push({ ...r2.event, slot: tr[second].active });
        actions2.push(...r2.formActions, r2.action);
        turn++;
        tickTimers(true);
        afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
        for (const side of [0, 1] as const) {
          if (pair[side].hp <= 0) {
            events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
            actions2.push({ side, kind: 'fainted' });
          }
        }
        if (recordFrames) frames.push(makeTeamFrame(tr, turn, actions2, clock));
      } else {
        afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
      }
      continue;
    }

    if (charged[0] || charged[1]) {
      const c: 0 | 1 = charged[0] ? 0 : 1;
      const o: 0 | 1 = (1 - c) as 0 | 1;
      const op = pair[o];
      const me = pair[c];

      const startedHere = !swBusy[o] && op.busy === 0;
      if (startedHere) op.busy = Math.max(1, op.f.fast.turns);
      const freeTurns = op.busy > 0 ? Math.max(0, op.busy - 1) : 0;

      const uc = tacticalUndercharge(me, op, charged[c]!, hasBench(o));
      const sh = shieldOf(o, charged[c]!, me.energy);
      const res = resolveChargedMove(pair, c, charged[c]!, turn, {
        buffMode,
        rng,
        freeTurns,
        chargeMult: uc,
        shieldOverride: sh,
        caught: switched[o],
      });
      syncShieldsOut(tr, pair);
      for (const fe of res.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
      events.push({ ...res.event, slot: tr[c].active });
      actions.push(...res.formActions, res.action);

      if (op.hp > 0 && op.busy > 0) {
        const fd = damage(op.f, op.atkStage, me.f, me.defStage, op.f.fast);
        const feff = effectiveness(op.f.fast.type, me.f.types);
        me.hp = Math.max(0, me.hp - fd);
        op.energy = Math.min(100, op.energy + op.f.fast.energyGain);
        op.fastHits++;
        op.busy = 0;
        actions.push({
          side: o,
          kind: 'fast',
          move: op.f.fast.id,
          moveType: op.f.fast.type,
          damage: fd,
          eff: feff,
          effTag: effTagOf(feff),
          energyGain: op.f.fast.energyGain,
          turns: op.f.fast.turns,
          sneak: startedHere,
          ...(freeTurns > 0 ? { freeTurns } : {}),
        });
      } else if (op.hp <= 0) {
        op.busy = 0;
      }

      turn++;
      tickTimers(true);
      afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
      for (const side of [0, 1] as const) {
        const hpShift = checkHpFormChange(pair[side]);
        if (hpShift) {
          events.push({ turn, side, slot: tr[side].active, kind: 'form', ...hpShift });
          actions.push({ side, kind: 'form', ...hpShift });
        }
        if (pair[side].hp === 0) {
          events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
          actions.push({ side, kind: 'fainted' });
        }
      }
      if (recordFrames) frames.push(makeTeamFrame(tr, turn, actions, clock));
      continue;
    }

    // Fast move turn (mid-battle switch occupies 1 turn; post-charged 0-turn switch starts its fast move immediately!).
    for (const i of [0, 1] as const) {
      if (!swBusy[i] && pair[i].busy === 0) {
        pair[i].busy = Math.max(1, pair[i].f.fast.turns);
        if (recordFrames && pair[i].f.fast.turns > 1) {
          actions.push({ side: i, kind: 'fast_start', move: pair[i].f.fast.id, moveType: pair[i].f.fast.type, turns: pair[i].f.fast.turns });
        }
      }
    }
    const landing = ([0, 1] as const).filter((i) => !swBusy[i] && pair[i].busy > 0 && --pair[i].busy === 0);
    const hits = landing.map((i) => {
      const me = pair[i];
      const op = pair[(1 - i) as 0 | 1];
      return { i, d: damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast), eff: effectiveness(me.f.fast.type, op.f.types) };
    });
    for (const { i, d, eff } of hits) {
      const me = pair[i];
      const op = pair[(1 - i) as 0 | 1];
      op.hp = Math.max(0, op.hp - d);
      me.energy = Math.min(100, me.energy + me.f.fast.energyGain);
      me.fastHits++;
      if (recordFrames) {
        actions.push({
          side: i,
          kind: 'fast',
          move: me.f.fast.id,
          moveType: me.f.fast.type,
          damage: d,
          eff,
          effTag: effTagOf(eff),
          energyGain: me.f.fast.energyGain,
          turns: me.f.fast.turns,
        });
      }
    }

    turn++;
    tickTimers();
    for (const side of [0, 1] as const) {
      const hpShift = checkHpFormChange(pair[side]);
      if (hpShift) {
        events.push({ turn, side, slot: tr[side].active, kind: 'form', ...hpShift });
        if (recordFrames) actions.push({ side, kind: 'form', ...hpShift });
      }
      if (pair[side].hp === 0) {
        events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
        if (recordFrames) actions.push({ side, kind: 'fainted' });
      }
    }
    if (recordFrames) frames.push(makeTeamFrame(tr, turn, actions, clock));
  }

  const alive: [number, number] = [
    tr[0].team.filter((m) => m.hp > 0).length,
    tr[1].team.filter((m) => m.hp > 0).length,
  ];
  const hpShare = (i: 0 | 1) => {
    const cur = tr[i].team.reduce((s, m) => s + m.hp, 0);
    const max = tr[i].team.reduce((s, m) => s + m.hpMax, 0) || 1;
    return cur / max;
  };
  const s0 = hpShare(0);
  const s1 = hpShare(1);
  const rating: [number, number] = [Math.round(500 * (1 - s1) + 500 * s0), Math.round(500 * (1 - s0) + 500 * s1)];
  const winner: 0 | 1 | null =
    alive[0] > 0 && alive[1] === 0
      ? 0
      : alive[1] > 0 && alive[0] === 0
        ? 1
        : alive[0] !== alive[1]
          ? alive[0] > alive[1]
            ? 0
            : 1
          : Math.abs(s0 - s1) < 1e-6
            ? null
            : s0 > s1
              ? 0
              : 1;

  return {
    winner,
    turns: turn,
    clock,
    alive,
    hpPercent: [Math.round(s0 * 1000) / 10, Math.round(s1 * 1000) / 10],
    shieldsUsed: [tr[0].shieldsUsed, tr[1].shieldsUsed],
    shieldsLeft: [tr[0].shields, tr[1].shields],
    fastHits: [
      tr[0].team.reduce((s, m) => s + m.fastHits, 0),
      tr[1].team.reduce((s, m) => s + m.fastHits, 0),
    ],
    switches: [tr[0].switches, tr[1].switches],
    rating,
    events,
    frames,
  };
}

/* ---------- Interactive Player-vs-AI live battle engine (1v1 or 3v3) ---------- */

export type LivePlayerCommand =
  | { kind: 'fast' }
  | { kind: 'idle' }
  | { kind: 'charged'; index: number; chargeMult?: number }
  | { kind: 'switch'; toIndex: number };

export interface PendingShieldPrompt {
  attackerSlot: number;
  moveId: string;
  moveType: BattleMove['type'];
  /** Exact damage if user enables coach hint mode. */
  damage: number;
  attackerEnergyBefore: number;
  /** Whether the player also queued a CMP charged move right after. */
  playerCmpMove?: BattleMove;
}

export interface LiveBattleSnapshot {
  frame: TeamBattleFrame;
  finished: boolean;
  winner: 0 | 1 | null;
  pendingShield: PendingShieldPrompt | null;
  pendingSwitch: boolean;
  /** The player's Pokémon is still in the middle of a fast move: a charged move or a swap given now waits for its end. */
  playerBusy: boolean;
  events: TeamBattleEvent[];
}

export interface LiveBattleController {
  snapshot(): LiveBattleSnapshot;
  /** Advance one 0.5 s turn with the player's command. */
  step(cmd: LivePlayerCommand): LiveBattleSnapshot;
  /** Answer an incoming AI charged move shield prompt. */
  answerShield(useShield: boolean): LiveBattleSnapshot;
  /** Choose which bench Pokémon enters after the player's active Pokémon faints. */
  chooseSwitch(toIndex: number): LiveBattleSnapshot;
}

/** Create a stateful turn-by-turn controller so a human player can battle the AI in 1v1 or 3v3! */
export function createLiveBattle(
  playerTeam: Fighter[],
  aiTeam: Fighter[],
  options: { shields?: [number, number]; buffMode?: BuffMode; seed?: number; aiDecider?: TeamDecider } = {},
): LiveBattleController {
  // Exact CMP ties are a coin flip, as in the game: a fresh one each battle.
  const cmpSeed = options.seed ?? Math.floor(Math.random() * 0x7fffffff);
  const sh = options.shields ?? [playerTeam[0]?.shields ?? 2, aiTeam[0]?.shields ?? 2];
  const buffMode: BuffMode = options.buffMode ?? 'guaranteed';
  const rng = buffMode === 'random' ? createRng(options.seed ?? Date.now()) : () => 0;
  // The AI's shield call: its decider's (e.g. the strong bot) when it has one and a shield left, else the built-in rule.
  const aiShield = (move: BattleMove, energyBefore: number, ctx: { cmp: boolean; queued?: BattleMove }) =>
    options.aiDecider && tr[1].shields > 0
      ? options.aiDecider.shield({ turn, clock, afterCharged: false, tr, events }, 1, move, energyBefore, ctx)
      : decideTeamShield(tr[1], tr[0], move, energyBefore);

  const mk = (list: Fighter[], shields: number): TrainerState => ({
    team: list.slice(0, 3).map((f) => initSide({ ...f, shields, strategy: f.strategy ?? 'optimal' })),
    active: 0,
    shields: Math.max(0, Math.min(2, shields)),
    shieldsUsed: 0,
    switchCd: 0,
    switches: 0,
    justSwitchedIn: 99,
  });

  const tr: [TrainerState, TrainerState] = [mk(playerTeam, sh[0]), mk(aiTeam, sh[1])];
  const events: TeamBattleEvent[] = [];
  let turn = 0;
  let clock = 0;
  let afterCharged = false;
  let lastFrame = makeTeamFrame(tr, 0, [], 0);
  let pendingShieldState: {
    move: BattleMove;
    energyBefore: number;
    playerCmpMove?: BattleMove;
    playerCmpMult?: number;
    playerStartedFast: boolean;
    playerFreeTurns: number;
    playerCaught: boolean;
    cmp: boolean;
  } | null = null;
  let pendingSwitch = false;
  let pendingAiSwitch: number | null = null;
  let pendingPlayerCmp: { move: BattleMove; mult?: number } | null = null;
  let finished = false;
  let winner: 0 | 1 | null = null;

  const hasAlive = (i: 0 | 1) => tr[i].team.some((m) => m.hp > 0);
  const tickTimers = (chargedAnim = false) => {
    const cdStep = chargedAnim ? 1 + CHARGED_ANIM_SWITCH_TICKS : 1;
    clock += cdStep;
    for (const i of [0, 1] as const) {
      if (tr[i].switchCd > 0) tr[i].switchCd = Math.max(0, tr[i].switchCd - cdStep);
      tr[i].justSwitchedIn++;
    }
  };

  const pickAiForced = (): number | null => {
    const pick = options.aiDecider?.forced({ turn, clock, afterCharged: false, tr, events }, 1);
    const next =
      pick !== undefined && pick !== tr[1].active && (tr[1].team[pick]?.hp ?? 0) > 0
        ? { idx: pick }
        : pickBestSwitchIn(tr[1], tr[0], true);
    return next ? next.idx : null;
  };

  const checkEnd = (actions: TeamFrameAction[]) => {
    const aAlive = hasAlive(0);
    const bAlive = hasAlive(1);
    if (!aAlive || !bAlive || clock >= MAX_BATTLE_TURNS || turn >= MAX_BATTLE_TURNS) {
      finished = true;
      const c0 = tr[0].team.filter((m) => m.hp > 0).length;
      const c1 = tr[1].team.filter((m) => m.hp > 0).length;
      const s0 = tr[0].team.reduce((s, m) => s + m.hp, 0) / (tr[0].team.reduce((s, m) => s + m.hpMax, 0) || 1);
      const s1 = tr[1].team.reduce((s, m) => s + m.hp, 0) / (tr[1].team.reduce((s, m) => s + m.hpMax, 0) || 1);
      winner = !aAlive && bAlive ? 1 : aAlive && !bAlive ? 0 : c0 !== c1 ? (c0 > c1 ? 0 : 1) : s0 === s1 ? null : s0 > s1 ? 0 : 1;
      return;
    }
    const aFainted = tr[0].team[tr[0].active]!.hp <= 0;
    const bFainted = tr[1].team[tr[1].active]!.hp <= 0;
    if (!aFainted && !bFainted) return;

    afterCharged = false;
    const playerCandidates = aFainted
      ? tr[0].team.map((m, idx) => (m.hp > 0 ? idx : -1)).filter((idx) => idx >= 0)
      : [];
    const playerNeedsPrompt = aFainted && playerCandidates.length > 1;

    // Pick AI's forced switch BEFORE touching the player's slot so double-KO choices stay blind.
    // When the player also has 2+ bench options, hold AI's entry until `chooseSwitch()` so both enter together.
    if (bFainted) {
      const aiIdx = pickAiForced();
      if (aiIdx !== null) {
        if (playerNeedsPrompt) {
          pendingAiSwitch = aiIdx;
        } else {
          const sw = performSwitch(tr[1], aiIdx, true);
          events.push({ turn, side: 1, slot: aiIdx, kind: 'switch', ...sw, forced: true });
          actions.push({ side: 1, kind: 'switch', ...sw, forced: true, name: tr[1].team[aiIdx]!.f.name });
        }
      }
    }
    // Player forced switch: auto-enter if only 1 left, else prompt.
    if (aFainted) {
      if (playerCandidates.length === 1) {
        const sw = performSwitch(tr[0], playerCandidates[0]!, true);
        events.push({ turn, side: 0, slot: playerCandidates[0]!, kind: 'switch', ...sw, forced: true });
        actions.push({ side: 0, kind: 'switch', ...sw, forced: true, name: tr[0].team[playerCandidates[0]!]!.f.name });
      } else if (playerCandidates.length > 1) {
        pendingSwitch = true;
      }
    }
  };

  const snapshot = (): LiveBattleSnapshot => {
    const pair = syncShieldsIn(tr);
    return {
      frame: lastFrame,
      finished,
      winner,
      pendingShield: pendingShieldState
        ? {
            attackerSlot: tr[1].active,
            moveId: pendingShieldState.move.id,
            moveType: pendingShieldState.move.type,
            damage: damage(pair[1].f, pair[1].atkStage, pair[0].f, pair[0].defStage, pendingShieldState.move),
            attackerEnergyBefore: pendingShieldState.energyBefore,
            ...(pendingShieldState.playerCmpMove ? { playerCmpMove: pendingShieldState.playerCmpMove } : {}),
          }
        : null,
      pendingSwitch,
      playerBusy: (tr[0].team[tr[0].active]?.busy ?? 0) > 0 || pendingPlayerCmp !== null,
      events: [...events],
    };
  };

  const finishAiCharged = (useShield: boolean, initialActions: TeamFrameAction[] = []): LiveBattleSnapshot => {
    const ps = pendingShieldState!;
    pendingShieldState = null;
    const actions: TeamFrameAction[] = [...initialActions];
    const pair = syncShieldsIn(tr);
    const res = resolveChargedMove(pair, 1, ps.move, turn, {
      buffMode,
      rng,
      cmp: ps.cmp,
      freeTurns: ps.playerFreeTurns,
      shieldOverride: useShield,
      caught: ps.playerCaught,
    });
    syncShieldsOut(tr, pair);
    for (const fe of res.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
    events.push({ ...res.event, slot: tr[1].active });
    actions.push(...res.formActions, res.action);

    // Complete player's in-progress fast move if player survived and wasn't in a CMP throw.
    if (!ps.playerCmpMove && pair[0].hp > 0 && pair[0].busy > 0) {
      const fd = damage(pair[0].f, pair[0].atkStage, pair[1].f, pair[1].defStage, pair[0].f.fast);
      const feff = effectiveness(pair[0].f.fast.type, pair[1].f.types);
      pair[1].hp = Math.max(0, pair[1].hp - fd);
      pair[0].energy = Math.min(100, pair[0].energy + pair[0].f.fast.energyGain);
      pair[0].fastHits++;
      pair[0].busy = 0;
      actions.push({
        side: 0,
        kind: 'fast',
        move: pair[0].f.fast.id,
        moveType: pair[0].f.fast.type,
        damage: fd,
        eff: feff,
        effTag: effTagOf(feff),
        energyGain: pair[0].f.fast.energyGain,
        turns: pair[0].f.fast.turns,
        sneak: ps.playerStartedFast,
        ...(ps.playerFreeTurns > 0 ? { freeTurns: ps.playerFreeTurns } : {}),
      });
    } else if (pair[0].hp <= 0) {
      pair[0].busy = 0;
    }

    turn++;
    tickTimers(true);

    // If player survived and had queued a CMP charged move behind AI's, resolve it on the next frame
    // so both CMP charged moves play as two distinct beats (matching real GBL & player-wins-CMP).
    if (ps.playerCmpMove && pair[0].hp > 0 && pair[1].hp > 0 && clock < MAX_BATTLE_TURNS && turn < maxTurnsSafe()) {
      pendingPlayerCmp = { move: ps.playerCmpMove, mult: ps.playerCmpMult };
      afterCharged = false;
      lastFrame = makeTeamFrame(tr, turn, actions, clock);
      return snapshot();
    }

    afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
    for (const side of [0, 1] as const) {
      const hpShift = checkHpFormChange(pair[side]);
      if (hpShift) {
        events.push({ turn, side, slot: tr[side].active, kind: 'form', ...hpShift });
        actions.push({ side, kind: 'form', ...hpShift });
      }
      if (pair[side].hp === 0) {
        events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
        actions.push({ side, kind: 'fainted' });
      }
    }
    checkEnd(actions);
    lastFrame = makeTeamFrame(tr, turn, actions, clock);
    return snapshot();
  };

  const maxTurnsSafe = () => MAX_BATTLE_TURNS;

  return {
    snapshot,
    answerShield(useShield) {
      if (!pendingShieldState || finished) return snapshot();
      return finishAiCharged(useShield);
    },
    chooseSwitch(toIndex) {
      if (!pendingSwitch || finished) return snapshot();
      if (toIndex < 0 || toIndex >= tr[0].team.length || tr[0].team[toIndex]!.hp <= 0) return snapshot();
      pendingSwitch = false;
      afterCharged = false;
      const sw = performSwitch(tr[0], toIndex, true);
      const actions: TeamFrameAction[] = [{ side: 0, kind: 'switch', ...sw, forced: true, name: tr[0].team[toIndex]!.f.name }];
      events.push({ turn, side: 0, slot: toIndex, kind: 'switch', ...sw, forced: true });
      if (pendingAiSwitch !== null && (tr[1].team[pendingAiSwitch]?.hp ?? 0) > 0) {
        const aiIdx = pendingAiSwitch;
        pendingAiSwitch = null;
        const swAi = performSwitch(tr[1], aiIdx, true);
        actions.push({ side: 1, kind: 'switch', ...swAi, forced: true, name: tr[1].team[aiIdx]!.f.name });
        events.push({ turn, side: 1, slot: aiIdx, kind: 'switch', ...swAi, forced: true });
      } else {
        pendingAiSwitch = null;
      }
      lastFrame = makeTeamFrame(tr, turn, actions, clock);
      return snapshot();
    },
    step(cmd) {
      if (finished || pendingShieldState || pendingSwitch) return snapshot();
      const actions: TeamFrameAction[] = [];

      // Fire the player's CMP-queued charged move on its own clean beat right behind AI's CMP move.
      if (pendingPlayerCmp) {
        const queued = pendingPlayerCmp;
        pendingPlayerCmp = null;
        const pair = syncShieldsIn(tr);
        const r2 = resolveChargedMove(pair, 0, queued.move, turn, {
          buffMode,
          rng,
          cmp: true,
          chargeMult: queued.mult,
          shieldOverride: aiShield(queued.move, pair[0].energy, { cmp: true }),
        });
        syncShieldsOut(tr, pair);
        for (const fe of r2.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
        events.push({ ...r2.event, slot: tr[0].active });
        actions.push(...r2.formActions, r2.action);
        turn++;
        tickTimers(true);
        afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
        for (const side of [0, 1] as const) {
          const hpShift = checkHpFormChange(pair[side]);
          if (hpShift) {
            events.push({ turn, side, slot: tr[side].active, kind: 'form', ...hpShift });
            actions.push({ side, kind: 'form', ...hpShift });
          }
          if (pair[side].hp === 0) {
            events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
            actions.push({ side, kind: 'fainted' });
          }
        }
        checkEnd(actions);
        lastFrame = makeTeamFrame(tr, turn, actions, clock);
        return snapshot();
      }

      // Simultaneous GBL tick: AI commits its switch or charged move BEFORE seeing the player's same-turn swap!
      const prePair = syncShieldsIn(tr);
      const zeroTurnSw = afterCharged;
      const aiChoice = options.aiDecider ? validChoice(tr[1], options.aiDecider.turn({ turn, clock, afterCharged, tr, events }, 1)) : null;
      afterCharged = false;
      const aiTarget = aiChoice
        ? aiChoice.kind === 'switch'
          ? aiChoice.to
          : null
        : tr[1].team.length > 1
          ? maybeAiVoluntarySwitch(tr[1], tr[0], turn)
          : null;
      const aiMove =
        aiTarget !== null || prePair[1].busy !== 0
          ? null
          : aiChoice
            ? aiChoice.kind === 'charged'
              ? prePair[1].f.charged[aiChoice.move]!
              : null
            : decideTeamChargedMove(tr[1], tr[0]);

      let playerSwitched = false;
      if (cmd.kind === 'switch' && tr[0].switchCd === 0 && cmd.toIndex !== tr[0].active && tr[0].team[cmd.toIndex]?.hp && tr[0].team[tr[0].active]!.busy === 0) {
        const sw = performSwitch(tr[0], cmd.toIndex, false);
        playerSwitched = true;
        events.push({ turn, side: 0, slot: cmd.toIndex, kind: 'switch', ...sw, forced: false });
        actions.push({ side: 0, kind: 'switch', ...sw, forced: false, name: tr[0].team[cmd.toIndex]!.f.name });
      }

      let aiSwitched = false;
      if (aiTarget !== null) {
        const sw = performSwitch(tr[1], aiTarget, false);
        aiSwitched = true;
        events.push({ turn, side: 1, slot: aiTarget, kind: 'switch', ...sw, forced: false });
        actions.push({ side: 1, kind: 'switch', ...sw, forced: false, name: tr[1].team[aiTarget]!.f.name });
      }

      const playerSwBusy = playerSwitched && !zeroTurnSw;
      const aiSwBusy = aiSwitched && !zeroTurnSw;
      const playerAutoFast = cmd.kind === 'fast' || (playerSwitched && zeroTurnSw);

      const pair = syncShieldsIn(tr);
      const pMove =
        !playerSwitched && cmd.kind === 'charged' && pair[0].busy === 0
          ? (() => {
              const m = pair[0].f.charged[cmd.index];
              return m && pair[0].energy >= m.energy ? m : null;
            })()
          : null;
      const pMult = cmd.kind === 'charged' ? cmd.chargeMult : undefined;

      if (pMove && aiMove) {
        const playerWinsCmp = cmpFirst(pair[0].f, pair[1].f, turn, 'random', cmpSeed).first === 0;
        if (playerWinsCmp) {
          const r1 = resolveChargedMove(pair, 0, pMove, turn, {
            buffMode,
            rng,
            cmp: true,
            chargeMult: pMult,
            shieldOverride: aiShield(pMove, pair[0].energy, { cmp: true, ...(aiMove ? { queued: aiMove } : {}) }),
          });
          syncShieldsOut(tr, pair);
          for (const fe of r1.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
          events.push({ ...r1.event, slot: tr[0].active });
          actions.push(...r1.formActions, r1.action);
          turn++;
          tickTimers(true);
          if (pair[0].hp <= 0 || pair[1].hp <= 0 || clock >= MAX_BATTLE_TURNS || turn >= maxTurnsSafe()) {
            afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
            for (const side of [0, 1] as const) {
              if (pair[side].hp <= 0) {
                events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
                actions.push({ side, kind: 'fainted' });
              }
            }
            checkEnd(actions);
            lastFrame = makeTeamFrame(tr, turn, actions, clock);
            return snapshot();
          }
          lastFrame = makeTeamFrame(tr, turn, actions, clock);
          // Now AI throws its CMP-queued charged move — prompt player whenever they have shields (even with Mimikyu Disguise!).
          pendingShieldState = { move: aiMove, energyBefore: pair[1].energy, playerStartedFast: false, playerFreeTurns: 0, playerCaught: false, cmp: true };
          if (tr[0].shields > 0) return snapshot();
          return finishAiCharged(false);
        }
        // AI wins CMP: prompt shield first, then automatically fire player's CMP move if alive.
        pendingShieldState = { move: aiMove, energyBefore: pair[1].energy, playerCmpMove: pMove, playerCmpMult: pMult, playerStartedFast: false, playerFreeTurns: 0, playerCaught: false, cmp: true };
        if (tr[0].shields > 0) {
          lastFrame = makeTeamFrame(tr, turn, [], clock);
          return snapshot();
        }
        return finishAiCharged(false);
      }

      if (pMove) {
        const startedHere = !aiSwBusy && pair[1].busy === 0;
        if (startedHere) pair[1].busy = Math.max(1, pair[1].f.fast.turns);
        const freeTurns = pair[1].busy > 0 ? Math.max(0, pair[1].busy - 1) : 0;
        const res = resolveChargedMove(pair, 0, pMove, turn, {
          buffMode,
          rng,
          freeTurns,
          chargeMult: pMult,
          shieldOverride: aiShield(pMove, pair[0].energy, { cmp: false }),
          caught: aiSwitched,
        });
        syncShieldsOut(tr, pair);
        for (const fe of res.formEvents) events.push({ turn, side: fe.side, slot: tr[fe.side].active, kind: 'form', from: fe.from, to: fe.to });
        events.push({ ...res.event, slot: tr[0].active });
        actions.push(...res.formActions, res.action);
        if (pair[1].hp > 0 && pair[1].busy > 0) {
          const fd = damage(pair[1].f, pair[1].atkStage, pair[0].f, pair[0].defStage, pair[1].f.fast);
          const feff = effectiveness(pair[1].f.fast.type, pair[0].f.types);
          pair[0].hp = Math.max(0, pair[0].hp - fd);
          pair[1].energy = Math.min(100, pair[1].energy + pair[1].f.fast.energyGain);
          pair[1].fastHits++;
          pair[1].busy = 0;
          actions.push({
            side: 1,
            kind: 'fast',
            move: pair[1].f.fast.id,
            moveType: pair[1].f.fast.type,
            damage: fd,
            eff: feff,
            effTag: effTagOf(feff),
            energyGain: pair[1].f.fast.energyGain,
            turns: pair[1].f.fast.turns,
            sneak: startedHere,
            ...(freeTurns > 0 ? { freeTurns } : {}),
          });
        } else if (pair[1].hp <= 0) {
          pair[1].busy = 0;
        }
        turn++;
        tickTimers(true);
        afterCharged = pair[0].hp > 0 && pair[1].hp > 0;
        for (const side of [0, 1] as const) {
          if (pair[side].hp === 0) {
            events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
            actions.push({ side, kind: 'fainted' });
          }
        }
        checkEnd(actions);
        lastFrame = makeTeamFrame(tr, turn, actions, clock);
        return snapshot();
      }

      if (aiMove) {
        const playerStartedFast = !playerSwBusy && playerAutoFast && pair[0].busy === 0;
        if (playerStartedFast) pair[0].busy = Math.max(1, pair[0].f.fast.turns);
        const playerFreeTurns = pair[0].busy > 0 ? Math.max(0, pair[0].busy - 1) : 0;
        pendingShieldState = { move: aiMove, energyBefore: pair[1].energy, playerStartedFast, playerFreeTurns, playerCaught: playerSwitched, cmp: false };
        if (tr[0].shields > 0) {
          // Refresh `lastFrame` before prompting so a same-turn catch shows the catcher + 45 s switch timer immediately
          // (and non-catch prompts clear previous turn's actions instead of replaying them).
          lastFrame = makeTeamFrame(tr, turn, actions, clock);
          return snapshot();
        }
        return finishAiCharged(false, actions);
      }

      // Fast moves / idle (post-charged 0-turn switch starts its fast move immediately!).
      if (!playerSwBusy && playerAutoFast && pair[0].busy === 0) {
        pair[0].busy = Math.max(1, pair[0].f.fast.turns);
        if (pair[0].f.fast.turns > 1) actions.push({ side: 0, kind: 'fast_start', move: pair[0].f.fast.id, moveType: pair[0].f.fast.type, turns: pair[0].f.fast.turns });
      }
      if (!aiSwBusy && pair[1].busy === 0) {
        pair[1].busy = Math.max(1, pair[1].f.fast.turns);
        if (pair[1].f.fast.turns > 1) actions.push({ side: 1, kind: 'fast_start', move: pair[1].f.fast.id, moveType: pair[1].f.fast.type, turns: pair[1].f.fast.turns });
      }
      const landing = ([0, 1] as const).filter((i) => (i === 0 ? !playerSwBusy : !aiSwBusy) && pair[i].busy > 0 && --pair[i].busy === 0);
      const hits = landing.map((i) => {
        const me = pair[i];
        const op = pair[(1 - i) as 0 | 1];
        return { i, d: damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast), eff: effectiveness(me.f.fast.type, op.f.types) };
      });
      for (const { i, d, eff } of hits) {
        const me = pair[i];
        const op = pair[(1 - i) as 0 | 1];
        op.hp = Math.max(0, op.hp - d);
        me.energy = Math.min(100, me.energy + me.f.fast.energyGain);
        me.fastHits++;
        actions.push({
          side: i,
          kind: 'fast',
          move: me.f.fast.id,
          moveType: me.f.fast.type,
          damage: d,
          eff,
          effTag: effTagOf(eff),
          energyGain: me.f.fast.energyGain,
          turns: me.f.fast.turns,
        });
      }
      turn++;
      tickTimers();
      for (const side of [0, 1] as const) {
        const hpShift = checkHpFormChange(pair[side]);
        if (hpShift) {
          events.push({ turn, side, slot: tr[side].active, kind: 'form', ...hpShift });
          actions.push({ side, kind: 'form', ...hpShift });
        }
        if (pair[side].hp === 0) {
          events.push({ turn, side, slot: tr[side].active, kind: 'fainted' });
          actions.push({ side, kind: 'fainted' });
        }
      }
      checkEnd(actions);
      lastFrame = makeTeamFrame(tr, turn, actions, clock);
      return snapshot();
    },
  };
}

/* ---------- Real Meta-Simulated Team Analyzer & Teammate Suggester ---------- */

export type TeamGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface GradeScore {
  grade: TeamGrade;
  score: number; // 0..100
}

export interface MetaOpponent {
  id: string;
  fighter: Fighter;
  rank: number;
}

export interface TeamMetaRow {
  id: string;
  rank: number;
  /** Battle rating for each member of the user's team against this meta opponent (0..1000, >500 = win). */
  ratings: number[];
  best: number;
  worst: number;
  wins: number;
  losses: number;
}

export interface TeamMetaReport {
  rows: TeamMetaRow[];
  threats: TeamMetaRow[];
  /** Meta picks that beat >= 2/3 of the team (or every member on small squads) and no member beats above 530. */
  corebreakers: TeamMetaRow[];
  bestWins: TeamMetaRow[];
  coveredCount: number;
  totalCount: number;
  avgBestRating: number;
  /** PvPoke-style Threat Score (lower = fewer blind spots across the meta). */
  threatScore: number;
  /** Index of the best Safe Swap / Pivot (highest average rating with fewest <320 disasters). */
  bestSafeSwap: number | null;
  /** Indices `[i, j]` of the strongest synergistic Core Duo inside the squad (when team.length >= 2). */
  bestCoreDuo: { pair: [number, number]; covered: number; avgBest: number } | null;
  /** Detected team archetype when team.length === 3 (`ABB` bait-swap, `ABA` double-core, `ABC` balanced). */
  archetype: TrioArchetype | null;
  grades: {
    coverage: GradeScore;
    bulk: GradeScore;
    safety: GradeScore;
    consistency: GradeScore;
  };
}

export type WeightMode = 'equal' | 'usage' | 'rank';

export interface UnbiasedRankEntry {
  id: string;
  pvpokeRank: number;
  unbiasedRank: number;
  /** Positive = underrated by PvPoke's weighting; negative = inflated by PvPoke's high-weight matchups. */
  deltaVsPvpoke: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  avgRating: number;
  weightedRating: number;
}

/**
 * Unbiased round-robin ranking across `opponents` (every opponent counts equally 1× by default — zero circular
 * PageRank/weight inflation!). Each pair `(i, j)` is simulated once, yielding both sides' ratings in ~30 ms for 32 mons.
 */
export function computeUnbiasedRankings(
  opponents: MetaOpponent[],
  shields = 1,
  weights?: Map<string, number>,
): UnbiasedRankEntry[] {
  const n = opponents.length;
  if (n === 0) return [];
  const wins = new Array<number>(n).fill(0);
  const losses = new Array<number>(n).fill(0);
  const draws = new Array<number>(n).fill(0);
  const sumRaw = new Array<number>(n).fill(0);
  const sumW = new Array<number>(n).fill(0);
  const denomW = new Array<number>(n).fill(0);

  const wOf = (idx: number) => Math.max(0, weights?.get(opponents[idx]!.id) ?? 1);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const res = simulate(
        { ...opponents[i]!.fighter, shields, strategy: 'optimal' },
        { ...opponents[j]!.fighter, shields, strategy: 'optimal' },
        { recordFrames: false },
      );
      const r0 = res.rating[0];
      const r1 = res.rating[1];
      sumRaw[i]! += r0;
      sumRaw[j]! += r1;
      const wj = wOf(j);
      const wi = wOf(i);
      sumW[i]! += r0 * wj;
      denomW[i]! += wj;
      sumW[j]! += r1 * wi;
      denomW[j]! += wi;
      if (res.winner === 0) {
        wins[i]!++;
        losses[j]!++;
      } else if (res.winner === 1) {
        wins[j]!++;
        losses[i]!++;
      } else {
        draws[i]!++;
        draws[j]!++;
      }
    }
  }

  const foes = Math.max(1, n - 1);
  const rows = opponents.map((o, i) => {
    const avgRating = Math.round(sumRaw[i]! / foes);
    const weightedRating = denomW[i]! > 0 ? Math.round(sumW[i]! / denomW[i]!) : avgRating;
    return {
      id: o.id,
      pvpokeRank: o.rank,
      unbiasedRank: 0,
      deltaVsPvpoke: 0,
      wins: wins[i]!,
      losses: losses[i]!,
      draws: draws[i]!,
      winRate: Math.round((wins[i]! / foes) * 1000) / 10,
      avgRating,
      weightedRating,
    };
  });

  rows.sort((a, b) => b.weightedRating - a.weightedRating || b.wins - a.wins || a.pvpokeRank - b.pvpokeRank);
  rows.forEach((r, idx) => {
    r.unbiasedRank = idx + 1;
    r.deltaVsPvpoke = r.pvpokeRank - r.unbiasedRank;
  });
  return rows;
}

export type TrioArchetype = 'ABB' | 'ABA' | 'ABC';

/**
 * Classify a 3-Pokémon line `[lead, back1, back2]` from their rating vectors against a meta / opponent roster:
 * - `ABB`: back1 & back2 share >= 2 common losses (<470) that the lead actively beats (>520) — classic bait-swap line.
 * - `ABA`: lead & back2 share >= 2 common losses (<470) that back1 covers (>520) — double-core + pivot.
 * - `ABC`: balanced coverage without intentional double-weakness.
 */
export function detectTrioArchetype(ratingsA: number[], ratingsB: number[], ratingsC: number[]): TrioArchetype {
  const len = Math.min(ratingsA.length, ratingsB.length, ratingsC.length);
  if (len === 0) return 'ABC';
  let sharedBC = 0;
  let coveredByA = 0;
  let sharedAC = 0;
  let coveredByB = 0;
  let sharedAB = 0;
  let coveredByC = 0;
  const thresh = Math.max(2, Math.ceil(len * 0.14));
  for (let j = 0; j < len; j++) {
    const a = ratingsA[j]!;
    const b = ratingsB[j]!;
    const c = ratingsC[j]!;
    if (b < 470 && c < 470) {
      sharedBC++;
      if (a > 520) coveredByA++;
    }
    if (a < 470 && c < 470) {
      sharedAC++;
      if (b > 520) coveredByB++;
    }
    if (a < 470 && b < 470) {
      sharedAB++;
      if (c > 520) coveredByC++;
    }
  }
  const abbScore = sharedBC >= thresh && coveredByA >= Math.max(1, Math.ceil(sharedBC * 0.5)) ? coveredByA * 2 + sharedBC : 0;
  const abaScore =
    Math.max(
      sharedAC >= thresh && coveredByB >= Math.max(1, Math.ceil(sharedAC * 0.5)) ? coveredByB * 2 + sharedAC : 0,
      sharedAB >= thresh && coveredByC >= Math.max(1, Math.ceil(sharedAB * 0.5)) ? coveredByC * 2 + sharedAB : 0,
    );
  if (abbScore > 0 && abbScore >= abaScore) return 'ABB';
  if (abaScore > 0) return 'ABA';
  return 'ABC';
}

function toGrade(score: number): GradeScore {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const grade: TeamGrade = s >= 85 ? 'A' : s >= 70 ? 'B' : s >= 55 ? 'C' : s >= 40 ? 'D' : 'F';
  return { grade, score: s };
}

/** Simulate a 1–6 Pokémon team against a league's top meta and score Coverage, Bulk, Safety & Consistency (A–F). Optional `weights` maps opponent speciesId -> weight (0 excludes, default 1 = unbiased equal weighting). */
export function analyzeTeamMeta(
  team: Fighter[],
  meta: MetaOpponent[],
  shields = 1,
  weights?: Map<string, number>,
): TeamMetaReport {
  const activeMeta = weights ? meta.filter((m) => (weights.get(m.id) ?? 1) > 0) : meta;
  if (!team.length || !activeMeta.length) {
    const empty = toGrade(0);
    return {
      rows: [],
      threats: [],
      corebreakers: [],
      bestWins: [],
      coveredCount: 0,
      totalCount: 0,
      avgBestRating: 500,
      threatScore: 1000,
      bestSafeSwap: null,
      bestCoreDuo: null,
      archetype: null,
      grades: { coverage: empty, bulk: empty, safety: empty, consistency: empty },
    };
  }

  const rows: TeamMetaRow[] = activeMeta.map((m) => {
    const ratings = team.map((f) =>
      simulate({ ...f, shields, strategy: 'optimal' }, { ...m.fighter, shields, strategy: 'optimal' }, { recordFrames: false }).rating[0],
    );
    const best = Math.max(...ratings);
    const worst = Math.min(...ratings);
    return {
      id: m.id,
      rank: m.rank,
      ratings,
      best,
      worst,
      wins: ratings.filter((r) => r > 500).length,
      losses: ratings.filter((r) => r < 500).length,
    };
  });

  const wOf = (id: string) => Math.max(0, weights?.get(id) ?? 1);
  const wSum = rows.reduce((s, r) => s + wOf(r.id), 0) || 1;

  const coveredCount = rows.filter((r) => r.best > 500).length;
  const coveredW = rows.reduce((s, r) => s + (r.best > 500 ? wOf(r.id) : 0), 0);
  const avgBestRating = Math.round(rows.reduce((s, r) => s + r.best * wOf(r.id), 0) / wSum);
  const coreBreakers = rows.filter((r) => r.best < 470).length;

  // Coverage: weighted % of meta covered by at least 1 member, penalized by severe core-breakers.
  const coverageRatio = coveredW / wSum;
  const coverageScore = coverageRatio * 88 + Math.max(0, (avgBestRating - 500) / 10) - coreBreakers * 2.2;

  // Bulk: average def * hp vs meta average def * hp.
  const metaBulk = activeMeta.reduce((s, m) => s + m.fighter.def * m.fighter.hp, 0) / activeMeta.length || 1;
  const teamBulk = team.reduce((s, f) => s + f.def * f.hp, 0) / team.length;
  const bulkScore = 50 + ((teamBulk / metaBulk) - 0.85) * 95;

  // Safety: fewest crushing losses (<320) & best safe-swap member's weighted average rating.
  const memberAvgs = team.map((_, idx) => rows.reduce((s, r) => s + r.ratings[idx]! * wOf(r.id), 0) / wSum);
  const bestSwapAvg = Math.max(...memberAvgs);
  const hardLosses = rows.reduce((s, r) => s + r.ratings.filter((x) => x < 300).length * wOf(r.id), 0) / (wSum * team.length);
  const safetyScore = (bestSwapAvg - 330) * 0.34 + (1 - hardLosses * 2.2) * 32;

  // Consistency: faster pacing, fewer self-debuffs, fewer pure-bait setups.
  const memberCons = team.map((f) => {
    const cheapest = Math.min(...f.charged.map((c) => c.energy));
    const turnsToCheap = Math.ceil(cheapest / Math.max(1, f.fast.energyGain)) * Math.max(1, f.fast.turns);
    const hasSelfDebuff = f.charged.some((c) => {
      const { self } = moveBuffDeltas(c);
      return !!(self && (self[0] < 0 || self[1] < 0));
    });
    const slowFast = f.fast.turns >= 4 ? 10 : 0;
    const pacingScore = Math.max(40, 102 - Math.max(0, turnsToCheap - 8) * 3.8);
    return pacingScore - (hasSelfDebuff ? 12 : 0) - slowFast;
  });
  const consistencyScore = memberCons.reduce((s, x) => s + x, 0) / memberCons.length;

  const threats = [...rows]
    .filter((r) => r.best < 540 || r.losses >= Math.max(2, team.length))
    .sort((a, b) => a.best - b.best || b.losses - a.losses || a.rank - b.rank);
  const corebreakers = [...rows]
    .filter((r) => r.best < 500 || (team.length >= 3 && r.losses >= Math.ceil(team.length * 0.67) && r.best < 540))
    .sort((a, b) => a.best - b.best || b.losses - a.losses || a.rank - b.rank);
  const bestWins = [...rows]
    .filter((r) => r.wins > 0 && r.best > 520)
    .sort((a, b) => b.wins - a.wins || b.best - a.best || a.rank - b.rank);

  // Threat Score (lower is better; strictly respects chosen weights — default equal 1× so no single mon inflates it).
  const rawThreat =
    rows.reduce((sum, r) => {
      const oppBest = 1000 - r.worst;
      const oppVsAnswer = 1000 - r.best;
      const avgOpp = 1000 - r.ratings.reduce((s, x) => s + x, 0) / team.length;
      return sum + (oppVsAnswer * 0.55 + avgOpp * 0.3 + oppBest * 0.15) * wOf(r.id);
    }, 0) / wSum;
  const threatScore = Math.round(rawThreat + corebreakers.length * 14);

  // Best Safe Swap / Pivot: highest average rating penalized for polarizing <320 hard-losses.
  let bestSafeSwap: number | null = null;
  let bestSwapMetric = -Infinity;
  for (let i = 0; i < team.length; i++) {
    const hard = rows.filter((r) => r.ratings[i]! < 320).length / rows.length;
    const metric = memberAvgs[i]! - hard * 220;
    if (metric > bestSwapMetric) {
      bestSwapMetric = metric;
      bestSafeSwap = i;
    }
  }

  // Strongest Core Duo (pair of 2 Pokémon maximizing combined meta coverage).
  let bestCoreDuo: TeamMetaReport['bestCoreDuo'] = null;
  if (team.length >= 2) {
    for (let i = 0; i < team.length; i++) {
      for (let j = i + 1; j < team.length; j++) {
        let cov = 0;
        let sumBest = 0;
        for (const r of rows) {
          const b = Math.max(r.ratings[i]!, r.ratings[j]!);
          if (b > 500) cov++;
          sumBest += b;
        }
        const avgBest = Math.round(sumBest / rows.length);
        if (!bestCoreDuo || cov > bestCoreDuo.covered || (cov === bestCoreDuo.covered && avgBest > bestCoreDuo.avgBest)) {
          bestCoreDuo = { pair: [i, j], covered: cov, avgBest };
        }
      }
    }
  }

  const archetype: TrioArchetype | null =
    team.length === 3
      ? detectTrioArchetype(
          rows.map((r) => r.ratings[0]!),
          rows.map((r) => r.ratings[1]!),
          rows.map((r) => r.ratings[2]!),
        )
      : null;

  return {
    rows,
    threats,
    corebreakers,
    bestWins,
    coveredCount,
    totalCount: rows.length,
    avgBestRating,
    threatScore,
    bestSafeSwap,
    bestCoreDuo,
    archetype,
    grades: {
      coverage: toGrade(coverageScore),
      bulk: toGrade(bulkScore),
      safety: toGrade(safetyScore),
      consistency: toGrade(consistencyScore),
    },
  };
}

export interface TeammateSuggestion {
  id: string;
  rank: number;
  threatsCovered: number;
  totalThreats: number;
  avgThreatRating: number;
  newCoveredPct: number;
}

/** Suggest meta picks that plug the team's worst losing matchups (fast enough to run live in-browser). */
export function suggestTeammates(
  report: TeamMetaReport,
  excludeIds: Set<string>,
  candidates: MetaOpponent[],
  meta: MetaOpponent[],
  shields = 1,
  limit = 6,
): TeammateSuggestion[] {
  const byId = new Map(meta.map((m) => [m.id, m]));
  const focusRows = report.rows
    .filter((r) => r.best <= 520)
    .sort((a, b) => a.best - b.best || a.rank - b.rank)
    .slice(0, 14);
  if (!focusRows.length) return [];

  const focusMeta = focusRows.flatMap((r) => {
    const m = byId.get(r.id);
    return m ? [{ row: r, opp: m }] : [];
  });
  const alreadyCovered = report.coveredCount;
  const total = report.totalCount || 1;

  const scored: TeammateSuggestion[] = [];
  for (const cand of candidates) {
    if (excludeIds.has(cand.id)) continue;
    let newlyCovered = 0;
    let threatWins = 0;
    let sum = 0;
    for (const { row, opp } of focusMeta) {
      const rating = simulate(
        { ...cand.fighter, shields, strategy: 'optimal' },
        { ...opp.fighter, shields, strategy: 'optimal' },
        { recordFrames: false },
      ).rating[0];
      sum += rating;
      if (rating > 500) {
        threatWins++;
        if (row.best <= 500) newlyCovered++;
      }
    }
    scored.push({
      id: cand.id,
      rank: cand.rank,
      threatsCovered: threatWins,
      totalThreats: focusMeta.length,
      avgThreatRating: Math.round(sum / focusMeta.length),
      newCoveredPct: Math.round(((alreadyCovered + newlyCovered) / total) * 100),
    });
  }

  return scored
    .sort((a, b) => b.threatsCovered - a.threatsCovered || b.avgThreatRating - a.avgThreatRating || a.rank - b.rank)
    .slice(0, limit);
}

/** Helper to check whether `a` & `b` share identical speciesId prefix (normal vs shadow). */
export const baseSpeciesKey = (speciesId: string) => speciesId.replace(/_shadow$/, '');

/** Run a single fighter against an entire meta list (Multi-Battle). */
export interface MultiBattleRow {
  id: string;
  rank: number;
  rating: number;
  winner: 0 | 1 | null;
  hpLeft: number;
  hpMax: number;
  energyLeft: number;
  shieldsUsed: [number, number];
  turns: number;
  cmpWinner: 0 | 1 | null;
}

export function simulateMultiBattle(
  fighter: Fighter,
  meta: MetaOpponent[],
  shields: [number, number] = [1, 1],
): { rows: MultiBattleRow[]; wins: number; losses: number; draws: number; avgRating: number } {
  const rows: MultiBattleRow[] = meta.map((m) => {
    const res = simulate(
      { ...fighter, shields: shields[0] },
      { ...m.fighter, shields: shields[1], strategy: m.fighter.strategy ?? 'optimal' },
      { recordFrames: false },
    );
    return {
      id: m.id,
      rank: m.rank,
      rating: res.rating[0],
      winner: res.winner,
      hpLeft: res.hp[0],
      hpMax: res.hpMax[0],
      energyLeft: res.energy[0],
      shieldsUsed: res.shieldsUsed,
      turns: res.turns,
      cmpWinner: res.cmpWinner,
    };
  });
  const wins = rows.filter((r) => r.winner === 0).length;
  const losses = rows.filter((r) => r.winner === 1).length;
  const draws = rows.length - wins - losses;
  const avgRating = rows.length ? Math.round(rows.reduce((s, r) => s + r.rating, 0) / rows.length) : 500;
  return { rows, wins, losses, draws, avgRating };
}

/* ---------- Play! Pokémon Show 6, Pick 3 (BO3 / BO5) 6×6 matrix & trio solver ---------- */

export interface Pick3Recommendation {
  /** Indices inside `myRoster` in battle order: `[lead, back1, back2]`. */
  order: [number, number, number];
  /** Detected line archetype (`ABB` bait-swap, `ABA` double-core, `ABC` balanced). */
  archetype: TrioArchetype;
  /** Average best-response score (0..1000) across the opponent's roster. */
  score: number;
  /** Number of opponent Pokémon beaten (>500) by at least one member of this trio. */
  covered: number;
  /** Average matchup rating of the recommended lead against the opponent's roster. */
  leadAvg: number;
  /** Lowest best-response rating against any opponent Pokémon (core-breaker safety). */
  worstThreat: number;
}

/** Precompute the `N × M` (typically 6×6) 1v1 Battle Rating matrix from `myRoster`'s perspective. */
export function computeRosterMatrix(myRoster: Fighter[], oppRoster: Fighter[], shields = 1): number[][] {
  return myRoster.map((mine) =>
    oppRoster.map(
      (opp) =>
        simulate(
          { ...mine, shields, strategy: 'optimal' },
          { ...opp, shields, strategy: 'optimal' },
          { recordFrames: false },
        ).rating[0],
    ),
  );
}

/**
 * Rank the strongest 3-Pokémon lines (`[lead, slot2, slot3]`) out of a Show-6 roster against an opponent's 6.
 * Optional `oppWeights` lets the AI adapt in BO3/BO5 by weighting Pokémon the opponent brought in previous games.
 */
export function recommendPick3(
  matrix: number[][],
  limit = 4,
  oppWeights?: number[],
): Pick3Recommendation[] {
  const n = matrix.length;
  const m = matrix[0]?.length ?? 0;
  if (n < 3 || m === 0) return [];
  const weights = Array.from({ length: m }, (_, j) => Math.max(0.2, oppWeights?.[j] ?? 1));
  const wSum = weights.reduce((s, w) => s + w, 0) || 1;

  const out: Pick3Recommendation[] = [];
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      for (let c = b + 1; c < n; c++) {
        const trio = [a, b, c] as const;
        let weightedBest = 0;
        let weightedAvg = 0;
        let covered = 0;
        let worstThreat = 1000;
        for (let j = 0; j < m; j++) {
          const r0 = matrix[a]![j]!;
          const r1 = matrix[b]![j]!;
          const r2 = matrix[c]![j]!;
          const best = Math.max(r0, r1, r2);
          const avg = (r0 + r1 + r2) / 3;
          const w = weights[j]!;
          weightedBest += best * w;
          weightedAvg += avg * w;
          if (best > 500) covered++;
          if (best < worstThreat) worstThreat = best;
        }
        // Choose the most reliable lead inside the trio (highest weighted average, fewest <350 disasters).
        const leadScore = (idx: number) => {
          let sum = 0;
          let hardLoss = 0;
          for (let j = 0; j < m; j++) {
            const r = matrix[idx]![j]!;
            sum += r * weights[j]!;
            if (r < 340) hardLoss += weights[j]!;
          }
          return sum / wSum - hardLoss * 28;
        };
        const sortedLead = [...trio].sort((x, y) => leadScore(y) - leadScore(x)) as [number, number, number];
        const leadIdx = sortedLead[0];
        let leadSum = 0;
        for (let j = 0; j < m; j++) leadSum += matrix[leadIdx]![j]! * weights[j]!;
        const leadAvg = Math.round(leadSum / wSum);

        // Blend best-response coverage (60%), overall trio depth (25%) and core-breaker floor (15%).
        const blended = (weightedBest / wSum) * 0.6 + (weightedAvg / wSum) * 0.25 + worstThreat * 0.15;
        const archetype = detectTrioArchetype(
          matrix[sortedLead[0]]!,
          matrix[sortedLead[1]]!,
          matrix[sortedLead[2]]!,
        );
        out.push({
          order: sortedLead,
          archetype,
          score: Math.round(blended),
          covered,
          leadAvg,
          worstThreat,
        });
      }
    }
  }
  return out.sort((x, y) => y.score - x.score || y.covered - x.covered || y.worstThreat - x.worstThreat).slice(0, limit);
}

/** Find duplicate species dex numbers violating the Play! Pokémon Species Clause. */
export function speciesClauseDuplicates(dexList: number[]): number[] {
  const counts = new Map<number, number>();
  for (const d of dexList) counts.set(d, (counts.get(d) ?? 0) + 1);
  return [...counts.entries()].filter(([, n]) => n > 1).map(([d]) => d);
}

