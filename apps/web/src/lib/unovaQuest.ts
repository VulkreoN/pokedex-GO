/**
 * "Vérité ou Idéal" — 100% Lore-Accurate Gen 5 (Pokémon Black & White / B2W2) Secret Quest
 * unlocking the secret Unova (`unova`) 5-Pole B&W + C-Gear + Seasons theme!
 *
 * Progression (monotonic, synced with `/auth/me/quests/unova` when signed in):
 *   Stage 0 -> 1 (Spark)    : Discover N's pulsing translucent Cube on #643 Reshiram, #644 Zekrom,
 *                             #646 Kyurem, #571 Zoroark, Gen 5 Pokédex banner, or secret search word.
 *   Stage 1 -> 2 (Act I)    : La Grande Roue de Méanville (Nimbasa Ferris Wheel) — philosophical dialogue
 *                             with N revealing his crown & awakening your Stone (`truth` = Reshiram / `ideal` = Zekrom).
 *   Stage 2 -> 3 (Act II)   : La Chambre de N & Code Frégate Plasma — examine 4 memories inside N's Room
 *                             (`train`, `basket`, `toys`, `journal`) and crack the Plasma Frigate Password to claim the DNA Splicers!
 *   Stage 3 -> 4 (Act III)  : L'Éruption du Palais & Combat Rotatif 3v3 DS Noir & Blanc —
 *                             Gen 5's signature 3v3 Rotation Battle against King N then Ghetsis + Kyurem!
 *   Stage 4 -> 5 (Epilogue) : "Les Adieux de N" — atop the shattered Castle breach, N bids farewell
 *                             and the Original Dragon ascends into the Unova dawn, unlocking the `unova` theme & C-Gear!
 */
import { useSyncExternalStore } from 'react';
import {
  EMPTY_UNOVA,
  UNOVA_BATTLE_STAGE,
  UNOVA_CLUES,
  UNOVA_DONE_STAGE,
  UNOVA_FAREWELL_STAGE,
  UNOVA_FERRIS_STAGE,
  UNOVA_ROOM_STAGE,
  mergeUnovaProgress,
  parseUnovaProgress,
  sameUnovaProgress,
  type UnovaClue,
  type UnovaPath,
  type UnovaProgress,
} from '@mydexpogo/shared';
import { api } from './api.js';
import { isReleasedTeam, lockTeam } from './team.js';
import { playUnovaTrack } from './unovaAudio.js';

export {
  UNOVA_BATTLE_STAGE,
  UNOVA_CLUES,
  UNOVA_DONE_STAGE,
  UNOVA_FAREWELL_STAGE,
  UNOVA_FERRIS_STAGE,
  UNOVA_ROOM_STAGE,
};
export type { UnovaClue, UnovaPath, UnovaProgress };

export type UnovaActMode = 'quest' | 'replay';

/** Official Gen 5 Pokémon Black & White animated & static DS sprites (PokeAPI archive, SW-cached). */
export const BW_ANIM_SPRITE = (dex: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/${dex}.gif`;
export const BW_ANIM_BACK = (dex: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/back/${dex}.gif`;
export const BW_SPRITE = (dex: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/${dex}.png`;
export const BW_OFFICIAL_ART = (id: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
export const UNOVA_ITEM_SPRITE = (slug: string) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${slug}.png`;

/** Iconic Gen 5 species pages where N's translucent Cube naturally pulses (Stage 0 -> 1). */
export const UNOVA_ENTRY_DEX = new Set([643, 644, 646, 571]);

/** Gen 5 lore search keywords (never generic 'unys'/'unova' or single letter 'n' used in routine searches). */
export const UNOVA_SPARK_WORDS = new Set([
  'verite',
  'truth',
  'ideal',
  'ideaux',
  'ideals',
  'plasma',
  'teamplasma',
  'neoplasma',
  'galetblanc',
  'galetnoir',
  'lightstone',
  'darkstone',
  'dragospire',
  'dragonspiral',
  'pointeau',
  'pointeauadn',
  'dnasplicers',
  'cgear',
  'fregate',
  'fregateplasma',
  'plasmafrigate',
  'palaisden',
  'nscastle',
  'granderoue',
  'ferriswheel',
  'ghetis',
  'ghetsis',
]);

const STORAGE_KEY = 'unova-quest-v1';
const RESET_SEEN_KEY = 'mydexpogo:unova-reset-seen';

const listeners = new Set<() => void>();
const ferrisListeners = new Set<(mode: UnovaActMode) => void>();
const roomListeners = new Set<(mode: UnovaActMode) => void>();
const battleListeners = new Set<(mode: UnovaActMode) => void>();
const farewellListeners = new Set<(mode: UnovaActMode) => void>();

let cachedRaw: string | null | undefined = undefined;
let cachedState: UnovaProgress = { ...EMPTY_UNOVA, clues: [] };
let accountSync = false;
let accountIsAdmin = false;
let seenResetAt: string | null = null;

function notify() {
  listeners.forEach((l) => l());
}

export function isUnovaQuestAvailable(isAdmin = false): boolean {
  return isAdmin || isReleasedTeam('unova');
}

export function getUnovaQuest(): UnovaProgress {
  try {
    const ls = globalThis.localStorage;
    if (!ls || typeof ls.getItem !== 'function') return cachedState;
    const raw = ls.getItem(STORAGE_KEY);
    if (raw === null && cachedRaw !== undefined && cachedRaw !== null) return cachedState;
    if (raw === cachedRaw) return cachedState;
    cachedRaw = raw;
    cachedState = raw ? parseUnovaProgress(JSON.parse(raw)) : { ...EMPTY_UNOVA, clues: [] };
    return cachedState;
  } catch {
    return cachedState;
  }
}

function writeLocal(next: UnovaProgress) {
  const norm = parseUnovaProgress(next);
  const raw = JSON.stringify(norm);
  cachedRaw = raw;
  cachedState = norm;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, raw);
  } catch {}
  notify();
}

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
  resetUnovaLocal();
  lockTeam('unova', !accountIsAdmin);
  seenResetAt = resetAt;
  try {
    globalThis.localStorage?.setItem(RESET_SEEN_KEY, resetAt);
  } catch {}
}

function pushToAccount(state: UnovaProgress) {
  if (!accountSync) return;
  void api<unknown>('/auth/me/quests/unova', { method: 'PUT', body: state })
    .then((server) => adoptServer(server))
    .catch(() => {});
}

export function adoptUnovaServerForTests(server: unknown) {
  return adoptServer(server);
}

function adoptServer(server: unknown) {
  applyServerReset(server);
  const local = getUnovaQuest();
  const merged = mergeUnovaProgress(local, parseUnovaProgress(server));
  if (!sameUnovaProgress(merged, local)) writeLocal(merged);
  return merged;
}

function saveState(next: UnovaProgress) {
  writeLocal(next);
  pushToAccount(getUnovaQuest());
}

export function resetUnovaLocal() {
  writeLocal({ ...EMPTY_UNOVA, clues: [] });
}

export async function syncUnovaWithAccount(loggedIn: boolean, isAdmin = false): Promise<void> {
  accountSync = loggedIn;
  accountIsAdmin = isAdmin;
  if (!loggedIn) return;
  try {
    const raw = await api<unknown>('/auth/me/quests/unova');
    const server = parseUnovaProgress(raw);
    const merged = adoptServer(raw);
    if (!sameUnovaProgress(merged, server)) pushToAccount(merged);
  } catch {}
}

export function syncUnovaFromMedal() {
  const cur = getUnovaQuest();
  if (cur.stage >= UNOVA_DONE_STAGE) return;
  saveState({ stage: UNOVA_DONE_STAGE, path: cur.path ?? 'truth', clues: [...UNOVA_CLUES] });
}

export function onUnovaQuestChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const SERVER_SNAPSHOT: UnovaProgress = { ...EMPTY_UNOVA, clues: [] };

export function useUnovaQuest(): UnovaProgress {
  return useSyncExternalStore(onUnovaQuestChange, getUnovaQuest, () => SERVER_SNAPSHOT);
}

/* ── Mini-game & cinematic launchers ── */

export function openUnovaFerrisWheel(mode?: UnovaActMode) {
  if (ferrisListeners.size > 0) playUnovaTrack('ferris-wheel', { keepIfSame: true });
  const resolved: UnovaActMode = mode ?? (getUnovaQuest().stage >= UNOVA_ROOM_STAGE ? 'replay' : 'quest');
  ferrisListeners.forEach((l) => l(resolved));
}

export function onOpenUnovaFerrisWheel(l: (mode: UnovaActMode) => void): () => void {
  ferrisListeners.add(l);
  return () => void ferrisListeners.delete(l);
}

export function openUnovaNsRoom(mode?: UnovaActMode) {
  if (roomListeners.size > 0) playUnovaTrack('plasma-frigate', { keepIfSame: true });
  const resolved: UnovaActMode = mode ?? (getUnovaQuest().stage >= UNOVA_BATTLE_STAGE ? 'replay' : 'quest');
  roomListeners.forEach((l) => l(resolved));
}

export function onOpenUnovaNsRoom(l: (mode: UnovaActMode) => void): () => void {
  roomListeners.add(l);
  return () => void roomListeners.delete(l);
}

export function openUnovaBattle(mode?: UnovaActMode) {
  if (battleListeners.size > 0) playUnovaTrack('league-besieged', { keepIfSame: true });
  const resolved: UnovaActMode = mode ?? (getUnovaQuest().stage >= UNOVA_FAREWELL_STAGE ? 'replay' : 'quest');
  battleListeners.forEach((l) => l(resolved));
}

export function onOpenUnovaBattle(l: (mode: UnovaActMode) => void): () => void {
  battleListeners.add(l);
  return () => void battleListeners.delete(l);
}

export function openUnovaFarewell(mode?: UnovaActMode) {
  if (farewellListeners.size > 0) playUnovaTrack('farewell', { keepIfSame: true });
  const resolved: UnovaActMode = mode ?? (getUnovaQuest().stage >= UNOVA_DONE_STAGE ? 'replay' : 'quest');
  farewellListeners.forEach((l) => l(resolved));
}

export function onOpenUnovaFarewell(l: (mode: UnovaActMode) => void): () => void {
  farewellListeners.add(l);
  return () => void farewellListeners.delete(l);
}

/* ── Monotonic progression mutations ── */

/** Stage 0 -> 1: Spotting N's Cube opens Act I (Nimbasa Ferris Wheel). */
export function startUnovaQuest(isAdmin = false): 'started' | 'already' | 'locked' {
  if (!isUnovaQuestAvailable(isAdmin)) return 'locked';
  const cur = getUnovaQuest();
  if (cur.stage >= UNOVA_FERRIS_STAGE) return 'already';
  saveState({ stage: UNOVA_FERRIS_STAGE, path: null, clues: [] });
  return 'started';
}

/** Stage 1 -> 2: Completing N's Ferris Wheel dialogue awakens the Light Stone (Truth) or Dark Stone (Ideal). */
export function completeUnovaFerris(path: UnovaPath): 'advanced' | 'updated' {
  const cur = getUnovaQuest();
  if (cur.stage >= UNOVA_ROOM_STAGE) {
    // Allow replaying the Ferris Wheel to switch displayed dragon preference without losing progress
    if (cur.path !== path) saveState({ ...cur, path });
    return 'updated';
  }
  saveState({ stage: UNOVA_ROOM_STAGE, path, clues: [] });
  return 'advanced';
}

/** Records a memory clue examined inside N's Room during Act II. */
export function recordUnovaClue(clue: UnovaClue): 'added' | 'already' {
  const cur = getUnovaQuest();
  if (cur.stage !== UNOVA_ROOM_STAGE) return 'already';
  if (cur.clues.includes(clue)) return 'already';
  saveState({ ...cur, clues: [...cur.clues, clue] });
  return 'added';
}

/** Stage 2 -> 3: Cracking the Plasma Frigate Cipher inside N's Room unlocks the DNA Splicers & N's Castle battle. */
export function completeUnovaRoom(): 'advanced' | 'already' {
  const cur = getUnovaQuest();
  if (cur.stage >= UNOVA_BATTLE_STAGE) return 'already';
  saveState({ stage: UNOVA_BATTLE_STAGE, path: cur.path ?? 'truth', clues: [...UNOVA_CLUES] });
  return 'advanced';
}

/** Stage 3 -> 4: Defeating N and Ghetsis in the 3v3 B&W Rotation Battle opens the Farewell Epilogue. */
export function completeUnovaBattle(): 'advanced' | 'already' {
  const cur = getUnovaQuest();
  if (cur.stage >= UNOVA_FAREWELL_STAGE) return 'already';
  saveState({ stage: UNOVA_FAREWELL_STAGE, path: cur.path ?? 'truth', clues: [...UNOVA_CLUES] });
  return 'advanced';
}

/** Stage 4 -> 5: Witnessing N's Farewell atop the Castle breach finishes the quest and unlocks the Unova Legends theme! */
export function completeUnovaQuest(): 'completed' | 'already' {
  const cur = getUnovaQuest();
  if (cur.stage >= UNOVA_DONE_STAGE) return 'already';
  saveState({ stage: UNOVA_DONE_STAGE, path: cur.path ?? 'truth', clues: [...UNOVA_CLUES] });
  return 'completed';
}
