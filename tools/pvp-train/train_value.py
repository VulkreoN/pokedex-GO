"""Train the 3v3 value net (win chance of side A in a battle position) on games of the strong bot.

    tools/pvp-train/.venv/bin/python tools/pvp-train/train_value.py [--epochs 10] [--hidden 256,128] [--target-mix 0]

Reads tools/pvp-train/data/value/positions.f32 (written by `mydexpogo-pvp-rust value-gen`): per position
`encode_state_v2` from both sides, the search's value and the game's outcome. Holds out the last 2 % of the file
(whole games, roughly) to measure the validation loss, and writes:
- tools/pvp-train/data/value/model.pt (checkpoint);
- tools/pvp-train/data/value/valueNet.json (the Rust engine's `value-mlp` format, input scaling folded into layer 0).

`--target-mix m` trains on m × search value + (1 − m) × outcome (0 = outcome only).
`--features` defaults to the data's own encoding (`v1f` from today's `value-gen`: the 32 classic inputs plus the special
forms, exported as a `value-mlp` with `"features":"v1f"`). `--features v1` trains the small classic net instead (the first 32 inputs, `encode_state`, 48 then 24 neurons): as fast
as today's net in the engine, written in the `pvpNnWeights` format the Rust engine and the TypeScript MCTS both read.
"""
from __future__ import annotations

import argparse
import json
import math
import time
from datetime import date
from pathlib import Path

import numpy as np
import torch
from torch import nn

ROOT = Path(__file__).resolve().parents[2]


class ValueModel(nn.Module):
    def __init__(self, n_in: int, hidden: list[int], heads: int = 1):
        super().__init__()
        self.register_buffer("mean", torch.zeros(n_in))
        self.register_buffer("std", torch.ones(n_in))
        layers: list[nn.Module] = []
        width = n_in
        for h in hidden:
            layers += [nn.Linear(width, h), nn.ReLU()]
            width = h
        layers.append(nn.Linear(width, heads))
        self.net = nn.Sequential(*layers)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """Logits: (n,) for one head; (n, 2) for two (win, rating)."""
        out = self.net((x - self.mean) / self.std)
        return out.squeeze(-1) if out.shape[-1] == 1 else out


def export(model: ValueModel, n_in: int, hidden: list[int], info: dict, path: Path, features: str = "v2", heads: int = 1) -> None:
    out = {"schema": 2, "kind": "value-mlp", "features": features, "arch": [n_in, *hidden, heads], **info}
    if heads == 2:
        out["outputs"] = ["win", "rating"]
    linears = [m for m in model.net if isinstance(m, nn.Linear)]
    for k, lin in enumerate(linears):
        w = lin.weight.detach().cpu().double()
        b = lin.bias.detach().cpu().double()
        if k == 0:
            std = model.std.cpu().double()
            mean = model.mean.cpu().double()
            w = w / std
            b = b - (w * mean).sum(1)
        out[f"w{k}"] = [float(f"{v:.6g}") for v in w.flatten().tolist()]
        out[f"b{k}"] = [float(f"{v:.6g}") for v in b.tolist()]
    path.write_text(json.dumps(out, separators=(",", ":")))


def export_v1(model: ValueModel, info: dict, path: Path) -> None:
    """The classic `pvpNnWeights` format (schema 1, arch [32,48,24,1]), input scaling folded into the first layer."""
    lin = [m for m in model.net if isinstance(m, nn.Linear)]
    w1 = lin[0].weight.detach().cpu().double() / model.std.cpu().double()
    b1 = lin[0].bias.detach().cpu().double() - (w1 * model.mean.cpu().double()).sum(1)
    f = lambda t: [round(float(v), 4) for v in t.flatten().tolist()]
    out = {
        "schema": 1,
        "arch": [32, lin[0].out_features, lin[1].out_features, 1],
        "trainedAt": info["trainedAt"],
        "generations": 0,
        "games": 0,
        "positions": info["positions"],
        "arenaWinPct": 0,
        "eloGain": 0,
        "blendAlpha": 1,
        "valBce": info["valBce"],
        "w1": f(w1),
        "b1": f(b1),
        "w2": f(lin[1].weight.detach().cpu()),
        "b2": f(lin[1].bias.detach().cpu()),
        "w3": f(lin[2].weight.detach().cpu()),
        "b3": round(float(lin[2].bias.detach().cpu()[0]), 4),
    }
    path.write_text(json.dumps(out, separators=(",", ":")))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "tools/pvp-train/data/value"))
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--batch", type=int, default=8192)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--wd", type=float, default=1e-4)
    ap.add_argument("--hidden", default="256,128")
    ap.add_argument("--target-mix", type=float, default=0.0)
    ap.add_argument("--features", default="", choices=["", "v1", "v2", "v1f", "v2f"], help="default: the data's own")
    ap.add_argument("--out", default="", help="folder for the model and the exported net (default: the first --data)")
    ap.add_argument("--heads", type=int, default=0, help="2: win and final rating (data with ratings); default: 2 when the data has them")
    ap.add_argument("--rating-weight", type=float, default=1.0, help="weight of the rating head's loss")
    ap.add_argument("--win-share", type=float, default=0.78, help="match engine::WIN_SHARE for 1-head reward target (1.0 = pure win)")
    args = ap.parse_args()

    # --data a,b,…: several runs of value-gen with the same encoding, trained together. Each keeps its last 2 % (whole
    # games, roughly) for validation.
    folders = [Path(d) for d in args.data.split(",")]
    metas = [json.loads((f / "meta.json").read_text()) for f in folders]
    meta = metas[0]
    raw_in, rec = meta["inputs"], meta["record"]
    assert all(m["record"] == rec and m["features"] == meta["features"] for m in metas), "--data runs must share one encoding"
    has_rating = bool(meta.get("rating")) and rec >= 2 * raw_in + 3
    args.heads = args.heads or (2 if has_rating else 1)
    assert args.heads == 1 or has_rating, "--heads 2 needs data with final ratings (value-gen since gen 2)"
    args.features = args.features or meta.get("features", "v2")
    if args.features == "v1":
        n_in = 32
        args.heads = 1
    elif args.features == "v2" and meta.get("features") == "v2f":
        n_in = 77
    else:
        n_in = raw_in
    if args.features in ("v1", "v1f") and args.hidden == "256,128":
        args.hidden = "48,24"

    xs_a, xs_b, qs, ys, rs = [], [], [], [], []
    vxs_a, vxs_b, vqs, vys, vrs = [], [], [], [], []
    for f in folders:
        raw = np.memmap(f / "positions.f32", dtype=np.float32, mode="r")
        raw = raw[: (len(raw) // rec) * rec].reshape(-1, rec)
        cut = int(len(raw) * 0.98)
        xs_a.append(np.array(raw[:cut, :n_in])); vxs_a.append(np.array(raw[cut:, :n_in]))
        xs_b.append(np.array(raw[:cut, raw_in : raw_in + n_in])); vxs_b.append(np.array(raw[cut:, raw_in : raw_in + n_in]))
        qs.append(np.array(raw[:cut, 2 * raw_in])); vqs.append(np.array(raw[cut:, 2 * raw_in]))
        ys.append(np.array(raw[:cut, 2 * raw_in + 1])); vys.append(np.array(raw[cut:, 2 * raw_in + 1]))
        if has_rating:
            rs.append(np.array(raw[:cut, 2 * raw_in + 2])); vrs.append(np.array(raw[cut:, 2 * raw_in + 2]))
        print(f"{f}: {len(raw)} positions")
        del raw
    split = sum(len(p) for p in xs_a)
    n = split + sum(len(p) for p in vxs_a)
    folder = Path(args.out) if args.out else folders[0]
    folder.mkdir(parents=True, exist_ok=True)
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    x = torch.from_numpy(np.concatenate(xs_a + vxs_a)).to(device); del xs_a, vxs_a
    xs = torch.from_numpy(np.concatenate(xs_b + vxs_b)).to(device); del xs_b, vxs_b
    q = torch.from_numpy(np.concatenate(qs + vqs)).to(device); del qs, vqs
    y = torch.from_numpy(np.concatenate(ys + vys)).to(device); del ys, vys
    rating = torch.from_numpy(np.concatenate(rs + vrs)).to(device) if has_rating else None
    del rs, vrs
    if args.heads == 1 and has_rating and args.win_share < 0.999:
        # Match `engine::eval_terminal().3` (`WIN_SHARE * win + (1 - WIN_SHARE) * rating`), avoiding scale mismatch
        # where a 1-head pure-win net predicts 0.99 for a non-terminal state while a real close win scores 0.90!
        outcome = args.win_share * y + (1.0 - args.win_share) * rating
    else:
        outcome = y
    target = args.target_mix * q + (1 - args.target_mix) * outcome
    print(f"{n} positions ({split} train, {n - split} validation) on {device} (features={args.features}, n_in={n_in}, heads={args.heads}, win_share={args.win_share}, target_mix={args.target_mix}, batch={args.batch})")

    hidden = [int(h) for h in args.hidden.split(",")]
    model = ValueModel(n_in, hidden, args.heads).to(device)
    with torch.no_grad():
        both = torch.cat([x[:split], xs[:split]])
        model.mean.copy_(both.mean(0))
        model.std.copy_(both.std(0).clamp_min(1e-3))

    def win_logit(out: torch.Tensor) -> torch.Tensor:
        return out if out.dim() == 1 else out[:, 0]

    def val_loss() -> tuple[float, float]:
        model.eval()
        with torch.no_grad():
            oa, ob = model(x[split:]), model(xs[split:])
            if args.heads == 2:
                pr = 0.5 * (torch.sigmoid(oa[:, 1]) + 1 - torch.sigmoid(ob[:, 1]))
                rating_mae[0] = float((pr - rating[split:]).abs().mean()) * 1000
            p = 0.5 * (torch.sigmoid(win_logit(oa)) + 1 - torch.sigmoid(win_logit(ob)))
            p = p.clamp(1e-6, 1 - 1e-6)
            yy = outcome[split:] if args.heads == 1 else y[split:]
            bce = float(-(yy * p.log() + (1 - yy) * (1 - p).log()).mean())
            dec = y[split:] != 0.5
            acc = float(((p > 0.5) == (y[split:] > 0.5))[dec].float().mean())
        model.train()
        return bce, acc

    rating_mae = [float("nan")]
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.wd)
    steps = max(1, args.epochs * math.ceil(split / args.batch))
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=steps, pct_start=0.05)
    bce = nn.BCEWithLogitsLoss()
    v0, a0 = val_loss()
    print(f"before training: validation loss {v0:.4f} (coin flip {math.log(2):.4f}), accuracy {a0:.3f}")
    best = float("inf")
    ckpt = folder / f"model_{args.features}.pt"
    for ep in range(args.epochs):
        te, run, nb = time.time(), torch.zeros((), device=device), 0
        order = torch.randperm(split, device=device)
        for k in range(0, split, args.batch):
            b = order[k : k + args.batch]
            # Every position from both sides: swapping the sides swaps the result.
            inp = torch.cat([x[b], xs[b]])
            t = torch.cat([target[b], 1 - target[b]])
            out = model(inp)
            loss = bce(win_logit(out), t)
            if args.heads == 2:
                tr = torch.cat([rating[b], 1 - rating[b]])
                loss = loss + args.rating_weight * bce(out[:, 1], tr)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            run += loss.detach()
            nb += 1
        v, acc = val_loss()
        mark = ""
        if v < best:
            best = v
            torch.save(model.state_dict(), ckpt)
            mark = " (best, saved)"
        extra = f", rating error {rating_mae[0]:.0f} pts" if args.heads == 2 else ""
        print(f"epoch {ep + 1}/{args.epochs}: train {float(run) / nb:.4f}, validation {v:.4f}, accuracy {acc:.3f}{extra}, {time.time() - te:.0f} s{mark}", flush=True)

    model.load_state_dict(torch.load(ckpt, map_location=device))
    info = {"trainedAt": date.today().isoformat(), "positions": n, "valBce": round(best, 4), "mcts": meta.get("mcts"), "hidden": [m.get("hidden", 0) for m in metas]}
    if args.features == "v1":
        out = folder / "valueNet_v1.json"
        export_v1(model, info, out)
    else:
        out = folder / f"valueNet_{args.features}{'_2h' if args.heads == 2 else ''}.json"
        export(model, n_in, hidden, info, out, args.features, args.heads)
    print(f"exported {out} ({out.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
