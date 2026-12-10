"""Judge a Show 6 line model on the study's reference tables (games played by MCTS, `show6-study --cache`).

    tools/pvp-train/.venv/bin/python tools/pvp-train/eval_show6.py --league great --cache <show6_ref.txt> --tables <dir>

`--tables` is the folder written by `show6-study --dump-tables`: the study pairs' face-off tables, same order.
Reports, like `show6-study`, the win chance lost per game against an opponent playing the reference equilibrium and
against one who counters the mix, then how picks do against predictable opponents over a series (see `series`).
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import torch

from show6data import PAIR_FEATURES, assemble, show6_lines, swap_faceoff_index
from train_show6 import LineModel

N = 60


def nash(m: np.ndarray, steps: int = 4000) -> tuple[np.ndarray, np.ndarray, float]:
    """Regret matching, average strategies (same as `solve_nash_matrix` in the Rust tool)."""
    reg_r, reg_c = np.zeros(N), np.zeros(N)
    sum_r, sum_c = np.zeros(N), np.zeros(N)
    for _ in range(steps):
        x = np.maximum(reg_r, 0)
        x = x / x.sum() if x.sum() > 0 else np.full(N, 1 / N)
        y = np.maximum(reg_c, 0)
        y = y / y.sum() if y.sum() > 0 else np.full(N, 1 / N)
        sum_r += x
        sum_c += y
        ev = m @ y
        v = x @ ev
        reg_r += ev - v
        reg_c += v - x @ m
    x, y = sum_r / sum_r.sum(), sum_c / sum_c.sum()
    return x, y, float(x @ m @ y)


def load_cache(path: Path) -> list[np.ndarray]:
    """Reference tables (games played by MCTS) of the cached study pairs."""
    out = []
    for line in path.read_text().splitlines():
        if line.strip():
            parts = line.split(";")
            out.append(np.array([float(v) for v in parts[2].split(",")]).reshape(N, N))
    return out


def predict(model: LineModel, tables: torch.Tensor, device) -> np.ndarray:
    """60×60 win chance of A's lines against B's for one pair of rosters, both sides averaged."""
    lines = show6_lines().to(device)
    la = torch.arange(N, device=device).repeat_interleave(N)
    lb = torch.arange(N, device=device).repeat(N)
    t = tables.to(device).expand(N * N, 36, PAIR_FEATURES)
    perm, sign, add = (x.to(device) for x in swap_faceoff_index())
    with torch.no_grad():
        x = assemble(t, lines[la], lines[lb], perm, sign, add, False)
        xs = assemble(t, lines[la], lines[lb], perm, sign, add, True)
        q = 0.5 * (torch.sigmoid(model(x)) + 1 - torch.sigmoid(model(xs)))
    return q.view(N, N).cpu().double().numpy()


def losses(m: np.ndarray, est: np.ndarray) -> tuple[float, float]:
    """Win chance points lost per game by picking from `est` when `m` is the truth (both sides averaged)."""
    xs, ys, vs = nash(m)
    x, y, _ = nash(est)
    eq = ((vs - x @ m @ ys) + (xs @ m @ y - vs)) / 2
    ref_worst, ref_best = (xs @ m).min(), (m @ ys).max()
    ctr = ((ref_worst - (x @ m).min()) + ((m @ y).max() - ref_best)) / 2
    return 100 * eq, 100 * ctr


def best_response(m: np.ndarray, q: np.ndarray, beta: float = 0.0) -> np.ndarray:
    """Best response of the row side to the column mix `q`: pure when `beta` is 0, else spread over the lines in
    proportion to exp(beta × value), which hedges against the model's errors on any single line."""
    v = m @ q
    if beta <= 0:
        x = np.zeros(N)
        x[int(np.argmax(v))] = 1.0
        return x
    w = np.exp(beta * (v - v.max()))
    return w / w.sum()


def adaptive_mix(est: np.ndarray, x_nash: np.ndarray, y_nash: np.ndarray, v_nash: float, seen: np.ndarray, prior: float, margin: float, beta: float = 0.0) -> np.ndarray:
    """Our mix after seeing the opponent's picks (`seen`: counts per line), from the model's table `est`.

    The opponent's mix is guessed as the equilibrium mix seen as `prior` games, plus what it actually played. We then
    move from our equilibrium mix toward the best response to that guess, as far as the model says it stays safe: a
    counter-pick may not take more than `margin` below the equilibrium value.
    """
    n = seen.sum()
    if n == 0:
        return x_nash
    q = (prior * y_nash + seen) / (prior + n)
    br = best_response(est, q, beta)
    best, best_val = x_nash, float(x_nash @ est @ q)
    for lam in np.linspace(0.1, 1.0, 10):
        x = (1 - lam) * x_nash + lam * br
        if (x @ est).min() >= v_nash - margin:
            val = float(x @ est @ q)
            if val > best_val:
                best, best_val = x, val
    return best


def series(m: np.ndarray, est: np.ndarray, games: int, runs: int, rng: np.random.Generator, prior: float, margin: float, beta: float = 0.0) -> dict[str, tuple[float, float, float]]:
    """Average true win chance per game of side A over a series, against several kinds of side B.

    For each kind: (equilibrium-only picks, adaptive picks, best possible against that opponent if known in advance).
    """
    x_hat, y_hat, v_hat = nash(est)
    xs, ys, vs = nash(m)
    greedy = np.zeros(N)
    greedy[int(np.argmax((1 - m).mean(0)))] = 1.0  # B's line that looks strongest on average
    habit = np.zeros(N)
    habit[int(rng.integers(N))] = 1.0
    w = np.exp(12 * (1 - m).mean(0))
    favorite = w / w.sum()  # B prefers lines that look strong, without being fixed
    kinds: dict[str, np.ndarray | None] = {"equilibrium": ys, "strongest": greedy, "habit": habit, "favorite": favorite, "counter": None}
    out = {}
    for kind, y_fixed in kinds.items():
        tot = {"nash": 0.0, "adaptive": 0.0}
        for policy in ("nash", "adaptive"):
            acc = 0.0
            for _ in range(runs):
                seen = np.zeros(N)
                ours = np.zeros(N)
                for _g in range(games):
                    x = x_hat if policy == "nash" else adaptive_mix(est, x_hat, y_hat, v_hat, seen, prior, margin, beta)
                    if y_fixed is None:
                        # An opponent who counters how often we have picked each line so far (from the true table).
                        freq = ours / ours.sum() if ours.sum() > 0 else x_hat
                        y = np.zeros(N)
                        y[int(np.argmin(freq @ m))] = 1.0
                    else:
                        y = y_fixed
                    j = int(rng.choice(N, p=y))
                    acc += float(x @ m[:, j])
                    seen[j] += 1
                    ours[int(rng.choice(N, p=x / x.sum()))] += 1
            tot[policy] = acc / (runs * games)
        oracle = float((m @ kinds[kind]).max()) if kinds[kind] is not None else vs
        out[kind] = (100 * tot["nash"], 100 * tot["adaptive"], 100 * oracle)
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", default="great")
    ap.add_argument("--cache", required=True)
    ap.add_argument("--tables", required=True)
    ap.add_argument("--model", default="")
    ap.add_argument("--series", type=int, default=0, help="also play series of this many games against several opponents")
    ap.add_argument("--runs", type=int, default=200)
    ap.add_argument("--prior", type=float, default=3.0)
    ap.add_argument("--margin", type=float, default=4.0, help="safety margin in win chance points")
    ap.add_argument("--beta", type=float, default=0.0, help="spread of the best response (0 = a single line)")
    args = ap.parse_args()
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    root = Path(__file__).resolve().parents[2]
    ckpt = Path(args.model) if args.model else root / "tools/pvp-train/data" / args.league / "model.pt"
    state = torch.load(ckpt, map_location=device)
    hidden = [state[k].shape[0] for k in sorted(state) if k.startswith("net.") and k.endswith(".weight")][:-1]
    model = LineModel(hidden).to(device)
    model.load_state_dict(state)
    model.eval()

    refs = load_cache(Path(args.cache))
    tab = np.fromfile(Path(args.tables) / "tables.f32", dtype=np.float32).reshape(-1, 36, PAIR_FEATURES)
    eqs, ctrs, corrs = [], [], []
    for k, m in enumerate(refs):
        est = predict(model, torch.from_numpy(tab[k]), device)
        eq, ctr = losses(m, est)
        eqs.append(eq)
        ctrs.append(ctr)
        corrs.append(np.corrcoef(est.ravel(), m.ravel())[0, 1])
        print(f"pair {k + 1:>2}: {-eq:+.1f} / {-ctr:+.1f}, correlation {corrs[-1]:.3f}")
    print(f"=== {len(refs)} roster pairs, model {ckpt.name} ({hidden}) ===")
    print(f"win chance lost per game: −{np.mean(eqs):.2f} vs the reference equilibrium, −{np.mean(ctrs):.2f} vs a counter-pick; cell correlation {np.mean(corrs):.3f}")
    print("(for scale: another MCTS reference −2.0 / −8.9; simple bot −9.4 / −24.5; uniform −18.2 / −27.4)")

    if args.series:
        rng = np.random.default_rng(7)
        agg: dict[str, np.ndarray] = {}
        for k, m in enumerate(refs):
            est = predict(model, torch.from_numpy(tab[k]), device)
            for kind, v in series(m, est, args.series, args.runs, rng, args.prior, args.margin / 100, args.beta).items():
                agg[kind] = agg.get(kind, np.zeros(3)) + np.array(v)
        print(f"=== series of {args.series} games, {args.runs} runs per pair (prior {args.prior} games, safety margin {args.margin} points) ===")
        print("win chance per game of our side: equilibrium picks / adaptive picks / best possible if the opponent were known")
        for kind, v in agg.items():
            v = v / len(refs)
            print(f"  vs {kind:12} {v[0]:5.1f} % / {v[1]:5.1f} % / {v[2]:5.1f} %")


if __name__ == "__main__":
    main()
