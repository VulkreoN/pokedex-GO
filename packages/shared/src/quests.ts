/**
 * Secret quests whose progress follows the account (the Viridian Forest hunt for the Caterpie theme).
 * Progress only moves forward: merging two saves (this device, the server) keeps the furthest one.
 */
export const VIRIDIAN_LEAF_SPOTS = ['eggs', 'pvp_top100', 'friends', 'buddy', 'about'] as const;
export type ViridianLeafSpot = (typeof VIRIDIAN_LEAF_SPOTS)[number];

/** Stage indices shared across web, API validator, and tests. */
export const VIRIDIAN_LEAF_STAGE = 6;
export const VIRIDIAN_MAZE_STAGE = 8;
export const VIRIDIAN_DONE_STAGE = 9;

export type ViridianStage = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface ViridianProgress {
  /** 0 = not started … 6 = 5-leaf hunt, 7 = night cry ritual, 8 = maze open, 9 = Caterpie found. */
  stage: ViridianStage;
  /** Hidden leaves picked up during `VIRIDIAN_LEAF_STAGE`. */
  leaves: ViridianLeafSpot[];
}

export const EMPTY_VIRIDIAN: ViridianProgress = { stage: 0, leaves: [] };

/** Reads any stored value into a valid progress (bad data = not started). */
export function parseViridianProgress(v: unknown): ViridianProgress {
  if (!v || typeof v !== 'object') return { ...EMPTY_VIRIDIAN, leaves: [] };
  const o = v as { stage?: unknown; leaves?: unknown };
  const stage = (
    typeof o.stage === 'number' && Number.isInteger(o.stage)
      ? Math.max(0, Math.min(VIRIDIAN_DONE_STAGE, o.stage))
      : 0
  ) as ViridianStage;
  const leaves = Array.isArray(o.leaves) ? VIRIDIAN_LEAF_SPOTS.filter((s) => (o.leaves as unknown[]).includes(s)) : [];
  return {
    stage,
    leaves: stage > VIRIDIAN_LEAF_STAGE ? [...VIRIDIAN_LEAF_SPOTS] : stage === VIRIDIAN_LEAF_STAGE ? leaves : [],
  };
}

/** The furthest of two saves; on the leaf step, the leaves found on either side add up. */
export function mergeViridianProgress(a: ViridianProgress, b: ViridianProgress): ViridianProgress {
  if (a.stage !== b.stage) return parseViridianProgress(a.stage > b.stage ? a : b);
  if (a.stage !== VIRIDIAN_LEAF_STAGE) return parseViridianProgress(a);
  const leaves = VIRIDIAN_LEAF_SPOTS.filter((s) => a.leaves.includes(s) || b.leaves.includes(s));
  return leaves.length === VIRIDIAN_LEAF_SPOTS.length
    ? { stage: (VIRIDIAN_LEAF_STAGE + 1) as ViridianStage, leaves }
    : { stage: VIRIDIAN_LEAF_STAGE, leaves };
}

export function sameViridianProgress(a: ViridianProgress, b: ViridianProgress): boolean {
  return a.stage === b.stage && a.leaves.length === b.leaves.length && a.leaves.every((l) => b.leaves.includes(l));
}
