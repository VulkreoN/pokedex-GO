import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SINNOH_CYNTHIA_STAGE,
  SINNOH_DIG_STAGE,
  SINNOH_DISTORTION_STAGE,
  SINNOH_DONE_STAGE,
  SINNOH_EPILOGUE_STAGE,
  SINNOH_LAKES_STAGE,
  SINNOH_MYSTERIES,
  SINNOH_SPARK_WORDS,
  _resetSinnohQuestForTests,
  adoptSinnohServerForTests,
  completeCynthiaBattle,
  completeDistortionWorld,
  completeSinnohDig,
  completeSinnohEpilogue,
  getSinnohQuest,
  solveSinnohMystery,
  startSinnohQuest,
} from './sinnohQuest.js';

describe('sinnohQuest ("Les Chroniques de Sinnoh" Lore-Accurate Platinum Quest)', () => {
  const store = new Map<string, string>();
  const origLocal = globalThis.localStorage;

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    _resetSinnohQuestForTests();
  });

  afterEach(() => {
    _resetSinnohQuestForTests();
    vi.stubGlobal('localStorage', origLocal);
  });

  it('never hijacks normal region search words like sinnoh or hisui', () => {
    expect(SINNOH_SPARK_WORDS.has('sinnoh')).toBe(false);
    expect(SINNOH_SPARK_WORDS.has('hisui')).toBe(false);
    expect(SINNOH_SPARK_WORDS.has('explorakit')).toBe(true);
    expect(SINNOH_SPARK_WORDS.has('chainerouge')).toBe(true);
    expect(SINNOH_SPARK_WORDS.has('cynthia')).toBe(true);
    expect(SINNOH_SPARK_WORDS.has('mondedistorsion')).toBe(true);
  });

  it('progresses cleanly: Underground -> 3 Lakes (Red Chain) -> Distortion World -> Cynthia -> Spear Pillar Epilogue', () => {
    expect(startSinnohQuest()).toBe('started');
    expect(getSinnohQuest()).toEqual({ stage: SINNOH_DIG_STAGE, mysteries: [] });

    // Cannot skip ahead before Act I is excavated.
    expect(solveSinnohMystery('uxie')).toBe('none');
    expect(completeDistortionWorld()).toBe('none');
    expect(completeCynthiaBattle()).toBe('none');
    expect(completeSinnohEpilogue()).toBe('none');

    // Act I: 1 single excavation advances to Act II (3 Lakes).
    expect(completeSinnohDig()).toBe('advanced');
    expect(completeSinnohDig()).toBe('already');
    expect(getSinnohQuest()).toEqual({ stage: SINNOH_LAKES_STAGE, mysteries: [] });

    // Act II: Awaken Uxie, Mesprit & Azelf in any order -> forges Red Chain -> opens Act III (Distortion World).
    expect(solveSinnohMystery('uxie')).toBe('solved');
    expect(solveSinnohMystery('uxie')).toBe('already');
    expect(solveSinnohMystery('mesprit')).toBe('solved');
    expect(solveSinnohMystery('azelf')).toBe('act_complete');
    expect(getSinnohQuest()).toEqual({ stage: SINNOH_DISTORTION_STAGE, mysteries: [...SINNOH_MYSTERIES] });

    // Act III: Clear Distortion World & face Giratina -> opens Act IV (Champion Cynthia).
    expect(completeDistortionWorld()).toBe('advanced');
    expect(getSinnohQuest().stage).toBe(SINNOH_CYNTHIA_STAGE);

    // Act IV: Defeat Champion Cynthia -> receives Azure Flute -> opens Epilogue (Spear Pillar).
    expect(completeCynthiaBattle()).toBe('advanced');
    expect(getSinnohQuest().stage).toBe(SINNOH_EPILOGUE_STAGE);

    // Epilogue: Play Azure Flute at Spear Pillar -> Hall of Origin & Arceus -> Done!
    expect(completeSinnohEpilogue()).toBe('completed');
    expect(getSinnohQuest().stage).toBe(SINNOH_DONE_STAGE);
  });

  it('honours admin server resetAt and wipes local quest progress', () => {
    startSinnohQuest();
    completeSinnohDig();
    solveSinnohMystery('uxie');
    adoptSinnohServerForTests({ stage: 0, mysteries: [], resetAt: '2026-12-21T02:00:00Z' });
    expect(getSinnohQuest()).toEqual({ stage: 0, mysteries: [] });
  });
});
