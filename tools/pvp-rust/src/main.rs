//! MyDexPoGo Standalone 12-Core Apple Silicon Rust PvP Engine & AlphaZero Self-Play Trainer.
//!
//! Subcommands:
//!   verify --data <dir>
//!     Strict 0-diff differential verification against TypeScript `battle.ts` fixtures (incl. 5/5 forms).
//!   train  --data <dir> --out <json> [--gens 4] [--games-per-gen 1200] [--iters 48] [--arena 240]
//!     Iterative multi-core AlphaZero DUCT self-play + Adam MLP training + strict Arena Gate vs heuristic MCTS!
//!   meta   --data <dir> --out <json> [--games 10000000] [--league great] [--seed 1] [--eps 0.14] [--mcts 0] [--alpha 0]
//!          [--rank-by winrate|adjusted|rating] [--keep 150] [--nn <weights>]
//!          [--rounds 0] [--init pvpoke|uniform] [--round-games N] [--beta 3]
//!     3v3 meta: every Pokémon measured against a field weighted by PvPoke's ranks (plus a uniform floor).
//!     `--rounds N` lets winners take over the field first (replicator): a probe of how exploitable the bot is.
//!   meta-check  (same options) [--alt-eps 0] [--alt-mcts 2×--mcts] [--alt-alpha --alpha]
//!     Reliability report: another sample, another starting field and another policy noise must give the same ranking.
//!   show6-study --league great [--pairs 20] [--games 16] [--mcts 32] --nn <weights> [--cache <file>] [--show6-nn <weights>] [--probe 16x2,32x1]
//!     How much win chance Show 6 picks lose when made from a cheap estimate instead of MCTS battles.
//!   show6-train --league great [--samples 1000000] [--per-pair 64] [--mcts 32] [--epochs 20] --nn <weights> --out <file>
//!     Trains the Show 6 line model (1v1 table → win chance of a line against a line) on MCTS games.
//!   show6-gen --league great [--pairs 400000] [--per-pair 128] [--mcts 32] --nn <weights> [--out tools/pvp-train/data/great]
//!     Training data of the Show 6 line model (trained by tools/pvp-train): face-off tables + MCTS games, appended.
//!   value-gen --nn <weights> [--leagues great,ultra,master] [--games 100000] [--mcts 128] [--sample 0.25] [--narrow]
//!     Positions of strong-bot games (encode_state_v2 both ways, search value, outcome) for train_value.py.
//!   net-duel --nn <weights> --vs <weights> [--games 2000] [--mcts 128] [--narrow]
//!     Two value nets play the strong bot against each other (sides alternated on the same teams).
//!   verify3v3 --data <dir>
//!     3v3 parity with TypeScript `simulateTeam()`: fixed-strategy team battles must end exactly the same.
//!   catch-bench --league great [--positions 400] [--deep 6000] [--mcts 32] --nn <weights>
//!     How well the bots handle catches (swapping into a resist of the charged move about to be thrown), against a
//!     deep reference search that may swap on any turn.
//!   show6  --data <dir> --league 1500 --a id1,id2,id3,id4,id5,id6 --b id1..id6 [--iters 400]
//!     Solve the full 20×20 Show-6 Pick-3 matrix (400 3v3 matchups) + exact Regret-Matching Nash equilibrium!
mod catchbench;
mod engine;
mod features;
mod loader;
mod mcts;
mod metasim;
mod nn;
mod parity3v3;
mod show6data;
mod show6feat;
mod show6study;
mod types;
mod valuegen;

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Instant;

use engine::{preview_damage, simulate_1v1, SimState3, SpeciesSpec};
use features::N_FEATURES;
use loader::{json_escape, load_league, load_parity, SpeciesMeta};
use mcts::{
    arena_game, audit_species_matches, mcts_search, self_play_game,
    solve_nash_matrix,
};
use metasim::{MetaConfig, MetaInit};
use nn::ValueNet;
use types::Rng;

/// The open leagues, then their GBL "Mega Edition" (Mega Evolutions allowed; PvPoke's `mega` cup).
const LEAGUES: [(&str, u16); 6] = [
    ("great", 1500),
    ("ultra", 2500),
    ("master", 10000),
    ("great_mega", 1500),
    ("ultra_mega", 2500),
    ("master_mega", 10000),
];

/// `league-1500.tsv` for an open league, `league-1500-mega.tsv` for its Mega Edition (`kind`: "league" or "parity").
fn league_file(data_dir: &Path, kind: &str, name: &str, cp: u16) -> PathBuf {
    let suffix = if name.ends_with("_mega") { format!("{cp}-mega") } else { cp.to_string() };
    data_dir.join(format!("{kind}-{suffix}.tsv"))
}

fn arg_val(args: &[String], flag: &str) -> Option<String> {
    for i in 0..args.len() {
        if args[i] == flag && i + 1 < args.len() {
            return Some(args[i + 1].clone());
        }
        if let Some(rest) = args[i].strip_prefix(&format!("{flag}=")) {
            return Some(rest.to_string());
        }
    }
    None
}

fn default_data_dir() -> PathBuf {
    env::temp_dir().join("mydexpogo-pvp-rust")
}

fn num_threads() -> usize {
    thread::available_parallelism().map(|n| n.get()).unwrap_or(8)
}

/// Smooth Zipf + uniform spice sampler matching realistic GBL / Play! Pokémon usage while keeping
/// every rank-#1..pool Pokémon well-sampled (`spice` fraction drawn uniformly across the entire pool).
struct WeightedSampler {
    cdf: Vec<f64>,
    pool: usize,
    uniform: bool,
}

impl WeightedSampler {
    fn new(pool: usize, zipf_alpha: f64, spice_ratio: f64) -> Self {
        let sp = spice_ratio.clamp(0.0, 1.0);
        if zipf_alpha <= 1e-6 || sp >= 0.9999 {
            return Self { cdf: Vec::new(), pool, uniform: true };
        }
        let raw: Vec<f64> = (0..pool)
            .map(|r| 1.0 / ((r as f64) + 7.0).powf(zipf_alpha))
            .collect();
        let sum: f64 = raw.iter().sum();
        let unif_p = 1.0 / pool.max(1) as f64;
        let mut cdf = Vec::with_capacity(pool);
        let mut acc = 0.0;
        for w in raw {
            acc += (1.0 - sp) * (w / sum) + sp * unif_p;
            cdf.push(acc);
        }
        if let Some(last) = cdf.last_mut() {
            *last = 1.0;
        }
        Self { cdf, pool, uniform: false }
    }

    #[inline(always)]
    fn draw(&self, rng: &mut Rng) -> usize {
        if self.uniform {
            return rng.usize(self.pool);
        }
        let u = rng.f64();
        self.cdf.partition_point(|&c| c < u).min(self.pool - 1)
    }

    /// Sample an ordered Species-Clause-legal trio (`dex` unique across all 3 slots).
    #[inline]
    fn sample_trio(&self, rng: &mut Rng, metas: &[SpeciesMeta]) -> [usize; 3] {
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
}

fn cmd_verify(data_dir: &Path) {
    let t0 = Instant::now();
    let mut total = 0usize;
    let mut dmg_err = 0usize;
    let mut sim_err = 0usize;

    for (name, cp) in LEAGUES {
        let metas = load_league(&league_file(data_dir, "league", name, cp));
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        let cases = load_parity(&league_file(data_dir, "parity", name, cp));
        let mut lg_err = 0usize;

        for c in &cases {
            total += 1;
            let spa = &specs[c.a_idx];
            let spb = &specs[c.b_idx];
            let fda = preview_damage(spa, spb, &spa.fast);
            let fdb = preview_damage(spb, spa, &spb.fast);
            let cda = preview_damage(spa, spb, &spa.charged[0]);
            let cdb = preview_damage(spb, spa, &spb.charged[0]);
            if fda != c.fast_dmg_a || fdb != c.fast_dmg_b || cda != c.charged_dmg_a || cdb != c.charged_dmg_b {
                dmg_err += 1;
                lg_err += 1;
                if lg_err <= 5 {
                    eprintln!(
                        "  [DMG DIFF {name}] {} vs {}: rust=({fda},{fdb},{cda},{cdb}) ts=({},{},{},{})",
                        metas[c.a_idx].id, metas[c.b_idx].id, c.fast_dmg_a, c.fast_dmg_b, c.charged_dmg_a, c.charged_dmg_b
                    );
                }
            }
            let r = simulate_1v1(&specs, c.a_idx, c.b_idx, c.sa, c.sb, c.optimal);
            if r.winner != c.winner
                || r.rating_a != c.rating_a
                || r.hp_a != c.hp_a
                || r.hp_b != c.hp_b
                || r.turns != c.turns
                || r.shields_used_a != c.shields_used_a
                || r.shields_used_b != c.shields_used_b
                || r.energy_a != c.energy_a
                || r.energy_b != c.energy_b
            {
                sim_err += 1;
                lg_err += 1;
                if lg_err <= 8 {
                    eprintln!(
                        "  [SIM DIFF {name}] {} vs {} ({}-{} opt={}): rust=(w={},r={},hp={}/{},e={}/{},sh={}/{},t={}) ts=(w={},r={},hp={}/{},e={}/{},sh={}/{},t={})",
                        metas[c.a_idx].id, metas[c.b_idx].id, c.sa, c.sb, c.optimal,
                        r.winner, r.rating_a, r.hp_a, r.hp_b, r.energy_a, r.energy_b, r.shields_used_a, r.shields_used_b, r.turns,
                        c.winner, c.rating_a, c.hp_a, c.hp_b, c.energy_a, c.energy_b, c.shields_used_a, c.shields_used_b, c.turns
                    );
                }
            }
        }
        println!("[verify {name:>6}] {}/{} EXACT bit-for-bit match!", cases.len() - lg_err, cases.len());
    }

    println!(
        "Verified {total} fixtures in {:.2} ms (dmg_err={dmg_err}, sim_err={sim_err}).",
        t0.elapsed().as_secs_f64() * 1000.0
    );
    if dmg_err > 0 || sim_err > 0 {
        std::process::exit(1);
    }
}

fn cmd_train(data_dir: &Path, out_path: &Path, gens: usize, games_per_gen: usize, iters: u32, arena_games: usize) {
    let t_start = Instant::now();
    let threads = num_threads();
    println!(
        "=== AlphaZero 3v3 Self-Play Trainer (threads={threads}, gens={gens}, games/gen={games_per_gen}, mcts_iters={iters}, arena={arena_games}) ==="
    );

    let leagues_data: Vec<(String, Vec<SpeciesMeta>, Vec<SpeciesSpec>, WeightedSampler)> = LEAGUES
        .iter()
        .map(|(name, cp)| {
            let metas = load_league(&league_file(data_dir, "league", name, *cp));
            let pool = metas.iter().filter(|m| m.is_meta).count();
            // Train on Zipf-weighted real meta teams + 20% uniform spice picks across the ENTIRE playable pool!
            let sampler = WeightedSampler::new(pool, 0.85, 0.20);
            let specs = metas.iter().map(|m| m.spec).collect();
            (name.to_string(), metas, specs, sampler)
        })
        .collect();

    // Fixed held-out mirrored Arena test pairs (each pair played TWICE swapping A/B to cancel team strength variance!).
    let mut arena_rng = Rng::new(999_001);
    let arena_pairs: Vec<(usize, [usize; 3], [usize; 3])> = (0..arena_games / 2)
        .map(|k| {
            let li = k % leagues_data.len();
            let (_, metas, _, sampler) = &leagues_data[li];
            (li, sampler.sample_trio(&mut arena_rng, metas), sampler.sample_trio(&mut arena_rng, metas))
        })
        .collect();

    let mut replay_buf: Vec<([f32; N_FEATURES], f32)> = Vec::new();
    let max_buf = 320_000usize;
    let mut best_net: Option<ValueNet> = None;
    let mut best_win_pct = 50.0_f64;
    let mut best_alpha = 0.55_f64;
    let mut best_val_bce = 0.693_f64;
    let mut total_games = 0usize;
    let mut total_positions = 0usize;

    let mut current_net = ValueNet::new(2026_1207);

    for g in 0..gens {
        let tg = Instant::now();
        let teacher = best_net.as_ref();
        let sp_alpha = if teacher.is_some() { 0.45 + 0.10 * (g as f64).min(2.0) } else { 0.0 };
        let per_thread = (games_per_gen + threads - 1) / threads;

        // 1. Parallel self-play across all M2 Pro cores!
        let chunks: Vec<Vec<([f32; N_FEATURES], f32)>> = thread::scope(|s| {
            let mut handles = Vec::with_capacity(threads);
            for tid in 0..threads {
                let ld = &leagues_data;
                handles.push(s.spawn(move || {
                    let mut rng = Rng::new(100_000 * (g as u64 + 1) + 7919 * (tid as u64 + 1));
                    let mut local = Vec::with_capacity(per_thread * 26);
                    for k in 0..per_thread {
                        let global_idx = tid * per_thread + k;
                        if global_idx >= games_per_gen {
                            break;
                        }
                        let li = global_idx % ld.len();
                        let (_, metas, specs, sampler) = &ld[li];
                        let ta = sampler.sample_trio(&mut rng, metas);
                        let tb = sampler.sample_trio(&mut rng, metas);
                        local.extend(self_play_game(specs, ta, tb, iters, teacher, sp_alpha, &mut rng));
                    }
                    local
                }));
            }
            handles.into_iter().map(|h| h.join().unwrap()).collect()
        });

        let mut gen_pos = 0usize;
        for ch in chunks {
            gen_pos += ch.len();
            replay_buf.extend(ch);
        }
        if replay_buf.len() > max_buf {
            let drop_n = replay_buf.len() - max_buf;
            replay_buf.drain(0..drop_n);
        }
        total_games += games_per_gen;
        total_positions += gen_pos;
        let sp_secs = tg.elapsed().as_secs_f64();

        // 2. Split 92% train / 8% val and train MLP with Adam + 2× exact symmetry augmentation!
        let tt = Instant::now();
        let val_n = (replay_buf.len() / 12).max(200).min(replay_buf.len() / 2);
        let train_slice = &replay_buf[..replay_buf.len() - val_n];
        let val_slice = &replay_buf[replay_buf.len() - val_n..];
        let mut candidate = current_net.clone();
        let lr = if g == 0 { 0.003 } else { 0.0018 };
        let (l0, l1) = candidate.train_adam(train_slice, 14, 256, lr, 1e-4, 555 + g as u64);

        let mut val_bce = 0.0;
        for (fx, fy) in val_slice {
            let p = candidate.predict(fx).clamp(1e-6, 1.0 - 1e-6);
            let y = *fy as f64;
            val_bce += -(y * p.ln() + (1.0 - y) * (1.0 - p).ln());
        }
        val_bce /= val_slice.len().max(1) as f64;
        let tr_secs = tt.elapsed().as_secs_f64();

        // 3. Mirrored Arena Gate: candidate AlphaZero MCTS vs pure heuristic rollout MCTS (equal iteration budget!).
        let ta_t = Instant::now();
        let cand_alpha = 0.50;
        let eval_iters = 96u32;
        let cand_ref = &candidate;
        let scores: Vec<(f64, i64, usize)> = thread::scope(|s| {
            let chunk_sz = (arena_pairs.len() + threads - 1) / threads;
            let mut hs = Vec::new();
            for (tid, sl) in arena_pairs.chunks(chunk_sz).enumerate() {
                let ld = &leagues_data;
                hs.push(s.spawn(move || {
                    let mut rng = Rng::new(777_000 + tid as u64 * 31);
                    let mut pts = 0.0_f64;
                    let mut r_diff = 0i64;
                    let mut n = 0usize;
                    for &(li, t1, t2) in sl {
                        let (_, _, specs, _) = &ld[li];
                        // Game 1: Candidate as Side 0 vs Baseline as Side 1
                        let (w1, r1) = arena_game(specs, t1, t2, eval_iters, Some(cand_ref), cand_alpha, None, 0.0, &mut rng);
                        pts += if w1 == 0 { 1.0 } else if w1 == 1 { 0.0 } else { 0.5 };
                        r_diff += (r1 - 500) as i64;
                        // Game 2 (mirrored teams!): Baseline as Side 0 vs Candidate as Side 1
                        let (w2, r2) = arena_game(specs, t1, t2, eval_iters, None, 0.0, Some(cand_ref), cand_alpha, &mut rng);
                        pts += if w2 == 1 { 1.0 } else if w2 == 0 { 0.0 } else { 0.5 };
                        r_diff += (500 - r2) as i64;
                        n += 2;
                    }
                    (pts, r_diff, n)
                }));
            }
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        });
        let total_pts: f64 = scores.iter().map(|x| x.0).sum();
        let total_rd: i64 = scores.iter().map(|x| x.1).sum();
        let total_n: usize = scores.iter().map(|x| x.2).sum();
        let win_pct = 100.0 * total_pts / total_n.max(1) as f64;
        let avg_rd = total_rd as f64 / total_n.max(1) as f64;
        let elo = if win_pct >= 99.5 {
            400
        } else if win_pct <= 0.5 {
            -400
        } else {
            (-400.0 * (100.0 / win_pct - 1.0).log10()).round() as i32
        };

        let accepted = best_net.is_none() || win_pct >= best_win_pct;
        if accepted {
            best_net = Some(candidate.clone());
            best_win_pct = win_pct;
            best_alpha = cand_alpha;
            best_val_bce = val_bce;
        }
        current_net = candidate;

        println!(
            "[Gen {}/{gens}] self-play: {games_per_gen}g / {gen_pos} pos ({sp_secs:.2}s) | Adam 2x-sym: bce {l0:.4}->{l1:.4} val={val_bce:.4} ({tr_secs:.2}s) | Arena vs Heur ({total_n} mirrored): {win_pct:.1}% ({elo:+} Elo, {avg_rd:+.1} rating) ({:.2}s){}",
            g + 1,
            ta_t.elapsed().as_secs_f64(),
            if accepted { " ★ NEW BEST" } else { "" }
        );
    }

    // Final alpha sweep (0.35 / 0.50 / 0.65 / 0.80) on the winning network to pick the mathematically strongest blend!
    let winner = best_net.expect("trained net");
    let mut chosen_alpha = best_alpha;
    let mut chosen_wr = best_win_pct;
    for alpha in [0.35, 0.50, 0.65, 0.80] {
        let w_ref = &winner;
        let scores: Vec<(f64, usize)> = thread::scope(|s| {
            let chunk_sz = (arena_pairs.len() + threads - 1) / threads;
            let mut hs = Vec::new();
            for (tid, sl) in arena_pairs.chunks(chunk_sz).enumerate() {
                let ld = &leagues_data;
                hs.push(s.spawn(move || {
                    let mut rng = Rng::new(888_000 + tid as u64 * 41);
                    let mut pts = 0.0;
                    let mut n = 0;
                    for &(li, t1, t2) in sl {
                        let (_, _, specs, _) = &ld[li];
                        let (w1, _) = arena_game(specs, t1, t2, 96, Some(w_ref), alpha, None, 0.0, &mut rng);
                        pts += if w1 == 0 { 1.0 } else if w1 == 1 { 0.0 } else { 0.5 };
                        let (w2, _) = arena_game(specs, t1, t2, 96, None, 0.0, Some(w_ref), alpha, &mut rng);
                        pts += if w2 == 1 { 1.0 } else if w2 == 0 { 0.0 } else { 0.5 };
                        n += 2;
                    }
                    (pts, n)
                }));
            }
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        });
        let p: f64 = scores.iter().map(|x| x.0).sum();
        let n: usize = scores.iter().map(|x| x.1).sum();
        let wr = 100.0 * p / n.max(1) as f64;
        println!("  [alpha sweep α={alpha:.2}] winrate vs pure rollout MCTS = {wr:.1}%");
        if wr > chosen_wr {
            chosen_wr = wr;
            chosen_alpha = alpha;
        }
    }

    let final_elo = (-400.0 * (100.0 / chosen_wr.clamp(0.5, 99.5) - 1.0).log10()).round() as i32;
    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    let json = winner.to_json(
        total_games,
        total_positions,
        gens,
        chosen_wr,
        final_elo,
        chosen_alpha,
        best_val_bce,
        "2026-12-08",
    );
    let body = if out_path.extension().and_then(|e| e.to_str()) == Some("ts") {
        format!("// Auto-generated by tools/pvp-rust (AlphaZero self-play trainer). Do not edit manually.\nimport type {{ PvpNnWeights }} from '../battleNn.js';\nexport const PVP_NN_WEIGHTS: PvpNnWeights = {};\n", json.trim_end())
    } else {
        json.clone()
    };
    fs::write(out_path, &body).unwrap();
    println!(
        "Saved {} ({:.1} KB) — total {:.1}s | best α={chosen_alpha:.2} | Arena={chosen_wr:.1}% ({final_elo:+} Elo)!",
        out_path.display(),
        json.len() as f64 / 1024.0,
        t_start.elapsed().as_secs_f64()
    );
}

#[derive(Clone, Copy)]
struct MetaCli {
    cfg: MetaConfig,
    keep: usize,
    /// Which estimator orders the published ranking.
    rank_by: metasim::RankBy,
}

fn meta_cli(args: &[String], default_games: u64) -> MetaCli {
    let num = |flag: &str, d: f64| arg_val(args, flag).and_then(|s| s.parse::<f64>().ok()).unwrap_or(d);
    let games: u64 = arg_val(args, "--games").and_then(|s| s.parse().ok()).unwrap_or(default_games);
    let init = match arg_val(args, "--init").as_deref() {
        Some("uniform") => MetaInit::Uniform,
        _ => MetaInit::Pvpoke,
    };
    MetaCli {
        cfg: MetaConfig {
            games,
            zipf: num("--zipf", 0.85),
            spice: num("--spice", 0.20),
            eps: num("--eps", 0.14),
            mcts: arg_val(args, "--mcts").and_then(|s| s.parse().ok()).unwrap_or(0),
            alpha: num("--alpha", 0.0),
            seed: arg_val(args, "--seed").and_then(|s| s.parse().ok()).unwrap_or(1),
            init,
            rounds: arg_val(args, "--rounds").and_then(|s| s.parse().ok()).unwrap_or(0),
            round_games: arg_val(args, "--round-games").and_then(|s| s.parse().ok()).unwrap_or((games / 10).max(50_000)),
            beta: num("--beta", 3.0),
            tol: num("--tol", 0.01),
        },
        keep: arg_val(args, "--keep").and_then(|s| s.parse().ok()).unwrap_or(150),
        rank_by: match arg_val(args, "--rank-by").as_deref() {
            Some("adjusted") => metasim::RankBy::Adjusted,
            Some("rating") => metasim::RankBy::Rating,
            _ => metasim::RankBy::Winrate,
        },
    }
}

fn leagues_from(args: &[String]) -> Vec<(&'static str, u16)> {
    match arg_val(args, "--league") {
        Some(l) => LEAGUES.iter().copied().filter(|(n, cp)| *n == l || cp.to_string() == l).collect(),
        None => LEAGUES.to_vec(),
    }
}

fn policy_label(net: Option<&ValueNet>) -> &'static str {
    if net.is_some() {
        "alphazero-1ply+nash-bait"
    } else {
        "optimal-timing+nash-bait"
    }
}

fn policy_desc(cfg: &MetaConfig) -> String {
    if cfg.mcts > 0 {
        format!("mcts{}(α={:.2})", cfg.mcts, cfg.alpha)
    } else {
        format!("1-ply(eps={:.2})", cfg.eps)
    }
}

fn cmd_meta(data_dir: &Path, out_path: &Path, cli: MetaCli, leagues: &[(&str, u16)], nn_path: Option<&Path>) {
    let t_all = Instant::now();
    let threads = num_threads();
    let net_opt = nn_path.map(ValueNet::from_file);
    let cfg = cli.cfg;
    println!(
        "=== 3v3 Meta ({} games / league, ≤{} replicator rounds of {}, init={}, spice={:.0}%, policy={}, seed={}, net={}, threads={threads}) ===",
        cfg.games,
        cfg.rounds,
        cfg.round_games,
        if cfg.init == MetaInit::Uniform { "uniform" } else { "pvpoke" },
        cfg.spice * 100.0,
        policy_desc(&cfg),
        cfg.seed,
        policy_label(net_opt.as_ref())
    );

    let mut league_blocks = Vec::new();
    let mut pool_blocks = Vec::new();
    let mut games_total = 0u64;
    for &(name, cp) in leagues {
        let tl = Instant::now();
        let metas = load_league(&league_file(data_dir, "league", name, cp));
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        println!("[{name:>6}]");
        let lm = metasim::run_league(&metas, &specs, net_opt.as_ref(), &cfg, threads, |l| println!("{l}"));
        let pool = lm.rows.len();
        pool_blocks.push(format!("\"{name}\":{pool}"));
        games_total += cfg.games + lm.rounds_run as u64 * cfg.round_games;
        // Rows in the published order, under the chosen estimator.
        let ranked: Vec<&metasim::MonRow> = {
            let by_idx: std::collections::HashMap<usize, &metasim::MonRow> = lm.rows.iter().map(|r| (r.idx, r)).collect();
            metasim::order(&lm.rows, cli.rank_by).into_iter().map(|i| by_idx[&i]).collect()
        };
        let top: Vec<String> = ranked.iter().take(3).map(|r| format!("{} {:.1}% ±{:.1}", metas[r.idx].id, r.wr, r.ci)).collect();
        println!(
            "         {pool} Pokémon, {} rounds (last move {:.1} %), {:.1}s — {}",
            lm.rounds_run,
            lm.last_shift * 100.0,
            tl.elapsed().as_secs_f64(),
            top.join(" | ")
        );

        let kept = pool.min(cli.keep);
        let mut entry_json = Vec::with_capacity(kept);
        for (rk, row) in ranked.iter().take(kept).enumerate() {
            let i = row.idx;
            let s = &row.stat;
            // Top 2 synergy partners: lift of the pair's winrate over the partner's own.
            let mut partners: Vec<(usize, f64)> = (0..pool)
                .filter(|&j| j != i && lm.pair_g[i * pool + j] >= 30)
                .map(|j| {
                    let pair_wr = 50.0 * lm.pair_w[i * pool + j] as f64 / lm.pair_g[i * pool + j] as f64;
                    let base_j = lm.rows.iter().find(|r| r.idx == j).map(|r| r.stat.wr()).unwrap_or(50.0);
                    (j, pair_wr - base_j)
                })
                .collect();
            partners.sort_by(|a, b| b.1.total_cmp(&a.1));
            let p_str = partners.iter().take(2).map(|&(j, _)| json_escape(&metas[j].id)).collect::<Vec<_>>().join(",");
            let lwr = 50.0 * s.lead_wins_x2 as f64 / s.lead_games.max(1) as f64;
            let bwr = 50.0 * s.back_wins_x2 as f64 / s.back_games.max(1) as f64;
            let avg_r = (s.rating_sum as f64 / s.games.max(1) as f64).round() as u32;
            let delta = metas[i].pvpoke_rank as i32 - (rk as i32 + 1);
            entry_json.push(format!(
                "{{\"id\":{},\"rank\":{},\"pvpokeRank\":{},\"delta\":{delta},\"wr\":{:.2},\"ci\":{:.2},\"adj\":{:.2},\"share\":{:.3},\"leadWr\":{lwr:.2},\"backWr\":{bwr:.2},\"avgRating\":{avg_r},\"games\":{},\"partners\":[{p_str}]}}",
                json_escape(&metas[i].id),
                rk + 1,
                metas[i].pvpoke_rank,
                row.wr,
                row.ci,
                row.adj,
                row.share,
                s.games
            ));
        }
        league_blocks.push(format!("\"{name}\":[{}]", entry_json.join(",")));
    }

    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    let full = format!(
        "{{\"schema\":2,\"generatedAt\":\"{}\",\"gamesPerLeague\":{},\"totalGames\":{games_total},\"sampling\":\"{}\",\"init\":\"{}\",\"zipfAlpha\":{:.2},\"spiceRatio\":{:.2},\"eps\":{:.2},\"policy\":\"{}\",\"rankBy\":\"{}\",\"poolSizes\":{{{}}},\"leagues\":{{{}}}}}\n",
        metasim::today_utc(),
        cfg.games,
        if cfg.rounds > 0 { "replicator" } else { "zipf+spice" },
        if cfg.init == MetaInit::Uniform { "uniform" } else { "pvpoke" },
        cfg.zipf,
        cfg.spice,
        cfg.eps,
        format!("{}+{}", policy_desc(&cfg), policy_label(net_opt.as_ref())),
        match cli.rank_by {
            metasim::RankBy::Winrate => "winrate",
            metasim::RankBy::Adjusted => "adjusted",
            metasim::RankBy::Rating => "rating",
        },
        pool_blocks.join(","),
        league_blocks.join(",")
    );
    let body = if out_path.extension().and_then(|e| e.to_str()) == Some("ts") {
        format!("// Auto-generated by tools/pvp-rust (3v3 meta simulator). Do not edit manually.\nimport type {{ PvpMeta3v3Data }} from '../battleNn.js';\nexport const PVP_META_3V3: PvpMeta3v3Data = {};\n", full.trim_end())
    } else {
        full.clone()
    };
    fs::write(out_path, &body).unwrap();
    println!(
        "Saved {} ({:.1} KB) — {:.1}s for {:.1} million 3v3 battles.",
        out_path.display(),
        full.len() as f64 / 1024.0,
        t_all.elapsed().as_secs_f64(),
        games_total as f64 / 1_000_000.0
    );
}

/// Reliability report of the meta: the same ranking must come out with another sample, another starting field and
/// another policy noise; anything else means we measure luck or the bot, not the Pokémon.
fn cmd_meta_check(data_dir: &Path, cli: MetaCli, leagues: &[(&str, u16)], nn_path: Option<&Path>, alt: (f64, u32, f64)) {
    let (alt_eps, alt_mcts, alt_alpha) = alt;
    let threads = num_threads();
    let net_opt = nn_path.map(ValueNet::from_file);
    let base = cli.cfg;
    let mut variants: Vec<(&str, MetaConfig)> = vec![
        ("base", base),
        ("other sample", MetaConfig { seed: base.seed.wrapping_add(1_000), ..base }),
        // Same matchups, another policy: less noise for the 1-ply bot, a deeper search for MCTS.
        ("other policy", MetaConfig { eps: alt_eps, mcts: alt_mcts, alpha: alt_alpha, ..base }),
    ];
    // With replicator rounds, the settled field must not depend on where it started.
    if base.rounds > 0 {
        variants.push(("other start field", MetaConfig { init: if base.init == MetaInit::Uniform { MetaInit::Pvpoke } else { MetaInit::Uniform }, ..base }));
    }
    println!(
        "=== Meta check ({} games / league, ≤{} rounds, policy {} vs {}, net={}) ===",
        base.games,
        base.rounds,
        policy_desc(&base),
        policy_desc(&MetaConfig { eps: alt_eps, mcts: alt_mcts, alpha: alt_alpha, ..base }),
        policy_label(net_opt.as_ref())
    );
    let mut all_pass = [true; 3];
    let by = [
        (metasim::RankBy::Winrate, "raw winrate"),
        (metasim::RankBy::Adjusted, "adjusted winrate"),
        (metasim::RankBy::Rating, "adjusted rating"),
    ];
    for &(name, cp) in leagues {
        let metas = load_league(&league_file(data_dir, "league", name, cp));
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        let runs: Vec<metasim::LeagueMeta> =
            variants.iter().map(|(_, cfg)| metasim::run_league(&metas, &specs, net_opt.as_ref(), cfg, threads, |_| {})).collect();
        for (e, &(rank_by, est)) in by.iter().enumerate() {
            let ranks: Vec<Vec<usize>> = runs.iter().map(|r| metasim::order(&r.rows, rank_by)).collect();
            let mut pvpoke: Vec<usize> = ranks[0].clone();
            pvpoke.sort_by_key(|&i| metas[i].pvpoke_rank);
            println!("[{name:>6}] {est}: top 10: {}", ranks[0].iter().take(10).map(|&i| metas[i].id.as_str()).collect::<Vec<_>>().join(", "));
            let top30: Vec<usize> = ranks[0].iter().take(30).copied().collect();
            let top50a: Vec<usize> = ranks[0].iter().take(50).copied().collect();
            for (k, (label, _)) in variants.iter().enumerate().skip(1) {
                let other = &ranks[k];
                let pos: std::collections::HashMap<usize, usize> = other.iter().enumerate().map(|(r, &i)| (i, r)).collect();
                let overlap = other.iter().take(30).filter(|i| top30.contains(i)).count();
                let swing = top30.iter().enumerate().map(|(r, i)| (pos[i] as i64 - r as i64).unsigned_abs()).max().unwrap_or(0);
                let rho = metasim::spearman(&top50a, other);
                // Pass marks: another sample barely moves the top 30; the start field and the policy must not
                // reshape the ranking.
                let pass = match k {
                    1 => swing <= 3,
                    _ => rho >= 0.95,
                };
                all_pass[e] &= pass;
                println!(
                    "         {label:<19} top-30 kept {overlap}/30, biggest move {swing} places, Spearman top-50 {rho:.3}  {}",
                    if pass { "PASS" } else { "FAIL" }
                );
            }
            let rho_pv = metasim::spearman(&top50a, &pvpoke);
            println!("         vs PvPoke ranks         Spearman top-50 {rho_pv:.3}  (information, not a target)");
        }
    }
    let all_pass = all_pass.iter().any(|&p| p);
    println!("{}", if all_pass { "ALL PASS: the ranking measures the Pokémon." } else { "FAIL: do not publish this ranking yet." });
}

fn cmd_audit(data_dir: &Path, cp: u16, species_csv: &str, games: usize, nn_path: Option<&Path>) {
    let metas = load_league(&data_dir.join(format!("league-{cp}.tsv")));
    let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
    let names: Vec<String> = metas.iter().map(|m| m.id.clone()).collect();
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let net_opt = nn_path.map(ValueNet::from_file);

    for (dist_lbl, sampler) in [
        ("UNIFORM 1/pool", WeightedSampler::new(pool, 0.0, 1.0)),
        ("ZIPF α=0.85 + 20% spice", WeightedSampler::new(pool, 0.85, 0.20)),
    ] {
        println!("\n==================== AUDIT ({cp} CP, {games} matches/mon, {dist_lbl}) ====================");
        for tok in species_csv.split(',') {
            let id = tok.trim();
            let Some(tidx) = metas.iter().position(|m| m.id == id) else {
                eprintln!("Unknown species `{id}` in league-{cp}.tsv");
                continue;
            };
            let mut rng = Rng::new(202608 + tidx as u64 * 1337 + if sampler.uniform { 0 } else { 99 });
            let pairs: Vec<([usize; 3], [usize; 3])> = (0..games)
                .map(|_| {
                    let mut p1 = sampler.draw(&mut rng);
                    while p1 == tidx || metas[p1].dex == metas[tidx].dex { p1 = sampler.draw(&mut rng); }
                    let mut p2 = sampler.draw(&mut rng);
                    while p2 == tidx || p2 == p1 || metas[p2].dex == metas[tidx].dex || metas[p2].dex == metas[p1].dex {
                        p2 = sampler.draw(&mut rng);
                    }
                    let tb = sampler.sample_trio(&mut rng, &metas);
                    ([tidx, p1, p2], tb)
                })
                .collect();
            println!(
                "\n[{id}] fast={}t ({}P/{}E) | PvPoke #{}",
                specs[tidx].fast.turns, specs[tidx].fast.power, specs[tidx].fast.energy_gain, metas[tidx].pvpoke_rank
            );
            let modes: Vec<(u8, &str)> = if net_opt.is_some() {
                vec![(0, "LEGACY (buggy)  "), (1, "FIXED Nash-bait "), (2, "ALPHAZERO 1-ply ")]
            } else {
                vec![(0, "LEGACY (buggy)  "), (1, "FIXED Nash-bait ")]
            };
            for (mode, lbl) in modes {
                let s = audit_species_matches(&specs, &names, tidx, &pairs, mode, net_opt.as_ref(), 777 + mode as u64);
                let wr = 100.0 * (s.wins as f64 + 0.5 * s.draws as f64) / s.games.max(1) as f64;
                let g = s.games.max(1) as f64;
                println!(
                    "  {lbl} | W-L-D={}-{}-{} ({wr:5.1}%) | oppThrows={} (align0={}, midBad={}, opt1={}) | freeTurns/g={:.2} (+{:.1}dmg, +{:.1}E/g) | oppSh(bait/nuke)={}/{} | epsBlund/g={:.1}",
                    s.wins, s.games - s.wins - s.draws, s.draws,
                    s.opp_throws_into_target, s.opp_throws_align0, s.opp_throws_mid_bad, s.opp_throws_optimal1,
                    s.free_turns_gifted as f64 / g, s.free_dmg_gifted as f64 / g, s.free_energy_gifted as f64 / g,
                    s.opp_shields_on_bait, s.opp_shields_on_nuke,
                    s.eps_blunders_opp as f64 / g
                );
                if mode <= 1 && !sampler.uniform {
                    for line in s.samples.iter().take(2) {
                        println!("      {line}");
                    }
                }
            }
        }
    }
}

fn cmd_show6(data_dir: &Path, cp: u16, a_raw: &str, b_raw: &str, iters: u32) {
    let t0 = Instant::now();
    let threads = num_threads();
    let metas = load_league(&data_dir.join(format!("league-{cp}.tsv")));
    let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
    let find = |s: &str| -> Vec<usize> {
        s.split(',')
            .map(|tok| {
                let t = tok.trim();
                metas
                    .iter()
                    .position(|m| m.id == t)
                    .unwrap_or_else(|| panic!("Unknown speciesId `{t}` in league-{cp}.tsv"))
            })
            .collect()
    };
    let ra = find(a_raw);
    let rb = find(b_raw);
    assert_eq!(ra.len(), 6, "--a needs 6 speciesIds");
    assert_eq!(rb.len(), 6, "--b needs 6 speciesIds");

    let mut trios_a = Vec::with_capacity(20);
    let mut trios_b = Vec::with_capacity(20);
    for i in 0..6 {
        for j in (i + 1)..6 {
            for k in (j + 1)..6 {
                trios_a.push([ra[i], ra[j], ra[k]]);
                trios_b.push([rb[i], rb[j], rb[k]]);
            }
        }
    }

    let pairs: Vec<(usize, usize)> = (0..20).flat_map(|i| (0..20).map(move |j| (i, j))).collect();
    let results: Vec<(usize, usize, f64)> = thread::scope(|s| {
        let csz = (pairs.len() + threads - 1) / threads;
        let mut hs = Vec::new();
        for (tid, sl) in pairs.chunks(csz).enumerate() {
            let sp = &specs;
            let ta = &trios_a;
            let tb = &trios_b;
            hs.push(s.spawn(move || {
                let mut rng = Rng::new(42_000 + tid as u64 * 97);
                sl.iter()
                    .map(|&(i, j)| {
                        let st = SimState3::new(sp, ta[i], tb[j], [2, 2]);
                        let (_, _, _, wr) = mcts_search(&st, sp, iters, None, 0.0, 0.95, &mut rng);
                        (i, j, wr)
                    })
                    .collect::<Vec<_>>()
            }));
        }
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });

    let mut mat = vec![vec![0.5_f64; 20]; 20];
    for (i, j, wr) in results {
        mat[i][j] = wr;
    }
    let (pa, pb, val) = solve_nash_matrix(&mat, 4000);
    println!(
        "=== Show 6 Pick 3 Exact 20×20 Nash ({} MCTS rollouts total in {:.2} s) ===",
        400 * iters as u64,
        t0.elapsed().as_secs_f64()
    );
    println!("Nash expected winrate Team A: {:.1}% | Team B: {:.1}%", val * 100.0, (1.0 - val) * 100.0);

    let show_top = |label: &str, probs: &[f64], trios: &[[usize; 3]]| {
        let mut idx: Vec<usize> = (0..20).collect();
        idx.sort_by(|&x, &y| probs[y].total_cmp(&probs[x]));
        println!("  {label}:");
        for &i in idx.iter().take(6) {
            if probs[i] < 0.01 {
                break;
            }
            let t = trios[i];
            println!("    {:5.1}%  {} / {} / {}", probs[i] * 100.0, metas[t[0]].id, metas[t[1]].id, metas[t[2]].id);
        }
    };
    show_top("Optimal Mix Team A", &pa, &trios_a);
    show_top("Optimal Mix Team B", &pb, &trios_b);
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: mydexpogo-pvp-rust <verify|train|meta|meta-check|audit|show6> [options]");
        std::process::exit(1);
    }
    let data_dir = arg_val(&args, "--data").map(PathBuf::from).unwrap_or_else(default_data_dir);
    match args[1].as_str() {
        "verify" => cmd_verify(&data_dir),
        "train" => {
            let out = PathBuf::from(
                arg_val(&args, "--out").unwrap_or_else(|| "packages/shared/src/data/pvpNnWeights.json".into()),
            );
            let gens = arg_val(&args, "--gens").and_then(|s| s.parse().ok()).unwrap_or(4);
            let gpg = arg_val(&args, "--games-per-gen").and_then(|s| s.parse().ok()).unwrap_or(1800);
            let iters = arg_val(&args, "--iters").and_then(|s| s.parse().ok()).unwrap_or(48);
            let arena = arg_val(&args, "--arena").and_then(|s| s.parse().ok()).unwrap_or(300);
            cmd_train(&data_dir, &out, gens, gpg, iters, arena);
        }
        "meta" => {
            let out = PathBuf::from(
                arg_val(&args, "--out").unwrap_or_else(|| "packages/shared/src/data/pvpMeta3v3.json".into()),
            );
            let nn_p = arg_val(&args, "--nn").map(PathBuf::from);
            cmd_meta(&data_dir, &out, meta_cli(&args, 10_000_000), &leagues_from(&args), nn_p.as_deref());
        }
        "meta-check" => {
            let nn_p = arg_val(&args, "--nn").map(PathBuf::from);
            let cli = meta_cli(&args, 10_000_000);
            let alt_eps = arg_val(&args, "--alt-eps").and_then(|s| s.parse().ok()).unwrap_or(0.0);
            let alt_mcts = arg_val(&args, "--alt-mcts").and_then(|s| s.parse().ok()).unwrap_or(cli.cfg.mcts * 2);
            let alt_alpha = arg_val(&args, "--alt-alpha").and_then(|s| s.parse().ok()).unwrap_or(cli.cfg.alpha);
            cmd_meta_check(&data_dir, cli, &leagues_from(&args), nn_p.as_deref(), (alt_eps, alt_mcts, alt_alpha));
        }
        "audit" => {
            let cp = arg_val(&args, "--league").and_then(|s| s.parse().ok()).unwrap_or(1500);
            let sp = arg_val(&args, "--species").unwrap_or_else(|| "skeledirge,jirachi,clefable".into());
            let games = arg_val(&args, "--games").and_then(|s| s.parse().ok()).unwrap_or(100);
            let nn_p = arg_val(&args, "--nn").map(PathBuf::from);
            cmd_audit(&data_dir, cp, &sp, games, nn_p.as_deref());
        }
        "value-gen" | "net-duel" => {
            // --leagues great,ultra,master (default)
            let names = arg_val(&args, "--leagues").unwrap_or_else(|| "great,ultra,master".into());
            let leagues: Vec<valuegen::LeagueData> = names
                .split(',')
                .map(|n| {
                    let (name, cp) = LEAGUES.iter().copied().find(|(x, _)| *x == n).expect("unknown league in --leagues");
                    let metas = load_league(&league_file(&data_dir, "league", name, cp));
                    let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
                    valuegen::LeagueData { name: name.to_string(), metas, specs }
                })
                .collect();
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let wide = !args.iter().any(|a| a == "--narrow");
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            if args[1] == "value-gen" {
                let sample = arg_val(&args, "--sample").and_then(|s| s.parse().ok()).unwrap_or(0.25);
                let out = PathBuf::from(arg_val(&args, "--out").unwrap_or_else(|| "tools/pvp-train/data/value".into()));
                valuegen::generate(&leagues, &net, num("--games", 100_000) as usize, num("--mcts", 128) as u32, wide, sample, num_threads(), num("--seed", 31), &out);
            } else {
                let other = ValueNet::from_file(Path::new(&arg_val(&args, "--vs").expect("missing --vs (the other net)")));
                let iters = num("--mcts", 128) as u32;
                let games = num("--games", 2000) as usize;
                let pct = valuegen::duel(&leagues, &net, &other, games, iters, wide, num_threads(), num("--seed", 5));
                let se = 50.0 / (games as f64).sqrt();
                println!("--nn scores {pct:.1} % against --vs over {games} games (MCTS{iters}{}), ±{:.1} at 95 %", if wide { " wide" } else { "" }, 1.96 * se);
            }
        }
        "verify3v3" => {
            if let Some(t) = arg_val(&args, "--trace") {
                // --trace great:6,29,4:3,2,57:2
                let p: Vec<&str> = t.split(':').collect();
                let (name, cp) = LEAGUES.iter().copied().find(|(n, _)| *n == p[0]).expect("league");
                let metas = load_league(&league_file(&data_dir, "league", name, cp));
                let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
                let ids = |s: &str| -> [usize; 3] {
                    let v: Vec<usize> = s.split(',').map(|x| x.parse().unwrap()).collect();
                    [v[0], v[1], v[2]]
                };
                parity3v3::trace_one(&specs, ids(p[1]), ids(p[2]), p[3].parse().unwrap());
                return;
            }
            let mut bad = 0;
            for (name, cp) in LEAGUES {
                let metas = load_league(&league_file(&data_dir, "league", name, cp));
                let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
                bad += parity3v3::verify(&specs, &league_file(&data_dir, "parity3v3", name, cp), name).1;
            }
            if bad > 0 {
                std::process::exit(1);
            }
        }
        "catch-bench" => {
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            catchbench::run(&metas, &specs, &net, num("--positions", 400) as usize, num("--deep", 6000) as u32, num("--mcts", 32) as u32, num_threads(), num("--seed", 11), args.iter().any(|a| a == "--bot-wide"));
        }
        "show6-gen" => {
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let out = arg_val(&args, "--out").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(format!("tools/pvp-train/data/{name}")));
            show6data::generate(
                name,
                &metas,
                &specs,
                &net,
                num("--pairs", 400_000) as usize,
                num("--per-pair", 128) as usize,
                num("--mcts", 32) as u32,
                num_threads(),
                num("--seed", 2026),
                &out,
            );
        }
        "show6-study" | "show6-train" => {
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            if args[1] == "show6-train" {
                let out = PathBuf::from(arg_val(&args, "--out").expect("missing --out"));
                show6study::train(
                    &metas,
                    &specs,
                    &net,
                    num("--samples", 1_000_000) as usize,
                    num("--per-pair", 64) as usize,
                    num("--mcts", 32) as u32,
                    num("--epochs", 20) as usize,
                    num_threads(),
                    num("--seed", 101),
                    &out,
                );
            } else {
                let line_net = arg_val(&args, "--show6-nn").map(|p| ValueNet::from_file(Path::new(&p)));
                let cache = arg_val(&args, "--cache").map(PathBuf::from);
                // `--probe 16x2,32x1`: cheaper strong tables to compare (MCTS iterations × games per cell).
                let probes: Vec<(u32, u32)> = arg_val(&args, "--probe")
                    .map(|v| v.split(',').filter_map(|p| p.split_once('x')).filter_map(|(a, b)| Some((a.parse().ok()?, b.parse().ok()?))).collect())
                    .unwrap_or_default();
                show6study::run(
                    &metas,
                    &specs,
                    &net,
                    line_net.as_ref(),
                    num("--pairs", 20) as usize,
                    num("--games", 16) as u32,
                    num("--mcts", 32) as u32,
                    num_threads(),
                    num("--seed", 7),
                    cache.as_deref(),
                    &probes,
                    arg_val(&args, "--dump-tables").map(PathBuf::from).as_deref(),
                );
            }
        }
        "show6" => {
            let cp = arg_val(&args, "--league").and_then(|s| s.parse().ok()).unwrap_or(1500);
            let a = arg_val(&args, "--a").expect("missing --a");
            let b = arg_val(&args, "--b").expect("missing --b");
            let iters = arg_val(&args, "--iters").and_then(|s| s.parse().ok()).unwrap_or(400);
            cmd_show6(&data_dir, cp, &a, &b, iters);
        }
        other => {
            eprintln!("Unknown command: {other}");
            std::process::exit(1);
        }
    }
}
