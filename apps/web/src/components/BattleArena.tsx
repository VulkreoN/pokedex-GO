import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MAX_BATTLE_TURNS,
  SWITCH_COOLDOWN_TURNS,
  effectiveness,
  type BattleFrame,
  type BattleMove,
  type BuffMode,
  type Fighter,
  type LiveBattleSnapshot,
  type PokemonType,
  type TeamBattleEvent,
  type TeamBattleFrame,
  type TeamFrameAction,
  type Variant,
} from '@mydexpogo/shared';
import { playBattleSfx } from '../lib/battleAudio.js';
import { compactTelemetryLog, formatBattleLog } from '../lib/battleLog.js';
import type { DatasetIndex } from '../lib/dataset.js';
import { useLang, useT } from '../lib/i18n.js';
import { createLiveBattleClient, type LiveBattleClient } from '../lib/liveBattleClient.js';
import type { League } from '../lib/pvpoke.js';
import { battleFormImageFiles, battleFormVariant, formChangeText, formState, hasDisguise, type FormState, type FormTone } from '../lib/pvpForms.js';
import {
  BOT_DIFFICULTY_ITERS,
  reportPvpBotMatch,
  savedBotDifficulty,
  savedBotTelemetry,
  setSavedBotDifficulty,
  setSavedBotTelemetry,
  type BotDifficulty,
  type LiveBattleFormat,
} from '../lib/pvpTelemetry.js';
import { ChargedMinigame, type ChargeMult } from './ChargedMinigame.js';
import {
  ClockRing,
  FleeIcon,
  FullscreenIcon,
  GearIcon,
  POGO_CLOUDS_URL,
  POGO_PARKSCENE_BG_URL,
  POGO_SHIELD_URL,
  POGO_STARS_URL,
  PokeballPip,
  PvpTypeIcon,
  ShadowIcon,
  ShieldHexIcon,
  SoundIcon,
  pogoTypeIconUrl,
} from './PvpTypeIcon.js';
import { Sprite } from './Sprite.js';
import { TYPE_COLORS } from './TypeBadge.js';
import './battleArena.css';

export interface ArenaFighterMeta {
  fighter: Fighter;
  /** Default-IV standard build assumed by the AI opponent (hides real IVs/stats/CMP and unrevealed moves). */
  standard?: Fighter;
  name: string;
  shortName?: string;
  variant?: Variant;
  shadow?: boolean;
  speciesId: string;
}

export interface LiveCompletedBattle {
  winner: 0 | 1 | null;
  frames: TeamBattleFrame[];
  events: TeamBattleEvent[];
  clock: number;
  difficulty?: BotDifficulty;
}

/** Convert 1v1 `BattleFrame[]` into `TeamBattleFrame[]` so 1v1 and 3v3 share the exact same live arena. */
export function toTeamFrames(frames: BattleFrame[], hpMax: [number, number]): TeamBattleFrame[] {
  return frames.map((f) => ({
    turn: f.turn,
    clock: f.clock ?? f.turn,
    active: [0, 0],
    roster: [
      [{ hp: f.hp[0], hpMax: hpMax[0], energy: f.energy[0], form: f.forms[0] }],
      [{ hp: f.hp[1], hpMax: hpMax[1], energy: f.energy[1], form: f.forms[1] }],
    ],
    hp: f.hp,
    hpMax,
    energy: f.energy,
    shields: f.shields,
    switchCd: [0, 0],
    atkStage: f.atkStage,
    defStage: f.defStage,
    busy: f.busy,
    fastHits: f.fastHits,
    forms: f.forms,
    actions: f.actions,
  }));
}

interface FloatingTag {
  id: string;
  side: 0 | 1;
  text: string;
  tone: 'dmg' | 'super' | 'resisted' | 'shield' | 'buff' | 'debuff' | 'cmp' | 'meta';
  offset: number;
  delayed?: boolean;
  long?: boolean;
}

interface TapRipple {
  id: number;
  x: number;
  y: number;
}

interface ActiveMinigame {
  moveIndex: number;
  label: string;
  type: PokemonType;
}

interface Props {
  league: League;
  battleFormat?: LiveBattleFormat;
  rosterA: ArenaFighterMeta[];
  rosterB: ArenaFighterMeta[];
  frames: TeamBattleFrame[];
  winner: 0 | 1 | null;
  rating: [number, number];
  frameIdx: number;
  onFrameChange: (next: number) => void;
  idx: DatasetIndex;
  moveLabel: (side: 0 | 1, slot: number, id: string) => string;
  allowInteractive?: boolean;
  shields?: [number, number];
  buffMode?: BuffMode;
  /** Hidden information for the AI opponent in Play mode: it guesses your unseen Pokémon among these (with weights). */
  aiGuessPool?: { fighters: Fighter[]; weights?: number[] };
  /** Open Team Sheet (Play! Pokémon Show 6): AI sees sheet movesets, still never your IVs/stats or unseen picks. */
  openMovesets?: boolean;
  /** Optional callback fired when a live human-vs-AI battle ends (e.g. Show 6 series or custom replay). */
  onLiveComplete?: (battle: LiveCompletedBattle) => void;
}

const SPEEDS = [0.5, 1, 2, 4] as const;
const CHARGED_SEQUENCE_S = 10;

const FORM_TONE: Record<FormTone, string> = {
  guard: 'bg-sky-500/80 text-white ring-sky-200/70',
  broken: 'bg-slate-600/80 text-slate-100 ring-slate-200/50',
  armed: 'bg-amber-500/85 text-slate-950 ring-amber-200/80',
  attack: 'bg-rose-600/85 text-white ring-rose-200/70',
  neutral: 'bg-slate-800/75 text-white ring-white/40',
};

function formatClock(clockTicks: number): string {
  const rem = Math.max(0, Math.ceil((MAX_BATTLE_TURNS - clockTicks) / 2));
  const m = Math.floor(rem / 60);
  const s = rem % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function hpColor(pct: number): string {
  if (pct > 50) return '#22c55e';
  if (pct > 20) return '#facc15';
  return '#ef4444';
}

export function BattleArena({
  league,
  battleFormat,
  rosterA,
  rosterB,
  frames,
  winner,
  rating,
  frameIdx,
  onFrameChange,
  idx,
  moveLabel,
  allowInteractive = true,
  shields,
  buffMode = 'guaranteed',
  aiGuessPool,
  openMovesets = false,
  onLiveComplete,
}: Props) {
  const t = useT();
  const { lang } = useLang();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [sfxOn, setSfxOn] = useState(true);
  const [mode, setMode] = useState<'auto' | 'play'>('auto');
  const [fullscreen, setFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Interactive Player-vs-AI state (backed by off-main-thread Web Worker)
  const clientRef = useRef<LiveBattleClient | null>(null);
  const busyStepRef = useRef(false);
  const sessionIdRef = useRef(0);
  const [liveSnap, setLiveSnap] = useState<LiveBattleSnapshot | null>(null);
  const liveSnapRef = useRef<LiveBattleSnapshot | null>(null);
  liveSnapRef.current = liveSnap;
  const [liveRunId, setLiveRunId] = useState(0);
  const [liveHistory, setLiveHistory] = useState<TeamBattleFrame[]>([]);
  const [liveReplay, setLiveReplay] = useState<LiveCompletedBattle | null>(null);
  const [liveReplayIdx, setLiveReplayIdx] = useState(0);
  const [liveUsingWasm, setLiveUsingWasm] = useState(false);
  const [liveRunning, setLiveRunning] = useState(false);
  const [countdown, setCountdown] = useState<'3' | '2' | '1' | 'GO!' | null>(null);

  // Player-friendly defaults (all togglable in the compact gear menu)
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>(savedBotDifficulty);
  const [telemetryOn, setTelemetryOn] = useState<boolean>(savedBotTelemetry);
  const [autoTap, setAutoTap] = useState(true);
  const [coachMode, setCoachMode] = useState(false);
  const [bubbleGameOn, setBubbleGameOn] = useState(false);
  const [shieldTimerOn, setShieldTimerOn] = useState(false);
  const [shieldCountdown, setShieldCountdown] = useState(4);
  const [chargeMult, setChargeMult] = useState<ChargeMult>(1);
  const [minigame, setMinigame] = useState<ActiveMinigame | null>(null);
  const [ripples, setRipples] = useState<TapRipple[]>([]);
  const [logCopied, setLogCopied] = useState(false);
  const rippleIdRef = useRef(0);

  // Timing & queued commands
  const lastTickRef = useRef(0);
  const queuedCmdRef = useRef<{ kind: 'charged'; index: number; chargeMult?: number } | { kind: 'switch'; toIndex: number } | { kind: 'fast' } | null>(null);
  const [queuedLabel, setQueuedLabel] = useState<string | null>(null);
  const prevReadyRef = useRef<boolean[]>([false, false, false]);
  const completedNotifiedRef = useRef(false);
  const telemetrySentRef = useRef(false);

  // Action animation sequence counters (so idle breathing is NEVER broken by per-turn remounts!)
  const animSeqRef = useRef<[number, number]>([0, 0]);
  const lastAnimTurnRef = useRef(-1);

  // Fullscreen container & stage refs (stageRef anchors tap ripples accurately even when tapping Charged Move orbs)
  const fsRootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const BOT_TIERS: readonly { id: BotDifficulty; label: string; sub: string; desc: string }[] = [
    {
      id: 'rival',
      label: 'Rival',
      sub: lang === 'fr' ? 'Facile' : 'Easy',
      desc:
        lang === 'fr'
          ? 'Joue simple : pas de catch, boucliers prévisibles — idéal pour s’échauffer.'
          : 'Plays straightforward: no catches, predictable shields — great warm-up.',
    },
    {
      id: 'veteran',
      label: lang === 'fr' ? 'Vétéran' : 'Veteran',
      sub: lang === 'fr' ? 'Solide' : 'Solid',
      desc:
        lang === 'fr'
          ? 'IA Rust équilibrée : bons boucliers et switchs, très peu de catchs.'
          : 'Balanced Rust AI: smart shields & swaps, very rare catches.',
    },
    {
      id: 'legend',
      label: lang === 'fr' ? 'Légende' : 'Legend',
      sub: lang === 'fr' ? 'Niveau max' : 'Max level',
      desc:
        lang === 'fr'
          ? 'IA Rust complète (1024 simus/tour) : farm, baits et catchs à chaque tour.'
          : 'Full Rust AI (1024 sims/turn): farming, baits, and every-turn catches.',
    },
  ];
  const tierLabelOf = (id: BotDifficulty) => BOT_TIERS.find((x) => x.id === id)?.label ?? (lang === 'fr' ? 'Légende' : 'Legend');
  const botTierLabel = tierLabelOf(botDifficulty);

  // Dispose worker cleanly on unmount
  useEffect(() => {
    return () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    };
  }, []);

  // Preload alternate battle-form sprites (Aegislash Blade, Morpeko Hangry, Mimikyu Busted, Cramorant, Minior)
  // so in-battle transformations swap instantaneously with zero network flicker.
  useEffect(() => {
    if (typeof Image === 'undefined') return;
    const base = idx.ds.assetBase;
    const seen = new Set<string>();
    for (const r of [...rosterA, ...rosterB]) {
      for (const file of battleFormImageFiles(r.fighter.forms)) {
        if (seen.has(file)) continue;
        seen.add(file);
        const img = new Image();
        img.src = base + file;
      }
    }
  }, [idx.ds.assetBase, rosterA, rosterB]);

  // Lock page scroll while fullscreen overlay is active + sync native fullscreenchange
  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onFsChange = () => {
      if (!document.fullscreenElement && fsRootRef.current) {
        // User pressed browser Escape out of native fullscreen
        setFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [fullscreen]);

  const enterFullscreen = useCallback(() => {
    setFullscreen(true);
    // Request native fullscreen on next frame when the overlay is mounted (silently ignored on iOS Safari).
    window.requestAnimationFrame(() => {
      const el = fsRootRef.current;
      if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
        void el.requestFullscreen().catch(() => {});
      }
    });
  }, []);

  const exitFullscreen = useCallback(() => {
    setFullscreen(false);
    setSettingsOpen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  // Battle signature: reset playback/live cleanly when rosters or league change
  const battleSig = useMemo(
    () =>
      `${league}|${rosterA.map((r) => `${r.speciesId}:${r.fighter.hp}:${r.fighter.fast.id}:${r.fighter.charged.map((c) => c.id).join('+')}:${r.fighter.shields}:${r.fighter.startEnergy ?? 0}`).join(',')}|${rosterB.map((r) => `${r.speciesId}:${r.fighter.hp}:${r.fighter.fast.id}:${r.fighter.charged.map((c) => c.id).join('+')}:${r.fighter.shields}:${r.fighter.startEnergy ?? 0}`).join(',')}|${buffMode}|${frames.length}`,
    [league, rosterA, rosterB, buffMode, frames.length],
  );
  const prevSigRef = useRef(battleSig);

  const startLive = useCallback(
    (skipCountdown = false, diffOverride?: BotDifficulty) => {
      const diff = diffOverride ?? botDifficulty;
      const sid = ++sessionIdRef.current;
      const sh: [number, number] = shields ?? [rosterA[0]?.fighter.shields ?? 1, rosterB[0]?.fighter.shields ?? 1];
      const teamA = rosterA.map((r) => r.fighter);
      const teamB = rosterB.map((r) => r.fighter);
      clientRef.current?.dispose();
      const client = createLiveBattleClient();
      clientRef.current = client;
      busyStepRef.current = false;
      queuedCmdRef.current = null;
      completedNotifiedRef.current = false;
      telemetrySentRef.current = false;
      setQueuedLabel(null);
      setChargeMult(1);
      setMinigame(null);
      setLiveReplay(null);
      setSettingsOpen(false);
      prevReadyRef.current = [false, false, false];
      const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const useCd = !skipCountdown && !reduceMotion;
      setLiveRunning(false);
      setLiveRunId(sid);
      if (useCd) {
        setLiveSnap(null);
        setLiveHistory([]);
        setCountdown('3');
      }

      const poolsA = aiGuessPool?.fighters ?? [];
      const weightsA = aiGuessPool?.weights ?? poolsA.map(() => 1);
      const assumedA = rosterA.map((r) => r.standard ?? r.fighter);
      const hasHidden = assumedA.length > 0 || poolsA.length > 0;
      void client
        .init({
          teamA,
          teamB,
          shields: sh,
          buffMode,
          seed: Math.floor(Math.random() * 1e9),
          difficulty: diff,
          iters: BOT_DIFFICULTY_ITERS[diff],
          ...(hasHidden
            ? {
                hidden: {
                  pools: [[], poolsA] as [Fighter[], Fighter[]],
                  weights: [[], weightsA] as [number[], number[]],
                  assumed: [[], assumedA] as [Fighter[], Fighter[]],
                  ...(openMovesets ? { openMovesets: true } : {}),
                },
              }
            : {}),
        })
        .then(({ snapshot, usingWasm }) => {
          if (sessionIdRef.current !== sid) return;
          setLiveUsingWasm(usingWasm);
          setLiveSnap(snapshot);
          setLiveHistory([snapshot.frame]);
          if (!useCd) {
            setCountdown(null);
            lastTickRef.current = performance.now();
            setLiveRunning(true);
          }
        })
        .catch(() => {});
    },
    [rosterA, rosterB, shields, buffMode, aiGuessPool, openMovesets, botDifficulty],
  );

  // 3 - 2 - 1 - GO! authentic Pokémon GO launch cadence (with crisp audio ticks)
  useEffect(() => {
    if (mode !== 'play' || !countdown) return;
    playBattleSfx(countdown === 'GO!' ? 'go' : 'countdown', sfxOn);
    const seq: ('3' | '2' | '1' | 'GO!')[] = ['3', '2', '1', 'GO!'];
    const idxNow = seq.indexOf(countdown);
    const delay = countdown === 'GO!' ? 480 : 620;
    const id = window.setTimeout(() => {
      if (idxNow < seq.length - 1) {
        setCountdown(seq[idxNow + 1]!);
      } else {
        setCountdown(null);
        lastTickRef.current = performance.now();
        setLiveRunning(true);
      }
    }, delay);
    return () => window.clearTimeout(id);
  }, [mode, countdown, liveRunId, sfxOn]);

  useEffect(() => {
    if (prevSigRef.current !== battleSig) {
      prevSigRef.current = battleSig;
      setPlaying(false);
      setLiveReplay(null);
      if (mode === 'play' && liveSnapRef.current) {
        startLive();
      }
    }
  }, [battleSig, mode, startLive]);

  const openPlayLobby = useCallback(() => {
    sessionIdRef.current++;
    setPlaying(false);
    setLiveReplay(null);
    setLiveRunning(false);
    setCountdown(null);
    setMinigame(null);
    setSettingsOpen(false);
    clientRef.current?.dispose();
    clientRef.current = null;
    setLiveSnap(null);
    setLiveHistory([]);
    setMode('play');
  }, []);

  const launchPlay = useCallback(
    (openFs = false, diffOverride?: BotDifficulty) => {
      setPlaying(false);
      setLiveReplay(null);
      setMode('play');
      if (openFs) enterFullscreen();
      startLive(false, diffOverride);
    },
    [enterFullscreen, startLive],
  );

  const selectBotDifficulty = useCallback(
    (id: BotDifficulty, forceRestart = false) => {
      const changed = id !== botDifficulty;
      setBotDifficulty(id);
      setSavedBotDifficulty(id);
      if (mode === 'play' && (forceRestart || ((liveSnapRef.current || countdown) && (changed || liveSnapRef.current?.finished)))) {
        startLive(false, id);
      }
    },
    [botDifficulty, mode, countdown, startLive],
  );

  const exitPlayMode = useCallback(() => {
    sessionIdRef.current++;
    setPlaying(false);
    setLiveReplay(null);
    setLiveRunning(false);
    setCountdown(null);
    setMinigame(null);
    setSettingsOpen(false);
    clientRef.current?.dispose();
    clientRef.current = null;
    setLiveSnap(null);
    setLiveHistory([]);
    setMode('auto');
  }, []);

  // Review a finished human-vs-AI battle inside the standard Auto scrubber
  const openLiveReplay = useCallback(() => {
    if (!liveSnap || !liveHistory.length) return;
    const completed: LiveCompletedBattle = {
      winner: liveSnap.winner,
      frames: liveHistory,
      events: liveSnap.events,
      clock: liveSnap.frame.clock ?? liveSnap.frame.turn,
      difficulty: botDifficulty,
    };
    setLiveReplay(completed);
    setLiveReplayIdx(0);
    setLiveRunning(false);
    setCountdown(null);
    setMinigame(null);
    setMode('auto');
    setPlaying(true);
  }, [liveSnap, liveHistory, botDifficulty]);

  const inPlayLobby = mode === 'play' && !liveSnap && !countdown;
  const inLiveMatch = mode === 'play' && !inPlayLobby;

  // Active frames (Auto uses either a reviewed live match or the simulated `frames`)
  const activeFrames = liveReplay ? liveReplay.frames : frames;
  const activeFrameIdx = liveReplay ? liveReplayIdx : frameIdx;
  const setActiveFrameIdx = useCallback(
    (next: number) => {
      if (liveReplay) setLiveReplayIdx(next);
      else onFrameChange(next);
    },
    [liveReplay, onFrameChange],
  );

  const safeIdx = Math.max(0, Math.min(activeFrames.length - 1, activeFrameIdx));
  const frame: TeamBattleFrame | undefined = mode === 'play' ? (liveSnap?.frame ?? frames[0]) : activeFrames[safeIdx];
  const isEnd = mode === 'play' ? !!liveSnap?.finished : safeIdx >= activeFrames.length - 1 && activeFrames.length > 1;
  const chargedThrown = useMemo(
    () => activeFrames.slice(0, safeIdx + 1).reduce((n, f) => n + f.actions.filter((a) => a.kind === 'charged').length, 0),
    [activeFrames, safeIdx],
  );
  const activeWinner = mode === 'play' ? (liveSnap?.winner ?? null) : liveReplay ? liveReplay.winner : winner;
  const effectiveFormat: LiveBattleFormat = battleFormat ?? (rosterA.length === 1 && rosterB.length === 1 ? '1v1' : '3v3');
  const logFrames = mode === 'play' ? liveHistory : activeFrames;
  const battleLog = useMemo(
    () =>
      formatBattleLog({
        league,
        format: effectiveFormat,
        difficulty: liveReplay ? (liveReplay.difficulty ?? botDifficulty) : mode === 'play' ? botDifficulty : 'legend',
        mode: mode === 'play' || liveReplay ? 'play' : 'auto',
        rosterA,
        rosterB,
        frames: logFrames,
        winner: activeWinner,
        moveLabel,
        lang,
      }),
    [league, effectiveFormat, botDifficulty, mode, liveReplay, rosterA, rosterB, logFrames, activeWinner, moveLabel, lang],
  );
  const copyBattleLog = useCallback(() => {
    if (!battleLog.text) return;
    void navigator.clipboard
      ?.writeText(battleLog.text)
      .then(() => {
        setLogCopied(true);
        window.setTimeout(() => setLogCopied(false), 1800);
      })
      .catch(() => {});
  }, [battleLog.text]);

  // Fire Web Audio cues when a frame advances
  const triggerFrameAudio = useCallback(
    (fr: TeamBattleFrame, endNow: boolean, win: 0 | 1 | null) => {
      if (!sfxOn) return;
      let playedCharged = false;
      let playedBuff = false;
      for (const a of fr.actions) {
        if (a.kind === 'switch') playBattleSfx('switch', sfxOn);
        else if (a.kind === 'form') playBattleSfx('form', sfxOn);
        else if (a.kind === 'charged') {
          playedCharged = true;
          if (a.shielded) playBattleSfx('shield', sfxOn);
          else playBattleSfx(a.effTag === 'super' ? 'charged_super' : a.effTag === 'resisted' ? 'charged_resisted' : 'charged_neutral', sfxOn);
          if (a.buffs?.length && !playedBuff) {
            playedBuff = true;
            const b = a.buffs[0]!;
            const positive = (b.side === a.side ? b.atk + b.def : -(b.atk + b.def)) > 0;
            setTimeout(() => playBattleSfx(positive ? 'buff_up' : 'buff_down', sfxOn), 110);
          }
        } else if (a.kind === 'fainted') {
          playBattleSfx('ko', sfxOn);
        }
      }
      const fast = fr.actions.find((a) => a.kind === 'fast');
      if (fast && fast.kind === 'fast') {
        const sfx = fast.effTag === 'super' ? 'fast_super' : fast.effTag === 'resisted' ? 'fast_resisted' : 'fast_neutral';
        if (playedCharged) {
          // Sneak or completing fast move during a Charged Move: play staggered right after the Charged impact!
          setTimeout(() => playBattleSfx(sfx, sfxOn), 420);
        } else {
          playBattleSfx(sfx, sfxOn);
        }
      }
      if (endNow) {
        setTimeout(() => playBattleSfx(win === 0 ? 'win' : win === 1 ? 'lose' : 'draw', sfxOn), 220);
      }
    },
    [sfxOn],
  );

  // Notify parent & optionally send anonymous Human-vs-Bot telemetry once when a live match finishes
  useEffect(() => {
    if (mode !== 'play' || !liveSnap?.finished) return;
    if (!completedNotifiedRef.current && onLiveComplete) {
      completedNotifiedRef.current = true;
      onLiveComplete({
        winner: liveSnap.winner,
        frames: liveHistory,
        events: liveSnap.events,
        clock: liveSnap.frame.clock ?? liveSnap.frame.turn,
      });
    }
    if (telemetryOn && !telemetrySentRef.current) {
      telemetrySentRef.current = true;
      const startSh: [number, number] = shields ?? [rosterA[0]?.fighter.shields ?? 1, rosterB[0]?.fighter.shields ?? 1];
      reportPvpBotMatch({
        league,
        format: effectiveFormat,
        difficulty: botDifficulty,
        teamA: rosterA.map((r) => r.speciesId),
        teamB: rosterB.map((r) => r.speciesId),
        winner: liveSnap.winner,
        turns: Math.max(1, liveSnap.frame.turn),
        shieldsUsedA: Math.max(0, Math.min(2, startSh[0] - (liveSnap.frame.shields[0] ?? 0))),
        shieldsUsedB: Math.max(0, Math.min(2, startSh[1] - (liveSnap.frame.shields[1] ?? 0))),
        usedWasm: liveUsingWasm,
        hiddenInfo: !!(rosterA.some((r) => r.standard) || (aiGuessPool?.fighters.length && rosterA.length === 3 && rosterB.length === 3)),
        coachMode,
        log: compactTelemetryLog(battleLog.text),
      });
    }
  }, [mode, liveSnap, liveHistory, onLiveComplete, telemetryOn, shields, rosterA, rosterB, effectiveFormat, league, botDifficulty, liveUsingWasm, aiGuessPool, coachMode, battleLog.text]);

  // Apply a live snapshot safely and append to live replay history (skipping empty same-turn shield-prompt pauses)
  const commitLiveSnap = useCallback(
    (next: LiveBattleSnapshot, checkReady = true) => {
      setLiveSnap(next);
      setLiveHistory((prev) => {
        const prevLast = prev[prev.length - 1];
        if (
          prevLast &&
          prevLast.turn === next.frame.turn &&
          prevLast.clock === next.frame.clock &&
          next.frame.actions.length === 0
        ) {
          return prev;
        }
        return [...prev, next.frame];
      });
      triggerFrameAudio(next.frame, next.finished, next.winner);
      if (checkReady && sfxOn) {
        const actA = rosterA[next.frame.active[0]]?.fighter;
        if (actA) {
          actA.charged.forEach((m, ci) => {
            const isReady = next.frame.energy[0] >= m.energy;
            if (isReady && !prevReadyRef.current[ci]) playBattleSfx('ready', sfxOn);
            prevReadyRef.current[ci] = isReady;
          });
        }
      }
    },
    [rosterA, sfxOn, triggerFrameAudio],
  );

  // Answer incoming shield prompt
  const answerShield = useCallback(
    (use: boolean) => {
      const client = clientRef.current;
      const sid = sessionIdRef.current;
      if (!client || busyStepRef.current) return;
      busyStepRef.current = true;
      void client
        .answerShield(use)
        .then((next) => {
          busyStepRef.current = false;
          if (sessionIdRef.current !== sid) return;
          if (next.finished || next.pendingSwitch) {
            queuedCmdRef.current = null;
            setQueuedLabel(null);
          }
          lastTickRef.current = performance.now();
          commitLiveSnap(next, false);
        })
        .catch(() => {
          busyStepRef.current = false;
        });
    },
    [commitLiveSnap],
  );

  // Optional 4-second authentic shield timer (when enabled in settings)
  useEffect(() => {
    if (mode !== 'play' || !liveSnap?.pendingShield || !shieldTimerOn) {
      setShieldCountdown(4);
      return;
    }
    setShieldCountdown(4);
    const id = window.setInterval(() => {
      setShieldCountdown((c) => {
        if (c <= 1) {
          window.clearInterval(id);
          answerShield(false);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, liveSnap?.pendingShield, shieldTimerOn, answerShield]);

  // Complete 18-type Charged Move bubble minigame and queue the move at its achieved charge rating
  const minigameRef = useRef<ActiveMinigame | null>(null);
  minigameRef.current = minigame;
  const finishMinigame = useCallback((mult: ChargeMult) => {
    const mg = minigameRef.current;
    if (!mg) return;
    setMinigame(null);
    queuedCmdRef.current = { kind: 'charged', index: mg.moveIndex, ...(mult < 1 ? { chargeMult: mult } : {}) };
    setQueuedLabel(mult < 1 ? `${mg.label} ${Math.round(mult * 100)}%` : mg.label);
    lastTickRef.current = performance.now();
    setLiveRunning(true);
  }, []);

  // Auto-play timer
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    if (mode !== 'auto' || !playing || activeFrames.length <= 1) return;
    if (safeIdx >= activeFrames.length - 1) {
      setPlaying(false);
      return;
    }
    const cur = activeFrames[safeIdx];
    const hasDramatic = cur?.actions.some((a) => a.kind === 'charged' || a.kind === 'fainted' || a.kind === 'switch');
    const baseMs = hasDramatic ? 900 : 500;
    const delay = Math.max(85, Math.round(baseMs / speed));
    timerRef.current = window.setTimeout(() => {
      const next = safeIdx + 1;
      setActiveFrameIdx(next);
      const nextFrame = activeFrames[next];
      if (nextFrame) triggerFrameAudio(nextFrame, next >= activeFrames.length - 1, activeWinner);
      if (next >= activeFrames.length - 1) setPlaying(false);
    }, delay);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [mode, playing, safeIdx, speed, activeFrames, setActiveFrameIdx, triggerFrameAudio, activeWinner]);

  // Interactive Player-vs-AI 0.5 s turn loop (non-blocking Worker)
  useEffect(() => {
    if (
      mode !== 'play' ||
      !liveRunning ||
      countdown !== null ||
      minigame !== null ||
      !liveSnap ||
      liveSnap.finished ||
      liveSnap.pendingShield ||
      liveSnap.pendingSwitch
    ) {
      return;
    }
    const prevActions = liveSnap.frame.actions;
    const hadCharged = prevActions.some((a) => a.kind === 'charged');
    const hadSwitchOrKo = prevActions.some((a) => a.kind === 'switch' || a.kind === 'fainted');
    // Authentic Pokémon GO live cadence: exact 500 ms per 0.5 s turn (never faster than 1×),
    // with generous readable beats after Charged Moves (2150 ms so move name, shield & any staggered sneak are clear)
    // and switches/KOs (950 ms).
    const baseMs = hadCharged ? 2150 : hadSwitchOrKo ? 950 : 500;
    const interval = speed < 1 ? Math.round(baseMs / speed) : baseMs;
    const since = performance.now() - lastTickRef.current;
    const delay = since <= 2 * interval ? Math.max(0, interval - since) : interval;
    const sid = sessionIdRef.current;

    const id = window.setTimeout(() => {
      const client = clientRef.current;
      if (!client || busyStepRef.current) return;
      busyStepRef.current = true;
      lastTickRef.current = performance.now();
      const queued = queuedCmdRef.current;
      const hold = !!queued && queued.kind !== 'fast' && liveSnap.playerBusy;
      if (!hold) {
        queuedCmdRef.current = null;
        setQueuedLabel(null);
      }
      const idle = autoTap ? ({ kind: 'fast' } as const) : ({ kind: 'idle' } as const);
      const cmd = hold ? idle : queued ?? idle;
      // Reset single-shot undercharge once a charged move is actually fired (fixes sticky undercharge bug)
      if (!hold && cmd.kind === 'charged' && chargeMult < 1) {
        setChargeMult(1);
      }
      void client
        .step(cmd)
        .then((next) => {
          busyStepRef.current = false;
          if (sessionIdRef.current !== sid) return;
          if (hold && (next.finished || next.pendingSwitch || next.frame.active[0] !== liveSnap.frame.active[0])) {
            queuedCmdRef.current = null;
            setQueuedLabel(null);
          }
          commitLiveSnap(next, true);
        })
        .catch(() => {
          busyStepRef.current = false;
        });
    }, delay);
    return () => window.clearTimeout(id);
  }, [mode, liveRunning, countdown, minigame, liveSnap, autoTap, speed, chargeMult, commitLiveSnap]);

  // Trigger a visual tap ripple at the pointer location
  const spawnRipple = useCallback((clientX: number, clientY: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const id = ++rippleIdRef.current;
    setRipples((prev) => [...prev.slice(-4), { id, x, y }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 420);
  }, []);

  // Safe current active fighters & moves (defined before keyboard handler so shortcuts can read them)
  const slotA = frame?.active[0] ?? 0;
  const slotB = frame?.active[1] ?? 0;
  const metaA = rosterA[slotA] ?? rosterA[0];
  const metaB = rosterB[slotB] ?? rosterB[0];
  const formA = frame?.forms[0];
  const formB = frame?.forms[1];
  const activeMovesA: { fast: BattleMove; charged: BattleMove[] } | undefined = metaA
    ? formA && metaA.fighter.forms?.[formA]
      ? metaA.fighter.forms[formA]!
      : metaA.fighter
    : undefined;
  const activeMovesB: { fast: BattleMove; charged: BattleMove[] } | undefined = metaB
    ? formB && metaB.fighter.forms?.[formB]
      ? metaB.fighter.forms[formB]!
      : metaB.fighter
    : undefined;

  const handlePlayToggle = useCallback(() => {
    if (mode === 'play') {
      if (countdown) {
        setCountdown(null);
        lastTickRef.current = performance.now();
        setLiveRunning(true);
        return;
      }
      setLiveRunning((r) => !r);
      return;
    }
    if (safeIdx >= activeFrames.length - 1) {
      setActiveFrameIdx(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  }, [mode, countdown, safeIdx, activeFrames.length, setActiveFrameIdx]);

  const handleReplay = useCallback(() => {
    if (mode === 'play') {
      startLive();
      return;
    }
    setActiveFrameIdx(0);
    setPlaying(true);
  }, [mode, startLive, setActiveFrameIdx]);

  const handleStep = useCallback(
    (delta: number) => {
      if (mode === 'play') return;
      setPlaying(false);
      const next = Math.max(0, Math.min(activeFrames.length - 1, safeIdx + delta));
      setActiveFrameIdx(next);
      if (activeFrames[next]) triggerFrameAudio(activeFrames[next]!, next >= activeFrames.length - 1, activeWinner);
    },
    [mode, activeFrames, safeIdx, setActiveFrameIdx, triggerFrameAudio, activeWinner],
  );

  const queueCharged = useCallback(
    (ci: number, label: string, moveType: PokemonType) => {
      if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield || liveSnap.pendingSwitch || minigame) return;
      if (countdown) {
        setCountdown(null);
      }
      if (bubbleGameOn) {
        setLiveRunning(false);
        setMinigame({ moveIndex: ci, label, type: moveType });
        return;
      }
      queuedCmdRef.current = { kind: 'charged', index: ci, ...(chargeMult < 1 ? { chargeMult } : {}) };
      setQueuedLabel(chargeMult < 1 ? `${label} ${Math.round(chargeMult * 100)}%` : label);
      if (!liveRunning) setLiveRunning(true);
    },
    [mode, liveSnap, minigame, countdown, bubbleGameOn, chargeMult, liveRunning],
  );

  const queueSwitch = useCallback(
    (toIdx: number, label: string) => {
      if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield || minigame) return;
      if (liveSnap.pendingSwitch) {
        const client = clientRef.current;
        const sid = sessionIdRef.current;
        if (!client || busyStepRef.current) return;
        busyStepRef.current = true;
        void client
          .chooseSwitch(toIdx)
          .then((next) => {
            busyStepRef.current = false;
            if (sessionIdRef.current !== sid) return;
            lastTickRef.current = performance.now();
            commitLiveSnap(next, false);
            playBattleSfx('switch', sfxOn);
          })
          .catch(() => {
            busyStepRef.current = false;
          });
        return;
      }
      if (!frame || frame.switchCd[0] > 0 || toIdx === slotA || (frame.roster[0][toIdx]?.hp ?? 0) <= 0) return;
      queuedCmdRef.current = { kind: 'switch', toIndex: toIdx };
      setQueuedLabel(label);
    },
    [mode, liveSnap, minigame, frame, slotA, commitLiveSnap, sfxOn],
  );

  const registerFastTap = useCallback(
    (clientX?: number, clientY?: number) => {
      if (settingsOpen) setSettingsOpen(false);
      if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield || liveSnap.pendingSwitch || minigame) return;
      if (clientX !== undefined && clientY !== undefined && stageRef.current) {
        spawnRipple(clientX, clientY, stageRef.current);
      }
      if (countdown) {
        setCountdown(null);
        lastTickRef.current = performance.now();
        setLiveRunning(true);
        return;
      }
      if (!queuedCmdRef.current) queuedCmdRef.current = { kind: 'fast' };
      if (!liveRunning) setLiveRunning(true);
    },
    [settingsOpen, mode, liveSnap, minigame, countdown, liveRunning, spawnRipple],
  );

  const handleStageTap = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      registerFastTap(ev.clientX, ev.clientY);
    },
    [registerFastTap],
  );

  const handleOrbPress = useCallback(
    (ci: number, label: string, moveType: PokemonType, ready: boolean, ev?: React.MouseEvent | React.PointerEvent) => {
      if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield || liveSnap.pendingSwitch || minigame) return;
      if (ev && (ev.clientX || ev.clientY) && stageRef.current) {
        spawnRipple(ev.clientX, ev.clientY, stageRef.current);
      }
      if (ready) {
        queueCharged(ci, label, moveType);
      } else {
        registerFastTap();
      }
    },
    [mode, liveSnap, minigame, spawnRipple, queueCharged, registerFastTap],
  );

  const cancelQueued = useCallback(() => {
    queuedCmdRef.current = null;
    setQueuedLabel(null);
  }, []);

  // Desktop keyboard shortcuts (active in fullscreen or whenever arena is focused)
  const benchSlots = useMemo(() => {
    if (!frame) return [];
    return rosterA
      .map((rm, rIdx) => ({ rm, rIdx, snap: frame.roster[0][rIdx] }))
      .filter((x) => x.rIdx !== slotA);
  }, [frame, rosterA, slotA]);

  const onKeyAction = useCallback(
    (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Escape') {
        if (settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (fullscreen) {
          e.preventDefault();
          exitFullscreen();
          return;
        }
      }
      if (e.code === 'KeyF' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (fullscreen) exitFullscreen();
        else enterFullscreen();
        return;
      }
      if (mode === 'play' && liveSnap) {
        if (liveSnap.pendingShield) {
          if (e.code === 'KeyS' || e.code === 'Enter') {
            e.preventDefault();
            answerShield(true);
          } else if (e.code === 'KeyN' || e.code === 'Space') {
            e.preventDefault();
            answerShield(false);
          }
          return;
        }
        if (liveSnap.pendingSwitch) {
          const aliveBench = benchSlots.filter((b) => (b.snap?.hp ?? 0) > 0);
          if ((e.code === 'Digit1' || e.code === 'KeyQ') && aliveBench[0]) {
            e.preventDefault();
            queueSwitch(aliveBench[0].rIdx, aliveBench[0].rm.shortName ?? aliveBench[0].rm.name);
          } else if ((e.code === 'Digit2' || e.code === 'KeyE') && aliveBench[1]) {
            e.preventDefault();
            queueSwitch(aliveBench[1].rIdx, aliveBench[1].rm.shortName ?? aliveBench[1].rm.name);
          }
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          if (!autoTap) {
            if (!queuedCmdRef.current) queuedCmdRef.current = { kind: 'fast' };
            if (!liveRunning) setLiveRunning(true);
          } else {
            handlePlayToggle();
          }
          return;
        }
        if (activeMovesA && frame) {
          const ci = e.code === 'Digit1' ? 0 : e.code === 'Digit2' ? 1 : e.code === 'Digit3' ? 2 : -1;
          if (ci >= 0 && activeMovesA.charged[ci] && frame.energy[0] >= activeMovesA.charged[ci]!.energy) {
            e.preventDefault();
            const m = activeMovesA.charged[ci]!;
            queueCharged(ci, moveLabel(0, slotA, m.id), m.type);
            return;
          }
        }
        if (e.code === 'KeyQ' && benchSlots[0]) {
          e.preventDefault();
          queueSwitch(benchSlots[0].rIdx, benchSlots[0].rm.shortName ?? benchSlots[0].rm.name);
          return;
        }
        if (e.code === 'KeyE' && benchSlots[1]) {
          e.preventDefault();
          queueSwitch(benchSlots[1].rIdx, benchSlots[1].rm.shortName ?? benchSlots[1].rm.name);
          return;
        }
      } else {
        if (e.code === 'Space') {
          e.preventDefault();
          handlePlayToggle();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          handleStep(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          handleStep(1);
        }
      }
    },
    [
      fullscreen,
      settingsOpen,
      exitFullscreen,
      enterFullscreen,
      mode,
      liveSnap,
      answerShield,
      benchSlots,
      queueSwitch,
      autoTap,
      liveRunning,
      handlePlayToggle,
      activeMovesA,
      frame,
      queueCharged,
      moveLabel,
      slotA,
      handleStep,
    ],
  );

  // Global keyboard listener while in fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    window.addEventListener('keydown', onKeyAction);
    return () => window.removeEventListener('keydown', onKeyAction);
  }, [fullscreen, onKeyAction]);

  if (!frame || !metaA || !metaB || !activeMovesA || !activeMovesB) return null;

  const isTeam = rosterA.length > 1 || rosterB.length > 1;
  const hpPctA = Math.max(0, Math.min(100, (100 * frame.hp[0]) / Math.max(1, frame.hpMax[0])));
  const hpPctB = Math.max(0, Math.min(100, (100 * frame.hp[1]) / Math.max(1, frame.hpMax[1])));
  const clockTicks = frame.clock ?? frame.turn;
  const clockRemSec = Math.max(0, Math.ceil((MAX_BATTLE_TURNS - clockTicks) / 2));
  const clockPctLeft = Math.max(0, Math.min(1, (MAX_BATTLE_TURNS - clockTicks) / MAX_BATTLE_TURNS));
  const clockUrgent = clockRemSec <= 30;

  // Derive per-frame animations without breaking idle breathing
  const actions: TeamFrameAction[] = frame.actions;
  const chargedAct = actions.find((a) => a.kind === 'charged');
  const switchActs = actions.filter((a): a is Extract<TeamFrameAction, { kind: 'switch' }> => a.kind === 'switch');
  const switchAct = switchActs[0];
  const shake = !!chargedAct && chargedAct.kind === 'charged' && !chargedAct.shielded && frame.turn > 0;
  const shieldTarget: 0 | 1 | null =
    chargedAct && chargedAct.kind === 'charged' && chargedAct.shielded ? ((1 - chargedAct.side) as 0 | 1) : null;
  const vfxTarget: { side: 0 | 1; type: PokemonType; shielded: boolean } | null =
    chargedAct && chargedAct.kind === 'charged'
      ? { side: (1 - chargedAct.side) as 0 | 1, type: chargedAct.moveType, shielded: chargedAct.shielded }
      : null;
  const fastHitOn = (targetSide: 0 | 1): { type: PokemonType; effTag?: string; sneak?: boolean } | null => {
    const opp = (1 - targetSide) as 0 | 1;
    const hit = actions.find((a) => a.kind === 'fast' && a.side === opp);
    return hit && hit.kind === 'fast' ? { type: hit.moveType, effTag: hit.effTag, sneak: hit.sneak } : null;
  };
  const fastBySide = (side: 0 | 1): Extract<TeamFrameAction, { kind: 'fast' }> | null => {
    const hit = actions.find((a): a is Extract<TeamFrameAction, { kind: 'fast' }> => a.kind === 'fast' && a.side === side);
    return hit ?? null;
  };
  const fastActA = fastBySide(0);
  const fastActB = fastBySide(1);
  const fastVfxA = fastHitOn(0);
  const fastVfxB = fastHitOn(1);
  const fastDelayed = !!chargedAct;
  const switchedInA = actions.some((a) => a.kind === 'switch' && a.side === 0);
  const switchedInB = actions.some((a) => a.kind === 'switch' && a.side === 1);
  const formChangedA = actions.some((a) => a.kind === 'form' && a.side === 0);
  const formChangedB = actions.some((a) => a.kind === 'form' && a.side === 1);
  const gulpFire = actions.find((a): a is Extract<TeamFrameAction, { kind: 'form' }> => a.kind === 'form' && !!a.damage);
  const variantA = battleFormVariant(metaA.variant, formA);
  const variantB = battleFormVariant(metaB.variant, formB);

  const actionAnimClass = (side: 0 | 1): string => {
    if (frame.hp[side] <= 0) return 'pvp-faint';
    const opp = (1 - side) as 0 | 1;
    if (actions.some((a) => a.kind === 'switch' && a.side === side)) return 'pvp-enter';
    if (actions.some((a) => a.kind === 'form' && a.side === side)) return 'pvp-form-morph';
    if (actions.some((a) => a.kind === 'charged' && a.side === side)) return side === 0 ? 'pvp-charge-a' : 'pvp-charge-b';
    if (actions.some((a) => a.kind === 'charged' && a.side === opp && !a.shielded)) return side === 0 ? 'pvp-hit-a' : 'pvp-hit-b';
    if (actions.some((a) => a.kind === 'fast' && a.side === side)) return side === 0 ? 'pvp-lunge-a' : 'pvp-lunge-b';
    if (actions.some((a) => a.kind === 'fast' && a.side === opp)) return side === 0 ? 'pvp-hit-a' : 'pvp-hit-b';
    if (frame.busy[side] > 0) return 'pvp-casting';
    return '';
  };

  const animA = actionAnimClass(0);
  const animB = actionAnimClass(1);
  if (lastAnimTurnRef.current !== frame.turn) {
    lastAnimTurnRef.current = frame.turn;
    if (animA && animA !== 'pvp-faint' && animA !== 'pvp-casting') animSeqRef.current[0]++;
    if (animB && animB !== 'pvp-faint' && animB !== 'pvp-casting') animSeqRef.current[1]++;
  }

  // Authentic top event banner text + rich Charged Move callout (type icon + move name + shield badge so shielded moves are always crystal clear!)
  let eventBanner: string | null = null;
  let chargedBannerMeta: { type: PokemonType; shielded: boolean; absorbed?: boolean } | null = null;
  if (mode === 'play' && liveSnap?.pendingShield) {
    eventBanner = lang === 'fr' ? 'Une attaque arrive !' : 'Attack incoming!';
  } else if (chargedAct && chargedAct.kind === 'charged') {
    const who = chargedAct.side === 0 ? metaA.shortName ?? metaA.name : metaB.shortName ?? metaB.name;
    const mv = moveLabel(chargedAct.side, chargedAct.side === 0 ? slotA : slotB, chargedAct.move);
    eventBanner = lang === 'fr' ? `${who} a utilisé ${mv} !` : `${who} used ${mv}!`;
    chargedBannerMeta = { type: chargedAct.moveType, shielded: chargedAct.shielded, absorbed: chargedAct.absorbed };
  } else if (switchActs.length > 1) {
    const whoA = metaA.shortName ?? metaA.name;
    const whoB = metaB.shortName ?? metaB.name;
    eventBanner = lang === 'fr' ? `Vas-y, ${whoA} ! · ${whoB} entre !` : `Go, ${whoA}! · ${whoB} enters!`;
  } else if (switchAct) {
    const who = switchAct.side === 0 ? metaA.shortName ?? metaA.name : metaB.shortName ?? metaB.name;
    eventBanner = lang === 'fr' ? `Vas-y, ${who} !` : `Go, ${who}!`;
  }

  // Floating combat texts right above each Pokémon's HP bar
  const floats: FloatingTag[] = [];
  let offA = 0;
  let offB = 0;
  const pushFloat = (side: 0 | 1, text: string, tone: FloatingTag['tone'], key: string, delayed = false, long = false) => {
    const offset = side === 0 ? offA++ : offB++;
    floats.push({ id: `${frame.turn}-${key}`, side, text, tone, offset, ...(delayed ? { delayed: true } : {}), ...(long ? { long: true } : {}) });
  };
  actions.forEach((a, k) => {
    if (a.kind === 'charged') {
      const tgt = (1 - a.side) as 0 | 1;
      const mvName = moveLabel(a.side, a.side === 0 ? slotA : slotB, a.move);
      if (a.caught) pushFloat(tgt, 'CATCH !', 'cmp', `cat-${k}`, false, true);
      if (a.cmp) pushFloat(a.side, 'CMP !', 'cmp', `cmp-${k}`, false, true);
      if (a.absorbed) {
        pushFloat(tgt, lang === 'fr' ? `DÉGUISEMENT · ${mvName}` : `DISGUISE · ${mvName}`, 'shield', `abs-${k}`, false, true);
      } else if (a.shielded) {
        pushFloat(tgt, lang === 'fr' ? 'BLOQUÉE !' : 'BLOCKED!', 'shield', `sh-${k}`, false, true);
        if (hasDisguise(frame.forms[tgt])) pushFloat(tgt, lang === 'fr' ? 'DÉGUISEMENT GARDÉ' : 'DISGUISE KEPT', 'shield', `dk-${k}`, false, true);
      } else {
        if (a.effTag === 'super') pushFloat(tgt, lang === 'fr' ? 'SUPER EFFICACE !' : 'SUPER EFFECTIVE!', 'super', `cse-${k}`, false, true);
        else if (a.effTag === 'resisted') pushFloat(tgt, lang === 'fr' ? 'PAS TRÈS EFFICACE…' : 'NOT VERY EFFECTIVE…', 'resisted', `cr-${k}`, false, true);
        const ucTag = a.chargeMult && a.chargeMult < 0.99 ? ` (${Math.round(a.chargeMult * 100)}%)` : '';
        pushFloat(tgt, `${mvName} −${a.damage}${ucTag}`, 'dmg', `cd-${k}`, false, true);
      }
      if (a.buffs) {
        a.buffs.forEach((b, bi) => {
          const parts: string[] = [];
          if (b.atk) parts.push(`${t.stat_atk} ${b.atk > 0 ? `+${b.atk}` : b.atk}`);
          if (b.def) parts.push(`${t.stat_def} ${b.def > 0 ? `+${b.def}` : b.def}`);
          const pos = b.atk + b.def > 0;
          pushFloat(b.side, `${parts.join(' ')} ${pos ? '▲' : '▼'}`, pos ? 'buff' : 'debuff', `bf-${k}-${bi}`, false, true);
        });
      }
    } else if (a.kind === 'fast') {
      const tgt = (1 - a.side) as 0 | 1;
      const isThroughCharged = !!chargedAct;
      if (isThroughCharged) {
        const fmName = moveLabel(a.side, a.side === 0 ? slotA : slotB, a.move);
        pushFloat(a.side, a.sneak ? `SNEAK ! (${fmName})` : `+1 ${fmName}`, a.sneak ? 'cmp' : 'meta', `snk-${k}`, true);
      }
      if (a.effTag === 'super') pushFloat(tgt, lang === 'fr' ? 'SUPER EFFICACE !' : 'SUPER EFFECTIVE!', 'super', `fse-${k}`, isThroughCharged);
      else if (a.effTag === 'resisted') pushFloat(tgt, lang === 'fr' ? 'PAS TRÈS EFFICACE…' : 'NOT VERY EFFECTIVE…', 'resisted', `fr-${k}`, isThroughCharged);
      if (mode === 'auto' || coachMode) {
        pushFloat(tgt, `−${a.damage}`, 'dmg', `fd-${k}`, isThroughCharged);
      }
    } else if (a.kind === 'form') {
      if (a.to !== 'mimikyu_busted') {
        const txt = formChangeText(a.from, a.to, lang);
        pushFloat(a.side, `${txt} !`, 'cmp', `fm-${k}`);
      }
      if (a.damage) pushFloat((1 - a.side) as 0 | 1, `−${a.damage}`, 'dmg', `gm-${k}`);
    }
  });

  const showEnemyEnergy = mode === 'auto' || coachMode;
  const zeroTurnWindow =
    mode === 'play' && isTeam && !!chargedAct && !liveSnap?.pendingShield && frame.hp[0] > 0 && frame.hp[1] > 0 && frame.switchCd[0] === 0;

  const stagePulseClass = shake
    ? frame.turn % 2 === 0
      ? 'pvp-stage-shake'
      : 'pvp-stage-shake-alt'
    : chargedAct && frame.turn > 0
      ? frame.turn % 2 === 0
        ? 'pvp-stage-charge-zoom'
        : 'pvp-stage-charge-zoom-alt'
      : '';

  // Render the authentic 1:1 Pokémon GO stage (reused inline and in fullscreen; never remounted on turn changes!)
  const stageNode = (
    <div
      ref={stageRef}
      data-league={league}
      onPointerDown={handleStageTap}
      className={`pvp-stage ${stagePulseClass} ${mode === 'play' ? 'cursor-pointer' : ''} relative flex flex-col justify-between ${
        fullscreen ? 'min-h-0 flex-1 px-3 pb-4 pt-3' : 'min-h-[372px] px-2.5 pb-3 pt-2.5 sm:min-h-[430px] sm:px-4 sm:pb-3.5 sm:pt-3'
      }`}
    >
      {/* Official Pokémon GO Stadium Layers: Sky Clouds, Master Stars, Floodlight Beams, Park Treeline & 3D Perspective GBL Pitch */}
      <div
        className="pogo-sky-clouds"
        style={{ backgroundImage: `url(${POGO_CLOUDS_URL})` }}
        aria-hidden="true"
      />
      {league === 'master' && (
        <div
          className="pogo-sky-stars"
          style={{ backgroundImage: `url(${POGO_STARS_URL})` }}
          aria-hidden="true"
        />
      )}
      <div className="pogo-stadium-beams" aria-hidden="true" />
      <div
        className="pogo-park-horizon"
        style={{ backgroundImage: `url(${POGO_PARKSCENE_BG_URL})` }}
        aria-hidden="true"
      />
      <div className="pogo-turf-floor" aria-hidden="true" />
      <div className="pogo-pitch-scene" aria-hidden="true">
        <div className="pogo-pitch-plane">
          <svg className="h-full w-full" viewBox="0 0 600 600" preserveAspectRatio="xMidYMid meet">
            {/* Outer court touchlines & glowing corner L-brackets */}
            <rect x="64" y="56" width="472" height="440" rx="8" fill="none" stroke="white" strokeOpacity="0.34" strokeWidth="4" />
            <path d="M84 82 L126 82 M84 82 L84 124" stroke="white" strokeOpacity="0.62" strokeWidth="5" strokeLinecap="round" />
            <path d="M516 82 L474 82 M516 82 L516 124" stroke="white" strokeOpacity="0.62" strokeWidth="5" strokeLinecap="round" />
            <path d="M84 470 L126 470 M84 470 L84 428" stroke="white" strokeOpacity="0.56" strokeWidth="5" strokeLinecap="round" />
            <path d="M516 470 L474 470 M516 470 L516 428" stroke="white" strokeOpacity="0.56" strokeWidth="5" strokeLinecap="round" />
            {/* Halfway line split around the center Poké Ball circle */}
            <line x1="64" y1="276" x2="184" y2="276" stroke="white" strokeOpacity="0.32" strokeWidth="4" />
            <line x1="416" y1="276" x2="536" y2="276" stroke="white" strokeOpacity="0.32" strokeWidth="4" />
            {/* True circular Poké Ball center arena emblem */}
            <circle cx="300" cy="276" r="116" fill="none" stroke="white" strokeOpacity="0.34" strokeWidth="4.5" />
            <line x1="184" y1="276" x2="262" y2="276" stroke="white" strokeOpacity="0.36" strokeWidth="4.5" />
            <line x1="338" y1="276" x2="416" y2="276" stroke="white" strokeOpacity="0.36" strokeWidth="4.5" />
            <circle cx="300" cy="276" r="38" fill="none" stroke="white" strokeOpacity="0.42" strokeWidth="4.5" />
            <circle cx="300" cy="276" r="14" fill="white" fillOpacity="0.22" stroke="white" strokeOpacity="0.45" strokeWidth="3" />
          </svg>
        </div>
      </div>

      {/* Charged Move dramatic spotlight vignette surge */}
      {chargedAct && chargedAct.kind === 'charged' && frame.turn > 0 && (
        <div
          key={`cspot-${frame.turn}-${chargedAct.side}`}
          className="pogo-charged-backdrop"
          style={{ ['--move-color' as string]: TYPE_COLORS[chargedAct.moveType] ?? '#38bdf8' }}
          aria-hidden="true"
        />
      )}

      {/* Tap concentric white ripples */}
      {ripples.map((r) => (
        <span key={r.id} className="pogo-tap-ripple z-20" style={{ left: r.x, top: r.y }} aria-hidden="true" />
      ))}

      {/* TOP HUD — 1:1 Pokémon GO GBL Header (Type Medallions above, 2-row Frosted Cards Name+PC / Poké Balls+Shields, Center Clock) */}
      <div className="relative z-20" onPointerDown={(e) => e.stopPropagation()}>
        {/* Top micro-row: bordered type medallions directly above left & right cards, clock + fullscreen center */}
        <div className="mb-1 flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1">
            {metaA.fighter.types.map((ty) => (
              <PvpTypeIcon key={ty} type={ty} size={fullscreen ? 18 : 16} />
            ))}
            {metaA.shadow && <ShadowIcon size={15} />}
          </div>

          <div className="flex items-center gap-1.5">
            <div
              className={`tnum inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold shadow-xs ring-1 ${
                clockUrgent ? 'bg-rose-600/90 text-white ring-rose-200/75' : 'bg-slate-950/55 text-white ring-white/25'
              }`}
              title={`T${frame.turn} · ${(clockTicks / 2).toLocaleString(lang, { minimumFractionDigits: 1 })} s`}
            >
              <ClockRing pctLeft={clockPctLeft} urgent={clockUrgent} size={13} />
              <span>{formatClock(clockTicks)}</span>
            </div>
            <button
              type="button"
              onClick={() => (fullscreen ? exitFullscreen() : enterFullscreen())}
              className="pvp-press inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/55 text-white ring-1 ring-white/25 hover:bg-slate-950/80"
              title={fullscreen ? (lang === 'fr' ? 'Réduire (Échap)' : 'Minimize (Esc)') : (lang === 'fr' ? 'Plein écran (F)' : 'Fullscreen (F)')}
              aria-label={fullscreen ? (lang === 'fr' ? 'Quitter plein écran' : 'Exit fullscreen') : (lang === 'fr' ? 'Plein écran' : 'Fullscreen')}
            >
              <FullscreenIcon exit={fullscreen} size={13} />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {metaB.shadow && <ShadowIcon size={15} />}
            {metaB.fighter.types.map((ty) => (
              <PvpTypeIcon key={ty} type={ty} size={fullscreen ? 18 : 16} />
            ))}
          </div>
        </div>

        {/* Pure 2-row Frosted Pokémon GO Trainer Cards (Name + PC / Poké Balls + Shields) */}
        <div className="grid grid-cols-2 items-start gap-2.5 sm:gap-5">
          <PogoTrainerCard
            align="left"
            name={metaA.shortName ?? metaA.name}
            cp={metaA.fighter.cp}
            shields={frame.shields[0]}
            roster={isTeam ? frame.roster[0] : [{ hp: frame.hp[0], hpMax: frame.hpMax[0] }]}
            activeSlot={slotA}
            lang={lang}
          />
          <PogoTrainerCard
            align="right"
            name={metaB.shortName ?? metaB.name}
            cp={metaB.fighter.cp}
            shields={frame.shields[1]}
            roster={isTeam ? frame.roster[1] : [{ hp: frame.hp[1], hpMax: frame.hpMax[1] }]}
            activeSlot={slotB}
            lang={lang}
          />
        </div>

        {/* Sub-HUD row: Top-left Flee button + Buff/Form badges + Top-right Bot level / Settings + Coach Enemy Energy */}
        <div className="mt-1.5 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(inLiveMatch || fullscreen) && (
              <button
                type="button"
                onClick={() => {
                  if (inLiveMatch) openPlayLobby();
                  else exitFullscreen();
                }}
                title={inLiveMatch ? (lang === 'fr' ? 'Quitter le combat' : 'Leave battle') : (lang === 'fr' ? 'Quitter le plein écran' : 'Exit fullscreen')}
                aria-label={inLiveMatch ? (lang === 'fr' ? 'Quitter le combat' : 'Leave battle') : (lang === 'fr' ? 'Quitter le plein écran' : 'Exit fullscreen')}
                className="pvp-press inline-flex h-8 w-8 items-center justify-center rounded-full"
              >
                <FleeIcon size={30} />
              </button>
            )}
            <StatusChips atkStage={frame.atkStage[0]} defStage={frame.defStage[0]} form={formState(frame.forms[0], lang)} />
          </div>

          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap items-center justify-end gap-1">
              <StatusChips atkStage={frame.atkStage[1]} defStage={frame.defStage[1]} form={formState(frame.forms[1], lang)} />
              {inLiveMatch && (
                <div className="relative flex items-center gap-1">
                  {fullscreen && (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen((v) => !v)}
                      className="pvp-press inline-flex h-8 items-center gap-1 rounded-full bg-slate-950/55 px-2.5 text-[10px] font-extrabold text-white/95 ring-1 ring-white/25 hover:bg-slate-950/75"
                      title={lang === 'fr' ? 'Changer le niveau du bot ou les réglages' : 'Change bot level or battle settings'}
                    >
                      <span>Bot · {botTierLabel}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSettingsOpen((v) => !v)}
                    aria-expanded={settingsOpen}
                    aria-label={lang === 'fr' ? 'Réglages du combat' : 'Battle settings'}
                    className={`pvp-press inline-flex h-8 w-8 items-center justify-center rounded-full ring-1 transition ${
                      settingsOpen ? 'bg-white text-slate-900 ring-white' : 'bg-slate-950/55 text-white ring-white/25 hover:bg-slate-950/75'
                    }`}
                  >
                    <GearIcon size={15} />
                  </button>
                  {settingsOpen && (
                    <div
                      className={`absolute right-0 top-10 z-40 w-60 overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-slate-950/94 p-2.5 text-xs text-white shadow-2xl backdrop-blur-md ${
                        fullscreen ? 'max-h-[70dvh]' : 'max-h-[275px] sm:max-h-[320px]'
                      }`}
                    >
                      <p className="mb-2 text-[11px] font-extrabold text-white/75">
                        {lang === 'fr' ? 'Réglages du combat' : 'Battle settings'}
                      </p>
                      <div className="mb-2.5 border-b border-white/10 pb-2.5">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-white/75">
                          <span>{lang === 'fr' ? 'Niveau du bot' : 'Bot level'}</span>
                          <span className="text-[10px] font-bold text-emerald-300">
                            {BOT_TIERS.find((x) => x.id === botDifficulty)?.sub}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {BOT_TIERS.map((tier) => (
                            <button
                              key={tier.id}
                              type="button"
                              aria-pressed={botDifficulty === tier.id}
                              onClick={() => selectBotDifficulty(tier.id)}
                              className={`rounded-lg py-1 text-[11px] font-bold transition ${
                                botDifficulty === tier.id ? 'bg-emerald-400 text-slate-950' : 'bg-white/10 text-white/80 hover:bg-white/20'
                              }`}
                            >
                              {tier.label}
                            </button>
                          ))}
                        </div>
                        <p className="mt-1 text-[10px] text-white/55">
                          {lang === 'fr' ? 'Relance le combat au tour 0' : 'Restarts the match from turn 0'}
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <ToggleRow
                          label={lang === 'fr' ? 'Attaques immédiates auto' : 'Auto-tap fast moves'}
                          checked={autoTap}
                          onChange={setAutoTap}
                        />
                        <ToggleRow
                          label={lang === 'fr' ? 'Mode Coach (énergie adverse)' : 'Coach mode (enemy energy)'}
                          checked={coachMode}
                          onChange={setCoachMode}
                        />
                        <ToggleRow
                          label={lang === 'fr' ? 'Mini-jeu bulles (chargées)' : 'Bubble minigame (charged)'}
                          checked={bubbleGameOn}
                          onChange={setBubbleGameOn}
                        />
                        <ToggleRow
                          label={lang === 'fr' ? 'Chrono bouclier (4 s)' : 'Shield timer (4 s)'}
                          checked={shieldTimerOn}
                          onChange={setShieldTimerOn}
                        />
                        <ToggleRow
                          label={lang === 'fr' ? 'Effets sonores' : 'Sound effects'}
                          checked={sfxOn}
                          onChange={setSfxOn}
                        />
                        <ToggleRow
                          label={lang === 'fr' ? 'Partager mes matchs IA (anonyme)' : 'Share AI matches (anonymous)'}
                          checked={telemetryOn}
                          onChange={(on) => {
                            setTelemetryOn(on);
                            setSavedBotTelemetry(on);
                          }}
                        />
                      </div>
                      {!bubbleGameOn && (
                        <div className="mt-2.5 border-t border-white/10 pt-2">
                          <div className="mb-1 flex items-center justify-between text-[11px] text-white/75">
                            <span>{lang === 'fr' ? 'Prochaine chargée' : 'Next charged move'}</span>
                            <span className="tnum font-bold text-amber-300">{Math.round(chargeMult * 100)}%</span>
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {([1, 0.75, 0.5, 0.25] as const).map((cm) => (
                              <button
                                key={cm}
                                type="button"
                                onClick={() => setChargeMult(cm)}
                                className={`tnum rounded-lg py-1 text-[11px] font-bold transition ${
                                  chargeMult === cm ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-white/80 hover:bg-white/20'
                                }`}
                              >
                                {Math.round(cm * 100)}%
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {(liveUsingWasm || botDifficulty === 'rival') && (
                        <p className="mt-2 border-t border-white/10 pt-1.5 text-[10px] text-emerald-300/90">
                          {lang === 'fr'
                            ? `IA ${botDifficulty === 'legend' ? 'Légende' : botDifficulty === 'veteran' ? 'Vétéran' : 'Rival'} active (Worker dédié)`
                            : `${botDifficulty === 'legend' ? 'Legend' : botDifficulty === 'veteran' ? 'Veteran' : 'Rival'} AI active (dedicated Worker)`}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Coach Enemy Energy HUD — ALWAYS visible in 3v3 & 1v1 Play when Coach is ON! */}
            {mode === 'play' && coachMode && (
              <div className="rounded-xl bg-slate-950/65 px-2 py-1.5 text-right ring-1 ring-sky-300/35 backdrop-blur-xs">
                <div className="tnum text-[10px] font-extrabold text-sky-200">
                  {frame.energy[1]} E · ×{frame.fastHits[1]} {lang === 'fr' ? 'imm.' : 'fast'}
                </div>
                <div className="mt-1 flex items-center justify-end gap-1.5">
                  {activeMovesB.charged.map((m) => {
                    const pct = Math.min(100, Math.round((100 * frame.energy[1]) / Math.max(1, m.energy)));
                    const ready = frame.energy[1] >= m.energy;
                    return (
                      <div key={m.id} className="flex items-center gap-1 text-[10px]">
                        <PvpTypeIcon type={m.type} size={13} />
                        <div className="w-12">
                          <div className="truncate text-[9px] font-bold text-white/90">{moveLabel(1, slotB, m.id)}</div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                            <div
                              className="h-full transition-[width] duration-150"
                              style={{ width: `${pct}%`, background: ready ? '#facc15' : TYPE_COLORS[m.type] ?? '#38bdf8' }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Authentic Pokémon GO Event Text Banner ("Vas-y, Giratina !", "Une attaque arrive !", "… a utilisé …") */}
        {eventBanner && (
          <div className="pointer-events-none mt-0.5 flex justify-center">
            <span
              key={`ev-${frame.turn}-${eventBanner}`}
              className={`pvp-callout inline-flex items-center gap-1.5 text-center font-black tracking-tight text-white ${
                chargedBannerMeta
                  ? 'rounded-full bg-slate-950/76 px-3.5 py-1 text-xs shadow-md ring-1 ring-white/30 backdrop-blur-[3px] sm:text-sm'
                  : 'px-2 py-0.5 text-sm drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)] sm:text-base'
              }`}
            >
              {chargedBannerMeta && <PvpTypeIcon type={chargedBannerMeta.type} size={16} />}
              <span>{eventBanner}</span>
              {chargedBannerMeta?.shielded && (
                <span className="rounded-full bg-pink-500/90 px-1.5 py-px text-[10px] font-black uppercase text-white">
                  {lang === 'fr' ? 'Bouclier' : 'Shielded'}
                </span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* CENTER STAGE — Perspective 3D Battle Field (Opponent Mid-Right on Turf, Player Fore-Left) + Right Bench Switch Stack */}
      <div className={`pvp-battlefield relative z-10 my-auto flex w-full flex-1 items-center ${fullscreen ? 'min-h-[300px]' : 'min-h-[208px] sm:min-h-[246px]'}`}>
        {/* Directional Attack Projectiles Layer (Fast Moves, Sneaks, Charged Surges & Cramorant Gulp Missile) */}
        <div className="pointer-events-none absolute inset-0 z-15 overflow-hidden" aria-hidden="true">
          {chargedAct && chargedAct.kind === 'charged' && (
            <AttackProjectileVfx key={`cproj-${frame.turn}-${chargedAct.side}`} from={chargedAct.side} type={chargedAct.moveType} variant="charged" />
          )}
          {fastActA && (
            <AttackProjectileVfx key={`fproj-a-${frame.turn}`} from={0} type={fastActA.moveType} variant={fastDelayed ? 'delayed' : 'fast'} />
          )}
          {fastActB && (
            <AttackProjectileVfx key={`fproj-b-${frame.turn}`} from={1} type={fastActB.moveType} variant={fastDelayed ? 'delayed' : 'fast'} />
          )}
          {gulpFire && (
            <AttackProjectileVfx
              key={`gulp-${frame.turn}-${gulpFire.side}`}
              from={gulpFire.side}
              type={gulpFire.from === 'cramorant_gorging' ? 'electric' : 'water'}
              variant="delayed"
            />
          )}
        </div>

        {/* Opponent (Midground Right, grounded on the 3D turf, with 1:1 Pokémon GO floating HP bar right above!) */}
        <div
          className={`absolute flex flex-col items-center ${
            fullscreen ? 'right-[12%] top-[23%] sm:right-[14%] sm:top-[24%]' : 'right-[11%] top-[18%] sm:right-[16%] sm:top-[16%]'
          }`}
        >
          {/* Floating rectangular Pokémon GO HP bar + combat callouts right above opponent */}
          <div className="relative mb-1.5 flex flex-col items-center">
            <FloatingLayer tags={floats.filter((f) => f.side === 1)} />
            <div className={`pogo-hp-shell relative overflow-hidden rounded-[2px] ${fullscreen ? 'h-2.5 w-28 sm:w-32' : 'h-2 w-24 sm:h-2.5 sm:w-28'}`}>
              <div className="pvp-hp-trail absolute left-0 top-0 h-full bg-white/85" style={{ width: `${hpPctB}%` }} />
              <div className="pvp-hp-actual absolute left-0 top-0 h-full" style={{ width: `${hpPctB}%`, backgroundColor: hpColor(hpPctB) }} />
            </div>
            {frame.turn > 0 && frame.hp[1] > 0 && (
              <FastCadencePips
                turns={activeMovesB.fast.turns}
                busy={frame.busy[1]}
                type={activeMovesB.fast.type}
                hitTurn={fastActB ? frame.turn : null}
                delayed={fastDelayed}
                widthClass={fullscreen ? 'w-28 sm:w-32' : 'w-24 sm:w-28'}
              />
            )}
            {(mode === 'auto' || coachMode) && (
              <span className="tnum mt-0.5 text-[10px] font-extrabold text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                {frame.hp[1]}/{frame.hpMax[1]}
              </span>
            )}
          </div>

          <div className="relative flex items-center justify-center">
            {/* 2-layer grounded contact + ambient shadow on the pitch */}
            <div
              className={`pointer-events-none absolute -bottom-2 ${
                fullscreen ? 'h-6 w-28 sm:w-32' : 'h-4 w-20 sm:w-26'
              }`}
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.28) 44%, transparent 74%)',
              }}
              aria-hidden="true"
            />
            {frame.busy[1] > 0 && frame.hp[1] > 0 && (
              <div
                className={`pointer-events-none absolute -bottom-2.5 ${fullscreen ? 'h-7 w-32' : 'h-5 w-24 sm:w-28'}`}
                style={{
                  borderRadius: '50%',
                  background: `radial-gradient(ellipse at center, color-mix(in srgb, ${TYPE_COLORS[activeMovesB.fast.type] ?? '#ffffff'} 42%, transparent) 0%, transparent 70%)`,
                }}
                aria-hidden="true"
              />
            )}
            {metaB.shadow && frame.hp[1] > 0 && (
              <div
                className={`pvp-shadow-aura pointer-events-none absolute rounded-full ${fullscreen ? 'h-32 w-32' : 'h-22 w-22 sm:h-28 sm:w-28'}`}
                style={{
                  background:
                    'radial-gradient(circle at 50% 44%, rgb(168 85 247 / 0.68) 0%, rgb(107 33 168 / 0.36) 52%, transparent 74%)',
                }}
                aria-hidden="true"
              />
            )}
            <div key={`b-${slotB}`} className={frame.hp[1] > 0 ? 'pvp-fighter-idle-b' : ''}>
              <div
                key={animB && animB !== 'pvp-casting' ? `ba-${animSeqRef.current[1]}` : 'ba-0'}
                className={animB}
                style={animB === 'pvp-casting' ? ({ ['--cast-glow' as string]: TYPE_COLORS[activeMovesB.fast.type] ?? '#ffffff' } as React.CSSProperties) : undefined}
              >
                {variantB ? (
                  <Sprite
                    idx={idx}
                    variant={variantB}
                    size={144}
                    fluid
                    className={`drop-shadow-[0_10px_18px_rgba(0,0,0,0.52)] ${
                      fullscreen ? 'h-32 w-32 sm:h-40 sm:w-40' : 'h-22 w-22 sm:h-30 sm:w-30'
                    }`}
                  />
                ) : (
                  <div className="h-22 w-22 rounded-full bg-white/15" />
                )}
              </div>
            </div>
            {switchedInB && <SwitchFlashVfx key={`sw-b-${frame.turn}`} />}
            {formChangedB && <FormChangeVfx key={`fmvfx-b-${frame.turn}`} />}
            {fastDelayed && fastActB && <SneakPulseVfx key={`snk-b-${frame.turn}`} type={fastActB.moveType} />}
            {fastVfxB && <FastHitVfx key={`fvfx-b-${frame.turn}`} type={fastVfxB.type} delayed={fastDelayed} />}
            {vfxTarget?.side === 1 && <ChargedVfx key={`vfx-b-${frame.turn}`} type={vfxTarget.type} />}
            {shieldTarget === 1 && <ShieldDome key={`sh-b-${frame.turn}`} />}
          </div>
        </div>

        {/* Player (Foreground Bottom-Left, over-the-shoulder scale, with 1:1 Pokémon GO floating HP bar right above!) */}
        <div
          className={`absolute flex flex-col items-center ${
            fullscreen ? 'bottom-[5%] left-[7%] sm:bottom-[6%] sm:left-[9%]' : 'bottom-[2%] left-[8%] sm:bottom-[3%] sm:left-[14%]'
          }`}
        >
          {/* Floating rectangular Pokémon GO HP bar + combat callouts right above player */}
          <div className="relative mb-1 flex flex-col items-center">
            <FloatingLayer tags={floats.filter((f) => f.side === 0)} />
            <div className={`pogo-hp-shell relative overflow-hidden rounded-[2px] ${fullscreen ? 'h-2.5 w-32 sm:w-36' : 'h-2.5 w-24 sm:h-2.5 sm:w-32'}`}>
              <div className="pvp-hp-trail absolute left-0 top-0 h-full bg-white/85" style={{ width: `${hpPctA}%` }} />
              <div className="pvp-hp-actual absolute left-0 top-0 h-full" style={{ width: `${hpPctA}%`, backgroundColor: hpColor(hpPctA) }} />
            </div>
            {frame.turn > 0 && frame.hp[0] > 0 && (
              <FastCadencePips
                turns={activeMovesA.fast.turns}
                busy={frame.busy[0]}
                type={activeMovesA.fast.type}
                hitTurn={fastActA ? frame.turn : null}
                delayed={fastDelayed}
                widthClass={fullscreen ? 'w-32 sm:w-36' : 'w-24 sm:w-32'}
              />
            )}
            <span className="tnum mt-0.5 text-[10px] font-extrabold text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              {frame.hp[0]}/{frame.hpMax[0]}
            </span>
          </div>

          <div className="relative flex items-center justify-center">
            {/* 2-layer grounded contact + ambient shadow directly under player's feet */}
            <div
              className={`pointer-events-none absolute -bottom-2 ${
                fullscreen ? 'h-7 w-32 sm:w-36' : 'h-5 w-24 sm:w-30'
              }`}
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.28) 44%, transparent 74%)',
              }}
              aria-hidden="true"
            />
            {frame.busy[0] > 0 && frame.hp[0] > 0 && (
              <div
                className={`pointer-events-none absolute -bottom-2.5 ${fullscreen ? 'h-8 w-36' : 'h-6 w-28 sm:w-32'}`}
                style={{
                  borderRadius: '50%',
                  background: `radial-gradient(ellipse at center, color-mix(in srgb, ${TYPE_COLORS[activeMovesA.fast.type] ?? '#ffffff'} 45%, transparent) 0%, transparent 70%)`,
                }}
                aria-hidden="true"
              />
            )}
            {metaA.shadow && frame.hp[0] > 0 && (
              <div
                className={`pvp-shadow-aura pointer-events-none absolute rounded-full ${fullscreen ? 'h-40 w-40' : 'h-26 w-26 sm:h-34 sm:w-34'}`}
                style={{
                  background:
                    'radial-gradient(circle at 50% 44%, rgb(168 85 247 / 0.68) 0%, rgb(107 33 168 / 0.36) 52%, transparent 74%)',
                }}
                aria-hidden="true"
              />
            )}
            <div key={`a-${slotA}`} className={frame.hp[0] > 0 ? 'pvp-fighter-idle' : ''}>
              <div
                key={animA && animA !== 'pvp-casting' ? `aa-${animSeqRef.current[0]}` : 'aa-0'}
                className={animA}
                style={animA === 'pvp-casting' ? ({ ['--cast-glow' as string]: TYPE_COLORS[activeMovesA.fast.type] ?? '#ffffff' } as React.CSSProperties) : undefined}
              >
                <div className="scale-x-[-1]">
                  {variantA ? (
                    <Sprite
                      idx={idx}
                      variant={variantA}
                      size={176}
                      fluid
                      className={`drop-shadow-[0_14px_20px_rgba(0,0,0,0.55)] ${
                        fullscreen ? 'h-38 w-38 sm:h-46 sm:w-46' : 'h-26 w-26 sm:h-34 sm:w-34'
                      }`}
                    />
                  ) : (
                    <div className="h-26 w-26 rounded-full bg-white/15" />
                  )}
                </div>
              </div>
            </div>
            {switchedInA && <SwitchFlashVfx key={`sw-a-${frame.turn}`} />}
            {formChangedA && <FormChangeVfx key={`fmvfx-a-${frame.turn}`} />}
            {fastDelayed && fastActA && <SneakPulseVfx key={`snk-a-${frame.turn}`} type={fastActA.moveType} />}
            {fastVfxA && <FastHitVfx key={`fvfx-a-${frame.turn}`} type={fastVfxA.type} delayed={fastDelayed} />}
            {vfxTarget?.side === 0 && <ChargedVfx key={`vfx-a-${frame.turn}`} type={vfxTarget.type} />}
            {shieldTarget === 0 && <ShieldDome key={`sh-a-${frame.turn}`} />}
          </div>
        </div>

        {/* RIGHT EDGE BENCH SWITCH STACK (Authentic Pokémon GO stacked bench tiles with radial 45s cooldown!) */}
        {inLiveMatch && isTeam && (
          <div
            className="absolute bottom-3 right-1.5 z-20 flex flex-col gap-2"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {benchSlots.map(({ rm, rIdx, snap }, bPos) => {
              const alive = (snap?.hp ?? 0) > 0;
              if (!alive) return null;
              const locked = !liveSnap?.pendingSwitch && frame.switchCd[0] > 0;
              const cdFrac = locked ? Math.max(0, Math.min(1, frame.switchCd[0] / SWITCH_COOLDOWN_TURNS)) : 0;
              const cdSec = Math.ceil(frame.switchCd[0] / 2);
              const hpPct = snap ? Math.round((100 * snap.hp) / Math.max(1, snap.hpMax)) : 0;
              const isQueued = queuedLabel === (rm.shortName ?? rm.name);
              return (
                <button
                  key={rIdx}
                  type="button"
                  disabled={locked}
                  onClick={() => queueSwitch(rIdx, rm.shortName ?? rm.name)}
                  aria-label={`${t.battle_switch_to} ${rm.name}`}
                  className={`pvp-press pvp-hover-lift relative flex flex-col items-center overflow-hidden rounded-xl px-1.5 py-1.5 shadow-lg ring-1 backdrop-blur-[3px] ${
                    fullscreen ? 'w-[70px]' : 'w-[58px] sm:w-[66px]'
                  } ${
                    isQueued
                      ? 'bg-amber-400/30 ring-2 ring-amber-300'
                      : zeroTurnWindow && !locked
                        ? 'bg-emerald-950/65 ring-2 ring-emerald-300'
                        : locked
                          ? 'bg-slate-950/58 ring-white/25'
                          : 'bg-slate-950/52 ring-white/65 hover:bg-slate-900/75'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-0.5">
                    <kbd className="pvp-kbd items-center justify-center rounded bg-white/15 px-1 text-[8px] font-extrabold text-white/90">
                      {bPos === 0 ? 'Q' : 'E'}
                    </kbd>
                    <span className="inline-flex items-center gap-0.5">
                      {rm.shadow && <ShadowIcon size={10} />}
                      <span
                        className="h-2 w-2 rounded-full ring-1 ring-white/70"
                        style={{ backgroundColor: TYPE_COLORS[rm.fighter.types[0] ?? 'normal'] ?? '#64748b' }}
                        aria-hidden="true"
                      />
                    </span>
                    <span className="tnum ml-auto text-[9px] font-extrabold leading-none text-white drop-shadow">
                      {rm.fighter.cp ?? ''}
                    </span>
                  </div>
                  {rm.variant && (
                    <Sprite
                      idx={idx}
                      variant={battleFormVariant(rm.variant, snap?.form) ?? rm.variant}
                      size={44}
                      fluid
                      className={fullscreen ? 'my-0.5 h-11 w-11' : 'my-0.5 h-9 w-9 sm:h-10 sm:w-10'}
                    />
                  )}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/60 ring-1 ring-white/35">
                    <div className="h-full" style={{ width: `${hpPct}%`, backgroundColor: hpColor(hpPct) }} />
                  </div>
                  {/* Authentic Pokémon GO radial sweep cooldown overlay */}
                  {locked && (
                    <div
                      className="pointer-events-none absolute inset-0 flex items-center justify-center"
                      style={{
                        background: `conic-gradient(rgb(15 23 42 / 0.74) ${Math.round(cdFrac * 360)}deg, transparent 0deg)`,
                      }}
                    >
                      <span className="tnum rounded-full bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-black text-white">
                        {cdSec}s
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Auto mode: clean single CTA to watch the max-level AI vs AI simulation */}
        {mode === 'auto' && !playing && safeIdx === 0 && activeFrames.length > 1 && (
          <div
            className="absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={handlePlayToggle}
              className="pvp-press inline-flex min-h-10 items-center gap-2 rounded-full bg-slate-950/78 px-5 py-2 text-xs font-extrabold text-white shadow-xl ring-1 ring-white/45 backdrop-blur-xs hover:bg-slate-950/92 sm:text-sm"
            >
              <span aria-hidden="true">▶</span>
              <span>{t.battle_watch_auto}</span>
            </button>
            {!liveReplay && (
              <span className="rounded-full bg-slate-950/60 px-2.5 py-0.5 text-[10px] font-bold text-white/80 backdrop-blur-xs">
                {lang === 'fr' ? 'IA Légende vs IA Légende' : 'Legend AI vs Legend AI'}
              </span>
            )}
          </div>
        )}

        {/* Play mode lobby: pick bot difficulty clearly before launching the interactive match */}
        {inPlayLobby && (
          <div
            className="absolute inset-0 z-25 flex items-center justify-center p-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-[320px] rounded-2xl border border-white/20 bg-slate-950/88 p-4 text-center text-white shadow-[0_20px_48px_rgba(0,0,0,0.65)] backdrop-blur-md">
              <p className="text-sm font-black tracking-tight">
                {lang === 'fr' ? 'Jouer contre l’IA' : 'Play vs AI'}
              </p>
              <p className="mt-0.5 text-[11px] text-white/70">
                {lang === 'fr' ? 'Choisis le niveau du bot adverse' : 'Pick the opponent bot level'}
              </p>
              <div
                className="mt-3 grid grid-cols-3 gap-1.5"
                role="group"
                aria-label={lang === 'fr' ? 'Niveau du bot' : 'Bot level'}
              >
                {BOT_TIERS.map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={botDifficulty === tier.id}
                    onClick={() => selectBotDifficulty(tier.id)}
                    className={`pvp-press flex flex-col items-center rounded-xl px-2 py-2 transition ${
                      botDifficulty === tier.id
                        ? 'bg-emerald-400 text-slate-950 shadow-md ring-2 ring-white/80'
                        : 'bg-white/10 text-white/85 ring-1 ring-white/15 hover:bg-white/18'
                    }`}
                  >
                    <span className="text-xs font-extrabold">{tier.label}</span>
                    <span className={`text-[9px] font-semibold ${botDifficulty === tier.id ? 'text-slate-900/80' : 'text-white/60'}`}>
                      {tier.sub}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 min-h-[28px] text-[10.5px] leading-snug text-white/75">
                {BOT_TIERS.find((x) => x.id === botDifficulty)?.desc}
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {fullscreen ? (
                  <button
                    type="button"
                    onClick={() => launchPlay(false)}
                    className="pvp-press inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full bg-emerald-400 px-5 text-xs font-black uppercase tracking-wide text-slate-950 shadow-lg ring-1 ring-white/70 hover:bg-emerald-300"
                  >
                    <span aria-hidden="true">▶</span>
                    <span>{lang === 'fr' ? `Lancer vs ${botTierLabel}` : `Start vs ${botTierLabel}`}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => launchPlay(true)}
                      className="pvp-press inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-400 px-4 text-xs font-black text-slate-950 shadow-lg ring-1 ring-white/70 hover:bg-emerald-300"
                    >
                      <FullscreenIcon size={13} />
                      <span>{lang === 'fr' ? 'Plein écran' : 'Fullscreen'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => launchPlay(false)}
                      className="pvp-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-white/14 px-4 text-xs font-extrabold text-white ring-1 ring-white/30 hover:bg-white/22"
                    >
                      <span aria-hidden="true">▶</span>
                      <span>{lang === 'fr' ? 'Jouer ici' : 'Play here'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM HUD — Authentic Pokémon GO Centered Circular Charged Move Orbs + Live Effectiveness */}
      <div className="relative z-20 mt-1 flex items-start justify-between gap-2">
        {/* In Auto mode (inline): show both sides' orbs cleanly; in Play / Fullscreen: center player orbs like the real game! */}
        <div
          className={`flex flex-1 items-start gap-3 sm:gap-4 ${
            mode === 'play' || fullscreen ? 'justify-center' : 'justify-start'
          }`}
        >
          {activeMovesA.charged.map((m, ci) => {
            const lbl = moveLabel(0, slotA, m.id);
            const ready = frame.energy[0] >= m.energy;
            const doubleReady = frame.energy[0] >= m.energy * 2;
            const fastLeft = ready
              ? 0
              : Math.ceil((m.energy - frame.energy[0]) / Math.max(1, activeMovesA.fast.energyGain));
            const eff = effectiveness(m.type, metaB.fighter.types);
            const effHint: 'super' | 'resisted' | null = eff > 1.01 ? 'super' : eff < 0.99 ? 'resisted' : null;
            return (
              <EnergyOrb
                key={`${slotA}-${m.id}`}
                move={m}
                label={lbl}
                energy={frame.energy[0]}
                fastLeft={fastLeft}
                ready={ready}
                doubleReady={doubleReady}
                effHint={effHint}
                lang={lang}
                large={fullscreen || mode === 'play'}
                showNumbers={mode === 'auto' || coachMode}
                interactive={inLiveMatch && !liveSnap?.finished && !minigame}
                queued={queuedLabel?.startsWith(lbl) ?? false}
                shortcut={inLiveMatch ? String(ci + 1) : undefined}
                onClick={(ev) => handleOrbPress(ci, lbl, m.type, ready, ev)}
              />
            );
          })}
        </div>

        {/* Auto-mode opponent orbs on the right (inline view) */}
        {mode === 'auto' && showEnemyEnergy && !fullscreen && (
          <div className="flex items-start gap-2">
            {activeMovesB.charged.map((m) => {
              const lbl = moveLabel(1, slotB, m.id);
              const ready = frame.energy[1] >= m.energy;
              const doubleReady = frame.energy[1] >= m.energy * 2;
              const fastLeft = ready
                ? 0
                : Math.ceil((m.energy - frame.energy[1]) / Math.max(1, activeMovesB.fast.energyGain));
              return (
                <EnergyOrb
                  key={`${slotB}-${m.id}`}
                  move={m}
                  label={lbl}
                  energy={frame.energy[1]}
                  fastLeft={fastLeft}
                  ready={ready}
                  doubleReady={doubleReady}
                  lang={lang}
                  compact
                  showNumbers
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Subtle queued move indicator (with remaining fast-move lock turns + 1-tap cancel) or tap hint in Play mode */}
      {inLiveMatch && (queuedLabel || (!autoTap && !liveSnap?.finished)) && (
        <div className="relative z-20 mt-1 flex justify-center gap-2 text-[11px]" onPointerDown={(e) => e.stopPropagation()}>
          {queuedLabel && (
            <button
              type="button"
              onClick={cancelQueued}
              className="pvp-press inline-flex items-center gap-1.5 rounded-full bg-amber-400/95 px-2.5 py-0.5 font-extrabold text-slate-950 shadow hover:bg-amber-300"
              title={lang === 'fr' ? 'Cliquer pour annuler l’ordre en attente' : 'Click to cancel queued order'}
            >
              <span>
                {queuedLabel}
                {frame.busy[0] > 0 ? (lang === 'fr' ? ` · dans ${frame.busy[0]} t` : ` · in ${frame.busy[0]}t`) : '…'}
              </span>
              <span aria-hidden="true" className="text-[10px] opacity-75">✕</span>
            </button>
          )}
          {!autoTap && !queuedLabel && (
            <span className="pointer-events-none rounded-full bg-slate-950/55 px-2.5 py-0.5 font-semibold text-white/80">
              {lang === 'fr' ? 'Tape l’écran ou la chargée pour attaquer' : 'Tap screen or charged orb to attack'}
            </span>
          )}
        </div>
      )}

      {/* 3 - 2 - 1 - GO! LAUNCH OVERLAY */}
      {mode === 'play' && countdown && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            setCountdown(null);
            lastTickRef.current = performance.now();
            setLiveRunning(true);
          }}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-slate-950/35 backdrop-blur-[1px]"
        >
          <span
            key={`${liveRunId}-${countdown}`}
            className="pogo-countdown-pop select-none text-7xl font-black tracking-tight text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.8)] sm:text-8xl"
          >
            {countdown}
          </span>
          <span className="rounded-full bg-slate-950/75 px-3 py-1 text-xs font-extrabold text-emerald-300 ring-1 ring-white/25 backdrop-blur-xs">
            {lang === 'fr' ? `vs IA · ${botTierLabel}` : `vs AI · ${botTierLabel}`}
          </span>
        </div>
      )}

      {/* OPTIONAL 18-TYPE POKÉMON GO CHARGED MOVE BUBBLE MINIGAME OVERLAY */}
      {mode === 'play' && minigame && (
        <ChargedMinigame
          moveType={minigame.type}
          moveLabel={minigame.label}
          lang={lang}
          sfxOn={sfxOn}
          onComplete={finishMinigame}
        />
      )}

      {/* AUTHENTIC POKÉMON GO PROTECT SHIELD PROMPT OVERLAY */}
      {mode === 'play' && liveSnap?.pendingShield && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pogo-danger-vignette absolute inset-0 z-30 flex flex-col items-center justify-center p-4 text-center backdrop-blur-[2px]"
          role="alertdialog"
          aria-label={t.battle_shield_prompt}
        >
          <p className="text-sm font-black uppercase tracking-wide text-pink-100 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] sm:text-base">
            {lang === 'fr' ? 'Une attaque arrive !' : 'Attack incoming!'}
          </p>
          <p className="mt-0.5 text-xs font-bold text-white/90 drop-shadow">
            {lang === 'fr' ? 'Utiliser un Bouclier Protecteur ?' : 'Use a Protect Shield?'}
          </p>
          {coachMode && (
            <p className="tnum mt-2 rounded-full bg-amber-400/25 px-3 py-0.5 text-[11px] font-extrabold text-amber-200 ring-1 ring-amber-300/50 backdrop-blur-xs">
              {moveLabel(1, slotB, liveSnap.pendingShield.moveId)} · {liveSnap.pendingShield.damage} {t.battle_damage}
              {liveSnap.pendingShield.damage >= frame.hp[0] ? ' (K.O. !)' : ''}
            </p>
          )}
          <div className="relative mt-5 flex items-center justify-center">
            <span
              className="pogo-shield-beacon pointer-events-none absolute h-28 w-28 rounded-full border-2 border-pink-300/75"
              aria-hidden="true"
            />
            {shieldTimerOn && (
              <svg
                className="pointer-events-none absolute h-32 w-32 -rotate-90"
                viewBox="0 0 120 120"
                aria-hidden="true"
              >
                <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="4.5" />
                <circle
                  cx="60"
                  cy="60"
                  r="54"
                  fill="none"
                  stroke="#f472b6"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 54}
                  strokeDashoffset={2 * Math.PI * 54 * (1 - Math.max(0, shieldCountdown) / 4)}
                  className="transition-[stroke-dashoffset] duration-300 ease-linear"
                />
              </svg>
            )}
            <button
              type="button"
              onClick={() => answerShield(true)}
              className="pvp-press pvp-hover-lift relative flex h-28 w-28 items-center justify-center rounded-full bg-slate-950/60 shadow-[0_0_32px_rgba(236,72,153,0.55)] ring-2 ring-pink-300/90 hover:bg-slate-900/75"
              aria-label={`${t.battle_use_shield} (${frame.shields[0]})`}
            >
              <ShieldHexIcon active size={72} />
              <span className="tnum absolute right-1 top-1 rounded-full bg-slate-950/90 px-1.5 py-0.5 text-xs font-black text-white ring-1 ring-white/45">
                ×{frame.shields[0]}
              </span>
              {shieldTimerOn && (
                <span className="tnum absolute left-1 top-1 rounded-full bg-pink-500 px-1.5 py-0.5 text-[11px] font-black text-white shadow">
                  {shieldCountdown}s
                </span>
              )}
              <kbd className="pvp-kbd absolute -bottom-2 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white ring-1 ring-white/35">
                S
              </kbd>
            </button>
          </div>
          <button
            type="button"
            onClick={() => answerShield(false)}
            className="pvp-press mt-6 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-slate-950/75 px-6 text-xs font-extrabold uppercase tracking-wide text-white ring-1 ring-white/35 backdrop-blur-xs hover:bg-slate-900/90"
          >
            <span>{lang === 'fr' ? 'Pas maintenant' : 'Not now'}</span>
            <kbd className="pvp-kbd rounded bg-white/15 px-1 text-[10px] font-bold text-white/85">N</kbd>
          </button>
        </div>
      )}

      {/* 1:1 POKÉMON GO FORCED SWITCH BOTTOM DRAWER ("Utiliser un nouveau Pokémon ?" + teal-bordered square cards) */}
      {mode === 'play' && liveSnap?.pendingSwitch && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 flex flex-col items-center justify-end bg-slate-950/32"
        >
          <div className="w-full max-w-[400px] rounded-t-2xl border-x border-t border-white/15 bg-[#1e2936]/95 px-4 pb-5 pt-3.5 text-center shadow-[0_-12px_36px_rgba(0,0,0,0.65)] backdrop-blur-md">
            <p className="text-sm font-extrabold tracking-tight text-white sm:text-base">
              {lang === 'fr' ? 'Utiliser un nouveau Pokémon ?' : t.battle_choose_next}
            </p>
            <div className="mt-3.5 flex flex-wrap justify-center gap-3.5">
              {rosterA.map((rm, rIdx) => {
                const snap = frame.roster[0][rIdx];
                if (!snap || snap.hp <= 0) return null;
                const liveVar = battleFormVariant(rm.variant, snap.form) ?? rm.variant;
                const fmBadge = formState(snap.form, lang);
                const hpPct = Math.round((100 * snap.hp) / Math.max(1, snap.hpMax));
                return (
                  <button
                    key={rIdx}
                    type="button"
                    onClick={() => queueSwitch(rIdx, rm.shortName ?? rm.name)}
                    className="pvp-press pvp-hover-lift relative flex w-[112px] flex-col items-center rounded-xl border-2 border-teal-300/65 bg-slate-900/85 px-2.5 pb-2 pt-1.5 shadow-lg hover:border-teal-200 hover:bg-slate-800/90"
                  >
                    <span className="tnum text-[11px] font-black leading-none text-white/95">
                      {lang === 'fr' ? `PC ${rm.fighter.cp ?? ''}` : `CP ${rm.fighter.cp ?? ''}`}
                    </span>
                    <div className="relative my-1 flex items-center justify-center">
                      {liveVar && <Sprite idx={idx} variant={liveVar} size={58} />}
                      {rm.shadow && (
                        <span className="absolute -bottom-0.5 -left-1">
                          <ShadowIcon size={16} />
                        </span>
                      )}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-black/70 ring-1 ring-white/30">
                      <div
                        className="h-full"
                        style={{
                          width: `${hpPct}%`,
                          backgroundColor: hpColor(hpPct),
                        }}
                      />
                    </div>
                    <span className="mt-1 w-full truncate text-[10px] font-bold text-white/90">
                      {rm.shortName ?? rm.name}
                    </span>
                    {fmBadge ? (
                      <span className={`mt-0.5 rounded-full px-1.5 py-px text-[8px] font-extrabold ring-1 ${FORM_TONE[fmBadge.tone]}`}>
                        {fmBadge.label}
                      </span>
                    ) : (
                      <span className="tnum text-[9px] font-semibold text-white/65">
                        {snap.hp}/{snap.hpMax} · {snap.energy} E
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* AUTHENTIC POKÉMON GO END VERDICT OVERLAY ("GAGNÉ !" + sunburst + post-match summary + mint-green pill CTA) */}
      {isEnd && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-25 flex flex-col items-center justify-center overflow-hidden bg-slate-950/54 p-4 text-center backdrop-blur-[3px]"
        >
          {activeWinner === 0 && <div className="pogo-win-rays" aria-hidden="true" />}
          <span
            className={`relative z-10 text-3xl font-black tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)] sm:text-4xl ${
              activeWinner === 0 ? 'text-emerald-300' : activeWinner === 1 ? 'text-rose-300' : 'text-amber-200'
            }`}
          >
            {activeWinner === 0
              ? (lang === 'fr' ? 'GAGNÉ !' : 'YOU WIN!')
              : activeWinner === 1
                ? (lang === 'fr' ? 'PERDU' : 'GOOD EFFORT')
                : (lang === 'fr' ? 'ÉGALITÉ' : 'DRAW')}
          </span>
          <div className="tnum relative z-10 mt-1.5 flex flex-wrap items-center justify-center gap-2 rounded-full bg-slate-950/70 px-3 py-1 text-xs font-bold text-white/92 ring-1 ring-white/20">
            <span>
              {mode === 'play'
                ? `vs ${lang === 'fr' ? 'IA' : 'AI'} · ${botTierLabel}`
                : !liveReplay
                  ? `${t.battle_rating} ${rating[0]} – ${rating[1]}`
                  : liveReplay.difficulty
                    ? `vs ${lang === 'fr' ? 'IA' : 'AI'} · ${tierLabelOf(liveReplay.difficulty)}`
                    : ''}
            </span>
            <span className="opacity-45">·</span>
            <span>{(clockTicks / 2).toLocaleString(lang, { minimumFractionDigits: 1 })} s</span>
            {isTeam && (
              <>
                <span className="opacity-45">·</span>
                <span className="inline-flex items-center gap-0.5" title={lang === 'fr' ? 'Pokémon restants' : 'Remaining Pokémon'}>
                  {frame.roster[0].filter((m) => m.hp > 0).length}–{frame.roster[1].filter((m) => m.hp > 0).length}
                </span>
              </>
            )}
          </div>
          {mode === 'auto' && chargedThrown > 0 && frame.clock === undefined && (
            <span className="tnum relative z-10 mt-0.5 text-[11px] text-white/75" title={t.battle_time_estimate_hint}>
              {t.battle_time_estimate(Math.round(frame.turn / 2 + chargedThrown * CHARGED_SEQUENCE_S), chargedThrown)}
            </span>
          )}
          <div className="relative z-10 mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={handleReplay}
              className="pvp-press inline-flex min-h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 px-5 text-xs font-black uppercase tracking-wide text-slate-950 shadow-lg ring-1 ring-white/65 sm:text-sm"
            >
              ↺ {mode === 'play' ? (lang === 'fr' ? 'Rejouer' : 'Rematch') : t.battle_replay}
            </button>
            {mode === 'play' && liveHistory.length > 1 && (
              <button
                type="button"
                onClick={openLiveReplay}
                className="pvp-press inline-flex min-h-10 items-center rounded-full bg-white/15 px-4 text-xs font-bold text-white ring-1 ring-white/40 hover:bg-white/25"
              >
                {lang === 'fr' ? 'Voir le replay' : 'Watch replay'}
              </button>
            )}
            {battleLog.entries.length > 0 && (
              <button
                type="button"
                onClick={copyBattleLog}
                className="pvp-press inline-flex min-h-10 items-center gap-1 rounded-full bg-white/15 px-4 text-xs font-bold text-white ring-1 ring-white/40 hover:bg-white/25"
              >
                {logCopied
                  ? (lang === 'fr' ? '✓ Log copié' : '✓ Log copied')
                  : (lang === 'fr' ? '📋 Copier le log' : '📋 Copy log')}
              </button>
            )}
            {liveReplay && (
              <button
                type="button"
                onClick={() => {
                  setLiveReplay(null);
                  setPlaying(false);
                }}
                className="pvp-press inline-flex min-h-10 items-center rounded-full bg-white/15 px-4 text-xs font-bold text-white ring-1 ring-white/40 hover:bg-white/25"
              >
                {lang === 'fr' ? 'Retour simulation' : 'Back to sim'}
              </button>
            )}
          </div>
          {mode === 'play' && (
            <div className="relative z-10 mt-3 flex flex-wrap items-center justify-center gap-1 rounded-full bg-slate-950/75 p-1 text-[11px] text-white ring-1 ring-white/20">
              <span className="px-1.5 text-[10px] font-bold text-white/70">
                {lang === 'fr' ? 'Rejouer vs' : 'Rematch vs'}
              </span>
              {BOT_TIERS.map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  aria-pressed={botDifficulty === tier.id}
                  onClick={() => selectBotDifficulty(tier.id, true)}
                  className={`rounded-full px-2.5 py-1 font-extrabold transition ${
                    botDifficulty === tier.id ? 'bg-emerald-400 text-slate-950' : 'text-white/80 hover:bg-white/15'
                  }`}
                >
                  {tier.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Desktop Fullscreen Side Companion (shortcuts, live controls & battle feed on >= 1024px)
  const fullscreenSidePanel = fullscreen ? (
    <aside className="hidden w-72 shrink-0 flex-col justify-between rounded-3xl border border-white/12 bg-slate-900/85 p-4 text-white shadow-2xl backdrop-blur-md lg:flex">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold tracking-tight">
              {mode === 'play' ? (lang === 'fr' ? 'Combat en direct' : 'Live Battle') : (lang === 'fr' ? 'Lecture du combat' : 'Battle Replay')}
            </h3>
            <p className="text-[11px] text-white/65">
              {metaA.shortName ?? metaA.name} vs {metaB.shortName ?? metaB.name}
            </p>
          </div>
          <button
            type="button"
            onClick={exitFullscreen}
            className="pvp-press inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
            aria-label={lang === 'fr' ? 'Quitter plein écran' : 'Exit fullscreen'}
          >
            <FullscreenIcon exit size={15} />
          </button>
        </div>

        {/* Mode switch: Simulation (AI max vs max) vs Play (You vs AI) */}
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={exitPlayMode}
            className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${mode === 'auto' ? 'bg-white text-slate-950' : 'bg-white/10 text-white/80 hover:bg-white/18'}`}
          >
            {lang === 'fr' ? 'Simulation IA' : 'AI Simulation'}
          </button>
          {allowInteractive && (
            <button
              type="button"
              onClick={() => {
                if (mode !== 'play') openPlayLobby();
              }}
              className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${mode === 'play' ? 'bg-emerald-400 text-slate-950' : 'bg-white/10 text-white/80 hover:bg-white/18'}`}
            >
              {lang === 'fr' ? 'Jouer vs IA' : 'Play vs AI'}
            </button>
          )}
        </div>

        {mode === 'play' ? (
          <div className="space-y-2.5 rounded-2xl bg-white/5 p-3 text-xs">
            <div className="border-b border-white/10 pb-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-white/75">
                <span>{lang === 'fr' ? 'Niveau du bot' : 'Bot level'}</span>
                <span className="text-[10px] font-bold text-emerald-300">
                  {BOT_TIERS.find((x) => x.id === botDifficulty)?.sub}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {BOT_TIERS.map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={botDifficulty === tier.id}
                    onClick={() => selectBotDifficulty(tier.id)}
                    className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                      botDifficulty === tier.id ? 'bg-emerald-400 text-slate-950' : 'bg-white/10 text-white/80 hover:bg-white/20'
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
              {inLiveMatch && (
                <p className="mt-1.5 text-[10px] text-white/55">
                  {lang === 'fr' ? 'Changer de niveau relance le combat' : 'Changing level restarts the match'}
                </p>
              )}
            </div>
            <ToggleRow label={lang === 'fr' ? 'Attaques immédiates auto' : 'Auto-tap fast'} checked={autoTap} onChange={setAutoTap} />
            <ToggleRow label={lang === 'fr' ? 'Mode Coach' : 'Coach mode'} checked={coachMode} onChange={setCoachMode} />
            <ToggleRow label={lang === 'fr' ? 'Mini-jeu bulles' : 'Bubble minigame'} checked={bubbleGameOn} onChange={setBubbleGameOn} />
            <ToggleRow label={lang === 'fr' ? 'Chrono bouclier 4 s' : '4 s shield timer'} checked={shieldTimerOn} onChange={setShieldTimerOn} />
            <ToggleRow label={lang === 'fr' ? 'Effets sonores' : 'Sound effects'} checked={sfxOn} onChange={setSfxOn} />
          </div>
        ) : (
          <div className="space-y-2 rounded-2xl bg-white/5 p-3 text-xs">
            <p className="text-center text-[10px] font-bold text-white/65">
              {liveReplay
                ? (lang === 'fr'
                    ? `Replay · vs IA ${tierLabelOf(liveReplay.difficulty ?? botDifficulty)}`
                    : `Replay · vs ${tierLabelOf(liveReplay.difficulty ?? botDifficulty)} AI`)
                : (lang === 'fr' ? 'IA Légende vs IA Légende' : 'Legend AI vs Legend AI')}
            </p>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handlePlayToggle}
                className="pvp-press flex-1 rounded-xl bg-white py-2 font-extrabold text-slate-950"
              >
                {playing ? `⏸ ${t.battle_pause}` : `▶ ${t.battle_play}`}
              </button>
              <button
                type="button"
                onClick={handleReplay}
                className="pvp-press rounded-xl bg-white/12 px-3 py-2 font-bold text-white hover:bg-white/20"
                aria-label={t.battle_replay}
              >
                ↺
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {SPEEDS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpeed(sp)}
                  className={`tnum rounded-lg py-1 font-bold ${speed === sp ? 'bg-emerald-400 text-slate-950' : 'bg-white/10 text-white/75'}`}
                >
                  ×{sp}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Keyboard shortcuts reference */}
        <div className="rounded-2xl bg-white/5 p-3 text-[11px] text-white/75">
          <p className="mb-2 font-bold text-white">{lang === 'fr' ? 'Raccourcis clavier' : 'Keyboard shortcuts'}</p>
          <dl className="space-y-1.5">
            <ShortcutRow k="Espace" label={mode === 'play' ? (autoTap ? (lang === 'fr' ? 'Pause / Reprendre' : 'Pause / Resume') : (lang === 'fr' ? 'Attaque immédiate' : 'Fast Attack')) : (lang === 'fr' ? 'Lecture / Pause' : 'Play / Pause')} />
            {mode === 'play' && (
              <>
                <ShortcutRow k="1 / 2 / 3" label={lang === 'fr' ? 'Attaque chargée' : 'Charged Move'} />
                {isTeam && <ShortcutRow k="Q / E" label={lang === 'fr' ? 'Changer de Pokémon' : 'Switch Pokémon'} />}
                <ShortcutRow k="S / N" label={lang === 'fr' ? 'Bouclier / Passer' : 'Shield / Pass'} />
              </>
            )}
            {mode === 'auto' && <ShortcutRow k="← / →" label={lang === 'fr' ? 'Tour précédent / suivant' : 'Prev / Next turn'} />}
            <ShortcutRow k="F / Échap" label={lang === 'fr' ? 'Plein écran' : 'Fullscreen'} />
          </dl>
        </div>
      </div>

      <div className="space-y-1.5">
        {battleLog.entries.length > 0 && (
          <button
            type="button"
            onClick={copyBattleLog}
            className="pvp-press w-full rounded-xl bg-white/12 py-2 text-xs font-bold text-white hover:bg-white/20"
          >
            {logCopied
              ? (lang === 'fr' ? '✓ Log copié' : '✓ Log copied')
              : (lang === 'fr' ? `📋 Copier le log (${battleLog.entries.length})` : `📋 Copy log (${battleLog.entries.length})`)}
          </button>
        )}
        {!inPlayLobby && (
          <button
            type="button"
            onClick={handleReplay}
            className="pvp-press w-full rounded-xl bg-white/10 py-2.5 text-xs font-bold text-white hover:bg-white/18"
          >
            ↺ {mode === 'play' ? (lang === 'fr' ? 'Recommencer le combat' : 'Restart battle') : t.battle_replay}
          </button>
        )}
      </div>
    </aside>
  ) : null;

  // Clear top header cleanly separating Simulation (AI max vs AI max) from Interactive Play (You vs chosen bot tier)
  const modeHeaderNode = allowInteractive ? (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper-2/70 px-2.5 py-2 sm:px-3">
      <div
        className="inline-flex rounded-xl border border-line bg-card p-0.5 text-xs font-bold"
        role="tablist"
        aria-label={lang === 'fr' ? 'Mode de l’arène' : 'Arena mode'}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'auto'}
          onClick={exitPlayMode}
          className={`rounded-lg px-3 py-1.5 transition ${
            mode === 'auto' ? 'bg-ink text-card shadow-xs' : 'text-ink-2 hover:text-ink'
          }`}
        >
          {lang === 'fr' ? 'Simulation IA' : 'AI Simulation'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'play'}
          onClick={() => {
            if (mode !== 'play') openPlayLobby();
          }}
          className={`rounded-lg px-3 py-1.5 transition ${
            mode === 'play' ? 'bg-go text-white shadow-xs' : 'text-ink-2 hover:text-ink'
          }`}
        >
          {lang === 'fr' ? 'Jouer vs IA' : 'Play vs AI'}
        </button>
      </div>

      {mode === 'auto' ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {liveReplay ? (
            <>
              <span className="rounded-full bg-go/15 px-2.5 py-0.5 font-bold text-go">
                {lang === 'fr'
                  ? `Replay · vs ${tierLabelOf(liveReplay.difficulty ?? botDifficulty)}`
                  : `Replay · vs ${tierLabelOf(liveReplay.difficulty ?? botDifficulty)}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setLiveReplay(null);
                  setPlaying(false);
                }}
                className="font-semibold text-ink-2 underline hover:text-ink"
              >
                {lang === 'fr' ? 'Voir simu IA' : 'Back to AI sim'}
              </button>
            </>
          ) : (
            <span className="rounded-full bg-card px-2.5 py-0.5 font-bold text-ink-2 ring-1 ring-line">
              {lang === 'fr' ? 'IA max vs IA max' : 'Max AI vs Max AI'}
            </span>
          )}
        </div>
      ) : inPlayLobby ? (
        <span className="rounded-full bg-go/15 px-2.5 py-0.5 text-[11px] font-bold text-go">
          {lang === 'fr' ? `Toi vs IA · ${botTierLabel}` : `You vs AI · ${botTierLabel}`}
        </span>
      ) : (
        <div
          className="inline-flex items-center gap-0.5 rounded-xl border border-line bg-card p-0.5 text-[11px]"
          role="group"
          aria-label={lang === 'fr' ? 'Niveau du bot' : 'Bot level'}
        >
          <span className="px-1.5 text-[10px] font-bold text-ink-3">Bot</span>
          {BOT_TIERS.map((tier) => (
            <button
              key={tier.id}
              type="button"
              aria-pressed={botDifficulty === tier.id}
              onClick={() => selectBotDifficulty(tier.id)}
              title={
                botDifficulty !== tier.id
                  ? (lang === 'fr' ? `Relancer le match contre IA ${tier.label}` : `Restart match vs ${tier.label} AI`)
                  : tier.sub
              }
              className={`rounded-lg px-2 py-1 font-bold transition ${
                botDifficulty === tier.id ? 'bg-go text-white' : 'text-ink-2 hover:bg-paper-2'
              }`}
            >
              {tier.label}
            </button>
          ))}
        </div>
      )}
    </div>
  ) : null;

  // Compact docked toolbar below the inline stage (pure replay controls in Auto, pure live controls in Play; hidden in Lobby)
  const toolbarNode = !inPlayLobby ? (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-paper-2/60 px-2.5 py-2 sm:px-3">
      <button
        type="button"
        onClick={handlePlayToggle}
        className="pvp-press inline-flex min-h-9 items-center gap-1 rounded-xl bg-ink px-3 text-xs font-bold text-card"
      >
        <span aria-hidden="true">{(mode === 'play' ? liveRunning : playing) ? '⏸' : '▶'}</span>
        <span>{(mode === 'play' ? liveRunning : playing) ? t.battle_pause : t.battle_play}</span>
      </button>
      <button
        type="button"
        onClick={handleReplay}
        title={t.battle_replay}
        aria-label={t.battle_replay}
        className="pvp-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card text-xs font-bold text-ink hover:bg-paper-2"
      >
        ↺
      </button>

      {mode === 'auto' && (
        <div className="flex items-center rounded-xl border border-line bg-card">
          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() => handleStep(-1)}
            aria-label={t.battle_step_prev}
            className="pvp-press h-9 w-7 text-xs font-bold text-ink disabled:opacity-35"
          >
            ◀
          </button>
          <span className="tnum border-x border-line px-1.5 text-[11px] font-semibold text-ink-2">
            {safeIdx}/{Math.max(0, activeFrames.length - 1)}
          </span>
          <button
            type="button"
            disabled={safeIdx >= activeFrames.length - 1}
            onClick={() => handleStep(1)}
            aria-label={t.battle_step_next}
            className="pvp-press h-9 w-7 text-xs font-bold text-ink disabled:opacity-35"
          >
            ▶
          </button>
        </div>
      )}

      {/* Speed pills (full 0.5×..4× in Auto replay; only 0.5× slow-mo / 1× real-time in Live Play) */}
      <div className="flex items-center gap-0.5 rounded-xl border border-line bg-card p-0.5">
        {(mode === 'play' ? ([0.5, 1] as const) : SPEEDS).map((sp) => (
          <button
            key={sp}
            type="button"
            onClick={() => setSpeed(sp)}
            aria-pressed={(mode === 'play' ? (speed < 1 ? 0.5 : 1) : speed) === sp}
            className={`tnum rounded-lg px-1.5 py-1 text-[11px] font-bold transition ${(mode === 'play' ? (speed < 1 ? 0.5 : 1) : speed) === sp ? 'bg-go text-white' : 'text-ink-2 hover:bg-paper-2'}`}
          >
            ×{sp}
          </button>
        ))}
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSfxOn((v) => !v)}
          aria-pressed={sfxOn}
          aria-label={sfxOn ? t.battle_sfx_off : t.battle_sfx_on}
          title={sfxOn ? t.battle_sfx_off : t.battle_sfx_on}
          className="pvp-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card text-ink hover:bg-paper-2"
        >
          <SoundIcon muted={!sfxOn} size={15} />
        </button>

        <button
          type="button"
          onClick={enterFullscreen}
          title={lang === 'fr' ? 'Plein écran (F)' : 'Fullscreen (F)'}
          aria-label={lang === 'fr' ? 'Plein écran' : 'Fullscreen'}
          className="pvp-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card text-ink hover:bg-paper-2"
        >
          <FullscreenIcon size={15} />
        </button>
      </div>
    </div>
  ) : null;

  if (fullscreen && typeof document !== 'undefined') {
    return createPortal(
      <div ref={fsRootRef} className="pvp-fs-backdrop" role="dialog" aria-modal="true" aria-label={t.battle_arena_label}>
        <div className="pvp-fs-shell">
          <div className="pvp-fs-stage-wrap">{stageNode}</div>
          {fullscreenSidePanel}
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <div
      className="mt-3 overflow-hidden rounded-[20px] border border-line bg-card shadow-card focus:outline-none focus-visible:ring-2 focus-visible:ring-sky"
      tabIndex={0}
      onKeyDown={(e) => onKeyAction(e.nativeEvent)}
      aria-label={t.battle_arena_label}
    >
      {modeHeaderNode}
      {stageNode}
      {toolbarNode}
      {battleLog.entries.length > 0 && (
        <details className="border-t border-line bg-card px-3 py-2 text-xs">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-bold text-ink-2">
            <span>
              📜 {lang === 'fr' ? 'Journal du combat' : 'Battle log'}{' '}
              <span className="tnum font-normal text-ink-3">({battleLog.entries.length})</span>
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                copyBattleLog();
              }}
              className="rounded-lg border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-bold text-ink hover:brightness-95"
            >
              {logCopied ? (lang === 'fr' ? '✓ Copié' : '✓ Copied') : (lang === 'fr' ? 'Copier' : 'Copy')}
            </button>
          </summary>
          <ol className="tnum mt-2 max-h-56 space-y-0.5 overflow-auto rounded-xl bg-paper-2/60 p-2 font-mono text-[11px] leading-snug">
            {battleLog.entries.map((entry, i) => (
              <li
                key={`${entry.turn}-${i}`}
                className={
                  entry.kind === 'charged'
                    ? 'font-bold text-ink'
                    : entry.kind === 'fainted'
                      ? 'font-bold text-berry'
                      : entry.kind === 'switch'
                        ? 'font-semibold text-sky'
                        : 'text-ink-2'
                }
              >
                <span className="text-ink-3">{entry.timeSec.toFixed(1)}s (T{entry.turn})</span> {entry.text}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

/** 1:1 Pokémon GO GBL frosted white trainer status card (Name + CP on top; Poké Balls & Protect Shields below). */
function PogoTrainerCard({
  align,
  name,
  cp,
  shields,
  roster,
  activeSlot,
  lang,
}: {
  align: 'left' | 'right';
  name: string;
  cp?: number;
  shields: number;
  roster: { hp: number; hpMax: number }[];
  activeSlot: number;
  lang: 'fr' | 'en';
}) {
  const right = align === 'right';
  return (
    <div
      className={`pogo-hud-card min-w-0 px-2.5 py-1.5 ${
        right ? 'rounded-l-2xl rounded-br-2xl text-right' : 'rounded-r-2xl rounded-bl-2xl text-left'
      }`}
    >
      <div className={`flex items-baseline justify-between gap-1.5 ${right ? 'flex-row-reverse' : ''}`}>
        <span className="truncate text-xs font-black leading-tight sm:text-[13px]">{name}</span>
        {cp !== undefined && (
          <span className="tnum shrink-0 text-[10px] font-extrabold opacity-80 sm:text-[11px]">
            {lang === 'fr' ? `PC ${cp}` : `CP ${cp}`}
          </span>
        )}
      </div>
      <div className={`mt-1 flex items-center gap-2 ${right ? 'flex-row-reverse' : ''}`}>
        <span className="inline-flex items-center gap-1" aria-label={`${roster.filter((m) => m.hp > 0).length}/${roster.length}`}>
          {roster.map((m, ri) => (
            <PokeballPip key={ri} alive={m.hp > 0} active={ri === activeSlot} size={14} />
          ))}
        </span>
        <span className="inline-flex items-center gap-0.5" aria-label={`${shields} shields`}>
          {[0, 1].map((si) => (
            <ShieldHexIcon key={si} active={si < shields} size={15} />
          ))}
        </span>
      </div>
    </div>
  );
}

function StatusChips({ atkStage, defStage, form }: { atkStage: number; defStage: number; form?: FormState | null }) {
  if (!atkStage && !defStage && !form) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 text-[10px]">
      {atkStage !== 0 && (
        <span className={`tnum rounded-full px-1.5 py-0.5 font-extrabold ring-1 ${atkStage > 0 ? 'bg-sky-500/80 text-white ring-sky-200/70' : 'bg-rose-600/80 text-white ring-rose-200/70'}`}>
          ATK {atkStage > 0 ? `+${atkStage}` : atkStage}
        </span>
      )}
      {defStage !== 0 && (
        <span className={`tnum rounded-full px-1.5 py-0.5 font-extrabold ring-1 ${defStage > 0 ? 'bg-emerald-500/80 text-white ring-emerald-200/70' : 'bg-amber-500/85 text-slate-950 ring-amber-200/70'}`}>
          DEF {defStage > 0 ? `+${defStage}` : defStage}
        </span>
      )}
      {form && <span className={`whitespace-nowrap rounded-full px-1.5 py-0.5 font-extrabold ring-1 ${FORM_TONE[form.tone]}`}>{form.label}</span>}
    </div>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 text-left transition hover:bg-white/10"
    >
      <span className="font-semibold text-white/90">{label}</span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-emerald-400' : 'bg-white/20'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

function ShortcutRow({ k, label }: { k: string; label: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <kbd className="rounded-md bg-white/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white ring-1 ring-white/20">
        {k}
      </kbd>
    </div>
  );
}

function EnergyOrb({
  move,
  label,
  energy,
  fastLeft,
  ready,
  doubleReady,
  effHint = null,
  lang,
  compact = false,
  large = false,
  showNumbers = false,
  interactive = false,
  queued = false,
  shortcut,
  onClick,
}: {
  move: BattleMove;
  label: string;
  energy: number;
  fastLeft: number;
  ready: boolean;
  doubleReady: boolean;
  effHint?: 'super' | 'resisted' | null;
  lang: 'fr' | 'en';
  compact?: boolean;
  large?: boolean;
  showNumbers?: boolean;
  interactive?: boolean;
  queued?: boolean;
  shortcut?: string;
  onClick?: (ev: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const orbSrc = pogoTypeIconUrl(move.type, false);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imgErr = failedSrc === orbSrc;
  const color = TYPE_COLORS[move.type] ?? '#475569';
  const fillPct = Math.max(0, Math.min(100, (100 * energy) / Math.max(1, move.energy)));
  const overfarmPct = ready ? Math.max(0, Math.min(100, (100 * (energy - move.energy)) / Math.max(1, move.energy))) : 0;
  const size = compact ? 'h-11 w-11' : large ? 'h-[66px] w-[66px] sm:h-[74px] sm:w-[74px]' : 'h-14 w-14 sm:h-16 sm:w-16';
  const iconSize = compact ? 22 : large ? 34 : 28;

  const body = (
    <div className="flex flex-col items-center">
      {/* 1:1 Pokémon GO: Move name sits cleanly ABOVE the circular Charged Move orb */}
      <span
        className={`mb-1 truncate text-center font-black uppercase tracking-tight text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.98)] ${
          compact ? 'max-w-[66px] text-[9px]' : 'max-w-[98px] text-[10px] sm:max-w-[116px] sm:text-[11px]'
        }`}
      >
        {label}
      </span>
      <div
        className={`relative rounded-full ${overfarmPct > 0 ? 'p-[2.5px]' : ''}`}
        style={
          overfarmPct > 0
            ? {
                background: `conic-gradient(#fcd34d ${Math.round(overfarmPct * 3.6)}deg, rgba(255,255,255,0.22) 0deg)`,
              }
            : undefined
        }
      >
        <div
          className={`relative flex items-center justify-center overflow-hidden rounded-full bg-slate-950/78 ring-2 ${
            doubleReady ? 'ring-amber-300' : ready ? 'ring-white' : 'ring-white/45'
          } ${ready ? 'pvp-orb-ready' : ''} ${queued ? 'scale-95 ring-amber-300' : ''} ${size}`}
          style={{ ['--orb-glow' as string]: color }}
        >
          {!imgErr ? (
            <>
              {/* Authentic Pokémon GO Charged Move Orb: dimmed official type icon base + vibrant bottom-to-top liquid reveal */}
              <img
                src={orbSrc}
                alt=""
                draggable={false}
                onError={() => setFailedSrc(orbSrc)}
                className="h-full w-full select-none object-cover opacity-85 grayscale brightness-[0.36]"
                aria-hidden="true"
              />
              <img
                src={orbSrc}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover transition-[clip-path] duration-150 ease-out"
                style={{ clipPath: `inset(${100 - fillPct}% 0 0 0)` }}
                aria-hidden="true"
              />
              {fillPct > 2 && fillPct < 98 && (
                <span
                  className="pointer-events-none absolute left-0 right-0 h-[2px] bg-white/80 shadow-[0_0_6px_rgba(255,255,255,0.95)]"
                  style={{ bottom: `${fillPct}%` }}
                  aria-hidden="true"
                />
              )}
            </>
          ) : (
            <>
              <div
                className="absolute inset-0 transition-[clip-path] duration-150 ease-out"
                style={{
                  background: `radial-gradient(circle at 35% 28%, color-mix(in srgb, ${color} 68%, white), ${color} 72%)`,
                  clipPath: `inset(${100 - fillPct}% 0 0 0)`,
                }}
              />
              <PvpTypeIcon type={move.type} bare size={iconSize} className={`relative z-10 drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)] ${ready ? 'opacity-100' : 'opacity-75'}`} />
            </>
          )}
          {/* Spherical glass top highlight + shimmer sweep when charged */}
          <span
            className="pointer-events-none absolute inset-x-2 top-1 h-[34%] rounded-full bg-gradient-to-b from-white/35 to-transparent"
            aria-hidden="true"
          />
          {ready && <span className="pogo-orb-sheen" aria-hidden="true" />}
          {showNumbers && !ready && (
            <span className="tnum absolute bottom-1 z-10 rounded-full bg-slate-950/80 px-1.5 text-[9px] font-extrabold leading-tight text-white">
              {fastLeft}
            </span>
          )}
        </div>
        {doubleReady && (
          <span className="tnum absolute -bottom-1 -right-1 z-10 rounded-full bg-amber-300 px-1.5 text-[9px] font-black leading-tight text-slate-950 shadow ring-1 ring-slate-950/30">
            ×2
          </span>
        )}
        {shortcut && (
          <kbd className="pvp-kbd absolute -right-1 -top-1 z-10 items-center justify-center rounded-md bg-slate-950/90 px-1.5 py-px text-[9px] font-extrabold text-white ring-1 ring-white/35">
            {shortcut}
          </kbd>
        )}
      </div>

      {/* Live effectiveness line + optional energy numbers tucked neatly below the orb */}
      {!compact && effHint && (
        <span
          className={`mt-1 text-center text-[9px] font-extrabold uppercase leading-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] ${
            effHint === 'super' ? 'text-emerald-300' : 'text-rose-200/90'
          }`}
        >
          {effHint === 'super'
            ? (lang === 'fr' ? 'Super efficace' : 'Super effective')
            : (lang === 'fr' ? 'Pas très efficace' : 'Not very effective')}
        </span>
      )}
      {showNumbers && (
        <span className="tnum mt-0.5 text-[9px] font-semibold leading-tight text-white/80">
          {Math.min(energy, move.energy)}/{move.energy}
        </span>
      )}
    </div>
  );

  if (onClick && interactive) {
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onClick}
        className="pvp-press pvp-hover-lift cursor-pointer rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
      >
        {body}
      </button>
    );
  }
  return body;
}

function ShieldDome() {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className="pvp-shield-pop pointer-events-none absolute inset-0 m-auto flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44"
      aria-hidden="true"
    >
      {/* Translucent holographic Pokémon GO hexagonal honeycomb barrier dome */}
      <svg viewBox="0 0 140 140" className="absolute inset-0 h-full w-full">
        <defs>
          <radialGradient id="pogoDomeGrad" cx="42%" cy="34%" r="64%">
            <stop offset="0%" stopColor="#fdf2f8" stopOpacity="0.68" />
            <stop offset="48%" stopColor="#ec4899" stopOpacity="0.44" />
            <stop offset="86%" stopColor="#9333ea" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#f472b6" stopOpacity="0.08" />
          </radialGradient>
        </defs>
        <circle cx="70" cy="70" r="62" fill="url(#pogoDomeGrad)" stroke="#fbcfe8" strokeWidth="2.5" strokeOpacity="0.88" />
        <polygon points="70,18 114,44 114,96 70,122 26,96 26,44" fill="none" stroke="#ffffff" strokeOpacity="0.62" strokeWidth="2" />
        <polygon points="70,34 100,52 100,88 70,106 40,88 40,52" fill="none" stroke="#fbcfe8" strokeOpacity="0.52" strokeWidth="1.6" />
        <line x1="70" y1="18" x2="70" y2="34" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.5" />
        <line x1="114" y1="44" x2="100" y2="52" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.5" />
        <line x1="114" y1="96" x2="100" y2="88" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.5" />
        <line x1="70" y1="122" x2="70" y2="106" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.5" />
        <line x1="26" y1="96" x2="40" y2="88" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.5" />
        <line x1="26" y1="44" x2="40" y2="52" stroke="#ffffff" strokeOpacity="0.48" strokeWidth="1.5" />
      </svg>
      {!failed && (
        <img
          src={POGO_SHIELD_URL}
          alt=""
          draggable={false}
          onError={() => setFailed(true)}
          className="relative z-10 h-20 w-20 select-none object-contain drop-shadow-[0_0_20px_rgba(236,72,153,0.95)] sm:h-24 sm:w-24"
        />
      )}
    </div>
  );
}

/** Live segmented fast-move turn cadence bar directly synced to engine `busy` & `fast` impact ticks. */
function FastCadencePips({
  turns,
  busy,
  type,
  hitTurn,
  delayed = false,
  widthClass,
}: {
  turns: number;
  busy: number;
  type: PokemonType;
  hitTurn: number | null;
  delayed?: boolean;
  widthClass: string;
}) {
  const safeTurns = Math.max(1, turns);
  const justHit = hitTurn !== null;
  const inProgress = busy > 0;
  if (!inProgress && !justHit) return <div className="mt-0.5 h-1.5" aria-hidden="true" />;
  const color = TYPE_COLORS[type] ?? '#38bdf8';
  const filled = justHit ? safeTurns : Math.max(1, safeTurns - busy);
  return (
    <div
      key={justHit ? `cad-hit-${hitTurn}` : 'cad-run'}
      className={`mt-0.5 flex h-1.5 items-center gap-0.5 ${widthClass} ${
        justHit ? (delayed ? 'pvp-cadence-flash-delayed' : 'pvp-cadence-flash') : ''
      }`}
      aria-hidden="true"
    >
      {Array.from({ length: safeTurns }, (_, i) => {
        const lit = i < filled;
        return (
          <span
            key={i}
            className="h-full flex-1 rounded-full transition-opacity duration-100"
            style={{
              backgroundColor: lit ? (justHit ? '#ffffff' : color) : 'rgb(15 23 42 / 0.55)',
              boxShadow: lit ? `0 0 5px ${color}` : 'inset 0 0 0 1px rgb(255 255 255 / 0.28)',
              opacity: lit ? 1 : 0.7,
            }}
          />
        );
      })}
    </div>
  );
}

function FastHitVfx({ type, delayed = false }: { type: PokemonType; delayed?: boolean }) {
  const color = TYPE_COLORS[type] ?? '#38bdf8';
  return (
    <svg
      viewBox="0 0 96 96"
      className={`${delayed ? 'pvp-fast-burst-delayed' : 'pvp-fast-burst'} pointer-events-none absolute inset-0 m-auto h-22 w-22 sm:h-26 sm:w-26`}
      aria-hidden="true"
    >
      <circle cx="48" cy="48" r="26" fill={color} fillOpacity="0.34" stroke="#ffffff" strokeWidth="2.6" strokeOpacity="0.92" />
      <line x1="18" y1="24" x2="78" y2="72" stroke="#ffffff" strokeWidth="3.8" strokeLinecap="round" strokeOpacity="0.95" />
      <line x1="74" y1="22" x2="24" y2="76" stroke={color} strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

function SneakPulseVfx({ type }: { type: PokemonType }) {
  const color = TYPE_COLORS[type] ?? '#facc15';
  return (
    <svg
      viewBox="0 0 110 110"
      className="pvp-sneak-pulse pointer-events-none absolute inset-0 m-auto h-24 w-24 sm:h-30 sm:w-30"
      aria-hidden="true"
    >
      <circle cx="55" cy="55" r="34" fill="none" stroke="#fef08a" strokeWidth="3.5" strokeDasharray="10 6" />
      <circle cx="55" cy="55" r="24" fill={color} fillOpacity="0.28" stroke="#ffffff" strokeWidth="2.2" />
    </svg>
  );
}

function SwitchFlashVfx() {
  return (
    <svg
      viewBox="0 0 140 140"
      className="pvp-switch-flash pointer-events-none absolute inset-0 m-auto h-32 w-32 sm:h-40 sm:w-40"
      aria-hidden="true"
    >
      {/* Pokémon GO Poké Ball crimson-white vertical materialization beam & starburst */}
      <rect x="61" y="6" width="18" height="128" rx="9" fill="#fb7185" fillOpacity="0.48" />
      <rect x="66" y="10" width="8" height="120" rx="4" fill="#ffffff" fillOpacity="0.9" />
      <circle cx="70" cy="72" r="40" fill="#ffffff" fillOpacity="0.45" stroke="#fb7185" strokeWidth="3.5" />
      <circle cx="70" cy="72" r="18" fill="#ffffff" fillOpacity="0.95" />
    </svg>
  );
}

function FormChangeVfx() {
  return (
    <svg
      viewBox="0 0 140 140"
      className="pvp-form-burst pointer-events-none absolute inset-0 m-auto h-32 w-32 sm:h-40 sm:w-40"
      aria-hidden="true"
    >
      <circle cx="70" cy="70" r="44" fill="#ffffff" fillOpacity="0.34" stroke="#fef08a" strokeWidth="3.5" strokeDasharray="10 7" />
      <path
        d="M70 10 L80 54 L126 70 L80 86 L70 130 L60 86 L14 70 L60 54 Z"
        fill="#ffffff"
        fillOpacity="0.82"
        stroke="#38bdf8"
        strokeWidth="2.2"
      />
      <circle cx="70" cy="70" r="18" fill="#fef08a" fillOpacity="0.92" />
    </svg>
  );
}

function AttackProjectileVfx({
  from,
  type,
  variant,
}: {
  from: 0 | 1;
  type: PokemonType;
  variant: 'fast' | 'delayed' | 'charged';
}) {
  const color = TYPE_COLORS[type] ?? '#38bdf8';
  const cls =
    from === 0
      ? variant === 'charged'
        ? 'pvp-proj-ab-charged'
        : variant === 'delayed'
          ? 'pvp-proj-ab-delayed'
          : 'pvp-proj-ab'
      : variant === 'charged'
        ? 'pvp-proj-ba-charged'
        : variant === 'delayed'
          ? 'pvp-proj-ba-delayed'
          : 'pvp-proj-ba';
  const sz = variant === 'charged' ? 'h-14 w-14 sm:h-16 sm:w-16' : 'h-8 w-8 sm:h-10 sm:w-10';
  const angle = from === 0 ? -30 : 150;
  return (
    <svg viewBox="0 0 64 64" className={`${cls} ${sz}`} aria-hidden="true">
      <g transform={`rotate(${angle} 32 32)`}>
        {type === 'electric' ? (
          <polyline
            points="6,36 24,22 30,34 58,20"
            fill="none"
            stroke="#fef08a"
            strokeWidth={variant === 'charged' ? 6 : 4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : type === 'grass' || type === 'bug' || type === 'flying' ? (
          <>
            <path d="M10 32 Q32 14 56 32 Q32 50 10 32 Z" fill={color} fillOpacity="0.85" stroke="#ffffff" strokeWidth="2.2" />
            <line x1="16" y1="32" x2="50" y2="32" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : type === 'fire' || type === 'dragon' ? (
          <>
            <path d="M8 32 C22 14 42 18 58 32 C42 46 22 50 8 32 Z" fill={color} fillOpacity="0.88" stroke="#fef08a" strokeWidth="2.4" />
            <circle cx="40" cy="32" r="8" fill="#fef08a" fillOpacity="0.92" />
          </>
        ) : (
          <>
            <ellipse cx="26" cy="32" rx="18" ry="8" fill={color} fillOpacity="0.45" />
            <circle cx="40" cy="32" r={variant === 'charged' ? 14 : 11} fill={color} fillOpacity="0.9" stroke="#ffffff" strokeWidth="2.6" />
            <circle cx="43" cy="29" r={variant === 'charged' ? 5 : 4} fill="#ffffff" fillOpacity="0.85" />
          </>
        )}
      </g>
    </svg>
  );
}

function ChargedVfx({ type }: { type: PokemonType }) {
  const color = TYPE_COLORS[type] ?? '#38bdf8';
  return (
    <svg
      viewBox="0 0 140 140"
      className="pvp-vfx-burst pointer-events-none absolute inset-0 m-auto h-36 w-36 sm:h-44 sm:w-44"
      aria-hidden="true"
    >
      <circle cx="70" cy="70" r="46" fill={color} fillOpacity="0.34" />
      {type === 'electric' ? (
        <>
          <polyline points="78,10 52,62 74,62 54,128" fill="none" stroke="#fef08a" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="106,24 78,66 96,72 68,116" fill="none" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="70" cy="70" r="54" fill="none" stroke="#fef08a" strokeOpacity="0.55" strokeWidth="2.2" strokeDasharray="8 8" />
        </>
      ) : type === 'water' ? (
        <>
          <circle cx="70" cy="70" r="32" fill="none" stroke="#e0f2fe" strokeWidth="4.5" />
          <circle cx="70" cy="70" r="54" fill="none" stroke={color} strokeWidth="3.5" strokeDasharray="14 8" />
          {[0, 72, 144, 216, 288].map((deg) => (
            <path key={deg} d="M70 16 C75 26 76 32 70 36 C64 32 65 26 70 16 Z" fill="#e0f2fe" fillOpacity="0.85" transform={`rotate(${deg} 70 70)`} />
          ))}
        </>
      ) : type === 'ice' ? (
        <>
          <path d="M70 14 L78 52 L118 42 L86 70 L118 98 L78 88 L70 126 L62 88 L22 98 L54 70 L22 42 L62 52 Z" fill="#e0f2fe" fillOpacity="0.72" stroke="#ffffff" strokeWidth="1.6" />
          <circle cx="70" cy="70" r="48" fill="none" stroke="#bae6fd" strokeWidth="2.6" strokeDasharray="10 6" />
        </>
      ) : type === 'fire' ? (
        <>
          <path d="M70 12 C98 42 116 68 96 106 C82 124 58 124 44 106 C24 68 42 42 70 12 Z" fill={color} fillOpacity="0.72" />
          <path d="M70 36 C86 56 92 74 82 96 C75 106 65 106 58 96 C48 74 54 56 70 36 Z" fill="#fef08a" fillOpacity="0.88" />
        </>
      ) : type === 'dragon' ? (
        <>
          <path d="M26 98 C34 42 106 42 114 98" fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" />
          <path d="M114 42 C106 98 34 98 26 42" fill="none" stroke="#e9d5ff" strokeWidth="5" strokeLinecap="round" />
          <circle cx="70" cy="70" r="22" fill="#ffffff" fillOpacity="0.8" />
        </>
      ) : type === 'grass' || type === 'bug' ? (
        <>
          {[0, 60, 120, 180, 240, 300].map((deg) => (
            <ellipse key={deg} cx="70" cy="26" rx="9" ry="18" fill={color} stroke="#ffffff" strokeWidth="1.4" transform={`rotate(${deg} 70 70)`} />
          ))}
          <circle cx="70" cy="70" r="18" fill="#ecfccb" fillOpacity="0.78" />
        </>
      ) : type === 'psychic' || type === 'ghost' ? (
        <>
          <circle cx="70" cy="70" r="22" fill="none" stroke="#ffffff" strokeWidth="3.8" />
          <circle cx="70" cy="70" r="40" fill="none" stroke={color} strokeWidth="4" strokeDasharray={type === 'ghost' ? '14 8' : undefined} />
          <circle cx="70" cy="70" r="58" fill="none" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="2.2" />
        </>
      ) : type === 'fairy' ? (
        <>
          <path d="M70 14 L80 54 L122 70 L80 86 L70 126 L60 86 L18 70 L60 54 Z" fill="#fdf2f8" fillOpacity="0.88" stroke={color} strokeWidth="2.4" />
          <circle cx="70" cy="70" r="46" fill="none" stroke="#fbcfe8" strokeWidth="2.4" strokeDasharray="6 8" />
        </>
      ) : type === 'ground' ? (
        <>
          <polyline points="14,88 42,66 64,82 88,54 126,84" fill="none" stroke="#fef3c7" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="36,104 54,54 70,104" fill={color} fillOpacity="0.82" stroke="#fef3c7" strokeWidth="1.8" />
          <polygon points="74,104 94,48 112,104" fill={color} fillOpacity="0.82" stroke="#fef3c7" strokeWidth="1.8" />
        </>
      ) : type === 'rock' ? (
        <>
          <polygon points="70,16 104,38 96,74 52,82 34,48" fill={color} fillOpacity="0.82" stroke="#fef3c7" strokeWidth="2.2" />
          <polygon points="32,76 62,64 78,108 42,118" fill={color} fillOpacity="0.72" stroke="#ffffff" strokeWidth="1.8" />
          <polygon points="86,74 116,68 120,106 88,116" fill={color} fillOpacity="0.78" stroke="#ffffff" strokeWidth="1.8" />
        </>
      ) : type === 'steel' ? (
        <>
          <line x1="18" y1="22" x2="122" y2="118" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" />
          <line x1="122" y1="22" x2="18" y2="118" stroke="#cbd5e1" strokeWidth="7" strokeLinecap="round" />
          <line x1="70" y1="12" x2="70" y2="128" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="70" cy="70" r="18" fill="#ffffff" fillOpacity="0.88" />
        </>
      ) : type === 'fighting' ? (
        <>
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line key={deg} x1="70" y1="14" x2="70" y2="38" stroke="#fef08a" strokeWidth="4.5" strokeLinecap="round" transform={`rotate(${deg} 70 70)`} />
          ))}
          <circle cx="70" cy="70" r="30" fill={color} fillOpacity="0.76" stroke="#ffffff" strokeWidth="3.5" />
        </>
      ) : type === 'dark' ? (
        <>
          <path d="M88 22 A48 48 0 1 0 88 118 A34 34 0 1 1 88 22 Z" fill="#1e1b4b" fillOpacity="0.88" stroke="#c4b5fd" strokeWidth="2.6" />
          <line x1="24" y1="30" x2="116" y2="110" stroke="#e9d5ff" strokeWidth="4.5" strokeLinecap="round" />
        </>
      ) : type === 'poison' ? (
        <>
          <circle cx="52" cy="56" r="18" fill={color} fillOpacity="0.82" stroke="#f5d0fe" strokeWidth="2" />
          <circle cx="88" cy="60" r="14" fill={color} fillOpacity="0.82" stroke="#f5d0fe" strokeWidth="2" />
          <circle cx="70" cy="88" r="20" fill={color} fillOpacity="0.78" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="44" cy="92" r="8" fill="#f5d0fe" fillOpacity="0.85" />
          <circle cx="100" cy="86" r="9" fill="#f5d0fe" fillOpacity="0.85" />
        </>
      ) : type === 'flying' ? (
        <>
          <path d="M22 46 Q70 20 118 46" fill="none" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M18 72 Q70 46 122 72" fill="none" stroke={color} strokeWidth="5.5" strokeLinecap="round" />
          <path d="M26 98 Q70 74 114 98" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="70" cy="70" r="24" fill="#ffffff" fillOpacity="0.72" />
          <circle cx="70" cy="70" r="42" fill="none" stroke="#ffffff" strokeWidth="4.5" />
          <circle cx="70" cy="70" r="58" fill="none" stroke={color} strokeOpacity="0.8" strokeWidth="3" strokeDasharray="12 8" />
        </>
      )}
    </svg>
  );
}

const FLOAT_TONE: Record<FloatingTag['tone'], string> = {
  dmg: 'text-white text-[11px]',
  super: 'text-emerald-300 text-[11px] sm:text-xs',
  resisted: 'text-slate-100/90 text-[10px]',
  shield: 'text-pink-200 text-xs sm:text-sm',
  buff: 'text-sky-200 text-[11px]',
  debuff: 'text-rose-200 text-[11px]',
  cmp: 'text-amber-300 text-xs',
  meta: 'text-white/90 text-[10px]',
};

function FloatingLayer({ tags }: { tags: FloatingTag[] }) {
  if (!tags.length) return null;
  return (
    <div className="pointer-events-none absolute -top-7 left-1/2 z-25 h-10 w-56 -translate-x-1/2">
      {tags.slice(0, 4).map((tag) => (
        <span
          key={tag.id}
          className={`${tag.delayed ? 'pvp-float-delayed' : tag.long ? 'pvp-float-long' : 'pvp-float-text'} tnum absolute left-1/2 whitespace-nowrap font-black tracking-tight drop-shadow-[0_2px_5px_rgba(0,0,0,0.98)] ${FLOAT_TONE[tag.tone]}`}
          style={{ top: `${tag.offset * 14}px` }}
        >
          {tag.text}
        </span>
      ))}
    </div>
  );
}
