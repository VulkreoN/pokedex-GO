"""Train the Show 6 line model: win chance of one line against another, learned from games played by the strong bot.

    tools/pvp-train/.venv/bin/python tools/pvp-train/train_show6.py --league great [--epochs 12] [--hidden 512,512,256]

Reads tools/pvp-train/data/<league>/ (written by `mydexpogo-pvp-rust show6-gen`), holds out one roster pair in 50
to measure the validation loss, and writes:
- tools/pvp-train/data/<league>/model.pt (checkpoint, to resume or evaluate);
- packages/shared/src/data/show6/<league>.json (weights for the web app: float16, input scaling folded in).
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import time
from datetime import date
from pathlib import Path

import numpy as np
import torch
from torch import nn

from show6data import INPUTS, Show6Data

ROOT = Path(__file__).resolve().parents[2]


class LineModel(nn.Module):
    """Plain ReLU perceptron on standardized inputs (`mean`, `std` are fixed buffers set from the data)."""

    def __init__(self, hidden: list[int]):
        super().__init__()
        self.register_buffer("mean", torch.zeros(INPUTS))
        self.register_buffer("std", torch.ones(INPUTS))
        layers: list[nn.Module] = []
        width = INPUTS
        for h in hidden:
            layers += [nn.Linear(width, h), nn.ReLU()]
            width = h
        layers.append(nn.Linear(width, 1))
        self.net = nn.Sequential(*layers)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net((x - self.mean) / self.std).squeeze(-1)


def batches(idx: torch.Tensor, size: int, shuffle: bool):
    order = idx[torch.randperm(len(idx), device=idx.device)] if shuffle else idx
    for k in range(0, len(order), size):
        yield order[k : k + size]


def evaluate(model: LineModel, data: Show6Data, idx: torch.Tensor) -> tuple[float, float]:
    """Validation loss (BCE against the game outcome) and accuracy on decisive games, both sides averaged."""
    model.eval()
    loss, right, decisive, n = 0.0, 0, 0, 0
    with torch.no_grad():
        for b in batches(idx, 32768, False):
            p, la, lb, y = data.pair[b], data.la[b], data.lb[b], data.y[b]
            q = 0.5 * (torch.sigmoid(model(data.inputs(p, la, lb))) + 1 - torch.sigmoid(model(data.inputs(p, la, lb, swap=True))))
            q = q.clamp(1e-6, 1 - 1e-6)
            loss += float(-(y * q.log() + (1 - y) * (1 - q).log()).sum())
            dec = y != 0.5
            right += int(((q > 0.5) == (y > 0.5))[dec].sum())
            decisive += int(dec.sum())
            n += len(b)
    model.train()
    return loss / max(1, n), right / max(1, decisive)


def export(model: LineModel, league: str, info: dict, path: Path) -> None:
    """Weights for the web app: input scaling folded into the first layer, float16 little-endian in base64."""
    linears = [m for m in model.net if isinstance(m, nn.Linear)]
    layers = []
    for k, lin in enumerate(linears):
        w = lin.weight.detach().cpu().double()
        b = lin.bias.detach().cpu().double()
        if k == 0:
            std = model.std.cpu().double()
            mean = model.mean.cpu().double()
            w = w / std
            b = b - (w * mean).sum(1)
        enc = lambda t: base64.b64encode(t.numpy().astype("<f2").tobytes()).decode()
        layers.append({"rows": w.shape[0], "cols": w.shape[1], "w": enc(w), "b": enc(b)})
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"schema": 1, "kind": "show6-line-mlp", "league": league, "inputs": INPUTS, "activation": "relu", **info, "layers": layers}))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", default="great")
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--batch", type=int, default=8192)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--wd", type=float, default=1e-4)
    ap.add_argument("--hidden", default="512,512,256")
    ap.add_argument("--max-games", type=int, default=0)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--export-only", action="store_true", help="export the saved checkpoint without training")
    ap.add_argument("--no-export", action="store_true")
    ap.add_argument("--data", default="", help="data folder (default tools/pvp-train/data/<league>)")
    ap.add_argument("--ckpt", default="", help="checkpoint file (default <data folder>/model.pt)")
    args = ap.parse_args()

    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    folder = Path(args.data) if args.data else ROOT / "tools/pvp-train/data" / args.league
    t0 = time.time()
    data = Show6Data(folder, device, args.max_games or None)
    val_mask = data.pair % 50 == 0
    val_idx = torch.nonzero(val_mask).squeeze(1)
    tr_idx = torch.nonzero(~val_mask).squeeze(1)
    print(f"{args.league}: {data.n_pairs} roster pairs, {len(data)} games ({len(tr_idx)} train, {len(val_idx)} validation), loaded in {time.time() - t0:.0f} s on {device}")

    hidden = [int(h) for h in args.hidden.split(",")]
    model = LineModel(hidden).to(device)
    ckpt = Path(args.ckpt) if args.ckpt else folder / "model.pt"
    if args.resume and ckpt.exists():
        model.load_state_dict(torch.load(ckpt, map_location=device))
        print("resumed", ckpt)
    else:
        with torch.no_grad():
            s = tr_idx[torch.randperm(len(tr_idx), device=device)[:200_000]]
            x = torch.cat([data.inputs(data.pair[s], data.la[s], data.lb[s]), data.inputs(data.pair[s], data.la[s], data.lb[s], swap=True)])
            model.mean.copy_(x.mean(0))
            model.std.copy_(x.std(0).clamp_min(1e-3))

    if args.export_only:
        args.epochs = 0
        model.load_state_dict(torch.load(ckpt, map_location=device))
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.wd)
    steps = max(1, args.epochs * math.ceil(len(tr_idx) / args.batch))
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=steps, pct_start=0.05)
    bce = nn.BCEWithLogitsLoss()
    v0, acc0 = evaluate(model, data, val_idx)
    best = v0 if args.export_only else float("inf")
    print(f"before training: validation loss {v0:.4f} (coin flip {math.log(2):.4f}), accuracy {acc0:.3f}")
    for ep in range(args.epochs):
        te, run, nb = time.time(), torch.zeros((), device=device), 0
        for b in batches(tr_idx, args.batch, True):
            p, la, lb, y = data.pair[b], data.la[b], data.lb[b], data.y[b]
            # Every position from both sides: the model learns that swapping the sides swaps the result.
            x = torch.cat([data.inputs(p, la, lb), data.inputs(p, la, lb, swap=True)])
            t = torch.cat([y, 1 - y])
            loss = bce(model(x), t)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            run += loss.detach()
            nb += 1
        v, acc = evaluate(model, data, val_idx)
        mark = ""
        if v < best:
            best = v
            torch.save(model.state_dict(), ckpt)
            mark = " (best, saved)"
        print(f"epoch {ep + 1}/{args.epochs}: train {float(run) / nb:.4f}, validation {v:.4f}, accuracy {acc:.3f}, {time.time() - te:.0f} s{mark}", flush=True)

    model.load_state_dict(torch.load(ckpt, map_location=device))
    if not args.no_export:
        out = ROOT / "packages/shared/src/data/show6" / f"{args.league}.json"
        info = {
            "trainedAt": date.today().isoformat(),
            "games": len(data),
            "rosterPairs": data.n_pairs,
            "mcts": data.meta.get("mcts"),
            "valBce": round(best, 4),
            "hidden": hidden,
        }
        export(model, args.league, info, out)
        print(f"exported {out} ({out.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
