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
          <rect x="16" y="42" width="22" height="5" fill="#2dd4bf" opacity="0.85" />
          <rect x="86" y="79" width="24" height="5" fill="#e879f9" opacity="0.85" />
          <rect x="74" y="46" width="14" height="4" fill="#e879f9" opacity="0.7" />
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
      {team === 'hooh' && (
        <>
          <circle cx="64" cy="64" r="41" fill="none" stroke={c.sparkle} strokeWidth="2" opacity="0.78" />
          <circle cx="64" cy="64" r="6" fill={c.sparkle} />
        </>
      )}
    </svg>
  );
}
