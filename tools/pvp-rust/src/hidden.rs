//! Battles with hidden information, as in GO Battle League. Each side knows only:
//! - the opposing Pokémon it has already seen (the lead at the start, then whoever is sent in); it guesses the others
//!   among the meta's field;
//! - the opposing charged moves it has already seen thrown; it guesses the rest among the species' movesets
//!   (`Movesets`, by share), keeping only movesets that contain every move seen.
//!
//! Each decision runs several searches, one per guess, and keeps the option most visited overall (determinization).
//! Used by the meta (`--hidden`) and the bias audit; the site's bot does the same for unseen Pokémon in `wasm.rs`.
use crate::engine::{SideState, SimState3, SpeciesSpec};
use crate::loader::SpeciesMeta;
use crate::mcts::{fast_forward, mcts_search, mcts_search_root, pick_option, play_fast_rollout, step_state, Act};
use crate::metasim::{Movesets, Sampler};
use crate::nn::ValueNet;
use crate::types::Rng;

/// What each side has seen of the other: which slots were sent in, and which charged moves (by `uid`) each threw.
#[derive(Clone, Copy, Default)]
struct Seen {
    /// `slots[s][k]`: side `s`'s slot `k` has been seen by the opponent.
    slots: [[bool; 3]; 2],
    /// `moves[s][k]`: charged moves side `s`'s slot `k` has thrown (up to 3, 0 = none).
    moves: [[[u32; 3]; 3]; 2],
}

impl Seen {
    fn mark_active(&mut self, st: &SimState3) {
        for s in 0..2 {
            self.slots[s][st.tr[s].active as usize] = true;
        }
    }

    fn reveal(&mut self, side: usize, slot: usize, uid: u32) {
        let m = &mut self.moves[side][slot];
        if m.contains(&uid) {
            return;
        }
        if let Some(free) = m.iter_mut().find(|x| **x == 0) {
            *free = uid;
        }
    }

    fn revealed(&self, side: usize, slot: usize) -> impl Iterator<Item = u32> + '_ {
        self.moves[side][slot].iter().copied().filter(|&u| u != 0)
    }
}

/// What `side` doesn't know about the opponent: unseen slots, and seen slots whose moveset isn't fully revealed.
fn unknowns(st: &SimState3, specs: &[SpeciesSpec], ms: &Movesets, seen: &Seen, side: usize) -> (Vec<usize>, Vec<usize>) {
    let opp = 1 - side;
    let mut unseen = Vec::new();
    let mut moves = Vec::new();
    for k in 0..3 {
        let m = &st.tr[opp].team[k];
        if m.hp <= 0 {
            continue;
        }
        if !seen.slots[opp][k] && k != st.tr[opp].active as usize {
            unseen.push(k);
        } else if ms.uncertain(m.spec_idx as usize) && seen.revealed(opp, k).count() < specs[m.spec_idx as usize].n_charged as usize {
            moves.push(k);
        }
    }
    (unseen, moves)
}

/// Whether moveset row `row` contains every charged move in `revealed`.
fn consistent(specs: &[SpeciesSpec], row: usize, revealed: &[u32]) -> bool {
    let sp = &specs[row];
    revealed.iter().all(|u| sp.charged[..sp.n_charged as usize].iter().any(|m| m.uid == *u))
}

/// `side`'s move when it only knows what it has seen: `guesses` searches, each filling the unseen slots with Pokémon
/// drawn from the field (and a moveset each), and each seen-but-not-fully-revealed opponent with a moveset consistent
/// with what it threw; visits summed.
#[allow(clippy::too_many_arguments)]
fn decide_hidden(
    st: &SimState3,
    specs: &[SpeciesSpec],
    metas: &[SpeciesMeta],
    field: &Sampler,
    ms: &Movesets,
    seen: &Seen,
    side: usize,
    unseen: &[usize],
    unrevealed: &[usize],
    iters: u32,
    alpha: f64,
    net: Option<&ValueNet>,
    guesses: u32,
    rng: &mut Rng,
) -> Act {
    let opp = 1 - side;
    let mut visits: Vec<(Act, u64)> = Vec::new();
    for _ in 0..guesses {
        let mut g = *st;
        for &k in unrevealed {
            let row = g.tr[opp].team[k].spec_idx as usize;
            let rev: Vec<u32> = seen.revealed(opp, k).collect();
            g.tr[opp].team[k].spec_idx = ms.draw(row, rng, |r| consistent(specs, r, &rev)) as u16;
        }
        for &k in unseen {
            // A guess is a Pokémon of another dex than the opponent's other members (Species Clause).
            let taken: Vec<usize> = (0..3).filter(|&j| j != k).map(|j| ms.base(g.tr[opp].team[j].spec_idx as usize)).collect();
            let mut x = field.draw_one(rng);
            while taken.iter().any(|&t| t == x || metas[t].dex == metas[x].dex) {
                x = field.draw_one(rng);
            }
            let row = ms.draw(x, rng, |_| true);
            let shields = g.tr[opp].shields;
            g.tr[opp].team[k] = SideState::new(row as u16, &specs[row], shields, true);
        }
        let (_, rs) = mcts_search_root(&g, specs, (iters / guesses).max(1), net, alpha, 0.90, rng);
        for &(act, n, _) in if side == 0 { &rs.a } else { &rs.b } {
            match visits.iter_mut().find(|(a, _)| a.code() == act.code()) {
                Some(e) => e.1 += n as u64,
                None => visits.push((act, n as u64)),
            }
        }
    }
    pick_option(&visits, rng)
}

/// A battle where each side only knows what it has seen of the other (`field` for guesses of Pokémon, `ms` for
/// movesets; `guesses` searches per decision, `iters` iterations in all). `ta` and `tb` are the rows played, with
/// their movesets. Same result shape as `mcts_match`.
#[allow(clippy::too_many_arguments)]
pub fn hidden_match(
    specs: &[SpeciesSpec],
    metas: &[SpeciesMeta],
    field: &Sampler,
    ms: &Movesets,
    net: Option<&ValueNet>,
    ta: [usize; 3],
    tb: [usize; 3],
    iters: u32,
    alpha: f64,
    guesses: u32,
    rng: &mut Rng,
) -> (i8, i32) {
    hidden_match_rec(specs, metas, field, ms, net, ta, tb, iters, alpha, guesses, rng, &mut |_| {})
}

/// `hidden_match` that also hands `on_decision` the true battle state before each decision (training data).
#[allow(clippy::too_many_arguments)]
pub fn hidden_match_rec(
    specs: &[SpeciesSpec],
    metas: &[SpeciesMeta],
    field: &Sampler,
    ms: &Movesets,
    net: Option<&ValueNet>,
    ta: [usize; 3],
    tb: [usize; 3],
    iters: u32,
    alpha: f64,
    guesses: u32,
    rng: &mut Rng,
    on_decision: &mut dyn FnMut(&SimState3),
) -> (i8, i32) {
    let mut st = SimState3::new(specs, ta, tb, [2, 2]);
    fast_forward(&mut st, specs);
    let mut seen = Seen::default();
    seen.mark_active(&st);
    let mut plies = 0u16;
    while !st.is_terminal() && plies < 100 {
        on_decision(&st);
        let un = [unknowns(&st, specs, ms, &seen, 0), unknowns(&st, specs, ms, &seen, 1)];
        let blind = |s: usize| !un[s].0.is_empty() || !un[s].1.is_empty();
        let (a0, a1) = if !blind(0) && !blind(1) {
            let (a0, a1, _, _) = mcts_search(&st, specs, iters, net, alpha, 0.90, rng);
            (a0, a1)
        } else {
            let mut acts = [Act::Fast; 2];
            for side in 0..2 {
                acts[side] = if !blind(side) {
                    let (a0, a1, _, _) = mcts_search(&st, specs, iters, net, alpha, 0.90, rng);
                    if side == 0 { a0 } else { a1 }
                } else {
                    decide_hidden(&st, specs, metas, field, ms, &seen, side, &un[side].0, &un[side].1, iters, alpha, net, guesses, rng)
                };
            }
            (acts[0], acts[1])
        };
        // A charged move thrown is seen by the opponent from now on.
        for (s, a) in [(0usize, a0), (1usize, a1)] {
            if let Act::Charged(i) = a {
                let k = st.tr[s].active as usize;
                let m = st.tr[s].team[k];
                if let Some(mv) = m.cur_charged(&specs[m.spec_idx as usize]).get(i as usize) {
                    seen.reveal(s, k, mv.uid);
                }
            }
        }
        step_state(&mut st, specs, a0, a1, rng);
        fast_forward(&mut st, specs);
        seen.mark_active(&st);
        plies += 1;
    }
    let (w, r0, _, _) = if st.is_terminal() { st.eval_terminal() } else { play_fast_rollout(st, specs, rng, 0.0) };
    (w, r0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::loader::parse_league;

    /// Guessed movesets always contain the moves already seen, and a species with alternatives gets them all at
    /// their shares. Needs `pnpm rust:prep`; skipped without it.
    #[test]
    fn guessed_movesets_respect_what_was_seen() {
        let path = std::env::temp_dir().join("mydexpogo-pvp-rust/league-1500.tsv");
        let Ok(txt) = std::fs::read_to_string(path) else { return };
        let metas = parse_league(&txt);
        let specs: Vec<SpeciesSpec> = metas.iter().map(|m| m.spec).collect();
        let ms = Movesets::new(&metas);
        let Some(azu) = metas.iter().position(|m| m.id == "azumarill" && m.base == m.idx) else { return };
        assert!(ms.uncertain(azu), "azumarill should have moveset variants");
        let mut rng = Rng::new(3);
        // Nothing seen: the recommended moveset about 60 % of the time.
        let n = 20_000;
        let base_share = (0..n).filter(|_| ms.draw(azu, &mut rng, |_| true) == azu).count() as f64 / n as f64;
        assert!((base_share - 0.6).abs() < 0.02, "recommended share {base_share}");
        // After one charged move is seen, every guess contains it.
        let seen_move = specs[azu].charged[1].uid;
        for _ in 0..2_000 {
            let g = ms.draw(azu, &mut rng, |r| consistent(&specs, r, &[seen_move]));
            assert!(specs[g].charged[..specs[g].n_charged as usize].iter().any(|m| m.uid == seen_move));
            assert_eq!(ms.base(g), azu);
        }
    }
}
