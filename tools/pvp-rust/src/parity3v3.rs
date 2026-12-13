//! 3v3 parity with `simulateTeam()` in `packages/shared/src/battleTeam.ts`.
//!
//! `scripts/pvp-rust-prep.ts` plays team battles in TypeScript where both sides follow the same fixed strategy, one
//! that depends on nothing but the board (`parity3v3-<league>.tsv`): throw the first charged move as soon as it is
//! affordable, send the first living bench Pokémon after a faint; variant 0 never shields, 1 always shields, 2 also
//! swaps to its first living bench Pokémon on turn 10, 3 also throws the last charged move it can afford and swaps
//! again on turn 120, 4 tries to swap every 7 turns from turn 10, 5 swaps immediately on any 0-turn post-charged window. This replays them in the Rust 3v3 engine (the one the strong
//! bot searches in) and compares how they end: winner, turns, every Pokémon's HP and energy, shields left.
use std::fs;
use std::path::Path;

use crate::engine::{SimState3, SpeciesSpec};
use crate::mcts::{fast_forward, step_state, Act, SEEDED_CMP_COIN, WIDE_SWITCHES};
use crate::types::Rng;

fn first_bench(st: &SimState3, side: usize) -> Option<u8> {
    let t = &st.tr[side];
    (0..3u8).find(|&i| i != t.active && t.team[i as usize].hp > 0)
}

fn policy(st: &SimState3, specs: &[SpeciesSpec], side: usize, variant: u8) -> Act {
    let t = &st.tr[side];
    let me = &t.team[t.active as usize];
    let swap_turn = match variant {
        2 => st.turn == 10,
        3 => st.turn == 10 || st.turn == 120,
        4 => st.turn >= 10 && st.turn % 7 == 0,
        5 => st.after_charged,
        _ => false,
    };
    if swap_turn && t.switch_cd == 0 && me.busy == 0 {
        if let Some(to) = first_bench(st, side) {
            return Act::Switch(to);
        }
    }
    if me.busy != 0 {
        return Act::Fast;
    }
    let sp = &specs[me.spec_idx as usize];
    let ch = me.cur_charged(sp);
    if variant == 3 {
        return match (0..ch.len()).rev().find(|&i| me.energy >= ch[i].energy) {
            Some(i) => Act::Charged(i as u8),
            None => Act::Fast,
        };
    }
    match ch.first() {
        Some(c0) if me.energy >= c0.energy => Act::Charged(0),
        _ => Act::Fast,
    }
}

/// One battle played with the fixed strategy; returns (winner, turns, HP ×6, energy ×6, shields left ×2).
pub fn play(specs: &[SpeciesSpec], ta: [usize; 3], tb: [usize; 3], variant: u8) -> (i8, u16, Vec<i32>, Vec<i32>, [u8; 2]) {
    // Swaps are possible on any turn in TypeScript: the search's swap windows must not hide a decision point here.
    WIDE_SWITCHES.with(|w| w.set(true));
    // CMP ties by the engines' shared fixed coin, and guaranteed-only buffs, so both play the very same battle.
    let seeded = SEEDED_CMP_COIN.with(|c| c.replace(true));
    let prev_buff = crate::engine::buff_mode();
    crate::engine::set_buff_mode(0);
    let mut st = SimState3::new(specs, ta, tb, [2, 2]);
    let mut rng = Rng::new(1);
    fast_forward(&mut st, specs);
    let mut plies = 0;
    while !st.is_terminal() && plies < 4000 {
        let (a0, a1) = if let Some(ps) = st.pending {
            // Never into an intact Disguise (it takes the hit), as `scriptedDecider` in battleRust.ts.
            let d = &st.tr[ps.defender as usize].team[st.tr[ps.defender as usize].active as usize];
            let sh = Act::Shield(variant >= 1 && !d.has_disguise(&specs[d.spec_idx as usize]));
            if ps.defender == 0 {
                (sh, Act::Fast)
            } else {
                (Act::Fast, sh)
            }
        } else if st.tr.iter().any(|t| t.team[t.active as usize].hp <= 0) {
            let pick = |side: usize| {
                if st.tr[side].team[st.tr[side].active as usize].hp <= 0 {
                    first_bench(&st, side).map(Act::Switch).unwrap_or(Act::Fast)
                } else {
                    Act::Fast
                }
            };
            (pick(0), pick(1))
        } else {
            (policy(&st, specs, 0, variant), policy(&st, specs, 1, variant))
        };
        let trace = std::env::var("PARITY_TRACE").is_ok();
        step_state(&mut st, specs, a0, a1, &mut rng);
        fast_forward(&mut st, specs);
        if trace {
            let d = |i: usize| {
                let t = &st.tr[i];
                let m = &t.team[t.active as usize];
                format!("act {} hp {} en {} busy {} cd {} sh {}", t.active, m.hp, m.energy, m.busy, t.switch_cd, t.shields)
            };
            if st.pending.is_none() {
                eprintln!("rust turn {:>3} | A {} | B {}", st.turn, d(0), d(1));
            }
        }
        plies += 1;
    }
    WIDE_SWITCHES.with(|w| w.set(false));
    SEEDED_CMP_COIN.with(|c| c.set(seeded));
    crate::engine::set_buff_mode(prev_buff);
    let (winner, _, _, _) = st.eval_terminal();
    let hp = st.tr.iter().flat_map(|t| t.team.iter().map(|m| m.hp)).collect();
    let en = st.tr.iter().flat_map(|t| t.team.iter().map(|m| m.energy)).collect();
    (winner, st.turn, hp, en, [st.tr[0].shields, st.tr[1].shields])
}

/// Checks one league's fixtures; returns (cases, mismatches) and prints the first few differences.
/// Plays one fixture line with a turn-by-turn trace on stderr (set `PARITY_TRACE`).
pub fn trace_one(specs: &[SpeciesSpec], ta: [usize; 3], tb: [usize; 3], variant: u8) {
    let r = play(specs, ta, tb, variant);
    eprintln!("rust end: winner {} turns {} hp {:?} en {:?} shields {:?}", r.0, r.1, r.2, r.3, r.4);
}

pub fn verify(specs: &[SpeciesSpec], path: &Path, label: &str) -> (usize, usize) {
    let Ok(txt) = fs::read_to_string(path) else {
        println!("[verify3v3 {label}] no fixtures at {} (run pnpm rust:prep)", path.display());
        return (0, 0);
    };
    let nums = |s: &str| s.split(',').map(|x| x.parse::<i64>().unwrap()).collect::<Vec<_>>();
    let (mut n, mut bad) = (0usize, 0usize);
    for line in txt.lines().filter(|l| !l.trim().is_empty()) {
        let p: Vec<&str> = line.split('\t').collect();
        let ta: Vec<usize> = nums(p[0]).into_iter().map(|x| x as usize).collect();
        let tb: Vec<usize> = nums(p[1]).into_iter().map(|x| x as usize).collect();
        let variant: u8 = p[2].parse().unwrap();
        let want_w: i8 = p[3].parse().unwrap();
        let want_turns: u16 = p[4].parse().unwrap();
        let want_hp: Vec<i32> = nums(p[5]).into_iter().map(|x| x as i32).collect();
        let want_en: Vec<i32> = nums(p[6]).into_iter().map(|x| x as i32).collect();
        let want_sh: Vec<i64> = nums(p[7]);
        let (w, turns, hp, en, sh) = play(specs, [ta[0], ta[1], ta[2]], [tb[0], tb[1], tb[2]], variant);
        n += 1;
        let same = w == want_w && turns == want_turns && hp == want_hp && en == want_en && [sh[0] as i64, sh[1] as i64] == [want_sh[0], want_sh[1]];
        if !same {
            bad += 1;
            if bad <= 5 {
                println!(
                    "  mismatch {:?} vs {:?} (variant {variant}): ts winner {want_w} turns {want_turns} hp {want_hp:?} en {want_en:?} shields {want_sh:?} | rust winner {w} turns {turns} hp {hp:?} en {en:?} shields {sh:?}",
                    ta, tb
                );
            }
        }
    }
    println!("[verify3v3 {label}] {}/{n} battles end exactly the same", n - bad);
    (n, bad)
}
