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

/* ── Johto Legends quest ("Chroniques de la Tour de Cuivre" — unlocks `hooh` theme) ── */

export const JOHTO_BELLS = ['gold', 'silver'] as const;
export type JohtoBell = (typeof JOHTO_BELLS)[number];

export const JOHTO_TABLET_STAGE = 1;
export const JOHTO_BEASTS_STAGE = 2;
export const JOHTO_BELLS_STAGE = 3;
export const JOHTO_GSBALL_STAGE = 4;
export const JOHTO_CHIME_STAGE = 5;
export const JOHTO_DONE_STAGE = 6;

export type JohtoStage = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type JohtoBeastStep = 0 | 1 | 2 | 3;

export interface JohtoProgress {
  /** 0 = untouched, 1 = Ruins tablet, 2 = 3 Beasts, 3 = Twin Bells, 4 = GS Ball, 5 = Kimono Chime, 6 = done. */
  stage: JohtoStage;
  /** Completed Burned Tower echoes (0 none, 1 Raikou 雷, 2 Entei 炎, 3 Suicune 水). */
  beastStep: JohtoBeastStep;
  /** Collected Twin Tower bells during stage 3 (`gold` Light, `silver` Dark). */
  bells: JohtoBell[];
  /** Whether the forgotten GS Ball has been recovered from the oldest chronicle in `/about`. */
  gsBall: boolean;
}

export const EMPTY_JOHTO: JohtoProgress = { stage: 0, beastStep: 0, bells: [], gsBall: false };

function normalizeJohto(stage: JohtoStage, beastStep: JohtoBeastStep, bells: JohtoBell[], gsBall: boolean): JohtoProgress {
  let s = stage;
  let bs = s > JOHTO_BEASTS_STAGE ? (3 as JohtoBeastStep) : s === JOHTO_BEASTS_STAGE ? beastStep : (0 as JohtoBeastStep);
  if (s === JOHTO_BEASTS_STAGE && bs >= 3) {
    s = JOHTO_BELLS_STAGE;
    bs = 3;
  }
  let bl = s > JOHTO_BELLS_STAGE ? [...JOHTO_BELLS] : s === JOHTO_BELLS_STAGE ? JOHTO_BELLS.filter((k) => bells.includes(k)) : [];
  if (s === JOHTO_BELLS_STAGE && bl.length >= JOHTO_BELLS.length) {
    s = JOHTO_GSBALL_STAGE;
    bl = [...JOHTO_BELLS];
  }
  const gs = s > JOHTO_GSBALL_STAGE ? true : s === JOHTO_GSBALL_STAGE ? gsBall : false;
  return { stage: s, beastStep: bs, bells: bl, gsBall: gs };
}

/** Reads any stored value into a valid Johto quest save (corrupt input resets to untouched). */
export function parseJohtoProgress(v: unknown): JohtoProgress {
  if (!v || typeof v !== 'object') return { ...EMPTY_JOHTO, bells: [] };
  const o = v as { stage?: unknown; beastStep?: unknown; bells?: unknown; gsBall?: unknown };
  const stage = (
    typeof o.stage === 'number' && Number.isInteger(o.stage)
      ? Math.max(0, Math.min(JOHTO_DONE_STAGE, o.stage))
      : 0
  ) as JohtoStage;
  const beastStep = (
    typeof o.beastStep === 'number' && Number.isInteger(o.beastStep)
      ? Math.max(0, Math.min(3, o.beastStep))
      : 0
  ) as JohtoBeastStep;
  const bells = Array.isArray(o.bells) ? JOHTO_BELLS.filter((k) => (o.bells as unknown[]).includes(k)) : [];
  const gsBall = o.gsBall === true;
  return normalizeJohto(stage, beastStep, bells, gsBall);
}

/** Monotonic merge between two saves (device + server): the furthest progress always wins. */
export function mergeJohtoProgress(a: JohtoProgress, b: JohtoProgress): JohtoProgress {
  const pa = parseJohtoProgress(a);
  const pb = parseJohtoProgress(b);
  if (pa.stage > pb.stage) return pa;
  if (pb.stage > pa.stage) return pb;
  return normalizeJohto(
    pa.stage,
    Math.max(pa.beastStep, pb.beastStep) as JohtoBeastStep,
    JOHTO_BELLS.filter((k) => pa.bells.includes(k) || pb.bells.includes(k)),
    pa.gsBall || pb.gsBall,
  );
}

export function sameJohtoProgress(a: JohtoProgress, b: JohtoProgress): boolean {
  return (
    a.stage === b.stage &&
    a.beastStep === b.beastStep &&
    a.gsBall === b.gsBall &&
    a.bells.length === b.bells.length &&
    a.bells.every((k, i) => k === b.bells[i])
  );
}
