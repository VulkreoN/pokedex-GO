import { describe, expect, it } from 'vitest';
import { hasPerFormCriesOnly, showdownId, variantCryId } from './cry.js';

const sp = (dex: number, en: string) => ({ dex, name: { en } });

describe('Pokémon form & Mega cries', () => {
  it('normalizes species names for Showdown audio URLs', () => {
    expect(showdownId('Mr. Mime')).toBe('mrmime');
    expect(showdownId('Nidoran♀')).toBe('nidoranf');
    expect(showdownId('Nidoran♂')).toBe('nidoranm');
    expect(showdownId('Flabébé')).toBe('flabebe');
  });

  it('maps Mega, Mega X/Y/Z, Tatsugiri Mega, and Primal forms to their Showdown cry stems', () => {
    expect(variantCryId(sp(3, 'Venusaur'), { kind: 'mega', form: 'MEGA' })).toBe('venusaur-mega');
    expect(variantCryId(sp(6, 'Charizard'), { kind: 'mega', form: 'MEGA_X' })).toBe('charizard-megax');
    expect(variantCryId(sp(6, 'Charizard'), { kind: 'mega', form: 'MEGA_Y' })).toBe('charizard-megay');
    expect(variantCryId(sp(359, 'Absol'), { kind: 'mega', form: 'MEGA_Z' })).toBe('absol-megaz');
    expect(variantCryId(sp(382, 'Kyogre'), { kind: 'mega', form: 'PRIMAL' })).toBe('kyogre-primal');
    expect(variantCryId(sp(383, 'Groudon'), { kind: 'mega', form: 'PRIMAL' })).toBe('groudon-primal');
    expect(variantCryId(sp(978, 'Tatsugiri'), { kind: 'mega', form: 'MEGA_DROOPY' })).toBe('tatsugiri-mega');
    expect(variantCryId(sp(718, 'Zygarde'), { kind: 'mega', form: 'MEGA' })).toBeNull();
  });

  it('maps verified alternate forms, Galarian Slowpoke, and female-distinct cries', () => {
    expect(variantCryId(sp(79, 'Slowpoke'), { kind: 'regional', form: 'GALARIAN' })).toBe('slowpoke-galar');
    expect(variantCryId(sp(492, 'Shaymin'), { kind: 'form', form: 'SKY' })).toBe('shaymin-sky');
    expect(variantCryId(sp(641, 'Tornadus'), { kind: 'form', form: 'THERIAN' })).toBe('tornadus-therian');
    expect(variantCryId(sp(646, 'Kyurem'), { kind: 'form', form: 'BLACK' })).toBe('kyurem-black');
    expect(variantCryId(sp(646, 'Kyurem'), { kind: 'form', form: 'WHITE' })).toBe('kyurem-white');
    expect(variantCryId(sp(670, 'Floette'), { kind: 'form', form: 'ETERNAL' })).toBe('floette-eternal');
    expect(variantCryId(sp(670, 'Floette'), { kind: 'mega', form: 'MEGA' })).toBe('floette-mega');
    expect(variantCryId(sp(710, 'Pumpkaboo'), { kind: 'form', form: 'SUPER' })).toBe('pumpkaboo-super');
    expect(variantCryId(sp(718, 'Zygarde'), { kind: 'form', form: 'TEN_PERCENT' })).toBe('zygarde-10');
    expect(variantCryId(sp(718, 'Zygarde'), { kind: 'form', form: 'COMPLETE_TEN_PERCENT' })).toBe('zygarde-10');
    expect(variantCryId(sp(718, 'Zygarde'), { kind: 'form', form: 'COMPLETE' })).toBe('zygarde-complete');
    expect(variantCryId(sp(720, 'Hoopa'), { kind: 'form', form: 'UNBOUND' })).toBe('hoopa-unbound');
    expect(variantCryId(sp(741, 'Oricorio'), { kind: 'form', form: 'POMPOM' })).toBe('oricorio-pompom');
    expect(variantCryId(sp(745, 'Lycanroc'), { kind: 'form', form: 'DUSK' })).toBe('lycanroc-dusk');
    expect(variantCryId(sp(800, 'Necrozma'), { kind: 'form', form: 'DUSK_MANE' })).toBe('necrozma-duskmane');
    expect(variantCryId(sp(849, 'Toxtricity'), { kind: 'form', form: 'LOW_KEY' })).toBe('toxtricity-lowkey');
    expect(variantCryId(sp(876, 'Indeedee'), { kind: 'form', form: 'FEMALE' })).toBe('indeedee-f');
    expect(variantCryId(sp(888, 'Zacian'), { kind: 'form', form: 'CROWNED_SWORD' })).toBe('zacian-crowned');
    expect(variantCryId(sp(892, 'Urshifu'), { kind: 'form', form: 'RAPID_STRIKE' })).toBe('urshifu-rapidstrike');
    expect(variantCryId(sp(916, 'Oinkologne'), { kind: 'form', form: 'FEMALE' })).toBe('oinkologne-f');
    expect(variantCryId(sp(925, 'Maushold'), { kind: 'form', form: 'FAMILY_OF_FOUR' })).toBe('maushold-four');
    expect(variantCryId(sp(978, 'Tatsugiri'), { kind: 'form', form: 'STRETCHY' })).toBe('tatsugiri-stretchy');
  });

  it('maps Gigantamax forms to bundled HOME MP3 cries and Eternamax to Showdown (never regular Dynamax/base)', () => {
    expect(variantCryId(sp(6, 'Charizard'), { kind: 'gmax', form: 'GIGANTAMAX' })).toBe('/sounds/gmax/6.mp3');
    expect(variantCryId(sp(25, 'Pikachu'), { kind: 'gmax', form: 'GIGANTAMAX' })).toBe('/sounds/gmax/25.mp3');
    expect(variantCryId(sp(133, 'Eevee'), { kind: 'gmax', form: 'GIGANTAMAX' })).toBe('/sounds/gmax/133.mp3');
    expect(variantCryId(sp(818, 'Inteleon'), { kind: 'gmax', form: 'GIGANTAMAX' })).toBe('/sounds/gmax/818.mp3');
    expect(variantCryId(sp(892, 'Urshifu'), { kind: 'gmax', form: 'GIGANTAMAX' })).toBe('/sounds/gmax/892.mp3');
    expect(variantCryId(sp(892, 'Urshifu'), { kind: 'gmax', form: 'GIGANTAMAX_RAPID_STRIKE' })).toBe('/sounds/gmax/892-rapid.mp3');
    // Production manager-reclassified Urshifu Gmax forms (BREAD_DOUGH_MODE / BREAD_DOUGH_MODE_2 with FR style labels)
    expect(variantCryId(sp(892, 'Urshifu'), { kind: 'gmax', form: 'BREAD_DOUGH_MODE', label: { en: 'Rapid Strike Style', fr: 'Style Mille Poings' } })).toBe('/sounds/gmax/892-rapid.mp3');
    expect(variantCryId(sp(892, 'Urshifu'), { kind: 'gmax', form: 'BREAD_DOUGH_MODE_2', label: { en: 'Single Strike Style', fr: 'Style Poing Final' } })).toBe('/sounds/gmax/892.mp3');
    expect(variantCryId(sp(890, 'Eternatus'), { kind: 'gmax', form: 'ETERNAMAX' })).toBe('eternatus-eternamax');
  });

  it('returns null for forms that share the base species cry', () => {
    expect(variantCryId(sp(25, 'Pikachu'), { kind: 'base', form: null })).toBeNull();
    expect(variantCryId(sp(26, 'Raichu'), { kind: 'regional', form: 'ALOLA' })).toBeNull();
    expect(variantCryId(sp(492, 'Shaymin'), { kind: 'form', form: 'LAND' })).toBeNull();
    expect(variantCryId(sp(710, 'Pumpkaboo'), { kind: 'form', form: 'AVERAGE' })).toBeNull();
    expect(variantCryId(sp(493, 'Arceus'), { kind: 'form', form: 'FIRE' })).toBeNull();
  });

  it('moves the cry button under each form for multi-form species without a base variant when forms have distinct cries', () => {
    expect(hasPerFormCriesOnly(sp(670, 'Floette'), [
      { kind: 'form', form: 'RED' },
      { kind: 'form', form: 'BLUE' },
      { kind: 'form', form: 'ETERNAL' },
      { kind: 'mega', form: 'MEGA' },
    ])).toBe(true);

    expect(hasPerFormCriesOnly(sp(741, 'Oricorio'), [
      { kind: 'form', form: 'BAILE' },
      { kind: 'form', form: 'PAU' },
      { kind: 'form', form: 'POMPOM' },
      { kind: 'form', form: 'SENSU' },
    ])).toBe(true);

    expect(hasPerFormCriesOnly(sp(892, 'Urshifu'), [
      { kind: 'form', form: 'SINGLE_STRIKE' },
      { kind: 'form', form: 'RAPID_STRIKE' },
      { kind: 'gmax', form: 'BREAD_DOUGH_MODE' },
    ])).toBe(true);

    // Manager-hidden base variant (e.g. Shaymin with only Land + Sky forms)
    expect(hasPerFormCriesOnly(sp(492, 'Shaymin'), [
      { kind: 'form', form: 'LAND' },
      { kind: 'form', form: 'SKY' },
    ])).toBe(true);

    // Species with a base variant keep the top cry button
    expect(hasPerFormCriesOnly(sp(492, 'Shaymin'), [
      { kind: 'base', form: null },
      { kind: 'form', form: 'LAND' },
      { kind: 'form', form: 'SKY' },
    ])).toBe(false);

    // Species without a base variant whose forms all share the exact same cry keep the single top button
    expect(hasPerFormCriesOnly(sp(201, 'Unown'), [
      { kind: 'form', form: 'UNOWN_A' },
      { kind: 'form', form: 'UNOWN_B' },
    ])).toBe(false);
    expect(hasPerFormCriesOnly(sp(666, 'Vivillon'), [
      { kind: 'form', form: 'MEADOW' },
      { kind: 'form', form: 'POLAR' },
    ])).toBe(false);
  });
});
