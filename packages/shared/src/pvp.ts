/** PvP maths: CP, stat product, best level under a league cap, rank among all IV combinations, power-up costs. */
import type { PvpData } from './types.js';

export interface BaseStats { atk: number; def: number; sta: number }
export interface Ivs { atk: number; def: number; sta: number }
export interface LeagueResult {
  ivs: Ivs;
  level: number;
  cp: number;
  /** Attack × Defense × HP at that level. */
  product: number;
}
export interface RankInfo extends LeagueResult {
  rank: number;
  /** Number of IV combinations in the ranking (depends on the IV floor). */
  of: number;
  /** Stat product relative to rank 1, in percent. */
  percent: number;
  best: LeagueResult;
}

export const LITTLE_CAP = 500;
export const LEAGUES = { great: 1500, ultra: 2500 } as const;

/** CP multiplier of a level in half steps; half levels are the quadratic mean of their neighbours, as in game. */
export function cpmAt(cpm: number[], level: number): number {
  const whole = Math.floor(level);
  const a = cpm[whole - 1]!;
  if (level === whole) return a;
  const b = cpm[whole]!;
  return Math.sqrt((a * a + b * b) / 2);
}

export function cpOf(base: BaseStats, iv: Ivs, m: number): number {
  const cp = Math.floor(((base.atk + iv.atk) * Math.sqrt(base.def + iv.def) * Math.sqrt(base.sta + iv.sta) * m * m) / 10);
  return Math.max(10, cp);
}

export function statProduct(base: BaseStats, iv: Ivs, m: number): number {
  const hp = Math.max(10, Math.floor((base.sta + iv.sta) * m));
  return (base.atk + iv.atk) * m * ((base.def + iv.def) * m) * hp;
}

/** Every level from 1 to max in half steps. */
export function levelSteps(max: number): number[] {
  const out: number[] = [];
  for (let l = 1; l <= max; l += 0.5) out.push(l);
  return out;
}

/** Highest level up to maxLevel whose CP fits under the cap (the lowest level when even level 1 is over the cap). */
export function bestUnderCap(data: Pick<PvpData, 'cpm'>, base: BaseStats, iv: Ivs, cap: number, maxLevel: number): LeagueResult {
  const steps = levelSteps(maxLevel);
  let lo = 0;
  let hi = steps.length - 1;
  // CP grows with level: binary search the last level at or under the cap.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (cpOf(base, iv, cpmAt(data.cpm, steps[mid]!)) <= cap) lo = mid;
    else hi = mid - 1;
  }
  const level = steps[lo]!;
  const m = cpmAt(data.cpm, level);
  return { ivs: iv, level, cp: cpOf(base, iv, m), product: statProduct(base, iv, m) };
}

const rankCache = new Map<string, LeagueResult[]>();

/** All IV combinations at or above the floor, best stat product first. */
export function rankTable(data: Pick<PvpData, 'cpm'>, base: BaseStats, cap: number, maxLevel: number, floor = 0): LeagueResult[] {
  const id = `${base.atk}/${base.def}/${base.sta}|${cap}|${maxLevel}|${floor}`;
  const hit = rankCache.get(id);
  if (hit) return hit;
  const rows: LeagueResult[] = [];
  for (let a = floor; a <= 15; a++)
    for (let d = floor; d <= 15; d++)
      for (let s = floor; s <= 15; s++) rows.push(bestUnderCap(data, base, { atk: a, def: d, sta: s }, cap, maxLevel));
  rows.sort((x, y) => y.product - x.product || y.ivs.atk - x.ivs.atk);
  if (rankCache.size > 200) rankCache.clear();
  rankCache.set(id, rows);
  return rows;
}

export function rankOf(data: Pick<PvpData, 'cpm'>, base: BaseStats, iv: Ivs, cap: number, maxLevel: number, floor = 0): RankInfo {
  const table = rankTable(data, base, cap, maxLevel, floor);
  const me = bestUnderCap(data, base, iv, cap, maxLevel);
  // Rank = 1 + number of combinations strictly better (ties share a rank).
  let better = 0;
  for (const r of table) {
    if (r.product > me.product || (r.product === me.product && r.ivs.atk > me.ivs.atk)) better++;
    else break;
  }
  const best = table[0]!;
  return { ...me, rank: better + 1, of: table.length, percent: (me.product / best.product) * 100, best };
}

export interface PowerUpCost { stardust: number; candy: number; xlCandy: number }
export type PowerUpKind = 'normal' | 'shadow' | 'purified' | 'lucky' | 'luckyPurified';

/**
 * Exact Eternatus (#890) power-up override from Niantic's Game Master
 * (`POKEMON_UPGRADE_OVERRIDE_SETTINGS_V0890_POKEMON_ETERNATUS`):
 * 15 → 40 = 8,900 Candy, 40 → 50 = 8,900 XL Candy, same Stardust table as normal Pokémon.
 */
export const ETERNATUS_DEX = 890;
export const ETERNATUS_UPGRADE_COSTS = {
  stardust: [
    200, 200, 400, 400, 600, 600, 800, 800, 1000, 1000,
    1300, 1300, 1600, 1600, 1900, 1900, 2200, 2200, 2500, 2500,
    3000, 3000, 3500, 3500, 4000, 4000, 4500, 4500, 5000, 5000,
    6000, 6000, 7000, 7000, 8000, 8000, 9000, 9000, 10000, 10000,
    11000, 11000, 12000, 12000, 13000, 13000, 14000, 14000, 15000,
  ],
  candy: [
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    60, 60, 60, 60, 60, 60, 60, 60, 60, 60,
    90, 90, 90, 90, 90, 120, 120, 120, 120, 120,
    175, 175, 225, 225, 300, 300, 375, 375, 890,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  xlCandy: [100, 100, 200, 200, 400, 400, 635, 635, 890, 890],
  xlFrom: 40,
  maxLevel: 50,
} as const;

type PowerUpSource = Pick<PvpData, 'stardust' | 'candy' | 'xlCandy' | 'xlFrom' | 'maxLevel'> & Pick<Partial<PvpData>, 'overrides'>;

/** Returns the species-specific upgrade table when one exists (Eternatus #890), otherwise the standard table. */
export function upgradeTableFor(data: PowerUpSource, pokemonKey?: string | number | null): Pick<PvpData, 'stardust' | 'candy' | 'xlCandy' | 'xlFrom' | 'maxLevel'> {
  if (pokemonKey === undefined || pokemonKey === null || pokemonKey === '') return data;
  const raw = String(pokemonKey);
  const dex = raw.split('.')[0]!;
  const ov = data.overrides?.[raw] ?? data.overrides?.[dex];
  if (ov) return { stardust: ov.stardust, candy: ov.candy, xlCandy: ov.xlCandy, xlFrom: ov.xlFrom, maxLevel: ov.maxLevel ?? data.maxLevel };
  if (dex === String(ETERNATUS_DEX)) {
    return {
      stardust: [...ETERNATUS_UPGRADE_COSTS.stardust],
      candy: [...ETERNATUS_UPGRADE_COSTS.candy],
      xlCandy: [...ETERNATUS_UPGRADE_COSTS.xlCandy],
      xlFrom: ETERNATUS_UPGRADE_COSTS.xlFrom,
      maxLevel: data.maxLevel,
    };
  }
  return data;
}

/** Exact integer ceiling of n * num / den (avoids IEEE-754 rounding errors like 1.2 * 14000). */
function ceilRatio(n: number, num: number, den: number): number {
  return n <= 0 ? 0 : Math.floor((n * num + den - 1) / den);
}

/**
 * Cost of powering up from one level to another (half steps).
 * Levels above maxLevel come from best buddy and cost nothing.
 * Shadow (+20 %), Purified (−10 %) and Lucky (−50 % stardust) modifiers are rounded up per power-up step,
 * matching Pokémon GO's exact in-game rules (e.g. 40→50 XL: 296 normal, 360 shadow, 272 purified).
 * Pass `pokemonKey` (e.g. `'890'` or `890`) to apply species-specific tables such as Eternatus.
 */
export function powerUpCost(
  data: PowerUpSource,
  from: number,
  to: number,
  kind: PowerUpKind = 'normal',
  pokemonKey?: string | number | null,
): PowerUpCost {
  const table = upgradeTableFor(data, pokemonKey);
  const cost = { stardust: 0, candy: 0, xlCandy: 0 };
  const start = Math.round(from * 2);
  const end = Math.round(Math.min(to, table.maxLevel) * 2);
  for (let step = start; step < end; step++) {
    const level = Math.floor(step / 2);
    const i = level - 1;
    const baseDust = table.stardust[i] ?? 0;
    const baseCandy = level < table.xlFrom ? (table.candy[i] ?? 0) : 0;
    const baseXl = level >= table.xlFrom ? (table.xlCandy[level - table.xlFrom] ?? 0) : 0;
    if (kind === 'shadow') {
      cost.stardust += ceilRatio(baseDust, 12, 10);
      cost.candy += ceilRatio(baseCandy, 12, 10);
      cost.xlCandy += ceilRatio(baseXl, 12, 10);
    } else if (kind === 'purified') {
      cost.stardust += ceilRatio(baseDust, 9, 10);
      cost.candy += ceilRatio(baseCandy, 9, 10);
      cost.xlCandy += ceilRatio(baseXl, 9, 10);
    } else if (kind === 'lucky') {
      cost.stardust += ceilRatio(baseDust, 1, 2);
      cost.candy += baseCandy;
      cost.xlCandy += baseXl;
    } else if (kind === 'luckyPurified') {
      cost.stardust += ceilRatio(ceilRatio(baseDust, 9, 10), 1, 2);
      cost.candy += ceilRatio(baseCandy, 9, 10);
      cost.xlCandy += ceilRatio(baseXl, 9, 10);
    } else {
      cost.stardust += baseDust;
      cost.candy += baseCandy;
      cost.xlCandy += baseXl;
    }
  }
  return cost;
}

/** Levels at which these IVs give exactly this CP (several are possible at low levels). */
export function levelsForCp(data: Pick<PvpData, 'cpm'>, base: BaseStats, iv: Ivs, cp: number, maxLevel: number): number[] {
  return levelSteps(maxLevel).filter((l) => cpOf(base, iv, cpmAt(data.cpm, l)) === cp);
}
