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
use crate::engine::{SimState3, SpeciesSpec};
use crate::mcts::{active_policy, fast_forward, legal_turn_actions, pick_option, step_node, Act, Phase, C_PUCT};
use crate::nn::ValueNet;
use crate::types::Rng;

/// At most this many nodes (the search stops expanding beyond, as `mcts_search_root`).
const MAX_NODES: usize = 16_384;
const MAX_DEPTH: u8 = 16;
/// A charged move whose identity the defender doesn't know (shield statistics shared by the attacker's moves).
const HIDDEN_CHARGED: u64 = (1 << 32) | 0xffff_ffff;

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

/// `side`'s legal actions in `st` at `phase` (as `mcts::make_node`).
fn legal(st: &SimState3, specs: &[SpeciesSpec], side: usize, phase: Phase) -> ([Act; 6], usize) {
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
        Phase::Simul => legal_turn_actions(st, specs, side),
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
    /// Policy prior (PUCT, when `mcts::USE_POLICY`), from the first world the node was visited in; negative: none.
    prior: f32,
}

struct INode {
    s: [Vec<Stat>; 2],
    /// Children by (A's observed action, B's observed action, the next phase).
    children: Vec<(u64, u64, u8, u32)>,
    /// Shield nodes whose defender doesn't see the move: the index of the shared statistics in `pools`.
    pool: Option<usize>,
    /// The pools of this node's shield children, by the joint action with the attacker's charged move hidden.
    pools: Vec<(u64, u64, usize)>,
    /// Policy priors already set (from the first world this node was visited in).
    primed: bool,
    /// Those priors by (side, observed action), for statistics created later (other worlds, split opponent).
    prior_of: Vec<(u8, u64, f32)>,
}

impl INode {
    fn new() -> Self {
        INode { s: [Vec::new(), Vec::new()], children: Vec::new(), pool: None, pools: Vec::new(), primed: false, prior_of: Vec::new() }
    }
}

/// Index of `key` in `stats` (added if new).
fn stat_index(stats: &mut Vec<Stat>, key: u64, act: Act) -> usize {
    match stats.iter().position(|s| s.key == key) {
        Some(i) => i,
        None => {
            stats.push(Stat { key, act, n: 0, w: 0.0, avail: 0, prior: -1.0 });
            stats.len() - 1
        }
    }
}

/// Availability PUCT among `avail`: an option's prior (uniform when it has none) weighs its exploration term, with the
/// visits it was available in standing for the parent's visits.
fn select_puct(stats: &[Stat], avail: &[usize], maximize: bool, c: f64) -> usize {
    let (nsum, wsum) = avail.iter().fold((0u32, 0.0f64), |(n, w), &i| (n + stats[i].n, w + stats[i].w));
    let mean = if nsum > 0 { wsum / nsum as f64 } else { 0.5 };
    let fpu = if maximize { mean } else { 1.0 - mean };
    let uniform = 1.0 / avail.len().max(1) as f64;
    let mut best = avail[0];
    let mut best_u = f64::NEG_INFINITY;
    for &i in avail {
        let s = &stats[i];
        let q = if s.n == 0 {
            fpu
        } else {
            let m = s.w / s.n as f64;
            if maximize { m } else { 1.0 - m }
        };
        let p = if s.prior >= 0.0 { s.prior as f64 } else { uniform };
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
    let mut nodes: Vec<INode> = vec![INode::new()];
    let policy = active_policy();

    let c_puct = C_PUCT.with(|c| c.get());
    let mut pools: Vec<[Stat; 2]> = Vec::new();
    // (node, A's stat, B's stat, defender's pool stat if a pooled shield node)
    let mut path: Vec<(usize, usize, usize, Option<(usize, usize)>)> = Vec::with_capacity(MAX_DEPTH as usize + 1);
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
            for s in 0..2 {
                legal_now[s] = legal(&st, specs, s, phase);
            }
            // Priors once per node, from the world it is first visited in again (most leaves are visited once).
            if let (Some(pol), false, Phase::Simul | Phase::Forced) = (policy, nodes[nid].primed, phase) {
                if !nodes[nid].s[0].is_empty() || !nodes[nid].s[1].is_empty() {
                    let codes = |s: usize| legal_now[s].0[..legal_now[s].1].iter().map(|a| a.code()).collect::<Vec<u8>>();
                    let (ca, cb) = (codes(0), codes(1));
                    let (mut pa, mut pb) = ([-1.0_f32; 6], [-1.0_f32; 6]);
                    pol.priors_both(&st, specs, &ca, &cb, &mut pa, &mut pb);
                    for (s, pr) in [(0usize, pa), (1usize, pb)] {
                        for k in 0..legal_now[s].1 {
                            let a = legal_now[s].0[k];
                            let key = obs_key(&st, specs, s, a);
                            nodes[nid].prior_of.push((s as u8, key, pr[k]));
                            let i = stat_index(&mut nodes[nid].s[s], key, a);
                            nodes[nid].s[s][i].prior = pr[k];
                        }
                    }
                    nodes[nid].primed = true;
                }
            }
            for s in 0..2 {
                let (acts, n) = legal_now[s];
                let mut avail = [0usize; 6];
                for k in 0..n {
                    let key = obs_key(&st, specs, s, acts[k]);
                    let i = stat_index(&mut nodes[nid].s[s], key, acts[k]);
                    if nodes[nid].s[s][i].prior < 0.0 {
                        if let Some(&(_, _, p)) = nodes[nid].prior_of.iter().find(|&&(ps, pk, _)| ps as usize == s && pk == key) {
                            nodes[nid].s[s][i].prior = p;
                        }
                    }
                    nodes[nid].s[s][i].avail += 1;
                    avail[k] = i;
                }
                let defender_blind = matches!(phase, Phase::Shield(d) if d as usize == s) && nodes[nid].pool.is_some();
                if defender_blind {
                    // The defender picks from the statistics shared with the moves the attacker could have thrown.
                    let p = nodes[nid].pool.unwrap();
                    for st_ in pools[p].iter_mut() {
                        st_.avail += 1;
                    }
                    let pi = select(&pools[p], &[0, 1], s == 0, exploration, rng);
                    let act = pools[p][pi].act;
                    let i = stat_index(&mut nodes[nid].s[s], obs_key(&st, specs, s, act), act);
                    pooled = Some((p, pi));
                    idx[s] = i;
                } else if nodes[nid].primed {
                    idx[s] = select_puct(&nodes[nid].s[s], &avail[..n], s == 0, c_puct);
                } else {
                    idx[s] = select(&nodes[nid].s[s], &avail[..n], s == 0, exploration, rng);
                }
                chosen[s] = nodes[nid].s[s][idx[s]].act;
                keys[s] = nodes[nid].s[s][idx[s]].key;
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
                                Stat { key: (3 << 32) | 1, act: Act::Shield(true), n: 0, w: 0.0, avail: 0, prior: -1.0 },
                                Stat { key: 3 << 32, act: Act::Shield(false), n: 0, w: 0.0, avail: 0, prior: -1.0 },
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
    pick_option(&root, rng)
}
