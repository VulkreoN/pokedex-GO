import { describe, expect, it } from 'vitest';
import { fallbackBonusIcon, resolveBonusIcon } from './bonusIcons.js';

describe('bonus icon resolution', () => {
  it('infers official icons for GO Transporter Energy, Stardust, and Evolution/Catch XP bonuses', () => {
    expect(fallbackBonusIcon('7× Énergie Transporteur GO par heure (Pokémon HOME)')).toBe('/icons/transporter-icon.png');
    expect(fallbackBonusIcon('7× GO Transporter Energy per hour')).toBe('/icons/transporter-icon.png');
    expect(fallbackBonusIcon('2× Catch Stardust')).toBe('/icons/stardust-icon.png');
    expect(fallbackBonusIcon("2× Poussières d'Étoile de capture")).toBe('/icons/stardust-icon.png');
    expect(fallbackBonusIcon('2× Poussières Étoile de capture')).toBe('/icons/stardust-icon.png');
    expect(fallbackBonusIcon('2× Evolution XP')).toBe('/icons/xp-icon.png');
    expect(fallbackBonusIcon("2× PX d'évolution")).toBe('/icons/xp-icon.png');
    expect(fallbackBonusIcon('+3 000 PX par Raid')).toBe('/icons/xp-icon.png');
    expect(fallbackBonusIcon('2× Transfer Candy')).toBe('/icons/candy-icon.png');
    expect(fallbackBonusIcon('2× Bonbons de transfert')).toBe('/icons/candy-icon.png');
    expect(fallbackBonusIcon('2× Catch Candy')).toBe('/icons/candy-icon.png');
    expect(fallbackBonusIcon('2× Bonbons de capture')).toBe('/icons/candy-icon.png');
    expect(fallbackBonusIcon('2× Bonbons lors de la capture')).toBe('/icons/candy-icon.png');
    expect(fallbackBonusIcon('2× chance for Trainers level 31 and up to receive Candy XL')).toBe('/icons/candy-xl-icon.png');
    expect(fallbackBonusIcon('2× chances de recevoir des Bonbons L lors de la capture')).toBe('/icons/candy-xl-icon.png');
    expect(fallbackBonusIcon('Rare Candy ×3')).toBe('/icons/rare-candy-icon.png');
    expect(fallbackBonusIcon('Super Bonbon ×3')).toBe('/icons/rare-candy-icon.png');
    expect(fallbackBonusIcon('1/2 Hatch Distance')).toBe('/icons/egg-icon.png');
  });

  it('keeps explicit LeekDuck icons and falls back cleanly when missing or generic', () => {
    expect(resolveBonusIcon('https://cdn.leekduck.com/assets/img/icons/candy.png', '2× Catch Candy')).toBe(
      'https://cdn.leekduck.com/assets/img/icons/candy.png',
    );
    expect(resolveBonusIcon(undefined, '2× Transfer Candy')).toBe('/icons/candy-icon.png');
    expect(resolveBonusIcon(undefined, '2× Evolution XP')).toBe('/icons/xp-icon.png');
    expect(resolveBonusIcon('https://cdn.leekduck.com/assets/img/icons/default.png', '2× Catch Stardust')).toBe(
      '/icons/stardust-icon.png',
    );
  });
});
