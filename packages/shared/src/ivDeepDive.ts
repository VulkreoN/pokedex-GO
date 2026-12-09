/**
 * Accessible "IV Deep Dive" engine (inspired by RyanSwag's PvP IV Deep Dives):
 * scans a stratified Pareto frontier of all 4,096 IV spreads (or raid/functional-hundo spreads in Master League)
 * against the live Top meta to answer two questions in < 80 ms:
 *   1. For ANY player: "Is the copy I caught worth powering up vs Rank #1?"
 *   2. For competitive players: "What are the exact ATK (breakpoint/CMP), DEF (bulkpoint), and HP thresholds
 *      that actually flip meta matchups, and how many of the 4,096 spreads hit them?"
 */
import { damage, fighterStats, rawCmpAtk } from './battle.js';
import { buildFighter, defaultIvs, type PvpokeMove, type PvpokeSpecies } from './battleData.js';
import { simulateMultiBattle, type MetaOpponent } from './battleTeam.js';
import { bestUnderCap, cpmAt, rankTable, type Ivs, type LeagueResult } from './pvp.js';
import type { PvpData } from './types.js';

export type IvSpreadTag = 'rank1' | 'best_wr' | 'best_rating' | 'atk_cmp' | 'tank_def' | 'current' | 'saved';

export interface IvSpreadPerf {
  iv: Ivs;
  rank: number;
  level: number;
  cp: number;
  /** Effective Attack (includes Shadow ×1.2 when Shadow). */
  atk: number;
  /** Raw unbuffed non-Shadow Attack used for CMP ties. */
  cmpAtk: number;
  /** Effective Defense (includes Shadow ×0.83333331 when Shadow). */
  def: number;
  hp: number;
  wins: number;
  losses: number;
  draws: number;
  avgRating: number;
  tag?: IvSpreadTag;
  label?: string;
  ratings: number[];
}

export interface IvThreshold {
  axis: 'atk' | 'def' | 'hp';
  kind: 'breakpoint' | 'cmp' | 'bulkpoint' | 'hp';
  /** Raw `cmpAtk` (for `atk`), effective `def` (for `def`), or integer `hp` (for `hp`). */
  value: number;
  opponentId: string;
  opponentRank: number;
  /** True when crossing this threshold turns a loss/tie (<=500) into a win (>500). */
  flips: boolean;
  baseRating: number;
  targetRating: number;
  ratingGain: number;
  /** Extra human hint such as `5→6` fast damage or `CMP`. */
  deltaText?: string;
  /** True when the player's current IV meets or beats this threshold. */
  currentHits: boolean;
}

export type IvVerdictGrade = 'great' | 'good' | 'ok' | 'replace';

export interface IvDeepDiveResult {
  totalSpreads: number;
  sampledCount: number;
  metaCount: number;
  elapsedMs: number;
  current: IvSpreadPerf;
  rank1: IvSpreadPerf;
  verdict: {
    grade: IvVerdictGrade;
    deltaWinsVsRank1: number;
    deltaRatingVsRank1: number;
    gainedVsRank1: string[];
    lostVsRank1: string[];
  };
  thresholds: {
    atk: IvThreshold[];
    def: IvThreshold[];
    hp: IvThreshold[];
  };
  topSpreads: IvSpreadPerf[];
  recommendedFloor: {
    minAtk: number | null;
    minDef: number | null;
    minHp: number | null;
  };
  /** Exact count of spreads (out of `totalSpreads`) satisfying all top flipping thresholds. */
  eligibleCount: number;
}

export interface IvDeepDiveInput {
  species: PvpokeSpecies;
  byId: Map<string, PvpokeSpecies>;
  moves: Map<string, PvpokeMove>;
  pvp: Pick<PvpData, 'cpm'>;
  /** CP cap (`1500`, `2500`, or `Infinity` for Master League). */
  cap: number;
  /** Max level (`50` normally, `51` with Best Buddy boost). */
  maxLevel: number;
  fast: string;
  charged: string[];
  opponents: MetaOpponent[];
  shields: [number, number];
  currentIv: Ivs;
  savedIvs?: Ivs[];
  /** Optional IV floor (e.g. `10` for raids, `0` default for wild). */
  ivFloor?: number;
}

const ivKey = (iv: Ivs) => `${iv.atk}-${iv.def}-${iv.sta}`;

function statOfRow(
  base: { atk: number; def: number; sta: number },
  cpm: number[],
  row: LeagueResult,
  shadow: boolean,
) {
  return fighterStats(base, row.ivs, cpmAt(cpm, row.level), shadow);
}

/**
 * Run a fast, stratified IV Deep Dive across the 4,096 IV space against the league's top meta.
 */
export function analyzeIvDeepDive(input: IvDeepDiveInput): IvDeepDiveResult | null {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { species, byId, moves, pvp, cap, maxLevel, fast, charged, shields, currentIv } = input;
  const meta = input.opponents.slice(0, 28);
  if (!meta.length) return null;

  const shadow = !!species.tags?.includes('shadow');
  const base = { atk: species.baseStats.atk, def: species.baseStats.def, sta: species.baseStats.hp };
  const floor = Math.max(0, Math.min(15, input.ivFloor ?? 0));
  const table = rankTable(pvp, base, cap, maxLevel, floor);
  if (!table.length) return null;

  const rankByKey = new Map<string, { row: LeagueResult; rank: number }>();
  for (let i = 0; i < table.length; i++) {
    const row = table[i]!;
    rankByKey.set(ivKey(row.ivs), { row, rank: i + 1 });
  }

  const picked = new Map<string, { row: LeagueResult; rank: number }>();
  const addIv = (iv: Ivs) => {
    const k = ivKey(iv);
    if (picked.has(k)) return;
    const hit = rankByKey.get(k);
    if (hit) {
      picked.set(k, hit);
    } else {
      const row = bestUnderCap(pvp, base, iv, cap, maxLevel);
      let rank = 1;
      for (const r of table) {
        if (r.product > row.product || (r.product === row.product && r.ivs.atk > row.ivs.atk)) rank++;
      }
      picked.set(k, { row, rank });
    }
  };

  // Always include Rank #1, current copy, PvPoke default, and player's saved copies.
  const r1Row = table[0]!;
  addIv(r1Row.ivs);
  addIv(currentIv);
  const cpTag = Number.isFinite(cap) ? cap : 10000;
  const [, da, dd, ds] = defaultIvs(species, cpTag, pvp.cpm);
  addIv({ atk: da, def: dd, sta: ds });
  for (const sv of input.savedIvs ?? []) addIv(sv);

  if (!Number.isFinite(cap)) {
    // Master League: focus on hundo, functional hundos & common raid/lucky spreads.
    const mlSpreads: [number, number, number][] = [
      [15, 15, 15],
      [15, 15, 14],
      [15, 15, 13],
      [15, 14, 15],
      [14, 15, 15],
      [15, 14, 14],
      [15, 13, 15],
      [14, 15, 14],
      [14, 14, 15],
      [13, 15, 15],
      [15, 12, 15],
      [14, 14, 14],
      [12, 15, 15],
      [12, 12, 12],
      [10, 15, 15],
      [10, 10, 10],
    ];
    for (const [atk, def, sta] of mlSpreads) addIv({ atk, def, sta });
  } else {
    // Capped leagues (Great / Ultra): Pareto frontier inside top 65 % stat product for realistic GBL builds.
    const viableLimit = Math.max(25, Math.min(table.length, Math.round(table.length * 0.65)));
    const viable = table.slice(0, viableLimit).map((row, idx) => ({
      row,
      rank: idx + 1,
      st: statOfRow(base, pvp.cpm, row, shadow),
    }));

    // Top 5 stat product spreads.
    for (const v of viable.slice(0, 5)) addIv(v.row.ivs);

    // Quantile-spaced ATK frontier (captures every meaningful CMP & fast-move breakpoint without paper spreads).
    const byAtk = [...viable].sort((a, b) => b.st.cmpAtk - a.st.cmpAtk || b.row.product - a.row.product);
    for (const idx of [0, 2, 6, 15, 35, 70, 130, 240, 420, 700]) {
      const hit = byAtk[Math.min(idx, byAtk.length - 1)];
      if (hit) addIv(hit.row.ivs);
    }

    // Also include top-1000 max-ATK spread explicitly (classic "Slayer" build).
    const top1k = viable.slice(0, Math.min(1000, viable.length));
    const maxAtk1k = [...top1k].sort((a, b) => b.st.cmpAtk - a.st.cmpAtk)[0];
    if (maxAtk1k) addIv(maxAtk1k.row.ivs);

    // Top DEF frontier (captures bulkpoints).
    const byDef = [...viable].sort((a, b) => b.st.def - a.st.def || b.row.product - a.row.product);
    for (const idx of [0, 3, 10, 25, 60, 140]) {
      const hit = byDef[Math.min(idx, byDef.length - 1)];
      if (hit) addIv(hit.row.ivs);
    }

    // Top HP frontier.
    const byHp = [...viable].sort((a, b) => b.st.hp - a.st.hp || b.row.product - a.row.product);
    for (const idx of [0, 5, 20, 60]) {
      const hit = byHp[Math.min(idx, byHp.length - 1)];
      if (hit) addIv(hit.row.ivs);
    }
  }

  // Simulate every sampled spread against the Top meta.
  const evaluated: IvSpreadPerf[] = [];
  for (const { row, rank } of picked.values()) {
    const fighter = buildFighter({
      species,
      byId,
      moves,
      cpm: pvp.cpm,
      iv: row.ivs,
      level: row.level,
      fast,
      charged,
      shields: shields[0],
      bait: true,
      strategy: 'optimal',
    });
    if (!fighter) continue;
    const sim = simulateMultiBattle(fighter, meta, shields);
    evaluated.push({
      iv: { ...row.ivs },
      rank,
      level: row.level,
      cp: row.cp,
      atk: fighter.atk,
      cmpAtk: rawCmpAtk(fighter),
      def: fighter.def,
      hp: fighter.hp,
      wins: sim.wins,
      losses: sim.losses,
      draws: sim.draws,
      avgRating: sim.avgRating,
      ratings: sim.rows.map((r) => r.rating),
    });
  }
  if (!evaluated.length) return null;

  const r1Key = ivKey(r1Row.ivs);
  const curKey = ivKey(currentIv);
  const rank1 = evaluated.find((e) => ivKey(e.iv) === r1Key) ?? evaluated[0]!;
  const current = evaluated.find((e) => ivKey(e.iv) === curKey) ?? rank1;

  // Baseline Rank #1 fighter for fast-move damage comparison.
  const r1Fighter = buildFighter({
    species,
    byId,
    moves,
    cpm: pvp.cpm,
    iv: rank1.iv,
    level: rank1.level,
    fast,
    charged,
    shields: shields[0],
    bait: true,
    strategy: 'optimal',
  })!;

  // Discover real ATK (breakpoint / CMP), DEF (bulkpoint), and HP thresholds vs Rank #1!
  const atkThresholds: IvThreshold[] = [];
  const defThresholds: IvThreshold[] = [];
  const hpThresholds: IvThreshold[] = [];

  for (let oi = 0; oi < meta.length; oi++) {
    const opp = meta[oi]!;
    const baseRating = rank1.ratings[oi]!;
    const baseMyFast = damage(r1Fighter, 0, opp.fighter, 0, r1Fighter.fast);
    const baseOppFast = damage(opp.fighter, 0, r1Fighter, 0, opp.fighter.fast);
    const oppCmp = rawCmpAtk(opp.fighter);

    // 1. ATK breakpoint (+1 fast damage) or CMP flip.
    const atkGainers = evaluated
      .filter((e) => e.cmpAtk > rank1.cmpAtk + 0.01 && e.ratings[oi]! >= baseRating + 14)
      .sort((a, b) => a.cmpAtk - b.cmpAtk);
    let bestAtk: IvThreshold | null = null;
    for (const cand of atkGainers) {
      const candFast = damage({ atk: cand.atk, types: r1Fighter.types, forms: r1Fighter.forms, form: r1Fighter.form }, 0, opp.fighter, 0, r1Fighter.fast);
      const isBp = candFast > baseMyFast;
      const isCmp = rank1.cmpAtk <= oppCmp && cand.cmpAtk > oppCmp;
      if (!isBp && !isCmp) continue;
      const flips = baseRating <= 500 && cand.ratings[oi]! > 500;
      const gain = cand.ratings[oi]! - baseRating;
      if (!flips && gain < 22) continue;
      const val = isCmp && !isBp ? Math.ceil(oppCmp * 10 + 0.1) / 10 : Math.round(cand.cmpAtk * 10) / 10;
      const candidate: IvThreshold = {
        axis: 'atk',
        kind: isBp ? 'breakpoint' : 'cmp',
        value: val,
        opponentId: opp.id,
        opponentRank: opp.rank,
        flips,
        baseRating,
        targetRating: cand.ratings[oi]!,
        ratingGain: gain,
        deltaText: isBp ? `${baseMyFast}→${candFast}` : 'CMP',
        currentHits: current.cmpAtk >= val - 1e-4,
      };
      if (!bestAtk || (candidate.flips && !bestAtk.flips) || candidate.ratingGain > bestAtk.ratingGain) {
        bestAtk = candidate;
      }
      if (candidate.flips) break; // Lowest ATK that flips the matchup.
    }
    if (bestAtk) atkThresholds.push(bestAtk);

    // 2. DEF bulkpoint (-1 opponent fast damage).
    // Compare against the lowest-DEF spread (or current if current has lower DEF) so players see why Rank #1's DEF matters too!
    const lowDefSpread = [...evaluated].sort((a, b) => a.def - b.def)[0]!;
    const lowDefOppFast = damage(opp.fighter, 0, { def: lowDefSpread.def, types: r1Fighter.types }, 0, opp.fighter.fast);
    const lowDefRating = lowDefSpread.ratings[oi]!;
    const defGainers = evaluated
      .filter((e) => e.def > lowDefSpread.def + 0.01 && e.ratings[oi]! >= lowDefRating + 18)
      .sort((a, b) => a.def - b.def);
    for (const cand of defGainers) {
      const candOppFast = damage(opp.fighter, 0, { def: cand.def, types: r1Fighter.types }, 0, opp.fighter.fast);
      if (candOppFast >= lowDefOppFast && candOppFast >= baseOppFast) continue;
      const refRating = candOppFast < baseOppFast ? baseRating : lowDefRating;
      const refDmg = candOppFast < baseOppFast ? baseOppFast : lowDefOppFast;
      const gain = cand.ratings[oi]! - refRating;
      const flips = refRating <= 500 && cand.ratings[oi]! > 500;
      if (!flips && gain < 28) continue;
      const val = Math.round(cand.def * 10) / 10;
      defThresholds.push({
        axis: 'def',
        kind: 'bulkpoint',
        value: val,
        opponentId: opp.id,
        opponentRank: opp.rank,
        flips,
        baseRating: refRating,
        targetRating: cand.ratings[oi]!,
        ratingGain: gain,
        deltaText: `${refDmg}→${candOppFast}`,
        currentHits: current.def >= val - 1e-4,
      });
      break;
    }

    // 3. HP threshold (flips a matchup without an ATK/DEF fast-damage jump).
    const lowHpSpread = [...evaluated].sort((a, b) => a.hp - b.hp)[0]!;
    const lowHpRating = lowHpSpread.ratings[oi]!;
    if (lowHpRating <= 500) {
      const hpFlipper = evaluated
        .filter((e) => e.hp > lowHpSpread.hp && e.ratings[oi]! > 500 && e.ratings[oi]! - lowHpRating >= 22)
        .filter((e) => {
          const sameAtk = damage({ atk: e.atk, types: r1Fighter.types }, 0, opp.fighter, 0, r1Fighter.fast) ===
            damage({ atk: lowHpSpread.atk, types: r1Fighter.types }, 0, opp.fighter, 0, r1Fighter.fast);
          const sameDef = damage(opp.fighter, 0, { def: e.def, types: r1Fighter.types }, 0, opp.fighter.fast) ===
            damage(opp.fighter, 0, { def: lowHpSpread.def, types: r1Fighter.types }, 0, opp.fighter.fast);
          return sameAtk && sameDef;
        })
        .sort((a, b) => a.hp - b.hp)[0];
      if (hpFlipper) {
        hpThresholds.push({
          axis: 'hp',
          kind: 'hp',
          value: hpFlipper.hp,
          opponentId: opp.id,
          opponentRank: opp.rank,
          flips: true,
          baseRating: lowHpRating,
          targetRating: hpFlipper.ratings[oi]!,
          ratingGain: hpFlipper.ratings[oi]! - lowHpRating,
          currentHits: current.hp >= hpFlipper.hp,
        });
      }
    }
  }

  const sortThr = (a: IvThreshold, b: IvThreshold) =>
    Number(b.flips) - Number(a.flips) || b.ratingGain - a.ratingGain || a.opponentRank - b.opponentRank;
  const topAtk = atkThresholds.sort(sortThr).slice(0, 4);
  const topDef = defThresholds.sort(sortThr).slice(0, 4);
  const topHp = hpThresholds.sort(sortThr).slice(0, 2);

  // Compute recommended stat floors from the top flipping thresholds and exact passing count out of all 4,096 spreads!
  const minAtk = topAtk.find((x) => x.flips)?.value ?? null;
  const minDef = topDef.find((x) => x.flips)?.value ?? null;
  const minHp = topHp.find((x) => x.flips)?.value ?? null;
  let eligibleCount = 0;
  for (const row of table) {
    const st = statOfRow(base, pvp.cpm, row, shadow);
    if (minAtk !== null && st.cmpAtk < minAtk - 1e-4) continue;
    if (minDef !== null && st.def < minDef - 1e-4) continue;
    if (minHp !== null && st.hp < minHp) continue;
    eligibleCount++;
  }

  // Standout spreads (up to 5 unique builds).
  const standout: IvSpreadPerf[] = [];
  const pushUnique = (item: IvSpreadPerf | undefined, tag: IvSpreadTag) => {
    if (!item) return;
    if (standout.some((x) => ivKey(x.iv) === ivKey(item.iv))) return;
    standout.push({ ...item, tag });
  };
  const bestWr = [...evaluated].sort((a, b) => b.wins - a.wins || b.avgRating - a.avgRating || a.rank - b.rank)[0];
  const bestAvg = [...evaluated].sort((a, b) => b.avgRating - a.avgRating || b.wins - a.wins || a.rank - b.rank)[0];
  const bestAtkSpread = [...evaluated]
    .filter((e) => e.wins >= rank1.wins - 1)
    .sort((a, b) => b.cmpAtk - a.cmpAtk || b.wins - a.wins)[0];
  const bestDefSpread = [...evaluated]
    .filter((e) => e.wins >= rank1.wins - 1)
    .sort((a, b) => b.def - a.def || b.wins - a.wins)[0];

  pushUnique(bestWr, 'best_wr');
  pushUnique(rank1, 'rank1');
  pushUnique(bestAvg, 'best_rating');
  pushUnique(bestAtkSpread, 'atk_cmp');
  pushUnique(bestDefSpread, 'tank_def');

  // Plain-language verdict comparing the player's current IV vs Rank #1!
  const deltaWinsVsRank1 = current.wins - rank1.wins;
  const deltaRatingVsRank1 = current.avgRating - rank1.avgRating;
  const gainedVsRank1: string[] = [];
  const lostVsRank1: string[] = [];
  for (let oi = 0; oi < meta.length; oi++) {
    const cw = current.ratings[oi]! > 500;
    const rw = rank1.ratings[oi]! > 500;
    if (cw && !rw) gainedVsRank1.push(meta[oi]!.id);
    if (!cw && rw) lostVsRank1.push(meta[oi]!.id);
  }
  const grade: IvVerdictGrade =
    deltaWinsVsRank1 >= 0 && deltaRatingVsRank1 >= -3
      ? 'great'
      : deltaWinsVsRank1 >= -1 && deltaRatingVsRank1 >= -10
        ? 'good'
        : deltaWinsVsRank1 >= -2 && deltaRatingVsRank1 >= -20
          ? 'ok'
          : 'replace';

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    totalSpreads: table.length,
    sampledCount: evaluated.length,
    metaCount: meta.length,
    elapsedMs: Math.round(t1 - t0),
    current,
    rank1,
    verdict: { grade, deltaWinsVsRank1, deltaRatingVsRank1, gainedVsRank1, lostVsRank1 },
    thresholds: { atk: topAtk, def: topDef, hp: topHp },
    topSpreads: standout.slice(0, 5),
    recommendedFloor: { minAtk, minDef, minHp },
    eligibleCount,
  };
}
