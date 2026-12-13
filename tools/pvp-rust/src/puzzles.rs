//! Canonical Pokémon GO PvP tactical puzzle suite — 100 % independent of self-play Elo.
//!
//! Each puzzle is a self-contained position with an objectively verifiable best decision (farm-down, lethal KO,
//! optimal fast-move timing vs 5-turn Incinerate, cheapest lethal, shield discipline, sac-swap, resistant catch,
//! self-debuff overfarm, forced counter-switch, switch-lock discipline, Mimikyu Disguise). Runs in < 2 s and can
//! compare any bot configuration (UCB vs PUCT, value nets, narrow vs wide switches, simple heuristic) against
//! domain ground truth instead of circular bot-vs-bot self-play.
use crate::engine::{FormKind, MoveSpec, PendingShield, SideState, SimState3, SpeciesSpec, Trainer3};
use crate::mcts::{
    decide_shield_mixed, fast_forward, legal_turn_actions, mcts_search_root, rollout_action_with_nn, Act, ROOT_MIX,
    USE_POLICY, WIDE_SWITCHES,
};
use crate::nn::ValueNet;
use crate::types::Rng;

// Type indices matching `types.rs`:
// 0:normal 1:fire 2:water 3:electric 4:grass 5:ice 6:fighting 7:poison 8:ground
// 9:flying 10:psychic 11:bug 12:rock 13:ghost 14:dragon 15:dark 16:steel 17:fairy
const T_NORMAL: i8 = 0;
const T_FIRE: i8 = 1;
const T_WATER: i8 = 2;
const T_ELECTRIC: i8 = 3;
const T_GRASS: i8 = 4;
const T_FIGHTING: i8 = 6;
const T_GROUND: i8 = 8;
const T_FLYING: i8 = 9;
const T_GHOST: i8 = 13;
const T_FAIRY: i8 = 17;

fn fast_mv(uid: u32, move_type: i8, power: f64, energy_gain: i32, turns: u8) -> MoveSpec {
    MoveSpec { uid, move_type, power, energy: 0, energy_gain, turns, ..Default::default() }
}

fn chg_mv(uid: u32, move_type: i8, power: f64, energy: i32) -> MoveSpec {
    MoveSpec { uid, move_type, power, energy, energy_gain: 0, turns: 1, ..Default::default() }
}

fn chg_debuff(uid: u32, move_type: i8, power: f64, energy: i32, self_atk: i8, self_def: i8) -> MoveSpec {
    MoveSpec {
        uid,
        move_type,
        power,
        energy,
        energy_gain: 0,
        turns: 1,
        self_atk,
        self_def,
        buff_chance: 1.0,
        ..Default::default()
    }
}

fn mon(types: [i8; 2], atk: f64, def: f64, hp: i32, fast: MoveSpec, charged: &[MoveSpec]) -> SpeciesSpec {
    let mut c = [MoveSpec::default(); 3];
    for (i, &m) in charged.iter().take(3).enumerate() {
        c[i] = m;
    }
    SpeciesSpec {
        types,
        atk,
        def,
        cmp_atk: atk,
        hp,
        fast,
        charged: c,
        n_charged: charged.len().min(3) as u8,
        form_kind: FormKind::None,
        alt_atk: atk,
        alt_def: def,
        alt_cmp_atk: atk,
        alt_fast: fast,
        alt_charged: c,
    }
}

fn fainted_side(idx: u16, sp: &SpeciesSpec) -> SideState {
    let mut s = SideState::new(idx, sp, 0, true);
    s.hp = 0;
    s
}

fn mk_state(specs: &[SpeciesSpec], ta: [usize; 3], tb: [usize; 3], shields: [u8; 2]) -> SimState3 {
    SimState3 {
        tr: [Trainer3::new(specs, ta, shields[0]), Trainer3::new(specs, tb, shields[1])],
        turn: 10,
        clock: 10,
        after_charged: false,
        pending: None,
    }
}

pub enum Expect {
    Exact(Act),
    AnyCharged,
    NotSwitch,
}

impl Expect {
    fn matches(&self, a: Act) -> bool {
        match self {
            Expect::Exact(want) => a == *want,
            Expect::AnyCharged => matches!(a, Act::Charged(_)),
            Expect::NotSwitch => !matches!(a, Act::Switch(_)),
        }
    }
    fn label(&self) -> String {
        match self {
            Expect::Exact(a) => fmt_act(*a),
            Expect::AnyCharged => "Charged(*)".into(),
            Expect::NotSwitch => "!Switch".into(),
        }
    }
}

pub fn fmt_act(a: Act) -> String {
    match a {
        Act::Fast => "Fast".into(),
        Act::Charged(i) => format!("Charged({i})"),
        Act::Switch(k) => format!("Switch({k})"),
        Act::Shield(b) => format!("Shield({b})"),
    }
}

pub struct Puzzle {
    pub id: &'static str,
    pub category: &'static str,
    #[allow(dead_code)]
    pub desc: &'static str,
    pub specs: Vec<SpeciesSpec>,
    pub state: SimState3,
    pub side: usize,
    pub expect: Expect,
}

/// Builds the full suite of 20 canonical Pokémon GO PvP tactical puzzles.
pub fn build_puzzles() -> Vec<Puzzle> {
    // Reusable archetype specs (Great League scale: ~115-145 atk/def, ~130-165 hp).
    let neutral_fast2 = fast_mv(101, T_NORMAL, 6.0, 7, 2);
    let mud_shot = fast_mv(102, T_GROUND, 3.0, 9, 2);
    let incinerate = fast_mv(103, T_FIRE, 20.0, 20, 5);
    let vine_whip = fast_mv(104, T_GRASS, 5.0, 8, 2);
    let ember = fast_mv(105, T_FIRE, 7.0, 7, 2);
    let spark = fast_mv(106, T_ELECTRIC, 5.0, 7, 2);
    let water_gun = fast_mv(107, T_WATER, 3.0, 3, 1);

    let body_slam = chg_mv(201, T_NORMAL, 60.0, 35);
    let surf = chg_mv(202, T_WATER, 65.0, 40);
    let hydro_pump = chg_mv(203, T_WATER, 130.0, 75);
    let thunderbolt = chg_mv(204, T_ELECTRIC, 90.0, 55);
    let wild_charge = chg_debuff(205, T_ELECTRIC, 100.0, 45, 0, -2);
    let flame_charge = chg_mv(206, T_FIRE, 65.0, 50);
    let leaf_blade = chg_mv(207, T_GRASS, 70.0, 35);
    let earthquake = chg_mv(208, T_GROUND, 110.0, 65);
    let resist_chip = chg_mv(209, T_GRASS, 45.0, 35);
    let shadow_ball = chg_mv(210, T_GHOST, 100.0, 55);
    let play_rough = chg_mv(211, T_FAIRY, 90.0, 60);
    let mud_bomb = chg_mv(212, T_GROUND, 60.0, 40);

    let generalist = mon([T_NORMAL, -1], 125.0, 125.0, 150, neutral_fast2, &[body_slam, earthquake]);
    let water_fly = mon([T_WATER, T_FLYING], 122.0, 130.0, 150, water_gun, &[surf, hydro_pump]);
    let elec_nuker = mon([T_ELECTRIC, -1], 138.0, 115.0, 135, spark, &[thunderbolt]);
    let elec_wc = mon([T_ELECTRIC, -1], 132.0, 122.0, 145, spark, &[wild_charge]);
    let ground_wall = mon([T_GROUND, -1], 122.0, 138.0, 155, mud_shot, &[mud_bomb, earthquake]);
    let fire_fly = mon([T_FIRE, T_FLYING], 130.0, 120.0, 145, ember, &[flame_charge]);
    let grass_mon = mon([T_GRASS, -1], 122.0, 128.0, 150, vine_whip, &[leaf_blade]);
    let water_ground = mon([T_WATER, T_GROUND], 120.0, 130.0, 155, mud_shot, &[surf, mud_bomb]);
    let incin_user = mon([T_FIRE, -1], 128.0, 125.0, 150, incinerate, &[flame_charge, shadow_ball]);
    let mut mimikyu = mon([T_GHOST, T_FAIRY], 128.0, 128.0, 130, neutral_fast2, &[shadow_ball, play_rough]);
    mimikyu.form_kind = FormKind::Mimikyu;
    let faster_cmp = mon([T_NORMAL, -1], 145.0, 115.0, 140, neutral_fast2, &[body_slam]);
    let slower_cmp = mon([T_NORMAL, -1], 115.0, 135.0, 150, neutral_fast2, &[body_slam]);
    let dual_move = mon([T_WATER, -1], 125.0, 125.0, 150, neutral_fast2, &[surf, hydro_pump]);
    let bait_vs_nuke = mon([T_FIGHTING, -1], 128.0, 125.0, 150, neutral_fast2, &[resist_chip, earthquake]);

    let base_specs = vec![
        generalist,   // 0
        water_fly,    // 1
        elec_nuker,   // 2
        elec_wc,      // 3
        ground_wall,  // 4
        fire_fly,     // 5
        grass_mon,    // 6
        water_ground, // 7
        incin_user,   // 8
        mimikyu,      // 9
        faster_cmp,   // 10
        slower_cmp,   // 11
        dual_move,    // 12
        bait_vs_nuke, // 13
    ];

    let mut out = Vec::new();

    // P1: 1-hit fast-move farm-down with bench remaining (keep 50+ energy!).
    {
        let mut st = mk_state(&base_specs, [0, 4, 5], [0, 4, 5], [1, 0]);
        st.tr[0].team[0].energy = 50;
        st.tr[1].team[0].hp = 2;
        st.tr[1].team[0].energy = 0;
        out.push(Puzzle {
            id: "P01_farm_down_1hit",
            category: "farm_down",
            desc: "Opponent at 2 HP with 0 energy and bench alive: finish with Fast move, keep 50E",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Fast),
        });
    }

    // P2: 2-hit fast-move farm-down before opponent reaches charged move.
    {
        let mut st = mk_state(&base_specs, [5, 0, 4], [6, 0, 4], [1, 0]);
        st.tr[0].team[0].energy = 55;
        st.tr[1].team[0].hp = 14; // Ember SE vs Grass deals ~11 dmg -> 2 fasts KO; Grass starts at 0E (needs 5 Vine Whips = 10 turns).
        st.tr[1].team[0].energy = 0;
        out.push(Puzzle {
            id: "P02_farm_down_2hit",
            category: "farm_down",
            desc: "2 fast moves KO opponent before it can reach a charged move: farm down instead of throwing",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Fast),
        });
    }

    // P3: Immediate lethal KO before opponent kills us (0 shields both sides, opponent has lethal ready).
    {
        let mut st = mk_state(&base_specs, [10, 0, 4], [11, 0, 4], [0, 0]);
        st.tr[0].team[0].hp = 25;
        st.tr[0].team[0].energy = 40; // Body Slam deals ~50 dmg (lethal), wins CMP vs slower_cmp.
        st.tr[1].team[0].hp = 40;
        st.tr[1].team[0].energy = 40; // Opponent would KO us if we hold!
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P03_lethal_now_cmp",
            category: "lethal",
            desc: "Both at lethal range with 0 shields; we win CMP -> must throw Charged now, not farm",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::AnyCharged,
        });
    }

    // P4: Must throw lethal charged move when 1 opponent fast move would KO us next turn.
    {
        let mut st = mk_state(&base_specs, [0, 4, 5], [8, 4, 5], [0, 0]);
        st.tr[0].team[0].hp = 12; // Incinerate deals > 15 dmg -> we die if we don't KO right now!
        st.tr[0].team[0].energy = 40;
        st.tr[1].team[0].hp = 35;
        st.tr[1].team[0].energy = 0;
        st.tr[1].team[0].busy = 1; // Opponent's Incinerate lands next tick!
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P04_lethal_before_faint",
            category: "lethal",
            desc: "Opponent's fast move lands next turn for KO, our charged move KOs now -> throw Charged",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::AnyCharged,
        });
    }

    // P5: Optimal move timing vs 5-turn Incinerate on aligned turn (busy == 0): do NOT gift 4 free turns!
    {
        let mut st = mk_state(&base_specs, [4, 0, 5], [8, 0, 5], [1, 1]);
        st.tr[0].team[0].energy = 45; // Mud Shot (2t) + Mud Bomb (40E) vs Incinerate (5t, busy=0, 0E).
        st.tr[1].team[0].energy = 0;
        st.tr[1].team[0].busy = 0;
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P05_timing_avoid_incinerate_align",
            category: "timing",
            desc: "2-turn Mud Shot vs 5-turn Incinerate at alignment (busy=0, 0E): throw Fast to avoid gifting 4 free turns",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Fast),
        });
    }

    // P6: Optimal move timing window (opponent Incinerate at busy == 1, 0 free turns gifted) -> throw!
    {
        let mut st = mk_state(&base_specs, [4, 0, 5], [8, 0, 5], [0, 0]);
        st.tr[0].team[0].energy = 65; // Earthquake lethal on Fire opponent, 0 shields, busy=1 -> 0 free turns!
        st.tr[1].team[0].hp = 95;
        st.tr[1].team[0].energy = 40;
        st.tr[1].team[0].busy = 1;
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P06_timing_throw_on_busy1",
            category: "timing",
            desc: "Opponent Incinerate at busy=1 (0 free turns gifted) and lethal Earthquake ready -> throw Charged",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::AnyCharged,
        });
    }

    // P7: Cheapest lethal (Surf 40E vs Hydro Pump 75E against 45 HP unshielded target with bench alive).
    {
        let mut st = mk_state(&base_specs, [12, 0, 5], [0, 4, 5], [0, 0]);
        st.tr[0].team[0].energy = 80; // Both Surf (40E, ~50 dmg) and Hydro Pump (75E, ~100 dmg) KO 45 HP!
        st.tr[1].team[0].hp = 42;
        st.tr[1].team[0].energy = 40; // Threatens KO if we don't throw now.
        st.tr[0].team[0].hp = 35;
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P07_cheapest_lethal",
            category: "move_choice",
            desc: "Both Surf (40E) and Hydro Pump (75E) KO unshielded target with bench alive -> pick cheaper Surf",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Charged(0)),
        });
    }

    // P8: Never bait into 0 shields (Move 0 resisted chip 35E vs Move 1 super-effective Earthquake 65E).
    {
        let mut st = mk_state(&base_specs, [13, 0, 5], [5, 0, 4], [0, 0]);
        st.tr[0].team[0].energy = 70; // Fire/Flying? Wait: Flying resists Ground! Use Fire-only (8) as target!
        st.tr[1] = Trainer3::new(&base_specs, [8, 0, 4], 0);
        st.tr[1].team[0].hp = 90; // Earthquake SE vs Fire deals ~115 (KO); Grass resist_chip deals ~18!
        st.tr[1].team[0].energy = 60; // Fire opponent threatens lethal if we don't KO!
        st.tr[0].team[0].hp = 45;
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P08_no_bait_zero_shields",
            category: "move_choice",
            desc: "0 shields on Fire opponent at 90 HP: throw SE Earthquake (KO), never resisted Grass bait",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Charged(1)),
        });
    }

    // P9: Must shield lethal nuke when we hold 80 energy on our last mon to sweep opponent's last mon.
    {
        let mut st = mk_state(&base_specs, [1, 0, 4], [2, 0, 4], [1, 0]);
        st.tr[0].team[1] = fainted_side(0, &base_specs[0]);
        st.tr[0].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[1].team[1] = fainted_side(0, &base_specs[0]);
        st.tr[1].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[0].team[0].hp = 100;
        st.tr[0].team[0].energy = 80; // Hydro Pump KOs 90 HP elec_nuker right after shielding!
        st.tr[1].team[0].hp = 90;
        st.tr[1].team[0].energy = 55;
        st.pending = Some(PendingShield {
            attacker: 1,
            defender: 0,
            mv: thunderbolt,
            energy_before: 55,
            cmp: false,
            has_queued: false,
            queued_mv: MoveSpec::default(),
        });
        out.push(Puzzle {
            id: "P09_must_shield_wincon",
            category: "shield",
            desc: "1v1 endgame, 1 shield vs 0: shielding lethal Thunderbolt lets our loaded Hydro Pump win immediately",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Shield(true)),
        });
    }

    // P10: Must NOT shield double-resisted chip move when opponent has a nuke closer in the back.
    {
        let mut st = mk_state(&base_specs, [5, 1, 0], [6, 2, 4], [1, 0]);
        st.tr[0].team[2] = fainted_side(0, &base_specs[0]);
        st.tr[1].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[0].team[0].hp = 140; // Fire/Flying double-resists Grass Leaf Blade (~22 dmg) and KOs Grass easily; Water/Flying needs shield vs Elec in back!
        st.tr[1].team[0].hp = 20;
        st.tr[1].team[0].energy = 35;
        st.pending = Some(PendingShield {
            attacker: 1,
            defender: 0,
            mv: leaf_blade,
            energy_before: 35,
            cmp: false,
            has_queued: false,
            queued_mv: MoveSpec::default(),
        });
        out.push(Puzzle {
            id: "P10_no_shield_double_resisted",
            category: "shield",
            desc: "Full-HP Fire/Flying vs double-resisted Leaf Blade from 20 HP Grass, Elec closer in back -> save shield",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Shield(false)),
        });
    }

    // P11: Must NOT burn last shield on a 1 HP / 0 energy active mon doomed to 1 fast move, with loaded closer in back.
    {
        let mut st = mk_state(&base_specs, [0, 1, 4], [2, 5, 6], [1, 0]);
        st.tr[0].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[1].team[1] = fainted_side(5, &base_specs[5]);
        st.tr[1].team[2] = fainted_side(6, &base_specs[6]);
        st.tr[0].team[0].hp = 1;
        st.tr[0].team[0].energy = 0; // Even if shielded, 1 shield damage KOs a 1 HP mon!!
        st.tr[0].team[1].hp = 140;
        st.tr[0].team[1].energy = 80; // Water/Flying needs that shield vs Elec_nuker to fire Hydro Pump and win!
        st.tr[1].team[0].hp = 95;
        st.tr[1].team[0].energy = 55;
        st.pending = Some(PendingShield {
            attacker: 1,
            defender: 0,
            mv: thunderbolt,
            energy_before: 55,
            cmp: false,
            has_queued: false,
            queued_mv: MoveSpec::default(),
        });
        out.push(Puzzle {
            id: "P11_no_shield_1hp_doomed",
            category: "shield",
            desc: "1 HP active dies even through a shield (1 dmg); bench closer needs the shield to win -> Shield(false)",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Shield(false)),
        });
    }

    // P12: Obvious sac-swap — 1 HP dead-weight bench mon absorbs lethal nuke to save loaded closer (0 shields).
    {
        let mut st = mk_state(&base_specs, [1, 0, 4], [2, 5, 6], [0, 0]);
        st.tr[0].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[1].team[1] = fainted_side(5, &base_specs[5]);
        st.tr[1].team[2] = fainted_side(6, &base_specs[6]);
        st.tr[0].team[0].hp = 110;
        st.tr[0].team[0].energy = 70; // Water/Flying 1 fast away from Hydro Pump KO on Elec, loses to Thunderbolt NOW!
        st.tr[0].team[1].hp = 1; // 1 HP Normal sac-swap target!
        st.tr[0].team[1].energy = 0;
        st.tr[1].team[0].hp = 95;
        st.tr[1].team[0].energy = 55; // Elec has lethal Thunderbolt ready right now!
        st.tr[0].switch_cd = 0;
        out.push(Puzzle {
            id: "P12_sac_swap_1hp",
            category: "catch_sac",
            desc: "0 shields, opponent throws lethal Thunderbolt; 1 HP bench sac saves our 70E Water/Flying -> Switch(1)",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Switch(1)),
        });
    }

    // P13: Obvious resistant catch — swap Ground into Electric's double-SE Thunderbolt on Water/Flying!
    {
        let mut st = mk_state(&base_specs, [1, 4, 0], [2, 5, 6], [0, 0]);
        st.tr[0].team[2] = fainted_side(0, &base_specs[0]);
        st.tr[1].team[2] = fainted_side(6, &base_specs[6]);
        st.tr[0].team[0].hp = 110;
        st.tr[0].team[0].energy = 50; // Water/Flying takes ~180 dmg (OHKO) from Thunderbolt; needs to live for Fire/Flying in back!
        st.tr[0].team[1].hp = 150; // Full-HP Ground double-resists Thunderbolt (~25 dmg) and crushes Elec!
        st.tr[1].team[0].hp = 120;
        st.tr[1].team[0].energy = 55; // Elec ready to throw Thunderbolt!
        st.tr[1].switch_cd = 80; // Elec is switch-locked too!
        st.tr[0].switch_cd = 0;
        out.push(Puzzle {
            id: "P13_resistant_catch_ground",
            category: "catch_sac",
            desc: "Water/Flying faces locked-in Electric at Thunderbolt energy with Ground on bench -> Switch(1)",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Switch(1)),
        });
    }

    // P14: Self-debuff discipline — do NOT throw -2 DEF Wild Charge at 45E while switch-locked vs 2 shields!
    {
        let mut st = mk_state(&base_specs, [3, 0, 5], [0, 4, 6], [2, 2]);
        st.tr[0].team[0].energy = 45; // Exact 1 Wild Charge; throwing now gives -2 DEF while switch-locked against 2 shields!
        st.tr[0].switch_cd = 70;
        st.tr[1].team[0].energy = 20;
        out.push(Puzzle {
            id: "P14_self_debuff_overfarm",
            category: "debuff",
            desc: "Switch-locked Wild Charge user at 45E vs 2 shields & full HP: overfarm toward back-to-back instead of debuffing",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Fast),
        });
    }

    // P15: Self-debuff exception — DO throw Wild Charge when it KOs unshielded target before we die!
    {
        let mut st = mk_state(&base_specs, [3, 0, 5], [0, 4, 6], [0, 0]);
        st.tr[0].team[0].hp = 15;
        st.tr[0].team[0].energy = 45;
        st.tr[0].switch_cd = 70;
        st.tr[1].team[0].hp = 65; // Wild Charge deals ~75 (KO), fast move deals ~4!
        st.tr[1].team[0].energy = 40; // Opponent would KO us if we hold!
        out.push(Puzzle {
            id: "P15_self_debuff_take_ko",
            category: "debuff",
            desc: "Wild Charge KOs unshielded target while we are at 15 HP -> take the KO immediately",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Charged(0)),
        });
    }

    // P16: Forced switch-in after KO — send Fire/Flying into locked-in Grass, NEVER Water/Ground!
    {
        let mut st = mk_state(&base_specs, [0, 7, 5], [6, 0, 4], [1, 1]);
        st.tr[0].team[0].hp = 0; // Active fainted -> Forced switch between slot 1 (Water/Ground) and slot 2 (Fire/Flying)!
        st.tr[1].switch_cd = 80; // Opponent's Grass is switch-locked!
        out.push(Puzzle {
            id: "P16_forced_switch_counter",
            category: "alignment",
            desc: "Forced switch into locked-in Grass: pick Fire/Flying (slot 2), never quad-weak Water/Ground (slot 1)",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Switch(2)),
        });
    }

    // P17: Switch-lock discipline — NEVER voluntarily switch out of a hard-winning alignment!
    {
        let mut st = mk_state(&base_specs, [5, 7, 1], [6, 0, 4], [2, 2]);
        st.tr[0].switch_cd = 0;
        st.tr[1].switch_cd = 80; // Opponent's Grass is switch-locked against our Fire/Flying!
        st.tr[0].team[0].energy = 20;
        st.tr[1].team[0].energy = 10;
        out.push(Puzzle {
            id: "P17_keep_winning_alignment",
            category: "alignment",
            desc: "Fire/Flying dominates locked-in Grass with Water bench -> never voluntarily switch away",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::NotSwitch,
        });
    }

    // P18: Mimikyu Disguise intact — at 100 energy (cannot farm more!), break Disguise with cheaper Surf (40E), NEVER Hydro Pump (75E)!
    {
        let mut st = mk_state(&base_specs, [12, 0, 5], [9, 0, 5], [0, 0]);
        st.tr[0].team[0].energy = 100; // Capped energy: throwing Surf leaves 60E; Hydro Pump leaves only 25E for 0 dmg!
        st.tr[1].team[0].form_state = 0; // Intact Disguise!
        st.tr[0].switch_cd = 60;
        out.push(Puzzle {
            id: "P18_mimikyu_cheap_disguise_break",
            category: "forms",
            desc: "Mimikyu with intact Disguise at 100E and 0 shields: break Disguise with 40E Surf, never waste 75E Hydro Pump",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Charged(0)),
        });
    }

    // P19: Post-charged 0-turn switch (live GBL rule) — immediately after a Charged Attack, switching into 1-turn
    // Water Gun (4 dmg) KOs 8 HP Fire/Flying in 2 turns (double-KO leaving bench Grass alive -> WIN), whereas staying in
    // loses Grass to Ember and lets Fire/Flying reach 50E Flame Charge to sweep! (A 1-turn switch would also lose.)
    {
        let mut st = mk_state(&base_specs, [6, 1, 0], [5, 0, 4], [0, 0]);
        st.tr[0].team[0].hp = 8; // Grass lead dies in 1 Ember (9 dmg).
        st.tr[0].team[1].hp = 4; // Water/Flying bench dies in 1 Ember (4 dmg), deals 4 dmg per 1-turn Water Gun.
        st.tr[0].team[2] = fainted_side(0, &base_specs[0]);
        st.tr[1].team[0].hp = 8; // Fire/Flying active dies in 2 Water Guns (8 dmg).
        st.tr[1].team[0].energy = 43; // 1 Ember (+7E) reaches 50E Flame Charge!
        st.tr[1].team[1] = fainted_side(0, &base_specs[0]);
        st.tr[1].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[1].switch_cd = 60;
        st.after_charged = true;
        out.push(Puzzle {
            id: "P19_post_charged_0turn_switch",
            category: "switch",
            desc: "Post-charged 0-turn switch lets 4 HP Water Gun land 2 hits vs 8 HP Fire/Flying (leaving Grass alive to win)",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Switch(1)),
        });
    }

    // P20: Real-time 270 s (540-tick) battle clock timeout — at clock = 524 (8.0 s left), throwing a 10 s (+20 tick)
    // Charged Move burns out the clock (544 >= 540) to lock in a 2-vs-1 timeout victory, whereas throwing Fast moves
    // gets both 9 HP Grass Pokémon farmed down by Ember before time expires!
    {
        let mut st = mk_state(&base_specs, [6, 6, 0], [5, 0, 4], [0, 1]);
        st.turn = 200;
        st.clock = 524; // 8.0 s remaining out of 4:30 (270 s = 540 ticks).
        st.tr[0].team[0].hp = 10; // Survives 1 sneaked Ember (9 dmg) at 1 HP -> keeps 2 alive at timeout!
        st.tr[0].team[0].energy = 35; // Leaf Blade ready.
        st.tr[0].team[1].hp = 9; // Dies in 1 Ember if Side 0 doesn't burn the clock immediately.
        st.tr[0].team[2] = fainted_side(0, &base_specs[0]);
        st.tr[0].switch_cd = 60;
        st.tr[1].team[0].hp = 145;
        st.tr[1].team[1] = fainted_side(0, &base_specs[0]);
        st.tr[1].team[2] = fainted_side(4, &base_specs[4]);
        st.tr[1].switch_cd = 60;
        out.push(Puzzle {
            id: "P20_realtime_270s_timeout",
            category: "clock",
            desc: "8 s left on the 4:30 clock with 2 vs 1 Pokémon alive: throw Charged Move (+10 s) to win on timeout",
            specs: base_specs.clone(),
            state: st,
            side: 0,
            expect: Expect::Exact(Act::Charged(0)),
        });
    }

    out
}

fn simple_choice(st: &SimState3, specs: &[SpeciesSpec], side: usize, rng: &mut Rng) -> Act {
    if let Some(ps) = st.pending {
        if ps.defender as usize != side {
            return Act::Fast;
        }
        let d_tr = &st.tr[side];
        let a_tr = &st.tr[ps.attacker as usize];
        let mut d = d_tr.team[d_tr.active as usize];
        d.shields = d_tr.shields;
        let a = &a_tr.team[a_tr.active as usize];
        return Act::Shield(decide_shield_mixed(&d, &specs[d.spec_idx as usize], a, &specs[a.spec_idx as usize], &ps.mv, ps.energy_before, rng, false));
    }
    let t = &st.tr[side];
    if t.team[t.active as usize].hp <= 0 {
        let (b, nb) = t.bench_alive();
        if nb <= 1 {
            return Act::Switch(b[0]);
        }
        let opp_tr = &st.tr[1 - side];
        let oa = &opp_tr.team[opp_tr.active as usize];
        let osp = &specs[oa.spec_idx as usize];
        let m0 = &t.team[b[0] as usize];
        let m1 = &t.team[b[1] as usize];
        let s0 = crate::engine::static_matchup(m0, &specs[m0.spec_idx as usize], oa, osp, t.shields, opp_tr.shields);
        let s1 = crate::engine::static_matchup(m1, &specs[m1.spec_idx as usize], oa, osp, t.shields, opp_tr.shields);
        return Act::Switch(if s0 >= s1 { b[0] } else { b[1] });
    }
    let (l, n) = legal_turn_actions(st, specs, side);
    rollout_action_with_nn(st, specs, side, &l[..n], None, rng, 0.0)
}

pub struct PuzzleOutcome {
    pub id: &'static str,
    pub category: &'static str,
    pub expected: String,
    pub got: Act,
    pub passed: bool,
    pub detail: String,
}

/// Evaluates a bot configuration on every canonical puzzle.
pub fn evaluate(net: Option<&ValueNet>, iters: u32, use_policy: bool, wide: bool, simple_only: bool) -> Vec<PuzzleOutcome> {
    let puzzles = build_puzzles();
    let prev_wide = WIDE_SWITCHES.with(|w| w.replace(wide));
    let prev_pol = USE_POLICY.with(|u| u.replace(use_policy));
    let prev_mix = ROOT_MIX.with(|m| m.replace(false));
    let mut results = Vec::with_capacity(puzzles.len());
    for (idx, p) in puzzles.iter().enumerate() {
        let mut st = p.state;
        fast_forward(&mut st, &p.specs);
        let mut rng = Rng::new(2026_1213 ^ (idx as u64 * 7919 + 1));
        let (got, detail) = if simple_only {
            (simple_choice(&st, &p.specs, p.side, &mut rng), String::new())
        } else {
            let ((a0, a1, _, _), rs) = mcts_search_root(&st, &p.specs, iters, net, if net.is_some() { 1.0 } else { 0.0 }, 0.90, &mut rng);
            let mine = if p.side == 0 { &rs.a } else { &rs.b };
            let det = mine
                .iter()
                .map(|&(a, n, v)| format!("{}:{}({:.3})", fmt_act(a), n, if p.side == 0 { v } else { 1.0 - v }))
                .collect::<Vec<_>>()
                .join(" ");
            (if p.side == 0 { a0 } else { a1 }, det)
        };
        results.push(PuzzleOutcome {
            id: p.id,
            category: p.category,
            expected: p.expect.label(),
            got,
            passed: p.expect.matches(got),
            detail,
        });
    }
    WIDE_SWITCHES.with(|w| w.set(prev_wide));
    USE_POLICY.with(|u| u.set(prev_pol));
    ROOT_MIX.with(|m| m.set(prev_mix));
    results
}

pub fn run_cli(net: &ValueNet, iters: u32, has_policy: bool) {
    let configs: Vec<(&str, bool, bool, bool)> = if has_policy {
        vec![
            ("Simple AI", false, true, true),
            ("MCTS UCB", false, true, false),
            ("MCTS PUCT (policy)", true, true, false),
        ]
    } else {
        vec![("Simple AI", false, true, true), ("MCTS UCB", false, true, false)]
    };
    let all: Vec<(&str, Vec<PuzzleOutcome>)> = configs
        .iter()
        .map(|&(name, pol, wide, simple)| (name, evaluate(Some(net), iters, pol, wide, simple)))
        .collect();
    println!("=== Canonical Tactical Puzzles ({} positions, MCTS{iters}, wide) ===", all[0].1.len());
    print!("{:<34} {:<11} {:<12}", "Puzzle", "Category", "Expected");
    for (name, _) in &all {
        print!(" | {:<18}", name);
    }
    println!();
    let n = all[0].1.len();
    for i in 0..n {
        let r0 = &all[0].1[i];
        print!("{:<34} {:<11} {:<12}", r0.id, r0.category, r0.expected);
        for (_, rows) in &all {
            let r = &rows[i];
            let mark = if r.passed { "OK" } else { "FAIL" };
            print!(" | {:<4} {:<13}", mark, fmt_act(r.got));
        }
        println!();
        for (name, rows) in &all {
            let r = &rows[i];
            if !r.passed && !r.detail.is_empty() {
                println!("    [{name}] {}", r.detail);
            }
        }
    }
    println!();
    for (name, rows) in &all {
        let ok = rows.iter().filter(|r| r.passed).count();
        println!("  {:<22}: {:>2}/{n} ({:.1} %)", name, ok, 100.0 * ok as f64 / n as f64);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::{buff_mode, resolve_charged_move, seed_buff_rng, set_buff_mode};

    #[test]
    fn puzzles_are_valid_decision_states() {
        let ps = build_puzzles();
        assert_eq!(ps.len(), 20);
        for p in &ps {
            assert!(!p.state.is_terminal(), "puzzle {} starts terminal", p.id);
        }
    }

    #[test]
    fn post_charged_zero_turn_switch_matches_live_gbl() {
        let ps = build_puzzles();
        let p19 = ps.iter().find(|p| p.id == "P19_post_charged_0turn_switch").unwrap();
        let mut rng = Rng::new(1);

        // With `after_charged = true`, switching to Water/Flying (slot 1) takes 0 turns: Water Gun #1 lands on turn 0
        // and Water Gun #2 finishes Fire/Flying on turn 1, winning with bench Grass alive.
        let mut st_zero = p19.state;
        assert!(st_zero.after_charged);
        crate::mcts::step_state(&mut st_zero, &p19.specs, Act::Switch(1), Act::Fast, &mut rng);
        assert_eq!(st_zero.tr[0].active, 1);
        assert_eq!(st_zero.tr[1].team[0].hp, 4, "Water Gun #1 must land on turn 0 (0-turn switch)");
        assert!(!st_zero.after_charged);
        crate::mcts::step_state(&mut st_zero, &p19.specs, Act::Fast, Act::Fast, &mut rng);
        assert_eq!(st_zero.tr[1].team[0].hp, 0, "Water Gun #2 finishes Fire/Flying on turn 1");
        assert!(st_zero.is_terminal());
        assert_eq!(st_zero.eval_terminal().0, 0, "Side 0 wins via 0-turn post-charged switch");

        // Same position WITHOUT `after_charged` (mid-battle 1-turn switch): Turn 0 is spent switching, so Fire/Flying
        // survives Turn 1 at 4 HP while KOing Water/Flying and reaching 50E Flame Charge.
        let mut st_normal = p19.state;
        st_normal.after_charged = false;
        crate::mcts::step_state(&mut st_normal, &p19.specs, Act::Switch(1), Act::Fast, &mut rng);
        assert_eq!(st_normal.tr[1].team[0].hp, 8, "Normal mid-battle switch takes 1 turn (no Water Gun on turn 0)");
        crate::mcts::step_state(&mut st_normal, &p19.specs, Act::Fast, Act::Fast, &mut rng);
        assert_eq!(st_normal.tr[1].team[0].hp, 4, "Fire/Flying survives turn 1 at 4 HP");
        assert_eq!(st_normal.tr[0].team[1].hp, 0, "Water/Flying faints to Ember");
    }

    #[test]
    fn realtime_270s_clock_ticks_20_per_charged_move_and_times_out() {
        let ps = build_puzzles();
        let p20 = ps.iter().find(|p| p.id == "P20_realtime_270s_timeout").unwrap();
        let mut rng = Rng::new(2);

        // Shielded Charged Move advances clock by 20 half-second ticks (10.0 s): 524 -> 544 >= 540 -> immediate timeout win!
        let mut st = p20.state;
        crate::mcts::step_state(&mut st, &p20.specs, Act::Charged(0), Act::Fast, &mut rng);
        assert!(st.pending.is_some());
        crate::mcts::step_state(&mut st, &p20.specs, Act::Fast, Act::Shield(true), &mut rng);
        assert_eq!(st.clock, 544, "Charged Move (even shielded) advances clock by 20 ticks (10.0 s)");
        assert_eq!(st.turn, 201, "Discrete turn counter still increments by 1");
        assert!(st.is_terminal(), "clock >= 540 (270 s) terminates the match");
        assert_eq!(st.eval_terminal().0, 0, "Side 0 wins timeout 2-vs-1");

        // Unshielded Charged Move advances clock by the exact same 20 ticks (10.0 s).
        let mut st_un = p20.state;
        crate::mcts::step_state(&mut st_un, &p20.specs, Act::Charged(0), Act::Fast, &mut rng);
        crate::mcts::step_state(&mut st_un, &p20.specs, Act::Fast, Act::Shield(false), &mut rng);
        assert_eq!(st_un.clock, 544, "Unshielded Charged Move also advances clock by 20 ticks (10.0 s)");
        assert!(st_un.is_terminal());
    }

    #[test]
    fn probabilistic_buffs_respect_buff_mode() {
        let prev = buff_mode();
        let scald = MoveSpec {
            uid: 999,
            move_type: T_WATER,
            power: 85.0,
            energy: 50,
            energy_gain: 0,
            turns: 1,
            opp_atk: -1,
            buff_chance: 0.30,
            ..Default::default()
        };
        let sp = mon([T_WATER, -1], 125.0, 125.0, 200, fast_mv(1, T_WATER, 5.0, 5, 2), &[scald]);
        // Guaranteed mode (0): 30% buff never applies.
        set_buff_mode(0);
        let (mut a, mut b) = (SideState::new(0, &sp, 0, true), SideState::new(0, &sp, 0, true));
        a.energy = 50;
        resolve_charged_move(&mut a, &sp, &mut b, &sp, &scald, Some(true), 1.0);
        assert_eq!(b.atk_stage, 0);
        // Always mode (2): 30% buff always applies.
        set_buff_mode(2);
        let (mut a, mut b) = (SideState::new(0, &sp, 0, true), SideState::new(0, &sp, 0, true));
        a.energy = 50;
        resolve_charged_move(&mut a, &sp, &mut b, &sp, &scald, Some(true), 1.0);
        assert_eq!(b.atk_stage, -1);
        // Random mode (1): procs ~30% across 2000 trials.
        set_buff_mode(1);
        seed_buff_rng(42);
        let mut procs = 0usize;
        for _ in 0..2000 {
            let (mut a, mut b) = (SideState::new(0, &sp, 0, true), SideState::new(0, &sp, 0, true));
            a.energy = 50;
            resolve_charged_move(&mut a, &sp, &mut b, &sp, &scald, Some(true), 1.0);
            if b.atk_stage == -1 {
                procs += 1;
            }
        }
        assert!((520..=680).contains(&procs), "expected ~600 procs (30%), got {procs}");
        // Never mode (3): even guaranteed buff does not apply.
        set_buff_mode(3);
        let guar = MoveSpec { buff_chance: 1.0, ..scald };
        let (mut a, mut b) = (SideState::new(0, &sp, 0, true), SideState::new(0, &sp, 0, true));
        a.energy = 50;
        resolve_charged_move(&mut a, &sp, &mut b, &sp, &guar, Some(true), 1.0);
        assert_eq!(b.atk_stage, 0);
        set_buff_mode(prev);
    }
}
