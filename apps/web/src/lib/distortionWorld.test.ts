import { describe, expect, it } from 'vitest';
import {
  DISTORTION_ZONES,
  solveDistortionSectorMinSteps,
} from '../components/SinnohDistortionSheet.js';

describe('Distortion World True 3D Multi-Surface Walls, Ceilings & Seal Bridges', () => {
  it('connects floors, vertical walls, upside-down ceilings, rifts & hidden Seal bridges cleanly and proves all 3 labyrinths solvable', () => {
    expect(DISTORTION_ZONES).toHaveLength(3);
    const minTileCounts = [32, 42, 44] as const;
    const minStepCounts = [20, 26, 30] as const;

    for (let i = 0; i < DISTORTION_ZONES.length; i++) {
      const sector = DISTORTION_ZONES[i]!;
      const normals = new Set(sector.tiles.map((t) => t.normal));
      const seals = sector.tiles.filter((t) => t.kind === 'K');
      const bridges = sector.tiles.filter((t) => t.kind === 'B');

      expect(sector.tiles.length, `${sector.en} should be a substantial 3D labyrinth`).toBeGreaterThanOrEqual(
        minTileCounts[i]!,
      );
      expect(normals.has('+y'), `${sector.en} needs a floor`).toBe(true);
      expect(normals.has('-y'), `${sector.en} needs an upside-down ceiling`).toBe(true);
      expect(normals.size, `${sector.en} needs multi-face 3D geometry`).toBeGreaterThanOrEqual(i === 2 ? 6 : 4);
      expect(seals.length, `${sector.en} needs hidden Seals (K)`).toBeGreaterThanOrEqual(i === 0 ? 1 : 2);
      expect(bridges.length, `${sector.en} needs Sealed Bridge tiles (B)`).toBeGreaterThanOrEqual(2);

      const minSteps = solveDistortionSectorMinSteps(sector.tiles);
      expect(minSteps, `${sector.en} must be BFS-solvable from S through all Seals to W/A`).not.toBeNull();
      expect(minSteps!, `${sector.en} optimal path should be meaningfully deep`).toBeGreaterThanOrEqual(
        minStepCounts[i]!,
      );
    }
  });
});
