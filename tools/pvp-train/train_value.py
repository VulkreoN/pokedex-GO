"""Train the 3v3 value net (win chance of side A in a battle position) on games of the strong bot.

    tools/pvp-train/.venv/bin/python tools/pvp-train/train_value.py [--epochs 10] [--hidden 256,128] [--target-mix 0]

Reads tools/pvp-train/data/value/positions.f32 (written by `mydexpogo-pvp-rust value-gen`): per position
`encode_state_v2` from both sides, the search's value and the game's outcome. Holds out the last 2 % of the file
(whole games, roughly) to measure the validation loss, and writes:
- tools/pvp-train/data/value/model.pt (checkpoint);
- tools/pvp-train/data/value/valueNet.json (the Rust engine's `value-mlp` format, input scaling folded into layer 0).

`--target-mix m` trains on m × search value + (1 − m) × outcome (0 = outcome only).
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
    def __init__(self, n_in: int, hidden: list[int]):
        super().__init__()
        self.register_buffer("mean", torch.zeros(n_in))
        self.register_buffer("std", torch.ones(n_in))
        layers: list[nn.Module] = []
        width = n_in
        for h in hidden:
            layers += [nn.Linear(width, h), nn.ReLU()]
            width = h
        layers.append(nn.Linear(width, 1))
        self.net = nn.Sequential(*layers)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net((x - self.mean) / self.std).squeeze(-1)


def export(model: ValueModel, n_in: int, hidden: list[int], info: dict, path: Path) -> None:
    out = {"schema": 2, "kind": "value-mlp", "features": "v2", "arch": [n_in, *hidden, 1], **info}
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "tools/pvp-train/data/value"))
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--batch", type=int, default=8192)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--wd", type=float, default=1e-4)
    ap.add_argument("--hidden", default="256,128")
    ap.add_argument("--target-mix", type=float, default=0.0)
    args = ap.parse_args()

    folder = Path(args.data)
    meta = json.loads((folder / "meta.json").read_text())
    n_in, rec = meta["inputs"], meta["record"]
    raw = np.fromfile(folder / "positions.f32", dtype=np.float32)
    raw = raw[: (len(raw) // rec) * rec].reshape(-1, rec)
    n = len(raw)
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    data = torch.from_numpy(raw).to(device)
    x, xs, q, y = data[:, :n_in], data[:, n_in : 2 * n_in], data[:, 2 * n_in], data[:, 2 * n_in + 1]
    target = args.target_mix * q + (1 - args.target_mix) * y
    split = int(n * 0.98)
    print(f"{n} positions ({split} train, {n - split} validation) on {device}")

    hidden = [int(h) for h in args.hidden.split(",")]
    model = ValueModel(n_in, hidden).to(device)
    with torch.no_grad():
        both = torch.cat([x[:split], xs[:split]])
        model.mean.copy_(both.mean(0))
        model.std.copy_(both.std(0).clamp_min(1e-3))

    def val_loss() -> tuple[float, float]:
        model.eval()
        with torch.no_grad():
            p = 0.5 * (torch.sigmoid(model(x[split:])) + 1 - torch.sigmoid(model(xs[split:])))
            p = p.clamp(1e-6, 1 - 1e-6)
            yy = y[split:]
            bce = float(-(yy * p.log() + (1 - yy) * (1 - p).log()).mean())
            dec = yy != 0.5
            acc = float(((p > 0.5) == (yy > 0.5))[dec].float().mean())
        model.train()
        return bce, acc

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.wd)
    steps = max(1, args.epochs * math.ceil(split / args.batch))
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=steps, pct_start=0.05)
    bce = nn.BCEWithLogitsLoss()
    v0, a0 = val_loss()
    print(f"before training: validation loss {v0:.4f} (coin flip {math.log(2):.4f}), accuracy {a0:.3f}")
    best = float("inf")
    ckpt = folder / "model.pt"
    for ep in range(args.epochs):
        te, run, nb = time.time(), torch.zeros((), device=device), 0
        order = torch.randperm(split, device=device)
        for k in range(0, split, args.batch):
            b = order[k : k + args.batch]
            # Every position from both sides: swapping the sides swaps the result.
            inp = torch.cat([x[b], xs[b]])
            t = torch.cat([target[b], 1 - target[b]])
            loss = bce(model(inp), t)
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
        print(f"epoch {ep + 1}/{args.epochs}: train {float(run) / nb:.4f}, validation {v:.4f}, accuracy {acc:.3f}, {time.time() - te:.0f} s{mark}", flush=True)

    model.load_state_dict(torch.load(ckpt, map_location=device))
    out = folder / "valueNet.json"
    export(model, n_in, hidden, {"trainedAt": date.today().isoformat(), "positions": n, "valBce": round(best, 4), "mcts": meta.get("mcts")}, out)
    print(f"exported {out} ({out.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
