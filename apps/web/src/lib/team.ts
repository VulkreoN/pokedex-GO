/** Full-app colour themes (teams & Pokémon GO worlds), saved on this device. */
import { useSyncExternalStore } from 'react';
import { noteThemeChange } from './eggBus.js';

export type Team = 'none' | 'mystic' | 'valor' | 'instinct' | 'sakura' | 'forest' | 'oled' | SecretTeam;
export const TEAMS: Team[] = ['none', 'mystic', 'valor', 'instinct', 'sakura', 'forest', 'oled'];
/** Hidden until an easter egg unlocks them (Arceus, Mew's truck, Team Rocket, Giratina's Distortion World). */
export type SecretTeam = 'arceus' | 'gameboy' | 'rocket' | 'giratina';
export const SECRET_TEAMS: SecretTeam[] = ['arceus', 'gameboy', 'rocket', 'giratina'];
const ALL_TEAMS: Team[] = [...TEAMS, ...SECRET_TEAMS];

/** Preview swatches (header top/bottom, paper, accent) and browser status-bar theme-color per mode. */
export const TEAM_META: Record<Team, { lightBar: string; darkBar: string; preview: { top: string; bottom: string; paper: string; accent: string; darkPaper: string; darkAccent: string } }> = {
  none: { lightBar: '#127688', darkBar: '#1f6d7c', preview: { top: '#127688', bottom: '#246ec4', paper: '#e9f4ea', accent: '#1f7d47', darkPaper: '#1f2e3a', darkAccent: '#21854d' } },
  mystic: { lightBar: '#1d63c4', darkBar: '#1b4f9c', preview: { top: '#1d63c4', bottom: '#163d8f', paper: '#eaf1fb', accent: '#1c5ec2', darkPaper: '#131d2c', darkAccent: '#2a74dc' } },
  valor: { lightBar: '#cc2f3b', darkBar: '#a82435', preview: { top: '#cc2f3b', bottom: '#991b2e', paper: '#fbf0ef', accent: '#be2634', darkPaper: '#1f171b', darkAccent: '#d43848' } },
  instinct: { lightBar: '#9a5f00', darkBar: '#9a6508', preview: { top: '#9a5f00', bottom: '#8a4800', paper: '#faf4e4', accent: '#a86800', darkPaper: '#1e1b14', darkAccent: '#9f6a08' } },
  rocket: { lightBar: '#1b1521', darkBar: '#120d18', preview: { top: '#18141e', bottom: '#b91c1c', paper: '#f3eff5', accent: '#dc2626', darkPaper: '#0f0c14', darkAccent: '#ef4444' } },
  sakura: { lightBar: '#c43b78', darkBar: '#9c2b63', preview: { top: '#c43b78', bottom: '#8c2463', paper: '#fbf0f5', accent: '#b62d6c', darkPaper: '#1e151d', darkAccent: '#cd3b80' } },
  forest: { lightBar: '#176b49', darkBar: '#1a5c41', preview: { top: '#176b49', bottom: '#104d3b', paper: '#e8f3eb', accent: '#187049', darkPaper: '#131e19', darkAccent: '#238557' } },
  oled: { lightBar: '#262c36', darkBar: '#0c111d', preview: { top: '#262c36', bottom: '#161a22', paper: '#f2f3f5', accent: '#2c3545', darkPaper: '#07090d', darkAccent: '#1e73d8' } },
  arceus: { lightBar: '#d4a62a', darkBar: '#1b1629', preview: { top: '#f5d261', bottom: '#a67610', paper: '#fdfbf4', accent: '#b8830d', darkPaper: '#0d0c14', darkAccent: '#eab308' } },
  gameboy: { lightBar: '#306230', darkBar: '#061a0e', preview: { top: '#306230', bottom: '#0f380f', paper: '#9bbc0f', accent: '#0f380f', darkPaper: '#061a0e', darkAccent: '#65b849' } },
  giratina: { lightBar: '#2a0b24', darkBar: '#16061b', preview: { top: '#2b0a26', bottom: '#be123c', paper: '#f5eef7', accent: '#be123c', darkPaper: '#090512', darkAccent: '#e11d48' } },
};

const UNLOCKED_KEY = 'unlocked-teams';

/** Secret themes this device has unlocked. */
export function unlockedTeams(): SecretTeam[] {
  try {
    const v = JSON.parse(localStorage.getItem(UNLOCKED_KEY) ?? '[]') as unknown;
    const saved = Array.isArray(v) ? SECRET_TEAMS.filter((t) => v.includes(t)) : [];
    // Keep any already-active secret theme visible (e.g. players who wore Rocket before it became a secret reward).
    const active = localStorage.getItem('team') as SecretTeam | null;
    if (active && SECRET_TEAMS.includes(active) && !saved.includes(active)) saved.push(active);
    return saved;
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

export const TEAM_ICON: Record<Team, { bg: string; top: string; bottom: string; sparkle: string }> = {
  none: { bg: '#14232b', top: '#e8b43a', bottom: '#f1f5f2', sparkle: '#e8b43a' },
  mystic: { bg: '#0f1d36', top: '#3b82f6', bottom: '#eff6ff', sparkle: '#93c5fd' },
  valor: { bg: '#2b1116', top: '#ef4444', bottom: '#fef2f2', sparkle: '#fca5a5' },
  instinct: { bg: '#241c0d', top: '#f59e0b', bottom: '#fffbeb', sparkle: '#fde047' },
  sakura: { bg: '#2b1323', top: '#ec4899', bottom: '#fdf2f8', sparkle: '#f9a8d4' },
  forest: { bg: '#0f241a', top: '#22c55e', bottom: '#f0fdf4', sparkle: '#86efac' },
  oled: { bg: '#05070b', top: '#3b82f6', bottom: '#e2e8f0', sparkle: '#60a5fa' },
  arceus: { bg: '#171224', top: '#f5d261', bottom: '#fffdf5', sparkle: '#fef08a' },
  gameboy: { bg: '#0f380f', top: '#8bac0f', bottom: '#9bbc0f', sparkle: '#9bbc0f' },
  rocket: { bg: '#110c16', top: '#dc2626', bottom: '#e5e7eb', sparkle: '#ef4444' },
  giratina: { bg: '#12061c', top: '#e11d48', bottom: '#e9d5ff', sparkle: '#f59e0b' },
};

/** Generates the themed SVG app icon for the active team/secret theme. */
export function teamIconSvg(team: Team, rounded = true): string {
  const c = TEAM_ICON[team] ?? TEAM_ICON.none;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128"${rounded ? ' rx="28"' : ''} fill="${c.bg}"/><circle cx="64" cy="64" r="36" fill="${c.bottom}"/><path d="M28 64a36 36 0 0 1 72 0z" fill="${c.top}"/><rect x="26" y="60" width="76" height="8" fill="${c.bg}"/><circle cx="64" cy="64" r="11" fill="${c.bg}"/><circle cx="64" cy="64" r="6" fill="${c.bottom}"/><path d="M96 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="${c.sparkle}"/></svg>`;
}

/** Syncs the browser tab favicon and iOS pre-install apple-touch-icon to the active theme. */
export function syncAppIcon(team: Team = getTeam()) {
  if (typeof document === 'undefined') return;
  try {
    const svg = teamIconSvg(team, true);
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) iconLink.href = svgUrl;

    // Also refresh apple-touch-icon as a 180x180 square PNG so adding to iOS Home Screen matches the active theme!
    const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleLink && typeof HTMLCanvasElement !== 'undefined') {
      const c = TEAM_ICON[team] ?? TEAM_ICON.none;
      const canvas = document.createElement('canvas');
      canvas.width = 180;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const s = 180 / 128;
        ctx.scale(s, s);
        ctx.fillStyle = c.bg;
        ctx.fillRect(0, 0, 128, 128);
        ctx.beginPath();
        ctx.arc(64, 64, 36, 0, Math.PI * 2);
        ctx.fillStyle = c.bottom;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(64, 64, 36, Math.PI, 0);
        ctx.closePath();
        ctx.fillStyle = c.top;
        ctx.fill();
        ctx.fillStyle = c.bg;
        ctx.fillRect(26, 60, 76, 8);
        ctx.beginPath();
        ctx.arc(64, 64, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(64, 64, 6, 0, Math.PI * 2);
        ctx.fillStyle = c.bottom;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(96, 22);
        ctx.lineTo(99, 29);
        ctx.lineTo(106, 32);
        ctx.lineTo(99, 35);
        ctx.lineTo(96, 42);
        ctx.lineTo(93, 35);
        ctx.lineTo(86, 32);
        ctx.lineTo(93, 29);
        ctx.closePath();
        ctx.fillStyle = c.sparkle;
        ctx.fill();
        appleLink.href = canvas.toDataURL('image/png');
      }
    }
  } catch {
    // Non-DOM / test environments without canvas.
  }
}

export function applyTeam(team: Team = getTeam()) {
  if (team === 'none') delete document.documentElement.dataset.team;
  else document.documentElement.dataset.team = team;
  syncThemeColor(team);
  syncAppIcon(team);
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
