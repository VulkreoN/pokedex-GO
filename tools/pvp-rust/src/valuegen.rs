//! Training data and a duel for the 3v3 value net.
//!
//! `value-gen`: games of the strong bot (MCTS on both sides, swaps on every turn with `--wide`) between trios drawn
//! like the meta's field, Great, Ultra and Master League in turn. At each decision a position is kept with probability
//! `sample`; `positions.f32` gets, per position, `encode_state_v2` from A's side, the same from B's side (the swapped
//! state), the search's value for A and how the game ended for A (1, 0.5, 0), all little-endian `f32`. Appended run
//! after run; `tools/pvp-train/train_value.py` trains on it.
//!
//! `net-duel`: two value nets play the strong bot against each other (same iterations, sides alternated).
use std::fs::{self, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::mpsc;
use std::thread;

use crate::engine::{SimState3, SpeciesSpec};
use crate::features::{encode_state_v2, N_FEATURES_V2};
use crate::loader::SpeciesMeta;
use crate::mcts::{arena_game, fast_forward, mcts_search, step_state, WIDE_SWITCHES};
use crate::metasim::{zipf_weights, Sampler};
use crate::nn::ValueNet;
use crate::types::Rng;

/// Floats per position: both encodings, the search value, the outcome.
pub const RECORD: usize = 2 * N_FEATURES_V2 + 2;

pub struct LeagueData {
    pub name: String,
    pub metas: Vec<SpeciesMeta>,
    pub specs: Vec<SpeciesSpec>,
}

#[allow(clippy::too_many_arguments)]
pub fn generate(leagues: &[LeagueData], net: &ValueNet, games: usize, iters: u32, wide: bool, sample: f64, threads: usize, seed: u64, out: &Path) {
    fs::create_dir_all(out).unwrap();
    let samplers: Vec<Sampler> = leagues
        .iter()
        .map(|l| Sampler::new(&zipf_weights(l.metas.iter().filter(|m| m.is_meta).count(), 0.85), 0.20))
        .collect();
    let mut f = BufWriter::new(OpenOptions::new().create(true).append(true).open(out.join("positions.f32")).unwrap());
    let t0 = std::time::Instant::now();
    let (tx, rx) = mpsc::sync_channel::<Vec<f32>>(threads * 4);
    let mut written = 0usize;
    let mut done = 0usize;
    thread::scope(|s| {
        for tid in 0..threads {
            let tx = tx.clone();
            let samplers = &samplers;
            s.spawn(move || {
                WIDE_SWITCHES.with(|w| w.set(wide));
                let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (tid as u64 * 104_729 + 3));
                for g in (tid..games).step_by(threads) {
                    let li = g % leagues.len();
                    let (lg, sampler) = (&leagues[li], &samplers[li]);
                    let ta = sampler.sample_trio(&mut rng, &lg.metas);
                    let tb = sampler.sample_trio(&mut rng, &lg.metas);
                    let mut st = SimState3::new(&lg.specs, ta, tb, [2, 2]);
                    fast_forward(&mut st, &lg.specs);
                    let mut kept: Vec<(SimState3, f64)> = Vec::new();
                    let mut plies = 0;
                    while !st.is_terminal() && plies < 120 {
                        let (a0, a1, v, _) = mcts_search(&st, &lg.specs, iters, Some(net), 1.0, 0.90, &mut rng);
                        if rng.f64() < sample {
                            kept.push((st, v));
                        }
                        step_state(&mut st, &lg.specs, a0, a1, &mut rng);
                        fast_forward(&mut st, &lg.specs);
                        plies += 1;
                    }
                    let (w, _, _, _) = st.eval_terminal();
                    let y = if w == 0 { 1.0 } else if w == 1 { 0.0 } else { 0.5 };
                    let mut buf = Vec::with_capacity(kept.len() * RECORD);
                    for (p, v) in kept {
                        buf.extend_from_slice(&encode_state_v2(&p, &lg.specs));
                        buf.extend_from_slice(&encode_state_v2(&p.swapped(), &lg.specs));
                        buf.push(v as f32);
                        buf.push(y);
                    }
                    if tx.send(buf).is_err() {
                        return;
                    }
                }
            });
        }
        drop(tx);
        for buf in rx {
            for x in &buf {
                f.write_all(&x.to_le_bytes()).unwrap();
            }
            written += buf.len() / RECORD;
            done += 1;
            if done % 5000 == 0 {
                f.flush().unwrap();
                let el = t0.elapsed().as_secs_f64();
                println!("  {done} / {games} games, {written} positions, {:.0} games/s, {:.1} h left", done as f64 / el, el / done as f64 * (games - done) as f64 / 3600.0);
            }
        }
    });
    f.flush().unwrap();
    let total = fs::metadata(out.join("positions.f32")).map(|m| m.len() as usize / (4 * RECORD)).unwrap_or(0);
    let meta = format!(
        "{{\"features\":\"v2\",\"inputs\":{N_FEATURES_V2},\"record\":{RECORD},\"positions\":{total},\"mcts\":{iters},\"wide\":{wide},\"leagues\":[{}]}}\n",
        leagues.iter().map(|l| format!("\"{}\"", l.name)).collect::<Vec<_>>().join(",")
    );
    fs::write(out.join("meta.json"), meta).unwrap();
    println!("Wrote {written} positions from {done} games ({total} in all) in {:.0} s", t0.elapsed().as_secs_f64());
}

/// Net `a` against net `b` over `games` games (sides alternated), both searching `iters` iterations; returns a's
/// score in % (draws half).
#[allow(clippy::too_many_arguments)]
pub fn duel(leagues: &[LeagueData], a: &ValueNet, b: &ValueNet, games: usize, iters: u32, wide: bool, threads: usize, seed: u64) -> f64 {
    let samplers: Vec<Sampler> = leagues
        .iter()
        .map(|l| Sampler::new(&zipf_weights(l.metas.iter().filter(|m| m.is_meta).count(), 0.85), 0.20))
        .collect();
    let score: f64 = thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|tid| {
                let samplers = &samplers;
                s.spawn(move || {
                    WIDE_SWITCHES.with(|w| w.set(wide));
                    let mut rng = Rng::new(seed ^ (tid as u64 * 7_919 + 17));
                    let mut sc = 0.0;
                    // Each pair of games replays the same teams with the nets' sides exchanged.
                    for g in (tid..games / 2).step_by(threads) {
                        let li = g % leagues.len();
                        let (lg, sampler) = (&leagues[li], &samplers[li]);
                        let ta = sampler.sample_trio(&mut rng, &lg.metas);
                        let tb = sampler.sample_trio(&mut rng, &lg.metas);
                        let (w1, _) = arena_game(&lg.specs, ta, tb, iters, Some(a), 1.0, Some(b), 1.0, &mut rng);
                        let (w2, _) = arena_game(&lg.specs, ta, tb, iters, Some(b), 1.0, Some(a), 1.0, &mut rng);
                        sc += if w1 == 0 { 1.0 } else if w1 == 1 { 0.0 } else { 0.5 };
                        sc += if w2 == 1 { 1.0 } else if w2 == 0 { 0.0 } else { 0.5 };
                    }
                    sc
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).sum()
    });
    100.0 * score / (games / 2 * 2) as f64
}
