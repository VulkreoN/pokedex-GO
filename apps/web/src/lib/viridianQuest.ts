/**
 * Multi-step Viridian Forest treasure hunt (9 pages) for the secret Caterpie (#010) theme.
 *
 * Golden rule: EVERY step requires the Game Boy (1989) theme (`team === 'gameboy'`) to be active!
 *   Stage 0 -> 1 (Page 1): Tap the hidden Viridian leaf on #010 Caterpie while in Game Boy theme.
 *   Stage 1 -> 2 (Page 2): Play the cries of #010 -> #011 -> #012 in strict order (wrong cry resets combo).
 *   Stage 2 -> 3 (Page 3): Inspect #010 Caterpie in PvP IV ranker at exact 10/10/10 IVs.
 *   Stage 3 -> 4 (Page 4): Simulate a 1v1 PvP battle between #010 Caterpie & #013 Weedle with 0 shields each.
 *   Stage 4 -> 5 (Page 5): Open an owned collection holding ONLY the Caterpie line (#10, #11, #12), ALL marked caught.
 *   Stage 5 -> 6 (Page 6): Build a 3-slot PvP team with #010 Caterpie, #013 Weedle, and #025 Pikachu (any order).
 *   Stage 6 -> 7 (Page 7): Collect 5 hidden Viridian leaves (Eggs, PvP Top 100, Friends, Tools -> Buddy, About).
 *   Stage 7 -> 8 (Page 8): Switch to dark mode (night!) and play #010 Caterpie's cry 3 times in a row.
 *   Stage 8 -> 9 (Page 9): Clear all 3 consecutive zones of the Viridian Forest Fog-of-War maze -> unlocks Caterpie theme!
 */
import { useSyncExternalStore } from 'react';
import {
  VIRIDIAN_DONE_STAGE,
  VIRIDIAN_LEAF_SPOTS,
  VIRIDIAN_LEAF_STAGE,
  VIRIDIAN_MAZE_STAGE,
  mergeViridianProgress,
  parseViridianProgress,
  sameViridianProgress,
  type ViridianLeafSpot,
  type ViridianStage,
} from '@mydexpogo/shared';
import { api } from './api.js';
import { getTeam, lockTeam, type Team } from './team.js';

export type LeafSpot = ViridianLeafSpot;
export const LEAF_SPOTS: readonly LeafSpot[] = VIRIDIAN_LEAF_SPOTS;
export type QuestStage = ViridianStage;
export const QUEST_TOTAL_PAGES = VIRIDIAN_DONE_STAGE;
export { VIRIDIAN_DONE_STAGE, VIRIDIAN_LEAF_STAGE, VIRIDIAN_MAZE_STAGE };

export interface ViridianQuestState {
  stage: QuestStage;
  leaves: LeafSpot[];
}

export interface ViridianSubProgress {
  cryStep: number;
  nightCalls: number;
}

const STORAGE_KEY = 'viridian-quest-v1';
const RESET_SEEN_KEY = 'viridian-quest-reset-seen';
const CATERPIE_LINE = new Set([10, 11, 12]);
const CRY_ORDER = [10, 11, 12] as const;
const PATROL_TRIO = new Set([10, 13, 25]);
const NIGHT_CALL_TARGET = 3;

const listeners = new Set<() => void>();
const mazeListeners = new Set<() => void>();

let cachedRaw: string | null | undefined = undefined;
let cachedState: ViridianQuestState = { stage: 0, leaves: [] };
let subProgress: ViridianSubProgress = { cryStep: 0, nightCalls: 0 };

function notify() {
  listeners.forEach((l) => l());
}

function setSubProgress(next: ViridianSubProgress) {
  if (next.cryStep === subProgress.cryStep && next.nightCalls === subProgress.nightCalls) return;
  subProgress = next;
  notify();
}

function parseState(raw: string | null): ViridianQuestState {
  if (!raw) return { stage: 0, leaves: [] };
  try {
    return parseViridianProgress(JSON.parse(raw));
  } catch {
    return { stage: 0, leaves: [] };
  }
}

export function getViridianQuest(): ViridianQuestState {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
    if (raw === cachedRaw) return cachedState;
    cachedRaw = raw;
    cachedState = parseState(raw);
    return cachedState;
  } catch {
    return cachedState;
  }
}

export function getViridianSubProgress(): ViridianSubProgress {
  return subProgress;
}

function writeLocal(next: ViridianQuestState) {
  const raw = JSON.stringify(next);
  cachedRaw = raw;
  cachedState = next;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, raw);
  } catch {}
  notify();
}

/** Logged-in players keep their progress on the account, so a new phone or a cleared browser does not reset the hunt. */
let accountSync = false;
let accountIsAdmin = false;
let seenResetAt: string | null = null;

function applyServerReset(raw: unknown) {
  if (!raw || typeof raw !== 'object') return;
  const resetAt = (raw as { resetAt?: unknown }).resetAt;
  if (typeof resetAt !== 'string' || !resetAt) return;
  let seen = seenResetAt;
  if (!seen) {
    try {
      seen = globalThis.localStorage?.getItem(RESET_SEEN_KEY) ?? null;
    } catch {}
  }
  if (seen === resetAt) return;
  resetViridianLocal();
  lockTeam('caterpie', !accountIsAdmin);
  seenResetAt = resetAt;
  try {
    globalThis.localStorage?.setItem(RESET_SEEN_KEY, resetAt);
  } catch {}
}

function pushToAccount(state: ViridianQuestState) {
  if (!accountSync) return;
  void api<unknown>('/auth/me/quests/viridian', { method: 'PUT', body: state })
    .then((server) => adoptServer(server))
    .catch(() => {});
}

function adoptServer(server: unknown) {
  applyServerReset(server);
  const local = getViridianQuest();
  const merged = mergeViridianProgress(local, parseViridianProgress(server));
  if (!sameViridianProgress(merged, local)) writeLocal(merged);
  return merged;
}

function saveState(next: ViridianQuestState) {
  subProgress = { cryStep: 0, nightCalls: 0 };
  writeLocal(next);
  pushToAccount(next);
}

/** Starts the hunt over on this device (an admin reset the account's achievements). */
export function resetViridianLocal() {
  subProgress = { cryStep: 0, nightCalls: 0 };
  writeLocal({ stage: 0, leaves: [] });
}

/**
 * Turns account sync on (after login) or off (logged out). On login, the account's progress and this device's are
 * merged (the furthest wins) and the account is brought up to date if this device was ahead.
 */
export async function syncViridianWithAccount(loggedIn: boolean, isAdmin = false): Promise<void> {
  accountSync = loggedIn;
  accountIsAdmin = isAdmin;
  if (!loggedIn) return;
  try {
    const raw = await api<unknown>('/auth/me/quests/viridian');
    const server = parseViridianProgress(raw);
    const merged = adoptServer(raw);
    if (!sameViridianProgress(merged, server)) pushToAccount(merged);
  } catch {}
}

export function onViridianQuestChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const SERVER_SNAPSHOT: ViridianQuestState = { stage: 0, leaves: [] };
const SERVER_SUB_SNAPSHOT: ViridianSubProgress = { cryStep: 0, nightCalls: 0 };

export function useViridianQuest(): ViridianQuestState {
  return useSyncExternalStore(onViridianQuestChange, getViridianQuest, () => SERVER_SNAPSHOT);
}

export function useViridianSubProgress(): ViridianSubProgress {
  return useSyncExternalStore(onViridianQuestChange, getViridianSubProgress, () => SERVER_SUB_SNAPSHOT);
}

/** Opens the secret Viridian Forest Fog-of-War maze modal from anywhere in the app. */
export function openViridianMaze() {
  mazeListeners.forEach((l) => l());
}

export function onOpenViridianMaze(l: () => void): () => void {
  mazeListeners.add(l);
  return () => void mazeListeners.delete(l);
}

/** True when the player currently has the Game Boy (1989) theme equipped. */
export function isGameBoyActive(activeTeam: Team = getTeam()): boolean {
  return activeTeam === 'gameboy';
}

const defaultDark = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

/** Stage 0 -> 1 (Page 1): Start the Scout's Notebook quest (requires Game Boy theme). */
export function startViridianQuest(activeTeam: Team = getTeam()): 'started' | 'already' | 'needs_gameboy' {
  const cur = getViridianQuest();
  if (cur.stage >= 1) return 'already';
  if (!isGameBoyActive(activeTeam)) return 'needs_gameboy';
  saveState({ stage: 1, leaves: [] });
  return 'started';
}

export type CryStepResult =
  | { kind: 'none' }
  | { kind: 'cry_progress'; step: number; total: number }
  | { kind: 'cry_reset' }
  | { kind: 'cry_done' }
  | { kind: 'night_needs_dark' }
  | { kind: 'night_progress'; step: number; total: number }
  | { kind: 'night_reset' }
  | { kind: 'night_done' };

/**
 * Tracks cry-based trials in Game Boy theme:
 * - Stage 1 -> 2 (Page 2): strict evolutionary sequence #10 -> #11 -> #12 (wrong cry resets to 0).
 * - Stage 7 -> 8 (Page 8): 3× #10 Caterpie cry in dark mode (unlocks the Fog-of-War maze!).
 */
export function noteViridianCry(
  dex: number,
  activeTeam: Team = getTeam(),
  isDark: boolean = defaultDark(),
): CryStepResult {
  if (!isGameBoyActive(activeTeam)) return { kind: 'none' };
  const cur = getViridianQuest();

  if (cur.stage === 1) {
    const expected = CRY_ORDER[subProgress.cryStep];
    if (dex === expected) {
      const nextStep = subProgress.cryStep + 1;
      if (nextStep >= CRY_ORDER.length) {
        saveState({ stage: 2, leaves: [] });
        return { kind: 'cry_done' };
      }
      setSubProgress({ ...subProgress, cryStep: nextStep });
      return { kind: 'cry_progress', step: nextStep, total: CRY_ORDER.length };
    }
    if (dex === CRY_ORDER[0]) {
      setSubProgress({ ...subProgress, cryStep: 1 });
      return { kind: 'cry_progress', step: 1, total: CRY_ORDER.length };
    }
    if (subProgress.cryStep > 0) {
      setSubProgress({ ...subProgress, cryStep: 0 });
      return { kind: 'cry_reset' };
    }
    return { kind: 'none' };
  }

  if (cur.stage === 7) {
    if (dex === 10 && !isDark) {
      if (subProgress.nightCalls > 0) setSubProgress({ ...subProgress, nightCalls: 0 });
      return { kind: 'night_needs_dark' };
    }
    if (dex === 10 && isDark) {
      const nextCalls = subProgress.nightCalls + 1;
      if (nextCalls >= NIGHT_CALL_TARGET) {
        saveState({ stage: VIRIDIAN_MAZE_STAGE, leaves: [...LEAF_SPOTS] });
        return { kind: 'night_done' };
      }
      setSubProgress({ ...subProgress, nightCalls: nextCalls });
      return { kind: 'night_progress', step: nextCalls, total: NIGHT_CALL_TARGET };
    }
    if (subProgress.nightCalls > 0) {
      setSubProgress({ ...subProgress, nightCalls: 0 });
      return { kind: 'night_reset' };
    }
    return { kind: 'none' };
  }

  return { kind: 'none' };
}

/** Stage 2 -> 3 (Page 3): #010 Caterpie inspected at exact 10/10/10 IVs in PvP (requires Game Boy theme). */
export function noteCaterpiePvp101010(
  dex: number,
  iv: { atk: number; def: number; sta: number },
  hasIvParams: boolean,
  activeTeam: Team = getTeam(),
): boolean {
  if (dex !== 10 || !hasIvParams) return false;
  if (iv.atk !== 10 || iv.def !== 10 || iv.sta !== 10) return false;
  if (!isGameBoyActive(activeTeam)) return false;
  const cur = getViridianQuest();
  if (cur.stage !== 2) return false;
  saveState({ stage: 3, leaves: [] });
  return true;
}

/** Stage 3 -> 4 (Page 4): 1v1 PvP battle between #010 Caterpie & #013 Weedle with 0 shields on both sides. */
export function noteViridianRivalBattle(
  dexA: number | undefined,
  dexB: number | undefined,
  shieldsA: number,
  shieldsB: number,
  activeTeam: Team = getTeam(),
): boolean {
  if (!isGameBoyActive(activeTeam)) return false;
  if (shieldsA !== 0 || shieldsB !== 0) return false;
  const pair = (dexA === 10 && dexB === 13) || (dexA === 13 && dexB === 10);
  if (!pair) return false;
  const cur = getViridianQuest();
  if (cur.stage !== 3) return false;
  saveState({ stage: 4, leaves: [] });
  return true;
}

/**
 * Pure predicate for Page 5: true when the collection contains Caterpie (#10), Metapod (#11),
 * and Butterfree (#12) — any forms/shinies/name — NO other species at all, and EVERY entry is marked caught (`done`).
 */
export function isPureCaterpieLineCollection(entries: readonly { variantKey: string; done: boolean }[]): boolean {
  if (entries.length < 3) return false;
  const seen = new Set<number>();
  for (const entry of entries) {
    if (!entry.done) return false;
    const dex = Number(entry.variantKey.split('.')[0]);
    if (!CATERPIE_LINE.has(dex)) return false;
    seen.add(dex);
  }
  return seen.size === 3;
}

/** Stage 4 -> 5 (Page 5): Pure & fully caught Caterpie evolutionary line collection validated (requires Game Boy theme). */
export function checkCaterpieLineCollection(
  entries: readonly { variantKey: string; done: boolean }[],
  activeTeam: Team = getTeam(),
): boolean {
  if (!isGameBoyActive(activeTeam)) return false;
  const cur = getViridianQuest();
  if (cur.stage !== 4) return false;
  if (!isPureCaterpieLineCollection(entries)) return false;
  saveState({ stage: 5, leaves: [] });
  return true;
}

/** Stage 5 -> 6 (Page 6): 3-slot PvP team holding #010 Caterpie, #013 Weedle, and #025 Pikachu (any order/league). */
export function noteViridianPatrolTeam(memberDexes: readonly number[], activeTeam: Team = getTeam()): boolean {
  if (!isGameBoyActive(activeTeam)) return false;
  if (memberDexes.length !== 3) return false;
  const seen = new Set(memberDexes);
  if (seen.size !== 3) return false;
  for (const d of seen) if (!PATROL_TRIO.has(d)) return false;
  const cur = getViridianQuest();
  if (cur.stage !== 5) return false;
  saveState({ stage: VIRIDIAN_LEAF_STAGE, leaves: [] });
  return true;
}

/** True when a specific hidden leaf should be rendered on screen right now. */
export function isLeafVisible(
  spot: LeafSpot,
  state: ViridianQuestState = getViridianQuest(),
  activeTeam: Team = getTeam(),
): boolean {
  return state.stage === VIRIDIAN_LEAF_STAGE && isGameBoyActive(activeTeam) && !state.leaves.includes(spot);
}

/** Stage 6 -> 7 (Page 7): Collect one of the 5 hidden Viridian leaves (requires Game Boy theme). */
export function collectViridianLeaf(
  spot: LeafSpot,
  activeTeam: Team = getTeam(),
): { collected: boolean; count: number; total: number; allCollected: boolean } {
  const cur = getViridianQuest();
  if (cur.stage !== VIRIDIAN_LEAF_STAGE || !isGameBoyActive(activeTeam) || cur.leaves.includes(spot)) {
    return { collected: false, count: cur.leaves.length, total: LEAF_SPOTS.length, allCollected: false };
  }
  const leaves = LEAF_SPOTS.filter((s) => s === spot || cur.leaves.includes(s));
  const allCollected = leaves.length >= LEAF_SPOTS.length;
  saveState({ stage: allCollected ? ((VIRIDIAN_LEAF_STAGE + 1) as QuestStage) : VIRIDIAN_LEAF_STAGE, leaves });
  return { collected: true, count: leaves.length, total: LEAF_SPOTS.length, allCollected };
}

/** True when the player can enter the Viridian Forest Fog-of-War maze. */
export function canEnterViridianMaze(
  state: ViridianQuestState = getViridianQuest(),
  activeTeam: Team = getTeam(),
): boolean {
  if (state.stage >= VIRIDIAN_DONE_STAGE) return true; // Replayable anytime once completed!
  return state.stage === VIRIDIAN_MAZE_STAGE && isGameBoyActive(activeTeam);
}

/** Stage 8 -> 9 (Page 9): Maze cleared! Marks the quest completed. */
export function completeViridianQuest(): boolean {
  const cur = getViridianQuest();
  const firstTime = cur.stage < VIRIDIAN_DONE_STAGE;
  saveState({ stage: VIRIDIAN_DONE_STAGE, leaves: [...LEAF_SPOTS] });
  return firstTime;
}

/** Syncs completion across devices when the account already owns the `caterpie` secret medal. */
export function syncViridianFromMedal() {
  const cur = getViridianQuest();
  if (cur.stage >= VIRIDIAN_DONE_STAGE) return;
  saveState({ stage: VIRIDIAN_DONE_STAGE, leaves: [...LEAF_SPOTS] });
}

/** Test-only reset for local cache & live sub-progress. */
export function _resetViridianQuestForTests() {
  accountSync = false;
  accountIsAdmin = false;
  seenResetAt = null;
  cachedRaw = undefined;
  cachedState = { stage: 0, leaves: [] };
  subProgress = { cryStep: 0, nightCalls: 0 };
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
    globalThis.localStorage?.removeItem(RESET_SEEN_KEY);
  } catch {}
}
