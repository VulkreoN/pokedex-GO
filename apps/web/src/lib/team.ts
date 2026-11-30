/** Full-app colour themes (teams & Pokémon GO worlds), saved on this device. */
import { useSyncExternalStore } from 'react';
import { noteThemeChange } from './eggBus.js';

export type Team = 'none' | 'mystic' | 'valor' | 'instinct' | 'rocket' | 'sakura' | 'forest' | 'oled' | SecretTeam;
export const TEAMS: Team[] = ['none', 'mystic', 'valor', 'instinct', 'rocket', 'sakura', 'forest', 'oled'];
/** Hidden until an easter egg unlocks them (Arceus searched three times, the truck in About). */
export type SecretTeam = 'arceus' | 'gameboy';
export const SECRET_TEAMS: SecretTeam[] = ['arceus', 'gameboy'];
const ALL_TEAMS: Team[] = [...TEAMS, ...SECRET_TEAMS];

/** Preview swatches (header top/bottom, paper, accent) and browser status-bar theme-color per mode. */
export const TEAM_META: Record<Team, { lightBar: string; darkBar: string; preview: { top: string; bottom: string; paper: string; accent: string; darkPaper: string; darkAccent: string } }> = {
  none: { lightBar: '#127688', darkBar: '#1f6d7c', preview: { top: '#127688', bottom: '#246ec4', paper: '#e9f4ea', accent: '#1f7d47', darkPaper: '#1f2e3a', darkAccent: '#21854d' } },
  mystic: { lightBar: '#1d63c4', darkBar: '#1b4f9c', preview: { top: '#1d63c4', bottom: '#163d8f', paper: '#eaf1fb', accent: '#1c5ec2', darkPaper: '#131d2c', darkAccent: '#2a74dc' } },
  valor: { lightBar: '#cc2f3b', darkBar: '#a82435', preview: { top: '#cc2f3b', bottom: '#991b2e', paper: '#fbf0ef', accent: '#be2634', darkPaper: '#1f171b', darkAccent: '#d43848' } },
  instinct: { lightBar: '#9a5f00', darkBar: '#9a6508', preview: { top: '#9a5f00', bottom: '#8a4800', paper: '#faf4e4', accent: '#a86800', darkPaper: '#1e1b14', darkAccent: '#9f6a08' } },
  rocket: { lightBar: '#31224a', darkBar: '#4d1f7a', preview: { top: '#31224a', bottom: '#1b1429', paper: '#f1eef7', accent: '#6d31b8', darkPaper: '#14111c', darkAccent: '#8844db' } },
  sakura: { lightBar: '#c43b78', darkBar: '#9c2b63', preview: { top: '#c43b78', bottom: '#8c2463', paper: '#fbf0f5', accent: '#b62d6c', darkPaper: '#1e151d', darkAccent: '#cd3b80' } },
  forest: { lightBar: '#176b49', darkBar: '#1a5c41', preview: { top: '#176b49', bottom: '#104d3b', paper: '#e8f3eb', accent: '#187049', darkPaper: '#131e19', darkAccent: '#238557' } },
  oled: { lightBar: '#262c36', darkBar: '#0c111d', preview: { top: '#262c36', bottom: '#161a22', paper: '#f2f3f5', accent: '#2c3545', darkPaper: '#07090d', darkAccent: '#1e73d8' } },
  arceus: { lightBar: '#a8821a', darkBar: '#7a5d10', preview: { top: '#c9a227', bottom: '#8a6a12', paper: '#fbf6e6', accent: '#87660b', darkPaper: '#1c1910', darkAccent: '#94700c' } },
  gameboy: { lightBar: '#306230', darkBar: '#0f380f', preview: { top: '#306230', bottom: '#0f380f', paper: '#c4cfa1', accent: '#306230', darkPaper: '#0f2a0f', darkAccent: '#3e7a3e' } },
};

const UNLOCKED_KEY = 'unlocked-teams';

/** Secret themes this device has unlocked. */
export function unlockedTeams(): SecretTeam[] {
  try {
    const v = JSON.parse(localStorage.getItem(UNLOCKED_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? SECRET_TEAMS.filter((t) => v.includes(t)) : [];
  } catch {
    return [];
  }
}

/** Unlocks a secret theme on this device (the account keeps it too, through its medal). */
export function unlockTeam(team: SecretTeam) {
  const now = unlockedTeams();
  if (now.includes(team)) return;
  try {
    localStorage.setItem(UNLOCKED_KEY, JSON.stringify([...now, team]));
  } catch {}
  listeners.forEach((l) => l());
}

const listeners = new Set<() => void>();

export function getTeam(): Team {
  try {
    const t = localStorage.getItem('team') as Team | null;
    if (t && ALL_TEAMS.includes(t)) return t;
  } catch {}
  return 'none';
}

export function syncThemeColor(team: Team = getTeam()) {
  if (typeof document === 'undefined') return;
  const dark = document.documentElement.classList.contains('dark');
  const m = TEAM_META[team] ?? TEAM_META.none;
  const meta = document.querySelector('meta[name="theme-color"]') ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }));
  meta.setAttribute('content', dark ? m.darkBar : m.lightBar);
}

export function applyTeam(team: Team = getTeam()) {
  if (team === 'none') delete document.documentElement.dataset.team;
  else document.documentElement.dataset.team = team;
  syncThemeColor(team);
}

export function setTeam(team: Team) {
  if (team !== getTeam()) noteThemeChange();
  try {
    localStorage.setItem('team', team);
  } catch {}
  applyTeam(team);
  listeners.forEach((l) => l());
}

export const useUnlockedTeams = () => {
  const key = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => unlockedTeams().join(','),
    () => '',
  );
  return key ? (key.split(',') as SecretTeam[]) : [];
};

export const useTeam = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getTeam,
    () => 'none' as Team,
  );
