import { describe, expect, it } from 'vitest';
import {
  VIRIDIAN_DONE_STAGE,
  VIRIDIAN_LEAF_SPOTS,
  VIRIDIAN_LEAF_STAGE,
  mergeViridianProgress,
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
