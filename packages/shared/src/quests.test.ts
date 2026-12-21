import { describe, expect, it } from 'vitest';
import {
  JOHTO_BEASTS_STAGE,
  JOHTO_BELLS_STAGE,
  JOHTO_DONE_STAGE,
  JOHTO_GSBALL_STAGE,
  VIRIDIAN_DONE_STAGE,
  VIRIDIAN_LEAF_SPOTS,
  VIRIDIAN_LEAF_STAGE,
  SINNOH_CYNTHIA_STAGE,
  SINNOH_DIG_STAGE,
  SINNOH_DISTORTION_STAGE,
  SINNOH_DONE_STAGE,
  SINNOH_MYSTERIES,
  SINNOH_MYSTERIES_STAGE,
  UNOVA_BATTLE_STAGE,
  UNOVA_CLUES,
  UNOVA_DONE_STAGE,
  UNOVA_FERRIS_STAGE,
  UNOVA_ROOM_STAGE,
  mergeSinnohProgress,
  mergeUnovaProgress,
  parseSinnohProgress,
  parseUnovaProgress,
  mergeJohtoProgress,
  mergeViridianProgress,
  parseJohtoProgress,
  parseViridianProgress,
} from './quests.js';

describe('viridian progress', () => {
  it('keeps the furthest stage', () => {
    expect(mergeViridianProgress({ stage: 2, leaves: [] }, { stage: 1, leaves: [] }).stage).toBe(2);
    expect(mergeViridianProgress({ stage: 0, leaves: [] }, { stage: VIRIDIAN_DONE_STAGE, leaves: [] })).toEqual({
      stage: VIRIDIAN_DONE_STAGE,
      leaves: [...VIRIDIAN_LEAF_SPOTS],
    });
  });

  it('adds up leaves found on two devices and advances once all five are in', () => {
    expect(
      mergeViridianProgress({ stage: VIRIDIAN_LEAF_STAGE, leaves: ['eggs'] }, { stage: VIRIDIAN_LEAF_STAGE, leaves: ['friends', 'about'] }),
    ).toEqual({ stage: VIRIDIAN_LEAF_STAGE, leaves: ['eggs', 'friends', 'about'] });
    expect(
      mergeViridianProgress(
        { stage: VIRIDIAN_LEAF_STAGE, leaves: ['eggs', 'pvp_top100', 'buddy'] },
        { stage: VIRIDIAN_LEAF_STAGE, leaves: ['friends', 'about'] },
      ),
    ).toEqual({ stage: VIRIDIAN_LEAF_STAGE + 1, leaves: [...VIRIDIAN_LEAF_SPOTS] });
  });

  it('cleans bad data', () => {
    expect(parseViridianProgress('x')).toEqual({ stage: 0, leaves: [] });
    expect(parseViridianProgress({ stage: 99, leaves: ['nope'] }).stage).toBe(VIRIDIAN_DONE_STAGE);
    expect(parseViridianProgress({ stage: 1, leaves: ['eggs'] }).leaves).toEqual([]);
  });
});

describe('johto progress', () => {
  it('keeps the furthest stage and merges sub-steps monotonically', () => {
    expect(
      mergeJohtoProgress(
        { stage: JOHTO_BEASTS_STAGE, beastStep: 2, bells: [], gsBall: false },
        { stage: JOHTO_BEASTS_STAGE, beastStep: 1, bells: [], gsBall: false },
      ),
    ).toEqual({ stage: JOHTO_BEASTS_STAGE, beastStep: 2, bells: [], gsBall: false });

    expect(
      mergeJohtoProgress(
        { stage: JOHTO_BELLS_STAGE, beastStep: 3, bells: ['gold'], gsBall: false },
        { stage: JOHTO_BELLS_STAGE, beastStep: 3, bells: ['silver'], gsBall: false },
      ),
    ).toEqual({ stage: JOHTO_GSBALL_STAGE, beastStep: 3, bells: ['gold', 'silver'], gsBall: false });

    expect(
      mergeJohtoProgress(
        { stage: JOHTO_GSBALL_STAGE, beastStep: 3, bells: ['gold', 'silver'], gsBall: false },
        { stage: JOHTO_GSBALL_STAGE, beastStep: 3, bells: ['gold', 'silver'], gsBall: true },
      ).gsBall,
    ).toBe(true);
  });

  it('sanitizes invalid data and clamps stages', () => {
    expect(parseJohtoProgress(null)).toEqual({ stage: 0, beastStep: 0, bells: [], gsBall: false });
    expect(parseJohtoProgress({ stage: 99, beastStep: 9, bells: ['bronze'], gsBall: 'yes' })).toEqual({
      stage: JOHTO_DONE_STAGE,
      beastStep: 3,
      bells: ['gold', 'silver'],
      gsBall: true,
    });
    expect(parseJohtoProgress({ stage: 1, beastStep: 2, bells: ['gold'], gsBall: true })).toEqual({
      stage: 1,
      beastStep: 0,
      bells: [],
      gsBall: false,
    });
  });
});

describe('sinnoh progress', () => {
  it('promotes automatically from Act II (3 Lakes) to Act III (Distortion World) once all three Lake Guardians awaken', () => {
    expect(parseSinnohProgress({ stage: SINNOH_MYSTERIES_STAGE, mysteries: ['uxie', 'mesprit'] })).toEqual({
      stage: SINNOH_MYSTERIES_STAGE,
      mysteries: ['uxie', 'mesprit'],
    });
    expect(parseSinnohProgress({ stage: SINNOH_MYSTERIES_STAGE, mysteries: ['uxie', 'mesprit', 'azelf'] })).toEqual({
      stage: SINNOH_DISTORTION_STAGE,
      mysteries: [...SINNOH_MYSTERIES],
    });
  });

  it('merges Act II lake gems and monotonic acts across two devices', () => {
    expect(
      mergeSinnohProgress(
        { stage: SINNOH_MYSTERIES_STAGE, mysteries: ['uxie'] },
        { stage: SINNOH_MYSTERIES_STAGE, mysteries: ['azelf'] },
      ),
    ).toEqual({
      stage: SINNOH_MYSTERIES_STAGE,
      mysteries: ['uxie', 'azelf'],
    });
    expect(
      mergeSinnohProgress(
        { stage: SINNOH_MYSTERIES_STAGE, mysteries: ['uxie', 'mesprit'] },
        { stage: SINNOH_MYSTERIES_STAGE, mysteries: ['azelf'] },
      ),
    ).toEqual({
      stage: SINNOH_DISTORTION_STAGE,
      mysteries: [...SINNOH_MYSTERIES],
    });
    expect(
      mergeSinnohProgress(
        { stage: SINNOH_DIG_STAGE, mysteries: [] },
        { stage: SINNOH_CYNTHIA_STAGE, mysteries: [] },
      ),
    ).toEqual({
      stage: SINNOH_CYNTHIA_STAGE,
      mysteries: [...SINNOH_MYSTERIES],
    });
  });

  it('sanitizes invalid data and clamps stages', () => {
    expect(parseSinnohProgress(null)).toEqual({ stage: 0, mysteries: [] });
    expect(parseSinnohProgress({ stage: 99, mysteries: ['nope'] })).toEqual({
      stage: SINNOH_DONE_STAGE,
      mysteries: [...SINNOH_MYSTERIES],
    });
    expect(parseSinnohProgress({ stage: SINNOH_DIG_STAGE, mysteries: ['uxie'] })).toEqual({
      stage: SINNOH_DIG_STAGE,
      mysteries: [],
    });
  });
});

describe('unova progress', () => {
  it('merges Act II clues and preserves chosen dragon path monotonically', () => {
    expect(
      mergeUnovaProgress(
        { stage: UNOVA_ROOM_STAGE, path: 'ideal', clues: ['train', 'basket'] },
        { stage: UNOVA_ROOM_STAGE, path: 'truth', clues: ['toys'] },
      ),
    ).toEqual({
      stage: UNOVA_ROOM_STAGE,
      path: 'ideal',
      clues: ['train', 'basket', 'toys'],
    });
    expect(
      mergeUnovaProgress(
        { stage: UNOVA_FERRIS_STAGE, path: null, clues: [] },
        { stage: UNOVA_BATTLE_STAGE, path: 'ideal', clues: [] },
      ),
    ).toEqual({
      stage: UNOVA_BATTLE_STAGE,
      path: 'ideal',
      clues: [...UNOVA_CLUES],
    });
  });

  it('sanitizes invalid data and clamps stages', () => {
    expect(parseUnovaProgress(null)).toEqual({ stage: 0, path: null, clues: [] });
    expect(parseUnovaProgress({ stage: 99, path: 'other', clues: ['bad'] })).toEqual({
      stage: UNOVA_DONE_STAGE,
      path: 'truth',
      clues: [...UNOVA_CLUES],
    });
  });
});
