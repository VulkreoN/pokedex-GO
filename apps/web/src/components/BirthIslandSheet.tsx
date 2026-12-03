/**
 * Secret Birth Island ("Île Aurore") Triangle Puzzle for Deoxys (#386).
 * Procedural 7x7 11-pulse shortest-path gauntlet across all 4 Deoxys Formes:
 *  - Every run generates fresh, twisty meteorite labyrinths (never trivial straight lines).
 *  - Players only lose when their step counter hits 0 without reaching the triangle (or timer expires).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BIRTH_ISLAND_GRID,
  BIRTH_ISLAND_START,
  bfsDistance,
  generateBirthIslandRun,
  posKey,
  samePos,
  type BirthIslandStage,
  type PhaseId,
  type Pos,
} from '../lib/birthIsland.js';
import { emitEgg } from '../lib/eggBus.js';
import { feedback, useFeedbackPref } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';
import { useTheme } from '../lib/theme.js';
import { Button, Sheet } from './ui.js';

const FORM_BADGES: { id: Exclude<PhaseId, 'core'>; icon: string; shinyIcon: string }[] = [
  { id: 'normal', icon: '/icons/team-deoxys-normal.png', shinyIcon: '/icons/team-deoxys-normal-shiny.png' },
  { id: 'attack', icon: '/icons/team-deoxys-attack.png', shinyIcon: '/icons/team-deoxys-attack-shiny.png' },
  { id: 'defense', icon: '/icons/team-deoxys-defense.png', shinyIcon: '/icons/team-deoxys-defense-shiny.png' },
  { id: 'speed', icon: '/icons/team-deoxys-speed.png', shinyIcon: '/icons/team-deoxys-speed-shiny.png' },
];

const PHASE_ORDER: Record<PhaseId, number> = { normal: 0, attack: 1, defense: 2, speed: 3, core: 4 };

/** Progressive obsidian -> crimson -> incandescent white-red heat across all 11 pulses. */
function triangleHeat(stageIdx: number, total: number) {
  const ratio = Math.min(1, stageIdx / Math.max(1, total - 1));
  const palette = [
    { fill: '#181a24', stroke: '#52525b', glow: 'rgba(148,163,184,0.35)', inner: '#27272a' },
    { fill: '#350a10', stroke: '#7f1d1d', glow: 'rgba(185,28,28,0.45)', inner: '#450a0a' },
    { fill: '#520d14', stroke: '#991b1b', glow: 'rgba(220,38,38,0.52)', inner: '#7f1d1d' },
    { fill: '#6e1017', stroke: '#b91c1c', glow: 'rgba(220,38,38,0.60)', inner: '#991b1b' },
    { fill: '#88131a', stroke: '#dc2626', glow: 'rgba(239,68,68,0.68)', inner: '#b91c1c' },
    { fill: '#991b1b', stroke: '#ef4444', glow: 'rgba(239,68,68,0.75)', inner: '#dc2626' },
    { fill: '#b91c1c', stroke: '#f87171', glow: 'rgba(248,113,113,0.82)', inner: '#ef4444' },
    { fill: '#dc2626', stroke: '#fb923c', glow: 'rgba(249,115,22,0.86)', inner: '#f97316' },
    { fill: '#ea580c', stroke: '#facc15', glow: 'rgba(250,204,21,0.92)', inner: '#fb923c' },
    { fill: '#f97316', stroke: '#fef08a', glow: 'rgba(254,240,138,0.96)', inner: '#fde047' },
    { fill: '#ef4444', stroke: '#ffffff', glow: 'rgba(255,255,255,1)', inner: '#fffbeb' },
  ];
  return { ...palette[Math.min(stageIdx, palette.length - 1)]!, ratio };
}

let audioCtx: AudioContext | null = null;
function playPulseSound(enabled: boolean, kind: 'step' | 'hit' | 'cool' | 'shatter', stageIdx = 0) {
  if (!enabled || typeof window === 'undefined') return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    audioCtx ??= new Ctor();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    const now = audioCtx.currentTime;
    const playTone = (freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + delay + dur);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(vol, now + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };
    if (kind === 'step') {
      playTone(300 + stageIdx * 20, 0.05, 'triangle', 0.045);
    } else if (kind === 'hit') {
      const base = 185 * Math.pow(2, (stageIdx * 1.8) / 12);
      playTone(base, 0.26, 'sine', 0.14);
      playTone(base * 1.5, 0.22, 'triangle', 0.09, 0.035);
    } else if (kind === 'cool') {
      playTone(210, 0.34, 'sawtooth', 0.085, 0, 82);
    } else if (kind === 'shatter') {
      playTone(980, 0.22, 'sawtooth', 0.11, 0, 220);
      playTone(120, 0.35, 'sine', 0.15, 0, 42);
    }
  } catch {}
}

export function BirthIslandSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { dark } = useTheme();
  const sounds = useFeedbackPref('sounds');

  const [stages, setStages] = useState<BirthIslandStage[]>(() => generateBirthIslandRun());
  const [stageIdx, setStageIdx] = useState(0);
  const [player, setPlayer] = useState<Pos>(BIRTH_ISLAND_START);
  const [stepsLeft, setStepsLeft] = useState(() =>
    bfsDistance(BIRTH_ISLAND_START, stages[0]!.target, stages[0]!.rocks),
  );
  const [status, setStatus] = useState<'playing' | 'cooled_steps' | 'cooled_time' | 'shattering'>('playing');
  const [timeLeftMs, setTimeLeftMs] = useState<number | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const shatterTimerRef = useRef<number | null>(null);

  const stage = stages[Math.min(stageIdx, stages.length - 1)]!;
  const rockSet = useMemo(() => new Set(stage.rocks.map(posKey)), [stage]);
  const heat = triangleHeat(stageIdx, stages.length);

  const resetPuzzle = useCallback(() => {
    if (shatterTimerRef.current) {
      window.clearTimeout(shatterTimerRef.current);
      shatterTimerRef.current = null;
    }
    const fresh = generateBirthIslandRun();
    setStages(fresh);
    setStageIdx(0);
    setPlayer(BIRTH_ISLAND_START);
    setStepsLeft(bfsDistance(BIRTH_ISLAND_START, fresh[0]!.target, fresh[0]!.rocks));
    setStatus('playing');
    setTimeLeftMs(null);
    setPulseKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (open) resetPuzzle();
    return () => {
      if (shatterTimerRef.current) {
        window.clearTimeout(shatterTimerRef.current);
        shatterTimerRef.current = null;
      }
    };
  }, [open, resetPuzzle]);

  // Countdown timer on timed Attack/Defense/Speed/Core pulses
  useEffect(() => {
    if (!open || status !== 'playing' || !stage.timerMs) {
      setTimeLeftMs(null);
      return;
    }
    const deadline = Date.now() + stage.timerMs;
    setTimeLeftMs(stage.timerMs);
    const id = window.setInterval(() => {
      const rem = deadline - Date.now();
      if (rem <= 0) {
        window.clearInterval(id);
        setTimeLeftMs(0);
        setStatus('cooled_time');
        feedback('untick');
        playPulseSound(sounds, 'cool');
      } else {
        setTimeLeftMs(rem);
      }
    }, 40);
    return () => window.clearInterval(id);
  }, [open, status, stageIdx, stage.timerMs, sounds]);

  /** Strict 1-tile movement — only loses when stepsLeft hits 0 without reaching the triangle! */
  const stepTo = useCallback(
    (dest: Pos) => {
      if (status !== 'playing' || stepsLeft <= 0) return;
      const dist = Math.abs(dest.x - player.x) + Math.abs(dest.y - player.y);
      if (dist !== 1 || rockSet.has(posKey(dest))) return;
      const nextSteps = stepsLeft - 1;
      setPlayer(dest);

      // Reached the triangle! (Even on the very last step!)
      if (samePos(dest, stage.target)) {
        if (stageIdx >= stages.length - 1) {
          setStatus('shattering');
          setStepsLeft(0);
          feedback('tick');
          playPulseSound(sounds, 'shatter');
          shatterTimerRef.current = window.setTimeout(() => {
            onClose();
            emitEgg('deoxys');
          }, 420);
          return;
        }
        const nextIdx = stageIdx + 1;
        const nextStage = stages[nextIdx]!;
        const nextDist = bfsDistance(dest, nextStage.target, nextStage.rocks);
        setStageIdx(nextIdx);
        setStepsLeft(nextDist);
        setPulseKey((k) => k + 1);
        feedback('tick');
        playPulseSound(sounds, 'hit', nextIdx);
        return;
      }

      // Out of steps and still haven't reached the triangle -> cools down!
      if (nextSteps <= 0) {
        setStepsLeft(0);
        setStatus('cooled_steps');
        feedback('untick');
        playPulseSound(sounds, 'cool');
        return;
      }

      // Still have steps left -> keep going!
      setStepsLeft(nextSteps);
      playPulseSound(sounds, 'step', stageIdx);
    },
    [status, stepsLeft, player, rockSet, stage, stageIdx, stages, sounds, onClose],
  );

  // Tapping an adjacent tile or further along a cardinal row/col nudges 1 step in that direction
  const handleCellTap = useCallback(
    (x: number, y: number) => {
      if (status !== 'playing') return;
      const dx = x - player.x;
      const dy = y - player.y;
      if (dx === 0 && dy === 0) return;
      if (Math.abs(dx) + Math.abs(dy) === 1) {
        stepTo({ x, y });
        return;
      }
      if (dx === 0) stepTo({ x: player.x, y: player.y + Math.sign(dy) });
      else if (dy === 0) stepTo({ x: player.x + Math.sign(dx), y: player.y });
    },
    [status, player, stepTo],
  );

  // Desktop keyboard support (Arrow keys / WASD)
  useEffect(() => {
    if (!open || status !== 'playing') return;
    const onKey = (e: KeyboardEvent) => {
      const delta: Record<string, Pos> = {
        ArrowUp: { x: 0, y: -1 },
        w: { x: 0, y: -1 },
        W: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
        s: { x: 0, y: 1 },
        S: { x: 0, y: 1 },
        ArrowLeft: { x: -1, y: 0 },
        a: { x: -1, y: 0 },
        A: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        d: { x: 1, y: 0 },
        D: { x: 1, y: 0 },
      };
      const d = delta[e.key];
      if (!d) return;
      const nx = player.x + d.x;
      const ny = player.y + d.y;
      if (nx < 0 || ny < 0 || nx >= BIRTH_ISLAND_GRID || ny >= BIRTH_ISLAND_GRID) return;
      e.preventDefault();
      stepTo({ x: nx, y: ny });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, status, player, stepTo]);

  const phaseInfo = t.deoxys_island_phases[stage.phase] ?? t.deoxys_island_phases.normal!;
  const timerPct = stage.timerMs && timeLeftMs !== null ? Math.max(0, Math.min(100, (timeLeftMs / stage.timerMs) * 100)) : 0;

  return (
    <Sheet open={open} onClose={onClose} title={t.deoxys_island_title}>
      <div className="relative overflow-hidden rounded-2xl border border-slate-700/60 bg-[radial-gradient(ellipse_at_50%_0%,#16243b_0%,#090d16_68%,#05070c_100%)] p-3 text-slate-100 shadow-inner">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-60 transition-all duration-500"
          style={{
            background:
              stage.phase === 'core'
                ? 'radial-gradient(circle at 50% 50%, rgba(239,68,68,0.42), rgba(168,85,247,0.22) 52%, transparent 78%)'
                : dark
                  ? 'radial-gradient(ellipse at 20% 10%, rgba(56,189,248,0.18), transparent 48%), radial-gradient(ellipse at 82% 88%, rgba(234,88,12,0.18), transparent 46%)'
                  : 'radial-gradient(ellipse at 20% 10%, rgba(16,185,129,0.2), transparent 48%), radial-gradient(ellipse at 82% 88%, rgba(234,179,8,0.18), transparent 46%)',
          }}
        />

        <div className="relative space-y-2.5">
          {/* 4-Form Resonance Strip */}
          <div className="grid grid-cols-4 gap-1.5">
            {FORM_BADGES.map((f, idx) => {
              const curOrder = PHASE_ORDER[stage.phase];
              const done = curOrder > idx || status === 'shattering';
              const active = curOrder === idx && status === 'playing';
              return (
                <div
                  key={f.id}
                  className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 transition-all ${
                    done
                      ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                      : active
                        ? 'border-amber-400/75 bg-amber-500/15 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.28)]'
                        : 'border-white/10 bg-white/5 text-slate-400 opacity-55'
                  }`}
                >
                  <img
                    src={dark ? f.icon : f.shinyIcon}
                    alt=""
                    className={`h-5 w-5 shrink-0 object-contain ${!done && !active ? 'grayscale' : ''}`}
                  />
                  <span className="min-w-0 truncate text-[10px] font-bold">{t.deoxys_forms[f.id]}</span>
                </div>
              );
            })}
          </div>

          {/* Phase HUD + step counter */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="font-bold text-white">
                {phaseInfo.name} ·{' '}
                <span className="tnum text-rose-300">{t.deoxys_island_stage(stageIdx + 1, stages.length)}</span>
              </p>
              <p className="text-[11px] text-slate-300">{phaseInfo.hint}</p>
            </div>
            <span
              className={`tnum shrink-0 rounded-full border px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                stepsLeft <= 2 && status === 'playing'
                  ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                  : 'border-white/15 bg-white/10 text-amber-200'
              }`}
            >
              {status === 'shattering' ? '⚡ 100%' : t.deoxys_island_steps(stepsLeft)}
            </span>
          </div>

          {/* Countdown bar when timed */}
          {stage.timerMs && status === 'playing' && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  timerPct < 30 ? 'bg-gradient-to-r from-red-500 to-rose-400' : 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500'
                }`}
                style={{ width: `${timerPct}%` }}
              />
            </div>
          )}

          {/* Birth Island 7x7 Stone Grid */}
          <div className="mx-auto grid aspect-square w-full max-w-[330px] grid-cols-7 gap-1 rounded-2xl border border-white/10 bg-slate-950/70 p-1.5 shadow-lg">
            {Array.from({ length: BIRTH_ISLAND_GRID * BIRTH_ISLAND_GRID }, (_, idx) => {
              const x = idx % BIRTH_ISLAND_GRID;
              const y = Math.floor(idx / BIRTH_ISLAND_GRID);
              const isPlayer = player.x === x && player.y === y;
              const isTarget = stage.target.x === x && stage.target.y === y;
              const isRock = rockSet.has(`${x},${y}`);
              const isAdjacent = Math.abs(player.x - x) + Math.abs(player.y - y) === 1 && !isRock;
              const isCardinal = !isPlayer && !isRock && (player.x === x || player.y === y);
              return (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  disabled={status !== 'playing' || isRock || isPlayer || !isCardinal}
                  onClick={() => handleCellTap(x, y)}
                  aria-label={isTarget ? t.deoxys_triangle_label : `${x + 1}, ${y + 1}`}
                  className={`relative flex touch-manipulation items-center justify-center rounded-lg border transition-all duration-100 ${
                    isRock
                      ? 'cursor-not-allowed border-slate-600/60 bg-slate-800/95 shadow-inner'
                      : isTarget
                        ? 'cursor-pointer border-rose-400/70 bg-slate-900/90 active:scale-95'
                        : isPlayer
                          ? 'border-cyan-300/80 bg-cyan-500/25 shadow-[0_0_14px_rgba(56,189,248,0.5)]'
                          : isAdjacent
                            ? 'cursor-pointer border-sky-400/45 bg-slate-800/80 hover:border-sky-300 hover:bg-sky-500/20 active:scale-90'
                            : isCardinal
                              ? 'cursor-pointer border-white/10 bg-slate-900/65 hover:border-white/25'
                              : 'cursor-default border-white/5 bg-slate-900/40 opacity-70'
                  }`}
                >
                  {isRock && (
                    <svg width="20" height="20" viewBox="0 0 28 28" aria-hidden="true">
                      <polygon points="14,3 24,10 21,23 7,24 4,11" fill="#475569" stroke="#94a3b8" strokeWidth="1.6" strokeLinejoin="round" />
                      <polygon points="14,3 24,10 15,14 9,9" fill="#64748b" />
                      <circle cx="15" cy="15" r="2.3" fill="#a855f7" opacity="0.9" />
                    </svg>
                  )}
                  {isPlayer && (
                    <span className="relative flex h-5 w-5 items-center justify-center" aria-hidden="true">
                      <span className="absolute inset-0 animate-ping rounded-full bg-cyan-400/45" />
                      <span className="relative h-3 w-3 rounded-full border-2 border-white bg-cyan-300 shadow-[0_0_10px_#38bdf8]" />
                    </span>
                  )}
                  {isTarget && (
                    <svg
                      key={pulseKey}
                      width="26"
                      height="26"
                      viewBox="0 0 36 36"
                      aria-hidden="true"
                      className={`transition-transform duration-200 ${
                        status === 'shattering'
                          ? 'scale-150 opacity-0 duration-300'
                          : stageIdx >= 7
                            ? 'egg-deoxys-tri-hot'
                            : 'egg-deoxys-tri'
                      }`}
                      style={{ filter: `drop-shadow(0 0 ${5 + heat.ratio * 14}px ${heat.glow})` }}
                    >
                      <polygon
                        points="18,4 33,30 3,30"
                        fill={heat.fill}
                        stroke={heat.stroke}
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                      />
                      <polygon points="18,12 26,26 10,26" fill={heat.inner} opacity="0.92" />
                      {stageIdx >= 5 && <circle cx="18" cy="21" r="2.6" fill="#fef08a" opacity={0.5 + heat.ratio * 0.5} />}
                    </svg>
                  )}
                </button>
              );
            })}
          </div>

          {/* Feedback banner */}
          {status === 'cooled_steps' || status === 'cooled_time' ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/40 bg-rose-950/65 px-3 py-2 text-xs">
              <span className="font-semibold text-rose-200">
                {status === 'cooled_time' ? t.deoxys_island_cool_time : t.deoxys_island_cool_steps}
              </span>
              <Button tone="primary" className="min-h-8 shrink-0 px-3 text-xs" onClick={resetPuzzle}>
                {t.deoxys_island_retry}
              </Button>
            </div>
          ) : status === 'shattering' ? (
            <div className="rounded-xl border border-amber-300/60 bg-amber-500/20 px-3 py-2 text-center text-xs font-bold text-amber-100">
              🔺 {t.deoxys_island_solved}
            </div>
          ) : (
            <p className="text-center text-[11px] text-slate-400">
              {stage.phase === 'core' ? t.deoxys_island_tap_core : t.deoxys_island_sub}
            </p>
          )}
        </div>
      </div>
    </Sheet>
  );
}
