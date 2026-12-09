//! Self-consistent 3v3 meta simulation shared by `meta` (the published ranking) and `meta-check` (its reliability report).
//!
//! The opponents and teammates a Pokémon meets come from a field: Zipf over PvPoke's ranks, plus a uniform "spice"
//! floor so every Pokémon gets measured. Optional replicator rounds let winners take over the field before measuring;
//! in a zero-sum game that cycles instead of settling, and it surfaces whatever exploits the bot (Dec. 2026: Marowak,
//! Charjabug…), so it is a probe of the policy, off by default.
use std::thread;

use crate::engine::{SimState3, SpeciesSpec};
use crate::loader::SpeciesMeta;
use crate::mcts::{mcts_match, play_policy_match};
use crate::nn::ValueNet;
use crate::types::Rng;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum MetaInit {
    /// Zipf over PvPoke's ranks: a realistic first guess.
    Pvpoke,
    /// Every Pokémon equally likely: no outside opinion at all.
    Uniform,
}

#[derive(Clone, Copy)]
pub struct MetaConfig {
    /// Games of the final measuring batch.
    pub games: u64,
    /// Zipf exponent of the PvPoke-based first guess.
    pub zipf: f64,
    /// Share of draws made uniformly across the whole pool (keeps every Pokémon measured).
    pub spice: f64,
    /// Exploration noise of the battle policy (0 = always its best move).
    pub eps: f64,
    /// MCTS iterations per decision for both sides (0 = the fast 1-ply policy with `eps` noise).
    pub mcts: u32,
    /// Share of the MCTS leaf value taken from the net (the rest comes from a heuristic rollout).
    pub alpha: f64,
    pub seed: u64,
    pub init: MetaInit,
    /// Maximum replicator rounds before the final batch (0 = keep the first guess).
    pub rounds: usize,
    /// Games per replicator round.
    pub round_games: u64,
    /// Replicator strength: weight ×= (winrate / 50 %)^beta each round.
    pub beta: f64,
    /// Stop the rounds once the field moves less than this (total variation distance).
    pub tol: f64,
}

#[derive(Clone, Copy, Default)]
pub struct MonStat {
    pub games: u64,
    pub wins_x2: u64, // 2 per win, 1 per draw (exact integer math)
    pub rating_sum: u64,
    pub lead_games: u64,
    pub lead_wins_x2: u64,
    pub back_games: u64,
    pub back_wins_x2: u64,
}

impl MonStat {
    fn add(&mut self, o: &MonStat) {
        self.games += o.games;
        self.wins_x2 += o.wins_x2;
        self.rating_sum += o.rating_sum;
        self.lead_games += o.lead_games;
        self.lead_wins_x2 += o.lead_wins_x2;
        self.back_games += o.back_games;
        self.back_wins_x2 += o.back_wins_x2;
    }
    /// Raw winrate in % (draws count half).
    pub fn wr(&self) -> f64 {
        50.0 * self.wins_x2 as f64 / self.games.max(1) as f64
    }
}

pub struct MonRow {
    pub idx: usize,
    pub stat: MonStat,
    /// Winrate in %, pulled toward 50 % by a small prior so thinly measured Pokémon cannot top the list by luck.
    pub wr: f64,
    /// Half-width of the 95 % confidence interval of the raw winrate, in points.
    pub ci: f64,
    /// Share of the settled field (how often the meta draws it), in %.
    pub share: f64,
    /// Adjusted winrate in %: 50 + the win chance this Pokémon adds to a team in place of an average one, from a ridge
    /// regression of every result on both rosters. Teammates' and opponents' strength is factored out instead of
    /// averaged away, so it settles with far fewer games than the raw winrate.
    pub adj: f64,
    /// Same regression on the battle rating (0..1000) instead of win/loss, in rating points above an average Pokémon:
    /// a narrow win and a sweep no longer weigh the same, which carries more information per game.
    pub adj_rating: f64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum RankBy {
    /// Raw winrate shrunk toward 50 %.
    Winrate,
    /// Regression-adjusted winrate.
    Adjusted,
    /// Regression-adjusted battle rating.
    Rating,
}

/// Pool indices best first under one of the two estimators.
pub fn order(rows: &[MonRow], by: RankBy) -> Vec<usize> {
    let mut v: Vec<&MonRow> = rows.iter().collect();
    match by {
        RankBy::Winrate => v.sort_by(|a, b| b.wr.total_cmp(&a.wr).then_with(|| b.stat.rating_sum.cmp(&a.stat.rating_sum))),
        RankBy::Adjusted => v.sort_by(|a, b| b.adj.total_cmp(&a.adj).then_with(|| b.wr.total_cmp(&a.wr))),
        RankBy::Rating => v.sort_by(|a, b| b.adj_rating.total_cmp(&a.adj_rating).then_with(|| b.wr.total_cmp(&a.wr))),
    }
    v.into_iter().map(|r| r.idx).collect()
}

/// Ridge regression sufficient statistics: X'X (pool × pool) and X'y, x = +1 per Pokémon of side A, −1 per side B.
struct Ridge {
    xtx: Vec<f64>,
    xty: Vec<f64>,
    /// X'y with y = battle rating of side A, centred and scaled to −0.5..0.5.
    xty_r: Vec<f64>,
}

impl Ridge {
    fn new(pool: usize) -> Self {
        Ridge { xtx: vec![0.0; pool * pool], xty: vec![0.0; pool], xty_r: vec![0.0; pool] }
    }
    fn add_game(&mut self, pool: usize, ta: &[usize], tb: &[usize], y: f64, y_r: f64) {
        let mut xs: [(usize, f64); 6] = [(0, 0.0); 6];
        let mut n = 0;
        for (team, sign) in [(ta, 1.0), (tb, -1.0)] {
            for &i in team {
                if let Some(e) = xs[..n].iter_mut().find(|e| e.0 == i) {
                    e.1 += sign;
                } else {
                    xs[n] = (i, sign);
                    n += 1;
                }
            }
        }
        for &(i, xi) in &xs[..n] {
            if xi == 0.0 {
                continue;
            }
            self.xty[i] += xi * y;
            self.xty_r[i] += xi * y_r;
            for &(j, xj) in &xs[..n] {
                self.xtx[i * pool + j] += xi * xj;
            }
        }
    }
    fn merge(&mut self, o: &Ridge) {
        for (a, b) in self.xtx.iter_mut().zip(&o.xtx) {
            *a += b;
        }
        for (a, b) in self.xty.iter_mut().zip(&o.xty) {
            *a += b;
        }
        for (a, b) in self.xty_r.iter_mut().zip(&o.xty_r) {
            *a += b;
        }
    }
    /// Solves (X'X + λI) θ = X'y by Cholesky. The ridge also fixes the free offset (every game has 3 vs 3), so θ
    /// sums to ~0: θ = 0 is the average Pokémon of the pool.
    fn solve(&self, pool: usize, lambda: f64) -> [Vec<f64>; 2] {
        let mut l = self.xtx.clone();
        for i in 0..pool {
            l[i * pool + i] += lambda;
        }
        for j in 0..pool {
            let mut d = l[j * pool + j];
            for k in 0..j {
                d -= l[j * pool + k] * l[j * pool + k];
            }
            let d = d.max(1e-12).sqrt();
            l[j * pool + j] = d;
            for i in j + 1..pool {
                let mut v = l[i * pool + j];
                for k in 0..j {
                    v -= l[i * pool + k] * l[j * pool + k];
                }
                l[i * pool + j] = v / d;
            }
        }
        let back = |rhs: &[f64]| {
            let mut z = rhs.to_vec();
            for i in 0..pool {
                for k in 0..i {
                    z[i] -= l[i * pool + k] * z[k];
                }
                z[i] /= l[i * pool + i];
            }
            for i in (0..pool).rev() {
                for k in i + 1..pool {
                    z[i] -= l[k * pool + i] * z[k];
                }
                z[i] /= l[i * pool + i];
            }
            z
        };
        [back(&self.xty), back(&self.xty_r)]
    }
}

pub struct LeagueMeta {
    /// Sorted best first.
    pub rows: Vec<MonRow>,
    /// Pair synergy counts of the final batch (`pool * pool`): games and wins ×2.
    pub pair_g: Vec<u64>,
    pub pair_w: Vec<u64>,
    pub rounds_run: usize,
    /// How much the field still moved in the last round (total variation distance, 0..1).
    pub last_shift: f64,
}

/// Games of prior at 50 % in the ranking winrate.
const PRIOR_GAMES: f64 = 400.0;

pub fn zipf_weights(pool: usize, alpha: f64) -> Vec<f64> {
    let raw: Vec<f64> = (0..pool).map(|r| 1.0 / ((r as f64) + 7.0).powf(alpha)).collect();
    let sum: f64 = raw.iter().sum();
    raw.into_iter().map(|w| w / sum).collect()
}

/// Draws Pokémon from a weight vector mixed with a uniform floor.
pub struct Sampler {
    cdf: Vec<f64>,
}

impl Sampler {
    pub fn new(weights: &[f64], spice: f64) -> Self {
        let pool = weights.len();
        let sp = spice.clamp(0.0, 1.0);
        let sum: f64 = weights.iter().sum::<f64>().max(1e-12);
        let unif = 1.0 / pool.max(1) as f64;
        let mut acc = 0.0;
        let mut cdf: Vec<f64> = weights
            .iter()
            .map(|w| {
                acc += (1.0 - sp) * (w / sum) + sp * unif;
                acc
            })
            .collect();
        if let Some(last) = cdf.last_mut() {
            *last = 1.0;
        }
        Self { cdf }
    }

    #[inline(always)]
    fn draw(&self, rng: &mut Rng) -> usize {
        let u = rng.f64();
        self.cdf.partition_point(|&c| c < u).min(self.cdf.len() - 1)
    }

    /// An ordered Species-Clause-legal trio (`dex` unique across the 3 slots).
    pub fn sample_trio(&self, rng: &mut Rng, metas: &[SpeciesMeta]) -> [usize; 3] {
        let a = self.draw(rng);
        let mut b = self.draw(rng);
        while b == a || metas[b].dex == metas[a].dex {
            b = self.draw(rng);
        }
        let mut c = self.draw(rng);
        while c == a || c == b || metas[c].dex == metas[a].dex || metas[c].dex == metas[b].dex {
            c = self.draw(rng);
        }
        [a, b, c]
    }

    /// A Species-Clause-legal roster of six (Show 6).
    pub fn sample_roster(&self, rng: &mut Rng, metas: &[SpeciesMeta]) -> [usize; 6] {
        let mut r = [usize::MAX; 6];
        for k in 0..6 {
            let mut x = self.draw(rng);
            while r[..k].iter().any(|&y| y == x || metas[y].dex == metas[x].dex) {
                x = self.draw(rng);
            }
            r[k] = x;
        }
        r
    }
}

/// Plays `games` 3v3s from `sampler` on all cores; pair synergy counts only when `pairs`.
#[allow(clippy::too_many_arguments)]
fn play_batch(
    metas: &[SpeciesMeta],
    specs: &[SpeciesSpec],
    pool: usize,
    net: Option<&ValueNet>,
    sampler: &Sampler,
    games: u64,
    cfg: &MetaConfig,
    seed: u64,
    threads: usize,
    pairs: bool,
) -> (Vec<MonStat>, Vec<u64>, Vec<u64>, Ridge) {
    let per_thread = (games + threads as u64 - 1) / threads as u64;
    let partials: Vec<(Vec<MonStat>, Vec<u64>, Vec<u64>, Ridge)> = thread::scope(|s| {
        let mut hs = Vec::with_capacity(threads);
        for tid in 0..threads {
            hs.push(s.spawn(move || {
                // Team draws and battle randomness use separate streams: two policies measured with the same seed
                // meet exactly the same matchups, so their rankings differ only by how the battles are played.
                let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (tid as u64 * 104_729 + 17));
                let mut team_rng = Rng::new(seed.wrapping_mul(0xd1b5_4a32_d192_ed03) ^ (tid as u64 * 7_919 + 3));
                let mut stats = vec![MonStat::default(); pool];
                let psz = if pairs { pool * pool } else { 0 };
                let mut pg = vec![0u64; psz];
                let mut pw = vec![0u64; psz];
                let mut ridge = Ridge::new(if pairs { pool } else { 0 });
                let my_n = if tid == threads - 1 { games.saturating_sub(per_thread * tid as u64) } else { per_thread };
                for _ in 0..my_n {
                    let ta = sampler.sample_trio(&mut team_rng, metas);
                    let tb = sampler.sample_trio(&mut team_rng, metas);
                    let (w, r0) = if cfg.mcts > 0 {
                        mcts_match(specs, ta, tb, cfg.mcts, net, cfg.alpha, &mut rng)
                    } else {
                        let (w, r0, _, _) = play_policy_match(SimState3::new(specs, ta, tb, [2, 2]), specs, net, net, &mut rng, cfg.eps);
                        (w, r0)
                    };
                    let w0x2 = if w == 0 { 2 } else if w == 1 { 0 } else { 1 };
                    if pairs {
                        ridge.add_game(pool, &ta, &tb, w0x2 as f64 / 2.0 - 0.5, r0.clamp(0, 1000) as f64 / 1000.0 - 0.5);
                    }
                    let r0u = r0.clamp(0, 1000) as u64;
                    for (team, wx2, r) in [(ta, w0x2, r0u), (tb, 2 - w0x2, 1000 - r0u)] {
                        for (slot, &id) in team.iter().enumerate() {
                            let ms = &mut stats[id];
                            ms.games += 1;
                            ms.wins_x2 += wx2;
                            ms.rating_sum += r;
                            if slot == 0 {
                                ms.lead_games += 1;
                                ms.lead_wins_x2 += wx2;
                            } else {
                                ms.back_games += 1;
                                ms.back_wins_x2 += wx2;
                            }
                        }
                        if pairs {
                            for &(x, y) in &[(team[0], team[1]), (team[0], team[2]), (team[1], team[2])] {
                                pg[x * pool + y] += 1;
                                pw[x * pool + y] += wx2;
                                pg[y * pool + x] += 1;
                                pw[y * pool + x] += wx2;
                            }
                        }
                    }
                }
                (stats, pg, pw, ridge)
            }));
        }
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut stats = vec![MonStat::default(); pool];
    let psz = if pairs { pool * pool } else { 0 };
    let mut pg = vec![0u64; psz];
    let mut pw = vec![0u64; psz];
    let mut ridge = Ridge::new(if pairs { pool } else { 0 });
    for (ps, g, w, r) in partials {
        if pairs {
            ridge.merge(&r);
        }
        for i in 0..pool {
            stats[i].add(&ps[i]);
        }
        for k in 0..psz {
            pg[k] += g[k];
            pw[k] += w[k];
        }
    }
    (stats, pg, pw, ridge)
}

fn shrunk_wr(s: &MonStat) -> f64 {
    (50.0 * s.wins_x2 as f64 + 50.0 * PRIOR_GAMES) / (s.games as f64 + PRIOR_GAMES)
}

/// Runs the replicator rounds, then the final measuring batch, for one league.
pub fn run_league(
    metas: &[SpeciesMeta],
    specs: &[SpeciesSpec],
    net: Option<&ValueNet>,
    cfg: &MetaConfig,
    threads: usize,
    mut log: impl FnMut(&str),
) -> LeagueMeta {
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let mut w = match cfg.init {
        MetaInit::Pvpoke => zipf_weights(pool, cfg.zipf),
        MetaInit::Uniform => vec![1.0 / pool as f64; pool],
    };
    let mut rounds_run = 0;
    let mut last_shift = 0.0;
    for r in 0..cfg.rounds {
        let sampler = Sampler::new(&w, cfg.spice);
        let (stats, _, _, _) = play_batch(metas, specs, pool, net, &sampler, cfg.round_games, cfg, cfg.seed.wrapping_add(1 + r as u64), threads, false);
        let mut next: Vec<f64> = (0..pool).map(|i| w[i] * (shrunk_wr(&stats[i]) / 50.0).powf(cfg.beta)).collect();
        let sum: f64 = next.iter().sum();
        for x in &mut next {
            *x /= sum;
        }
        last_shift = 0.5 * next.iter().zip(&w).map(|(a, b)| (a - b).abs()).sum::<f64>();
        w = next;
        rounds_run = r + 1;
        log(&format!("    round {}: field moved {:.1} %", r + 1, last_shift * 100.0));
        if last_shift < cfg.tol {
            break;
        }
    }

    let sampler = Sampler::new(&w, cfg.spice);
    let (stats, pair_g, pair_w, ridge) = play_batch(metas, specs, pool, net, &sampler, cfg.games, cfg, cfg.seed.wrapping_add(10_007), threads, true);
    // λ = PRIOR_GAMES: the same pull toward average as the raw winrate's prior.
    let [theta, theta_r] = ridge.solve(pool, PRIOR_GAMES);
    let mut rows: Vec<MonRow> = (0..pool)
        .map(|i| {
            let s = stats[i];
            let p = s.wins_x2 as f64 / (2.0 * s.games.max(1) as f64);
            MonRow {
                idx: i,
                stat: s,
                wr: shrunk_wr(&s),
                ci: 196.0 * (p * (1.0 - p) / s.games.max(1) as f64).sqrt(),
                share: 100.0 * w[i],
                adj: 50.0 + 100.0 * theta[i],
                adj_rating: 1000.0 * theta_r[i],
            }
        })
        .collect();
    rows.sort_by(|a, b| b.wr.total_cmp(&a.wr).then_with(|| b.stat.rating_sum.cmp(&a.stat.rating_sum)));
    LeagueMeta { rows, pair_g, pair_w, rounds_run, last_shift }
}

/// Today's date (UTC) as YYYY-MM-DD, without any date crate.
pub fn today_utc() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Rank agreement of two rankings over the ids both contain (Spearman, -1..1).
pub fn spearman(a: &[usize], b: &[usize]) -> f64 {
    let pos_b: std::collections::HashMap<usize, usize> = b.iter().enumerate().map(|(r, &i)| (i, r)).collect();
    let common: Vec<(usize, usize)> = a.iter().enumerate().filter_map(|(r, i)| pos_b.get(i).map(|&rb| (r, rb))).collect();
    let n = common.len() as f64;
    if n < 3.0 {
        return 0.0;
    }
    // Re-rank inside the common set so gaps do not count.
    let mut ra: Vec<usize> = (0..common.len()).collect();
    ra.sort_by_key(|&k| common[k].0);
    let mut rb: Vec<usize> = (0..common.len()).collect();
    rb.sort_by_key(|&k| common[k].1);
    let mut rank_a = vec![0f64; common.len()];
    let mut rank_b = vec![0f64; common.len()];
    for (r, &k) in ra.iter().enumerate() {
        rank_a[k] = r as f64;
    }
    for (r, &k) in rb.iter().enumerate() {
        rank_b[k] = r as f64;
    }
    let d2: f64 = rank_a.iter().zip(&rank_b).map(|(x, y)| (x - y).powi(2)).sum();
    1.0 - 6.0 * d2 / (n * (n * n - 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ridge_recovers_known_strengths_from_team_results() {
        // 12 Pokémon with known win-chance contributions (sum 0); results drawn from the additive model.
        let pool = 12;
        let truth: Vec<f64> = (0..pool).map(|i| (i as f64 - 5.5) * 0.02).collect();
        let mut rng = Rng::new(7);
        let mut ridge = Ridge::new(pool);
        let pick = |rng: &mut Rng| {
            let a = rng.usize(pool);
            let mut b = rng.usize(pool);
            while b == a {
                b = rng.usize(pool);
            }
            let mut c = rng.usize(pool);
            while c == a || c == b {
                c = rng.usize(pool);
            }
            [a, b, c]
        };
        for _ in 0..200_000 {
            let ta = pick(&mut rng);
            let tb = pick(&mut rng);
            let p = 0.5 + ta.iter().map(|&i| truth[i]).sum::<f64>() - tb.iter().map(|&i| truth[i]).sum::<f64>();
            let win = rng.f64() < p;
            ridge.add_game(pool, &ta, &tb, if win { 0.5 } else { -0.5 }, 0.0);
        }
        let [theta, _] = ridge.solve(pool, PRIOR_GAMES);
        for i in 0..pool {
            assert!((theta[i] - truth[i]).abs() < 0.01, "θ[{i}] = {:.4}, truth {:.4}", theta[i], truth[i]);
        }
        // A Pokémon on both sides cancels out instead of counting twice.
        let mut r = Ridge::new(3);
        r.add_game(3, &[0, 1, 2], &[0, 1, 2], 0.5, 0.5);
        assert!(r.xtx.iter().all(|&v| v == 0.0) && r.xty.iter().all(|&v| v == 0.0));
    }
}
