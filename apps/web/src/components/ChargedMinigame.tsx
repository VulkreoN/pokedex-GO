import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PokemonType } from '@mydexpogo/shared';
import { playBattleSfx } from '../lib/battleAudio.js';
import { pogoTypeIconUrl } from './PvpTypeIcon.js';
import { TYPE_COLORS } from './TypeBadge.js';

export type ChargeMult = 1 | 0.75 | 0.5 | 0.25;

interface Props {
  moveType: PokemonType;
  moveLabel: string;
  lang: 'fr' | 'en';
  sfxOn: boolean;
  onComplete: (mult: ChargeMult) => void;
}

interface BubbleSpec {
  id: number;
  startMs: number;
  durMs: number;
  size: number;
  /** Type-specific track parameters */
  lane: number;
  wave: number;
  sign: -1 | 1;
  phase: number;
}

interface PopBurst {
  id: number;
  x: number;
  y: number;
}

const TOTAL_DURATION_MS = 2850;
const BUBBLE_COUNT = 20;

export function chargedRating(popped: number, total: number, lang: 'fr' | 'en'): { label: string; mult: ChargeMult; tone: string } {
  const ratio = popped / Math.max(1, total);
  if (ratio >= 0.75) {
    return {
      label: lang === 'fr' ? 'EXCELLENT !' : 'EXCELLENT!',
      mult: 1,
      tone: 'from-yellow-200 via-amber-300 to-orange-400',
    };
  }
  if (ratio >= 0.45) {
    return {
      label: lang === 'fr' ? 'SUPER !' : 'GREAT!',
      mult: 0.75,
      tone: 'from-amber-200 via-yellow-300 to-amber-400',
    };
  }
  if (ratio >= 0.2) {
    return {
      label: lang === 'fr' ? 'JOLI !' : 'NICE!',
      mult: 0.5,
      tone: 'from-sky-200 via-cyan-300 to-sky-400',
    };
  }
  return {
    label: lang === 'fr' ? 'SOUS-CHARGÉ' : 'UNDERCHARGE',
    mult: 0.25,
    tone: 'from-slate-200 via-white to-slate-300',
  };
}

/** Generate spawn timings & lanes for all 18 Pokémon GO type-specific charged move patterns. */
export function buildBubbleSpecs(type: PokemonType): BubbleSpec[] {
  return Array.from({ length: BUBBLE_COUNT }, (_, i) => {
    const wave = Math.floor(i / 5);
    const lane = i % 5;
    const sign: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const phase = (i / BUBBLE_COUNT) * Math.PI * 2;
    let startMs = i * 95;
    let durMs = 1500;
    let size = 44 + (i % 3) * 4;

    switch (type) {
      case 'fire':
        startMs = wave * 360 + lane * 68;
        durMs = 1520;
        break;
      case 'water':
        startMs = i * 88;
        durMs = 1580;
        break;
      case 'grass':
        startMs = wave * 340 + lane * 70;
        durMs = 1480;
        break;
      case 'electric':
        startMs = i * 82;
        durMs = 1280;
        size = 42 + (i % 3) * 4;
        break;
      case 'ice':
        startMs = wave * 360 + lane * 62;
        durMs = 1450;
        break;
      case 'fighting':
        startMs = Math.floor(i / 4) * 320 + (i % 4) * 55;
        durMs = 1250;
        size = 46 + (i % 2) * 5;
        break;
      case 'poison':
        startMs = wave * 380 + lane * 82;
        durMs = 1720;
        size = 46 + (i % 3) * 6;
        break;
      case 'ground':
        startMs = wave * 420 + lane * 35;
        durMs = 1480;
        size = 44 + (i % 2) * 4;
        break;
      case 'flying':
        startMs = i * 88;
        durMs = 1560;
        break;
      case 'psychic':
        startMs = i * 75;
        durMs = 1750;
        break;
      case 'bug':
        startMs = i * 80;
        durMs = 1550;
        size = 42 + (i % 3) * 4;
        break;
      case 'rock':
        startMs = wave * 340 + lane * 68;
        durMs = 1360;
        size = 46 + (i % 3) * 5;
        break;
      case 'ghost':
        startMs = i * 68;
        durMs = 1800;
        break;
      case 'dragon':
        startMs = i * 82;
        durMs = 1620;
        break;
      case 'dark':
        startMs = Math.floor(i / 2) * 145 + (i % 2) * 20;
        durMs = 1460;
        break;
      case 'steel':
        startMs = wave * 360 + lane * 55;
        durMs = 1360;
        break;
      case 'fairy':
        startMs = i * 85;
        durMs = 1560;
        break;
      default: // normal
        startMs = Math.floor(i / 5) * 380 + (i % 5) * 35;
        durMs = 1480;
        break;
    }

    return { id: i, startMs, durMs, size, lane, wave, sign, phase };
  });
}

/**
 * Sample normalized (x%, y%, scale, opacity) along each of the 18 authentic Pokémon GO minigame trajectories
 * for bubble lifecycle progress `u` in `[0, 1]`.
 */
export function sampleBubblePos(type: PokemonType, b: BubbleSpec, u: number): { x: number; y: number; scale: number; opacity: number } {
  const fade = u < 0.12 ? u / 0.12 : u > 0.86 ? (1 - u) / 0.14 : 1;
  const opacity = Math.max(0, Math.min(1, fade));
  let x = 50;
  let y = 50;
  let scale = 0.88 + 0.18 * Math.sin(u * Math.PI);

  switch (type) {
    case 'fire': {
      // Rising wavy flame pillars from bottom
      const baseX = 18 + b.lane * 16 + ((b.wave % 2) * 6 - 3);
      x = baseX + Math.sin(u * Math.PI * 2.5 + b.phase) * 7;
      y = 92 - u * 80;
      break;
    }
    case 'water': {
      // Authentic Pokémon GO Water geyser fountain fanning outward left & right from bottom-center
      const spread = (b.lane - 2) * 16 + b.sign * 5;
      x = 50 + spread * (0.25 + 0.95 * u);
      const rise = 1 - Math.pow(u * 1.45 - 0.82, 2); // peaks cleanly around u ≈ 0.56
      y = 90 - rise * 70;
      scale = 0.8 + 0.28 * Math.sin(u * Math.PI);
      break;
    }
    case 'grass': {
      // Sweeping diagonal gusts of leaves arcing right-to-left across the stage
      const bandY = 20 + b.lane * 13 + (b.wave % 2) * 4;
      x = 94 - u * 88;
      y = bandY + u * 26 + Math.sin(u * Math.PI * 2 + b.phase) * 7;
      break;
    }
    case 'electric': {
      // Sharp zigzagging lightning bolts dropping top-to-bottom
      const colX = 24 + (b.id % 3) * 26;
      const zig = Math.floor(u * 5) % 2 === 0 ? 1 : -1;
      const frac = (u * 5) % 1;
      x = colX + zig * (frac * 14 - 7);
      y = 10 + u * 82;
      break;
    }
    case 'ice': {
      // Alternating diagonal blizzard sheets cascading from upper corners with clean perpendicular spread
      const leftToRight = b.wave % 2 === 0;
      const spread = (b.lane - 2) * 14;
      x = leftToRight ? 10 + u * 78 + spread * 0.55 : 90 - u * 78 - spread * 0.55;
      y = 14 + u * 72 - spread * 0.45;
      break;
    }
    case 'fighting': {
      // Rapid punches bursting radially from the center in 4-beat combos
      const angle = (b.id % 4) * (Math.PI / 2) + Math.PI / 4 + b.wave * 0.32;
      const r = 6 + u * 40;
      x = 50 + Math.cos(angle) * r;
      y = 52 + Math.sin(angle) * r * 0.86;
      scale = 0.72 + 0.42 * Math.sin(u * Math.PI);
      break;
    }
    case 'poison': {
      // Heavy cauldron bubbles swaying widely while floating up & swelling
      const baseX = 18 + b.lane * 16;
      x = baseX + Math.sin(u * Math.PI * 2 + b.phase) * 11;
      y = 92 - u * 78;
      scale = 0.78 + u * 0.4;
      break;
    }
    case 'ground': {
      // Horizontal seismic quake rows jolting upward with lateral tremor
      const baseX = 14 + b.lane * 18;
      const tremor = Math.sin(u * Math.PI * 10 + b.id) * 2.8;
      x = baseX + tremor;
      y = 90 - u * 74;
      break;
    }
    case 'flying': {
      // Twin sweeping wind ribbons crossing left-to-right in looping waves
      const upper = b.id % 2 === 0;
      x = 6 + u * 88;
      y = (upper ? 34 : 66) + Math.sin(u * Math.PI * 2.2 + (upper ? 0 : Math.PI)) * 14;
      break;
    }
    case 'psychic': {
      // Rotating hypnotic spiral orbiting smoothly around center
      const theta = b.phase + u * Math.PI * 2.4;
      const r = 10 + u * 34;
      x = 50 + Math.cos(theta) * r;
      y = 50 + Math.sin(theta) * r * 0.82;
      break;
    }
    case 'bug': {
      // Fast figure-8 / Lissajous swarm darting back and forth
      const t = u * Math.PI * 2 + b.phase;
      x = 50 + Math.sin(t) * 38;
      y = 50 + Math.sin(t * 2) * 26;
      break;
    }
    case 'rock': {
      // Accelerating heavy rockslide dropping top-to-bottom
      const baseX = 16 + b.lane * 17 + ((b.wave % 2) * 5 - 2.5);
      x = baseX + b.sign * u * 3;
      y = 10 + Math.pow(u, 1.45) * 84;
      break;
    }
    case 'ghost': {
      // Counter-rotating spectral wisp rings around the center
      const outer = b.id % 2 === 0;
      const dir = outer ? 1 : -1;
      const theta = b.phase + dir * u * Math.PI * 1.9;
      const r = outer ? 34 : 18;
      x = 50 + Math.cos(theta) * r;
      y = 50 + Math.sin(theta) * r * 0.82;
      break;
    }
    case 'dragon': {
      // Ascending twin dragon double-helix spiraling bottom-to-top
      const strand = b.id % 2 === 0 ? 0 : Math.PI;
      const theta = u * Math.PI * 3 + strand + b.wave * 0.35;
      x = 50 + Math.sin(theta) * 30;
      y = 92 - u * 82;
      scale = 0.82 + 0.25 * (Math.cos(theta) * 0.5 + 0.5);
      break;
    }
    case 'dark': {
      // Shadow tides converging inward from left and right edges toward center
      const fromLeft = b.id % 2 === 0;
      const bandY = 20 + ((Math.floor(b.id / 2) % 5) * 15);
      x = fromLeft ? 6 + u * 44 : 94 - u * 44;
      y = bandY + Math.sin(u * Math.PI * 2 + b.phase) * 6;
      break;
    }
    case 'steel': {
      // Crisp intersecting diagonal blade slashes across the center (X-pattern)
      const diagA = b.wave % 2 === 0;
      const spread = (b.lane - 2) * 6;
      x = diagA ? 12 + u * 76 + spread : 88 - u * 76 + spread;
      y = 14 + u * 74 - spread * 0.6;
      break;
    }
    case 'fairy': {
      // Shimmering rainbow / heart-like arch sweeping gracefully across upper-mid screen
      const sweep = b.id % 2 === 0 ? u : 1 - u;
      x = 12 + sweep * 76;
      const arch = Math.sin(sweep * Math.PI);
      y = 74 - arch * 52 + Math.sin(u * Math.PI * 3 + b.phase) * 4;
      break;
    }
    default: {
      // Normal: expanding concentric circular rings from center
      const angle = (b.lane / 5) * Math.PI * 2 + b.wave * 0.45;
      const r = 6 + u * 38;
      x = 50 + Math.cos(angle) * r;
      y = 50 + Math.sin(angle) * r * 0.85;
      break;
    }
  }

  return {
    x: Math.max(6, Math.min(94, x)),
    y: Math.max(10, Math.min(92, y)),
    scale,
    opacity,
  };
}

/** Distance squared from point (px, py) to line segment (ax, ay)-(bx, by) for zero-miss fast swipe hit detection. */
function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

export function ChargedMinigame({ moveType, moveLabel, lang, sfxOn, onComplete }: Props) {
  const specs = useMemo(() => buildBubbleSpecs(moveType), [moveType]);
  const iconUrl = useMemo(() => pogoTypeIconUrl(moveType, false), [moveType]);
  const color = TYPE_COLORS[moveType] ?? '#38bdf8';

  const reduceMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef(false);
  const poppedRef = useRef<Set<number>>(new Set());
  const prevPtrRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);
  const burstIdRef = useRef(0);

  const [elapsedMs, setElapsedMs] = useState(0);
  const [poppedCount, setPoppedCount] = useState(0);
  const [bursts, setBursts] = useState<PopBurst[]>([]);
  const [pointerGlow, setPointerGlow] = useState<{ x: number; y: number } | null>(null);
  const [swipeTrail, setSwipeTrail] = useState<{ x: number; y: number }[]>([]);

  const finish = useCallback(
    (override?: ChargeMult) => {
      if (doneRef.current) return;
      doneRef.current = true;
      const mult = override ?? chargedRating(poppedRef.current.size, specs.length, lang).mult;
      onComplete(mult);
    },
    [specs.length, lang, onComplete],
  );

  // 60 fps animation loop + automatic completion at TOTAL_DURATION_MS
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = now - start;
      setElapsedMs(dt);
      if (dt >= TOTAL_DURATION_MS) {
        finish();
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [finish]);

  // Compute current active bubbles for rendering and hit testing
  const liveBubbles = useMemo(() => {
    return specs.map((b) => {
      const rawU = reduceMotion ? 0.5 : (elapsedMs - b.startMs) / b.durMs;
      const active = reduceMotion ? true : rawU >= 0 && rawU <= 1;
      const u = Math.max(0, Math.min(1, rawU));
      const pos = sampleBubblePos(moveType, b, u);
      return { spec: b, active, pos };
    });
  }, [specs, moveType, elapsedMs, reduceMotion]);

  const liveBubblesRef = useRef(liveBubbles);
  liveBubblesRef.current = liveBubbles;

  const checkHits = useCallback(
    (clientX: number, clientY: number, isStart: boolean) => {
      const box = stageRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0 || box.height <= 0) return;
      const x = clientX - box.left;
      const y = clientY - box.top;
      setPointerGlow({ x, y });
      if (!reduceMotion) {
        setSwipeTrail((old) => (isStart ? [{ x, y }] : [...old.slice(-9), { x, y }]));
      }
      const prev = isStart || !prevPtrRef.current ? { x, y } : prevPtrRef.current;
      prevPtrRef.current = { x, y };

      let newlyPopped = 0;
      const newBursts: PopBurst[] = [];
      for (const item of liveBubblesRef.current) {
        if (!item.active || poppedRef.current.has(item.spec.id)) continue;
        const bx = (item.pos.x / 100) * box.width;
        const by = (item.pos.y / 100) * box.height;
        const hitR = item.spec.size * 0.55 + 18;
        if (distToSegmentSq(bx, by, prev.x, prev.y, x, y) <= hitR * hitR) {
          poppedRef.current.add(item.spec.id);
          newlyPopped++;
          newBursts.push({ id: ++burstIdRef.current, x: bx, y: by });
        }
      }
      if (newlyPopped > 0) {
        setPoppedCount(poppedRef.current.size);
        playBattleSfx('ready', sfxOn);
        setBursts((old) => [...old.slice(-8), ...newBursts]);
        window.setTimeout(() => {
          const ids = new Set(newBursts.map((nb) => nb.id));
          setBursts((old) => old.filter((o) => !ids.has(o.id)));
        }, 320);
      }
    },
    [sfxOn, reduceMotion],
  );

  const rating = chargedRating(poppedCount, specs.length, lang);
  const progressPct = Math.max(0, Math.min(100, 100 - (100 * elapsedMs) / TOTAL_DURATION_MS));

  return (
    <div
      onPointerDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        checkHits(e.clientX, e.clientY, true);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        // Allow both press-drag (touch & mouse) AND effortless mouse hover-swipe on desktop!
        if (draggingRef.current || e.pointerType === 'mouse') {
          checkHits(e.clientX, e.clientY, !prevPtrRef.current);
        }
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        draggingRef.current = false;
        prevPtrRef.current = null;
        setPointerGlow(null);
        setSwipeTrail([]);
      }}
      onPointerLeave={() => {
        draggingRef.current = false;
        prevPtrRef.current = null;
        setPointerGlow(null);
        setSwipeTrail([]);
      }}
      className="absolute inset-0 z-30 flex flex-col items-center justify-between overflow-hidden bg-slate-950/60 p-3 backdrop-blur-[2px] touch-none select-none"
      role="region"
      aria-label={moveLabel}
    >
      {/* Top countdown bar + authentic escalating rating banner */}
      <div className="pointer-events-none relative z-20 mt-4 flex w-full max-w-[280px] flex-col items-center text-center">
        <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15 ring-1 ring-white/25">
          <div
            className="h-full rounded-full transition-none"
            style={{ width: `${progressPct}%`, backgroundColor: color }}
          />
        </div>
        <p
          key={poppedCount === 0 ? 'ready' : rating.label}
          className={`pogo-countdown-pop text-2xl font-black tracking-tight drop-shadow-[0_3px_10px_rgba(0,0,0,0.95)] sm:text-3xl ${
            poppedCount === 0
              ? 'text-white'
              : rating.mult >= 1
                ? 'text-amber-300'
                : rating.mult >= 0.75
                  ? 'text-yellow-200'
                  : rating.mult >= 0.5
                    ? 'text-sky-200'
                    : 'text-slate-100'
          }`}
        >
          {poppedCount === 0
            ? (lang === 'fr' ? 'Prêt ? Glisse !' : 'Ready? Swipe!')
            : rating.label}
        </p>
        <p className="tnum mt-0.5 text-[11px] font-bold text-white/85 drop-shadow">
          {moveLabel} · {poppedCount}/{specs.length}
        </p>
      </div>

      {/* Interactive 60 fps bubble playfield */}
      <div ref={stageRef} className="relative flex-1 w-full overflow-hidden">
        {/* Authentic luminous swipe ribbon trail */}
        {swipeTrail.length >= 2 && (
          <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible" aria-hidden="true">
            <polyline
              points={swipeTrail.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              fill="none"
              stroke={color}
              strokeOpacity="0.58"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polyline
              points={swipeTrail.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.92"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}

        {/* Soft swipe cursor halo */}
        {pointerGlow && (
          <span
            className="pointer-events-none absolute -ml-5 -mt-5 h-10 w-10 rounded-full opacity-75 blur-[1px]"
            style={{
              left: pointerGlow.x,
              top: pointerGlow.y,
              background: `radial-gradient(circle, rgba(255,255,255,0.95) 0%, ${color} 55%, transparent 72%)`,
            }}
            aria-hidden="true"
          />
        )}

        {/* Popped bubble expanding rings */}
        {bursts.map((br) => (
          <span
            key={br.id}
            className="pogo-bubble-pop pointer-events-none absolute -ml-7 -mt-7 h-14 w-14 rounded-full border-2 border-white"
            style={{ left: br.x, top: br.y, boxShadow: `0 0 14px ${color}` }}
            aria-hidden="true"
          />
        ))}

        {/* Parametric animated official-icon bubbles */}
        {liveBubbles.map(({ spec, active, pos }) => {
          if (!active || poppedRef.current.has(spec.id)) return null;
          return (
            <div
              key={spec.id}
              data-bubble-id={spec.id}
              className="pointer-events-none absolute flex items-center justify-center rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.45)] ring-2 ring-white/90"
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                width: spec.size,
                height: spec.size,
                opacity: pos.opacity,
                transform: `translate3d(-50%, -50%, 0) scale(${pos.scale.toFixed(3)})`,
                background: `radial-gradient(circle at 30% 25%, rgba(255,255,255,0.72), color-mix(in srgb, ${color} 72%, transparent) 62%, ${color} 100%)`,
                boxShadow: `0 0 16px color-mix(in srgb, ${color} 70%, transparent), inset 0 2px 5px rgba(255,255,255,0.65)`,
              }}
            >
              <img
                src={iconUrl}
                alt=""
                draggable={false}
                className="h-[74%] w-[74%] select-none object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
                aria-hidden="true"
              />
            </div>
          );
        })}
      </div>

      {/* Bottom quick controls (allow intentional undercharge or instant 100%) */}
      <div
        className="relative z-20 mb-1 flex items-center gap-2"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => finish()}
          className="pvp-press rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-bold text-white ring-1 ring-white/35 hover:bg-white/25"
        >
          {lang === 'fr' ? 'Lancer maintenant' : 'Fire now'}
        </button>
        <button
          type="button"
          onClick={() => finish(1)}
          className="pvp-press rounded-full bg-emerald-400 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow hover:bg-emerald-300"
        >
          100 %
        </button>
      </div>
    </div>
  );
}
