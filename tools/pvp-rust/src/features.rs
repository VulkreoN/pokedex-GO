//! Exact 32-feature symmetric 3v3 state encoder shared identically with `packages/shared/src/battleNn.ts`.
//! Swapping side A and side B maps every feature deterministically via `swap_features()`, giving exact
//! 2× data augmentation during training AND enforcing `V(A, B) = 0.5 * (f(x) + 1 - f(swap(x)))`!
use crate::engine::{damage, static_matchup, SimState3, SpeciesSpec};
use crate::types::SWITCH_COOLDOWN_TURNS;

pub const N_FEATURES: usize = 32;

/// Encode a 3v3 `SimState3` from Side 0's perspective into 32 normalized `f32` values in `[-1, 1]`.
pub fn encode_state(st: &SimState3, specs: &[SpeciesSpec]) -> [f32; N_FEATURES] {
    let t0 = &st.tr[0];
    let t1 = &st.tr[1];
    let a0 = &t0.team[t0.active as usize];
    let a1 = &t1.team[t1.active as usize];
    let sp0 = &specs[a0.spec_idx as usize];
    let sp1 = &specs[a1.spec_idx as usize];

    let alive0 = t0.alive_count() as f64;
    let alive1 = t1.alive_count() as f64;

    let mut hp0 = 0.0;
    let mut max0 = 0.0;
    let mut best_bench_hp0 = 0.0_f64;
    let mut bench_e0 = 0.0;
    for i in 0..3 {
        let m = &t0.team[i];
        hp0 += m.hp as f64;
        max0 += m.hp_max as f64;
        if i != t0.active as usize && m.hp > 0 {
            best_bench_hp0 = best_bench_hp0.max(m.hp as f64 / m.hp_max.max(1) as f64);
            bench_e0 += m.energy as f64;
        }
    }

    let mut hp1 = 0.0;
    let mut max1 = 0.0;
    let mut best_bench_hp1 = 0.0_f64;
    let mut bench_e1 = 0.0;
    for i in 0..3 {
        let m = &t1.team[i];
        hp1 += m.hp as f64;
        max1 += m.hp_max as f64;
        if i != t1.active as usize && m.hp > 0 {
            best_bench_hp1 = best_bench_hp1.max(m.hp as f64 / m.hp_max.max(1) as f64);
            bench_e1 += m.energy as f64;
        }
    }

    let hp_frac0 = hp0 / max0.max(1.0);
    let hp_frac1 = hp1 / max1.max(1.0);
    let act_hp0 = a0.hp as f64 / a0.hp_max.max(1) as f64;
    let act_hp1 = a1.hp as f64 / a1.hp_max.max(1) as f64;

    let act_mu = static_matchup(a0, sp0, a1, sp1, t0.shields, t1.shields);

    // Alignment & 3x3 remaining matchup averages.
    let mut best_a_vs_act_b = -1.0_f64;
    let mut best_b_vs_act_a = -1.0_f64;
    let mut sum_mat = 0.0_f64;
    let mut cnt_mat = 0.0_f64;
    let mut best_bench_mu0 = -1.0_f64;
    let mut best_bench_mu1 = -1.0_f64;

    for i in 0..3 {
        let m0 = &t0.team[i];
        if m0.hp <= 0 {
            continue;
        }
        let s0 = &specs[m0.spec_idx as usize];
        let v_act = static_matchup(m0, s0, a1, sp1, t0.shields, t1.shields);
        if v_act > best_a_vs_act_b {
            best_a_vs_act_b = v_act;
        }
        let mut row_sum = 0.0;
        let mut row_cnt = 0.0;
        for j in 0..3 {
            let m1 = &t1.team[j];
            if m1.hp <= 0 {
                continue;
            }
            let s1 = &specs[m1.spec_idx as usize];
            let mu = static_matchup(m0, s0, m1, s1, t0.shields.min(1), t1.shields.min(1));
            sum_mat += mu;
            cnt_mat += 1.0;
            row_sum += mu;
            row_cnt += 1.0;
        }
        if i != t0.active as usize && row_cnt > 0.0 {
            best_bench_mu0 = best_bench_mu0.max(row_sum / row_cnt);
        }
    }
    for j in 0..3 {
        let m1 = &t1.team[j];
        if m1.hp <= 0 {
            continue;
        }
        let s1 = &specs[m1.spec_idx as usize];
        let v_act = static_matchup(m1, s1, a0, sp0, t1.shields, t0.shields);
        if v_act > best_b_vs_act_a {
            best_b_vs_act_a = v_act;
        }
        if j != t1.active as usize {
            let mut r_sum = 0.0;
            let mut r_cnt = 0.0;
            for i in 0..3 {
                let m0 = &t0.team[i];
                if m0.hp <= 0 {
                    continue;
                }
                let s0 = &specs[m0.spec_idx as usize];
                r_sum += static_matchup(m1, s1, m0, s0, t1.shields.min(1), t0.shields.min(1));
                r_cnt += 1.0;
            }
            if r_cnt > 0.0 {
                best_bench_mu1 = best_bench_mu1.max(r_sum / r_cnt);
            }
        }
    }
    if best_bench_mu0 < -0.999 && alive0 <= 1.0 {
        best_bench_mu0 = act_mu;
    }
    if best_bench_mu1 < -0.999 && alive1 <= 1.0 {
        best_bench_mu1 = -act_mu;
    }

    let sw_cd = SWITCH_COOLDOWN_TURNS as f64;
    let sw0 = if t0.switch_cd == 0 { 1.0 } else { -(t0.switch_cd as f64) / sw_cd };
    let sw1 = if t1.switch_cd == 0 { 1.0 } else { -(t1.switch_cd as f64) / sw_cd };
    let lock0 = if t0.switch_cd > 15 && act_mu < 0.0 { act_mu * (t0.switch_cd as f64 / sw_cd) } else { 0.0 };
    let lock1 = if t1.switch_cd > 15 && act_mu > 0.0 { -act_mu * (t1.switch_cd as f64 / sw_cd) } else { 0.0 };

    let can_ko0 = if a0.hp > 0
        && a1.hp > 0
        && a0.cur_charged(sp0)
            .iter()
            .any(|c| c.energy <= a0.energy && damage(a0, sp0, a1, sp1, c, 1.0) >= a1.hp)
    {
        if t1.shields == 0 && !a1.has_disguise(sp1) { 1.0 } else { 0.4 }
    } else {
        0.0
    };
    let can_ko1 = if a1.hp > 0
        && a0.hp > 0
        && a1.cur_charged(sp1)
            .iter()
            .any(|c| c.energy <= a1.energy && damage(a1, sp1, a0, sp0, c, 1.0) >= a0.hp)
    {
        if t0.shields == 0 && !a0.has_disguise(sp0) { 1.0 } else { 0.4 }
    } else {
        0.0
    };

    let ca = a0.cur_cmp_atk(sp0);
    let cb = a1.cur_cmp_atk(sp1);
    let cmp_adv = if (ca - cb).abs() < 1e-6 { 0.0 } else if ca > cb { 1.0 } else { -1.0 };

    let form0 = if a0.has_disguise(sp0) { 1.0 } else if a0.is_gulp_armed(sp0) { 0.65 } else { 0.0 };
    let form1 = if a1.has_disguise(sp1) { 1.0 } else if a1.is_gulp_armed(sp1) { 0.65 } else { 0.0 };

    let sh_adv0 = ((t0.shields as f64 - t1.shields as f64) * 0.5).max(0.0);
    let sh_adv1 = ((t1.shields as f64 - t0.shields as f64) * 0.5).max(0.0);

    [
        ((alive0 - alive1) / 3.0) as f32,               //  0: alive diff (antisym)
        (hp_frac0 - hp_frac1) as f32,                   //  1: total HP% diff (antisym)
        act_hp0 as f32,                                 //  2: active HP% A (pair 3)
        act_hp1 as f32,                                 //  3: active HP% B
        best_bench_hp0 as f32,                          //  4: best bench HP% A (pair 5)
        best_bench_hp1 as f32,                          //  5: best bench HP% B
        ((t0.shields as f64 - t1.shields as f64) / 2.0) as f32, // 6: shield diff (antisym)
        (t0.shields as f64 / 2.0) as f32,               //  7: shields A (pair 8)
        (t1.shields as f64 / 2.0) as f32,               //  8: shields B
        (a0.energy as f64 / 100.0) as f32,              //  9: active energy A (pair 10)
        (a1.energy as f64 / 100.0) as f32,              // 10: active energy B
        (bench_e0 / 200.0).min(1.0) as f32,             // 11: bench energy A (pair 12)
        (bench_e1 / 200.0).min(1.0) as f32,             // 12: bench energy B
        sw0 as f32,                                     // 13: switch ready A (pair 14)
        sw1 as f32,                                     // 14: switch ready B
        (a0.atk_stage as f64 / 4.0) as f32,             // 15: atk stage A (pair 17)
        (a0.def_stage as f64 / 4.0) as f32,             // 16: def stage A (pair 18)
        (a1.atk_stage as f64 / 4.0) as f32,             // 17: atk stage B
        (a1.def_stage as f64 / 4.0) as f32,             // 18: def stage B
        act_mu as f32,                                  // 19: active matchup (antisym)
        ((best_a_vs_act_b - best_b_vs_act_a) * 0.5) as f32, // 20: alignment diff (antisym)
        lock0 as f32,                                   // 21: switch-lock penalty A (pair 22)
        lock1 as f32,                                   // 22: switch-lock penalty B
        (if cnt_mat > 0.0 { sum_mat / cnt_mat } else { 0.0 }) as f32, // 23: team 3x3 avg matchup (antisym)
        (best_bench_mu0 * (0.5 + 0.5 * sh_adv0)) as f32, // 24: closer potential A (pair 25)
        (best_bench_mu1 * (0.5 + 0.5 * sh_adv1)) as f32, // 25: closer potential B
        can_ko0 as f32,                                 // 26: immediate KO threat A (pair 27)
        can_ko1 as f32,                                 // 27: immediate KO threat B
        cmp_adv as f32,                                 // 28: raw CMP advantage (antisym)
        ((st.turn as f64) / 240.0).min(1.0) as f32,     // 29: battle progress (symmetric!)
        form0 as f32,                                   // 30: special form armor A (pair 31)
        form1 as f32,                                   // 31: special form armor B
    ]
}

/// Exact side-swap transformation: `encode(swap(A, B)) == swap_features(encode(A, B))`.
#[inline]
pub fn swap_features(x: &[f32; N_FEATURES]) -> [f32; N_FEATURES] {
    [
        -x[0], -x[1],
        x[3], x[2],
        x[5], x[4],
        -x[6],
        x[8], x[7],
        x[10], x[9],
        x[12], x[11],
        x[14], x[13],
        x[17], x[18], x[15], x[16],
        -x[19], -x[20],
        x[22], x[21],
        -x[23],
        x[25], x[24],
        x[27], x[26],
        -x[28],
        x[29],
        x[31], x[30],
    ]
}
