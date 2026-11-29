/**
 * Best attackers against a raid boss or a Team GO Rocket Pokémon, the way counter sites rank them: each attacker
 * with its best moveset, by damage per second weighted by how long it holds (DPS × (Def × HP)^¼). Hundos at the
 * level given, no weather, no friendship bonus: a ranking, not a simulation.
 */
import { cpOf, cpmAt } from './pvp.js';
import { effectiveness, TYPES } from './typeChart.js';
import type { PokemonType, ToolMove, ToolPokemon, ToolsData } from './types.js';

export interface CounterTarget {
  types: PokemonType[];
  /** Base Defense of the target. */
  def: number;
}

export interface Counter {
  pokemon: ToolPokemon;
  quick: string;
  charged: string;
  /** Damage per second against the target. */
  dps: number;
  score: number;
  /** The moveset needs an Elite TM or an event. */
  elite: boolean;
  /** As a Shadow Pokémon: 20 % more attack, 1/6 less defense. */
  shadow: boolean;
}

const RAID_BOSS_CPM = 0.79;

/** Shadow Pokémon hit 20 % harder and take 20 % more (Defense × 0.8333), as the game master says. */
const SHADOW_ATK = 1.2;
const SHADOW_DEF = 0.8333333;
/** Frustration (Shadow) and Return (purified) are removed with a Charged TM: never part of a ranked moveset. */
const SHADOW_ONLY = new Set(['FRUSTRATION', 'RETURN']);

function damage(move: ToolMove, attack: number, defense: number, attacker: ToolPokemon, target: CounterTarget): number {
  const stab = attacker.types.includes(move.type) ? 1.2 : 1;
  return Math.floor(0.5 * move.power * (attack / defense) * stab * effectiveness(move.type, target.types)) + 1;
}

/** Damage per second of one moveset: fast moves until the charged one is ready, then the charged one, in a loop. */
export function movesetDps(tools: Pick<ToolsData, 'moves'>, attacker: ToolPokemon, quick: string, charged: string, target: CounterTarget, cpm: number, shadow = false): number {
  const fast = tools.moves[quick];
  const big = tools.moves[charged];
  if (!fast || !big || fast.energy <= 0) return 0;
  const attack = (attacker.atk + 15) * cpm * (shadow ? SHADOW_ATK : 1);
  const defense = (target.def + 15) * RAID_BOSS_CPM;
  const fastHits = Math.ceil(big.energy / fast.energy);
  const dealt = fastHits * damage(fast, attack, defense, attacker, target) + damage(big, attack, defense, attacker, target);
  return dealt / ((fastHits * fast.duration + big.duration) / 1000);
}

export function rankCounters(tools: ToolsData, target: CounterTarget, opts: { cpm: number; megas?: boolean; shadows?: boolean; noElite?: boolean; limit?: number }): Counter[] {
  const out: Counter[] = [];
  for (const p of tools.pokemon) {
    if (!p.released || (p.mega && !opts.megas)) continue;
    for (const shadow of opts.shadows && p.shadow ? [false, true] : [false]) {
      let best: Counter | null = null;
      for (const quick of p.quick) {
        if (opts.noElite && p.elite?.includes(quick)) continue;
        for (const charged of p.charged) {
          if (SHADOW_ONLY.has(charged)) continue;
          if (opts.noElite && p.elite?.includes(charged)) continue;
          const dps = movesetDps(tools, p, quick, charged, target, opts.cpm, shadow);
          const score = dps * Math.pow((p.def + 15) * (shadow ? SHADOW_DEF : 1) * (p.sta + 15), 0.25);
          if (!best || score > best.score) best = { pokemon: p, quick, charged, dps, score, elite: !!p.elite?.includes(quick) || !!p.elite?.includes(charged), shadow };
        }
      }
      if (best && best.dps > 0) out.push(best);
    }
  }
  // Forms that fight the same (same stats, types and moves) are kept once.
  const seen = new Set<string>();
  return out
    .sort((a, b) => b.score - a.score)
    .filter((c) => {
      const id = `${c.shadow}|${c.pokemon.atk}|${c.pokemon.def}|${c.pokemon.sta}|${c.pokemon.types.join()}|${c.quick}|${c.charged}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, opts.limit ?? 12);
}

/** The types that hit these types harder than neutral, strongest first (×2.56 for a double weakness). */
export function weaknesses(types: PokemonType[]): { type: PokemonType; times: number }[] {
  return TYPES.map((type) => ({ type, times: effectiveness(type, types) }))
    .filter((w) => w.times > 1)
    .sort((a, b) => b.times - a.times);
}

export type RaidDifficultyTier = '1' | '3' | '4' | 'mega' | '5' | 'shadow5' | '6' | 'primal' | 'super_mega';

/** Official Pokémon GO Raid Boss HP, battle timer (seconds) and shadow enraged/gem factor by tier. */
export const RAID_TIER_STATS: Record<RaidDifficultyTier, { hp: number; seconds: number; factor?: number; minFloor?: number }> = {
  '1': { hp: 600, seconds: 180 },
  '3': { hp: 3600, seconds: 180 },
  '4': { hp: 9000, seconds: 300 },
  mega: { hp: 9000, seconds: 300 },
  '5': { hp: 15000, seconds: 300 },
  shadow5: { hp: 15000, seconds: 300, factor: 1.15, minFloor: 2 },
  '6': { hp: 22500, seconds: 300 },
  primal: { hp: 22500, seconds: 300 },
  super_mega: { hp: 22500, seconds: 300 },
};

/** Infers the Pokémon GO raid difficulty tier from an event name, raid heading, or boss name. */
export function inferRaidTier(label: string): RaidDifficultyTier {
  const s = label.toLowerCase();
  if (/super\s*mega/.test(s)) return 'super_mega';
  if (/primal|primo|6[- ]?star|six[- ]?star|6★/.test(s)) return '6';
  if (/shadow|obscur/.test(s)) {
    if (/3[- ]?star|three[- ]?star|3★/.test(s)) return '3';
    if (/1[- ]?star|one[- ]?star|1★/.test(s)) return '1';
    return 'shadow5';
  }
  if (/mega|méga|4[- ]?star|four[- ]?star|4★/.test(s)) return 'mega';
  if (/3[- ]?star|three[- ]?star|3★/.test(s)) return '3';
  if (/1[- ]?star|one[- ]?star|1★/.test(s)) return '1';
  return '5';
}

export interface RaidBossSummary {
  tier: RaidDifficultyTier;
  /** Lv 20 minimum catch CP (IV floor 10/10/10, or 6/6/6 for Shadow Raids). */
  cpMin20: number;
  /** Lv 20 100 % IV catch CP (using base species stats for Mega / Primal raids). */
  cp20: number;
  /** Lv 25 weather-boosted minimum catch CP. */
  cpMin25: number;
  /** Lv 25 weather-boosted 100 % IV catch CP. */
  cp25: number;
  /** Minimum players with strong Lv 40 counters. */
  minPlayers: number;
  /** Comfortable recommended players for typical lobbies. */
  recommendedPlayers: number;
}

const HUNDO_IV = { atk: 15, def: 15, sta: 15 } as const;
const RAID_FLOOR_IV = { atk: 10, def: 10, sta: 10 } as const;
const SHADOW_RAID_FLOOR_IV = { atk: 6, def: 6, sta: 6 } as const;
const DEFAULT_CPM_20 = 0.5974;
const DEFAULT_CPM_25 = 0.667934;
const DEFAULT_CPM_40 = 0.7903;

/**
 * Computes a Raid Boss's catch CPs (min & 100 % IV at Lv 20 & Lv 25 weather-boosted, automatically resolving Mega/Primal bosses
 * back to their catchable base form) and estimates the minimum & recommended player count from our Lv 40 counter DPS engine.
 */
export function raidBossSummary(
  tools: ToolsData,
  boss: ToolPokemon,
  tier: RaidDifficultyTier,
  cpm?: number[],
): RaidBossSummary {
  // Mega / Primal bosses are caught in their non-Mega base form after the raid.
  const catchable = boss.mega
    ? (tools.pokemon.find((p) => p.key === String(boss.dex)) ??
      tools.pokemon.find((p) => p.dex === boss.dex && !p.mega && !p.key.includes('.')) ??
      tools.pokemon.find((p) => p.dex === boss.dex && !p.mega) ??
      boss)
    : boss;

  const m20 = cpm && cpm.length >= 20 ? cpmAt(cpm, 20) : DEFAULT_CPM_20;
  const m25 = cpm && cpm.length >= 25 ? cpmAt(cpm, 25) : DEFAULT_CPM_25;
  const m40 = cpm && cpm.length >= 40 ? cpmAt(cpm, 40) : DEFAULT_CPM_40;
  const floorIv = tier === 'shadow5' ? SHADOW_RAID_FLOOR_IV : RAID_FLOOR_IV;

  const cpMin20 = cpOf(catchable, floorIv, m20);
  const cp20 = cpOf(catchable, HUNDO_IV, m20);
  const cpMin25 = cpOf(catchable, floorIv, m25);
  const cp25 = cpOf(catchable, HUNDO_IV, m25);

  const spec = RAID_TIER_STATS[tier];
  const requiredDps = (spec.hp * (spec.factor ?? 1)) / spec.seconds;

  // Rank realistic Lv 40 non-Mega, non-Shadow counters to avoid assuming full teams of Shadows/Megas.
  const ranked = rankCounters(tools, { types: boss.types, def: boss.def }, { cpm: m40, megas: false, shadows: false, limit: 10 });
  const top3 = ranked.slice(0, 3);
  const top8 = ranked.slice(0, 8);
  const avgTop3 = top3.length ? top3.reduce((s, c) => s + c.dps, 0) / top3.length : 18;
  const avgTop8 = top8.length ? top8.reduce((s, c) => s + c.dps, 0) / top8.length : avgTop3;

  // Real-world raid efficiency factors (fainting, relobbying, boss charged moves & non-perfect teams).
  const rawMin = Math.ceil(requiredDps / Math.max(1, avgTop3 * 0.8));
  const minPlayers = Math.max(spec.minFloor ?? 1, Math.min(20, rawMin));
  const rawRec = Math.ceil(requiredDps / Math.max(1, avgTop8 * 0.62));
  const recommendedPlayers = Math.max(minPlayers, Math.min(20, rawRec));

  return { tier, cpMin20, cp20, cpMin25, cp25, minPlayers, recommendedPlayers };
}
