//! Training data and a duel for the 3v3 value net.
//!
//! `value-gen`: games of the strong bot (MCTS on both sides, swaps on every turn with `--wide`) between trios drawn
//! like the meta's field, Great, Ultra and Master League in turn. With `hidden` (a number of guesses), both sides play
//! as in GBL instead: each only knows the opposing Pokémon and charged moves it has seen (`hidden::hidden_match`),
//! movesets drawn like the meta's; the positions are still the true battle states, and the search value isn't kept
//! (0.5 is written: train on the outcome). With `form_share`, that share of games puts a
//! form-changing Pokémon (Aegislash, Mimikyu, Cramorant, Morpeko, Minior) in a random slot of one side, so the net sees
//! enough of them. At each decision a position is kept with probability `sample`; `positions.f32` gets, per position,
//! `encode_state_v2f` from A's side, the same from B's side, the search's value for A and how the game ended for A
//! (1, 0.5, 0), all little-endian `f32`. Appended run after run; `tools/pvp-train/train_value.py` trains on it.
//!
//! `net-duel`: two value nets play the strong bot against each other (same iterations, sides alternated).
use std::fs::{self, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::mpsc;
use std::thread;

use crate::engine::{SimState3, SpeciesSpec};
use crate::features::{encode_state_v2f, swap_features_v2f, N_FEATURES_V2F};
use crate::loader::SpeciesMeta;
use crate::mcts::{arena_game_iters, fast_forward, mcts_search_root, step_state, Act, WIDE_SWITCHES};
use crate::metasim::{zipf_weights, Movesets, Sampler};
use crate::nn::ValueNet;
use crate::types::Rng;

/// Floats per position: both encodings, the search value, the outcome (1, 0.5, 0), the final battle rating for A
/// (0..1), then A's and B's root visit shares by `Act::code` (9 each; all zero where no search saw everything, as in
/// GBL-style games): the policy targets.
pub const RECORD: usize = 2 * N_FEATURES_V2F + 3 + 18;

/// A side's root visits as shares by `Act::code`. Illegal options are marked `-1.0` so policy training
/// (`train_policy.py`) distinguishes a legal option that received 0 visits under PUCT from an illegal one.
fn visit_shares(opts: &[(Act, u32, f64)]) -> [f32; 9] {
    let mut out = [-1.0_f32; 9];
    let total: u32 = opts.iter().map(|o| o.1).sum();
    if total > 0 {
        for &(a, n, _) in opts {
            let slot = &mut out[a.code() as usize];
            let share = n as f32 / total as f32;
            *slot = if *slot < 0.0 { share } else { *slot + share };
        }
    }
    out
}

/// Variety in the training games, so the net doesn't only learn to beat itself on random teams.
#[derive(Default)]
pub struct GenExtra {
    /// Older nets: in `opp_share` of the games one side (drawn) is played with one of them.
    pub opponents: Vec<ValueNet>,
    pub opp_share: f64,
    /// Per league (same order), realistic trios (rows); each side draws its trio from them in `trio_share` of games.
    pub trios: Vec<Vec<[usize; 3]>>,
    pub trio_share: f64,
}

pub struct LeagueData {
    pub name: String,
    pub metas: Vec<SpeciesMeta>,
    pub specs: Vec<SpeciesSpec>,
}

#[allow(clippy::too_many_arguments)]
pub fn generate(
    leagues: &[LeagueData],
    net: &ValueNet,
    games: usize,
    iters: u32,
    wide: bool,
    sample: f64,
    form_share: f64,
    hidden: Option<u32>,
    minutes: Option<f64>,
    extra: &GenExtra,
    threads: usize,
    seed: u64,
    out: &Path,
) {
    // With `minutes`, no game starts after that time: the run ends cleanly (data flushed, meta written).
    let started = std::time::Instant::now();
    let deadline = minutes.map(|m| std::time::Duration::from_secs_f64(m * 60.0));
    let movesets: Vec<Movesets> = leagues.iter().map(|l| Movesets::new(&l.metas)).collect();
    // Form-changing Pokémon of each league's meta.
    let formers: Vec<Vec<usize>> = leagues
        .iter()
        .map(|l| (0..l.metas.len()).filter(|&i| l.metas[i].is_meta && l.specs[i].form_kind != crate::engine::FormKind::None).collect())
        .collect();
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
            let formers = &formers;
            let movesets = &movesets;
            s.spawn(move || {
                WIDE_SWITCHES.with(|w| w.set(wide));
                let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (tid as u64 * 104_729 + 3));
                for g in (tid..games).step_by(threads) {
                    if deadline.is_some_and(|d| started.elapsed() > d) {
                        break;
                    }
                    let li = g % leagues.len();
                    let (lg, sampler) = (&leagues[li], &samplers[li]);
                    let realistic = extra.trios.get(li).filter(|t| !t.is_empty());
                    let draw = |rng: &mut Rng| match realistic {
                        Some(t) if rng.f64() < extra.trio_share => t[rng.usize(t.len())],
                        _ => sampler.sample_trio(rng, &lg.metas),
                    };
                    let mut ta = draw(&mut rng);
                    let mut tb = draw(&mut rng);
                    // An older net on one side in `opp_share` of the games.
                    let nets: [&ValueNet; 2] = if !extra.opponents.is_empty() && rng.f64() < extra.opp_share {
                        let o = &extra.opponents[rng.usize(extra.opponents.len())];
                        if rng.f64() < 0.5 { [o, net] } else { [net, o] }
                    } else {
                        [net, net]
                    };
                    let mixed = !std::ptr::eq(nets[0], nets[1]);
                    if !formers[li].is_empty() && rng.f64() < form_share {
                        let f = formers[li][rng.usize(formers[li].len())];
                        let team = if rng.f64() < 0.5 { &mut ta } else { &mut tb };
                        // Keep the Species Clause: only where no teammate shares its dex.
                        let k = rng.usize(3);
                        if (0..3).all(|j| j == k || lg.metas[team[j]].dex != lg.metas[f].dex) {
                            team[k] = f;
                        }
                    }
                    let mut kept: Vec<(SimState3, f64, [f32; 9], [f32; 9])> = Vec::new();
                    let (w, r0) = if let Some(guesses) = hidden {
                        let ms = &movesets[li];
                        let (pa, pb) = (ms.assign(ta, &mut rng), ms.assign(tb, &mut rng));
                        let mut keep_rng = Rng::new(rng.next_u64());
                        let mut rec = |s: &SimState3| {
                            if keep_rng.f64() < sample {
                                kept.push((*s, 0.5, [-1.0; 9], [-1.0; 9]));
                            }
                        };
                        crate::hidden::hidden_match_rec(&lg.specs, &lg.metas, sampler, ms, [Some(nets[0]), Some(nets[1])], pa, pb, iters, 1.0, guesses, &mut rng, &mut rec)
                    } else {
                        let mut st = SimState3::new(&lg.specs, ta, tb, [2, 2]);
                        fast_forward(&mut st, &lg.specs);
                        let mut plies = 0;
                        while !st.is_terminal() && plies < 120 {
                            let ((a0, mut a1, v, _), rs) = mcts_search_root(&st, &lg.specs, iters, Some(nets[0]), 1.0, 0.90, &mut rng);
                            let pa = visit_shares(&rs.a);
                            let mut pb = visit_shares(&rs.b);
                            if mixed {
                                let ((_, b1, _, _), rs1) = mcts_search_root(&st, &lg.specs, iters, Some(nets[1]), 1.0, 0.90, &mut rng);
                                a1 = b1;
                                pb = visit_shares(&rs1.b);
                            }
                            if rng.f64() < sample {
                                kept.push((st, v, pa, pb));
                            }
                            step_state(&mut st, &lg.specs, a0, a1, &mut rng);
                            fast_forward(&mut st, &lg.specs);
                            plies += 1;
                        }
                        let (w, r0, _, _) = st.eval_terminal();
                        (w, r0)
                    };
                    let y = if w == 0 { 1.0 } else if w == 1 { 0.0 } else { 0.5 };
                    let rating = (r0 as f32 / 1000.0).clamp(0.0, 1.0);
                    let mut buf = Vec::with_capacity(kept.len() * RECORD);
                    for (p, v, pa, pb) in kept {
                        let x = encode_state_v2f(&p, &lg.specs);
                        buf.extend_from_slice(&x);
                        buf.extend_from_slice(&swap_features_v2f(&x));
                        buf.push(v as f32);
                        buf.push(y);
                        buf.push(rating);
                        buf.extend_from_slice(&pa);
                        buf.extend_from_slice(&pb);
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
        "{{\"features\":\"v2f\",\"inputs\":{N_FEATURES_V2F},\"record\":{RECORD},\"positions\":{total},\"mcts\":{iters},\"wide\":{wide},\"hidden\":{},\"rating\":true,\"policy\":true,\"policyMask\":true,\"opponents\":{},\"oppShare\":{},\"trioShare\":{},\"leagues\":[{}]}}\n",
        hidden.unwrap_or(0),
        extra.opponents.len(),
        extra.opp_share,
        extra.trio_share,
        leagues.iter().map(|l| format!("\"{}\"", l.name)).collect::<Vec<_>>().join(",")
    );
    fs::write(out.join("meta.json"), meta).unwrap();
    println!("Wrote {written} positions from {done} games ({total} in all) in {:.0} s", t0.elapsed().as_secs_f64());
}

/// Net `a` against net `b` over `games` games (sides alternated), searching `iters[0]` and `iters[1]` iterations; returns a's
/// score in % (draws half).
#[allow(clippy::too_many_arguments)]
pub fn duel(leagues: &[LeagueData], a: &ValueNet, b: &ValueNet, games: usize, iters: [u32; 2], wide: bool, threads: usize, seed: u64) -> f64 {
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
                        let (w1, _) = arena_game_iters(&lg.specs, ta, tb, iters, Some(a), 1.0, Some(b), 1.0, &mut rng);
                        let (w2, _) = arena_game_iters(&lg.specs, ta, tb, [iters[1], iters[0]], Some(b), 1.0, Some(a), 1.0, &mut rng);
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
