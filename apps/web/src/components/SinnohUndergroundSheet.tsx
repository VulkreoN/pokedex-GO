/**
 * Act I of "Les Chroniques de Sinnoh" — Gen 4 Grand Underground Excavation Mini-Game (Explorakit)!
 *
 * - 100% sealed zero-gap rock wall + strict per-cell relic slicing: a relic cell is NEVER rendered in the DOM
 *   until its covering rock layer reaches 0, making peeking between tiles completely impossible!
 * - Quest mode (`quest`): ONE single memorable rock wall containing the 4 real key relics with their official
 *   in-game Pokémon sprites: Adamant Orb, Lustrous Orb, Griseous Orb & Odd Keystone.
 * - Free mode (`free`): Endless randomized walls featuring 20 authentic Gen 4 Underground treasures.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, Sheet } from './ui.js';
import { useLang } from '../lib/i18n.js';
import { feedback, playSinnohFlute } from '../lib/feedback.js';
import { playSinnohTrack } from '../lib/cynthiaAudio.js';
import {
  ITEM_SPRITE,
  SINNOH_MYSTERIES_STAGE,
  completeSinnohDig,
  useSinnohQuest,
  type SinnohDigMode,
} from '../lib/sinnohQuest.js';

const COLS = 10;
const ROWS = 7;
const IRON = 99;
const PICK_COST = 3;
const HAMMER_COST = 7;

type Tool = 'pick' | 'hammer';

const HAMMER_DELTAS: readonly [number, number, number][] = [
  [0, 0, 2],
  [-1, 0, 2],
  [1, 0, 2],
  [0, -1, 2],
  [0, 1, 2],
  [-1, -1, 1],
  [1, -1, 1],
  [-1, 1, 1],
  [1, 1, 1],
];
const PICK_DELTAS: readonly [number, number, number][] = [
  [0, 0, 2],
  [-1, 0, 1],
  [1, 0, 1],
  [0, -1, 1],
  [0, 1, 1],
];

interface RelicSpec {
  id: string;
  slug: string;
  w: number;
  h: number;
  fr: string;
  en: string;
  accent: string;
}

const QUEST_RELICS: readonly RelicSpec[] = [
  { id: 'odd_keystone', slug: 'odd-keystone', w: 2, h: 2, fr: 'Clé de Voûte', en: 'Odd Keystone', accent: '#c084fc' },
  { id: 'skull_fossil', slug: 'skull-fossil', w: 3, h: 2, fr: 'Fossile Crâne', en: 'Skull Fossil', accent: '#d6b482' },
  { id: 'armor_fossil', slug: 'armor-fossil', w: 2, h: 3, fr: 'Fossile Armure', en: 'Armor Fossil', accent: '#cbd5e1' },
  { id: 'draco_plate', slug: 'draco-plate', w: 2, h: 2, fr: 'Plaque Draco antique', en: 'Ancient Draco Plate', accent: '#60a5fa' },
];

const FREE_RELICS: readonly RelicSpec[] = [
  ...QUEST_RELICS,
  { id: 'heart_scale', slug: 'heart-scale', w: 2, h: 2, fr: 'Écaille Cœur', en: 'Heart Scale', accent: '#f9a8d4' },
  { id: 'star_piece', slug: 'star-piece', w: 2, h: 2, fr: 'Morceau Étoile', en: 'Star Piece', accent: '#fb7185' },
  { id: 'spooky_plate', slug: 'spooky-plate', w: 2, h: 2, fr: 'Plaque Fantôme', en: 'Spooky Plate', accent: '#a855f7' },
  { id: 'flame_plate', slug: 'flame-plate', w: 2, h: 2, fr: 'Plaque Flamme', en: 'Flame Plate', accent: '#fb923c' },
  { id: 'splash_plate', slug: 'splash-plate', w: 2, h: 2, fr: 'Plaque Hydro', en: 'Splash Plate', accent: '#38bdf8' },
  { id: 'red_shard', slug: 'red-shard', w: 2, h: 2, fr: 'Tesson Rouge', en: 'Red Shard', accent: '#f43f5e' },
  { id: 'blue_shard', slug: 'blue-shard', w: 2, h: 2, fr: 'Tesson Bleu', en: 'Blue Shard', accent: '#3b82f6' },
  { id: 'green_shard', slug: 'green-shard', w: 2, h: 2, fr: 'Tesson Vert', en: 'Green Shard', accent: '#34d399' },
  { id: 'yellow_shard', slug: 'yellow-shard', w: 2, h: 2, fr: 'Tesson Jaune', en: 'Yellow Shard', accent: '#facc15' },
  { id: 'fire_stone', slug: 'fire-stone', w: 2, h: 2, fr: 'Pierre Feu', en: 'Fire Stone', accent: '#f97316' },
  { id: 'water_stone', slug: 'water-stone', w: 2, h: 2, fr: 'Pierre Eau', en: 'Water Stone', accent: '#0ea5e9' },
  { id: 'thunder_stone', slug: 'thunder-stone', w: 2, h: 2, fr: 'Pierre Foudre', en: 'Thunder Stone', accent: '#eab308' },
  { id: 'moon_stone', slug: 'moon-stone', w: 2, h: 2, fr: 'Pierre Lune', en: 'Moon Stone', accent: '#94a3b8' },
];

interface PlacedRelic {
  spec: RelicSpec;
  x: number;
  y: number;
}

interface WallState {
  mode: SinnohDigMode;
  layers: number[];
  placed: PlacedRelic[];
  crack: number;
  collapsed: boolean;
  radarLeft: number;
  glints: number[];
  impactCell: number | null;
  impactSeq: number;
  impactTool: Tool;
  shakeKey: number;
}

/** Lightweight Web Audio synthesizer for Pickaxe clinks, Hammer rock thuds, Iron clangs & Relic chimes. */
let digAudio: AudioContext | null = null;
function playDigSfx(kind: 'pick' | 'hammer' | 'iron' | 'radar' | 'relic' | 'collapse') {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem('fx-sounds') === '0') return;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!digAudio) digAudio = new Ctor();
    if (digAudio.state === 'suspended') void digAudio.resume();
    const a = digAudio;
    const t = a.currentTime + 0.005;

    const tone = (freq: number, toFreq: number, start: number, dur: number, vol: number, type: OscillatorType) => {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, start);
      o.frequency.exponentialRampToValueAtTime(Math.max(24, toFreq), start + dur);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol, start + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g).connect(a.destination);
      o.start(start);
      o.stop(start + dur + 0.02);
    };

    if (kind === 'pick') {
      tone(1320, 720, t, 0.065, 0.075, 'triangle');
      tone(2280, 1480, t + 0.004, 0.038, 0.035, 'sine');
    } else if (kind === 'hammer') {
      tone(165, 48, t, 0.145, 0.14, 'triangle');
      tone(98, 36, t + 0.01, 0.16, 0.11, 'sine');
    } else if (kind === 'iron') {
      tone(1960, 1890, t, 0.11, 0.07, 'square');
      tone(2920, 2760, t + 0.008, 0.09, 0.045, 'sine');
    } else if (kind === 'radar') {
      tone(880, 1320, t, 0.16, 0.06, 'sine');
      tone(1320, 1760, t + 0.11, 0.22, 0.05, 'sine');
    } else if (kind === 'relic') {
      [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => tone(f, f * 1.005, t + i * 0.065, 0.24, 0.075, 'triangle'));
    } else if (kind === 'collapse') {
      tone(125, 32, t, 0.34, 0.15, 'sawtooth');
      tone(82, 28, t + 0.06, 0.38, 0.13, 'triangle');
    }
  } catch {}
}

/** Generates a solvable 10×7 rock wall with non-overlapping relics and safe Iron boulders. */
function buildWall(mode: SinnohDigMode): WallState {
  const specs: RelicSpec[] =
    mode === 'quest'
      ? [...QUEST_RELICS]
      : [...FREE_RELICS].sort(() => Math.random() - 0.5).slice(0, 4);

  const occupied = new Set<number>();
  const placed: PlacedRelic[] = [];

  for (const spec of specs) {
    const candidates: { x: number; y: number }[] = [];
    for (let y = 0; y <= ROWS - spec.h; y++) {
      for (let x = 0; x <= COLS - spec.w; x++) {
        let ok = true;
        for (let dy = 0; dy < spec.h && ok; dy++) {
          for (let dx = 0; dx < spec.w; dx++) {
            if (occupied.has((y + dy) * COLS + (x + dx))) {
              ok = false;
              break;
            }
          }
        }
        if (ok) candidates.push({ x, y });
      }
    }
    if (!candidates.length) continue;
    const pick = candidates[Math.floor(Math.random() * candidates.length)]!;
    placed.push({ spec, x: pick.x, y: pick.y });
    for (let dy = 0; dy < spec.h; dy++) {
      for (let dx = 0; dx < spec.w; dx++) {
        occupied.add((pick.y + dy) * COLS + (pick.x + dx));
      }
    }
  }

  const layers = new Array<number>(COLS * ROWS).fill(2);
  const seeds = Array.from({ length: 5 }, () => ({
    x: Math.random() * COLS,
    y: Math.random() * ROWS,
    v: 1.5 + Math.random() * 3.5,
  }));
  const maxL = mode === 'quest' ? 4 : 5;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let best = 2;
      let bestD = Infinity;
      for (const s of seeds) {
        const d = Math.hypot(x - s.x, y - s.y);
        if (d < bestD) {
          bestD = d;
          best = s.v;
        }
      }
      const jitter = (Math.random() - 0.5) * 1.05;
      layers[y * COLS + x] = Math.max(1, Math.min(maxL, Math.round(best + jitter)));
    }
  }

  // Indestructible Iron boulders never overlap relics and stay sparse.
  const ironTarget = mode === 'quest' ? 4 : 5;
  const freeCells: number[] = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    if (!occupied.has(i)) freeCells.push(i);
  }
  freeCells.sort(() => Math.random() - 0.5);
  for (let i = 0; i < Math.min(ironTarget, freeCells.length); i++) {
    layers[freeCells[i]!] = IRON;
  }

  // Opening radar shimmer on two buried relic cells
  const glints = placed
    .slice(0, 2)
    .map((p) => (p.y + Math.floor(p.spec.h / 2)) * COLS + (p.x + Math.floor(p.spec.w / 2)));

  return {
    mode,
    layers,
    placed,
    crack: 0,
    collapsed: false,
    radarLeft: 2,
    glints,
    impactCell: null,
    impactSeq: 0,
    impactTool: 'hammer',
    shakeKey: 0,
  };
}

function isRelicUnearthed(p: PlacedRelic, layers: readonly number[]): boolean {
  for (let dy = 0; dy < p.spec.h; dy++) {
    for (let dx = 0; dx < p.spec.w; dx++) {
      if ((layers[(p.y + dy) * COLS + (p.x + dx)] ?? 1) > 0) return false;
    }
  }
  return true;
}

const LAYER_STYLE: Record<number, { bg: string; tex: string; bevel: string }> = {
  1: {
    bg: '#d9ba8c',
    tex: 'radial-gradient(circle at 28% 30%, rgba(255,248,230,0.38), transparent 60%)',
    bevel: 'inset 1px 1px 0 rgba(255,244,218,0.45), inset -1px -1px 0 rgba(132,96,56,0.48)',
  },
  2: {
    bg: '#bc8d5c',
    tex: 'linear-gradient(135deg, rgba(255,235,204,0.22) 0%, transparent 48%, rgba(62,38,16,0.25) 100%)',
    bevel: 'inset 1.5px 1.5px 0 rgba(255,232,196,0.34), inset -1.5px -1.5px 0 rgba(94,61,32,0.58)',
  },
  3: {
    bg: '#8e6240',
    tex: 'repeating-linear-gradient(-35deg, transparent 0 4px, rgba(36,18,8,0.18) 4px 6px)',
    bevel: 'inset 1.5px 1.5px 0 rgba(214,170,130,0.28), inset -1.5px -1.5px 0 rgba(48,26,14,0.65)',
  },
  4: {
    bg: '#664e44',
    tex: 'repeating-linear-gradient(28deg, transparent 0 4px, rgba(24,14,10,0.26) 4px 7px)',
    bevel: 'inset 1.5px 1.5px 0 rgba(176,146,132,0.24), inset -1.5px -1.5px 0 rgba(28,18,14,0.75)',
  },
  5: {
    bg: '#4b4549',
    tex: 'linear-gradient(145deg, rgba(255,255,255,0.14) 0%, transparent 45%, rgba(0,0,0,0.36) 100%)',
    bevel: 'inset 1.5px 1.5px 0 rgba(164,158,168,0.24), inset -1.5px -1.5px 0 rgba(16,14,18,0.82)',
  },
};

function CrackMeter({ crack, collapsed }: { crack: number; collapsed: boolean }) {
  const pct = Math.min(100, Math.max(0, crack));
  const segs = Math.ceil((pct / 100) * 14);
  const pts: string[] = ['0,16'];
  for (let i = 1; i <= segs; i++) {
    const x = (i / 14) * 320;
    const y = i % 2 === 0 ? 7 + (i % 3) * 3 : 22 - (i % 3) * 2;
    pts.push(`${x.toFixed(1)},${y}`);
  }
  const danger = pct >= 75;
  return (
    <div className="relative h-7 w-full overflow-hidden rounded-lg border-2 border-[#46362c] bg-[#261c17] shadow-inner">
      <div
        className="absolute inset-y-0 left-0 transition-all duration-200"
        style={{
          width: `${pct}%`,
          background: collapsed
            ? 'linear-gradient(90deg, #991b1b, #ef4444)'
            : danger
              ? 'linear-gradient(90deg, rgba(185,28,28,0.55), rgba(239,68,68,0.68))'
              : 'linear-gradient(90deg, rgba(180,83,9,0.42), rgba(217,119,6,0.52))',
        }}
      />
      <svg viewBox="0 0 320 28" preserveAspectRatio="none" className="relative h-full w-full">
        {segs > 0 && (
          <>
            <polyline
              points={pts.join(' ')}
              fill="none"
              stroke={collapsed ? '#fca5a5' : danger ? '#f87171' : '#fcd34d'}
              strokeWidth={collapsed ? '3.4' : '2.6'}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <polyline
              points={pts.join(' ')}
              fill="none"
              stroke="#120b08"
              strokeWidth="1.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              transform="translate(0, 1.5)"
            />
          </>
        )}
      </svg>
      <span className="tnum pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-black tracking-wide text-amber-100">
        {collapsed ? '100%' : `${pct}%`}
      </span>
    </div>
  );
}

export function SinnohUndergroundSheet({
  open,
  initialMode,
  onClose,
}: {
  open: boolean;
  initialMode: SinnohDigMode;
  onClose: () => void;
}) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const quest = useSinnohQuest();

  const [tool, setTool] = useState<Tool>('hammer');
  const [wall, setWall] = useState<WallState>(() => buildWall(initialMode));
  const [hoverCell, setHoverCell] = useState<number | null>(null);
  const [actBanner, setActBanner] = useState(false);
  const [muted, setMuted] = useState(false);
  const stopMusicRef = useRef<(() => void) | null>(null);

  const loadMode = useCallback((m: SinnohDigMode) => {
    setWall(buildWall(m));
    setHoverCell(null);
    setActBanner(false);
    playDigSfx('radar');
  }, []);

  useEffect(() => {
    if (!open) {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
      return;
    }
    setWall(buildWall(initialMode));
    setHoverCell(null);
    setActBanner(false);
    setMuted(false);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    if (muted) {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
      return;
    }
    const stop = playSinnohTrack('underground', { keepIfSame: true });
    stopMusicRef.current = stop;
    return () => {
      stop();
      if (stopMusicRef.current === stop) stopMusicRef.current = null;
    };
  }, [open, muted]);

  const unearthedIds = useMemo(
    () => new Set(wall.placed.filter((p) => isRelicUnearthed(p, wall.layers)).map((p) => p.spec.id)),
    [wall.placed, wall.layers],
  );
  const allFound = wall.placed.length > 0 && unearthedIds.size === wall.placed.length;

  // Map each cell index -> buried relic slice metadata (only ever rendered when layers[idx] === 0!)
  const relicAtCell = useMemo(() => {
    const map = new Map<number, { placed: PlacedRelic; dx: number; dy: number }>();
    for (const p of wall.placed) {
      for (let dy = 0; dy < p.spec.h; dy++) {
        for (let dx = 0; dx < p.spec.w; dx++) {
          map.set((p.y + dy) * COLS + (p.x + dx), { placed: p, dx, dy });
        }
      }
    }
    return map;
  }, [wall.placed]);

  // Blast footprint preview around the hovered cell
  const blastPreview = useMemo(() => {
    const set = new Set<number>();
    if (hoverCell === null || wall.collapsed || allFound) return set;
    const cx = hoverCell % COLS;
    const cy = Math.floor(hoverCell / COLS);
    const deltas = tool === 'hammer' ? HAMMER_DELTAS : PICK_DELTAS;
    for (const [dx, dy] of deltas) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx >= 0 && nx < COLS && ny >= 0 && ny < ROWS) set.add(ny * COLS + nx);
    }
    return set;
  }, [hoverCell, tool, wall.collapsed, allFound]);

  const strike = useCallback(
    (cellIdx: number) => {
      if (wall.collapsed || allFound) return;
      const cx = cellIdx % COLS;
      const cy = Math.floor(cellIdx / COLS);
      const centerVal = wall.layers[cellIdx] ?? 0;

      if (centerVal === IRON) {
        playDigSfx('iron');
        setWall((w) => {
          const nextCrack = Math.min(100, w.crack + (tool === 'hammer' ? 5 : 2));
          const collapsed = nextCrack >= 100;
          if (collapsed) playDigSfx('collapse');
          return {
            ...w,
            crack: nextCrack,
            collapsed,
            impactCell: cellIdx,
            impactSeq: w.impactSeq + 1,
            impactTool: tool,
            shakeKey: w.shakeKey + 1,
          };
        });
        return;
      }

      const deltas = tool === 'hammer' ? HAMMER_DELTAS : PICK_DELTAS;
      let hitAnyRock = false;
      let hitIronEdge = false;
      const nextLayers = [...wall.layers];
      for (const [dx, dy, dmg] of deltas) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
        const idx = ny * COLS + nx;
        const cur = nextLayers[idx]!;
        if (cur === IRON) {
          hitIronEdge = true;
          continue;
        }
        if (cur > 0) {
          hitAnyRock = true;
          nextLayers[idx] = Math.max(0, cur - dmg);
        }
      }
      if (!hitAnyRock) return;

      const prevCount = wall.placed.filter((p) => isRelicUnearthed(p, wall.layers)).length;
      const nextCount = wall.placed.filter((p) => isRelicUnearthed(p, nextLayers)).length;
      const newlyFound = nextCount > prevCount;
      const nowAllFound = nextCount === wall.placed.length;

      const nextCrack = nowAllFound ? wall.crack : Math.min(100, wall.crack + (tool === 'hammer' ? HAMMER_COST : PICK_COST));
      const collapsed = !nowAllFound && nextCrack >= 100;

      if (newlyFound) {
        playDigSfx('relic');
        feedback('tick');
      } else if (collapsed) {
        playDigSfx('collapse');
      } else {
        playDigSfx(tool === 'hammer' ? 'hammer' : hitIronEdge ? 'iron' : 'pick');
      }

      setWall((w) => ({
        ...w,
        layers: nextLayers,
        crack: nextCrack,
        collapsed,
        impactCell: cellIdx,
        impactSeq: w.impactSeq + 1,
        impactTool: tool,
        shakeKey: tool === 'hammer' || collapsed ? w.shakeKey + 1 : w.shakeKey,
      }));

      if (nowAllFound) {
        if (wall.mode === 'quest') {
          const res = completeSinnohDig();
          if (res === 'advanced') {
            feedback('milestone');
            playSinnohFlute('creation', 1.05);
            setActBanner(true);
          } else {
            feedback('tick');
          }
        } else {
          feedback('tick');
          playSinnohFlute('creation', 0.8);
        }
      }
    },
    [wall, tool, allFound],
  );

  const pulseRadar = () => {
    if (wall.collapsed || allFound || wall.radarLeft <= 0) return;
    const hiddenCells: number[] = [];
    for (const p of wall.placed) {
      if (isRelicUnearthed(p, wall.layers)) continue;
      for (let dy = 0; dy < p.spec.h; dy++) {
        for (let dx = 0; dx < p.spec.w; dx++) {
          const idx = (p.y + dy) * COLS + (p.x + dx);
          if ((wall.layers[idx] ?? 0) > 0) hiddenCells.push(idx);
        }
      }
    }
    if (!hiddenCells.length) return;
    hiddenCells.sort(() => Math.random() - 0.5);
    playDigSfx('radar');
    setWall((w) => ({
      ...w,
      radarLeft: w.radarLeft - 1,
      glints: hiddenCells.slice(0, 3),
    }));
  };

  const digDone = quest.stage >= SINNOH_MYSTERIES_STAGE;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={fr ? 'Explorakit — Les Souterrains de Sinnoh' : 'Explorer Kit — Sinnoh Grand Underground'}
    >
      <div className="space-y-3">
        {/* Quest vs Free Excavation switcher + Underground OST toggle */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip
              active={wall.mode === 'quest'}
              onClick={() => loadMode('quest')}
              className="min-h-8 px-2.5 text-xs"
            >
              <img src={ITEM_SPRITE('explorer-kit')} alt="" className="pk-pixel h-4 w-4 object-contain" />
              <span>{fr ? 'Acte I · Reliques de Sinnoh' : 'Act I · Sinnoh Relics'}</span>
              {digDone && <span className="text-emerald-500">✓</span>}
            </Chip>
            {digDone && (
              <Chip
                active={wall.mode === 'free'}
                onClick={() => loadMode('free')}
                className="min-h-8 px-2.5 text-xs"
              >
                <span>∞ {fr ? 'Fouilles libres' : 'Free Excavation'}</span>
              </Chip>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              if (!next) playSinnohTrack('underground', { keepIfSame: true, force: true });
            }}
            aria-label={muted ? (fr ? 'Activer la musique des Souterrains' : 'Unmute Underground music') : fr ? 'Couper la musique' : 'Mute music'}
            className="cursor-pointer rounded-lg border border-line bg-card px-2 py-1 font-mono text-[10px] font-black text-ink hover:bg-paper-2 active:scale-95"
          >
            {muted ? '🔇' : '♪ OST'}
          </button>
        </div>

        {/* Wall info + Top Crack Meter */}
        <div className="rounded-xl border border-line bg-paper-2/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-ink">
              {wall.mode === 'quest'
                ? fr
                  ? 'Déterre les 4 vestiges antiques des Souterrains'
                  : 'Unearth the 4 ancient Grand Underground relics'
                : fr
                  ? 'Galeries profondes — Trésors 4G aléatoires'
                  : 'Deep Tunnels — Random Gen 4 Treasures'}
            </span>
            <span className="tnum shrink-0 font-black text-amber-600 dark:text-amber-300">
              {unearthedIds.size}/{wall.placed.length}
            </span>
          </div>
          <CrackMeter crack={wall.crack} collapsed={wall.collapsed} />
        </div>

        {/* 100% SEALED Zero-Gap Interactive 10×7 Rock Wall */}
        <div
          key={wall.shakeKey > 0 ? `w-${wall.shakeKey}` : 'w-0'}
          onMouseLeave={() => setHoverCell(null)}
          className={`relative mx-auto w-full max-w-[450px] select-none overflow-hidden rounded-xl border-[3px] border-[#3d2e24] bg-[#241b15] p-1 shadow-xl ${
            wall.shakeKey > 0 ? 'egg-shake' : ''
          }`}
        >
          <div className="relative grid aspect-[10/7] grid-cols-10 grid-rows-7 gap-0 overflow-hidden rounded-md bg-[#2b221c]">
            {/* Unified Cell Grid: rock covers completely with ZERO gaps; relic slice ONLY renders when lv === 0! */}
            {wall.layers.map((lv, i) => {
              const isIron = lv === IRON;
              const isGlint = wall.glints.includes(i) && lv > 0 && !isIron;
              const st = LAYER_STYLE[Math.min(5, Math.max(1, lv))];
              const justHit = wall.impactCell === i;
              const inBlast = blastPreview.has(i) && lv > 0 && !isIron;
              const slice = lv === 0 ? relicAtCell.get(i) : undefined;
              const sliceFound = slice ? unearthedIds.has(slice.placed.spec.id) : false;

              return (
                <button
                  key={`cell-${i}`}
                  type="button"
                  disabled={wall.collapsed || allFound || (lv === 0 && !slice)}
                  onMouseEnter={() => setHoverCell(i)}
                  onClick={() => strike(i)}
                  aria-label={
                    lv === 0
                      ? fr
                        ? 'Roche creusée'
                        : 'Excavated bedrock'
                      : isIron
                        ? fr
                          ? 'Bloc de fer'
                          : 'Iron block'
                        : `${fr ? 'Roche niveau' : 'Rock layer'} ${lv}`
                  }
                  className={`relative h-full w-full touch-manipulation overflow-hidden p-0 transition-[filter,transform] duration-100 ${
                    lv === 0
                      ? 'cursor-default bg-[#342922]'
                      : isIron
                        ? 'cursor-not-allowed bg-gradient-to-br from-slate-500 via-slate-600 to-slate-800'
                        : 'cursor-pointer active:brightness-110'
                  }`}
                  style={
                    lv === 0
                      ? {
                          boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.55), inset 0 0 0 0.5px rgba(255,255,255,0.04)',
                        }
                      : isIron
                        ? {
                            boxShadow: 'inset 1.5px 1.5px 0 rgba(226,232,240,0.4), inset -1.5px -1.5px 0 rgba(15,23,42,0.85)',
                          }
                        : st
                          ? {
                              backgroundColor: st.bg,
                              backgroundImage: st.tex,
                              boxShadow: st.bevel,
                            }
                          : undefined
                  }
                >
                  {/* Excavated relic slice: strictly clipped to THIS cell, only rendered when lv === 0! */}
                  {lv === 0 && slice && (
                    <div
                      className="pointer-events-none absolute inset-0 overflow-hidden"
                      style={{
                        background: sliceFound
                          ? `radial-gradient(circle, ${slice.placed.spec.accent}42 0%, #2a201a 88%)`
                          : `radial-gradient(circle, ${slice.placed.spec.accent}24 0%, #2d231d 88%)`,
                      }}
                    >
                      <div
                        className="absolute flex items-center justify-center"
                        style={{
                          width: `${slice.placed.spec.w * 100}%`,
                          height: `${slice.placed.spec.h * 100}%`,
                          left: `${-slice.dx * 100}%`,
                          top: `${-slice.dy * 100}%`,
                        }}
                      >
                        <img
                          src={ITEM_SPRITE(slice.placed.spec.slug)}
                          alt=""
                          className={`pk-pixel h-[80%] w-[80%] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] transition-transform duration-300 ${
                            sliceFound ? 'scale-105' : 'opacity-95'
                          }`}
                          draggable={false}
                        />
                      </div>
                    </div>
                  )}

                  {isIron && (
                    <span className="pointer-events-none flex h-full w-full items-center justify-center text-[10px] font-black text-slate-200/75">
                      ▪
                    </span>
                  )}
                  {isGlint && (
                    <span
                      className="pointer-events-none absolute inset-0 flex animate-pulse items-center justify-center text-xs text-amber-200 drop-shadow-[0_0_6px_rgba(251,191,36,0.95)]"
                      aria-hidden="true"
                    >
                      ✦
                    </span>
                  )}
                  {inBlast && (
                    <span
                      className="pointer-events-none absolute inset-0 bg-amber-200/20 ring-1 ring-inset ring-amber-200/55"
                      aria-hidden="true"
                    />
                  )}
                  {justHit && (
                    <span
                      key={`hit-${wall.impactSeq}`}
                      className="pointer-events-none absolute inset-0 animate-ping bg-white/40"
                      style={{ animationIterationCount: 1, animationDuration: '240ms' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}

            {/* Full-Relic Golden Celebration Frame (ONLY appears AFTER all cells of a relic are 100% excavated!) */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-10 grid-rows-7 gap-0">
              {wall.placed
                .filter((p) => unearthedIds.has(p.spec.id))
                .map((p) => (
                  <div
                    key={`done-${p.spec.id}`}
                    className="rounded-sm ring-2 ring-inset ring-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.65)]"
                    style={{
                      gridColumn: `${p.x + 1} / span ${p.spec.w}`,
                      gridRow: `${p.y + 1} / span ${p.spec.h}`,
                    }}
                  />
                ))}
            </div>
          </div>
        </div>

        {/* Tool Bar: Hammer (3×3, +7% crack) vs Pickaxe (+, +3% crack) + Sonar Radar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              tone={tool === 'hammer' ? 'primary' : 'quiet'}
              className="min-h-9 px-3 text-xs"
              onClick={() => setTool('hammer')}
            >
              <span>🔨 {fr ? 'Marteau' : 'Hammer'}</span>
              <span className="ml-1 rounded bg-black/20 px-1 text-[10px]">3×3 · +{HAMMER_COST}%</span>
            </Button>
            <Button
              tone={tool === 'pick' ? 'primary' : 'quiet'}
              className="min-h-9 px-3 text-xs"
              onClick={() => setTool('pick')}
            >
              <span>⛏️ {fr ? 'Pic' : 'Pickaxe'}</span>
              <span className="ml-1 rounded bg-black/20 px-1 text-[10px]">+ · +{PICK_COST}%</span>
            </Button>
          </div>
          <Button
            tone="ghost"
            className="min-h-9 px-3 text-xs"
            disabled={wall.radarLeft <= 0 || wall.collapsed || allFound}
            onClick={pulseRadar}
          >
            📡 {fr ? `Sonder (${wall.radarLeft})` : `Radar (${wall.radarLeft})`}
          </Button>
        </div>

        {/* Buried Relics Checklist with Real Official Sprites */}
        <div className="flex flex-wrap items-center gap-1.5">
          {wall.placed.map((p) => {
            const ok = unearthedIds.has(p.spec.id);
            return (
              <span
                key={p.spec.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                  ok
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-line bg-paper-2/60 text-ink-3'
                }`}
              >
                <img
                  src={ITEM_SPRITE(p.spec.slug)}
                  alt=""
                  className={`pk-pixel h-5 w-5 object-contain ${ok ? '' : 'opacity-45 grayscale'}`}
                />
                <span>{fr ? p.spec.fr : p.spec.en}</span>
                {ok && <span>✓</span>}
              </span>
            );
          })}
        </div>

        {/* Victory / Collapse Outcome Banner */}
        {wall.collapsed && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-500/10 p-3 text-xs">
            <p className="font-semibold text-rose-700 dark:text-rose-300">
              {fr
                ? 'La paroi s’est effondrée ! Utilise le Pic (+) pour dégager finement les bords sans fissurer la roche.'
                : 'The rock wall collapsed! Use the Pickaxe (+) for precision strikes near edges.'}
            </p>
            <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={() => loadMode(wall.mode)}>
              ↻ {fr ? 'Nouvelle paroi' : 'New Wall'}
            </Button>
          </div>
        )}

        {allFound && (
          <div className="space-y-2 rounded-xl border border-amber-500/60 bg-amber-500/12 p-3 text-xs">
            <p className="font-bold text-amber-800 dark:text-amber-200">
              {actBanner
                ? fr
                  ? 'Acte I terminé ! La Plaque Draco révèle le mythe de la Chaîne Rouge — Acte II : éveille les 3 Gardiens des Lacs sur #480 Créhelf, #481 Créfollet et #482 Créfadet !'
                  : 'Act I complete! The Ancient Draco Plate reveals the myth of the Red Chain — Act II: awaken the 3 Lake Guardians on #480 Uxie, #481 Mesprit, and #482 Azelf!'
                : fr
                  ? 'Paroi entièrement excavée ! Tous les trésors ont été récupérés.'
                  : 'Wall fully excavated! Every treasure has been unearthed.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {wall.mode === 'free' ? (
                <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={() => loadMode('free')}>
                  ⛏️ {fr ? 'Nouvelle galerie' : 'Next Tunnel'}
                </Button>
              ) : (
                <>
                  <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={onClose}>
                    {fr ? 'Poursuivre vers l’Acte II →' : 'Continue to Act II →'}
                  </Button>
                  <Button tone="quiet" className="min-h-8 px-3 text-xs" onClick={() => loadMode('free')}>
                    ∞ {fr ? 'Fouilles libres' : 'Free Excavation'}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
