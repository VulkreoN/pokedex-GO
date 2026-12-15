import { describe, expect, it } from 'vitest';
import {
  CHARGED_ANIM_TICKS,
  MAX_BATTLE_TURNS,
  analyzeBreakpoints,
  baitScenarios,
  cmpFirst,
  cmpTieCoin,
  damage,
  exportPvpokeCsv,
  fighterStats,
  findBestMoveset,
  initSide,
  monteCarlo,
  moveCounts,
  parsePvpokeCsv,
  rawCmpAtk,
  shieldMatrix,
  simulate,
  type BattleMove,
  type Fighter,
} from './battle.js';
import { solveMcts3v3 } from './battleMcts.js';
import { encode3v3Features, predict3v3Value, swap3v3Features } from './battleNn.js';
import { botDuel, casualDecider, instantiatePvpBot, scriptedDecider, tieredWasmDecider, wasmBattleState, wasmDecider } from './battleRust.js';
import { SHOW6_LINES, adaptShow6Mix, drawShow6Line, show6LineIndex, show6Row, show6SideB, show6WinChance, solveShow6Plan } from './battleShow6.js';
import { PVP_META_3V3 } from './data/pvpMeta3v3.js';
import { PVP_NN_WEIGHTS } from './data/pvpNnWeights.js';
import { PVP_VALUE_V2_WEIGHTS } from './data/pvpValueV2Weights.js';
import { PVP_POLICY_WEIGHTS } from './data/pvpPolicyWeights.js';
import { analyzeIvDeepDive } from './ivDeepDive.js';
import { solveNash1v1, solveZeroSum2x2 } from './battleSolver.js';
import {
  analyzeTeamMeta,
  computeRosterMatrix,
  computeUnbiasedRankings,
  createLiveBattle,
  recommendPick3,
  simulateMultiBattle,
  simulateTeam,
  speciesClauseDuplicates,
  type TeamDecider,
  suggestTeammates,
  type MetaOpponent,
} from './battleTeam.js';
import { MEGA_BONUS, buildFighter, defaultIvs, megaLevelOf, toBattleMove, type PvpokeMove, type PvpokeSpecies } from './battleData.js';
import { cpOf, cpmAt } from './pvp.js';

// Level 41.5-ish CP multiplier for a Great League Azumarill, level 49 for Medicham (their usual rank 1 levels).
const azuStats = fighterStats({ atk: 112, def: 152, sta: 225 }, { atk: 4, def: 15, sta: 13 }, 0.80275);
const medStats = fighterStats({ atk: 121, def: 152, sta: 155 }, { atk: 7, def: 15, sta: 14 }, 0.8428);
const skarmStats = fighterStats({ atk: 148, def: 226, sta: 163 }, { atk: 0, def: 15, sta: 14 }, 0.715);
const lantStats = fighterStats({ atk: 146, def: 137, sta: 268 }, { atk: 0, def: 13, sta: 14 }, 0.695);

const mv = (
  id: string,
  type: BattleMove['type'],
  power: number,
  energy: number,
  energyGain = 0,
  turns = 1,
  extra: Partial<BattleMove> = {},
): BattleMove => ({ id, type, power, energy, energyGain, turns, ...extra });

const BUBBLE = mv('BUBBLE', 'water', 8, 0, 11, 3);
const ICE_BEAM = mv('ICE_BEAM', 'ice', 90, 55);
const PLAY_ROUGH = mv('PLAY_ROUGH', 'fairy', 90, 60);
const HYDRO_PUMP = mv('HYDRO_PUMP', 'water', 130, 75);
const COUNTER = mv('COUNTER', 'fighting', 8, 0, 6, 2);
const ICE_PUNCH = mv('ICE_PUNCH', 'ice', 55, 40);
const PSYCHIC = mv('PSYCHIC', 'psychic', 90, 55);
const PUP = mv('POWER_UP_PUNCH', 'fighting', 20, 35, 0, 1, { buffs: [1, 0], buffTarget: 'self', buffApplyChance: 1 });
const SCALD = mv('SCALD', 'water', 85, 50, 0, 1, { buffs: [-1, 0], buffTarget: 'opponent', buffApplyChance: 0.3 });
const WILD_CHARGE = mv('WILD_CHARGE', 'electric', 100, 45, 0, 1, { buffs: [0, -2], buffTarget: 'self', buffApplyChance: 1 });
const STEEL_WING = mv('STEEL_WING', 'steel', 7, 0, 6, 2);
const SKY_ATTACK = mv('SKY_ATTACK', 'flying', 85, 55);
const SPARK = mv('SPARK', 'electric', 5, 0, 7, 2);
const SURF = mv('SURF', 'water', 65, 40);
const THUNDERBOLT = mv('THUNDERBOLT', 'electric', 90, 55);
const INCINERATE = mv('INCINERATE', 'fire', 20, 0, 20, 5);

const azumarill = (shields = 1, bait = true, extra: Partial<Fighter> = {}): Fighter => ({
  name: 'Azumarill',
  types: ['water', 'fairy'],
  ...azuStats,
  fast: BUBBLE,
  charged: [ICE_BEAM, PLAY_ROUGH],
  shields,
  bait,
  ...extra,
});
const medicham = (shields = 1, bait = true, extra: Partial<Fighter> = {}): Fighter => ({
  name: 'Medicham',
  types: ['fighting', 'psychic'],
  ...medStats,
  fast: COUNTER,
  charged: [ICE_PUNCH, PSYCHIC],
  shields,
  bait,
  ...extra,
});
const skarmory = (shields = 1): Fighter => ({
  name: 'Skarmory',
  types: ['steel', 'flying'],
  ...skarmStats,
  fast: STEEL_WING,
  charged: [SKY_ATTACK],
  shields,
  bait: true,
  strategy: 'optimal',
});
const lanturn = (shields = 1): Fighter => ({
  name: 'Lanturn',
  types: ['water', 'electric'],
  ...lantStats,
  fast: SPARK,
  charged: [SURF, THUNDERBOLT],
  shields,
  bait: true,
  strategy: 'optimal',
});

describe('damage & move helpers', () => {
  it('follows the game formula: STAB, type effectiveness, the 1.3 PvP bonus, +1', () => {
    const d = damage({ atk: 100, types: ['fighting'] }, 0, { def: 100, types: ['normal'] }, 0, COUNTER);
    expect(d).toBe(Math.floor(0.5 * 8 * 1 * 1.2 * 1.6 * 1.3) + 1);
    expect(damage({ atk: medStats.atk, types: ['fighting', 'psychic'] }, 0, { def: azuStats.def, types: ['water', 'fairy'] }, 0, COUNTER)).toBeLessThanOrEqual(4);
    expect(damage({ atk: 100, types: ['normal'] }, 1, { def: 100, types: ['normal'] }, 0, mv('X', 'fire', 100, 50))).toBe(Math.floor(0.5 * 100 * 1.25 * 1.3) + 1);
  });

  it('computes exact consecutive move counts with leftover energy', () => {
    // Mud Shot (9 E) -> Hydro Cannon (40 E) = 5-4-5
    expect(moveCounts(9, 40, 3)).toEqual([5, 4, 5]);
    // Bubble (11 E) -> Ice Beam (55 E) = 5-5-5
    expect(moveCounts(11, 55, 3)).toEqual([5, 5, 5]);
  });

  it('keeps CMP based on raw unbuffed non-Shadow attack', () => {
    const normalHi = fighterStats({ atk: 150, def: 150, sta: 150 }, { atk: 10, def: 10, sta: 10 }, 0.7, false);
    const shadowLo = fighterStats({ atk: 140, def: 150, sta: 150 }, { atk: 10, def: 10, sta: 10 }, 0.7, true);
    // Shadow has higher damage atk (140+10)*0.7*1.2 = 126 > (150+10)*0.7 = 112, but LOWER raw CMP atk (105 < 112)!
    expect(shadowLo.atk).toBeGreaterThan(normalHi.atk);
    expect(shadowLo.cmpAtk).toBeLessThan(normalHi.cmpAtk);

    const fShadow: Fighter = {
      name: 'ShadowLo',
      types: ['normal'],
      ...shadowLo,
      shadow: true,
      fast: COUNTER,
      charged: [SURF],
      shields: 0,
      bait: false,
      startEnergy: 40,
      startBuffs: [4, 0], // even at +4 attack stage, ShadowLo still loses CMP!
    };
    const fNormal: Fighter = {
      name: 'NormalHi',
      types: ['normal'],
      ...normalHi,
      shadow: false,
      fast: COUNTER,
      charged: [SURF],
      shields: 0,
      bait: false,
      startEnergy: 40,
    };
    expect(rawCmpAtk(fNormal)).toBeGreaterThan(rawCmpAtk(fShadow));
    const r = simulate(fShadow, fNormal);
    expect(r.cmpWinner).toBe(1);
    const firstThrow = r.events.find((e) => e.kind === 'charged');
    expect(firstThrow && firstThrow.kind === 'charged' ? firstThrow.side : -1).toBe(1);
    expect(firstThrow && firstThrow.kind === 'charged' ? firstThrow.cmp : false).toBe(true);
    // CMP throws take separate turns (turn 0 and turn 1).
    const chargedTurns = r.events.filter((e) => e.kind === 'charged').map((e) => e.turn);
    expect(chargedTurns[0]).toBe(0);
    if (chargedTurns.length > 1) expect(chargedTurns[1]).toBe(1);
  });
});

describe('simulate (1v1 v2)', () => {
  it('settles exact CMP ties with a reproducible coin flip, like the game, not always for side A', () => {
    const flips = Array.from({ length: 10_000 }, (_, turn) => cmpTieCoin(1337, turn));
    const ones = flips.filter((x) => x === 1).length;
    expect(ones).toBeGreaterThan(4_700);
    expect(ones).toBeLessThan(5_300);
    expect(cmpTieCoin(42, 17)).toBe(cmpTieCoin(42, 17));
    // A higher raw attack still wins outright; only an exact tie uses the rule.
    expect(cmpFirst(azumarill(), medicham(), 3)).toEqual({ first: 1, tie: false });
    expect(cmpFirst(azumarill(), azumarill(), 3, 1)).toEqual({ first: 1, tie: true });

    // A mirror match: forcing either side first gives mirrored results, and the coin lets both sides win some.
    const aFirst = simulate(azumarill(1), azumarill(1), { cmpTie: 0, recordFrames: false });
    const bFirst = simulate(azumarill(1), azumarill(1), { cmpTie: 1, recordFrames: false });
    expect(aFirst.cmpTies).toBeGreaterThan(0);
    expect(aFirst.rating).toEqual([bFirst.rating[1], bFirst.rating[0]]);
    const winners = new Set(
      Array.from({ length: 24 }, (_, seed) => simulate(azumarill(1), azumarill(1), { seed, recordFrames: false }).winner),
    );
    expect(winners.has(0)).toBe(true);
    expect(winners.has(1)).toBe(true);
  });

  it('plays a whole battle with turn-by-turn frames and a valid rating', () => {
    const r = simulate(azumarill(1), medicham(1));
    expect(r.winner).toBe(0);
    expect(r.rating[0]).toBeGreaterThan(500);
    expect(r.hp[1]).toBe(0);
    expect(r.shieldsUsed[0]).toBeLessThanOrEqual(1);
    expect(r.shieldsUsed[1]).toBeLessThanOrEqual(1);
    expect(r.events.some((e) => e.kind === 'charged')).toBe(true);
    expect(r.frames.length).toBeGreaterThan(10);
    expect(r.frames[0]!.hp).toEqual(r.hpMax);
    expect(r.frames[r.frames.length - 1]!.hp).toEqual(r.hp);
  });

  it('baits a shield with the cheaper move, and goes straight for the strong one without bait', () => {
    const withBait = simulate(azumarill(2, true), medicham(2, false));
    expect(withBait.events.find((e) => e.kind === 'charged' && e.side === 0)).toMatchObject({ move: 'ICE_BEAM' });
    const noBait = simulate(azumarill(2, false), medicham(2, false));
    const first = noBait.events.find((e) => e.kind === 'charged' && e.side === 0);
    expect(first && first.kind === 'charged' ? first.move : '').toBe('PLAY_ROUGH');
  });

  it('applies self buffs (Power-Up Punch) and opponent-only split buffs', () => {
    const pupMedicham: Fighter = { ...medicham(0), charged: [PUP] };
    const r = simulate(pupMedicham, { ...medicham(0), name: 'mirror' });
    const throws = r.events.filter((e) => e.kind === 'charged' && e.side === 0);
    expect(throws.length).toBeGreaterThan(1);
    const d = throws.map((e) => (e.kind === 'charged' ? e.damage : 0));
    expect(d[d.length - 1]!).toBeGreaterThan(d[0]!);

    const oppOnlyBoth = mv('DEBUFF_BOTH', 'dark', 40, 35, 0, 1, { buffTarget: 'both', buffsOpponent: [-2, 0], buffApplyChance: 1 });
    const r2 = simulate({ ...medicham(0), charged: [oppOnlyBoth], startEnergy: 35 }, medicham(0));
    expect(r2.stages[1][0]).toBeLessThanOrEqual(-2);
  });

  it('overfarms toward back-to-back before throwing a self-debuffing move in optimal strategy', () => {
    const wc = { ...lanturn(1), strategy: 'optimal' as const, charged: [WILD_CHARGE] };
    const r = simulate(wc, azumarill(1, true, { strategy: 'optimal' }));
    const firstWc = r.events.find((e) => e.kind === 'charged' && e.side === 0);
    expect(firstWc && firstWc.kind === 'charged' ? (firstWc.energyBefore ?? 0) : 0).toBeGreaterThan(WILD_CHARGE.energy);
  });

  it('avoids throwing on aligned turn 0 against 5-turn Incinerate in optimal strategy', () => {
    const fastUser: Fighter = { ...medicham(1, true, { strategy: 'optimal', startEnergy: 40 }) };
    const incUser: Fighter = { ...azumarill(1, true, { strategy: 'optimal', fast: INCINERATE, types: ['fire'] }) };
    const r = simulate(fastUser, incUser);
    const first = r.events.find((e) => e.kind === 'charged' && e.side === 0);
    // Should wait past turn 0 so it doesn't hand Incinerate 4 free turns!
    expect(first && first.kind === 'charged' ? first.turn : 0).toBeGreaterThan(0);
    expect(first && first.kind === 'charged' ? (first.freeTurns ?? 0) : 9).toBeLessThan(4);
  });

  it('runs all nine shield scenarios, Monte-Carlo rolls, breakpoints & best moveset finder', () => {
    const m = shieldMatrix(azumarill(), medicham());
    expect(m).toHaveLength(3);
    expect(m.every((row) => row.length === 3)).toBe(true);
    expect(m[2]![0]!.shieldsUsed[1]).toBe(0);

    const mc = monteCarlo({ ...azumarill(1), charged: [SCALD, PLAY_ROUGH] }, medicham(1), 60, 42);
    expect(mc.hasChanceBuffs).toBe(true);
    expect(mc.runs).toBe(60);
    expect(mc.winRate[0] + mc.winRate[1] + mc.drawRate).toBeCloseTo(100, 0);

    const bp = analyzeBreakpoints(azumarill(), medicham());
    expect(bp.fastDmg[0]).toBeGreaterThan(0);
    expect(bp.cmpWinner).toBe(1); // Medicham has higher raw attack than Azumarill.
    expect(bp.nextAtkBreakpoint[0]).toBeGreaterThan(azumarill().atk);

    const best = findBestMoveset(azumarill(0), skarmory(0), [BUBBLE, COUNTER], [ICE_BEAM, PLAY_ROUGH, HYDRO_PUMP]);
    expect(best.length).toBeGreaterThan(0);
    expect(best[0]!.rating).toBeGreaterThanOrEqual(best[best.length - 1]!.rating);
  });
});

describe('simulateTeam (3v3), createLiveBattle & team meta analysis', () => {
  const teamA = [azumarill(2), medicham(2), skarmory(2)];
  const teamB = [lanturn(2), skarmory(2), medicham(2)];

  it('plays a complete 3v3 full-auto battle with switching and bench tracking', () => {
    const r = simulateTeam(teamA, teamB, { shields: [2, 2] });
    expect(r.turns).toBeGreaterThan(10);
    expect(r.frames.length).toBeGreaterThan(10);
    expect(r.shieldsUsed[0]).toBeLessThanOrEqual(2);
    expect(r.shieldsUsed[1]).toBeLessThanOrEqual(2);
    // Azumarill vs Lanturn is a bad lead, so side A should switch at least once (voluntary or forced).
    expect(r.switches[0]).toBeGreaterThanOrEqual(1);
    expect(r.alive[0] === 0 || r.alive[1] === 0 || r.clock >= MAX_BATTLE_TURNS || r.turns >= MAX_BATTLE_TURNS).toBe(true);
  });

  it('supports interactive live player-vs-AI battle with shield prompt', () => {
    const live = createLiveBattle([azumarill(1)], [{ ...lanturn(1), startEnergy: 55 }], { shields: [1, 1] });
    // Optimal timing delays 1 Spark (2 turns) so Lanturn doesn't hand Azumarill 2 free Bubble turns on turn 0!
    let snap = live.snapshot();
    for (let k = 0; k < 5 && !snap.pendingShield; k++) snap = live.step({ kind: 'fast' });
    expect(snap.pendingShield).not.toBeNull();
    snap = live.answerShield(true);
    expect(snap.pendingShield).toBeNull();
    expect(snap.frame.shields[0]).toBe(0);
    expect(snap.frame.hp[0]).toBeGreaterThan(azumarill(1).hp - 30);
  });

  it('tells when the live player is mid fast move (orders given then wait for its end)', () => {
    const live = createLiveBattle([azumarill(2, true, { fast: INCINERATE })], [lanturn(2)], { shields: [2, 2] });
    expect(live.snapshot().playerBusy).toBe(false);
    // A 5-turn fast move: busy for the next four turns, free again once it lands.
    const busy: boolean[] = [];
    for (let k = 0; k < 5; k++) busy.push(live.step({ kind: 'fast' }).playerBusy);
    expect(busy).toEqual([true, true, true, true, false]);
  });

  it('keeps simultaneous double-KO forced switches blind and lets both replacements enter together', () => {
    let forcedSawBothFainted = false;
    const aiDecider = {
      turn: () => ({ kind: 'fast' as const }),
      shield: () => false,
      forced: (view: { tr: readonly [{ team: { hp: number }[]; active: number }, { team: { hp: number }[]; active: number }] }) => {
        forcedSawBothFainted =
          view.tr[0].team[view.tr[0].active]!.hp <= 0 && view.tr[1].team[view.tr[1].active]!.hp <= 0;
        return 2;
      },
    };
    const lead = { ...medicham(2), startHp: 1 };
    const live = createLiveBattle(
      [lead, azumarill(2), skarmory(2)],
      [{ ...lead }, lanturn(2), skarmory(2)],
      { shields: [2, 2], aiDecider },
    );
    // Counter is a 2-turn fast move: on turn 2 both land simultaneously and KO each other.
    live.step({ kind: 'fast' });
    const koSnap = live.step({ kind: 'fast' });
    expect(koSnap.pendingSwitch).toBe(true);
    expect(forcedSawBothFainted).toBe(true);
    // Neither side has entered its replacement yet: both stay KO on screen so the player can't peek at AI's pick.
    expect(koSnap.frame.active).toEqual([0, 0]);
    expect(koSnap.frame.hp).toEqual([0, 0]);
    expect(koSnap.frame.actions.filter((a) => a.kind === 'fainted')).toHaveLength(2);
    expect(koSnap.frame.actions.filter((a) => a.kind === 'switch')).toHaveLength(0);

    // Once the player picks, both replacements enter simultaneously on the exact same frame.
    const afterSnap = live.chooseSwitch(1);
    expect(afterSnap.pendingSwitch).toBe(false);
    expect(afterSnap.frame.active).toEqual([1, 2]);
    expect(afterSnap.frame.hp[0]).toBeGreaterThan(0);
    expect(afterSnap.frame.hp[1]).toBeGreaterThan(0);
    expect(afterSnap.frame.actions.filter((a) => a.kind === 'switch')).toHaveLength(2);
  });

  it('refreshes the catcher & 45 s switch timer immediately on a catch before the shield prompt, and avoids replaying prior actions', () => {
    const aiDecider = {
      turn: () => ({ kind: 'charged' as const, move: 0 }),
      shield: () => false,
      forced: () => 1,
    };
    // 1. Player catches AI's charged move with shields remaining.
    const liveCatch = createLiveBattle(
      [azumarill(2), skarmory(2), medicham(2)],
      [{ ...lanturn(2), startEnergy: 60 }, medicham(2), skarmory(2)],
      { shields: [2, 2], aiDecider },
    );
    const promptSnap = liveCatch.step({ kind: 'switch', toIndex: 1 });
    expect(promptSnap.pendingShield).not.toBeNull();
    expect(promptSnap.frame.active[0]).toBe(1);
    expect(promptSnap.frame.switchCd[0]).toBe(90);
    expect(promptSnap.frame.actions).toHaveLength(1);
    expect(promptSnap.frame.actions[0]!.kind).toBe('switch');

    const resolvedSnap = liveCatch.answerShield(false);
    expect(resolvedSnap.pendingShield).toBeNull();
    // Charged move resolution ticks switch cooldown by 20 half-second ticks (10.0 s): 90 -> 70 (35 s).
    expect(resolvedSnap.frame.switchCd[0]).toBe(70);
    expect(resolvedSnap.frame.actions.some((a) => a.kind === 'charged' && a.caught)).toBe(true);

    // 2. Normal AI charged move (no catch) after a fast turn does not duplicate the prior turn's actions while prompting.
    let aiTurn = 0;
    const liveNormal = createLiveBattle(
      [azumarill(1)],
      [{ ...lanturn(1), startEnergy: 60 }],
      {
        shields: [1, 1],
        aiDecider: {
          turn: () => (aiTurn++ === 0 ? { kind: 'fast' as const } : { kind: 'charged' as const, move: 0 }),
          shield: () => false,
          forced: () => 0,
        },
      },
    );
    liveNormal.step({ kind: 'fast' });
    const midSnap = liveNormal.step({ kind: 'fast' });
    // After 2 fast ticks, Lanturn's Spark lands; next tick Lanturn throws its charged move.
    const shieldPrompt = midSnap.pendingShield ? midSnap : liveNormal.step({ kind: 'fast' });
    expect(shieldPrompt.pendingShield).not.toBeNull();
    expect(shieldPrompt.frame.actions).toEqual([]);

    // 3. AI wins CMP: AI's charged move resolves on Frame 1, and player's queued CMP move fires on Frame 2.
    const liveCmp = createLiveBattle(
      [{ ...azumarill(1), startEnergy: 60 }], // Lower raw ATK -> loses CMP to Medicham
      [{ ...medicham(1), startEnergy: 60 }],
      {
        shields: [1, 1],
        aiDecider: {
          turn: () => ({ kind: 'charged' as const, move: 0 }),
          shield: () => false,
          forced: () => 0,
        },
      },
    );
    const cmpPrompt = liveCmp.step({ kind: 'charged', index: 0 });
    expect(cmpPrompt.pendingShield?.playerCmpMove).toBeDefined();
    const cmpFrame1 = liveCmp.answerShield(true);
    expect(cmpFrame1.frame.actions.filter((a) => a.kind === 'charged')).toHaveLength(1);
    expect(cmpFrame1.frame.actions[0]!.side).toBe(1);
    expect(cmpFrame1.playerBusy).toBe(true);
    const cmpFrame2 = liveCmp.step({ kind: 'fast' });
    expect(cmpFrame2.frame.actions.filter((a) => a.kind === 'charged')).toHaveLength(1);
    expect(cmpFrame2.frame.actions[0]!.side).toBe(0);
    expect(cmpFrame2.playerBusy).toBe(false);
  });

  it('scores team vs meta (A-F grades), multi-battle and suggests teammates', () => {
    const meta: MetaOpponent[] = [
      { id: 'azumarill', rank: 1, fighter: azumarill(1) },
      { id: 'medicham', rank: 2, fighter: medicham(1) },
      { id: 'skarmory', rank: 3, fighter: skarmory(1) },
      { id: 'lanturn', rank: 4, fighter: lanturn(1) },
    ];
    const report = analyzeTeamMeta([azumarill(1), skarmory(1)], meta, 1);
    expect(report.totalCount).toBe(4);
    expect(['A', 'B', 'C', 'D', 'F']).toContain(report.grades.coverage.grade);

    const sugg = suggestTeammates(report, new Set(['azumarill', 'skarmory']), meta, meta, 1, 2);
    expect(sugg.length).toBeGreaterThan(0);

    const multi = simulateMultiBattle(lanturn(1), meta, [1, 1]);
    expect(multi.rows).toHaveLength(4);
    expect(multi.wins + multi.losses + multi.draws).toBe(4);
  });

  it('computes 6x6 matrix, ranks optimal Pick-3 trios (Show 6 Pick 3) and flags Species Clause duplicates', () => {
    const my6 = [azumarill(1), medicham(1), skarmory(1), lanturn(1), azumarill(1), skarmory(1)];
    const opp6 = [lanturn(1), skarmory(1), medicham(1), azumarill(1), lanturn(1), medicham(1)];
    const mx = computeRosterMatrix(my6, opp6, 1);
    expect(mx).toHaveLength(6);
    expect(mx.every((row) => row.length === 6)).toBe(true);
    const recs = recommendPick3(mx, 3);
    expect(recs).toHaveLength(3);
    expect(recs[0]!.order).toHaveLength(3);
    expect(new Set(recs[0]!.order).size).toBe(3);
    expect(recs[0]!.score).toBeGreaterThanOrEqual(recs[1]!.score);
    expect(speciesClauseDuplicates([184, 308, 227, 184, 171, 308]).sort((a, b) => a - b)).toEqual([184, 308]);
  });

  it('runs unbiased round-robin rankings and applies custom meta weights cleanly', () => {
    const meta: MetaOpponent[] = [
      { id: 'azumarill', rank: 1, fighter: azumarill(1) },
      { id: 'medicham', rank: 2, fighter: medicham(1) },
      { id: 'skarmory', rank: 3, fighter: skarmory(1) },
      { id: 'lanturn', rank: 4, fighter: lanturn(1) },
    ];
    const rr = computeUnbiasedRankings(meta, 1);
    expect(rr).toHaveLength(4);
    expect(rr[0]!.unbiasedRank).toBe(1);
    expect(rr[0]!.weightedRating).toBeGreaterThanOrEqual(rr[3]!.weightedRating);
    expect(rr.every((r) => r.wins + r.losses + r.draws === 3)).toBe(true);

    // Excluding Lanturn (weight 0) drops totalCount from 4 to 3 and boosts Azumarill + Skarmory.
    const wNoLant = new Map([
      ['azumarill', 1],
      ['medicham', 1],
      ['skarmory', 1],
      ['lanturn', 0],
    ]);
    const full = analyzeTeamMeta([azumarill(1), skarmory(1)], meta, 1);
    const trimmed = analyzeTeamMeta([azumarill(1), skarmory(1)], meta, 1, wNoLant);
    expect(trimmed.totalCount).toBe(3);
    expect(trimmed.threatScore).toBeLessThanOrEqual(full.threatScore);
  });

  it('solves 2x2 zero-sum Nash games (pure & mixed), 1v1 Nash equilibria, undercharge, sandbox & PvPoke CSV', () => {
    // Classic Matching Pennies (no saddle point -> 50/50 mixed Nash equilibrium, value 500).
    const mp = solveZeroSum2x2(600, 400, 400, 600);
    expect(mp.pure).toBe(false);
    expect(mp.p0).toBeCloseTo(0.5, 4);
    expect(mp.q0).toBeCloseTo(0.5, 4);
    expect(mp.value).toBeCloseTo(500, 2);

    // Asymmetric bluff matrix: Bait+Shield=620, Bait+Call=420, Nuke+Shield=480, Nuke+Call=680.
    const eq = solveZeroSum2x2(620, 420, 480, 680);
    expect(eq.pure).toBe(false);
    expect(eq.p0).toBeCloseTo(0.5, 3);
    expect(eq.value).toBeCloseTo(550, 1);

    // Pure saddle point.
    const pure = solveZeroSum2x2(600, 700, 500, 550);
    expect(pure.pure).toBe(true);
    expect(pure.p0).toBe(1);
    expect(pure.q0).toBe(1);
    expect(pure.value).toBe(600);

    // Full 1v1 Nash solve runs fast and returns bounded rating.
    const nash = solveNash1v1(azumarill(1), medicham(1), { maxDepth: 4, maxNodes: 800 });
    expect(nash.rating[0] + nash.rating[1]).toBe(1000);
    expect(nash.winner).toBe(0);
    expect(nash.nodesExplored).toBeGreaterThan(0);

    // Undercharge scales damage linearly down to 0.25x (+1 floor).
    const fullDmg = damage(azumarill(), 0, medicham(), 0, PLAY_ROUGH, 1);
    const minDmg = damage(azumarill(), 0, medicham(), 0, PLAY_ROUGH, 0.25);
    expect(minDmg).toBeLessThan(fullDmg * 0.4);
    expect(minDmg).toBeGreaterThanOrEqual(1);

    // Triple bait scenarios check.
    const bs = baitScenarios(azumarill(1), medicham(1));
    expect(bs.applicable).toBe(true);
    expect(bs.baitWorks).toBeGreaterThanOrEqual(0);
    expect(bs.baitCalled).toBeGreaterThanOrEqual(0);

    // Sandbox manual override forces no-shield.
    const ov = simulate(
      { ...azumarill(1), startEnergy: 60 },
      { ...medicham(1) },
      { overrides: [{ turn: 0, side: 0, action: 'charged', moveId: 'PLAY_ROUGH', chargeMult: 0.5 }, { turn: 0, side: 1, shield: false }] },
    );
    const first = ov.events.find((e) => e.kind === 'charged' && e.side === 0);
    expect(first && first.kind === 'charged' ? first.shielded : true).toBe(false);
    expect(first && first.kind === 'charged' ? first.chargeMult : 1).toBe(0.5);

    // PvPoke CSV export & round-trip parse + GO Battle Log single-line shorthand.
    const csv = exportPvpokeCsv([{ speciesId: 'azumarill', fast: 'BUBBLE', charged: ['ICE_BEAM', 'PLAY_ROUGH'], level: 45.5, iv: { atk: 0, def: 15, sta: 15 } }]);
    const parsed = parsePvpokeCsv(csv);
    expect(parsed[0]).toMatchObject({ speciesId: 'azumarill', fast: 'BUBBLE', charged: ['ICE_BEAM', 'PLAY_ROUGH'], level: 45.5, iv: { atk: 0, def: 15, sta: 15 } });
    expect(parsePvpokeCsv('diggersby, cramorant, sableye_shadow')).toHaveLength(3);
  });

  it('arms Cramorant Gulp Missile on Surf, retaliates on unshielded charged hit, and never baits with a self-debuff move', () => {
    const peck = { id: 'PECK', type: 'flying' as const, power: 6, energy: 0, energyGain: 8, turns: 2 };
    const surf = { id: 'SURF', type: 'water' as const, power: 75, energy: 45, energyGain: 0, turns: 1 };
    const baseForm = { types: ['flying' as const, 'water' as const], atk: 120, def: 118, cmpAtk: 120, fast: peck, charged: [surf] };
    const cramorant = {
      name: 'cramorant',
      ...baseForm,
      hp: 126,
      shields: 0,
      bait: true,
      strategy: 'optimal' as const,
      startEnergy: 45,
      form: 'cramorant',
      forms: {
        cramorant: { ...baseForm, change: { trigger: 'gulp_arm' as const, to: 'cramorant_gulping', gulpMoves: ['DIVE', 'SURF'] } },
        cramorant_gulping: { ...baseForm, change: { trigger: 'gulp_fire' as const, to: 'cramorant', gulpDebuff: [0, -1] as [number, number] } },
        cramorant_gorging: { ...baseForm, change: { trigger: 'gulp_fire' as const, to: 'cramorant', gulpDebuff: [-2, 0] as [number, number] } },
      },
    };
    const res = simulate(
      cramorant,
      { ...azumarill(0), startEnergy: 60 },
      { overrides: [{ turn: 0, side: 0, action: 'charged', moveId: 'SURF' }, { turn: 2, side: 1, action: 'charged', moveId: 'PLAY_ROUGH' }] },
    );
    const formShifts = res.events.filter((e) => e.kind === 'form');
    expect(formShifts.some((e) => e.to === 'cramorant_gulping')).toBe(true);
    expect(formShifts.some((e) => e.from === 'cramorant_gulping' && e.to === 'cramorant')).toBe(true);
    const azuHit = res.events.find((e) => e.kind === 'charged' && e.side === 1);
    expect(azuHit && azuHit.kind === 'charged' ? azuHit.buffs?.some((b) => b.side === 1 && b.def === -1) : false).toBe(true);

    // Never bait a shield with a cheaper harsh self-debuff (Brave Bird -3 DEF) when safe Sacred Fire is ready.
    const braveBird = { id: 'BRAVE_BIRD', type: 'flying' as const, power: 130, energy: 55, energyGain: 0, turns: 1, buffs: [0, -3] as [number, number], buffTarget: 'self' as const, buffApplyChance: 1 };
    const sacredFire = { id: 'SACRED_FIRE', type: 'fire' as const, power: 130, energy: 65, energyGain: 0, turns: 1 };
    const hooh = {
      name: 'ho_oh',
      types: ['fire' as const, 'flying' as const],
      atk: 205,
      def: 208,
      cmpAtk: 205,
      hp: 192,
      fast: { id: 'INCINERATE', type: 'fire' as const, power: 20, energy: 0, energyGain: 20, turns: 5 },
      charged: [braveBird, sacredFire],
      shields: 1,
      bait: true,
      strategy: 'optimal' as const,
      startEnergy: 80,
    };
    const hoohRes = simulate(hooh, skarmory(1));
    const firstHooh = hoohRes.events.find((e) => e.kind === 'charged' && e.side === 0);
    expect(firstHooh && firstHooh.kind === 'charged' ? firstHooh.move : '').toBe('SACRED_FIRE');
  });

  it('supports Minior Shields Down (<50% HP), Aegislash Blade preview & switch reset, Throw & Dip, Sac Swap, and IV Deep Dive', () => {
    // 1. Minior starts in Meteor form (`battle_start`) and drops to Core once HP < 50 %.
    const fast = { id: 'ROLLOUT', type: 'rock' as const, power: 8, energy: 0, energyGain: 13, turns: 3 };
    const rock = { id: 'ANCIENT_POWER', type: 'rock' as const, power: 60, energy: 45, energyGain: 0, turns: 1 };
    const core = { types: ['rock' as const, 'flying' as const], atk: 165, def: 100, cmpAtk: 165, fast, charged: [rock] };
    const meteor = { types: ['rock' as const, 'flying' as const], atk: 90, def: 150, cmpAtk: 90, fast, charged: [rock] };
    const minior = {
      name: 'minior_core',
      ...core,
      hp: 120,
      shields: 0,
      bait: false,
      strategy: 'straight' as const,
      form: 'minior_core',
      forms: {
        minior_core: { ...core, change: { trigger: 'battle_start' as const, to: 'minior_meteor' } },
        minior_meteor: { ...meteor, change: { trigger: 'hp_below' as const, to: 'minior_core', hpThreshold: 0.5 } },
      },
    };
    const mRes = simulate(minior, { ...azumarill(0), startEnergy: 55 });
    expect(mRes.events.some((e) => e.kind === 'form' && e.from === 'minior_meteor' && e.to === 'minior_core')).toBe(true);

    // 2. Aegislash Shield form previews charged damage using Blade's high Attack.
    const sb = { id: 'SHADOW_BALL', type: 'ghost' as const, power: 100, energy: 55, energyGain: 0, turns: 1 };
    const aegiShield = { types: ['steel' as const, 'ghost' as const], atk: 75, def: 210, cmpAtk: 75, fast, charged: [sb] };
    const aegiBlade = { types: ['steel' as const, 'ghost' as const], atk: 205, def: 75, cmpAtk: 205, fast, charged: [sb] };
    const aegi = {
      ...aegiShield,
      form: 'aegislash_shield',
      forms: {
        aegislash_shield: { ...aegiShield, change: { trigger: 'activate_charged' as const, to: 'aegislash_blade' } },
        aegislash_blade: { ...aegiBlade, change: { trigger: 'activate_shield' as const, to: 'aegislash_shield' } },
      },
    };
    expect(damage(aegi, 0, medicham(), 0, sb)).toBe(damage(aegiBlade, 0, medicham(), 0, sb));

    // 3. 3v3 AI intentional low-HP Sac Swap catches opponent's lethal charged move (`caught: true`).
    const lead = { ...medicham(0), startHp: 90, startEnergy: 40 };
    const sac = { ...skarmory(0), startHp: 10, startEnergy: 0 };
    const back = azumarill(0);
    const threat = { ...azumarill(0), startEnergy: 60 }; // Play Rough threatens >90 dmg lethal on Medicham!
    const teamRes = simulateTeam([lead, sac, back], [threat, lanturn(0), skarmory(0)], { shields: [0, 0] });
    expect(teamRes.events.some((e) => e.kind === 'switch' && e.side === 0 && !e.forced && e.toIndex === 1)).toBe(true);
    expect(teamRes.events.some((e) => e.kind === 'charged' && e.side === 1 && e.caught)).toBe(true);

    // 4. IV Deep Dive returns verdict, sampled frontier & standout spreads quickly.
    const cpm = [
      0.094, 0.16639787, 0.21573247, 0.25572005, 0.29024988, 0.3210876, 0.34921268, 0.3752356, 0.39956728, 0.4225,
      0.44310755, 0.4627984, 0.48168495, 0.49985844, 0.51739395, 0.5343543, 0.5507927, 0.5667545, 0.5822789, 0.5974,
      0.6121573, 0.6265671, 0.64065295, 0.65443563, 0.667934, 0.6811649, 0.69414365, 0.7068842, 0.7193991, 0.7317,
      0.7377695, 0.74378943, 0.74976104, 0.7556855, 0.76156384, 0.76739717, 0.7731865, 0.77893275, 0.784637, 0.7903,
      0.7953, 0.8003, 0.8053, 0.8103, 0.8153, 0.8203, 0.8253, 0.8303, 0.8353, 0.8403, 0.8453,
    ];
    const azuSp = {
      speciesId: 'azumarill',
      speciesName: 'Azumarill',
      dex: 184,
      types: ['water', 'fairy'],
      baseStats: { atk: 112, def: 152, hp: 225 },
      fastMoves: ['BUBBLE'],
      chargedMoves: ['ICE_BEAM', 'PLAY_ROUGH'],
      defaultIVs: { cp1500: [40, 8, 15, 15] as [number, number, number, number] },
    };
    // Without PvPoke's default, 15/15/15 sits at the highest level under the cap, never over it.
    expect(defaultIvs(azuSp, 1500, cpm)).toEqual([40, 8, 15, 15]);
    const heavy = { ...azuSp, speciesId: 'dialga', baseStats: { atk: 275, def: 211, hp: 205 }, defaultIVs: undefined };
    const [heavyLv] = defaultIvs(heavy, 1500, cpm);
    expect(heavyLv).toBeLessThan(40);
    expect(cpOf({ atk: 290, def: 226, sta: 220 }, { atk: 0, def: 0, sta: 0 }, cpmAt(cpm, heavyLv))).toBeLessThanOrEqual(1500);
    expect(cpOf({ atk: 290, def: 226, sta: 220 }, { atk: 0, def: 0, sta: 0 }, cpmAt(cpm, heavyLv + 0.5))).toBeGreaterThan(1500);
    const mvMap = new Map([
      ['BUBBLE', { moveId: 'BUBBLE', name: 'Bubble', type: 'water', power: 7, energy: 0, energyGain: 11, turns: 3 }],
      ['ICE_BEAM', { moveId: 'ICE_BEAM', name: 'Ice Beam', type: 'ice', power: 90, energy: 55, energyGain: 0, turns: 1 }],
      ['PLAY_ROUGH', { moveId: 'PLAY_ROUGH', name: 'Play Rough', type: 'fairy', power: 90, energy: 60, energyGain: 0, turns: 1 }],
    ]);
    const dd = analyzeIvDeepDive({
      species: azuSp,
      byId: new Map([['azumarill', azuSp]]),
      moves: mvMap,
      pvp: { cpm },
      cap: 1500,
      maxLevel: 50,
      fast: 'BUBBLE',
      charged: ['ICE_BEAM', 'PLAY_ROUGH'],
      opponents: [
        { id: 'medicham', rank: 1, fighter: medicham(1) },
        { id: 'skarmory', rank: 2, fighter: skarmory(1) },
        { id: 'lanturn', rank: 3, fighter: lanturn(1) },
        { id: 'azumarill', rank: 4, fighter: azumarill(1) },
      ],
      shields: [1, 1],
      currentIv: { atk: 8, def: 15, sta: 15 },
    });
    expect(dd).not.toBeNull();
    expect(dd!.totalSpreads).toBe(4096);
    expect(dd!.sampledCount).toBeGreaterThanOrEqual(10);
    expect(dd!.topSpreads.length).toBeGreaterThanOrEqual(1);
    expect(dd!.eligibleCount).toBeGreaterThan(0);
    expect(dd!.eligibleCount).toBeLessThanOrEqual(4096);
  });

  it('runs simultaneous-move 3v3 MCTS (DUCT) with deterministic seed, opening breakdown & playable replay', () => {
    const teamA = [azumarill(2), skarmory(2), medicham(2)];
    const teamB = [medicham(2), medicham(2), medicham(2)]; // Triple Fighting walled hard by Azu + Skarmory
    const ticks: number[] = [];
    const r1 = solveMcts3v3(teamA, teamB, {
      shields: [2, 2],
      iterations: 200,
      seed: 4242,
      onProgress: (done) => ticks.push(done),
    });
    const r2 = solveMcts3v3(teamA, teamB, { shields: [2, 2], iterations: 200, seed: 4242 });

    expect(r1.iterations).toBe(200);
    expect(r1.nodesCreated).toBeGreaterThan(20);
    expect(r1.winRate[0] + r1.winRate[1]).toBeCloseTo(100, 0);
    expect(r1.winRate[0]).toBeGreaterThan(75);
    expect(r1.expectedRating[0]).toBe(r2.expectedRating[0]);
    expect(r1.openingOptions.length).toBeGreaterThanOrEqual(2);
    expect(r1.oppOpeningOptions.length).toBeGreaterThanOrEqual(1);
    expect(r1.bestReplay.frames.length).toBeGreaterThan(5);
    expect(r1.bestReplay.winner).toBe(0);
    expect(r1.usedNn).toBe(true);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
  });

  it('validates AlphaZero NN anti-symmetry, 3M unbiased 3v3 meta artifact, and Show-6 20x20 Nash solver', () => {
    expect(PVP_NN_WEIGHTS.arch).toEqual([32, 48, 24, 1]);
    expect(PVP_NN_WEIGHTS.w1.every(Number.isFinite)).toBe(true);
    expect(PVP_NN_WEIGHTS.arenaWinPct).toBeGreaterThan(60);

    const tA = { team: [initSide(azumarill(2)), initSide(skarmory(2)), initSide(medicham(2))], active: 0, shields: 2, switchCd: 0 };
    const tB = { team: [initSide(lanturn(1)), initSide(medicham(1)), initSide(skarmory(1))], active: 0, shields: 1, switchCd: 30 };
    const fAB = encode3v3Features(tA, tB, 24);
    const fBA = encode3v3Features(tB, tA, 24);
    const swapped = swap3v3Features(fAB);
    for (let i = 0; i < 32; i++) expect(fBA[i]).toBeCloseTo(swapped[i]!, 5);

    const vAB = predict3v3Value(PVP_NN_WEIGHTS, fAB);
    const vBA = predict3v3Value(PVP_NN_WEIGHTS, fBA);
    expect(vAB).toBeGreaterThan(0);
    expect(vAB).toBeLessThan(1);
    expect(vAB + vBA).toBeCloseTo(1, 10);

    expect(PVP_META_3V3.totalGames).toBe(5_000_000);
    expect(PVP_META_3V3.sampling).toBe('zipf+spice');
    expect(PVP_META_3V3.spiceRatio).toBeCloseTo(0.2, 5);
    expect(PVP_META_3V3.policy).toContain('mcts256');
    expect(PVP_META_3V3.poolSizes).toEqual({
      great: 500,
      ultra: 450,
      master: 200,
      great_mega: 500,
      ultra_mega: 450,
      master_mega: 200,
    });
    expect(PVP_META_3V3.leagues.great).toHaveLength(150);
    expect(PVP_META_3V3.leagues.ultra).toHaveLength(150);
    expect(PVP_META_3V3.leagues.master).toHaveLength(150);
    expect(PVP_META_3V3.leagues.great_mega).toHaveLength(150);
    expect(PVP_META_3V3.leagues.ultra_mega).toHaveLength(150);
    expect(PVP_META_3V3.leagues.master_mega).toHaveLength(150);
  });

  it('picks a Show 6 line (trio and lead) from 3v3 battles against every line of the opponent', () => {
    // 20 trios × 3 leads, each trio once per lead.
    expect(SHOW6_LINES).toHaveLength(60);
    expect(new Set(SHOW6_LINES.map((l) => l.join(','))).size).toBe(60);
    const trios = new Map<string, Set<number>>();
    for (const l of SHOW6_LINES) {
      const key = [...l].sort().join(',');
      trios.set(key, (trios.get(key) ?? new Set()).add(l[0]));
    }
    expect(trios.size).toBe(20);
    for (const leads of trios.values()) expect(leads.size).toBe(3);

    // A battle rating above 500 is a win; the wider the margin, the surer.
    expect(show6WinChance(500)).toBeCloseTo(0.5, 10);
    expect(show6WinChance(520)).toBeGreaterThan(0.5);
    expect(show6WinChance(520)).toBeLessThan(show6WinChance(700));
    expect(show6WinChance(300)).toBeCloseTo(1 - show6WinChance(700), 10);

    // One line of real battles: a win chance against each of the opponent's 60 lines.
    const rosterA = [azumarill(2), medicham(2), skarmory(2), lanturn(2), azumarill(2), skarmory(2)];
    const rosterB = [lanturn(2), skarmory(2), medicham(2), azumarill(2), lanturn(2), medicham(2)];
    const row = show6Row(rosterA, rosterB, 0);
    expect(row).toHaveLength(60);
    for (const x of row) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(1);
    }

    // A line that beats everything is the one to play, every time.
    const payoff = SHOW6_LINES.map((_, i) => SHOW6_LINES.map((__, j) => (i === 7 ? 0.9 : 0.3 + ((i * 7 + j * 13) % 5) / 20)));
    const plan = solveShow6Plan(payoff, 3000);
    expect(plan.mixA[0]!.line).toEqual(SHOW6_LINES[7]);
    expect(plan.mixA[0]!.probPct).toBeGreaterThan(95);
    expect(plan.winPct).toBeCloseTo(90, 0);
    // Against a line that wins everything, every answer is as bad: the opponent's shown mix is at most six lines of 1.5 %+.
    expect(plan.mixB.length).toBeLessThanOrEqual(6);
    for (const x of plan.mixB) expect(x.probPct).toBeGreaterThanOrEqual(1.5);
  });

  it('adapts to a predictable opponent without becoming readable', () => {
    expect(show6LineIndex([3, 5, 4])).toBe(SHOW6_LINES.findIndex((l) => l[0] === 3 && l[1] === 4 && l[2] === 5));
    // Rock-paper-scissors between lines 0, 1 and 2 (the rest lose to everything): the equilibrium is a third each.
    const n = SHOW6_LINES.length;
    const payoff = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (__, j) => (i < 3 && j < 3 ? (i === j ? 0.5 : (i - j + 3) % 3 === 1 ? 0.8 : 0.2) : i < 3 ? 0.9 : j < 3 ? 0.1 : 0.5)),
    );
    const plan = solveShow6Plan(payoff, 4000);
    expect(plan.rowProbs[0]).toBeCloseTo(1 / 3, 1);
    // No habit seen: stay at the equilibrium.
    expect(adaptShow6Mix(plan.payoff, plan.rowProbs, plan.colProbs, plan.value, new Array(n).fill(0))).toBe(plan.rowProbs);
    // The opponent played line 0 three times: lean on line 1, which beats it, but not all the way (safety margin).
    const seen = new Array(n).fill(0);
    seen[0] = 3;
    const x = adaptShow6Mix(plan.payoff, plan.rowProbs, plan.colProbs, plan.value, seen, { margin: 0.1 });
    expect(x[1]).toBeGreaterThan(plan.rowProbs[1]! + 0.1);
    expect(x[1]).toBeLessThan(1);
    // The table from side B is its own win chance.
    expect(show6SideB(payoff)[1]![0]).toBeCloseTo(1 - payoff[0]![1]!, 10);
  });

  it('lets a decider play a side: its swaps and moves are followed, impossible ones become fast moves', () => {
    const teamA = [azumarill(2), medicham(2), skarmory(2)];
    const teamB = [lanturn(2), skarmory(2), medicham(2)];
    const swapFirst: TeamDecider = {
      turn: (v, side) => (v.turn === 0 ? { kind: 'switch', to: 2 } : v.tr[side].team[v.tr[side].active]!.energy >= 100 ? { kind: 'charged', move: 0 } : { kind: 'fast' }),
      shield: () => false,
      forced: (v, side) => v.tr[side].team.findIndex((m, i) => i !== v.tr[side].active && m.hp > 0),
    };
    const res = simulateTeam(teamA, teamB, { deciders: [swapFirst, undefined] });
    expect(res.events[0]).toMatchObject({ kind: 'switch', side: 0, toIndex: 2, forced: false });
    // Side A never shields: all its shields are left.
    expect(res.shieldsLeft[0]).toBe(2);
    // Asking for a fainted Pokémon or a move that doesn't exist is played as a fast move.
    const silly: TeamDecider = { turn: () => ({ kind: 'charged', move: 7 }), shield: () => true, forced: () => 0 };
    const res2 = simulateTeam(teamA, teamB, { deciders: [silly, undefined] });
    expect(res2.events.filter((e) => e.kind === 'charged' && e.side === 0)).toHaveLength(0);
    expect(res2.winner).toBe(1);
  });

  it('plays a side with the strong bot (WebAssembly), searching the same battle the TypeScript engine plays', async () => {
    // The package has no Node types: read the file through a dynamically named import (tests run in Node).
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bytes = fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url));
    const bot = await instantiatePvpBot(bytes);
    bot.loadNet(JSON.stringify(PVP_NN_WEIGHTS));
    const teamA = [azumarill(2), medicham(2), skarmory(2)];
    const teamB = [lanturn(2), skarmory(2), medicham(2)];
    bot.loadTeams(teamA, teamB);
    // The state the bot reads: [turn, clock, afterCharged], no shield pending, then both sides.
    const state = wasmBattleState({ turn: 0, clock: 20, afterCharged: true, tr: [
      { team: [], active: 0, shields: 2, shieldsUsed: 0, switchCd: 0, switches: 0, justSwitchedIn: 99 },
      { team: [], active: 0, shields: 2, shieldsUsed: 0, switchCd: 0, switches: 0, justSwitchedIn: 99 },
    ] });
    expect(state.length).toBe(3 + 8 + 2 * (4 + 3 * 9));
    expect([state[0], state[1], state[2]]).toEqual([0, 20, 1]);
    const bots = wasmDecider(bot, { iters: 64 });
    const res = simulateTeam(teamA, teamB, { recordFrames: false, deciders: [bots, bots] });
    expect(res.turns).toBeGreaterThan(0);
    expect(res.alive.some((n) => n === 0)).toBe(true);
  });

  it('plays 1v1 duels with the strong bot, and simulate replays its typical game exactly', async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    bot.loadNet(JSON.stringify(PVP_NN_WEIGHTS));
    const pairs: [Fighter, Fighter][] = [
      [azumarill(1), medicham(1)],
      [medicham(0), skarmory(2)],
      [lanturn(2), azumarill(0)],
      [skarmory(1), lanturn(1)],
    ];
    for (const [a, b] of pairs) {
      const r = botDuel(bot, a, b, { games: 3, iters: 128, seed: 7 });
      expect(r.ratings).toHaveLength(3);
      expect(r.wins[0] + r.wins[1] + r.draws).toBe(3);
      const replay = simulate(a, b, { overrides: r.sample, seed: r.sampleSeed, recordFrames: false });
      expect(replay.rating[0]).toBe(r.sampleRating);
    }
    // A forced action (the sandbox) is played, and the bot plays the rest around it.
    const [a, b] = pairs[0]!;
    const free = botDuel(bot, a, b, { games: 1, iters: 128, seed: 7 });
    const throwAt = free.sample.find((o) => o.action === 'charged');
    expect(throwAt).toBeDefined();
    const held = botDuel(bot, a, b, { games: 1, iters: 128, seed: 7, forced: [{ turn: throwAt!.turn, side: throwAt!.side, action: 'fast' }] });
    expect(held.sample.find((o) => o.turn === throwAt!.turn && o.side === throwAt!.side)?.action).toBe('fast');
    expect(simulate(a, b, { overrides: held.sample, seed: held.sampleSeed, recordFrames: false }).rating[0]).toBe(held.sampleRating);
    // Hidden movesets: Azumarill runs Hydro Pump, which Medicham only learns once it is thrown; the replay still matches.
    const odd = azumarill(1, true, { charged: [HYDRO_PUMP] });
    const hid = botDuel(bot, odd, b, { games: 2, iters: 128, seed: 7, usual: [a, b] });
    expect(simulate(odd, b, { overrides: hid.sample, seed: hid.sampleSeed, recordFrames: false }).rating[0]).toBe(hid.sampleRating);
  });

  it('plays with the v2 value + policy nets, and simulate still replays its typical 1v1 game exactly', async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    bot.loadNet(JSON.stringify(PVP_VALUE_V2_WEIGHTS));
    bot.loadPolicy(JSON.stringify(PVP_POLICY_WEIGHTS));
    const teamA = [azumarill(2), medicham(2), skarmory(2)];
    const teamB = [lanturn(2), skarmory(2), medicham(2)];
    bot.loadTeams(teamA, teamB);
    const d = wasmDecider(bot, { iters: 128 });
    const res = simulateTeam(teamA, teamB, { recordFrames: false, deciders: [d, d] });
    expect(res.alive.some((n) => n === 0)).toBe(true);
    const r = botDuel(bot, azumarill(1), medicham(1), { games: 2, iters: 128, seed: 3 });
    expect(simulate(azumarill(1), medicham(1), { overrides: r.sample, seed: r.sampleSeed, recordFrames: false }).rating[0]).toBe(r.sampleRating);
    // Probabilistic buff modes are forwarded to the WASM bot so it searches the same rules the TS engine plays.
    const scaldAzu = azumarill(2, true, { charged: [SCALD, PLAY_ROUGH] });
    bot.loadTeams([scaldAzu, medicham(2), skarmory(2)], teamB);
    const dRand = wasmDecider(bot, { iters: 64, buffMode: 'random', seed: 9 });
    const resRand = simulateTeam([scaldAzu, medicham(2), skarmory(2)], teamB, {
      buffMode: 'random',
      seed: 9,
      recordFrames: false,
      deciders: [dRand, dRand],
    });
    expect(resRand.alive.some((n) => n === 0)).toBe(true);
    bot.setBuffMode('guaranteed');
  });

  it('provides distinct Rival (casual), Veteran, and Legend AI tiers without crashing', async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    bot.loadNet(JSON.stringify(PVP_VALUE_V2_WEIGHTS));
    bot.loadPolicy(JSON.stringify(PVP_POLICY_WEIGHTS));
    const teamA = [azumarill(2), medicham(2), skarmory(2)];
    const teamB = [lanturn(2), skarmory(2), medicham(2)];
    bot.loadTeams(teamA, teamB);
    // Rival runs pure casual heuristic even with bot=null (no WASM required) and finishes cleanly in 1v1 and 3v3.
    const rival3 = tieredWasmDecider(null, 'rival', { seed: 7 });
    expect(rival3).toBeDefined();
    const res3 = simulateTeam(teamA, teamB, { recordFrames: false, deciders: [rival3, casualDecider(19)] });
    expect(res3.turns).toBeGreaterThan(0);
    expect(res3.alive.some((n) => n === 0)).toBe(true);
    const res1 = simulateTeam([azumarill(2)], [medicham(2)], { recordFrames: false, deciders: [casualDecider(5), casualDecider(9)] });
    expect(res1.turns).toBeGreaterThan(0);
    // Veteran & Legend wrap the Rust WASM bot cleanly.
    const vet = tieredWasmDecider(bot, 'veteran', { iters: 64, seed: 11 });
    const leg = tieredWasmDecider(bot, 'legend', { iters: 64, seed: 13 });
    expect(vet).toBeDefined();
    expect(leg).toBeDefined();
    const resVL = simulateTeam(teamA, teamB, { recordFrames: false, deciders: [vet, leg] });
    expect(resVL.alive.some((n) => n === 0)).toBe(true);
  });

  it('plays with hidden information: each side guesses the unseen Pokémon among a pool', async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    bot.loadNet(JSON.stringify(PVP_NN_WEIGHTS));
    const teamA = [azumarill(2), medicham(2), skarmory(2)];
    const teamB = [lanturn(2), skarmory(2), medicham(2)];
    bot.loadTeams(teamA, teamB);
    const pool = [azumarill(2), medicham(2), skarmory(2), lanturn(2)];
    const d = wasmDecider(bot, { iters: 64, hidden: { pools: [pool, pool], guesses: 4 } });
    const res = simulateTeam(teamA, teamB, { recordFrames: false, deciders: [d, d] });
    expect(res.alive.some((n) => n === 0)).toBe(true);
  });

  it("hides the opponent's charged moves from the bot until they are thrown", async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    bot.loadNet(JSON.stringify(PVP_NN_WEIGHTS));
    // Side A's Azumarill only runs Hydro Pump; the bot (side B) knows the usual Ice Beam / Play Rough set.
    const odd = azumarill(2, true, { charged: [HYDRO_PUMP] });
    const teamA = [odd, medicham(2), skarmory(2)];
    const teamB = [lanturn(2), skarmory(2), medicham(2)];
    bot.loadTeams(teamA, teamB);
    const loads: string[][] = [];
    const spy = {
      ...bot,
      loadTeams: (a: Fighter[], b: Fighter[]) => {
        loads.push(a[0]!.charged.map((m) => m.id));
        bot.loadTeams(a, b);
      },
    };
    const pool = [azumarill(2), medicham(2), skarmory(2), lanturn(2)];
    const d = wasmDecider(spy, { iters: 32, hidden: { pools: [pool, pool], guesses: 2 } });
    const res = simulateTeam(teamA, teamB, { recordFrames: false, deciders: [undefined, d] });
    // Its first picture of Azumarill is the full usual moveset (even hiding single-moved count); Hydro Pump appears once thrown.
    expect(loads[0]).toEqual(['ICE_BEAM', 'PLAY_ROUGH']);
    const firstPump = res.events.findIndex((e) => e.kind === 'charged' && e.side === 0 && e.slot === 0 && e.move === 'HYDRO_PUMP');
    expect(firstPump).toBeGreaterThanOrEqual(0);
    expect(loads.some((l) => l.includes('HYDRO_PUMP'))).toBe(true);
  });

  it('never leaks opponent IVs, exact HP, off-meta moves, fast move before use, or same-turn input to the AI (0 cheat)', async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    bot.loadNet(JSON.stringify(PVP_NN_WEIGHTS));

    // Player runs a custom Attack-weighted, off-meta fast+charged Azumarill (not in pool, 1v1 live battle).
    const standardAzu = azumarill(2); // default stats (hp 184, Bubble + Ice Beam / Play Rough)
    const customAzu: Fighter = {
      ...standardAzu,
      atk: standardAzu.atk + 18,
      def: standardAzu.def - 15,
      cmpAtk: standardAzu.atk + 18,
      hp: 142,
      fast: INCINERATE,
      charged: [HYDRO_PUMP],
    };
    const opp = lanturn(2);

    const seenTeams: Fighter[][] = [];
    const seenStates: Int32Array[] = [];
    const pad3 = (t: Fighter[]): Fighter[] => [t[0]!, t[1] ?? t[0]!, t[2] ?? t[0]!];
    const spy: typeof bot = {
      ...bot,
      loadTeams: (a, b) => {
        seenTeams.push(a.map((f) => ({ ...f })));
        bot.loadTeams(pad3(a), pad3(b));
      },
      decide: (st, iters, wide, seed) => {
        seenStates.push(Int32Array.from(st));
        return bot.decide(st, iters, wide, seed);
      },
      decideHidden: (st, side, unseen, weights, iters, wide, seed, guesses) => {
        seenStates.push(Int32Array.from(st));
        return bot.decideHidden(st, side, unseen, weights, iters, wide, seed, guesses);
      },
    };
    spy.loadTeams([standardAzu], [opp]);
    seenTeams.length = 0;

    const ai = wasmDecider(spy, {
      iters: 32,
      seed: 42,
      hidden: { pools: [[], []], assumed: [[], [standardAzu]] },
    });
    const live = createLiveBattle([customAzu], [opp], { shields: [2, 2], seed: 42, aiDecider: ai });

    // Turn 0: player stays idle -> AI must see standard stats, standard HP (184, never 142), standard fast (BUBBLE), standard charged.
    live.step({ kind: 'idle' });
    expect(seenTeams.length).toBeGreaterThan(0);
    expect(seenTeams[0]![0]!.atk).toBe(standardAzu.atk);
    expect(seenTeams[0]![0]!.cmpAtk).toBe(standardAzu.cmpAtk);
    expect(seenTeams[0]![0]!.hp).toBe(standardAzu.hp);
    expect(seenTeams[0]![0]!.fast.id).toBe('BUBBLE');
    expect(seenTeams[0]![0]!.charged.map((m) => m.id)).toEqual(['ICE_BEAM', 'PLAY_ROUGH']);

    // Turn 1..6: player uses fast moves (INCINERATE) -> fast move reveals once started, charged + IVs/HP stay masked.
    for (let i = 0; i < 6; i++) {
      const snap = live.step({ kind: 'fast' });
      if (snap.pendingShield) live.answerShield(true);
    }
    expect(seenTeams.some((t) => t[0]!.fast.id === 'INCINERATE')).toBe(true);
    // Across EVERY single AI call: real custom atk, real custom hpMax (142), and unthrown HYDRO_PUMP are NEVER exposed.
    for (const t of seenTeams) {
      expect(t[0]!.atk).toBe(standardAzu.atk);
      expect(t[0]!.hp).toBe(standardAzu.hp);
      expect(t[0]!.charged.map((m) => m.id)).not.toContain('HYDRO_PUMP');
    }
    // Side 0 slot 0 hpMax sits at index 11 + 4 + 1 = 16 in wasmBattleState layout.
    for (const st of seenStates) {
      expect(st[16]).toBe(standardAzu.hp);
      expect(st[15]).toBeLessThanOrEqual(standardAzu.hp);
    }

    // Show 6 openMovesets: movesets are visible immediately while custom IVs/HP remain hidden.
    const show6Teams: Fighter[][] = [];
    const openStd: Fighter = { ...standardAzu, fast: INCINERATE, charged: [HYDRO_PUMP] };
    const spyOpen: typeof bot = {
      ...bot,
      loadTeams: (a, b) => {
        show6Teams.push(a.map((f) => ({ ...f })));
        bot.loadTeams(pad3(a), pad3(b));
      },
    };
    const aiOpen = wasmDecider(spyOpen, {
      iters: 16,
      seed: 7,
      hidden: { pools: [[], []], assumed: [[], [openStd]], openMovesets: true },
    });
    const liveOpen = createLiveBattle([customAzu], [opp], { shields: [2, 2], seed: 7, aiDecider: aiOpen });
    liveOpen.step({ kind: 'idle' });
    expect(show6Teams[0]![0]!.fast.id).toBe('INCINERATE');
    expect(show6Teams[0]![0]!.charged.map((m) => m.id)).toEqual(['HYDRO_PUMP']);
    expect(show6Teams[0]![0]!.atk).toBe(standardAzu.atk);
    expect(show6Teams[0]![0]!.hp).toBe(standardAzu.hp);
  });

  it('keeps pvpBot.wasm in step with the TypeScript engine (rebuild with pnpm rust:wasm after an engine change)', async () => {
    const fsName = 'node:fs';
    const fs = (await import(fsName)) as { readFileSync(u: URL): Uint8Array<ArrayBuffer> };
    const bot = await instantiatePvpBot(fs.readFileSync(new URL('./data/pvpBot.wasm', import.meta.url)));
    const pairs: [Fighter[], Fighter[]][] = [
      [[azumarill(2), medicham(2), skarmory(2)], [lanturn(2), skarmory(2), medicham(2)]],
      [[skarmory(2), lanturn(2), azumarill(2)], [medicham(2), azumarill(2), lanturn(2)]],
      [[medicham(2), skarmory(2), lanturn(2)], [azumarill(2), lanturn(2), skarmory(2)]],
    ];
    for (const [ta, tb] of pairs) {
      bot.loadTeams(ta, tb);
      for (let variant = 0; variant < 6; variant++) {
        const d = scriptedDecider(variant);
        const ts = simulateTeam(ta, tb, { shields: [2, 2], buffMode: 'guaranteed', deciders: [d, d] });
        const last = ts.frames[ts.frames.length - 1]!;
        const rust = bot.scripted(variant);
        expect({ v: variant, ...rust }).toEqual({
          v: variant,
          winner: ts.winner,
          turns: ts.turns,
          hp: [...last.roster[0], ...last.roster[1]].map((m) => m.hp),
          energy: [...last.roster[0], ...last.roster[1]].map((m) => m.energy),
          shieldsLeft: ts.shieldsLeft,
        });
      }
    }
  });

  it('supports 0-turn post-charged switch in simulateTeam and createLiveBattle (live GBL rule)', () => {
    // 1-turn Water Gun (4 dmg vs Fire) vs 2-turn Ember: after a Charged Move, switching in takes 0 turns so Water Gun
    // lands immediately on the switch turn; mid-battle (no preceding Charged Move), switching takes 1 turn.
    const wg = mv('WATER_GUN', 'water', 3, 0, 3, 1);
    const ember = mv('EMBER', 'fire', 7, 0, 7, 2);
    const cheapChg = mv('SURF', 'water', 40, 35, 0, 1);
    const leadA: Fighter = { ...azumarill(0), fast: ember, charged: [cheapChg], startEnergy: 35, hp: 100 };
    const benchA: Fighter = { ...azumarill(0), fast: wg, charged: [cheapChg], hp: 100 };
    const oppB: Fighter = { ...skarmory(1), types: ['fire', 'flying'], atk: 130, def: 120, cmpAtk: 130, fast: ember, charged: [cheapChg], hp: 100 };

    // Case 1: Throw Charged Move on turn 0, then switch immediately on the post-charged turn (afterCharged === true).
    let sawAfterCharged = false;
    const decPostCm: TeamDecider = {
      turn: (v, side) => {
        if (side === 0 && v.turn === 0) return { kind: 'charged', move: 0 };
        if (side === 0 && v.afterCharged) {
          sawAfterCharged = true;
          return { kind: 'switch', to: 1 };
        }
        return { kind: 'fast' };
      },
      shield: () => true,
      forced: (v, side) => v.tr[side].team.findIndex((m, i) => i !== v.tr[side].active && m.hp > 0),
    };
    const rPost = simulateTeam([leadA, benchA], [oppB], { shields: [0, 1], deciders: [decPostCm, { turn: () => ({ kind: 'fast' }), shield: () => true, forced: () => 0 }] });
    expect(sawAfterCharged).toBe(true);
    // Frame index 0: initial; Frame 1 (turn 1): shielded charged move (1 dmg -> oppB 99 HP); Frame 2 (turn 2): 0-turn switch + Water Gun lands!
    const fAfterSwitch = rPost.frames.find((f) => f.turn === 2)!;
    expect(fAfterSwitch.active[0]).toBe(1);
    expect(fAfterSwitch.hp[1]).toBeLessThan(99);

    // Case 2: Mid-battle switch on turn 0 (afterCharged === false) takes 1 full turn -> no Water Gun damage on turn 1.
    const decMid: TeamDecider = {
      turn: (v, side) => (side === 0 && v.turn === 0 ? { kind: 'switch', to: 1 } : { kind: 'fast' }),
      shield: () => false,
      forced: (v, side) => v.tr[side].team.findIndex((m, i) => i !== v.tr[side].active && m.hp > 0),
    };
    const rMid = simulateTeam([leadA, benchA], [oppB], { shields: [0, 0], deciders: [decMid, { turn: () => ({ kind: 'fast' }), shield: () => false, forced: () => 0 }] });
    const fMidSwitch = rMid.frames.find((f) => f.turn === 1)!;
    expect(fMidSwitch.active[0]).toBe(1);
    expect(fMidSwitch.hp[1]).toBe(100);

    // Case 3: Interactive createLiveBattle also honors 0-turn switch right after a Charged Move.
    const live = createLiveBattle([leadA, benchA], [oppB], { shields: [0, 1] });
    let snap = live.step({ kind: 'charged', index: 0 });
    expect(snap.frame.hp[1]).toBe(99); // Shielded (1 dmg)
    snap = live.step({ kind: 'switch', toIndex: 1 });
    expect(snap.frame.active[0]).toBe(1);
    expect(snap.frame.hp[1]).toBeLessThan(99); // Water Gun landed on the 0-turn switch!
  });

  it('tracks the real-time 270 s (540-tick) battle clock with +20 ticks (10 s) per charged move in 1v1 and 3v3', () => {
    expect(MAX_BATTLE_TURNS).toBe(540);
    expect(CHARGED_ANIM_TICKS).toBe(19);
    // Tanky low-damage mirror with cheap Charged Moves: reaches 270 s timeout via Charged Move animations well before 540 discrete turns.
    const tickle = mv('SPLASH_FAST', 'water', 0, 0, 10, 1);
    const poke = mv('STRUGGLE_TEST', 'water', 1, 35, 0, 1);
    const tank: Fighter = {
      ...azumarill(2),
      atk: 10,
      def: 500,
      cmpAtk: 10,
      hp: 2000,
      fast: tickle,
      charged: [poke],
      strategy: 'straight',
      bait: false,
    };
    const r1 = simulate(tank, tank);
    expect(r1.clock).toBeGreaterThanOrEqual(MAX_BATTLE_TURNS);
    expect(r1.turns).toBeLessThan(MAX_BATTLE_TURNS);
    const chargedCount1 = r1.events.filter((e) => e.kind === 'charged').length;
    expect(chargedCount1).toBeGreaterThan(10);
    // Every Charged Move adds CHARGED_ANIM_TICKS (19) extra ticks on top of the 1 discrete turn (+20 total = 10.0 s).
    expect(r1.clock).toBe(r1.turns + chargedCount1 * CHARGED_ANIM_TICKS);

    const r3 = simulateTeam([tank], [tank], { shields: [2, 2] });
    expect(r3.clock).toBeGreaterThanOrEqual(MAX_BATTLE_TURNS);
    expect(r3.turns).toBeLessThan(MAX_BATTLE_TURNS);
    const chargedCount3 = r3.events.filter((e) => e.kind === 'charged').length;
    expect(r3.clock).toBe(r3.turns + chargedCount3 * CHARGED_ANIM_TICKS);
  });

  it('draws Show 6 lines in their equilibrium proportions', () => {
    const mix = [
      { line: [0, 1, 2] as [number, number, number], probPct: 75, winPct: 50 },
      { line: [3, 4, 5] as [number, number, number], probPct: 25, winPct: 50 },
    ];
    expect(drawShow6Line(mix, () => 0.5)).toEqual([0, 1, 2]);
    expect(drawShow6Line(mix, () => 0.9)).toEqual([3, 4, 5]);
    expect(drawShow6Line([])).toBeNull();
  });
});

describe('Mega Evolutions (GBL Mega Edition)', () => {
  const plus: PvpokeMove = { moveId: 'OUTRAGE_PLUS', name: 'Outrage+', type: 'dragon', power: 80, energy: 50, energyGain: 0, isMegaMove: true };
  const fast: PvpokeMove = { moveId: 'DRAGON_BREATH', name: 'Dragon Breath', type: 'dragon', power: 4, energy: 0, energyGain: 3, turns: 1 };
  const species = (tags: string[]): PvpokeSpecies => ({
    speciesId: 'dragonite_mega',
    speciesName: 'Dragonite (Mega)',
    dex: 149,
    types: ['dragon', 'flying'],
    baseStats: { atk: 299, def: 255, hp: 209 },
    fastMoves: ['DRAGON_BREATH'],
    chargedMoves: [],
    extraChargedMoves: ['OUTRAGE_PLUS'],
    tags,
  });

  it('a Super Mega hits ×1.3 with its "+" move, a non-Mega using the same move does not', () => {
    expect(megaLevelOf({ tags: ['mega', 'supermega'] })).toBe(4);
    expect(megaLevelOf({ tags: ['mega'] })).toBe(3);
    expect(megaLevelOf({ tags: ['shadow'] })).toBe(0);
    expect(toBattleMove(plus, false, 4).megaMult).toBe(MEGA_BONUS[3]);
    expect(toBattleMove(plus, false, 0).megaMult).toBeUndefined();

    const cpm = Array.from({ length: 51 }, (_, i) => 0.5 + i * 0.007);
    const build = (tags: string[]) =>
      buildFighter({
        species: species(tags),
        byId: new Map(),
        moves: new Map([plus, fast].map((m) => [m.moveId, m])),
        cpm,
        iv: { atk: 15, def: 15, sta: 15 },
        level: 20,
        fast: 'DRAGON_BREATH',
        charged: ['OUTRAGE_PLUS'],
        shields: 0,
        bait: false,
      })!;
    const mega = build(['mega', 'supermega']);
    const plain = build([]);
    const target = { def: 150, types: ['normal'] as ['normal'] };
    const hit = (f: typeof mega) => damage(f, 0, target, 0, f.charged[0]!);
    expect(hit(mega)).toBeGreaterThan(hit(plain));
    expect(hit(mega) - 1).toBeCloseTo((hit(plain) - 1) * 1.3, -1);
  });

  it('a Super Mega may reach level 52 under a CP cap', () => {
    const cpm = Array.from({ length: 51 }, (_, i) => 0.1 + i * 0.0145);
    // A species too weak to reach 1500 CP even at the top: it stops at its highest level.
    const weak: PvpokeSpecies = { ...species(['mega', 'supermega']), baseStats: { atk: 60, def: 60, hp: 60 } };
    expect(defaultIvs(weak, 1500, cpm)[0]).toBe(52);
    expect(defaultIvs({ ...weak, tags: ['mega'] }, 1500, cpm)[0]).toBe(50);
  });
});

