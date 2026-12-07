/**
 * Living Edo ukiyo-e atmosphere for the secret Johto Legends (`hooh`) theme:
 * - Synthesizes seamless hand-laid mulberry washi paper fibres once into `--washi`.
 * - Adapts background ambience to all 6 active guardians (Ho-Oh, Entei, Suicune, Raikou, Celebi, Lugia), rendered
 *   strictly behind `#root` content (`z-index: -1`, `pointer-events: none`) and disabled under `prefers-reduced-motion`.
 * - Shows a fleeting woodblock *hanko* chapter stamp when travelling between guardians.
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { playSuzu } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';
import { JOHTO_GUARDIAN_META, resolveJohtoGuardian, useJohtoGuardianPref, useTeam, type JohtoGuardian } from '../lib/team.js';
import { useTheme } from '../lib/theme.js';

let washiUrl: string | null = null;

/** Fine mulberry fibres (ivory, warm ochre, raw umber) on a lightweight seamless 180px tile. */
function washi(): string {
  if (washiUrl) return washiUrl;
  const size = 180;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return '';
  g.lineCap = 'round';
  const colors = ['#fffdf7', '#9c7840', '#fffaf0', '#7c5d32'];
  for (let i = 0; i < 320; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = Math.random() * Math.PI * 2;
    const l = 6 + Math.random() * 14;
    const bend = (Math.random() - 0.5) * 1.25;
    g.strokeStyle = colors[i % colors.length]!;
    g.globalAlpha = 0.03 + Math.random() * 0.068;
    g.lineWidth = 0.35 + Math.random() * 0.4;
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

const orbGrad = (core: string, halo: string) => `radial-gradient(circle, ${core} 0%, ${core} 26%, ${halo} 52%, transparent 74%)`;

const HOOH_EMBERS = Array.from({ length: 9 }, (_, i) => {
  const hot = i % 3 === 0;
  return {
    left: (i * 31 + 7) % 92 + 4,
    dur: 10 + ((i * 5) % 7),
    delay: (i * 1.7) % 13,
    dx: ((i % 7) - 3) * 16,
    size: 8 + (i % 4) * 2.5,
    bg: hot ? orbGrad('#ff9a66', 'rgb(224 77 53 / 0.42)') : orbGrad('#ffe28f', 'rgb(245 190 72 / 0.4)'),
  };
});

const HOOH_FEATHERS = [
  { left: 12, dur: 19, delay: 1, dx: 44, rot: 26, color: '#e5b852' },
  { left: 36, dur: 22, delay: 8, dx: -36, rot: -22, color: '#d94832' },
  { left: 64, dur: 21, delay: 14, dx: 46, rot: 18, color: '#4ea87c' },
  { left: 86, dur: 20, delay: 5, dx: -34, rot: -24, color: '#4fa3d9' },
];

const LUGIA_FEATHERS = [
  { left: 14, dur: 21, delay: 2, dx: -44, rot: -24, color: '#e2e8f0' },
  { left: 40, dur: 24, delay: 9, dx: -38, rot: -18, color: '#cbd5e1' },
  { left: 66, dur: 20, delay: 15, dx: -48, rot: -26, color: '#bfdbfe' },
  { left: 89, dur: 22, delay: 6, dx: -34, rot: -20, color: '#f1f5f9' },
];

const LUGIA_BUBBLES = Array.from({ length: 8 }, (_, i) => ({
  left: (i * 29 + 6) % 90 + 5,
  dur: 11 + ((i * 3) % 7),
  delay: (i * 1.65) % 12,
  dx: ((i % 5) - 2) * 18,
  size: 4.5 + (i % 4) * 2,
}));

const CELEBI_PETALS = [
  { left: 10, dur: 17, delay: 1.5, dx: 44, rot: 48, color: '#f4a7c1' },
  { left: 30, dur: 20, delay: 7, dx: -38, rot: -52, color: '#8fd4be' },
  { left: 52, dur: 19, delay: 12, dx: 48, rot: 42, color: '#f8bfd3' },
  { left: 72, dur: 21, delay: 4, dx: -42, rot: -44, color: '#e8d08e' },
  { left: 90, dur: 18, delay: 9.5, dx: -46, rot: 44, color: '#f4a7c1' },
];

const CELEBI_FIREFLIES = Array.from({ length: 7 }, (_, i) => {
  const gold = i % 2 === 0;
  return {
    left: (i * 33 + 9) % 88 + 6,
    dur: 9.5 + ((i * 4) % 6),
    delay: (i * 1.6) % 11,
    dx: ((i % 5) - 2) * 22,
    size: 8.5 + (i % 3) * 2.5,
    bg: gold ? orbGrad('#fef08a', 'rgb(245 208 100 / 0.42)') : orbGrad('#a7f3d0', 'rgb(110 218 182 / 0.4)'),
  };
});

const RAIKOU_SPARKS = Array.from({ length: 9 }, (_, i) => {
  const cyan = i % 3 === 0;
  return {
    left: (i * 29 + 5) % 92 + 4,
    dur: 6.2 + ((i * 3) % 5) * 0.9,
    delay: (i * 1.15) % 8,
    dx: ((i % 5) - 2) * 32,
    size: 7.5 + (i % 3) * 2.2,
    bg: cyan ? orbGrad('#bae6fd', 'rgb(56 189 248 / 0.45)') : orbGrad('#fef08a', 'rgb(250 204 21 / 0.45)'),
  };
});

const ENTEI_EMBERS = Array.from({ length: 11 }, (_, i) => {
  const kind = i % 3;
  return {
    left: (i * 23 + 4) % 92 + 4,
    dur: 7 + ((i * 4) % 6),
    delay: (i * 1.25) % 10,
    dx: ((i % 7) - 3) * 22,
    size: 8.5 + (i % 4) * 2.6,
    bg:
      kind === 0
        ? orbGrad('#f87171', 'rgb(220 53 34 / 0.45)')
        : kind === 1
          ? orbGrad('#fb923c', 'rgb(249 115 22 / 0.42)')
          : orbGrad('#fde68a', 'rgb(251 191 36 / 0.42)'),
  };
});

const SUICUNE_MOTES = Array.from({ length: 9 }, (_, i) => {
  const lotus = i % 3 === 0;
  return {
    left: (i * 27 + 6) % 92 + 4,
    dur: 11.5 + ((i * 5) % 7),
    delay: (i * 1.6) % 12,
    dx: 38 + (i % 4) * 16,
    size: 8 + (i % 3) * 2.5,
    bg: lotus ? orbGrad('#e9d5ff', 'rgb(192 132 252 / 0.36)') : orbGrad('#e0f2fe', 'rgb(56 189 248 / 0.38)'),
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
  const prevPath = useRef(pathname);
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
    if (prevPath.current !== pathname) playSuzu(guardian, 0.52);
    setStamp({ guardian, visible: true });
    const hideId = window.setTimeout(() => {
      setStamp((s) => ({ ...s, visible: false }));
    }, 1150);
    return () => window.clearTimeout(hideId);
  }, [team, guardian]);

  useEffect(() => {
    prevPath.current = pathname;
  }, [pathname]);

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
