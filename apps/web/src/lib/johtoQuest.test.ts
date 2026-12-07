import { beforeEach, describe, expect, it } from 'vitest';
import {
  JOHTO_BEASTS_STAGE,
  JOHTO_BELLS_STAGE,
  JOHTO_CHIME_STAGE,
  JOHTO_DONE_STAGE,
  JOHTO_GSBALL_STAGE,
  JOHTO_TABLET_STAGE,
  _resetJohtoQuestForTests,
  adoptJohtoServerForTests,
  awakenBeastSeal,
  awakenKimonoDance,
  collectGsBall,
  completeAlphTablet,
  completeJohtoQuest,
  getJohtoQuest,
  noteJohtoCry,
  offerGsBall,
  ringTowerBell,
  startJohtoQuest,
} from './johtoQuest.js';

describe('Johto Brass Tower Chronicles quest', () => {
  beforeEach(() => {
    _resetJohtoQuestForTests();
  });

  it('lets players start and complete all 5 acts in strict order once hooh is released', () => {
    // Spark -> Stage 1 (Ruins of Alph tablet)
    expect(startJohtoQuest(false)).toBe('started');
    expect(startJohtoQuest(false)).toBe('already');
    expect(getJohtoQuest().stage).toBe(JOHTO_TABLET_STAGE);

    // Act I -> Stage 2 (3 Burned Tower echoes: Thunder -> Fire -> Rain)
    expect(completeAlphTablet()).toBe(true);
    expect(getJohtoQuest().stage).toBe(JOHTO_BEASTS_STAGE);

    // Enforces strict order & primed cry before sealing each Beast
    expect(noteJohtoCry(136, true)).toBe('wrong_order');
    expect(awakenBeastSeal(243)).toBe('need_cry');
    expect(noteJohtoCry(135, true)).toBe('primed');
    expect(awakenBeastSeal(243)).toBe('step');
    expect(getJohtoQuest().beastStep).toBe(1);

    expect(noteJohtoCry(136, true)).toBe('primed');
    expect(awakenBeastSeal(244)).toBe('step');
    expect(getJohtoQuest().beastStep).toBe(2);

    expect(noteJohtoCry(134, true)).toBe('primed');
    expect(awakenBeastSeal(245)).toBe('act_done');
    expect(getJohtoQuest().stage).toBe(JOHTO_BELLS_STAGE);

    // Act III -> Stage 4 (Twin Bells using real Light / Dark mode)
    expect(awakenKimonoDance(196, true)).toBe('wrong_light');
    expect(ringTowerBell(250, false)).toBe('need_dance');
    expect(awakenKimonoDance(196, false)).toBe('awakened');
    expect(ringTowerBell(250, true)).toBe('wrong_light');
    expect(ringTowerBell(250, false)).toBe('rang');

    expect(awakenKimonoDance(197, false)).toBe('wrong_light');
    expect(awakenKimonoDance(197, true)).toBe('awakened');
    expect(ringTowerBell(249, true)).toBe('both_done');
    expect(getJohtoQuest().stage).toBe(JOHTO_GSBALL_STAGE);

    // Act IV -> Stage 5 (Forgotten GS Ball -> Celebi shrine)
    expect(offerGsBall()).toBe('missing');
    expect(collectGsBall()).toBe(true);
    expect(collectGsBall()).toBe(false);
    expect(offerGsBall()).toBe('offered');
    expect(getJohtoQuest().stage).toBe(JOHTO_CHIME_STAGE);

    // Act V -> Stage 6 (Kimono Girls 5-bell trial)
    expect(completeJohtoQuest()).toBe(true);
    expect(completeJohtoQuest()).toBe(false);
    expect(getJohtoQuest()).toEqual({
      stage: JOHTO_DONE_STAGE,
      beastStep: 3,
      bells: ['gold', 'silver'],
      gsBall: true,
    });
  });

  it('wipes cached local progress once per server resetAt stamp when an admin revokes the medal', () => {
    expect(startJohtoQuest(false)).toBe('started');
    expect(completeJohtoQuest()).toBe(true);
    expect(getJohtoQuest().stage).toBe(JOHTO_DONE_STAGE);

    // First revoke: server wiped quest and stamped resetAt T1
    adoptJohtoServerForTests({ stage: 0, beastStep: 0, bells: [], gsBall: false, resetAt: '2026-12-07T10:00:00.000Z' });
    expect(getJohtoQuest().stage).toBe(0);

    // Player starts again; same T1 stamp must NOT wipe the new progress
    expect(startJohtoQuest(false)).toBe('started');
    adoptJohtoServerForTests({ stage: 1, beastStep: 0, bells: [], gsBall: false, resetAt: '2026-12-07T10:00:00.000Z' });
    expect(getJohtoQuest().stage).toBe(JOHTO_TABLET_STAGE);

    // Second revoke: newer T2 stamp resets again (and keeps any fresh progress started on another device)
    adoptJohtoServerForTests({ stage: 0, beastStep: 0, bells: [], gsBall: false, resetAt: '2026-12-07T11:00:00.000Z' });
    expect(getJohtoQuest().stage).toBe(0);
  });
});
