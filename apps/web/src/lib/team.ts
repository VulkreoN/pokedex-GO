/** Full-app colour themes (teams & Pokémon GO worlds), saved on this device. */
import { useSyncExternalStore } from 'react';
import { noteThemeChange } from './eggBus.js';

export type Team = 'none' | 'mystic' | 'valor' | 'instinct' | 'sakura' | 'forest' | 'oled' | SecretTeam;
export const TEAMS: Team[] = ['none', 'mystic', 'valor', 'instinct', 'sakura', 'forest', 'oled'];
/** Hidden until an easter egg unlocks them (Arceus, Mew's truck, Team Rocket, Giratina's Distortion World, MissingNo., Deoxys). */
export type SecretTeam = 'arceus' | 'gameboy' | 'rocket' | 'giratina' | 'missingno' | 'deoxys' | 'caterpie' | 'holo' | 'hooh';
/** Holo is ready but tied to no secret yet: only admins see it, as a preview, until an egg unlocks it. */
export const SECRET_TEAMS: SecretTeam[] = ['arceus', 'gameboy', 'rocket', 'giratina', 'missingno', 'deoxys', 'caterpie', 'holo', 'hooh'];
const ALL_TEAMS: Team[] = [...TEAMS, ...SECRET_TEAMS];
/**
 * Secret themes not released yet: only admins can unlock or wear them (players never get them, even with the medal).
 * Remove one from this list to release it. Secret hunts follow this list too.
 */
export const UNRELEASED_TEAMS: SecretTeam[] = ['holo'];
export const isReleasedTeam = (team: Team) => !(UNRELEASED_TEAMS as Team[]).includes(team);

/** Preview swatches (header top/bottom, paper, accent) and browser status-bar theme-color per mode. */
export const TEAM_META: Record<
  Team,
  {
    lightBar: string;
    darkBar: string;
    preview: { top: string; bottom: string; darkTop?: string; darkBottom?: string; paper: string; accent: string; darkPaper: string; darkAccent: string };
  }
> = {
  none: { lightBar: '#127688', darkBar: '#1f6d7c', preview: { top: '#127688', bottom: '#246ec4', paper: '#e9f4ea', accent: '#1f7d47', darkPaper: '#1f2e3a', darkAccent: '#21854d' } },
  mystic: { lightBar: '#1d63c4', darkBar: '#1b4f9c', preview: { top: '#1d63c4', bottom: '#163d8f', paper: '#eaf1fb', accent: '#1c5ec2', darkPaper: '#131d2c', darkAccent: '#2a74dc' } },
  valor: { lightBar: '#cc2f3b', darkBar: '#a82435', preview: { top: '#cc2f3b', bottom: '#991b2e', paper: '#fbf0ef', accent: '#be2634', darkPaper: '#1f171b', darkAccent: '#d43848' } },
  instinct: { lightBar: '#9a5f00', darkBar: '#9a6508', preview: { top: '#9a5f00', bottom: '#8a4800', paper: '#faf4e4', accent: '#a86800', darkPaper: '#1e1b14', darkAccent: '#9f6a08' } },
  rocket: { lightBar: '#161020', darkBar: '#0c0912', preview: { top: '#161020', bottom: '#991b1b', darkTop: '#140d1d', darkBottom: '#b91c1c', paper: '#f2eef5', accent: '#dc2626', darkPaper: '#0c0912', darkAccent: '#ef4444' } },
  sakura: { lightBar: '#c43b78', darkBar: '#9c2b63', preview: { top: '#c43b78', bottom: '#8c2463', paper: '#fbf0f5', accent: '#b62d6c', darkPaper: '#1e151d', darkAccent: '#cd3b80' } },
  forest: { lightBar: '#176b49', darkBar: '#1a5c41', preview: { top: '#176b49', bottom: '#104d3b', paper: '#e8f3eb', accent: '#187049', darkPaper: '#131e19', darkAccent: '#238557' } },
  oled: { lightBar: '#262c36', darkBar: '#0c111d', preview: { top: '#262c36', bottom: '#161a22', paper: '#f2f3f5', accent: '#2c3545', darkPaper: '#07090d', darkAccent: '#1e73d8' } },
  arceus: { lightBar: '#c7961c', darkBar: '#181123', preview: { top: '#e7bf4a', bottom: '#875c08', darkTop: '#42300b', darkBottom: '#181123', paper: '#fdfbf3', accent: '#a97606', darkPaper: '#0b0a14', darkAccent: '#eab308' } },
  gameboy: { lightBar: '#306230', darkBar: '#06180b', preview: { top: '#306230', bottom: '#0f380f', darkTop: '#184722', darkBottom: '#06180b', paper: '#9bbc0f', accent: '#0f380f', darkPaper: '#06180b', darkAccent: '#65b849' } },
  giratina: { lightBar: '#200624', darkBar: '#120418', preview: { top: '#200624', bottom: '#9f1239', darkTop: '#17041c', darkBottom: '#7f0d2f', paper: '#f3ecf6', accent: '#be123c', darkPaper: '#06020b', darkAccent: '#e11d48' } },
  missingno: {
    lightBar: '#1a1c26',
    darkBar: '#150d22',
    preview: { top: '#1a1c26', bottom: '#0f766e', darkTop: '#2a1345', darkBottom: '#c2410c', paper: '#eef4f3', accent: '#0d9488', darkPaper: '#0b0912', darkAccent: '#f97316' },
  },
  deoxys: {
    lightBar: '#065f46',
    darkBar: '#0d2638',
    preview: { top: '#065f46', bottom: '#eab308', darkTop: '#0e4f63', darkBottom: '#ea580c', paper: '#faf7eb', accent: '#059669', darkPaper: '#070c14', darkAccent: '#ea580c' },
  },
  caterpie: {
    lightBar: '#1b4d16',
    darkBar: '#0b2213',
    preview: { top: '#1b4d16', bottom: '#589c2e', darkTop: '#0b2213', darkBottom: '#276326', paper: '#cce396', accent: '#2b7018', darkPaper: '#0a160f', darkAccent: '#65b83c' },
  },
  holo: {
    lightBar: '#181b28',
    darkBar: '#07080d',
    preview: { top: '#ff79b0', bottom: '#5eead4', darkTop: '#a78bfa', darkBottom: '#38bdf8', paper: '#eaedf4', accent: '#5a3cd4', darkPaper: '#090a0f', darkAccent: '#6d4ce8' },
  },
  hooh: {
    lightBar: '#121c3b',
    darkBar: '#070b18',
    preview: { top: '#121c3b', bottom: '#8d4d3e', darkTop: '#070b18', darkBottom: '#6a2620', paper: '#f4ebd8', accent: '#be3423', darkPaper: '#0e1426', darkAccent: '#e5b852' },
  },
};

const UNLOCKED_KEY = 'unlocked-teams';

/** Secret themes this device has unlocked. Set `includeActive = false` to read only persisted unlocks (never admin previews). */
export function unlockedTeams(includeActive = true): SecretTeam[] {
  try {
    const v = JSON.parse(localStorage.getItem(UNLOCKED_KEY) ?? '[]') as unknown;
    const saved = Array.isArray(v) ? SECRET_TEAMS.filter((t) => v.includes(t)) : [];
    // Keep any already-active released secret theme visible (e.g. players who wore Rocket before it became a secret reward).
    if (includeActive) {
      const active = localStorage.getItem('team') as SecretTeam | null;
      if (active && SECRET_TEAMS.includes(active) && isReleasedTeam(active) && !saved.includes(active)) saved.push(active);
    }
    return saved;
  } catch {
    return [];
  }
}

/** Unlocks a secret theme on this device (the account keeps it too, through its medal). */
export function unlockTeam(team: SecretTeam) {
  const now = unlockedTeams(false);
  if (now.includes(team)) return;
  try {
    localStorage.setItem(UNLOCKED_KEY, JSON.stringify([...now, team]));
  } catch {}
  listeners.forEach((l) => l());
}

const listeners = new Set<() => void>();

/** Locks one secret theme again on this device (when an admin takes back its medal). */
export function lockTeam(team: SecretTeam, clearActive = true) {
  const now = unlockedTeams(false);
  if (now.includes(team)) {
    try {
      localStorage.setItem(UNLOCKED_KEY, JSON.stringify(now.filter((t) => t !== team)));
    } catch {}
  }
  if (clearActive && getTeam() === team) setTeam('none');
  listeners.forEach((l) => l());
}

/** Locks every secret theme again on this device (an admin reset the account's achievements); one worn goes back to classic. */
export function relockSecretTeams() {
  try {
    localStorage.removeItem(UNLOCKED_KEY);
  } catch {}
  if ((SECRET_TEAMS as Team[]).includes(getTeam())) setTeam('none');
  listeners.forEach((l) => l());
}

export function getTeam(): Team {
  try {
    const t = localStorage.getItem('team') as Team | null;
    if (t && ALL_TEAMS.includes(t)) return t;
  } catch {}
  return 'none';
}

export function syncThemeColor(team: Team = getTeam(), pathname?: string) {
  if (typeof document === 'undefined') return;
  const dark = document.documentElement.classList.contains('dark');
  const meta = document.querySelector('meta[name="theme-color"]') ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }));
  if (team === 'hooh') {
    const g = resolveJohtoGuardian(pathname);
    const bars: Record<JohtoGuardian, [string, string]> = {
      hooh: ['#101a38', '#070c1c'],
      entei: ['#2b110d', '#140706'],
      suicune: ['#0c2844', '#051120'],
      raikou: ['#1d1740', '#090616'],
      celebi: ['#14342d', '#071412'],
      lugia: ['#101e36', '#050a14'],
    };
    meta.setAttribute('content', dark ? bars[g][1] : bars[g][0]);
    return;
  }
  const m = TEAM_META[team] ?? TEAM_META.none;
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
  missingno: { bg: '#0b0d12', top: '#2dd4bf', bottom: '#e6f2f0', sparkle: '#e879f9' },
  deoxys: { bg: '#07241c', top: '#eab308', bottom: '#d1fae5', sparkle: '#c084fc' },
  caterpie: { bg: '#2f5a1a', top: '#8dbd45', bottom: '#fffdf1', sparkle: '#e11d48' },
  holo: { bg: '#121319', top: '#b58cff', bottom: '#f2f4f8', sparkle: '#7ef0a6' },
  hooh: { bg: '#1c2747', top: '#c23b29', bottom: '#f3ead6', sparkle: '#e0b94a' },
};

/** Returns the icon palette for a team, adapting MissingNo. and Deoxys between Light and Dark worlds. */
export function teamIconPalette(team: Team, dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark'), pathname?: string) {
  if (team === 'missingno' && dark) {
    return { bg: '#0d0817', top: '#a855f7', bottom: '#f3e8ff', sparkle: '#f97316' };
  }
  if (team === 'deoxys' && dark) {
    return { bg: '#08101c', top: '#ea580c', bottom: '#bae6fd', sparkle: '#38bdf8' };
  }
  // Caterpie: classic green Caterpie in both day and moonlit Viridian night.
  if (team === 'caterpie' && dark) {
    return { bg: '#0c1f12', top: '#65b339', bottom: '#f4f8ee', sparkle: '#fb7185' };
  }
  if (team === 'gameboy' && dark) {
    return { bg: '#06180b', top: '#4ca83e', bottom: '#9be870', sparkle: '#b5f58e' };
  }
  if (team === 'arceus' && !dark) {
    return { bg: '#2b2008', top: '#eab308', bottom: '#fffdf5', sparkle: '#34d399' };
  }
  if (team === 'giratina' && dark) {
    return { bg: '#09030f', top: '#e11d48', bottom: '#f3e8ff', sparkle: '#fbbf24' };
  }
  if (team === 'rocket') {
    return { bg: '#0e0914', top: '#dc2626', bottom: dark ? '#2a1f36' : '#f3eff5', sparkle: '#a855f7' };
  }
  if (team === 'hooh') {
    const g = resolveJohtoGuardian(pathname);
    if (g === 'raikou') return { bg: dark ? '#0d0920' : '#1f1844', top: '#eab308', bottom: '#f8f5ec', sparkle: '#7dd3fc' };
    if (g === 'entei') return { bg: dark ? '#160806' : '#2d120e', top: '#dc3b26', bottom: '#f7ece0', sparkle: '#f59e0b' };
    if (g === 'suicune') return { bg: dark ? '#061526' : '#0f2d4c', top: '#2aa4db', bottom: '#eef8fc', sparkle: '#c084fc' };
    if (g === 'celebi') return { bg: dark ? '#071412' : '#14342d', top: '#4a9e88', bottom: '#f3f9f6', sparkle: '#f4a7c1' };
    if (g === 'lugia') return { bg: dark ? '#050a14' : '#101e36', top: '#2c4c7f', bottom: '#eef2f7', sparkle: '#cbd5e1' };
    if (dark) return { bg: '#0c1326', top: '#d84b34', bottom: '#f3ead6', sparkle: '#f0c454' };
  }
  return TEAM_ICON[team] ?? TEAM_ICON.none;
}

/** Generates the themed SVG app icon for the active team/secret theme. */
export function teamIconSvg(team: Team, rounded = true, dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark'), pathname?: string): string {
  const c = teamIconPalette(team, dark, pathname);
  const glitch =
    team === 'missingno'
      ? `<rect x="16" y="42" width="22" height="5" fill="${dark ? '#a855f7' : '#2dd4bf'}" opacity="0.85"/><rect x="86" y="79" width="24" height="5" fill="${dark ? '#f97316' : '#e879f9'}" opacity="0.85"/><rect x="74" y="46" width="14" height="4" fill="${dark ? '#f97316' : '#e879f9'}" opacity="0.7"/>`
      : '';
  const deoxysCore =
    team === 'deoxys'
      ? `<circle cx="64" cy="64" r="6" fill="#9333ea"/><circle cx="62" cy="62" r="2.2" fill="#f5d0fe"/><polygon points="28,18 39,36 17,36" fill="${dark ? '#ea580c' : '#eab308'}" stroke="${dark ? '#38bdf8' : '#10b981'}" stroke-width="2"/>`
      : '';
  // Caterpie: a bite out of the ball's edge, and the red antenna on top.
  const caterpieBite =
    team === 'caterpie' ? `<circle cx="92" cy="41" r="9" fill="${c.bg}"/><circle cx="99" cy="52" r="6.5" fill="${c.bg}"/><circle cx="84" cy="32" r="6" fill="${c.bg}"/>` : '';
  const caterpieAntenna =
    team === 'caterpie'
      ? `<path d="M64 28V16M64 16l-7-7M64 16l7-7" stroke="${dark ? '#f43f5e' : '#e11d48'}" stroke-width="5" stroke-linecap="round" fill="none"/>`
      : '';
  // Holo: a rainbow foil on the top half.
  const holoDefs =
    team === 'holo'
      ? '<defs><linearGradient id="holo-foil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff79b0"/><stop offset="0.25" stop-color="#ffd066"/><stop offset="0.5" stop-color="#5eead4"/><stop offset="0.75" stop-color="#60a5fa"/><stop offset="1" stop-color="#b18cff"/></linearGradient></defs>'
      : '';
  // Game Boy: authentic chunky 8-bit pixel-stepped Poké Ball in 4 DMG LCD shades.
  if (team === 'gameboy') {
    const pDark = dark ? '#06180b' : '#0f380f';
    const pMid = dark ? '#2f7039' : '#306230';
    const pLit = dark ? '#4ca83e' : '#8bac0f';
    const pHi = dark ? '#9be870' : '#9bbc0f';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect width="16" height="16"${rounded ? ' rx="3"' : ''} fill="${pDark}"/><path fill="${pMid}" d="M1 1h14v14H1z"/><path fill="${pHi}" d="M2 2h12v12H2z"/><path fill="${pDark}" d="M5 3h6v1h1v1h1v6h-1v1h-1v1H5v-1H4v-1H3V5h1V4h1z"/><path fill="${pLit}" d="M5 4h6v1h1v2H9V6H7v1H4V5h1z"/><path fill="${pHi}" d="M4 9h3v1h2V9h3v2h-1v1H5v-1H4z"/><rect x="7" y="7" width="2" height="2" fill="${pHi}"/><rect x="12" y="2" width="1" height="1" fill="${pDark}"/><rect x="13" y="3" width="1" height="1" fill="${pDark}"/><rect x="12" y="4" width="1" height="1" fill="${pDark}"/><rect x="11" y="3" width="1" height="1" fill="${pDark}"/></svg>`;
  }
  // Arceus: golden 1000-Arms halo wheel with 4 emerald jewel nodes + emerald center gem.
  const arceusWheel =
    team === 'arceus'
      ? `<circle cx="64" cy="64" r="44" fill="none" stroke="#facc15" stroke-width="3.2"/><path d="M64 12v12M64 104v12M12 64h12M104 64h12" stroke="#facc15" stroke-width="4" stroke-linecap="round"/><circle cx="64" cy="20" r="3.2" fill="#10b981"/><circle cx="64" cy="108" r="3.2" fill="#10b981"/><circle cx="20" cy="64" r="3.2" fill="#10b981"/><circle cx="108" cy="64" r="3.2" fill="#10b981"/><circle cx="64" cy="64" r="5" fill="#10b981"/>`
      : '';
  // Giratina: twin antique-gold horns crowning the ball, jagged lower rift fang & glowing crimson eye slit.
  const giratinaCrest =
    team === 'giratina'
      ? `<path d="M36 39 L20 16 L47 29 Z M92 39 L108 16 L81 29 Z" fill="#fbbf24" stroke="#78350f" stroke-width="1.5"/><path d="M52 99 L64 114 L76 99" fill="none" stroke="#e11d48" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="64" cy="64" r="6.5" fill="#4c0519"/><ellipse cx="64" cy="64" rx="2" ry="5" fill="#fbbf24"/>`
      : '';
  // Team GO Rocket: crisp stencil "R" branded onto the crimson top dome.
  const rocketR =
    team === 'rocket'
      ? `<path d="M55 34h12c5.2 0 8.5 2.6 8.5 7 0 3.3-1.9 5.6-5.2 6.4L76 55h-6.4l-4.8-6.8H60.8V55H55zm5.8 4.4v5.6h5.5c2 0 3.2-1 3.2-2.8s-1.2-2.8-3.2-2.8z" fill="#ffffff"/>`
      : '';
  // Johto Legends: thin outer halo ring matching the active guardian's sparkle + warm center dot.
  const hoohGold =
    team === 'hooh'
      ? `<circle cx="64" cy="64" r="41" fill="none" stroke="${c.sparkle}" stroke-width="2" opacity="0.78"/><circle cx="64" cy="64" r="6" fill="${c.sparkle}"/>`
      : '';
  const top = team === 'holo' ? 'url(#holo-foil)' : c.top;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${holoDefs}<rect width="128" height="128"${rounded ? ' rx="28"' : ''} fill="${c.bg}"/><circle cx="64" cy="64" r="36" fill="${c.bottom}"/><path d="M28 64a36 36 0 0 1 72 0z" fill="${top}"/><rect x="26" y="60" width="76" height="8" fill="${c.bg}"/><circle cx="64" cy="64" r="11" fill="${c.bg}"/><circle cx="64" cy="64" r="6" fill="${c.bottom}"/>${caterpieBite}<path d="M96 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="${c.sparkle}"/>${glitch}${deoxysCore}${caterpieAntenna}${arceusWheel}${giratinaCrest}${rocketR}${hoohGold}</svg>`;
}

/** Syncs the browser tab favicon and iOS pre-install apple-touch-icon to the active theme. */
export function syncAppIcon(team: Team = getTeam(), pathname?: string) {
  if (typeof document === 'undefined') return;
  try {
    const dark = document.documentElement.classList.contains('dark');
    const svg = teamIconSvg(team, true, dark, pathname);
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) iconLink.href = svgUrl;

    // Also refresh apple-touch-icon as a 180x180 square PNG so adding to iOS Home Screen matches the active theme!
    const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleLink && typeof HTMLCanvasElement !== 'undefined') {
      const c = teamIconPalette(team, dark, pathname);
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
        if (team === 'holo') {
          const grad = ctx.createLinearGradient(28, 28, 100, 64);
          grad.addColorStop(0, '#ff79b0');
          grad.addColorStop(0.25, '#ffd066');
          grad.addColorStop(0.5, '#5eead4');
          grad.addColorStop(0.75, '#60a5fa');
          grad.addColorStop(1, '#b18cff');
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = c.top;
        }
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
        if (team === 'caterpie') {
          ctx.fillStyle = c.bg;
          for (const [bx, by, br] of [[92, 41, 9], [99, 52, 6.5], [84, 32, 6]] as const) {
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
          }
        }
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
        if (team === 'missingno') {
          ctx.fillStyle = dark ? 'rgba(168, 85, 247, 0.85)' : 'rgba(45, 212, 191, 0.85)';
          ctx.fillRect(16, 42, 22, 5);
          ctx.fillStyle = dark ? 'rgba(249, 115, 22, 0.85)' : 'rgba(232, 121, 249, 0.85)';
          ctx.fillRect(86, 79, 24, 5);
          ctx.fillStyle = dark ? 'rgba(249, 115, 22, 0.7)' : 'rgba(232, 121, 249, 0.7)';
          ctx.fillRect(74, 46, 14, 4);
        }
        if (team === 'deoxys') {
          ctx.beginPath();
          ctx.arc(64, 64, 6, 0, Math.PI * 2);
          ctx.fillStyle = '#9333ea';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(62, 62, 2.2, 0, Math.PI * 2);
          ctx.fillStyle = '#f5d0fe';
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(28, 18);
          ctx.lineTo(39, 36);
          ctx.lineTo(17, 36);
          ctx.closePath();
          ctx.fillStyle = dark ? '#ea580c' : '#eab308';
          ctx.fill();
          ctx.strokeStyle = dark ? '#38bdf8' : '#10b981';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        if (team === 'caterpie') {
          ctx.strokeStyle = dark ? '#f43f5e' : '#e11d48';
          ctx.lineWidth = 5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(64, 28);
          ctx.lineTo(64, 16);
          ctx.moveTo(64, 16);
          ctx.lineTo(57, 9);
          ctx.moveTo(64, 16);
          ctx.lineTo(71, 9);
          ctx.stroke();
        }
        if (team === 'arceus') {
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(64, 64, 44, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          for (const [x1, y1, x2, y2] of [[64, 12, 64, 24], [64, 104, 64, 116], [12, 64, 24, 64], [104, 64, 116, 64]] as const) {
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
          ctx.fillStyle = '#10b981';
          for (const [gx, gy, gr] of [[64, 20, 3.2], [64, 108, 3.2], [20, 64, 3.2], [108, 64, 3.2], [64, 64, 5]] as const) {
            ctx.beginPath();
            ctx.arc(gx, gy, gr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (team === 'giratina') {
          ctx.fillStyle = '#fbbf24';
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 1.5;
          for (const pts of [[[36, 39], [20, 16], [47, 29]], [[92, 39], [108, 16], [81, 29]]] as const) {
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            ctx.lineTo(pts[1][0], pts[1][1]);
            ctx.lineTo(pts[2][0], pts[2][1]);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.strokeStyle = '#e11d48';
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(52, 99);
          ctx.lineTo(64, 114);
          ctx.lineTo(76, 99);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(64, 64, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = '#4c0519';
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(64, 64, 2, 5, 0, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
        }
        if (team === 'rocket') {
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 28px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('R', 65, 45);
        }
        if (team === 'gameboy') {
          const pDark = dark ? '#06180b' : '#0f380f';
          const pMid = dark ? '#2f7039' : '#306230';
          const pLit = dark ? '#4ca83e' : '#8bac0f';
          const pHi = dark ? '#9be870' : '#9bbc0f';
          const px = (x: number, y: number, w: number, h: number, col: string) => {
            ctx.fillStyle = col;
            ctx.fillRect(x * 8, y * 8, w * 8, h * 8);
          };
          px(0, 0, 16, 16, pDark);
          px(1, 1, 14, 14, pMid);
          px(2, 2, 12, 12, pHi);
          px(5, 3, 6, 10, pDark);
          px(4, 4, 8, 8, pDark);
          px(3, 5, 10, 6, pDark);
          px(5, 4, 6, 3, pLit);
          px(4, 5, 8, 2, pLit);
          px(7, 6, 2, 1, pDark);
          px(4, 9, 8, 2, pHi);
          px(5, 11, 6, 1, pHi);
          px(7, 9, 2, 1, pDark);
          px(7, 7, 2, 2, pHi);
          px(12, 2, 1, 1, pDark);
          px(13, 3, 1, 1, pDark);
          px(12, 4, 1, 1, pDark);
          px(11, 3, 1, 1, pDark);
        }
        if (team === 'hooh') {
          ctx.save();
          ctx.globalAlpha = 0.78;
          ctx.strokeStyle = c.sparkle;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(64, 64, 41, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          ctx.beginPath();
          ctx.arc(64, 64, 6, 0, Math.PI * 2);
          ctx.fillStyle = c.sparkle;
          ctx.fill();
        }
        appleLink.href = canvas.toDataURL('image/png');
      }
    }
  } catch {
    // Non-DOM / test environments without canvas.
  }
}

export type DeoxysForm = 'normal' | 'attack' | 'defense' | 'speed';
export type DeoxysFormPref = 'auto' | DeoxysForm;
export const DEOXYS_FORM_PREFS: readonly DeoxysFormPref[] = ['auto', 'normal', 'attack', 'defense', 'speed'];
export const DEOXYS_FORM_META: Record<DeoxysForm, { code: string; symbol: string }> = {
  normal: { code: 'DNA-00', symbol: '◆' },
  attack: { code: 'DNA-ATK', symbol: '▲' },
  defense: { code: 'DNA-DEF', symbol: '⬡' },
  speed: { code: 'DNA-SPD', symbol: '»' },
};
const DEOXYS_FORM_KEY = 'deoxys-form';

export function getDeoxysFormPref(): DeoxysFormPref {
  try {
    const v = localStorage.getItem(DEOXYS_FORM_KEY) as DeoxysFormPref | null;
    if (v && (DEOXYS_FORM_PREFS as readonly string[]).includes(v)) return v;
  } catch {}
  return 'auto';
}

/** Auto-resonates Deoxys's form with the active section of the app: PvP -> Defense, Lists -> Attack, Live/Friends -> Speed, Dex/Me -> Normal. */
export function resolveDeoxysForm(pathname = typeof location !== 'undefined' ? location.pathname : '/', pref: DeoxysFormPref = getDeoxysFormPref()): DeoxysForm {
  if (pref !== 'auto') return pref;
  if (pathname.startsWith('/pvp')) return 'defense';
  if (pathname.startsWith('/lists') || pathname.startsWith('/s/')) return 'attack';
  if (pathname.startsWith('/game') || pathname.startsWith('/friends')) return 'speed';
  return 'normal';
}

export function syncDeoxysForm(pathname?: string, team: Team = getTeam()) {
  if (typeof document === 'undefined') return;
  if (team !== 'deoxys') {
    delete document.documentElement.dataset.deoxysForm;
    return;
  }
  document.documentElement.dataset.deoxysForm = resolveDeoxysForm(pathname);
}

export function setDeoxysFormPref(pref: DeoxysFormPref) {
  try {
    if (pref === 'auto') localStorage.removeItem(DEOXYS_FORM_KEY);
    else localStorage.setItem(DEOXYS_FORM_KEY, pref);
  } catch {}
  syncDeoxysForm();
  listeners.forEach((l) => l());
}

export const useDeoxysFormPref = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getDeoxysFormPref,
    () => 'auto' as DeoxysFormPref,
  );

export type JohtoGuardian = 'hooh' | 'raikou' | 'entei' | 'suicune' | 'celebi' | 'lugia';
export type JohtoGuardianPref = 'auto' | JohtoGuardian;
/** Follows the 6 bottom-nav tabs left-to-right: Gold (/dex) -> [Thunder, Fire, Rain] -> Celebi (/friends) -> Silver (/me). */
export const JOHTO_GUARDIAN_PREFS: readonly JohtoGuardianPref[] = ['auto', 'hooh', 'raikou', 'entei', 'suicune', 'celebi', 'lugia'];
export const JOHTO_GUARDIAN_META: Record<JohtoGuardian, { kanji: string; daisen: string; dex: number }> = {
  hooh: { kanji: '鳳', daisen: '鈴の塔', dex: 250 },
  raikou: { kanji: '雷', daisen: '雷雲の塔', dex: 243 },
  entei: { kanji: '炎', daisen: '焼けた塔', dex: 244 },
  suicune: { kanji: '水', daisen: '北風の湖', dex: 245 },
  celebi: { kanji: '時', daisen: '時の祠', dex: 251 },
  lugia: { kanji: '海', daisen: '渦巻島', dex: 249 },
};
const JOHTO_SPECIES_GUARDIAN: Record<number, JohtoGuardian> = {
  250: 'hooh',
  196: 'hooh', // Espeon (Kimono day twin / sun)
  243: 'raikou',
  135: 'raikou', // Jolteon (Burned Tower lightning echo)
  244: 'entei',
  136: 'entei', // Flareon (Burned Tower fire echo)
  245: 'suicune',
  134: 'suicune', // Vaporeon (Burned Tower rain echo)
  251: 'celebi',
  249: 'lugia',
  197: 'lugia', // Umbreon (Kimono night twin / moon)
};
const JOHTO_GUARDIAN_KEY = 'johto-guardian';

export function getJohtoGuardianPref(): JohtoGuardianPref {
  try {
    const v = localStorage.getItem(JOHTO_GUARDIAN_KEY) as JohtoGuardianPref | null;
    if (v && (JOHTO_GUARDIAN_PREFS as readonly string[]).includes(v)) return v;
  } catch {}
  return 'auto';
}

/**
 * Auto-resonates the Johto Legends theme 1:1 with the 6 nav tabs (Gold & Silver framing Thunder -> Fire -> Rain):
 * `/dex` -> Ho-Oh, `/lists` -> Raikou, `/game` -> Entei, `/pvp` -> Suicune, `/friends` -> Celebi, `/me` -> Lugia.
 * Key Johto / Burned Tower species pages (`/dex/:dex`) also resonate directly with their legend.
 */
export function resolveJohtoGuardian(pathname = typeof location !== 'undefined' ? location.pathname : '/', pref: JohtoGuardianPref = getJohtoGuardianPref()): JohtoGuardian {
  if (pref !== 'auto') return pref;
  const dexMatch = /^\/dex\/(\d+)(?:\/|$)/.exec(pathname);
  if (dexMatch) {
    const mapped = JOHTO_SPECIES_GUARDIAN[Number(dexMatch[1])];
    if (mapped) return mapped;
  }
  if (pathname.startsWith('/lists') || pathname.startsWith('/s/')) return 'raikou';
  if (pathname.startsWith('/game')) return 'entei';
  if (pathname.startsWith('/pvp')) return 'suicune';
  if (pathname.startsWith('/friends')) return 'celebi';
  if (
    pathname.startsWith('/me') ||
    pathname.startsWith('/about') ||
    pathname.startsWith('/notifications') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/review') ||
    pathname.startsWith('/welcome')
  ) {
    return 'lugia';
  }
  return 'hooh';
}

export function syncJohtoGuardian(pathname?: string, team: Team = getTeam()) {
  if (typeof document === 'undefined') return;
  if (team !== 'hooh') {
    delete document.documentElement.dataset.johto;
    return;
  }
  const next = resolveJohtoGuardian(pathname);
  const changed = document.documentElement.dataset.johto !== next;
  document.documentElement.dataset.johto = next;
  if (changed) {
    syncThemeColor(team, pathname);
    syncAppIcon(team, pathname);
  }
}

export function setJohtoGuardianPref(pref: JohtoGuardianPref) {
  try {
    if (pref === 'auto') localStorage.removeItem(JOHTO_GUARDIAN_KEY);
    else localStorage.setItem(JOHTO_GUARDIAN_KEY, pref);
  } catch {}
  syncJohtoGuardian();
  listeners.forEach((l) => l());
}

export const useJohtoGuardianPref = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getJohtoGuardianPref,
    () => 'auto' as JohtoGuardianPref,
  );

export function applyTeam(team: Team = getTeam()) {
  if (team === 'none') delete document.documentElement.dataset.team;
  else document.documentElement.dataset.team = team;
  syncDeoxysForm(undefined, team);
  syncJohtoGuardian(undefined, team);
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
    () => unlockedTeams(false).join(','),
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
