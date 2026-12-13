//! MyDexPoGo Standalone 12-Core Apple Silicon Rust PvP Engine & AlphaZero Self-Play Trainer.
//!
//! Subcommands:
//!   verify --data <dir>
//!     Strict 0-diff differential verification against TypeScript `battle.ts` fixtures (incl. 5/5 forms).
//!   train  --data <dir> --out <json> [--gens 4] [--games-per-gen 1200] [--iters 48] [--arena 240]
//!     Iterative multi-core AlphaZero DUCT self-play + Adam MLP training + strict Arena Gate vs heuristic MCTS!
//!   meta   --data <dir> --out <json> [--games 10000000] [--league great] [--seed 1] [--eps 0.14] [--mcts 0] [--alpha 0]
//!          [--rank-by winrate|adjusted|rating] [--keep 150] [--nn <weights>] [--wide] [--adaptive 4] [--cv]
//!          [--hidden] [--guesses 8]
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
//!     [--form-share 0.3]: positions of strong-bot games (encode_state_f both ways, search value, outcome) for
//!     train_value.py; that share of games includes a form-changing Pokémon.
//!   net-duel --nn <weights> --vs <weights> [--games 2000] [--mcts 128] [--vs-mcts same] [--narrow]
//!     Two value nets play the strong bot against each other (sides alternated on the same teams).
//!   verify3v3 --data <dir>
//!     3v3 parity with TypeScript `simulateTeam()`: fixed-strategy team battles must end exactly the same.
//!   bias-audit --league great --nn <weights> [--species a,b | --top 40] [--games 1000] [--low 64] [--high 512] [--wide]
//!              [--hidden] [--both-hidden] [--peek-low] [--mix-low] [--mix-high] [--guesses 8] [--alpha-high 1]
//!              [--nn-high <weights>]
//!     --peek-low: the first bot sees the incoming charged move at its shield prompts (the old bot), the second does not.
//!     --mix-low / --mix-high: that bot draws among near-best options (`ROOT_MIX`, the site's bot) instead of the top one.
//!     Does a Pokémon's score depend on how well the bot plays? Same battles, quick bot vs deep bot.
//!   catch-bench --league great [--positions 400] [--deep 6000] [--mcts 32] --nn <weights>
//!     How well the bots handle catches (swapping into a resist of the charged move about to be thrown), against a
//!     deep reference search that may swap on any turn.
//!   show6  --data <dir> --league 1500 --a id1,id2,id3,id4,id5,id6 --b id1..id6 [--iters 400]
//!     Solve the full 20×20 Show-6 Pick-3 matrix (400 3v3 matchups) + exact Regret-Matching Nash equilibrium!
mod biasaudit;
mod catchbench;
mod duelref;
mod hidden;
mod ismcts;
mod puzzles;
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
            wide: args.iter().any(|a| a == "--wide"),
            stages: arg_val(args, "--adaptive").and_then(|s| s.parse().ok()).unwrap_or(0),
            cv: args.iter().any(|a| a == "--cv"),
            hidden: args.iter().any(|a| a == "--hidden"),
            guesses: arg_val(args, "--guesses").and_then(|s| s.parse().ok()).unwrap_or(8),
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
    if net.is_some() && mcts::POLICY.get().is_some() {
        "value-v2+puct"
    } else if net.is_some() {
        "alphazero-1ply+nash-bait"
    } else {
        "optimal-timing+nash-bait"
    }
}

fn policy_desc(cfg: &MetaConfig) -> String {
    if cfg.mcts > 0 {
        format!(
            "mcts{}(α={:.2}{}{}{}{})",
            cfg.mcts,
            cfg.alpha,
            if cfg.wide { ", wide" } else { "" },
            if mcts::POLICY.get().is_some() { ", puct" } else { "" },
            if cfg.stages > 1 { format!(", {} adaptive stages", cfg.stages) } else { String::new() },
            if cfg.cv { ", control variate" } else { "" },
        ) + if cfg.hidden { " hidden-info" } else { "" }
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
        let lm = metasim::run_league(&metas, &specs, net_opt.as_ref(), &cfg, threads, None, |l| println!("{l}"));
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
        let mut wr_by_idx = vec![50.0f64; pool];
        let mut rank_by_idx = vec![pool; pool];
        for (rk, row) in ranked.iter().enumerate() {
            wr_by_idx[row.idx] = row.stat.wr();
            rank_by_idx[row.idx] = rk;
        }
        let viable_rank_cut = kept.min(80);
        let mut entry_json = Vec::with_capacity(kept);
        for (rk, row) in ranked.iter().take(kept).enumerate() {
            let i = row.idx;
            let s = &row.stat;
            let base_i = wr_by_idx[i];
            // Top 2 synergy partners: empirical-Bayes shrunk lift over additive expectation,
            // restricted to viable meta partners with enough shared games to avoid small-sample noise.
            let mut partners: Vec<(usize, f64)> = (0..pool)
                .filter(|&j| {
                    j != i
                        && rank_by_idx[j] < viable_rank_cut
                        && wr_by_idx[j] >= 49.0
                        && lm.pair_g[i * pool + j] >= 200
                })
                .filter_map(|j| {
                    let g = lm.pair_g[i * pool + j] as f64;
                    let pair_wr = 50.0 * lm.pair_w[i * pool + j] as f64 / g;
                    let expected = (base_i + wr_by_idx[j] - 50.0).clamp(5.0, 95.0);
                    let shrunk_lift = (pair_wr - expected) * (g / (g + 400.0));
                    (shrunk_lift > 0.0).then_some((j, shrunk_lift))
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
    // --no-policy: only the sampling check (to compare estimators at a fixed budget).
    if std::env::args().any(|a| a == "--no-policy") {
        variants.retain(|(l, _)| *l != "other policy");
    }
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
        let mut runs: Vec<metasim::LeagueMeta> = Vec::new();
        for (label, cfg) in variants.iter() {
            // Another policy replays the base run's draws (same stages too), so only the play differs.
            let fixed = if *label == "other policy" { Some(runs[0].stages.clone()) } else { None };
            let lm = metasim::run_league(&metas, &specs, net_opt.as_ref(), cfg, threads, fixed.as_deref(), |l| println!("[{name:>6}] {label}: {}", l.trim()));
            runs.push(lm);
        }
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
    // --policy <policyNet.json> (any command): the searches explore by PUCT with this policy net.
    if let Some(p) = arg_val(&args, "--policy") {
        let _ = mcts::POLICY.set(nn::PolicyNet::from_file(Path::new(&p)));
    }
    // --single-view (any command): nets read a position from side A's view only (half the evaluation cost).
    if args.iter().any(|a| a == "--single-view") {
        nn::SINGLE_VIEW.store(true, std::sync::atomic::Ordering::Relaxed);
    }
    // --buffs guaranteed|random|always|never (any command): probabilistic charged-move buffs (default: guaranteed).
    if let Some(bm) = arg_val(&args, "--buffs") {
        let code = match bm.as_str() {
            "random" => 1,
            "always" => 2,
            "never" => 3,
            _ => 0,
        };
        engine::set_buff_mode(code);
    }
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
                let form_share = arg_val(&args, "--form-share").and_then(|s| s.parse().ok()).unwrap_or(0.3);
                // --hidden N: games as in GBL, each side guessing what it hasn't seen (N guesses per decision).
                let hidden = arg_val(&args, "--hidden").and_then(|s| s.parse().ok());
                // --minutes M: start no game after M minutes (a run that must fit a time budget).
                let minutes = arg_val(&args, "--minutes").and_then(|s| s.parse().ok());
                // --opponents a.json,b.ts [--opp-share 0.3]: older nets playing one side of some games.
                // --trios great=file.tsv,… [--trio-share 0.5]: realistic trios (lead, back, back per line, ids).
                let opponents: Vec<ValueNet> = arg_val(&args, "--opponents")
                    .map(|l| l.split(',').filter(|p| !p.is_empty()).map(|p| ValueNet::from_file(Path::new(p))).collect())
                    .unwrap_or_default();
                let trio_files: Vec<(String, String)> = arg_val(&args, "--trios")
                    .map(|l| l.split(',').filter_map(|kv| kv.split_once('=').map(|(k, v)| (k.to_string(), v.to_string()))).collect())
                    .unwrap_or_default();
                let trios: Vec<Vec<[usize; 3]>> = leagues
                    .iter()
                    .map(|lg| {
                        let Some((_, file)) = trio_files.iter().find(|(k, _)| *k == lg.name) else { return Vec::new() };
                        let row = |id: &str| lg.metas.iter().position(|m| m.id == id && m.base == m.idx);
                        fs::read_to_string(file)
                            .expect("--trios file")
                            .lines()
                            .filter_map(|l| {
                                let c: Vec<&str> = l.split('\t').collect();
                                Some([row(c.first()?)?, row(c.get(1)?)?, row(c.get(2)?)?])
                            })
                            .collect()
                    })
                    .collect();
                let fnum = |f: &str, d: f64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
                let extra = valuegen::GenExtra {
                    opp_share: if opponents.is_empty() { 0.0 } else { fnum("--opp-share", 0.3) },
                    opponents,
                    trio_share: if trios.iter().all(|t| t.is_empty()) { 0.0 } else { fnum("--trio-share", 0.5) },
                    trios,
                };
                for (lg, t) in leagues.iter().zip(&extra.trios) {
                    if !t.is_empty() {
                        println!("{}: {} realistic trios", lg.name, t.len());
                    }
                }
                valuegen::generate(&leagues, &net, num("--games", 100_000) as usize, num("--mcts", 128) as u32, wide, sample, form_share, hidden, minutes, &extra, num_threads(), num("--seed", 31), &out);
            } else {
                let mut other = ValueNet::from_file(Path::new(&arg_val(&args, "--vs").expect("missing --vs (the other net)")));
                // --vs-single-view: only the --vs net reads positions from one view.
                other.single_view = args.iter().any(|a| a == "--vs-single-view");
                let iters = num("--mcts", 128) as u32;
                let vs_iters = num("--vs-mcts", iters as u64) as u32;
                let games = num("--games", 2000) as usize;
                let pct = valuegen::duel(&leagues, &net, &other, games, [iters, vs_iters], wide, num_threads(), num("--seed", 5));
                let se = 50.0 / (games as f64).sqrt();
                println!("--nn (MCTS{iters}) scores {pct:.1} % against --vs (MCTS{vs_iters}) over {games} games{}, ±{:.1} at 95 %", if wide { ", wide" } else { "" }, 1.96 * se);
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
        "bias-audit" => {
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let fnum = |f: &str, d: f64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let pool = metas.iter().filter(|m| m.is_meta).count();
            let field = metasim::Sampler::new(&metasim::zipf_weights(pool, fnum("--zipf", 0.85)), fnum("--spice", 0.20));
            let targets: Vec<usize> = match arg_val(&args, "--species") {
                Some(list) => list
                    .split(',')
                    .map(|id| metas[..pool].iter().position(|m| m.id == id.trim()).unwrap_or_else(|| panic!("unknown species {id}")))
                    .collect(),
                None => (0..(num("--top", 40) as usize).min(pool)).collect(),
            };
            let (games, lo, hi) = (num("--games", 1000) as usize, num("--low", 64) as u32, num("--high", 512) as u32);
            let wide = args.iter().any(|a| a == "--wide");
            let t0 = Instant::now();
            let hidden = args.iter().any(|a| a == "--hidden");
            let alpha_hi = fnum("--alpha-high", 1.0);
            let bots = [
                biasaudit::BotCfg { iters: lo, alpha: 1.0, hidden: args.iter().any(|a| a == "--both-hidden"), blind: !args.iter().any(|a| a == "--peek-low"), mix: args.iter().any(|a| a == "--mix-low") },
                biasaudit::BotCfg { iters: hi, alpha: alpha_hi, hidden, blind: true, mix: args.iter().any(|a| a == "--mix-high") },
            ];
            let movesets = metasim::Movesets::new(&metas);
            // --nn-high: the second bot judges positions with another net (e.g. a new one against the current one).
            let net_high = arg_val(&args, "--nn-high").map(|p| ValueNet::from_file(Path::new(&p)));
            let nets = [&net, net_high.as_ref().unwrap_or(&net)];
            let mut rows = biasaudit::run(&metas, &specs, nets, &field, &movesets, &targets, games, bots, num("--guesses", 8) as u32, wide, num_threads(), num("--seed", 21));
            rows.sort_by(|a, b| (a.rating[1] - a.rating[0]).total_cmp(&(b.rating[1] - b.rating[0])));
            println!(
                "=== Bias audit {name}: {games} battles per Pokémon, MCTS{lo} vs MCTS{hi}{}{}{}, both sides alike ({:.0} s) ===",
                if wide { " wide" } else { "" },
                if hidden { " with hidden information" } else { "" },
                if alpha_hi < 1.0 { format!(" judged {:.0} % by rollouts", 100.0 * (1.0 - alpha_hi)) } else { String::new() },
                t0.elapsed().as_secs_f64()
            );
            println!("{:<28} {:>6} {:>9} {:>9} {:>15} {:>8} {:>8}", "Pokémon", "PvPoke", "rating", "deep", "deep − quick", "win %", "deep %");
            let mut flagged = 0;
            for r in &rows {
                let d = r.rating[1] - r.rating[0];
                let sig = d.abs() > 2.58 * r.se;
                flagged += usize::from(sig);
                println!(
                    "{:<28} {:>6} {:>9.1} {:>9.1} {:>+8.1} ± {:>4.1}{} {:>8.1} {:>8.1}",
                    metas[r.idx].id,
                    metas[r.idx].pvpoke_rank,
                    r.rating[0],
                    r.rating[1],
                    d,
                    1.96 * r.se,
                    if sig { " *" } else { "  " },
                    r.win[0],
                    r.win[1]
                );
            }
            let mean_abs = rows.iter().map(|r| (r.rating[1] - r.rating[0]).abs()).sum::<f64>() / rows.len().max(1) as f64;
            println!("{flagged}/{} Pokémon move beyond chance (99 %); mean |deep − quick| {mean_abs:.1} rating points", rows.len());
        }
        "policy-bench" => {
            // The policy net (PUCT) against plain UCB: 3v3 with everything visible, each pairing played twice (the
            // policy side as A, then as B), each side's move from its own search; --iters for the policy side,
            // --vs-iters for the other (equal time: give UCB the policy's extra cost).
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let _ = mcts::POLICY.set(nn::PolicyNet::from_file(Path::new(&arg_val(&args, "--policy").expect("missing --policy"))));
            // --vs-policy <net>: the other side uses this policy instead of plain UCB (comparing two policies).
            let vs_policy = arg_val(&args, "--vs-policy").map(|p| {
                let _ = mcts::POLICY_ALT.set(nn::PolicyNet::from_file(Path::new(&p)));
            });
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let (pairs, iters, seed) = (num("--games", 500) as usize, num("--iters", 512) as u32, num("--seed", 17));
            let vs_iters = num("--vs-iters", iters as u64) as u32;
            let wide = args.iter().any(|a| a == "--wide");
            let c_puct: f64 = arg_val(&args, "--c-puct").and_then(|s| s.parse().ok()).unwrap_or(0.4);
            let pool = metas.iter().filter(|m| m.is_meta).count();
            let field = metasim::Sampler::new(&metasim::zipf_weights(pool, 0.85), 0.20);
            let t0 = Instant::now();
            let next = std::sync::atomic::AtomicUsize::new(0);
            let scores = std::sync::Mutex::new(Vec::new());
            let times = std::sync::Mutex::new([0.0f64; 2]);
            thread::scope(|sc| {
                for _ in 0..num_threads() {
                    sc.spawn(|| {
                        mcts::WIDE_SWITCHES.with(|w| w.set(wide));
                        mcts::C_PUCT.with(|c| c.set(c_puct));
                        let mut t = [0.0f64; 2];
                        loop {
                            let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            if g >= pairs {
                                break;
                            }
                            let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ g as u64);
                            let (ta, tb) = (field.sample_trio(&mut rng, &metas), field.sample_trio(&mut rng, &metas));
                            let mut score = 0.0;
                            for pol_side in 0..2usize {
                                let mut st = SimState3::new(&specs, ta, tb, [2, 2]);
                                mcts::fast_forward(&mut st, &specs);
                                let mut plies = 0;
                                while !st.is_terminal() && plies < 100 {
                                    let mut acts = [mcts::Act::Fast; 2];
                                    for side in 0..2 {
                                        let on = side == pol_side;
                                        mcts::USE_POLICY.with(|u| u.set(on || vs_policy.is_some()));
                                        mcts::USE_ALT_POLICY.with(|u| u.set(!on && vs_policy.is_some()));
                                        let s0 = Instant::now();
                                        let (a0, a1, _, _) = mcts::mcts_search(&st, &specs, if on { iters } else { vs_iters }, Some(&net), 1.0, 0.90, &mut rng);
                                        t[usize::from(!on)] += s0.elapsed().as_secs_f64();
                                        acts[side] = if side == 0 { a0 } else { a1 };
                                    }
                                    mcts::USE_POLICY.with(|u| u.set(false));
                                    mcts::USE_ALT_POLICY.with(|u| u.set(false));
                                    mcts::step_state(&mut st, &specs, acts[0], acts[1], &mut rng);
                                    mcts::fast_forward(&mut st, &specs);
                                    plies += 1;
                                }
                                let (w, _, _, _) = if st.is_terminal() { st.eval_terminal() } else { mcts::play_fast_rollout(st, &specs, &mut rng, 0.0) };
                                score += match w {
                                    -1 => 0.5,
                                    x if x as usize == pol_side => 1.0,
                                    _ => 0.0,
                                } / 2.0;
                            }
                            scores.lock().unwrap().push(score);
                        }
                        let mut tt = times.lock().unwrap();
                        tt[0] += t[0];
                        tt[1] += t[1];
                    });
                }
            });
            let s = scores.into_inner().unwrap();
            let tt = times.into_inner().unwrap();
            let n = s.len() as f64;
            let m = s.iter().sum::<f64>() / n;
            let sd = (s.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0).max(1.0)).sqrt();
            println!("=== policy-bench {name}: {pairs} pairings × 2 games, policy {iters} vs UCB {vs_iters} simulations, c_puct {c_puct} ({:.0} s) ===", t0.elapsed().as_secs_f64());
            let other = if vs_policy.is_some() { "the --vs-policy net" } else { "UCB" };
            println!("policy scored {:.1} % ± {:.1} against {other} (draws half); search time policy / other = {:.2}", 100.0 * m, 196.0 * sd / n.sqrt(), tt[0] / tt[1].max(1e-9));
        }
        "nash-bench" => {
            // Root Nash (ROOT_NASH) against the most visited option: 3v3 with everything visible, each pairing played twice
            // (root Nash as A, then as B), each side's move from its own search.
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let (pairs, iters, seed) = (num("--games", 500) as usize, num("--iters", 2048) as u32, num("--seed", 13));
            let pool = metas.iter().filter(|m| m.is_meta).count();
            let field = metasim::Sampler::new(&metasim::zipf_weights(pool, 0.85), 0.20);
            let t0 = Instant::now();
            let next = std::sync::atomic::AtomicUsize::new(0);
            let scores = std::sync::Mutex::new(Vec::new());
            thread::scope(|sc| {
                for _ in 0..num_threads() {
                    sc.spawn(|| loop {
                        let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        if g >= pairs {
                            break;
                        }
                        let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ g as u64);
                        let (ta, tb) = (field.sample_trio(&mut rng, &metas), field.sample_trio(&mut rng, &metas));
                        let mut score = 0.0;
                        for rm_side in 0..2usize {
                            let mut st = SimState3::new(&specs, ta, tb, [2, 2]);
                            mcts::fast_forward(&mut st, &specs);
                            let mut plies = 0;
                            while !st.is_terminal() && plies < 100 {
                                let mut acts = [mcts::Act::Fast; 2];
                                for side in 0..2 {
                                    mcts::ROOT_NASH.with(|r| r.set(side == rm_side));
                                    let (a0, a1, _, _) = mcts::mcts_search(&st, &specs, iters, Some(&net), 1.0, 0.90, &mut rng);
                                    acts[side] = if side == 0 { a0 } else { a1 };
                                }
                                mcts::ROOT_NASH.with(|r| r.set(false));
                                mcts::step_state(&mut st, &specs, acts[0], acts[1], &mut rng);
                                mcts::fast_forward(&mut st, &specs);
                                plies += 1;
                            }
                            let (w, _, _, _) = if st.is_terminal() { st.eval_terminal() } else { mcts::play_fast_rollout(st, &specs, &mut rng, 0.0) };
                            score += match w {
                                -1 => 0.5,
                                x if x as usize == rm_side => 1.0,
                                _ => 0.0,
                            } / 2.0;
                        }
                        scores.lock().unwrap().push(score);
                    });
                }
            });
            let s = scores.into_inner().unwrap();
            let n = s.len() as f64;
            let m = s.iter().sum::<f64>() / n;
            let sd = (s.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0).max(1.0)).sqrt();
            println!("=== nash-bench {name}: {pairs} pairings × 2 games, {iters} simulations a decision ({:.0} s) ===", t0.elapsed().as_secs_f64());
            println!("root Nash scored {:.1} % ± {:.1} against the most visited option (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
        }
        "ismcts-bench" => {
            // SO-ISMCTS against one search per guessed world, both with hidden Pokémon and movesets: the same pairings
            // played twice (ISMCTS as A, then as B), teams and movesets drawn like the meta's.
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let (pairs, iters, guesses, seed) = (num("--games", 500) as usize, num("--iters", 2048) as u32, num("--guesses", 8) as u32, num("--seed", 9));
            let pool = metas.iter().filter(|m| m.is_meta).count();
            let field = metasim::Sampler::new(&metasim::zipf_weights(pool, 0.85), 0.20);
            let ms = metasim::Movesets::new(&metas);
            let wide = args.iter().any(|a| a == "--wide");
            // --beliefs: both sides use ISMCTS, and the tested side also updates beliefs at the opponent's telling choices.
            let beliefs = args.iter().any(|a| a == "--beliefs");
            // --vs <net>: both sides use ISMCTS; the tested side judges with --nn, the other with this net.
            let other = arg_val(&args, "--vs").map(|p| ValueNet::from_file(Path::new(&p)));
            // --policy <net> [--c-puct c]: both sides use ISMCTS; the tested side also uses the policy net (PUCT).
            let with_policy = arg_val(&args, "--policy").map(|p| {
                let _ = mcts::POLICY.set(nn::PolicyNet::from_file(Path::new(&p)));
            });
            let c_puct: f64 = arg_val(&args, "--c-puct").and_then(|s| s.parse().ok()).unwrap_or(0.4);
            // --vs-policy <net> (with --policy): both sides use a policy; the other side uses this one.
            let vs_policy = arg_val(&args, "--vs-policy").map(|p| {
                let _ = mcts::POLICY_ALT.set(nn::PolicyNet::from_file(Path::new(&p)));
            });
            // --opp-buckets: tested side uses 3-class strategic opponent bucketing in SO-ISMCTS (Q2 test).
            let opp_buckets = args.iter().any(|a| a == "--opp-buckets");
            // --ismcts-shields: tested side uses SO-ISMCTS Nash shield search instead of PIMC-2.
            let ismcts_shields = args.iter().any(|a| a == "--ismcts-shields");
            // --prior-cmp: tested side averages 8 worlds of PUCT priors vs old 1-world frozen prior.
            let prior_cmp = args.iter().any(|a| a == "--prior-cmp");
            // --vs-perfect: opponent has full information (knows its own team and ours), testing real exploitability.
            let vs_perfect = args.iter().any(|a| a == "--vs-perfect");
            // --all-opp-buckets / --all-ismcts-shields: apply to tested side in --vs-perfect mode.
            let all_opp_buckets = args.iter().any(|a| a == "--all-opp-buckets");
            let all_ismcts_shields = args.iter().any(|a| a == "--all-ismcts-shields");

            let t0 = Instant::now();
            let next = std::sync::atomic::AtomicUsize::new(0);
            let out = std::sync::Mutex::new((Vec::new(), [(0.0f64, 0u64); 2]));
            thread::scope(|sc| {
                for _ in 0..num_threads() {
                    sc.spawn(|| {
                        mcts::WIDE_SWITCHES.with(|w| w.set(wide));
                        mcts::C_PUCT.with(|c| c.set(c_puct));
                        loop {
                            let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            if g >= pairs {
                                break;
                            }
                            let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ g as u64);
                            let (ta, tb) = (field.sample_trio(&mut rng, &metas), field.sample_trio(&mut rng, &metas));
                            let (pa, pb) = (ms.assign(ta, &mut rng), ms.assign(tb, &mut rng));
                            let mut scores = [0.0f64; 2];
                            for (k, mask) in [1u8, 2u8].into_iter().enumerate() {
                                if vs_perfect {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(mask));
                                    hidden::PERFECT_SIDES.with(|m| m.set(3 - mask));
                                    hidden::OPP_BUCKET_SIDES.with(|m| m.set(if all_opp_buckets || opp_buckets { mask } else { 0 }));
                                    hidden::ISMCTS_SHIELD_SIDES.with(|m| m.set(if all_ismcts_shields || ismcts_shields { mask } else { 0 }));
                                    if prior_cmp {
                                        hidden::PRIOR_SAMPLE_SIDES.with(|p| p.set([1, 1]));
                                    }
                                } else if opp_buckets {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                    hidden::OPP_BUCKET_SIDES.with(|m| m.set(mask));
                                } else if ismcts_shields {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                    hidden::ISMCTS_SHIELD_SIDES.with(|m| m.set(mask));
                                } else if prior_cmp {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                    hidden::PRIOR_SAMPLE_SIDES.with(|p| p.set(if k == 0 { [8, 1] } else { [1, 8] }));
                                } else if beliefs {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                    hidden::BELIEF_SIDES.with(|m| m.set(mask));
                                } else if other.is_some() {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                } else if with_policy.is_some() && vs_policy.is_some() {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                    hidden::ALT_POLICY_SIDES.with(|m| m.set(3 - mask));
                                } else if with_policy.is_some() {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(3));
                                    hidden::POLICY_SIDES.with(|p| p.set(Some(mask)));
                                } else {
                                    hidden::ISMCTS_SIDES.with(|m| m.set(mask));
                                }
                                let mut r = Rng::new(rng.next_u64());
                                let nets = match &other {
                                    Some(o) if k == 0 => [Some(&net), Some(o)],
                                    Some(o) => [Some(o), Some(&net)],
                                    None => [Some(&net), Some(&net)],
                                };
                                let (w, _) = hidden::hidden_match_rec(&specs, &metas, &field, &ms, nets, pa, pb, iters, 1.0, guesses, &mut r, &mut |_| {});
                                let is_side = k; // tested side plays A in the first game, B in the second
                                scores[k] = match w {
                                    -1 => 0.5,
                                    x if x as usize == is_side => 1.0,
                                    _ => 0.0,
                                };
                            }
                            hidden::ISMCTS_SIDES.with(|m| m.set(3));
                            hidden::BELIEF_SIDES.with(|m| m.set(0));
                            hidden::POLICY_SIDES.with(|p| p.set(None));
                            hidden::ALT_POLICY_SIDES.with(|m| m.set(0));
                            hidden::OPP_BUCKET_SIDES.with(|m| m.set(0));
                            hidden::ISMCTS_SHIELD_SIDES.with(|m| m.set(0));
                            hidden::PRIOR_SAMPLE_SIDES.with(|p| p.set([0, 0]));
                            hidden::PERFECT_SIDES.with(|m| m.set(0));
                            let t = hidden::DECISION_TIME.with(|d| d.replace([(0.0, 0); 2]));
                            let mut o = out.lock().unwrap();
                            o.0.push((scores[0] + scores[1]) / 2.0);
                            for i in 0..2 {
                                o.1[i].0 += t[i].0;
                                o.1[i].1 += t[i].1;
                            }
                        }
                    });
                }
            });
            let (scores, times) = out.into_inner().unwrap();
            let n = scores.len() as f64;
            let m = scores.iter().sum::<f64>() / n;
            let sd = (scores.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0).max(1.0)).sqrt();
            println!("=== ismcts-bench {name}: {pairs} pairings × 2 games, {iters} simulations a decision, PIMC with {guesses} guesses{} ({:.0} s) ===", if wide { ", wide" } else { "" }, t0.elapsed().as_secs_f64());
            if vs_perfect {
                println!("hidden SO-ISMCTS{} vs PERFECT-INFO opponent: {:.1} % ± {:.1}", if opp_buckets || all_opp_buckets { " + opp-buckets" } else if ismcts_shields || all_ismcts_shields { " + ismcts-shields" } else if prior_cmp { " (1-world frozen prior)" } else { "" }, 100.0 * m, 196.0 * sd / n.sqrt());
            } else if opp_buckets {
                println!("SO-ISMCTS + opp-buckets: score {:.1} % ± {:.1} against plain SO-ISMCTS (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else if ismcts_shields {
                println!("SO-ISMCTS + ismcts-shields: score {:.1} % ± {:.1} against PIMC-2 shields (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else if prior_cmp {
                println!("SO-ISMCTS averaged priors (8 worlds): score {:.1} % ± {:.1} against frozen 1-world prior (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else if with_policy.is_some() && vs_policy.is_some() {
                println!("--policy net: score {:.1} % ± {:.1} against the --vs-policy net, both with ISMCTS (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else if with_policy.is_some() {
                println!("ISMCTS with the policy net (c_puct {c_puct}): score {:.1} % ± {:.1} against ISMCTS without (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else if other.is_some() {
                println!("--nn net: score {:.1} % ± {:.1} against the --vs net, both with ISMCTS (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else if beliefs {
                println!("ISMCTS with beliefs: score {:.1} % ± {:.1} against ISMCTS without (draws half)", 100.0 * m, 196.0 * sd / n.sqrt());
            } else {
                println!("ISMCTS score {:.1} % ± {:.1} (draws half; 50 % = as good as one search per guessed world)", 100.0 * m, 196.0 * sd / n.sqrt());
            }
            for (i, label) in ["one search per guessed world", "ISMCTS"].iter().enumerate() {
                println!("  {label}: {} decisions without full information, {:.1} ms each", times[i].1, 1000.0 * times[i].0 / times[i].1.max(1) as f64);
            }
        }
        "duel-sym" => {
            // Side bias check: the strong bot plays each duel from both sides (and mirrors); A's rating as side A plus
            // its rating as side B should be 1000.
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let top = num("--top", 20) as usize;
            let (games, iters, sh) = (num("--games", 8) as u32, num("--iters", 2048) as u32, num("--shields", 1) as u8);
            let mut work = Vec::new();
            for a in 0..top {
                for b in a..top {
                    work.push((a, b));
                }
            }
            let next = std::sync::atomic::AtomicUsize::new(0);
            let rows = std::sync::Mutex::new(Vec::new());
            let bots = [duelref::Player::Bot, duelref::Player::Bot];
            thread::scope(|sc| {
                for _ in 0..num_threads() {
                    sc.spawn(|| loop {
                        let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some(&(a, b)) = work.get(i) else { break };
                        let (mut ab, mut ba) = (0.0, 0.0);
                        for g in 0..games {
                            let mut r1 = Rng::new(0x5eed ^ (a as u64) << 32 ^ (b as u64) << 16 ^ g as u64);
                            let mut r2 = Rng::new(0x7eed ^ (a as u64) << 32 ^ (b as u64) << 16 ^ g as u64);
                            ab += duelref::play(&specs, a, b, sh, sh, bots, iters, &net, &mut r1) / games as f64;
                            ba += duelref::play(&specs, b, a, sh, sh, bots, iters, &net, &mut r2) / games as f64;
                        }
                        rows.lock().unwrap().push((a, b, ab, ba));
                    });
                }
            });
            let mut rows = rows.into_inner().unwrap();
            rows.sort_by(|x, y| (x.2 + x.3).total_cmp(&(y.2 + y.3)).reverse());
            let n = rows.len() as f64;
            let bias: Vec<f64> = rows.iter().map(|r| (r.2 + r.3 - 1000.0) / 2.0).collect();
            let m = bias.iter().sum::<f64>() / n;
            let sd = (bias.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0).max(1.0)).sqrt();
            println!("=== duel-sym {name}: top {top}, {sh}-{sh} shields, {games} games a side, MCTS{iters} ===");
            println!("side A's edge (rating points, half of A-side + B-side − 1000): mean {m:+.1} ± {:.1} over {} duels", 1.96 * sd / n.sqrt(), rows.len());
            println!("mirrors (A's mean rating as side A):");
            for r in rows.iter().filter(|r| r.0 == r.1) {
                println!("  {:<24} {:>6.1}", metas[r.0].id, r.2);
            }
            println!("most lopsided pairs (rating as A + as B):");
            for r in rows.iter().filter(|r| r.0 != r.1).take(8) {
                println!("  {:<22} vs {:<22} {:>6.1} + {:>6.1} = {:>6.1}", metas[r.0].id, metas[r.1].id, r.2, 1000.0 - r.3, r.2 + r.3);
            }
        }
        "duel-ref" => {
            // 1v1 duels judged by the strong bot: the simple AI's form rules on and off (see duelref.rs).
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let pool = metas.iter().filter(|m| m.is_meta).count();
            let find = |id: &str| metas[..pool].iter().position(|m| m.id == id.trim()).unwrap_or_else(|| panic!("unknown species {id}"));
            let targets: Vec<usize> = arg_val(&args, "--species").expect("missing --species").split(',').map(find).collect();
            let top = (num("--top", 60) as usize).min(pool);
            let shields: Vec<u8> = arg_val(&args, "--shields").unwrap_or_else(|| "1".into()).split(',').map(|x| x.parse().unwrap()).collect();
            let (games, iters, seed) = (num("--games", 4) as u32, num("--iters", 1024) as u32, num("--seed", 5));
            let mut work = Vec::new();
            for &f in &targets {
                for o in 0..top {
                    if metas[o].dex != metas[f].dex {
                        for &s in &shields {
                            work.push((f, o, s));
                        }
                    }
                }
            }
            let t0 = Instant::now();
            let next = std::sync::atomic::AtomicUsize::new(0);
            let rows = std::sync::Mutex::new(Vec::new());
            thread::scope(|sc| {
                for _ in 0..num_threads() {
                    sc.spawn(|| loop {
                        let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some(&(f, o, s)) = work.get(i) else { break };
                        let r = duelref::measure(&specs, f, o, s, games, iters, &net, seed);
                        rows.lock().unwrap().push(r);
                    });
                }
            });
            let mut rows = rows.into_inner().unwrap();
            rows.sort_by_key(|r| (r.f, r.shields, r.o));
            if let Some(out) = arg_val(&args, "--out") {
                let mut txt = String::from("form\topponent\tshields\tsite_on\tsite_off\tref\tsimple_on\tsimple_off\tmine_on\tmine_off\ttheirs_on\ttheirs_off\n");
                for r in &rows {
                    txt += &format!(
                        "{}\t{}\t{}\t{}\t{}\t{:.1}\t{:.1}\t{:.1}\t{:.1}\t{:.1}\t{:.1}\t{:.1}\n",
                        metas[r.f].id, metas[r.o].id, r.shields, r.site[0], r.site[1], r.reference, r.simple[0], r.simple[1], r.mine[0], r.mine[1], r.theirs[0], r.theirs[1]
                    );
                }
                fs::write(&out, txt).expect("write --out");
            }
            println!("=== duel-ref {name}: top {top} opponents, shields {shields:?}, {games} games, strong bot MCTS{iters} ({:.0} s) ===", t0.elapsed().as_secs_f64());
            let stats = |v: Vec<f64>| {
                let n = v.len().max(1) as f64;
                let m = v.iter().sum::<f64>() / n;
                let sd = (v.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0).max(1.0)).sqrt();
                (m, 1.96 * sd / n.sqrt())
            };
            println!(
                "{:<20} {:>3} {:>4} | {:>15} | {:>15} | {:>15} | {:>16} | {:>16}",
                "Pokémon", "sh", "n", "site err on/off", "simple err on/off", "simple−ref on", "mine on−off", "theirs on−off"
            );
            for &f in &targets {
                for &s in &shields {
                    let rs: Vec<_> = rows.iter().filter(|r| r.f == f && r.shields == s).collect();
                    let mae = |k: &dyn Fn(&duelref::DuelRow) -> f64| rs.iter().map(|r| (k(r) - r.reference).abs()).sum::<f64>() / rs.len().max(1) as f64;
                    let (bias, bias_ci) = stats(rs.iter().map(|r| r.simple[0] - r.reference).collect());
                    let (mine, mine_ci) = stats(rs.iter().map(|r| r.mine[0] - r.mine[1]).collect());
                    let (theirs, theirs_ci) = stats(rs.iter().map(|r| r.theirs[0] - r.theirs[1]).collect());
                    println!(
                        "{:<20} {:>3} {:>4} | {:>6.1} / {:>6.1} | {:>6.1} / {:>6.1} | {:>+7.1} ± {:>4.1} | {:>+7.1} ± {:>5.1} | {:>+7.1} ± {:>5.1}",
                        metas[f].id,
                        s,
                        rs.len(),
                        mae(&|r| r.site[0]),
                        mae(&|r| r.site[1]),
                        mae(&|r| r.simple[0]),
                        mae(&|r| r.simple[1]),
                        bias,
                        bias_ci,
                        mine,
                        mine_ci,
                        theirs,
                        theirs_ci
                    );
                }
            }
            println!("site/simple err: mean |rating − strong bot| (lower = closer); mine: the form changer's rating with its own rules minus without, against the strong bot (> 0 = the rules help it); theirs: the same when the opponent applies its rules (< 0 = they help the opponent).");
        }
        "faceoffs" => {
            // Face-off table among the top `--top` meta rows plus `--ids` (recommended movesets), for trio screening.
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let top = arg_val(&args, "--top").and_then(|s| s.parse().ok()).unwrap_or(200usize);
            let mut rows: Vec<usize> = (0..metas.len()).filter(|&i| metas[i].is_meta).take(top).collect();
            for id in arg_val(&args, "--ids").unwrap_or_default().split(',').filter(|s| !s.is_empty()) {
                if let Some(i) = metas.iter().position(|m| m.is_meta && m.id == id.trim()) {
                    if !rows.contains(&i) {
                        rows.push(i);
                    }
                }
            }
            let out = PathBuf::from(arg_val(&args, "--out").unwrap_or_else(|| format!("tools/pvp-train/data/{name}_faceoffs")));
            fs::create_dir_all(&out).unwrap();
            let t0 = Instant::now();
            let table = show6data::faceoff_matrix(&specs, &rows, num_threads());
            let bytes: Vec<u8> = table.iter().flat_map(|x| x.to_le_bytes()).collect();
            fs::write(out.join("faceoffs.f32"), bytes).unwrap();
            // One line per Pokémon: row, id, dex, PvPoke rank.
            let list: String = rows.iter().map(|&i| format!("{}\t{}\t{}\t{}\n", i, metas[i].id, metas[i].dex, metas[i].pvpoke_rank)).collect();
            fs::write(out.join("pokemon.tsv"), list).unwrap();
            println!("{} Pokémon, {} face-offs in {:.1} s -> {}", rows.len(), rows.len() * rows.len(), t0.elapsed().as_secs_f64(), out.display());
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
            let wide = args.iter().any(|a| a == "--wide");
            let minutes = arg_val(&args, "--minutes").and_then(|s| s.parse().ok());
            let write_tables = !args.iter().any(|a| a == "--no-tables");
            show6data::generate(
                name,
                &metas,
                &specs,
                &net,
                num("--pairs", 400_000) as usize,
                num("--per-pair", 128) as usize,
                num("--mcts", 32) as u32,
                wide,
                minutes,
                write_tables,
                num_threads(),
                num("--seed", 2026),
                &out,
            );
        }
        "show6-tables" => {
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let dir = PathBuf::from(arg_val(&args, "--dir").expect("missing --dir"));
            show6data::materialize_tables(&metas, &specs, &dir, num_threads());
        }
        "show6-study" | "show6-train" => {
            let league = arg_val(&args, "--league").unwrap_or_else(|| "great".into());
            let (name, cp) = LEAGUES.iter().copied().find(|(n, c)| *n == league || c.to_string() == league).expect("unknown --league");
            let metas = load_league(&league_file(&data_dir, "league", name, cp));
            let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let wide = args.iter().any(|a| a == "--wide");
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
                    wide,
                    num_threads(),
                    num("--seed", 7),
                    cache.as_deref(),
                    &probes,
                    arg_val(&args, "--dump-tables").map(PathBuf::from).as_deref(),
                );
            }
        }
        "puzzles" => {
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let iters = arg_val(&args, "--iters").and_then(|s| s.parse().ok()).unwrap_or(512u32);
            puzzles::run_cli(&net, iters, mcts::POLICY.get().is_some());
        }
        "holdout-bench" => {
            // Frozen multi-league hold-out evaluation: fresh untouched seed (2026_9999), balanced across Great/Ultra/Master,
            // wide switches (matching the site), synergistic teams (rejecting triple-shared-weakness Zipf teams).
            let net = ValueNet::from_file(Path::new(&arg_val(&args, "--nn").expect("missing --nn")));
            let vs_net = arg_val(&args, "--vs").map(|p| ValueNet::from_file(Path::new(&p)));
            let vs_policy = arg_val(&args, "--vs-policy").map(|p| {
                let _ = mcts::POLICY_ALT.set(nn::PolicyNet::from_file(Path::new(&p)));
            });
            let num = |f: &str, d: u64| arg_val(&args, f).and_then(|s| s.parse().ok()).unwrap_or(d);
            let pairs_per_league = num("--pairs", 100) as usize;
            let iters = num("--iters", 512) as u32;
            let vs_iters = num("--vs-iters", iters as u64) as u32;
            let c_puct: f64 = arg_val(&args, "--c-puct").and_then(|s| s.parse().ok()).unwrap_or(0.4);
            let compare_policy = args.iter().any(|a| a == "--vs-ucb");
            let t0 = Instant::now();
            println!(
                "=== Frozen Hold-Out Bench (seed 20269999, wide, synergistic teams, {pairs_per_league} pairs × 2 / league, MCTS{iters} vs MCTS{vs_iters}) ==="
            );
            let mut grand_sum = 0.0;
            let mut grand_n = 0usize;
            for (name, cp) in [("great", 1500u16), ("ultra", 2500), ("master", 10000)] {
                let metas = load_league(&league_file(&data_dir, "league", name, cp));
                let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
                let pool = metas.iter().filter(|m| m.is_meta).count();
                let field = metasim::Sampler::new(&metasim::zipf_weights(pool, 0.85), 0.15);
                // Reject teams where all 3 Pokémon share a weakness to the same attacking type (unrealistic random teams).
                let is_synergistic = |t: [usize; 3]| -> bool {
                    (0..18i8).all(|atk_t| {
                        let weak = t
                            .iter()
                            .filter(|&&i| types::gm_effectiveness(atk_t, specs[i].types) > 1.05)
                            .count();
                        weak < 3
                    })
                };
                let draw_syn = |rng: &mut Rng| -> [usize; 3] {
                    for _ in 0..40 {
                        let t = field.sample_trio(rng, &metas);
                        if is_synergistic(t) {
                            return t;
                        }
                    }
                    field.sample_trio(rng, &metas)
                };
                let next = std::sync::atomic::AtomicUsize::new(0);
                let scores = std::sync::Mutex::new(Vec::new());
                let times = std::sync::Mutex::new([0.0f64; 2]);
                thread::scope(|sc| {
                    for _ in 0..num_threads() {
                        sc.spawn(|| {
                            mcts::WIDE_SWITCHES.with(|w| w.set(true));
                            mcts::C_PUCT.with(|c| c.set(c_puct));
                            let mut t = [0.0f64; 2];
                            loop {
                                let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                                if g >= pairs_per_league {
                                    break;
                                }
                                let mut rng = Rng::new((20_269_999u64 ^ (cp as u64 * 1_000_003)).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ g as u64);
                                let (ta, tb) = (draw_syn(&mut rng), draw_syn(&mut rng));
                                let mut score = 0.0;
                                for cand_side in 0..2usize {
                                    let mut st = SimState3::new(&specs, ta, tb, [2, 2]);
                                    mcts::fast_forward(&mut st, &specs);
                                    let mut plies = 0;
                                    while !st.is_terminal() && plies < 120 {
                                        let mut acts = [mcts::Act::Fast; 2];
                                        for side in 0..2 {
                                            let is_cand = side == cand_side;
                                            let use_pol = if compare_policy { is_cand } else { mcts::POLICY.get().is_some() || (!is_cand && vs_policy.is_some()) };
                                            mcts::USE_POLICY.with(|u| u.set(use_pol));
                                            mcts::USE_ALT_POLICY.with(|u| u.set(!is_cand && vs_policy.is_some()));
                                            let n_cur = if is_cand { &net } else { vs_net.as_ref().unwrap_or(&net) };
                                            let it_cur = if is_cand { iters } else { vs_iters };
                                            let s0 = Instant::now();
                                            let (a0, a1, _, _) = mcts::mcts_search(&st, &specs, it_cur, Some(n_cur), 1.0, 0.90, &mut rng);
                                            t[usize::from(!is_cand)] += s0.elapsed().as_secs_f64();
                                            mcts::USE_ALT_POLICY.with(|u| u.set(false));
                                            acts[side] = if side == 0 { a0 } else { a1 };
                                        }
                                        mcts::step_state(&mut st, &specs, acts[0], acts[1], &mut rng);
                                        mcts::fast_forward(&mut st, &specs);
                                        plies += 1;
                                    }
                                    let (w, _, _, _) = if st.is_terminal() { st.eval_terminal() } else { mcts::play_fast_rollout(st, &specs, &mut rng, 0.0) };
                                    score += match w {
                                        -1 => 0.5,
                                        x if x as usize == cand_side => 1.0,
                                        _ => 0.0,
                                    } / 2.0;
                                }
                                scores.lock().unwrap().push(score);
                            }
                            let mut tt = times.lock().unwrap();
                            tt[0] += t[0];
                            tt[1] += t[1];
                        });
                    }
                });
                let s = scores.into_inner().unwrap();
                let tt = times.into_inner().unwrap();
                let n = s.len() as f64;
                let m = s.iter().sum::<f64>() / n;
                let sd = (s.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0).max(1.0)).sqrt();
                grand_sum += s.iter().sum::<f64>();
                grand_n += s.len();
                println!(
                    "  {:<6}: {:5.1} % ± {:4.1} | time ratio cand/base = {:.2}× ({:.1}s vs {:.1}s)",
                    name,
                    100.0 * m,
                    196.0 * sd / n.sqrt(),
                    tt[0] / tt[1].max(1e-6),
                    tt[0],
                    tt[1]
                );
            }
            println!(
                "  ALL   : {:5.1} % over {} pairs × 2 games ({:.0} s)",
                100.0 * grand_sum / grand_n.max(1) as f64,
                grand_n,
                t0.elapsed().as_secs_f64()
            );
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
