import { describe, expect, it } from 'vitest';
import { selectUnseenChangelog, showsInBanner, type ChangelogEntry } from './changelog.js';

const feat = (id: string, banner?: boolean): ChangelogEntry => ({
  id,
  version: id,
  date: '2026-12-03',
  fr: ['Nouveauté'],
  en: ['New feature'],
  ...(banner !== undefined ? { banner } : {}),
});

const fixOnly = (id: string, banner?: boolean): ChangelogEntry => ({
  id,
  version: id,
  date: '2026-12-02',
  fr: [],
  en: [],
  fixes: { fr: ['Correctif'], en: ['Fix'] },
  ...(banner !== undefined ? { banner } : {}),
});

describe('changelog banner rules', () => {
  it('defaults banner to true for feature entries and false for fix-only entries, with explicit override', () => {
    expect(showsInBanner(feat('1.8'))).toBe(true);
    expect(showsInBanner(feat('1.8', false))).toBe(false);
    expect(showsInBanner(fixOnly('1.7.11'))).toBe(false);
    expect(showsInBanner(fixOnly('1.7.11', true))).toBe(true);
  });

  it('keeps fix-only updates silent in the startup banner unless banner: true or paired with a feature update', () => {
    const silentTop = [fixOnly('1.8.1'), feat('1.8'), feat('1.7')];
    expect(selectUnseenChangelog(silentTop, '1.8')).toEqual([]);
    expect(selectUnseenChangelog(silentTop, '1.7').map((e) => e.id)).toEqual(['1.8.1', '1.8']);
    expect(selectUnseenChangelog(silentTop, null).map((e) => e.id)).toEqual(['1.8']);

    const loudFix = [fixOnly('1.8.1', true), feat('1.8')];
    expect(selectUnseenChangelog(loudFix, '1.8').map((e) => e.id)).toEqual(['1.8.1']);

    const mutedFeat = [feat('1.8', false), feat('1.7')];
    expect(selectUnseenChangelog(mutedFeat, '1.7')).toEqual([]);
  });
});
