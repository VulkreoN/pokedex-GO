/**
 * Automated accuracy benchmark comparing MyDexPoGo's battle engine against PvPoke's
 * published Top-N matchup & counter ratings across Great (1500), Ultra (2500), and Master (∞).
 *
 * Usage:
 *   pnpm bench:pvpoke
 *   pnpm bench:pvpoke -- --top=30 --league=great --fresh
 *   SPECIES=skeledirge,magcargo pnpm bench:pvpoke -- --league=great   (those species' published matchups, mean gap per species)
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildFighter,
  defaultIvs,
  simulate,
  type BattleStrategy,
  type PvpokeMove,
  type PvpokeSpecies,
} from '../packages/shared/src/index.js';

const BASE = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data';
const CACHE_DIR = join(tmpdir(), 'mydexpogo-pvpoke-bench');
const CACHE_TTL_MS = 6 * 3600 * 1000;

const DEFAULT_CPM = [
  0.094, 0.16639787, 0.21573247, 0.25572005, 0.29024988, 0.3210876, 0.34921268, 0.3752356, 0.39956728, 0.4225,
  0.44310755, 0.4627984, 0.48168495, 0.49985844, 0.51739395, 0.5343543, 0.5507927, 0.5667545, 0.5822789, 0.5974,
  0.6121573, 0.6265671, 0.64065295, 0.65443563, 0.667934, 0.6811649, 0.69414365, 0.7068842, 0.7193991, 0.7317,
  0.7377695, 0.74378943, 0.74976104, 0.7556855, 0.76156384, 0.76739717, 0.7731865, 0.77893275, 0.784637, 0.7903,
  0.7953, 0.8003, 0.8053, 0.8103, 0.8153, 0.8203, 0.8253, 0.8303, 0.8353, 0.8403, 0.8453,
];

interface PvPokeRankingEntry {
  speciesId: string;
  speciesName: string;
  rating: number;
  score: number;
  moveset: string[];
  matchups?: { opponent: string; rating: number; opRating?: number }[];
  counters?: { opponent: string; rating: number; opRating?: number }[];
}

interface Discrepancy {
  a: string;
  b: string;
  movesA: string;
  movesB: string;
  pvpoke: number;
  ours: number;
  diff: number;
}

const LEAGUES = [
  { id: 'great', label: 'Great (1500)', cp: 1500 },
  { id: 'ultra', label: 'Ultra (2500)', cp: 2500 },
  { id: 'master', label: 'Master (∞)', cp: 10000 },
] as const;

function loadCpm(): number[] {
  const localDataset = join(process.cwd(), 'packages/data/dist/pokedex.json');
  const rootDataset = join(process.cwd(), '../../packages/data/dist/pokedex.json');
  const path = existsSync(localDataset) ? localDataset : existsSync(rootDataset) ? rootDataset : null;
  if (path) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as { pvp?: { cpm?: number[] } };
      if (parsed.pvp?.cpm?.length) return parsed.pvp.cpm;
    } catch {
      // Fall through to embedded table.
    }
  }
  return DEFAULT_CPM;
}

async function fetchJson<T>(relPath: string, fresh: boolean): Promise<T> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = join(CACHE_DIR, relPath.replace(/[^a-zA-Z0-9._-]+/g, '_'));
  if (!fresh && existsSync(cacheFile)) {
    const age = Date.now() - statSync(cacheFile).mtimeMs;
    if (age < CACHE_TTL_MS) {
      return JSON.parse(readFileSync(cacheFile, 'utf8')) as T;
    }
  }
  const url = `${BASE}/${relPath}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const text = await res.text();
  writeFileSync(cacheFile, text, 'utf8');
  return JSON.parse(text) as T;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = xs[i]! - mx;
    const vy = ys[i]! - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

function outcomeOf(rating: number): -1 | 0 | 1 {
  return rating > 500 ? 1 : rating < 500 ? -1 : 0;
}

async function main() {
  const args = process.argv.slice(2);
  const fresh = args.includes('--fresh');
  const allShields = args.includes('--all-shields');
  const topArg = args.find((a) => a.startsWith('--top='));
  const leagueArg = args.find((a) => a.startsWith('--league='));
  const catArg = args.find((a) => a.startsWith('--category='));
  const topN = Math.max(5, Math.min(100, Number(topArg?.split('=')[1]) || 30));
  const leagueFilter = leagueArg?.split('=')[1] ?? 'all';
  // PvPoke JSON categories: `closers` publishes 0-0 shield Battle Ratings; `overall` (and `leads`) publish 1-1 shield Battle Ratings.
  const scenarios: { category: string; shields: number; label: string }[] = allShields
    ? [
        { category: 'closers', shields: 0, label: '0-0 (closers)' },
        { category: 'overall', shields: 1, label: '1-1 (overall)' },
      ]
    : [
        {
          category: catArg?.split('=')[1] ?? 'overall',
          shields: catArg?.endsWith('closers') ? 0 : 1,
          label: catArg?.endsWith('closers') ? '0-0 (closers)' : `1-1 (${catArg?.split('=')[1] ?? 'overall'})`,
        },
      ];
  const cpm = loadCpm();

  console.log(`Loading PvPoke gamemaster (top=${topN}, scenarios=${scenarios.map((s) => s.label).join(', ')}${fresh ? ', fresh' : ''})…`);
  const [speciesList, moveList] = await Promise.all([
    fetchJson<PvpokeSpecies[]>('gamemaster/pokemon.json', fresh),
    fetchJson<PvpokeMove[]>('gamemaster/moves.json', fresh),
  ]);
  const byId = new Map(speciesList.map((s) => [s.speciesId, s]));
  const moves = new Map(moveList.map((m) => [m.moveId, m]));

  const selected = LEAGUES.filter((l) => leagueFilter === 'all' || l.id === leagueFilter);
  const strategies: BattleStrategy[] = ['optimal', 'bait', 'straight'];
  const totals = new Map<BattleStrategy, { n: number; agree: number; absErr: number }>(
    strategies.map((s) => [s, { n: 0, agree: 0, absErr: 0 }]),
  );

  for (const sc of scenarios) {
  for (const lg of selected) {
    const rankings = await fetchJson<PvPokeRankingEntry[]>(`rankings/all/${sc.category}/rankings-${lg.cp}.json`, fresh);
    const rankById = new Map(rankings.map((r) => [r.speciesId, r]));
    const want = (process.env.SPECIES ?? '').split(',').filter(Boolean);
    const top = want.length ? rankings.filter((r) => want.includes(r.speciesId)) : rankings.slice(0, topN);

    // Deduplicate oriented pairs (a, b) published in Top-N matchups & counters.
    const pairs = new Map<string, { a: PvPokeRankingEntry; b: PvPokeRankingEntry; pvpoke: number }>();
    for (const entry of top) {
      for (const m of [...(entry.matchups ?? []), ...(entry.counters ?? [])]) {
        const opp = rankById.get(m.opponent);
        if (!opp) continue;
        const key = `${entry.speciesId}__${opp.speciesId}`;
        if (!pairs.has(key)) pairs.set(key, { a: entry, b: opp, pvpoke: m.rating });
      }
    }

    console.log(`\n=== ${lg.label} · ${sc.label} — ${pairs.size} published matchups from Top ${topN} ===`);
    const topDiffs: Discrepancy[] = [];

    for (const strat of strategies) {
      const xs: number[] = [];
      const ys: number[] = [];
      const errs: number[] = [];
      let agree = 0;
      let nonDrawTotal = 0;
      let nonDrawAgree = 0;
      let flipsGt30 = 0;

      for (const { a, b, pvpoke } of pairs.values()) {
        const spA = byId.get(a.speciesId);
        const spB = byId.get(b.speciesId);
        if (!spA || !spB || !a.moveset.length || !b.moveset.length) continue;
        const [la, ia, da, sa] = defaultIvs(spA, lg.cp, cpm);
        const [lb, ib, db, sb] = defaultIvs(spB, lg.cp, cpm);
        const fA = buildFighter({
          species: spA,
          byId,
          moves,
          cpm,
          iv: { atk: ia, def: da, sta: sa },
          level: la,
          fast: a.moveset[0]!,
          charged: a.moveset.slice(1),
          shields: sc.shields,
          bait: strat !== 'straight',
          strategy: strat,
        });
        const fB = buildFighter({
          species: spB,
          byId,
          moves,
          cpm,
          iv: { atk: ib, def: db, sta: sb },
          level: lb,
          fast: b.moveset[0]!,
          charged: b.moveset.slice(1),
          shields: sc.shields,
          bait: strat !== 'straight',
          strategy: strat,
        });
        if (!fA || !fB) continue;

        const res = simulate(fA, fB, { buffMode: 'guaranteed', recordFrames: false });
        const ours = res.rating[0];
        const err = Math.abs(ours - pvpoke);
        xs.push(pvpoke);
        ys.push(ours);
        errs.push(err);
        if (outcomeOf(ours) === outcomeOf(pvpoke)) agree++;
        if (pvpoke !== 500) {
          nonDrawTotal++;
          if (outcomeOf(ours) === outcomeOf(pvpoke)) nonDrawAgree++;
          else if (Math.abs(pvpoke - 500) >= 30) flipsGt30++;
        }
        if (strat === 'optimal') {
          topDiffs.push({
            a: a.speciesId,
            b: b.speciesId,
            movesA: a.moveset.join('/'),
            movesB: b.moveset.join('/'),
            pvpoke,
            ours,
            diff: ours - pvpoke,
          });
        }
      }

      errs.sort((x, y) => x - y);
      const n = errs.length;
      const mae = errs.reduce((sum, e) => sum + e, 0) / Math.max(1, n);
      const med = errs[Math.floor(n / 2)] ?? 0;
      const p90 = errs[Math.floor(n * 0.9)] ?? 0;
      const corr = pearson(xs, ys);
      const tot = totals.get(strat)!;
      tot.n += n;
      tot.agree += agree;
      tot.absErr += errs.reduce((sum, e) => sum + e, 0);

      console.log(
        `  ${strat.padEnd(8)} | n=${String(n).padStart(3)} | agree=${((100 * agree) / Math.max(1, n)).toFixed(1)}%` +
          ` (non-draw ${((100 * nonDrawAgree) / Math.max(1, nonDrawTotal)).toFixed(1)}%, clear flips=${flipsGt30})` +
          ` | MAE=${mae.toFixed(1)} | med=${med.toFixed(0)} | p90=${p90.toFixed(0)} | r=${corr.toFixed(3)}`,
      );
    }

    if (process.env.SPECIES) {
      // Mean signed gap per species (ours − PvPoke), from its own side of the matchup.
      const by = new Map<string, number[]>();
      for (const d of topDiffs) by.set(d.a, [...(by.get(d.a) ?? []), d.diff]);
      for (const [id, ds] of by) {
        const mean = ds.reduce((x, y) => x + y, 0) / ds.length;
        const wins = ds.length;
        console.log(`  ${id.padEnd(24)} matchups=${String(wins).padStart(3)} mean(ours − pvpoke)=${mean.toFixed(1).padStart(6)} rating`);
      }
    }
    if (!allShields) {
      topDiffs.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
      console.log('  Top 8 largest diffs (optimal vs PvPoke):');
      for (const d of topDiffs.slice(0, 8)) {
        const sign = d.diff > 0 ? `+${d.diff}` : `${d.diff}`;
        console.log(`    ${d.a.padEnd(24)} vs ${d.b.padEnd(24)} | pvpoke=${String(d.pvpoke).padStart(4)} ours=${String(d.ours).padStart(4)} (${sign})`);
      }
    }
  }
  }

  console.log('\n=== Overall Summary ===');
  for (const strat of strategies) {
    const t = totals.get(strat)!;
    console.log(
      `  ${strat.padEnd(8)} | n=${t.n} | agree=${((100 * t.agree) / Math.max(1, t.n)).toFixed(1)}% | MAE=${(t.absErr / Math.max(1, t.n)).toFixed(1)}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
