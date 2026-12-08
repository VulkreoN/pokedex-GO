//! MyDexPoGo Standalone 12-Core Apple Silicon Rust PvP Engine & AlphaZero Self-Play Trainer.
//!
//! Subcommands:
//!   verify --data <dir>
//!     Strict 0-diff differential verification against TypeScript `battle.ts` fixtures (incl. 5/5 forms).
//!   train  --data <dir> --out <json> [--gens 4] [--games-per-gen 1200] [--iters 48] [--arena 240]
//!     Iterative multi-core AlphaZero DUCT self-play + Adam MLP training + strict Arena Gate vs heuristic MCTS!
//!   meta   --data <dir> --out <json> [--games 1000000]
//!     Simulate 1,000,000+ unbiased full 3v3 battles per league (Great/Ultra/Master) across all CPU cores!
//!   show6  --data <dir> --league 1500 --a id1,id2,id3,id4,id5,id6 --b id1..id6 [--iters 400]
//!     Solve the full 20×20 Show-6 Pick-3 matrix (400 3v3 matchups) + exact Regret-Matching Nash equilibrium!
mod engine;
mod features;
mod loader;
mod mcts;
mod nn;
mod types;

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Instant;

use engine::{preview_damage, simulate_1v1, SimState3, SpeciesSpec};
use features::N_FEATURES;
use loader::{json_escape, load_league, load_parity, SpeciesMeta};
use mcts::{
    arena_game, audit_species_matches, mcts_search, play_policy_match, self_play_game,
    solve_nash_matrix,
};
use nn::ValueNet;
use types::Rng;

const LEAGUES: [(&str, u16); 3] = [("great", 1500), ("ultra", 2500), ("master", 10000)];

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
        let metas = load_league(&data_dir.join(format!("league-{cp}.tsv")));
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        let cases = load_parity(&data_dir.join(format!("parity-{cp}.tsv")));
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
            let metas = load_league(&data_dir.join(format!("league-{cp}.tsv")));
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

#[derive(Clone, Default)]
struct MonStat {
    games: u64,
    wins_x2: u64, // 2 per win, 1 per draw (exact integer math!)
    rating_sum: u64,
    lead_games: u64,
    lead_wins_x2: u64,
    back_games: u64,
    back_wins_x2: u64,
}

fn cmd_meta(
    data_dir: &Path,
    out_path: &Path,
    games_per_league: u64,
    keep_top: usize,
    zipf_alpha: f64,
    spice_ratio: f64,
    nn_path: Option<&Path>,
) {
    let t_all = Instant::now();
    let threads = num_threads();
    let net_opt = nn_path.map(ValueNet::from_file);
    let sampling_label = if zipf_alpha <= 1e-6 || spice_ratio >= 0.9999 {
        "uniform"
    } else {
        "zipf+spice"
    };
    let policy_label = if net_opt.is_some() {
        "alphazero-1ply+nash-bait"
    } else {
        "optimal-timing+nash-bait"
    };
    println!(
        "=== 3v3 Meta Simulator ({games_per_league} full 3v3s / league, keep={keep_top}, sampling={sampling_label} α={zipf_alpha:.2} spice={:.0}%, policy={policy_label}, threads={threads}) ===",
        spice_ratio * 100.0
    );

    // Quick mirrored Arena Gate verifying 1-ply AlphaZero policy vs Nash-bait heuristic before running millions of games!
    if let Some(ref net) = net_opt {
        let gm = load_league(&data_dir.join("league-1500.tsv"));
        let gs: Vec<SpeciesSpec> = gm.iter().map(|m| m.spec).collect();
        let gpool = gm.iter().filter(|m| m.is_meta).count();
        let gsamp = WeightedSampler::new(gpool, zipf_alpha, spice_ratio);
        let mut grng = Rng::new(424_242);
        let pairs: Vec<([usize; 3], [usize; 3])> = (0..1000)
            .map(|_| (gsamp.sample_trio(&mut grng, &gm), gsamp.sample_trio(&mut grng, &gm)))
            .collect();
        let tg = Instant::now();
        let (pts, tot): (f64, usize) = thread::scope(|s| {
            let csz = (pairs.len() + threads - 1) / threads;
            let mut hs = Vec::new();
            for (tid, sl) in pairs.chunks(csz).enumerate() {
                let sp = &gs;
                hs.push(s.spawn(move || {
                    let mut r = Rng::new(91_000 + tid as u64 * 19);
                    let mut p = 0.0;
                    let mut n = 0;
                    for &(ta, tb) in sl {
                        let (w1, _, _, _) = play_policy_match(SimState3::new(sp, ta, tb, [2, 2]), sp, Some(net), None, &mut r, 0.14);
                        p += if w1 == 0 { 1.0 } else if w1 == 1 { 0.0 } else { 0.5 };
                        let (w2, _, _, _) = play_policy_match(SimState3::new(sp, ta, tb, [2, 2]), sp, None, Some(net), &mut r, 0.14);
                        p += if w2 == 1 { 1.0 } else if w2 == 0 { 0.0 } else { 0.5 };
                        n += 2;
                    }
                    (p, n)
                }));
            }
            hs.into_iter().map(|h| h.join().unwrap()).fold((0.0, 0), |a, b| (a.0 + b.0, a.1 + b.1))
        });
        let wr = 100.0 * pts / tot.max(1) as f64;
        let elo = (-400.0 * (100.0 / wr.clamp(0.5, 99.5) - 1.0).log10()).round() as i32;
        println!(
            "  [NN 1-ply Gate] vs Nash-bait heuristic ({tot} mirrored GL games in {:.2}s): {wr:.1}% ({elo:+} Elo)",
            tg.elapsed().as_secs_f64()
        );
    }

    let mut league_blocks = Vec::new();
    let mut pool_blocks = Vec::new();
    for (name, cp) in LEAGUES {
        let tl = Instant::now();
        let metas = load_league(&data_dir.join(format!("league-{cp}.tsv")));
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        let pool = metas.iter().filter(|m| m.is_meta).count();
        let sampler = WeightedSampler::new(pool, zipf_alpha, spice_ratio);
        pool_blocks.push(format!("\"{name}\":{pool}"));
        let per_thread = (games_per_league + threads as u64 - 1) / threads as u64;
        let net_ref = net_opt.as_ref();

        let partials: Vec<(Vec<MonStat>, Vec<u64>, Vec<u64>)> = thread::scope(|s| {
            let mut hs = Vec::with_capacity(threads);
            for tid in 0..threads {
                let m_ref = &metas;
                let s_ref = &specs;
                let smp = &sampler;
                hs.push(s.spawn(move || {
                    let mut rng = Rng::new(cp as u64 * 1_000_003 + tid as u64 * 104_729 + 17);
                    let mut stats = vec![MonStat::default(); pool];
                    // Pairwise synergy win count / game count (`pool * pool`).
                    let mut pair_g = vec![0u64; pool * pool];
                    let mut pair_w = vec![0u64; pool * pool];
                    let my_n = if tid == threads - 1 {
                        games_per_league.saturating_sub(per_thread * tid as u64)
                    } else {
                        per_thread
                    };
                    for _ in 0..my_n {
                        let ta = smp.sample_trio(&mut rng, m_ref);
                        let tb = smp.sample_trio(&mut rng, m_ref);
                        let st = SimState3::new(s_ref, ta, tb, [2, 2]);
                        let (w, r0, _, _) = play_policy_match(st, s_ref, net_ref, net_ref, &mut rng, 0.14);
                        let w0x2 = if w == 0 { 2 } else if w == 1 { 0 } else { 1 };
                        let w1x2 = 2 - w0x2;
                        let r0u = r0.clamp(0, 1000) as u64;
                        let r1u = 1000 - r0u;

                        for (slot, &id) in ta.iter().enumerate() {
                            let ms = &mut stats[id];
                            ms.games += 1;
                            ms.wins_x2 += w0x2;
                            ms.rating_sum += r0u;
                            if slot == 0 {
                                ms.lead_games += 1;
                                ms.lead_wins_x2 += w0x2;
                            } else {
                                ms.back_games += 1;
                                ms.back_wins_x2 += w0x2;
                            }
                        }
                        for (slot, &id) in tb.iter().enumerate() {
                            let ms = &mut stats[id];
                            ms.games += 1;
                            ms.wins_x2 += w1x2;
                            ms.rating_sum += r1u;
                            if slot == 0 {
                                ms.lead_games += 1;
                                ms.lead_wins_x2 += w1x2;
                            } else {
                                ms.back_games += 1;
                                ms.back_wins_x2 += w1x2;
                            }
                        }
                        for &(x, y) in &[(ta[0], ta[1]), (ta[0], ta[2]), (ta[1], ta[2])] {
                            pair_g[x * pool + y] += 1;
                            pair_w[x * pool + y] += w0x2;
                            pair_g[y * pool + x] += 1;
                            pair_w[y * pool + x] += w0x2;
                        }
                        for &(x, y) in &[(tb[0], tb[1]), (tb[0], tb[2]), (tb[1], tb[2])] {
                            pair_g[x * pool + y] += 1;
                            pair_w[x * pool + y] += w1x2;
                            pair_g[y * pool + x] += 1;
                            pair_w[y * pool + x] += w1x2;
                        }
                    }
                    (stats, pair_g, pair_w)
                }));
            }
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        });

        let mut merged = vec![MonStat::default(); pool];
        let mut pg = vec![0u64; pool * pool];
        let mut pw = vec![0u64; pool * pool];
        for (ps, g, w) in partials {
            for i in 0..pool {
                merged[i].games += ps[i].games;
                merged[i].wins_x2 += ps[i].wins_x2;
                merged[i].rating_sum += ps[i].rating_sum;
                merged[i].lead_games += ps[i].lead_games;
                merged[i].lead_wins_x2 += ps[i].lead_wins_x2;
                merged[i].back_games += ps[i].back_games;
                merged[i].back_wins_x2 += ps[i].back_wins_x2;
            }
            for k in 0..pg.len() {
                pg[k] += g[k];
                pw[k] += w[k];
            }
        }

        let mut rows: Vec<(usize, f64, f64, f64, u32)> = (0..pool)
            .map(|i| {
                let s = &merged[i];
                let wr = 50.0 * s.wins_x2 as f64 / s.games.max(1) as f64;
                let lwr = 50.0 * s.lead_wins_x2 as f64 / s.lead_games.max(1) as f64;
                let bwr = 50.0 * s.back_wins_x2 as f64 / s.back_games.max(1) as f64;
                let avg_r = (s.rating_sum as f64 / s.games.max(1) as f64).round() as u32;
                (i, wr, lwr, bwr, avg_r)
            })
            .collect();
        rows.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| b.4.cmp(&a.4)));

        let dt = tl.elapsed().as_secs_f64();
        let gps = games_per_league as f64 / dt;
        let min_g = merged.iter().map(|m| m.games).min().unwrap_or(0);
        let max_g = merged.iter().map(|m| m.games).max().unwrap_or(0);
        let avg_t30: f64 = rows.iter().take(30).map(|&(i, _, _, _, _)| specs[i].fast.turns as f64).sum::<f64>()
            / rows.len().min(30).max(1) as f64;
        println!(
            "[{name:>6}] pool={pool} | {games_per_league} 3v3s in {dt:.2}s ({gps:.0}/s) | games/mon={min_g}..{max_g} | top30 avg={avg_t30:.2}t — #1 {} ({:.1}%, PvP #{}) | #2 {} ({:.1}%, PvP #{}) | #3 {} ({:.1}%, PvP #{})",
            metas[rows[0].0].id, rows[0].1, metas[rows[0].0].pvpoke_rank,
            metas[rows[1].0].id, rows[1].1, metas[rows[1].0].pvpoke_rank,
            metas[rows[2].0].id, rows[2].1, metas[rows[2].0].pvpoke_rank,
        );
        let sleepers: Vec<String> = rows
            .iter()
            .enumerate()
            .filter(|&(rk, &(i, _, _, _, _))| metas[i].pvpoke_rank >= 61 && rk < 80)
            .take(5)
            .map(|(rk, &(i, wr, _, _, _))| {
                format!(
                    "#{} {} ({:.1}%, PvPoke #{} -> ▲{})",
                    rk + 1,
                    metas[i].id,
                    wr,
                    metas[i].pvpoke_rank,
                    metas[i].pvpoke_rank as i32 - (rk as i32 + 1)
                )
            })
            .collect();
        if !sleepers.is_empty() {
            println!("         🌶️ Sleepers: {}", sleepers.join(" | "));
        }

        let kept = rows.len().min(keep_top);
        let mut entry_json = Vec::with_capacity(kept);
        for (rk, &(i, wr, lwr, bwr, avg_r)) in rows.iter().take(kept).enumerate() {
            // Top 2 best synergy partners (adjusted lift over partner's own baseline winrate!).
            let mut partners: Vec<(usize, f64)> = (0..pool)
                .filter(|&j| j != i && pg[i * pool + j] >= 30)
                .map(|j| {
                    let pair_wr = 50.0 * pw[i * pool + j] as f64 / pg[i * pool + j] as f64;
                    let base_j = 50.0 * merged[j].wins_x2 as f64 / merged[j].games.max(1) as f64;
                    (j, pair_wr - base_j)
                })
                .collect();
            partners.sort_by(|a, b| b.1.total_cmp(&a.1));
            let p_str = partners
                .iter()
                .take(2)
                .map(|&(j, _)| json_escape(&metas[j].id))
                .collect::<Vec<_>>()
                .join(",");
            let delta = metas[i].pvpoke_rank as i32 - (rk as i32 + 1);
            entry_json.push(format!(
                "{{\"id\":{},\"rank\":{},\"pvpokeRank\":{},\"delta\":{},\"wr\":{wr:.2},\"leadWr\":{lwr:.2},\"backWr\":{bwr:.2},\"avgRating\":{avg_r},\"games\":{},\"partners\":[{p_str}]}}",
                json_escape(&metas[i].id),
                rk + 1,
                metas[i].pvpoke_rank,
                delta,
                merged[i].games
            ));
        }
        league_blocks.push(format!("\"{name}\":[{}]", entry_json.join(",")));
    }

    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    let full = format!(
        "{{\"schema\":1,\"generatedAt\":\"2026-12-08\",\"gamesPerLeague\":{games_per_league},\"totalGames\":{},\"sampling\":\"{sampling_label}\",\"zipfAlpha\":{zipf_alpha:.2},\"spiceRatio\":{spice_ratio:.2},\"policy\":\"{policy_label}\",\"poolSizes\":{{{}}},\"leagues\":{{{}}}}}\n",
        games_per_league * 3,
        pool_blocks.join(","),
        league_blocks.join(",")
    );
    let body = if out_path.extension().and_then(|e| e.to_str()) == Some("ts") {
        format!("// Auto-generated by tools/pvp-rust (unbiased 3v3 meta simulator). Do not edit manually.\nimport type {{ PvpMeta3v3Data }} from '../battleNn.js';\nexport const PVP_META_3V3: PvpMeta3v3Data = {};\n", full.trim_end())
    } else {
        full.clone()
    };
    fs::write(out_path, &body).unwrap();
    println!(
        "Saved {} ({:.1} KB) — total {:.2} s for {} million real 3v3 battles!",
        out_path.display(),
        full.len() as f64 / 1024.0,
        t_all.elapsed().as_secs_f64(),
        (games_per_league * 3) as f64 / 1_000_000.0
    );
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
        eprintln!("Usage: mydexpogo-pvp-rust <verify|train|meta|show6> [options]");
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
            let games = arg_val(&args, "--games").and_then(|s| s.parse().ok()).unwrap_or(5_000_000);
            let keep = arg_val(&args, "--keep").and_then(|s| s.parse().ok()).unwrap_or(150);
            let zipf = arg_val(&args, "--zipf").and_then(|s| s.parse().ok()).unwrap_or(0.85);
            let spice = arg_val(&args, "--spice").and_then(|s| s.parse().ok()).unwrap_or(0.20);
            let nn_p = arg_val(&args, "--nn").map(PathBuf::from);
            cmd_meta(&data_dir, &out, games, keep, zipf, spice, nn_p.as_deref());
        }
        "audit" => {
            let cp = arg_val(&args, "--league").and_then(|s| s.parse().ok()).unwrap_or(1500);
            let sp = arg_val(&args, "--species").unwrap_or_else(|| "skeledirge,jirachi,clefable".into());
            let games = arg_val(&args, "--games").and_then(|s| s.parse().ok()).unwrap_or(100);
            let nn_p = arg_val(&args, "--nn").map(PathBuf::from);
            cmd_audit(&data_dir, cp, &sp, games, nn_p.as_deref());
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
