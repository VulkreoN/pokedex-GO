//! Exact Pokémon GO PvP Game Master IEEE-754 float32 constants, 18×18 type chart, and fast PRNG.

/// Exact Niantic Game Master `float32` multipliers promoted to `f64` (identical to JS `Math.fround`).
pub const GM_BONUS: f64 = 1.3_f32 as f64; // 1.2999999523162841796875
pub const GM_STAB: f64 = 1.2_f32 as f64; // 1.2000000476837158203125
pub const GM_SE: f64 = 1.6_f32 as f64; // 1.60000002384185791015625
pub const GM_NVE: f64 = 0.625;
pub const GM_IMM: f64 = 0.390625;

/// Niantic `COMBAT_SETTINGS.roundDurationSeconds = 270.0` (4 min 30 s = 540 half-second ticks),
/// advancing in real time (+1 tick on fast turns, +20 ticks = 10.0 s on every Charged Move).
pub const MAX_BATTLE_TURNS: u16 = 540; // 270 s (4m30s)
pub const SWITCH_COOLDOWN_TURNS: u16 = 90; // 45 s (Sept. 2025 – present)
/// Extra half-second ticks elapsed during a Charged Move minigame + animation (+1 turn + 19 = 20 ticks = 10.0 s),
/// measured on 60 fps GBL VODs (shielded & unshielded alike) and matching `minigameDurationSeconds = 7.0` + animation.
pub const CHARGED_ANIM_SWITCH_TICKS: u16 = 19; // +1 turn => 10.0 s total per Charged Move

pub const NUM_TYPES: usize = 18;

/// Default seed of CMP coin flips, identical to `CMP_TIE_SEED` in `packages/shared/src/battle.ts`.
pub const CMP_TIE_SEED: u32 = 1337;

/// Coin flip of an exact CMP tie (the game picks either side): bit-for-bit mirror of `cmpTieCoin()` in battle.ts.
#[inline]
pub fn cmp_tie_coin(seed: u32, turn: u16) -> u8 {
    let mut h = seed ^ (turn as u32).wrapping_add(1).wrapping_mul(0x9e37_79b1);
    h = (h ^ (h >> 16)).wrapping_mul(0x85eb_ca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    (h >> 31) as u8
}

// Type order matching `packages/shared/src/typeChart.ts`:
// 0:normal 1:fire 2:water 3:electric 4:grass 5:ice 6:fighting 7:poison 8:ground
// 9:flying 10:psychic 11:bug 12:rock 13:ghost 14:dragon 15:dark 16:steel 17:fairy
const fn build_type_table() -> [[f64; NUM_TYPES]; NUM_TYPES] {
    let mut t = [[1.0_f64; NUM_TYPES]; NUM_TYPES];
    // normal (0)
    t[0][12] = GM_NVE; t[0][13] = GM_IMM; t[0][16] = GM_NVE;
    // fire (1)
    t[1][1] = GM_NVE; t[1][2] = GM_NVE; t[1][4] = GM_SE; t[1][5] = GM_SE;
    t[1][11] = GM_SE; t[1][12] = GM_NVE; t[1][14] = GM_NVE; t[1][16] = GM_SE;
    // water (2)
    t[2][1] = GM_SE; t[2][2] = GM_NVE; t[2][4] = GM_NVE; t[2][8] = GM_SE;
    t[2][12] = GM_SE; t[2][14] = GM_NVE;
    // electric (3)
    t[3][2] = GM_SE; t[3][3] = GM_NVE; t[3][4] = GM_NVE; t[3][8] = GM_IMM;
    t[3][9] = GM_SE; t[3][14] = GM_NVE;
    // grass (4)
    t[4][1] = GM_NVE; t[4][2] = GM_SE; t[4][4] = GM_NVE; t[4][7] = GM_NVE;
    t[4][8] = GM_SE; t[4][9] = GM_NVE; t[4][11] = GM_NVE; t[4][12] = GM_SE;
    t[4][14] = GM_NVE; t[4][16] = GM_NVE;
    // ice (5)
    t[5][1] = GM_NVE; t[5][2] = GM_NVE; t[5][4] = GM_SE; t[5][5] = GM_NVE;
    t[5][8] = GM_SE; t[5][9] = GM_SE; t[5][14] = GM_SE; t[5][16] = GM_NVE;
    // fighting (6)
    t[6][0] = GM_SE; t[6][5] = GM_SE; t[6][7] = GM_NVE; t[6][9] = GM_NVE;
    t[6][10] = GM_NVE; t[6][11] = GM_NVE; t[6][12] = GM_SE; t[6][13] = GM_IMM;
    t[6][15] = GM_SE; t[6][16] = GM_SE; t[6][17] = GM_NVE;
    // poison (7)
    t[7][4] = GM_SE; t[7][7] = GM_NVE; t[7][8] = GM_NVE; t[7][12] = GM_NVE;
    t[7][13] = GM_NVE; t[7][16] = GM_IMM; t[7][17] = GM_SE;
    // ground (8)
    t[8][1] = GM_SE; t[8][3] = GM_SE; t[8][4] = GM_NVE; t[8][7] = GM_SE;
    t[8][9] = GM_IMM; t[8][11] = GM_NVE; t[8][12] = GM_SE; t[8][16] = GM_SE;
    // flying (9)
    t[9][3] = GM_NVE; t[9][4] = GM_SE; t[9][6] = GM_SE; t[9][11] = GM_SE;
    t[9][12] = GM_NVE; t[9][16] = GM_NVE;
    // psychic (10)
    t[10][6] = GM_SE; t[10][7] = GM_SE; t[10][10] = GM_NVE; t[10][15] = GM_IMM;
    t[10][16] = GM_NVE;
    // bug (11)
    t[11][1] = GM_NVE; t[11][4] = GM_SE; t[11][6] = GM_NVE; t[11][7] = GM_NVE;
    t[11][9] = GM_NVE; t[11][10] = GM_SE; t[11][13] = GM_NVE; t[11][15] = GM_SE;
    t[11][16] = GM_NVE; t[11][17] = GM_NVE;
    // rock (12)
    t[12][1] = GM_SE; t[12][5] = GM_SE; t[12][6] = GM_NVE; t[12][8] = GM_NVE;
    t[12][9] = GM_SE; t[12][11] = GM_SE; t[12][16] = GM_NVE;
    // ghost (13)
    t[13][0] = GM_IMM; t[13][10] = GM_SE; t[13][13] = GM_SE; t[13][15] = GM_NVE;
    // dragon (14)
    t[14][14] = GM_SE; t[14][16] = GM_NVE; t[14][17] = GM_IMM;
    // dark (15)
    t[15][6] = GM_NVE; t[15][10] = GM_SE; t[15][13] = GM_SE; t[15][15] = GM_NVE;
    t[15][17] = GM_NVE;
    // steel (16)
    t[16][1] = GM_NVE; t[16][2] = GM_NVE; t[16][3] = GM_NVE; t[16][5] = GM_SE;
    t[16][12] = GM_SE; t[16][16] = GM_NVE; t[16][17] = GM_SE;
    // fairy (17)
    t[17][1] = GM_NVE; t[17][6] = GM_SE; t[17][7] = GM_NVE; t[17][14] = GM_SE;
    t[17][15] = GM_SE; t[17][16] = GM_NVE;
    t
}

pub static GM_TYPE_TABLE: [[f64; NUM_TYPES]; NUM_TYPES] = build_type_table();

#[inline(always)]
pub fn gm_effectiveness(atk_type: i8, def_types: [i8; 2]) -> f64 {
    if atk_type < 0 {
        return 1.0;
    }
    let row = &GM_TYPE_TABLE[atk_type as usize];
    let mut m = 1.0;
    if def_types[0] >= 0 {
        m *= row[def_types[0] as usize];
    }
    if def_types[1] >= 0 {
        m *= row[def_types[1] as usize];
    }
    m
}

pub static STAGE_MULT: [f64; 9] = [
    4.0 / 8.0, // -4
    4.0 / 7.0, // -3
    4.0 / 6.0, // -2
    4.0 / 5.0, // -1
    1.0,       //  0
    5.0 / 4.0, // +1
    6.0 / 4.0, // +2
    7.0 / 4.0, // +3
    8.0 / 4.0, // +4
];

#[inline(always)]
pub fn clamp_stage(s: i8) -> i8 {
    s.clamp(-4, 4)
}

#[inline(always)]
pub fn stage_mult(s: i8) -> f64 {
    STAGE_MULT[(clamp_stage(s) + 4) as usize]
}

/// Fast deterministic `Xoshiro256**` PRNG (seeded via SplitMix64).
#[derive(Clone, Copy)]
pub struct Rng {
    s: [u64; 4],
}

impl Rng {
    pub fn new(mut seed: u64) -> Self {
        let mut s = [0u64; 4];
        for slot in &mut s {
            seed = seed.wrapping_add(0x9e3779b97f4a7c15);
            let mut z = seed;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            *slot = z ^ (z >> 31);
        }
        Self { s }
    }

    #[inline(always)]
    pub fn next_u64(&mut self) -> u64 {
        let res = self.s[1].wrapping_mul(5).rotate_left(7).wrapping_mul(9);
        let t = self.s[1] << 17;
        self.s[2] ^= self.s[0];
        self.s[3] ^= self.s[1];
        self.s[1] ^= self.s[2];
        self.s[0] ^= self.s[3];
        self.s[2] ^= t;
        self.s[3] = self.s[3].rotate_left(45);
        res
    }

    #[inline(always)]
    pub fn f64(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 * (1.0 / ((1u64 << 53) as f64))
    }

    #[inline(always)]
    pub fn usize(&mut self, bound: usize) -> usize {
        ((self.next_u64() as u128 * bound as u128) >> 64) as usize
    }
}

#[cfg(test)]
mod tests {
    use super::cmp_tie_coin;

    /// Reference flips from `cmpTieCoin(seed, t * 7)` in packages/shared/src/battle.ts (t = 0..63).
    #[test]
    fn cmp_tie_coin_matches_typescript() {
        let cases: [(u32, &str); 4] = [
            (0, "0111100000001101101001010100010110110100010011110010010111010011"),
            (1337, "1101001100110101100011101000001100100000110101001110101010010101"),
            (0xffff_ffff, "0101100000000010011100100011000101110100011011010011001101011001"),
            (42, "0101000101100010001000000001001111110000111101001000101000000000"),
        ];
        for (seed, expected) in cases {
            let got: String = (0..64u16).map(|t| char::from(b'0' + cmp_tie_coin(seed, t * 7))).collect();
            assert_eq!(got, expected, "seed {seed}");
        }
    }
}
