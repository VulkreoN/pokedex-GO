import { describe, expect, it } from 'vitest';
import { pushWanted } from './types.js';

describe('which notifications are pushed', () => {
  it('everything by default but staff alerts, which an admin switches on', () => {
    expect(pushWanted({}, 'raid')).toBe(true);
    expect(pushWanted(undefined, 'friend_request')).toBe(true);
    expect(pushWanted({}, 'admin')).toBe(false);
    expect(pushWanted({ admin: true }, 'admin')).toBe(true);
    expect(pushWanted({ raid: false }, 'raid')).toBe(false);
  });
});
