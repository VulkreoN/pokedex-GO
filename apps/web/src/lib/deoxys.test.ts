import { describe, expect, it } from 'vitest';
import {
  BIRTH_ISLAND_GRID,
  BIRTH_ISLAND_START,
  analyzeShortestPath,
  bfsDistance,
  generateBirthIslandRun,
  manhattan,
} from './birthIsland.js';
import { resolveDeoxysForm } from './team.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Procedural Birth Island 7x7 11-pulse generator', () => {
  it('computes shortest distance and minimum turns accurately', () => {
    expect(bfsDistance({ x: 3, y: 6 }, { x: 3, y: 3 }, [])).toBe(3);
    const straight = analyzeShortestPath({ x: 3, y: 6 }, { x: 3, y: 3 }, []);
    expect(straight).toEqual({ dist: 3, minTurns: 0 });
    const walled = analyzeShortestPath({ x: 0, y: 2 }, { x: 2, y: 2 }, [{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 1, y: 3 }]);
    expect(walled).toEqual({ dist: 6, minTurns: 2 });
  });

  it('generates 60 randomized, twisty, solvable 11-pulse runs with zero trivial straight lines', () => {
    const rng = mulberry32(386);
    const signatures = new Set<string>();
    for (let run = 0; run < 60; run++) {
      const stages = generateBirthIslandRun(rng);
      expect(stages).toHaveLength(11);
      signatures.add(stages.map((s) => `${s.target.x},${s.target.y}:${s.rocks.length}`).join('|'));

      let cur = BIRTH_ISLAND_START;
      for (const [i, st] of stages.entries()) {
        expect(st.target.x).toBeGreaterThanOrEqual(0);
        expect(st.target.x).toBeLessThan(BIRTH_ISLAND_GRID);
        expect(st.target.y).toBeGreaterThanOrEqual(0);
        expect(st.target.y).toBeLessThan(BIRTH_ISLAND_GRID);
        expect(st.rocks.some((r) => r.x === cur.x && r.y === cur.y), `run ${run} stage ${i} rock on start`).toBe(false);
        expect(st.rocks.some((r) => r.x === st.target.x && r.y === st.target.y), `run ${run} stage ${i} rock on target`).toBe(false);

        const { dist, minTurns } = analyzeShortestPath(cur, st.target, st.rocks);
        const detour = dist - manhattan(cur, st.target);
        expect(dist, `run ${run} stage ${i} reachable`).toBeLessThan(99);
        expect(dist, `run ${run} stage ${i} non-trivial`).toBeGreaterThanOrEqual(3);

        // Pulse 2+: no trivial straight-line paths!
        if (i >= 1) {
          expect(minTurns, `run ${run} stage ${i} must turn`).toBeGreaterThanOrEqual(2);
          expect(detour, `run ${run} stage ${i} must detour`).toBeGreaterThanOrEqual(2);
        }
        // Attack / Speed / Core: genuine zigzag patterns!
        if (st.phase === 'attack' || st.phase === 'speed' || st.phase === 'core') {
          expect(minTurns, `run ${run} stage ${i} (${st.phase}) twisty turns`).toBeGreaterThanOrEqual(3);
        }
        // Defense Forme: deep winding meteorite labyrinths!
        if (st.phase === 'defense') {
          expect(minTurns, `run ${run} stage ${i} (defense) labyrinth turns`).toBeGreaterThanOrEqual(4);
          expect(detour, `run ${run} stage ${i} (defense) labyrinth detour`).toBeGreaterThanOrEqual(4);
        }
        if (st.timerMs) {
          expect(st.timerMs / dist, `run ${run} stage ${i} timer fair`).toBeGreaterThanOrEqual(480);
        }
        cur = st.target;
      }
      // Final core strike always lands at dead center (3, 3)
      expect(stages[10]!.target).toEqual({ x: 3, y: 3 });
    }
    // Runs must be genuinely randomized across retries
    expect(signatures.size).toBeGreaterThanOrEqual(55);
  });
});

describe('Deoxys 4-form theme resonance', () => {
  it('auto-selects form based on active route', () => {
    expect(resolveDeoxysForm('/dex', 'auto')).toBe('normal');
    expect(resolveDeoxysForm('/me', 'auto')).toBe('normal');
    expect(resolveDeoxysForm('/pvp', 'auto')).toBe('defense');
    expect(resolveDeoxysForm('/pvp/386', 'auto')).toBe('defense');
    expect(resolveDeoxysForm('/lists', 'auto')).toBe('attack');
    expect(resolveDeoxysForm('/s/abc', 'auto')).toBe('attack');
    expect(resolveDeoxysForm('/game', 'auto')).toBe('speed');
    expect(resolveDeoxysForm('/friends', 'auto')).toBe('speed');
  });

  it('honors manual Meteorite form overrides on every route', () => {
    expect(resolveDeoxysForm('/pvp', 'defense')).toBe('defense');
    expect(resolveDeoxysForm('/dex', 'speed')).toBe('speed');
    expect(resolveDeoxysForm('/lists', 'attack')).toBe('attack');
  });
});
