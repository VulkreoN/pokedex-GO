import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/index.js', () => ({ db: {}, schema: {} }));
vi.mock('../data/service.js', () => ({ dataService: {} }));

const { longestStreak } = await import('./secretMedals.js');

describe('longestStreak', () => {
  it('finds the best run of days in a row', () => {
    expect(longestStreak([])).toBe(0);
    expect(longestStreak(['2026-11-01'])).toBe(1);
    expect(longestStreak(['2026-11-03', '2026-11-01', '2026-11-02', '2026-11-05', '2026-11-06'])).toBe(3);
  });

  it('runs across months and ignores duplicates', () => {
    expect(longestStreak(['2026-10-31', '2026-11-01', '2026-11-01', '2026-11-02'])).toBe(3);
  });
});
