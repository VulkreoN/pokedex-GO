/**
 * Lightweight background ambiences for the revamped secret themes (`arceus`, `giratina`, `rocket`, `gameboy`).
 * Every layer sits strictly behind `#root` (`z-index: -1`, `pointer-events: none`), animates only GPU
 * `transform`/`opacity`, and is hidden automatically under `prefers-reduced-motion: reduce`.
 */
import { useEffect } from 'react';
import { playThemeCursor } from '../lib/feedback.js';
import { useTeam } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

const CURSOR_TEAMS = new Set(['arceus', 'gameboy', 'giratina', 'rocket', 'missingno', 'deoxys', 'caterpie', 'hooh']);
const CURSOR_SELECTOR = 'nav.fixed a, .chip, [role="tab"], [role="switch"], header.topbar button, header.topbar a';

const ARC_RAYS = [-32, -16, 0, 16, 32] as const;

const ARC_MOTES = Array.from({ length: 10 }, (_, i) => ({
  left: (i * 23 + 8) % 88 + 6,
  size: 7 + (i % 3) * 3,
  dur: 12 + (i % 4) * 2.8,
  delay: (i * 2.1) % 13,
  dx: ((i % 5) - 2) * 14,
  gem: i % 4 === 0,
}));

const ARC_STARS = [
  { left: 11, top: 20, sz: 11, dur: 4.8, delay: 1.1, gem: false },
  { left: 86, top: 24, sz: 10, dur: 5.6, delay: 3.4, gem: true },
  { left: 22, top: 58, sz: 9, dur: 6.1, delay: 2.2, gem: true },
  { left: 78, top: 68, sz: 12, dur: 5.2, delay: 4.3, gem: false },
] as const;

const GIR_MONOLITHS = [
  { left: 7, top: 26, w: 22, h: 30, dx: 10, r0: -18, r1: 6, dur: 16, delay: 2.5 },
  { left: 84, top: 22, w: 18, h: 24, dx: -12, r0: 14, r1: -10, dur: 19, delay: 7.4 },
  { left: 16, top: 66, w: 26, h: 20, dx: 14, r0: -8, r1: 16, dur: 17, delay: 11.1 },
  { left: 76, top: 56, w: 16, h: 26, dx: -8, r0: 22, r1: -4, dur: 14, delay: 4.2 },
  { left: 46, top: 76, w: 20, h: 14, dx: 9, r0: -12, r1: 10, dur: 21, delay: 9.6 },
  { left: 62, top: 18, w: 14, h: 18, dx: -10, r0: 8, r1: -16, dur: 18, delay: 14.3 },
] as const;

const GIR_EMBERS = Array.from({ length: 12 }, (_, i) => ({
  left: (i * 19 + 5) % 90 + 5,
  size: 5 + (i % 3) * 2.5,
  dur: 9.5 + (i % 4) * 2.6,
  delay: (i * 1.8) % 12,
  dx: ((i % 5) - 2) * 24,
  kind: i % 4 === 0 ? 'rib' : i % 3 === 0 ? 'void' : 'rift',
}));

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

  // Subtle themed UI cursor cue on tabs, filter chips, switches & top-bar actions for the 8 secret themes.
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

  if (team === 'arceus') {
    const stroke = dark ? '#fde047' : '#a16207';
    const gem = dark ? '#34d399' : '#059669';
    const hi = '#fefce8';
    return (
      <div className="arc-amb" aria-hidden="true">
        {ARC_RAYS.map((ang) => (
          <span key={ang} className="arc-ray" style={{ ['--ang' as string]: `${ang}deg` }} />
        ))}
        <svg className="arc-wheel" viewBox="0 0 240 240">
          <g fill="none" stroke={stroke}>
            <circle cx="120" cy="120" r="96" strokeWidth="1.4" strokeDasharray="6 6" />
            <circle cx="120" cy="120" r="78" strokeWidth="2.2" />
            <circle cx="120" cy="120" r="54" strokeWidth="1" opacity="0.7" />
            <path d="M120 8 L131 96 L232 120 L131 144 L120 232 L109 144 L8 120 L109 96 Z" strokeWidth="1.8" />
            <path d="M40 40 L120 100 L200 40 L140 120 L200 200 L120 140 L40 200 L100 120 Z" strokeWidth="0.9" opacity="0.55" />
          </g>
          <g fill={gem}>
            <polygon points="120,34 126,42 120,50 114,42" />
            <polygon points="120,190 126,198 120,206 114,198" />
            <polygon points="34,120 42,114 50,120 42,126" />
            <polygon points="190,120 198,114 206,120 198,126" />
          </g>
        </svg>
        {ARC_MOTES.map((m, i) => (
          <span
            key={i}
            className="arc-mote"
            style={{
              left: `${m.left}%`,
              width: `${m.size}px`,
              height: `${m.size}px`,
              background: `radial-gradient(circle, ${hi} 0%, ${m.gem ? gem : stroke} 42%, transparent 76%)`,
              ['--dx' as string]: `${m.dx}px`,
              ['--dur' as string]: `${m.dur}s`,
              ['--delay' as string]: `${-m.delay}s`,
            }}
          />
        ))}
        {ARC_STARS.map((s, i) => (
          <span
            key={i}
            className="arc-star"
            style={{
              left: `${s.left}%`,
              top: `${s.top}%`,
              color: s.gem ? gem : stroke,
              ['--sz' as string]: `${s.sz}px`,
              ['--dur' as string]: `${s.dur}s`,
              ['--delay' as string]: `${-s.delay}s`,
            }}
          >
            ✦
          </span>
        ))}
      </div>
    );
  }

  if (team === 'giratina') {
    const rift = dark ? '#f43f5e' : '#be123c';
    const rib = dark ? '#fbbf24' : '#b45309';
    const voidCol = dark ? '#9333ea' : '#6b21a8';
    const rock = dark ? '#2a0f3b' : '#4a1c57';
    return (
      <div className="gir-amb" aria-hidden="true">
        <span className="gir-abyss" />
        <svg className="gir-seal" viewBox="0 0 240 240">
          <g fill="none">
            <circle cx="120" cy="120" r="96" stroke={rift} strokeWidth="1.5" strokeDasharray="12 5 3 5" />
            <polygon points="120,24 203,168 37,168" stroke={rib} strokeWidth="1.8" opacity="0.85" />
            <polygon points="120,216 203,72 37,72" stroke={rift} strokeWidth="1.8" />
            <polygon points="120,56 175,120 120,184 65,120" stroke={voidCol} strokeWidth="1.3" opacity="0.8" />
            <path d="M120 14 L112 46 L128 60 L114 92 M120 226 L128 194 L112 180 L126 148" stroke={rift} strokeWidth="1.1" opacity="0.65" />
          </g>
        </svg>
        {GIR_MONOLITHS.map((m, i) => (
          <span
            key={i}
            className="gir-monolith"
            style={{
              left: `${m.left}%`,
              top: `${m.top}%`,
              width: `${m.w}px`,
              height: `${m.h}px`,
              background: `linear-gradient(155deg, ${rock} 0%, ${i % 2 === 0 ? rift : voidCol} 100%)`,
              ['--dx' as string]: `${m.dx}px`,
              ['--r0' as string]: `${m.r0}deg`,
              ['--r1' as string]: `${m.r1}deg`,
              ['--dur' as string]: `${m.dur}s`,
              ['--delay' as string]: `${-m.delay}s`,
            }}
          />
        ))}
        {GIR_EMBERS.map((e, i) => {
          const col = e.kind === 'rib' ? rib : e.kind === 'void' ? voidCol : rift;
          return (
            <span
              key={i}
              className="gir-ember"
              style={{
                left: `${e.left}%`,
                width: `${e.size}px`,
                height: `${e.size}px`,
                background: col,
                ['--dx' as string]: `${e.dx}px`,
                ['--dur' as string]: `${e.dur}s`,
                ['--delay' as string]: `${-e.delay}s`,
              }}
            />
          );
        })}
      </div>
    );
  }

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
