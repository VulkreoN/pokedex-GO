import { describe, expect, it } from 'vitest';
import { readSlots, writeSlots } from './pvpSlotsUrl.js';

describe('PvP roster slots in the URL', () => {
  it('round-trips moves, IVs, level and shadow flags', () => {
    const slots = [
      { key: '184', shadow: false, moves: ['BUBBLE', 'ICE_BEAM', 'PLAY_ROUGH'], iv: { atk: 0, def: 15, sta: 13 }, level: 41.5 },
      null,
      { key: '227', shadow: true },
    ];
    const n = new URLSearchParams();
    writeSlots(n, 'ta', slots);
    expect(readSlots(n, 'ta', 3)).toEqual([
      { key: '184', shadow: false, moves: ['BUBBLE', 'ICE_BEAM', 'PLAY_ROUGH'], iv: { atk: 0, def: 15, sta: 13 }, level: 41.5 },
      null,
      { key: '227', shadow: true },
    ]);
  });

  it('keeps old links working and drops parameters nobody needs', () => {
    const old = new URLSearchParams('ta=184,227&tash=0,1');
    expect(readSlots(old, 'ta', 3)).toEqual([{ key: '184', shadow: false }, { key: '227', shadow: true }, null]);
    const n = new URLSearchParams('tam=A+B&taiv=1-2-3');
    writeSlots(n, 'ta', [{ key: '184' }]);
    expect(n.toString()).toBe('ta=184');
  });

  it('keeps a Mega form (GBL Mega Edition) and ignores anything that is not one', () => {
    const n = new URLSearchParams();
    writeSlots(n, 'ta', [{ key: '6', mega: 'charizard_mega_y', moves: ['FIRE_SPIN', 'BLAST_BURN', 'DRAGON_CLAW'] }, { key: '184' }]);
    expect(n.get('tamg')).toBe('charizard_mega_y,');
    expect(readSlots(n, 'ta', 2)[0]).toMatchObject({ key: '6', mega: 'charizard_mega_y' });
    expect(readSlots(new URLSearchParams('ta=6&tamg=charizard'), 'ta', 1)[0]).not.toHaveProperty('mega');
  });

  it('ignores malformed IVs and moves', () => {
    const n = new URLSearchParams('ta=184&taiv=16-0-0&tam=bubble+x');
    expect(readSlots(n, 'ta', 1)).toEqual([{ key: '184', shadow: false }]);
  });
});
