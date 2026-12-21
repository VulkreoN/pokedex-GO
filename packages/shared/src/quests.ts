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

/* ── Sinnoh Legends quest ("Les Chroniques de Sinnoh" — Lore-Accurate Platinum Quest, unlocks `sinnoh` DPPt + Pokétch theme) ── */

export const SINNOH_MYSTERIES = ['uxie', 'mesprit', 'azelf'] as const;
export type SinnohMystery = (typeof SINNOH_MYSTERIES)[number];

/**
 * 0 = untouched,
 * 1 = Act I (Grand Underground Explorakit dig),
 * 2 = Act II (3 Lake Guardians -> Red Chain: Uxie, Mesprit, Azelf),
 * 3 = Act III (Spear Pillar Rift & 3D Distortion World -> Giratina),
 * 4 = Act IV (Sinnoh Pokémon League — Champion Cynthia 6v6),
 * 5 = Epilogue (Spear Pillar — Azure Flute -> Hall of Origin & Arceus),
 * 6 = done.
 */
export const SINNOH_DIG_STAGE = 1;
export const SINNOH_MYSTERIES_STAGE = 2;
export const SINNOH_LAKES_STAGE = 2;
export const SINNOH_DISTORTION_STAGE = 3;
export const SINNOH_CYNTHIA_STAGE = 4;
export const SINNOH_EPILOGUE_STAGE = 5;
export const SINNOH_DONE_STAGE = 6;

export type SinnohStage = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface SinnohProgress {
  /** Monotonic act index across the Sinnoh Chronicles quest (0..6). */
  stage: SinnohStage;
  /** Act II Lake Guardians awakened so far (`uxie` Knowledge, `mesprit` Emotion, `azelf` Willpower -> Red Chain). */
  mysteries: SinnohMystery[];
}

export const EMPTY_SINNOH: SinnohProgress = { stage: 0, mysteries: [] };

function normalizeSinnoh(stage: SinnohStage, mysteries: SinnohMystery[]): SinnohProgress {
  if (stage < SINNOH_MYSTERIES_STAGE) return { stage, mysteries: [] };
  if (stage >= SINNOH_DISTORTION_STAGE) return { stage, mysteries: [...SINNOH_MYSTERIES] };
  const clean = SINNOH_MYSTERIES.filter((m) => mysteries.includes(m));
  if (clean.length >= SINNOH_MYSTERIES.length) {
    return { stage: SINNOH_DISTORTION_STAGE, mysteries: [...SINNOH_MYSTERIES] };
  }
  return { stage: SINNOH_MYSTERIES_STAGE, mysteries: clean };
}

/** Reads any stored value into a valid Sinnoh quest save (corrupt or legacy input normalizes safely). */
export function parseSinnohProgress(v: unknown): SinnohProgress {
  if (!v || typeof v !== 'object') return { stage: 0, mysteries: [] };
  const o = v as { stage?: unknown; mysteries?: unknown };
  const stage = (
    typeof o.stage === 'number' && Number.isInteger(o.stage) ? Math.max(0, Math.min(SINNOH_DONE_STAGE, o.stage)) : 0
  ) as SinnohStage;
  const mysteries = Array.isArray(o.mysteries) ? SINNOH_MYSTERIES.filter((k) => (o.mysteries as unknown[]).includes(k)) : [];
  return normalizeSinnoh(stage, mysteries);
}

/** Monotonic merge between two saves (device + server): the furthest act always wins; Act II lake gems add up. */
export function mergeSinnohProgress(a: SinnohProgress, b: SinnohProgress): SinnohProgress {
  const pa = parseSinnohProgress(a);
  const pb = parseSinnohProgress(b);
  const stage = Math.max(pa.stage, pb.stage) as SinnohStage;
  if (stage >= SINNOH_DISTORTION_STAGE) return { stage, mysteries: [...SINNOH_MYSTERIES] };
  if (stage < SINNOH_MYSTERIES_STAGE) return { stage, mysteries: [] };
  return normalizeSinnoh(
    stage,
    SINNOH_MYSTERIES.filter((k) => pa.mysteries.includes(k) || pb.mysteries.includes(k)),
  );
}

export function sameSinnohProgress(a: SinnohProgress, b: SinnohProgress): boolean {
  return a.stage === b.stage && a.mysteries.length === b.mysteries.length && a.mysteries.every((k, i) => k === b.mysteries[i]);
}

/* ── Unova Legends quest ("Vérité ou Idéal" — 100% Lore-Accurate B&W / B2W2 Quest, unlocks `unova` C-Gear + 5-Pole theme) ── */

export const UNOVA_PATHS = ['truth', 'ideal'] as const;
export type UnovaPath = (typeof UNOVA_PATHS)[number];

export const UNOVA_CLUES = ['train', 'basket', 'toys', 'journal'] as const;
export type UnovaClue = (typeof UNOVA_CLUES)[number];

/**
 * 0 = untouched,
 * 1 = Act I (Nimbasa Ferris Wheel — philosophical dialogue with N -> Truth/Reshiram or Ideal/Zekrom Stone),
 * 2 = Act II (N's Room & Plasma Frigate Code — uncover 4 clues + decode cipher -> DNA Splicers),
 * 3 = Act III (N's Castle Eruption & 3v3 DS Black & White Rotation Battle -> N then Ghetsis + Kyurem),
 * 4 = Epilogue ("N's Farewell" atop the Castle breach & Original Dragon ascent),
 * 5 = done.
 */
export const UNOVA_FERRIS_STAGE = 1;
export const UNOVA_ROOM_STAGE = 2;
export const UNOVA_BATTLE_STAGE = 3;
export const UNOVA_FAREWELL_STAGE = 4;
export const UNOVA_DONE_STAGE = 5;

export type UnovaStage = 0 | 1 | 2 | 3 | 4 | 5;

export interface UnovaProgress {
  /** Monotonic act index across the Unova Truth or Ideal quest (0..5). */
  stage: UnovaStage;
  /** Chosen dragon conviction from the Nimbasa Ferris Wheel (`truth` = Reshiram, `ideal` = Zekrom). */
  path: UnovaPath | null;
  /** Clues examined inside N's childhood room during Act II. */
  clues: UnovaClue[];
}

export const EMPTY_UNOVA: UnovaProgress = { stage: 0, path: null, clues: [] };

function normalizeUnova(stage: UnovaStage, path: UnovaPath | null, clues: UnovaClue[]): UnovaProgress {
  const cleanPath: UnovaPath | null = stage < UNOVA_ROOM_STAGE ? path : path ?? 'truth';
  if (stage < UNOVA_ROOM_STAGE) return { stage, path: cleanPath, clues: [] };
  if (stage >= UNOVA_BATTLE_STAGE) return { stage, path: cleanPath, clues: [...UNOVA_CLUES] };
  const cleanClues = UNOVA_CLUES.filter((c) => clues.includes(c));
  return { stage: UNOVA_ROOM_STAGE, path: cleanPath, clues: cleanClues };
}

/** Reads any stored value into a valid Unova quest save (corrupt input normalizes safely). */
export function parseUnovaProgress(v: unknown): UnovaProgress {
  if (!v || typeof v !== 'object') return { ...EMPTY_UNOVA, clues: [] };
  const o = v as { stage?: unknown; path?: unknown; clues?: unknown };
  const stage = (
    typeof o.stage === 'number' && Number.isInteger(o.stage) ? Math.max(0, Math.min(UNOVA_DONE_STAGE, o.stage)) : 0
  ) as UnovaStage;
  const path: UnovaPath | null = o.path === 'truth' || o.path === 'ideal' ? o.path : null;
  const clues = Array.isArray(o.clues) ? UNOVA_CLUES.filter((c) => (o.clues as unknown[]).includes(c)) : [];
  return normalizeUnova(stage, path, clues);
}

/** Monotonic merge between two saves (device + server): furthest act wins; Act II clues add up. */
export function mergeUnovaProgress(a: UnovaProgress, b: UnovaProgress): UnovaProgress {
  const pa = parseUnovaProgress(a);
  const pb = parseUnovaProgress(b);
  const stage = Math.max(pa.stage, pb.stage) as UnovaStage;
  const path = pa.stage > pb.stage ? (pa.path ?? pb.path) : pb.stage > pa.stage ? (pb.path ?? pa.path) : (pa.path ?? pb.path);
  if (stage >= UNOVA_BATTLE_STAGE) return { stage, path: path ?? 'truth', clues: [...UNOVA_CLUES] };
  if (stage < UNOVA_ROOM_STAGE) return { stage, path, clues: [] };
  return normalizeUnova(
    stage,
    path,
    UNOVA_CLUES.filter((c) => pa.clues.includes(c) || pb.clues.includes(c)),
  );
}

export function sameUnovaProgress(a: UnovaProgress, b: UnovaProgress): boolean {
  return (
    a.stage === b.stage &&
    a.path === b.path &&
    a.clues.length === b.clues.length &&
    a.clues.every((k, i) => k === b.clues[i])
  );
}
