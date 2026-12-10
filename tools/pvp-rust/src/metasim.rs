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
    /// MCTS may swap on any turn, as the site's bot does (`WIDE_SWITCHES`), instead of the usual swap windows.
    pub wide: bool,
    /// Adaptive measuring: the final batch in this many stages. From the second on, half the battles put a Pokémon
    /// whose place in the top is still uncertain into otherwise ordinary teams; every battle is still played in full,
    /// and weighted so the field measured stays the same (defensive importance sampling: weights stay ≤ 2). 0 or 1 =
    /// one plain batch. Rank by rating with it: the raw winrate counts every battle alike.
    pub stages: u32,
    /// Control variate on the battle rating: the regression subtracts the value net's prediction at the start of each
    /// battle, then adds back the regression of that prediction over many draws without a battle.
    pub cv: bool,
    /// Hidden information: each side only knows the opposing Pokémon it has seen and guesses the rest among the
    /// field (`crate::hidden`), as in GO Battle League. MCTS only.
    pub hidden: bool,
    /// Searches per decision under `hidden` (one per guess of the unseen slots).
    pub guesses: u32,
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
/// Games are weighted (importance weights of the adaptive stages, 1 otherwise).
struct Ridge {
    xtx: Vec<f64>,
    xty: Vec<f64>,
    /// X'y with y = battle rating of side A, centred and scaled to −0.5..0.5.
    xty_r: Vec<f64>,
    /// X'b with b = the value net's win chance for side A at the start, centred (the control variate).
    xty_b: Vec<f64>,
    /// Σw, Σw·y_r², Σw·b, Σw·b², Σw·b·y_r, Σw·y_r.
    sums: [f64; 6],
}

impl Ridge {
    fn new(pool: usize) -> Self {
        Ridge { xtx: vec![0.0; pool * pool], xty: vec![0.0; pool], xty_r: vec![0.0; pool], xty_b: vec![0.0; pool], sums: [0.0; 6] }
    }
    #[allow(clippy::too_many_arguments)]
    fn add_game(&mut self, pool: usize, ta: &[usize], tb: &[usize], y: f64, y_r: f64, b: f64, w: f64) {
        for (s, v) in self.sums.iter_mut().zip([w, w * y_r * y_r, w * b, w * b * b, w * b * y_r, w * y_r]) {
            *s += v;
        }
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
            self.xty[i] += w * xi * y;
            self.xty_r[i] += w * xi * y_r;
            self.xty_b[i] += w * xi * b;
            for &(j, xj) in &xs[..n] {
                self.xtx[i * pool + j] += w * xi * xj;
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
        for (a, b) in self.xty_b.iter_mut().zip(&o.xty_b) {
            *a += b;
        }
        for (a, b) in self.sums.iter_mut().zip(&o.sums) {
            *a += b;
        }
    }
    /// Solves (X'X + λI) θ = X'y by Cholesky. The ridge also fixes the free offset (every game has 3 vs 3), so θ
    /// sums to ~0: θ = 0 is the average Pokémon of the pool.
    fn solve(&self, pool: usize, lambda: f64) -> [Vec<f64>; 2] {
        let l = self.chol(pool, lambda);
        [chol_solve(&l, pool, &self.xty), chol_solve(&l, pool, &self.xty_r)]
    }

    /// Lower Cholesky factor of X'X + λI.
    fn chol(&self, pool: usize, lambda: f64) -> Vec<f64> {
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
        l
    }

    /// The battle-rating coefficients and their standard errors (σ² from the weighted residuals).
    fn rating_with_se(&self, pool: usize, lambda: f64) -> (Vec<f64>, Vec<f64>) {
        let l = self.chol(pool, lambda);
        let theta = chol_solve(&l, pool, &self.xty_r);
        let fit: f64 = theta.iter().zip(&self.xty_r).map(|(a, b)| a * b).sum();
        let s2 = ((self.sums[1] - fit) / self.sums[0].max(1.0)).max(1e-9);
        // diag((X'X + λI)⁻¹)_i = |L⁻¹ e_i|².
        let se = (0..pool)
            .map(|i| {
                let mut z = vec![0.0; pool];
                z[i] = 1.0;
                let mut sq = 0.0;
                for r in i..pool {
                    let mut v = z[r];
                    for k in i..r {
                        v -= l[r * pool + k] * z[k];
                    }
                    z[r] = v / l[r * pool + r];
                    sq += z[r] * z[r];
                }
                (s2 * sq).sqrt()
            })
            .collect();
        (theta, se)
    }
}

/// Solves L L' θ = rhs.
fn chol_solve(l: &[f64], pool: usize, rhs: &[f64]) -> Vec<f64> {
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
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// x'Mx-style form a'(X'X)b over the pool.
fn quad(m: &[f64], pool: usize, a: &[f64], b: &[f64]) -> f64 {
    let mut s = 0.0;
    for i in 0..pool {
        let row = &m[i * pool..(i + 1) * pool];
        s += a[i] * dot(row, b);
    }
    s
}

/// Standard normal CDF (Abramowitz–Stegun 7.1.26, error < 1.5e-7).
fn phi(x: f64) -> f64 {
    let z = x.abs() / std::f64::consts::SQRT_2;
    let t = 1.0 / (1.0 + 0.327_591_1 * z);
    let y = 1.0 - (((((1.061_405_429 * t - 1.453_152_027) * t) + 1.421_413_741) * t - 0.284_496_736) * t + 0.254_829_592) * t * (-z * z).exp();
    if x >= 0.0 { 0.5 * (1.0 + y) } else { 0.5 * (1.0 - y) }
}

/// How many of the current top Pokémon the adaptive stages watch, and the share of battles built around one of them.
const FOCUS_TOP: usize = 60;
const FOCUS_SHARE: f64 = 0.5;

/// Who the next stage's focus battles feature: each Pokémon in proportion to how many places it could still swap with
/// the current top (sum over that top of the chance their order flips). Empty when nothing is uncertain.
fn focus_mass(ridge: &Ridge, pool: usize) -> Vec<f64> {
    let (theta, se) = ridge.rating_with_se(pool, PRIOR_GAMES);
    let mut ord: Vec<usize> = (0..pool).collect();
    ord.sort_by(|&a, &b| theta[b].total_cmp(&theta[a]));
    let top = &ord[..FOCUS_TOP.min(pool)];
    let c: Vec<f64> = (0..pool)
        .map(|i| {
            top.iter()
                .filter(|&&j| j != i)
                .map(|&j| phi(-(theta[i] - theta[j]).abs() / (se[i] * se[i] + se[j] * se[j]).sqrt().max(1e-12)))
                .sum()
        })
        .collect();
    if c.iter().sum::<f64>() <= 0.0 {
        return Vec::new();
    }
    c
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
    /// Who each measuring stage's focus battles feature (empty = none): another policy replays the same draws.
    pub stages: Vec<Vec<f64>>,
}

/// Games of prior at 50 % in the ranking winrate.
const PRIOR_GAMES: f64 = 400.0;

pub fn zipf_weights(pool: usize, alpha: f64) -> Vec<f64> {
    let raw: Vec<f64> = (0..pool).map(|r| 1.0 / ((r as f64) + 7.0).powf(alpha)).collect();
    let sum: f64 = raw.iter().sum();
    raw.into_iter().map(|w| w / sum).collect()
}

/// The movesets of each species: its recommended one (the base row, the one ranked) and the variants players may
/// run instead, each with its share of the species' draws. Battles draw a moveset per Pokémon; with hidden
/// information, opponents guess the charged moves they have not seen yet among the same shares.
pub struct Movesets {
    base_of: Vec<usize>,
    by_base: Vec<Vec<(usize, f64)>>,
}

impl Movesets {
    pub fn new(metas: &[SpeciesMeta]) -> Self {
        let mut by_base = vec![Vec::new(); metas.len()];
        for m in metas {
            by_base[m.base].push((m.idx, m.weight));
        }
        Movesets { base_of: metas.iter().map(|m| m.base).collect(), by_base }
    }

    pub fn base(&self, row: usize) -> usize {
        self.base_of[row]
    }

    /// Whether this row's species can run more than one moveset.
    pub fn uncertain(&self, row: usize) -> bool {
        self.by_base[self.base_of[row]].len() > 1
    }

    /// One moveset of the species of `row`, by share, among those `keep` accepts (`row` itself if none does).
    pub fn draw(&self, row: usize, rng: &mut Rng, keep: impl Fn(usize) -> bool) -> usize {
        let opts: Vec<(usize, f64)> = self.by_base[self.base_of[row]].iter().copied().filter(|&(r, _)| keep(r)).collect();
        let total: f64 = opts.iter().map(|o| o.1).sum();
        if total <= 0.0 {
            return row;
        }
        let mut x = rng.f64() * total;
        for &(r, w) in &opts {
            x -= w;
            if x <= 0.0 {
                return r;
            }
        }
        opts.last().map_or(row, |o| o.0)
    }

    /// The rows played for a drawn trio: a moveset per Pokémon.
    pub fn assign(&self, t: [usize; 3], rng: &mut Rng) -> [usize; 3] {
        t.map(|r| self.draw(r, rng, |_| true))
    }
}

/// Draws Pokémon from a weight vector mixed with a uniform floor.
pub struct Sampler {
    cdf: Vec<f64>,
    mass: Vec<f64>,
}

impl Sampler {
    pub fn new(weights: &[f64], spice: f64) -> Self {
        let pool = weights.len();
        let sp = spice.clamp(0.0, 1.0);
        let sum: f64 = weights.iter().sum::<f64>().max(1e-12);
        let unif = 1.0 / pool.max(1) as f64;
        Self::from_mass(weights.iter().map(|w| (1.0 - sp) * (w / sum) + sp * unif).collect())
    }

    /// Draws each Pokémon with probability `mass` (normalized here).
    pub fn from_mass(mass: Vec<f64>) -> Self {
        let sum: f64 = mass.iter().sum::<f64>().max(1e-300);
        let mass: Vec<f64> = mass.into_iter().map(|m| m / sum).collect();
        let mut acc = 0.0;
        let mut cdf: Vec<f64> = mass
            .iter()
            .map(|m| {
                acc += m;
                acc
            })
            .collect();
        if let Some(last) = cdf.last_mut() {
            *last = 1.0;
        }
        Self { cdf, mass }
    }

    pub fn mass(&self) -> &[f64] {
        &self.mass
    }

    fn dex_mass(&self, metas: &[SpeciesMeta], d: u16) -> f64 {
        self.mass.iter().enumerate().filter(|(i, _)| metas[*i].dex == d).map(|(_, m)| m).sum()
    }

    /// Probability that `sample_trio` draws exactly this ordered trio (its redraws excluded the same Pokémon and dex).
    pub fn trio_prob(&self, t: &[usize; 3], metas: &[SpeciesMeta]) -> f64 {
        let da = self.dex_mass(metas, metas[t[0]].dex);
        let db = self.dex_mass(metas, metas[t[1]].dex);
        let m = &self.mass;
        m[t[0]] * m[t[1]] / (1.0 - da).max(1e-12) * m[t[2]] / (1.0 - da - db).max(1e-12)
    }

    /// A trio around `x` (put in slot `k`), its two other slots drawn from this sampler in slot order.
    pub fn trio_around(&self, rng: &mut Rng, metas: &[SpeciesMeta], x: usize, k: usize) -> [usize; 3] {
        let mut t = [x; 3];
        let mut taken = vec![x];
        for slot in (0..3).filter(|&s| s != k) {
            let mut y = self.draw(rng);
            while taken.iter().any(|&z| z == y || metas[z].dex == metas[y].dex) {
                y = self.draw(rng);
            }
            t[slot] = y;
            taken.push(y);
        }
        t
    }

    /// Probability of `trio_around` building this trio given its slot-`k` Pokémon, divided by `trio_prob`: how much
    /// likelier this trio is when slot `k` is forced to its Pokémon (cheap ratio, no tiny products).
    fn around_ratio(&self, t: &[usize; 3], k: usize, metas: &[SpeciesMeta]) -> f64 {
        let m = &self.mass;
        let (u, v) = match k {
            0 => (1, 2),
            1 => (0, 2),
            _ => (0, 1),
        };
        let dx = self.dex_mass(metas, metas[t[k]].dex);
        let du = self.dex_mass(metas, metas[t[u]].dex);
        let around = m[t[u]] / (1.0 - dx).max(1e-12) * m[t[v]] / (1.0 - dx - du).max(1e-12);
        around / self.trio_prob(t, metas).max(1e-300)
    }

    /// One Pokémon drawn by weight.
    pub fn draw_one(&self, rng: &mut Rng) -> usize {
        self.draw(rng)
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
    focus: Option<&Sampler>,
    movesets: &Movesets,
) -> (Vec<MonStat>, Vec<u64>, Vec<u64>, Ridge) {
    let per_thread = (games + threads as u64 - 1) / threads as u64;
    let partials: Vec<(Vec<MonStat>, Vec<u64>, Vec<u64>, Ridge)> = thread::scope(|s| {
        let mut hs = Vec::with_capacity(threads);
        for tid in 0..threads {
            hs.push(s.spawn(move || {
                crate::mcts::WIDE_SWITCHES.with(|w| w.set(cfg.wide));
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
                    // Focus battles: one side built around a Pokémon drawn from `focus`, in a random slot.
                    let around = match focus {
                        Some(f) if team_rng.f64() < FOCUS_SHARE => Some((f.draw(&mut team_rng), team_rng.usize(2), team_rng.usize(3))),
                        _ => None,
                    };
                    let (ta, tb) = match around {
                        Some((x, 0, k)) => (sampler.trio_around(&mut team_rng, metas, x, k), sampler.sample_trio(&mut team_rng, metas)),
                        Some((x, _, k)) => (sampler.sample_trio(&mut team_rng, metas), sampler.trio_around(&mut team_rng, metas, x, k)),
                        None => (sampler.sample_trio(&mut team_rng, metas), sampler.sample_trio(&mut team_rng, metas)),
                    };
                    // The species are measured (ta, tb); each plays one of its movesets (pa, pb).
                    let (pa, pb) = (movesets.assign(ta, &mut team_rng), movesets.assign(tb, &mut team_rng));
                    let (w, r0) = if cfg.mcts > 0 && cfg.hidden {
                        crate::hidden::hidden_match(specs, metas, sampler, movesets, net, pa, pb, cfg.mcts, cfg.alpha, cfg.guesses, &mut rng)
                    } else if cfg.mcts > 0 {
                        mcts_match(specs, pa, pb, cfg.mcts, net, cfg.alpha, &mut rng)
                    } else {
                        let (w, r0, _, _) = play_policy_match(SimState3::new(specs, pa, pb, [2, 2]), specs, net, net, &mut rng, cfg.eps);
                        (w, r0)
                    };
                    let w0x2 = if w == 0 { 2 } else if w == 1 { 0 } else { 1 };
                    if pairs {
                        // Importance weight: field probability / this stage's (a mix of the field and focus battles).
                        let iw = focus.map_or(1.0, |f| {
                            let fm = f.mass();
                            let mut r = 0.0;
                            for t in [&ta, &tb] {
                                for k in 0..3 {
                                    r += fm[t[k]] * sampler.around_ratio(t, k, metas);
                                }
                            }
                            1.0 / ((1.0 - FOCUS_SHARE) + FOCUS_SHARE * r / 6.0)
                        });
                        let b = match net {
                            Some(n) if cfg.cv => start_value(specs, n, pa, pb) - 0.5,
                            _ => 0.0,
                        };
                        ridge.add_game(pool, &ta, &tb, w0x2 as f64 / 2.0 - 0.5, r0.clamp(0, 1000) as f64 / 1000.0 - 0.5, b, iw);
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

/// The value net's win chance for side A before the battle starts.
fn start_value(specs: &[SpeciesSpec], net: &ValueNet, ta: [usize; 3], tb: [usize; 3]) -> f64 {
    let mut st = SimState3::new(specs, ta, tb, [2, 2]);
    crate::mcts::fast_forward(&mut st, specs);
    net.value(&st, specs)
}

/// The control variate's own regression: `draws` team pairs from the field, no battle played, b = start prediction.
#[allow(clippy::too_many_arguments)]
fn cheap_ridge(metas: &[SpeciesMeta], specs: &[SpeciesSpec], pool: usize, net: &ValueNet, field: &Sampler, movesets: &Movesets, draws: u64, seed: u64, threads: usize) -> Ridge {
    let per = draws.div_ceil(threads as u64);
    let parts: Vec<Ridge> = thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|tid| {
                s.spawn(move || {
                    let mut rng = Rng::new(seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ (tid as u64 * 15_485_863 + 11));
                    let mut r = Ridge::new(pool);
                    let n = if tid == threads - 1 { draws.saturating_sub(per * tid as u64) } else { per };
                    for _ in 0..n {
                        let ta = field.sample_trio(&mut rng, metas);
                        let tb = field.sample_trio(&mut rng, metas);
                        let (pa, pb) = (movesets.assign(ta, &mut rng), movesets.assign(tb, &mut rng));
                        r.add_game(pool, &ta, &tb, 0.0, 0.0, start_value(specs, net, pa, pb) - 0.5, 1.0);
                    }
                    r
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut all = Ridge::new(pool);
    for p in &parts {
        all.merge(p);
    }
    all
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
    fixed_stages: Option<&[Vec<f64>]>,
    mut log: impl FnMut(&str),
) -> LeagueMeta {
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let movesets = Movesets::new(metas);
    let mut w = match cfg.init {
        MetaInit::Pvpoke => zipf_weights(pool, cfg.zipf),
        MetaInit::Uniform => vec![1.0 / pool as f64; pool],
    };
    let mut rounds_run = 0;
    let mut last_shift = 0.0;
    for r in 0..cfg.rounds {
        let sampler = Sampler::new(&w, cfg.spice);
        let (stats, _, _, _) = play_batch(metas, specs, pool, net, &sampler, cfg.round_games, cfg, cfg.seed.wrapping_add(1 + r as u64), threads, false, None, &movesets);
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

    let field = Sampler::new(&w, cfg.spice);
    let n_stages = cfg.stages.max(1) as u64;
    let mut stages: Vec<Vec<f64>> = Vec::new();
    let mut stats = vec![MonStat::default(); pool];
    let mut pair_g = vec![0u64; pool * pool];
    let mut pair_w = vec![0u64; pool * pool];
    let mut ridge = Ridge::new(pool);
    for s in 0..n_stages {
        let mass = match fixed_stages.and_then(|f| f.get(s as usize)) {
            Some(m) => m.clone(),
            None if s == 0 => Vec::new(),
            None => focus_mass(&ridge, pool),
        };
        let focus = if mass.is_empty() { None } else { Some(Sampler::from_mass(mass.clone())) };
        stages.push(mass);
        let n = if s + 1 == n_stages { cfg.games - cfg.games / n_stages * s } else { cfg.games / n_stages };
        let (st, pg, pw, rd) = play_batch(metas, specs, pool, net, &field, n, cfg, cfg.seed.wrapping_add(10_007 + 7_919 * s), threads, true, focus.as_ref(), &movesets);
        for i in 0..pool {
            stats[i].add(&st[i]);
        }
        for k in 0..pool * pool {
            pair_g[k] += pg[k];
            pair_w[k] += pw[k];
        }
        ridge.merge(&rd);
        if n_stages > 1 {
            let ess = ridge.sums[0];
            log(&format!("    stage {}/{n_stages}: {n} battles (weight {ess:.0} in all)", s + 1));
        }
    }
    // λ = PRIOR_GAMES: the same pull toward average as the raw winrate's prior.
    let [theta, mut theta_r] = ridge.solve(pool, PRIOR_GAMES);
    if let (true, Some(nn)) = (cfg.cv, net) {
        // Optimal factor from the residuals of both regressions (what the Pokémon effects don't already explain).
        let l = ridge.chol(pool, PRIOR_GAMES);
        let tb = chol_solve(&l, pool, &ridge.xty_b);
        let [_, syy, _, sbb, sby, _] = ridge.sums;
        let cov = sby - dot(&theta_r, &ridge.xty_b) - dot(&tb, &ridge.xty_r) + quad(&ridge.xtx, pool, &theta_r, &tb);
        let vb = sbb - 2.0 * dot(&tb, &ridge.xty_b) + quad(&ridge.xtx, pool, &tb, &tb);
        let vy = syy - 2.0 * dot(&theta_r, &ridge.xty_r) + quad(&ridge.xtx, pool, &theta_r, &theta_r);
        let c = if vb > 0.0 { cov / vb } else { 0.0 };
        let draws = cfg.games.saturating_mul(10).clamp(1_000_000, 200_000_000);
        let cheap = cheap_ridge(metas, specs, pool, nn, &field, &movesets, draws, cfg.seed.wrapping_add(55_001), threads);
        let scale = draws as f64 / ridge.sums[0].max(1.0);
        let rhs: Vec<f64> = ridge.xty_r.iter().zip(&ridge.xty_b).map(|(y, b)| y - c * b).collect();
        let played = chol_solve(&l, pool, &rhs);
        let lc = cheap.chol(pool, PRIOR_GAMES * scale);
        let tb_cheap = chol_solve(&lc, pool, &cheap.xty_b);
        theta_r = played.iter().zip(&tb_cheap).map(|(p, b)| p + c * b).collect();
        let rho = if vb > 0.0 && vy > 0.0 { cov / (vb * vy).sqrt() } else { 0.0 };
        log(&format!("    control variate: factor {c:.3}, residual correlation {rho:.3} (noise −{:.0} %), {draws} draws", 100.0 * rho * rho));
    }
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
    LeagueMeta { rows, pair_g, pair_w, rounds_run, last_shift, stages }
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
            ridge.add_game(pool, &ta, &tb, if win { 0.5 } else { -0.5 }, 0.0, 0.0, 1.0);
        }
        let [theta, _] = ridge.solve(pool, PRIOR_GAMES);
        for i in 0..pool {
            assert!((theta[i] - truth[i]).abs() < 0.01, "θ[{i}] = {:.4}, truth {:.4}", theta[i], truth[i]);
        }
        // A Pokémon on both sides cancels out instead of counting twice.
        let mut r = Ridge::new(3);
        r.add_game(3, &[0, 1, 2], &[0, 1, 2], 0.5, 0.5, 0.0, 1.0);
        assert!(r.xtx.iter().all(|&v| v == 0.0) && r.xty.iter().all(|&v| v == 0.0));
    }
}

#[cfg(test)]
mod sampling_tests {
    use super::*;
    use crate::loader::parse_league;

    /// `trio_prob` and `around_ratio` give the exact chance of each draw, so the focus battles' importance weights
    /// average 1 and plain trios come out as often as predicted (needs `pnpm rust:prep`; skipped without it).
    #[test]
    fn focus_weights_are_exact() {
        let path = std::env::temp_dir().join("mydexpogo-pvp-rust/league-1500.tsv");
        let Ok(txt) = std::fs::read_to_string(path) else { return };
        let metas = parse_league(&txt);
        let pool = metas.iter().filter(|m| m.is_meta).count();
        let field = Sampler::new(&zipf_weights(pool, 0.85), 0.20);
        // Focus on a few Pokémon, some of them rare in the field.
        let mut fm = vec![0.0; pool];
        for (k, w) in [(3, 1.0), (17, 2.0), (90, 3.0), (200.min(pool - 1), 4.0)] {
            fm[k] = w;
        }
        let focus = Sampler::from_mass(fm);
        let mut rng = Rng::new(9);
        let n = 2_000_000;
        let (mut wsum, mut wmax) = (0.0_f64, 0.0_f64);
        let mut counts = std::collections::HashMap::new();
        for _ in 0..n {
            let t = if rng.f64() < FOCUS_SHARE {
                let (x, k) = (focus.draw(&mut rng), rng.usize(3));
                field.trio_around(&mut rng, &metas, x, k)
            } else {
                field.sample_trio(&mut rng, &metas)
            };
            // One trio only here: the weight's sum over slots has 3 terms instead of 6.
            let r: f64 = (0..3).map(|k| focus.mass()[t[k]] * field.around_ratio(&t, k, &metas)).sum();
            let w = 1.0 / ((1.0 - FOCUS_SHARE) + FOCUS_SHARE * r / 3.0);
            wsum += w;
            wmax = wmax.max(w);
            *counts.entry(t).or_insert(0u32) += 1;
        }
        let mean_w = wsum / n as f64;
        assert!((mean_w - 1.0).abs() < 0.01, "importance weights average {mean_w}");
        assert!(wmax <= 1.0 / (1.0 - FOCUS_SHARE) + 1e-9, "weight {wmax} above the bound");
        let mut top: Vec<_> = counts.into_iter().collect();
        top.sort_by(|a, b| b.1.cmp(&a.1));
        for (t, c) in top.into_iter().take(20) {
            let r: f64 = (0..3).map(|k| focus.mass()[t[k]] * field.around_ratio(&t, k, &metas)).sum();
            let expect = n as f64 * field.trio_prob(&t, &metas) * ((1.0 - FOCUS_SHARE) + FOCUS_SHARE * r / 3.0);
            assert!((c as f64 - expect).abs() < 5.0 * expect.sqrt() + 2.0, "trio {t:?}: drawn {c}, expected {expect:.0}");
        }
    }
}
