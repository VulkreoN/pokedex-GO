"""Screen trios (each with its lead) with the Show 6 line model: every candidate line against lines drawn from a field.

    tools/pvp-train/.venv/bin/python tools/pvp-train/screen_trios.py --league great [--candidates 100] [--field 1024]

Reads tools/pvp-train/data/<league>_faceoffs/ (`faceoffs.f32` and `pokemon.tsv`, written by `mydexpogo-pvp-rust
faceoffs`) and the league's line model (tools/pvp-train/data/<league>/model.pt). The model predicts the win chance of
one line (lead + two in the back) against another from their 9 face-offs, so a line's score is its mean predicted win
chance against the field's lines. It is a first sieve: the finalists are then measured in real battles.

Candidates: the top `--candidates` Pokémon of a ranking file (`--ranking`, one id per line, best first; default the
PvPoke order of `pokemon.tsv`). Field: trios drawn by Zipf weights over the PvPoke order (Species Clause, random lead).
Writes <out>/screened.tsv: the best `--keep` lines (lead, back, back, score), and <out>/screened_trios.tsv: each trio
with its best lead.
"""
from __future__ import annotations

import argparse
import itertools
import time
from pathlib import Path

import numpy as np
import torch

from show6data import PAIR_FEATURES, R11, swap_faceoff_index
from train_show6 import LineModel

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", default="great")
    ap.add_argument("--faceoffs", default="")
    ap.add_argument("--model", default="")
    ap.add_argument("--hidden", default="256,256,128")
    ap.add_argument("--ranking", default="", help="candidate order: a file with one Pokémon id per line, best first")
    ap.add_argument("--candidates", type=int, default=100)
    ap.add_argument("--field", type=int, default=1024)
    ap.add_argument("--zipf", type=float, default=0.85)
    ap.add_argument("--keep", type=int, default=1000)
    ap.add_argument("--chunk", type=int, default=256)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()

    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    folder = Path(args.faceoffs) if args.faceoffs else ROOT / f"tools/pvp-train/data/{args.league}_faceoffs"
    mons = [line.split("\t") for line in (folder / "pokemon.tsv").read_text().splitlines() if line.strip()]
    ids = [m[1] for m in mons]
    dex = torch.tensor([int(m[2]) for m in mons], device=device)
    n = len(ids)
    raw = np.fromfile(folder / "faceoffs.f32", dtype=np.float32).reshape(n, n, PAIR_FEATURES)
    T = torch.from_numpy(raw).to(device)
    r11 = torch.round(T[:, :, R11] * 1000)

    model = LineModel([int(h) for h in args.hidden.split(",")]).to(device)
    ckpt = Path(args.model) if args.model else ROOT / f"tools/pvp-train/data/{args.league}/model.pt"
    model.load_state_dict(torch.load(ckpt, map_location=device))
    model.eval()
    perm, sign, add = (x.to(device) for x in swap_faceoff_index())

    # Candidates: the top of the ranking (or PvPoke's order), within the face-off table.
    order = [ids.index(i) for i in (Path(args.ranking).read_text().split() if args.ranking else ids) if i in ids]
    cand = order[: args.candidates]
    trios = [t for t in itertools.combinations(cand, 3) if len({int(dex[i]) for i in t}) == 3]
    lines = torch.tensor([[t[k], *[t[j] for j in range(3) if j != k]] for t in trios for k in range(3)], device=device)
    print(f"{len(cand)} candidates, {len(trios)} trios, {len(lines)} lines on {device}")

    # Field: Zipf over PvPoke's order (pokemon.tsv starts with PvPoke's top), Species Clause, the first drawn leads.
    g = torch.Generator().manual_seed(args.seed)
    pv = [i for i in range(n) if int(mons[i][3]) > 0]
    pv.sort(key=lambda i: int(mons[i][3]))
    w = torch.tensor([1.0 / (r + 7) ** args.zipf for r in range(len(pv))])
    field = []
    while len(field) < args.field:
        pick = torch.multinomial(w, 3, replacement=False, generator=g).tolist()
        t = [pv[p] for p in pick]
        if len({int(dex[i]) for i in t}) == 3:
            field.append(t)
    B = torch.tensor(field, device=device)

    def order_backs(line: torch.Tensor, other: torch.Tensor, rows: bool) -> torch.Tensor:
        """`line` (ca, 3) against every line of `other` (cb, 3): its two backs sorted best first, as `assemble` does."""
        x, y = line[:, 1], line[:, 2]
        if rows:
            sx = r11[x[:, None, None], other[None, :, :]].sum(-1)
            sy = r11[y[:, None, None], other[None, :, :]].sum(-1)
        else:  # `line` is B's lines (cb, 3) against A's (ca, 3) other: result (ca, cb)
            sx = (1000 - r11[other[:, None, :], x[None, :, None]]).sum(-1)
            sy = (1000 - r11[other[:, None, :], y[None, :, None]]).sum(-1)
            x, y = x[None, :], y[None, :]
            flip = (sy > sx) | ((sy == sx) & (y < x))
            lead = line[:, 0][None, :].expand_as(sx)
            return torch.stack([lead, torch.where(flip, y, x), torch.where(flip, x, y)], -1)
        x, y = x[:, None], y[:, None]
        flip = (sy > sx) | ((sy == sx) & (y < x))
        lead = line[:, 0][:, None].expand_as(sx)
        return torch.stack([lead, torch.where(flip, y, x), torch.where(flip, x, y)], -1)

    scores = torch.empty(len(lines), device=device)
    t0 = time.time()
    with torch.no_grad():
        for c in range(0, len(lines), args.chunk):
            A = lines[c : c + args.chunk]
            ao = order_backs(A, B, True)  # (ca, cb, 3)
            bo = order_backs(B, A, False)  # (ca, cb, 3)
            blocks = T[ao[:, :, :, None], bo[:, :, None, :]]  # (ca, cb, 3, 3, F)
            ca, cb = blocks.shape[:2]
            xa = blocks.reshape(ca * cb, -1)
            xb = (add + sign * blocks[..., perm]).transpose(2, 3).reshape(ca * cb, -1)
            p = 0.5 * (torch.sigmoid(model(xa)) + 1 - torch.sigmoid(model(xb)))
            scores[c : c + ca] = p.view(ca, cb).mean(1)
            if c // args.chunk % 200 == 0:
                print(f"  {c + ca}/{len(lines)} lines, {time.time() - t0:.0f} s", flush=True)

    s = scores.cpu().numpy()
    L = lines.cpu().numpy()
    best = np.argsort(-s)
    out = folder
    with open(out / "screened.tsv", "w") as f:
        for i in best[: args.keep]:
            f.write(f"{ids[L[i][0]]}\t{ids[L[i][1]]}\t{ids[L[i][2]]}\t{s[i]:.4f}\n")
    # Each trio with its best lead.
    by_trio: dict[tuple, tuple[float, int]] = {}
    for i in best:
        key = tuple(sorted(L[i].tolist()))
        if key not in by_trio:
            by_trio[key] = (float(s[i]), int(L[i][0]))
    ranked = sorted(by_trio.items(), key=lambda kv: -kv[1][0])
    with open(out / "screened_trios.tsv", "w") as f:
        for key, (sc, lead) in ranked[: args.keep]:
            back = [ids[k] for k in key if k != lead]
            f.write(f"{ids[lead]}\t{back[0]}\t{back[1]}\t{sc:.4f}\n")
    print(f"done in {time.time() - t0:.0f} s; best line {ids[L[best[0]][0]]} / {ids[L[best[0]][1]]} / {ids[L[best[0]][2]]} {s[best[0]]:.3f}")


if __name__ == "__main__":
    main()
