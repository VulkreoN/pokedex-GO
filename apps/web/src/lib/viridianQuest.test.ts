import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetViridianQuestForTests,
  canEnterViridianMaze,
  checkCaterpieLineCollection,
  collectViridianLeaf,
  completeViridianQuest,
  getViridianQuest,
  getViridianSubProgress,
  isLeafVisible,
  isPureCaterpieLineCollection,
  noteCaterpiePvp101010,
  noteViridianCry,
  noteViridianPatrolTeam,
  noteViridianRivalBattle,
  startViridianQuest,
} from './viridianQuest.js';

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

const caught = (keys: string[]) => keys.map((variantKey) => ({ variantKey, done: true }));

describe('viridianQuest (Game Boy 9-page Caterpie treasure hunt)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorage());
    _resetViridianQuestForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enforces Game Boy theme at every single step of the 9-stage quest', () => {
    // Stage 0 -> 1 blocked outside Game Boy
    expect(startViridianQuest('none')).toBe('needs_gameboy');
    expect(startViridianQuest('forest')).toBe('needs_gameboy');
    expect(getViridianQuest().stage).toBe(0);

    // Stage 0 -> 1 succeeds in Game Boy
    expect(startViridianQuest('gameboy')).toBe('started');
    expect(getViridianQuest().stage).toBe(1);
    expect(startViridianQuest('gameboy')).toBe('already');

    // Stage 1 -> 2 (Page 2): strict cry order #10 -> #11 -> #12 (wrong cry resets)
    expect(noteViridianCry(10, 'none')).toEqual({ kind: 'none' });
    expect(noteViridianCry(10, 'gameboy')).toEqual({ kind: 'cry_progress', step: 1, total: 3 });
    expect(noteViridianCry(10, 'gameboy')).toEqual({ kind: 'cry_progress', step: 1, total: 3 });
    expect(noteViridianCry(25, 'gameboy')).toEqual({ kind: 'cry_reset' });
    expect(getViridianSubProgress().cryStep).toBe(0);
    expect(noteViridianCry(10, 'gameboy')).toEqual({ kind: 'cry_progress', step: 1, total: 3 });
    expect(noteViridianCry(11, 'gameboy')).toEqual({ kind: 'cry_progress', step: 2, total: 3 });
    expect(noteViridianCry(12, 'gameboy')).toEqual({ kind: 'cry_done' });
    expect(getViridianQuest().stage).toBe(2);

    // Stage 2 -> 3 (Page 3): #010 Caterpie at exact 10/10/10 IVs in PvP
    expect(noteCaterpiePvp101010(10, { atk: 10, def: 10, sta: 10 }, true, 'none')).toBe(false);
    expect(noteCaterpiePvp101010(10, { atk: 10, def: 10, sta: 10 }, false, 'gameboy')).toBe(false);
    expect(noteCaterpiePvp101010(11, { atk: 10, def: 10, sta: 10 }, true, 'gameboy')).toBe(false);
    expect(noteCaterpiePvp101010(10, { atk: 15, def: 15, sta: 15 }, true, 'gameboy')).toBe(false);
    expect(noteCaterpiePvp101010(10, { atk: 10, def: 10, sta: 10 }, true, 'gameboy')).toBe(true);
    expect(getViridianQuest().stage).toBe(3);

    // Stage 3 -> 4 (Page 4): #010 Caterpie vs #013 Weedle 1v1 with 0 shields each
    expect(noteViridianRivalBattle(10, 13, 0, 0, 'none')).toBe(false);
    expect(noteViridianRivalBattle(10, 13, 1, 0, 'gameboy')).toBe(false);
    expect(noteViridianRivalBattle(10, 25, 0, 0, 'gameboy')).toBe(false);
    expect(noteViridianRivalBattle(13, 10, 0, 0, 'gameboy')).toBe(true);
    expect(getViridianQuest().stage).toBe(4);

    // Stage 4 -> 5 (Page 5): pure Caterpie line collection, ALL entries caught
    expect(checkCaterpieLineCollection(caught(['10', '11', '12']), 'none')).toBe(false);
    expect(checkCaterpieLineCollection(caught(['10', '11', '12', '25']), 'gameboy')).toBe(false);
    expect(checkCaterpieLineCollection([{ variantKey: '10', done: true }, { variantKey: '11', done: false }, { variantKey: '12', done: true }], 'gameboy')).toBe(false);
    expect(checkCaterpieLineCollection(caught(['10', '11', '12.fGIGANTAMAX']), 'gameboy')).toBe(true);
    expect(getViridianQuest().stage).toBe(5);

    // Stage 5 -> 6 (Page 6): PvP team #10 + #13 + #25 in any order
    expect(noteViridianPatrolTeam([10, 13, 25], 'none')).toBe(false);
    expect(noteViridianPatrolTeam([10, 11, 12], 'gameboy')).toBe(false);
    expect(noteViridianPatrolTeam([10, 10, 25], 'gameboy')).toBe(false);
    expect(noteViridianPatrolTeam([25, 10, 13], 'gameboy')).toBe(true);
    expect(getViridianQuest().stage).toBe(6);

    // Stage 6 -> 7 (Page 7): 5 hidden leaves appear ONLY in Game Boy at stage 6
    expect(isLeafVisible('eggs', getViridianQuest(), 'none')).toBe(false);
    expect(isLeafVisible('eggs', getViridianQuest(), 'gameboy')).toBe(true);
    expect(collectViridianLeaf('eggs', 'none').collected).toBe(false);

    expect(collectViridianLeaf('eggs', 'gameboy')).toEqual({ collected: true, count: 1, total: 5, allCollected: false });
    expect(isLeafVisible('eggs', getViridianQuest(), 'gameboy')).toBe(false);
    expect(collectViridianLeaf('pvp_top100', 'gameboy')).toEqual({ collected: true, count: 2, total: 5, allCollected: false });
    expect(collectViridianLeaf('friends', 'gameboy')).toEqual({ collected: true, count: 3, total: 5, allCollected: false });
    expect(collectViridianLeaf('buddy', 'gameboy')).toEqual({ collected: true, count: 4, total: 5, allCollected: false });
    expect(collectViridianLeaf('about', 'gameboy')).toEqual({ collected: true, count: 5, total: 5, allCollected: true });
    expect(getViridianQuest().stage).toBe(7);

    // Stage 7 -> 8 (Page 8): 3× #010 cry in DARK mode + Game Boy
    expect(canEnterViridianMaze(getViridianQuest(), 'gameboy')).toBe(false);
    expect(noteViridianCry(10, 'gameboy', false)).toEqual({ kind: 'night_needs_dark' });
    expect(noteViridianCry(10, 'gameboy', true)).toEqual({ kind: 'night_progress', step: 1, total: 3 });
    expect(noteViridianCry(10, 'gameboy', true)).toEqual({ kind: 'night_progress', step: 2, total: 3 });
    expect(noteViridianCry(11, 'gameboy', true)).toEqual({ kind: 'night_reset' });
    expect(noteViridianCry(10, 'gameboy', true)).toEqual({ kind: 'night_progress', step: 1, total: 3 });
    expect(noteViridianCry(10, 'gameboy', true)).toEqual({ kind: 'night_progress', step: 2, total: 3 });
    expect(noteViridianCry(10, 'gameboy', true)).toEqual({ kind: 'night_done' });
    expect(getViridianQuest().stage).toBe(8);

    // Stage 8 -> 9 (Page 9): entering the maze requires Game Boy until completed; replayable afterwards
    expect(canEnterViridianMaze(getViridianQuest(), 'none')).toBe(false);
    expect(canEnterViridianMaze(getViridianQuest(), 'gameboy')).toBe(true);
    expect(completeViridianQuest()).toBe(true);
    expect(getViridianQuest().stage).toBe(9);
    expect(canEnterViridianMaze(getViridianQuest(), 'caterpie')).toBe(true);
    expect(completeViridianQuest()).toBe(false);
  });

  it('validates pure & fully caught Caterpie line collections regardless of forms or duplicates', () => {
    expect(isPureCaterpieLineCollection(caught(['10', '11', '12']))).toBe(true);
    expect(isPureCaterpieLineCollection(caught(['10', '11', '12', '12.fGIGANTAMAX', '12.cFALL_2022']))).toBe(true);
    expect(isPureCaterpieLineCollection(caught(['10', '10', '11']))).toBe(false);
    expect(isPureCaterpieLineCollection(caught(['10', '11', '12', '13']))).toBe(false);
    expect(isPureCaterpieLineCollection([{ variantKey: '10', done: true }, { variantKey: '11', done: true }, { variantKey: '12', done: false }])).toBe(false);
    expect(isPureCaterpieLineCollection([])).toBe(false);
  });
});
