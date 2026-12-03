import { TEAM_ICON, useTeam } from '../lib/team.js';

/** Theme-reactive MyDexPoGo Poké Ball app icon (syncs live with team & secret themes). */
export function AppIcon({ size = 56, className = '' }: { size?: number; className?: string }) {
  const team = useTeam();
  const c = TEAM_ICON[team] ?? TEAM_ICON.none;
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
      <circle cx="64" cy="64" r="6" fill={c.bottom} />
      <path d="M96 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={c.sparkle} />
    </svg>
  );
}
