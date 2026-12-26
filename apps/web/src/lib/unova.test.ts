import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ensureRandomCgearSkinForSession,
  getCgearSkin,
  getCgearSkinRandomMode,
  getUnovaPolePref,
  getUnovaSeasonPref,
  resolveUnovaPole,
  resolveUnovaSeason,
  rollRandomCgearSkin,
  setCgearSkin,
  setCgearSkinRandomMode,
  setUnovaPolePref,
  setUnovaSeasonPref,
} from './team.js';
import {
  UNOVA_BATTLE_STAGE,
  UNOVA_DONE_STAGE,
  UNOVA_FAREWELL_STAGE,
  UNOVA_FERRIS_STAGE,
  UNOVA_ROOM_STAGE,
  completeUnovaBattle,
  completeUnovaFerris,
  completeUnovaQuest,
  completeUnovaRoom,
  getUnovaQuest,
  recordUnovaClue,
  resetUnovaLocal,
  startUnovaQuest,
} from './unovaQuest.js';
import {
  createUnovaBattle,
  executeUnovaTurn,
  g5Effectiveness,
  startGhetsisPhase,
  startKyuremPhase,
} from './unovaBattle.js';
import { solveFrigateDeckMinSteps } from '../components/UnovaNsRoomSheet.js';

function stubLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  return store;
}

describe('Unova Legends theme poles, seasons & C-Gear state', () => {
  beforeEach(() => {
    stubLocalStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('auto-resolves the 5 Gen 5 poles across tabs and iconic species', () => {
    expect(resolveUnovaPole('/dex', 'auto')).toBe('tao');
    expect(resolveUnovaPole('/pvp', 'auto')).toBe('plasma');
    expect(resolveUnovaPole('/lists', 'auto')).toBe('swords');
    expect(resolveUnovaPole('/game', 'auto')).toBe('forces');
    expect(resolveUnovaPole('/friends', 'auto')).toBe('mythicals');
    expect(resolveUnovaPole('/me', 'auto')).toBe('mythicals');
    expect(resolveUnovaPole('/dex/643', 'auto')).toBe('tao');
    expect(resolveUnovaPole('/dex/571', 'auto')).toBe('plasma');
    expect(resolveUnovaPole('/dex/647', 'auto')).toBe('swords');
    expect(resolveUnovaPole('/dex/645', 'auto')).toBe('forces');
    expect(resolveUnovaPole('/dex/649', 'auto')).toBe('mythicals');
  });

  it('persists manual pole, season and C-Gear skin preferences', () => {
    setUnovaPolePref('plasma');
    expect(getUnovaPolePref()).toBe('plasma');
    expect(resolveUnovaPole('/dex')).toBe('plasma');

    // Authentic Gen 5 monthly rotation: Jan=spring, Feb=summer, Mar=autumn, Apr=winter
    expect(resolveUnovaSeason('auto', new Date(2026, 0, 10))).toBe('spring');
    expect(resolveUnovaSeason('auto', new Date(2026, 1, 10))).toBe('summer');
    expect(resolveUnovaSeason('auto', new Date(2026, 2, 10))).toBe('autumn');
    expect(resolveUnovaSeason('auto', new Date(2026, 3, 10))).toBe('winter');

    setUnovaSeasonPref('autumn');
    expect(getUnovaSeasonPref()).toBe('autumn');
    expect(resolveUnovaSeason()).toBe('autumn');

    setCgearSkin('genesect');
    expect(getCgearSkin()).toBe('genesect');
    expect(getCgearSkinRandomMode()).toBe('off');
  });

  it('supports fixed, per-session and per-tab C-Gear DS skin randomizer modes', () => {
    const sess = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => sess.get(k) ?? null,
      setItem: (k: string, v: string) => void sess.set(k, String(v)),
      removeItem: (k: string) => void sess.delete(k),
      clear: () => sess.clear(),
    });
    setCgearSkin('genesect');
    expect(ensureRandomCgearSkinForSession()).toBeNull();

    const firstRoll = setCgearSkinRandomMode('session', () => 0);
    expect(firstRoll).toBeTruthy();
    expect(firstRoll).not.toBe('genesect');
    expect(getCgearSkinRandomMode()).toBe('session');
    // Already rolled this session -> does not reroll until a new session starts.
    expect(ensureRandomCgearSkinForSession()).toBeNull();
    sess.clear();
    const nextSessionRoll = ensureRandomCgearSkinForSession(() => 0.5);
    expect(nextSessionRoll).toBeTruthy();
    expect(nextSessionRoll).not.toBe(firstRoll);

    // Explicit reroll keeps random mode enabled; manual skin pick returns to fixed mode.
    setCgearSkinRandomMode('tab', () => 0.1);
    const rerolled = rollRandomCgearSkin(['genesect', 'victini'], () => 0);
    expect(['genesect', 'victini']).toContain(rerolled);
    expect(getCgearSkinRandomMode()).toBe('tab');

    setCgearSkin('reshiram');
    expect(getCgearSkin()).toBe('reshiram');
    expect(getCgearSkinRandomMode()).toBe('off');
  });
});

describe('Unova Truth or Ideal 4-act quest progression', () => {
  beforeEach(() => {
    stubLocalStorage();
    resetUnovaLocal();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('progresses monotonically from spark through Ferris Wheel, N Room, 3v3 Battle and Farewell', () => {
    expect(getUnovaQuest().stage).toBe(0);
    expect(startUnovaQuest(true)).toBe('started');
    expect(getUnovaQuest().stage).toBe(UNOVA_FERRIS_STAGE);

    expect(completeUnovaFerris('ideal')).toBe('advanced');
    expect(getUnovaQuest()).toEqual({ stage: UNOVA_ROOM_STAGE, path: 'ideal', clues: [] });

    expect(recordUnovaClue('train')).toBe('added');
    expect(recordUnovaClue('train')).toBe('already');
    expect(recordUnovaClue('journal')).toBe('added');
    expect(getUnovaQuest().clues).toEqual(['train', 'journal']);

    expect(completeUnovaRoom()).toBe('advanced');
    expect(getUnovaQuest().stage).toBe(UNOVA_BATTLE_STAGE);
    expect(getUnovaQuest().clues).toHaveLength(4);

    expect(completeUnovaBattle()).toBe('advanced');
    expect(getUnovaQuest().stage).toBe(UNOVA_FAREWELL_STAGE);

    expect(completeUnovaQuest()).toBe('completed');
    expect(getUnovaQuest().stage).toBe(UNOVA_DONE_STAGE);
  });
});

describe('Gen 5 1v1 N, Kyurem & Ghetsis Battle engine', () => {
  it('runs canonical 6-mon N, fused Kyurem boss, and 6-mon B2W2 Ghetsis phases with full heals', () => {
    expect(g5Effectiveness('ice', ['dragon', 'ground'])).toBe(4);
    expect(g5Effectiveness('electric', ['ground'])).toBe(0);
    expect(g5Effectiveness('psychic', ['poison', 'fighting'])).toBe(4);
    expect(g5Effectiveness('poison', ['steel'])).toBe(0);

    const b0 = createUnovaBattle('truth', 'samurott', 0);
    expect(b0.player[0]!.id).toBe('reshiram');
    expect(b0.player[1]!.id).toBe('samurott');
    expect(b0.enemy.map((m) => m.id)).toEqual([
      'zekrom',
      'carracosta',
      'vanilluxe',
      'archeops',
      'zoroark',
      'klinklang',
    ]);
    expect(b0.player).toHaveLength(6);
    expect(b0.enemy).toHaveLength(6);

    // Index 3 = Excadrill (immune to Zekrom's Fusion Bolt & resists Stone Edge!)
    const switched = executeUnovaTurn(b0, { kind: 'switch', targetIdx: 3 }, () => 0.5);
    expect(switched.state.playerIdx).toBe(3);
    expect(switched.events[0]!.kind).toBe('switch');

    const out = executeUnovaTurn(switched.state, { kind: 'move', moveIdx: 0 }, () => 0.5);
    expect(out.state.turn).toBe(3);
    expect(out.events.some((e) => e.kind === 'attack')).toBe(true);

    const damaged = { ...out.state, player: out.state.player.map((m) => ({ ...m, hp: 10 })) };
    const phase2 = startKyuremPhase(damaged);
    expect(phase2.phase).toBe('kyurem');
    expect(phase2.player.every((m) => m.hp === m.maxHp)).toBe(true);
    expect(phase2.enemy.map((m) => m.id)).toEqual(['kyurem-black']);

    const phase3 = startGhetsisPhase({ ...phase2, player: phase2.player.map((m) => ({ ...m, hp: 12 })) });
    expect(phase3.phase).toBe('ghetsis');
    expect(phase3.player.every((m) => m.hp === m.maxHp)).toBe(true);
    expect(phase3.enemy.map((m) => m.id)).toEqual([
      'cofagrigus',
      'eelektross',
      'toxicroak',
      'seismitoad',
      'drapion',
      'hydreigon',
    ]);
  });

  it('proves the Act II Plasma Frigate stealth & warp-pad deck is mathematically solvable', () => {
    const steps = solveFrigateDeckMinSteps();
    expect(steps).not.toBeNull();
    expect(steps!).toBeGreaterThan(20);
  });
});
