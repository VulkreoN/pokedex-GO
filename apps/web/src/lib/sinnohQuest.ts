/**
 * "Les Chroniques de Sinnoh" — 100% Lore-Accurate Pokémon Platinum Quest unlocking the secret Sinnoh (`sinnoh`) DPPt + Pokétch theme!
 *
 * Progression (monotonic, synced with `/auth/me/quests/sinnoh` when signed in):
 *   Stage 0 -> 1 (Spark)    : Discover the dusty Explorer Kit (Gen 4 Pokédex banner, ANY iconic Gen 4 Pokémon page, or secret search word).
 *   Stage 1 -> 2 (Act I)    : Grand Underground — excavate 1 rock wall to unearth authentic Sinnoh relics
 *                             (Odd Keystone, Skull Fossil, Armor Fossil & the Ancient Draco Plate revealing the 3 Lakes & Red Chain).
 *   Stage 2 -> 3 (Act II)   : The 3 Lakes & Red Chain — awaken the 3 Lake Guardians in any order:
 *                               - `uxie`    : #480 Créhelf (Lac Savoir — Knowledge)
 *                               - `mesprit` : #481 Créfollet (Lac Vérité — Emotion)
 *                               - `azelf`   : #482 Créfadet (Lac Courage — Willpower)
 *                             Assembling their gems forges the Red Chain!
 *   Stage 3 -> 4 (Act III)  : Spear Pillar Rift & Distortion World — on #483 Dialga, #484 Palkia, or #487 Giratina,
 *                             the Red Chain resonates between Time & Space, tearing open the Distortion World!
 *                             Navigate the brainfuck Escher gravity-walk labyrinth (walls 90°, inverted ceiling 180°, 270°,
 *                             appearing steps & spatial rifts) up to the Platinum Giratina Origin Forme jumpscare!
 *   Stage 4 -> 5 (Act IV)   : Sinnoh Pokémon League — Champion Cynthia (#445 Carchacrok) authentic 6v6 Platinum battle!
 *                             Upon victory, Cynthia entrusts you with the Azure Flute!
 *   Stage 5 -> 6 (Epilogue) : Spear Pillar & Hall of Origin (#493 Arceus) — play the Azure Flute atop Mt. Coronet,
 *                             watch the crystalline Stairway of Light rise into the heavens, and meet Arceus!
 */
import { useSyncExternalStore } from 'react';
import {
  EMPTY_SINNOH,
  SINNOH_CYNTHIA_STAGE,
  SINNOH_DIG_STAGE,
  SINNOH_DISTORTION_STAGE,
  SINNOH_DONE_STAGE,
  SINNOH_EPILOGUE_STAGE,
  SINNOH_LAKES_STAGE,
  SINNOH_MYSTERIES,
  SINNOH_MYSTERIES_STAGE,
  mergeSinnohProgress,
  parseSinnohProgress,
  sameSinnohProgress,
  type SinnohMystery,
  type SinnohProgress,
} from '@mydexpogo/shared';
import { api } from './api.js';
import { playSinnohTrack, startCynthiaEncounterMusic } from './cynthiaAudio.js';
import { isReleasedTeam, lockTeam } from './team.js';

export {
  SINNOH_CYNTHIA_STAGE,
  SINNOH_DIG_STAGE,
  SINNOH_DISTORTION_STAGE,
  SINNOH_DONE_STAGE,
  SINNOH_EPILOGUE_STAGE,
  SINNOH_LAKES_STAGE,
  SINNOH_MYSTERIES,
  SINNOH_MYSTERIES_STAGE,
};
export type { SinnohMystery, SinnohProgress };

export type SinnohDigMode = 'quest' | 'free';
export type SinnohCynthiaMode = 'quest' | 'rematch';
export type SinnohDistortionMode = 'quest' | 'replay';
export type SinnohEpilogueMode = 'quest' | 'replay';

/** Official Gen 4 Pokémon Platinum sprites & in-game item sprites (PokeAPI GitHub archive, SW-cached). */
export const DPPT_SPRITE = (dex: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iv/platinum/${dex}.png`;
export const DPPT_BACK_SPRITE = (dex: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iv/platinum/back/${dex}.png`;
export const ITEM_SPRITE = (slug: string) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${slug}.png`;

/** Iconic Gen 4 flagship Pokémon pages where players naturally spot the dusty Explorer Kit spark (Stage 0 -> 1). */
export const SINNOH_ENTRY_DEX = new Set([387, 390, 393, 442, 445, 448, 480, 481, 482, 483, 484, 487, 493]);

/** Specific Gen 4 lore search words (never 'sinnoh' or 'hisui', which players type routinely to filter the Pokédex). */
export const SINNOH_SPARK_WORDS = new Set([
  'souterrain',
  'souterrains',
  'grandsouterrain',
  'underground',
  'grandunderground',
  'explorakit',
  'explorerkit',
  'chainerouge',
  'redchain',
  'montcouronne',
  'mtcoronet',
  'mountcoronet',
  'colonneslances',
  'spearpillar',
  'fluteazur',
  'azureflute',
  'mondedistorsion',
  'distortionworld',
  'cynthia',
  'pokemontre',
  'poketch',
]);

const STORAGE_KEY = 'sinnoh-quest-v4';
const RESET_SEEN_KEY = 'mydexpogo:sinnoh-reset-seen';

const listeners = new Set<() => void>();
const digListeners = new Set<(mode: SinnohDigMode) => void>();
const cynthiaListeners = new Set<(mode: SinnohCynthiaMode) => void>();
const distortionListeners = new Set<(mode: SinnohDistortionMode) => void>();
const spearPillarListeners = new Set<(mode: SinnohEpilogueMode) => void>();

let cachedRaw: string | null | undefined = undefined;
let cachedState: SinnohProgress = { ...EMPTY_SINNOH, mysteries: [] };
let accountSync = false;
let accountIsAdmin = false;
let seenResetAt: string | null = null;

function notify() {
  listeners.forEach((l) => l());
}

export function isSinnohQuestAvailable(isAdmin = false): boolean {
  return isAdmin || isReleasedTeam('sinnoh');
}

export function getSinnohQuest(): SinnohProgress {
  try {
    const ls = globalThis.localStorage;
    if (!ls || typeof ls.getItem !== 'function') return cachedState;
    const raw = ls.getItem(STORAGE_KEY);
    if (raw === null && cachedRaw !== undefined && cachedRaw !== null) return cachedState;
    if (raw === cachedRaw) return cachedState;
    cachedRaw = raw;
    cachedState = raw ? parseSinnohProgress(JSON.parse(raw)) : { ...EMPTY_SINNOH, mysteries: [] };
    return cachedState;
  } catch {
    return cachedState;
  }
}

function writeLocal(next: SinnohProgress) {
  const norm = parseSinnohProgress(next);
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
  resetSinnohLocal();
  lockTeam('sinnoh', !accountIsAdmin);
  seenResetAt = resetAt;
  try {
    globalThis.localStorage?.setItem(RESET_SEEN_KEY, resetAt);
  } catch {}
}

function pushToAccount(state: SinnohProgress) {
  if (!accountSync) return;
  void api<unknown>('/auth/me/quests/sinnoh', { method: 'PUT', body: state })
    .then((server) => adoptServer(server))
    .catch(() => {});
}

export function adoptSinnohServerForTests(server: unknown) {
  return adoptServer(server);
}

function adoptServer(server: unknown) {
  applyServerReset(server);
  const local = getSinnohQuest();
  const merged = mergeSinnohProgress(local, parseSinnohProgress(server));
  if (!sameSinnohProgress(merged, local)) writeLocal(merged);
  return merged;
}

function saveState(next: SinnohProgress) {
  writeLocal(next);
  pushToAccount(getSinnohQuest());
}

export function resetSinnohLocal() {
  writeLocal({ ...EMPTY_SINNOH, mysteries: [] });
}

export async function syncSinnohWithAccount(loggedIn: boolean, isAdmin = false): Promise<void> {
  accountSync = loggedIn;
  accountIsAdmin = isAdmin;
  if (!loggedIn) return;
  try {
    const raw = await api<unknown>('/auth/me/quests/sinnoh');
    const server = parseSinnohProgress(raw);
    const merged = adoptServer(raw);
    if (!sameSinnohProgress(merged, server)) pushToAccount(merged);
  } catch {}
}

export function syncSinnohFromMedal() {
  const cur = getSinnohQuest();
  if (cur.stage >= SINNOH_DONE_STAGE) return;
  saveState({ stage: SINNOH_DONE_STAGE, mysteries: [...SINNOH_MYSTERIES] });
}

export function onSinnohQuestChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const SERVER_SNAPSHOT: SinnohProgress = { ...EMPTY_SINNOH, mysteries: [] };

export function useSinnohQuest(): SinnohProgress {
  return useSyncExternalStore(onSinnohQuestChange, getSinnohQuest, () => SERVER_SNAPSHOT);
}

/* ── Mini-game & cinematic launchers ── */

export function openSinnohUnderground(mode?: SinnohDigMode) {
  if (digListeners.size > 0) playSinnohTrack('underground', { keepIfSame: true });
  const resolved: SinnohDigMode = mode ?? (getSinnohQuest().stage >= SINNOH_LAKES_STAGE ? 'free' : 'quest');
  digListeners.forEach((l) => l(resolved));
}

export function onOpenSinnohUnderground(l: (mode: SinnohDigMode) => void): () => void {
  digListeners.add(l);
  return () => void digListeners.delete(l);
}

export function openSinnohDistortion(mode?: SinnohDistortionMode) {
  if (distortionListeners.size > 0) playSinnohTrack('distortion', { keepIfSame: true });
  const resolved: SinnohDistortionMode = mode ?? (getSinnohQuest().stage >= SINNOH_CYNTHIA_STAGE ? 'replay' : 'quest');
  distortionListeners.forEach((l) => l(resolved));
}

export function onOpenSinnohDistortion(l: (mode: SinnohDistortionMode) => void): () => void {
  distortionListeners.add(l);
  return () => void distortionListeners.delete(l);
}

export function openCynthiaBattle(mode?: SinnohCynthiaMode) {
  if (cynthiaListeners.size > 0) startCynthiaEncounterMusic();
  const resolved: SinnohCynthiaMode = mode ?? (getSinnohQuest().stage >= SINNOH_EPILOGUE_STAGE ? 'rematch' : 'quest');
  cynthiaListeners.forEach((l) => l(resolved));
}

export function onOpenCynthiaBattle(l: (mode: SinnohCynthiaMode) => void): () => void {
  cynthiaListeners.add(l);
  return () => void cynthiaListeners.delete(l);
}

export function openSinnohSpearPillar(mode?: SinnohEpilogueMode) {
  if (spearPillarListeners.size > 0) playSinnohTrack('spear-pillar', { keepIfSame: true });
  const resolved: SinnohEpilogueMode = mode ?? (getSinnohQuest().stage >= SINNOH_DONE_STAGE ? 'replay' : 'quest');
  spearPillarListeners.forEach((l) => l(resolved));
}

export function onOpenSinnohSpearPillar(l: (mode: SinnohEpilogueMode) => void): () => void {
  spearPillarListeners.add(l);
  return () => void spearPillarListeners.delete(l);
}

/* ── Progression mutators ── */

/** Stage 0 -> 1: Discover the Explorer Kit. */
export function startSinnohQuest(isAdmin = false): 'started' | 'already' | 'locked' {
  if (!isSinnohQuestAvailable(isAdmin)) return 'locked';
  const cur = getSinnohQuest();
  if (cur.stage >= SINNOH_DIG_STAGE) return 'already';
  saveState({ stage: SINNOH_DIG_STAGE, mysteries: [] });
  return 'started';
}

/** Act I complete (Stage 1 -> 2): Unearthed the ancient Sinnoh relics in the Grand Underground. */
export function completeSinnohDig(): 'advanced' | 'already' | 'none' {
  const cur = getSinnohQuest();
  if (cur.stage === 0) return 'none';
  if (cur.stage >= SINNOH_LAKES_STAGE) return 'already';
  saveState({ stage: SINNOH_LAKES_STAGE, mysteries: [] });
  return 'advanced';
}

/** Act II (Stage 2 -> 3): Awaken one of the 3 Lake Guardians (`uxie`, `mesprit`, `azelf`) to forge the Red Chain. */
export function solveSinnohMystery(guardian: SinnohMystery): 'solved' | 'act_complete' | 'already' | 'none' {
  const cur = getSinnohQuest();
  if (cur.stage < SINNOH_LAKES_STAGE) return 'none';
  if (cur.stage >= SINNOH_DISTORTION_STAGE || cur.mysteries.includes(guardian)) return 'already';
  const mysteries = SINNOH_MYSTERIES.filter((m) => m === guardian || cur.mysteries.includes(m));
  const allDone = mysteries.length >= SINNOH_MYSTERIES.length;
  saveState({ stage: allDone ? SINNOH_DISTORTION_STAGE : SINNOH_LAKES_STAGE, mysteries });
  return allDone ? 'act_complete' : 'solved';
}

/** Act III complete (Stage 3 -> 4): Crossed the Distortion World & calmed Giratina (Origin Forme). */
export function completeDistortionWorld(): 'advanced' | 'already' | 'none' {
  const cur = getSinnohQuest();
  if (cur.stage < SINNOH_DISTORTION_STAGE) return 'none';
  if (cur.stage >= SINNOH_CYNTHIA_STAGE) return 'already';
  saveState({ stage: SINNOH_CYNTHIA_STAGE, mysteries: [...SINNOH_MYSTERIES] });
  return 'advanced';
}

/** Act IV complete (Stage 4 -> 5): Defeated Champion Cynthia in the 6v6 Platinum League battle -> received Azure Flute! */
export function completeCynthiaBattle(): 'advanced' | 'already' | 'none' {
  const cur = getSinnohQuest();
  if (cur.stage < SINNOH_CYNTHIA_STAGE) return 'none';
  if (cur.stage >= SINNOH_EPILOGUE_STAGE) return 'already';
  saveState({ stage: SINNOH_EPILOGUE_STAGE, mysteries: [...SINNOH_MYSTERIES] });
  return 'advanced';
}

/** Epilogue complete (Stage 5 -> 6): Played the Azure Flute at Spear Pillar & ascended to the Hall of Origin before Arceus! */
export function completeSinnohEpilogue(): 'completed' | 'already' | 'none' {
  const cur = getSinnohQuest();
  if (cur.stage < SINNOH_EPILOGUE_STAGE) return 'none';
  if (cur.stage >= SINNOH_DONE_STAGE) return 'already';
  saveState({ stage: SINNOH_DONE_STAGE, mysteries: [...SINNOH_MYSTERIES] });
  return 'completed';
}

/** Test-only reset for local cache. */
export function _resetSinnohQuestForTests() {
  accountSync = false;
  accountIsAdmin = false;
  seenResetAt = null;
  cachedRaw = undefined;
  cachedState = { ...EMPTY_SINNOH, mysteries: [] };
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
    globalThis.localStorage?.removeItem(RESET_SEEN_KEY);
  } catch {}
}
