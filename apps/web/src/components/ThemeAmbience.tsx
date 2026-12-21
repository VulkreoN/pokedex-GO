/**
 * Lightweight background ambiences for the revamped secret themes (`rocket`, `gameboy`).
 * Every layer sits strictly behind `#root` (`z-index: -1`, `pointer-events: none`), animates only GPU
 * `transform`/`opacity`, and is hidden automatically under `prefers-reduced-motion: reduce`.
 */
import { useEffect } from 'react';
import { playThemeCursor } from '../lib/feedback.js';
import { useTeam } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

const CURSOR_TEAMS = new Set(['unova', 'sinnoh', 'gameboy', 'rocket', 'missingno', 'deoxys', 'caterpie', 'hooh']);
const CURSOR_SELECTOR = 'nav.fixed a, .chip, [role="tab"], [role="switch"], header.topbar button, header.topbar a';

const RKT_WISPS = Array.from({ length: 8 }, (_, i) => ({
  left: (i * 27 + 9) % 86 + 7,
  w: 10 + (i % 3) * 4,
  h: 18 + (i % 3) * 6,
  dur: 8.5 + (i % 4) * 2.2,
  delay: (i * 1.9) % 10,
  dx: ((i % 3) - 1) * 22,
  red: i % 4 === 0,
}));

const GB_SPARKLES = [
  { ch: '+', left: 8, top: 24, dur: 11, delay: 1.8 },
  { ch: '·', left: 88, top: 20, dur: 9, delay: 4.9 },
  { ch: '+', left: 82, top: 54, dur: 13, delay: 8.2 },
  { ch: '×', left: 14, top: 68, dur: 12, delay: 6.1 },
  { ch: '+', left: 52, top: 16, dur: 15, delay: 11.4 },
  { ch: '♪', left: 26, top: 38, dur: 18, delay: 14.0 },
] as const;

export function ThemeAmbience() {
  const team = useTeam();
  const { dark } = useTheme();

  // Subtle themed UI cursor cue on tabs, filter chips, switches & top-bar actions for the secret themes.
  useEffect(() => {
    if (!CURSOR_TEAMS.has(team)) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || target.closest('[data-mon], :disabled')) return;
      if (target.closest(CURSOR_SELECTOR)) playThemeCursor(team);
    };
    window.addEventListener('click', onClick, { passive: true });
    return () => window.removeEventListener('click', onClick);
  }, [team]);

  if (team === 'rocket') {
    const shadow = dark ? '#a855f7' : '#7c3aed';
    const red = dark ? '#ef4444' : '#dc2626';
    return (
      <div className="rkt-amb" aria-hidden="true">
        <span className="rkt-radar" />
        <svg className="rkt-balloon" viewBox="0 0 34 44">
          <ellipse cx="17" cy="15" rx="13" ry="14" fill={dark ? '#2b1d38' : '#1f1629'} />
          <text x="17" y="20" textAnchor="middle" fontSize="13" fontWeight="900" fontFamily="system-ui, sans-serif" fill={red}>
            R
          </text>
          <path d="M12 28 L14 35 M22 28 L20 35" stroke={dark ? '#a855f7' : '#4b3d59'} strokeWidth="1.2" />
          <rect x="13" y="35" width="8" height="5" rx="1" fill={dark ? '#3f2a52' : '#2a1f36'} />
        </svg>
        {RKT_WISPS.map((w, i) => (
          <span
            key={i}
            className="rkt-wisp"
            style={{
              left: `${w.left}%`,
              width: `${w.w}px`,
              height: `${w.h}px`,
              background: `radial-gradient(ellipse at 50% 62%, ${w.red ? red : shadow} 0%, transparent 72%)`,
              ['--dx' as string]: `${w.dx}px`,
              ['--dur' as string]: `${w.dur}s`,
              ['--delay' as string]: `${-w.delay}s`,
            }}
          />
        ))}
      </div>
    );
  }

  if (team === 'gameboy') {
    return (
      <div className="gb-amb" aria-hidden="true">
        <span className="gb-scan" />
        {GB_SPARKLES.map((s, i) => (
          <span
            key={i}
            className="gb-plus"
            style={{
              left: `${s.left}%`,
              top: `${s.top}%`,
              ['--dur' as string]: `${s.dur}s`,
              ['--delay' as string]: `${-s.delay}s`,
            }}
          >
            {s.ch}
          </span>
        ))}
      </div>
    );
  }

  return null;
}
