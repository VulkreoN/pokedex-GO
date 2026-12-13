import { describe, expect, it } from 'vitest';
import type { Variant } from '@mydexpogo/shared';
import { battleFormImageFiles, battleFormVariant } from './pvpForms.js';

const mkVariant = (dex: number, img: string): Variant => ({
  key: `${dex}`,
  dex,
  form: null,
  costume: null,
  gender: null,
  kind: 'base',
  label: null,
  img,
  hasShiny: true,
  datamined: false,
  inGameMaster: true,
});

describe('battleFormVariant', () => {
  it('swaps live battle form sprites for Aegislash, Morpeko, Mimikyu, Cramorant, and Minior Meteor', () => {
    const aegi = mkVariant(681, 'pm681.fSHIELD.icon.png');
    expect(battleFormVariant(aegi, 'aegislash_blade')?.img).toBe('pm681.fBLADE.icon.png');
    expect(battleFormVariant(aegi, 'aegislash_shield')?.img).toBe('pm681.fSHIELD.icon.png');

    const morpeko = mkVariant(877, 'pm877.fFULL_BELLY.icon.png');
    expect(battleFormVariant(morpeko, 'morpeko_hangry')?.img).toBe('pm877.fHANGRY.icon.png');

    const mimikyu = mkVariant(778, 'pm778.fDISGUISED.icon.png');
    expect(battleFormVariant(mimikyu, 'mimikyu_busted')?.img).toBe('pm778.fBUSTED.icon.png');

    const cramorant = mkVariant(845, 'pm845.icon.png');
    expect(battleFormVariant(cramorant, 'cramorant_gulping')?.img).toBe('pm845.fGULPING.icon.png');
    expect(battleFormVariant(cramorant, 'cramorant_gorging')?.img).toBe('pm845.fGORGING.icon.png');

    // Minior starts in Meteor shell, then reveals the user's chosen Core color sprite on Shields Down.
    const miniorBlue = mkVariant(774, 'pm774.fBLUE.icon.png');
    expect(battleFormVariant(miniorBlue, 'minior_meteor')?.img).toBe('pm774.fMETEOR.icon.png');
    expect(battleFormVariant(miniorBlue, 'minior_core')?.img).toBe('pm774.fBLUE.icon.png');
  });

  it('lists alternate battle form image files for preloading', () => {
    const files = battleFormImageFiles({ aegislash_shield: {}, aegislash_blade: {}, unknown_form: {} });
    expect(files).toEqual(['pm681.fSHIELD.icon.png', 'pm681.fBLADE.icon.png']);
  });
});
