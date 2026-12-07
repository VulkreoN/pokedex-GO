import { useId } from 'react';
import { teamIconPalette, useJohtoGuardianPref, useTeam } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

/** Theme-reactive MyDexPoGo Poké Ball app icon (syncs live with team & secret themes). */
export function AppIcon({ size = 56, className = '' }: { size?: number; className?: string }) {
  const team = useTeam();
  useJohtoGuardianPref();
  const { dark } = useTheme();
  const c = teamIconPalette(team, dark);
  const foil = `holo-${useId().replace(/:/g, '')}`;

  if (team === 'gameboy') {
    const pDark = dark ? '#06180b' : '#0f380f';
    const pMid = dark ? '#2f7039' : '#306230';
    const pLit = dark ? '#4ca83e' : '#8bac0f';
    const pHi = dark ? '#9be870' : '#9bbc0f';
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden="true"
        className={className}
      >
        <rect width="16" height="16" rx="3" fill={pDark} />
        <path fill={pMid} d="M1 1h14v14H1z" />
        <path fill={pHi} d="M2 2h12v12H2z" />
        <path fill={pDark} d="M5 3h6v1h1v1h1v6h-1v1h-1v1H5v-1H4v-1H3V5h1V4h1z" />
        <path fill={pLit} d="M5 4h6v1h1v2H9V6H7v1H4V5h1z" />
        <path fill={pHi} d="M4 9h3v1h2V9h3v2h-1v1H5v-1H4z" />
        <rect x="7" y="7" width="2" height="2" fill={pHi} />
        <rect x="12" y="2" width="1" height="1" fill={pDark} />
        <rect x="13" y="3" width="1" height="1" fill={pDark} />
        <rect x="12" y="4" width="1" height="1" fill={pDark} />
        <rect x="11" y="3" width="1" height="1" fill={pDark} />
      </svg>
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
    >
      {team === 'holo' && (
        <defs>
          <linearGradient id={foil} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff79b0" />
            <stop offset="0.25" stopColor="#ffd066" />
            <stop offset="0.5" stopColor="#5eead4" />
            <stop offset="0.75" stopColor="#60a5fa" />
            <stop offset="1" stopColor="#b18cff" />
          </linearGradient>
        </defs>
      )}
      <rect width="128" height="128" rx="28" fill={c.bg} />
      <circle cx="64" cy="64" r="36" fill={c.bottom} />
      <path d="M28 64a36 36 0 0 1 72 0z" fill={team === 'holo' ? `url(#${foil})` : c.top} />
      <rect x="26" y="60" width="76" height="8" fill={c.bg} />
      <circle cx="64" cy="64" r="11" fill={c.bg} />
      <circle cx="64" cy="64" r="6" fill={team === 'deoxys' ? '#9333ea' : c.bottom} />
      {team === 'deoxys' && <circle cx="62" cy="62" r="2.2" fill="#f5d0fe" />}
      {team === 'caterpie' && (
        <>
          <circle cx="92" cy="41" r="9" fill={c.bg} />
          <circle cx="99" cy="52" r="6.5" fill={c.bg} />
          <circle cx="84" cy="32" r="6" fill={c.bg} />
        </>
      )}
      <path d="M96 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={c.sparkle} />
      {team === 'missingno' && (
        <>
          <rect x="16" y="42" width="22" height="5" fill={dark ? '#a855f7' : '#2dd4bf'} opacity="0.85" />
          <rect x="86" y="79" width="24" height="5" fill={dark ? '#f97316' : '#e879f9'} opacity="0.85" />
          <rect x="74" y="46" width="14" height="4" fill={dark ? '#f97316' : '#e879f9'} opacity="0.7" />
        </>
      )}
      {team === 'deoxys' && (
        <polygon
          points="28,18 39,36 17,36"
          fill={dark ? '#ea580c' : '#eab308'}
          stroke={dark ? '#38bdf8' : '#10b981'}
          strokeWidth="2"
        />
      )}
      {team === 'caterpie' && (
        <path d="M64 28V16M64 16l-7-7M64 16l7-7" stroke={dark ? '#f43f5e' : '#e11d48'} strokeWidth="5" strokeLinecap="round" fill="none" />
      )}
      {team === 'arceus' && (
        <>
          <circle cx="64" cy="64" r="44" fill="none" stroke="#facc15" strokeWidth="3.2" />
          <path d="M64 12v12M64 104v12M12 64h12M104 64h12" stroke="#facc15" strokeWidth="4" strokeLinecap="round" />
          <circle cx="64" cy="20" r="3.2" fill="#10b981" />
          <circle cx="64" cy="108" r="3.2" fill="#10b981" />
          <circle cx="20" cy="64" r="3.2" fill="#10b981" />
          <circle cx="108" cy="64" r="3.2" fill="#10b981" />
          <circle cx="64" cy="64" r="5" fill="#10b981" />
        </>
      )}
      {team === 'giratina' && (
        <>
          <path d="M36 39 L20 16 L47 29 Z M92 39 L108 16 L81 29 Z" fill="#fbbf24" stroke="#78350f" strokeWidth="1.5" />
          <path d="M52 99 L64 114 L76 99" fill="none" stroke="#e11d48" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="64" cy="64" r="6.5" fill="#4c0519" />
          <ellipse cx="64" cy="64" rx="2" ry="5" fill="#fbbf24" />
        </>
      )}
      {team === 'rocket' && (
        <path
          d="M55 34h12c5.2 0 8.5 2.6 8.5 7 0 3.3-1.9 5.6-5.2 6.4L76 55h-6.4l-4.8-6.8H60.8V55H55zm5.8 4.4v5.6h5.5c2 0 3.2-1 3.2-2.8s-1.2-2.8-3.2-2.8z"
          fill="#ffffff"
        />
      )}
      {team === 'hooh' && (
        <>
          <circle cx="64" cy="64" r="41" fill="none" stroke={c.sparkle} strokeWidth="2" opacity="0.78" />
          <circle cx="64" cy="64" r="6" fill={c.sparkle} />
        </>
      )}
    </svg>
  );
}
