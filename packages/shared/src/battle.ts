/**
 * Pokémon GO trainer battle engine (0.5 s per turn):
 * - Exact damage formula, STAB, Shadow (×1.2 ATK / ×5/6 DEF), stat stages (-4..+4).
 * - True CMP (raw effective attack without buffs or Shadow bonus).
 * - Post-2022 fast-move registration & charged-move timing (1 turn per charged move; in-progress opponent fast move
 *   resolves after the charged move if the opponent survives, rewarding optimal move timing).
 * - Form changes in battle (Mimikyu Disguise, Aegislash stances, Morpeko Full Belly / Hangry).
 * - Competitive AI: optimal move timing, multi-turn farm-down, back-to-back overfarm before self-debuffs,
 *   tactical buff/debuff weighting, and realistic energy-counting shield evaluation (no peeking in 'optimal' mode).
 * - Rich turn-by-turn frames for the animated arena & interactive timeline scrubber, plus Monte-Carlo RNG rolls,
 *   breakpoint/bulkpoint calculator, move count cadence, and auto-best moveset finder.
 */
import type { PokemonType } from './types.js';
import { effectiveness } from './typeChart.js';

export interface BattleMove {
  id: string;
  type: PokemonType;
  power: number;
  /** Charged moves: energy spent. */
  energy: number;
  /** Fast moves: energy gained. */
  energyGain: number;
  /** Fast moves: duration in turns (1 turn = 0.5 s). */
  turns: number;
  /** [attack, defense] stage changes, applied to `buffTarget` ('both': buffsSelf / buffsOpponent). */
  buffs?: [number, number];
  buffTarget?: 'self' | 'opponent' | 'both';
  buffsSelf?: [number, number];
  buffsOpponent?: [number, number];
  /** Probability 0..1 of applying buffs/debuffs. */
  buffApplyChance?: number;
  /** True when the move requires an Elite TM or is legacy. */
  legacy?: boolean;
  /** A Super Mega's "+" move: its damage multiplier by Mega Level (×1.1 to ×1.3, PvPoke's `MEGA_BONUS`). */
  megaMult?: number;
}

/**
 * A form a fighter can switch to in battle, and what triggers it:
 * Mimikyu's Disguise absorbs the first charged hit, Aegislash goes Blade when throwing and Shield when shielding,
 * Morpeko toggles form with each charged move.
 */
export interface BattleForm {
  types: PokemonType[];
  atk: number;
  def: number;
  /** Raw unbuffed non-Shadow attack used for Charged Move Priority (CMP). */
  cmpAtk?: number;
  fast: BattleMove;
  charged: BattleMove[];
  change?: {
    trigger:
      | 'charged_move_damage'
      | 'activate_charged'
      | 'charged_move_toggle'
      | 'activate_shield'
      | 'battle_start'
      | 'hp_below'
      | 'gulp_arm'
      | 'gulp_fire';
    to: string;
    protect?: boolean;
    /** HP ratio threshold (`hp / hpMax < hpThreshold`) for `'hp_below'` triggers (e.g. Minior Shields Down `0.5`). */
    hpThreshold?: number;
    /** Move IDs that arm Cramorant's Gulp Missile (e.g. `['DIVE', 'SURF']`). */
    gulpMoves?: string[];
    /** Opponent `[atk, def]` stage penalty applied when Gulp Missile retaliates (`[0,-1]` Arrokuda / `[-2,0]` Pikachu). */
    gulpDebuff?: [number, number];
  };
}

export type BattleStrategy = 'optimal' | 'bait' | 'straight';
export type ShieldMode = 'auto' | 'realistic' | 'always' | 'never';
export type BuffMode = 'guaranteed' | 'random' | 'always' | 'never';

export interface Fighter {
  name: string;
  types: PokemonType[];
  /** Effective Attack, Defense (including Shadow modifiers) and HP at the fighter's level & IVs. */
  atk: number;
  def: number;
  hp: number;
  /** Raw effective Attack `(base + iv) * cpm` without Shadow ×1.2 (Pokémon GO's true CMP stat). */
  cmpAtk?: number;
  shadow?: boolean;
  cp?: number;
  level?: number;
  iv?: { atk: number; def: number; sta: number };
  fast: BattleMove;
  charged: BattleMove[];
  shields: number;
  /** Legacy flag: true → bait shields with a cheap charged move; superseded when `strategy` is set. */
  bait: boolean;
  /** AI decision profile. Defaults to `bait ? 'bait' : 'straight'` when omitted. */
  strategy?: BattleStrategy;
  /** Shield decision profile. Defaults to `'realistic'` for `'optimal'`, `'auto'` otherwise. */
  shieldMode?: ShieldMode;
  /** Optional starting HP (1..hp) for mid-game / endgame simulations. */
  startHp?: number;
  /** Optional starting energy (0..100) for safe-swap / energy-lead simulations. */
  startEnergy?: number;
  /** Optional starting [atkStage, defStage] (-4..+4). */
  startBuffs?: [number, number];
  /** In-battle forms keyed by speciesId, `form` being the starting one. */
  forms?: Record<string, BattleForm>;
  form?: string;
  /** Form restored when switching out in 3v3 when `resetOnSwitch` is true (Aegislash Shield, Morpeko Full Belly, Cramorant). */
  defaultForm?: string;
  resetOnSwitch?: boolean;
}

export type EffectivenessTag = 'super' | 'neutral' | 'resisted';

export interface BuffDelta {
  side: 0 | 1;
  atk: number;
  def: number;
  chance: number;
}

export type BattleEvent =
  | {
      turn: number;
      side: 0 | 1;
      kind: 'charged';
      move: string;
      moveType: PokemonType;
      damage: number;
      actualDamage: number;
      shielded: boolean;
      absorbed?: boolean;
      eff: number;
      effTag: EffectivenessTag;
      cmp?: boolean;
      freeTurns?: number;
      energyBefore?: number;
      energyAfter?: number;
      chargeMult?: number;
      caught?: boolean;
      buffs?: BuffDelta[];
      hp: [number, number];
    }
  | {
      turn: number;
      side: 0 | 1;
      kind: 'form';
      from: string;
      to: string;
      /** Cramorant's Gulp Missile: the damage its spit did to the attacker. */
      damage?: number;
      hp: [number, number];
    }
  | {
      turn: number;
      side: 0 | 1;
      kind: 'fainted';
      hp: [number, number];
    };

export type FrameAction =
  | {
      side: 0 | 1;
      kind: 'fast';
      move: string;
      moveType: PokemonType;
      damage: number;
      eff: number;
      effTag: EffectivenessTag;
      energyGain: number;
      turns: number;
      sneak?: boolean;
      freeTurns?: number;
    }
  | {
      side: 0 | 1;
      kind: 'fast_start';
      move: string;
      moveType: PokemonType;
      turns: number;
    }
  | {
      side: 0 | 1;
      kind: 'charged';
      move: string;
      moveType: PokemonType;
      damage: number;
      actualDamage: number;
      shielded: boolean;
      absorbed?: boolean;
      eff: number;
      effTag: EffectivenessTag;
      cmp?: boolean;
      freeTurns?: number;
      chargeMult?: number;
      caught?: boolean;
      buffs?: BuffDelta[];
    }
  | {
      side: 0 | 1;
      kind: 'form';
      from: string;
      to: string;
      /** Cramorant's Gulp Missile: the damage its spit did to the attacker. */
      damage?: number;
    }
  | {
      side: 0 | 1;
      kind: 'fainted';
    };

/** Full snapshot at the end of a single 0.5 s turn (used for instant arena playback & timeline scrubbing). */
export interface BattleFrame {
  turn: number;
  /** Real elapsed battle clock in half-second ticks (+1 per fast turn, +20 = 10.0 s per charged move). */
  clock?: number;
  hp: [number, number];
  energy: [number, number];
  shields: [number, number];
  atkStage: [number, number];
  defStage: [number, number];
  busy: [number, number];
  fastHits: [number, number];
  forms: [string | undefined, string | undefined];
  actions: FrameAction[];
}

export interface BattleResult {
  /** null: both fainted the same turn, or time ran out with the same share of HP. */
  winner: 0 | 1 | null;
  hp: [number, number];
  hpMax: [number, number];
  energy: [number, number];
  stages: [[number, number], [number, number]];
  turns: number;
  /** Real elapsed match time in half-second ticks (+1 fast turn, +20 = 10.0 s charged move; timeout at 540 = 270 s). */
  clock: number;
  /** Charged moves, form changes, and faints. */
  events: BattleEvent[];
  /** Per-turn state snapshots for animated playback & timeline (empty when `recordFrames: false`). */
  frames: BattleFrame[];
  fastHits: [number, number];
  shieldsUsed: [number, number];
  /** Free opponent turns gifted due to charged move timing (`[givenBy0, givenBy1]`). */
  freeTurnsGiven: [number, number];
  /** Who wins a Charged Move Priority tie (`null` = exact tie). */
  cmpWinner: 0 | 1 | null;
  /** Raw effective CMP attack of each fighter at battle start. */
  cmpAtk: [number, number];
  /** Turns where both threw a charged move with tied CMP, settled by `cmpTie` (a coin flip by default). */
  cmpTies: number;
  /** PvPoke-style battle rating, 0 to 1000 per side: 500 for damage dealt, 500 for HP kept. Over 500 wins. */
  rating: [number, number];
}

/** Manual turn override for Sandbox timeline editing. */
export interface SandboxOverride {
  turn: number;
  side: 0 | 1;
  /** Force `'fast'` (hold energy) or `'charged'` with optional `moveId` and `chargeMult` (`0.25..1`). */
  action?: 'fast' | 'charged';
  moveId?: string;
  chargeMult?: number;
  /** Force defending `side` to shield (`true`) or take (`false`) an incoming charged move on `turn`. */
  shield?: boolean;
}

export interface SimulateOptions {
  buffMode?: BuffMode;
  seed?: number;
  recordFrames?: boolean;
  maxTurns?: number;
  /**
   * Who fires first when both sides throw a charged move on the same turn with the exact same raw CMP attack.
   * The game flips a coin: `'random'` (default) does too, reproducibly from `seed` and the turn; 0 or 1 forces a side.
   */
  cmpTie?: CmpTie;
  /** Optional Sandbox manual turn overrides. */
  overrides?: SandboxOverride[];
}

/** Deterministic fast PRNG (Mulberry32) for reproducible Monte-Carlo buff simulations. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Exact IEEE-754 float32 Game Master multipliers used by Pokémon GO's PvP damage formula. */
export const GM_BONUS = Math.fround(1.3); // 1.2999999523162841796875
export const GM_STAB = Math.fround(1.2); // 1.2000000476837158203125
export const GM_SE = Math.fround(1.6); // 1.60000002384185791015625
export const GM_SHADOW_DEF = 0.83333331; // Math.fround(5 / 6)

function gmEffectiveness(moveType: PokemonType, defTypes: PokemonType[]): number {
  let mult = 1;
  for (const dt of defTypes) {
    const s = effectiveness(moveType, [dt]);
    mult *= s > 1 ? GM_SE : s;
  }
  return mult;
}

/** Stats at a level from base stats, IVs and the CP multiplier; Shadow: ×1.2 Attack, ×0.83333331 Defense (CMP stays raw). */
export function fighterStats(
  base: { atk: number; def: number; sta: number },
  iv: { atk: number; def: number; sta: number },
  cpm: number,
  shadow = false,
) {
  const cmpAtk = (base.atk + iv.atk) * cpm;
  return {
    cmpAtk,
    atk: cmpAtk * (shadow ? 1.2 : 1),
    def: (base.def + iv.def) * cpm * (shadow ? GM_SHADOW_DEF : 1),
    hp: Math.max(10, Math.floor((base.sta + iv.sta) * cpm)),
  };
}

/** Niantic `COMBAT_SETTINGS.roundDurationSeconds = 270.0` (4 min 30 s = 540 half-second ticks, real-time clock). */
export const MAX_BATTLE_TURNS = 540; // 4 minutes 30 seconds (270 s)
/** Extra half-second ticks during a Charged Move minigame + animation (+1 turn + 19 = 20 ticks = 10.0 s). */
export const CHARGED_ANIM_TICKS = 19;
export const stageMult = (s: number) => (s >= 0 ? (4 + s) / 4 : 4 / (4 - s));
export const clampStage = (s: number) => Math.max(-4, Math.min(4, s));

export function effTagOf(mult: number): EffectivenessTag {
  if (mult > 1.01) return 'super';
  if (mult < 0.99) return 'resisted';
  return 'neutral';
}

/** Fast move Damage Per Turn (base power, optional STAB & Shadow). */
export function moveDpt(m: Pick<BattleMove, 'power' | 'turns' | 'type'>, stabTypes?: PokemonType[], shadow = false): number {
  const stab = stabTypes?.includes(m.type) ? 1.2 : 1;
  return (m.power * stab * (shadow ? 1.2 : 1)) / Math.max(1, m.turns);
}

/** Fast move Energy Per Turn. */
export function moveEpt(m: Pick<BattleMove, 'energyGain' | 'turns'>): number {
  return m.energyGain / Math.max(1, m.turns);
}

/** Charged move Damage Per Energy (base power, optional STAB & Shadow). */
export function moveDpe(m: Pick<BattleMove, 'power' | 'energy' | 'type'>, stabTypes?: PokemonType[], shadow = false): number {
  if (m.energy <= 0) return 0;
  const stab = stabTypes?.includes(m.type) ? 1.2 : 1;
  return (m.power * stab * (shadow ? 1.2 : 1)) / m.energy;
}

/**
 * Consecutive fast-move counts required to reach a charged move (carrying leftover energy across throws),
 * e.g. Mud Shot (9 E) → Hydro Cannon (40 E) = [5, 4, 5].
 */
export function moveCounts(fastEnergyGain: number, chargedEnergy: number, cycles = 3): number[] {
  if (fastEnergyGain <= 0 || chargedEnergy <= 0) return [];
  const out: number[] = [];
  let e = 0;
  for (let i = 0; i < cycles; i++) {
    const need = Math.max(0, chargedEnergy - e);
    const n = Math.ceil(need / fastEnergyGain);
    out.push(n);
    e = Math.min(100, e + n * fastEnergyGain) - chargedEnergy;
  }
  return out;
}

/** Exact CMP tie resolution: a fixed side, or the game's coin flip. */
export type CmpTie = 0 | 1 | 'random';

/** Default seed of CMP coin flips; the Rust trainer uses the same one (tools/pvp-rust `CMP_TIE_SEED`) for parity. */
export const CMP_TIE_SEED = 1337;

/**
 * The coin flip of an exact CMP tie: in the game either side may go first. Pure in (seed, turn) so a battle and its
 * replay agree, and mirrored bit for bit by `cmp_tie_coin` in tools/pvp-rust.
 */
export function cmpTieCoin(seed: number, turn: number): 0 | 1 {
  let h = (seed ^ Math.imul(turn + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h >>> 31) as 0 | 1;
}

/** Which side fires first when both throw a charged move on `turn`: higher raw CMP attack, or the tie rule. */
export function cmpFirst(
  a: Pick<Fighter, 'atk' | 'cmpAtk' | 'shadow'>,
  b: Pick<Fighter, 'atk' | 'cmpAtk' | 'shadow'>,
  turn: number,
  tie: CmpTie = 'random',
  seed = CMP_TIE_SEED,
): { first: 0 | 1; tie: boolean } {
  const ca = rawCmpAtk(a);
  const cb = rawCmpAtk(b);
  if (Math.abs(ca - cb) >= 1e-6) return { first: cb > ca ? 1 : 0, tie: false };
  return { first: tie === 'random' ? cmpTieCoin(seed, turn) : tie, tie: true };
}

/** Exact raw attack used for Charged Move Priority (excludes Shadow ×1.2 and buff stages). */
export function rawCmpAtk(f: Pick<Fighter, 'atk' | 'cmpAtk' | 'shadow'>): number {
  if (f.cmpAtk !== undefined) return f.cmpAtk;
  return f.shadow ? f.atk / 1.2 : f.atk;
}

/**
 * Pokémon GO's PvP damage formula: floor(0.5 * power * attack / defense * STAB * effectiveness * 1.3 * chargeMult) + 1.
 * For undercharging a charged move: `chargeMult = 0.25 + 0.75 * (bubblesHit / totalBubbles)` (0.25 = none, 1.0 = Excellent).
 */
export function damage(
  attacker: { atk: number; types: PokemonType[]; forms?: Record<string, BattleForm>; form?: string },
  atkStage: number,
  defender: { def: number; types: PokemonType[] },
  defStage: number,
  move: BattleMove,
  chargeMult = 1,
): number {
  let baseAtk = attacker.atk;
  // Aegislash Shield -> Blade transforms BEFORE executing a charged move, so previews use Blade's Attack!
  if (move.energy > 0 && attacker.forms && attacker.form) {
    const ch = attacker.forms[attacker.form]?.change;
    if (ch?.trigger === 'activate_charged') {
      baseAtk = attacker.forms[ch.to]?.atk ?? baseAtk;
    }
  }
  const stab = attacker.types.includes(move.type) ? GM_STAB : 1;
  const ratio = (baseAtk * stageMult(atkStage)) / (defender.def * stageMult(defStage));
  const eff = gmEffectiveness(move.type, defender.types);
  const mult = move.energy > 0 ? Math.max(0.25, Math.min(1, chargeMult)) : 1;
  return Math.floor(move.power * stab * ratio * eff * mult * (move.megaMult ?? 1) * 0.5 * GM_BONUS) + 1;
}

/**
 * Exact Play! Pokémon undercharge choice when opponent has bench Pokémon left:
 * if an unshielded charged move would overkill, pick the lowest charge tier (`0.25 / 0.5 / 0.75`) that leaves
 * the opponent in safe 1–2 fast-move farm-down range without letting them reach a charged move.
 */
export function tacticalUndercharge(me: SideState, op: SideState, move: BattleMove, hasOppBench: boolean): number {
  if (!hasOppBench || op.shields > 0 || move.energy <= 0) return 1;
  const full = damage(me.f, me.atkStage, op.f, op.defStage, move, 1);
  if (full < op.hp) return 1;
  const myFast = damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast);
  const opFast = damage(op.f, op.atkStage, me.f, me.defStage, op.f.fast);
  const opMinCost = op.f.charged.reduce((mn, c) => Math.min(mn, c.energy), 100);
  if (op.energy >= opMinCost) return 1;
  for (const mult of [0.25, 0.5, 0.75]) {
    const hit = damage(me.f, me.atkStage, op.f, op.defStage, move, mult);
    const rem = op.hp - hit;
    if (rem <= 0) continue;
    const fastsNeeded = Math.ceil(rem / myFast);
    if (fastsNeeded < 1 || fastsNeeded > 2) continue;
    const turnsNeeded = fastsNeeded * Math.max(1, me.f.fast.turns);
    const opHits = Math.floor(turnsNeeded / Math.max(1, op.f.fast.turns));
    const opEnergyAfter = op.energy + opHits * op.f.fast.energyGain;
    const hpLost = opHits * opFast;
    if (opEnergyAfter < opMinCost && me.hp - hpLost > Math.max(12, opFast * 2) && me.energy + fastsNeeded * me.f.fast.energyGain <= 100) {
      return mult;
    }
  }
  return 1;
}

/** Extracts `[selfDelta, opponentDelta]` from a move's buff fields regardless of whether `buffs` or split fields are used. */
export function moveBuffDeltas(m: BattleMove): { self?: [number, number]; opponent?: [number, number]; chance: number } {
  const chance = m.buffApplyChance ?? 1;
  if (m.buffTarget === 'both') {
    const self = m.buffsSelf ?? m.buffs;
    const opponent = m.buffsOpponent;
    return { ...(self ? { self } : {}), ...(opponent ? { opponent } : {}), chance };
  }
  if (m.buffTarget === 'self' && (m.buffs || m.buffsSelf)) {
    return { self: m.buffsSelf ?? m.buffs, chance };
  }
  if (m.buffTarget === 'opponent' && (m.buffs || m.buffsOpponent)) {
    return { opponent: m.buffsOpponent ?? m.buffs, chance };
  }
  return { chance };
}

/** True when a fighter knows at least one move with a probabilistic (< 100 %) buff/debuff. */
export function hasChanceBuffMoves(f: Pick<Fighter, 'charged' | 'forms'>): boolean {
  const all = [...f.charged, ...Object.values(f.forms ?? {}).flatMap((x) => x.charged)];
  return all.some((m) => {
    const { self, opponent, chance } = moveBuffDeltas(m);
    return (!!self || !!opponent) && chance > 0 && chance < 1;
  });
}

export interface SideState {
  f: Fighter;
  hp: number;
  hpMax: number;
  energy: number;
  shields: number;
  atkStage: number;
  defStage: number;
  /** Turns left of the fast move in progress; 0 = free to act. */
  busy: number;
  fastHits: number;
  shieldsUsed: number;
  freeTurnsGiven: number;
  /** Mimikyu Disguise broken: permanent −1 Defense stage persists even after switching out. */
  disguiseBroken?: boolean;
  strategy: BattleStrategy;
  shieldMode: ShieldMode;
}

export function initSide(f: Fighter): SideState {
  const strategy: BattleStrategy = f.strategy ?? (f.bait ? 'bait' : 'straight');
  const shieldMode: ShieldMode = f.shieldMode ?? (strategy === 'optimal' ? 'realistic' : 'auto');
  const hpMax = Math.max(1, f.hp);
  const hp = f.startHp !== undefined ? Math.max(1, Math.min(hpMax, Math.round(f.startHp))) : hpMax;
  const energy = f.startEnergy !== undefined ? Math.max(0, Math.min(100, Math.round(f.startEnergy))) : 0;
  const atkStage = f.startBuffs ? clampStage(f.startBuffs[0]) : 0;
  const defStage = f.startBuffs ? clampStage(f.startBuffs[1]) : 0;
  const side: SideState = {
    f: { ...f },
    hp,
    hpMax,
    energy,
    shields: Math.max(0, Math.min(2, f.shields)),
    atkStage,
    defStage,
    busy: 0,
    fastHits: 0,
    shieldsUsed: 0,
    freeTurnsGiven: 0,
    strategy,
    shieldMode,
  };
  // Minior enters battle in Meteor form (`battle_start`), keeping Core's HP cap.
  if (formOf(side)?.change?.trigger === 'battle_start') {
    applyFormChange(side, 'battle_start');
  }
  // If starting mid-battle below threshold (e.g. custom startHp < 50 %), immediately drop Shields Down.
  checkHpFormChange(side);
  return side;
}

function formOf(me: SideState): BattleForm | undefined {
  return me.f.forms && me.f.form ? me.f.forms[me.f.form] : undefined;
}

function applyFormChange(me: SideState, t: NonNullable<BattleForm['change']>['trigger']): { from: string; to: string } | null {
  const c = formOf(me)?.change;
  if (!c || c.trigger !== t) return null;
  const next = me.f.forms?.[c.to];
  if (!next || me.f.form === c.to) return null;
  const from = me.f.form!;
  me.f = {
    ...me.f,
    form: c.to,
    types: next.types,
    atk: next.atk,
    def: next.def,
    cmpAtk: next.cmpAtk ?? me.f.cmpAtk,
    fast: next.fast,
    charged: next.charged,
  };
  return { from, to: c.to };
}

/** Apply HP-threshold form change (Minior Shields Down: Meteor -> Core when `0 < hp / hpMax < 0.5`). */
export function checkHpFormChange(me: SideState): { from: string; to: string } | null {
  const c = formOf(me)?.change;
  if (!c || c.trigger !== 'hp_below' || me.hp <= 0) return null;
  if (me.hp / me.hpMax >= (c.hpThreshold ?? 0.5)) return null;
  return applyFormChange(me, 'hp_below');
}

/** Restore default battle form on switch-out when `resetOnSwitch` is true (Aegislash, Morpeko, Cramorant). */
export function resetFormOnSwitch(me: SideState): boolean {
  if (!me.f.resetOnSwitch || !me.f.defaultForm || me.f.form === me.f.defaultForm) return false;
  const base = me.f.forms?.[me.f.defaultForm];
  if (!base) return false;
  me.f = {
    ...me.f,
    form: me.f.defaultForm,
    types: base.types,
    atk: base.atk,
    def: base.def,
    cmpAtk: base.cmpAtk ?? me.f.cmpAtk,
    fast: base.fast,
    charged: base.charged,
  };
  return true;
}

/** Predict opponent's remaining fast-move busy turns after `dt` turns of normal fast moves. */
function predictBusyAfter(opBusy: number, opFastTurns: number, dt: number): number {
  let b = opBusy;
  for (let k = 0; k < dt; k++) {
    if (b === 0) b = opFastTurns;
    b--;
  }
  return b;
}

/** Net buff quality of a move: positive for beneficial guaranteed buffs, negative for self-debuffs. */
function buffScore(m: BattleMove, estTurnsLeft: number): { net: number; isSelfDebuff: boolean; isBuffUtility: boolean } {
  const { self, opponent, chance } = moveBuffDeltas(m);
  if ((!self && !opponent) || chance < 1) return { net: 0, isSelfDebuff: false, isBuffUtility: false };
  const sAtk = self?.[0] ?? 0;
  const sDef = self?.[1] ?? 0;
  const oAtk = opponent?.[0] ?? 0;
  const oDef = opponent?.[1] ?? 0;
  const horizon = Math.min(1, estTurnsLeft / 45);
  const net = (sAtk * 18 + sDef * 16 - oAtk * 16 - oDef * 18) * horizon;
  return {
    net,
    isSelfDebuff: sAtk < 0 || sDef < 0,
    isBuffUtility: sAtk > 0 || sDef > 0 || oAtk < 0 || oDef < 0,
  };
}

/** Estimate how valuable throwing `m` is for `me` against `op` (damage + buff utility per energy). */
function chargedScore(me: SideState, op: SideState, m: BattleMove, estTurnsLeft: number): number {
  const hit = damage(me.f, me.atkStage, op.f, op.defStage, m);
  const effectiveHit = op.shields === 0 ? Math.min(hit, op.hp * 1.12) : hit;
  const { net } = buffScore(m, estTurnsLeft);
  const gulpBonus =
    formOf(me)?.change?.trigger === 'gulp_arm' && formOf(me)?.change?.gulpMoves?.includes(m.id)
      ? Math.round(op.hpMax * 0.15 + 10)
      : 0;
  return (effectiveHit + net + gulpBonus) / Math.max(1, m.energy);
}

/**
 * Shared defender shield AI (exported so 3v3 & interactive live battle reuse the exact same logic).
 * In `'realistic'` mode, the defender NEVER peeks at `incomingMove` — it evaluates the strongest
 * charged move the attacker could have afforded with `attackerEnergyBefore`.
 */
export function decideShield(
  defender: SideState,
  attacker: SideState,
  incomingMove: BattleMove,
  attackerEnergyBefore: number,
): boolean {
  if (defender.shields <= 0) return false;
  if (defender.shieldMode === 'always') return true;
  if (defender.shieldMode === 'never') return false;

  const actualHit = damage(attacker.f, attacker.atkStage, defender.f, defender.defStage, incomingMove);
  const opFastDmg = damage(attacker.f, attacker.atkStage, defender.f, defender.defStage, attacker.f.fast);
  const myFastDmg = damage(defender.f, defender.atkStage, attacker.f, attacker.defStage, defender.f.fast);

  // Realistic (non-peeking): worst move attacker can currently afford.
  const affordable = attacker.f.charged.filter((m) => m.energy <= attackerEnergyBefore);
  const maxThreat = affordable.length
    ? Math.max(...affordable.map((m) => damage(attacker.f, attacker.atkStage, defender.f, defender.defStage, m)))
    : actualHit;

  // In 'auto' mode with attacker baiting, assume attacker successfully projects the threat of a stronger move if close/affordable.
  const perceived =
    defender.shieldMode === 'realistic'
      ? maxThreat
      : attacker.strategy === 'bait'
        ? Math.max(actualHit, ...attacker.f.charged.map((m) => damage(attacker.f, attacker.atkStage, defender.f, defender.defStage, m)))
        : actualHit;

  // Don't burn a shield if we'd die immediately to 1 fast move anyway and have no ready charged move to retaliate.
  const myCheapest = defender.f.charged.reduce((min, m) => Math.min(min, m.energy), 100);
  const canRetaliate = defender.energy >= myCheapest || myFastDmg >= attacker.hp;
  const survivesOneFast = defender.hp - 1 > opFastDmg;
  if (defender.hp <= opFastDmg + 1 && !canRetaliate && defender.shields === 1) return false;

  // Always shield a lethal threat when we can still do something meaningful.
  if (perceived >= defender.hp) return survivesOneFast || canRetaliate;

  // Save shields in Aegislash Shield form (protect fragile Blade form) and armed Cramorant (trigger Gulp Missile early!).
  if (defender.f.form === 'aegislash_shield' && perceived * 2 < defender.hp) return false;
  // Minior with its shell (Meteor) saves shields for its fragile Core form (as PvPoke does).
  if (defender.f.form === 'minior_meteor' && perceived * 2 < defender.hp) return false;
  if ((defender.f.form === 'cramorant_gulping' || defender.f.form === 'cramorant_gorging') && perceived * 2.2 < defender.hp) {
    return false;
  }

  // In 'auto' (PvPoke bait comparison mode): block hits >= 26 % remaining HP (or >= 20 % with 2 shields).
  if (defender.shieldMode === 'auto') {
    const share = defender.shields >= 2 ? 0.2 : 0.26;
    return perceived >= defender.hp * share || perceived >= defender.hpMax * 0.24;
  }

  // 'realistic' smart shield call:
  // If opponent is about to die to fast moves right after and we survive comfortably, save the shield.
  const hitsToFinishOp = Math.ceil(attacker.hp / myFastDmg);
  const fastTurnsToFinishOp = hitsToFinishOp * defender.f.fast.turns;
  const hpAfterHit = defender.hp - perceived;
  if (hpAfterHit > opFastDmg * Math.ceil(fastTurnsToFinishOp / Math.max(1, attacker.f.fast.turns)) + 8 && hitsToFinishOp <= 2) {
    return false;
  }
  // Shield heavy nukes (>= 40 % remaining HP, or >= 32 % max HP; slightly more willing with 2 shields).
  const remThreshold = defender.shields >= 2 ? 0.34 : 0.42;
  const maxThreshold = defender.shields >= 2 ? 0.26 : 0.34;
  if (perceived >= defender.hp * remThreshold || perceived >= defender.hpMax * maxThreshold) return true;

  // Guard against lethal follow-up if the opponent holds a second move right behind it or strong fast pressure.
  const opTurnsToKoAfter = Math.ceil(hpAfterHit / opFastDmg) * attacker.f.fast.turns;
  const myTurnsToKo = Math.ceil(attacker.hp / myFastDmg) * defender.f.fast.turns;
  if (perceived >= defender.hpMax * 0.2 && opTurnsToKoAfter < myTurnsToKo && defender.energy >= myCheapest * 0.65) {
    return true;
  }
  return false;
}

/**
 * Shared attacker AI decision (returns the charged move to throw this turn, or `null` to throw a fast move).
 * Exported so 3v3 & interactive live battle reuse the exact same high-level GBL heuristics.
 */
export function decideChargedMove(me: SideState, op: SideState): BattleMove | null {
  const usable = me.f.charged.filter((m) => m.energy <= me.energy);
  if (!usable.length) return null;

  // Aegislash in Shield form builds energy to nearly full before it throws (then two charged moves back to back), so
  // it spends as little time as possible in its fragile Blade form; unless its best charged move knocks out now. As
  // PvPoke does (ActionLogic.js); mirrored in the Rust engine.
  if (me.f.form === 'aegislash_shield' && me.energy < 100 - me.f.fast.energyGain / 2) {
    const best = me.f.charged.reduce((mx, m) => Math.max(mx, damage(me.f, me.atkStage, op.f, op.defStage, m)), 0);
    if (best < op.hp) return null;
  }

  const fastDmg = damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast);
  const opFastDmg = damage(op.f, op.atkStage, me.f, me.defStage, op.f.fast);
  const myFastTurns = Math.max(1, me.f.fast.turns);
  const opFastTurns = Math.max(1, op.f.fast.turns);

  const myFastHitsToKo = Math.ceil(op.hp / fastDmg);
  const myFastTurnsToKo = myFastHitsToKo * myFastTurns;
  const opFastTurnsToKo = Math.ceil(me.hp / opFastDmg) * opFastTurns;
  const estTurnsLeft = Math.min(myFastTurnsToKo, opFastTurnsToKo);

  const opMinCost = op.f.charged.reduce((min, m) => Math.min(min, m.energy), 100);
  const opCanThrow = op.energy >= opMinCost;
  const opMaxAffordable = op.f.charged
    .filter((m) => m.energy <= op.energy)
    .reduce((mx, m) => Math.max(mx, damage(op.f, op.atkStage, me.f, me.defStage, m)), 0);
  const inImmediateDanger =
    opFastDmg >= me.hp ||
    (opCanThrow && op.shields >= 0 && opMaxAffordable >= me.hp && me.shields === 0) ||
    (op.busy === 1 && opFastDmg >= me.hp);

  // 1. Single-hit fast move KO: always keep energy unless opponent also KOs us first.
  if (fastDmg >= op.hp && opFastDmg < me.hp && !(opCanThrow && opMaxAffordable >= me.hp && me.shields === 0)) {
    return null;
  }

  // 2. Multi-turn farm-down (in 'optimal' mode): finish with fast moves if opponent cannot reach a charged move in time
  //    and we keep healthy HP without overcapping energy.
  if (me.strategy === 'optimal' && !opCanThrow && myFastHitsToKo <= 3 && myFastTurnsToKo < opFastTurnsToKo - opFastTurns) {
    const opFastMovesBeforeKo = Math.floor(myFastTurnsToKo / opFastTurns);
    const opEnergyAtKo = op.energy + opFastMovesBeforeKo * op.f.fast.energyGain;
    const hpLostFarming = opFastMovesBeforeKo * opFastDmg;
    const willOvercap = me.energy + myFastHitsToKo * me.f.fast.energyGain > 100;
    if (opEnergyAtKo < opMinCost && hpLostFarming < me.hpMax * 0.28 && hpLostFarming < me.hp - opFastDmg && !willOvercap) {
      return null;
    }
  }

  // Emergency: about to faint → throw the highest-value ready move right now!
  const byDamage = [...usable].sort((x, y) => damage(me.f, me.atkStage, op.f, op.defStage, y) - damage(me.f, me.atkStage, op.f, op.defStage, x));
  const byScore = [...usable].sort((x, y) => chargedScore(me, op, y, estTurnsLeft) - chargedScore(me, op, x, estTurnsLeft));
  if (inImmediateDanger) {
    if (op.shields === 0) {
      const lethal = usable
        .filter((m) => damage(me.f, me.atkStage, op.f, op.defStage, m) >= op.hp)
        .sort((x, y) => x.energy - y.energy)[0];
      if (lethal) return lethal;
    }
    return op.shields > 0 ? byScore[0]! : byDamage[0]!;
  }

  // 3. Opponent out of shields: take the cheapest lethal KO immediately (before delaying for optimal move timing!).
  const opDisguise = formOf(op)?.change;
  const opHasDisguise = !!(opDisguise?.protect && opDisguise.trigger === 'charged_move_damage');
  if (op.shields === 0 && !opHasDisguise) {
    const lethal = usable
      .filter((m) => damage(me.f, me.atkStage, op.f, op.defStage, m) >= op.hp)
      .sort((x, y) => x.energy - y.energy)[0];
    if (lethal) return lethal;
  }

  // Form-specific timing, as PvPoke does (mirrored in the Rust engine):
  // - Minior with its shell (Meteor): its own energy waits for its high-attack Core form, an opponent's for the
  //   opponent's weaker Core defense;
  // - armed Cramorant: stack energy so its Gulp Missile is triggered once by back-to-back moves.
  if (me.strategy === 'optimal') {
    if ((op.f.form === 'minior_meteor' || me.f.form === 'minior_meteor') && 100 - me.energy >= me.f.fast.energyGain && opFastTurnsToKo > myFastTurns) {
      return null;
    }
    if (op.f.form === 'cramorant_gulping' || op.f.form === 'cramorant_gorging') {
      const top = [...me.f.charged].sort((x, y) => damage(me.f, me.atkStage, op.f, op.defStage, y) - damage(me.f, me.atkStage, op.f, op.defStage, x))[0]!;
      const target = Math.floor(100 / Math.max(1, top.energy)) * top.energy;
      const hit = damage(me.f, me.atkStage, op.f, op.defStage, top);
      if (me.energy < target && (op.hp > hit || op.shields !== 0) && (me.hp > opFastDmg * 2 || opFastTurns - myFastTurns > 1)) {
        return null;
      }
    }
  }


  // 4. Optimal move timing: avoid gifting free turns to a slower/misaligned opponent fast move when safe.
  const canGainEnergy = me.energy + me.f.fast.energyGain <= 100;
  const opLockedThroughFast = op.busy > myFastTurns;
  if (me.strategy === 'optimal' && opFastTurns >= 2 && opFastTurns !== myFastTurns && canGainEnergy && (!opCanThrow || opLockedThroughFast)) {
    const curRemaining = op.busy === 0 ? opFastTurns : op.busy;
    const curFree = curRemaining - 1;
    if (curFree >= 1) {
      if (opLockedThroughFast) return null;
      const nextBusy = predictBusyAfter(op.busy, opFastTurns, myFastTurns);
      const nextFree = (nextBusy === 0 ? opFastTurns : nextBusy) - 1;
      const safeToWait = opFastTurnsToKo > myFastTurns + opFastTurns;
      // Count fast moves opponent finishes during our `myFastTurns` wait (including starting a fresh one when busy === 0).
      let opCompleted = 0;
      let bSim = op.busy;
      for (let k = 0; k < myFastTurns; k++) {
        if (bSim === 0) bSim = opFastTurns;
        bSim--;
        if (bSim === 0) opCompleted++;
      }
      const opEnergyNext = Math.min(100, op.energy + opCompleted * op.f.fast.energyGain);
      const opMaxNext = op.f.charged
        .filter((m) => m.energy <= opEnergyNext)
        .reduce((mx, m) => Math.max(mx, damage(op.f, op.atkStage, me.f, me.defStage, m)), 0);
      const opThreatensKo = opMaxNext >= me.hp && me.shields === 0 && rawCmpAtk(me.f) <= rawCmpAtk(op.f);
      if (nextFree < curFree && safeToWait && !opThreatensKo && (opEnergyNext < opMinCost || me.shields > 0 || rawCmpAtk(me.f) > rawCmpAtk(op.f))) {
        return null;
      }
    }
  } else if (opLockedThroughFast && opFastDmg < me.hp && canGainEnergy) {
    // Fit an extra fast move safely while opponent is locked mid-animation.
    return null;
  }

  // Disguise (Mimikyu): pop Disguise with the cheapest move!
  if (opHasDisguise) {
    return [...usable].sort((x, y) => x.energy - y.energy)[0]!;
  }

  const allByCost = [...me.f.charged].sort((x, y) => x.energy - y.energy);
  const dmgCmp = (x: BattleMove, y: BattleMove) =>
    damage(me.f, me.atkStage, op.f, op.defStage, y) - damage(me.f, me.atkStage, op.f, op.defStage, x) ||
    Number(buffScore(x, estTurnsLeft).isSelfDebuff) - Number(buffScore(y, estTurnsLeft).isSelfDebuff);
  const allByDamage = [...me.f.charged].sort(dmgCmp);
  const allByScore = [...me.f.charged].sort((x, y) => chargedScore(me, op, y, estTurnsLeft) - chargedScore(me, op, x, estTurnsLeft));
  const cheapest = allByCost[0]!;
  const strongest = allByDamage[0]!;
  const bestOverall = allByScore[0]!;
  const opCanKoNow = opMaxAffordable >= me.hp && me.shields === 0;

  // 5. Self-debuff back-to-back overfarm (Wild Charge, Close Combat, Brave Bird, Superpower, Draco Meteor...).
  const pickCandidate = op.shields === 0 ? bestOverall : byScore[0]!;
  const pickBuff = buffScore(pickCandidate, estTurnsLeft);
  if (me.strategy === 'optimal' && pickBuff.isSelfDebuff && usable.includes(pickCandidate)) {
    const hit = damage(me.f, me.atkStage, op.f, op.defStage, pickCandidate);
    const willKo = op.shields === 0 && hit >= op.hp;
    const targetEnergy = Math.min(100, pickCandidate.energy * 2);
    if (!willKo && me.energy < targetEnergy && canGainEnergy && opFastTurnsToKo > myFastTurns * 2) {
      const fastsNeeded = Math.ceil((targetEnergy - me.energy) / Math.max(1, me.f.fast.energyGain));
      if (fastsNeeded * myFastTurns < opFastTurnsToKo - opFastTurns && !opCanKoNow) {
        // Also throw a cheaper non-debuffing bait move if available instead of stalling forever at 90+ energy.
        const safeAlt = usable.find((m) => !buffScore(m, estTurnsLeft).isSelfDebuff);
        if (!safeAlt) return null;
        if (op.shields > 0 && me.energy >= pickCandidate.energy) return safeAlt;
        return null;
      }
    }
  }

  // 6. Shield-phase logic (opponent has shields left).
  if (op.shields > 0) {
    const nukeHit = damage(me.f, me.atkStage, op.f, op.defStage, strongest);
    const nukeWorthShielding = nukeHit >= op.hp * 0.34 || nukeHit >= op.hpMax * 0.26;
    // High-value guaranteed buff/debuff move (Power-Up Punch, Icy Wind, Lunge, Acid Spray): throw early ONLY when
    // we're already projecting the nuke OR the nuke doesn't dwarf the utility move (avoids spamming resisted Chilling Water at 45E).
    const utilityReady = usable.find((m) => {
      const b = buffScore(m, estTurnsLeft);
      if (!b.isBuffUtility || m.energy > cheapest.energy + 10) return false;
      const uHit = damage(me.f, me.atkStage, op.f, op.defStage, m);
      if (me.energy < strongest.energy && nukeWorthShielding && nukeHit >= uHit * 1.9) return false;
      const deltas = moveBuffDeltas(m);
      if (deltas.opponent && deltas.opponent[0] < 0 && op.atkStage <= -2 && strongest !== m && nukeHit > uHit * 1.35) return false;
      return true;
    });
    if (me.strategy === 'optimal' && utilityReady && estTurnsLeft > 14) {
      return utilityReady;
    }

    if (cheapest !== strongest) {
      if (me.strategy === 'bait' && usable.includes(cheapest)) {
        return cheapest;
      }
      if (me.strategy === 'optimal') {
        // Build up to nuke energy before baiting so a realistic defender must respect the nuke!
        if (nukeWorthShielding && me.energy < strongest.energy) {
          const turnsToNuke = Math.ceil((strongest.energy - me.energy) / Math.max(1, me.f.fast.energyGain)) * myFastTurns;
          if (turnsToNuke < opFastTurnsToKo - myFastTurns && !opCanKoNow && me.energy < 100) {
            return null;
          }
        }
        // Now at nuke energy (or forced to throw): bait with cheapest ONLY if it isn't a harsh self-debuff (never bait with Brave Bird / Close Combat!).
        if (
          nukeWorthShielding &&
          me.energy >= strongest.energy &&
          strongest.energy - cheapest.energy >= 5 &&
          usable.includes(cheapest) &&
          !buffScore(cheapest, estTurnsLeft).isSelfDebuff
        ) {
          return cheapest;
        }
        if (formOf(me)?.change?.trigger === 'gulp_arm') {
          const gulpReady = usable.find((m) => formOf(me)?.change?.gulpMoves?.includes(m.id));
          if (gulpReady && gulpReady.energy <= strongest.energy) return gulpReady;
        }
        if (usable.includes(strongest) && !buffScore(strongest, estTurnsLeft).isSelfDebuff) return strongest;
        return byScore[0]!;
      }
    }
  }

  // 7. Wait for best move (nuke or highest-score move) if affordable and safe against lethal damage.
  const desired = op.shields === 0 ? bestOverall : strongest;
  if (!usable.includes(desired)) {
    const turnsToDesired = Math.ceil((desired.energy - me.energy) / Math.max(1, me.f.fast.energyGain)) * myFastTurns;
    if (turnsToDesired < opFastTurnsToKo && !opCanKoNow && me.energy + me.f.fast.energyGain <= 100) {
      return null;
    }
  }

  // 8. Throw the best ready move (avoiding wasted damage if another move hits harder for same energy).
  return op.shields === 0 ? byScore[0]! : byDamage[0]!;
}

/** Resolve one charged move thrown by `i` against `1 - i`, applying shield/disguise, damage, buffs & form shifts. */
export function resolveChargedMove(
  s: [SideState, SideState],
  i: 0 | 1,
  m: BattleMove,
  turn: number,
  options: {
    buffMode: BuffMode;
    rng: () => number;
    cmp?: boolean;
    freeTurns?: number;
    shieldOverride?: boolean;
    chargeMult?: number;
    caught?: boolean;
  },
): {
  event: Extract<BattleEvent, { kind: 'charged' }>;
  action: Extract<FrameAction, { kind: 'charged' }>;
  formEvents: Extract<BattleEvent, { kind: 'form' }>[];
  formActions: Extract<FrameAction, { kind: 'form' }>[];
} {
  const me = s[i];
  const op = s[(1 - i) as 0 | 1];
  const energyBefore = me.energy;
  me.energy = Math.max(0, me.energy - m.energy);
  const chargeMult = options.chargeMult !== undefined ? Math.max(0.25, Math.min(1, options.chargeMult)) : 1;

  const formEvents: Extract<BattleEvent, { kind: 'form' }>[] = [];
  const formActions: Extract<FrameAction, { kind: 'form' }>[] = [];

  // Aegislash (Shield → Blade) / Morpeko form switch on charged activation.
  const preForm = applyFormChange(me, 'activate_charged');
  if (preForm) {
    formEvents.push({ turn, side: i, kind: 'form', ...preForm, hp: [s[0].hp, s[1].hp] });
    formActions.push({ side: i, kind: 'form', ...preForm });
  }

  const eff = effectiveness(m.type, op.f.types);
  const effTag = effTagOf(eff);
  const hit = damage(me.f, me.atkStage, op.f, op.defStage, m, chargeMult);
  const disguise = formOf(op)?.change;
  const hasDisguise = !!(disguise?.protect && disguise.trigger === 'charged_move_damage');
  // In Pokémon GO, trainers MAY manually spend a Protect Shield to preserve Mimikyu's Disguise for later.
  const shielded =
    options.shieldOverride !== undefined
      ? options.shieldOverride && op.shields > 0
      : !hasDisguise && decideShield(op, me, m, energyBefore);

  if (shielded) {
    op.shields--;
    op.shieldsUsed++;
    const shForm = applyFormChange(op, 'activate_shield');
    if (shForm) {
      formEvents.push({ turn, side: (1 - i) as 0 | 1, kind: 'form', ...shForm, hp: [s[0].hp, s[1].hp] });
      formActions.push({ side: (1 - i) as 0 | 1, kind: 'form', ...shForm });
    }
  }

  const absorbed = !shielded && hasDisguise;
  // Disguise fully blocks damage (0 HP lost) and permanently lowers Mimikyu's Defense by 1 stage.
  const actualDamage = absorbed ? 0 : shielded ? Math.min(op.hp, 1) : Math.min(op.hp, hit);
  op.hp = Math.max(0, op.hp - actualDamage);

  const appliedBuffs: BuffDelta[] = [];
  if (absorbed) {
    const dForm = applyFormChange(op, 'charged_move_damage');
    if (dForm) {
      formEvents.push({ turn, side: (1 - i) as 0 | 1, kind: 'form', ...dForm, hp: [s[0].hp, s[1].hp] });
      formActions.push({ side: (1 - i) as 0 | 1, kind: 'form', ...dForm });
    }
    op.disguiseBroken = true;
    const prevD = op.defStage;
    op.defStage = clampStage(op.defStage - 1);
    if (op.defStage !== prevD) {
      appliedBuffs.push({ side: (1 - i) as 0 | 1, atk: 0, def: -1, chance: 1 });
    }
  }

  // Cramorant Gulp Missile: arming on Surf / Dive (Gulping > 50 % HP = Arrokuda, Gorging <= 50 % HP = Pikachu).
  const armCfg = formOf(me)?.change;
  if (armCfg?.trigger === 'gulp_arm' && armCfg.gulpMoves?.includes(m.id) && me.f.forms) {
    const targetForm = me.hp > me.hpMax * 0.5 ? 'cramorant_gulping' : 'cramorant_gorging';
    if (me.f.forms[targetForm] && me.f.form !== targetForm) {
      const from = me.f.form!;
      me.f = { ...me.f, form: targetForm };
      formEvents.push({ turn, side: i, kind: 'form', from, to: targetForm, hp: [s[0].hp, s[1].hp] });
      formActions.push({ side: i, kind: 'form', from, to: targetForm });
    }
  }

  // Stat stage buffs/debuffs (always apply through shields in Pokémon GO).
  const { self, opponent, chance } = moveBuffDeltas(m);
  const shouldApply =
    (!!self || !!opponent) &&
    (options.buffMode === 'always'
      ? chance > 0
      : options.buffMode === 'never'
        ? false
        : options.buffMode === 'random'
          ? chance >= 1 || options.rng() < chance
          : chance >= 1);

  if (shouldApply) {
    if (self && (self[0] !== 0 || self[1] !== 0)) {
      const prevA = me.atkStage;
      const prevD = me.defStage;
      me.atkStage = clampStage(me.atkStage + self[0]);
      me.defStage = clampStage(me.defStage + self[1]);
      if (me.atkStage !== prevA || me.defStage !== prevD) {
        appliedBuffs.push({ side: i, atk: self[0], def: self[1], chance });
      }
    }
    if (opponent && (opponent[0] !== 0 || opponent[1] !== 0)) {
      const prevA = op.atkStage;
      const prevD = op.defStage;
      op.atkStage = clampStage(op.atkStage + opponent[0]);
      op.defStage = clampStage(op.defStage + opponent[1]);
      if (op.atkStage !== prevA || op.defStage !== prevD) {
        appliedBuffs.push({ side: (1 - i) as 0 | 1, atk: opponent[0], def: opponent[1], chance });
      }
    }
  }

  // Cramorant Gulp Missile retaliation: fires automatically on any unshielded charged hit (even if Cramorant faints!).
  const gulpCfg = !shielded && !absorbed ? formOf(op)?.change : undefined;
  if (gulpCfg?.trigger === 'gulp_fire' && gulpCfg.gulpDebuff && op.f.forms?.[gulpCfg.to]) {
    const gulpDmg = Math.min(me.hp, Math.floor(1 + 0.15 * me.hpMax));
    me.hp = Math.max(0, me.hp - gulpDmg);
    const [da, dd] = gulpCfg.gulpDebuff;
    const prevA = me.atkStage;
    const prevD = me.defStage;
    me.atkStage = clampStage(me.atkStage + da);
    me.defStage = clampStage(me.defStage + dd);
    if (me.atkStage !== prevA || me.defStage !== prevD) {
      appliedBuffs.push({ side: i, atk: da, def: dd, chance: 1 });
    }
    const from = op.f.form!;
    op.f = { ...op.f, form: gulpCfg.to };
    formEvents.push({ turn, side: (1 - i) as 0 | 1, kind: 'form', from, to: gulpCfg.to, damage: gulpDmg, hp: [s[0].hp, s[1].hp] });
    formActions.push({ side: (1 - i) as 0 | 1, kind: 'form', from, to: gulpCfg.to, damage: gulpDmg });
  }

  // Morpeko Full Belly <-> Hangry toggles AFTER executing the charged move (so Aura Wheel fires in current form first).
  const postToggle = applyFormChange(me, 'charged_move_toggle');
  if (postToggle) {
    formEvents.push({ turn, side: i, kind: 'form', ...postToggle, hp: [s[0].hp, s[1].hp] });
    formActions.push({ side: i, kind: 'form', ...postToggle });
  }

  // Minior Shields Down (Meteor -> Core once HP drops below 50 % after charged or Gulp Missile damage).
  for (const sideIdx of [(1 - i) as 0 | 1, i] as const) {
    const hpShift = checkHpFormChange(s[sideIdx]);
    if (hpShift) {
      formEvents.push({ turn, side: sideIdx, kind: 'form', ...hpShift, hp: [s[0].hp, s[1].hp] });
      formActions.push({ side: sideIdx, kind: 'form', ...hpShift });
    }
  }

  const base = {
    side: i,
    kind: 'charged' as const,
    move: m.id,
    moveType: m.type,
    damage: hit,
    actualDamage,
    shielded: shielded || absorbed,
    ...(absorbed ? { absorbed: true } : {}),
    eff,
    effTag,
    ...(options.cmp ? { cmp: true } : {}),
    ...(options.freeTurns && options.freeTurns > 0 ? { freeTurns: options.freeTurns } : {}),
    ...(chargeMult < 0.999 ? { chargeMult } : {}),
    ...(options.caught ? { caught: true } : {}),
    ...(appliedBuffs.length ? { buffs: appliedBuffs } : {}),
  };

  return {
    event: { turn, ...base, energyBefore, energyAfter: me.energy, hp: [s[0].hp, s[1].hp] },
    action: base,
    formEvents,
    formActions,
  };
}

function snapshotFrame(s: [SideState, SideState], turn: number, actions: FrameAction[], clock = turn): BattleFrame {
  return {
    turn,
    clock,
    hp: [s[0].hp, s[1].hp],
    energy: [s[0].energy, s[1].energy],
    shields: [s[0].shields, s[1].shields],
    atkStage: [s[0].atkStage, s[1].atkStage],
    defStage: [s[0].defStage, s[1].defStage],
    busy: [s[0].busy, s[1].busy],
    fastHits: [s[0].fastHits, s[1].fastHits],
    forms: [s[0].f.form, s[1].f.form],
    actions,
  };
}

/** Run a full 1v1 Pokémon GO trainer battle simulation. */
export function simulate(a: Fighter, b: Fighter, options: SimulateOptions = {}): BattleResult {
  const buffMode: BuffMode = options.buffMode ?? 'guaranteed';
  const recordFrames = options.recordFrames ?? true;
  const maxTurns = options.maxTurns ?? MAX_BATTLE_TURNS;
  const rng = buffMode === 'random' ? createRng(options.seed ?? 1337) : () => 0;

  const s: [SideState, SideState] = [initSide(a), initSide(b)];
  const cmpA = rawCmpAtk(s[0].f);
  const cmpB = rawCmpAtk(s[1].f);
  const cmpWinner: 0 | 1 | null = Math.abs(cmpA - cmpB) < 1e-6 ? null : cmpA > cmpB ? 0 : 1;
  const events: BattleEvent[] = [];
  const frames: BattleFrame[] = [];
  let cmpTies = 0;

  const overrideMap = new Map<string, SandboxOverride>();
  for (const ov of options.overrides ?? []) overrideMap.set(`${ov.turn}:${ov.side}`, ov);
  const ovFor = (trn: number, side: 0 | 1) => overrideMap.get(`${trn}:${side}`);

  if (recordFrames) frames.push(snapshotFrame(s, 0, [], 0));

  let turn = 0;
  let clock = 0;
  const cmClockStep = 1 + CHARGED_ANIM_TICKS;
  while (clock < MAX_BATTLE_TURNS && turn < maxTurns && s[0].hp > 0 && s[1].hp > 0) {
    const actions: FrameAction[] = [];
    const charged: [BattleMove | null, BattleMove | null] = [null, null];
    const mults: [number, number] = [1, 1];
    for (const i of [0, 1] as const) {
      if (s[i].busy === 0) {
        const ov = ovFor(turn, i);
        if (ov?.action === 'fast') {
          charged[i] = null;
        } else if (ov?.action === 'charged') {
          const picked =
            (ov.moveId ? s[i].f.charged.find((c) => c.id === ov.moveId && c.energy <= s[i].energy) : undefined) ??
            s[i].f.charged.find((c) => c.energy <= s[i].energy) ??
            null;
          charged[i] = picked;
          if (picked && ov.chargeMult !== undefined) mults[i] = ov.chargeMult;
        } else {
          charged[i] = decideChargedMove(s[i], s[(1 - i) as 0 | 1]);
          if (charged[i] && ov?.chargeMult !== undefined) mults[i] = ov.chargeMult;
        }
      }
    }

    if (charged[0] && charged[1]) {
      // CMP: compare RAW effective attack (no stages, no Shadow bonus); an exact tie is the game's coin flip.
      const cmp = cmpFirst(s[0].f, s[1].f, turn, options.cmpTie, options.seed ?? CMP_TIE_SEED);
      const first = cmp.first;
      if (cmp.tie) cmpTies++;
      const second: 0 | 1 = (1 - first) as 0 | 1;

      const r1 = resolveChargedMove(s, first, charged[first]!, turn, {
        buffMode,
        rng,
        cmp: true,
        chargeMult: mults[first],
        shieldOverride: ovFor(turn, second)?.shield,
      });
      events.push(...r1.formEvents, r1.event);
      actions.push(...r1.formActions, r1.action);
      turn++;
      clock += cmClockStep;
      if (s[0].hp <= 0 || s[1].hp <= 0) {
        for (const side of [0, 1] as const) {
          if (s[side].hp <= 0) {
            events.push({ turn, side, kind: 'fainted', hp: [s[0].hp, s[1].hp] });
            actions.push({ side, kind: 'fainted' });
          }
        }
        if (recordFrames) frames.push(snapshotFrame(s, turn, actions, clock));
        break;
      }
      if (recordFrames) frames.push(snapshotFrame(s, turn, actions, clock));

      // Second queued charged move executes immediately on the following turn (no fast move between CMP throws).
      if (clock < MAX_BATTLE_TURNS && turn < maxTurns && s[0].hp > 0 && s[1].hp > 0) {
        const actions2: FrameAction[] = [];
        const r2 = resolveChargedMove(s, second, charged[second]!, turn, {
          buffMode,
          rng,
          cmp: true,
          chargeMult: mults[second],
          shieldOverride: ovFor(turn, first)?.shield ?? ovFor(turn - 1, first)?.shield,
        });
        events.push(...r2.formEvents, r2.event);
        actions2.push(...r2.formActions, r2.action);
        turn++;
        clock += cmClockStep;
        for (const side of [0, 1] as const) {
          if (s[side].hp <= 0) {
            events.push({ turn, side, kind: 'fainted', hp: [s[0].hp, s[1].hp] });
            actions2.push({ side, kind: 'fainted' });
          }
        }
        if (recordFrames) frames.push(snapshotFrame(s, turn, actions2, clock));
        if (s[0].hp <= 0 || s[1].hp <= 0) break;
      }
      continue;
    }

    if (charged[0] || charged[1]) {
      const c: 0 | 1 = charged[0] ? 0 : 1;
      const o: 0 | 1 = (1 - c) as 0 | 1;
      const op = s[o];
      const me = s[c];

      // Post-2022 fast move registration: if opponent is free, their fast move starts simultaneously.
      const startedHere = op.busy === 0;
      if (startedHere) op.busy = Math.max(1, op.f.fast.turns);
      const remainingBefore = op.busy;
      const freeTurns = Math.max(0, remainingBefore - 1);
      if (freeTurns > 0) me.freeTurnsGiven += freeTurns;

      const res = resolveChargedMove(s, c, charged[c]!, turn, {
        buffMode,
        rng,
        freeTurns,
        chargeMult: mults[c],
        shieldOverride: ovFor(turn, o)?.shield,
      });
      events.push(...res.formEvents, res.event);
      actions.push(...res.formActions, res.action);

      // Opponent's in-progress fast move completes right after the charged move IF the opponent survives.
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
        const hpShift = checkHpFormChange(me);
        if (hpShift) {
          events.push({ turn, side: c, kind: 'form', ...hpShift, hp: [s[0].hp, s[1].hp] });
          actions.push({ side: c, kind: 'form', ...hpShift });
        }
      } else if (op.hp <= 0) {
        op.busy = 0;
      }

      turn++;
      clock += cmClockStep;
      for (const side of [0, 1] as const) {
        if (s[side].hp === 0) {
          events.push({ turn, side, kind: 'fainted', hp: [s[0].hp, s[1].hp] });
          actions.push({ side, kind: 'fainted' });
        }
      }
      if (recordFrames) frames.push(snapshotFrame(s, turn, actions, clock));
      if (s[0].hp <= 0 || s[1].hp <= 0) break;
      continue;
    }

    // Standard fast-move turn.
    for (const i of [0, 1] as const) {
      if (s[i].busy === 0) {
        s[i].busy = Math.max(1, s[i].f.fast.turns);
        if (recordFrames && s[i].f.fast.turns > 1) {
          actions.push({ side: i, kind: 'fast_start', move: s[i].f.fast.id, moveType: s[i].f.fast.type, turns: s[i].f.fast.turns });
        }
      }
    }

    const landing = ([0, 1] as const).filter((i) => s[i].busy > 0 && --s[i].busy === 0);
    // Compute damages simultaneously before mutating HP.
    const hits = landing.map((i) => {
      const me = s[i];
      const op = s[(1 - i) as 0 | 1];
      const d = damage(me.f, me.atkStage, op.f, op.defStage, me.f.fast);
      const eff = effectiveness(me.f.fast.type, op.f.types);
      return { i, d, eff };
    });
    for (const { i, d, eff } of hits) {
      const me = s[i];
      const op = s[(1 - i) as 0 | 1];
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
    clock++;
    for (const side of [0, 1] as const) {
      const hpShift = checkHpFormChange(s[side]);
      if (hpShift) {
        events.push({ turn, side, kind: 'form', ...hpShift, hp: [s[0].hp, s[1].hp] });
        if (recordFrames) actions.push({ side, kind: 'form', ...hpShift });
      }
      if (s[side].hp === 0) {
        events.push({ turn, side, kind: 'fainted', hp: [s[0].hp, s[1].hp] });
        if (recordFrames) actions.push({ side, kind: 'fainted' });
      }
    }
    if (recordFrames) frames.push(snapshotFrame(s, turn, actions, clock));
    if (s[0].hp <= 0 || s[1].hp <= 0) break;
  }

  const hpMax: [number, number] = [s[0].hpMax, s[1].hpMax];
  const left = (i: 0 | 1) => s[i].hp / hpMax[i];
  const rating = ([0, 1] as const).map((i) => Math.round(500 * (1 - left((1 - i) as 0 | 1)) + 500 * left(i))) as [number, number];
  const winner =
    s[0].hp > 0 && s[1].hp === 0
      ? 0
      : s[1].hp > 0 && s[0].hp === 0
        ? 1
        : s[0].hp && s[1].hp
          ? left(0) === left(1)
            ? null
            : left(0) > left(1)
              ? 0
              : 1
          : null;

  return {
    winner,
    hp: [s[0].hp, s[1].hp],
    hpMax,
    energy: [s[0].energy, s[1].energy],
    stages: [
      [s[0].atkStage, s[0].defStage],
      [s[1].atkStage, s[1].defStage],
    ],
    turns: turn,
    clock,
    events,
    frames,
    fastHits: [s[0].fastHits, s[1].fastHits],
    shieldsUsed: [s[0].shieldsUsed, s[1].shieldsUsed],
    freeTurnsGiven: [s[0].freeTurnsGiven, s[1].freeTurnsGiven],
    cmpWinner,
    cmpAtk: [cmpA, cmpB],
    cmpTies,
    rating,
  };
}

/** Every shield scenario, 0 to 2 on each side (rows: first fighter's shields). */
export function shieldMatrix(a: Fighter, b: Fighter, options: Omit<SimulateOptions, 'recordFrames'> = {}): BattleResult[][] {
  return [0, 1, 2].map((sa) =>
    [0, 1, 2].map((sb) => simulate({ ...a, shields: sa }, { ...b, shields: sb }, { ...options, recordFrames: false })),
  );
}

export interface BaitScenarios {
  /** Attacker baits with cheap move and defender respects it (shields). */
  baitWorks: number;
  /** Attacker baits with cheap move and defender calls the bluff (no shield on 1st throw). */
  baitCalled: number;
  /** Attacker goes straight for the strongest move (no bait). */
  straight: number;
  /** True when winner flips or rating swings >= 90 pts depending on whether the bait lands. */
  baitDependent: boolean;
  /** Applicable only when side A has 2 distinct charged moves and opponent has >= 1 shield. */
  applicable: boolean;
}

/** Instant 3-scenario bait check (solves PvPoke's binary bait trap in < 0.2 ms). */
export function baitScenarios(a: Fighter, b: Fighter, options: Omit<SimulateOptions, 'recordFrames' | 'overrides'> = {}): BaitScenarios {
  const uniqueEnergies = new Set(a.charged.map((c) => c.energy));
  if (a.charged.length < 2 || uniqueEnergies.size < 2 || b.shields <= 0) {
    const base = simulate(a, b, { ...options, recordFrames: false }).rating[0];
    return { baitWorks: base, baitCalled: base, straight: base, baitDependent: false, applicable: false };
  }
  const worksRes = simulate(
    { ...a, bait: true, strategy: 'bait' },
    { ...b, shieldMode: 'auto' },
    { ...options, recordFrames: false },
  );
  const firstBait = worksRes.events.find((e) => e.kind === 'charged' && e.side === 0);
  const calledRes = firstBait
    ? simulate(
        { ...a, bait: true, strategy: 'bait' },
        { ...b, shieldMode: 'realistic' },
        { ...options, recordFrames: false, overrides: [{ turn: firstBait.turn, side: 1, shield: false }] },
      )
    : worksRes;
  const straightRes = simulate(
    { ...a, bait: false, strategy: 'straight' },
    { ...b, shieldMode: 'realistic' },
    { ...options, recordFrames: false },
  );
  const bw = worksRes.rating[0];
  const bc = calledRes.rating[0];
  const st = straightRes.rating[0];
  const flip = (bw > 500) !== (bc > 500);
  return {
    baitWorks: bw,
    baitCalled: bc,
    straight: st,
    baitDependent: flip || Math.abs(bw - bc) >= 90,
    applicable: true,
  };
}

/** Official Play! Pokémon Championship Series universally banned species (Ditto, Shedinja, Xerneas, Yveltal). */
export const PLAY_POKEMON_BANNED_DEX = new Set([132, 292, 716, 717]);

/** Format a team into PvPoke / GO Battle Log compatible CSV lines (`speciesId,FAST,CHARGED1,CHARGED2,level,atk,def,sta`). */
export function exportPvpokeCsv(
  members: { speciesId: string; fast: string; charged: string[]; level?: number; iv?: { atk: number; def: number; sta: number } }[],
): string {
  return members
    .map((m) => {
      const c1 = m.charged[0] ?? '';
      const c2 = m.charged[1] ?? '';
      const tail = m.level !== undefined && m.iv ? `,${m.level},${m.iv.atk},${m.iv.def},${m.iv.sta}` : '';
      return `${m.speciesId},${m.fast},${c1},${c2}${tail}`;
    })
    .join('\n');
}

export interface ParsedPvpokeLine {
  speciesId: string;
  shadow: boolean;
  fast?: string;
  charged?: string[];
  level?: number;
  iv?: { atk: number; def: number; sta: number };
}

/** Parse PvPoke / GO Battle Log / plain comma-separated team imports (supports 1–6 lines or single-line comma lists). */
export function parsePvpokeCsv(text: string): ParsedPvpokeLine[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const out: ParsedPvpokeLine[] = [];
  for (const line of lines) {
    const parts = line.split(',').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) continue;
    // Detect GO Battle Log shorthand single line: `diggersby, cramorant, sableye_shadow` (all lowercase speciesIds)
    if (lines.length === 1 && parts.length >= 2 && parts.every((p) => /^[a-z0-9_]+$/.test(p))) {
      for (const sp of parts.slice(0, 6)) {
        out.push({ speciesId: sp, shadow: sp.endsWith('_shadow') || sp.includes('_shadow_') });
      }
      break;
    }
    const rawId = parts[0]!.toLowerCase().replace(/\s+/g, '_');
    const shadow = rawId.endsWith('_shadow') || rawId.includes('_shadow_');
    const isMove = (s: string | undefined) => !!s && /^[A-Z][A-Z0-9_]+$/.test(s);
    const fast = isMove(parts[1]) ? parts[1] : undefined;
    const charged = [parts[2], parts[3]].filter(isMove) as string[];
    const lv = parts[4] !== undefined && Number.isFinite(Number(parts[4])) ? Number(parts[4]) : undefined;
    const ivs =
      parts[5] !== undefined && parts[6] !== undefined && parts[7] !== undefined
        ? [Number(parts[5]), Number(parts[6]), Number(parts[7])]
        : null;
    const iv =
      ivs && ivs.every((n) => Number.isFinite(n) && n >= 0 && n <= 15)
        ? { atk: Math.round(ivs[0]!), def: Math.round(ivs[1]!), sta: Math.round(ivs[2]!) }
        : undefined;
    out.push({
      speciesId: rawId,
      shadow,
      ...(fast ? { fast } : {}),
      ...(charged.length ? { charged } : {}),
      ...(lv && lv >= 1 && lv <= 51 ? { level: lv } : {}),
      ...(iv ? { iv } : {}),
    });
    if (out.length >= 6) break;
  }
  return out;
}

export interface MonteCarloResult {
  runs: number;
  hasChanceBuffs: boolean;
  winRate: [number, number];
  drawRate: number;
  avgRating: [number, number];
  medianRating: [number, number];
  p10: number;
  p90: number;
  minRating: number;
  maxRating: number;
}

/** Run `runs` stochastic battles with probabilistic buff rolls (`buffApplyChance < 1`). */
export function monteCarlo(a: Fighter, b: Fighter, runs = 400, baseSeed = 2026): MonteCarloResult {
  const hasChanceBuffs = hasChanceBuffMoves(a) || hasChanceBuffMoves(b);
  if (!hasChanceBuffs || runs <= 1) {
    const r = simulate(a, b, { recordFrames: false, buffMode: 'guaranteed' });
    return {
      runs: 1,
      hasChanceBuffs: false,
      winRate: [r.winner === 0 ? 100 : 0, r.winner === 1 ? 100 : 0],
      drawRate: r.winner === null ? 100 : 0,
      avgRating: r.rating,
      medianRating: r.rating,
      p10: r.rating[0],
      p90: r.rating[0],
      minRating: r.rating[0],
      maxRating: r.rating[0],
    };
  }
  let w0 = 0;
  let w1 = 0;
  let d = 0;
  let sum0 = 0;
  let sum1 = 0;
  const r0: number[] = new Array(runs);
  const r1: number[] = new Array(runs);
  for (let k = 0; k < runs; k++) {
    const res = simulate(a, b, { recordFrames: false, buffMode: 'random', seed: baseSeed + k * 7919 });
    if (res.winner === 0) w0++;
    else if (res.winner === 1) w1++;
    else d++;
    sum0 += res.rating[0];
    sum1 += res.rating[1];
    r0[k] = res.rating[0];
    r1[k] = res.rating[1];
  }
  r0.sort((x, y) => x - y);
  r1.sort((x, y) => x - y);
  const pct = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor((arr.length - 1) * p)))]!;
  return {
    runs,
    hasChanceBuffs: true,
    winRate: [Math.round((w0 / runs) * 1000) / 10, Math.round((w1 / runs) * 1000) / 10],
    drawRate: Math.round((d / runs) * 1000) / 10,
    avgRating: [Math.round(sum0 / runs), Math.round(sum1 / runs)],
    medianRating: [pct(r0, 0.5), pct(r1, 0.5)],
    p10: pct(r0, 0.1),
    p90: pct(r0, 0.9),
    minRating: r0[0]!,
    maxRating: r0[runs - 1]!,
  };
}

export interface MovesetCandidate {
  fast: string;
  charged: string[];
  rating: number;
  winner: 0 | 1 | null;
}

/**
 * Find the highest-rated moveset from a fighter's move pool for a specific 1v1 matchup (or averaged across opponents).
 * Large move pools (e.g. Mew, Ho-Oh, Smeargle) are pre-filtered to top fast & charged moves to stay instant (<20 ms).
 */
export function findBestMoveset(
  base: Fighter,
  opponents: Fighter | Fighter[],
  fastPool: BattleMove[],
  chargedPool: BattleMove[],
  limit = 5,
): MovesetCandidate[] {
  const foes = Array.isArray(opponents) ? opponents : [opponents];
  if (!fastPool.length || !chargedPool.length || !foes.length) return [];

  const scoreFast = (m: BattleMove) => {
    const avgDmg = foes.reduce((s, o) => s + damage(base, 0, o, 0, m), 0) / foes.length;
    return (avgDmg + m.energyGain * 1.15) / Math.max(1, m.turns);
  };
  const scoreCharged = (m: BattleMove) => {
    const avgDmg = foes.reduce((s, o) => s + damage(base, 0, o, 0, m), 0) / foes.length;
    const { net } = buffScore(m, 30);
    return (avgDmg + net) / Math.max(1, m.energy);
  };

  const fasts = [...fastPool].sort((x, y) => scoreFast(y) - scoreFast(x)).slice(0, 5);
  const chargeds = [...chargedPool].sort((x, y) => scoreCharged(y) - scoreCharged(x)).slice(0, 7);

  const pairs: BattleMove[][] = [];
  if (chargeds.length === 1) {
    pairs.push([chargeds[0]!]);
  } else {
    for (let i = 0; i < chargeds.length; i++) {
      for (let j = i + 1; j < chargeds.length; j++) pairs.push([chargeds[i]!, chargeds[j]!]);
    }
  }

  const out: MovesetCandidate[] = [];
  for (const fast of fasts) {
    for (const pair of pairs) {
      const candidate: Fighter = { ...base, fast, charged: pair };
      let total = 0;
      let lastWinner: 0 | 1 | null = null;
      for (const foe of foes) {
        const res = simulate(candidate, foe, { recordFrames: false });
        total += res.rating[0];
        lastWinner = res.winner;
      }
      const avg = Math.round(total / foes.length);
      out.push({
        fast: fast.id,
        charged: pair.map((c) => c.id),
        rating: avg,
        winner: foes.length === 1 ? lastWinner : avg > 500 ? 0 : avg < 500 ? 1 : null,
      });
    }
  }

  return out.sort((x, y) => y.rating - x.rating).slice(0, limit);
}

export interface BreakpointInfo {
  /** Current fast move damage dealt by side A / side B. */
  fastDmg: [number, number];
  /** Effective Attack needed for side A to gain +1 fast damage against side B (null if unreachable). */
  nextAtkBreakpoint: [number | null, number | null];
  /** Additional effective Attack needed above current effective Attack. */
  atkDelta: [number | null, number | null];
  /** Effective Defense needed to reduce opponent's fast damage by 1 (null if already at 1 damage). */
  nextDefBulkpoint: [number | null, number | null];
  /** Additional effective Defense needed above current effective Defense. */
  defDelta: [number | null, number | null];
  /** Raw CMP attack for each side & tie winner. */
  cmpAtk: [number, number];
  cmpWinner: 0 | 1 | null;
}

/** Exact fast-move breakpoint (+1 dmg) and bulkpoint (-1 dmg taken) thresholds between two fighters. */
export function analyzeBreakpoints(a: Fighter, b: Fighter): BreakpointInfo {
  const mult = (att: Fighter, def: Fighter) =>
    0.5 * att.fast.power * (att.types.includes(att.fast.type) ? 1.2 : 1) * effectiveness(att.fast.type, def.types) * 1.3;

  const dmgAB = damage(a, 0, b, 0, a.fast);
  const dmgBA = damage(b, 0, a, 0, b.fast);

  const atkNeeded = (att: Fighter, def: Fighter, cur: number) => {
    const k = mult(att, def);
    if (k <= 0) return null;
    // floor(k * atk / def) + 1 >= cur + 1  <=>  atk >= cur * def / k
    const need = (cur * def.def) / k;
    return Number.isFinite(need) ? Math.round(need * 100) / 100 : null;
  };
  const defNeeded = (att: Fighter, def: Fighter, cur: number) => {
    if (cur <= 1) return null;
    const k = mult(att, def);
    if (k <= 0) return null;
    // floor(k * atk / def) + 1 <= cur - 1  <=>  k * atk / def < cur - 1  <=>  def > k * atk / (cur - 1)
    const need = (k * att.atk) / (cur - 1) + 0.01;
    return Number.isFinite(need) ? Math.round(need * 100) / 100 : null;
  };

  const na0 = atkNeeded(a, b, dmgAB);
  const na1 = atkNeeded(b, a, dmgBA);
  const nd0 = defNeeded(b, a, dmgBA);
  const nd1 = defNeeded(a, b, dmgAB);
  const c0 = rawCmpAtk(a);
  const c1 = rawCmpAtk(b);

  return {
    fastDmg: [dmgAB, dmgBA],
    nextAtkBreakpoint: [na0, na1],
    atkDelta: [na0 !== null ? Math.round((na0 - a.atk) * 100) / 100 : null, na1 !== null ? Math.round((na1 - b.atk) * 100) / 100 : null],
    nextDefBulkpoint: [nd0, nd1],
    defDelta: [nd0 !== null ? Math.round((nd0 - a.def) * 100) / 100 : null, nd1 !== null ? Math.round((nd1 - b.def) * 100) / 100 : null],
    cmpAtk: [Math.round(c0 * 100) / 100, Math.round(c1 * 100) / 100],
    cmpWinner: Math.abs(c0 - c1) < 1e-6 ? null : c0 > c1 ? 0 : 1,
  };
}
