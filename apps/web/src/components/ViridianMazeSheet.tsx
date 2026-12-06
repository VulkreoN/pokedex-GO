/**
 * Secret Viridian Forest Fog-of-War labyrinth (Step 5 of the Caterpie #010 treasure hunt).
 *
 * Designed to play smoothly on BOTH desktop (Arrow keys / WASD / ZQSD / mouse click)
 * and mobile (direct tap on adjacent tiles + tactile Game Boy D-Pad).
 * Wild Kanto Pokémon lurk in the mist and disrupt your trek (inverted controls, paralysis,
 * knockback, shrinking fog, teleport!) until you reach Shiny Caterpie in the golden clearing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emitEgg } from '../lib/eggBus.js';
import { feedback, useFeedbackPref } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';
import {
  ZONES,
  caterpieRadar,
  generateViridianMaze,
  mazePosKey,
  sameMazePos,
  stepViridianMaze,
  visionRadius,
  type MazeDir,
  type PestKind,
  type ViridianMazeState,
} from '../lib/viridianMaze.js';
import { completeViridianQuest } from '../lib/viridianQuest.js';
import { Button, Sheet } from './ui.js';

const POKEAPI_SPRITE = (dex: number) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${dex}.png`;

let mazeAudioCtx: AudioContext | null = null;
function playMazeSound(enabled: boolean, kind: 'step' | 'bump' | 'pest' | 'para' | 'lantern' | 'win' | 'lose') {
  if (!enabled || typeof window === 'undefined') return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    mazeAudioCtx ??= new Ctor();
    if (mazeAudioCtx.state === 'suspended') void mazeAudioCtx.resume();
    const ctx = mazeAudioCtx;
    const now = ctx.currentTime;
    const tone = (freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + delay + dur);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(vol, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };
    if (kind === 'step') tone(260, 0.04, 'square', 0.025);
    else if (kind === 'bump') tone(135, 0.07, 'square', 0.04, 0, 95);
    else if (kind === 'para') {
      tone(520, 0.05, 'sawtooth', 0.045, 0);
      tone(340, 0.08, 'sawtooth', 0.04, 0.06);
    } else if (kind === 'pest') {
      tone(440, 0.14, 'sawtooth', 0.06, 0, 180);
      tone(290, 0.16, 'square', 0.05, 0.09, 140);
    } else if (kind === 'lantern') {
      tone(659.25, 0.08, 'triangle', 0.07, 0);
      tone(880, 0.08, 'triangle', 0.07, 0.07);
      tone(1318.5, 0.22, 'triangle', 0.07, 0.14);
    } else if (kind === 'win') {
      tone(523.25, 0.09, 'square', 0.06, 0);
      tone(659.25, 0.09, 'square', 0.06, 0.08);
      tone(783.99, 0.09, 'square', 0.06, 0.16);
      tone(1046.5, 0.3, 'square', 0.07, 0.24);
    } else if (kind === 'lose') {
      tone(260, 0.16, 'square', 0.05, 0, 175);
      tone(175, 0.28, 'square', 0.05, 0.16, 110);
    }
  } catch {}
}

export function ViridianMazeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const sounds = useFeedbackPref('sounds');
  const [maze, setMaze] = useState<ViridianMazeState>(() => generateViridianMaze(Math.random, 0));
  const [zoneCleared, setZoneCleared] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const [shaking, setShaking] = useState(false);
  const flashTimer = useRef<number | null>(null);
  const winTimer = useRef<number | null>(null);
  const shakeTimer = useRef<number | null>(null);
  const mazeRef = useRef(maze);

  const resetMaze = useCallback(() => {
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    if (winTimer.current) window.clearTimeout(winTimer.current);
    if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    setFlashing(false);
    setShaking(false);
    setZoneCleared(false);
    const fresh = generateViridianMaze(Math.random, 0);
    mazeRef.current = fresh;
    setMaze(fresh);
  }, []);

  useEffect(() => {
    if (open) resetMaze();
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      if (winTimer.current) window.clearTimeout(winTimer.current);
      if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
    };
  }, [open, resetMaze]);

  const move = useCallback(
    (dir: MazeDir) => {
      const prev = mazeRef.current;
      if (prev.status !== 'playing') return;
      const next = stepViridianMaze(prev, dir);
      mazeRef.current = next;
      setMaze(next);
      {
        const ev = next.lastEvent;
        if (ev.kind === 'won' && next.zone < ZONES.length - 1) {
          // A zone crossed: the next, deeper one starts after a breath.
          feedback('tick');
          playMazeSound(sounds, 'lantern');
          setZoneCleared(true);
          winTimer.current = window.setTimeout(() => {
            const deeper = generateViridianMaze(Math.random, next.zone + 1);
            mazeRef.current = deeper;
            setMaze(deeper);
            setZoneCleared(false);
          }, 1100);
        } else if (ev.kind === 'won') {
          feedback('tick');
          playMazeSound(sounds, 'win');
          completeViridianQuest();
          winTimer.current = window.setTimeout(() => {
            onClose();
            emitEgg('caterpie');
          }, 550);
        } else if (ev.kind === 'lost') {
          feedback('untick');
          playMazeSound(sounds, 'lose');
        } else if (ev.kind === 'lantern') {
          feedback('tick');
          playMazeSound(sounds, 'lantern');
          setFlashing(true);
          if (flashTimer.current) window.clearTimeout(flashTimer.current);
          flashTimer.current = window.setTimeout(() => setFlashing(false), 2200);
        } else if (ev.kind === 'pest') {
          feedback('untick');
          playMazeSound(sounds, 'pest');
          setShaking(true);
          if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
          shakeTimer.current = window.setTimeout(() => setShaking(false), 320);
        } else if (ev.kind === 'paralyzed_skip') {
          feedback('untick');
          playMazeSound(sounds, 'para');
          setShaking(true);
          if (shakeTimer.current) window.clearTimeout(shakeTimer.current);
          shakeTimer.current = window.setTimeout(() => setShaking(false), 240);
        } else if (ev.kind === 'bump') {
          playMazeSound(sounds, 'bump');
        } else {
          playMazeSound(sounds, 'step');
        }
      }
    },
    [onClose, sounds],
  );

  // Desktop keyboard controls: Arrow keys + WASD + ZQSD (AZERTY FR friendly!).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w' || k === 'z') {
        e.preventDefault();
        move('up');
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        move('down');
      } else if (k === 'arrowleft' || k === 'a' || k === 'q') {
        e.preventDefault();
        move('left');
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        move('right');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, move]);

  const visitedSet = useMemo(() => new Set(maze.visited), [maze.visited]);
  const pestByPos = useMemo(() => new Map(maze.pests.map((p) => [mazePosKey(p.pos), p])), [maze.pests]);
  const lanternSet = useMemo(() => new Set(maze.lanterns.map(mazePosKey)), [maze.lanterns]);
  const rad = visionRadius(maze);
  const radar = useMemo(() => caterpieRadar(maze), [maze]);
  const confused = maze.statuses.confused > 0;
  const paralyzed = maze.statuses.paralyzed > 0;
  const blind = maze.statuses.blind > 0;

  const eventBanner = (() => {
    const ev = maze.lastEvent;
    if (ev.kind === 'won' && zoneCleared) return { tone: 'good', text: t.viridian_zone_cleared(t.viridian_zone_names[maze.zone + 1] ?? '') };
    if (ev.kind === 'won') return { tone: 'good', text: t.viridian_maze_won };
    if (ev.kind === 'lost') return { tone: 'bad', text: t.viridian_maze_lost };
    if (ev.kind === 'lantern') return { tone: 'good', text: t.viridian_maze_lantern };
    if (ev.kind === 'paralyzed_skip') return { tone: 'warn', text: t.viridian_maze_para_skip };
    if (ev.kind === 'pest') return { tone: 'bad', text: t.viridian_maze_pests[ev.pest] };
    return { tone: 'idle', text: t.viridian_maze_hint };
  })();

  const onTileTap = (x: number, y: number) => {
    if (maze.status !== 'playing') return;
    const dx = x - maze.player.x;
    const dy = y - maze.player.y;
    if (Math.abs(dx) + Math.abs(dy) !== 1) return;
    if (dy === -1) move('up');
    else if (dy === 1) move('down');
    else if (dx === -1) move('left');
    else if (dx === 1) move('right');
  };

  const pestBadge: Record<PestKind, string> = {
    venonat: '😵',
    pikachu: '⚡',
    beedrill: '💨',
    zubat: '🌫️',
    abra: '🌀',
  };

  return (
    <Sheet open={open} onClose={onClose} title={t.viridian_maze_title}>
      <div className="space-y-3 select-none">
        {/* Top HUD: Steps + Caterpie Antenna Radar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#306230]/60 bg-[#0f2414] px-3 py-2 font-mono text-xs text-[#e0f2b0]">
          <div className="flex items-center gap-2">
            <span className="tnum rounded-md bg-[#306230]/70 px-2 py-0.5 text-[11px] font-bold">
              {maze.zone + 1}/{ZONES.length} · {t.viridian_zone_names[maze.zone]}
            </span>
            <span className="text-[11px] uppercase tracking-wider opacity-75">{t.viridian_maze_steps}</span>
            <span
              className={`tnum rounded-md px-2 py-0.5 text-sm font-black ${
                maze.stepsLeft <= 8 ? 'bg-rose-600/80 text-white' : 'bg-[#306230] text-[#e8f8b8]'
              }`}
            >
              {maze.stepsLeft}
            </span>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              radar === 'hot'
                ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-300/60'
                : radar === 'warm'
                  ? 'bg-emerald-400/20 text-emerald-200'
                  : 'bg-white/10 text-[#b7d690]'
            }`}
          >
            <span aria-hidden="true">{radar === 'hot' ? '🔥' : radar === 'warm' ? '🌿' : '🌲'}</span>
            {t.viridian_radar[radar]}
          </div>
        </div>

        {/* Active Ailment Pills */}
        {(confused || paralyzed || blind || flashing) && (
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px] font-bold">
            {confused && (
              <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-600/20 px-2.5 py-0.5 text-fuchsia-700 ring-1 ring-fuchsia-500/50 dark:text-fuchsia-200">
                😵 {t.viridian_status_confused(maze.statuses.confused)}
              </span>
            )}
            {paralyzed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-800 ring-1 ring-amber-500/50 dark:text-amber-200">
                ⚡ {t.viridian_status_paralyzed(maze.statuses.paralyzed)}
              </span>
            )}
            {blind && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/20 px-2.5 py-0.5 text-slate-700 ring-1 ring-slate-400/50 dark:text-slate-200">
                🌫️ {t.viridian_status_blind(maze.statuses.blind)}
              </span>
            )}
            {flashing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-emerald-800 ring-1 ring-emerald-400/60 dark:text-emerald-200">
                ✨ {t.viridian_status_flash}
              </span>
            )}
          </div>
        )}

        {/* Live status message */}
        <p
          role="status"
          className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
            eventBanner.tone === 'bad'
              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-200'
              : eventBanner.tone === 'warn'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                : eventBanner.tone === 'good'
                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                  : 'bg-paper-2/70 text-ink-2'
          }`}
        >
          {eventBanner.text}
        </p>

        {/* 11x11 Fog-of-War Viridian Forest Grid */}
        <div
          className={`relative mx-auto aspect-square w-full max-w-[352px] overflow-hidden rounded-2xl border-2 p-1.5 shadow-inner transition-transform ${
            confused
              ? 'border-fuchsia-500/80 bg-[#120b1c]'
              : 'border-[#306230] bg-[#08160c]'
          } ${shaking ? 'scale-[0.985]' : ''}`}
        >
          <div
            className="grid h-full w-full gap-[2px]"
            style={{ gridTemplateColumns: `repeat(${maze.walkable.length}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: maze.walkable.length ** 2 }, (_, idx) => {
              const N = maze.walkable.length;
              const x = idx % N;
              const y = Math.floor(idx / N);
              const pos = { x, y };
              const k = mazePosKey(pos);
              const isPlayer = sameMazePos(pos, maze.player);
              const isGoal = sameMazePos(pos, maze.goal);
              const walkable = maze.walkable[y]![x]!;
              const cheb = Math.max(Math.abs(x - maze.player.x), Math.abs(y - maze.player.y));
              const inSight = flashing || maze.status !== 'playing' || cheb <= rad;
              const explored = maze.remember && visitedSet.has(k);
              const isAdj = Math.abs(x - maze.player.x) + Math.abs(y - maze.player.y) === 1;
              const pest = inSight ? pestByPos.get(k) : undefined;
              const hasLantern = (inSight || cheb <= rad + 1) && lanternSet.has(k);

              let bg = 'bg-[#040c06]'; // Thick unvisited Fog of War
              if (inSight) {
                bg = walkable
                  ? isGoal
                    ? 'bg-amber-400/35 ring-1 ring-amber-300/80'
                    : 'bg-[#2c5930]'
                  : 'bg-[#0e2614]';
              } else if (explored) {
                bg = walkable ? 'bg-[#122616]' : 'bg-[#08160b]';
              }

              return (
                <button
                  key={k}
                  type="button"
                  disabled={!isAdj || maze.status !== 'playing'}
                  onClick={() => onTileTap(x, y)}
                  aria-label={isPlayer ? 'Player' : isGoal && inSight ? (maze.zone === ZONES.length - 1 ? 'Caterpie' : 'Trail') : `${x},${y}`}
                  className={`relative flex items-center justify-center rounded-[4px] transition-colors ${bg} ${
                    isAdj && walkable && maze.status === 'playing' ? 'cursor-pointer ring-1 ring-inset ring-[#9bbc0f]/35 hover:bg-[#3b723f]' : 'cursor-default'
                  }`}
                >
                  {/* Tree canopy dots on visible walls */}
                  {!walkable && inSight && (
                    <span className="h-3.5 w-3.5 rounded-full bg-[#1a4323] shadow-[inset_0_-2px_0_#0a1d0f]" aria-hidden="true" />
                  )}
                  {/* Fog shimmer on unexplored tiles */}
                  {!inSight && !explored && (
                    <span className="h-1 w-1 rounded-full bg-[#306230]/35" aria-hidden="true" />
                  )}
                  {/* Firefly Lantern */}
                  {hasLantern && !isPlayer && (
                    <span className="animate-pulse text-[13px] leading-none drop-shadow-[0_0_6px_rgba(250,204,21,0.9)]" aria-hidden="true">
                      ✨
                    </span>
                  )}
                  {/* Wild Pokémon pest */}
                  {pest && !isPlayer && (
                    <span className="relative flex h-full w-full items-center justify-center">
                      <img
                        src={POKEAPI_SPRITE(pest.dex)}
                        alt=""
                        className={`h-7 w-7 max-w-none object-contain ${pest.cooldown > 0 ? 'opacity-40' : ''}`}
                        style={{ imageRendering: 'pixelated' }}
                      />
                      <span className="pointer-events-none absolute -right-0.5 -top-0.5 text-[9px] leading-none" aria-hidden="true">
                        {pestBadge[pest.kind]}
                      </span>
                    </span>
                  )}
                  {/* Shiny Caterpie goal! */}
                  {isGoal && inSight && !isPlayer && maze.zone < ZONES.length - 1 && (
                    <span className="animate-pulse text-sm leading-none drop-shadow-[0_0_6px_rgba(155,188,15,0.9)]" aria-hidden="true">🌲</span>
                  )}
                  {isGoal && inSight && !isPlayer && maze.zone === ZONES.length - 1 && (
                    <img
                      src="/icons/team-caterpie-shiny.png"
                      alt=""
                      className="h-6 w-6 animate-bounce object-contain drop-shadow-[0_0_8px_rgba(250,204,21,0.95)]"
                    />
                  )}
                  {/* Player token */}
                  {isPlayer && (
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full border-2 text-[10px] font-black shadow-md ${
                        confused
                          ? 'animate-spin border-fuchsia-300 bg-fuchsia-600 text-white'
                          : paralyzed
                            ? 'animate-pulse border-amber-200 bg-amber-500 text-slate-950'
                            : 'border-[#e8f8b8] bg-[#8bac0f] text-[#0f380f]'
                      }`}
                    >
                      {confused ? '?' : '●'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tactile Game Boy D-Pad (perfect on phones, clickable on PC too!) + Retry when lost */}
        {maze.status === 'lost' ? (
          <Button tone="primary" className="w-full" onClick={resetMaze}>
            🌲 {t.viridian_maze_retry}
          </Button>
        ) : (
          <div className="flex flex-col items-center gap-1.5 pt-0.5">
            <p className="hidden text-center text-xs font-semibold text-ink-2 [@media(hover:hover)_and_(pointer:fine)]:block">⌨️ {t.viridian_maze_keys_hint}</p>
            <div
              className={`grid grid-cols-3 gap-1.5 rounded-2xl p-2 [@media(hover:hover)_and_(pointer:fine)]:hidden ${
                confused ? 'bg-fuchsia-500/15 ring-1 ring-fuchsia-500/40' : 'bg-paper-2/70'
              }`}
              role="group"
              aria-label={t.viridian_maze_controls}
            >
              <span />
              <button
                type="button"
                onClick={() => move('up')}
                aria-label={t.viridian_dir_up}
                className="flex h-12 w-12 touch-manipulation items-center justify-center rounded-xl bg-card text-lg font-black text-ink shadow-sm ring-1 ring-line active:scale-95 active:bg-paper-2"
              >
                ↑
              </button>
              <span />
              <button
                type="button"
                onClick={() => move('left')}
                aria-label={t.viridian_dir_left}
                className="flex h-12 w-12 touch-manipulation items-center justify-center rounded-xl bg-card text-lg font-black text-ink shadow-sm ring-1 ring-line active:scale-95 active:bg-paper-2"
              >
                ←
              </button>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-paper-2/80 text-xs font-bold text-ink-3" aria-hidden="true">
                {confused ? '😵' : '⊕'}
              </div>
              <button
                type="button"
                onClick={() => move('right')}
                aria-label={t.viridian_dir_right}
                className="flex h-12 w-12 touch-manipulation items-center justify-center rounded-xl bg-card text-lg font-black text-ink shadow-sm ring-1 ring-line active:scale-95 active:bg-paper-2"
              >
                →
              </button>
              <span />
              <button
                type="button"
                onClick={() => move('down')}
                aria-label={t.viridian_dir_down}
                className="flex h-12 w-12 touch-manipulation items-center justify-center rounded-xl bg-card text-lg font-black text-ink shadow-sm ring-1 ring-line active:scale-95 active:bg-paper-2"
              >
                ↓
              </button>
              <span />
            </div>
            <p className="text-center text-[11px] text-ink-3 [@media(hover:hover)_and_(pointer:fine)]:hidden">{t.viridian_maze_controls_hint}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
