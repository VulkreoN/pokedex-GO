//! Blazing-fast Simultaneous-Move DUCT / AlphaZero-Hybrid MCTS 3v3 engine in Rust
//! plus Show-6 `20×20` Regret-Matching Nash equilibrium solver.
use crate::engine::{
    buff_score, damage, decide_charged_move, decide_shield, resolve_charged_move, static_matchup,
    tactical_undercharge, MoveSpec, PendingShield, SideState, SimState3, SpeciesSpec,
};
use crate::features::{encode_state, N_FEATURES};
use crate::nn::ValueNet;
use crate::types::{cmp_tie_coin, Rng, CMP_TIE_SEED, MAX_BATTLE_TURNS};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Act {
    Fast,
    Charged(u8),
    Switch(u8),
    Shield(bool),
}

impl Act {
    #[inline(always)]
    pub fn code(self) -> u8 {
        match self {
            Act::Fast => 0,
            Act::Charged(i) => 1 + i,
            Act::Switch(i) => 4 + i,
            Act::Shield(false) => 7,
            Act::Shield(true) => 8,
        }
    }

    /// The inverse of `code` (used by the WebAssembly build, `wasm.rs`).
    #[allow(dead_code)]
    pub fn from_code(c: u8) -> Act {
        match c {
            1..=3 => Act::Charged(c - 1),
            4..=6 => Act::Switch(c - 4),
            7 => Act::Shield(false),
            8 => Act::Shield(true),
            _ => Act::Fast,
        }
    }
}

#[derive(Clone, Copy)]
struct ActStat {
    act: Act,
    n: u32,
    w: f64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Simul,
    Shield(u8),
    Forced,
}

struct Node {
    phase: Phase,
    visits: u32,
    sa: [ActStat; 6],
    na: u8,
    sb: [ActStat; 6],
    nb: u8,
    /// Small flat child list (`joint_code = code_a * 9 + code_b`, `node_idx`) — faster than HashMap for small branching!
    children: Vec<(u8, u32)>,
    /// Shield nodes only: the pool holding the defender's statistics, shared with the sibling shield nodes that
    /// differ only by which charged move the attacker threw (`NO_POOL` when the defender sees the move).
    pool: u32,
    /// The pools of this node's shield children, by `blind_code` of the joint action.
    pools: Vec<(u8, u32)>,
    /// Policy priors of A's and B's options (same order as `sa` / `sb`) when the search uses `POLICY`.
    pa: [f32; 6],
    pb: [f32; 6],
    has_prior: bool,
}

const NO_POOL: u32 = u32::MAX;

/// The defender's shield statistics shared across the attacker's possible moves (Shield(true), Shield(false)).
#[derive(Clone, Copy)]
struct ShieldPool {
    visits: u32,
    st: [ActStat; 2],
}

impl ShieldPool {
    fn new() -> Self {
        ShieldPool {
            visits: 0,
            st: [ActStat { act: Act::Shield(true), n: 0, w: 0.0 }, ActStat { act: Act::Shield(false), n: 0, w: 0.0 }],
        }
    }
}

/// A joint action as the defender of the resulting shield prompt sees it: the attacker's charged move becomes
/// "some charged move" (code 9), everything else stays.
#[inline]
fn blind_code(aa: Act, ab: Act, attacker: u8) -> u8 {
    let c = |a: Act, hide: bool| if hide && matches!(a, Act::Charged(_)) { 9 } else { a.code() };
    c(aa, attacker == 0) * 10 + c(ab, attacker == 1)
}

impl Node {
    fn new(phase: Phase, a_acts: &[Act], b_acts: &[Act]) -> Self {
        let dummy = ActStat { act: Act::Fast, n: 0, w: 0.0 };
        let mut sa = [dummy; 6];
        let mut sb = [dummy; 6];
        let na = a_acts.len().min(6);
        let nb = b_acts.len().min(6);
        for i in 0..na {
            sa[i].act = a_acts[i];
        }
        for i in 0..nb {
            sb[i].act = b_acts[i];
        }
        Self {
            phase,
            visits: 0,
            sa,
            na: na as u8,
            sb,
            nb: nb as u8,
            children: Vec::new(),
            pool: NO_POOL,
            pools: Vec::new(),
            pa: [0.0; 6],
            pb: [0.0; 6],
            has_prior: false,
        }
    }

    #[inline(always)]
    fn find_child(&self, joint: u8) -> Option<u32> {
        for &(k, idx) in &self.children {
            if k == joint {
                return Some(idx);
            }
        }
        None
    }
}

#[inline]
pub(crate) fn resolve_pending(st: &mut SimState3, specs: &[SpeciesSpec], use_shield: bool) {
    let Some(ps) = st.pending.take() else {
        return;
    };
    let atk = ps.attacker as usize;
    let def = ps.defender as usize;
    let atk_slot = st.tr[atk].active as usize;
    let def_slot = st.tr[def].active as usize;
    let mut m_atk = st.tr[atk].team[atk_slot];
    let mut m_def = st.tr[def].team[def_slot];
    m_atk.shields = st.tr[atk].shields;
    m_def.shields = st.tr[def].shields;
    let sp_atk = &specs[m_atk.spec_idx as usize];
    let sp_def = &specs[m_def.spec_idx as usize];

    let def_has_bench = st.tr[def].bench_alive().1 > 0;
    let uc = if use_shield {
        1.0
    } else {
        tactical_undercharge(&m_atk, sp_atk, &m_def, sp_def, &ps.mv, def_has_bench)
    };
    let sh_ov = use_shield && m_def.shields > 0;
    resolve_charged_move(
        &mut m_atk,
        sp_atk,
        &mut m_def,
        sp_def,
        &ps.mv,
        Some(sh_ov),
        uc,
    );

    if !ps.cmp && m_def.hp > 0 && m_def.busy > 0 {
        let df = *m_def.cur_fast(sp_def);
        let fd = damage(&m_def, sp_def, &m_atk, sp_atk, &df, 1.0);
        m_atk.hp = (m_atk.hp - fd).max(0);
        m_def.energy = (m_def.energy + df.energy_gain).min(100);
        m_def.busy = 0;
        m_atk.check_hp_form_change(sp_atk);
    } else if m_def.hp <= 0 {
        m_def.busy = 0;
    }

    st.tr[atk].shields = m_atk.shields;
    st.tr[def].shields = m_def.shields;
    st.tr[atk].team[atk_slot] = m_atk;
    st.tr[def].team[def_slot] = m_def;
    st.turn += 1;
    st.tick_timers(true);

    if ps.has_queued && m_atk.hp > 0 && m_def.hp > 0 && st.clock < MAX_BATTLE_TURNS && st.turn < MAX_BATTLE_TURNS {
        st.after_charged = false;
        // A Mimikyu with its Disguise up may still shield (and keep the Disguise for later): a real choice.
        let can_sh2 = st.tr[atk].shields > 0;
        st.pending = Some(PendingShield {
            attacker: ps.defender,
            defender: ps.attacker,
            mv: ps.queued_mv,
            energy_before: m_def.energy,
            cmp: true,
            has_queued: false,
            queued_mv: MoveSpec::default(),
        });
        if !can_sh2 {
            resolve_pending(st, specs, false);
        }
    } else {
        // Post-Charged 0-turn switch window: if both Pokémon survived the Charged Attack sequence,
        // voluntary switches on the immediately following turn cost 0 turns (verified on 60 fps GBL VODs).
        st.after_charged = m_atk.hp > 0 && m_def.hp > 0;
    }
}

#[inline]
fn step_fast_tick(st: &mut SimState3, specs: &[SpeciesSpec], sw0: bool, sw1: bool) {
    let s0 = st.tr[0].active as usize;
    let s1 = st.tr[1].active as usize;
    let mut p0 = st.tr[0].team[s0];
    let mut p1 = st.tr[1].team[s1];
    let sp0 = &specs[p0.spec_idx as usize];
    let sp1 = &specs[p1.spec_idx as usize];
    if !sw0 && p0.busy == 0 {
        p0.busy = p0.cur_fast(sp0).turns.max(1);
    }
    if !sw1 && p1.busy == 0 {
        p1.busy = p1.cur_fast(sp1).turns.max(1);
    }
    let l0 = !sw0 && p0.busy > 0 && { p0.busy -= 1; p0.busy == 0 };
    let l1 = !sw1 && p1.busy > 0 && { p1.busy -= 1; p1.busy == 0 };
    let d0 = if l0 { damage(&p0, sp0, &p1, sp1, p0.cur_fast(sp0), 1.0) } else { 0 };
    let d1 = if l1 { damage(&p1, sp1, &p0, sp0, p1.cur_fast(sp1), 1.0) } else { 0 };
    if l0 {
        p1.hp = (p1.hp - d0).max(0);
        p0.energy = (p0.energy + p0.cur_fast(sp0).energy_gain).min(100);
    }
    if l1 {
        p0.hp = (p0.hp - d1).max(0);
        p1.energy = (p1.energy + p1.cur_fast(sp1).energy_gain).min(100);
    }
    p0.check_hp_form_change(sp0);
    p1.check_hp_form_change(sp1);
    st.tr[0].team[s0] = p0;
    st.tr[1].team[s1] = p1;
    st.turn += 1;
    st.tick_timers(false);
    st.after_charged = false;
}

thread_local! {
    /// When set (on this thread), a switch is legal on any turn it is available, not only in the usual windows
    /// (opening, counter-switch, debuffed, catch, bad matchup). The catch benchmark's reference search uses it, so it
    /// can value catches and fake-outs the bot would never try.
    pub static WIDE_SWITCHES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// When set, an exact CMP tie is decided by the engine's fixed coin (`cmp_tie_coin` with `CMP_TIE_SEED`, as the
    /// TypeScript engine's default), which the parity checks need. Otherwise (the default) it is a fair coin from the
    /// game's random numbers: nobody knows it in advance, so the bot's search weighs both outcomes.
    pub static SEEDED_CMP_COIN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// When set (the default), a defender decides on its shield without knowing which charged move is coming, as in
    /// the game: in the tree its choice is shared by every branch where only the attacker's move differs, and at a
    /// real shield prompt `blind_shield_root` weighs every move the attacker could afford. Off = the old behaviour
    /// (the defender sees the move), kept for audits.
    pub static BLIND_SHIELDS: std::cell::Cell<bool> = const { std::cell::Cell::new(true) };
    /// When set, a real decision is drawn among the options the search found nearly as good as the best (at least
    /// `MIX_SHARE` of its visits), in proportion to their visits, instead of always the most visited: against a person
    /// a fixed choice can be read and punished. Off by default: bot against bot (the meta, the audits), mixing only
    /// plays worse moves (an audit of Dec. 2026 saw it inflate the same aggressive Pokémon a shallow bot does). The
    /// site's bot turns it on (`wasm.rs`).
    pub static ROOT_MIX: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// Options with at least this share of the most visited one's visits are mixed (see `ROOT_MIX`).
    pub static MIX_SHARE: std::cell::Cell<f64> = const { std::cell::Cell::new(0.5) };
    /// With `POLICY` loaded, the searches explore by PUCT with the policy net's priors (as AlphaZero) instead of UCB
    /// with every option alike, unless this is cleared (benchmarks against plain UCB). At equal time PUCT scored 64 to
    /// 66 % against UCB with everything visible (`policy-bench`), 58 % with hidden teams (`ismcts-bench --policy`).
    pub static USE_POLICY: std::cell::Cell<bool> = const { std::cell::Cell::new(true) };
    /// PUCT's exploration constant (values are 0..1): 0.4, among the best of 0.2 to 3.
    pub static C_PUCT: std::cell::Cell<f64> = const { std::cell::Cell::new(0.4) };
    /// When set, a simultaneous decision at the root is played as a small game: the searched values of each pair
    /// (A's option, B's option) form a payoff matrix whose Nash equilibrium both sides play (drawn from its mix). In a
    /// guessing game (bait or nuke, catch or not) that gives the right proportions, where the most visited option is
    /// one pure guess. Off by default until measured.
    pub static ROOT_NASH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A draw from a mixed strategy over `acts`, options under 5 % left out (solver noise).
fn draw_mix(acts: &[Act], p: &[f64], rng: &mut Rng) -> Act {
    let kept: f64 = p.iter().filter(|&&x| x >= 0.05).sum();
    if kept <= 0.0 {
        return acts[p.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).map_or(0, |x| x.0)];
    }
    let mut r = rng.f64() * kept;
    for (i, &x) in p.iter().enumerate() {
        if x < 0.05 {
            continue;
        }
        r -= x;
        if r <= 0.0 {
            return acts[i];
        }
    }
    acts[p.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).map_or(0, |x| x.0)]
}

/// The option to play from `(option, visits)`: the most visited, or with `ROOT_MIX` a draw among the near-best ones
/// in proportion to their visits.
pub fn pick_option(opts: &[(Act, u64)], rng: &mut Rng) -> Act {
    let Some(&(best, top)) = opts.iter().max_by_key(|o| o.1) else { return Act::Fast };
    if !ROOT_MIX.with(|m| m.get()) || top == 0 {
        return best;
    }
    let share = MIX_SHARE.with(|m| m.get());
    let near: Vec<(Act, u64)> = opts.iter().copied().filter(|&(_, n)| n as f64 >= share * top as f64).collect();
    let total: u64 = near.iter().map(|o| o.1).sum();
    let mut r = rng.f64() * total as f64;
    for &(a, n) in &near {
        r -= n as f64;
        if r <= 0.0 {
            return a;
        }
    }
    best
}

/// The policy net the searches use when `USE_POLICY` is set (loaded once per process).
pub static POLICY: std::sync::OnceLock<crate::nn::PolicyNet> = std::sync::OnceLock::new();
/// A second policy net, used instead where `USE_ALT_POLICY` is set (comparing two policies).
pub static POLICY_ALT: std::sync::OnceLock<crate::nn::PolicyNet> = std::sync::OnceLock::new();

thread_local! {
    pub static USE_ALT_POLICY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// The policy net this thread's searches use now, if any.
pub fn active_policy() -> Option<&'static crate::nn::PolicyNet> {
    if !USE_POLICY.with(|u| u.get()) {
        return None;
    }
    if USE_ALT_POLICY.with(|u| u.get()) { POLICY_ALT.get() } else { POLICY.get() }
}

/// Puts the policy's priors on a simultaneous decision node (and a forced swap with a choice).
fn attach_priors(nd: &mut Node, st: &SimState3, specs: &[SpeciesSpec]) {
    let Some(pol) = active_policy() else { return };
    if !matches!(nd.phase, Phase::Simul | Phase::Forced) || (nd.na <= 1 && nd.nb <= 1) {
        return;
    }
    let ca: Vec<u8> = nd.sa[..nd.na as usize].iter().map(|s| s.act.code()).collect();
    let cb: Vec<u8> = nd.sb[..nd.nb as usize].iter().map(|s| s.act.code()).collect();
    let (mut pa, mut pb) = ([1.0_f32; 6], [1.0_f32; 6]);
    pol.priors_both(st, specs, &ca, &cb, &mut pa, &mut pb);
    nd.pa = pa;
    nd.pb = pb;
    nd.has_prior = true;
}

/// PUCT: mean value plus `c * prior * sqrt(N) / (1 + n)`; an option not yet tried counts the node's mean value.
fn select_puct(stats: &[ActStat], priors: &[f32], parent_visits: u32, is_max: bool, c: f64) -> usize {
    if stats.len() <= 1 {
        return 0;
    }
    let (nsum, wsum) = stats.iter().fold((0u32, 0.0f64), |(n, w), s| (n + s.n, w + s.w));
    let parent_mean = if nsum > 0 { wsum / nsum as f64 } else { 0.5 };
    let fpu = if is_max { parent_mean } else { 1.0 - parent_mean };
    let sq = (parent_visits.max(1) as f64).sqrt();
    let mut best = 0usize;
    let mut best_u = f64::NEG_INFINITY;
    for (i, s) in stats.iter().enumerate() {
        let q = if s.n == 0 {
            fpu
        } else {
            let m = s.w / s.n as f64;
            if is_max { m } else { 1.0 - m }
        };
        let u = q + c * priors[i] as f64 * sq / (1.0 + s.n as f64);
        if u > best_u {
            best_u = u;
            best = i;
        }
    }
    best
}

#[inline]
pub fn legal_turn_actions(st: &SimState3, specs: &[SpeciesSpec], side: usize) -> ([Act; 6], usize) {
    legal_turn_actions_ext(st, specs, side, true)
}

/// Like `legal_turn_actions`, but when `opp_moves_known` is `false` (observer side in hidden-info SO-ISMCTS with
/// narrow switches), the catch window never peeks at the sampled world's hidden opponent move cost.
#[inline]
pub fn legal_turn_actions_ext(st: &SimState3, specs: &[SpeciesSpec], side: usize, opp_moves_known: bool) -> ([Act; 6], usize) {
    let mut out = [Act::Fast; 6];
    let mut n = 1usize;
    let me = &st.tr[side];
    let op = &st.tr[1 - side];
    let act = &me.team[me.active as usize];
    if act.busy > 0 {
        return (out, n);
    }
    let sp_a = &specs[act.spec_idx as usize];
    let opp = &op.team[op.active as usize];
    let sp_o = &specs[opp.spec_idx as usize];

    for (ci, m) in act.cur_charged(sp_a).iter().enumerate() {
        if m.energy <= act.energy && n < 6 {
            out[n] = Act::Charged(ci as u8);
            n += 1;
        }
    }

    if me.switch_cd == 0 {
        let (bench, nb) = me.bench_alive();
        if nb > 0 {
            let opp_min = if opp_moves_known {
                let mut mn = 100i32;
                for c in opp.cur_charged(sp_o) {
                    if c.energy < mn {
                        mn = c.energy;
                    }
                }
                mn
            } else {
                35
            };
            let opp_eg = opp.cur_fast(sp_o).energy_gain;
            let open = st.turn == 0;
            let counter = op.just_switched_in == 1;
            let debuffed = act.atk_stage <= -2 || act.def_stage <= -2;
            let catch_win = opp.busy == 0 && opp.energy >= opp_min && opp.energy - opp_eg < opp_min;
            let bad_chk = st.turn > 0
                && st.turn % 12 == 0
                && static_matchup(act, sp_a, opp, sp_o, me.shields, op.shields) < -0.1;
            if open || counter || debuffed || catch_win || bad_chk || st.after_charged || WIDE_SWITCHES.with(|w| w.get()) {
                for &bi in &bench[..nb] {
                    if n < 6 {
                        out[n] = Act::Switch(bi);
                        n += 1;
                    }
                }
            }
        }
    }
    (out, n)
}

#[inline]
pub fn fast_forward(st: &mut SimState3, specs: &[SpeciesSpec]) {
    while !st.is_terminal() {
        if let Some(ps) = st.pending {
            // With a shield left there is a choice, Disguise or not (shielding keeps Mimikyu's Disguise for later).
            if st.tr[ps.defender as usize].shields > 0 {
                return;
            }
            resolve_pending(st, specs, false);
            continue;
        }
        let d0 = st.tr[0].team[st.tr[0].active as usize].hp <= 0;
        let d1 = st.tr[1].team[st.tr[1].active as usize].hp <= 0;
        if d0 || d1 {
            st.after_charged = false;
            let (b0, n0) = if d0 { st.tr[0].bench_alive() } else { ([0; 2], 0) };
            let (b1, n1) = if d1 { st.tr[1].bench_alive() } else { ([0; 2], 0) };
            if n0 > 1 || n1 > 1 {
                return;
            }
            if d0 && n0 == 1 {
                st.tr[0].switch_to(specs, b0[0], true);
            }
            if d1 && n1 == 1 {
                st.tr[1].switch_to(specs, b1[0], true);
            }
            continue;
        }
        let (_, n0) = legal_turn_actions(st, specs, 0);
        let (_, n1) = legal_turn_actions(st, specs, 1);
        if n0 > 1 || n1 > 1 {
            return;
        }
        step_fast_tick(st, specs, false, false);
    }
}

#[inline]
fn apply_simul(st: &mut SimState3, specs: &[SpeciesSpec], a0: Act, a1: Act, rng: &mut Rng) {
    let zero_turn_sw = st.after_charged;
    st.after_charged = false;
    let mut sw = [false, false];
    for (i, a) in [(0usize, a0), (1usize, a1)] {
        if let Act::Switch(to) = a {
            if st.tr[i].switch_cd == 0 && to != st.tr[i].active && st.tr[i].team[to as usize].hp > 0 {
                st.tr[i].switch_to(specs, to, false);
                sw[i] = true;
            }
        }
    }
    let sw_busy0 = sw[0] && !zero_turn_sw;
    let sw_busy1 = sw[1] && !zero_turn_sw;
    let p0 = st.tr[0].team[st.tr[0].active as usize];
    let p1 = st.tr[1].team[st.tr[1].active as usize];
    let sp0 = &specs[p0.spec_idx as usize];
    let sp1 = &specs[p1.spec_idx as usize];

    let m0 = if !sw[0] && p0.busy == 0 {
        if let Act::Charged(ci) = a0 {
            let cs = p0.cur_charged(sp0);
            if (ci as usize) < cs.len() && cs[ci as usize].energy <= p0.energy {
                Some(cs[ci as usize])
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };
    let m1 = if !sw[1] && p1.busy == 0 {
        if let Act::Charged(ci) = a1 {
            let cs = p1.cur_charged(sp1);
            if (ci as usize) < cs.len() && cs[ci as usize].energy <= p1.energy {
                Some(cs[ci as usize])
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    match (m0, m1) {
        (Some(mv0), Some(mv1)) => {
            let ca = p0.cur_cmp_atk(sp0);
            let cb = p1.cur_cmp_atk(sp1);
            let first: u8 = if (ca - cb).abs() < 1e-6 {
                if SEEDED_CMP_COIN.with(|c| c.get()) {
                    cmp_tie_coin(CMP_TIE_SEED, st.turn)
                } else {
                    (rng.f64() < 0.5) as u8
                }
            } else if cb > ca {
                1
            } else {
                0
            };
            let second = 1 - first;
            let (fm, sm, fe) = if first == 0 { (mv0, mv1, p0.energy) } else { (mv1, mv0, p1.energy) };
            st.pending = Some(PendingShield {
                attacker: first,
                defender: second,
                mv: fm,
                energy_before: fe,
                cmp: true,
                has_queued: true,
                queued_mv: sm,
            });
            if st.tr[second as usize].shields == 0 {
                resolve_pending(st, specs, false);
            }
        }
        (Some(mv), None) => {
            let s1 = st.tr[1].active as usize;
            if !sw_busy1 && st.tr[1].team[s1].busy == 0 {
                st.tr[1].team[s1].busy = p1.cur_fast(sp1).turns.max(1);
            }
            st.pending = Some(PendingShield {
                attacker: 0,
                defender: 1,
                mv,
                energy_before: p0.energy,
                cmp: false,
                has_queued: false,
                queued_mv: MoveSpec::default(),
            });
            if st.tr[1].shields == 0 {
                resolve_pending(st, specs, false);
            }
        }
        (None, Some(mv)) => {
            let s0 = st.tr[0].active as usize;
            if !sw_busy0 && st.tr[0].team[s0].busy == 0 {
                st.tr[0].team[s0].busy = p0.cur_fast(sp0).turns.max(1);
            }
            st.pending = Some(PendingShield {
                attacker: 1,
                defender: 0,
                mv,
                energy_before: p1.energy,
                cmp: false,
                has_queued: false,
                queued_mv: MoveSpec::default(),
            });
            if st.tr[0].shields == 0 {
                resolve_pending(st, specs, false);
            }
        }
        (None, None) => step_fast_tick(st, specs, sw_busy0, sw_busy1),
    }
}

/// 100% NON-PEEKING public bait-vs-nuke distribution derived purely from `atk_energy_before`
/// and the attacker's known moveset. Returns `Some((bait_idx, nuke_idx, p_bait))` when both a
/// cheaper non-suicidal bait and a noticeably stronger nuke are affordable simultaneously.
#[inline]
pub fn public_bait_nuke_dist(
    atk: &SideState,
    sp_a: &SpeciesSpec,
    def: &SideState,
    sp_d: &SpeciesSpec,
    atk_energy_before: i32,
) -> Option<(usize, usize, f64)> {
    let cs = atk.cur_charged(sp_a);
    let mut aff = [0usize; 3];
    let mut na = 0usize;
    for (i, m) in cs.iter().enumerate() {
        if m.energy <= atk_energy_before {
            aff[na] = i;
            na += 1;
        }
    }
    if na < 2 {
        return None;
    }
    let mut nuke = aff[0];
    let mut nuke_dmg = damage(atk, sp_a, def, sp_d, &cs[nuke], 1.0);
    for &i in &aff[1..na] {
        let d = damage(atk, sp_a, def, sp_d, &cs[i], 1.0);
        if d > nuke_dmg {
            nuke = i;
            nuke_dmg = d;
        }
    }
    let mut bait: Option<usize> = None;
    for &i in &aff[..na] {
        if i == nuke {
            continue;
        }
        let m = &cs[i];
        let harsh = m.buff_chance >= 1.0 && (m.self_atk <= -2 || m.self_def <= -2);
        if !harsh && m.energy + 5 <= cs[nuke].energy {
            if bait.map_or(true, |b| m.energy < cs[b].energy) {
                bait = Some(i);
            }
        }
    }
    let bi = bait?;
    let bait_dmg = damage(atk, sp_a, def, sp_d, &cs[bi], 1.0);
    if (nuke_dmg as f64) < (bait_dmg as f64) * 1.12 {
        return None;
    }
    let (_, _, is_util) = buff_score(&cs[bi], 30.0);
    let nuke_harsh = cs[nuke].buff_chance >= 1.0 && (cs[nuke].self_atk <= -2 || cs[nuke].self_def <= -2);
    let p_bait = if is_util && nuke_harsh {
        0.74
    } else if is_util || nuke_harsh {
        0.64
    } else {
        0.54
    };
    Some((bi, nuke, p_bait))
}

/// 100% NON-PEEKING 2×2 game-theory shield decision: stops defenders from blindly shielding
/// 100% of baits when both a cheap bait and a nuke are affordable (`atk_energy_before`).
#[inline]
pub fn decide_shield_mixed(
    def: &SideState,
    sp_d: &SpeciesSpec,
    atk: &SideState,
    sp_a: &SpeciesSpec,
    incoming: &MoveSpec,
    atk_energy_before: i32,
    rng: &mut Rng,
    mix: bool,
) -> bool {
    if def.shields == 0 || def.has_disguise(sp_d) {
        return false;
    }
    let base_max = decide_shield(def, sp_d, atk, sp_a, incoming, atk_energy_before);
    if !mix {
        return base_max;
    }
    if let Some((bi, ni, p_bait)) = public_bait_nuke_dist(atk, sp_a, def, sp_d, atk_energy_before) {
        let cs = atk.cur_charged(sp_a);
        let bait_dmg = damage(atk, sp_a, def, sp_d, &cs[bi], 1.0) as f64;
        let nuke_dmg = damage(atk, sp_a, def, sp_d, &cs[ni], 1.0) as f64;
        // Genuine bait-vs-nuke ambiguity: nuke merits a shield, cheap bait does NOT threaten KO or heavy damage.
        let bait_hurts = bait_dmg >= def.hp as f64
            || bait_dmg >= (def.hp_max as f64) * 0.34
            || bait_dmg >= (def.hp as f64) * 0.45;
        if base_max && !bait_hurts {
            let nuke_lethal = nuke_dmg >= def.hp as f64;
            let mut p_call = if nuke_lethal {
                if def.shields >= 2 { 0.24 } else { 0.30 }
            } else if def.shields >= 2 {
                0.38
            } else {
                0.46
            };
            // Call slightly more often when attacker is incentivized to bait (e.g. +1 ATK buff or harsh nuke debuff).
            p_call = (p_call + (p_bait - 0.54) * 0.45).clamp(0.18, 0.58);
            return rng.f64() >= p_call;
        }
    }
    base_max
}

#[inline]
fn nn_value_for(net: &ValueNet, st: &SimState3, specs: &[SpeciesSpec], side: usize) -> f64 {
    let v0 = if st.is_terminal() {
        st.eval_terminal().3
    } else {
        net.value(st, specs)
    };
    if side == 0 { v0 } else { 1.0 - v0 }
}

/// Evaluate expected `ValueNet` outcome after switching `side` to `to`, accounting for
/// an unlocked opponent's best counter-swap response (`op.switch_cd == 0`).
#[inline]
fn eval_switch_nn(net: &ValueNet, st: &SimState3, specs: &[SpeciesSpec], side: usize, to: u8) -> f64 {
    let mut sim = *st;
    sim.tr[side].switch_to(specs, to, false);
    if !sim.after_charged {
        sim.turn += 1;
        sim.tick_timers(false);
    }
    sim.after_charged = false;
    let opp = 1 - side;
    let mut worst = nn_value_for(net, &sim, specs, side);
    if sim.tr[opp].switch_cd == 0 {
        let (ob, nb) = sim.tr[opp].bench_alive();
        for &obi in &ob[..nb] {
            let mut resp = sim;
            resp.tr[opp].switch_to(specs, obi, false);
            let v = nn_value_for(net, &resp, specs, side);
            if v < worst {
                worst = v;
            }
        }
    }
    worst
}

/// 100% NON-PEEKING 1-ply AlphaZero `ValueNet` shield policy: evaluates expected `V_NN`
/// over the attacker's public affordable moves `(bait, nuke)` weighted by `(p_bait, 1 - p_bait)`,
/// then mixes sharply on razor-close deltas (`tau = 0.018`).
#[inline]
fn nn_decide_shield(
    net: &ValueNet,
    st: &SimState3,
    specs: &[SpeciesSpec],
    ps: PendingShield,
    rng: &mut Rng,
    stochastic: bool,
) -> bool {
    let def = ps.defender as usize;
    let atk = ps.attacker as usize;
    let def_tr = &st.tr[def];
    let atk_tr = &st.tr[atk];
    let mut d = def_tr.team[def_tr.active as usize];
    d.shields = def_tr.shields;
    let sp_d = &specs[d.spec_idx as usize];
    if d.shields == 0 || d.has_disguise(sp_d) {
        return false;
    }
    let a = &atk_tr.team[atk_tr.active as usize];
    let sp_a = &specs[a.spec_idx as usize];
    let cs = a.cur_charged(sp_a);

    let probe = |mv: MoveSpec, use_sh: bool| -> f64 {
        let mut sim = *st;
        if let Some(ref mut p) = sim.pending {
            p.mv = mv;
        }
        resolve_pending(&mut sim, specs, use_sh);
        // Resolve second move of a CMP tie deterministically without peeking.
        if let Some(p2) = sim.pending {
            let dt = &sim.tr[p2.defender as usize];
            let at = &sim.tr[p2.attacker as usize];
            let mut dd = dt.team[dt.active as usize];
            dd.shields = dt.shields;
            let aa = &at.team[at.active as usize];
            let sh2 = decide_shield(&dd, &specs[dd.spec_idx as usize], aa, &specs[aa.spec_idx as usize], &p2.mv, p2.energy_before);
            resolve_pending(&mut sim, specs, sh2);
        }
        nn_value_for(net, &sim, specs, def)
    };

    let (ev_sh, ev_no) = if let Some((bi, ni, p_bait)) = public_bait_nuke_dist(a, sp_a, &d, sp_d, ps.energy_before) {
        let p_nuke = 1.0 - p_bait;
        let v_sh = p_bait * probe(cs[bi], true) + p_nuke * probe(cs[ni], true);
        let v_no = p_bait * probe(cs[bi], false) + p_nuke * probe(cs[ni], false);
        (v_sh, v_no)
    } else {
        // Pick strongest publicly affordable move (still non-peeking!).
        let mut best_m = ps.mv;
        let mut best_d = -1;
        for m in cs {
            if m.energy <= ps.energy_before {
                let dm = damage(a, sp_a, &d, sp_d, m, 1.0);
                if dm > best_d {
                    best_d = dm;
                    best_m = *m;
                }
            }
        }
        (probe(best_m, true), probe(best_m, false))
    };

    let dv = ev_sh - ev_no;
    if !stochastic {
        return dv > 0.0;
    }
    let p_sh = 1.0 / (1.0 + (-dv / 0.018).clamp(-14.0, 14.0).exp());
    rng.f64() < p_sh
}

#[inline]
pub fn rollout_action_with_nn(
    st: &SimState3,
    specs: &[SpeciesSpec],
    side: usize,
    legal: &[Act],
    nn: Option<&ValueNet>,
    rng: &mut Rng,
    eps: f64,
) -> Act {
    if legal.len() <= 1 {
        return Act::Fast;
    }
    let me = &st.tr[side];
    let op = &st.tr[1 - side];
    let act = &me.team[me.active as usize];
    let opp = &op.team[op.active as usize];
    let sp_a = &specs[act.spec_idx as usize];
    let sp_o = &specs[opp.spec_idx as usize];

    let mut sw_buf = [0u8; 2];
    let mut nsw = 0usize;
    for &a in legal {
        if let Act::Switch(to) = a {
            if nsw < 2 {
                sw_buf[nsw] = to;
                nsw += 1;
            }
        }
    }
    if nsw > 0 {
        if let Some(net) = nn {
            // Check emergency sac-swap first, then 2-ply counter-swap-aware AlphaZero ValueNet switch check.
            if me.shields == 0 && opp.busy == 0 {
                let mut thr = 0;
                for c in opp.cur_charged(sp_o) {
                    if c.energy <= opp.energy {
                        thr = thr.max(damage(opp, sp_o, act, sp_a, c, 1.0));
                    }
                }
                if thr >= act.hp && ((act.hp as f64) > (act.hp_max as f64) * 0.25 || act.energy >= 35) {
                    for &bi in &sw_buf[..nsw] {
                        let bm = &me.team[bi as usize];
                        if (bm.hp as f64) <= (bm.hp_max as f64) * 0.18 {
                            return Act::Switch(bi);
                        }
                    }
                }
            }
            let stay_v = nn_value_for(net, st, specs, side);
            let mut best_to = sw_buf[0];
            let mut best_v = f64::NEG_INFINITY;
            for &to in &sw_buf[..nsw] {
                let v = eval_switch_nn(net, st, specs, side, to);
                if v > best_v {
                    best_v = v;
                    best_to = to;
                }
            }
            let debuffed = (act.atk_stage <= -2 || act.def_stage <= -2)
                && (act.hp as f64) > (act.hp_max as f64) * 0.2
                && act.energy < 45;
            // Require clear advantage (+0.035, or +0.015 on counter-swap / debuff exit) to spend the 45s switch clock.
            let margin = if debuffed || op.switch_cd > 40 { 0.015 } else { 0.042 };
            if best_v > stay_v + margin {
                return Act::Switch(best_to);
            }
        } else {
            let mut best_sw: Option<(u8, f64)> = None;
            for &to in &sw_buf[..nsw] {
                let sc = static_matchup(
                    &me.team[to as usize],
                    &specs[me.team[to as usize].spec_idx as usize],
                    opp,
                    sp_o,
                    me.shields,
                    op.shields,
                );
                if best_sw.map_or(true, |b| sc > b.1) {
                    best_sw = Some((to, sc));
                }
            }
            if let Some((to, best_sc)) = best_sw {
                if (act.atk_stage <= -2 || act.def_stage <= -2)
                    && (act.hp as f64) > (act.hp_max as f64) * 0.2
                    && act.energy < 45
                {
                    return Act::Switch(to);
                }
                let cur_sc = static_matchup(act, sp_a, opp, sp_o, me.shields, op.shields);
                if op.switch_cd > 40 && cur_sc < -0.08 && best_sc > cur_sc + 0.28 {
                    return Act::Switch(to);
                }
                if st.turn == 0 && cur_sc < -0.22 && best_sc > cur_sc + 0.25 {
                    return Act::Switch(to);
                }
                if me.shields == 0 && opp.busy == 0 {
                    let mut thr = 0;
                    for c in opp.cur_charged(sp_o) {
                        if c.energy <= opp.energy {
                            thr = thr.max(damage(opp, sp_o, act, sp_a, c, 1.0));
                        }
                    }
                    if thr >= act.hp && ((act.hp as f64) > (act.hp_max as f64) * 0.25 || act.energy >= 35) {
                        for &bi in &sw_buf[..nsw] {
                            let bm = &me.team[bi as usize];
                            if (bm.hp as f64) <= (bm.hp_max as f64) * 0.18 {
                                return Act::Switch(bi);
                            }
                        }
                    }
                }
            }
        }
    }

    let mut nc = 0usize;
    for &a in legal {
        if matches!(a, Act::Charged(_)) {
            nc += 1;
        }
    }
    if nc == 0 {
        return Act::Fast;
    }

    // Exact optimal-timing & buff-aware `decide_charged_move` AI (zero 4t/5t free-turn leakage,
    // full valuation of guaranteed buff/debuff moves, farm-down & self-debuff overfarm).
    let mut me_s = *act;
    me_s.shields = me.shields;
    let mut op_s = *opp;
    op_s.shields = op.shields;
    let Some(pick) = decide_charged_move(&me_s, sp_a, &op_s, sp_o) else {
        return Act::Fast;
    };

    // Turn-count-neutral 2×2 Nash bait/nuke mix when throwing into shields (never penalizes 1t/2t fast moves!).
    if eps > 0.0 && op.shields > 0 && nc >= 2 && !opp.has_disguise(sp_o) {
        if let Some((bi, ni, p_bait)) = public_bait_nuke_dist(&me_s, sp_a, &op_s, sp_o, act.energy) {
            let chosen = if rng.f64() < p_bait { bi } else { ni };
            return Act::Charged(chosen as u8);
        }
    }
    Act::Charged(pick as u8)
}

/// Full 3v3 rollout supporting both fast Nash-mixed heuristic (`nn = None`) and 1-ply AlphaZero
/// `ValueNet` policy (`nn = Some(net)`), including asymmetric head-to-head Arena evaluation!
#[inline]
pub fn play_policy_match(
    mut st: SimState3,
    specs: &[SpeciesSpec],
    nn0: Option<&ValueNet>,
    nn1: Option<&ValueNet>,
    rng: &mut Rng,
    eps: f64,
) -> (i8, i32, f64, f64) {
    let nns = [nn0, nn1];
    fast_forward(&mut st, specs);
    while !st.is_terminal() {
        if let Some(ps) = st.pending {
            let def = ps.defender as usize;
            let use_sh = if let Some(net) = nns[def] {
                nn_decide_shield(net, &st, specs, ps, rng, eps > 0.0)
            } else {
                let def_tr = &st.tr[def];
                let atk_tr = &st.tr[ps.attacker as usize];
                let mut d = def_tr.team[def_tr.active as usize];
                d.shields = def_tr.shields;
                let a = &atk_tr.team[atk_tr.active as usize];
                let sh = decide_shield_mixed(
                    &d,
                    &specs[d.spec_idx as usize],
                    a,
                    &specs[a.spec_idx as usize],
                    &ps.mv,
                    ps.energy_before,
                    rng,
                    eps > 0.0,
                );
                if eps > 0.0 && rng.f64() < eps * 0.25 { !sh } else { sh }
            };
            resolve_pending(&mut st, specs, use_sh);
        } else {
            let d0 = st.tr[0].team[st.tr[0].active as usize].hp <= 0;
            let d1 = st.tr[1].team[st.tr[1].active as usize].hp <= 0;
            if d0 || d1 {
                st.after_charged = false;
                for (side, dead) in [(0usize, d0), (1usize, d1)] {
                    if !dead {
                        continue;
                    }
                    let (b, nb) = st.tr[side].bench_alive();
                    if nb == 0 {
                        continue;
                    }
                    let pick = if nb == 1 {
                        b[0]
                    } else if let Some(net) = nns[side] {
                        let mut s0 = st;
                        s0.tr[side].switch_to(specs, b[0], true);
                        let mut s1 = st;
                        s1.tr[side].switch_to(specs, b[1], true);
                        if nn_value_for(net, &s0, specs, side) >= nn_value_for(net, &s1, specs, side) {
                            b[0]
                        } else {
                            b[1]
                        }
                    } else if eps > 0.0 && rng.f64() < eps * 0.35 {
                        b[rng.usize(nb)]
                    } else {
                        let opp_tr = &st.tr[1 - side];
                        let oa = &opp_tr.team[opp_tr.active as usize];
                        let osp = &specs[oa.spec_idx as usize];
                        let m0 = &st.tr[side].team[b[0] as usize];
                        let m1 = &st.tr[side].team[b[1] as usize];
                        if static_matchup(m0, &specs[m0.spec_idx as usize], oa, osp, st.tr[side].shields, opp_tr.shields)
                            >= static_matchup(m1, &specs[m1.spec_idx as usize], oa, osp, st.tr[side].shields, opp_tr.shields)
                        {
                            b[0]
                        } else {
                            b[1]
                        }
                    };
                    st.tr[side].switch_to(specs, pick, true);
                }
            } else {
                let (l0, n0) = legal_turn_actions(&st, specs, 0);
                let (l1, n1) = legal_turn_actions(&st, specs, 1);
                let a0 = rollout_action_with_nn(&st, specs, 0, &l0[..n0], nns[0], rng, eps);
                let a1 = rollout_action_with_nn(&st, specs, 1, &l1[..n1], nns[1], rng, eps);
                apply_simul(&mut st, specs, a0, a1, rng);
            }
        }
        fast_forward(&mut st, specs);
    }
    st.eval_terminal()
}

#[inline]
pub fn play_fast_rollout(st: SimState3, specs: &[SpeciesSpec], rng: &mut Rng, eps: f64) -> (i8, i32, f64, f64) {
    play_policy_match(st, specs, None, None, rng, eps)
}

#[derive(Default)]
pub struct AuditSummary {
    pub games: usize,
    pub wins: usize,
    pub draws: usize,
    pub opp_throws_into_target: usize,
    pub opp_throws_align0: usize,
    pub opp_throws_mid_bad: usize,
    pub opp_throws_optimal1: usize,
    pub free_turns_gifted: usize,
    pub free_dmg_gifted: i64,
    pub free_energy_gifted: i64,
    pub opp_shields_on_bait: usize,
    pub opp_shields_on_nuke: usize,
    pub target_shields_on_bait: usize,
    pub target_shields_on_nuke: usize,
    pub eps_blunders_opp: usize,
    pub samples: Vec<String>,
}

/// Legacy buggy `rollout_action` kept solely for side-by-side 100-match diagnostic auditing (`cmd_audit`).
fn legacy_rollout_action(st: &SimState3, specs: &[SpeciesSpec], side: usize, legal: &[Act], rng: &mut Rng, eps: f64) -> (Act, bool) {
    if legal.len() <= 1 {
        return (Act::Fast, false);
    }
    if eps > 0.0 && rng.f64() < eps {
        return (legal[rng.usize(legal.len())], true);
    }
    let me = &st.tr[side];
    let op = &st.tr[1 - side];
    let act = &me.team[me.active as usize];
    let opp = &op.team[op.active as usize];
    let sp_a = &specs[act.spec_idx as usize];
    let sp_o = &specs[opp.spec_idx as usize];
    let mut best_sw: Option<(u8, f64)> = None;
    for &a in legal {
        if let Act::Switch(to) = a {
            let sc = static_matchup(&me.team[to as usize], &specs[me.team[to as usize].spec_idx as usize], opp, sp_o, me.shields, op.shields);
            if best_sw.map_or(true, |b| sc > b.1) {
                best_sw = Some((to, sc));
            }
        }
    }
    if let Some((to, best_sc)) = best_sw {
        if (act.atk_stage <= -2 || act.def_stage <= -2) && (act.hp as f64) > (act.hp_max as f64) * 0.2 && act.energy < 45 {
            return (Act::Switch(to), false);
        }
        let cur_sc = static_matchup(act, sp_a, opp, sp_o, me.shields, op.shields);
        if op.switch_cd > 40 && cur_sc < -0.08 && best_sc > cur_sc + 0.28 {
            return (Act::Switch(to), false);
        }
        if st.turn == 0 && cur_sc < -0.22 && best_sc > cur_sc + 0.25 {
            return (Act::Switch(to), false);
        }
    }
    let cs = act.cur_charged(sp_a);
    let mut c_idx = [0u8; 3];
    let mut nc = 0usize;
    for &a in legal {
        if let Act::Charged(ci) = a {
            c_idx[nc] = ci;
            nc += 1;
        }
    }
    if nc == 0 {
        return (Act::Fast, false);
    }
    if damage(act, sp_a, opp, sp_o, act.cur_fast(sp_a), 1.0) >= opp.hp {
        return (Act::Fast, false);
    }
    if op.shields == 0 && !opp.has_disguise(sp_o) {
        for &ci in &c_idx[..nc] {
            if damage(act, sp_a, opp, sp_o, &cs[ci as usize], 1.0) >= opp.hp {
                return (Act::Charged(ci), false);
            }
        }
    }
    if opp.busy >= 2 && act.energy + act.cur_fast(sp_a).energy_gain <= 100 && (act.hp as f64) > (act.hp_max as f64) * 0.3 && rng.f64() < 0.7 {
        return (Act::Fast, false);
    }
    let mut best_c = c_idx[0];
    let mut best_v = -1.0_f64;
    for &ci in &c_idx[..nc] {
        let m = &cs[ci as usize];
        let v = damage(act, sp_a, opp, sp_o, m, 1.0) as f64 / m.energy.max(1) as f64;
        if v > best_v {
            best_v = v;
            best_c = ci;
        }
    }
    (Act::Charged(best_c), false)
}

/// Audit `target_id` across matched 3v3 pairings: tracks exact fast-move alignment errors,
/// free turns / dmg / energy gifted, and shield calls on baits vs nukes.
pub fn audit_species_matches(
    specs: &[SpeciesSpec],
    names: &[String],
    target_idx: usize,
    pairs: &[([usize; 3], [usize; 3])],
    mode: u8, // 0 = legacy buggy, 1 = fixed Nash bait/shield, 2 = AlphaZero 1-ply NN
    nn: Option<&ValueNet>,
    seed: u64,
) -> AuditSummary {
    let mut out = AuditSummary::default();
    let mut rng = Rng::new(seed);
    for (gi, &(ta, tb)) in pairs.iter().enumerate() {
        let mut st = SimState3::new(specs, ta, tb, [2, 2]);
        let mut log_buf: Vec<String> = Vec::new();
        fast_forward(&mut st, specs);
        while !st.is_terminal() {
            if let Some(ps) = st.pending {
                let def = ps.defender as usize;
                let atk = ps.attacker as usize;
                let d_act = st.tr[def].team[st.tr[def].active as usize];
                let a_act = st.tr[atk].team[st.tr[atk].active as usize];
                let sp_d = &specs[d_act.spec_idx as usize];
                let sp_a = &specs[a_act.spec_idx as usize];
                let use_sh = match mode {
                    0 => {
                        if rng.f64() < 0.14 * 0.8 {
                            rng.f64() < 0.5
                        } else {
                            let mut dd = d_act;
                            dd.shields = st.tr[def].shields;
                            decide_shield(&dd, sp_d, &a_act, sp_a, &ps.mv, ps.energy_before)
                        }
                    }
                    1 => {
                        let mut dd = d_act;
                        dd.shields = st.tr[def].shields;
                        decide_shield_mixed(&dd, sp_d, &a_act, sp_a, &ps.mv, ps.energy_before, &mut rng, true)
                    }
                    _ => nn.map_or(false, |net| nn_decide_shield(net, &st, specs, ps, &mut rng, true)),
                };
                if use_sh && st.tr[def].shields > 0 {
                    let is_bait = public_bait_nuke_dist(&a_act, sp_a, &d_act, sp_d, ps.energy_before)
                        .map_or(false, |(bi, _, _)| a_act.cur_charged(sp_a)[bi].energy == ps.mv.energy && (a_act.cur_charged(sp_a)[bi].power - ps.mv.power).abs() < 1e-6);
                    if a_act.spec_idx as usize == target_idx {
                        if is_bait { out.opp_shields_on_bait += 1; } else { out.opp_shields_on_nuke += 1; }
                    } else if d_act.spec_idx as usize == target_idx {
                        if is_bait { out.target_shields_on_bait += 1; } else { out.target_shields_on_nuke += 1; }
                    }
                }
                resolve_pending(&mut st, specs, use_sh);
            } else {
                let d0 = st.tr[0].team[st.tr[0].active as usize].hp <= 0;
                let d1 = st.tr[1].team[st.tr[1].active as usize].hp <= 0;
                if d0 || d1 {
                    st.after_charged = false;
                    for (side, dead) in [(0usize, d0), (1usize, d1)] {
                        if !dead { continue; }
                        let (b, nb) = st.tr[side].bench_alive();
                        if nb == 0 { continue; }
                        let pick = if nb == 1 {
                            b[0]
                        } else if mode == 2 && nn.is_some() {
                            let net = nn.unwrap();
                            let mut s0 = st; s0.tr[side].switch_to(specs, b[0], true);
                            let mut s1 = st; s1.tr[side].switch_to(specs, b[1], true);
                            if nn_value_for(net, &s0, specs, side) >= nn_value_for(net, &s1, specs, side) { b[0] } else { b[1] }
                        } else {
                            let opp_tr = &st.tr[1 - side];
                            let oa = &opp_tr.team[opp_tr.active as usize];
                            let osp = &specs[oa.spec_idx as usize];
                            let m0 = &st.tr[side].team[b[0] as usize];
                            let m1 = &st.tr[side].team[b[1] as usize];
                            if static_matchup(m0, &specs[m0.spec_idx as usize], oa, osp, st.tr[side].shields, opp_tr.shields)
                                >= static_matchup(m1, &specs[m1.spec_idx as usize], oa, osp, st.tr[side].shields, opp_tr.shields) { b[0] } else { b[1] }
                        };
                        st.tr[side].switch_to(specs, pick, true);
                    }
                } else {
                    let (l0, n0) = legal_turn_actions(&st, specs, 0);
                    let (l1, n1) = legal_turn_actions(&st, specs, 1);
                    let (a0, a1) = match mode {
                        0 => {
                            let (x, _) = legacy_rollout_action(&st, specs, 0, &l0[..n0], &mut rng, 0.14);
                            let (y, bl) = legacy_rollout_action(&st, specs, 1, &l1[..n1], &mut rng, 0.14);
                            if bl { out.eps_blunders_opp += 1; }
                            (x, y)
                        }
                        1 => (
                            rollout_action_with_nn(&st, specs, 0, &l0[..n0], None, &mut rng, 0.14),
                            rollout_action_with_nn(&st, specs, 1, &l1[..n1], None, &mut rng, 0.14),
                        ),
                        _ => (
                            rollout_action_with_nn(&st, specs, 0, &l0[..n0], nn, &mut rng, 0.14),
                            rollout_action_with_nn(&st, specs, 1, &l1[..n1], nn, &mut rng, 0.14),
                        ),
                    };
                    // Record opponent charged move timing thrown into our target species!
                    let p0 = st.tr[0].team[st.tr[0].active as usize];
                    let p1 = st.tr[1].team[st.tr[1].active as usize];
                    if p0.spec_idx as usize == target_idx && matches!(a1, Act::Charged(_)) && !matches!(a0, Act::Charged(_) | Act::Switch(_)) {
                        let sp0 = &specs[p0.spec_idx as usize];
                        let sp1 = &specs[p1.spec_idx as usize];
                        let ft = sp0.fast.turns.max(1);
                        let rem = if p0.busy == 0 { ft } else { p0.busy };
                        let free = (rem - 1) as usize;
                        out.opp_throws_into_target += 1;
                        if p0.busy == 0 {
                            out.opp_throws_align0 += 1;
                        } else if p0.busy == 1 {
                            out.opp_throws_optimal1 += 1;
                        } else {
                            out.opp_throws_mid_bad += 1;
                        }
                        out.free_turns_gifted += free;
                        let fd = damage(&p0, sp0, &p1, sp1, &sp0.fast, 1.0) as f64;
                        out.free_dmg_gifted += ((fd * free as f64) / ft as f64).round() as i64;
                        out.free_energy_gifted += ((sp0.fast.energy_gain as f64 * free as f64) / ft as f64).round() as i64;
                        if gi < 3 && log_buf.len() < 4 {
                            log_buf.push(format!(
                                "t={}: {}({}t) threw into busy={} -> +{} free turns",
                                st.turn, names[p1.spec_idx as usize], sp1.fast.turns, p0.busy, free
                            ));
                        }
                    }
                    apply_simul(&mut st, specs, a0, a1, &mut rng);
                }
            }
            fast_forward(&mut st, specs);
        }
        let (w, r0, _, _) = st.eval_terminal();
        out.games += 1;
        if w == 0 { out.wins += 1; } else if w == -1 { out.draws += 1; }
        if gi < 3 {
            let res = if w == 0 { "WIN" } else if w == 1 { "LOSS" } else { "DRAW" };
            out.samples.push(format!(
                "M{} {res} (r={r0}) vs [{},{},{}]: {}",
                gi + 1,
                names[tb[0]], names[tb[1]], names[tb[2]],
                if log_buf.is_empty() { "no opp charged into target".into() } else { log_buf.join(" | ") }
            ));
        }
    }
    out
}

fn make_node(st: &SimState3, specs: &[SpeciesSpec]) -> Node {
    if let Some(ps) = st.pending {
        let sh = [Act::Shield(true), Act::Shield(false)];
        let no = [Act::Fast];
        return if ps.defender == 0 {
            Node::new(Phase::Shield(0), &sh, &no)
        } else {
            Node::new(Phase::Shield(1), &no, &sh)
        };
    }
    let d0 = st.tr[0].team[st.tr[0].active as usize].hp <= 0;
    let d1 = st.tr[1].team[st.tr[1].active as usize].hp <= 0;
    if d0 || d1 {
        let mut a0 = [Act::Fast; 2];
        let mut n0 = 1usize;
        if d0 {
            let (b, nb) = st.tr[0].bench_alive();
            n0 = nb;
            for i in 0..nb {
                a0[i] = Act::Switch(b[i]);
            }
        }
        let mut a1 = [Act::Fast; 2];
        let mut n1 = 1usize;
        if d1 {
            let (b, nb) = st.tr[1].bench_alive();
            n1 = nb;
            for i in 0..nb {
                a1[i] = Act::Switch(b[i]);
            }
        }
        return Node::new(Phase::Forced, &a0[..n0], &a1[..n1]);
    }
    let (l0, n0) = legal_turn_actions(st, specs, 0);
    let (l1, n1) = legal_turn_actions(st, specs, 1);
    Node::new(Phase::Simul, &l0[..n0], &l1[..n1])
}

#[inline]
fn select_ucb(stats: &[ActStat], parent_visits: u32, is_max: bool, c: f64, rng: &mut Rng) -> usize {
    if stats.len() <= 1 {
        return 0;
    }
    let mut unvis = [0usize; 6];
    let mut nu = 0usize;
    for (i, s) in stats.iter().enumerate() {
        if s.n == 0 {
            unvis[nu] = i;
            nu += 1;
        }
    }
    if nu > 0 {
        return unvis[rng.usize(nu)];
    }
    let log_n = (parent_visits.max(1) as f64).ln();
    let mut best = 0usize;
    let mut best_u = f64::NEG_INFINITY;
    for (i, s) in stats.iter().enumerate() {
        let mean = s.w / s.n as f64;
        let exploit = if is_max { mean } else { 1.0 - mean };
        let u = exploit + c * (log_n / s.n as f64).sqrt();
        if u > best_u {
            best_u = u;
            best = i;
        }
    }
    best
}

#[inline]
pub fn step_node(st: &mut SimState3, specs: &[SpeciesSpec], phase: Phase, a0: Act, a1: Act, rng: &mut Rng) {
    match phase {
        Phase::Shield(def) => {
            let use_sh = matches!(if def == 0 { a0 } else { a1 }, Act::Shield(true));
            resolve_pending(st, specs, use_sh);
        }
        Phase::Forced => {
            st.after_charged = false;
            if let Act::Switch(to) = a0 {
                if st.tr[0].team[st.tr[0].active as usize].hp <= 0 {
                    st.tr[0].switch_to(specs, to, true);
                }
            }
            if let Act::Switch(to) = a1 {
                if st.tr[1].team[st.tr[1].active as usize].hp <= 0 {
                    st.tr[1].switch_to(specs, to, true);
                }
            }
        }
        Phase::Simul => apply_simul(st, specs, a0, a1, rng),
    }
}

/// Run DUCT / AlphaZero-hybrid MCTS from `root_state`, returning `(best_act_0, best_act_1, root_value_0)`.
/// What a search found at its root: each option of each side with its visits and side A's mean value.
pub struct RootStats {
    pub a: Vec<(Act, u32, f64)>,
    pub b: Vec<(Act, u32, f64)>,
}

pub fn mcts_search(
    root_state: &SimState3,
    specs: &[SpeciesSpec],
    iterations: u32,
    nn: Option<&ValueNet>,
    nn_alpha: f64,
    exploration: f64,
    rng: &mut Rng,
) -> (Act, Act, f64, f64) {
    mcts_search_root(root_state, specs, iterations, nn, nn_alpha, exploration, rng).0
}

/// `mcts_search` that also returns its root statistics (empty when the state is already over).
pub fn mcts_search_root(
    root_state: &SimState3,
    specs: &[SpeciesSpec],
    iterations: u32,
    nn: Option<&ValueNet>,
    nn_alpha: f64,
    exploration: f64,
    rng: &mut Rng,
) -> ((Act, Act, f64, f64), RootStats) {
    let mut base = *root_state;
    fast_forward(&mut base, specs);
    if base.is_terminal() {
        let (_, _, w0, r0) = base.eval_terminal();
        return ((Act::Fast, Act::Fast, r0, w0), RootStats { a: Vec::new(), b: Vec::new() });
    }
    let blind = BLIND_SHIELDS.with(|b| b.get());
    if blind && base.pending.is_some() {
        if let Some(out) = blind_shield_root(&base, specs, iterations, nn, nn_alpha, exploration, rng) {
            return out;
        }
    }

    let mut nodes = Vec::with_capacity((iterations as usize).min(4096) + 1);
    let mut pools: Vec<ShieldPool> = Vec::new();
    let use_policy = active_policy().is_some();
    let c_puct = C_PUCT.with(|c| c.get());
    nodes.push(make_node(&base, specs));
    let mut path: Vec<(u32, usize, usize)> = Vec::with_capacity(24);
    let mut win_sum = 0.0_f64;
    let mut val_sum = 0.0_f64;
    // ROOT_NASH: visits and value of each joint option at the root, by (A's index, B's index).
    let root_nash = ROOT_NASH.with(|r| r.get()) && nodes[0].phase == Phase::Simul;
    let mut joint = [[(0u32, 0.0f64); 6]; 6];

    for _ in 0..iterations {
        let mut st = base;
        path.clear();
        let mut nid: u32 = 0;
        let mut depth = 0u8;

        while !st.is_terminal() && depth < 16 {
            // Priors only for nodes the search comes back to (most leaves are visited once).
            if use_policy && !nodes[nid as usize].has_prior {
                attach_priors(&mut nodes[nid as usize], &st, specs);
            }
            let (phase, ia, ib, aa, ab, joint) = {
                let nd = &nodes[nid as usize];
                let (ia, ib) = match (nd.phase, nd.pool) {
                    // A blind defender picks from the statistics shared with the other moves the attacker could throw.
                    (Phase::Shield(0), p) if p != NO_POOL => {
                        let pl = &pools[p as usize];
                        (select_ucb(&pl.st, pl.visits, true, exploration, rng), 0)
                    }
                    (Phase::Shield(_), p) if p != NO_POOL => {
                        let pl = &pools[p as usize];
                        (0, select_ucb(&pl.st, pl.visits, false, exploration, rng))
                    }
                    _ if nd.has_prior => (
                        select_puct(&nd.sa[..nd.na as usize], &nd.pa, nd.visits, true, c_puct),
                        select_puct(&nd.sb[..nd.nb as usize], &nd.pb, nd.visits, false, c_puct),
                    ),
                    _ => (
                        select_ucb(&nd.sa[..nd.na as usize], nd.visits, true, exploration, rng),
                        select_ucb(&nd.sb[..nd.nb as usize], nd.visits, false, exploration, rng),
                    ),
                };
                let aa = nd.sa[ia].act;
                let ab = nd.sb[ib].act;
                (nd.phase, ia, ib, aa, ab, aa.code() * 9 + ab.code())
            };
            path.push((nid, ia, ib));
            step_node(&mut st, specs, phase, aa, ab, rng);
            fast_forward(&mut st, specs);
            if st.is_terminal() {
                break;
            }
            if let Some(child) = nodes[nid as usize].find_child(joint) {
                nid = child;
                depth += 1;
            } else {
                if nodes.len() < 16384 {
                    let cid = nodes.len() as u32;
                    let mut child = make_node(&st, specs);
                    if let (true, Phase::Shield(_), Some(ps)) = (blind, child.phase, st.pending) {
                        // The defender only knows that a charged move is coming: siblings that differ by the move share
                        // its shield statistics.
                        let key = blind_code(aa, ab, ps.attacker);
                        let parent = &mut nodes[nid as usize];
                        child.pool = match parent.pools.iter().find(|(k, _)| *k == key) {
                            Some(&(_, p)) => p,
                            None => {
                                let p = pools.len() as u32;
                                pools.push(ShieldPool::new());
                                parent.pools.push((key, p));
                                p
                            }
                        };
                    }
                    nodes.push(child);
                    nodes[nid as usize].children.push((joint, cid));
                }
                break;
            }
        }

        let (val, w0) = if st.is_terminal() {
            let (_, _, w, r) = st.eval_terminal();
            (r, w)
        } else if let Some(net) = nn {
            if nn_alpha >= 0.999 {
                let v = net.value(&st, specs);
                (v, v)
            } else {
                let v_nn = net.value(&st, specs);
                let (_, _, w_ro, r_ro) = play_fast_rollout(st, specs, rng, 0.22);
                (nn_alpha * v_nn + (1.0 - nn_alpha) * r_ro, w_ro)
            }
        } else {
            let (_, _, w_ro, r_ro) = play_fast_rollout(st, specs, rng, 0.22);
            (r_ro, w_ro)
        };

        win_sum += w0;
        val_sum += val;
        if let (true, Some(&(0, ia, ib))) = (root_nash, path.first()) {
            joint[ia][ib].0 += 1;
            joint[ia][ib].1 += val;
        }
        for &(pn, ia, ib) in &path {
            let nd = &mut nodes[pn as usize];
            nd.visits += 1;
            nd.sa[ia].n += 1;
            nd.sa[ia].w += val;
            nd.sb[ib].n += 1;
            nd.sb[ib].w += val;
            if nd.pool != NO_POOL {
                let k = if nd.phase == Phase::Shield(0) { ia } else { ib };
                let pl = &mut pools[nd.pool as usize];
                pl.visits += 1;
                pl.st[k].n += 1;
                pl.st[k].w += val;
            }
        }
    }

    let root = &nodes[0];
    let opts = |v: &[ActStat]| v.iter().map(|s| (s.act, s.n as u64)).collect::<Vec<_>>();
    let mut best_a = pick_option(&opts(&root.sa[..root.na as usize]), rng);
    let mut best_b = pick_option(&opts(&root.sb[..root.nb as usize]), rng);
    if root_nash && (root.na > 1 || root.nb > 1) {
        // The options each side really considered (at least 2 % of the simulations, the most visited always).
        let keep = |v: &[ActStat]| {
            let top = v.iter().map(|s| s.n).max().unwrap_or(0);
            (0..v.len()).filter(|&i| v[i].n == top || v[i].n as f64 >= 0.02 * iterations as f64).collect::<Vec<_>>()
        };
        let (ra, rb) = (keep(&root.sa[..root.na as usize]), keep(&root.sb[..root.nb as usize]));
        let mean = |s: &ActStat| s.w / s.n.max(1) as f64;
        // A pair seldom tried borrows the average of the two options' own values.
        let payoff: Vec<Vec<f64>> = ra
            .iter()
            .map(|&i| {
                rb.iter()
                    .map(|&j| {
                        let (n, w) = joint[i][j];
                        if n >= 4 { w / n as f64 } else { 0.5 * (mean(&root.sa[i]) + mean(&root.sb[j])) }
                    })
                    .collect()
            })
            .collect();
        let (p, q, _) = solve_nash_matrix(&payoff, 2000);
        let acts_a: Vec<Act> = ra.iter().map(|&i| root.sa[i].act).collect();
        let acts_b: Vec<Act> = rb.iter().map(|&j| root.sb[j].act).collect();
        best_a = draw_mix(&acts_a, &p, rng);
        best_b = draw_mix(&acts_b, &q, rng);
    }
    let it = iterations.max(1) as f64;
    let stats = |v: &[ActStat]| v.iter().map(|s| (s.act, s.n, s.w / s.n.max(1) as f64)).collect::<Vec<_>>();
    let rs = RootStats { a: stats(&root.sa[..root.na as usize]), b: stats(&root.sb[..root.nb as usize]) };
    ((best_a, best_b, val_sum / it, win_sum / it), rs)
}

/// A real shield prompt, decided without knowing which charged move is coming. For every move the attacker could
/// afford, and with or without a shield, a search values the position after the move lands; the defender then plays
/// its equilibrium of that small game (the attacker picks the move, the defender the shield), so a cheap bait and a
/// nuke are weighed the way a player would. `None` when the attacker could only afford one move (nothing to hide).
fn blind_shield_root(
    base: &SimState3,
    specs: &[SpeciesSpec],
    iterations: u32,
    nn: Option<&ValueNet>,
    nn_alpha: f64,
    exploration: f64,
    rng: &mut Rng,
) -> Option<((Act, Act, f64, f64), RootStats)> {
    let ps = base.pending?;
    let atk = ps.attacker as usize;
    let a = base.tr[atk].team[base.tr[atk].active as usize];
    let moves: Vec<MoveSpec> = a.cur_charged(&specs[a.spec_idx as usize]).iter().filter(|m| m.energy <= ps.energy_before).copied().collect();
    if moves.len() < 2 || iterations < 16 {
        return None;
    }
    let per = (iterations / (2 * moves.len() as u32)).max(8);
    // Side A's value of each (attacker move, shield) pair.
    let mut val = vec![[0.0_f64; 2]; moves.len()];
    for (i, mv) in moves.iter().enumerate() {
        for (j, use_shield) in [true, false].into_iter().enumerate() {
            let mut st = *base;
            st.pending = Some(PendingShield { mv: *mv, ..ps });
            resolve_pending(&mut st, specs, use_shield);
            fast_forward(&mut st, specs);
            val[i][j] = if st.is_terminal() {
                st.eval_terminal().3
            } else {
                mcts_search_root(&st, specs, per, nn, nn_alpha, exploration, rng).0 .2
            };
        }
    }
    // Rows: the attacker's moves (it maximizes its own value); columns: shield or not.
    let payoff: Vec<Vec<f64>> = val.iter().map(|r| r.iter().map(|&v| if atk == 0 { v } else { 1.0 - v }).collect()).collect();
    let (_, q, v_atk) = solve_nash_matrix(&payoff, 2000);
    let shield = rng.f64() < q[0];
    let v_a = if atk == 0 { v_atk } else { 1.0 - v_atk };
    let def_act = Act::Shield(shield);
    let it = iterations as f64;
    let def_stats = vec![
        (Act::Shield(true), (q[0] * it).round() as u32, (0..moves.len()).map(|i| val[i][0]).sum::<f64>() / moves.len() as f64),
        (Act::Shield(false), (q[1] * it).round() as u32, (0..moves.len()).map(|i| val[i][1]).sum::<f64>() / moves.len() as f64),
    ];
    let atk_stats = vec![(Act::Fast, iterations, v_a)];
    let (a0, a1, rs) = if ps.defender == 0 {
        (def_act, Act::Fast, RootStats { a: def_stats, b: atk_stats })
    } else {
        (Act::Fast, def_act, RootStats { a: atk_stats, b: def_stats })
    };
    Some(((a0, a1, v_a, v_a), rs))
}

/// Play one full AlphaZero self-play game using DUCT/PUCT at every decision node, returning
/// `(features, blended_target_reward)` training positions sampled across the game.
pub fn self_play_game(
    specs: &[SpeciesSpec],
    team_a: [usize; 3],
    team_b: [usize; 3],
    iters_per_move: u32,
    nn: Option<&ValueNet>,
    nn_alpha: f64,
    rng: &mut Rng,
) -> Vec<([f32; N_FEATURES], f32)> {
    let mut st = SimState3::new(specs, team_a, team_b, [2, 2]);
    let mut trace: Vec<([f32; N_FEATURES], f64)> = Vec::with_capacity(32);
    fast_forward(&mut st, specs);

    let mut plies = 0u16;
    while !st.is_terminal() && plies < 90 {
        let (a0, a1, root_val, _) = mcts_search(&st, specs, iters_per_move, nn, nn_alpha, 0.95, rng);
        // Record every simultaneous/shield/forced state with its MCTS search value.
        if st.pending.is_none() || plies % 2 == 0 {
            trace.push((encode_state(&st, specs), root_val));
        }
        let phase = if let Some(ps) = st.pending {
            Phase::Shield(ps.defender)
        } else if st.tr[0].team[st.tr[0].active as usize].hp <= 0 || st.tr[1].team[st.tr[1].active as usize].hp <= 0 {
            Phase::Forced
        } else {
            Phase::Simul
        };
        // Slight early-game temperature (`12%`) for diverse opening exploration!
        let (m0, m1) = if plies < 4 && phase == Phase::Simul && rng.f64() < 0.12 {
            let (l0, n0) = legal_turn_actions(&st, specs, 0);
            let (l1, n1) = legal_turn_actions(&st, specs, 1);
            (l0[rng.usize(n0)], l1[rng.usize(n1)])
        } else {
            (a0, a1)
        };
        step_node(&mut st, specs, phase, m0, m1, rng);
        fast_forward(&mut st, specs);
        plies += 1;
    }

    let (_, _, _, z) = if st.is_terminal() {
        st.eval_terminal()
    } else {
        play_fast_rollout(st, specs, rng, 0.0)
    };
    // TD(λ)-style target: 70 % true terminal outcome + 30 % MCTS root value (dramatically lowers variance!).
    trace
        .into_iter()
        .map(|(feat, rv)| (feat, (0.70 * z + 0.30 * rv) as f32))
        .collect()
}

/// Play a head-to-head Arena Gate match between Agent 0 and Agent 1 (each running its own independent MCTS).
pub fn arena_game(
    specs: &[SpeciesSpec],
    team_a: [usize; 3],
    team_b: [usize; 3],
    iters: u32,
    nn0: Option<&ValueNet>,
    alpha0: f64,
    nn1: Option<&ValueNet>,
    alpha1: f64,
    rng: &mut Rng,
) -> (i8, i32) {
    arena_game_iters(specs, team_a, team_b, [iters, iters], nn0, alpha0, nn1, alpha1, rng)
}

/// `arena_game` with each side's own number of iterations (to compare nets at equal thinking time).
#[allow(clippy::too_many_arguments)]
pub fn arena_game_iters(
    specs: &[SpeciesSpec],
    team_a: [usize; 3],
    team_b: [usize; 3],
    iters: [u32; 2],
    nn0: Option<&ValueNet>,
    alpha0: f64,
    nn1: Option<&ValueNet>,
    alpha1: f64,
    rng: &mut Rng,
) -> (i8, i32) {
    let mut st = SimState3::new(specs, team_a, team_b, [2, 2]);
    fast_forward(&mut st, specs);
    let mut plies = 0u16;
    while !st.is_terminal() && plies < 100 {
        let (a0, _, _, _) = mcts_search(&st, specs, iters[0], nn0, alpha0, 0.90, rng);
        let (_, a1, _, _) = mcts_search(&st, specs, iters[1], nn1, alpha1, 0.90, rng);
        let phase = if let Some(ps) = st.pending {
            Phase::Shield(ps.defender)
        } else if st.tr[0].team[st.tr[0].active as usize].hp <= 0 || st.tr[1].team[st.tr[1].active as usize].hp <= 0 {
            Phase::Forced
        } else {
            Phase::Simul
        };
        step_node(&mut st, specs, phase, a0, a1, rng);
        fast_forward(&mut st, specs);
        plies += 1;
    }
    let (w, r0, _, _) = if st.is_terminal() {
        st.eval_terminal()
    } else {
        play_fast_rollout(st, specs, rng, 0.0)
    };
    (w, r0)
}

/// One game where both sides play the move a shared DUCT search finds best at every decision (no exploration noise):
/// the strongest affordable policy for measuring a meta. Returns `(winner, rating_0)`.
/// Plays one decision of both sides on `st`: a shield prompt, a forced swap after a faint, or a simultaneous turn.
pub fn step_state(st: &mut SimState3, specs: &[SpeciesSpec], a0: Act, a1: Act, rng: &mut Rng) {
    let phase = if let Some(ps) = st.pending {
        Phase::Shield(ps.defender)
    } else if st.tr[0].team[st.tr[0].active as usize].hp <= 0 || st.tr[1].team[st.tr[1].active as usize].hp <= 0 {
        Phase::Forced
    } else {
        Phase::Simul
    };
    step_node(st, specs, phase, a0, a1, rng);
}

pub fn mcts_match(
    specs: &[SpeciesSpec],
    team_a: [usize; 3],
    team_b: [usize; 3],
    iters: u32,
    nn: Option<&ValueNet>,
    alpha: f64,
    rng: &mut Rng,
) -> (i8, i32) {
    let mut st = SimState3::new(specs, team_a, team_b, [2, 2]);
    fast_forward(&mut st, specs);
    let mut plies = 0u16;
    while !st.is_terminal() && plies < 100 {
        let (a0, a1, _, _) = mcts_search(&st, specs, iters, nn, alpha, 0.90, rng);
        step_state(&mut st, specs, a0, a1, rng);
        fast_forward(&mut st, specs);
        plies += 1;
    }
    let (w, r0, _, _) = if st.is_terminal() { st.eval_terminal() } else { play_fast_rollout(st, specs, rng, 0.0) };
    (w, r0)
}

/// Exact Regret-Matching Nash equilibrium solver for any `M × N` zero-sum payoff matrix (e.g. Show 6 `20×20` trios!).
/// Returns `(prob_row, prob_col, expected_value)`.
pub fn solve_nash_matrix(payoff: &[Vec<f64>], steps: usize) -> (Vec<f64>, Vec<f64>, f64) {
    let m = payoff.len();
    let n = payoff[0].len();
    let mut reg_r = vec![0.0_f64; m];
    let mut reg_c = vec![0.0_f64; n];
    let mut sum_r = vec![0.0_f64; m];
    let mut sum_c = vec![0.0_f64; n];
    let mut p = vec![1.0 / m as f64; m];
    let mut q = vec![1.0 / n as f64; n];

    for _ in 0..steps {
        let sr: f64 = reg_r.iter().map(|&x| x.max(0.0)).sum();
        if sr > 0.0 {
            for i in 0..m {
                p[i] = reg_r[i].max(0.0) / sr;
            }
        } else {
            p.fill(1.0 / m as f64);
        }
        let sc: f64 = reg_c.iter().map(|&x| x.max(0.0)).sum();
        if sc > 0.0 {
            for j in 0..n {
                q[j] = reg_c[j].max(0.0) / sc;
            }
        } else {
            q.fill(1.0 / n as f64);
        }
        for i in 0..m {
            sum_r[i] += p[i];
        }
        for j in 0..n {
            sum_c[j] += q[j];
        }
        let mut ev_r = vec![0.0_f64; m];
        let mut v = 0.0_f64;
        for i in 0..m {
            let mut s = 0.0;
            for j in 0..n {
                s += payoff[i][j] * q[j];
            }
            ev_r[i] = s;
            v += p[i] * s;
        }
        for i in 0..m {
            reg_r[i] += ev_r[i] - v;
        }
        for j in 0..n {
            let mut s = 0.0;
            for i in 0..m {
                s += p[i] * payoff[i][j];
            }
            reg_c[j] += v - s; // Column player minimizes payoff!
        }
    }

    let tr: f64 = sum_r.iter().sum::<f64>().max(1e-12);
    let tc: f64 = sum_c.iter().sum::<f64>().max(1e-12);
    for x in &mut sum_r {
        *x /= tr;
    }
    for x in &mut sum_c {
        *x /= tc;
    }
    let mut val = 0.0;
    for i in 0..m {
        for j in 0..n {
            val += sum_r[i] * sum_c[j] * payoff[i][j];
        }
    }
    (sum_r, sum_c, val)
}

#[cfg(test)]
mod blind_shield_tests {
    use super::*;
    use crate::loader::parse_league;

    /// At a bait (the cheaper of two affordable charged moves), a defender that sees the move rarely shields it; a
    /// blind one cannot tell it from the nuke and shields it more often. Needs `pnpm rust:prep`; skipped without it.
    #[test]
    fn blind_defenders_can_be_baited() {
        let path = std::env::temp_dir().join("mydexpogo-pvp-rust/league-1500.tsv");
        let Ok(txt) = std::fs::read_to_string(path) else { return };
        let specs: Vec<SpeciesSpec> = parse_league(&txt).into_iter().map(|m| m.spec).collect();
        let mut rng = Rng::new(17);
        let (mut peek_sh, mut blind_sh, mut n) = (0u32, 0u32, 0u32);
        for _ in 0..400 {
            let pick = |rng: &mut Rng| [rng.usize(60), 60 + rng.usize(60), 120 + rng.usize(60)];
            let mut st = SimState3::new(&specs, pick(&mut rng), pick(&mut rng), [2, 2]);
            fast_forward(&mut st, &specs);
            let a = st.tr[0].team[0];
            let ch = a.cur_charged(&specs[a.spec_idx as usize]);
            if ch.len() < 2 || ch[0].energy == ch[1].energy {
                continue;
            }
            let (bait, nuke) = if ch[0].energy < ch[1].energy { (ch[0], ch[1]) } else { (ch[1], ch[0]) };
            st.tr[0].team[0].energy = nuke.energy.max(bait.energy);
            st.pending = Some(PendingShield {
                attacker: 0,
                defender: 1,
                mv: bait,
                energy_before: st.tr[0].team[0].energy,
                cmp: false,
                has_queued: false,
                queued_mv: MoveSpec::default(),
            });
            n += 1;
            for (blind, count) in [(false, &mut peek_sh), (true, &mut blind_sh)] {
                BLIND_SHIELDS.with(|b| b.set(blind));
                let (_, a1, _, _) = mcts_search(&st, &specs, 256, None, 0.0, 0.9, &mut rng);
                if a1 == Act::Shield(true) {
                    *count += 1;
                }
            }
        }
        BLIND_SHIELDS.with(|b| b.set(true));
        println!("bait prompts {n}: shielded by a defender that sees the move {peek_sh}, by a blind one {blind_sh}");
        assert!(n >= 50 && blind_sh > peek_sh, "a blind defender should fall for more baits");
    }
}
