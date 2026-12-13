"""Train the 3v3 policy net (which options of a side the deep search explores) on games of the strong bot.

    tools/pvp-train/.venv/bin/python tools/pvp-train/train_policy.py --data tools/pvp-train/data/gen3/oracle [--hidden 32,16]

Reads `positions.f32` written by `mydexpogo-pvp-rust value-gen` with policy targets (`"policy": true` in meta.json):
per position both views (v2f encodings), then A's and B's root visit shares by `Act::code` (9 each; all zero where no
search saw everything). The net reads `encode_state_v2` (the first 77 inputs) from a side's view and outputs a logit
per `Act::code`; the loss is the cross-entropy against the visit shares over the options the search had (those with
visits). Both views train: A's view against A's shares, B's view (the side swap) against B's.

Writes <out>/policyNet_v2.json (the Rust `Mlp` format, input scaling folded into layer 0, 9 outputs) and model.pt.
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
V2 = 77
CODES = 9


class PolicyModel(nn.Module):
    def __init__(self, n_in: int, hidden: list[int]):
        super().__init__()
        self.register_buffer("mean", torch.zeros(n_in))
        self.register_buffer("std", torch.ones(n_in))
        layers: list[nn.Module] = []
        width = n_in
        for h in hidden:
            layers += [nn.Linear(width, h), nn.ReLU()]
            width = h
        layers.append(nn.Linear(width, CODES))
        self.net = nn.Sequential(*layers)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net((x - self.mean) / self.std)


def masked_ce(logits: torch.Tensor, target: torch.Tensor, legal_mask: torch.Tensor) -> torch.Tensor:
    """Cross-entropy against `target` visit shares over all legal options (including legal 0-visit options)."""
    logits = logits.masked_fill(~legal_mask, -1e9)
    probs = target.clamp_min(0.0)
    return -(probs * torch.log_softmax(logits, dim=1)).sum(1).mean()


def export(model: PolicyModel, n_in: int, hidden: list[int], info: dict, path: Path) -> None:
    out = {"schema": 2, "kind": "policy-mlp", "features": "v2", "arch": [n_in, *hidden, CODES], **info}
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
    ap.add_argument("--data", required=True, help="value-gen runs with policy targets, comma-separated")
    ap.add_argument("--out", default="", help="default: the first --data")
    ap.add_argument("--hidden", default="32,16")
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--batch", type=int, default=8192)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--wd", type=float, default=1e-4)
    args = ap.parse_args()

    folders = [Path(d) for d in args.data.split(",")]
    metas = [json.loads((f / "meta.json").read_text()) for f in folders]
    assert all(m.get("policy") for m in metas), "the data needs policy targets (value-gen since gen 3)"
    rec, n_in = metas[0]["record"], metas[0]["inputs"]
    xs_a, xs_b, pas, pbs, mas, mbs = [], [], [], [], [], []
    vxs_a, vxs_b, vpas, vpbs, vmas, vmbs = [], [], [], [], [], []
    for f, m in zip(folders, metas):
        raw = np.memmap(f / "positions.f32", dtype=np.float32, mode="r")
        raw = raw[: (len(raw) // rec) * rec].reshape(-1, rec)
        pa = np.array(raw[:, 2 * n_in + 3 : 2 * n_in + 3 + CODES])
        pb = np.array(raw[:, 2 * n_in + 3 + CODES : 2 * n_in + 3 + 2 * CODES])
        has_mask = bool(m.get("policyMask"))
        if has_mask:
            keep = (pa >= 0).any(1)
            idx = np.flatnonzero(keep)
            pa, pb = pa[idx], pb[idx]
            ma, mb = pa >= 0, pb >= 0
        else:
            keep = pa.sum(1) > 0.5
            idx = np.flatnonzero(keep)
            pa, pb = pa[idx], pb[idx]
            ma, mb = pa > 0, pb > 0
        xa = np.array(raw[idx, :V2])
        xb = np.array(raw[idx, n_in : n_in + V2])
        del raw
        cut = int(len(idx) * 0.98)
        xs_a.append(xa[:cut]); vxs_a.append(xa[cut:])
        xs_b.append(xb[:cut]); vxs_b.append(xb[cut:])
        pas.append(pa[:cut]); vpas.append(pa[cut:])
        pbs.append(pb[:cut]); vpbs.append(pb[cut:])
        mas.append(ma[:cut]); vmas.append(ma[cut:])
        mbs.append(mb[:cut]); vmbs.append(mb[cut:])
        print(f"{f}: {len(idx)} positions with policy targets ({'explicit legal mask' if has_mask else 'legacy visits>0 mask'})")
    split = sum(len(p) for p in xs_a)
    n_total = split + sum(len(p) for p in vxs_a)
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    x = torch.from_numpy(np.concatenate(xs_a + vxs_a)).to(device); del xs_a, vxs_a
    xs = torch.from_numpy(np.concatenate(xs_b + vxs_b)).to(device); del xs_b, vxs_b
    pa = torch.from_numpy(np.concatenate(pas + vpas)).to(device); del pas, vpas
    pb = torch.from_numpy(np.concatenate(pbs + vpbs)).to(device); del pbs, vpbs
    ma = torch.from_numpy(np.concatenate(mas + vmas)).to(device); del mas, vmas
    mb = torch.from_numpy(np.concatenate(mbs + vmbs)).to(device); del mbs, vmbs
    print(f"{n_total} positions ({split} train, {n_total - split} validation) on {device}")

    hidden = [int(h) for h in args.hidden.split(",")]
    model = PolicyModel(V2, hidden).to(device)
    with torch.no_grad():
        both = torch.cat([x[:split], xs[:split]])
        model.mean.copy_(both.mean(0))
        model.std.copy_(both.std(0).clamp_min(1e-3))

    def validate() -> tuple[float, float]:
        model.eval()
        with torch.no_grad():
            xv, tv = torch.cat([x[split:], xs[split:]]), torch.cat([pa[split:], pb[split:]])
            mv = torch.cat([ma[split:], mb[split:]])
            lg = model(xv)
            loss = float(masked_ce(lg, tv, mv))
            choose = mv.any(1)
            masked = lg.masked_fill(~mv, -1e9)
            # Some position has several legal options: how often the net's top is the search's top.
            real = choose & (mv.sum(1) > 1)
            top = float((masked.argmax(1) == tv.argmax(1))[real].float().mean())
        model.train()
        return loss, top

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.wd)
    steps = max(1, args.epochs * math.ceil(split / args.batch))
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=steps, pct_start=0.05)
    l0, t0_ = validate()
    print(f"before training: validation loss {l0:.4f}, top choice agreement {t0_:.3f}")
    folder = Path(args.out) if args.out else folders[0]
    folder.mkdir(parents=True, exist_ok=True)
    best = float("inf")
    for ep in range(args.epochs):
        te, run, nb = time.time(), torch.zeros((), device=device), 0
        order = torch.randperm(split, device=device)
        for k in range(0, split, args.batch):
            b = order[k : k + args.batch]
            loss = masked_ce(model(torch.cat([x[b], xs[b]])), torch.cat([pa[b], pb[b]]), torch.cat([ma[b], mb[b]]))
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            run += loss.detach()
            nb += 1
        v, top = validate()
        mark = ""
        if v < best:
            best = v
            torch.save(model.state_dict(), folder / "policy.pt")
            mark = " (best, saved)"
        print(f"epoch {ep + 1}/{args.epochs}: train {float(run) / nb:.4f}, validation {v:.4f}, top choice agreement {top:.3f}, {time.time() - te:.0f} s{mark}", flush=True)

    model.load_state_dict(torch.load(folder / "policy.pt", map_location=device))
    info = {"trainedAt": date.today().isoformat(), "positions": n_total, "valCe": round(best, 4), "mcts": metas[0].get("mcts")}
    out = folder / "policyNet_v2.json"
    export(model, V2, hidden, info, out)
    print(f"exported {out} ({out.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
