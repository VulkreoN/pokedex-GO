import { describe, expect, it } from 'vitest';
import { makeTagRules } from './tagRules.js';

const rules = makeTagRules([
  { dex: 1, released: true, shadow: true, dynamax: true }, // Bulbasaur: Shadow and Dynamax
  { dex: 25, released: true }, // Pikachu: neither
  { dex: 151, released: true, tradable: false }, // Mew: never traded
]);
const base = (dex: number) => ({ dex, kind: 'base' as const });

describe('game tags only where the game allows them', () => {
  it('Lucky needs a trade, Shadow / Purified a Shadow, Dynamax a Max Pokémon', () => {
    expect(rules.possible('lucky', base(151))).toBe(false);
    expect(rules.possible('lucky', base(25))).toBe(true);
    expect(rules.possible('shadow', base(25))).toBe(false);
    expect(rules.possible('purified', base(1))).toBe(true);
    expect(rules.possible('dynamax', base(25))).toBe(false);
    expect(rules.possible('dynamax', base(1))).toBe(true);
    expect(rules.possible('shadow', { dex: 1, kind: 'costume' })).toBe(false);
    expect(rules.possible('shadow', { dex: 25, kind: 'form', shadow: true })).toBe(true);
  });
  it('the rest goes anywhere, and an impossible tag is left out of a combination', () => {
    expect(rules.possible('hundo', base(151))).toBe(true);
    expect(rules.possible('c:Échange', base(151))).toBe(true);
    expect(rules.clean('hundo+lucky+xxl', base(151))).toBe(rules.clean('hundo+xxl', base(151)));
    expect(rules.clean('shadow', base(25))).toBe('');
  });
  it('a dataset without the flags allows everything', () => {
    const old = makeTagRules([{ dex: 25, released: true }]);
    expect(old.possible('shadow', base(25))).toBe(true);
    expect(old.possible('dynamax', base(25))).toBe(true);
  });
});
