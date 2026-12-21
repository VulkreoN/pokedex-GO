import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  POKETCH_COLORS,
  SINNOH_POLES,
  TEAM_META,
  accessibleTeams,
  ensureRandomTeamForSession,
  favoriteTeams,
  getPoketchColor,
  getSinnohPole,
  getSinnohPolePref,
  getTeam,
  isPoketchVisible,
  isRandomTeamMode,
  pickRandomFromPool,
  resolveSinnohPole,
  rollRandomFavoriteTeam,
  setPoketchColor,
  setPoketchVisible,
  setRandomTeamMode,
  setSinnohPole,
  setSinnohPolePref,
  setTeam,
  teamIconPalette,
  toggleFavoriteTeam,
  unlockTeam,
} from './team.js';

describe('Sinnoh Legends DPPt 5-pole theme & Pokémontre state', () => {
  const local = new Map<string, string>();
  const origLocal = globalThis.localStorage;
  const origDoc = globalThis.document;

  beforeEach(() => {
    local.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => local.get(k) ?? null,
      setItem: (k: string, v: string) => void local.set(k, v),
      removeItem: (k: string) => void local.delete(k),
    });
    vi.stubGlobal('document', {
      documentElement: {
        dataset: {} as Record<string, string>,
        classList: { contains: () => false },
      },
      querySelector: () => ({ setAttribute: () => {}, href: '' }),
      head: { appendChild: () => ({ setAttribute: () => {} }) },
    });
  });

  afterEach(() => {
    vi.stubGlobal('localStorage', origLocal);
    vi.stubGlobal('document', origDoc);
  });

  it('switches cleanly across all 5 Gen 4 poles and syncs data-sinnoh-pole + icon palettes', () => {
    expect(TEAM_META.sinnoh.lightBar).toBe('#142b64');
    expect(SINNOH_POLES).toEqual(['creation', 'distortion', 'eclipse', 'aura', 'lakes']);
    expect(getSinnohPole()).toBe('creation');

    setTeam('sinnoh');
    expect(document.documentElement.dataset.sinnohPole).toBe('creation');

    setSinnohPole('eclipse');
    expect(getSinnohPole()).toBe('eclipse');
    expect(document.documentElement.dataset.sinnohPole).toBe('eclipse');
    // Eclipse Light = Cresselia rose/jade, Dark = Darkrai crimson/ice
    expect(teamIconPalette('sinnoh', false).top).not.toBe(teamIconPalette('sinnoh', true).top);

    setSinnohPole('lakes');
    expect(getSinnohPole()).toBe('lakes');
    expect(document.documentElement.dataset.sinnohPole).toBe('lakes');
    expect(teamIconPalette('sinnoh', false).top).toBe('#0ea5e9');
    expect(teamIconPalette('sinnoh', true).sparkle).toBe('#f472b6');

    // Legacy 'snowpoint' localStorage preference migrates cleanly to 'lakes'
    local.set('sinnoh-pole', 'snowpoint');
    expect(getSinnohPolePref()).toBe('lakes');

    setSinnohPole('distortion');
    expect(teamIconPalette('sinnoh', true).top).toBe('#be123c');

    expect(isPoketchVisible()).toBe(true);
    setPoketchVisible(false);
    expect(isPoketchVisible()).toBe(false);
    setPoketchVisible(true);
    expect(isPoketchVisible()).toBe(true);

    // Auto mode shifts by tab & iconic Gen 4 species across all 5 poles
    setSinnohPolePref('auto');
    expect(getSinnohPolePref()).toBe('auto');
    expect(resolveSinnohPole('/lists', 'auto')).toBe('lakes');
    expect(resolveSinnohPole('/game', 'auto')).toBe('distortion');
    expect(resolveSinnohPole('/pvp', 'auto')).toBe('aura');
    expect(resolveSinnohPole('/friends', 'auto')).toBe('eclipse');
    expect(resolveSinnohPole('/me', 'auto')).toBe('eclipse');
    expect(resolveSinnohPole('/dex/487', 'auto')).toBe('distortion');
    expect(resolveSinnohPole('/dex/491', 'auto')).toBe('eclipse');
    expect(resolveSinnohPole('/dex/445', 'auto')).toBe('aura');
    expect(resolveSinnohPole('/dex/480', 'auto')).toBe('lakes');
    expect(resolveSinnohPole('/dex/481', 'auto')).toBe('lakes');
    expect(resolveSinnohPole('/dex/482', 'auto')).toBe('lakes');

    // Pokétch LCD color persistence
    expect(POKETCH_COLORS).toHaveLength(8);
    expect(getPoketchColor()).toBe('green');
    setPoketchColor('cyan');
    expect(getPoketchColor()).toBe('cyan');
  });
});

describe('Favorite themes & random-on-open mode', () => {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const origLocal = globalThis.localStorage;
  const origSession = globalThis.sessionStorage;
  const origDoc = globalThis.document;

  beforeEach(() => {
    local.clear();
    session.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => local.get(k) ?? null,
      setItem: (k: string, v: string) => void local.set(k, v),
      removeItem: (k: string) => void local.delete(k),
    });
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => void session.set(k, v),
      removeItem: (k: string) => void session.delete(k),
    });
    vi.stubGlobal('document', {
      documentElement: {
        dataset: {} as Record<string, string>,
        classList: { contains: () => false },
      },
      querySelector: () => ({ setAttribute: () => {}, href: '' }),
      head: { appendChild: () => ({ setAttribute: () => {} }) },
    });
  });

  afterEach(() => {
    vi.stubGlobal('localStorage', origLocal);
    vi.stubGlobal('sessionStorage', origSession);
    vi.stubGlobal('document', origDoc);
  });

  it('stars and un-stars accessible themes and hides locked secret themes from pool', () => {
    expect(toggleFavoriteTeam('mystic')).toBe(true);
    expect(toggleFavoriteTeam('valor')).toBe(true);
    expect(toggleFavoriteTeam('sinnoh')).toBe(true);
    expect(favoriteTeams(false)).toEqual(['mystic', 'valor']);
    unlockTeam('sinnoh');
    expect(favoriteTeams(false)).toEqual(['mystic', 'valor', 'sinnoh']);
    expect(toggleFavoriteTeam('valor')).toBe(false);
    expect(favoriteTeams(false)).toEqual(['mystic', 'sinnoh']);
  });

  it('gives admins preview access only to unreleased test themes (holo), requiring medals for released secrets', () => {
    expect(accessibleTeams(true)).toContain('holo');
    expect(accessibleTeams(true)).not.toContain('sinnoh');
    expect(accessibleTeams(true)).not.toContain('unova');
    expect(accessibleTeams(false)).not.toContain('holo');
    unlockTeam('sinnoh');
    expect(accessibleTeams(true)).toContain('sinnoh');
    expect(accessibleTeams(false)).toContain('sinnoh');
  });

  it('always picks a different favorite when 2+ favorites exist and exits random mode on manual pick', () => {
    toggleFavoriteTeam('mystic');
    toggleFavoriteTeam('sakura');
    setTeam('mystic');
    expect(pickRandomFromPool(['mystic', 'sakura'], 'mystic', () => 0)).toBe('sakura');
    expect(pickRandomFromPool(['mystic', 'sakura'], 'sakura', () => 0.99)).toBe('mystic');

    const picked = setRandomTeamMode(true, false);
    expect(picked).toBe('sakura');
    expect(isRandomTeamMode()).toBe(true);
    expect(getTeam()).toBe('sakura');

    expect(rollRandomFavoriteTeam(false)).toBe('mystic');
    expect(isRandomTeamMode()).toBe(true);

    expect(ensureRandomTeamForSession(false)).toBeNull();
    session.clear();
    expect(ensureRandomTeamForSession(false)).toBe('sakura');

    setTeam('forest');
    expect(isRandomTeamMode()).toBe(false);
    expect(getTeam()).toBe('forest');
  });
});
