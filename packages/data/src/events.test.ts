import { describe, expect, it } from 'vitest';
import { mergeEvents, type ArchivedEvent, type LiveEvent } from './events.js';

const live = (start: string | null, end: string | null): LiveEvent =>
  ({ eventID: 'clefable-day', name: 'Clefable Super Mega Raid Day', eventType: 'raid-day', heading: 'Raid Day', link: 'https://x', image: 'https://y', start, end }) as LiveEvent;

describe('event archive', () => {
  it('keeps the dates it knew when the feed drops them', () => {
    const first = mergeEvents([], [live('2026-11-28T14:00:00.000', '2026-11-28T17:00:00.000')], '2026-11-20T00:00:00Z').all;
    const after = mergeEvents(first as ArchivedEvent[], [live(null, null)], '2026-11-30T00:00:00Z').all[0]!;
    expect([after.start, after.end]).toEqual(['2026-11-28T14:00:00.000', '2026-11-28T17:00:00.000']);
    expect(after.firstSeen).toBe('2026-11-20T00:00:00Z');
  });
});
