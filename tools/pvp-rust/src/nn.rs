//! Compact AlphaZero MLP Value Network (`32 -> 48 (ReLU) -> 24 (ReLU) -> 1 (sigmoid)`)
//! + Adam optimizer with L2 weight decay, cosine LR schedule, exact anti-symmetric inference
//! (`V(A,B) = 0.5 * (f(x) + 1 - f(swap(x)))`), and compact rounded JSON serialization (~12 KB!).
use crate::engine::{SimState3, SpeciesSpec};
use crate::features::{
    encode_state, encode_state_f, encode_state_v2, encode_state_v2f, swap_features, swap_features_f, swap_features_v2, swap_features_v2f, N_FEATURES,
    N_FEATURES_F, N_FEATURES_V2, N_FEATURES_V2F,
};
use crate::types::Rng;

pub const H1: usize = 48;
pub const H2: usize = 24;

#[derive(Clone)]
pub struct ValueNet {
    pub w1: Vec<f32>, // H1 * N_FEATURES
    pub b1: Vec<f32>, // H1
    pub w2: Vec<f32>, // H2 * H1
    pub b2: Vec<f32>, // H2
    pub w3: Vec<f32>, // H2
    pub b3: f32,
    /// A larger net on `encode_state_v2` (trained by tools/pvp-train/train_value.py); it evaluates positions instead
    /// of the small one above when present.
    pub big: Option<Mlp>,
    /// Read positions from side A's view only (half the cost), as `SINGLE_VIEW` does for every net.
    pub single_view: bool,
}

/// Which state encoding an `Mlp` reads.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum MlpInputs {
    /// `encode_state_v2` (77 values: per-Pokémon blocks and the 3×3 matchups).
    V2,
    /// `encode_state_f`: the small net's 32 values plus the special forms (Aegislash, Cramorant, Morpeko, Minior,
    /// Mimikyu on the bench).
    V1F,
    /// `encode_state_v2f`: the 77 values of `V2` plus the special forms.
    V2F,
}

/// A ReLU perceptron of any size (`arch`: inputs, hidden…, 1), sigmoid output, input scaling folded into layer 0.
#[derive(Clone)]
pub struct Mlp {
    /// Per layer: rows (outputs), columns (inputs), row-major weights, biases.
    pub layers: Vec<(usize, usize, Vec<f32>, Vec<f32>)>,
    pub inputs: MlpInputs,
}

/// Nets read a position from side A's view only, instead of averaging both views (half the cost; they are trained on
/// both views). For every thread.
pub static SINGLE_VIEW: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Widest layer `Mlp::forward` handles without allocating.
const MLP_MAX_WIDTH: usize = 512;

impl Mlp {
    /// The last layer's raw outputs (logits) into `out` (as many as it has); returns how many.
    pub fn outputs(&self, x: &[f32], out: &mut [f32]) -> usize {
        let (a, n) = self.run(x);
        let n = n.min(out.len());
        out[..n].copy_from_slice(&a[..n]);
        n
    }

    fn run(&self, x: &[f32]) -> ([f32; MLP_MAX_WIDTH], usize) {
        let mut a = [0.0_f32; MLP_MAX_WIDTH];
        let mut b = [0.0_f32; MLP_MAX_WIDTH];
        a[..x.len()].copy_from_slice(x);
        let last = self.layers.len().saturating_sub(1);
        for (k, (rows, cols, w, bias)) in self.layers.iter().enumerate() {
            let x = &a[..*cols];
            for r in 0..*rows {
                let row = &w[r * cols..(r + 1) * cols];
                // Eight running sums the compiler turns into vector lanes (one sum would chain every add).
                let mut acc = [0.0_f32; 8];
                let (rc, xc) = (row.chunks_exact(8), x.chunks_exact(8));
                let (rt, xt) = (rc.remainder(), xc.remainder());
                for (rw, xw) in rc.zip(xc) {
                    for l in 0..8 {
                        acc[l] += rw[l] * xw[l];
                    }
                }
                let mut z = bias[r] + ((acc[0] + acc[4]) + (acc[1] + acc[5])) + ((acc[2] + acc[6]) + (acc[3] + acc[7]));
                for (rw, xw) in rt.iter().zip(xt) {
                    z += rw * xw;
                }
                b[r] = if k < last && z < 0.0 { 0.0 } else { z };
            }
            std::mem::swap(&mut a, &mut b);
        }
        (a, self.layers.last().map_or(0, |l| l.0))
    }

    pub fn forward(&self, x: &[f32]) -> f32 {
        let (a, _) = self.run(x);
        let sig = |z: f32| 1.0 / (1.0 + (-z.clamp(-30.0, 30.0)).exp());
        if self.layers.last().is_some_and(|l| l.0 == 2) {
            // Two outputs (win, rating): the battle's reward as the searches count it (`engine::WIN_SHARE`).
            let share = crate::engine::win_share() as f32;
            return share * sig(a[0]) + (1.0 - share) * sig(a[1]);
        }
        sig(a[0])
    }

    /// Side A's value (its win chance, or with two outputs the battle's reward), read from both sides and averaged
    /// (side B's view is the encoding's side swap), or from side A's view only when `single` (half the cost).
    pub fn value_view(&self, st: &SimState3, specs: &[SpeciesSpec], single: bool) -> f64 {
        if single {
            let p = match self.inputs {
                MlpInputs::V2 => self.forward(&encode_state_v2(st, specs)),
                MlpInputs::V1F => self.forward(&encode_state_f(st, specs)),
                MlpInputs::V2F => self.forward(&encode_state_v2f(st, specs)),
            };
            return p as f64;
        }
        let (p, q) = match self.inputs {
            MlpInputs::V2 => {
                let x = encode_state_v2(st, specs);
                (self.forward(&x), self.forward(&swap_features_v2(&x)))
            }
            MlpInputs::V1F => {
                let x = encode_state_f(st, specs);
                (self.forward(&x), self.forward(&swap_features_f(&x)))
            }
            MlpInputs::V2F => {
                let x = encode_state_v2f(st, specs);
                (self.forward(&x), self.forward(&swap_features_v2f(&x)))
            }
        };
        0.5 * (p as f64 + 1.0 - q as f64)
    }

    /// From `train_value.py`'s JSON: `"arch":[n_in,h1,…,1]`, then `"w0"`, `"b0"`, `"w1"`… as plain arrays.
    pub fn from_text(raw: &str) -> Self {
        let arr = |key: &str| -> Vec<f32> {
            let pat = format!("\"{key}\":[");
            let start = raw.find(&pat).unwrap_or_else(|| panic!("missing {key} in value net")) + pat.len();
            let end = raw[start..].find(']').expect("unterminated array") + start;
            raw[start..end].split(',').filter(|v| !v.trim().is_empty()).map(|v| v.trim().parse::<f32>().expect("bad float")).collect()
        };
        let arch: Vec<usize> = arr("arch").into_iter().map(|v| v as usize).collect();
        let inputs = if raw.contains("\"features\":\"v1f\"") {
            MlpInputs::V1F
        } else if raw.contains("\"features\":\"v2f\"") {
            MlpInputs::V2F
        } else {
            MlpInputs::V2
        };
        let want = match inputs {
            MlpInputs::V1F => N_FEATURES_F,
            MlpInputs::V2F => N_FEATURES_V2F,
            MlpInputs::V2 => N_FEATURES_V2,
        };
        assert_eq!(arch[0], want, "value net expects {want} inputs, got {}", arch[0]);
        assert!(arch.iter().all(|&w| w <= MLP_MAX_WIDTH), "value net layers wider than {MLP_MAX_WIDTH}");
        let layers = (0..arch.len() - 1)
            .map(|k| {
                let (cols, rows) = (arch[k], arch[k + 1]);
                let w = arr(&format!("w{k}"));
                let b = arr(&format!("b{k}"));
                assert_eq!(w.len(), rows * cols, "layer {k} weights");
                assert_eq!(b.len(), rows, "layer {k} biases");
                (rows, cols, w, b)
            })
            .collect();
        Mlp { layers, inputs }
    }
}

impl ValueNet {
    /// He-initialized MLP ready for AlphaZero self-play training.
    pub fn new(seed: u64) -> Self {
        let mut rng = Rng::new(seed);
        let mut gauss = |std: f32| -> f32 {
            let u1 = rng.f64().max(1e-12);
            let u2 = rng.f64();
            let z = (-2.0 * u1.ln()).sqrt() * (std::f64::consts::TAU * u2).cos();
            z as f32 * std
        };
        let s1 = (2.0 / N_FEATURES as f32).sqrt();
        let s2 = (2.0 / H1 as f32).sqrt();
        let s3 = (1.0 / H2 as f32).sqrt();
        Self {
            w1: (0..H1 * N_FEATURES).map(|_| gauss(s1)).collect(),
            b1: vec![0.0; H1],
            w2: (0..H2 * H1).map(|_| gauss(s2)).collect(),
            b2: vec![0.0; H2],
            w3: (0..H2).map(|_| gauss(s3)).collect(),
            b3: 0.0,
            big: None,
            single_view: false,
        }
    }

    #[inline]
    pub fn forward_raw(&self, x: &[f32; N_FEATURES]) -> f32 {
        let mut a1 = [0.0_f32; H1];
        for i in 0..H1 {
            let row = &self.w1[i * N_FEATURES..(i + 1) * N_FEATURES];
            let mut sum = self.b1[i];
            for j in 0..N_FEATURES {
                sum += row[j] * x[j];
            }
            a1[i] = if sum > 0.0 { sum } else { 0.0 };
        }
        let mut a2 = [0.0_f32; H2];
        for i in 0..H2 {
            let row = &self.w2[i * H1..(i + 1) * H1];
            let mut sum = self.b2[i];
            for j in 0..H1 {
                sum += row[j] * a1[j];
            }
            a2[i] = if sum > 0.0 { sum } else { 0.0 };
        }
        let mut logit = self.b3;
        for i in 0..H2 {
            logit += self.w3[i] * a2[i];
        }
        1.0 / (1.0 + (-logit.clamp(-12.0, 12.0)).exp())
    }

    /// Side A's win chance in `st`: the larger net when loaded, else the small one on `encode_state`.
    #[inline]
    pub fn value(&self, st: &SimState3, specs: &[SpeciesSpec]) -> f64 {
        match &self.big {
            Some(m) => m.value_view(st, specs, self.single_view || SINGLE_VIEW.load(std::sync::atomic::Ordering::Relaxed)),
            None => self.predict(&encode_state(st, specs)),
        }
    }

    /// Strictly anti-symmetric evaluation: `predict(swap(x)) === 1.0 - predict(x)`.
    #[inline]
    pub fn predict(&self, x: &[f32; N_FEATURES]) -> f64 {
        self.predict_with(x, swap_features)
    }

    /// Same, for inputs whose side swap is `swap` (another feature set than the 3v3 state, e.g. Show 6 lines).
    #[inline]
    pub fn predict_with(&self, x: &[f32; N_FEATURES], swap: fn(&[f32; N_FEATURES]) -> [f32; N_FEATURES]) -> f64 {
        let p = self.forward_raw(x) as f64;
        if self.single_view || SINGLE_VIEW.load(std::sync::atomic::Ordering::Relaxed) {
            return p;
        }
        let q = self.forward_raw(&swap(x)) as f64;
        0.5 * (p + (1.0 - q))
    }

    /// Train on `(features, target_reward)` samples with automatic 2× side-swap symmetry augmentation,
    /// binary cross-entropy loss, L2 weight decay, and Adam optimizer.
    pub fn train_adam(
        &mut self,
        samples: &[([f32; N_FEATURES], f32)],
        epochs: usize,
        batch_size: usize,
        base_lr: f32,
        weight_decay: f32,
        seed: u64,
    ) -> (f64, f64) {
        self.train_adam_with(samples, epochs, batch_size, base_lr, weight_decay, seed, swap_features)
    }

    /// `train_adam` for inputs whose side swap is `swap`.
    #[allow(clippy::too_many_arguments)]
    pub fn train_adam_with(
        &mut self,
        samples: &[([f32; N_FEATURES], f32)],
        epochs: usize,
        batch_size: usize,
        base_lr: f32,
        weight_decay: f32,
        seed: u64,
        swap: fn(&[f32; N_FEATURES]) -> [f32; N_FEATURES],
    ) -> (f64, f64) {
        let n_raw = samples.len();
        if n_raw == 0 {
            return (0.0, 0.0);
        }
        let n_aug = n_raw * 2;
        let mut order: Vec<usize> = (0..n_aug).collect();
        let mut rng = Rng::new(seed);

        let n1 = H1 * N_FEATURES;
        let n2 = H2 * H1;
        let mut m_w1 = vec![0.0_f32; n1];
        let mut v_w1 = vec![0.0_f32; n1];
        let mut m_b1 = vec![0.0_f32; H1];
        let mut v_b1 = vec![0.0_f32; H1];
        let mut m_w2 = vec![0.0_f32; n2];
        let mut v_w2 = vec![0.0_f32; n2];
        let mut m_b2 = vec![0.0_f32; H2];
        let mut v_b2 = vec![0.0_f32; H2];
        let mut m_w3 = vec![0.0_f32; H2];
        let mut v_w3 = vec![0.0_f32; H2];
        let mut m_b3 = 0.0_f32;
        let mut v_b3 = 0.0_f32;

        let mut g_w1 = vec![0.0_f32; n1];
        let mut g_b1 = vec![0.0_f32; H1];
        let mut g_w2 = vec![0.0_f32; n2];
        let mut g_b2 = vec![0.0_f32; H2];
        let mut g_w3 = vec![0.0_f32; H2];

        let beta1 = 0.9_f32;
        let beta2 = 0.999_f32;
        let eps = 1e-8_f32;
        let mut step = 0i32;
        let mut first_loss = 0.0;
        let mut last_loss = 0.0;

        for ep in 0..epochs {
            // Fisher-Yates shuffle.
            for i in (1..n_aug).rev() {
                let j = rng.usize(i + 1);
                order.swap(i, j);
            }
            let prog = ep as f32 / epochs.max(1) as f32;
            let lr = base_lr * (0.15 + 0.85 * 0.5 * (1.0 + (std::f32::consts::PI * prog).cos()));

            let mut loss_sum = 0.0_f64;
            for chunk in order.chunks(batch_size) {
                g_w1.fill(0.0);
                g_b1.fill(0.0);
                g_w2.fill(0.0);
                g_b2.fill(0.0);
                g_w3.fill(0.0);
                let mut g_b3 = 0.0_f32;

                for &idx in chunk {
                    let (raw_x, raw_y) = &samples[idx >> 1];
                    let (x, y) = if idx & 1 == 0 {
                        (*raw_x, *raw_y)
                    } else {
                        (swap(raw_x), 1.0 - *raw_y)
                    };

                    // Forward with cached activations.
                    let mut a1 = [0.0_f32; H1];
                    for i in 0..H1 {
                        let row = &self.w1[i * N_FEATURES..(i + 1) * N_FEATURES];
                        let mut s = self.b1[i];
                        for j in 0..N_FEATURES {
                            s += row[j] * x[j];
                        }
                        a1[i] = if s > 0.0 { s } else { 0.0 };
                    }
                    let mut a2 = [0.0_f32; H2];
                    for i in 0..H2 {
                        let row = &self.w2[i * H1..(i + 1) * H1];
                        let mut s = self.b2[i];
                        for j in 0..H1 {
                            s += row[j] * a1[j];
                        }
                        a2[i] = if s > 0.0 { s } else { 0.0 };
                    }
                    let mut logit = self.b3;
                    for i in 0..H2 {
                        logit += self.w3[i] * a2[i];
                    }
                    let pred = 1.0 / (1.0 + (-logit.clamp(-12.0, 12.0)).exp());
                    let pc = (pred as f64).clamp(1e-6, 1.0 - 1e-6);
                    let yd = y as f64;
                    loss_sum += -(yd * pc.ln() + (1.0 - yd) * (1.0 - pc).ln());

                    // Backward (BCE with sigmoid derivative simplifies cleanly to `pred - y`).
                    let d_logit = pred - y;
                    g_b3 += d_logit;
                    let mut d_a2 = [0.0_f32; H2];
                    for i in 0..H2 {
                        g_w3[i] += d_logit * a2[i];
                        if a2[i] > 0.0 {
                            d_a2[i] = d_logit * self.w3[i];
                        }
                    }
                    let mut d_a1 = [0.0_f32; H1];
                    for i in 0..H2 {
                        let di = d_a2[i];
                        if di == 0.0 {
                            continue;
                        }
                        g_b2[i] += di;
                        let w_row = &self.w2[i * H1..(i + 1) * H1];
                        let g_row = &mut g_w2[i * H1..(i + 1) * H1];
                        for j in 0..H1 {
                            g_row[j] += di * a1[j];
                            d_a1[j] += di * w_row[j];
                        }
                    }
                    for i in 0..H1 {
                        if a1[i] <= 0.0 {
                            continue;
                        }
                        let di = d_a1[i];
                        g_b1[i] += di;
                        let g_row = &mut g_w1[i * N_FEATURES..(i + 1) * N_FEATURES];
                        for j in 0..N_FEATURES {
                            g_row[j] += di * x[j];
                        }
                    }
                }

                step += 1;
                let inv_b = 1.0 / chunk.len() as f32;
                let bc1 = 1.0 - beta1.powi(step);
                let bc2 = 1.0 - beta2.powi(step);
                let adam_step = |w: &mut [f32], g: &[f32], m: &mut [f32], v: &mut [f32], wd: f32| {
                    for k in 0..w.len() {
                        let gk = g[k] * inv_b + wd * w[k];
                        m[k] = beta1 * m[k] + (1.0 - beta1) * gk;
                        v[k] = beta2 * v[k] + (1.0 - beta2) * gk * gk;
                        let mh = m[k] / bc1;
                        let vh = v[k] / bc2;
                        w[k] -= lr * mh / (vh.sqrt() + eps);
                    }
                };
                adam_step(&mut self.w1, &g_w1, &mut m_w1, &mut v_w1, weight_decay);
                adam_step(&mut self.b1, &g_b1, &mut m_b1, &mut v_b1, 0.0);
                adam_step(&mut self.w2, &g_w2, &mut m_w2, &mut v_w2, weight_decay);
                adam_step(&mut self.b2, &g_b2, &mut m_b2, &mut v_b2, 0.0);
                adam_step(&mut self.w3, &g_w3, &mut m_w3, &mut v_w3, weight_decay);
                let gb = g_b3 * inv_b;
                m_b3 = beta1 * m_b3 + (1.0 - beta1) * gb;
                v_b3 = beta2 * v_b3 + (1.0 - beta2) * gb * gb;
                self.b3 -= lr * (m_b3 / bc1) / ((v_b3 / bc2).sqrt() + eps);
            }

            let ep_loss = loss_sum / n_aug as f64;
            if ep == 0 {
                first_loss = ep_loss;
            }
            last_loss = ep_loss;
        }
        (first_loss, last_loss)
    }

    /// Zero-dependency loader accepting either `.json` or the generated `pvpNnWeights.ts` file.
    pub fn from_file(path: &std::path::Path) -> Self {
        let raw = std::fs::read_to_string(path)
            .unwrap_or_else(|e| panic!("failed to read ValueNet weights from {}: {e}", path.display()));
        Self::from_text(&raw)
    }

    /// From the weights' JSON (or the generated `pvpNnWeights.ts` around it); a larger `value-mlp` net is kept in `big`
    /// (its small fields stay at their defaults and are unused).
    pub fn from_text(raw: &str) -> Self {
        if raw.contains("\"kind\":\"value-mlp\"") {
            let mut net = ValueNet::new(1);
            net.big = Some(Mlp::from_text(raw));
            return net;
        }
        let parse_arr = |key: &str, expected: usize| -> Vec<f32> {
            let pat = format!("\"{key}\":[");
            let start = raw.find(&pat).unwrap_or_else(|| panic!("missing key {key} in weights")) + pat.len();
            let end = raw[start..].find(']').expect("unterminated weight array") + start;
            let vals: Vec<f32> = raw[start..end]
                .split(',')
                .filter(|s| !s.trim().is_empty())
                .map(|s| s.trim().parse::<f32>().expect("bad float in weights"))
                .collect();
            assert_eq!(vals.len(), expected, "weight {key} length mismatch: got {} want {expected}", vals.len());
            vals
        };
        let b3_pat = "\"b3\":";
        let b3_s = raw.find(b3_pat).expect("missing b3 in weights") + b3_pat.len();
        let b3_e = raw[b3_s..].find(|c: char| c == '}' || c == ',' || c.is_whitespace()).unwrap_or(raw.len() - b3_s) + b3_s;
        let b3 = raw[b3_s..b3_e].trim().parse::<f32>().expect("bad b3 float");
        Self {
            w1: parse_arr("w1", H1 * N_FEATURES),
            b1: parse_arr("b1", H1),
            w2: parse_arr("w2", H2 * H1),
            b2: parse_arr("b2", H2),
            w3: parse_arr("w3", H2),
            b3,
            big: None,
            single_view: false,
        }
    }

    /// Serialize compactly with 4-decimal rounding (~14 KB total JSON, loads in <0.5 ms in browser!).
    pub fn to_json(
        &self,
        games_trained: usize,
        positions_trained: usize,
        generations: usize,
        arena_win_pct: f64,
        elo_gain: i32,
        blend_alpha: f64,
        val_bce: f64,
        date_iso: &str,
    ) -> String {
        let fmt_arr = |v: &[f32]| -> String {
            let mut s = String::with_capacity(v.len() * 8);
            s.push('[');
            for (i, &x) in v.iter().enumerate() {
                if i > 0 {
                    s.push(',');
                }
                // Compact 4-decimal float (strip trailing zeros).
                let r = (x * 10000.0).round() / 10000.0;
                if r == 0.0 {
                    s.push('0');
                } else {
                    let t = format!("{r:.4}");
                    let trimmed = t.trim_end_matches('0').trim_end_matches('.');
                    s.push_str(trimmed);
                }
            }
            s.push(']');
            s
        };
        format!(
            "{{\"schema\":1,\"arch\":[{N_FEATURES},{H1},{H2},1],\"trainedAt\":\"{date_iso}\",\"generations\":{generations},\"games\":{games_trained},\"positions\":{positions_trained},\"arenaWinPct\":{arena_win_pct:.1},\"eloGain\":{elo_gain},\"blendAlpha\":{blend_alpha:.2},\"valBce\":{val_bce:.4},\"w1\":{},\"b1\":{},\"w2\":{},\"b2\":{},\"w3\":{},\"b3\":{:.4}}}\n",
            fmt_arr(&self.w1),
            fmt_arr(&self.b1),
            fmt_arr(&self.w2),
            fmt_arr(&self.b2),
            fmt_arr(&self.w3),
            (self.b3 * 10000.0).round() / 10000.0
        )
    }
}

/// The policy net (tools/pvp-train/train_policy.py): from `encode_state_v2` of a side's view, a logit per `Act::code`
/// (9), turned into prior probabilities over that side's legal options for the search (PUCT).
pub struct PolicyNet {
    pub mlp: Mlp,
}

impl PolicyNet {
    pub fn from_file(path: &std::path::Path) -> Self {
        let raw = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("policy net {}: {e}", path.display()));
        Self::from_text(&raw)
    }

    pub fn from_text(raw: &str) -> Self {
        let mlp = Mlp::from_text(raw);
        assert_eq!(mlp.layers.last().map(|l| l.0), Some(9), "a policy net has 9 outputs");
        PolicyNet { mlp }
    }

    /// Prior probabilities of both sides' options (`codes_a`, `codes_b`) in `st`: softmaxes of their logits, from one
    /// encoding of the state (B's view is its side swap).
    pub fn priors_both(&self, st: &SimState3, specs: &[SpeciesSpec], codes_a: &[u8], codes_b: &[u8], out_a: &mut [f32], out_b: &mut [f32]) {
        let x = encode_state_v2(st, specs);
        if codes_a.len() > 1 {
            Self::softmax_of(&self.logits(&x), codes_a, out_a);
        }
        if codes_b.len() > 1 {
            Self::softmax_of(&self.logits(&swap_features_v2(&x)), codes_b, out_b);
        }
    }

    fn logits(&self, x: &[f32]) -> [f32; 9] {
        let mut logits = [0.0_f32; 9];
        self.mlp.outputs(x, &mut logits);
        logits
    }

    fn softmax_of(logits: &[f32; 9], codes: &[u8], out: &mut [f32]) {
        let top = codes.iter().map(|&c| logits[c as usize]).fold(f32::NEG_INFINITY, f32::max);
        let mut sum = 0.0;
        for (i, &c) in codes.iter().enumerate() {
            out[i] = (logits[c as usize] - top).exp();
            sum += out[i];
        }
        for p in out[..codes.len()].iter_mut() {
            *p /= sum.max(1e-12);
        }
    }
}

