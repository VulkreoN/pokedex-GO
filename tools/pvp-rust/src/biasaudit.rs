//! `bias-audit`: does a Pokémon's measured strength depend on how well the bot plays?
//!
//! The same battles (same teams, same battle randomness) are played by a quick bot and a deep one, both sides alike.
//! The Pokémon under test sits in a random slot of side A, its teammates and the opposing trio come from the meta's
//! field. A Pokémon that scores clearly less when both sides think more owes part of its score to the quick bot's
//! mistakes (a bias of the ranking); one that scores more is undersold by the quick bot. The second bot can also judge
//! positions without the net (`--alpha-high 0`) or play with hidden information (`--hidden`): the meta's battles show
//! both teams to both sides, the real game does not.
use std::thread;

use crate::engine::SpeciesSpec;
use crate::hidden::hidden_match;
use crate::loader::SpeciesMeta;
use crate::mcts::{mcts_match, BLIND_SHIELDS, ROOT_MIX, WIDE_SWITCHES};
use crate::metasim::{Movesets, Sampler};
use crate::nn::ValueNet;
use crate::types::Rng;

/// One of the two bots compared: search iterations, net share of the leaf value (0 = heuristic rollouts only, a judge
/// whose mistakes differ from the net's), and whether it plays with hidden information.
#[derive(Clone, Copy)]
pub struct BotCfg {
    pub iters: u32,
    pub alpha: f64,
    pub hidden: bool,
    /// Shields decided without seeing the incoming move (the game's rule); false = the old bot that saw it.
    pub blind: bool,
    /// Real decisions drawn among near-best options (`ROOT_MIX`); false = always the most visited.
    pub mix: bool,
}

/// A battle played by `bot` on both sides.
#[allow(clippy::too_many_arguments)]
#[allow(clippy::too_many_arguments)]
fn play(specs: &[SpeciesSpec], metas: &[SpeciesMeta], field: &Sampler, ms: &Movesets, net: &ValueNet, ta: [usize; 3], tb: [usize; 3], bot: BotCfg, guesses: u32, rng: &mut Rng) -> (i8, i32) {
    BLIND_SHIELDS.with(|b| b.set(bot.blind));
    ROOT_MIX.with(|m| m.set(bot.mix));
    if bot.hidden {
        hidden_match(specs, metas, field, ms, Some(net), ta, tb, bot.iters, bot.alpha, guesses, rng)
    } else {
        mcts_match(specs, ta, tb, bot.iters, Some(net), bot.alpha, rng)
    }
}

pub struct AuditRow {
    pub idx: usize,
    pub games: usize,
    /// Mean battle rating of side A (0..1000) with the quick and the deep bot.
    pub rating: [f64; 2],
    /// Win rate of side A in % (draws half), quick and deep.
    pub win: [f64; 2],
    /// Standard error of the paired rating difference (deep − quick).
    pub se: f64,
}

#[allow(clippy::too_many_arguments)]
pub fn run(
    metas: &[SpeciesMeta],
    specs: &[SpeciesSpec],
    nets: [&ValueNet; 2],
    field: &Sampler,
    ms: &Movesets,
    targets: &[usize],
    games: usize,
    bots: [BotCfg; 2],
    guesses: u32,
    wide: bool,
    threads: usize,
    seed: u64,
) -> Vec<AuditRow> {
    let jobs = targets.len() * games;
    // Per job: target slot, win and rating for both bots.
    let results: Vec<Vec<(usize, [f64; 2], [f64; 2])>> = thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|tid| {
                s.spawn(move || {
                    WIDE_SWITCHES.with(|w| w.set(wide));
                    let mut out = Vec::new();
                    for j in (tid..jobs).step_by(threads) {
                        let (t, g) = (j / games, j % games);
                        let key = seed ^ ((t as u64) << 32 | g as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
                        let mut team_rng = Rng::new(key ^ 0x5151);
                        // Each Pokémon plays one of its movesets; the Pokémon under test always its recommended one.
                        let mut ta = ms.assign(field.trio_around(&mut team_rng, metas, targets[t], g % 3), &mut team_rng);
                        ta[g % 3] = targets[t];
                        let tb = ms.assign(field.sample_trio(&mut team_rng, metas), &mut team_rng);
                        let mut win = [0.0; 2];
                        let mut rating = [0.0; 2];
                        for (b, &bot) in bots.iter().enumerate() {
                            let mut rng = Rng::new(key ^ 0xa11ce);
                            let (w, r0) = play(specs, metas, field, ms, nets[b], ta, tb, bot, guesses, &mut rng);
                            win[b] = if w == 0 { 100.0 } else if w == 1 { 0.0 } else { 50.0 };
                            rating[b] = r0.clamp(0, 1000) as f64;
                        }
                        out.push((t, win, rating));
                    }
                    out
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut rows: Vec<AuditRow> = targets.iter().map(|&idx| AuditRow { idx, games: 0, rating: [0.0; 2], win: [0.0; 2], se: 0.0 }).collect();
    let mut d2 = vec![0.0_f64; targets.len()];
    for part in &results {
        for &(t, win, rating) in part {
            let r = &mut rows[t];
            r.games += 1;
            for b in 0..2 {
                r.win[b] += win[b];
                r.rating[b] += rating[b];
            }
            let d = rating[1] - rating[0];
            d2[t] += d * d;
        }
    }
    for (r, s2) in rows.iter_mut().zip(&d2) {
        let n = r.games.max(1) as f64;
        for b in 0..2 {
            r.win[b] /= n;
            r.rating[b] /= n;
        }
        let mean_d = r.rating[1] - r.rating[0];
        r.se = ((s2 / n - mean_d * mean_d).max(0.0) / n).sqrt();
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::loader::parse_league;
    use crate::mcts::{fast_forward, mcts_search, step_state, Act, MIX_SHARE};
    use crate::engine::SimState3;

    /// Does drawing among near-best options (the site's bot) cost strength against a bot that always plays its top
    /// option? Prints the mixing side's score per mixing share. Needs `pnpm rust:prep`. Run with `--ignored`.
    #[test]
    #[ignore]
    fn mixed_vs_top_option() {
        let path = std::env::temp_dir().join("mydexpogo-pvp-rust/league-1500.tsv");
        let Ok(txt) = std::fs::read_to_string(path) else { return };
        let metas = parse_league(&txt);
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        let net = ValueNet::from_file(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/shared/src/data/pvpNnWeights.ts"));
        let field = Sampler::new(&crate::metasim::zipf_weights(metas.iter().filter(|m| m.is_meta).count(), 0.85), 0.2);
        let threads = std::thread::available_parallelism().map_or(8, |n| n.get());
        for share in [0.5, 0.8, 0.95] {
            let score: f64 = thread::scope(|s| {
                let hs: Vec<_> = (0..threads)
                    .map(|tid| {
                        let (specs, net, field, metas) = (&specs, &net, &field, &metas);
                        s.spawn(move || {
                            WIDE_SWITCHES.with(|w| w.set(true));
                            MIX_SHARE.with(|m| m.set(share));
                            let mut rng = Rng::new(99 + tid as u64);
                            let mut sc = 0.0;
                            for g in 0..100 {
                                let (ta, tb) = (field.sample_trio(&mut rng, metas), field.sample_trio(&mut rng, metas));
                                let mixer = g % 2;
                                let mut st = SimState3::new(specs, ta, tb, [2, 2]);
                                fast_forward(&mut st, specs);
                                let mut plies = 0;
                                while !st.is_terminal() && plies < 100 {
                                    let mut acts = [Act::Fast; 2];
                                    for (side, act) in acts.iter_mut().enumerate() {
                                        ROOT_MIX.with(|m| m.set(side == mixer));
                                        let (a0, a1, _, _) = mcts_search(&st, specs, 256, Some(net), 1.0, 0.9, &mut rng);
                                        *act = if side == 0 { a0 } else { a1 };
                                    }
                                    step_state(&mut st, specs, acts[0], acts[1], &mut rng);
                                    fast_forward(&mut st, specs);
                                    plies += 1;
                                }
                                let (w, _, _, _) = st.eval_terminal();
                                sc += if w == mixer as i8 { 1.0 } else if w == -1 { 0.5 } else { 0.0 };
                            }
                            sc
                        })
                    })
                    .collect();
                hs.into_iter().map(|h| h.join().unwrap()).sum()
            });
            let n = (threads * 100) as f64;
            println!("mix share {share}: the mixing side scores {:.1} % over {n} battles (±{:.1})", 100.0 * score / n, 98.0 / n.sqrt());
        }
        ROOT_MIX.with(|m| m.set(false));
    }
}
