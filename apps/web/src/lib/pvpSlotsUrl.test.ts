import { describe, expect, it } from 'vitest';
import type { PvpokeSpecies } from '@mydexpogo/shared';
import { readSlots, writeSlots } from './pvpSlotsUrl.js';
import { resolveSpeciesMoves } from './pvpoke.js';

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

  it('keeps a Mega or Primal form (GBL Mega Edition) and ignores anything that is not one', () => {
    const n = new URLSearchParams();
    writeSlots(n, 'ta', [
      { key: '6', mega: 'charizard_mega_y', moves: ['FIRE_SPIN', 'BLAST_BURN', 'DRAGON_CLAW'] },
      { key: '383', mega: 'groudon_primal', iv: { atk: 15, def: 15, sta: 15 }, level: 52 },
      { key: '184' },
    ]);
    expect(n.get('tamg')).toBe('charizard_mega_y,groudon_primal,');
    expect(readSlots(n, 'ta', 3)[0]).toMatchObject({ key: '6', mega: 'charizard_mega_y' });
    expect(readSlots(n, 'ta', 3)[1]).toMatchObject({ key: '383', mega: 'groudon_primal', level: 52 });
    expect(readSlots(new URLSearchParams('ta=6&tamg=charizard'), 'ta', 1)[0]).not.toHaveProperty('mega');
  });

  it('ignores malformed IVs and moves', () => {
    const n = new URLSearchParams('ta=184&taiv=16-0-0&tam=bubble+x');
    expect(readSlots(n, 'ta', 1)).toEqual([{ key: '184', shadow: false }]);
  });
});

describe('resolveSpeciesMoves (Mega 3rd charged move sanitization)', () => {
  const baseCharizard: PvpokeSpecies = {
    dex: 6,
    speciesId: 'charizard',
    speciesName: 'Charizard',
    baseStats: { atk: 223, def: 173, hp: 186 },
    types: ['fire', 'flying'],
    fastMoves: ['FIRE_SPIN', 'WING_ATTACK'],
    chargedMoves: ['BLAST_BURN', 'DRAGON_CLAW', 'OVERHEAT'],
  };
  const megaCharizardY: PvpokeSpecies = {
    ...baseCharizard,
    speciesId: 'charizard_mega_y',
    speciesName: 'Charizard (Mega Y)',
    tags: ['mega'],
    extraChargedMoves: ['BLAST_BURN_PLUS'],
  };

  it('keeps the 3rd Mega "+" charged move on a Mega species', () => {
    expect(
      resolveSpeciesMoves(
        megaCharizardY,
        ['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW', 'BLAST_BURN_PLUS'],
        undefined,
      ),
    ).toEqual(['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW', 'BLAST_BURN_PLUS']);
  });

  it('drops the 3rd charged move and any Mega "+" move when unchecked back to base form', () => {
    expect(
      resolveSpeciesMoves(
        baseCharizard,
        ['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW', 'BLAST_BURN_PLUS'],
        undefined,
      ),
    ).toEqual(['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW']);

    expect(
      resolveSpeciesMoves(
        baseCharizard,
        ['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW', 'OVERHEAT'],
        undefined,
      ),
    ).toEqual(['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW']);

    expect(
      resolveSpeciesMoves(
        baseCharizard,
        ['WING_ATTACK', 'BLAST_BURN_PLUS'],
        ['FIRE_SPIN', 'BLAST_BURN', 'DRAGON_CLAW'],
      ),
    ).toEqual(['WING_ATTACK', 'BLAST_BURN', 'DRAGON_CLAW']);
  });
});
