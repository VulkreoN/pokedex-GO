/**
 * Night-sky Shooting Stars SVG background adapted from Animata (animata.design/docs/background/shooting-stars).
 * Spawns tapered gradient streaks with radial-gradient glowing heads over a twinkling starfield,
 * recycling continuously with randomized angle, length, speed & tint.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

type GradId = 'ss-white' | 'ss-blue' | 'ss-warm';
const ACCENTS: GradId[] = ['ss-blue', 'ss-warm'];

interface Star {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  angle: number;
  len: number;
  width: number;
  duration: number;
  delay: number;
  grad: GradId;
}

interface Dot {
  id: number;
  x: number;
  y: number;
  r: number;
  o: number;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);

function makeStar(id: number, w: number, h: number, firstRun: boolean): Star {
  const angle = rand(15, 31);
  const rad = (angle * Math.PI) / 180;
  const len = rand(70, 210);
  const margin = len + 48;
  const diag = Math.hypot(w, h);
  const travel = diag + margin * 2 + rand(0, diag * 0.25);
  const fromTop = Math.random() < w / (w + h);
  const x = fromTop ? rand(-0.15 * w, 0.85 * w) : -margin - rand(0, 0.18 * w);
  const y = fromTop ? -margin - rand(0, 0.18 * h) : rand(-0.15 * h, 0.6 * h);
  return {
    id,
    x,
    y,
    dx: Math.cos(rad) * travel,
    dy: Math.sin(rad) * travel,
    angle,
    len,
    width: rand(1.1, 2.6),
    duration: rand(1.0, 2.4),
    delay: firstRun ? rand(0, 1.9) : rand(0, 0.7),
    grad: Math.random() < 0.68 ? 'ss-white' : ACCENTS[Math.floor(Math.random() * ACCENTS.length)]!,
  };
}

export function ShootingStars({ children, className = '' }: { children?: ReactNode; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dims = useRef({ w: 0, h: 0 });
  const nextId = useRef(0);
  const [stars, setStars] = useState<Star[]>([]);
  const [dots, setDots] = useState<Dot[]>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let seeded = false;

    const seed = () => {
      const r = el.getBoundingClientRect();
      dims.current = { w: r.width, h: r.height };
      const { w, h } = dims.current;
      if (!w || !h) return;
      seeded = true;

      const dotCount = Math.min(90, Math.max(28, Math.round((w * h) / 13000)));
      setDots(
        Array.from({ length: dotCount }, (_, i) => ({
          id: i,
          x: rand(0, w),
          y: rand(0, h),
          r: rand(0.45, 1.35),
          o: rand(0.2, 0.78),
        })),
      );

      if (reduced) {
        setStars([]);
        return;
      }
      const starCount = Math.min(34, Math.max(18, Math.round(w / 62)));
      setStars(Array.from({ length: starCount }, () => makeStar(nextId.current++, w, h, true)));
    };

    const frame = requestAnimationFrame(seed);
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      dims.current = { w: r.width, h: r.height };
      if (!seeded && r.width && r.height) requestAnimationFrame(seed);
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, []);

  const recycle = useCallback((id: number) => {
    const { w, h } = dims.current;
    if (!w || !h) return;
    setStars((prev) => prev.map((s) => (s.id === id ? makeStar(nextId.current++, w, h, false) : s)));
  }, []);

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      <div ref={containerRef} className="absolute inset-0 z-0 bg-gradient-to-b from-indigo-950/92 to-[#05050f]/95">
        <div
          className="absolute inset-x-0 top-1/4 h-3/4 opacity-45"
          style={{
            background:
              'radial-gradient(55% 50% at 50% 45%, rgba(76,82,180,0.45) 0%, rgba(20,22,60,0.24) 45%, rgba(5,5,15,0) 100%)',
          }}
        />
        <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="ss-white" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="ss-blue" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#9ec1ff" stopOpacity="0" />
              <stop offset="100%" stopColor="#cfe0ff" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="ss-warm" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#fde047" stopOpacity="0" />
              <stop offset="100%" stopColor="#fef3c7" stopOpacity="1" />
            </linearGradient>
            <radialGradient id="ss-glow">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>

          {dots.map((d) => (
            <circle
              key={`dot-${d.id}`}
              cx={d.x}
              cy={d.y}
              r={d.r}
              fill="#fff"
              style={
                {
                  '--o': d.o,
                  opacity: d.o,
                  animation: `ss-twinkle ${4 + (d.id % 5)}s ease-in-out ${d.id % 7}s infinite`,
                } as CSSProperties
              }
            />
          ))}

          {stars.map((s) => (
            <g key={s.id} transform={`translate(${s.x} ${s.y})`}>
              <g
                onAnimationEnd={() => recycle(s.id)}
                style={
                  {
                    '--dx': `${s.dx}px`,
                    '--dy': `${s.dy}px`,
                    opacity: 0,
                    animation: `ss-shoot ${s.duration}s cubic-bezier(0.4, 0, 0.7, 1) ${s.delay}s forwards`,
                  } as CSSProperties
                }
              >
                <g transform={`rotate(${s.angle})`}>
                  <rect x={-s.len} y={-s.width / 2} width={s.len} height={s.width} rx={s.width / 2} fill={`url(#${s.grad})`} />
                  <circle cx={0} cy={0} r={Math.max(5, s.width * 3.5)} fill="url(#ss-glow)" />
                  <circle cx={0} cy={0} r={Math.max(1.4, s.width * 1.05)} fill="#ffffff" />
                </g>
              </g>
            </g>
          ))}
        </svg>
      </div>
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
}
