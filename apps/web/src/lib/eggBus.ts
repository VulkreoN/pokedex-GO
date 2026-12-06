/**
 * Easter eggs found outside a React screen (a list named "Team Rocket", a PvP team of Magikarp, the theme changed ten
 * times): told here, found by the EasterEggs component (effect, theme, medal).
 */
import type { SecretEggId } from '@mydexpogo/shared';

const listeners = new Set<(id: SecretEggId) => void>();

export function emitEgg(id: SecretEggId) {
  listeners.forEach((l) => l(id));
}

export function onEgg(l: (id: SecretEggId) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** A collection named after Team Rocket (exact or containing "Team Rocket"). */
export function checkListName(name: string | undefined) {
  if (name && name.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase().includes('teamrocket')) emitEgg('team_rocket');
}

/** Iconic Pokémon owned by Team Rocket (Jessie, James, Meowth & Giovanni) in the anime. */
const TEAM_ROCKET_ANIME_DEX = new Set([
  '23', '24',          // Ekans, Arbok
  '52', '53',          // Meowth, Persian
  '58',                // Growlithe (Growlie)
  '70', '71',          // Weepinbell, Victreebel
  '108',               // Lickitung
  '109', '110',        // Koffing, Weezing
  '193', '469',        // Yanma, Yanmega
  '202',               // Wobbuffet
  '265', '268', '269', // Wurmple, Cascoon, Dustox
  '331',               // Cacnea
  '336',               // Seviper
  '358',               // Chimecho
  '439',               // Mime Jr.
  '455',               // Carnivine
  '527',               // Woobat
  '562',               // Yamask
  '590',               // Foongus
  '592',               // Frillish
  '686',               // Inkay
  '710', '711',        // Pumpkaboo, Gourgeist
  '747',               // Mareanie
  '778',               // Mimikyu
  '877',               // Morpeko
]);

/** A PvP team of three Magikarp; one with Shedinja; or 3 Pokémon owned by Team Rocket in the anime. */
export function checkPvpTeam(members: string[] | undefined) {
  const dex = (members ?? []).map((k) => k.split('.')[0]!);
  if (dex.length === 3 && dex.every((d) => d === '129')) emitEgg('magikarp_team');
  if (dex.includes('292')) emitEgg('shedinja_team');
  if (dex.length === 3 && dex.every((d) => TEAM_ROCKET_ANIME_DEX.has(d))) emitEgg('team_rocket');
}

let bellTaps: number[] = [];
/** The notification bell tapped: ten times within four seconds, Rotom. */
export function noteBellTap() {
  const now = Date.now();
  bellTaps = [...bellTaps.filter((t) => now - t < 4000), now];
  if (bellTaps.length >= 10) {
    bellTaps = [];
    emitEgg('rotom');
  }
}

let pokeballTaps: number[] = [];
/** The Pokédex tab's Poké Ball tapped while already on /dex: seven times within four seconds, it shakes open. */
export function notePokeballTap() {
  const now = Date.now();
  pokeballTaps = [...pokeballTaps.filter((t) => now - t < 4000), now];
  if (pokeballTaps.length >= 7) {
    pokeballTaps = [];
    emitEgg('pokeball');
  }
}

let themeChanges: number[] = [];
/** The look changed by hand (light / dark, a team colour): ten times within a minute, Kecleon. */
export function noteThemeChange() {
  const now = Date.now();
  themeChanges = [...themeChanges.filter((t) => now - t < 60_000), now];
  if (themeChanges.length >= 10) {
    themeChanges = [];
    emitEgg('kecleon');
  }
}

const CRY_QUIZ_KEY = 'cry-quiz-unlocked';
const CRY_HEARD_KEY = 'cry-heard-dexes';
const cryQuizListeners = new Set<() => void>();
const birthIslandListeners = new Set<() => void>();

/** Opens the secret Birth Island Deoxys triangle puzzle from anywhere in the app. */
export function openBirthIsland() {
  birthIslandListeners.forEach((l) => l());
}

export function onOpenBirthIsland(l: () => void): () => void {
  birthIslandListeners.add(l);
  return () => void birthIslandListeners.delete(l);
}

/** Records a Pokémon cry played in the Pokédex: after 10 distinct species, unlocks the secret Cry Quiz. */
export function noteCryHeard(dex: number) {
  if (!Number.isInteger(dex) || dex <= 0 || isCryQuizUnlocked()) return;
  try {
    const raw = JSON.parse(localStorage.getItem(CRY_HEARD_KEY) ?? '[]');
    const seen = new Set<number>(Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number') : []);
    if (seen.has(dex)) return;
    seen.add(dex);
    if (seen.size >= 10) {
      localStorage.removeItem(CRY_HEARD_KEY);
      markCryQuizUnlocked();
      emitEgg('cry_quiz');
    } else {
      localStorage.setItem(CRY_HEARD_KEY, JSON.stringify([...seen]));
    }
  } catch {}
}

/** Opens the secret Cry Quiz arena from anywhere in the app. */
export function openCryQuiz() {
  markCryQuizUnlocked();
  cryQuizListeners.forEach((l) => l());
}

export function onOpenCryQuiz(l: () => void): () => void {
  cryQuizListeners.add(l);
  return () => void cryQuizListeners.delete(l);
}

export function isCryQuizUnlocked(): boolean {
  try {
    return localStorage.getItem(CRY_QUIZ_KEY) === '1';
  } catch {
    return false;
  }
}

export function markCryQuizUnlocked() {
  try {
    localStorage.setItem(CRY_QUIZ_KEY, '1');
  } catch {}
}

export const GHOLDENGO_COIN_SPOTS = ['dex', 'game', 'pvp', 'about'] as const;
export type CoinSpot = (typeof GHOLDENGO_COIN_SPOTS)[number];
export const GHOLDENGO_COIN_GOAL = 999;
export const GHOLDENGO_SPOT_BONUS = 200;
const COINS_SPOTS_KEY = 'gholdengo-coins';
const COINS_COUNT_KEY = 'gholdengo-coin-count';
const COINS_DONE_KEY = 'gholdengo-done';
const coinListeners = new Set<() => void>();

export function getCollectedCoins(): Set<CoinSpot> {
  try {
    const raw = JSON.parse(localStorage.getItem(COINS_SPOTS_KEY) ?? '[]');
    return new Set(
      Array.isArray(raw) ? raw.filter((s): s is CoinSpot => (GHOLDENGO_COIN_SPOTS as readonly string[]).includes(s)) : [],
    );
  } catch {
    return new Set();
  }
}

export function getCoinCount(): number {
  if (isGholdengoDone()) return GHOLDENGO_COIN_GOAL;
  try {
    const n = Number(localStorage.getItem(COINS_COUNT_KEY) ?? '0');
    return Number.isFinite(n) && n > 0 ? Math.min(GHOLDENGO_COIN_GOAL, Math.floor(n)) : 0;
  } catch {
    return 0;
  }
}

export function isGholdengoDone(): boolean {
  try {
    return localStorage.getItem(COINS_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markGholdengoDone() {
  try {
    localStorage.setItem(COINS_DONE_KEY, '1');
    localStorage.setItem(COINS_COUNT_KEY, String(GHOLDENGO_COIN_GOAL));
    localStorage.removeItem(COINS_SPOTS_KEY);
  } catch {}
  coinListeners.forEach((l) => l());
}

/** Forgets the easter eggs this device kept (an admin reset the account's achievements). */
export function resetLocalEggs() {
  try {
    for (const k of [CRY_QUIZ_KEY, CRY_HEARD_KEY, COINS_SPOTS_KEY, COINS_COUNT_KEY, COINS_DONE_KEY]) localStorage.removeItem(k);
  } catch {}
  coinListeners.forEach((l) => l());
}

export function onCoinsChange(l: () => void): () => void {
  coinListeners.add(l);
  return () => void coinListeners.delete(l);
}

function addCoins(delta: number): { count: number; goal: number; completed: boolean } {
  const goal = GHOLDENGO_COIN_GOAL;
  if (isGholdengoDone()) return { count: goal, goal, completed: false };
  const next = Math.min(goal, getCoinCount() + delta);
  if (next >= goal) {
    markGholdengoDone();
    emitEgg('gholdengo');
    return { count: goal, goal, completed: true };
  }
  try {
    localStorage.setItem(COINS_COUNT_KEY, String(next));
  } catch {}
  coinListeners.forEach((l) => l());
  return { count: next, goal, completed: false };
}

/** One click on Mordudor's coin clicker (+1 toward 999). */
export function clickMordudorCoin(): { count: number; goal: number; completed: boolean } {
  return addCoins(1);
}

/** Collects one of the 4 hidden bonus Gimmighoul Coins scattered across the app (+200 toward 999). */
export function collectHiddenCoin(spot: CoinSpot): { count: number; bonus: number; goal: number; completed: boolean } {
  const goal = GHOLDENGO_COIN_GOAL;
  const bonus = GHOLDENGO_SPOT_BONUS;
  if (isGholdengoDone()) return { count: goal, bonus: 0, goal, completed: false };
  const seen = getCollectedCoins();
  if (seen.has(spot)) return { count: getCoinCount(), bonus: 0, goal, completed: false };
  seen.add(spot);
  try {
    localStorage.setItem(COINS_SPOTS_KEY, JSON.stringify([...seen]));
  } catch {}
  const res = addCoins(bonus);
  return { ...res, bonus };
}
