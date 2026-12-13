//! `show6-gen`: training data for the Show 6 line model (trained in PyTorch by `tools/pvp-train`).
//!
//! For random pairs of rosters of six (drawn like the meta's field), it writes one table of the 36 face-offs and then
//! `per_pair` games played by MCTS on both sides between random lines (lead + two in the back) of the two rosters.
//! The trainer rebuilds a line-against-line input from the table on the fly, so a game costs 7 bytes on disk.
//!
//! Files in `out/` (little-endian, appended chunk by chunk so training can start while it runs):
//! - `tables.f32`: per roster pair, 36 face-offs (A's slot i against B's slot j, row-major) × `PAIR_FEATURES` floats;
//! - `rosters.u16`: per roster pair, the 12 league indices (A's six, then B's six);
//! - `games.bin`: per game, roster pair index `u32`, A's line `u8`, B's line `u8` (0..60, `SHOW6_LINES` order),
//!   outcome `u8` (2 = A wins, 1 = draw, 0 = B wins);
//! - `meta.json`: league, feature layout, counts.
//!
//! Face-off layout (`PAIR_FEATURES` = 41), A's member `a` against B's member `b`:
//! - 0..9: A's battle rating / 1000 at shields (sa, sb) = (0,0) (0,1) (0,2) (1,0) (1,1) (1,2) (2,0) (2,1) (2,2);
//! - 9..24: what `a` does to `b`: fast damage / b's HP, fast turns / 5, fast energy per turn / 10, then for each of
//!   up to 3 charged moves (cheapest first, zeros when absent): damage / b's HP, energy / 100, own stage change ×
//!   chance (atk + def) / 2, target's stage change × chance (atk + def) / 2;
//! - 24..39: the same, `b` to `a`;
//! - 39: sign of the CMP Attack difference (+1 a fires first, −1 b, 0 tie);
//! - 40: ln(a's HP / b's HP).
use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::sync::mpsc;
use std::thread;

use crate::engine::{preview_damage, simulate_1v1, MoveSpec, SpeciesSpec};
use crate::loader::SpeciesMeta;
use crate::mcts::mcts_match;
use crate::metasim::{zipf_weights, Sampler};
use crate::nn::ValueNet;
use crate::show6study::lines;
use crate::types::Rng;

pub const PAIR_FEATURES: usize = 41;

fn mechanics(a: &SpeciesSpec, b: &SpeciesSpec, out: &mut [f32]) {
    let hp_b = b.hp.max(1) as f64;
    let f = &a.fast;
    out[0] = (preview_damage(a, b, f) as f64 / hp_b) as f32;
    out[1] = f.turns as f32 / 5.0;
    out[2] = (f.energy_gain as f64 / f.turns.max(1) as f64 / 10.0) as f32;
    let mut ch: Vec<&MoveSpec> = a.charged[..a.n_charged as usize].iter().collect();
    ch.sort_by_key(|m| m.energy);
    for (k, m) in ch.iter().take(3).enumerate() {
        let o = 3 + k * 4;
        out[o] = (preview_damage(a, b, m) as f64 / hp_b) as f32;
        out[o + 1] = m.energy as f32 / 100.0;
        out[o + 2] = ((m.self_atk + m.self_def) as f64 * m.buff_chance / 2.0) as f32;
        out[o + 3] = ((m.opp_atk + m.opp_def) as f64 * m.buff_chance / 2.0) as f32;
    }
}

/// One face-off (`PAIR_FEATURES` values): row `ia` against row `ib`.
pub fn faceoff(specs: &[SpeciesSpec], ia: usize, ib: usize, row: &mut [f32]) {
    let (a, b) = (&specs[ia], &specs[ib]);
    for sa in 0..3u8 {
        for sb in 0..3u8 {
            row[(sa * 3 + sb) as usize] = simulate_1v1(specs, ia, ib, sa, sb, true).rating_a as f32 / 1000.0;
        }
    }
    mechanics(a, b, &mut row[9..24]);
    mechanics(b, a, &mut row[24..39]);
    row[39] = (a.cmp_atk - b.cmp_atk).signum() as f32 * if a.cmp_atk == b.cmp_atk { 0.0 } else { 1.0 };
    row[40] = (a.hp.max(1) as f32 / b.hp.max(1) as f32).ln();
}

/// The 36 face-offs of two rosters (`PAIR_FEATURES` each), A's slot `i` against B's slot `j` at `(i * 6 + j)`.
pub fn pair_table(specs: &[SpeciesSpec], ra: &[usize; 6], rb: &[usize; 6]) -> Vec<f32> {
    let mut t = vec![0.0_f32; 36 * PAIR_FEATURES];
    for i in 0..6 {
        for j in 0..6 {
            let o = (i * 6 + j) * PAIR_FEATURES;
            faceoff(specs, ra[i], rb[j], &mut t[o..o + PAIR_FEATURES]);
        }
    }
    t
}

/// Every face-off among `rows` (A = `rows[i]` against B = `rows[j]` at `(i * n + j) * PAIR_FEATURES`), on all cores:
/// what the trio screening (tools/pvp-train/screen_trios.py) reads.
pub fn faceoff_matrix(specs: &[SpeciesSpec], rows: &[usize], threads: usize) -> Vec<f32> {
    let n = rows.len();
    let parts: Vec<(usize, Vec<f32>)> = thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|tid| {
                s.spawn(move || {
                    let mut out = Vec::new();
                    for i in (tid..n).step_by(threads) {
                        let mut line = vec![0.0_f32; n * PAIR_FEATURES];
                        for j in 0..n {
                            faceoff(specs, rows[i], rows[j], &mut line[j * PAIR_FEATURES..(j + 1) * PAIR_FEATURES]);
                        }
                        out.push((i, line));
                    }
                    out
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let mut t = vec![0.0_f32; n * n * PAIR_FEATURES];
    for (i, line) in parts {
        t[i * n * PAIR_FEATURES..(i + 1) * n * PAIR_FEATURES].copy_from_slice(&line);
    }
    t
}

struct Chunk {
    tables: Vec<f32>,
    rosters: Vec<u16>,
    /// (local pair index within the chunk, la, lb, outcome)
    games: Vec<(u32, u8, u8, u8)>,
}

#[allow(clippy::too_many_arguments)]
pub fn generate(
    league: &str,
    metas: &[SpeciesMeta],
    specs: &[SpeciesSpec],
    net: &ValueNet,
    pairs: usize,
    per_pair: usize,
    iters: u32,
    wide: bool,
    minutes: Option<u64>,
    write_tables: bool,
    threads: usize,
    seed: u64,
    out: &Path,
) {
    fs::create_dir_all(out).unwrap();
    // Continue an earlier run: new pairs get the next indices and other seeds.
    let start = fs::metadata(out.join("rosters.u16")).map(|m| m.len() as usize / 24).unwrap_or(0);
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let sampler = Sampler::new(&zipf_weights(pool, 0.85), 0.20);
    let ls = lines();
    let open = |name: &str| BufWriter::new(OpenOptions::new().create(true).append(true).open(out.join(name)).unwrap());
    let mut f_tab = write_tables.then(|| open("tables.f32"));
    let (mut f_ros, mut f_games) = (open("rosters.u16"), open("games.bin"));
    let t0 = std::time::Instant::now();
    let deadline = minutes.map(|m| t0 + std::time::Duration::from_secs(m * 60));
    let (tx, rx) = mpsc::sync_channel::<Chunk>(threads * 2);
    let mut written = 0usize;
    thread::scope(|s| {
        for tid in 0..threads {
            let tx = tx.clone();
            let (ls, sampler) = (&ls, &sampler);
            s.spawn(move || {
                crate::mcts::WIDE_SWITCHES.with(|w| w.set(wide));
                // Pairs tid, tid + threads, …; a chunk is a few pairs so the writer keeps up.
                let mine: Vec<usize> = (tid..pairs).step_by(threads).collect();
                for block in mine.chunks(8) {
                    if let Some(dl) = deadline {
                        if std::time::Instant::now() >= dl {
                            break;
                        }
                    }
                    let mut c = Chunk { tables: Vec::new(), rosters: Vec::new(), games: Vec::new() };
                    for (k, &p) in block.iter().enumerate() {
                        let gp = start + p;
                        let mut rng = Rng::new(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ (gp as u64 * 104_729 + 7));
                        let ra = sampler.sample_roster(&mut rng, metas);
                        let rb = sampler.sample_roster(&mut rng, metas);
                        if write_tables {
                            c.tables.extend(pair_table(specs, &ra, &rb));
                        }
                        c.rosters.extend(ra.iter().chain(rb.iter()).map(|&x| x as u16));
                        for _ in 0..per_pair {
                            let (ia, ib) = (rng.usize(ls.len()), rng.usize(ls.len()));
                            let (w, _) = mcts_match(specs, ls[ia].map(|x| ra[x]), ls[ib].map(|x| rb[x]), iters, Some(net), 1.0, &mut rng);
                            let o = if w == 0 { 2 } else if w == 1 { 0 } else { 1 };
                            c.games.push((k as u32, ia as u8, ib as u8, o));
                        }
                    }
                    if tx.send(c).is_err() {
                        return;
                    }
                }
            });
        }
        drop(tx);
        for c in rx {
            let base = (start + written) as u32;
            if let Some(ft) = f_tab.as_mut() {
                for x in &c.tables {
                    ft.write_all(&x.to_le_bytes()).unwrap();
                }
            }
            for x in &c.rosters {
                f_ros.write_all(&x.to_le_bytes()).unwrap();
            }
            for &(k, la, lb, o) in &c.games {
                f_games.write_all(&(base + k).to_le_bytes()).unwrap();
                f_games.write_all(&[la, lb, o]).unwrap();
            }
            written += c.rosters.len() / 12;
            if written % 2000 < c.rosters.len() / 12 {
                if let Some(ft) = f_tab.as_mut() {
                    ft.flush().unwrap();
                }
                f_ros.flush().unwrap();
                f_games.flush().unwrap();
                let el = t0.elapsed().as_secs_f64();
                println!(
                    "  {written} / {pairs} roster pairs, {} games, {:.0} games/s, {:.1} h left",
                    written * per_pair,
                    (written * per_pair) as f64 / el,
                    el / written as f64 * (pairs - written) as f64 / 3600.0
                );
            }
        }
    });
    if let Some(ft) = f_tab.as_mut() {
        ft.flush().unwrap();
    }
    f_ros.flush().unwrap();
    f_games.flush().unwrap();
    let total = start + written;
    let meta = format!(
        "{{\"league\":\"{league}\",\"pairFeatures\":{PAIR_FEATURES},\"pairs\":{total},\"games\":{},\"mcts\":{iters},\"wide\":{wide},\"lines\":60}}\n",
        fs::metadata(out.join("games.bin")).map(|m| m.len() / 7).unwrap_or(0)
    );
    File::create(out.join("meta.json")).unwrap().write_all(meta.as_bytes()).unwrap();
    println!("Wrote {written} roster pairs ({total} in all) to {} in {:.0} s", out.display(), t0.elapsed().as_secs_f64());
}

/// Rebuilds `tables.f32` locally from `rosters.u16` using a precomputed `pool × pool` face-off cache.
/// Bit-for-bit identical to `pair_table`, avoiding multi-GB downloads from GCP Spot runs (`--no-tables`).
pub fn materialize_tables(metas: &[SpeciesMeta], specs: &[SpeciesSpec], dir: &Path, threads: usize) {
    let t0 = std::time::Instant::now();
    let raw = fs::read(dir.join("rosters.u16")).expect("rosters.u16");
    let n_pairs = raw.len() / 24;
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let rows: Vec<usize> = (0..pool).collect();
    let cache = faceoff_matrix(specs, &rows, threads);
    let t_cache = t0.elapsed().as_secs_f64();
    let mut f_tab = BufWriter::with_capacity(4 * 1024 * 1024, File::create(dir.join("tables.f32")).unwrap());
    let mut bytes = vec![0u8; 36 * PAIR_FEATURES * 4];
    for p in 0..n_pairs {
        let off = p * 24;
        let mut r = [0usize; 12];
        for k in 0..12 {
            r[k] = u16::from_le_bytes([raw[off + 2 * k], raw[off + 2 * k + 1]]) as usize;
        }
        let mut bo = 0usize;
        for i in 0..6 {
            let a = r[i];
            for j in 0..6 {
                let b = r[6 + j];
                let slice = &cache[(a * pool + b) * PAIR_FEATURES..(a * pool + b + 1) * PAIR_FEATURES];
                for &x in slice {
                    bytes[bo..bo + 4].copy_from_slice(&x.to_le_bytes());
                    bo += 4;
                }
            }
        }
        f_tab.write_all(&bytes).unwrap();
    }
    f_tab.flush().unwrap();
    println!(
        "Materialized tables.f32 for {n_pairs} pairs ({pool}x{pool} cache in {t_cache:.1}s, total {:.1}s) -> {}",
        t0.elapsed().as_secs_f64(),
        dir.display()
    );
}
