//! Battles with hidden information, as in GO Battle League. Each side knows only:
//! - the opposing Pokémon it has already seen (the lead at the start, then whoever is sent in); it guesses the others
//!   among the meta's field;
//! - the opposing charged moves it has already seen thrown; it guesses the rest among the species' movesets
//!   (`Movesets`, by share), keeping only movesets that contain every move seen.
//!
//! A decision is one SO-ISMCTS search (`ismcts.rs`: one tree over what the side has seen, a guessed world per
//! simulation), or, at a shield prompt, a few searches, one per guessed world, whose visits are summed. Used by the
//! meta (`--hidden`), the bias audit and `value-gen --hidden`; the site's bot does the same in `wasm.rs`.
use crate::engine::{SideState, SimState3, SpeciesSpec};
use crate::loader::SpeciesMeta;
use crate::mcts::{fast_forward, mcts_search, mcts_search_root, pick_option, play_fast_rollout, step_state, Act};
use crate::metasim::{Movesets, Sampler};
use crate::nn::ValueNet;
use crate::types::Rng;

thread_local! {
    /// Sides (bit 0: A, bit 1: B) that decide with SO-ISMCTS (`ismcts::search`, one tree over what they have seen)
    /// instead of one search per guessed world (`decide_hidden`). Shield prompts always use `decide_hidden`.
    /// Both by default: ISMCTS beat one search per guessed world by 3 to 7 points at the same budget (`ismcts-bench`).
    pub static ISMCTS_SIDES: std::cell::Cell<u8> = const { std::cell::Cell::new(3) };
    /// Sides (bit 0: A, bit 1: B) that update a `Belief` at the opponent's telling choices and draw their ISMCTS
    /// worlds from it. Off: in Great League self-play it scored 50.8 ± 1.1 % against ISMCTS without (51.1 ± 1.2 % with
    /// 16 searches of 256 simulations and a 0.05 floor), i.e. nothing measurable, for up to 20 % more time.
    pub static BELIEF_SIDES: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
    /// Sides (bit 0: A, bit 1: B) whose searches use the policy net (`mcts::USE_POLICY`); `None` leaves
    /// `USE_POLICY` as the caller set it, for both.
    pub static POLICY_SIDES: std::cell::Cell<Option<u8>> = const { std::cell::Cell::new(None) };
    /// Sides (bit 0: A, bit 1: B) whose searches use the second policy net (`mcts::POLICY_ALT`).
    pub static ALT_POLICY_SIDES: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
    /// Sides (bit 0: A, bit 1: B) that use strategic opponent bucketing in SO-ISMCTS (`ismcts::OPP_BUCKETS`).
    pub static OPP_BUCKET_SIDES: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
    /// Sides (bit 0: A, bit 1: B) that use SO-ISMCTS Nash shield search (`ismcts::search_shield`) instead of PIMC-2.
    pub static ISMCTS_SHIELD_SIDES: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
    /// Per-side `ismcts::PRIOR_SAMPLES` override (0 = keep default 8; e.g. `[8, 1]` compares averaged vs old frozen 1-world prior).
    pub static PRIOR_SAMPLE_SIDES: std::cell::Cell<[u16; 2]> = const { std::cell::Cell::new([0, 0]) };
    /// Sides (bit 0: A, bit 1: B) given full information (`mcts_search`), to test hidden-info play against an omniscient opponent.
    pub static PERFECT_SIDES: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
    /// Seconds spent and decisions taken without full information on this thread, [per guessed world, ISMCTS].
    pub static DECISION_TIME: std::cell::Cell<[(f64, u64); 2]> = const { std::cell::Cell::new([(0.0, 0); 2]) };
}

/// What each side has seen of the other: which slots were sent in, and which charged moves (by `uid`) each threw.
#[derive(Clone, Copy, Default)]
pub struct Seen {
    /// `slots[s][k]`: side `s`'s slot `k` has been seen by the opponent.
    pub slots: [[bool; 3]; 2],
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

/// One world `side` could be in: the unseen opposing slots filled with Pokémon drawn from the field (a moveset each,
/// Species Clause kept), and each seen-but-not-fully-revealed opponent given a moveset consistent with what it threw.
#[allow(clippy::too_many_arguments)]
pub fn sample_world(
    st: &SimState3,
    specs: &[SpeciesSpec],
    metas: &[SpeciesMeta],
    field: &Sampler,
    ms: &Movesets,
    seen: &Seen,
    side: usize,
    unseen: &[usize],
    unrevealed: &[usize],
    rng: &mut Rng,
) -> SimState3 {
    let opp = 1 - side;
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
    g
}

/// Weighted guesses ("particles") of the opponent's three slots (each a moveset row), updated at the opponent's
/// telling choices: a Bayesian picture of what `side` can't see, with its own bot as the model of the opponent.
pub struct Belief {
    parts: Vec<([u16; 3], f64)>,
}

/// Particles kept, distinct particles searched at an update, and simulations per search.
const BELIEF_PARTICLES: usize = 32;
const BELIEF_UPDATE_SEARCHES: usize = 12;
const BELIEF_UPDATE_ITERS: u32 = 96;
/// The opponent isn't our bot: even a choice our bot would never make keeps this much likelihood.
const BELIEF_FLOOR: f64 = 0.2;

impl Belief {
    #[allow(clippy::too_many_arguments)]
    pub fn new(st: &SimState3, specs: &[SpeciesSpec], metas: &[SpeciesMeta], field: &Sampler, ms: &Movesets, seen: &Seen, side: usize, rng: &mut Rng) -> Self {
        let (unseen, unrevealed) = unknowns(st, specs, ms, seen, side);
        let opp = 1 - side;
        let parts = (0..BELIEF_PARTICLES)
            .map(|_| {
                let w = sample_world(st, specs, metas, field, ms, seen, side, &unseen, &unrevealed, rng);
                ([0, 1, 2].map(|k| w.tr[opp].team[k].spec_idx), 1.0)
            })
            .collect();
        Belief { parts }
    }

    /// Brings every particle in line with what `side` has since seen: a slot sent in is that species (a moveset of it
    /// consistent with the moves seen), a move seen is in its moveset, an unseen slot keeps the Species Clause.
    #[allow(clippy::too_many_arguments)]
    fn sync(&mut self, st: &SimState3, specs: &[SpeciesSpec], metas: &[SpeciesMeta], field: &Sampler, ms: &Movesets, seen: &Seen, side: usize, rng: &mut Rng) {
        let opp = 1 - side;
        for (rows, _) in self.parts.iter_mut() {
            for k in 0..3 {
                let truth = st.tr[opp].team[k].spec_idx as usize;
                let known = seen.slots[opp][k] || k == st.tr[opp].active as usize;
                let rev: Vec<u32> = seen.revealed(opp, k).collect();
                if known {
                    let r = rows[k] as usize;
                    if ms.base(r) != ms.base(truth) || !consistent(specs, r, &rev) {
                        rows[k] = ms.draw(truth, rng, |x| consistent(specs, x, &rev)) as u16;
                    }
                }
            }
            for k in 0..3 {
                let known = seen.slots[opp][k] || k == st.tr[opp].active as usize;
                if known {
                    continue;
                }
                let clash = (0..3).any(|j| j != k && metas[ms.base(rows[j] as usize)].dex == metas[ms.base(rows[k] as usize)].dex);
                if clash {
                    let taken: Vec<usize> = (0..3).filter(|&j| j != k).map(|j| ms.base(rows[j] as usize)).collect();
                    let mut x = field.draw_one(rng);
                    while taken.iter().any(|&t| t == x || metas[t].dex == metas[x].dex) {
                        x = field.draw_one(rng);
                    }
                    rows[k] = ms.draw(x, rng, |_| true) as u16;
                }
            }
        }
    }

    /// The battle as `side` sees it with the hidden parts taken from a particle drawn by weight.
    fn world(&self, st: &SimState3, specs: &[SpeciesSpec], side: usize, unseen: &[usize], unrevealed: &[usize], rng: &mut Rng) -> SimState3 {
        let total: f64 = self.parts.iter().map(|p| p.1).sum();
        let mut r = rng.f64() * total;
        let mut rows = self.parts[0].0;
        for (p, w) in &self.parts {
            r -= w;
            rows = *p;
            if r <= 0.0 {
                break;
            }
        }
        apply_rows(st, specs, side, &rows, unseen, unrevealed)
    }

    /// Bayes: each distinct particle is weighted by how likely its world makes the opponent's choice `obs` (its code),
    /// by a short search of our own bot in that world; particles are redrawn when too few carry the weight.
    #[allow(clippy::too_many_arguments)]
    fn update(&mut self, st: &SimState3, specs: &[SpeciesSpec], ms: &Movesets, seen: &Seen, side: usize, obs: Act, net: Option<&ValueNet>, rng: &mut Rng) {
        let opp = 1 - side;
        let (unseen, unrevealed) = unknowns(st, specs, ms, seen, side);
        let mut order: Vec<usize> = (0..self.parts.len()).collect();
        order.sort_by(|&a, &b| self.parts[b].1.total_cmp(&self.parts[a].1));
        let mut done: Vec<([u16; 3], f64)> = Vec::new();
        for &i in &order {
            let rows = self.parts[i].0;
            let like = match done.iter().find(|(r, _)| *r == rows) {
                Some(&(_, l)) => l,
                None if done.len() < BELIEF_UPDATE_SEARCHES => {
                    let w = apply_rows(st, specs, side, &rows, &unseen, &unrevealed);
                    let (_, rs) = mcts_search_root(&w, specs, BELIEF_UPDATE_ITERS, net, 1.0, 0.90, rng);
                    let theirs = if opp == 0 { &rs.a } else { &rs.b };
                    let total: f64 = theirs.iter().map(|s| s.1 as f64).sum();
                    let n: f64 = theirs.iter().filter(|s| s.0.code() == obs.code()).map(|s| s.1 as f64).sum();
                    let p = if total > 0.0 { n / total } else { 1.0 };
                    let l = BELIEF_FLOOR + (1.0 - BELIEF_FLOOR) * p;
                    done.push((rows, l));
                    l
                }
                // Beyond the searched ones: left as they are.
                None => 1.0,
            };
            self.parts[i].1 *= like;
        }
        let total: f64 = self.parts.iter().map(|p| p.1).sum();
        if total <= 0.0 {
            for p in self.parts.iter_mut() {
                p.1 = 1.0;
            }
            return;
        }
        for p in self.parts.iter_mut() {
            p.1 /= total;
        }
        // Effective number of particles; below a third, redraw them by weight.
        let ess = 1.0 / self.parts.iter().map(|p| p.1 * p.1).sum::<f64>();
        if ess < self.parts.len() as f64 / 3.0 {
            let old = self.parts.clone();
            for k in 0..self.parts.len() {
                let mut r = rng.f64();
                let mut pick = old[0].0;
                for (rows, w) in &old {
                    r -= w;
                    pick = *rows;
                    if r <= 0.0 {
                        break;
                    }
                }
                self.parts[k] = (pick, 1.0);
            }
        }
    }
}

/// `st` with the opponent's hidden slots of `side`'s view replaced by `rows` (unseen slots get fresh Pokémon, seen
/// ones only their moveset).
fn apply_rows(st: &SimState3, specs: &[SpeciesSpec], side: usize, rows: &[u16; 3], unseen: &[usize], unrevealed: &[usize]) -> SimState3 {
    let opp = 1 - side;
    let mut g = *st;
    for &k in unrevealed {
        g.tr[opp].team[k].spec_idx = rows[k];
    }
    for &k in unseen {
        let row = rows[k] as usize;
        let shields = g.tr[opp].shields;
        g.tr[opp].team[k] = SideState::new(row as u16, &specs[row], shields, true);
    }
    g
}

/// Whether `side`'s view makes the opponent's choice `obs` worth learning from: it held its energy although it could
/// afford a charged move in some guessed world, or it answered a shield prompt.
fn telling(st: &SimState3, specs: &[SpeciesSpec], belief: &Belief, side: usize, obs: Act) -> bool {
    let opp = 1 - side;
    if let Some(ps) = st.pending {
        return ps.defender as usize == opp && st.tr[opp].shields > 0;
    }
    if obs != Act::Fast {
        return false;
    }
    let t = &st.tr[opp];
    let m = &t.team[t.active as usize];
    if m.hp <= 0 || m.busy > 0 {
        return false;
    }
    let k = t.active as usize;
    belief.parts.iter().any(|(rows, _)| {
        let sp = &specs[rows[k] as usize];
        sp.charged[..sp.n_charged as usize].iter().any(|c| c.energy <= m.energy)
    })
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
    let mut visits: Vec<(Act, u64)> = Vec::new();
    for _ in 0..guesses {
        let g = sample_world(st, specs, metas, field, ms, seen, side, unseen, unrevealed, rng);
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
    hidden_match_rec(specs, metas, field, ms, [net, net], ta, tb, iters, alpha, guesses, rng, &mut |_| {})
}

/// `hidden_match` with each side's own value net (`nets[side]`), handing `on_decision` the true battle state before
/// each decision (training data).
#[allow(clippy::too_many_arguments)]
pub fn hidden_match_rec(
    specs: &[SpeciesSpec],
    metas: &[SpeciesMeta],
    field: &Sampler,
    ms: &Movesets,
    nets: [Option<&ValueNet>; 2],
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
    let belief_on = BELIEF_SIDES.with(|m| m.get());
    let mut beliefs: [Option<Belief>; 2] = [None, None];
    let policy_sides = POLICY_SIDES.with(|p| p.get());
    let same_net = match nets {
        [Some(x), Some(y)] => std::ptr::eq(x, y),
        [None, None] => true,
        _ => false,
    } && !matches!(policy_sides, Some(1) | Some(2))
        && !matches!(ALT_POLICY_SIDES.with(|m| m.get()), 1 | 2)
        && PERFECT_SIDES.with(|m| m.get()) == 0;
    let perfect_sides = PERFECT_SIDES.with(|m| m.get());
    let opp_bucket_sides = OPP_BUCKET_SIDES.with(|m| m.get());
    let ismcts_shield_sides = ISMCTS_SHIELD_SIDES.with(|m| m.get());
    let prior_samples = PRIOR_SAMPLE_SIDES.with(|m| m.get());
    let caller_policy = crate::mcts::USE_POLICY.with(|u| u.get());
    let caller_opp_buckets = crate::ismcts::OPP_BUCKETS.with(|b| b.get());
    let caller_prior_samples = crate::ismcts::PRIOR_SAMPLES.with(|p| p.get());
    while !st.is_terminal() && plies < 100 {
        on_decision(&st);
        let un = [unknowns(&st, specs, ms, &seen, 0), unknowns(&st, specs, ms, &seen, 1)];
        let blind = |s: usize| ((perfect_sides >> s) & 1 == 0) && (!un[s].0.is_empty() || !un[s].1.is_empty());
        for s in 0..2 {
            if (belief_on >> s) & 1 == 1 && blind(s) {
                match beliefs[s].as_mut() {
                    Some(b) => b.sync(&st, specs, metas, field, ms, &seen, s, rng),
                    None => beliefs[s] = Some(Belief::new(&st, specs, metas, field, ms, &seen, s, rng)),
                }
            }
        }
        let (a0, a1) = if !blind(0) && !blind(1) && same_net {
            let (a0, a1, _, _) = mcts_search(&st, specs, iters, nets[0], alpha, 0.90, rng);
            (a0, a1)
        } else {
            let mut acts = [Act::Fast; 2];
            for side in 0..2 {
                let net = nets[side];
                if let Some(m) = policy_sides {
                    crate::mcts::USE_POLICY.with(|u| u.set((m >> side) & 1 == 1));
                }
                let alt = ALT_POLICY_SIDES.with(|m| m.get());
                crate::mcts::USE_ALT_POLICY.with(|u| u.set((alt >> side) & 1 == 1));
                crate::ismcts::OPP_BUCKETS.with(|b| b.set((opp_bucket_sides >> side) & 1 == 1));
                crate::ismcts::PRIOR_SAMPLES.with(|p| p.set(if prior_samples[side] > 0 { prior_samples[side] } else { caller_prior_samples }));
                acts[side] = if !blind(side) {
                    let (a0, a1, _, _) = mcts_search(&st, specs, iters, net, alpha, 0.90, rng);
                    if side == 0 { a0 } else { a1 }
                } else {
                    let t0 = std::time::Instant::now();
                    let use_ismcts_turn = ISMCTS_SIDES.with(|m| (m.get() >> side) & 1 == 1) && st.pending.is_none() && net.is_some();
                    let use_ismcts_shield =
                        ((ismcts_shield_sides >> side) & 1 == 1) && st.pending.is_some() && net.is_some();
                    let ismcts = use_ismcts_turn || use_ismcts_shield;
                    let act = if use_ismcts_turn {
                        let (us, ur) = (&un[side].0, &un[side].1);
                        let belief = beliefs[side].as_ref();
                        let mut world = |r: &mut Rng| match belief {
                            Some(b) => b.world(&st, specs, side, us, ur, r),
                            None => sample_world(&st, specs, metas, field, ms, &seen, side, us, ur, r),
                        };
                        crate::ismcts::search(specs, side, iters, net.unwrap(), 0.90, &mut world, rng)
                    } else if use_ismcts_shield {
                        let (us, ur) = (&un[side].0, &un[side].1);
                        let belief = beliefs[side].as_ref();
                        let mut world = |r: &mut Rng| match belief {
                            Some(b) => b.world(&st, specs, side, us, ur, r),
                            None => sample_world(&st, specs, metas, field, ms, &seen, side, us, ur, r),
                        };
                        crate::ismcts::search_shield(specs, side, iters, net.unwrap(), 0.90, &mut world, rng)
                    } else {
                        // A shield prompt: per-world searches, whose root solves the shield guessing game (with ISMCTS
                        // on, at most 2 worlds: the best setting at the same budget).
                        let on = ISMCTS_SIDES.with(|m| (m.get() >> side) & 1 == 1);
                        let g = if on { guesses.min(2) } else { guesses };
                        decide_hidden(&st, specs, metas, field, ms, &seen, side, &un[side].0, &un[side].1, iters, alpha, net, g, rng)
                    };
                    DECISION_TIME.with(|d| {
                        let mut v = d.get();
                        v[ismcts as usize].0 += t0.elapsed().as_secs_f64();
                        v[ismcts as usize].1 += 1;
                        d.set(v);
                    });
                    act
                };
            }
            crate::mcts::USE_POLICY.with(|u| u.set(caller_policy));
            crate::mcts::USE_ALT_POLICY.with(|u| u.set(false));
            crate::ismcts::OPP_BUCKETS.with(|b| b.set(caller_opp_buckets));
            crate::ismcts::PRIOR_SAMPLES.with(|p| p.set(caller_prior_samples));
            (acts[0], acts[1])
        };
        // Each believing side learns from the opponent's telling choices (before its charged move is revealed).
        for s in 0..2 {
            let obs = if s == 0 { a1 } else { a0 };
            if let Some(b) = beliefs[s].as_mut() {
                if blind(s) && telling(&st, specs, b, s, obs) {
                    let t0 = std::time::Instant::now();
                    b.update(&st, specs, ms, &seen, s, obs, nets[s], rng);
                    // Counted with the ISMCTS decisions' time (the believing side pays it).
                    DECISION_TIME.with(|d| {
                        let mut v = d.get();
                        v[1].0 += t0.elapsed().as_secs_f64();
                        d.set(v);
                    });
                }
            }
        }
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
