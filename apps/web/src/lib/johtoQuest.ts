/**
 * Multi-step "Chroniques de la Tour de Cuivre" (5-Act Edo quest) for the secret Johto Legends (`hooh`) theme.
 *
 * Progression (monotonic, synced with `/auth/me/quests/johto` when signed in):
 *   Stage 0 -> 1 (Spark)   : Tap the cracked Unown seal on #201 Unown OR search a secret Ecruteak keyword in Dex.
 *   Stage 1 -> 2 (Act I)   : Solve the 3×3 Ruins of Alph rotating stone tablet (#201).
 *   Stage 2 -> 3 (Act II)  : Awaken the 3 Burned Tower echoes in strict lore order:
 *                              0: Play #135 Jolteon's cry -> awaken Thunder seal `雷` on #243 Raikou.
 *                              1: Play #136 Flareon's cry -> quell 3 drifting embers `炎` on #244 Entei.
 *                              2: Play #134 Vaporeon's cry -> awaken Rain seal `水` on #245 Suicune.
 *   Stage 3 -> 4 (Act III) : Ring both Twin Tower bells using the real Light / Dark mode toggle (any order):
 *                              - Gold Bell (`陽`): visit #196 Espeon in Light mode -> ring #250 Ho-Oh in Light mode.
 *                              - Silver Bell (`陰`): visit #197 Umbreon in Dark mode -> ring #249 Lugia in Dark mode.
 *   Stage 4 -> 5 (Act IV)  : Pick up the forgotten GS Ball at the bottom of the Atlas changelog (`/about`),
 *                            then offer it at #251 Celebi's shrine (`時`).
 *   Stage 5 -> 6 (Act V)   : Complete the 3-phrase Kimono Girls 5-bell pentatonic trial -> unlocks `hooh` theme + `johto` medal!
 */
import { useSyncExternalStore } from 'react';
import {
  EMPTY_JOHTO,
  JOHTO_BEASTS_STAGE,
  JOHTO_BELLS,
  JOHTO_BELLS_STAGE,
  JOHTO_CHIME_STAGE,
  JOHTO_DONE_STAGE,
  JOHTO_GSBALL_STAGE,
  JOHTO_TABLET_STAGE,
  mergeJohtoProgress,
  parseJohtoProgress,
  sameJohtoProgress,
  type JohtoBeastStep,
  type JohtoBell,
  type JohtoProgress,
} from '@mydexpogo/shared';
import { api } from './api.js';
import { isReleasedTeam, lockTeam } from './team.js';

export {
  JOHTO_BEASTS_STAGE,
  JOHTO_BELLS_STAGE,
  JOHTO_CHIME_STAGE,
  JOHTO_DONE_STAGE,
  JOHTO_GSBALL_STAGE,
  JOHTO_TABLET_STAGE,
};
export type { JohtoBell, JohtoProgress };

export type JohtoTrialMode = 'tablet' | 'bells';

/** Ephemeral within-session flags (which Eeveelution cry / Kimono dance is currently primed). */
export interface JohtoSubProgress {
  /** Primed Burned Tower martyr dex waiting for its Beast page (`135`, `136`, or `134`). */
  primedMartyr: 135 | 136 | 134 | null;
  /** Primed Kimono dancer(s) seen in their matching Light (`gold` = #196) / Dark (`silver` = #197) mode. */
  primedDances: JohtoBell[];
}

export const JOHTO_SPARK_WORDS = new Set([
  'rosalia',
  'ecruteak',
  'tourdecuivre',
  'brasstower',
  'tourcendree',
  'burnedtower',
  'ruinesdalpha',
  'ruinsofalph',
]);

export const BURNED_ACT_ORDER = [
  { step: 0 as const, martyrDex: 135 as const, beastDex: 243 as const, kanji: '雷' },
  { step: 1 as const, martyrDex: 136 as const, beastDex: 244 as const, kanji: '炎' },
  { step: 2 as const, martyrDex: 134 as const, beastDex: 245 as const, kanji: '水' },
] as const;

const STORAGE_KEY = 'johto-quest-v1';
const SUB_STORAGE_KEY = 'johto-quest-sub-v1';

const listeners = new Set<() => void>();
const trialListeners = new Set<(mode: JohtoTrialMode) => void>();

const RESET_SEEN_KEY = 'mydexpogo:johto-reset-seen';
let cachedRaw: string | null | undefined = undefined;
let cachedState: JohtoProgress = { ...EMPTY_JOHTO, bells: [] };
let subState: JohtoSubProgress = readSub();
let accountSync = false;
let accountIsAdmin = false;
let seenResetAt: string | null = null;

function readSub(): JohtoSubProgress {
  try {
    const raw = globalThis.sessionStorage?.getItem(SUB_STORAGE_KEY);
    if (!raw) return { primedMartyr: null, primedDances: [] };
    const o = JSON.parse(raw) as { primedMartyr?: unknown; primedDances?: unknown };
    const primedMartyr = o.primedMartyr === 135 || o.primedMartyr === 136 || o.primedMartyr === 134 ? o.primedMartyr : null;
    const primedDances = Array.isArray(o.primedDances) ? JOHTO_BELLS.filter((k) => (o.primedDances as unknown[]).includes(k)) : [];
    return { primedMartyr, primedDances };
  } catch {
    return { primedMartyr: null, primedDances: [] };
  }
}

function writeSub(next: JohtoSubProgress) {
  subState = next;
  try {
    globalThis.sessionStorage?.setItem(SUB_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  notify();
}

function notify() {
  listeners.forEach((l) => l());
}

/** True when the player is allowed to experience the Johto quest (always for admins, for everyone once `hooh` is released). */
export function isJohtoQuestAvailable(isAdmin = false): boolean {
  return isAdmin || isReleasedTeam('hooh');
}

export function getJohtoQuest(): JohtoProgress {
  try {
    const ls = globalThis.localStorage;
    if (!ls || typeof ls.getItem !== 'function') return cachedState;
    const raw = ls.getItem(STORAGE_KEY);
    if (raw === null && cachedRaw !== undefined && cachedRaw !== null) return cachedState;
    if (raw === cachedRaw) return cachedState;
    cachedRaw = raw;
    cachedState = raw ? parseJohtoProgress(JSON.parse(raw)) : { ...EMPTY_JOHTO, bells: [] };
    return cachedState;
  } catch {
    return cachedState;
  }
}

export function getJohtoSubProgress(): JohtoSubProgress {
  return subState;
}

function writeLocal(next: JohtoProgress) {
  const norm = parseJohtoProgress(next);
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
  resetJohtoLocal();
  lockTeam('hooh', !accountIsAdmin);
  seenResetAt = resetAt;
  try {
    globalThis.localStorage?.setItem(RESET_SEEN_KEY, resetAt);
  } catch {}
}

function pushToAccount(state: JohtoProgress) {
  if (!accountSync) return;
  void api<unknown>('/auth/me/quests/johto', { method: 'PUT', body: state })
    .then((server) => adoptServer(server))
    .catch(() => {});
}

export function adoptJohtoServerForTests(server: unknown) {
  return adoptServer(server);
}

function adoptServer(server: unknown) {
  applyServerReset(server);
  const local = getJohtoQuest();
  const merged = mergeJohtoProgress(local, parseJohtoProgress(server));
  if (!sameJohtoProgress(merged, local)) writeLocal(merged);
  return merged;
}

function saveState(next: JohtoProgress) {
  writeLocal(next);
  pushToAccount(getJohtoQuest());
}

export function resetJohtoLocal() {
  writeSub({ primedMartyr: null, primedDances: [] });
  writeLocal({ ...EMPTY_JOHTO, bells: [] });
}

export async function syncJohtoWithAccount(loggedIn: boolean, isAdmin = false): Promise<void> {
  accountSync = loggedIn;
  accountIsAdmin = isAdmin;
  if (!loggedIn) return;
  try {
    const raw = await api<unknown>('/auth/me/quests/johto');
    const server = parseJohtoProgress(raw);
    const merged = adoptServer(raw);
    if (!sameJohtoProgress(merged, server)) pushToAccount(merged);
  } catch {}
}

export function syncJohtoFromMedal() {
  const cur = getJohtoQuest();
  if (cur.stage >= JOHTO_DONE_STAGE) return;
  saveState({ stage: JOHTO_DONE_STAGE, beastStep: 3, bells: ['gold', 'silver'], gsBall: true });
}

export function onJohtoQuestChange(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const SERVER_SNAPSHOT: JohtoProgress = { ...EMPTY_JOHTO, bells: [] };
const SERVER_SUB_SNAPSHOT: JohtoSubProgress = { primedMartyr: null, primedDances: [] };

export function useJohtoQuest(): JohtoProgress {
  return useSyncExternalStore(onJohtoQuestChange, getJohtoQuest, () => SERVER_SNAPSHOT);
}

export function useJohtoSubProgress(): JohtoSubProgress {
  return useSyncExternalStore(onJohtoQuestChange, getJohtoSubProgress, () => SERVER_SUB_SNAPSHOT);
}

export function openJohtoTrial(mode: JohtoTrialMode) {
  trialListeners.forEach((l) => l(mode));
}

export function onOpenJohtoTrial(l: (mode: JohtoTrialMode) => void): () => void {
  trialListeners.add(l);
  return () => void trialListeners.delete(l);
}

/** Stage 0 -> 1: Unseal the Brass Tower scroll (from #201 Unown's cracked seal or secret Dex search). */
export function startJohtoQuest(isAdmin = false): 'started' | 'already' | 'locked' {
  if (!isJohtoQuestAvailable(isAdmin)) return 'locked';
  const cur = getJohtoQuest();
  if (cur.stage >= JOHTO_TABLET_STAGE) return 'already';
  saveState({ stage: JOHTO_TABLET_STAGE, beastStep: 0, bells: [], gsBall: false });
  return 'started';
}

/** Stage 1 -> 2: Ruins of Alph 3×3 stone tablet solved. */
export function completeAlphTablet(): boolean {
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_TABLET_STAGE) return false;
  saveState({ stage: JOHTO_BEASTS_STAGE, beastStep: 0, bells: [], gsBall: false });
  return true;
}

/** Act II (Stage 2): playing the expected Eeveelution cry primes its legendary Beast seal. */
export function noteJohtoCry(dex: number, isAdmin = false): 'none' | 'primed' | 'wrong_order' {
  if (!isJohtoQuestAvailable(isAdmin)) return 'none';
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_BEASTS_STAGE) return 'none';
  const act = BURNED_ACT_ORDER.find((a) => a.step === cur.beastStep);
  if (!act) return 'none';
  if (dex === act.martyrDex) {
    if (subState.primedMartyr === act.martyrDex) return 'none';
    writeSub({ ...subState, primedMartyr: act.martyrDex });
    return 'primed';
  }
  if (dex === 135 || dex === 136 || dex === 134) return 'wrong_order';
  return 'none';
}

/** Act II (Stage 2): awaken the active Beast seal (#243 Raikou, #244 Entei, #245 Suicune) once its martyr cry echoed. */
export function awakenBeastSeal(beastDex: 243 | 244 | 245): 'need_cry' | 'step' | 'act_done' | 'none' {
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_BEASTS_STAGE) return 'none';
  const act = BURNED_ACT_ORDER.find((a) => a.step === cur.beastStep);
  if (!act || act.beastDex !== beastDex) return 'none';
  if (subState.primedMartyr !== act.martyrDex) return 'need_cry';
  const nextStep = (cur.beastStep + 1) as JohtoBeastStep;
  writeSub({ ...subState, primedMartyr: null });
  if (nextStep >= 3) {
    saveState({ stage: JOHTO_BELLS_STAGE, beastStep: 3, bells: [], gsBall: false });
    return 'act_done';
  }
  saveState({ stage: JOHTO_BEASTS_STAGE, beastStep: nextStep, bells: [], gsBall: false });
  return 'step';
}

/** Act III (Stage 3): awaken a Kimono twin dancer (#196 in Light mode -> gold, #197 in Dark mode -> silver). */
export function awakenKimonoDance(dex: 196 | 197, isDark: boolean): 'awakened' | 'wrong_light' | 'already' | 'none' {
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_BELLS_STAGE) return 'none';
  const bell: JohtoBell = dex === 196 ? 'gold' : 'silver';
  if (cur.bells.includes(bell) || subState.primedDances.includes(bell)) return 'already';
  const matches = bell === 'gold' ? !isDark : isDark;
  if (!matches) return 'wrong_light';
  writeSub({ ...subState, primedDances: JOHTO_BELLS.filter((k) => k === bell || subState.primedDances.includes(k)) });
  return 'awakened';
}

/** Act III (Stage 3): ring the Clear Bell (#250 Light) or Tidal Bell (#249 Dark) after its Kimono dance. */
export function ringTowerBell(dex: 250 | 249, isDark: boolean): 'rang' | 'both_done' | 'need_dance' | 'wrong_light' | 'already' | 'none' {
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_BELLS_STAGE) return 'none';
  const bell: JohtoBell = dex === 250 ? 'gold' : 'silver';
  if (cur.bells.includes(bell)) return 'already';
  const matches = bell === 'gold' ? !isDark : isDark;
  if (!matches) return 'wrong_light';
  if (!subState.primedDances.includes(bell)) return 'need_dance';
  const bells = JOHTO_BELLS.filter((k) => k === bell || cur.bells.includes(k));
  const done = bells.length >= JOHTO_BELLS.length;
  saveState({
    stage: done ? JOHTO_GSBALL_STAGE : JOHTO_BELLS_STAGE,
    beastStep: 3,
    bells,
    gsBall: false,
  });
  return done ? 'both_done' : 'rang';
}

/** Act IV (Stage 4): pick up the forgotten GS Ball at the bottom of the Atlas changelog (`/about`). */
export function collectGsBall(): boolean {
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_GSBALL_STAGE || cur.gsBall) return false;
  saveState({ ...cur, gsBall: true });
  return true;
}

/** Act IV (Stage 4 -> 5): place the GS Ball on #251 Celebi's shrine, unlocking the Kimono bell trial. */
export function offerGsBall(): 'offered' | 'missing' | 'none' {
  const cur = getJohtoQuest();
  if (cur.stage !== JOHTO_GSBALL_STAGE) return 'none';
  if (!cur.gsBall) return 'missing';
  saveState({ stage: JOHTO_CHIME_STAGE, beastStep: 3, bells: ['gold', 'silver'], gsBall: true });
  return 'offered';
}

/** Act V (Stage 5 -> 6): Kimono Girls 5-bell pentatonic trial cleared! */
export function completeJohtoQuest(): boolean {
  const cur = getJohtoQuest();
  const firstTime = cur.stage < JOHTO_DONE_STAGE;
  saveState({ stage: JOHTO_DONE_STAGE, beastStep: 3, bells: ['gold', 'silver'], gsBall: true });
  return firstTime;
}

/** Test-only reset for local & session caches. */
export function _resetJohtoQuestForTests() {
  accountSync = false;
  accountIsAdmin = false;
  seenResetAt = null;
  cachedRaw = undefined;
  cachedState = { ...EMPTY_JOHTO, bells: [] };
  subState = { primedMartyr: null, primedDances: [] };
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
    globalThis.localStorage?.removeItem(RESET_SEEN_KEY);
    globalThis.sessionStorage?.removeItem(SUB_STORAGE_KEY);
  } catch {}
}
