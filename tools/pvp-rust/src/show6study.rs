//! Show 6 picks: how good are they when made from a cheap estimate, if the battles are played by the strong bot?
//!
//! `show6-study`: for random pairs of rosters (drawn like the meta's field), each side's 60 lines (20 trios × 3 leads)
//! meet every line of the other side, scored several ways:
//! - reference: games played by MCTS on both sides (the strong bot), `games` per cell;
//! - ref-2: the same with other games, so its loss is the noise floor of the reference itself;
//! - simple: one game of the fixed heuristic policy, rating turned into a win chance (what the web app played first);
//! - net: the 3v3 value net's estimate of the starting position;
//! - line model: the Show 6 line model (`--show6-nn`), from the 1v1 table only;
//! - uniform: every line equally likely.
//!
//! Each estimate's equilibrium mix is scored on the reference table: what it loses against an opponent playing the
//! reference equilibrium, and against an opponent who knows the mix and counters it. The reference tables are cached
//! (`--cache`), so a new line model is judged in seconds.
//!
//! `show6-train`: trains the line model on games played by MCTS from random lines of random roster pairs.
use std::fs;
use std::path::Path;
use std::thread;

use crate::engine::{SimState3, SpeciesSpec};
use crate::features::N_FEATURES;
use crate::loader::SpeciesMeta;
use crate::mcts::{mcts_match, play_policy_match, solve_nash_matrix};
use crate::metasim::{today_utc, zipf_weights, Sampler};
use crate::nn::ValueNet;
use crate::show6feat::{line_features, swap_line_features, table};
use crate::types::Rng;

/// The 60 lines of a roster of six as indices into it: lead first (same order as `SHOW6_LINES` in TypeScript).
pub fn lines() -> Vec<[usize; 3]> {
    let mut out = Vec::with_capacity(60);
    for i in 0..6 {
        for j in i + 1..6 {
            for k in j + 1..6 {
                out.push([i, j, k]);
                out.push([j, i, k]);
                out.push([k, i, j]);
            }
        }
    }
    out
}

fn win_chance(rating: i32) -> f64 {
    1.0 / (1.0 + (-(rating as f64 - 500.0) / 50.0).exp())
}

fn outcome(w: i8) -> f64 {
    if w == 0 {
        1.0
    } else if w == 1 {
        0.0
    } else {
        0.5
    }
}

/// A's value of mix `x` against B's mix `y` on `m`.
fn value(m: &[Vec<f64>], x: &[f64], y: &[f64]) -> f64 {
    let mut v = 0.0;
    for i in 0..x.len() {
        for j in 0..y.len() {
            v += x[i] * y[j] * m[i][j];
        }
    }
    v
}

/// Worst case of A's mix `x` (B counters it) and best case against B's mix `y` (A counters it) on `m`.
fn countered(m: &[Vec<f64>], x: &[f64], y: &[f64]) -> (f64, f64) {
    let n = m.len();
    let a_worst = (0..n).map(|j| (0..n).map(|i| x[i] * m[i][j]).sum::<f64>()).fold(f64::INFINITY, f64::min);
    let a_best = (0..n).map(|i| (0..n).map(|j| y[j] * m[i][j]).sum::<f64>()).fold(f64::NEG_INFINITY, f64::max);
    (a_worst, a_best)
}

fn pearson(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len() as f64;
    let (ma, mb) = (a.iter().sum::<f64>() / n, b.iter().sum::<f64>() / n);
    let (mut num, mut da, mut db) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        num += (x - ma) * (y - mb);
        da += (x - ma) * (x - ma);
        db += (y - mb) * (y - mb);
    }
    num / (da * db).sqrt().max(1e-12)
}

/// One roster pair of the study with its MCTS tables (reference, ref-2) and the fixed estimates (simple, net).
struct StudyPair {
    ra: [usize; 6],
    rb: [usize; 6],
    tabs: [Vec<Vec<f64>>; 4],
}

fn compute_pair(specs: &[SpeciesSpec], net: &ValueNet, ra: [usize; 6], rb: [usize; 6], games: u32, iters: u32, wide: bool, threads: usize, seed: u64) -> StudyPair {
    let ls = lines();
    let n = ls.len();
    let cells: Vec<(usize, usize)> = (0..n).flat_map(|i| (0..n).map(move |j| (i, j))).collect();
    let res: Vec<(usize, usize, [f64; 4])> = thread::scope(|s| {
        let csz = cells.len().div_ceil(threads);
        let hs: Vec<_> = cells
            .chunks(csz)
            .enumerate()
            .map(|(tid, sl)| {
                let (ls, ra, rb) = (&ls, &ra, &rb);
                s.spawn(move || {
                    crate::mcts::WIDE_SWITCHES.with(|w| w.set(wide));
                    let mut rng = Rng::new(seed ^ (tid as u64 * 7_919 + 1));
                    sl.iter()
                        .map(|&(i, j)| {
                            let ta = ls[i].map(|k| ra[k]);
                            let tb = ls[j].map(|k| rb[k]);
                            let mut wins = [0.0; 2];
                            for g in 0..2 * games {
                                let (w, _) = mcts_match(specs, ta, tb, iters, Some(net), 1.0, &mut rng);
                                wins[(g % 2) as usize] += outcome(w);
                            }
                            let st = SimState3::new(specs, ta, tb, [2, 2]);
                            let (_, r0, _, _) = play_policy_match(st.clone(), specs, None, None, &mut rng, 0.0);
                            let nv = net.value(&st, specs);
                            (i, j, [wins[0] / games as f64, wins[1] / games as f64, win_chance(r0), nv])
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let mut tabs: [Vec<Vec<f64>>; 4] = std::array::from_fn(|_| vec![vec![0.0; n]; n]);
    for (i, j, v) in res {
        for k in 0..4 {
            tabs[k][i][j] = v[k];
        }
    }
    StudyPair { ra, rb, tabs }
}

/// A table of `games` MCTS games per cell at `iters` iterations.
#[allow(clippy::too_many_arguments)]
fn probe_table(specs: &[SpeciesSpec], net: &ValueNet, ra: [usize; 6], rb: [usize; 6], iters: u32, games: u32, wide: bool, threads: usize, seed: u64) -> Vec<Vec<f64>> {
    let ls = lines();
    let n = ls.len();
    let cells: Vec<(usize, usize)> = (0..n).flat_map(|i| (0..n).map(move |j| (i, j))).collect();
    let res: Vec<(usize, usize, f64)> = thread::scope(|s| {
        let csz = cells.len().div_ceil(threads);
        let hs: Vec<_> = cells
            .chunks(csz)
            .enumerate()
            .map(|(tid, sl)| {
                let (ls, ra, rb) = (&ls, &ra, &rb);
                s.spawn(move || {
                    crate::mcts::WIDE_SWITCHES.with(|w| w.set(wide));
                    let mut rng = Rng::new(seed ^ (tid as u64 * 6_007 + 5));
                    sl.iter()
                        .map(|&(i, j)| {
                            let (ta, tb) = (ls[i].map(|k| ra[k]), ls[j].map(|k| rb[k]));
                            let w: f64 = (0..games).map(|_| outcome(mcts_match(specs, ta, tb, iters, Some(net), 1.0, &mut rng).0)).sum();
                            (i, j, w / games as f64)
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let mut t = vec![vec![0.0; n]; n];
    for (i, j, v) in res {
        t[i][j] = v;
    }
    t
}

/// Cache format: one line per roster pair, `ra;rb;t0;t1;t2;t3`, ids comma-separated, tables as 3600 comma-separated
/// values with 4 decimals, row-major.
fn save(path: &Path, metas: &[SpeciesMeta], pairs: &[StudyPair]) {
    let mut out = String::new();
    for p in pairs {
        let ids = |r: &[usize; 6]| r.iter().map(|&i| metas[i].id.as_str()).collect::<Vec<_>>().join(",");
        out += &ids(&p.ra);
        out.push(';');
        out += &ids(&p.rb);
        for t in &p.tabs {
            out.push(';');
            out += &t.iter().flatten().map(|v| format!("{v:.4}")).collect::<Vec<_>>().join(",");
        }
        out.push('\n');
    }
    fs::write(path, out).unwrap();
}

fn load(path: &Path, metas: &[SpeciesMeta]) -> Vec<StudyPair> {
    let n = 60;
    let txt = fs::read_to_string(path).unwrap();
    txt.lines()
        .filter(|l| !l.is_empty())
        .map(|l| {
            let parts: Vec<&str> = l.split(';').collect();
            let roster = |s: &str| -> [usize; 6] {
                let v: Vec<usize> = s.split(',').map(|id| metas.iter().position(|m| m.id == id).expect("unknown id in cache")).collect();
                v.try_into().unwrap()
            };
            let tab = |s: &str| -> Vec<Vec<f64>> {
                let v: Vec<f64> = s.split(',').map(|x| x.parse().unwrap()).collect();
                v.chunks(n).map(|c| c.to_vec()).collect()
            };
            StudyPair { ra: roster(parts[0]), rb: roster(parts[1]), tabs: [tab(parts[2]), tab(parts[3]), tab(parts[4]), tab(parts[5])] }
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub fn run(
    metas: &[SpeciesMeta],
    specs: &[SpeciesSpec],
    net: &ValueNet,
    line_net: Option<&ValueNet>,
    pairs: usize,
    games: u32,
    iters: u32,
    wide: bool,
    threads: usize,
    seed: u64,
    cache: Option<&Path>,
    probes: &[(u32, u32)],
    dump: Option<&Path>,
) {
    let study: Vec<StudyPair> = match cache {
        Some(c) if c.exists() => {
            let v = load(c, metas);
            println!("Loaded {} roster pairs from {}", v.len(), c.display());
            v
        }
        _ => {
            let pool = metas.iter().filter(|m| m.is_meta).count();
            let sampler = Sampler::new(&zipf_weights(pool, 0.85), 0.20);
            let mut team_rng = Rng::new(seed);
            let mut v = Vec::with_capacity(pairs);
            for p in 0..pairs {
                let ra = sampler.sample_roster(&mut team_rng, metas);
                let rb = sampler.sample_roster(&mut team_rng, metas);
                v.push(compute_pair(specs, net, ra, rb, games, iters, wide, threads, seed ^ ((p as u64) << 20)));
                println!("  roster pair {}/{pairs} played", p + 1);
            }
            if let Some(c) = cache {
                save(c, metas, &v);
                println!("Saved the reference tables to {}", c.display());
            }
            v
        }
    };

    if let Some(d) = dump {
        // The study pairs' face-off tables in `show6-gen`'s format, for tools/pvp-train/eval_show6.py.
        fs::create_dir_all(d).unwrap();
        let mut tab = Vec::new();
        let mut ros = Vec::new();
        for sp in &study {
            for x in crate::show6data::pair_table(specs, &sp.ra, &sp.rb) {
                tab.extend_from_slice(&x.to_le_bytes());
            }
            for &x in sp.ra.iter().chain(sp.rb.iter()) {
                ros.extend_from_slice(&(x as u16).to_le_bytes());
            }
        }
        fs::write(d.join("tables.f32"), tab).unwrap();
        fs::write(d.join("rosters.u16"), ros).unwrap();
        println!("Dumped {} face-off tables to {}", study.len(), d.display());
        return;
    }
    let ls = lines();
    let n = ls.len();
    let mut names = vec!["ref-2", "simple", "net"];
    if line_net.is_some() {
        names.extend(["line model", "line+net", "line+net+simple"]);
    }
    let probe_names: Vec<String> = probes.iter().map(|(it, g)| format!("mcts{it}×{g}")).collect();
    names.extend(probe_names.iter().map(|s| s.as_str()));
    names.push("uniform");
    let k_n = names.len();
    let mut loss_eq = vec![0.0; k_n];
    let mut loss_ctr = vec![0.0; k_n];
    let mut corr = vec![0.0; k_n];
    let mut same_top = vec![0usize; k_n];
    let top = |v: &[f64]| (0..v.len()).max_by(|&a, &b| v[a].total_cmp(&v[b])).unwrap();
    for (p, sp) in study.iter().enumerate() {
        let m = &sp.tabs[0];
        let mut ests: Vec<Option<Vec<Vec<f64>>>> = vec![Some(sp.tabs[1].clone()), Some(sp.tabs[2].clone()), Some(sp.tabs[3].clone())];
        if let Some(ln) = line_net {
            let t = table(specs, &sp.ra, &sp.rb);
            let lm: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| ln.predict_with(&line_features(&t, ls[i], ls[j]), swap_line_features)).collect()).collect();
            // Blends: errors of the estimates are partly independent.
            let avg = |parts: &[&Vec<Vec<f64>>]| -> Vec<Vec<f64>> {
                (0..n).map(|i| (0..n).map(|j| parts.iter().map(|m| m[i][j]).sum::<f64>() / parts.len() as f64).collect()).collect()
            };
            let both = avg(&[&lm, &sp.tabs[3]]);
            let all = avg(&[&lm, &sp.tabs[3], &sp.tabs[2]]);
            ests.push(Some(lm));
            ests.push(Some(both));
            ests.push(Some(all));
        }
        // Cheaper strong tables: (MCTS iterations, games per cell), played fresh.
        for (q, &(it, g)) in probes.iter().enumerate() {
            ests.push(Some(probe_table(specs, net, sp.ra, sp.rb, it, g, wide, threads, seed ^ 0xb0b0 ^ ((p as u64) << 24) ^ ((q as u64) << 40))));
        }
        ests.push(None);
        let (xs, ys, vs) = solve_nash_matrix(m, 4000);
        let flat_m: Vec<f64> = m.iter().flatten().copied().collect();
        let (ref_worst, ref_best) = countered(m, &xs, &ys);
        let mut line = format!("pair {:>2}: reference equilibrium A {:.1} %", p + 1, vs * 100.0);
        for (k, est) in ests.iter().enumerate() {
            let (x, y) = match est {
                Some(e) => {
                    let (x, y, _) = solve_nash_matrix(e, 4000);
                    let flat: Vec<f64> = e.iter().flatten().copied().collect();
                    corr[k] += pearson(&flat, &flat_m);
                    if top(&x) == top(&xs) {
                        same_top[k] += 1;
                    }
                    (x, y)
                }
                None => (vec![1.0 / n as f64; n], vec![1.0 / n as f64; n]),
            };
            // Both sides' losses, in win chance points: A using the estimate's mix, and B using it.
            let eq = (vs - value(m, &x, &ys)) + (value(m, &xs, &y) - vs);
            let (a_worst, a_best) = countered(m, &x, &y);
            let ctr = (ref_worst - a_worst) + (a_best - ref_best);
            loss_eq[k] += eq / 2.0;
            loss_ctr[k] += ctr / 2.0;
            line += &format!(" | {} −{:.1}/−{:.1}", names[k], 100.0 * eq / 2.0, 100.0 * ctr / 2.0);
        }
        println!("{line}");
    }
    let pf = study.len() as f64;
    println!("=== {} roster pairs ===", study.len());
    println!("points of win chance lost per game (vs the reference equilibrium / vs a counter-pick), lower is better:");
    for k in 0..k_n {
        print!("  {:16} −{:.2} / −{:.2}", names[k], 100.0 * loss_eq[k] / pf, 100.0 * loss_ctr[k] / pf);
        if names[k] != "uniform" {
            print!("   cell correlation {:.3}, same top line {}/{}", corr[k] / pf, same_top[k], study.len());
        }
        println!();
    }
}

/// Trains the Show 6 line model on `samples` MCTS games: random roster pairs from the meta's field, `per_pair` games
/// each between random lines. One pair in 20 is held out to report the validation loss.
#[allow(clippy::too_many_arguments)]
pub fn train(
    metas: &[SpeciesMeta],
    specs: &[SpeciesSpec],
    net: &ValueNet,
    samples: usize,
    per_pair: usize,
    iters: u32,
    epochs: usize,
    threads: usize,
    seed: u64,
    out: &Path,
) {
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let sampler = Sampler::new(&zipf_weights(pool, 0.85), 0.20);
    let ls = lines();
    let pairs = samples.div_ceil(per_pair);
    let t0 = std::time::Instant::now();
    let data: Vec<(usize, [f32; N_FEATURES], f32)> = thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|tid| {
                let (ls, sampler) = (&ls, &sampler);
                s.spawn(move || {
                    let mut out = Vec::new();
                    for p in (tid..pairs).step_by(threads) {
                        let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (p as u64 * 104_729 + 11));
                        let ra = sampler.sample_roster(&mut rng, metas);
                        let rb = sampler.sample_roster(&mut rng, metas);
                        let t = table(specs, &ra, &rb);
                        for _ in 0..per_pair {
                            let la = ls[rng.usize(ls.len())];
                            let lb = ls[rng.usize(ls.len())];
                            let (w, _) = mcts_match(specs, la.map(|k| ra[k]), lb.map(|k| rb[k]), iters, Some(net), 1.0, &mut rng);
                            out.push((p, line_features(&t, la, lb), outcome(w) as f32));
                        }
                        if tid == 0 && (p / threads) % 50 == 0 {
                            println!("  {} / {pairs} roster pairs, {:.0} s", p + 1, t0.elapsed().as_secs_f64());
                        }
                    }
                    out
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let (val, tr): (Vec<_>, Vec<_>) = data.into_iter().partition(|(p, _, _)| p % 20 == 0);
    let tr: Vec<([f32; N_FEATURES], f32)> = tr.into_iter().map(|(_, x, y)| (x, y)).collect();
    let val: Vec<([f32; N_FEATURES], f32)> = val.into_iter().map(|(_, x, y)| (x, y)).collect();
    println!("Played {} games in {:.0} s; training on {}, validating on {}", tr.len() + val.len(), t0.elapsed().as_secs_f64(), tr.len(), val.len());

    let bce = |m: &ValueNet| -> f64 {
        val.iter()
            .map(|(x, y)| {
                let p = m.predict_with(x, swap_line_features).clamp(1e-6, 1.0 - 1e-6);
                -(*y as f64 * p.ln() + (1.0 - *y as f64) * (1.0 - p).ln())
            })
            .sum::<f64>()
            / val.len().max(1) as f64
    };
    let mut model = ValueNet::new(seed ^ 0x5106);
    println!("validation loss before training {:.4} (a coin flip scores {:.4})", bce(&model), std::f64::consts::LN_2);
    let (l0, l1) = model.train_adam_with(&tr, epochs, 512, 2e-3, 1e-4, seed, swap_line_features);
    let v = bce(&model);
    println!("training loss {l0:.4} → {l1:.4}, validation loss {v:.4}, {:.0} s", t0.elapsed().as_secs_f64());
    let json = model.to_json(tr.len() + val.len(), tr.len(), 0, 0.0, 0, 1.0, v, &today_utc());
    let body = if out.extension().is_some_and(|e| e == "ts") {
        format!(
            "// Auto-generated by tools/pvp-rust (`show6-train`): the Show 6 line model. Do not edit manually.\nimport type {{ PvpNnWeights }} from '../battleNn.js';\nexport const PVP_SHOW6_WEIGHTS: PvpNnWeights = {};\n",
            json.trim_end()
        )
    } else {
        json
    };
    if let Some(parent) = out.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(out, body).unwrap();
    println!("Saved {}", out.display());
}
