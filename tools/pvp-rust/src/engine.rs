//! Stack-allocated, zero-heap-allocation Pokémon GO PvP battle engine mirroring
//! `packages/shared/src/battle.ts` & `battleTeam.ts` bit-for-bit (incl. all 5 form changes).
use std::cmp::Ordering;
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering as AtomOrd};

/// Buff application mode matching `BuffMode` in `packages/shared/src/battle.ts`:
/// 0 = guaranteed (buff_chance >= 1.0 only, default for deterministic 1v1 & parity),
/// 1 = random (real Pokémon GO rules: roll probabilistic buffs < 1.0),
/// 2 = always (any buff_chance > 0 applies),
/// 3 = never (no stat stage buffs/debuffs from charged moves).
pub static BUFF_MODE: AtomicU8 = AtomicU8::new(0);

#[inline(always)]
pub fn buff_mode() -> u8 {
    BUFF_MODE.load(AtomOrd::Relaxed)
}

#[inline(always)]
pub fn set_buff_mode(mode: u8) {
    BUFF_MODE.store(mode.min(3), AtomOrd::Relaxed);
}

static NEXT_BUFF_THREAD_SEED: AtomicU64 = AtomicU64::new(1);

thread_local! {
    static BUFF_RNG: std::cell::Cell<u64> = std::cell::Cell::new(
        NEXT_BUFF_THREAD_SEED.fetch_add(1, AtomOrd::Relaxed).wrapping_mul(0x9e37_79b9_7f4a_7c15)
    );
}

/// Seed the per-thread probabilistic-buff RNG (used by WASM for deterministic replay when `BUFF_MODE == 1`).
#[allow(dead_code)]
#[inline(always)]
pub fn seed_buff_rng(seed: u64) {
    BUFF_RNG.with(|c| c.set(seed.wrapping_add(0x9e37_79b9_7f4a_7c15)));
}

#[inline(always)]
fn next_buff_roll() -> f64 {
    BUFF_RNG.with(|c| {
        let s = c.get().wrapping_add(0x9e37_79b9_7f4a_7c15);
        c.set(s);
        let mut z = s;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^= z >> 31;
        (z >> 11) as f64 * (1.0 / ((1u64 << 53) as f64))
    })
}

use crate::types::{
    clamp_stage, cmp_tie_coin, gm_effectiveness, stage_mult, CHARGED_ANIM_SWITCH_TICKS, CMP_TIE_SEED,
    GM_BONUS, GM_STAB, MAX_BATTLE_TURNS, SWITCH_COOLDOWN_TURNS,
};

#[derive(Clone, Copy)]
pub struct MoveSpec {
    pub move_type: i8,
    pub power: f64,
    pub energy: i32,
    pub energy_gain: i32,
    pub turns: u8,
    pub self_atk: i8,
    pub self_def: i8,
    pub opp_atk: i8,
    pub opp_def: i8,
    pub buff_chance: f64,
    pub is_gulp_arm: bool,
    /// A Super Mega's "+" move: damage multiplier by Mega Level (1.0 for every other move).
    pub mega_mult: f64,
    /// Which move this is (hash of its id; 0 = unknown): a revealed move is matched against guessed movesets by it.
    pub uid: u32,
}

impl Default for MoveSpec {
    fn default() -> Self {
        MoveSpec {
            move_type: 0,
            power: 0.0,
            energy: 0,
            energy_gain: 0,
            turns: 0,
            self_atk: 0,
            self_def: 0,
            opp_atk: 0,
            opp_def: 0,
            buff_chance: 0.0,
            is_gulp_arm: false,
            mega_mult: 1.0,
            uid: 0,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum FormKind {
    None,
    Mimikyu,
    Cramorant,
    Aegislash,
    Morpeko,
    Minior,
}

#[derive(Clone, Copy)]
pub struct SpeciesSpec {
    pub types: [i8; 2],
    pub atk: f64,
    pub def: f64,
    pub cmp_atk: f64,
    pub hp: i32,
    pub fast: MoveSpec,
    pub charged: [MoveSpec; 3],
    pub n_charged: u8,
    pub form_kind: FormKind,
    pub alt_atk: f64,
    pub alt_def: f64,
    pub alt_cmp_atk: f64,
    pub alt_fast: MoveSpec,
    pub alt_charged: [MoveSpec; 3],
}

#[derive(Clone, Copy)]
pub struct SideState {
    pub spec_idx: u16,
    pub hp: i32,
    pub hp_max: i32,
    pub energy: i32,
    pub shields: u8,
    pub atk_stage: i8,
    pub def_stage: i8,
    pub busy: u8,
    pub shields_used: u8,
    pub form_state: u8,
    pub disguise_broken: bool,
    pub optimal: bool,
}

impl SideState {
    #[inline]
    pub fn new(spec_idx: u16, spec: &SpeciesSpec, shields: u8, optimal: bool) -> Self {
        let form_state = if spec.form_kind == FormKind::Minior { 1 } else { 0 };
        let hp_max = spec.hp.max(1);
        Self {
            spec_idx,
            hp: hp_max,
            hp_max,
            energy: 0,
            shields: shields.min(2),
            atk_stage: 0,
            def_stage: 0,
            busy: 0,
            shields_used: 0,
            form_state,
            disguise_broken: false,
            optimal,
        }
    }

    #[inline(always)]
    pub fn cur_atk(&self, sp: &SpeciesSpec) -> f64 {
        match sp.form_kind {
            FormKind::Aegislash | FormKind::Minior if self.form_state == 1 => sp.alt_atk,
            _ => sp.atk,
        }
    }

    #[inline(always)]
    pub fn cur_def(&self, sp: &SpeciesSpec) -> f64 {
        match sp.form_kind {
            FormKind::Aegislash | FormKind::Minior if self.form_state == 1 => sp.alt_def,
            _ => sp.def,
        }
    }

    #[inline(always)]
    pub fn cur_cmp_atk(&self, sp: &SpeciesSpec) -> f64 {
        match sp.form_kind {
            FormKind::Aegislash | FormKind::Minior if self.form_state == 1 => sp.alt_cmp_atk,
            _ => sp.cmp_atk,
        }
    }

    #[inline(always)]
    pub fn cur_fast<'a>(&self, sp: &'a SpeciesSpec) -> &'a MoveSpec {
        if sp.form_kind == FormKind::Aegislash && self.form_state == 1 {
            &sp.alt_fast
        } else {
            &sp.fast
        }
    }

    #[inline(always)]
    pub fn cur_charged<'a>(&self, sp: &'a SpeciesSpec) -> &'a [MoveSpec] {
        let n = sp.n_charged as usize;
        if sp.form_kind == FormKind::Morpeko && self.form_state == 1 {
            &sp.alt_charged[..n]
        } else {
            &sp.charged[..n]
        }
    }

    #[inline(always)]
    pub fn has_disguise(&self, sp: &SpeciesSpec) -> bool {
        sp.form_kind == FormKind::Mimikyu && self.form_state == 0
    }

    #[inline(always)]
    pub fn is_gulp_armed(&self, sp: &SpeciesSpec) -> bool {
        sp.form_kind == FormKind::Cramorant && (self.form_state == 1 || self.form_state == 2)
    }

    #[inline(always)]
    pub fn check_hp_form_change(&mut self, sp: &SpeciesSpec) {
        if sp.form_kind == FormKind::Minior
            && self.form_state == 1
            && self.hp > 0
            && (self.hp as f64) / (self.hp_max as f64) < 0.5
        {
            self.form_state = 0;
        }
    }

    #[inline(always)]
    pub fn reset_on_switch(&mut self, sp: &SpeciesSpec) {
        self.atk_stage = 0;
        self.def_stage = if self.disguise_broken { -1 } else { 0 };
        match sp.form_kind {
            FormKind::Aegislash | FormKind::Morpeko | FormKind::Cramorant => self.form_state = 0,
            _ => {}
        }
        self.busy = 0;
    }
}

/// Exact mirror of `damage()` in `packages/shared/src/battle.ts`.
#[inline(always)]
pub fn damage(
    atk: &SideState,
    atk_sp: &SpeciesSpec,
    def: &SideState,
    def_sp: &SpeciesSpec,
    mv: &MoveSpec,
    charge_mult: f64,
) -> i32 {
    let mut base_atk = atk.cur_atk(atk_sp);
    if mv.energy > 0 && atk_sp.form_kind == FormKind::Aegislash && atk.form_state == 0 {
        base_atk = atk_sp.alt_atk;
    }
    let stab = if atk_sp.types[0] == mv.move_type || atk_sp.types[1] == mv.move_type {
        GM_STAB
    } else {
        1.0
    };
    let ratio = (base_atk * stage_mult(atk.atk_stage)) / (def.cur_def(def_sp) * stage_mult(def.def_stage));
    let eff = gm_effectiveness(mv.move_type, def_sp.types);
    let mult = if mv.energy > 0 { charge_mult.clamp(0.25, 1.0) } else { 1.0 };
    (mv.power * stab * ratio * eff * mult * mv.mega_mult * 0.5 * GM_BONUS).floor() as i32 + 1
}

/// Direct raw damage matching `damage(fighter, 0, opp, 0, mv)` before `initSide` (`battle_start`).
pub fn preview_damage(atk_sp: &SpeciesSpec, def_sp: &SpeciesSpec, mv: &MoveSpec) -> i32 {
    let mut base_atk = atk_sp.atk;
    if mv.energy > 0 && atk_sp.form_kind == FormKind::Aegislash {
        base_atk = atk_sp.alt_atk;
    }
    let stab = if atk_sp.types[0] == mv.move_type || atk_sp.types[1] == mv.move_type {
        GM_STAB
    } else {
        1.0
    };
    let ratio = base_atk / def_sp.def;
    let eff = gm_effectiveness(mv.move_type, def_sp.types);
    (mv.power * stab * ratio * eff * mv.mega_mult * 0.5 * GM_BONUS).floor() as i32 + 1
}

#[inline(always)]
pub fn buff_score(mv: &MoveSpec, est_turns_left: f64) -> (f64, bool, bool) {
    let has_any = mv.self_atk != 0 || mv.self_def != 0 || mv.opp_atk != 0 || mv.opp_def != 0;
    if !has_any || mv.buff_chance < 1.0 {
        return (0.0, false, false);
    }
    let sa = mv.self_atk as f64;
    let sd = mv.self_def as f64;
    let oa = mv.opp_atk as f64;
    let od = mv.opp_def as f64;
    let horizon = (est_turns_left / 45.0).min(1.0);
    let net = (sa * 18.0 + sd * 16.0 - oa * 16.0 - od * 18.0) * horizon;
    let is_self_debuff = mv.self_atk < 0 || mv.self_def < 0;
    let is_utility = mv.self_atk > 0 || mv.self_def > 0 || mv.opp_atk < 0 || mv.opp_def < 0;
    (net, is_self_debuff, is_utility)
}

#[inline(always)]
fn charged_score(
    me: &SideState,
    me_sp: &SpeciesSpec,
    op: &SideState,
    op_sp: &SpeciesSpec,
    mv: &MoveSpec,
    est_turns_left: f64,
) -> f64 {
    let hit = damage(me, me_sp, op, op_sp, mv, 1.0) as f64;
    let effective_hit = if op.shields == 0 {
        hit.min((op.hp as f64) * 1.12)
    } else {
        hit
    };
    let (net, _, _) = buff_score(mv, est_turns_left);
    let gulp_bonus = if me_sp.form_kind == FormKind::Cramorant && me.form_state == 0 && mv.is_gulp_arm {
        ((op.hp_max as f64) * 0.15 + 10.0 + 0.5).floor()
    } else {
        0.0
    };
    (effective_hit + net + gulp_bonus) / (mv.energy.max(1) as f64)
}

#[inline(always)]
fn predict_busy_after(mut op_busy: u8, op_fast_turns: u8, dt: u8) -> u8 {
    for _ in 0..dt {
        if op_busy == 0 {
            op_busy = op_fast_turns;
        }
        op_busy -= 1;
    }
    op_busy
}

/// Exact mirror of `decideShield()` in `packages/shared/src/battle.ts`.
pub fn decide_shield(
    def: &SideState,
    def_sp: &SpeciesSpec,
    atk: &SideState,
    atk_sp: &SpeciesSpec,
    incoming: &MoveSpec,
    atk_energy_before: i32,
) -> bool {
    if def.shields == 0 {
        return false;
    }
    let actual_hit = damage(atk, atk_sp, def, def_sp, incoming, 1.0) as f64;
    let op_fast_dmg = damage(atk, atk_sp, def, def_sp, atk.cur_fast(atk_sp), 1.0) as f64;
    let my_fast_dmg = damage(def, def_sp, atk, atk_sp, def.cur_fast(def_sp), 1.0) as f64;

    let mut max_threat = 0.0_f64;
    let mut any_aff = false;
    for m in atk.cur_charged(atk_sp) {
        if m.energy <= atk_energy_before {
            any_aff = true;
            let d = damage(atk, atk_sp, def, def_sp, m, 1.0) as f64;
            if d > max_threat {
                max_threat = d;
            }
        }
    }
    if !any_aff {
        max_threat = actual_hit;
    }

    let perceived = if def.optimal { max_threat } else { actual_hit };

    let mut my_cheapest = 100i32;
    for m in def.cur_charged(def_sp) {
        if m.energy < my_cheapest {
            my_cheapest = m.energy;
        }
    }
    let can_retaliate = def.energy >= my_cheapest || my_fast_dmg >= atk.hp as f64;
    let survives_one_fast = (def.hp as f64) - 1.0 > op_fast_dmg;
    if (def.hp as f64) <= op_fast_dmg + 1.0 && !can_retaliate && def.shields == 1 {
        return false;
    }

    if perceived >= def.hp as f64 {
        return survives_one_fast || can_retaliate;
    }

    if def_sp.form_kind == FormKind::Aegislash && def.form_state == 0 && perceived * 2.0 < def.hp as f64 {
        return false;
    }
    // Minior with its shell (Meteor) saves shields for its fragile Core form (as PvPoke does; mirrors battle.ts).
    if form_rules() && def_sp.form_kind == FormKind::Minior && def.form_state == 1 && perceived * 2.0 < def.hp as f64 {
        return false;
    }
    if def.is_gulp_armed(def_sp) && perceived * 2.2 < def.hp as f64 {
        return false;
    }

    if !def.optimal {
        let share = if def.shields >= 2 { 0.2 } else { 0.26 };
        return perceived >= (def.hp as f64) * share || perceived >= (def.hp_max as f64) * 0.24;
    }

    let hits_to_finish = ((atk.hp as f64) / my_fast_dmg).ceil();
    let fast_turns_to_finish = hits_to_finish * (def.cur_fast(def_sp).turns as f64);
    let hp_after = (def.hp as f64) - perceived;
    let op_ft = atk.cur_fast(atk_sp).turns.max(1) as f64;
    if hp_after > op_fast_dmg * (fast_turns_to_finish / op_ft).ceil() + 8.0 && hits_to_finish <= 2.0 {
        return false;
    }

    let rem_thr = if def.shields >= 2 { 0.34 } else { 0.42 };
    let max_thr = if def.shields >= 2 { 0.26 } else { 0.34 };
    if perceived >= (def.hp as f64) * rem_thr || perceived >= (def.hp_max as f64) * max_thr {
        return true;
    }

    let op_turns_ko_after = (hp_after / op_fast_dmg).ceil() * (atk.cur_fast(atk_sp).turns as f64);
    let my_turns_ko = ((atk.hp as f64) / my_fast_dmg).ceil() * (def.cur_fast(def_sp).turns as f64);
    if perceived >= (def.hp_max as f64) * 0.2
        && op_turns_ko_after < my_turns_ko
        && (def.energy as f64) >= (my_cheapest as f64) * 0.65
    {
        return true;
    }
    false
}

thread_local! {
    /// The simple AI's form-specific timing rules taken from PvPoke on 2026-12-10 (Aegislash builds energy in Shield
    /// form, Minior waits for the Core forms, energy is stacked against an armed Cramorant). On by default; `duel-ref`
    /// turns them off to check them against the strong bot.
    pub static FORM_RULES: std::cell::Cell<bool> = const { std::cell::Cell::new(true) };
}

#[inline]
fn form_rules() -> bool {
    FORM_RULES.with(|f| f.get())
}

/// Exact mirror of `decideChargedMove()` in `packages/shared/src/battle.ts` (for 1v1 parity & straight/optimal).
pub fn decide_charged_move(
    me: &SideState,
    me_sp: &SpeciesSpec,
    op: &SideState,
    op_sp: &SpeciesSpec,
) -> Option<usize> {
    let charged = me.cur_charged(me_sp);
    let n = charged.len();
    let mut usable = [0usize; 3];
    let mut nu = 0usize;
    for (i, m) in charged.iter().enumerate() {
        if m.energy <= me.energy {
            usable[nu] = i;
            nu += 1;
        }
    }
    if nu == 0 {
        return None;
    }

    let my_fast = me.cur_fast(me_sp);
    let op_fast = op.cur_fast(op_sp);

    // Aegislash in Shield form builds energy to nearly full before it throws (then two charged moves back to back), so
    // it spends as little time as possible in its fragile Blade form; unless its best charged move knocks out now. As
    // PvPoke does (ActionLogic.js); mirrors battle.ts.
    if form_rules() && me_sp.form_kind == FormKind::Aegislash && me.form_state == 0 && (me.energy as f64) < 100.0 - my_fast.energy_gain as f64 / 2.0 {
        let best = charged.iter().map(|m| damage(me, me_sp, op, op_sp, m, 1.0)).max().unwrap_or(0);
        if best < op.hp {
            return None;
        }
    }
    let fast_dmg = damage(me, me_sp, op, op_sp, my_fast, 1.0);
    let op_fast_dmg = damage(op, op_sp, me, me_sp, op_fast, 1.0);
    let my_ft = my_fast.turns.max(1);
    let op_ft = op_fast.turns.max(1);

    let my_fast_hits_ko = ((op.hp as f64) / (fast_dmg as f64)).ceil();
    let my_fast_turns_ko = my_fast_hits_ko * (my_ft as f64);
    let op_fast_turns_ko = ((me.hp as f64) / (op_fast_dmg as f64)).ceil() * (op_ft as f64);
    let est_turns_left = my_fast_turns_ko.min(op_fast_turns_ko);

    let op_charged = op.cur_charged(op_sp);
    let mut op_min_cost = 100i32;
    let mut op_max_aff = 0i32;
    for m in op_charged {
        if m.energy < op_min_cost {
            op_min_cost = m.energy;
        }
        if m.energy <= op.energy {
            let d = damage(op, op_sp, me, me_sp, m, 1.0);
            if d > op_max_aff {
                op_max_aff = d;
            }
        }
    }
    let op_can_throw = op.energy >= op_min_cost;
    let in_danger = op_fast_dmg >= me.hp
        || (op_can_throw && op_max_aff >= me.hp && me.shields == 0)
        || (op.busy == 1 && op_fast_dmg >= me.hp);

    if fast_dmg >= op.hp && op_fast_dmg < me.hp && !(op_can_throw && op_max_aff >= me.hp && me.shields == 0) {
        return None;
    }

    if me.optimal
        && !op_can_throw
        && my_fast_hits_ko <= 3.0
        && my_fast_turns_ko < op_fast_turns_ko - (op_ft as f64)
    {
        let op_fasts_before = (my_fast_turns_ko / (op_ft as f64)).floor();
        let op_e_at_ko = (op.energy as f64) + op_fasts_before * (op_fast.energy_gain as f64);
        let hp_lost = op_fasts_before * (op_fast_dmg as f64);
        let will_overcap = (me.energy as f64) + my_fast_hits_ko * (my_fast.energy_gain as f64) > 100.0;
        if op_e_at_ko < (op_min_cost as f64)
            && hp_lost < (me.hp_max as f64) * 0.28
            && hp_lost < (me.hp - op_fast_dmg) as f64
            && !will_overcap
        {
            return None;
        }
    }

    let mut by_dmg = usable;
    by_dmg[..nu].sort_by(|&x, &y| {
        damage(me, me_sp, op, op_sp, &charged[y], 1.0).cmp(&damage(me, me_sp, op, op_sp, &charged[x], 1.0))
    });
    let mut by_score = usable;
    by_score[..nu].sort_by(|&x, &y| {
        let sy = charged_score(me, me_sp, op, op_sp, &charged[y], est_turns_left);
        let sx = charged_score(me, me_sp, op, op_sp, &charged[x], est_turns_left);
        sy.partial_cmp(&sx).unwrap_or(Ordering::Equal)
    });

    if in_danger {
        if op.shields == 0 {
            let mut best_l: Option<usize> = None;
            for &i in &usable[..nu] {
                if damage(me, me_sp, op, op_sp, &charged[i], 1.0) >= op.hp {
                    if best_l.map_or(true, |b| charged[i].energy < charged[b].energy) {
                        best_l = Some(i);
                    }
                }
            }
            if best_l.is_some() {
                return best_l;
            }
        }
        return Some(if op.shields > 0 { by_score[0] } else { by_dmg[0] });
    }

    let op_has_disguise = op.has_disguise(op_sp);
    if op.shields == 0 && !op_has_disguise {
        let mut best_l: Option<usize> = None;
        for &i in &usable[..nu] {
            if damage(me, me_sp, op, op_sp, &charged[i], 1.0) >= op.hp {
                if best_l.map_or(true, |b| charged[i].energy < charged[b].energy) {
                    best_l = Some(i);
                }
            }
        }
        if best_l.is_some() {
            return best_l;
        }
    }

    // Form-specific timing, as PvPoke does (mirrors battle.ts): Minior with its shell waits for the Core forms (its
    // own high attack, an opponent's weak defense); against an armed Cramorant, stack energy so its Gulp Missile is
    // triggered once by back-to-back moves.
    if me.optimal && form_rules() {
        let meteor = |s: &SideState, sp: &SpeciesSpec| sp.form_kind == FormKind::Minior && s.form_state == 1;
        if (meteor(op, op_sp) || meteor(me, me_sp)) && 100 - me.energy >= my_fast.energy_gain && op_fast_turns_ko > my_ft as f64 {
            return None;
        }
        if op.is_gulp_armed(op_sp) {
            let mut top = 0usize;
            let mut top_d = i32::MIN;
            for i in 0..n {
                let d = damage(me, me_sp, op, op_sp, &charged[i], 1.0);
                if d > top_d {
                    top_d = d;
                    top = i;
                }
            }
            let cost = charged[top].energy.max(1);
            let target = (100 / cost) * charged[top].energy;
            if me.energy < target && (op.hp > top_d || op.shields != 0) && (me.hp > op_fast_dmg * 2 || op_ft as i32 - my_ft as i32 > 1) {
                return None;
            }
        }
    }

    let can_gain = me.energy + my_fast.energy_gain <= 100;
    let op_locked_through_fast = op.busy > my_ft;
    if me.optimal && op_ft >= 2 && op_ft != my_ft && can_gain && (!op_can_throw || op_locked_through_fast) {
        let cur_rem = if op.busy == 0 { op_ft } else { op.busy };
        let cur_free = cur_rem - 1;
        if cur_free >= 1 {
            if op_locked_through_fast {
                return None;
            }
            let next_busy = predict_busy_after(op.busy, op_ft, my_ft);
            let next_free = (if next_busy == 0 { op_ft } else { next_busy }) - 1;
            let safe_wait = op_fast_turns_ko > (my_ft + op_ft) as f64;
            let mut op_comp = 0i32;
            let mut b_sim = op.busy;
            for _ in 0..my_ft {
                if b_sim == 0 {
                    b_sim = op_ft;
                }
                b_sim -= 1;
                if b_sim == 0 {
                    op_comp += 1;
                }
            }
            let op_e_next = (op.energy + op_comp * op_fast.energy_gain).min(100);
            let mut op_max_next = 0i32;
            for m in op_charged {
                if m.energy <= op_e_next {
                    let d = damage(op, op_sp, me, me_sp, m, 1.0);
                    if d > op_max_next {
                        op_max_next = d;
                    }
                }
            }
            let my_cmp = me.cur_cmp_atk(me_sp);
            let op_cmp = op.cur_cmp_atk(op_sp);
            let op_thr_ko = op_max_next >= me.hp && me.shields == 0 && my_cmp <= op_cmp;
            if next_free < cur_free
                && safe_wait
                && !op_thr_ko
                && (op_e_next < op_min_cost || me.shields > 0 || my_cmp > op_cmp)
            {
                return None;
            }
        }
    } else if op_locked_through_fast && op_fast_dmg < me.hp && can_gain {
        return None;
    }

    if op_has_disguise {
        let mut best = usable[0];
        for &i in &usable[1..nu] {
            if charged[i].energy < charged[best].energy {
                best = i;
            }
        }
        return Some(best);
    }

    let mut all_idx = [0usize, 1, 2];
    let mut all_cost = all_idx;
    all_cost[..n].sort_by(|&x, &y| charged[x].energy.cmp(&charged[y].energy));
    let mut all_dmg = all_idx;
    all_dmg[..n].sort_by(|&x, &y| {
        let c = damage(me, me_sp, op, op_sp, &charged[y], 1.0)
            .cmp(&damage(me, me_sp, op, op_sp, &charged[x], 1.0));
        if c != Ordering::Equal {
            return c;
        }
        let dx = buff_score(&charged[x], est_turns_left).1 as u8;
        let dy = buff_score(&charged[y], est_turns_left).1 as u8;
        dx.cmp(&dy)
    });
    all_idx[..n].sort_by(|&x, &y| {
        let sy = charged_score(me, me_sp, op, op_sp, &charged[y], est_turns_left);
        let sx = charged_score(me, me_sp, op, op_sp, &charged[x], est_turns_left);
        sy.partial_cmp(&sx).unwrap_or(Ordering::Equal)
    });
    let cheapest = all_cost[0];
    let strongest = all_dmg[0];
    let best_overall = all_idx[0];
    let op_can_ko_now = op_max_aff >= me.hp && me.shields == 0;
    let is_usable = |idx: usize| usable[..nu].contains(&idx);

    let pick_cand = if op.shields == 0 { best_overall } else { by_score[0] };
    let (_, pick_self_debuff, _) = buff_score(&charged[pick_cand], est_turns_left);
    if me.optimal && pick_self_debuff && is_usable(pick_cand) {
        let hit = damage(me, me_sp, op, op_sp, &charged[pick_cand], 1.0);
        let will_ko = op.shields == 0 && hit >= op.hp;
        let target_e = (charged[pick_cand].energy * 2).min(100);
        if !will_ko && me.energy < target_e && can_gain && op_fast_turns_ko > (my_ft as f64) * 2.0 {
            let fasts_need = ((target_e - me.energy) as f64 / (my_fast.energy_gain.max(1) as f64)).ceil();
            if fasts_need * (my_ft as f64) < op_fast_turns_ko - (op_ft as f64) && !op_can_ko_now {
                let safe_alt = usable[..nu]
                    .iter()
                    .copied()
                    .find(|&i| !buff_score(&charged[i], est_turns_left).1);
                return match safe_alt {
                    None => None,
                    Some(sa) if op.shields > 0 && me.energy >= charged[pick_cand].energy => Some(sa),
                    _ => None,
                };
            }
        }
    }

    if op.shields > 0 {
        let nuke_hit = damage(me, me_sp, op, op_sp, &charged[strongest], 1.0) as f64;
        let nuke_worth = nuke_hit >= (op.hp as f64) * 0.34 || nuke_hit >= (op.hp_max as f64) * 0.26;
        let utility_ready = usable[..nu].iter().copied().find(|&i| {
            let m = &charged[i];
            let (_, _, is_util) = buff_score(m, est_turns_left);
            if !is_util || m.energy > charged[cheapest].energy + 10 {
                return false;
            }
            let u_hit = damage(me, me_sp, op, op_sp, m, 1.0) as f64;
            if me.energy < charged[strongest].energy && nuke_worth && nuke_hit >= u_hit * 1.9 {
                return false;
            }
            if m.opp_atk < 0 && op.atk_stage <= -2 && strongest != i && nuke_hit > u_hit * 1.35 {
                return false;
            }
            true
        });
        if me.optimal && utility_ready.is_some() && est_turns_left > 14.0 {
            return utility_ready;
        }

        if cheapest != strongest && me.optimal {
            if nuke_worth && me.energy < charged[strongest].energy {
                let turns_to_nuke = ((charged[strongest].energy - me.energy) as f64
                    / (my_fast.energy_gain.max(1) as f64))
                    .ceil()
                    * (my_ft as f64);
                if turns_to_nuke < op_fast_turns_ko - (my_ft as f64) && !op_can_ko_now && me.energy < 100 {
                    return None;
                }
            }
            if nuke_worth
                && me.energy >= charged[strongest].energy
                && charged[strongest].energy - charged[cheapest].energy >= 5
                && is_usable(cheapest)
                && !buff_score(&charged[cheapest], est_turns_left).1
            {
                return Some(cheapest);
            }
            if me_sp.form_kind == FormKind::Cramorant && me.form_state == 0 {
                if let Some(&gi) = usable[..nu].iter().find(|&&i| charged[i].is_gulp_arm) {
                    if charged[gi].energy <= charged[strongest].energy {
                        return Some(gi);
                    }
                }
            }
            if is_usable(strongest) && !buff_score(&charged[strongest], est_turns_left).1 {
                return Some(strongest);
            }
            return Some(by_score[0]);
        }
    }

    let desired = if op.shields == 0 { best_overall } else { strongest };
    if !is_usable(desired) {
        let turns_to_d = ((charged[desired].energy - me.energy) as f64
            / (my_fast.energy_gain.max(1) as f64))
            .ceil()
            * (my_ft as f64);
        if turns_to_d < op_fast_turns_ko && !op_can_ko_now && me.energy + my_fast.energy_gain <= 100 {
            return None;
        }
    }

    Some(if op.shields == 0 { by_score[0] } else { by_dmg[0] })
}

#[inline]
pub fn tactical_undercharge(
    me: &SideState,
    me_sp: &SpeciesSpec,
    op: &SideState,
    op_sp: &SpeciesSpec,
    mv: &MoveSpec,
    has_opp_bench: bool,
) -> f64 {
    if !has_opp_bench || op.shields > 0 || mv.energy <= 0 {
        return 1.0;
    }
    let full = damage(me, me_sp, op, op_sp, mv, 1.0);
    if full < op.hp {
        return 1.0;
    }
    let my_fast_mv = me.cur_fast(me_sp);
    let op_fast_mv = op.cur_fast(op_sp);
    let my_fast = damage(me, me_sp, op, op_sp, my_fast_mv, 1.0);
    let op_fast = damage(op, op_sp, me, me_sp, op_fast_mv, 1.0);
    let mut op_min = 100i32;
    for c in op.cur_charged(op_sp) {
        if c.energy < op_min {
            op_min = c.energy;
        }
    }
    if op.energy >= op_min {
        return 1.0;
    }
    for mult in [0.25_f64, 0.5, 0.75] {
        let hit = damage(me, me_sp, op, op_sp, mv, mult);
        let rem = op.hp - hit;
        if rem <= 0 {
            continue;
        }
        let fasts_need = ((rem as f64) / (my_fast as f64)).ceil() as i32;
        if !(1..=2).contains(&fasts_need) {
            continue;
        }
        let turns_need = fasts_need * (my_fast_mv.turns.max(1) as i32);
        let op_hits = turns_need / (op_fast_mv.turns.max(1) as i32);
        let op_e_after = op.energy + op_hits * op_fast_mv.energy_gain;
        let hp_lost = op_hits * op_fast;
        if op_e_after < op_min
            && me.hp - hp_lost > 12.max(op_fast * 2)
            && me.energy + fasts_need * my_fast_mv.energy_gain <= 100
        {
            return mult;
        }
    }
    1.0
}

/// Exact mirror of `resolveChargedMove()` (guaranteed buffs) in `packages/shared/src/battle.ts`.
pub fn resolve_charged_move(
    me: &mut SideState,
    me_sp: &SpeciesSpec,
    op: &mut SideState,
    op_sp: &SpeciesSpec,
    mv: &MoveSpec,
    shield_override: Option<bool>,
    charge_mult: f64,
) {
    let energy_before = me.energy;
    me.energy = (me.energy - mv.energy).max(0);
    let cm = charge_mult.clamp(0.25, 1.0);

    // Aegislash Shield -> Blade BEFORE damage!
    if me_sp.form_kind == FormKind::Aegislash && me.form_state == 0 {
        me.form_state = 1;
    }

    let hit = damage(me, me_sp, op, op_sp, mv, cm);
    let has_disguise = op.has_disguise(op_sp);
    let shielded = match shield_override {
        Some(ov) => ov && op.shields > 0,
        None => !has_disguise && decide_shield(op, op_sp, me, me_sp, mv, energy_before),
    };

    if shielded {
        op.shields -= 1;
        op.shields_used += 1;
        // Aegislash Blade -> Shield on Protect Shield activation!
        if op_sp.form_kind == FormKind::Aegislash && op.form_state == 1 {
            op.form_state = 0;
        }
    }

    let absorbed = !shielded && has_disguise;
    let actual = if absorbed {
        0
    } else if shielded {
        op.hp.min(1)
    } else {
        op.hp.min(hit)
    };
    op.hp = (op.hp - actual).max(0);

    if absorbed {
        op.form_state = 1; // busted
        op.disguise_broken = true;
        op.def_stage = clamp_stage(op.def_stage - 1);
    }

    // Cramorant Gulp Missile arming on Surf / Dive.
    if me_sp.form_kind == FormKind::Cramorant && me.form_state == 0 && mv.is_gulp_arm {
        me.form_state = if (me.hp as f64) > (me.hp_max as f64) * 0.5 { 1 } else { 2 };
    }

    // Stat stage buffs / debuffs (apply through shields in Pokémon GO; mode matches `battle.ts`).
    let has_buff = mv.self_atk != 0 || mv.self_def != 0 || mv.opp_atk != 0 || mv.opp_def != 0;
    let apply_buff = has_buff
        && match buff_mode() {
            2 => mv.buff_chance > 0.0,
            3 => false,
            1 => mv.buff_chance >= 1.0 || (mv.buff_chance > 0.0 && next_buff_roll() < mv.buff_chance),
            _ => mv.buff_chance >= 1.0,
        };
    if apply_buff {
        if mv.self_atk != 0 || mv.self_def != 0 {
            me.atk_stage = clamp_stage(me.atk_stage + mv.self_atk);
            me.def_stage = clamp_stage(me.def_stage + mv.self_def);
        }
        if mv.opp_atk != 0 || mv.opp_def != 0 {
            op.atk_stage = clamp_stage(op.atk_stage + mv.opp_atk);
            op.def_stage = clamp_stage(op.def_stage + mv.opp_def);
        }
    }

    // Cramorant Gulp Missile retaliation (even if Cramorant fainted!).
    if !shielded && !absorbed && op.is_gulp_armed(op_sp) {
        let gulp_dmg = me.hp.min((1.0 + 0.15 * (me.hp_max as f64)).floor() as i32);
        me.hp = (me.hp - gulp_dmg).max(0);
        if op.form_state == 1 {
            me.def_stage = clamp_stage(me.def_stage - 1);
        } else {
            me.atk_stage = clamp_stage(me.atk_stage - 2);
        }
        op.form_state = 0;
    }

    // Morpeko Full Belly <-> Hangry toggle AFTER move execution.
    if me_sp.form_kind == FormKind::Morpeko {
        me.form_state ^= 1;
    }

    // Minior Shields Down (< 50 % HP).
    op.check_hp_form_change(op_sp);
    me.check_hp_form_change(me_sp);
}

pub struct Res1v1 {
    pub winner: i8,
    pub rating_a: i32,
    pub hp_a: i32,
    pub hp_b: i32,
    pub energy_a: i32,
    pub energy_b: i32,
    pub shields_used_a: u8,
    pub shields_used_b: u8,
    pub turns: u16,
}

/// Exact 1v1 simulation mirroring `simulate()` in `packages/shared/src/battle.ts` for strict parity tests.
pub fn simulate_1v1(specs: &[SpeciesSpec], a_idx: usize, b_idx: usize, sa: u8, sb: u8, optimal: bool) -> Res1v1 {
    let sp_a = &specs[a_idx];
    let sp_b = &specs[b_idx];
    let mut a = SideState::new(a_idx as u16, sp_a, sa, optimal);
    let mut b = SideState::new(b_idx as u16, sp_b, sb, optimal);
    let mut turn: u16 = 0;
    let mut clock: u16 = 0;
    let cm_clock_step: u16 = 1 + CHARGED_ANIM_SWITCH_TICKS;

    while clock < MAX_BATTLE_TURNS && turn < MAX_BATTLE_TURNS && a.hp > 0 && b.hp > 0 {
        let ca = if a.busy == 0 { decide_charged_move(&a, sp_a, &b, sp_b) } else { None };
        let cb = if b.busy == 0 { decide_charged_move(&b, sp_b, &a, sp_a) } else { None };

        if let (Some(ia), Some(ib)) = (ca, cb) {
            let cmp_a = a.cur_cmp_atk(sp_a);
            let cmp_b = b.cur_cmp_atk(sp_b);
            // An exact tie is the game's coin flip (same coin as `simulate()` in battle.ts).
            let a_first = if (cmp_a - cmp_b).abs() < 1e-6 { cmp_tie_coin(CMP_TIE_SEED, turn) == 0 } else { cmp_a > cmp_b };
            let ma = a.cur_charged(sp_a)[ia];
            let mb = b.cur_charged(sp_b)[ib];
            if a_first {
                resolve_charged_move(&mut a, sp_a, &mut b, sp_b, &ma, None, 1.0);
                turn += 1;
                clock = clock.saturating_add(cm_clock_step);
                if a.hp <= 0 || b.hp <= 0 {
                    break;
                }
                if clock < MAX_BATTLE_TURNS && turn < MAX_BATTLE_TURNS {
                    resolve_charged_move(&mut b, sp_b, &mut a, sp_a, &mb, None, 1.0);
                    turn += 1;
                    clock = clock.saturating_add(cm_clock_step);
                    if a.hp <= 0 || b.hp <= 0 {
                        break;
                    }
                }
            } else {
                resolve_charged_move(&mut b, sp_b, &mut a, sp_a, &mb, None, 1.0);
                turn += 1;
                clock = clock.saturating_add(cm_clock_step);
                if a.hp <= 0 || b.hp <= 0 {
                    break;
                }
                if clock < MAX_BATTLE_TURNS && turn < MAX_BATTLE_TURNS {
                    resolve_charged_move(&mut a, sp_a, &mut b, sp_b, &ma, None, 1.0);
                    turn += 1;
                    clock = clock.saturating_add(cm_clock_step);
                    if a.hp <= 0 || b.hp <= 0 {
                        break;
                    }
                }
            }
            continue;
        }

        if let Some(ia) = ca {
            let ma = a.cur_charged(sp_a)[ia];
            if b.busy == 0 {
                b.busy = b.cur_fast(sp_b).turns.max(1);
            }
            resolve_charged_move(&mut a, sp_a, &mut b, sp_b, &ma, None, 1.0);
            if b.hp > 0 && b.busy > 0 {
                let bf = *b.cur_fast(sp_b);
                let fd = damage(&b, sp_b, &a, sp_a, &bf, 1.0);
                a.hp = (a.hp - fd).max(0);
                b.energy = (b.energy + bf.energy_gain).min(100);
                b.busy = 0;
                a.check_hp_form_change(sp_a);
            } else if b.hp <= 0 {
                b.busy = 0;
            }
            turn += 1;
            clock = clock.saturating_add(cm_clock_step);
            if a.hp <= 0 || b.hp <= 0 {
                break;
            }
            continue;
        }

        if let Some(ib) = cb {
            let mb = b.cur_charged(sp_b)[ib];
            if a.busy == 0 {
                a.busy = a.cur_fast(sp_a).turns.max(1);
            }
            resolve_charged_move(&mut b, sp_b, &mut a, sp_a, &mb, None, 1.0);
            if a.hp > 0 && a.busy > 0 {
                let af = *a.cur_fast(sp_a);
                let fd = damage(&a, sp_a, &b, sp_b, &af, 1.0);
                b.hp = (b.hp - fd).max(0);
                a.energy = (a.energy + af.energy_gain).min(100);
                a.busy = 0;
                b.check_hp_form_change(sp_b);
            } else if a.hp <= 0 {
                a.busy = 0;
            }
            turn += 1;
            clock = clock.saturating_add(cm_clock_step);
            if a.hp <= 0 || b.hp <= 0 {
                break;
            }
            continue;
        }

        if a.busy == 0 {
            a.busy = a.cur_fast(sp_a).turns.max(1);
        }
        if b.busy == 0 {
            b.busy = b.cur_fast(sp_b).turns.max(1);
        }
        let la = if a.busy > 0 { a.busy -= 1; a.busy == 0 } else { false };
        let lb = if b.busy > 0 { b.busy -= 1; b.busy == 0 } else { false };
        let da = if la { damage(&a, sp_a, &b, sp_b, a.cur_fast(sp_a), 1.0) } else { 0 };
        let db = if lb { damage(&b, sp_b, &a, sp_a, b.cur_fast(sp_b), 1.0) } else { 0 };
        if la {
            b.hp = (b.hp - da).max(0);
            a.energy = (a.energy + a.cur_fast(sp_a).energy_gain).min(100);
        }
        if lb {
            a.hp = (a.hp - db).max(0);
            b.energy = (b.energy + b.cur_fast(sp_b).energy_gain).min(100);
        }
        turn += 1;
        clock = clock.saturating_add(1);
        a.check_hp_form_change(sp_a);
        b.check_hp_form_change(sp_b);
        if a.hp <= 0 || b.hp <= 0 {
            break;
        }
    }

    let la = (a.hp as f64) / (a.hp_max as f64);
    let lb = (b.hp as f64) / (b.hp_max as f64);
    let rating_a = (500.0 * (1.0 - lb) + 500.0 * la + 0.5).floor() as i32;
    let winner = if a.hp == 0 && b.hp > 0 {
        1
    } else if b.hp == 0 && a.hp > 0 {
        0
    } else if (la - lb).abs() < 1e-12 {
        -1
    } else if la > lb {
        0
    } else {
        1
    };
    Res1v1 {
        winner,
        rating_a,
        hp_a: a.hp,
        hp_b: b.hp,
        energy_a: a.energy,
        energy_b: b.energy,
        shields_used_a: a.shields_used,
        shields_used_b: b.shields_used,
        turns: turn,
    }
}

/// Compact stack-allocated `Copy` 3v3 trainer state (zero heap allocations during MCTS rollouts!).
#[derive(Clone, Copy)]
pub struct Trainer3 {
    pub team: [SideState; 3],
    pub active: u8,
    pub shields: u8,
    pub switch_cd: u16,
    pub just_switched_in: u16,
}

impl Trainer3 {
    pub fn new(specs: &[SpeciesSpec], ids: [usize; 3], shields: u8) -> Self {
        Self {
            team: [
                SideState::new(ids[0] as u16, &specs[ids[0]], shields, true),
                SideState::new(ids[1] as u16, &specs[ids[1]], shields, true),
                SideState::new(ids[2] as u16, &specs[ids[2]], shields, true),
            ],
            active: 0,
            shields: shields.min(2),
            switch_cd: 0,
            just_switched_in: 99,
        }
    }

    #[inline(always)]
    pub fn has_alive(&self) -> bool {
        self.team[0].hp > 0 || self.team[1].hp > 0 || self.team[2].hp > 0
    }

    #[inline(always)]
    pub fn alive_count(&self) -> u8 {
        (self.team[0].hp > 0) as u8 + (self.team[1].hp > 0) as u8 + (self.team[2].hp > 0) as u8
    }

    #[inline(always)]
    pub fn bench_alive(&self) -> ([u8; 2], usize) {
        let mut out = [0u8; 2];
        let mut n = 0usize;
        for i in 0..3u8 {
            if i != self.active && self.team[i as usize].hp > 0 {
                out[n] = i;
                n += 1;
            }
        }
        (out, n)
    }

    #[inline(always)]
    pub fn switch_to(&mut self, specs: &[SpeciesSpec], to: u8, forced: bool) {
        let from = self.active as usize;
        let leaving_sp = &specs[self.team[from].spec_idx as usize];
        self.team[from].reset_on_switch(leaving_sp);
        self.active = to;
        self.team[to as usize].busy = 0;
        self.just_switched_in = 0;
        if !forced {
            self.switch_cd = SWITCH_COOLDOWN_TURNS;
        }
    }
}

#[derive(Clone, Copy)]
pub struct PendingShield {
    pub attacker: u8,
    pub defender: u8,
    pub mv: MoveSpec,
    pub energy_before: i32,
    pub cmp: bool,
    pub has_queued: bool,
    pub queued_mv: MoveSpec,
}

#[derive(Clone, Copy)]
pub struct SimState3 {
    pub tr: [Trainer3; 2],
    /// Action turn counter (+1 per fast tick or charged move).
    pub turn: u16,
    /// Real match clock in half-second ticks (+1 on fast ticks, +20 = 10.0 s on each charged move; timeout at 540 = 270 s).
    pub clock: u16,
    /// True on the turn immediately following a Charged Move sequence (when both sides survived): voluntary switches cost 0 turns.
    pub after_charged: bool,
    pub pending: Option<PendingShield>,
}

impl SimState3 {
    pub fn new(specs: &[SpeciesSpec], a: [usize; 3], b: [usize; 3], shields: [u8; 2]) -> Self {
        Self {
            tr: [Trainer3::new(specs, a, shields[0]), Trainer3::new(specs, b, shields[1])],
            turn: 0,
            clock: 0,
            after_charged: false,
            pending: None,
        }
    }

    #[inline(always)]
    /// The same battle seen from side B: the trainers exchanged (and a pending shield's attacker and defender).
    #[allow(dead_code)] // the encodings' side-swap tests compare against it
    pub fn swapped(&self) -> Self {
        let mut s = *self;
        s.tr.swap(0, 1);
        if let Some(mut p) = s.pending {
            p.attacker = 1 - p.attacker;
            p.defender = 1 - p.defender;
            s.pending = Some(p);
        }
        s
    }

    pub fn is_terminal(&self) -> bool {
        self.clock >= MAX_BATTLE_TURNS
            || self.turn >= MAX_BATTLE_TURNS
            || !self.tr[0].has_alive()
            || !self.tr[1].has_alive()
    }

    #[inline(always)]
    pub fn tick_timers(&mut self, charged_anim: bool) {
        let step = if charged_anim { 1 + CHARGED_ANIM_SWITCH_TICKS } else { 1 };
        self.clock = self.clock.saturating_add(step);
        for i in 0..2 {
            self.tr[i].switch_cd = self.tr[i].switch_cd.saturating_sub(step);
            self.tr[i].just_switched_in = self.tr[i].just_switched_in.saturating_add(1);
        }
    }

    /// Returns `(winner: -1|0|1, rating0: 0..1000, win0: 0.0|0.5|1.0, reward0: 0..1)`.
    #[inline(always)]
    pub fn eval_terminal(&self) -> (i8, i32, f64, f64) {
        let a0 = self.tr[0].has_alive();
        let a1 = self.tr[1].has_alive();
        let c0 = self.tr[0].alive_count();
        let c1 = self.tr[1].alive_count();
        let hp0 = (self.tr[0].team[0].hp + self.tr[0].team[1].hp + self.tr[0].team[2].hp) as f64;
        let max0 = (self.tr[0].team[0].hp_max + self.tr[0].team[1].hp_max + self.tr[0].team[2].hp_max).max(1) as f64;
        let hp1 = (self.tr[1].team[0].hp + self.tr[1].team[1].hp + self.tr[1].team[2].hp) as f64;
        let max1 = (self.tr[1].team[0].hp_max + self.tr[1].team[1].hp_max + self.tr[1].team[2].hp_max).max(1) as f64;
        let s0 = hp0 / max0;
        let s1 = hp1 / max1;
        let rating0 = (500.0 * (1.0 - s1) + 500.0 * s0 + 0.5).floor() as i32;
        let winner = if !a0 && a1 {
            1
        } else if a0 && !a1 {
            0
        } else if c0 != c1 {
            if c0 > c1 { 0 } else { 1 }
        } else if (s0 - s1).abs() < 1e-12 {
            -1
        } else if s0 > s1 {
            0
        } else {
            1
        };
        let win0 = match winner {
            0 => 1.0,
            1 => 0.0,
            _ => 0.5,
        };
        let share = win_share();
        let reward0 = share * win0 + (1.0 - share) * (rating0 as f64 / 1000.0);
        (winner, rating0, win0, reward0)
    }
}

thread_local! {
    /// The share of winning in a battle's reward, the rest being its rating (0..1000 scaled to 0..1). The searches
    /// maximize this reward, and a two-output value net mixes its win and rating predictions the same way. 0.78 plays
    /// to win; a lower share also values the margin (1v1 ratings, as PvPoke ranks by rating).
    pub static WIN_SHARE: std::cell::Cell<f64> = const { std::cell::Cell::new(0.78) };
}

#[inline]
pub fn win_share() -> f64 {
    WIN_SHARE.with(|w| w.get())
}

/// Exact O(1) static matchup heuristic matching `staticMatchup()` in `battleMcts.ts` (`-1..+1`).
#[inline]
pub fn static_matchup(
    me: &SideState,
    me_sp: &SpeciesSpec,
    op: &SideState,
    op_sp: &SpeciesSpec,
    my_shields: u8,
    op_shields: u8,
) -> f64 {
    // Both knocked out the same turn: even (and the same seen from either side).
    if me.hp <= 0 && op.hp <= 0 {
        return 0.0;
    }
    if me.hp <= 0 {
        return -1.0;
    }
    if op.hp <= 0 {
        return 1.0;
    }
    let mf = me.cur_fast(me_sp);
    let of = op.cur_fast(op_sp);
    let mft = mf.turns.max(1) as f64;
    let oft = of.turns.max(1) as f64;
    let my_fast_dpt = damage(me, me_sp, op, op_sp, mf, 1.0) as f64 / mft;
    let op_fast_dpt = damage(op, op_sp, me, me_sp, of, 1.0) as f64 / oft;
    let my_ept = mf.energy_gain as f64 / mft;
    let op_ept = of.energy_gain as f64 / oft;

    let mut my_best_dpe = 0.0_f64;
    for c in me.cur_charged(me_sp) {
        let d = damage(me, me_sp, op, op_sp, c, 1.0) as f64 / (c.energy.max(1) as f64);
        if d > my_best_dpe {
            my_best_dpe = d;
        }
    }
    let mut op_best_dpe = 0.0_f64;
    for c in op.cur_charged(op_sp) {
        let d = damage(op, op_sp, me, me_sp, c, 1.0) as f64 / (c.energy.max(1) as f64);
        if d > op_best_dpe {
            op_best_dpe = d;
        }
    }

    let ss_me = if op_shields == 0 { 1.0 } else if op_shields == 1 { 0.65 } else { 0.45 };
    let ss_op = if my_shields == 0 { 1.0 } else if my_shields == 1 { 0.65 } else { 0.45 };
    let my_dps = my_fast_dpt + my_ept * my_best_dpe * ss_me;
    let op_dps = op_fast_dpt + op_ept * op_best_dpe * ss_op;

    let my_burst = (op.hp as f64).min(me.energy as f64 * my_best_dpe * if op_shields == 0 { 0.85 } else { 0.35 });
    let op_burst = (me.hp as f64).min(op.energy as f64 * op_best_dpe * if my_shields == 0 { 0.85 } else { 0.35 });
    let t_kill_op = ((op.hp as f64 - my_burst) / my_dps.max(0.25)).max(1.0);
    let t_kill_me = ((me.hp as f64 - op_burst) / op_dps.max(0.25)).max(1.0);
    (t_kill_me - t_kill_op) / (t_kill_me + t_kill_op)
}
