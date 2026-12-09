//! `catch-bench`: how well do the bots handle catches, the swap into a Pokémon that resists the charged move about to
//! be thrown?
//!
//! Positions come from games of the strong bot (MCTS on both sides), at two kinds of moments:
//! - offense: a side can throw its charged move, and the opponent can swap in a bench Pokémon that resists it
//!   (throw now, or keep farming in case of a catch?);
//! - defense: the opponent can throw, and this side can swap in a bench Pokémon that resists it (catch, or stay?).
//!
//! A deep reference search (switches allowed on every turn, `WIDE_SWITCHES`) values each option of the side to move.
//! Each bot's choice is then scored: same kind of decision (throw / keep farming / swap) as the reference, and win
//! chance points lost against the reference's best option. A second reference search with another seed gives the
//! noise floor of the reference itself.
use std::thread;

use crate::engine::{damage, MoveSpec, SimState3, SpeciesSpec};
use crate::loader::SpeciesMeta;
use crate::mcts::{fast_forward, legal_turn_actions, mcts_search, mcts_search_root, rollout_action_with_nn, step_state, Act, RootStats, WIDE_SWITCHES};
use crate::metasim::{zipf_weights, Sampler};
use crate::nn::ValueNet;
use crate::types::{gm_effectiveness, Rng};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Offense,
    Defense,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Choice {
    Throw,
    Farm,
    Swap,
}

fn choice(a: Act) -> Choice {
    match a {
        Act::Charged(_) => Choice::Throw,
        Act::Switch(_) => Choice::Swap,
        _ => Choice::Farm,
    }
}

/// The charged move `side` would throw now (the most damaging one it can afford), if any.
fn likely_throw<'a>(st: &SimState3, specs: &'a [SpeciesSpec], side: usize) -> Option<&'a MoveSpec> {
    let me = &st.tr[side];
    let op = &st.tr[1 - side];
    let a = &me.team[me.active as usize];
    let o = &op.team[op.active as usize];
    if a.busy > 0 {
        return None;
    }
    let (sa, so) = (&specs[a.spec_idx as usize], &specs[o.spec_idx as usize]);
    a.cur_charged(sa)
        .iter()
        .filter(|m| m.energy <= a.energy)
        .max_by_key(|m| damage(a, sa, o, so, m, 1.0))
}

/// Whether `side`'s bench holds a Pokémon resisting `mv`, with its swap available.
fn can_catch(st: &SimState3, specs: &[SpeciesSpec], side: usize, mv: &MoveSpec) -> bool {
    let tr = &st.tr[side];
    if tr.switch_cd > 0 {
        return false;
    }
    let (bench, nb) = tr.bench_alive();
    bench[..nb].iter().any(|&b| gm_effectiveness(mv.move_type, specs[tr.team[b as usize].spec_idx as usize].types) < 1.0)
}

/// The kinds of catch moments this position is, for side 0 and side 1.
fn moments(st: &SimState3, specs: &[SpeciesSpec]) -> Vec<(usize, Kind)> {
    let mut out = Vec::new();
    if st.pending.is_some() || st.tr.iter().any(|t| t.team[t.active as usize].hp <= 0) {
        return out;
    }
    for side in 0..2 {
        if let Some(mv) = likely_throw(st, specs, side) {
            if can_catch(st, specs, 1 - side, mv) {
                out.push((side, Kind::Offense));
                out.push((1 - side, Kind::Defense));
            }
        }
    }
    out
}

struct Position {
    st: SimState3,
    side: usize,
    kind: Kind,
}

/// Plays games of the strong bot and keeps up to `per_game` catch moments from each.
fn collect(specs: &[SpeciesSpec], metas: &[SpeciesMeta], net: &ValueNet, want: usize, iters: u32, threads: usize, seed: u64) -> Vec<Position> {
    let pool = metas.iter().filter(|m| m.is_meta).count();
    let sampler = Sampler::new(&zipf_weights(pool, 0.85), 0.20);
    let per_thread = want.div_ceil(threads);
    thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|tid| {
                let sampler = &sampler;
                s.spawn(move || {
                    let mut rng = Rng::new(seed ^ (tid as u64 * 7_919 + 13));
                    let mut out: Vec<Position> = Vec::new();
                    while out.len() < per_thread {
                        let ta = sampler.sample_trio(&mut rng, metas);
                        let tb = sampler.sample_trio(&mut rng, metas);
                        let mut st = SimState3::new(specs, ta, tb, [2, 2]);
                        fast_forward(&mut st, specs);
                        let mut found: Vec<Position> = Vec::new();
                        let mut plies = 0;
                        while !st.is_terminal() && plies < 100 {
                            for (side, kind) in moments(&st, specs) {
                                found.push(Position { st, side, kind });
                            }
                            let (a0, a1, _, _) = mcts_search(&st, specs, iters, Some(net), 1.0, 0.90, &mut rng);
                            step_state(&mut st, specs, a0, a1, &mut rng);
                            fast_forward(&mut st, specs);
                            plies += 1;
                        }
                        // A few moments per game, spread out: consecutive turns of one game look alike.
                        for _ in 0..2 {
                            if found.is_empty() {
                                break;
                            }
                            let k = rng.usize(found.len());
                            out.push(found.swap_remove(k));
                        }
                    }
                    out.truncate(per_thread);
                    out
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    })
}

/// Option values of `side` at the root (its win chance), from a search.
fn values_for(rs: &RootStats, side: usize) -> Vec<(Act, u32, f64)> {
    if side == 0 {
        rs.a.clone()
    } else {
        rs.b.iter().map(|&(a, n, v)| (a, n, 1.0 - v)).collect()
    }
}

fn best(v: &[(Act, u32, f64)]) -> Act {
    v.iter().max_by(|x, y| x.1.cmp(&y.1).then(x.2.total_cmp(&y.2))).map(|x| x.0).unwrap_or(Act::Fast)
}

#[derive(Default, Clone, Copy)]
struct Score {
    n: usize,
    same: usize,
    lost: f64,
}

#[allow(clippy::too_many_arguments)]
pub fn run(metas: &[SpeciesMeta], specs: &[SpeciesSpec], net: &ValueNet, positions: usize, deep: u32, iters: u32, threads: usize, seed: u64, bot_wide: bool) {
    let t0 = std::time::Instant::now();
    let pos = collect(specs, metas, net, positions, iters, threads, seed);
    println!("Collected {} catch moments from games of MCTS{iters} in {:.0} s", pos.len(), t0.elapsed().as_secs_f64());

    // Per position: reference choice, its values, second reference choice, strong bot's choice, simple bot's choice.
    type Row = (Kind, Choice, Choice, Choice, f64, Choice, f64);
    let rows: Vec<Row> = thread::scope(|s| {
        let chunk = pos.len().div_ceil(threads).max(1);
        let hs: Vec<_> = pos
            .chunks(chunk)
            .enumerate()
            .map(|(tid, part)| {
                s.spawn(move || {
                    let mut rng = Rng::new(seed ^ 0xca7c ^ (tid as u64 * 104_729));
                    part.iter()
                        .map(|p| {
                            let side = p.side;
                            WIDE_SWITCHES.with(|w| w.set(true));
                            let r1 = values_for(&mcts_search_root(&p.st, specs, deep, Some(net), 1.0, 0.90, &mut rng).1, side);
                            let r2 = values_for(&mcts_search_root(&p.st, specs, deep, Some(net), 1.0, 0.90, &mut rng).1, side);
                            WIDE_SWITCHES.with(|w| w.set(bot_wide));
                            let top = best(&r1);
                            let top_v = r1.iter().find(|x| x.0 == top).map(|x| x.2).unwrap_or(0.5);
                            let lost = |a: Act| top_v - r1.iter().find(|x| x.0 == a).map(|x| x.2).unwrap_or(top_v);
                            let strong = values_for(&mcts_search_root(&p.st, specs, iters, Some(net), 1.0, 0.90, &mut rng).1, side);
                            let strong_a = best(&strong);
                            let (legal, n) = legal_turn_actions(&p.st, specs, side);
                            let simple_a = rollout_action_with_nn(&p.st, specs, side, &legal[..n], None, &mut rng, 0.0);
                            WIDE_SWITCHES.with(|w| w.set(false));
                            (
                                p.kind,
                                choice(top),
                                choice(best(&r2)),
                                choice(strong_a),
                                lost(strong_a),
                                choice(simple_a),
                                lost(simple_a),
                            )
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });

    for kind in [Kind::Offense, Kind::Defense] {
        let mine: Vec<&Row> = rows.iter().filter(|r| r.0 == kind).collect();
        if mine.is_empty() {
            continue;
        }
        let n = mine.len() as f64;
        let share = |c: Choice| 100.0 * mine.iter().filter(|r| r.1 == c).count() as f64 / n;
        let noise = 100.0 * mine.iter().filter(|r| r.1 == r.2).count() as f64 / n;
        let mut strong = Score::default();
        let mut simple = Score::default();
        // The mistakes that matter: throwing when the reference keeps farming (offense), staying when it catches and
        // catching when it stays (defense).
        let (mut thrown_into, mut missed, mut bad) = ([0usize; 2], [0usize; 2], [0usize; 2]);
        for r in &mine {
            for (k, (sc, c, lost)) in [(&mut strong, r.3, r.4), (&mut simple, r.5, r.6)].into_iter().enumerate() {
                sc.n += 1;
                sc.lost += lost;
                if c == r.1 {
                    sc.same += 1;
                }
                if kind == Kind::Offense && r.1 == Choice::Farm && c == Choice::Throw {
                    thrown_into[k] += 1;
                }
                if kind == Kind::Defense && r.1 == Choice::Swap && c != Choice::Swap {
                    missed[k] += 1;
                }
                if kind == Kind::Defense && r.1 != Choice::Swap && c == Choice::Swap {
                    bad[k] += 1;
                }
            }
        }
        let label = if kind == Kind::Offense { "offense (can throw, the opponent can catch)" } else { "defense (the opponent can throw, we can catch)" };
        println!("=== {label}: {} positions ===", mine.len());
        println!(
            "  reference (MCTS{deep}, swaps on every turn): throw {:.0} %, keep farming {:.0} %, swap {:.0} %; same choice with another seed {noise:.0} %",
            share(Choice::Throw),
            share(Choice::Farm),
            share(Choice::Swap)
        );
        for (k, (name, sc)) in [(format!("strong bot (MCTS{iters}{})", if bot_wide { ", wide" } else { "" }), strong), ("simple bot".to_string(), simple)].into_iter().enumerate() {
            let extra = if kind == Kind::Offense {
                format!("thrown into a catch the reference would have waited out: {:.0} %", 100.0 * thrown_into[k] as f64 / n)
            } else {
                format!("missed catches {:.0} %, needless swaps {:.0} %", 100.0 * missed[k] as f64 / n, 100.0 * bad[k] as f64 / n)
            };
            println!(
                "  {name:22} same choice as the reference {:.0} %, win chance lost {:.2} points per decision; {extra}",
                100.0 * sc.same as f64 / n,
                100.0 * sc.lost / n
            );
        }
    }
    println!("{:.0} s in all", t0.elapsed().as_secs_f64());
}
