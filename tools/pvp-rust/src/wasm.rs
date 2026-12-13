//! The strong bot for the browser: this crate built as WebAssembly (`pnpm rust:wasm`), with no dependency and a few
//! raw `extern "C"` functions over one shared byte buffer. JavaScript writes into the buffer `pvp_io` returns, then:
//! - `pvp_load_net(len)`: the 3v3 value net's weights (`pvpNnWeights` JSON);
//! - `pvp_load_policy(len)`: the policy net (`pvpPolicyWeights` JSON): every search then explores by PUCT with its
//!   priors (it beat plain UCB by 14 points at equal time with everything visible, 8 with hidden teams);
//! - `pvp_load_team(len)`: the six fighters as league rows (`league-*.tsv` format; A's three, then B's three);
//! - `pvp_decide(len, iters, wide, seed)`: the battle state as little-endian `i32`s (layout below), returns both sides'
//!   decisions as `Act::code()`, side A's in the low byte and side B's in the next one;
//! - `pvp_load_pool(len)`: candidates for the opponent's unseen Pokémon (league rows);
//! - `pvp_decide_hidden(len, side, iters, wide, seed, guesses)`: `side`'s decision when it doesn't know the opponent's
//!   unseen Pokémon. After the state come 3 `i32` (1 = that opponent slot is unseen) and one weight per pool candidate
//!   (any positive scale). Each guess fills the unseen slots with candidates drawn by weight (never one already on
//!   the opponent's side) and runs `iters / guesses` iterations; the decision is the option most visited overall.
//!
//! State layout: turn; pending shield (1/0), attacker, defender, attacker's charged move slot, attacker's energy
//! before the throw, CMP (1/0), queued second move (1/0), its slot in the defender's moves; then per side: active,
//! shields, swap cooldown, turns since the opponent swapped, and per member: HP, max HP, energy, attack stage, defense
//! stage, fast move turns left, shields used, form state, Disguise broken (1/0). Mirrored by `wasmBattleState` in
//! `packages/shared/src/battleRust.ts`.
use std::cell::RefCell;

use crate::engine::{PendingShield, SideState, SimState3, SpeciesSpec};
use crate::loader::parse_league;
use crate::mcts::{legal_turn_actions, mcts_search_root, pick_option, Act, C_PUCT, MIX_SHARE, POLICY, ROOT_MIX, USE_POLICY, WIDE_SWITCHES};
use crate::nn::ValueNet;
use crate::types::Rng;

struct Bot {
    io: Vec<u8>,
    specs: Vec<SpeciesSpec>,
    /// Candidates for unseen opponents (`pvp_load_pool`), placed after the six fighters in the search's species list.
    pool: Vec<SpeciesSpec>,
    net: Option<ValueNet>,
}

thread_local! {
    static BOT: RefCell<Bot> = const { RefCell::new(Bot { io: Vec::new(), specs: Vec::new(), pool: Vec::new(), net: None }) };
}

/// The shared buffer, at least `len` bytes; JavaScript writes its input there.
#[no_mangle]
pub extern "C" fn pvp_io(len: usize) -> *mut u8 {
    BOT.with(|b| {
        let mut b = b.borrow_mut();
        if b.io.len() < len {
            b.io.resize(len, 0);
        }
        b.io.as_mut_ptr()
    })
}

fn text(b: &Bot, len: usize) -> String {
    String::from_utf8_lossy(&b.io[..len]).into_owned()
}

#[no_mangle]
pub extern "C" fn pvp_load_net(len: usize) -> i32 {
    BOT.with(|b| {
        let mut b = b.borrow_mut();
        let net = ValueNet::from_text(&text(&b, len));
        b.net = Some(net);
        1
    })
}

/// Returns 1 when the policy net is loaded (it can be loaded once).
#[no_mangle]
pub extern "C" fn pvp_load_policy(len: usize) -> i32 {
    BOT.with(|b| {
        let b = b.borrow();
        i32::from(POLICY.set(crate::nn::PolicyNet::from_text(&text(&b, len))).is_ok() || POLICY.get().is_some())
    })
}

/// Returns how many fighters were read (6 expected).
#[no_mangle]
pub extern "C" fn pvp_load_team(len: usize) -> i32 {
    BOT.with(|b| {
        let mut b = b.borrow_mut();
        let specs: Vec<SpeciesSpec> = parse_league(&text(&b, len)).into_iter().map(|m| m.spec).collect();
        let n = specs.len() as i32;
        b.specs = specs;
        n
    })
}

/// The fixed-strategy battle of `verify3v3` (variant 0–3) between the loaded teams: winner, turns, the six HPs, the
/// six energies and both shields left, as `i32` into the buffer (returns how many). A unit test plays the same battle
/// in TypeScript, so an engine change without `pnpm rust:wasm` fails the tests instead of silently misleading the bot.
#[no_mangle]
pub extern "C" fn pvp_scripted(variant: u32) -> i32 {
    BOT.with(|b| {
        let mut b = b.borrow_mut();
        if b.specs.len() < 6 {
            return -1;
        }
        let (w, turns, hp, en, sh) = crate::parity3v3::play(&b.specs, [0, 1, 2], [3, 4, 5], variant as u8);
        let out: Vec<i32> = [w as i32, turns as i32].into_iter().chain(hp).chain(en).chain([sh[0] as i32, sh[1] as i32]).collect();
        let bytes: Vec<u8> = out.iter().flat_map(|v| v.to_le_bytes()).collect();
        if b.io.len() < bytes.len() {
            b.io.resize(bytes.len(), 0);
        }
        b.io[..bytes.len()].copy_from_slice(&bytes);
        out.len() as i32
    })
}

/// Returns how many candidates were read.
#[no_mangle]
pub extern "C" fn pvp_load_pool(len: usize) -> i32 {
    BOT.with(|b| {
        let mut b = b.borrow_mut();
        let pool: Vec<SpeciesSpec> = parse_league(&text(&b, len)).into_iter().map(|m| m.spec).collect();
        let n = pool.len() as i32;
        b.pool = pool;
        n
    })
}

/// Words of the state layout read by `read_state`: `[turn, clock, after_charged]`, `pending[8]`, 2 × trainer.
const STATE_WORDS: usize = 3 + 8 + 2 * (4 + 3 * 9);

fn read_state(ints: &[i32], specs: &[SpeciesSpec]) -> SimState3 {
    let mut st = SimState3::new(specs, [0, 1, 2], [3, 4, 5], [2, 2]);
    let mut k = 0usize;
    let mut next = || {
        let v = ints.get(k).copied().unwrap_or(0);
        k += 1;
        v
    };
    st.turn = next() as u16;
    st.clock = next() as u16;
    st.after_charged = next() != 0;
    let pend = [next(), next(), next(), next(), next(), next(), next(), next()];
    for t in 0..2 {
        let tr = &mut st.tr[t];
        tr.active = next() as u8;
        tr.shields = next() as u8;
        tr.switch_cd = next() as u16;
        tr.just_switched_in = next() as u16;
        let shields = tr.shields;
        for m in 0..3 {
            let s = &mut tr.team[m];
            s.hp = next();
            s.hp_max = next();
            s.energy = next();
            s.atk_stage = next() as i8;
            s.def_stage = next() as i8;
            s.busy = next() as u8;
            s.shields_used = next() as u8;
            s.form_state = next() as u8;
            s.disguise_broken = next() != 0;
            s.shields = shields;
        }
    }
    if pend[0] == 1 {
        let (atk, def) = (pend[1] as usize, pend[2] as usize);
        let charged_of = |side: usize, slot: i32| {
            let m = &st.tr[side].team[st.tr[side].active as usize];
            let ch = m.cur_charged(&specs[m.spec_idx as usize]);
            ch[(slot.max(0) as usize).min(ch.len().saturating_sub(1))]
        };
        let mv = charged_of(atk, pend[3]);
        let queued = if pend[6] == 1 { charged_of(def, pend[7]) } else { Default::default() };
        st.pending = Some(PendingShield {
            attacker: atk as u8,
            defender: def as u8,
            mv,
            energy_before: pend[4],
            cmp: pend[5] == 1,
            has_queued: pend[6] == 1,
            queued_mv: queued,
        });
    }
    st
}

/// The only possible decision of `side` when it has no choice (so no search runs past it), if that is the case.
fn forced_choice(st: &SimState3, specs: &[SpeciesSpec], side: usize) -> Option<Act> {
    if let Some(ps) = st.pending {
        if ps.defender as usize != side {
            return Some(Act::Fast);
        }
        // A shield left is a choice, even with Mimikyu's Disguise up (shielding keeps it for later).
        return if st.tr[side].shields > 0 { None } else { Some(Act::Shield(false)) };
    }
    let t = &st.tr[side];
    if t.team[t.active as usize].hp <= 0 {
        let (bench, nb) = t.bench_alive();
        return if nb == 1 { Some(Act::Switch(bench[0])) } else { None };
    }
    let (acts, n) = legal_turn_actions(st, specs, side);
    if n <= 1 {
        Some(acts[0])
    } else {
        None
    }
}

/// Sets buff application mode: 0 = guaranteed (default), 1 = random, 2 = always, 3 = never.
#[no_mangle]
pub extern "C" fn pvp_set_buff_mode(mode: u32) -> i32 {
    crate::engine::set_buff_mode(mode.min(3) as u8);
    crate::engine::buff_mode() as i32
}

/// Both sides' decisions for the state in the buffer (`len` bytes of `i32`s): A's code in the low byte, B's next.
#[no_mangle]
pub extern "C" fn pvp_decide(len: usize, iters: u32, wide: u32, seed: u32) -> i32 {
    site_mixing();
    crate::engine::seed_buff_rng(seed as u64 ^ 0x243f_6a88);
    BOT.with(|b| {
        let b = b.borrow();
        if b.specs.len() < 6 {
            return -1;
        }
        let ints: Vec<i32> = b.io[..len].chunks_exact(4).map(|c| i32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        WIDE_SWITCHES.with(|w| w.set(wide != 0));
        let st = read_state(&ints, &b.specs);
        let fixed = [forced_choice(&st, &b.specs, 0), forced_choice(&st, &b.specs, 1)];
        let (a0, a1) = if let [Some(x), Some(y)] = fixed {
            (x, y)
        } else {
            let mut rng = Rng::new(seed as u64 ^ 0x9e37_79b9);
            let ((best_a, best_b, _, _), _) = mcts_search_root(&st, &b.specs, iters.max(1), b.net.as_ref(), 1.0, 0.90, &mut rng);
            (fixed[0].unwrap_or(best_a), fixed[1].unwrap_or(best_b))
        };
        WIDE_SWITCHES.with(|w| w.set(false));
        a0.code() as i32 | ((a1.code() as i32) << 8)
    })
}

/// Against a person the bot draws among options it found tied (within 5 % of the top one's visits), so the same
/// position doesn't always get the same answer. A wider draw costs strength: in a duel at 256 simulations, mixing
/// down to 50 % of the top visits scored 31.9 % against always-top play, 80 % scored 46.1 %, 95 % scored 50.2 %.
const SITE_MIX_SHARE: f64 = 0.95;

/// PUCT's constant on the site: the best of 0.2 to 3 at equal simulations (`policy-bench`).
const SITE_C_PUCT: f64 = 0.4;

fn site_mixing() {
    ROOT_MIX.with(|m| m.set(true));
    MIX_SHARE.with(|m| m.set(SITE_MIX_SHARE));
    USE_POLICY.with(|u| u.set(POLICY.get().is_some()));
    C_PUCT.with(|c| c.set(SITE_C_PUCT));
}

/// `side`'s decision for the state in the buffer, guessing the opponent's unseen Pokémon (see the module notes).
#[no_mangle]
pub extern "C" fn pvp_decide_hidden(len: usize, side: u32, iters: u32, wide: u32, seed: u32, guesses: u32) -> i32 {
    site_mixing();
    crate::engine::seed_buff_rng(seed as u64 ^ 0x85a3_08d3);
    BOT.with(|b| {
        let b = b.borrow();
        if b.specs.len() < 6 {
            return -1;
        }
        let side = (side as usize).min(1);
        let ints: Vec<i32> = b.io[..len].chunks_exact(4).map(|c| i32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        let unseen: Vec<bool> = (0..3).map(|k| ints.get(STATE_WORDS + k).copied().unwrap_or(0) == 1).collect();
        let weights: Vec<f64> = (0..b.pool.len()).map(|p| ints.get(STATE_WORDS + 3 + p).copied().unwrap_or(0).max(0) as f64).collect();
        let all: Vec<SpeciesSpec> = b.specs.iter().chain(b.pool.iter()).copied().collect();
        WIDE_SWITCHES.with(|w| w.set(wide != 0));
        let st0 = read_state(&ints[..STATE_WORDS.min(ints.len())], &all);
        if let Some(a) = forced_choice(&st0, &all, side) {
            WIDE_SWITCHES.with(|w| w.set(false));
            return a.code() as i32;
        }
        let opp = 1 - side;
        let total: f64 = weights.iter().sum();
        let hidden: Vec<usize> = (0..3).filter(|&k| unseen[k] && st0.tr[opp].team[k].hp > 0 && k != st0.tr[opp].active as usize).collect();
        let mut rng = Rng::new(seed as u64 ^ 0x51ed_270b);
        // Draws the hidden slots by weight, never a candidate already drawn for this world.
        let draw_world = |rng: &mut Rng| {
            let mut st = st0;
            let mut used: Vec<usize> = Vec::new();
            for &k in &hidden {
                let free: f64 = (0..weights.len()).filter(|p| !used.contains(p)).map(|p| weights[p]).sum();
                if free <= 0.0 {
                    break;
                }
                let mut r = rng.f64() * free;
                let mut pick = 0;
                for p in 0..weights.len() {
                    if used.contains(&p) {
                        continue;
                    }
                    r -= weights[p];
                    pick = p;
                    if r <= 0.0 {
                        break;
                    }
                }
                used.push(pick);
                let idx = 6 + pick;
                let shields = st.tr[opp].shields;
                st.tr[opp].team[k] = SideState::new(idx as u16, &all[idx], shields, true);
            }
            st
        };
        // One tree over what the bot has seen, a world drawn for every simulation (SO-ISMCTS): it beat one search
        // per guessed world by 3 to 7 points at the same budget. A shield prompt keeps the per-world searches, whose
        // root solves the shield guessing game; 2 guesses was the best setting of those.
        if let (false, true, None, Some(net)) = (hidden.is_empty(), total > 0.0, st0.pending, b.net.as_ref()) {
            let mut world = |r: &mut Rng| draw_world(r);
            let act = crate::ismcts::search(&all, side, iters.max(1), net, 0.90, &mut world, &mut rng);
            WIDE_SWITCHES.with(|w| w.set(false));
            return act.code() as i32;
        }
        let guesses = if hidden.is_empty() || total <= 0.0 { 1 } else { guesses.clamp(1, 2) };
        // Visits of each of `side`'s options (by Act code) over all guesses.
        let mut visits = [0u64; 9];
        for _ in 0..guesses {
            let st = draw_world(&mut rng);
            let (_, rs) = mcts_search_root(&st, &all, (iters / guesses).max(1), b.net.as_ref(), 1.0, 0.90, &mut rng);
            let mine = if side == 0 { &rs.a } else { &rs.b };
            for &(act, n, _) in mine {
                visits[act.code() as usize] += n as u64;
            }
        }
        WIDE_SWITCHES.with(|w| w.set(false));
        let opts: Vec<(Act, u64)> = (0..9u8).filter(|&c| visits[c as usize] > 0).map(|c| (Act::from_code(c), visits[c as usize])).collect();
        pick_option(&opts, &mut rng).code() as i32
    })
}

