/**
 * Procedural 11x11 Viridian Forest Fog-of-War labyrinth for the final step of the Caterpie (#010) quest.
 *
 * - Always verified solvable by BFS with rich forest loops and dead ends (never a hopeless prison).
 * - Five wild Kanto pests lurk in the tall grass and patrol every 2 player moves:
 *     * #48 Venonat  -> Confuse Ray: SCRAMBLES controls randomly every turn for 6 turns!
 *     * #25 Pikachu  -> Thunder Wave: paralyzes for 4 turns (blocks every other move!).
 *     * #15 Beedrill -> Fury Charge: pushes the player 2-3 open tiles back away from Caterpie!
 *     * #41 Zubat    -> Supersonic Mist: shrinks Fog-of-War vision radius from 2 down to 1 for 5 turns!
 *     * #63 Abra     -> Teleport: warps the player to another open forest clearing!
 * - Two hidden Firefly Lanterns cure all statuses, add +8 steps, and flash-reveal the full forest!
 */
export const MAZE_SIZE = 11;

/**
 * The forest is crossed in three zones, back to back; losing any of them sends the player back to the edge.
 * Each one is bigger, darker (less vision, no memory of the path in the heart), stingier with steps and busier.
 */
export interface ZoneSpec {
  size: number;
  vision: number;
  /** Explored tiles stay dimly drawn behind the player. */
  remember: boolean;
  /** Pests move every N player moves. */
  patrolEvery: number;
  lanterns: number;
  roster: readonly { kind: PestKind; dex: number }[];
  /** Step budget = shortest path × slack + bonus. */
  slack: number;
  bonus: number;
}

export interface MazePos {
  x: number;
  y: number;
}

export type MazeDir = 'up' | 'down' | 'left' | 'right';
export type PestKind = 'venonat' | 'pikachu' | 'beedrill' | 'zubat' | 'abra';

export interface MazePest {
  id: string;
  kind: PestKind;
  dex: number;
  pos: MazePos;
  /** Turns before this pest can trigger again (prevents unfair stun-locking on the same tile). */
  cooldown: number;
}

export interface MazeStatuses {
  /** Scrambled directional controls (Venonat), reshuffled after every turn. */
  confused: number;
  /** Active per-turn bijection of directions while confused (no direction maps to itself). */
  confuseMap: Record<MazeDir, MazeDir> | null;
  /** Every other move fails in place (Pikachu). */
  paralyzed: number;
  /** Fog-of-War vision shrinks from 2 to 1 (Zubat). */
  blind: number;
  /** Internal alternating toggle for paralysis (true = next move freezes). */
  paraToggle: boolean;
}

export type MazeEvent =
  | { kind: 'none' }
  | { kind: 'bump' }
  | { kind: 'paralyzed_skip' }
  | { kind: 'pest'; pest: PestKind; dex: number }
  | { kind: 'lantern' }
  | { kind: 'won' }
  | { kind: 'lost' };

export interface ViridianMazeState {
  /** 0 = forest edge, 1 = undergrowth, 2 = heart of the forest. */
  zone: number;
  baseVision: number;
  remember: boolean;
  patrolEvery: number;
  /** 11x11 grid: true = walkable path/grass, false = dense Viridian tree wall. */
  walkable: boolean[][];
  start: MazePos;
  goal: MazePos;
  player: MazePos;
  pests: MazePest[];
  lanterns: MazePos[];
  visited: string[];
  stepsLeft: number;
  maxSteps: number;
  turn: number;
  shortestPath: number;
  statuses: MazeStatuses;
  status: 'playing' | 'won' | 'lost';
  lastEvent: MazeEvent;
  /** Incremented whenever a Firefly Lantern is picked up so the UI triggers a brief full-map flash. */
  flashCount: number;
}

const DIRS: readonly { dir: MazeDir; dx: number; dy: number }[] = [
  { dir: 'up', dx: 0, dy: -1 },
  { dir: 'down', dx: 0, dy: 1 },
  { dir: 'left', dx: -1, dy: 0 },
  { dir: 'right', dx: 1, dy: 0 },
];

export const mazePosKey = (p: MazePos) => `${p.x},${p.y}`;
export const sameMazePos = (a: MazePos, b: MazePos) => a.x === b.x && a.y === b.y;

/** All 9 derangements of 4 directions: every input maps bijectively to a different direction. */
export const CONFUSE_DERANGEMENTS: readonly Record<MazeDir, MazeDir>[] = [
  { up: 'down', down: 'up', left: 'right', right: 'left' },
  { up: 'down', down: 'left', left: 'right', right: 'up' },
  { up: 'down', down: 'right', left: 'up', right: 'left' },
  { up: 'left', down: 'up', left: 'right', right: 'down' },
  { up: 'left', down: 'right', left: 'up', right: 'down' },
  { up: 'left', down: 'right', left: 'down', right: 'up' },
  { up: 'right', down: 'up', left: 'down', right: 'left' },
  { up: 'right', down: 'left', left: 'up', right: 'down' },
  { up: 'right', down: 'left', left: 'down', right: 'up' },
];

const sameConfuseMap = (a: Record<MazeDir, MazeDir>, b: Record<MazeDir, MazeDir>) =>
  a.up === b.up && a.down === b.down && a.left === b.left && a.right === b.right;

/** Picks a random derangement, avoiding `prev` so controls visibly re-scramble every turn. */
export function randomConfuseMap(
  rand: () => number = Math.random,
  prev?: Record<MazeDir, MazeDir> | null,
): Record<MazeDir, MazeDir> {
  const pool = prev ? CONFUSE_DERANGEMENTS.filter((m) => !sameConfuseMap(m, prev)) : CONFUSE_DERANGEMENTS;
  const idx = Math.min(pool.length - 1, Math.floor(rand() * pool.length));
  return { ...pool[idx]! };
}

export function invertDir(dir: MazeDir): MazeDir {
  if (dir === 'up') return 'down';
  if (dir === 'down') return 'up';
  if (dir === 'left') return 'right';
  return 'left';
}

export function dirDelta(dir: MazeDir): MazePos {
  if (dir === 'up') return { x: 0, y: -1 };
  if (dir === 'down') return { x: 0, y: 1 };
  if (dir === 'left') return { x: -1, y: 0 };
  return { x: 1, y: 0 };
}

/** Vision radius in Chebyshev tiles around the player (2 normally, 1 under Zubat's Supersonic Mist). */
export function visionRadius(state: Pick<ViridianMazeState, 'statuses' | 'baseVision'>): number {
  return Math.max(0, state.baseVision - (state.statuses.blind > 0 ? 1 : 0));
}

/** BFS distances from `origin` to every reachable walkable tile. */
export function bfsDistanceMap(walkable: boolean[][], origin: MazePos): Map<string, number> {
  const dist = new Map<string, number>();
  if (!walkable[origin.y]?.[origin.x]) return dist;
  dist.set(mazePosKey(origin), 0);
  const queue: MazePos[] = [origin];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const d = dist.get(mazePosKey(cur))!;
    for (const { dx, dy } of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= walkable.length || ny >= walkable.length) continue;
      if (!walkable[ny]?.[nx]) continue;
      const k = `${nx},${ny}`;
      if (dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

export function bfsPathDistance(walkable: boolean[][], from: MazePos, to: MazePos): number {
  return bfsDistanceMap(walkable, from).get(mazePosKey(to)) ?? -1;
}

/** Hot/warm/far antenna radar toward Caterpie based on real BFS path length. */
export function caterpieRadar(state: ViridianMazeState): 'hot' | 'warm' | 'far' {
  const d = bfsPathDistance(state.walkable, state.player, state.goal);
  if (d >= 0 && d <= 4) return 'hot';
  if (d >= 0 && d <= 9) return 'warm';
  return 'far';
}

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const VENONAT = { kind: 'venonat', dex: 48 } as const;
const PIKACHU = { kind: 'pikachu', dex: 25 } as const;
const BEEDRILL = { kind: 'beedrill', dex: 15 } as const;
const ZUBAT = { kind: 'zubat', dex: 41 } as const;
const ABRA = { kind: 'abra', dex: 63 } as const;

export const ZONES: readonly ZoneSpec[] = [
  { size: 11, vision: 2, remember: true, patrolEvery: 2, lanterns: 2, slack: 1.85, bonus: 8, roster: [VENONAT, VENONAT, PIKACHU, BEEDRILL, ZUBAT, ABRA] },
  { size: 13, vision: 1, remember: true, patrolEvery: 2, lanterns: 1, slack: 1.65, bonus: 7, roster: [VENONAT, VENONAT, PIKACHU, PIKACHU, BEEDRILL, ZUBAT, ZUBAT, ABRA] },
  { size: 15, vision: 1, remember: false, patrolEvery: 1, lanterns: 1, slack: 1.5, bonus: 6, roster: [VENONAT, VENONAT, VENONAT, PIKACHU, PIKACHU, BEEDRILL, BEEDRILL, ZUBAT, ZUBAT, ABRA, ABRA] },
];

function buildMazeGrid(rand: () => number, N: number): boolean[][] {
  const grid: boolean[][] = Array.from({ length: N }, () => Array<boolean>(N).fill(false));
  const start: MazePos = { x: 1, y: N - 2 };
  grid[start.y]![start.x] = true;

  // Recursive backtracker on odd coordinates creates an authentic Viridian Forest maze.
  const stack: MazePos[] = [start];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1]!;
    const neighbors = shuffle(
      [
        { x: cur.x, y: cur.y - 2, mx: cur.x, my: cur.y - 1 },
        { x: cur.x, y: cur.y + 2, mx: cur.x, my: cur.y + 1 },
        { x: cur.x - 2, y: cur.y, mx: cur.x - 1, my: cur.y },
        { x: cur.x + 2, y: cur.y, mx: cur.x + 1, my: cur.y },
      ].filter((n) => n.x > 0 && n.y > 0 && n.x < N - 1 && n.y < N - 1 && !grid[n.y]![n.x]),
      rand,
    );
    if (neighbors.length === 0) {
      stack.pop();
      continue;
    }
    const pick = neighbors[0]!;
    grid[pick.my]![pick.mx] = true;
    grid[pick.y]![pick.x] = true;
    stack.push({ x: pick.x, y: pick.y });
  }

  // Carve a few extra forest clearings/loops (~22% of interior divider walls) so patrolling pests can be outmaneuvered.
  const candidates: MazePos[] = [];
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      if (grid[y]![x]) continue;
      const horiz = grid[y]![x - 1] && grid[y]![x + 1] && !grid[y - 1]![x] && !grid[y + 1]![x];
      const vert = grid[y - 1]![x] && grid[y + 1]![x] && !grid[y]![x - 1] && !grid[y]![x + 1];
      if (horiz || vert) candidates.push({ x, y });
    }
  }
  const extra = Math.max(4, Math.floor(candidates.length * 0.22));
  for (const wall of shuffle(candidates, rand).slice(0, extra)) {
    grid[wall.y]![wall.x] = true;
  }

  return grid;
}

function initialVisibleKeys(walkable: boolean[][], center: MazePos, radius: number): string[] {
  const out: string[] = [];
  for (let y = Math.max(0, center.y - radius); y <= Math.min(walkable.length - 1, center.y + radius); y++) {
    for (let x = Math.max(0, center.x - radius); x <= Math.min(walkable.length - 1, center.x + radius); x++) {
      if (walkable[y]?.[x] !== undefined) out.push(`${x},${y}`);
    }
  }
  return out;
}

/** Generates a fresh, guaranteed-solvable 11x11 Viridian Forest Fog-of-War maze. */
export function generateViridianMaze(rand: () => number = Math.random, zone = 0): ViridianMazeState {
  const spec = ZONES[Math.max(0, Math.min(ZONES.length - 1, zone))]!;
  const N = spec.size;
  const start: MazePos = { x: 1, y: N - 2 };
  const wantLen = Math.round(N * 1.5);
  let bestGrid = buildMazeGrid(rand, N);
  let bestDist = bfsDistanceMap(bestGrid, start);
  let bestGoal = start;
  let bestLen = 0;

  for (let attempt = 0; attempt < 24; attempt++) {
    const grid = attempt === 0 ? bestGrid : buildMazeGrid(rand, N);
    const dist = attempt === 0 ? bestDist : bfsDistanceMap(grid, start);
    let farPos = start;
    let farD = 0;
    for (const [k, d] of dist) {
      if (d > farD) {
        const [sx, sy] = k.split(',').map(Number);
        farD = d;
        farPos = { x: sx!, y: sy! };
      }
    }
    if (farD > bestLen) {
      bestGrid = grid;
      bestDist = dist;
      bestGoal = farPos;
      bestLen = farD;
    }
    if (bestLen >= wantLen) break;
  }

  const distFromGoal = bfsDistanceMap(bestGrid, bestGoal);
  const openTiles: MazePos[] = [];
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      if (!bestGrid[y]![x]) continue;
      const p = { x, y };
      if (sameMazePos(p, start) || sameMazePos(p, bestGoal)) continue;
      if ((bestDist.get(mazePosKey(p)) ?? 0) < 3) continue; // Keep starting clearing safe!
      if ((distFromGoal.get(mazePosKey(p)) ?? 0) < 2) continue; // Never camp directly on Caterpie!
      openTiles.push(p);
    }
  }

  // Spread pests across distinct tiles using greedy spacing so no corridor is unfairly stacked.
  const chosenPests: MazePest[] = [];
  const usedKeys = new Set<string>([mazePosKey(start), mazePosKey(bestGoal)]);
  const shuffledOpen = shuffle(openTiles, rand);
  for (let i = 0; i < spec.roster.length; i++) {
    const pestSpec = spec.roster[i]!;
    const pick =
      shuffledOpen.find((p) => {
        if (usedKeys.has(mazePosKey(p))) return false;
        return chosenPests.every((other) => Math.abs(other.pos.x - p.x) + Math.abs(other.pos.y - p.y) >= 3);
      }) ?? shuffledOpen.find((p) => !usedKeys.has(mazePosKey(p)));
    if (!pick) break;
    usedKeys.add(mazePosKey(pick));
    chosenPests.push({ id: `${pestSpec.kind}-${i}`, kind: pestSpec.kind, dex: pestSpec.dex, pos: pick, cooldown: 0 });
  }

  // Place 2 Firefly Lanterns away from pests, start, and goal.
  const lanterns: MazePos[] = [];
  for (const p of shuffle(openTiles, rand)) {
    if (lanterns.length >= spec.lanterns) break;
    if (usedKeys.has(mazePosKey(p))) continue;
    if (lanterns.some((l) => Math.abs(l.x - p.x) + Math.abs(l.y - p.y) < 4)) continue;
    usedKeys.add(mazePosKey(p));
    lanterns.push(p);
  }

  const maxSteps = Math.round(bestLen * spec.slack) + spec.bonus;
  return {
    zone,
    baseVision: spec.vision,
    remember: spec.remember,
    patrolEvery: spec.patrolEvery,
    walkable: bestGrid,
    start,
    goal: bestGoal,
    player: start,
    pests: chosenPests,
    lanterns,
    visited: initialVisibleKeys(bestGrid, start, spec.vision),
    stepsLeft: maxSteps,
    maxSteps,
    turn: 0,
    shortestPath: bestLen,
    statuses: { confused: 0, confuseMap: null, paralyzed: 0, blind: 0, paraToggle: false },
    status: 'playing',
    lastEvent: { kind: 'none' },
    flashCount: 0,
  };
}

function addVisible(existing: string[], walkable: boolean[][], center: MazePos, radius: number): string[] {
  const set = new Set(existing);
  for (const k of initialVisibleKeys(walkable, center, radius)) set.add(k);
  return [...set];
}

/** Pushes the player 2-3 open tiles away from Caterpie when struck by Beedrill's Fury Charge. */
function computeKnockback(state: ViridianMazeState, from: MazePos): MazePos {
  const goalDist = bfsDistanceMap(state.walkable, state.goal);
  const pestKeys = new Set(state.pests.map((p) => mazePosKey(p.pos)));
  let cur = from;
  for (let step = 0; step < 3; step++) {
    const curD = goalDist.get(mazePosKey(cur)) ?? 0;
    const neighbors = DIRS.map(({ dx, dy }) => ({ x: cur.x + dx, y: cur.y + dy })).filter(
      (n) =>
        n.x >= 0 &&
        n.y >= 0 &&
        n.x < state.walkable.length &&
        n.y < state.walkable.length &&
        state.walkable[n.y]?.[n.x] &&
        !sameMazePos(n, state.goal) &&
        !pestKeys.has(mazePosKey(n)),
    );
    const farther = neighbors.filter((n) => (goalDist.get(mazePosKey(n)) ?? 0) > curD);
    if (farther.length === 0) break;
    farther.sort((a, b) => (goalDist.get(mazePosKey(b)) ?? 0) - (goalDist.get(mazePosKey(a)) ?? 0));
    cur = farther[0]!;
  }
  return cur;
}

/** Picks a safe open tile for Abra's Teleport (never on goal, never on a pest, not current tile). */
function computeTeleportTarget(state: ViridianMazeState, from: MazePos, rand: () => number): MazePos {
  const pestKeys = new Set(state.pests.map((p) => mazePosKey(p.pos)));
  const candidates: MazePos[] = [];
  for (let y = 1; y < state.walkable.length - 1; y++) {
    for (let x = 1; x < state.walkable.length - 1; x++) {
      if (!state.walkable[y]![x]) continue;
      const p = { x, y };
      if (sameMazePos(p, from) || sameMazePos(p, state.goal) || pestKeys.has(mazePosKey(p))) continue;
      const manhattan = Math.abs(p.x - from.x) + Math.abs(p.y - from.y);
      if (manhattan >= 3) candidates.push(p);
    }
  }
  if (candidates.length === 0) return state.start;
  return candidates[Math.floor(rand() * candidates.length)]!;
}

/** A free tile far from the player and away from Caterpie's clearing, for a pest that just struck. */
function relocatePest(state: ViridianMazeState, pests: MazePest[], self: MazePest, player: MazePos, rand: () => number): MazePos {
  const taken = new Set(pests.filter((p) => p !== self).map((p) => mazePosKey(p.pos)));
  const fromGoal = bfsDistanceMap(state.walkable, state.goal);
  const N = state.walkable.length;
  const spots: MazePos[] = [];
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      if (!state.walkable[y]![x]) continue;
      const p = { x, y };
      const k = mazePosKey(p);
      if (taken.has(k) || sameMazePos(p, state.start) || (fromGoal.get(k) ?? 0) < 3) continue;
      if (Math.abs(p.x - player.x) + Math.abs(p.y - player.y) < 4) continue;
      spots.push(p);
    }
  }
  return spots.length ? spots[Math.floor(rand() * spots.length)]! : self.pos;
}

/** Patrols wild pests by 1 tile on even turns so Viridian Forest feels alive without unfair corner-camping. */
function patrolPests(pests: MazePest[], walkable: boolean[][], player: MazePos, goal: MazePos, turn: number, every = 2): MazePest[] {
  const nextCooldown = pests.map((p) => ({ ...p, cooldown: Math.max(0, p.cooldown - 1) }));
  if (turn % every !== 0) return nextCooldown;
  const occupied = new Set<string>([mazePosKey(goal), mazePosKey(player)]);
  for (const p of nextCooldown) occupied.add(mazePosKey(p.pos));

  return nextCooldown.map((pest, idx) => {
    if (pest.cooldown > 0) return pest;
    const options = DIRS.map(({ dx, dy }) => ({ x: pest.pos.x + dx, y: pest.pos.y + dy })).filter(
      (n) =>
        n.x > 0 &&
        n.y > 0 &&
        n.x < walkable.length - 1 &&
        n.y < walkable.length - 1 &&
        walkable[n.y]?.[n.x] &&
        !occupied.has(mazePosKey(n)),
    );
    if (options.length === 0) return pest;
    const chosen = options[(turn + idx * 3) % options.length]!;
    occupied.delete(mazePosKey(pest.pos));
    occupied.add(mazePosKey(chosen));
    return { ...pest, pos: chosen };
  });
}

/** Pure state transition for one directional input in the Viridian Forest maze. */
export function stepViridianMaze(
  state: ViridianMazeState,
  inputDir: MazeDir,
  rand: () => number = Math.random,
): ViridianMazeState {
  if (state.status !== 'playing') return state;

  // 1. Pikachu's Thunder Wave: blocks every other movement attempt in place (still costs 1 step of stamina).
  if (state.statuses.paralyzed > 0 && state.statuses.paraToggle) {
    const nextSteps = state.stepsLeft - 1;
    const nextConfused = Math.max(0, state.statuses.confused - 1);
    const nextStatuses: MazeStatuses = {
      confused: nextConfused,
      confuseMap: nextConfused > 0 ? randomConfuseMap(rand, state.statuses.confuseMap) : null,
      paralyzed: Math.max(0, state.statuses.paralyzed - 1),
      blind: Math.max(0, state.statuses.blind - 1),
      paraToggle: false,
    };
    const nextTurn = state.turn + 1;
    const nextPests = patrolPests(state.pests, state.walkable, state.player, state.goal, nextTurn, state.patrolEvery);
    return {
      ...state,
      stepsLeft: nextSteps,
      turn: nextTurn,
      pests: nextPests,
      statuses: nextStatuses,
      status: nextSteps <= 0 ? 'lost' : 'playing',
      lastEvent: nextSteps <= 0 ? { kind: 'lost' } : { kind: 'paralyzed_skip' },
    };
  }

  // 2. Venonat's Confuse Ray: scrambles directional input using this turn's random derangement!
  const activeConfuseMap = state.statuses.confused > 0 ? (state.statuses.confuseMap ?? randomConfuseMap(rand)) : null;
  const effectiveDir = activeConfuseMap ? activeConfuseMap[inputDir] : inputDir;
  const delta = dirDelta(effectiveDir);
  const dest: MazePos = { x: state.player.x + delta.x, y: state.player.y + delta.y };

  // Bumping into a dense tree wall never drains steps (and keeps the current turn's scramble until you actually move).
  if (dest.x < 0 || dest.y < 0 || dest.x >= state.walkable.length || dest.y >= state.walkable.length || !state.walkable[dest.y]?.[dest.x]) {
    const statuses = activeConfuseMap && !state.statuses.confuseMap ? { ...state.statuses, confuseMap: activeConfuseMap } : state.statuses;
    return { ...state, statuses, lastEvent: { kind: 'bump' } };
  }

  let nextSteps = state.stepsLeft - 1;
  const nextTurn = state.turn + 1;
  const nextConfused = Math.max(0, state.statuses.confused - 1);
  const nextStatuses: MazeStatuses = {
    confused: nextConfused,
    confuseMap: nextConfused > 0 ? randomConfuseMap(rand, activeConfuseMap) : null,
    paralyzed: Math.max(0, state.statuses.paralyzed - 1),
    blind: Math.max(0, state.statuses.blind - 1),
    paraToggle: state.statuses.paralyzed > 1 ? !state.statuses.paraToggle : false,
  };

  // 3. Reached Caterpie! (Wins even on the very last step!)
  if (sameMazePos(dest, state.goal)) {
    return {
      ...state,
      player: dest,
      stepsLeft: nextSteps,
      turn: nextTurn,
      visited: addVisible(state.visited, state.walkable, dest, visionRadius(state)),
      statuses: { confused: 0, confuseMap: null, paralyzed: 0, blind: 0, paraToggle: false },
      status: 'won',
      lastEvent: { kind: 'won' },
    };
  }

  let nextPlayer = dest;
  let nextLanterns = state.lanterns;
  let flashCount = state.flashCount;
  let lastEvent: MazeEvent = { kind: 'none' };

  // 4. Firefly Lantern pickup: heals all ailments, restores +8 steps, flashes the full forest!
  const lanternIdx = nextLanterns.findIndex((l) => sameMazePos(l, dest));
  if (lanternIdx !== -1) {
    nextLanterns = nextLanterns.filter((_, i) => i !== lanternIdx);
    nextSteps = Math.min(state.maxSteps + 16, nextSteps + 8);
    nextStatuses.confused = 0;
    nextStatuses.confuseMap = null;
    nextStatuses.paralyzed = 0;
    nextStatuses.blind = 0;
    nextStatuses.paraToggle = false;
    flashCount += 1;
    lastEvent = { kind: 'lantern' };
  }

  // 5. Wild Pokémon pest encounter!
  let nextPests = state.pests.map((p) => ({ ...p }));
  const hitPest = nextPests.find((p) => p.cooldown === 0 && sameMazePos(p.pos, nextPlayer));
  if (hitPest) {
    hitPest.cooldown = 4;
    lastEvent = { kind: 'pest', pest: hitPest.kind, dex: hitPest.dex };
    if (hitPest.kind === 'venonat') {
      nextStatuses.confused = 6;
      nextStatuses.confuseMap = randomConfuseMap(rand, activeConfuseMap);
    } else if (hitPest.kind === 'pikachu') {
      nextStatuses.paralyzed = 4;
      nextStatuses.paraToggle = true;
    } else if (hitPest.kind === 'zubat') {
      nextStatuses.blind = 5;
    } else if (hitPest.kind === 'beedrill') {
      nextPlayer = computeKnockback(state, nextPlayer);
    } else if (hitPest.kind === 'abra') {
      nextPlayer = computeTeleportTarget(state, nextPlayer, rand);
    }
    // A pest that sends the player away moves off its tile too, or one sitting in a one-way corridor would block it forever.
    if (hitPest.kind === 'beedrill' || hitPest.kind === 'abra') {
      hitPest.pos = relocatePest(state, nextPests, hitPest, nextPlayer, rand);
    }
  }

  // 6. Patrol remaining pests (except one that just triggered).
  nextPests = patrolPests(nextPests, state.walkable, nextPlayer, state.goal, nextTurn, state.patrolEvery);

  const rad = Math.max(0, state.baseVision - (nextStatuses.blind > 0 ? 1 : 0));
  const nextVisited = addVisible(state.visited, state.walkable, nextPlayer, rad);
  const lost = nextSteps <= 0;

  return {
    ...state,
    player: nextPlayer,
    pests: nextPests,
    lanterns: nextLanterns,
    visited: nextVisited,
    stepsLeft: nextSteps,
    turn: nextTurn,
    statuses: nextStatuses,
    status: lost ? 'lost' : 'playing',
    lastEvent: lost ? { kind: 'lost' } : lastEvent,
    flashCount,
  };
}
