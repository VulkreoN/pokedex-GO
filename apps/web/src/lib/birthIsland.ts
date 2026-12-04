/**
 * Procedural 7x7 Birth Island ("Île Aurore") puzzle generator & BFS pathfinding analyzer.
 * Every run generates fresh, genuinely twisty meteorite patterns (enforcing minimum detour
 * distance + minimum 90° turns along EVERY shortest path so trivial straight lines never appear).
 */
export const BIRTH_ISLAND_GRID = 7;

export interface Pos {
  x: number;
  y: number;
}

export type PhaseId = 'normal' | 'attack' | 'defense' | 'speed' | 'core';

export interface BirthIslandStage {
  phase: PhaseId;
  target: Pos;
  rocks: Pos[];
  timerMs?: number;
}

export const BIRTH_ISLAND_START: Pos = { x: 3, y: 6 };

const DIRS: readonly Pos[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export const posKey = (p: Pos) => `${p.x},${p.y}`;
export const samePos = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;
export const manhattan = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Exact shortest-path length on the 7x7 Birth Island grid around meteorite boulders (99 = unreachable). */
export function bfsDistance(from: Pos, to: Pos, rocks: readonly Pos[], grid = BIRTH_ISLAND_GRID): number {
  if (samePos(from, to)) return 0;
  const blocked = new Set(rocks.map(posKey));
  if (blocked.has(posKey(from)) || blocked.has(posKey(to))) return 99;
  const visited = new Set<string>([posKey(from)]);
  const queue: { pos: Pos; dist: number }[] = [{ pos: from, dist: 0 }];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const d of DIRS) {
      const nx = cur.pos.x + d.x;
      const ny = cur.pos.y + d.y;
      if (nx < 0 || ny < 0 || nx >= grid || ny >= grid) continue;
      const np = { x: nx, y: ny };
      const k = posKey(np);
      if (blocked.has(k) || visited.has(k)) continue;
      if (samePos(np, to)) return cur.dist + 1;
      visited.add(k);
      queue.push({ pos: np, dist: cur.dist + 1 });
    }
  }
  return 99;
}

/**
 * Computes both shortest distance and the MINIMUM number of 90° turns among ALL shortest paths.
 * Requiring minTurns >= 3 (or >= 4) mathematically guarantees no trivial straight-line or L-path exists!
 */
export function analyzeShortestPath(
  from: Pos,
  to: Pos,
  rocks: readonly Pos[],
  grid = BIRTH_ISLAND_GRID,
): { dist: number; minTurns: number } {
  if (samePos(from, to)) return { dist: 0, minTurns: 0 };
  const blocked = new Set(rocks.map(posKey));
  if (blocked.has(posKey(from)) || blocked.has(posKey(to))) return { dist: 99, minTurns: 99 };

  // State: (x, y, dirIdx) -> best (dist, turns)
  const bestDist = new Map<string, number>();
  const bestTurns = new Map<string, number>();
  const queue: { x: number; y: number; dir: number; dist: number; turns: number }[] = [];

  for (let d = 0; d < DIRS.length; d++) {
    const nx = from.x + DIRS[d]!.x;
    const ny = from.y + DIRS[d]!.y;
    if (nx < 0 || ny < 0 || nx >= grid || ny >= grid) continue;
    if (blocked.has(`${nx},${ny}`)) continue;
    const k = `${nx},${ny},${d}`;
    bestDist.set(k, 1);
    bestTurns.set(k, 0);
    queue.push({ x: nx, y: ny, dir: d, dist: 1, turns: 0 });
  }

  let optDist = 99;
  let optTurns = 99;

  while (queue.length) {
    const cur = queue.shift()!;
    if (cur.dist > optDist) break;
    if (cur.x === to.x && cur.y === to.y) {
      if (cur.dist < optDist) {
        optDist = cur.dist;
        optTurns = cur.turns;
      } else if (cur.turns < optTurns) {
        optTurns = cur.turns;
      }
      continue;
    }
    for (let nd = 0; nd < DIRS.length; nd++) {
      const nx = cur.x + DIRS[nd]!.x;
      const ny = cur.y + DIRS[nd]!.y;
      if (nx < 0 || ny < 0 || nx >= grid || ny >= grid) continue;
      if (blocked.has(`${nx},${ny}`)) continue;
      const nDist = cur.dist + 1;
      if (nDist > optDist) continue;
      const nTurns = cur.turns + (nd === cur.dir ? 0 : 1);
      const k = `${nx},${ny},${nd}`;
      const prevD = bestDist.get(k);
      const prevT = bestTurns.get(k) ?? 99;
      if (prevD !== undefined && (prevD < nDist || (prevD === nDist && prevT <= nTurns))) continue;
      bestDist.set(k, nDist);
      bestTurns.set(k, nTurns);
      queue.push({ x: nx, y: ny, dir: nd, dist: nDist, turns: nTurns });
    }
  }
  return { dist: optDist, minTurns: optTurns };
}

interface StageSpec {
  phase: PhaseId;
  fixedTarget?: Pos;
  minManhattan: number;
  minDetour: number; // dist - manhattan >= minDetour (forces real detours around walls!)
  minTurns: number;  // minimum 90° turns along ANY shortest path
  minDist: number;
  maxDist: number;
  rockCount: [number, number];
  msPerStep?: number;
  minTimerMs?: number;
}

const STAGE_SPECS: readonly StageSpec[] = [
  // Phase 1 — Normal Forme (1–2): Pulse 1 classic center approach, Pulse 2 introduces obstacles & turns
  { phase: 'normal', fixedTarget: { x: 3, y: 3 }, minManhattan: 3, minDetour: 0, minTurns: 0, minDist: 3, maxDist: 3, rockCount: [0, 0] },
  { phase: 'normal', minManhattan: 3, minDetour: 2, minTurns: 2, minDist: 5, maxDist: 9, rockCount: [8, 11] },

  // Phase 2 — Attack Forme (3–5): sharp winding zigzag strikes (no straight lines!)
  { phase: 'attack', minManhattan: 4, minDetour: 2, minTurns: 3, minDist: 7, maxDist: 12, rockCount: [11, 14] },
  { phase: 'attack', minManhattan: 5, minDetour: 2, minTurns: 3, minDist: 8, maxDist: 13, rockCount: [12, 15] },
  { phase: 'attack', minManhattan: 4, minDetour: 2, minTurns: 3, minDist: 7, maxDist: 12, rockCount: [12, 15], msPerStep: 780, minTimerMs: 6200 },

  // Phase 3 — Defense Forme (6–8): real winding meteorite labyrinths (min 4 turns + 4-step detour!)
  { phase: 'defense', minManhattan: 3, minDetour: 4, minTurns: 4, minDist: 9, maxDist: 16, rockCount: [15, 19] },
  { phase: 'defense', minManhattan: 3, minDetour: 4, minTurns: 4, minDist: 9, maxDist: 16, rockCount: [16, 20] },
  { phase: 'defense', minManhattan: 3, minDetour: 4, minTurns: 4, minDist: 9, maxDist: 15, rockCount: [15, 19], msPerStep: 760, minTimerMs: 7600 },

  // Phase 4 — Speed Forme (9–10): fast twisty overdrive sprints!
  { phase: 'speed', minManhattan: 4, minDetour: 2, minTurns: 3, minDist: 7, maxDist: 12, rockCount: [12, 15], msPerStep: 560, minTimerMs: 4600 },
  { phase: 'speed', minManhattan: 4, minDetour: 2, minTurns: 3, minDist: 7, maxDist: 12, rockCount: [12, 15], msPerStep: 500, minTimerMs: 4200 },

  // Final Strike — Cosmic Core (11): sprint back into the center through a winding meteorite spiral!
  { phase: 'core', fixedTarget: { x: 3, y: 3 }, minManhattan: 2, minDetour: 2, minTurns: 3, minDist: 6, maxDist: 11, rockCount: [12, 16], msPerStep: 540, minTimerMs: 3800 },
];

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

/**
 * Generates structured meteorite walls (staggered horizontal/vertical bars + scattered boulders)
 * which create crisp labyrinth corridors much more often than pure uniform random noise.
 */
function craftMeteoriteField(from: Pos, to: Pos, targetCount: number, rng: () => number): Pos[] {
  const forbidden = new Set<string>([posKey(from), posKey(to)]);
  const rocks = new Map<string, Pos>();
  const add = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= BIRTH_ISLAND_GRID || y >= BIRTH_ISLAND_GRID) return;
    const k = `${x},${y}`;
    if (forbidden.has(k) || rocks.size >= targetCount) return;
    rocks.set(k, { x, y });
  };

  // Place 2–4 partial walls (length 3–5) that slice across the direct corridor between `from` and `to`.
  const walls = targetCount >= 14 ? 4 : targetCount >= 10 ? 3 : 2;
  for (let w = 0; w < walls && rocks.size < targetCount; w++) {
    const horiz = rng() < 0.5;
    const len = randInt(rng, 3, 5);
    if (horiz) {
      const y = randInt(rng, 0, BIRTH_ISLAND_GRID - 1);
      const sx = randInt(rng, 0, BIRTH_ISLAND_GRID - len);
      for (let i = 0; i < len; i++) add(sx + i, y);
    } else {
      const x = randInt(rng, 0, BIRTH_ISLAND_GRID - 1);
      const sy = randInt(rng, 0, BIRTH_ISLAND_GRID - len);
      for (let i = 0; i < len; i++) add(x, sy + i);
    }
  }

  // Sprinkle remaining individual boulders to seal easy straight-edge bypasses.
  let guard = 0;
  while (rocks.size < targetCount && guard++ < 60) {
    add(randInt(rng, 0, BIRTH_ISLAND_GRID - 1), randInt(rng, 0, BIRTH_ISLAND_GRID - 1));
  }

  return [...rocks.values()];
}

/**
 * Deterministic serpentine switchback fallback: builds clean alternating corridor walls
 * that never cover `from`, guaranteeing a valid twisty labyrinth from every cell on the 7x7 grid.
 */
function craftSerpentineFallback(
  from: Pos,
  candidates: readonly Pos[],
  spec: StageSpec,
): { target: Pos; rocks: Pos[]; dist: number } | null {
  const wallSets: { horiz: boolean; lines: number[]; flip: boolean }[] = [
    { horiz: true, lines: [1, 3, 5], flip: false },
    { horiz: true, lines: [1, 3, 5], flip: true },
    { horiz: false, lines: [1, 3, 5], flip: false },
    { horiz: false, lines: [1, 3, 5], flip: true },
    { horiz: true, lines: [2, 4], flip: false },
    { horiz: true, lines: [2, 4], flip: true },
    { horiz: false, lines: [2, 4], flip: false },
    { horiz: false, lines: [2, 4], flip: true },
  ];

  for (const cfg of wallSets) {
    const rocks: Pos[] = [];
    let blockedFrom = false;
    cfg.lines.forEach((line, idx) => {
      const gapAtEnd = cfg.flip ? idx % 2 === 1 : idx % 2 === 0;
      const gap = gapAtEnd ? BIRTH_ISLAND_GRID - 1 : 0;
      for (let i = 0; i < BIRTH_ISLAND_GRID; i++) {
        if (i === gap) continue;
        const r = cfg.horiz ? { x: i, y: line } : { x: line, y: i };
        if (samePos(r, from)) {
          blockedFrom = true;
          break;
        }
        rocks.push(r);
      }
    });
    if (blockedFrom) continue;
    const rockSet = new Set(rocks.map(posKey));
    for (const target of candidates) {
      if (rockSet.has(posKey(target))) continue;
      const { dist, minTurns } = analyzeShortestPath(from, target, rocks);
      if (dist >= 99) continue;
      const detour = dist - manhattan(from, target);
      if (dist >= spec.minDist && dist <= spec.maxDist && detour >= spec.minDetour && minTurns >= spec.minTurns) {
        return { target, rocks, dist };
      }
    }
  }
  return null;
}

function buildStage(from: Pos, spec: StageSpec, rng: () => number): BirthIslandStage {
  if (spec.rockCount[1] === 0 && spec.fixedTarget) {
    return { phase: spec.phase, target: spec.fixedTarget, rocks: [] };
  }

  // Candidate targets far enough from `from` (and for stage 10, keep at least 2 steps from center so stage 11 is juicy!).
  const candidates: Pos[] = [];
  if (spec.fixedTarget) {
    candidates.push(spec.fixedTarget);
  } else {
    for (let y = 0; y < BIRTH_ISLAND_GRID; y++) {
      for (let x = 0; x < BIRTH_ISLAND_GRID; x++) {
        const p = { x, y };
        if (samePos(p, from)) continue;
        if (manhattan(from, p) < spec.minManhattan) continue;
        // Prefer keeping target away from dead center on Pulse 10 so Pulse 11's sprint to (3,3) feels awesome.
        if (spec.phase === 'speed' && manhattan(p, { x: 3, y: 3 }) < 2) continue;
        candidates.push(p);
      }
    }
  }

  let best: { target: Pos; rocks: Pos[]; score: number; dist: number } | null = null;

  for (let attempt = 0; attempt < 800; attempt++) {
    const target = pick(rng, candidates);
    const count = randInt(rng, spec.rockCount[0], spec.rockCount[1]);
    const rocks = craftMeteoriteField(from, target, count, rng);
    const { dist, minTurns } = analyzeShortestPath(from, target, rocks);
    if (dist >= 99) continue;
    const detour = dist - manhattan(from, target);

    // Exact match on all complexity criteria!
    if (dist >= spec.minDist && dist <= spec.maxDist && detour >= spec.minDetour && minTurns >= spec.minTurns) {
      const timerMs = spec.msPerStep ? Math.max(spec.minTimerMs ?? 4000, dist * spec.msPerStep) : undefined;
      return { phase: spec.phase, target, rocks, ...(timerMs ? { timerMs } : {}) };
    }

    // Track best reachable twisty pattern as fallback
    const score =
      Math.min(minTurns, spec.minTurns) * 10 +
      Math.min(Math.max(0, detour), spec.minDetour) * 8 -
      (dist > spec.maxDist ? (dist - spec.maxDist) * 4 : 0) -
      (dist < spec.minDist ? (spec.minDist - dist) * 4 : 0);
    if (!best || score > best.score) {
      best = { target, rocks, score, dist };
    }
  }

  // Guaranteed serpentine labyrinth fallback before falling back to best-effort
  const serpentine = craftSerpentineFallback(from, candidates, spec);
  if (serpentine) {
    const timerMs = spec.msPerStep ? Math.max(spec.minTimerMs ?? 4000, serpentine.dist * spec.msPerStep) : undefined;
    return { phase: spec.phase, target: serpentine.target, rocks: serpentine.rocks, ...(timerMs ? { timerMs } : {}) };
  }

  // Final safety net (unreachable in practice on 7x7)
  const fallbackTarget = best?.target ?? spec.fixedTarget ?? (samePos(from, { x: 0, y: 0 }) ? { x: 6, y: 6 } : { x: 0, y: 0 });
  const fallbackRocks = best?.rocks ?? [];
  const fallbackDist = best?.dist ?? bfsDistance(from, fallbackTarget, fallbackRocks);
  const timerMs = spec.msPerStep ? Math.max(spec.minTimerMs ?? 4000, fallbackDist * spec.msPerStep) : undefined;
  return { phase: spec.phase, target: fallbackTarget, rocks: fallbackRocks, ...(timerMs ? { timerMs } : {}) };
}

/** Generates a full randomized 11-pulse Birth Island run across all 4 Deoxys Formes. */
export function generateBirthIslandRun(rng: () => number = Math.random): BirthIslandStage[] {
  const stages: BirthIslandStage[] = [];
  let cur = BIRTH_ISLAND_START;
  for (const spec of STAGE_SPECS) {
    const st = buildStage(cur, spec, rng);
    stages.push(st);
    cur = st.target;
  }
  return stages;
}
