"""Show 6 line model data: what `mydexpogo-pvp-rust show6-gen` writes, turned into model inputs on the fly.

A model input is one line (lead + two in the back) of roster A against one line of roster B: the 9 face-offs of the
two lines (A's lead, then its back sorted best first against B's line at 1-1 shields; same for B), each described by
the `PAIR_FEATURES` values of the face-off table (see tools/pvp-rust/src/show6data.rs). Mirrored line for line by
`show6ModelInputs` in packages/shared/src/battleShow6.ts.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import torch

PAIR_FEATURES = 41
INPUTS = 9 * PAIR_FEATURES
R11 = 4  # index of the (1, 1) shield rating in a face-off


def show6_lines() -> torch.Tensor:
    """The 60 lines of a roster of six, lead first, in `SHOW6_LINES` order."""
    out = []
    for i in range(6):
        for j in range(i + 1, 6):
            for k in range(j + 1, 6):
                out += [[i, j, k], [j, i, k], [k, i, j]]
    return torch.tensor(out, dtype=torch.long)


def swap_faceoff_index() -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """How a face-off reads from the other side: `new = add + sign * old[perm]`."""
    perm = list(range(PAIR_FEATURES))
    sign = [1.0] * PAIR_FEATURES
    add = [0.0] * PAIR_FEATURES
    for sa in range(3):
        for sb in range(3):
            perm[sa * 3 + sb] = sb * 3 + sa
            sign[sa * 3 + sb] = -1.0
            add[sa * 3 + sb] = 1.0
    for k in range(15):
        perm[9 + k] = 24 + k
        perm[24 + k] = 9 + k
    sign[39] = -1.0
    sign[40] = -1.0
    return torch.tensor(perm), torch.tensor(sign), torch.tensor(add)


class Show6Data:
    """Everything of one league's data folder, on `device`."""

    def __init__(self, folder: Path, device: torch.device, max_games: int | None = None):
        self.folder = folder
        n_pairs = (folder / "rosters.u16").stat().st_size // 24
        tab = np.memmap(folder / "tables.f32", dtype=np.float32, mode="r")
        n_tab = len(tab) // (36 * PAIR_FEATURES)
        n_pairs = min(n_pairs, n_tab)
        self.tables = torch.from_numpy(np.array(tab[: n_pairs * 36 * PAIR_FEATURES]).reshape(n_pairs, 36, PAIR_FEATURES)).to(device)
        raw = np.fromfile(folder / "games.bin", dtype=np.uint8)
        raw = raw[: (len(raw) // 7) * 7].reshape(-1, 7)
        if max_games:
            raw = raw[:max_games]
        pair = raw[:, :4].copy().view(np.uint32).reshape(-1).astype(np.int64)
        keep = pair < n_pairs
        raw, pair = raw[keep], pair[keep]
        self.pair = torch.from_numpy(pair).to(device)
        self.la = torch.from_numpy(raw[:, 4].astype(np.int64)).to(device)
        self.lb = torch.from_numpy(raw[:, 5].astype(np.int64)).to(device)
        self.y = torch.from_numpy(raw[:, 6].astype(np.float32) / 2.0).to(device)
        self.lines = show6_lines().to(device)
        perm, sign, add = swap_faceoff_index()
        self.swap_perm, self.swap_sign, self.swap_add = perm.to(device), sign.to(device), add.to(device)
        self.n_pairs = n_pairs
        meta = folder / "meta.json"
        self.meta = json.loads(meta.read_text()) if meta.exists() else {}

    def __len__(self) -> int:
        return len(self.y)

    def inputs(self, pair: torch.Tensor, la: torch.Tensor, lb: torch.Tensor, swap: bool = False) -> torch.Tensor:
        """Model inputs (batch × 369) of line `la` of A against line `lb` of B; `swap` reads it from B's side."""
        t = self.tables[pair]  # (n, 36, F)
        return assemble(t, self.lines[la], self.lines[lb], self.swap_perm, self.swap_sign, self.swap_add, swap)


def assemble(t, a, b, swap_perm, swap_sign, swap_add, swap: bool) -> torch.Tensor:
    """`t`: (n, 36, F) face-offs of A's slot i against B's slot j at i*6+j; `a`, `b`: (n, 3) lines, lead first."""
    n = t.shape[0]
    # A's rating at 1-1 as the engine's integer (0..1000), so ties are exact like in Rust and TypeScript.
    r11 = torch.round(t[:, :, R11] * 1000).view(n, 6, 6)
    ar = torch.arange(n, device=t.device)

    def order(line, rows: bool):
        x, y = line[:, 1], line[:, 2]
        if rows:
            sx = r11[ar[:, None], x[:, None], b].sum(1)
            sy = r11[ar[:, None], y[:, None], b].sum(1)
        else:
            sx = (1000 - r11[ar[:, None], a, x[:, None]]).sum(1)
            sy = (1000 - r11[ar[:, None], a, y[:, None]]).sum(1)
        flip = (sy > sx) | ((sy == sx) & (y < x))
        first = torch.where(flip, y, x)
        second = torch.where(flip, x, y)
        return torch.stack([line[:, 0], first, second], 1)

    ao, bo = order(a, True), order(b, False)
    idx = ao[:, :, None] * 6 + bo[:, None, :]  # (n, 3, 3)
    blocks = t[ar[:, None, None], idx]  # (n, 3, 3, F)
    if swap:
        blocks = swap_add + swap_sign * blocks[..., swap_perm]
        blocks = blocks.transpose(1, 2)
    return blocks.reshape(n, -1)
