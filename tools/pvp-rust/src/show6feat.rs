//! Inputs of the Show 6 line model: what one line (lead + two in the back) faces from another, read off 1v1 battles.
//! Mirrored line for line by `show6LineFeatures` in `packages/shared/src/battleShow6.ts`, which computes the same 1v1
//! battles with the TypeScript engine (strict 1v1 parity is what `verify` checks).
//!
//! Layout (32 values in −1..1, side A's view, `r` = A's battle rating / 1000 mapped to 2r − 1):
//! - 0..27: `r` of each A slot against each B slot at 0-0, 1-1 and 2-2 shields (`s * 9 + i * 3 + j`). Slot 0 is the
//!   lead; the two in the back are sorted by how well they do against the other line at 1-1 (best first), because their
//!   order never changes a battle.
//! - 27..31: lead against lead with a shield edge: 2-1, 1-2, 1-0, 0-1.
//! - 31: unused (0).
//!
//! Swapping the sides transposes the matrices and negates them, and exchanges 27↔28 and 29↔30.
use crate::engine::{simulate_1v1, SpeciesSpec};
use crate::features::N_FEATURES;

/// Shield settings of the 1v1 table: the three even ones, then the lead's edges.
pub const SHIELDS: [(u8, u8); 7] = [(0, 0), (1, 1), (2, 2), (2, 1), (1, 2), (1, 0), (0, 1)];

/// Battle rating (0..1000) of each of A's six against each of B's six, for each of `SHIELDS`.
pub struct Table {
    pub r: [[[i32; 6]; 6]; 7],
}

pub fn table(specs: &[SpeciesSpec], ra: &[usize; 6], rb: &[usize; 6]) -> Table {
    let mut r = [[[0; 6]; 6]; 7];
    for (s, &(sa, sb)) in SHIELDS.iter().enumerate() {
        for i in 0..6 {
            for j in 0..6 {
                r[s][i][j] = simulate_1v1(specs, ra[i], rb[j], sa, sb, true).rating_a;
            }
        }
    }
    Table { r }
}

/// Lead first, then the two in the back best first against the other line at 1-1 (ties: roster order). `rows` says
/// whether this line is A (its ratings are rows) or B (columns, read as 1000 − r). Integer sums, so ties are exact.
fn canonical(t: &Table, line: [usize; 3], other: [usize; 3], rows: bool) -> [usize; 3] {
    let score = |m: usize| -> i32 { other.iter().map(|&o| if rows { t.r[1][m][o] } else { 1000 - t.r[1][o][m] }).sum() };
    let (x, y) = (line[1], line[2]);
    let (sx, sy) = (score(x), score(y));
    if sy > sx || (sy == sx && y < x) {
        [line[0], y, x]
    } else {
        [line[0], x, y]
    }
}

/// A battle rating 0..1000 as −1..1.
fn unit(r: i32) -> f32 {
    r as f32 / 500.0 - 1.0
}

/// Features of line `la` (A's roster indices, lead first) against line `lb` (B's).
pub fn line_features(t: &Table, la: [usize; 3], lb: [usize; 3]) -> [f32; N_FEATURES] {
    let a = canonical(t, la, lb, true);
    let b = canonical(t, lb, la, false);
    let mut x = [0.0_f32; N_FEATURES];
    for s in 0..3 {
        for i in 0..3 {
            for j in 0..3 {
                x[s * 9 + i * 3 + j] = unit(t.r[s][a[i]][b[j]]);
            }
        }
    }
    for k in 0..4 {
        x[27 + k] = unit(t.r[3 + k][a[0]][b[0]]);
    }
    x
}

/// The same position seen from side B.
pub fn swap_line_features(x: &[f32; N_FEATURES]) -> [f32; N_FEATURES] {
    let mut y = [0.0_f32; N_FEATURES];
    for s in 0..3 {
        for i in 0..3 {
            for j in 0..3 {
                y[s * 9 + j * 3 + i] = -x[s * 9 + i * 3 + j];
            }
        }
    }
    y[27] = -x[28];
    y[28] = -x[27];
    y[29] = -x[30];
    y[30] = -x[29];
    y
}
