import { describe, expect, it } from 'vitest';
import {
  CONFUSE_DERANGEMENTS,
  MAZE_SIZE,
  bfsPathDistance,
  ZONES,
  generateViridianMaze,
  invertDir,
  randomConfuseMap,
  stepViridianMaze,
  visionRadius,
  type MazeDir,
  type ViridianMazeState,
} from './viridianMaze.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Open 11x11 arena with outer tree border for deterministic hazard unit tests. */
function makeOpenTestMaze(): ViridianMazeState {
  const walkable = Array.from({ length: MAZE_SIZE }, (_, y) =>
    Array.from({ length: MAZE_SIZE }, (_, x) => x > 0 && y > 0 && x < MAZE_SIZE - 1 && y < MAZE_SIZE - 1),
  );
  return {
    zone: 0,
    baseVision: 2,
    remember: true,
    patrolEvery: 2,
    walkable,
    start: { x: 1, y: 9 },
    goal: { x: 9, y: 1 },
    player: { x: 5, y: 5 },
    pests: [],
    lanterns: [],
    visited: ['5,5'],
    stepsLeft: 40,
    maxSteps: 40,
    turn: 0,
    shortestPath: 16,
    statuses: { confused: 0, confuseMap: null, paralyzed: 0, blind: 0, paraToggle: false },
    status: 'playing',
    lastEvent: { kind: 'none' },
    flashCount: 0,
  };
}

describe('viridianMaze (Fog-of-War labyrinth & wild pest hazards)', () => {
  it('generates 60 solvable Viridian Forest mazes with sufficient step budget and distributed hazards', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = generateViridianMaze(mulberry32(seed * 7919));
      const d = bfsPathDistance(m.walkable, m.start, m.goal);
      expect(d).toBeGreaterThanOrEqual(12);
      expect(m.shortestPath).toBe(d);
      expect(m.stepsLeft).toBeGreaterThanOrEqual(d * 2);
      expect(m.pests.length).toBeGreaterThanOrEqual(5);
      expect(m.lanterns.length).toBe(2);
      // Starting clearing is always free of pests.
      for (const pest of m.pests) {
        expect(bfsPathDistance(m.walkable, m.start, pest.pos)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('makes each zone bigger, darker and stingier, and every one of them solvable', () => {
    for (let zone = 0; zone < ZONES.length; zone++) {
      for (let seed = 1; seed <= 40; seed++) {
        const m = generateViridianMaze(mulberry32(seed * 104729 + zone), zone);
        const d = bfsPathDistance(m.walkable, m.start, m.goal);
        expect(m.walkable).toHaveLength(ZONES[zone]!.size);
        expect(d).toBeGreaterThan(0);
        expect(m.stepsLeft).toBeGreaterThan(d);
        expect(m.pests.length).toBe(ZONES[zone]!.roster.length);
        expect(visionRadius(m)).toBe(ZONES[zone]!.vision);
      }
    }
    expect(ZONES[2]!.remember).toBe(false);
    expect(ZONES[2]!.size).toBeGreaterThan(ZONES[0]!.size);
  });

  it('scrambles controls every turn under Venonat Confuse Ray, freezes every other move under Pikachu, and shrinks Fog-of-War under Zubat', () => {
    expect(invertDir('up')).toBe('down');
    expect(invertDir('left')).toBe('right');
    // All 9 derangements must be bijections with zero fixed points.
    expect(CONFUSE_DERANGEMENTS).toHaveLength(9);
    const dirs: MazeDir[] = ['up', 'down', 'left', 'right'];
    for (const m of CONFUSE_DERANGEMENTS) {
      expect(new Set(Object.values(m)).size).toBe(4);
      for (const d of dirs) expect(m[d]).not.toBe(d);
    }

    // Step onto Venonat at (6,5) -> confused = 6 with a valid random derangement
    const rng = mulberry32(7);
    let state = makeOpenTestMaze();
    state.pests = [{ id: 'v', kind: 'venonat', dex: 48, pos: { x: 6, y: 5 }, cooldown: 0 }];
    state = stepViridianMaze(state, 'right', rng);
    expect(state.lastEvent).toEqual({ kind: 'pest', pest: 'venonat', dex: 48 });
    expect(state.statuses.confused).toBe(6);
    const firstMap = state.statuses.confuseMap!;
    expect(firstMap).not.toBeNull();
    expect(firstMap.up).not.toBe('up');

    // Pressing 'up' moves according to `firstMap.up` and reshuffles to a DIFFERENT map for the next turn!
    const delta = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[firstMap.up];
    const afterUp = stepViridianMaze(state, 'up', rng);
    expect(afterUp.player).toEqual({ x: 6 + delta[0]!, y: 5 + delta[1]! });
    expect(afterUp.statuses.confused).toBe(5);
    expect(afterUp.statuses.confuseMap).not.toEqual(firstMap);

    // Bumping a wall keeps the current turn's scramble so one key cannot be mashed for free.
    const edge = makeOpenTestMaze();
    edge.player = { x: 1, y: 1 };
    const fixedMap = randomConfuseMap(() => 0); // up<->down, left<->right
    edge.statuses = { confused: 3, confuseMap: fixedMap, paralyzed: 0, blind: 0, paraToggle: false };
    const bumped = stepViridianMaze(edge, 'down', rng); // maps to 'up' -> wall (1,0)
    expect(bumped.lastEvent).toEqual({ kind: 'bump' });
    expect(bumped.statuses.confused).toBe(3);
    expect(bumped.statuses.confuseMap).toEqual(fixedMap);

    // Step onto Pikachu at (6,5) -> paralyzed = 4, next move freezes in place
    let pState = makeOpenTestMaze();
    pState.pests = [{ id: 'p', kind: 'pikachu', dex: 25, pos: { x: 6, y: 5 }, cooldown: 0 }];
    pState = stepViridianMaze(pState, 'right');
    expect(pState.statuses.paralyzed).toBe(4);
    const frozen = stepViridianMaze(pState, 'right');
    expect(frozen.lastEvent).toEqual({ kind: 'paralyzed_skip' });
    expect(frozen.player).toEqual({ x: 6, y: 5 });
    const unfrozen = stepViridianMaze(frozen, 'right');
    expect(unfrozen.player).toEqual({ x: 7, y: 5 });

    // Step onto Zubat -> vision radius drops from 2 to 1
    let zState = makeOpenTestMaze();
    zState.pests = [{ id: 'z', kind: 'zubat', dex: 41, pos: { x: 6, y: 5 }, cooldown: 0 }];
    expect(visionRadius(zState)).toBe(2);
    zState = stepViridianMaze(zState, 'right');
    expect(visionRadius(zState)).toBe(1);
  });

  it('handles Beedrill knockback, Abra teleport, Firefly Lantern full cure + flash, and Caterpie victory', () => {
    // Beedrill pushes player away from goal (9,1)
    let bState = makeOpenTestMaze();
    bState.pests = [{ id: 'b', kind: 'beedrill', dex: 15, pos: { x: 6, y: 5 }, cooldown: 0 }];
    bState = stepViridianMaze(bState, 'right');
    expect(bState.lastEvent).toEqual({ kind: 'pest', pest: 'beedrill', dex: 15 });
    expect(bfsPathDistance(bState.walkable, bState.player, bState.goal)).toBeGreaterThan(
      bfsPathDistance(bState.walkable, { x: 6, y: 5 }, bState.goal),
    );

    // Abra teleports player to a different safe tile
    let aState = makeOpenTestMaze();
    aState.pests = [{ id: 'a', kind: 'abra', dex: 63, pos: { x: 6, y: 5 }, cooldown: 0 }];
    aState = stepViridianMaze(aState, 'right', mulberry32(42));
    expect(aState.lastEvent).toEqual({ kind: 'pest', pest: 'abra', dex: 63 });
    expect(aState.player).not.toEqual({ x: 6, y: 5 });
    expect(aState.player).not.toEqual(aState.goal);
    // …and Abra leaves its tile, so it never blocks a corridor for good.
    expect(aState.pests[0]!.pos).not.toEqual({ x: 6, y: 5 });

    // Firefly Lantern cures confusion/blind/paralysis, restores +8 steps, and increments flashCount
    let lState = makeOpenTestMaze();
    lState.statuses = {
      confused: 5,
      confuseMap: { up: 'down', down: 'up', left: 'right', right: 'left' },
      paralyzed: 3,
      blind: 4,
      paraToggle: false,
    };
    lState.lanterns = [{ x: 4, y: 5 }]; // Input 'right' maps to LEFT onto (4,5)!
    lState = stepViridianMaze(lState, 'right');
    expect(lState.lastEvent).toEqual({ kind: 'lantern' });
    expect(lState.statuses).toEqual({ confused: 0, confuseMap: null, paralyzed: 0, blind: 0, paraToggle: false });
    expect(lState.stepsLeft).toBe(47);
    expect(lState.flashCount).toBe(1);

    // Reaching Caterpie on the very last step still counts as a win!
    let wState = makeOpenTestMaze();
    wState.player = { x: 8, y: 1 };
    wState.stepsLeft = 1;
    wState = stepViridianMaze(wState, 'right');
    expect(wState.status).toBe('won');
    expect(wState.lastEvent).toEqual({ kind: 'won' });
  });
});
