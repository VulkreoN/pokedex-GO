import { teamIconPalette, useTeam } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

/** Theme-reactive MyDexPoGo Poké Ball app icon (syncs live with team & secret themes). */
export function AppIcon({ size = 56, className = '' }: { size?: number; className?: string }) {
  const team = useTeam();
  const { dark } = useTheme();
  const c = teamIconPalette(team, dark);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
    >
      <rect width="128" height="128" rx="28" fill={c.bg} />
      <circle cx="64" cy="64" r="36" fill={c.bottom} />
      <path d="M28 64a36 36 0 0 1 72 0z" fill={c.top} />
      <rect x="26" y="60" width="76" height="8" fill={c.bg} />
      <circle cx="64" cy="64" r="11" fill={c.bg} />
      <circle cx="64" cy="64" r="6" fill={team === 'deoxys' ? '#9333ea' : c.bottom} />
      {team === 'deoxys' && <circle cx="62" cy="62" r="2.2" fill="#f5d0fe" />}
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
    </svg>
  );
}
