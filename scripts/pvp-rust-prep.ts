/**
 * Exports exact TypeScript-built Top-N fighters (via `@mydexpogo/shared` `buildFighter()`)
 * and 900+ ground-truth 1v1 parity fixtures (including all 5 in-battle form changers)
 * into compact zero-dep TSV files consumed by `tools/pvp-rust/`.
 *
 * Usage:
 *   pnpm --filter @mydexpogo/api exec tsx ../../scripts/pvp-rust-prep.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildFighter,
  damage,
  defaultIvs,
  megaLevelOf,
  rustLeagueRow,
  scriptedDecider,
  simulate,
  simulateTeam,
  type BattleMove,
  type Fighter,
  type PvpokeMove,
  type PvpokeSpecies,
} from '../packages/shared/src/index.js';

const BASE = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data';
const CACHE_DIR = join(tmpdir(), 'mydexpogo-pvpoke-bench');
const OUT_DIR = join(tmpdir(), 'mydexpogo-pvp-rust');

const DEFAULT_CPM = [
  0.094, 0.16639787, 0.21573247, 0.25572005, 0.29024988, 0.3210876, 0.34921268, 0.3752356, 0.39956728, 0.4225,
  0.44310755, 0.4627984, 0.48168495, 0.49985844, 0.51739395, 0.5343543, 0.5507927, 0.5667545, 0.5822789, 0.5974,
  0.6121573, 0.6265671, 0.64065295, 0.65443563, 0.667934, 0.6811649, 0.69414365, 0.7068842, 0.7193991, 0.7317,
  0.7377695, 0.74378943, 0.74976104, 0.7556855, 0.76156384, 0.76739717, 0.7731865, 0.77893275, 0.784637, 0.7903,
  0.7953, 0.8003, 0.8053, 0.8103, 0.8153, 0.8203, 0.8253, 0.8303, 0.8353, 0.8403, 0.8453,
];

interface RankEntry {
  speciesId: string;
  speciesName: string;
  score: number;
  moveset: string[];
  /** How often PvPoke's own simulations use each move (not players' usage). */
  moves?: { chargedMoves?: { moveId: string; uses: number }[] };
}

/** Species whose moves drive a form change: they keep their one recommended moveset. */
const FORM_CHANGERS = /^(mimikyu|cramorant|aegislash|morpeko|minior)/;

/**
 * Other charged-move pairs a player may run: pairs of the three charged moves PvPoke's simulations use most (each at
 * least 40 % as often as the top one), the recommended pair excepted, at most two. None for Megas and form changers.
 */
function alternativePairs(entry: RankEntry, mega: boolean): string[][] {
  if (mega || FORM_CHANGERS.test(entry.speciesId)) return [];
  const uses = (entry.moves?.chargedMoves ?? []).filter((m) => m.uses > 0).sort((a, b) => b.uses - a.uses);
  if (uses.length < 2) return [];
  const top = uses.slice(0, 3).filter((m) => m.uses >= 0.4 * uses[0]!.uses).map((m) => m.moveId);
  const rec = new Set(entry.moveset.slice(1, 3));
  const out: string[][] = [];
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const pair = [top[i]!, top[j]!];
      if (!pair.every((m) => rec.has(m))) out.push(pair);
    }
  }
  return out.slice(0, 2);
}

/** Share of a species' draws that keep its recommended moveset when it has alternatives. */
const RECOMMENDED_SHARE = 0.6;

function loadCpm(): number[] {
  for (const rel of ['packages/data/dist/pokedex.json', '../../packages/data/dist/pokedex.json']) {
    const p = join(process.cwd(), rel);
    if (existsSync(p)) {
      try {
        const j = JSON.parse(readFileSync(p, 'utf8')) as { pvp?: { cpm?: number[] } };
        if (j.pvp?.cpm?.length) return j.pvp.cpm;
      } catch {
        // Fallback below.
      }
    }
  }
  return DEFAULT_CPM;
}

async function getJson<T>(rel: string, fresh: boolean): Promise<T> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const cf = join(CACHE_DIR, rel.replace(/[^a-zA-Z0-9._-]+/g, '_'));
  if (!fresh && existsSync(cf)) return JSON.parse(readFileSync(cf, 'utf8')) as T;
  const res = await fetch(`${BASE}/${rel}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${rel}`);
  const txt = await res.text();
  writeFileSync(cf, txt, 'utf8');
  return JSON.parse(txt) as T;
}

const LEAGUES = [
  { id: 'great', cp: 1500 },
  { id: 'ultra', cp: 2500 },
  { id: 'master', cp: 10000 },
] as const;

async function main() {
  const fresh = process.argv.includes('--fresh');
  const topArg = process.argv.find((a) => a.startsWith('--top='));
  const minScoreArg = process.argv.find((a) => a.startsWith('--min-score='));
  const topN = Math.max(20, Math.min(1200, Number(topArg?.split('=')[1]) || 300));
  const minScore = minScoreArg ? Number(minScoreArg.split('=')[1]) || 0 : 0;
  mkdirSync(OUT_DIR, { recursive: true });
  const cpm = loadCpm();

  const [speciesList, moveList] = await Promise.all([
    getJson<PvpokeSpecies[]>('gamemaster/pokemon.json', fresh),
    getJson<PvpokeMove[]>('gamemaster/moves.json', fresh),
  ]);
  const byId = new Map(speciesList.map((s) => [s.speciesId, s]));
  const moves = new Map(moveList.map((m) => [m.moveId, m]));

  // The open leagues, then their GBL "Mega Edition" (PvPoke's `mega` cup: Mega Evolutions allowed), in their own
  // files (`league-1500-mega.tsv`…) so the open leagues' files never change meaning.
  const LEAGUES = [
    { id: 'great', cp: 1500, cup: 'all', defaultPool: 500 },
    { id: 'ultra', cp: 2500, cup: 'all', defaultPool: 450 },
    { id: 'master', cp: 10000, cup: 'all', defaultPool: 200 },
    { id: 'great_mega', cp: 1500, cup: 'mega', defaultPool: 500 },
    { id: 'ultra_mega', cp: 2500, cup: 'mega', defaultPool: 450 },
    { id: 'master_mega', cp: 10000, cup: 'mega', defaultPool: 200 },
  ] as const;
  const suffix = (lg: (typeof LEAGUES)[number]) => (lg.cup === 'all' ? `${lg.cp}` : `${lg.cp}-${lg.cup}`);

  for (const lg of LEAGUES) {
    const rankings = await getJson<RankEntry[]>(`rankings/${lg.cup}/overall/rankings-${lg.cp}.json`, fresh);
    const limit = topArg ? topN : lg.defaultPool;
    const filtered = minScore > 0 ? rankings.filter((r) => r.score >= minScore) : rankings;
    const chosen = filtered.slice(0, limit);
    const chosenIds = new Set(chosen.map((r) => r.speciesId));

    // Ensure all 5 form-changing species appear in Great League extra rows (with rank > topN if outside Top 60)
    // so Rust differential parity tests 5/5 form mechanics automatically!
    const extraFormIds = lg.id === 'great' ? ['mimikyu', 'cramorant', 'aegislash_shield', 'morpeko_full_belly', 'minior_core'] : [];
    const extras: { entry: RankEntry; rank: number }[] = [];
    for (const id of extraFormIds) {
      if (chosenIds.has(id)) continue;
      const rIdx = rankings.findIndex((r) => r.speciesId === id);
      if (rIdx >= 0) extras.push({ entry: rankings[rIdx]!, rank: rIdx + 1 });
      else {
        const sp = byId.get(id);
        if (sp && sp.fastMoves.length && sp.chargedMoves.length) {
          extras.push({
            entry: { speciesId: id, speciesName: sp.speciesName, score: 0, moveset: [sp.fastMoves[0]!, ...sp.chargedMoves.slice(0, 2)] },
            rank: 999,
          });
        }
      }
    }

    const builtRows: { idx: number; id: string; rank: number; score: number; fighter: Fighter; isMeta: boolean; entry: RankEntry }[] = [];
    const fighterLines: string[] = [];

    const pushRow = (entry: RankEntry, rank: number, isMeta: boolean) => {
      const sp = byId.get(entry.speciesId);
      if (!sp || !entry.moveset.length) return;
      const [lv, ia, id, is] = defaultIvs(sp, lg.cp, cpm);
      const f = buildFighter({
        species: sp,
        byId,
        moves,
        cpm,
        iv: { atk: ia, def: id, sta: is },
        level: lv,
        fast: entry.moveset[0]!,
        // A Super Mega's "+" move comes third in PvPoke's moveset.
        charged: entry.moveset.slice(1, megaLevelOf(sp) > 0 ? 4 : 3),
        shields: 1,
        bait: true,
        strategy: 'optimal',
      });
      if (!f) return;
      const idx = builtRows.length;
      builtRows.push({ idx, id: entry.speciesId, rank, score: entry.score, fighter: f, isMeta, entry });
      fighterLines.push(rustLeagueRow(f, { idx, id: entry.speciesId, dex: sp.dex, rank, score: entry.score, isMeta }));
    };

    for (let i = 0; i < chosen.length; i++) pushRow(chosen[i]!, i + 1, true);
    for (const ex of extras) pushRow(ex.entry, ex.rank, false);

    // Moveset variants (two extra columns on every row: the species' base row, and this moveset's share of its draws).
    // Variant rows come last, outside `builtRows`, so parity fixtures keep their indices.
    const variantLines: string[] = [];
    let variantCount = 0;
    builtRows.forEach((row, i) => {
      const sp = byId.get(row.id)!;
      const pairs = row.isMeta ? alternativePairs(row.entry, megaLevelOf(sp) > 0) : [];
      fighterLines[i] += `\t${i}\t${pairs.length ? RECOMMENDED_SHARE : 1}`;
      for (const pair of pairs) {
        const [lv, ia, id, is] = defaultIvs(sp, lg.cp, cpm);
        const f = buildFighter({
          species: sp,
          byId,
          moves,
          cpm,
          iv: { atk: ia, def: id, sta: is },
          level: lv,
          fast: row.fighter.fast.id,
          charged: pair,
          shields: 1,
          bait: true,
          strategy: 'optimal',
        });
        if (!f) continue;
        const idx = builtRows.length + variantLines.length;
        const share = (1 - RECOMMENDED_SHARE) / pairs.length;
        variantLines.push(`${rustLeagueRow(f, { idx, id: row.id, dex: sp.dex, rank: row.rank, score: row.score, isMeta: false })}\t${i}\t${share}`);
        variantCount++;
      }
    });
    fighterLines.push(...variantLines);

    writeFileSync(join(OUT_DIR, `league-${suffix(lg)}.tsv`), fighterLines.join('\n') + '\n', 'utf8');

    // Generate 300 deterministic 1v1 parity fixtures across 0-0, 1-1, 2-2 + all form changers!
    const parityLines: string[] = [];
    const seen = new Set<string>();
    const addPair = (ai: number, bi: number, sa: number, sb: number, strat: 'optimal' | 'straight') => {
      const key = `${ai}:${bi}:${sa}:${sb}:${strat}`;
      if (seen.has(key)) return;
      seen.add(key);
      const a = builtRows[ai]!.fighter;
      const b = builtRows[bi]!.fighter;
      const fa: Fighter = { ...a, shields: sa, strategy: strat, bait: strat !== 'straight' };
      const fb: Fighter = { ...b, shields: sb, strategy: strat, bait: strat !== 'straight' };
      const res = simulate(fa, fb, { buffMode: 'guaranteed', recordFrames: false });
      const fdA = damage(fa, 0, fb, 0, fa.fast);
      const fdB = damage(fb, 0, fa, 0, fb.fast);
      const cdA = damage(fa, 0, fb, 0, fa.charged[0]!);
      const cdB = damage(fb, 0, fa, 0, fb.charged[0]!);
      parityLines.push(
        [
          ai,
          bi,
          sa,
          sb,
          strat === 'optimal' ? 1 : 0,
          fdA,
          fdB,
          cdA,
          cdB,
          res.winner === null ? -1 : res.winner,
          res.rating[0],
          res.hp[0],
          res.hp[1],
          res.energy[0],
          res.energy[1],
          res.shieldsUsed[0],
          res.shieldsUsed[1],
          res.turns,
        ].join('\t'),
      );
    };

    // Spread deterministic pairs across Top 40 for 0-0, 1-1, 2-2 in straight & optimal!
    const pool = Math.min(40, builtRows.length);
    let seed = lg.cp * 17 + 13 + (lg.cup === 'all' ? 0 : 7);
    const nextInt = (mod: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % mod;
    };
    while (parityLines.length < 300) {
      const ai = nextInt(pool);
      const bi = nextInt(pool);
      if (ai === bi) continue;
      const sa = parityLines.length % 3;
      const sb = Math.floor(parityLines.length / 3) % 3;
      const strat = parityLines.length % 2 === 0 ? 'optimal' : 'straight';
      addPair(ai, bi, sa, sb, strat);
    }
    // Every Mega with a "+" move against the Top 4 at 0-0 and 1-1: the Mega damage bonus must match bit for bit.
    for (const row of builtRows) {
      if (row.fighter.charged.some((m) => m.megaMult)) {
        for (let opp = 0; opp < Math.min(4, builtRows.length); opp++) {
          if (opp === row.idx) continue;
          addPair(row.idx, opp, 0, 0, 'optimal');
          addPair(row.idx, opp, 1, 1, 'optimal');
        }
      }
    }
    // Always add all 5 form-changing species explicitly vs Top 4 meta across 0-0 & 1-1!
    for (const row of builtRows) {
      if (row.fighter.forms && row.fighter.form) {
        for (let opp = 0; opp < Math.min(4, builtRows.length); opp++) {
          if (opp === row.idx) continue;
          addPair(row.idx, opp, 0, 0, 'optimal');
          addPair(row.idx, opp, 1, 1, 'optimal');
          addPair(opp, row.idx, 1, 1, 'optimal');
        }
      }
    }

    writeFileSync(join(OUT_DIR, `parity-${suffix(lg)}.tsv`), parityLines.join('\n') + '\n', 'utf8');

    // 3v3 parity: both engines play the same fixed, engine-independent strategy and must end the same.
    // Variant 0 never shields, 1 always shields, 2 also swaps to its first living bench on turn 10, 3 also throws its
    // last charged move it can afford (not the first) and swaps again on turn 120 (after the 45 s cooldown).
    const scripted = scriptedDecider;
    const teamLines: string[] = [];
    const tpool = Math.min(60, builtRows.length);
    for (let k = 0; k < 250; k++) {
      const pick = () => {
        const out: number[] = [];
        while (out.length < 3) {
          const x = nextInt(tpool);
          if (!out.includes(x)) out.push(x);
        }
        return out;
      };
      const ta = pick();
      const tb = pick();
      const variant = k % 6;
      const policy = scripted(variant);
      const res = simulateTeam(
        ta.map((i) => builtRows[i]!.fighter),
        tb.map((i) => builtRows[i]!.fighter),
        { shields: [2, 2], buffMode: 'guaranteed', recordFrames: true, deciders: [policy, policy] },
      );
      const last = res.frames[res.frames.length - 1]!;
      teamLines.push(
        [
          ta.join(','),
          tb.join(','),
          variant,
          res.winner ?? -1,
          res.turns,
          [...last.roster[0], ...last.roster[1]].map((m) => m.hp).join(','),
          [...last.roster[0], ...last.roster[1]].map((m) => m.energy).join(','),
          res.shieldsLeft.join(','),
        ].join('\t'),
      );
    }
    writeFileSync(join(OUT_DIR, `parity3v3-${suffix(lg)}.tsv`), teamLines.join('\n') + '\n', 'utf8');
    console.log(
      `[${lg.id}] exported ${builtRows.length} fighters (${builtRows.filter((r) => r.isMeta).length} meta) + ${variantCount} moveset variants + ${parityLines.length} parity fixtures -> ${OUT_DIR}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
