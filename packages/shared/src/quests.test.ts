import { describe, expect, it } from 'vitest';
import {
  JOHTO_BEASTS_STAGE,
  JOHTO_BELLS_STAGE,
  JOHTO_DONE_STAGE,
  JOHTO_GSBALL_STAGE,
  VIRIDIAN_DONE_STAGE,
  VIRIDIAN_LEAF_SPOTS,
  VIRIDIAN_LEAF_STAGE,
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
