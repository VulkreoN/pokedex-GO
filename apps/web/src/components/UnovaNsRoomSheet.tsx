/**
 * Act II of "Vérité ou Idéal" — Playable 60fps "Infiltration de la Frégate Plasma" + "N's Castle Eruption" Climax!
 *
 * Authentic Pokémon Black 2 & White 2 + Black & White fusion set-piece (`plasma-frigate.mp3` -> `league-besieged.mp3`):
 * - Real 60fps Canvas top-down Neo-Team Plasma Frigate armored deck (13×9 grid) featuring:
 *     * Official B2W2 Nate (Mélis) DS overworld sprite (`/icons/unova-ow-nate.png`) with smooth tile-to-tile movement
 *       via click/tap (auto-BFS pathfinding!), Arrow/WASD/ZQSD keyboard, or tactile mobile D-Pad!
 *     * 2 Patrolling B2W2 Neo-Team Plasma Grunts (`/icons/unova-ow-neoplasma-m.png` & `/icons/unova-ow-neoplasma-f.png`) sweeping live crimson laser vision beams
 *       (duck behind steel cover crates; getting spotted flashes `! ALERTE` and bounces you to the airlock
 *       WITHOUT losing hacked terminals!).
 *     * Iconic B2W2 Paired Teleport Warp-Pads (`A ↔ A` cyan, `B ↔ B` violet) leading into sealed cryo-chambers!
 *     * 4 Security Terminals (`1` Cyan, `2` Amber, `3` Emerald, `4` Magenta) wired via animated deck power cables:
 *         - Hacking `1` shuts down Cyan Laser Gate `a` -> unlocks Warp Pad `A` -> NW Cryo-Chamber (`3`)
 *         - Hacking `2` shuts down Amber Laser Gate `b` -> unlocks Warp Pad `B` -> NE Cryo-Chamber (`4`)
 *         - Hacking all 4 drops the Central Vault Forcefield `G` -> walk in to claim the DNA Splicers (`V`)!
 * - Climax: Claiming the DNA Splicers triggers the full 60fps "L'Éruption du Palais de N" cutscene
 *   (`/icons/unova-castle-exterior.jpg`, seismic quake, flying boulders, cyan storm lightning & `league-besieged.mp3`)!
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { feedback, playCgearBeep, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { playG5BattleSfx, playUnovaTrack, stopUnovaMusic } from '../lib/unovaAudio.js';
import {
  UNOVA_ITEM_SPRITE,
  completeUnovaRoom,
  openUnovaBattle,
  recordUnovaClue,
  useUnovaQuest,
  type UnovaActMode,
  type UnovaClue,
} from '../lib/unovaQuest.js';
import { useToast } from './toast.js';
import { Button, Sheet } from './ui.js';

interface Props {
  open: boolean;
  mode: UnovaActMode;
  onClose: () => void;
}

/**
 * 13×9 Neo-Team Plasma Frigate Deck:
 *   # = steel wall / cover crate      . = deck floor        S = airlock spawn (6,7)
 *   1 = Cyan Terminal (opens gate a)  2 = Amber Terminal (opens gate b)
 *   3 = Emerald Terminal (NW vault)   4 = Magenta Terminal (NE vault)
 *   a = Cyan Laser Gate               b = Amber Laser Gate
 *   A = Cyan Warp-Pad pair            B = Violet Warp-Pad pair
 *   G = Central Vault Forcefield      V = DNA Splicers Containment Core
 */
export const FRIGATE_MAP: readonly string[] = [
  '#############',
  '#3.#.....#.4#',
  '#.A#.#V#.#B.#',
  '####.#G#.####',
  '#..a.....b..#',
  '#A##.#.#.##B#',
  '###.......###',
  '#1..#.S.#..2#',
  '#############',
];

const COLS = FRIGATE_MAP[0]!.length;
const ROWS = FRIGATE_MAP.length;

type TerminalNum = '1' | '2' | '3' | '4';

/** Maps the 4 Frigate Security Terminals cleanly to the persisted 4-slot `UNOVA_CLUES` schema! */
const TERMINAL_META: Record<
  TerminalNum,
  { clue: UnovaClue; col: string; nameFr: string; nameEn: string; msgFr: string; msgEn: string }
> = {
  '1': {
    clue: 'basket',
    col: '#22d3ee',
    nameFr: 'Terminal Cyan',
    nameEn: 'Cyan Terminal',
    msgFr: 'Terminal [1] piraté ! La barrière laser Cyan [a] tombe — accès au Téléporteur A !',
    msgEn: 'Terminal [1] hacked! Cyan laser gate [a] disabled — Warp Pad A unlocked!',
  },
  '2': {
    clue: 'toys',
    col: '#f59e0b',
    nameFr: 'Terminal Ambre',
    nameEn: 'Amber Terminal',
    msgFr: 'Terminal [2] piraté ! La barrière laser Ambre [b] tombe — accès au Téléporteur B !',
    msgEn: 'Terminal [2] hacked! Amber laser gate [b] disabled — Warp Pad B unlocked!',
  },
  '3': {
    clue: 'train',
    col: '#34d399',
    nameFr: 'Nœud Cryo NO',
    nameEn: 'NW Cryo Node',
    msgFr: 'Nœud [3] neutralisé ! Bouclier Ouest du noyau Pointeau ADN désactivé !',
    msgEn: 'Node [3] neutralized! West shield of the DNA Splicers vault offline!',
  },
  '4': {
    clue: 'journal',
    col: '#e879f9',
    nameFr: 'Nœud Cryo NE',
    nameEn: 'NE Cryo Node',
    msgFr: 'Nœud [4] neutralisé ! Bouclier Est du noyau Pointeau ADN désactivé !',
    msgEn: 'Node [4] neutralized! East shield of the DNA Splicers vault offline!',
  },
};

const ALL_TERMINALS: readonly TerminalNum[] = ['1', '2', '3', '4'];

interface GridPt {
  x: number;
  y: number;
}

interface PatrolSpec {
  id: number;
  waypoints: readonly GridPt[];
  speedTilesPerSec: number;
  phaseOffset: number;
}

/** 2 Team Plasma Grunts patrolling the West & East security flanks cleanly with cover lanes around them. */
const PATROLS: readonly PatrolSpec[] = [
  {
    id: 0,
    waypoints: [
      { x: 4, y: 3 },
      { x: 4, y: 6 },
    ],
    speedTilesPerSec: 1.05,
    phaseOffset: 0,
  },
  {
    id: 1,
    waypoints: [
      { x: 8, y: 6 },
      { x: 8, y: 3 },
    ],
    speedTilesPerSec: 1.05,
    phaseOffset: 0.45,
  },
];

function tileAt(x: number, y: number): string {
  if (y < 0 || y >= ROWS || x < 0 || x >= COLS) return '#';
  return FRIGATE_MAP[y]![x]!;
}

function findTilePos(ch: string): GridPt {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (FRIGATE_MAP[y]![x] === ch) return { x, y };
    }
  }
  return { x: 6, y: 7 };
}

function findTwinWarp(ch: 'A' | 'B', fromX: number, fromY: number): GridPt | null {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (FRIGATE_MAP[y]![x] === ch && (x !== fromX || y !== fromY)) return { x, y };
    }
  }
  return null;
}

function isWalkable(x: number, y: number, hacked: ReadonlySet<TerminalNum>): boolean {
  const ch = tileAt(x, y);
  if (ch === '#') return false;
  if (ch === 'a' && !hacked.has('1')) return false;
  if (ch === 'b' && !hacked.has('2')) return false;
  if (ch === 'G' && hacked.size < 4) return false;
  return true;
}

/** Shortest BFS path on the deck respecting locked laser gates & optional warp-pad hopping. */
function findFrigatePath(
  from: GridPt,
  to: GridPt,
  hacked: ReadonlySet<TerminalNum>,
): GridPt[] {
  if (from.x === to.x && from.y === to.y) return [];
  if (!isWalkable(to.x, to.y, hacked)) return [];
  const key = (p: GridPt) => `${p.x},${p.y}`;
  const prev = new Map<string, GridPt>();
  const q: GridPt[] = [from];
  prev.set(key(from), from);

  const dirs = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];

  while (q.length > 0) {
    const cur = q.shift()!;
    if (cur.x === to.x && cur.y === to.y) break;
    // Do not walk *through* a warp pad unless it is the exact destination clicked
    const curCh = tileAt(cur.x, cur.y);
    if ((cur.x !== from.x || cur.y !== from.y) && (curCh === 'A' || curCh === 'B')) continue;

    for (const d of dirs) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      if (!isWalkable(nx, ny, hacked)) continue;
      const nk = `${nx},${ny}`;
      if (prev.has(nk)) continue;
      prev.set(nk, cur);
      q.push({ x: nx, y: ny });
    }
  }

  const endK = key(to);
  if (!prev.has(endK)) return [];
  const out: GridPt[] = [];
  let cur: GridPt = to;
  while (cur.x !== from.x || cur.y !== from.y) {
    out.push(cur);
    const p = prev.get(key(cur));
    if (!p) return [];
    cur = p;
  }
  out.reverse();
  return out;
}

/** Pure BFS solver exported for unit tests: mathematically proves the Plasma Frigate deck is 100% solvable! */
export function solveFrigateDeckMinSteps(): number | null {
  const start = findTilePos('S');
  interface Node {
    x: number;
    y: number;
    mask: number; // bitmask of terminals 1..4
    steps: number;
  }
  const maskToSet = (mask: number): Set<TerminalNum> => {
    const s = new Set<TerminalNum>();
    if (mask & 1) s.add('1');
    if (mask & 2) s.add('2');
    if (mask & 4) s.add('3');
    if (mask & 8) s.add('4');
    return s;
  };
  const q: Node[] = [{ x: start.x, y: start.y, mask: 0, steps: 0 }];
  const seen = new Set<string>([`${start.x},${start.y},0`]);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  while (q.length > 0) {
    const cur = q.shift()!;
    if (tileAt(cur.x, cur.y) === 'V' && cur.mask === 15) return cur.steps;
    const hacked = maskToSet(cur.mask);
    for (const [dx, dy] of dirs) {
      let nx = cur.x + dx;
      let ny = cur.y + dy;
      if (!isWalkable(nx, ny, hacked)) continue;
      const ch = tileAt(nx, ny);
      if (ch === 'A' || ch === 'B') {
        const twin = findTwinWarp(ch, nx, ny);
        if (twin) {
          nx = twin.x;
          ny = twin.y;
        }
      }
      let nextMask = cur.mask;
      const lch = tileAt(nx, ny);
      if (lch === '1') nextMask |= 1;
      else if (lch === '2') nextMask |= 2;
      else if (lch === '3') nextMask |= 4;
      else if (lch === '4') nextMask |= 8;
      const sig = `${nx},${ny},${nextMask}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      q.push({ x: nx, y: ny, mask: nextMask, steps: cur.steps + 1 });
    }
  }
  return null;
}

/** Computes a patrolling Team Plasma Grunt's live smooth position & facing direction (`dy: -1 | 1`). */
function samplePatrol(spec: PatrolSpec, tSec: number): { x: number; y: number; dy: number } {
  const a = spec.waypoints[0]!;
  const b = spec.waypoints[1]!;
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const legDur = dist / spec.speedTilesPerSec;
  const pause = 0.55;
  const fullCycle = (legDur + pause) * 2;
  const u = ((tSec + spec.phaseOffset * fullCycle) % fullCycle + fullCycle) % fullCycle;

  if (u < legDur) {
    const p = u / legDur;
    return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, dy: Math.sign(b.y - a.y) || 1 };
  }
  if (u < legDur + pause) {
    return { x: b.x, y: b.y, dy: Math.sign(a.y - b.y) || -1 };
  }
  const u2 = u - (legDur + pause);
  if (u2 < legDur) {
    const p = u2 / legDur;
    return { x: b.x + (a.x - b.x) * p, y: b.y + (a.y - b.y) * p, dy: Math.sign(a.y - b.y) || -1 };
  }
  return { x: a.x, y: a.y, dy: Math.sign(b.y - a.y) || 1 };
}

interface BurstFx {
  x: number;
  y: number;
  col: string;
  startedAt: number;
}

/**
 * Full 60fps "N's Castle Eruption Around the Unova League" Cutscene triggered on claiming the DNA Splicers!
 */
function CastleEruptionCutscene({
  fr,
  mode,
  onClose,
}: {
  fr: boolean;
  mode: UnovaActMode;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(performance.now());
  const [ready, setReady] = useState(false);

  const boulders = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        x: ((i * 37 + 9) % 100) / 100,
        vx: ((i % 7) - 3) * 18,
        vy: 120 + (i % 5) * 45,
        sz: 4 + (i % 4) * 3.2,
        delay: (i % 10) * 0.14,
      })),
    [],
  );

  useEffect(() => {
    startRef.current = performance.now();
    setReady(false);
    playUnovaTrack('league-besieged', { keepIfSame: true });
    const t = window.setTimeout(() => setReady(true), 2900);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const img = new Image();
    img.src = '/icons/unova-castle-exterior.jpg';
    let raf = 0;

    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(render);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 380;
      const h = canvas.clientHeight || 280;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const el = (now - startRef.current) * 0.001;
      const t = now * 0.001;

      const riseRaw = Math.max(0, Math.min(1, (el - 0.45) / 2.25));
      const rise = 1 - Math.pow(1 - riseRaw, 3);
      const shaking = el > 0.45 && el < 2.8;

      ctx.save();
      ctx.scale(dpr, dpr);

      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#040712');
      sky.addColorStop(0.6, '#151c2e');
      sky.addColorStop(1, '#261b18');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      if (shaking) {
        const amp = (1 - riseRaw * 0.45) * 7.5;
        ctx.translate(Math.sin(t * 78) * amp, Math.cos(t * 68) * amp * 0.7);
      }

      if (img.complete && img.naturalWidth > 0) {
        const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * 1.06;
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        const dx = (w - dw) * 0.5;
        const dy = (h - dh) * 0.5 + (1 - rise) * h * 0.72;
        ctx.drawImage(img, dx, dy, dw, dh);
      }

      if (riseRaw > 0 && riseRaw < 1) {
        const dust = ctx.createLinearGradient(0, h * 0.68, 0, h);
        dust.addColorStop(0, 'transparent');
        dust.addColorStop(1, `rgba(180, 140, 100, ${((1 - riseRaw * 0.5) * 0.65).toFixed(2)})`);
        ctx.fillStyle = dust;
        ctx.fillRect(0, h * 0.68, w, h * 0.32);

        for (const b of boulders) {
          const bt = el - 0.45 - b.delay;
          if (bt < 0 || bt > 1.35) continue;
          const bx = b.x * w + b.vx * bt;
          const by = h - b.vy * bt + 155 * bt * bt;
          ctx.fillStyle = '#57534e';
          ctx.strokeStyle = '#1c1917';
          ctx.lineWidth = 1;
          ctx.fillRect(bx, by, b.sz, b.sz * 0.85);
          ctx.strokeRect(bx, by, b.sz, b.sz * 0.85);
        }
      }

      const boltCycle = (t * 0.85) % 1;
      if (boltCycle < 0.14 && el > 0.7) {
        const bx = (((Math.floor(t * 0.85) * 137) % 70) + 15) / 100 * w;
        ctx.strokeStyle = 'rgba(186, 245, 255, 0.92)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx + 18, h * 0.25);
        ctx.lineTo(bx - 12, h * 0.48);
        ctx.lineTo(bx + 10, h * 0.66);
        ctx.stroke();
        ctx.fillStyle = 'rgba(125, 211, 252, 0.16)';
        ctx.fillRect(0, 0, w, h);
      }

      if (el < 0.65) {
        const fa = Math.max(0, 1 - el / 0.65);
        ctx.fillStyle = `rgba(186, 245, 255, ${(fa * 0.9).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [boulders]);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border-2 border-cyan-400/75 bg-black shadow-[0_0_32px_rgba(34,211,238,0.28)]">
        <canvas ref={canvasRef} className="block h-[275px] w-full sm:h-[310px]" />

        <div className="pointer-events-none absolute left-3 top-2.5 flex items-center gap-1.5 rounded bg-black/75 px-2 py-0.5 font-mono text-[10px] font-black text-cyan-300">
          <img src={UNOVA_ITEM_SPRITE('dna-splicers')} alt="" className="pk-pixel h-4 w-4" />
          <span>{fr ? 'POINTEAU ADN RÉCUPÉRÉ · FRÉGATE NEUTRALISÉE' : 'DNA SPLICERS CLAIMED · FRIGATE BREACHED'}</span>
        </div>

        <div className="bw-dialog absolute inset-x-0 bottom-0 px-3 py-2 font-mono text-xs font-bold text-white">
          <span className="mr-1.5 rounded bg-cyan-400 px-1.5 py-0.5 text-[9.5px] font-black text-slate-950">ALERTE</span>
          {fr
            ? 'Le Palais de N jaillit des profondeurs et encercle la Ligue Pokémon d’Unys !'
            : 'N’s Castle erupts from underground and surrounds the Unova Pokémon League!'}
        </div>
      </div>

      {!ready ? (
        <p className="text-center font-mono text-[11px] font-bold text-ink-3 animate-pulse">
          🏰 {fr ? 'Le sol tremble… Le Palais de N s’élève !' : 'The earth shakes… N’s Castle is rising!'}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            tone="quiet"
            className="min-h-10 flex-1 text-xs"
            onClick={() => {
              stopUnovaMusic();
              onClose();
            }}
          >
            {fr ? 'Fermer' : 'Close'}
          </Button>
          <Button
            tone="primary"
            className="min-h-10 flex-[1.7] text-sm font-extrabold"
            onClick={() => {
              playUnovaTrack('league-besieged', { keepIfSame: true });
              onClose();
              window.setTimeout(() => openUnovaBattle(mode), 100);
            }}
          >
            ⚔️ {fr ? 'Acte III : Pénétrer dans le Palais de N' : "Act III: Enter N's Castle"}
          </Button>
        </div>
      )}
    </div>
  );
}

export function UnovaNsRoomSheet({ open, mode, onClose }: Props) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const toast = useToast();
  const quest = useUnovaQuest();

  const spawn = useMemo(() => findTilePos('S'), []);

  const [hackedList, setHackedList] = useState<TerminalNum[]>([]);
  const [playerTile, setPlayerTile] = useState<GridPt>(spawn);
  const [speech, setSpeech] = useState('');
  const [alertFlash, setAlertFlash] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [muted, setMuted] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerTileRef = useRef<GridPt>(spawn);
  const visualPosRef = useRef<{ x: number; y: number }>({ x: spawn.x, y: spawn.y });
  const pathQueueRef = useRef<GridPt[]>([]);
  const hackedRef = useRef<Set<TerminalNum>>(new Set());
  const burstsRef = useRef<BurstFx[]>([]);
  const alertAtRef = useRef(0);
  const lastStepAtRef = useRef(0);
  const startAtRef = useRef(performance.now());
  const unlockedRef = useRef(false);
  const stopMusicRef = useRef<(() => void) | null>(null);
  const spritesRef = useRef<{
    nate?: HTMLImageElement;
    gruntM?: HTMLImageElement;
    gruntF?: HTMLImageElement;
    splicers?: HTMLImageElement;
  }>({});

  // Sync persisted clues -> TerminalNum set
  const hackedSet = useMemo(() => {
    const s = new Set<TerminalNum>(hackedList);
    if (mode === 'quest') {
      for (const n of ALL_TERMINALS) {
        if (quest.clues.includes(TERMINAL_META[n].clue)) s.add(n);
      }
    }
    return s;
  }, [hackedList, quest.clues, mode]);

  hackedRef.current = hackedSet;
  playerTileRef.current = playerTile;
  unlockedRef.current = unlocked;

  // Preload official B2W2 DS overworld sprites once
  useEffect(() => {
    if (!open) return;
    if (!spritesRef.current.nate) {
      const img = new Image();
      img.src = '/icons/unova-ow-nate.png';
      spritesRef.current.nate = img;
    }
    if (!spritesRef.current.gruntM) {
      const img = new Image();
      img.src = '/icons/unova-ow-neoplasma-m.png';
      spritesRef.current.gruntM = img;
    }
    if (!spritesRef.current.gruntF) {
      const img = new Image();
      img.src = '/icons/unova-ow-neoplasma-f.png';
      spritesRef.current.gruntF = img;
    }
    if (!spritesRef.current.splicers) {
      const img = new Image();
      img.src = UNOVA_ITEM_SPRITE('dna-splicers');
      spritesRef.current.splicers = img;
    }
  }, [open]);

  // Reset on open
  useEffect(() => {
    if (!open) return;
    const initHacked: TerminalNum[] =
      mode === 'replay'
        ? []
        : ALL_TERMINALS.filter((n) => quest.clues.includes(TERMINAL_META[n].clue));
    setHackedList(initHacked);
    setPlayerTile(spawn);
    visualPosRef.current = { x: spawn.x, y: spawn.y };
    pathQueueRef.current = [];
    burstsRef.current = [];
    alertAtRef.current = 0;
    startAtRef.current = performance.now();
    setAlertFlash(false);
    setUnlocked(false);
    setMuted(false);
    setSpeech(
      fr
        ? 'Infiltre la Frégate Plasma ! Pirate les 4 Terminaux [1–4] en évitant les gardes pour libérer le Pointeau ADN !'
        : 'Infiltrate the Plasma Frigate! Hack all 4 Terminals [1–4] past the guards to unlock the DNA Splicers!',
    );
    const stop = playUnovaTrack('plasma-frigate', { keepIfSame: true });
    stopMusicRef.current = stop;
    return () => {
      stop();
    };
  }, [open, mode, spawn]);

  const spawnBurst = useCallback((x: number, y: number, col: string) => {
    burstsRef.current.push({ x, y, col, startedAt: performance.now() });
    if (burstsRef.current.length > 10) burstsRef.current.shift();
  }, []);

  const landOnTile = useCallback(
    (nx: number, ny: number) => {
      let lx = nx;
      let ly = ny;
      const ch = tileAt(lx, ly);

      // Iconic B2W2 Plasma Frigate Teleport Warp-Pads (`A ↔ A`, `B ↔ B`)!
      if (ch === 'A' || ch === 'B') {
        const twin = findTwinWarp(ch, lx, ly);
        if (twin) {
          playG5BattleSfx('rotate');
          spawnBurst(lx, ly, ch === 'A' ? '#22d3ee' : '#c084fc');
          lx = twin.x;
          ly = twin.y;
          visualPosRef.current = { x: lx, y: ly };
          spawnBurst(lx, ly, ch === 'A' ? '#22d3ee' : '#c084fc');
          pathQueueRef.current = [];
          setSpeech(
            ch === 'A'
              ? fr ? '⚡ Téléporteur Plasma A ! Salle Cryo Nord-Ouest atteinte.' : '⚡ Plasma Warp Pad A! NW Cryo-Chamber reached.'
              : fr ? '⚡ Téléporteur Plasma B ! Salle Cryo Nord-Est atteinte.' : '⚡ Plasma Warp Pad B! NE Cryo-Chamber reached.',
          );
        }
      }

      setPlayerTile({ x: lx, y: ly });
      playerTileRef.current = { x: lx, y: ly };

      const landedCh = tileAt(lx, ly);
      if (landedCh === '1' || landedCh === '2' || landedCh === '3' || landedCh === '4') {
        const meta = TERMINAL_META[landedCh];
        if (!hackedRef.current.has(landedCh)) {
          const nextCount = hackedRef.current.size + 1;
          setHackedList((prev) => (prev.includes(landedCh) ? prev : [...prev, landedCh]));
          if (mode === 'quest') recordUnovaClue(meta.clue);
          playG5BattleSfx(nextCount >= 4 ? 'cipher_ok' : 'clue');
          feedback(nextCount >= 4 ? 'milestone' : 'tick');
          spawnBurst(lx, ly, meta.col);
          if (nextCount >= 4) {
            const gate = findTilePos('G');
            spawnBurst(gate.x, gate.y, '#34d399');
            setSpeech(
              fr
                ? '🔓 TOUS LES VERROUS SAUTENT ! Le champ de force central s’effondre — récupère le Pointeau ADN !'
                : '🔓 ALL LOCKS DOWN! The central forcefield shattered — claim the DNA Splicers!',
            );
          } else {
            setSpeech(fr ? meta.msgFr : meta.msgEn);
          }
        }
      } else if (landedCh === 'V' && hackedRef.current.size >= 4) {
        // Claimed the DNA Splicers -> launch the EPIC Castle Eruption Cutscene!!
        pathQueueRef.current = [];
        playG5BattleSfx('awaken');
        playUnovaChime('plasma');
        stopMusicRef.current = playUnovaTrack('league-besieged', { keepIfSame: true });
        feedback('milestone');
        if (mode === 'quest') completeUnovaRoom();
        setUnlocked(true);
        toast(
          fr
            ? '🧬 Pointeau ADN récupéré ! Le Palais de N jaillit autour de la Ligue !'
            : '🧬 DNA Splicers claimed! N’s Castle erupts around the League!',
          { duration: 4500 },
        );
      }
    },
    [fr, mode, spawnBurst, toast],
  );

  const stepDir = useCallback(
    (dx: number, dy: number) => {
      if (unlockedRef.current) return;
      pathQueueRef.current = [];
      const cur = playerTileRef.current;
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const ch = tileAt(nx, ny);
      if (!isWalkable(nx, ny, hackedRef.current)) {
        if (ch === 'a') {
          playG5BattleSfx('cipher_err');
          setSpeech(fr ? '🔒 Barrière Cyan verrouillée ! Pirate d’abord le Terminal [1] au Sud-Ouest.' : '🔒 Cyan laser locked! Hack Terminal [1] SW first.');
        } else if (ch === 'b') {
          playG5BattleSfx('cipher_err');
          setSpeech(fr ? '🔒 Barrière Ambre verrouillée ! Pirate d’abord le Terminal [2] au Sud-Est.' : '🔒 Amber laser locked! Hack Terminal [2] SE first.');
        } else if (ch === 'G') {
          playG5BattleSfx('cipher_err');
          setSpeech(
            fr
              ? `🔒 Noyau Pointeau ADN scellé (${hackedRef.current.size}/4 Terminaux piratés).`
              : `🔒 DNA Splicers vault sealed (${hackedRef.current.size}/4 Terminals hacked).`,
          );
        }
        return;
      }
      playCgearBeep('next');
      landOnTile(nx, ny);
    },
    [fr, landOnTile],
  );

  // Keyboard Arrow / WASD / ZQSD controls
  useEffect(() => {
    if (!open || unlocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        stepDir(0, -1);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        stepDir(0, 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A' || e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        stepDir(-1, 0);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        stepDir(1, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, unlocked, stepDir]);

  // Click/tap any tile on the Frigate canvas to auto-walk smoothly via BFS!
  const handleCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (unlockedRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const tx = Math.floor(((e.clientX - rect.left) / rect.width) * COLS);
    const ty = Math.floor(((e.clientY - rect.top) / rect.height) * ROWS);
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;

    const ch = tileAt(tx, ty);
    if (!isWalkable(tx, ty, hackedRef.current)) {
      if (ch === 'a') {
        playG5BattleSfx('cipher_err');
        setSpeech(fr ? '🔒 Pirate le Terminal Cyan [1] en bas à gauche pour couper cette barrière !' : '🔒 Hack Cyan Terminal [1] bottom-left to drop this barrier!');
      } else if (ch === 'b') {
        playG5BattleSfx('cipher_err');
        setSpeech(fr ? '🔒 Pirate le Terminal Ambre [2] en bas à droite pour couper cette barrière !' : '🔒 Hack Amber Terminal [2] bottom-right to drop this barrier!');
      } else if (ch === 'G' || ch === 'V') {
        playG5BattleSfx('cipher_err');
        setSpeech(fr ? `🔒 Désactive les 4 Terminaux (${hackedRef.current.size}/4) pour ouvrir le Noyau !` : `🔒 Shut down all 4 Terminals (${hackedRef.current.size}/4) to open the Core!`);
      }
      return;
    }

    const path = findFrigatePath(playerTileRef.current, { x: tx, y: ty }, hackedRef.current);
    if (path.length > 0) {
      pathQueueRef.current = path;
      lastStepAtRef.current = 0;
    }
  };

  // 60fps Live Plasma Frigate Stealth Deck Renderer + Auto-Walk + Guard Laser Detection Loop!
  useEffect(() => {
    if (!open || unlocked) return;
    let raf = 0;

    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(render);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 420;
      const h = canvas.clientHeight || 290;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const t = (now - startAtRef.current) * 0.001;
      const hacked = hackedRef.current;
      const tw = w / COLS;
      const th = h / ROWS;

      // Advance queued BFS auto-walk every 118ms
      if (pathQueueRef.current.length > 0 && now - lastStepAtRef.current >= 118) {
        const nextStep = pathQueueRef.current.shift()!;
        lastStepAtRef.current = now;
        if (isWalkable(nextStep.x, nextStep.y, hacked)) {
          landOnTile(nextStep.x, nextStep.y);
        } else {
          pathQueueRef.current = [];
        }
      }

      // Smooth visual position lerp for Hilbert
      const targetP = playerTileRef.current;
      visualPosRef.current.x += (targetP.x - visualPosRef.current.x) * 0.34;
      visualPosRef.current.y += (targetP.y - visualPosRef.current.y) * 0.34;

      // Sample patrolling Team Plasma Grunts & check crimson laser vision detection!
      const grunts = PATROLS.map((sp) => samplePatrol(sp, t));
      const invuln = now - alertAtRef.current < 1100;
      if (!invuln) {
        const px = visualPosRef.current.x;
        const py = visualPosRef.current.y;
        for (const g of grunts) {
          const sameCol = Math.abs(px - g.x) < 0.42;
          const forwardDist = (py - g.y) * g.dy;
          const spotted =
            (sameCol && forwardDist > -0.25 && forwardDist < 1.85) ||
            Math.hypot(px - g.x, py - g.y) < 0.52;
          if (spotted && !(targetP.x === spawn.x && targetP.y === spawn.y)) {
            alertAtRef.current = now;
            pathQueueRef.current = [];
            playG5BattleSfx('cipher_err');
            feedback('tick');
            spawnBurst(px, py, '#f43f5e');
            setPlayerTile(spawn);
            playerTileRef.current = spawn;
            visualPosRef.current = { x: spawn.x, y: spawn.y };
            setAlertFlash(true);
            window.setTimeout(() => setAlertFlash(false), 550);
            setSpeech(
              fr
                ? '🚨 Repéré par un Sbire Néo-Plasma ! Retour au sas (tes Terminaux piratés restent acquis !)'
                : '🚨 Spotted by a Neo-Plasma Grunt! Back to airlock (your hacked Terminals stay saved!)',
            );
            break;
          }
        }
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // ── 1. Gunmetal Frigate Deck Floor Grid ──
      ctx.fillStyle = '#070c17';
      ctx.fillRect(0, 0, w, h);

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const ch = FRIGATE_MAP[y]![x]!;
          const rx = x * tw;
          const ry = y * th;

          if (ch === '#') {
            // Armored Neo-Plasma steel bulkhead block with beveled highlight & corner rivets
            const isVaultWall = x >= 5 && x <= 7 && y >= 2 && y <= 3;
            ctx.fillStyle = isVaultWall ? '#142640' : '#111a2c';
            ctx.fillRect(rx, ry, tw, th);
            ctx.fillStyle = isVaultWall ? '#1e3a5f' : '#1b2842';
            ctx.fillRect(rx + 2, ry + 2, tw - 4, th - 6);
            ctx.strokeStyle = isVaultWall ? 'rgba(56,189,248,0.45)' : 'rgba(100,116,139,0.28)';
            ctx.lineWidth = 1;
            ctx.strokeRect(rx + 0.5, ry + 0.5, tw - 1, th - 1);
            // Tiny metallic bolt dots
            ctx.fillStyle = 'rgba(148,163,184,0.35)';
            ctx.fillRect(rx + 4, ry + 4, 2, 2);
            ctx.fillRect(rx + tw - 6, ry + 4, 2, 2);
          } else {
            // Brushed metallic floor tile
            const checker = (x + y) % 2 === 0;
            ctx.fillStyle = checker ? '#0d1626' : '#101b2e';
            ctx.fillRect(rx, ry, tw, th);
            ctx.strokeStyle = 'rgba(56,189,248,0.08)';
            ctx.lineWidth = 0.8;
            ctx.strokeRect(rx + 0.5, ry + 0.5, tw - 1, th - 1);
          }
        }
      }

      // ── 2. Glowing Embedded Floor Power Conduits connecting all 4 Terminals to the Central Vault! ──
      const vaultCx = 6.5 * tw;
      const vaultCy = 2.5 * th;
      const cablePaths: { term: TerminalNum; col: string; pts: [number, number][] }[] = [
        { term: '1', col: '#22d3ee', pts: [[1.5, 7.5], [3.5, 7.5], [3.5, 4.5], [6.5, 4.5], [6.5, 3.5]] },
        { term: '2', col: '#f59e0b', pts: [[11.5, 7.5], [9.5, 7.5], [9.5, 4.5], [6.5, 4.5], [6.5, 3.5]] },
        { term: '3', col: '#34d399', pts: [[1.5, 1.5], [2.5, 1.5], [2.5, 2.5], [6.5, 2.5]] },
        { term: '4', col: '#e879f9', pts: [[11.5, 1.5], [10.5, 1.5], [10.5, 2.5], [6.5, 2.5]] },
      ];
      for (const cab of cablePaths) {
        const active = hacked.has(cab.term);
        ctx.strokeStyle = active ? cab.col : 'rgba(100,116,139,0.22)';
        ctx.lineWidth = active ? 2.4 : 1.2;
        ctx.beginPath();
        cab.pts.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(px * tw, py * th);
          else ctx.lineTo(px * tw, py * th);
        });
        ctx.stroke();
      }

      // Subtle glowing Team Plasma hex aura centered on the DNA Splicers Vault
      const vaultOpen = hacked.size >= 4;
      const vGlow = ctx.createRadialGradient(vaultCx, vaultCy, 4, vaultCx, vaultCy, tw * 1.45);
      vGlow.addColorStop(0, vaultOpen ? 'rgba(52,211,153,0.45)' : 'rgba(56,189,248,0.26)');
      vGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = vGlow;
      ctx.beginPath();
      ctx.arc(vaultCx, vaultCy, tw * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // ── 3. Interactive Deck Tiles: Warp Pads, Laser Gates, 4 Terminals, DNA Splicers Vault! ──
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const ch = FRIGATE_MAP[y]![x]!;
          const cx = (x + 0.5) * tw;
          const cy = (y + 0.5) * th;

          if (ch === 'A' || ch === 'B') {
            const col = ch === 'A' ? '#22d3ee' : '#c084fc';
            const pulse = 0.72 + 0.28 * Math.sin(t * 4.2 + (ch === 'A' ? 0 : 2));
            ctx.fillStyle = ch === 'A' ? 'rgba(34,211,238,0.2)' : 'rgba(192,132,252,0.2)';
            ctx.beginPath();
            ctx.arc(cx, cy, Math.min(tw, th) * 0.42, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = col;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, Math.min(tw, th) * (0.28 + 0.1 * pulse), t * 2, t * 2 + Math.PI * 1.45);
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.font = `900 ${Math.max(9, Math.floor(th * 0.34))}px ui-monospace, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(ch, cx, cy);
          } else if (ch === 'a' || ch === 'b' || ch === 'G') {
            const locked =
              (ch === 'a' && !hacked.has('1')) ||
              (ch === 'b' && !hacked.has('2')) ||
              (ch === 'G' && hacked.size < 4);
            if (locked) {
              const col = ch === 'a' ? '#22d3ee' : ch === 'b' ? '#f59e0b' : '#f43f5e';
              const vertical = ch === 'a' || ch === 'b';
              ctx.fillStyle = ch === 'G' ? 'rgba(244,63,94,0.22)' : ch === 'a' ? 'rgba(34,211,238,0.2)' : 'rgba(245,158,11,0.2)';
              ctx.fillRect(x * tw + 2, y * th + 2, tw - 4, th - 4);
              // Crackling animated twin laser beams
              const jit = Math.sin(t * 28) * 1.5;
              ctx.strokeStyle = col;
              ctx.lineWidth = 3;
              ctx.beginPath();
              if (vertical) {
                ctx.moveTo(cx - 3, y * th + 2);
                ctx.lineTo(cx - 3 + jit, (y + 1) * th - 2);
                ctx.moveTo(cx + 3, y * th + 2);
                ctx.lineTo(cx + 3 - jit, (y + 1) * th - 2);
              } else {
                ctx.moveTo(x * tw + 2, cy - 3);
                ctx.lineTo((x + 1) * tw - 2, cy - 3 + jit);
                ctx.moveTo(x * tw + 2, cy + 3);
                ctx.lineTo((x + 1) * tw - 2, cy + 3 - jit);
              }
              ctx.stroke();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1;
              ctx.stroke();
            } else {
              // Disabled emitter sockets along floor edges
              ctx.fillStyle = 'rgba(52,211,153,0.35)';
              ctx.fillRect(cx - 3, cy - 3, 6, 6);
            }
          } else if (ch === '1' || ch === '2' || ch === '3' || ch === '4') {
            const meta = TERMINAL_META[ch];
            const done = hacked.has(ch);
            const r = Math.min(tw, th) * 0.36;
            ctx.fillStyle = done ? 'rgba(16,185,129,0.28)' : 'rgba(15,23,42,0.92)';
            ctx.strokeStyle = done ? '#34d399' : meta.col;
            ctx.lineWidth = done ? 2 : 2.4;
            ctx.beginPath();
            ctx.roundRect(cx - r, cy - r, r * 2, r * 2, 5);
            ctx.fill();
            ctx.stroke();
            if (!done) {
              const p = (t * 1.4 + Number(ch) * 0.3) % 1;
              ctx.strokeStyle = meta.col;
              ctx.globalAlpha = (1 - p) * 0.6;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(cx, cy, r + p * 10, 0, Math.PI * 2);
              ctx.stroke();
              ctx.globalAlpha = 1;
            }
            ctx.fillStyle = done ? '#a7f3d0' : '#ffffff';
            ctx.font = `900 ${Math.max(10, Math.floor(th * 0.4))}px ui-monospace, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(done ? '✓' : ch, cx, cy);
          } else if (ch === 'V') {
            // Central DNA Splicers Containment Pedestal!
            ctx.strokeStyle = vaultOpen ? '#34d399' : '#38bdf8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, Math.min(tw, th) * 0.42, 0, Math.PI * 2);
            ctx.stroke();
            const sp = spritesRef.current.splicers;
            if (sp && sp.complete && sp.naturalWidth > 0) {
              const bob = Math.sin(t * 4) * 2.5;
              const sz = Math.min(tw, th) * 0.92;
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(sp, cx - sz / 2, cy - sz / 2 + bob, sz, sz);
              ctx.imageSmoothingEnabled = true;
            }
          }
        }
      }

      // ── 4. Active BFS Path Preview Dots ──
      if (pathQueueRef.current.length > 0) {
        ctx.fillStyle = 'rgba(103,232,249,0.52)';
        for (const pt of pathQueueRef.current) {
          ctx.beginPath();
          ctx.arc((pt.x + 0.5) * tw, (pt.y + 0.5) * th, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // ── 5. Patrolling B2W2 Neo-Team Plasma Grunts + Live Crimson Laser Vision Cones! ──
      for (let gi = 0; gi < grunts.length; gi++) {
        const g = grunts[gi]!;
        const gruntImg = gi % 2 === 0 ? spritesRef.current.gruntM : spritesRef.current.gruntF;
        const gx = (g.x + 0.5) * tw;
        const gy = (g.y + 0.5) * th;

        // Glowing 2-tile red laser vision cone
        const beamLen = th * 1.95 * g.dy;
        const grad = ctx.createLinearGradient(gx, gy, gx, gy + beamLen);
        grad.addColorStop(0, 'rgba(244,63,94,0.44)');
        grad.addColorStop(1, 'rgba(244,63,94,0.03)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(gx - tw * 0.16, gy);
        ctx.lineTo(gx + tw * 0.16, gy);
        ctx.lineTo(gx + tw * 0.52, gy + beamLen);
        ctx.lineTo(gx - tw * 0.52, gy + beamLen);
        ctx.closePath();
        ctx.fill();

        // Grunt shadow + official B2W2 DS Overworld Sprite!
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.ellipse(gx, gy + th * 0.34, tw * 0.28, th * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();

        if (gruntImg && gruntImg.complete && gruntImg.naturalWidth > 0) {
          const sz = Math.min(tw, th) * 1.05;
          const bob = Math.abs(Math.sin(t * 7)) * 2;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(gruntImg, gx - sz / 2, gy - sz * 0.56 - bob, sz, sz);
          ctx.imageSmoothingEnabled = true;
        }
      }

      // ── 6. Playable Official B2W2 Nate (Mélis) DS Overworld Sprite! ──
      const hx = (visualPosRef.current.x + 0.5) * tw;
      const hy = (visualPosRef.current.y + 0.5) * th;
      const moving =
        Math.hypot(targetP.x - visualPosRef.current.x, targetP.y - visualPosRef.current.y) > 0.05 ||
        pathQueueRef.current.length > 0;

      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.ellipse(hx, hy + th * 0.35, tw * 0.3, th * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();

      const hImg = spritesRef.current.nate;
      if (hImg && hImg.complete && hImg.naturalWidth > 0) {
        const sz = Math.min(tw, th) * 1.12;
        const bob = moving ? Math.abs(Math.sin(t * 14)) * 3 : 0;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(hImg, hx - sz / 2, hy - sz * 0.58 - bob, sz, sz);
        ctx.imageSmoothingEnabled = true;
      }

      // ── 7. Shockwave Bursts (Terminal hacks / Warp Pads / Alerts) ──
      burstsRef.current = burstsRef.current.filter((b) => now - b.startedAt < 650);
      for (const b of burstsRef.current) {
        const p = (now - b.startedAt) / 650;
        ctx.strokeStyle = b.col;
        ctx.globalAlpha = 1 - p;
        ctx.lineWidth = 3 * (1 - p * 0.6);
        ctx.beginPath();
        ctx.arc((b.x + 0.5) * tw, (b.y + 0.5) * th, 6 + p * 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Brief red alert edge strobe when caught
      if (now - alertAtRef.current < 480) {
        const fa = Math.max(0, 1 - (now - alertAtRef.current) / 480);
        ctx.fillStyle = `rgba(244, 63, 94, ${(fa * 0.34).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [open, unlocked, landOnTile, spawn, spawnBurst, fr]);

  return (
    <Sheet
      open={open}
      onClose={() => {
        stopMusicRef.current?.();
        stopMusicRef.current = null;
        onClose();
      }}
      title={
        unlocked
          ? fr ? '🏰 Acte II — L’Éruption du Palais de N !' : "🏰 Act II — N's Castle Erupts!"
          : fr ? '🛸 Acte II — Infiltration de la Frégate Plasma' : '🛸 Act II — Plasma Frigate Infiltration'
      }
    >
      {unlocked ? (
        <CastleEruptionCutscene fr={fr} mode={mode} onClose={onClose} />
      ) : (
        <div className="space-y-2.5">
          {/* Top Tactical Telemetry Header + 4 Terminal Status Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-slate-950 px-3 py-1.5 text-white">
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                if (next) {
                  stopMusicRef.current?.();
                  stopMusicRef.current = null;
                } else {
                  stopMusicRef.current = playUnovaTrack('plasma-frigate', { keepIfSame: true });
                }
              }}
              aria-label={muted ? (fr ? 'Activer la musique' : 'Unmute music') : fr ? 'Couper la musique' : 'Mute music'}
              className="flex cursor-pointer items-center gap-1 rounded border border-cyan-400/35 bg-cyan-400/10 px-2 py-0.5 font-mono text-[10px] font-black text-cyan-300 hover:bg-cyan-400/20 active:scale-95"
            >
              <span>{muted ? '🔇' : '♪'}</span>
              <span>{fr ? 'Frégate Néo-Plasma' : 'Plasma Frigate'}</span>
            </button>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[9.5px] font-bold text-slate-400">
                {fr ? 'VERROUS:' : 'LOCKS:'}
              </span>
              {ALL_TERMINALS.map((n) => {
                const ok = hackedSet.has(n);
                const meta = TERMINAL_META[n];
                return (
                  <span
                    key={n}
                    title={fr ? meta.nameFr : meta.nameEn}
                    className={`tnum flex h-6 w-6 items-center justify-center rounded border font-mono text-[11px] font-black transition ${
                      ok ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200' : 'border-slate-700 bg-slate-900 text-slate-300'
                    }`}
                    style={!ok ? { borderColor: `${meta.col}88`, color: meta.col } : undefined}
                  >
                    {ok ? '✓' : n}
                  </span>
                );
              })}
            </div>
          </div>

          {/* 60fps Interactive Plasma Frigate Deck Canvas (Click/Tap anywhere or Arrows/WASD/D-Pad!) */}
          <div
            className={`relative overflow-hidden rounded-2xl border-2 bg-[#070c17] shadow-xl select-none transition-colors ${
              alertFlash ? 'border-rose-500' : hackedSet.size >= 4 ? 'border-emerald-400' : 'border-cyan-400/60'
            }`}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointer}
              className="block aspect-[13/9] w-full cursor-pointer touch-none"
            />
          </div>

          {/* Crisp 1-Line Authentic B&W Dialogue Strip + Compact Mobile D-Pad */}
          <div className="flex items-center gap-2.5">
            <div className="bw-dialog flex-1 rounded-xl px-3 py-2 font-mono text-[11px] font-bold leading-snug text-white shadow">
              {speech}
            </div>

            {/* Compact Tactile D-Pad for mobile / 1-tap control */}
            <div className="grid shrink-0 grid-cols-3 gap-1" aria-label={fr ? 'Croix directionnelle' : 'D-Pad'}>
              <span />
              <button
                type="button"
                onClick={() => stepDir(0, -1)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-cyan-400/45 bg-slate-900 font-mono text-xs font-black text-cyan-200 active:scale-90"
                aria-label="Up"
              >
                ▲
              </button>
              <span />
              <button
                type="button"
                onClick={() => stepDir(-1, 0)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-cyan-400/45 bg-slate-900 font-mono text-xs font-black text-cyan-200 active:scale-90"
                aria-label="Left"
              >
                ◀
              </button>
              <button
                type="button"
                onClick={() => stepDir(0, 1)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-cyan-400/45 bg-slate-900 font-mono text-xs font-black text-cyan-200 active:scale-90"
                aria-label="Down"
              >
                ▼
              </button>
              <button
                type="button"
                onClick={() => stepDir(1, 0)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-cyan-400/45 bg-slate-900 font-mono text-xs font-black text-cyan-200 active:scale-90"
                aria-label="Right"
              >
                ▶
              </button>
            </div>
          </div>

          <p className="text-center font-mono text-[10px] text-ink-3">
            {fr
              ? 'Clic/tap sur une case, flèches/ZQSD ou croix · Utilise les Téléporteurs [A] et [B] !'
              : 'Tap any tile, Arrow/WASD or D-Pad · Use Warp Pads [A] and [B]!'}
          </p>
        </div>
      )}
    </Sheet>
  );
}
