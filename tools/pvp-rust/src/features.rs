//! Exact 32-feature symmetric 3v3 state encoder shared identically with `packages/shared/src/battleNn.ts`.
//! Swapping side A and side B maps every feature deterministically via `swap_features()`, giving exact
//! 2× data augmentation during training AND enforcing `V(A, B) = 0.5 * (f(x) + 1 - f(swap(x)))`!
use crate::engine::{damage, static_matchup, FormKind, SideState, SimState3, SpeciesSpec, Trainer3};
use crate::types::SWITCH_COOLDOWN_TURNS;

pub const N_FEATURES: usize = 32;

/// Core 32-feature encoding plus the cached matchup tables computed along the way:
/// - `mat[i][j]`: `static_matchup(team0[i], team1[j])` at `(sh0.min(1), sh1.min(1))` (0.0 if either fainted);
/// - `vs_act1[i]`: `static_matchup(team0[i], active1)` at `(sh0, sh1)` (0.0 if fainted);
/// - `vs_act0[j]`: `static_matchup(team1[j], active0)` at `(sh1, sh0)` (0.0 if fainted).
///
/// Exploiting exact antisymmetry (`static_matchup(b, a) == -static_matchup(a, b)`) reduces `static_matchup` calls
/// from 22 in `encode_state` (and 37 in `encode_state_v2`) down to at most 9 (when both shields <= 1) or 14.
fn encode_core(st: &SimState3, specs: &[SpeciesSpec]) -> ([f32; N_FEATURES], [[f64; 3]; 3], [f64; 3], [f64; 3]) {
    let t0 = &st.tr[0];
    let t1 = &st.tr[1];
    let act_i0 = t0.active as usize;
    let act_i1 = t1.active as usize;
    let a0 = &t0.team[act_i0];
    let a1 = &t1.team[act_i1];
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
        if i != act_i0 && m.hp > 0 {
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
        if i != act_i1 && m.hp > 0 {
            best_bench_hp1 = best_bench_hp1.max(m.hp as f64 / m.hp_max.max(1) as f64);
            bench_e1 += m.energy as f64;
        }
    }

    let hp_frac0 = hp0 / max0.max(1.0);
    let hp_frac1 = hp1 / max1.max(1.0);
    let act_hp0 = a0.hp as f64 / a0.hp_max.max(1) as f64;
    let act_hp1 = a1.hp as f64 / a1.hp_max.max(1) as f64;

    let sh0_cap = t0.shields.min(1);
    let sh1_cap = t1.shields.min(1);
    let same_shields = t0.shields == sh0_cap && t1.shields == sh1_cap;

    // Single 3×3 pass for the 1-1 capped matchup matrix (at most 9 calls).
    let mut mat = [[0.0_f64; 3]; 3];
    let mut sum_mat = 0.0_f64;
    let mut cnt_mat = 0.0_f64;
    let mut col_sum = [0.0_f64; 3];
    let mut col_cnt = [0.0_f64; 3];
    let mut best_bench_mu0 = -1.0_f64;
    let mut best_bench_mu1 = -1.0_f64;

    for i in 0..3 {
        let m0 = &t0.team[i];
        if m0.hp <= 0 {
            continue;
        }
        let s0 = &specs[m0.spec_idx as usize];
        let mut row_sum = 0.0;
        let mut row_cnt = 0.0;
        for j in 0..3 {
            let m1 = &t1.team[j];
            if m1.hp <= 0 {
                continue;
            }
            let s1 = &specs[m1.spec_idx as usize];
            let mu = static_matchup(m0, s0, m1, s1, sh0_cap, sh1_cap);
            mat[i][j] = mu;
            sum_mat += mu;
            cnt_mat += 1.0;
            row_sum += mu;
            row_cnt += 1.0;
            // Exact antisymmetry: static_matchup(m1, m0, sh1, sh0) == -mu.
            col_sum[j] -= mu;
            col_cnt[j] += 1.0;
        }
        if i != act_i0 && row_cnt > 0.0 {
            best_bench_mu0 = best_bench_mu0.max(row_sum / row_cnt);
        }
    }
    for j in 0..3 {
        if j != act_i1 && col_cnt[j] > 0.0 {
            best_bench_mu1 = best_bench_mu1.max(col_sum[j] / col_cnt[j]);
        }
    }

    // Active matchups at actual shields: free reuse of `mat` when both shields <= 1, else at most 5 extra calls.
    let mut vs_act1 = [0.0_f64; 3];
    let mut vs_act0 = [0.0_f64; 3];
    let act_mu = if same_shields {
        if a0.hp > 0 && a1.hp > 0 {
            mat[act_i0][act_i1]
        } else {
            static_matchup(a0, sp0, a1, sp1, t0.shields, t1.shields)
        }
    } else {
        static_matchup(a0, sp0, a1, sp1, t0.shields, t1.shields)
    };
    let mut best_a_vs_act_b = -1.0_f64;
    let mut best_b_vs_act_a = -1.0_f64;
    for i in 0..3 {
        let m0 = &t0.team[i];
        if m0.hp <= 0 {
            continue;
        }
        let v_act = if i == act_i0 {
            act_mu
        } else if same_shields && a1.hp > 0 {
            mat[i][act_i1]
        } else {
            static_matchup(m0, &specs[m0.spec_idx as usize], a1, sp1, t0.shields, t1.shields)
        };
        vs_act1[i] = v_act;
        if v_act > best_a_vs_act_b {
            best_a_vs_act_b = v_act;
        }
    }
    for j in 0..3 {
        let m1 = &t1.team[j];
        if m1.hp <= 0 {
            continue;
        }
        let v_act = if j == act_i1 {
            -act_mu
        } else if same_shields && a0.hp > 0 {
            -mat[act_i0][j]
        } else {
            static_matchup(m1, &specs[m1.spec_idx as usize], a0, sp0, t1.shields, t0.shields)
        };
        vs_act0[j] = v_act;
        if v_act > best_b_vs_act_a {
            best_b_vs_act_a = v_act;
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

    let base = [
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
    ];
    (base, mat, vs_act1, vs_act0)
}

/// Encode a 3v3 `SimState3` from Side 0's perspective into 32 normalized `f32` values in `[-1, 1]`.
pub fn encode_state(st: &SimState3, specs: &[SpeciesSpec]) -> [f32; N_FEATURES] {
    encode_core(st, specs).0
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

/// Size of `encode_state_v2`: the 32 features above, 6 per Pokémon (both sides' three) and the 3×3 matchups.
pub const N_FEATURES_V2: usize = N_FEATURES + 6 * 6 + 9;

/// A side's three in feature order: the active first, then the bench by team slot.
fn feature_order(t: &Trainer3) -> [usize; 3] {
    let a = t.active as usize;
    let mut o = [a, 0, 0];
    let mut k = 1;
    for i in 0..3 {
        if i != a {
            o[k] = i;
            k += 1;
        }
    }
    o
}

/// Whether `m` could knock out `op` with a charged move it can afford now (0.4 when a shield or Disguise is up).
fn ko_threat(m: &SideState, sm: &SpeciesSpec, op: &SideState, so: &SpeciesSpec, op_shields: u8) -> f32 {
    if m.hp <= 0 || op.hp <= 0 {
        return 0.0;
    }
    let ko = m.cur_charged(sm).iter().any(|c| c.energy <= m.energy && damage(m, sm, op, so, c, 1.0) >= op.hp);
    if !ko {
        0.0
    } else if op_shields == 0 && !op.has_disguise(so) {
        1.0
    } else {
        0.4
    }
}

/// Richer features for larger value nets (side A's view): `encode_state`, then for each side's three (active first):
/// alive, HP share, energy / 100, protective form (Disguise 1, armed Gulp Missile 0.65), matchup against the opposing
/// active, KO threat on the opposing active; then the matchup of each of A's three against each of B's (1-1 shields).
/// Side B's view is the encoding of `st.swapped()`, so no hand-made swap of these features is needed.
pub fn encode_state_v2(st: &SimState3, specs: &[SpeciesSpec]) -> [f32; N_FEATURES_V2] {
    let (base, mat, vs_act1, vs_act0) = encode_core(st, specs);
    let mut x = [0.0_f32; N_FEATURES_V2];
    x[..N_FEATURES].copy_from_slice(&base);
    let ord = [feature_order(&st.tr[0]), feature_order(&st.tr[1])];
    let vs_act = [vs_act1, vs_act0];
    for side in 0..2 {
        let t = &st.tr[side];
        let op = &st.tr[1 - side];
        let opa = &op.team[op.active as usize];
        let sp_opa = &specs[opa.spec_idx as usize];
        for (k, &i) in ord[side].iter().enumerate() {
            let m = &t.team[i];
            if m.hp <= 0 {
                continue;
            }
            let sm = &specs[m.spec_idx as usize];
            let o = N_FEATURES + (side * 3 + k) * 6;
            x[o] = 1.0;
            x[o + 1] = m.hp as f32 / m.hp_max.max(1) as f32;
            x[o + 2] = m.energy as f32 / 100.0;
            x[o + 3] = if m.has_disguise(sm) { 1.0 } else if m.is_gulp_armed(sm) { 0.65 } else { 0.0 };
            if opa.hp > 0 {
                x[o + 4] = vs_act[side][i] as f32;
                x[o + 5] = ko_threat(m, sm, opa, sp_opa, op.shields);
            }
        }
    }
    for (r, &i) in ord[0].iter().enumerate() {
        for (c, &j) in ord[1].iter().enumerate() {
            x[N_FEATURES + 36 + r * 3 + c] = mat[i][j] as f32;
        }
    }
    x
}

/// Side B's view of `encode_state_v2`, without encoding again: `swap_features` on the first 32, the two sides' blocks
/// exchanged, the matchup matrix transposed and negated (the matchup estimate is exactly antisymmetric). Equal to
/// `encode_state_v2(&st.swapped(), specs)` (checked by a test).
pub fn swap_features_v2(x: &[f32; N_FEATURES_V2]) -> [f32; N_FEATURES_V2] {
    let mut y = [0.0_f32; N_FEATURES_V2];
    let mut v1 = [0.0_f32; N_FEATURES];
    v1.copy_from_slice(&x[..N_FEATURES]);
    y[..N_FEATURES].copy_from_slice(&swap_features(&v1));
    let (a, b) = (N_FEATURES, N_FEATURES + 18);
    y[a..a + 18].copy_from_slice(&x[b..b + 18]);
    y[b..b + 18].copy_from_slice(&x[a..a + 18]);
    let m = N_FEATURES + 36;
    for r in 0..3 {
        for c in 0..3 {
            y[m + r * 3 + c] = -x[m + c * 3 + r];
        }
    }
    y
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::loader::parse_league;
    use crate::mcts::{fast_forward, mcts_search, step_state};
    use crate::types::Rng;

    /// Needs the league files of `pnpm rust:prep`; skipped without them.
    #[test]
    fn v2_swap_matches_encoding_the_swapped_state() {
        let path = std::env::temp_dir().join("mydexpogo-pvp-rust/league-1500.tsv");
        let Ok(txt) = std::fs::read_to_string(path) else { return };
        let specs: Vec<SpeciesSpec> = parse_league(&txt).into_iter().map(|m| m.spec).collect();
        let mut rng = Rng::new(3);
        for g in 0..40 {
            let pick = |rng: &mut Rng| [rng.usize(60), 60 + rng.usize(60), 120 + rng.usize(60)];
            let mut st = SimState3::new(&specs, pick(&mut rng), pick(&mut rng), [2, 2]);
            fast_forward(&mut st, &specs);
            let mut plies = 0;
            while !st.is_terminal() && plies < 60 {
                let x = encode_state_v2(&st, &specs);
                let want = encode_state_v2(&st.swapped(), &specs);
                assert_eq!(swap_features_v2(&x), want, "game {g} ply {plies}");
                let xf = encode_state_f(&st, &specs);
                assert_eq!(swap_features_f(&xf), encode_state_f(&st.swapped(), &specs), "forms, game {g} ply {plies}");
                let x2f = encode_state_v2f(&st, &specs);
                assert_eq!(swap_features_v2f(&x2f), encode_state_v2f(&st.swapped(), &specs), "v2 + forms, game {g} ply {plies}");
                let (a0, a1, _, _) = mcts_search(&st, &specs, 8, None, 0.0, 0.9, &mut rng);
                step_state(&mut st, &specs, a0, a1, &mut rng);
                fast_forward(&mut st, &specs);
                plies += 1;
            }
        }
    }
}


/// Special forms the 32 features above don't see, per side (A's block, then B's):
/// - 0: active Aegislash in Blade form (strong attack, weak defense: a target);
/// - 1: active Aegislash in Shield form (sturdy, deals no fast-move damage, turns Blade when it throws);
/// - 2: active Cramorant gulping (its Gulp Missile will lower the attacker's defense);
/// - 3: active Cramorant gorging (its Gulp Missile will lower the attacker's attack by 2);
/// - 4: active Morpeko in Hangry form (Aura Wheel is Dark);
/// - 5: active Minior with its shell (Meteor: sturdy, before it drops below half HP);
/// - 6: Mimikyu on the bench with its Disguise intact (the active one is feature 30/31).
pub const N_FORM: usize = 7;
/// The small net's inputs with special forms: `encode_state` then `encode_forms` (A's block, B's block).
pub const N_FEATURES_F: usize = N_FEATURES + 2 * N_FORM;

pub fn encode_forms(st: &SimState3, specs: &[SpeciesSpec]) -> [f32; 2 * N_FORM] {
    let mut x = [0.0_f32; 2 * N_FORM];
    for s in 0..2 {
        let t = &st.tr[s];
        let a = &t.team[t.active as usize];
        let sp = &specs[a.spec_idx as usize];
        let o = s * N_FORM;
        if a.hp > 0 {
            match sp.form_kind {
                FormKind::Aegislash => x[o + if a.form_state == 1 { 0 } else { 1 }] = 1.0,
                FormKind::Cramorant if a.form_state == 1 => x[o + 2] = 1.0,
                FormKind::Cramorant if a.form_state == 2 => x[o + 3] = 1.0,
                FormKind::Morpeko if a.form_state == 1 => x[o + 4] = 1.0,
                FormKind::Minior if a.form_state == 1 => x[o + 5] = 1.0,
                _ => {}
            }
        }
        for (k, m) in t.team.iter().enumerate() {
            if k != t.active as usize && m.hp > 0 && m.has_disguise(&specs[m.spec_idx as usize]) {
                x[o + 6] = 1.0;
            }
        }
    }
    x
}

/// `encode_state` followed by `encode_forms`.
pub fn encode_state_f(st: &SimState3, specs: &[SpeciesSpec]) -> [f32; N_FEATURES_F] {
    let mut x = [0.0_f32; N_FEATURES_F];
    x[..N_FEATURES].copy_from_slice(&encode_state(st, specs));
    x[N_FEATURES..].copy_from_slice(&encode_forms(st, specs));
    x
}

/// Side B's view of `encode_state_f`: `swap_features`, then the two form blocks exchanged.
pub fn swap_features_f(x: &[f32; N_FEATURES_F]) -> [f32; N_FEATURES_F] {
    let mut y = [0.0_f32; N_FEATURES_F];
    let mut v1 = [0.0_f32; N_FEATURES];
    v1.copy_from_slice(&x[..N_FEATURES]);
    y[..N_FEATURES].copy_from_slice(&swap_features(&v1));
    let (a, b) = (N_FEATURES, N_FEATURES + N_FORM);
    y[a..a + N_FORM].copy_from_slice(&x[b..b + N_FORM]);
    y[b..b + N_FORM].copy_from_slice(&x[a..a + N_FORM]);
    y
}

/// The big net's inputs with special forms: `encode_state_v2` then `encode_forms` (A's block, B's block).
pub const N_FEATURES_V2F: usize = N_FEATURES_V2 + 2 * N_FORM;

pub fn encode_state_v2f(st: &SimState3, specs: &[SpeciesSpec]) -> [f32; N_FEATURES_V2F] {
    let mut x = [0.0_f32; N_FEATURES_V2F];
    x[..N_FEATURES_V2].copy_from_slice(&encode_state_v2(st, specs));
    x[N_FEATURES_V2..].copy_from_slice(&encode_forms(st, specs));
    x
}

/// Side B's view of `encode_state_v2f`: `swap_features_v2`, then the two form blocks exchanged.
pub fn swap_features_v2f(x: &[f32; N_FEATURES_V2F]) -> [f32; N_FEATURES_V2F] {
    let mut y = [0.0_f32; N_FEATURES_V2F];
    let mut v2 = [0.0_f32; N_FEATURES_V2];
    v2.copy_from_slice(&x[..N_FEATURES_V2]);
    y[..N_FEATURES_V2].copy_from_slice(&swap_features_v2(&v2));
    let (a, b) = (N_FEATURES_V2, N_FEATURES_V2 + N_FORM);
    y[a..a + N_FORM].copy_from_slice(&x[b..b + N_FORM]);
    y[b..b + N_FORM].copy_from_slice(&x[a..a + N_FORM]);
    y
}

