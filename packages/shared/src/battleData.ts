/**
 * Builds battle fighters from PvPoke's game data (pvpoke/src/data/gamemaster: pokemon.json, moves.json): base stats,
 * move pools, legacy/Elite TM flags, move details, default IVs per league and form changes.
 */
import {
  fighterStats,
  type BattleForm,
  type BattleMove,
  type BattleStrategy,
  type Fighter,
  type ShieldMode,
} from './battle.js';
import { bestUnderCap, cpOf, cpmAt } from './pvp.js';
import type { PokemonType } from './types.js';

export interface PvpokeSpecies {
  speciesId: string;
  speciesName: string;
  dex: number;
  types: string[];
  baseStats: { atk: number; def: number; hp: number };
  fastMoves: string[];
  chargedMoves: string[];
  eliteMoves?: string[];
  legacyMoves?: string[];
  tags?: string[];
  /** [level, attack, defense, HP] per league cap: cp500, cp1500, cp2500, cp2500l40. */
  defaultIVs?: Record<string, [number, number, number, number]>;
  /** A Super Mega's third charged move ("+" moves), or Cramorant's Gulp Missiles. */
  extraChargedMoves?: string[];
  formChange?: {
    type: string;
    trigger: string;
    effect?: string;
    amount?: number;
    defaultFormId?: string;
    alternativeFormId?: string;
    moveIDs?: string[];
    moveId?: string;
    resetOnSwitch?: boolean;
  };
}

export interface PvpokeMove {
  moveId: string;
  name: string;
  type: string;
  power: number;
  energy: number;
  energyGain: number;
  turns?: number;
  cooldown?: number;
  buffs?: [number, number];
  buffTarget?: 'self' | 'opponent' | 'both';
  buffsSelf?: [number, number];
  buffsOpponent?: [number, number];
  buffApplyChance?: string | number;
  archetype?: string;
  /** A Super Mega's "+" move: stronger by Mega Level when a Mega uses it. */
  isMegaMove?: boolean;
}

/**
 * Damage multiplier of a "+" move by Mega Level (1 to 4), PvPoke's `MEGA_BONUS` (float32 values, like the game).
 * A Mega is level 3, a Super Mega level 4.
 */
export const MEGA_BONUS = [1, 1.10000002384185791015625, 1.2000000476837158203125, 1.2999999523162841796875] as const;

/** Mega Level of a species: 0 when it is not a Mega, 3 for a Mega, 4 for a Super Mega. */
export const megaLevelOf = (p: Pick<PvpokeSpecies, 'tags'>): number => (p.tags?.includes('supermega') ? 4 : p.tags?.includes('mega') ? 3 : 0);

/** CP multiplier of level 52 (PvPoke's table): a Super Mega goes up to 52 under a CP cap; 51.5 is interpolated. */
const CPM_52 = 0.850300014019012;

/** The CP multiplier table, extended to level 52 when `level` needs it. */
const cpmTable = (cpm: number[], level: number) => (level > cpm.length && cpm.length === 51 ? [...cpm, CPM_52] : cpm);

/** True when `moveId` requires an Elite TM or is legacy on `species`. */
export function isLegacyMove(species: Pick<PvpokeSpecies, 'eliteMoves' | 'legacyMoves'>, moveId: string): boolean {
  return !!(species.eliteMoves?.includes(moveId) || species.legacyMoves?.includes(moveId));
}

export function toBattleMove(m: PvpokeMove, legacy = false, megaLevel = 0): BattleMove {
  const turns = m.turns ?? (m.cooldown && m.energyGain > 0 ? Math.max(1, Math.round(m.cooldown / 500)) : 1);
  return {
    id: m.moveId,
    type: m.type as PokemonType,
    power: m.power,
    energy: m.energy,
    energyGain: m.energyGain,
    turns,
    ...(m.buffs ? { buffs: m.buffs } : {}),
    ...(m.buffTarget ? { buffTarget: m.buffTarget } : {}),
    ...(m.buffsSelf ? { buffsSelf: m.buffsSelf } : {}),
    ...(m.buffsOpponent ? { buffsOpponent: m.buffsOpponent } : {}),
    ...(m.buffApplyChance !== undefined ? { buffApplyChance: Number(m.buffApplyChance) } : {}),
    ...(legacy ? { legacy: true } : {}),
    ...(m.isMegaMove && megaLevel > 0 ? { megaMult: MEGA_BONUS[megaLevel - 1] } : {}),
  };
}

const typesOf = (p: PvpokeSpecies) => p.types.filter((t) => t !== 'none') as PokemonType[];

/**
 * Default IVs and level for a league: [level, atk, def, hp]. PvPoke's own default when it has one; otherwise 15/15/15
 * at the highest level under the cap (a fixed level could land over it). Master League: 15/15/15 at 50.
 */
export function defaultIvs(p: PvpokeSpecies, cap: number, cpm: number[]): [number, number, number, number] {
  if (cap >= 10000) return [50, 15, 15, 15];
  const known = p.defaultIVs?.[`cp${cap}`];
  if (known) return known;
  const base = { atk: p.baseStats.atk, def: p.baseStats.def, sta: p.baseStats.hp };
  // A Super Mega may go to level 52 under a cap (PvPoke): extend the table with the game's whole-level value.
  const superMega = megaLevelOf(p) === 4;
  const table = superMega ? cpmTable(cpm, 52) : cpm;
  return [bestUnderCap({ cpm: table }, base, { atk: 15, def: 15, sta: 15 }, cap, superMega ? 52 : 50).level, 15, 15, 15];
}

/**
 * The same move in another form: Aegislash's charge fast moves are its Blade ones prefixed ("AEGISLASH_CHARGE_"),
 * Morpeko's Aura Wheel changes type with the form.
 */
function moveIn(id: string, pool: string[]): string {
  if (pool.includes(id)) return id;
  const plain = id.replace(/^AEGISLASH_CHARGE_/, '');
  const found = pool.find(
    (m) => m === plain || m === `AEGISLASH_CHARGE_${plain}` || m.replace(/_[A-Z]+$/, '') === id.replace(/_[A-Z]+$/, ''),
  );
  return found ?? id;
}

export interface FighterSetup {
  species: PvpokeSpecies;
  /** Every species PvPoke knows, for the forms it can switch to. */
  byId: Map<string, PvpokeSpecies>;
  moves: Map<string, PvpokeMove>;
  cpm: number[];
  iv: { atk: number; def: number; sta: number };
  level: number;
  fast: string;
  charged: string[];
  shields: number;
  bait: boolean;
  strategy?: BattleStrategy;
  shieldMode?: ShieldMode;
  startHp?: number;
  startEnergy?: number;
  startBuffs?: [number, number];
}

export function buildFighter(x: FighterSetup): Fighter | null {
  const shadow = !!x.species.tags?.includes('shadow');
  const m = cpmAt(cpmTable(x.cpm, x.level), x.level);
  const megaLevel = megaLevelOf(x.species);
  const move = (id: string, sp: PvpokeSpecies = x.species) => {
    const d = x.moves.get(id);
    return d ? toBattleMove(d, isLegacyMove(sp, id), megaLevel) : null;
  };
  const fast = move(x.fast);
  const charged = x.charged.flatMap((c) => move(c) ?? []);
  if (!fast || !charged.length) return null;
  const base = { atk: x.species.baseStats.atk, def: x.species.baseStats.def, sta: x.species.baseStats.hp };
  const st = fighterStats(base, x.iv, m, shadow);
  const cp = cpOf(base, x.iv, m);
  const f: Fighter = {
    name: x.species.speciesId,
    types: typesOf(x.species),
    ...st,
    shadow,
    cp,
    level: x.level,
    iv: { ...x.iv },
    fast,
    charged,
    shields: x.shields,
    bait: x.bait,
    ...(x.strategy ? { strategy: x.strategy } : {}),
    ...(x.shieldMode ? { shieldMode: x.shieldMode } : {}),
    ...(x.startHp !== undefined ? { startHp: x.startHp } : {}),
    ...(x.startEnergy !== undefined ? { startEnergy: x.startEnergy } : {}),
    ...(x.startBuffs ? { startBuffs: x.startBuffs } : {}),
  };

  // Cramorant Gulp Missile (arms Gulping >50% HP / Gorging <=50% HP on Surf/Dive; fires on unshielded charged hit).
  const fc = x.species.formChange;
  if (fc?.trigger === 'charged_move' && fc.alternativeFormId === 'variable' && fc.moveIDs?.length && x.species.speciesId === 'cramorant') {
    const baseForm: Omit<BattleForm, 'change'> = {
      types: typesOf(x.species),
      atk: st.atk,
      def: st.def,
      cmpAtk: st.cmpAtk,
      fast,
      charged,
    };
    return {
      ...f,
      form: 'cramorant',
      defaultForm: 'cramorant',
      resetOnSwitch: true,
      forms: {
        cramorant: { ...baseForm, change: { trigger: 'gulp_arm', to: 'cramorant_gulping', gulpMoves: [...fc.moveIDs] } },
        cramorant_gulping: { ...baseForm, change: { trigger: 'gulp_fire', to: 'cramorant', gulpDebuff: [0, -1] } },
        cramorant_gorging: { ...baseForm, change: { trigger: 'gulp_fire', to: 'cramorant', gulpDebuff: [-2, 0] } },
      },
    };
  }

  // Form changes that matter in battle: Disguise (Mimikyu), Aegislash stances, Morpeko toggle, Minior Shields Down.
  const triggerOf = (p: PvpokeSpecies): NonNullable<BattleForm['change']>['trigger'] | null => {
    const c = p.formChange;
    if (!c?.alternativeFormId || !x.byId.has(c.alternativeFormId)) return null;
    if (c.trigger === 'charged_move_damage' && c.effect === 'protect') return 'charged_move_damage';
    if (c.trigger === 'activate_charged') return 'activate_charged';
    if (c.trigger === 'charged_move' && c.type === 'toggle') return 'charged_move_toggle';
    if (c.trigger === 'activate_shield') return 'activate_shield';
    if (c.trigger === 'battle_start') return 'battle_start';
    if (c.trigger === 'hp') return 'hp_below';
    return null;
  };
  if (!triggerOf(x.species)) return f;
  const forms: Record<string, BattleForm> = {};
  let p: PvpokeSpecies | undefined = x.species;
  while (p && !forms[p.speciesId]) {
    const s = fighterStats({ atk: p.baseStats.atk, def: p.baseStats.def, sta: p.baseStats.hp }, x.iv, m, shadow);
    const t = triggerOf(p);
    const formFast = move(moveIn(x.fast, p.fastMoves), p) ?? fast;
    const formCharged = x.charged.flatMap((c) => move(moveIn(c, p!.chargedMoves), p) ?? []);
    forms[p.speciesId] = {
      types: typesOf(p),
      atk: s.atk,
      def: s.def,
      cmpAtk: s.cmpAtk,
      fast: formFast,
      charged: formCharged.length ? formCharged : charged,
      ...(t
        ? {
            change: {
              trigger: t,
              to: p.formChange!.alternativeFormId!,
              ...(t === 'charged_move_damage' ? { protect: true } : {}),
              ...(t === 'hp_below' ? { hpThreshold: p.formChange!.amount ?? 0.5 } : {}),
            },
          }
        : {}),
    };
    p = t ? x.byId.get(p.formChange!.alternativeFormId!) : undefined;
  }
  const resetOnSwitch = !!x.species.formChange?.resetOnSwitch;
  const defaultForm = x.species.formChange?.defaultFormId ?? (x.species.speciesId === 'aegislash_blade' ? 'aegislash_shield' : x.species.speciesId);
  return {
    ...f,
    forms,
    form: x.species.speciesId,
    ...(resetOnSwitch ? { resetOnSwitch: true, defaultForm } : {}),
  };
}
