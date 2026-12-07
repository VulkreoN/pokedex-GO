import { describe, expect, it } from 'vitest';
import { JOHTO_GUARDIAN_META, JOHTO_GUARDIAN_PREFS, resolveJohtoGuardian, teamIconPalette } from './team.js';

describe('Johto Legends guardians', () => {
  it('maps the 6 nav tabs 1:1 with Gold & Silver framing Thunder -> Fire -> Rain', () => {
    expect(JOHTO_GUARDIAN_PREFS).toEqual(['auto', 'hooh', 'raikou', 'entei', 'suicune', 'celebi', 'lugia']);
    expect(resolveJohtoGuardian('/dex', 'auto')).toBe('hooh');
    expect(resolveJohtoGuardian('/lists', 'auto')).toBe('raikou');
    expect(resolveJohtoGuardian('/s/abc', 'auto')).toBe('raikou');
    expect(resolveJohtoGuardian('/game', 'auto')).toBe('entei');
    expect(resolveJohtoGuardian('/pvp', 'auto')).toBe('suicune');
    expect(resolveJohtoGuardian('/pvp/team', 'auto')).toBe('suicune');
    expect(resolveJohtoGuardian('/friends', 'auto')).toBe('celebi');
    expect(resolveJohtoGuardian('/friends/42', 'auto')).toBe('celebi');
    expect(resolveJohtoGuardian('/me', 'auto')).toBe('lugia');
    expect(resolveJohtoGuardian('/about', 'auto')).toBe('lugia');
    expect(resolveJohtoGuardian('/admin', 'auto')).toBe('lugia');
  });

  it('resonates key Johto, Burned Tower & Kimono species pages automatically', () => {
    expect(resolveJohtoGuardian('/dex/250', 'auto')).toBe('hooh');
    expect(resolveJohtoGuardian('/dex/249', 'auto')).toBe('lugia');
    expect(resolveJohtoGuardian('/dex/243', 'auto')).toBe('raikou');
    expect(resolveJohtoGuardian('/dex/135', 'auto')).toBe('raikou');
    expect(resolveJohtoGuardian('/dex/244', 'auto')).toBe('entei');
    expect(resolveJohtoGuardian('/dex/136', 'auto')).toBe('entei');
    expect(resolveJohtoGuardian('/dex/245', 'auto')).toBe('suicune');
    expect(resolveJohtoGuardian('/dex/134', 'auto')).toBe('suicune');
    expect(resolveJohtoGuardian('/dex/251', 'auto')).toBe('celebi');
    expect(resolveJohtoGuardian('/dex/196', 'auto')).toBe('hooh');
    expect(resolveJohtoGuardian('/dex/197', 'auto')).toBe('lugia');
    expect(resolveJohtoGuardian('/dex/25', 'auto')).toBe('hooh');
  });

  it('honours manual guardian lock and gives each guardian a distinct icon palette', () => {
    expect(resolveJohtoGuardian('/pvp', 'lugia')).toBe('lugia');
    expect(resolveJohtoGuardian('/dex/243', 'celebi')).toBe('celebi');
    const paths = ['/dex', '/lists', '/game', '/pvp', '/friends', '/me'];
    const tops = new Set(paths.map((p) => teamIconPalette('hooh', false, p).top));
    expect(tops.size).toBe(6);
    expect(Object.keys(JOHTO_GUARDIAN_META)).toHaveLength(6);
  });
});
