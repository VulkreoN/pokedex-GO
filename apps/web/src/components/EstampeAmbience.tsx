/**
 * Living Edo ukiyo-e atmosphere for the secret Johto Legends (`hooh`) theme:
 * - Synthesizes seamless hand-laid mulberry washi paper fibres once into `--washi`.
 * - Adapts background ambience to all 6 active guardians (Ho-Oh, Entei, Suicune, Raikou, Celebi, Lugia), rendered
 *   strictly behind `#root` content (`z-index: -1`, `pointer-events: none`) and disabled under `prefers-reduced-motion`.
 * - Shows a fleeting woodblock *hanko* chapter stamp when travelling between guardians.
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useT } from '../lib/i18n.js';
import { JOHTO_GUARDIAN_META, resolveJohtoGuardian, useJohtoGuardianPref, useTeam, type JohtoGuardian } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

let washiUrl: string | null = null;

/** Fine mulberry fibres (ivory, warm ochre, raw umber) on a seamless tile. */
function washi(): string {
  if (washiUrl) return washiUrl;
  const size = 240;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return '';
  g.lineCap = 'round';
  const colors = ['#fffdf7', '#9c7840', '#fffaf0', '#7c5d32'];
  for (let i = 0; i < 640; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * Math.PI * 2;
    const l = 7 + Math.random() * 18;
    const bend = (Math.random() - 0.5) * 1.3;
    g.strokeStyle = colors[i % colors.length]!;
    g.globalAlpha = 0.032 + Math.random() * 0.075;
    g.lineWidth = 0.35 + Math.random() * 0.45;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const sx = x + ox;
        const sy = y + oy;
        if ((ox || oy) && (sx < -l || sx > size + l || sy < -l || sy > size + l)) continue;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(
          sx + Math.cos(a + bend) * l * 0.55,
          sy + Math.sin(a + bend) * l * 0.55,
          sx + Math.cos(a) * l,
          sy + Math.sin(a) * l,
        );
        g.stroke();
      }
    }
  }
  washiUrl = c.toDataURL('image/png');
  return washiUrl;
}

const HOOH_EMBERS = Array.from({ length: 14 }, (_, i) => {
  const hot = i % 3 === 0;
  const size = 2.4 + (i % 4) * 0.75;
  return {
    left: (i * 29 + 7) % 94 + 3,
    dur: 9.5 + ((i * 5) % 7),
    delay: (i * 1.45) % 13,
    dx: ((i % 7) - 3) * 16,
    size,
    bg: hot ? '#ff8b57' : '#ffd97d',
    glow: hot ? '0 0 9px 2.5px rgb(224 77 53 / 0.55)' : '0 0 8px 2px rgb(245 190 72 / 0.52)',
  };
});

const HOOH_FEATHERS = [
  { left: 10, dur: 18, delay: 1, dx: 44, rot: 26, color: '#e5b852' },
  { left: 28, dur: 22, delay: 8, dx: -36, rot: -22, color: '#d94832' },
  { left: 52, dur: 20, delay: 14, dx: 48, rot: 18, color: '#4ea87c' },
  { left: 72, dur: 24, delay: 5, dx: -42, rot: -28, color: '#4fa3d9' },
  { left: 88, dur: 19, delay: 11, dx: -30, rot: 24, color: '#a87ce6' },
];

const LUGIA_FEATHERS = [
  { left: 12, dur: 21, delay: 2, dx: -46, rot: -24, color: '#e2e8f0' },
  { left: 34, dur: 24, delay: 9, dx: -38, rot: -18, color: '#cbd5e1' },
  { left: 58, dur: 19, delay: 15, dx: -52, rot: -28, color: '#bfdbfe' },
  { left: 78, dur: 23, delay: 6, dx: -40, rot: -20, color: '#f1f5f9' },
  { left: 91, dur: 20, delay: 12, dx: -34, rot: -26, color: '#94a3b8' },
];

const LUGIA_BUBBLES = Array.from({ length: 12 }, (_, i) => ({
  left: (i * 25 + 6) % 92 + 4,
  dur: 10 + ((i * 3) % 7),
  delay: (i * 1.35) % 12,
  dx: ((i % 5) - 2) * 18,
  size: 4 + (i % 4) * 2.2,
}));

const CELEBI_PETALS = [
  { left: 8, dur: 16, delay: 1.5, dx: 46, rot: 48, color: '#f4a7c1' },
  { left: 22, dur: 20, delay: 7, dx: -38, rot: -54, color: '#8fd4be' },
  { left: 37, dur: 18, delay: 12, dx: 52, rot: 42, color: '#f8bfd3' },
  { left: 53, dur: 22, delay: 4, dx: -44, rot: -46, color: '#a7e3cf' },
  { left: 67, dur: 17, delay: 9.5, dx: 40, rot: 56, color: '#f4a7c1' },
  { left: 81, dur: 21, delay: 14, dx: -34, rot: -38, color: '#e8d08e' },
  { left: 92, dur: 19, delay: 5.5, dx: -48, rot: 44, color: '#f8bfd3' },
];

const CELEBI_FIREFLIES = Array.from({ length: 10 }, (_, i) => {
  const gold = i % 2 === 0;
  return {
    left: (i * 31 + 9) % 90 + 5,
    dur: 9 + ((i * 4) % 6),
    delay: (i * 1.4) % 11,
    dx: ((i % 5) - 2) * 22,
    size: 2.6 + (i % 3) * 0.85,
    bg: gold ? '#fde68a' : '#a7f3d0',
    glow: gold ? '0 0 9px 2.5px rgb(245 208 100 / 0.52)' : '0 0 9px 2.5px rgb(110 218 182 / 0.5)',
  };
});

const RAIKOU_SPARKS = Array.from({ length: 14 }, (_, i) => {
  const cyan = i % 3 === 0;
  const size = 3 + (i % 3) * 1.1;
  return {
    left: (i * 27 + 5) % 94 + 3,
    dur: 5.8 + ((i * 3) % 5) * 0.9,
    delay: (i * 0.95) % 8,
    dx: ((i % 5) - 2) * 34,
    size,
    bg: cyan ? '#7dd3fc' : '#fde047',
    glow: cyan ? '0 0 10px 2.5px rgb(56 189 248 / 0.6)' : '0 0 10px 2.5px rgb(250 204 21 / 0.6)',
  };
});

const ENTEI_EMBERS = Array.from({ length: 18 }, (_, i) => {
  const kind = i % 3;
  const size = 2.5 + (i % 4) * 0.95;
  return {
    left: (i * 19 + 4) % 94 + 3,
    dur: 6.5 + ((i * 4) % 6),
    delay: (i * 1.05) % 10,
    dx: ((i % 7) - 3) * 22,
    size,
    bg: kind === 0 ? '#f04832' : kind === 1 ? '#ff8e3c' : '#ffe082',
    glow:
      kind === 0
        ? '0 0 11px 3px rgb(220 53 34 / 0.6)'
        : kind === 1
          ? '0 0 10px 2.5px rgb(249 115 22 / 0.56)'
          : '0 0 9px 2px rgb(251 191 36 / 0.55)',
  };
});

const SUICUNE_MOTES = Array.from({ length: 14 }, (_, i) => {
  const lotus = i % 4 === 0;
  const size = 3.2 + (i % 3) * 1.2;
  return {
    left: (i * 23 + 6) % 94 + 3,
    dur: 11 + ((i * 5) % 8),
    delay: (i * 1.4) % 12,
    dx: 38 + (i % 4) * 18,
    size,
    bg: lotus ? '#d8b4fe' : '#bae6fd',
    glow: lotus ? '0 0 9px 2px rgb(192 132 252 / 0.45)' : '0 0 9px 2px rgb(56 189 248 / 0.48)',
  };
});

export function EstampeAmbience() {
  const team = useTeam();
  const t = useT();
  const { dark } = useTheme();
  const { pathname } = useLocation();
  const pref = useJohtoGuardianPref();
  const guardian = resolveJohtoGuardian(pathname, pref);
  const prevGuardian = useRef<JohtoGuardian | null>(null);
  const [stamp, setStamp] = useState<{ guardian: JohtoGuardian; visible: boolean }>({ guardian, visible: false });

  useEffect(() => {
    if (team !== 'hooh') {
      prevGuardian.current = null;
      return;
    }
    const url = washi();
    if (!url) return;
    const root = document.documentElement;
    root.style.setProperty('--washi', `url(${url})`);
    return () => {
      root.style.removeProperty('--washi');
    };
  }, [team]);

  // Fleeting Edo hanko chapter stamp when crossing between guardians (skipped on first mount).
  useEffect(() => {
    if (team !== 'hooh') return;
    if (prevGuardian.current === null) {
      prevGuardian.current = guardian;
      return;
    }
    if (prevGuardian.current === guardian) return;
    prevGuardian.current = guardian;
    setStamp({ guardian, visible: true });
    const hideId = window.setTimeout(() => {
      setStamp((s) => ({ ...s, visible: false }));
    }, 1150);
    return () => window.clearTimeout(hideId);
  }, [team, guardian]);

  if (team !== 'hooh') return null;

  const stampMeta = JOHTO_GUARDIAN_META[stamp.guardian];

  return (
    <>
      <div className={`hooh-embers johto-amb-${guardian}`} aria-hidden="true">
        {guardian === 'hooh' && (
          <>
            {HOOH_FEATHERS.map((f, i) => (
              <span
                key={`f-${i}`}
                className="johto-feather"
                style={{
                  left: `${f.left}%`,
                  animationDuration: `${f.dur}s`,
                  animationDelay: `${-f.delay}s`,
                  ['--dx' as string]: `${f.dx}px`,
                  ['--rot' as string]: `${f.rot}deg`,
                }}
              >
                <svg viewBox="0 0 14 28" width="13" height="26">
                  <path d="M7 1.5C12.5 7 12.5 18 7 25C1.5 18 1.5 7 7 1.5Z" fill={f.color} fillOpacity={dark ? 0.42 : 0.34} />
                  <path d="M7 27V4" stroke={dark ? '#fff7dc' : '#4a2b10'} strokeOpacity={dark ? 0.45 : 0.3} strokeWidth="0.9" />
                </svg>
              </span>
            ))}
            {dark &&
              HOOH_EMBERS.map((e, i) => (
                <span
                  key={`e-${i}`}
                  className="hooh-ember"
                  style={{
                    left: `${e.left}%`,
                    width: `${e.size}px`,
                    height: `${e.size}px`,
                    background: e.bg,
                    boxShadow: e.glow,
                    animationDuration: `${e.dur}s`,
                    animationDelay: `${-e.delay}s`,
                    ['--dx' as string]: `${e.dx}px`,
                  }}
                />
              ))}
          </>
        )}

        {guardian === 'entei' && (
          <>
            <span className="johto-heat" />
            {ENTEI_EMBERS.map((e, i) => (
              <span
                key={`en-${i}`}
                className="hooh-ember"
                style={{
                  left: `${e.left}%`,
                  width: `${e.size}px`,
                  height: `${e.size}px`,
                  background: e.bg,
                  boxShadow: dark ? e.glow : 'none',
                  animationDuration: `${e.dur}s`,
                  animationDelay: `${-e.delay}s`,
                  ['--dx' as string]: `${e.dx}px`,
                }}
              />
            ))}
          </>
        )}

        {guardian === 'suicune' && (
          <>
            <span className="johto-aurora" />
            {SUICUNE_MOTES.map((m, i) => (
              <span
                key={`s-${i}`}
                className="johto-mist"
                style={{
                  left: `${m.left}%`,
                  width: `${m.size}px`,
                  height: `${m.size}px`,
                  background: m.bg,
                  boxShadow: dark ? m.glow : 'none',
                  animationDuration: `${m.dur}s`,
                  animationDelay: `${-m.delay}s`,
                  ['--dx' as string]: `${m.dx}px`,
                }}
              />
            ))}
          </>
        )}

        {guardian === 'raikou' && (
          <>
            <span className="johto-lightning" />
            {RAIKOU_SPARKS.map((s, i) => (
              <span
                key={`r-${i}`}
                className="johto-spark"
                style={{
                  left: `${s.left}%`,
                  width: `${s.size}px`,
                  height: `${s.size}px`,
                  background: s.bg,
                  boxShadow: dark ? s.glow : 'none',
                  animationDuration: `${s.dur}s`,
                  animationDelay: `${-s.delay}s`,
                  ['--dx' as string]: `${s.dx}px`,
                }}
              />
            ))}
          </>
        )}

        {guardian === 'celebi' && (
          <>
            <span className="johto-time-ring" />
            <span className="johto-time-ring" style={{ animationDelay: '-6s' }} />
            {CELEBI_PETALS.map((p, i) => (
              <span
                key={`cp-${i}`}
                className="johto-petal"
                style={{
                  left: `${p.left}%`,
                  animationDuration: `${p.dur}s`,
                  animationDelay: `${-p.delay}s`,
                  ['--dx' as string]: `${p.dx}px`,
                  ['--rot' as string]: `${p.rot}deg`,
                }}
              >
                <svg viewBox="0 0 12 16" width="11" height="15">
                  <path d="M6 1C10 4 11 11 6 15C1 11 2 4 6 1ZM6 1L5 3.5L6 2.8L7 3.5Z" fill={p.color} fillOpacity={dark ? 0.56 : 0.48} />
                </svg>
              </span>
            ))}
            {CELEBI_FIREFLIES.map((ff, i) => (
              <span
                key={`cf-${i}`}
                className="hooh-ember"
                style={{
                  left: `${ff.left}%`,
                  width: `${ff.size}px`,
                  height: `${ff.size}px`,
                  background: ff.bg,
                  boxShadow: dark ? ff.glow : 'none',
                  animationDuration: `${ff.dur}s`,
                  animationDelay: `${-ff.delay}s`,
                  ['--dx' as string]: `${ff.dx}px`,
                }}
              />
            ))}
          </>
        )}

        {guardian === 'lugia' && (
          <>
            <span className="johto-moonwash" />
            {LUGIA_FEATHERS.map((f, i) => (
              <span
                key={`lf-${i}`}
                className="johto-feather"
                style={{
                  left: `${f.left}%`,
                  animationDuration: `${f.dur}s`,
                  animationDelay: `${-f.delay}s`,
                  ['--dx' as string]: `${f.dx}px`,
                  ['--rot' as string]: `${f.rot}deg`,
                }}
              >
                <svg viewBox="0 0 14 28" width="13" height="26">
                  <path d="M7 1.5C12.5 7 12.5 18 7 25C1.5 18 1.5 7 7 1.5Z" fill={f.color} fillOpacity={dark ? 0.44 : 0.36} />
                  <path d="M7 27V4" stroke={dark ? '#f8fafc' : '#1e355e'} strokeOpacity={dark ? 0.5 : 0.34} strokeWidth="0.9" />
                </svg>
              </span>
            ))}
            {LUGIA_BUBBLES.map((b, i) => (
              <span
                key={`lb-${i}`}
                className="johto-bubble"
                style={{
                  left: `${b.left}%`,
                  width: `${b.size}px`,
                  height: `${b.size}px`,
                  animationDuration: `${b.dur}s`,
                  animationDelay: `${-b.delay}s`,
                  ['--dx' as string]: `${b.dx}px`,
                }}
              />
            ))}
          </>
        )}
      </div>

      <div className="johto-stamp-toast" data-visible={stamp.visible ? 'true' : 'false'} aria-hidden="true">
        <span className="johto-hanko h-7 w-7 -rotate-3 text-sm">{stampMeta.kanji}</span>
        <div className="min-w-0 pr-1">
          <p className="johto-serif text-xs font-bold leading-tight text-ink">{t.johto_guardians[stamp.guardian]}</p>
          <p className="text-[11px] leading-tight text-ink-3">{t.johto_shrines[stamp.guardian]}</p>
        </div>
        <span className="johto-daisen border-l border-line/70 pl-1.5 text-[10px] font-bold text-ink-3">
          {stampMeta.daisen}
        </span>
      </div>
    </>
  );
}
