//! SO-ISMCTS (single-observer information-set MCTS) for battles with hidden information: one search tree over what
//! the deciding side has seen, and a new possible world (`hidden::sample_world`) drawn for every simulation, instead
//! of one tree per guessed world (`hidden::decide_hidden`, "perfect-information Monte Carlo").
//!
//! Why: with one tree per world, each search plays as if it knew the opponent's hidden Pokémon and moves, and the
//! guesses are only averaged at the root ("strategy fusion"). Here the decisions below the root are shared by every
//! world that looks the same to the decider, so a plan can't depend on what it doesn't know.
//!
//! - Actions are keyed as an observer tells them apart: a charged move by which move it is (its `uid`, not its slot,
//!   which differs between worlds), a swap by slot, a shield yes or no.
//! - Some actions exist only in some worlds (an opponent's charged move in the worlds where it has that move):
//!   selection counts, for each action, the visits where it was available ("availability" UCB).
//! - Both sides move at once (decoupled UCT, as `mcts::mcts_search_root`), and a defender decides on its shield
//!   without knowing which charged move is coming (its statistics are shared by the attacker's moves, as there).
//!
//! The opponent's choices are shared across worlds too (single observer): it plays as if it didn't know its own hidden
//! Pokémon beyond which of its actions are legal. That is the known weakness of SO-ISMCTS. Keeping its statistics
//! apart per guessed world (so it knows its own team) was tried and scored 40.7 ± 1.4 % against this (Great League,
//! 2048 simulations, with the policy): each world gets too few simulations, and the opponent it models plays worse.
use crate::engine::{static_matchup, MoveSpec, PendingShield, SimState3, SpeciesSpec};
use crate::mcts::{
    active_policy, fast_forward, legal_turn_actions_ext, pick_option, resolve_pending, solve_nash_matrix, step_node, Act, Phase, C_PUCT,
};
use crate::nn::ValueNet;
use crate::types::Rng;

thread_local! {
    /// When set, split the opponent's action statistics at shallow plies (depth <= 2) into 3 strategic backline
    /// classes (counter / neutral / weak bench vs the observer's active) while keeping child transitions keyed by
    /// pure observed actions so the observer still cannot peek at the opponent's hidden team.
    pub static OPP_BUCKETS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// Number of sampled worlds averaged into a node's PUCT priors (replaces the old single-world frozen prior).
    pub static PRIOR_SAMPLES: std::cell::Cell<u16> = const { std::cell::Cell::new(4) };
}

/// At most this many nodes (the search stops expanding beyond, as `mcts_search_root`).
const MAX_NODES: usize = 16_384;
const MAX_DEPTH: u8 = 16;
/// A charged move whose identity the defender doesn't know (shield statistics shared by the attacker's moves).
const HIDDEN_CHARGED: u64 = (1 << 32) | 0xffff_ffff;

/// Coarse 3-class strategic abstraction of `opp`'s hidden bench relative to `1 - opp`'s active Pokémon:
/// 0 = strong bench counter (> +0.15), 1 = neutral / no living bench, 2 = weak bench (< -0.15).
fn opp_strategic_bucket(st: &SimState3, specs: &[SpeciesSpec], opp: usize) -> u64 {
    let me = &st.tr[opp];
    let other = &st.tr[1 - opp];
    let oa = &other.team[other.active as usize];
    if oa.hp <= 0 {
        return 1;
    }
    let sp_o = &specs[oa.spec_idx as usize];
    let (bench, nb) = me.bench_alive();
    if nb == 0 {
        return 1;
    }
    let mut best = -1.0_f64;
    for &bi in &bench[..nb] {
        let bm = &me.team[bi as usize];
        let mu = static_matchup(bm, &specs[bm.spec_idx as usize], oa, sp_o, me.shields, other.shields);
        if mu > best {
            best = mu;
        }
    }
    if best > 0.15 {
        0
    } else if best < -0.15 {
        2
    } else {
        1
    }
}

/// How an observer tells `side`'s action apart in `st`.
fn obs_key(st: &SimState3, specs: &[SpeciesSpec], side: usize, a: Act) -> u64 {
    match a {
        Act::Fast => 0,
        Act::Charged(i) => {
            let m = &st.tr[side].team[st.tr[side].active as usize];
            let uid = m.cur_charged(&specs[m.spec_idx as usize]).get(i as usize).map_or(0, |mv| mv.uid);
            (1 << 32) | uid as u64
        }
        Act::Switch(k) => (2 << 32) | k as u64,
        Act::Shield(b) => (3 << 32) | b as u64,
    }
}

fn phase_of(st: &SimState3) -> Phase {
    if let Some(ps) = st.pending {
        Phase::Shield(ps.defender)
    } else if st.tr[0].team[st.tr[0].active as usize].hp <= 0 || st.tr[1].team[st.tr[1].active as usize].hp <= 0 {
        Phase::Forced
    } else {
        Phase::Simul
    }
}

fn phase_code(p: Phase) -> u8 {
    match p {
        Phase::Simul => 0,
        Phase::Forced => 1,
        Phase::Shield(d) => 2 + d,
    }
}

/// `side`'s legal actions in `st` at `phase` (observer never peeks at hidden opponent moves for narrow catch windows).
fn legal(st: &SimState3, specs: &[SpeciesSpec], side: usize, observer: usize, phase: Phase) -> ([Act; 6], usize) {
    let mut out = [Act::Fast; 6];
    match phase {
        Phase::Shield(d) if d as usize == side => {
            out[0] = Act::Shield(true);
            out[1] = Act::Shield(false);
            (out, 2)
        }
        Phase::Shield(_) => (out, 1),
        Phase::Forced => {
            let t = &st.tr[side];
            if t.team[t.active as usize].hp > 0 {
                return (out, 1);
            }
            let (b, nb) = t.bench_alive();
            for i in 0..nb {
                out[i] = Act::Switch(b[i]);
            }
            (out, nb.max(1))
        }
        Phase::Simul => legal_turn_actions_ext(st, specs, side, side != observer),
    }
}

#[derive(Clone, Copy)]
struct Stat {
    key: u64,
    act: Act,
    n: u32,
    w: f64,
    /// Visits of the node in which this action was available.
    avail: u32,
    /// Running sum & count of policy priors across sampled worlds (marginalized prior = prior_sum / prior_n).
    prior_sum: f32,
    prior_n: u32,
}

struct INode {
    s: [Vec<Stat>; 2],
    /// Children by (A's observed action, B's observed action, the next phase).
    children: Vec<(u64, u64, u8, u32)>,
    /// Shield nodes whose defender doesn't see the move: the index of the shared statistics in `pools`.
    pool: Option<usize>,
    /// The pools of this node's shield children, by the joint action with the attacker's charged move hidden.
    pools: Vec<(u64, u64, usize)>,
    /// How many sampled worlds have contributed PUCT priors to this node.
    prior_samples: u16,
}

impl INode {
    fn new() -> Self {
        INode { s: [Vec::new(), Vec::new()], children: Vec::new(), pool: None, pools: Vec::new(), prior_samples: 0 }
    }
}

/// Index of `key` in `stats` (added if new).
fn stat_index(stats: &mut Vec<Stat>, key: u64, act: Act) -> usize {
    match stats.iter().position(|s| s.key == key) {
        Some(i) => i,
        None => {
            stats.push(Stat { key, act, n: 0, w: 0.0, avail: 0, prior_sum: 0.0, prior_n: 0 });
            stats.len() - 1
        }
    }
}

/// Availability PUCT among `avail`: marginalized priors are re-normalized over `avail` so actions from different worlds
/// always form a valid probability distribution summing to 1.
fn select_puct(stats: &[Stat], avail: &[usize], maximize: bool, c: f64) -> usize {
    let (nsum, wsum) = avail.iter().fold((0u32, 0.0f64), |(n, w), &i| (n + stats[i].n, w + stats[i].w));
    let mean = if nsum > 0 { wsum / nsum as f64 } else { 0.5 };
    let fpu = if maximize { mean } else { 1.0 - mean };
    let uniform = 1.0 / avail.len().max(1) as f64;
    let mut raw_p = [0.0_f64; 6];
    let mut p_sum = 0.0_f64;
    for (k, &i) in avail.iter().enumerate() {
        let s = &stats[i];
        let p = if s.prior_n > 0 { (s.prior_sum / s.prior_n as f32) as f64 } else { uniform };
        raw_p[k] = p.max(1e-6);
        p_sum += raw_p[k];
    }
    let inv_sum = 1.0 / p_sum.max(1e-9);
    let mut best = avail[0];
    let mut best_u = f64::NEG_INFINITY;
    for (k, &i) in avail.iter().enumerate() {
        let s = &stats[i];
        let q = if s.n == 0 {
            fpu
        } else {
            let m = s.w / s.n as f64;
            if maximize { m } else { 1.0 - m }
        };
        let p = raw_p[k] * inv_sum;
        let u = q + c * p * (s.avail.max(1) as f64).sqrt() / (1.0 + s.n as f64);
        if u > best_u {
            best_u = u;
            best = i;
        }
    }
    best
}

/// Availability UCB among `avail` (indices into `stats`, all counted as available this visit); `maximize` for side A.
fn select(stats: &[Stat], avail: &[usize], maximize: bool, c: f64, rng: &mut Rng) -> usize {
    let unvisited: Vec<usize> = avail.iter().copied().filter(|&i| stats[i].n == 0).collect();
    if !unvisited.is_empty() {
        return unvisited[rng.usize(unvisited.len())];
    }
    let mut best = avail[0];
    let mut best_u = f64::NEG_INFINITY;
    for &i in avail {
        let s = &stats[i];
        let mean = s.w / s.n as f64;
        let exploit = if maximize { mean } else { 1.0 - mean };
        let u = exploit + c * ((s.avail.max(1) as f64).ln() / s.n as f64).sqrt();
        if u > best_u {
            best_u = u;
            best = i;
        }
    }
    best
}

/// Core SO-ISMCTS search returning `(best_action_for_side, mean_root_value_for_side_A)`.
#[allow(clippy::too_many_arguments)]
pub fn search_with_value(
    specs: &[SpeciesSpec],
    side: usize,
    iterations: u32,
    net: &ValueNet,
    exploration: f64,
    world: &mut dyn FnMut(&mut Rng) -> SimState3,
    rng: &mut Rng,
) -> (Act, f64) {
    let mut nodes: Vec<INode> = vec![INode::new()];
    let policy = active_policy();
    let c_puct = C_PUCT.with(|c| c.get());
    let opp_buckets = OPP_BUCKETS.with(|b| b.get());
    let max_prior_samples = PRIOR_SAMPLES.with(|p| p.get()).max(1);
    let mut pools: Vec<[Stat; 2]> = Vec::new();
    // (node, A's stat, B's stat, defender's pool stat if a pooled shield node)
    let mut path: Vec<(usize, usize, usize, Option<(usize, usize)>)> = Vec::with_capacity(MAX_DEPTH as usize + 1);
    let mut val_sum = 0.0_f64;

    for _ in 0..iterations {
        let mut st = world(rng);
        fast_forward(&mut st, specs);
        path.clear();
        let mut nid = 0usize;
        let mut depth = 0u8;
        while !st.is_terminal() && depth < MAX_DEPTH {
            let phase = phase_of(&st);
            let mut chosen = [Act::Fast; 2];
            let mut keys = [0u64; 2];
            let mut idx = [0usize; 2];
            let mut pooled = None;
            let mut legal_now = [([Act::Fast; 6], 0usize); 2];
            let mut avail = [[0usize; 6]; 2];
            let mut okeys = [[0u64; 6]; 2];
            let was_visited = !nodes[nid].s[0].is_empty() || !nodes[nid].s[1].is_empty();

            for s in 0..2 {
                legal_now[s] = legal(&st, specs, s, side, phase);
                let (acts, n) = legal_now[s];
                let bucket_tag = if opp_buckets && s != side && depth <= 2 && phase == Phase::Simul {
                    (opp_strategic_bucket(&st, specs, s) + 1) << 40
                } else {
                    0
                };
                for k in 0..n {
                    let okey = obs_key(&st, specs, s, acts[k]);
                    okeys[s][k] = okey;
                    let skey = okey | bucket_tag;
                    let i = stat_index(&mut nodes[nid].s[s], skey, acts[k]);
                    nodes[nid].s[s][i].avail += 1;
                    avail[s][k] = i;
                }
            }

            // Marginalize PUCT priors across multiple worlds instead of freezing on a single random draw,
            // and always prime newly discovered actions from alternate worlds.
            if let (Some(pol), true, Phase::Simul | Phase::Forced) = (policy, was_visited, phase) {
                let any_unprimed = (0..2).any(|s| {
                    let n = legal_now[s].1;
                    n > 1 && avail[s][..n].iter().any(|&i| nodes[nid].s[s][i].prior_n == 0)
                });
                if nodes[nid].prior_samples < max_prior_samples || any_unprimed {
                    let mut ca = [0u8; 6];
                    let mut cb = [0u8; 6];
                    let (na, nb) = (legal_now[0].1, legal_now[1].1);
                    for k in 0..na {
                        ca[k] = legal_now[0].0[k].code();
                    }
                    for k in 0..nb {
                        cb[k] = legal_now[1].0[k].code();
                    }
                    let (mut pa, mut pb) = ([1.0_f32; 6], [1.0_f32; 6]);
                    pol.priors_both(&st, specs, &ca[..na], &cb[..nb], &mut pa, &mut pb);
                    for (s, pr) in [(0usize, pa), (1usize, pb)] {
                        for k in 0..legal_now[s].1 {
                            let st_ = &mut nodes[nid].s[s][avail[s][k]];
                            st_.prior_sum += pr[k];
                            st_.prior_n += 1;
                        }
                    }
                    nodes[nid].prior_samples = nodes[nid].prior_samples.saturating_add(1);
                }
            }

            for s in 0..2 {
                let n = legal_now[s].1;
                let defender_blind = matches!(phase, Phase::Shield(d) if d as usize == s) && nodes[nid].pool.is_some();
                if defender_blind {
                    // The defender picks from the statistics shared with the moves the attacker could have thrown.
                    let p = nodes[nid].pool.unwrap();
                    for st_ in pools[p].iter_mut() {
                        st_.avail += 1;
                    }
                    let pi = select(&pools[p], &[0, 1], s == 0, exploration, rng);
                    let act = pools[p][pi].act;
                    let okey = obs_key(&st, specs, s, act);
                    let i = stat_index(&mut nodes[nid].s[s], okey, act);
                    pooled = Some((p, pi));
                    idx[s] = i;
                    chosen[s] = act;
                    keys[s] = okey;
                } else {
                    let picked = if nodes[nid].prior_samples > 0 {
                        select_puct(&nodes[nid].s[s], &avail[s][..n], s == 0, c_puct)
                    } else {
                        select(&nodes[nid].s[s], &avail[s][..n], s == 0, exploration, rng)
                    };
                    idx[s] = picked;
                    chosen[s] = nodes[nid].s[s][picked].act;
                    // Child transitions always use pure observed keys (never leaking the opponent's strategic bucket!).
                    keys[s] = nodes[nid].s[s][picked].key & ((1u64 << 40) - 1);
                }
            }
            path.push((nid, idx[0], idx[1], pooled));
            step_node(&mut st, specs, phase, chosen[0], chosen[1], rng);
            fast_forward(&mut st, specs);
            if st.is_terminal() {
                break;
            }
            let next = phase_of(&st);
            let pc = phase_code(next);
            if let Some(&(_, _, _, c)) = nodes[nid].children.iter().find(|&&(a, b, p, _)| a == keys[0] && b == keys[1] && p == pc) {
                nid = c as usize;
                depth += 1;
                continue;
            }
            if nodes.len() < MAX_NODES {
                let cid = nodes.len();
                let mut child = INode::new();
                if let Phase::Shield(def) = next {
                    // The defender only knows that a charged move is coming.
                    let attacker = 1 - def as usize;
                    let mut bk = keys;
                    if bk[attacker] >> 32 == 1 {
                        bk[attacker] = HIDDEN_CHARGED;
                    }
                    let parent = &mut nodes[nid];
                    let p = match parent.pools.iter().find(|&&(a, b, _)| a == bk[0] && b == bk[1]) {
                        Some(&(_, _, p)) => p,
                        None => {
                            pools.push([
                                Stat { key: (3 << 32) | 1, act: Act::Shield(true), n: 0, w: 0.0, avail: 0, prior_sum: 0.0, prior_n: 0 },
                                Stat { key: 3 << 32, act: Act::Shield(false), n: 0, w: 0.0, avail: 0, prior_sum: 0.0, prior_n: 0 },
                            ]);
                            parent.pools.push((bk[0], bk[1], pools.len() - 1));
                            pools.len() - 1
                        }
                    };
                    child.pool = Some(p);
                }
                nodes.push(child);
                nodes[nid].children.push((keys[0], keys[1], pc, cid as u32));
            }
            break;
        }
        let v = if st.is_terminal() { st.eval_terminal().3 } else { net.value(&st, specs) };
        val_sum += v;
        for &(n, ia, ib, pooled) in &path {
            let nd = &mut nodes[n];
            nd.s[0][ia].n += 1;
            nd.s[0][ia].w += v;
            nd.s[1][ib].n += 1;
            nd.s[1][ib].w += v;
            if let Some((p, pi)) = pooled {
                pools[p][pi].n += 1;
                pools[p][pi].w += v;
            }
        }
    }
    let root: Vec<(Act, u64)> = nodes[0].s[side].iter().map(|s| (s.act, s.n as u64)).collect();
    (pick_option(&root, rng), val_sum / iterations.max(1) as f64)
}

/// `side`'s decision, `iterations` simulations, each in a world drawn by `world` (the battle as `side` sees it, its hidden
/// parts redrawn), leaves judged by `net` (or by the outcome at the end of the battle).
#[allow(clippy::too_many_arguments)]
pub fn search(
    specs: &[SpeciesSpec],
    side: usize,
    iterations: u32,
    net: &ValueNet,
    exploration: f64,
    world: &mut dyn FnMut(&mut Rng) -> SimState3,
    rng: &mut Rng,
) -> Act {
    search_with_value(specs, side, iterations, net, exploration, world, rng).0
}

/// Blind shield prompt under hidden information: instead of noisy 2-world PIMC, discover the attacker's distinct
/// affordable charged moves across sampled worlds, evaluate every `(move, shield)` branch with SO-ISMCTS (re-drawing
/// unseen backline worlds every simulation!), and solve the resulting small Nash game.
#[allow(clippy::too_many_arguments)]
pub fn search_shield(
    specs: &[SpeciesSpec],
    side: usize,
    iterations: u32,
    net: &ValueNet,
    exploration: f64,
    world: &mut dyn FnMut(&mut Rng) -> SimState3,
    rng: &mut Rng,
) -> Act {
    let mut moves: Vec<MoveSpec> = Vec::new();
    let mut atk_side = 1 - side;
    for _ in 0..32 {
        let w = world(rng);
        let Some(ps) = w.pending else { continue };
        atk_side = ps.attacker as usize;
        let a = w.tr[atk_side].team[w.tr[atk_side].active as usize];
        for &m in a.cur_charged(&specs[a.spec_idx as usize]) {
            if m.energy <= ps.energy_before && !moves.iter().any(|x| x.uid == m.uid) {
                moves.push(m);
            }
        }
    }
    if moves.is_empty() {
        return Act::Shield(false);
    }
    if moves.len() == 1 || iterations < 16 {
        let per = (iterations / 2).max(8);
        let mv = moves[0];
        let mut eval_sh = |use_shield: bool| -> f64 {
            let mut branch_world = |r: &mut Rng| {
                let mut st = world(r);
                if let Some(ps) = st.pending {
                    st.pending = Some(PendingShield { mv, ..ps });
                    resolve_pending(&mut st, specs, use_shield);
                }
                st
            };
            let v_a = search_with_value(specs, side, per, net, exploration, &mut branch_world, rng).1;
            if side == 0 { v_a } else { 1.0 - v_a }
        };
        let v_sh = eval_sh(true);
        let v_no = eval_sh(false);
        return Act::Shield(v_sh > v_no);
    }

    let per = (iterations / (2 * moves.len() as u32)).max(16);
    let mut payoff = vec![vec![0.5_f64; 2]; moves.len()];
    for (i, &mv) in moves.iter().enumerate() {
        for (j, use_shield) in [true, false].into_iter().enumerate() {
            let mut branch_world = |r: &mut Rng| {
                // Prefer a sampled world whose attacker moveset actually contains `mv` (consistent moveset).
                let mut st = world(r);
                for _ in 0..8 {
                    let a = st.tr[atk_side].team[st.tr[atk_side].active as usize];
                    if a.cur_charged(&specs[a.spec_idx as usize]).iter().any(|c| c.uid == mv.uid) {
                        break;
                    }
                    st = world(r);
                }
                if let Some(ps) = st.pending {
                    st.pending = Some(PendingShield { mv, ..ps });
                    resolve_pending(&mut st, specs, use_shield);
                }
                st
            };
            let v_a = search_with_value(specs, side, per, net, exploration, &mut branch_world, rng).1;
            // Attacker maximizes its own expected value (rows); defender chooses shield vs no-shield (cols).
            payoff[i][j] = if atk_side == 0 { v_a } else { 1.0 - v_a };
        }
    }
    let (_, q, _) = solve_nash_matrix(&payoff, 2000);
    Act::Shield(rng.f64() < q[0])
}
