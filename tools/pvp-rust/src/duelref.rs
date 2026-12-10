//! 1v1 duels judged by the strong bot (`duel-ref`): checks the simple AI's hand-written rules against deep play,
//! without using PvPoke as the reference.
//!
//! A duel is a 3v3 battle whose two back slots have already fainted, so the strong bot (DUCT MCTS judged by the value
//! net only) plays it with the same engine and the same blind shields as in 3v3. For every duel it measures:
//! - `ref`: the strong bot on both sides, the reference result;
//! - `simple`: the simple AI on both sides, with and without the form rules (what the site's 1v1 and grids show);
//! - `mine`: the form changer plays with the simple AI against the strong bot, with and without its own rules (does a
//!   rule make it play better?);
//! - `theirs`: the opponent plays with the simple AI against the strong bot, with and without the rules it applies
//!   against form changers (holding energy against Minior's shell, stacking it against Cramorant).
//!
//! The form rules are switched with `engine::FORM_RULES`, only around the simple AI's decisions; the strong bot never
//! uses them (its leaves are judged by the net alone).
use crate::engine::{simulate_1v1, SimState3, SpeciesSpec, FORM_RULES};
use crate::mcts::{decide_shield_mixed, fast_forward, legal_turn_actions, mcts_search, rollout_action_with_nn, step_state, Act};
use crate::nn::ValueNet;
use crate::types::Rng;

#[derive(Clone, Copy, PartialEq)]
pub enum Player {
    Bot,
    Simple { rules: bool },
}

/// One duel, `a` against `b` with `sa` and `sb` shields.
fn duel_state(specs: &[SpeciesSpec], a: usize, b: usize, sa: u8, sb: u8) -> SimState3 {
    let mut st = SimState3::new(specs, [a; 3], [b; 3], [sa, sb]);
    for tr in &mut st.tr {
        for k in 1..3 {
            tr.team[k].hp = 0;
            tr.team[k].hp_max = 1;
        }
    }
    st
}

/// The simple AI's choice for `side` (the same as `play_policy_match` without a net or noise).
fn simple_act(st: &SimState3, specs: &[SpeciesSpec], side: usize, rng: &mut Rng) -> Act {
    if let Some(ps) = st.pending {
        if ps.defender as usize != side {
            return Act::Fast;
        }
        let def_tr = &st.tr[side];
        let atk_tr = &st.tr[ps.attacker as usize];
        let mut d = def_tr.team[def_tr.active as usize];
        d.shields = def_tr.shields;
        let a = &atk_tr.team[atk_tr.active as usize];
        let sh = decide_shield_mixed(&d, &specs[d.spec_idx as usize], a, &specs[a.spec_idx as usize], &ps.mv, ps.energy_before, rng, false);
        return Act::Shield(sh);
    }
    let (l, n) = legal_turn_actions(st, specs, side);
    rollout_action_with_nn(st, specs, side, &l[..n], None, rng, 0.0)
}

fn set_rules(on: bool) {
    FORM_RULES.with(|f| f.set(on));
}

/// Plays one duel; returns side A's 1v1 rating (0..1000, PvPoke's formula).
#[allow(clippy::too_many_arguments)]
pub fn play(specs: &[SpeciesSpec], a: usize, b: usize, sa: u8, sb: u8, players: [Player; 2], iters: u32, net: &ValueNet, rng: &mut Rng) -> f64 {
    let mut st = duel_state(specs, a, b, sa, sb);
    set_rules(true);
    fast_forward(&mut st, specs);
    let mut plies = 0u16;
    while !st.is_terminal() && plies < 400 {
        let mut acts = [Act::Fast; 2];
        if players.contains(&Player::Bot) {
            set_rules(true);
            let (a0, a1, _, _) = mcts_search(&st, specs, iters, Some(net), 1.0, 0.90, rng);
            acts = [a0, a1];
        }
        for side in 0..2 {
            if let Player::Simple { rules } = players[side] {
                set_rules(rules);
                acts[side] = simple_act(&st, specs, side, rng);
            }
        }
        set_rules(true);
        step_state(&mut st, specs, acts[0], acts[1], rng);
        fast_forward(&mut st, specs);
        plies += 1;
    }
    set_rules(true);
    let (x, y) = (&st.tr[0].team[0], &st.tr[1].team[0]);
    let s0 = x.hp.max(0) as f64 / x.hp_max.max(1) as f64;
    let s1 = y.hp.max(0) as f64 / y.hp_max.max(1) as f64;
    (500.0 * (1.0 - s1) + 500.0 * s0 + 0.5).floor()
}

/// All measures of one duel (form changer `f` as side A against `o`), averaged over `games`.
#[derive(Clone, Copy, Default)]
pub struct DuelRow {
    pub f: usize,
    pub o: usize,
    pub shields: u8,
    /// The site's 1v1 (`simulate_1v1`, rules on and off).
    pub site: [f64; 2],
    pub reference: f64,
    /// [rules on, rules off] for each measure.
    pub simple: [f64; 2],
    pub mine: [f64; 2],
    pub theirs: [f64; 2],
}

#[allow(clippy::too_many_arguments)]
pub fn measure(specs: &[SpeciesSpec], f: usize, o: usize, s: u8, games: u32, iters: u32, net: &ValueNet, seed: u64) -> DuelRow {
    let mut row = DuelRow { f, o, shields: s, ..Default::default() };
    for (k, on) in [true, false].into_iter().enumerate() {
        set_rules(on);
        row.site[k] = simulate_1v1(specs, f, o, s, s, true).rating_a as f64;
    }
    set_rules(true);
    let g = games.max(1) as f64;
    for game in 0..games.max(1) {
        // The same random numbers for the "on" and "off" variants of a measure (paired comparison).
        let rng_for = |m: u64| Rng::new(seed ^ (f as u64) << 40 ^ (o as u64) << 20 ^ (s as u64) << 12 ^ (game as u64) << 4 ^ m);
        row.reference += play(specs, f, o, s, s, [Player::Bot, Player::Bot], iters, net, &mut rng_for(1)) / g;
        for (k, on) in [true, false].into_iter().enumerate() {
            let simple = Player::Simple { rules: on };
            row.simple[k] += play(specs, f, o, s, s, [simple, simple], iters, net, &mut rng_for(2)) / g;
            row.mine[k] += play(specs, f, o, s, s, [simple, Player::Bot], iters, net, &mut rng_for(3)) / g;
            row.theirs[k] += play(specs, f, o, s, s, [Player::Bot, simple], iters, net, &mut rng_for(4)) / g;
        }
    }
    row
}
