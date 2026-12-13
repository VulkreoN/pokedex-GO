import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_BATTLE_TURNS,
  createLiveBattle,
  wasmDecider,
  type BattleFrame,
  type BattleMove,
  type BuffMode,
  type Fighter,
  type LiveBattleController,
  type LiveBattleSnapshot,
  type PokemonType,
  type PvpBot,
  type TeamBattleFrame,
  type TeamFrameAction,
  type Variant,
} from '@mydexpogo/shared';
import { playBattleSfx } from '../lib/battleAudio.js';
import { SITE_BOT_ITERS, loadPvpBot } from '../lib/pvpBot.js';
import type { DatasetIndex } from '../lib/dataset.js';
import { useLang, useT } from '../lib/i18n.js';
import type { League } from '../lib/pvpoke.js';
import { formChangeText, formState, hasDisguise, type FormState, type FormTone } from '../lib/pvpForms.js';
import { Sprite } from './Sprite.js';
import { TYPE_COLORS } from './TypeBadge.js';
import './battleArena.css';

export interface ArenaFighterMeta {
  fighter: Fighter;
  name: string;
  shortName?: string;
  variant?: Variant;
  shadow?: boolean;
  speciesId: string;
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
}

interface Props {
  league: League;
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
}

const SPEEDS = [0.5, 1, 2, 4] as const;

/**
 * Seconds a Charged Move minigame + animation takes in real GBL matches (~10.0 s, verified on 60 fps VODs).
 * The battle engine tracks this directly in `frame.clock` against Niantic's 270 s (`4:30`) limit.
 */
const CHARGED_SEQUENCE_S = 10;

const FORM_TONE: Record<FormTone, string> = {
  guard: 'bg-sky-400/30 text-sky-50 ring-sky-200/50',
  broken: 'bg-slate-400/30 text-slate-100 ring-slate-200/40',
  armed: 'bg-amber-400/35 text-amber-50 ring-amber-200/60',
  attack: 'bg-rose-500/35 text-rose-50 ring-rose-200/50',
  neutral: 'bg-white/20 text-white ring-white/35',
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
}: Props) {
  const t = useT();
  const { lang } = useLang();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [sfxOn, setSfxOn] = useState(true);
  const [mode, setMode] = useState<'auto' | 'play'>('auto');

  // Interactive Player-vs-AI state
  const liveRef = useRef<LiveBattleController | null>(null);
  // The strong bot (Rust MCTS in WebAssembly) plays the opponent in a 3v3 once it has loaded; the rules play before.
  const botRef = useRef<PvpBot | null>(null);
  const threeVsThree = rosterA.length === 3 && rosterB.length === 3;
  useEffect(() => {
    if (!threeVsThree) return;
    let alive = true;
    loadPvpBot()
      .then((b) => {
        if (alive) botRef.current = b;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [threeVsThree]);
  const [liveSnap, setLiveSnap] = useState<LiveBattleSnapshot | null>(null);
  const [liveRunning, setLiveRunning] = useState(false);
  const [autoTap, setAutoTap] = useState(true);
  const [coachMode, setCoachMode] = useState(false);
  const [chargeMult, setChargeMult] = useState<1 | 0.75 | 0.5 | 0.25>(1);
  // When the last live turn started: the next one is timed from it, so the bot's thinking doesn't stretch turns.
  const lastTickRef = useRef(0);
  const queuedCmdRef = useRef<{ kind: 'charged'; index: number; chargeMult?: number } | { kind: 'switch'; toIndex: number } | { kind: 'fast' } | null>(null);
  const [queuedLabel, setQueuedLabel] = useState<string | null>(null);
  const prevReadyRef = useRef<boolean[]>([false, false]);

  // Reset auto playback cleanly whenever a new battle signature loads.
  const battleSig = useMemo(
    () =>
      `${league}|${rosterA.map((r) => `${r.speciesId}:${r.fighter.hp}:${r.fighter.fast.id}:${r.fighter.charged.map((c) => c.id).join('+')}:${r.fighter.shields}:${r.fighter.startEnergy ?? 0}`).join(',')}|${rosterB.map((r) => `${r.speciesId}:${r.fighter.hp}:${r.fighter.fast.id}:${r.fighter.charged.map((c) => c.id).join('+')}:${r.fighter.shields}:${r.fighter.startEnergy ?? 0}`).join(',')}|${buffMode}|${frames.length}`,
    [league, rosterA, rosterB, buffMode, frames.length],
  );
  const prevSigRef = useRef(battleSig);
  useEffect(() => {
    if (prevSigRef.current !== battleSig) {
      prevSigRef.current = battleSig;
      setPlaying(false);
      if (mode === 'play') {
        startLive();
      }
    }
  }, [battleSig, mode]);

  const startLive = () => {
    const sh: [number, number] = shields ?? [rosterA[0]?.fighter.shields ?? 1, rosterB[0]?.fighter.shields ?? 1];
    const teamA = rosterA.map((r) => r.fighter);
    const teamB = rosterB.map((r) => r.fighter);
    const bot = threeVsThree ? botRef.current : null;
    bot?.loadTeams(teamA, teamB);
    const ctrl = createLiveBattle(teamA, teamB, {
      shields: sh,
      buffMode,
      ...(bot
        ? {
            aiDecider: wasmDecider(bot, {
              iters: SITE_BOT_ITERS,
              buffMode,
              seed: Math.floor(Math.random() * 1e9),
              // The AI only knows the Pokémon you have shown; it guesses the others among the pool.
              ...(aiGuessPool?.fighters.length
                ? { hidden: { pools: [[], aiGuessPool.fighters] as [Fighter[], Fighter[]], weights: [[], aiGuessPool.weights ?? aiGuessPool.fighters.map(() => 1)] as [number[], number[]] } }
                : {}),
            }),
          }
        : {}),
    });
    liveRef.current = ctrl;
    queuedCmdRef.current = null;
    setQueuedLabel(null);
    setChargeMult(1);
    prevReadyRef.current = [false, false];
    setLiveSnap(ctrl.snapshot());
    setLiveRunning(true);
  };

  const enterPlayMode = () => {
    setPlaying(false);
    setMode('play');
    startLive();
  };

  const exitPlayMode = () => {
    setLiveRunning(false);
    liveRef.current = null;
    setLiveSnap(null);
    setMode('auto');
  };

  // Safe current frame (auto vs interactive)
  const safeIdx = Math.max(0, Math.min(frames.length - 1, frameIdx));
  const frame: TeamBattleFrame | undefined = mode === 'play' ? liveSnap?.frame : frames[safeIdx];
  const isEnd = mode === 'play' ? !!liveSnap?.finished : safeIdx >= frames.length - 1 && frames.length > 1;
  // Charged moves thrown so far: each one pauses the turns for its charge-up and animation (see CHARGED_SEQUENCE_S).
  const chargedThrown = useMemo(
    () => frames.slice(0, safeIdx + 1).reduce((n, f) => n + f.actions.filter((a) => a.kind === 'charged').length, 0),
    [frames, safeIdx],
  );
  const activeWinner = mode === 'play' ? (liveSnap?.winner ?? null) : winner;

  // Fire Web Audio cues when a frame advances during playback or live play.
  const triggerFrameAudio = (fr: TeamBattleFrame, endNow: boolean, win: 0 | 1 | null) => {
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
    if (!playedCharged) {
      const fast = fr.actions.find((a) => a.kind === 'fast');
      if (fast && fast.kind === 'fast') {
        playBattleSfx(fast.effTag === 'super' ? 'fast_super' : fast.effTag === 'resisted' ? 'fast_resisted' : 'fast_neutral', sfxOn);
      }
    }
    if (endNow) {
      setTimeout(() => playBattleSfx(win === 0 ? 'win' : win === 1 ? 'lose' : 'draw', sfxOn), 220);
    }
  };

  // Auto-play timer (pauses slightly longer on dramatic charged moves / switches / KOs so it reads like a real match!).
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    if (mode !== 'auto' || !playing || frames.length <= 1) return;
    if (safeIdx >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const cur = frames[safeIdx];
    const hasDramatic = cur?.actions.some((a) => a.kind === 'charged' || a.kind === 'fainted' || a.kind === 'switch');
    const baseMs = hasDramatic ? 920 : 500;
    const delay = Math.max(85, Math.round(baseMs / speed));
    timerRef.current = window.setTimeout(() => {
      const next = safeIdx + 1;
      onFrameChange(next);
      const nextFrame = frames[next];
      if (nextFrame) triggerFrameAudio(nextFrame, next >= frames.length - 1, winner);
      if (next >= frames.length - 1) setPlaying(false);
    }, delay);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [mode, playing, safeIdx, speed, frames, onFrameChange, sfxOn, winner]);

  // Interactive Player-vs-AI 0.5 s turn loop (pauses cleanly when waiting on Shield or Switch prompt).
  useEffect(() => {
    if (mode !== 'play' || !liveRunning || !liveSnap || liveSnap.finished || liveSnap.pendingShield || liveSnap.pendingSwitch) return;
    const interval = Math.round(500 / (speed >= 2 ? 1.5 : speed));
    const id = window.setTimeout(() => {
      const ctrl = liveRef.current;
      if (!ctrl) return;
      lastTickRef.current = performance.now();
      const queued = queuedCmdRef.current;
      // As in the game, a charged move or a swap given during a fast move waits for its end instead of being lost.
      const hold = !!queued && queued.kind !== 'fast' && liveSnap.playerBusy;
      if (!hold) {
        queuedCmdRef.current = null;
        setQueuedLabel(null);
      }
      const idle = autoTap ? { kind: 'fast' as const } : { kind: 'idle' as const };
      const cmd = hold ? idle : queued ?? idle;
      const next = ctrl.step(cmd);
      // A held order no longer applies once the active Pokémon has changed (KO).
      if (hold && (next.pendingSwitch || next.frame.active[0] !== liveSnap.frame.active[0])) {
        queuedCmdRef.current = null;
        setQueuedLabel(null);
      }
      setLiveSnap(next);
      triggerFrameAudio(next.frame, next.finished, next.winner);
      // Soft chime when one of the player's charged bubbles crosses ready threshold!
      const actA = rosterA[next.frame.active[0]]?.fighter;
      if (actA && sfxOn) {
        actA.charged.forEach((m, ci) => {
          const isReady = next.frame.energy[0] >= m.energy;
          if (isReady && !prevReadyRef.current[ci]) playBattleSfx('ready', sfxOn);
          prevReadyRef.current[ci] = isReady;
        });
      }
    }, (() => {
      // Time since the last turn started (its step and render included); after a pause or a prompt, a full turn.
      const since = performance.now() - lastTickRef.current;
      return since <= 2 * interval ? Math.max(0, interval - since) : interval;
    })());
    return () => window.clearTimeout(id);
  }, [mode, liveRunning, liveSnap, autoTap, speed, sfxOn, rosterA]);

  if (!frame || !rosterA.length || !rosterB.length) return null;

  const slotA = frame.active[0];
  const slotB = frame.active[1];
  const metaA = rosterA[slotA] ?? rosterA[0]!;
  const metaB = rosterB[slotB] ?? rosterB[0]!;
  const formA = frame.forms[0];
  const formB = frame.forms[1];
  const activeMovesA: { fast: BattleMove; charged: BattleMove[] } =
    formA && metaA.fighter.forms?.[formA] ? metaA.fighter.forms[formA]! : metaA.fighter;
  const activeMovesB: { fast: BattleMove; charged: BattleMove[] } =
    formB && metaB.fighter.forms?.[formB] ? metaB.fighter.forms[formB]! : metaB.fighter;

  const isTeam = rosterA.length > 1 || rosterB.length > 1;
  const hpPctA = Math.max(0, Math.min(100, (100 * frame.hp[0]) / Math.max(1, frame.hpMax[0])));
  const hpPctB = Math.max(0, Math.min(100, (100 * frame.hp[1]) / Math.max(1, frame.hpMax[1])));

  // Derive per-frame animations, VFX bursts, shield domes, callout banner & floating tags.
  const actions: TeamFrameAction[] = frame.actions;
  const chargedAct = actions.find((a) => a.kind === 'charged');
  const shake = !!chargedAct && chargedAct.kind === 'charged' && !chargedAct.shielded && frame.turn > 0;
  const shieldTarget: 0 | 1 | null =
    chargedAct && chargedAct.kind === 'charged' && chargedAct.shielded ? ((1 - chargedAct.side) as 0 | 1) : null;
  const vfxTarget: { side: 0 | 1; type: PokemonType; shielded: boolean } | null =
    chargedAct && chargedAct.kind === 'charged'
      ? { side: (1 - chargedAct.side) as 0 | 1, type: chargedAct.moveType, shielded: chargedAct.shielded }
      : null;

  const animClass = (side: 0 | 1): string => {
    if (frame.hp[side] <= 0) return 'pvp-faint';
    const opp = (1 - side) as 0 | 1;
    if (actions.some((a) => a.kind === 'switch' && a.side === side)) return 'pvp-enter';
    if (actions.some((a) => a.kind === 'charged' && a.side === side)) return side === 0 ? 'pvp-charge-a' : 'pvp-charge-b';
    if (actions.some((a) => a.kind === 'charged' && a.side === opp && !a.shielded)) return side === 0 ? 'pvp-hit-a' : 'pvp-hit-b';
    if (actions.some((a) => a.kind === 'fast' && a.side === side)) return side === 0 ? 'pvp-lunge-a' : 'pvp-lunge-b';
    if (actions.some((a) => a.kind === 'fast' && a.side === opp)) return side === 0 ? 'pvp-hit-a' : 'pvp-hit-b';
    return side === 0 ? 'pvp-fighter-idle' : 'pvp-fighter-idle-b';
  };

  const floats: FloatingTag[] = [];
  let offA = 0;
  let offB = 0;
  const pushFloat = (side: 0 | 1, text: string, tone: FloatingTag['tone'], key: string) => {
    const offset = side === 0 ? offA++ : offB++;
    floats.push({ id: `${frame.turn}-${key}`, side, text, tone, offset });
  };
  actions.forEach((a, k) => {
    if (a.kind === 'charged') {
      const tgt = (1 - a.side) as 0 | 1;
      if (a.caught) pushFloat(tgt, 'CATCH !', 'cmp', `cat-${k}`);
      if (a.cmp) pushFloat(a.side, 'CMP !', 'cmp', `cmp-${k}`);
      if (a.absorbed) {
        pushFloat(tgt, lang === 'fr' ? 'Déguisement brisé !' : 'Disguise busted!', 'shield', `abs-${k}`);
      } else if (a.shielded) {
        pushFloat(tgt, lang === 'fr' ? 'Bloqué !' : 'Blocked!', 'shield', `sh-${k}`);
        // A shield spent with Mimikyu's Disguise up keeps the Disguise for later.
        if (hasDisguise(frame.forms[tgt])) pushFloat(tgt, lang === 'fr' ? 'Déguisement gardé !' : 'Disguise kept!', 'shield', `dk-${k}`);
      } else {
        const ucTag = a.chargeMult && a.chargeMult < 0.99 ? ` (${Math.round(a.chargeMult * 100)}%)` : '';
        pushFloat(tgt, `−${a.damage}${ucTag}`, a.effTag === 'super' ? 'super' : a.effTag === 'resisted' ? 'resisted' : 'dmg', `cd-${k}`);
        if (a.effTag === 'super') pushFloat(tgt, t.battle_super_eff, 'super', `cse-${k}`);
        else if (a.effTag === 'resisted') pushFloat(tgt, t.battle_resisted, 'resisted', `cr-${k}`);
      }
      if (a.buffs) {
        a.buffs.forEach((b, bi) => {
          const parts: string[] = [];
          if (b.atk) parts.push(`${t.stat_atk} ${b.atk > 0 ? `+${b.atk}` : b.atk}`);
          if (b.def) parts.push(`${t.stat_def} ${b.def > 0 ? `+${b.def}` : b.def}`);
          const pos = b.atk + b.def > 0;
          pushFloat(b.side, `${parts.join(' ')} ${pos ? '▲' : '▼'}`, pos ? 'buff' : 'debuff', `bf-${k}-${bi}`);
        });
      }
      if (a.freeTurns && a.freeTurns > 0) {
        pushFloat(a.side, `+${a.freeTurns}t ${lang === 'fr' ? 'offerts' : 'given'}`, 'meta', `ft-${k}`);
      }
    } else if (a.kind === 'fast') {
      const tgt = (1 - a.side) as 0 | 1;
      pushFloat(tgt, `−${a.damage}`, a.effTag === 'super' ? 'super' : a.effTag === 'resisted' ? 'resisted' : 'dmg', `fd-${k}`);
    } else if (a.kind === 'form') {
      // A busted Disguise already has its tag (above).
      if (a.to !== 'mimikyu_busted') {
        const txt = formChangeText(a.from, a.to, lang);
        pushFloat(a.side, lang === 'fr' ? `${txt} !` : `${txt}!`, 'cmp', `fm-${k}`);
      }
      // Cramorant's Gulp Missile hits the attacker.
      if (a.damage) pushFloat((1 - a.side) as 0 | 1, `−${a.damage}`, 'dmg', `gm-${k}`);
    } else if (a.kind === 'switch') {
      pushFloat(a.side, lang === 'fr' ? 'Relève !' : 'Switch!', 'meta', `sw-${k}`);
    }
  });

  const handlePlayToggle = () => {
    if (mode === 'play') {
      setLiveRunning((r) => !r);
      return;
    }
    if (safeIdx >= frames.length - 1) {
      onFrameChange(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  };

  const handleReplay = () => {
    if (mode === 'play') {
      startLive();
      return;
    }
    onFrameChange(0);
    setPlaying(true);
  };

  const handleStep = (delta: number) => {
    if (mode === 'play') return;
    setPlaying(false);
    const next = Math.max(0, Math.min(frames.length - 1, safeIdx + delta));
    onFrameChange(next);
    if (frames[next]) triggerFrameAudio(frames[next]!, next >= frames.length - 1, winner);
  };

  const queueCharged = (ci: number, label: string) => {
    if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield || liveSnap.pendingSwitch) return;
    queuedCmdRef.current = { kind: 'charged', index: ci, ...(chargeMult < 1 ? { chargeMult } : {}) };
    setQueuedLabel(chargeMult < 1 ? `${label} ${Math.round(chargeMult * 100)}%` : label);
    if (!liveRunning) setLiveRunning(true);
  };

  const queueSwitch = (toIdx: number, label: string) => {
    if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield) return;
    if (liveSnap.pendingSwitch) {
      const next = liveRef.current?.chooseSwitch(toIdx);
      if (next) {
        setLiveSnap(next);
        playBattleSfx('switch', sfxOn);
      }
      return;
    }
    if (frame.switchCd[0] > 0 || toIdx === slotA || (frame.roster[0][toIdx]?.hp ?? 0) <= 0) return;
    queuedCmdRef.current = { kind: 'switch', toIndex: toIdx };
    setQueuedLabel(label);
  };

  const handleStageTap = () => {
    if (mode !== 'play' || !liveSnap || liveSnap.finished || liveSnap.pendingShield || liveSnap.pendingSwitch) return;
    if (!queuedCmdRef.current) queuedCmdRef.current = { kind: 'fast' };
    if (!liveRunning) setLiveRunning(true);
  };

  const showEnemyEnergy = mode === 'auto' || coachMode;
  const calloutName =
    chargedAct && chargedAct.kind === 'charged'
      ? `${chargedAct.side === 0 ? metaA.shortName ?? metaA.name : metaB.shortName ?? metaB.name} · ${moveLabel(chargedAct.side, chargedAct.side === 0 ? slotA : slotB, chargedAct.move)}`
      : null;

  return (
    <div
      className="mt-3 overflow-hidden rounded-[20px] border border-line bg-card shadow-card"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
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
      }}
      aria-label={t.battle_arena_label}
    >
      {/* Stadium Canvas */}
      <div
        key={shake ? `sk-${frame.turn}` : 'sk-idle'}
        data-league={league}
        onClick={handleStageTap}
        className={`pvp-stage ${shake ? 'pvp-stage-shake' : ''} ${mode === 'play' ? 'cursor-pointer' : ''} px-2.5 pb-2.5 pt-2.5 sm:px-4 sm:pb-3.5 sm:pt-3`}
      >
        {/* Architectural Stadium SVG: Floodlights, Perspective Pitch & Center Poké Ball */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 640 340"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {/* Light beams */}
          <polygon points="80,0 170,0 280,190 40,190" fill="white" fillOpacity="0.06" />
          <polygon points="470,0 560,0 600,190 360,190" fill="white" fillOpacity="0.06" />
          {/* Horizon stadium rail */}
          <path d="M0 162 Q320 132 640 162" stroke="white" strokeOpacity="0.22" strokeWidth="2" fill="none" />
          <path d="M0 172 Q320 144 640 172" stroke="white" strokeOpacity="0.1" strokeWidth="1" fill="none" />
          {/* Perspective court ellipses */}
          <ellipse cx="320" cy="238" rx="310" ry="78" fill="none" stroke="white" strokeOpacity="0.14" strokeWidth="2" />
          <ellipse cx="320" cy="238" rx="112" ry="28" fill="none" stroke="white" strokeOpacity="0.18" strokeWidth="2" />
          <line x1="12" y1="238" x2="208" y2="238" stroke="white" strokeOpacity="0.16" strokeWidth="2" />
          <line x1="432" y1="238" x2="628" y2="238" stroke="white" strokeOpacity="0.16" strokeWidth="2" />
          <ellipse cx="320" cy="238" rx="28" ry="8" fill="white" fillOpacity="0.14" stroke="white" strokeOpacity="0.28" strokeWidth="1.5" />
          {/* Podium pads under each fighter */}
          <ellipse cx="165" cy="248" rx="82" ry="18" fill="black" fillOpacity="0.28" />
          <ellipse cx="475" cy="208" rx="70" ry="15" fill="black" fillOpacity="0.24" />
        </svg>

        {/* TOP HUD — Trainer status bars, shields, Poké Balls (3v3), clock */}
        <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 sm:gap-3">
          <HudBar
            align="left"
            name={metaA.shortName ?? metaA.name}
            cp={metaA.fighter.cp}
            shadow={metaA.shadow}
            hp={frame.hp[0]}
            hpMax={frame.hpMax[0]}
            pct={hpPctA}
            shields={frame.shields[0]}
            atkStage={frame.atkStage[0]}
            defStage={frame.defStage[0]}
            roster={isTeam ? frame.roster[0] : undefined}
            activeSlot={slotA}
            form={formState(frame.forms[0], lang)}
          />

          <div className="flex flex-col items-center rounded-xl bg-black/45 px-2 py-1 text-center backdrop-blur-xs ring-1 ring-white/15">
            <span className="tnum text-xs font-extrabold leading-tight tracking-tight sm:text-sm">{formatClock(frame.clock ?? frame.turn)}</span>
            <span className="tnum text-[10px] font-semibold leading-tight text-white/75">
              T{frame.turn} · {((frame.clock ?? frame.turn) / 2).toLocaleString(lang, { minimumFractionDigits: 1 })}s
            </span>
          </div>

          <HudBar
            align="right"
            name={metaB.shortName ?? metaB.name}
            cp={metaB.fighter.cp}
            shadow={metaB.shadow}
            hp={frame.hp[1]}
            hpMax={frame.hpMax[1]}
            pct={hpPctB}
            shields={frame.shields[1]}
            atkStage={frame.atkStage[1]}
            defStage={frame.defStage[1]}
            roster={isTeam ? frame.roster[1] : undefined}
            activeSlot={slotB}
            form={formState(frame.forms[1], lang)}
          />
        </div>

        {/* CENTER STAGE — Pokémon sprites, Shadow auras, Charged VFX, Shield domes, Floating combat numbers */}
        <div className="relative z-10 mx-auto my-1 grid h-[146px] max-w-2xl grid-cols-2 items-center sm:h-[186px]">
          {/* Side A (Foreground left, facing right) */}
          <div className="relative flex h-full items-end justify-center pb-2 sm:pb-3">
            {metaA.shadow && frame.hp[0] > 0 && (
              <div
                className="pvp-shadow-aura pointer-events-none absolute bottom-3 h-24 w-24 rounded-full sm:h-32 sm:w-32"
                style={{
                  background: 'radial-gradient(circle, rgb(168 85 247 / 0.52) 0%, rgb(126 34 206 / 0.22) 52%, transparent 74%)',
                }}
                aria-hidden="true"
              />
            )}
            <div key={`a-${slotA}-${frame.turn}`} className={`relative ${animClass(0)}`}>
              <div className="scale-x-[-1]">
                {metaA.variant ? (
                  <Sprite idx={idx} variant={metaA.variant} size={118} className="h-[96px] w-[96px] drop-shadow-[0_8px_14px_rgba(0,0,0,0.45)] sm:h-[128px] sm:w-[128px]" />
                ) : (
                  <div className="h-24 w-24 rounded-full bg-white/15" />
                )}
              </div>
            </div>
            {vfxTarget?.side === 0 && !vfxTarget.shielded && <ChargedVfx key={`vfx-a-${frame.turn}`} type={vfxTarget.type} />}
            {shieldTarget === 0 && <ShieldDome key={`sh-a-${frame.turn}`} />}
            <FloatingLayer tags={floats.filter((f) => f.side === 0)} />
          </div>

          {/* Side B (Midground right, facing left) */}
          <div className="relative flex h-full items-center justify-center pb-5 sm:pb-7">
            {metaB.shadow && frame.hp[1] > 0 && (
              <div
                className="pvp-shadow-aura pointer-events-none absolute bottom-7 h-20 w-20 rounded-full sm:h-28 sm:w-28"
                style={{
                  background: 'radial-gradient(circle, rgb(168 85 247 / 0.52) 0%, rgb(126 34 206 / 0.22) 52%, transparent 74%)',
                }}
                aria-hidden="true"
              />
            )}
            <div key={`b-${slotB}-${frame.turn}`} className={`relative ${animClass(1)}`}>
              {metaB.variant ? (
                <Sprite idx={idx} variant={metaB.variant} size={108} className="h-[88px] w-[88px] drop-shadow-[0_8px_14px_rgba(0,0,0,0.45)] sm:h-[118px] sm:w-[118px]" />
              ) : (
                <div className="h-20 w-20 rounded-full bg-white/15" />
              )}
            </div>
            {vfxTarget?.side === 1 && !vfxTarget.shielded && <ChargedVfx key={`vfx-b-${frame.turn}`} type={vfxTarget.type} />}
            {shieldTarget === 1 && <ShieldDome key={`sh-b-${frame.turn}`} />}
            <FloatingLayer tags={floats.filter((f) => f.side === 1)} />
          </div>

          {/* Sleek Charged Move Callout Ribbon */}
          {calloutName && chargedAct && chargedAct.kind === 'charged' && (
            <div
              key={`call-${frame.turn}-${chargedAct.side}`}
              className="pvp-callout pointer-events-none absolute bottom-0 left-1/2 z-20 flex max-w-[92%] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold text-white shadow-lg ring-1 ring-white/40"
              style={{
                background: `linear-gradient(90deg, ${TYPE_COLORS[chargedAct.moveType] ?? '#334155'}, rgb(15 23 42 / 0.88))`,
              }}
            >
              <span className="truncate">{calloutName}</span>
              {chargedAct.shielded && (
                <span className="shrink-0 rounded-full bg-white/20 px-1.5 py-px text-[10px]">
                  {chargedAct.absorbed ? '✨' : '🛡️'}
                </span>
              )}
            </div>
          )}

          {/* Subtle tap-to-start button when parked at turn 0 before first press */}
          {mode === 'auto' && !playing && safeIdx === 0 && frames.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePlayToggle();
              }}
              className="pvp-press absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-black/65 px-4 py-2 text-xs font-extrabold text-white shadow-xl ring-1 ring-white/40 backdrop-blur-xs hover:bg-black/80 sm:text-sm"
            >
              <span aria-hidden="true">▶</span>
              <span>{t.battle_watch_auto}</span>
            </button>
          )}
        </div>

        {/* BOTTOM HUD — Authentic circular Charged Move energy bubbles (both sides in Auto; player + bench switches in Play) */}
        <div
          className="relative z-10 mt-1 flex flex-wrap items-end justify-between gap-2 rounded-2xl bg-black/35 px-2.5 py-2 backdrop-blur-xs ring-1 ring-white/12 sm:px-3"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Side A charged orbs */}
          <div className="flex items-end gap-2 sm:gap-2.5">
            {activeMovesA.charged.map((m, ci) => {
              const lbl = moveLabel(0, slotA, m.id);
              const ready = frame.energy[0] >= m.energy;
              const doubleReady = frame.energy[0] >= m.energy * 2;
              const fastLeft = ready
                ? 0
                : Math.ceil((m.energy - frame.energy[0]) / Math.max(1, activeMovesA.fast.energyGain));
              return (
                <EnergyOrb
                  key={`${slotA}-${m.id}`}
                  move={m}
                  label={lbl}
                  energy={frame.energy[0]}
                  fastLeft={fastLeft}
                  ready={ready}
                  doubleReady={doubleReady}
                  interactive={mode === 'play' && ready && !liveSnap?.finished}
                  queued={queuedLabel === lbl}
                  onClick={() => queueCharged(ci, lbl)}
                />
              );
            })}
            <div className="hidden flex-col pb-1 text-[10px] leading-tight text-white/75 sm:flex">
              <span className="tnum font-bold text-white">{frame.energy[0]} E</span>
              <span className="tnum">×{frame.fastHits[0]}</span>
            </div>
          </div>

          {/* Center status badge + Undercharge picker in Interactive mode */}
          {mode === 'play' && (
            <div className="order-last flex w-full flex-wrap items-center justify-center gap-1.5 text-[11px] text-white/85 sm:order-none sm:w-auto">
              <button
                type="button"
                onClick={() => setAutoTap((v) => !v)}
                className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${autoTap ? 'bg-go/30 text-white ring-go' : 'bg-white/10 text-white/75 ring-white/20'}`}
              >
                {autoTap ? t.battle_autotap_on : t.battle_autotap_off}
              </button>
              <button
                type="button"
                onClick={() => setCoachMode((v) => !v)}
                className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${coachMode ? 'bg-sky/35 text-white ring-sky' : 'bg-white/10 text-white/75 ring-white/20'}`}
              >
                {t.battle_coach}
              </button>
              <span className="inline-flex items-center overflow-hidden rounded-full bg-black/40 ring-1 ring-white/20" title={t.battle_undercharge_hint}>
                {([1, 0.75, 0.5, 0.25] as const).map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    onClick={() => setChargeMult(cm)}
                    className={`tnum px-1.5 py-0.5 text-[10px] font-bold ${chargeMult === cm ? 'bg-amber-400 text-slate-950' : 'text-white/70 hover:text-white'}`}
                  >
                    {Math.round(cm * 100)}%
                  </button>
                ))}
              </span>
              {queuedLabel && <span className="truncate rounded-full bg-amber-400/25 px-2 py-0.5 font-bold text-amber-200">{queuedLabel}…</span>}
            </div>
          )}

          {/* Side B orbs (auto / coach) OR Player 3v3 Bench Switch buttons (play) */}
          {mode === 'play' && isTeam ? (
            <div className="flex items-center gap-1.5">
              {rosterA.map((rm, rIdx) => {
                if (rIdx === slotA) return null;
                const snap = frame.roster[0][rIdx];
                const alive = (snap?.hp ?? 0) > 0;
                const locked = !liveSnap?.pendingSwitch && frame.switchCd[0] > 0;
                const cdSec = Math.ceil(frame.switchCd[0] / 2);
                const hpPct = snap ? Math.round((100 * snap.hp) / Math.max(1, snap.hpMax)) : 0;
                return (
                  <button
                    key={rIdx}
                    type="button"
                    disabled={!alive || locked}
                    onClick={() => queueSwitch(rIdx, rm.shortName ?? rm.name)}
                    className={`pvp-press relative flex flex-col items-center rounded-xl px-2 py-1 ring-1 ${alive && !locked ? 'bg-white/15 ring-white/40 hover:bg-white/25' : 'bg-black/40 opacity-50 ring-white/15'}`}
                    aria-label={`${t.battle_switch_to} ${rm.name}`}
                  >
                    {rm.variant && <Sprite idx={idx} variant={rm.variant} size={32} />}
                    <div className="mt-0.5 h-1 w-9 overflow-hidden rounded-full bg-black/50">
                      <div className="h-full" style={{ width: `${hpPct}%`, background: hpColor(hpPct) }} />
                    </div>
                    {alive && !locked && (
                      <span
                        className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-black leading-none text-slate-950 shadow ring-1 ring-black/30"
                        aria-hidden="true"
                      >
                        ⇄
                      </span>
                    )}
                    {locked && alive && (
                      <span className="tnum absolute inset-0 flex items-center justify-center rounded-xl bg-black/65 text-xs font-extrabold text-white">
                        {cdSec}s
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : showEnemyEnergy ? (
            <div className="flex items-end gap-1.5 sm:gap-2">
              <div className="hidden flex-col items-end pb-1 text-[10px] leading-tight text-white/75 sm:flex">
                <span className="tnum font-bold text-white">{frame.energy[1]} E</span>
                <span className="tnum">×{frame.fastHits[1]}</span>
              </div>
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
                    compact
                  />
                );
              })}
            </div>
          ) : (
            <div className="text-right text-[11px] font-semibold text-white/65">
              <span className="tnum block">{frame.fastHits[1]} {lang === 'fr' ? 'imm.' : 'fast'}</span>
              <span className="text-[10px] text-white/50">{t.battle_enemy_hidden}</span>
            </div>
          )}
        </div>

        {/* Interactive Shield Prompt Overlay */}
        {mode === 'play' && liveSnap?.pendingShield && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/60 p-4 text-center backdrop-blur-[2px]"
            role="alertdialog"
            aria-label={t.battle_shield_prompt}
          >
            <p className="text-sm font-extrabold text-white sm:text-base">{t.battle_incoming_attack(metaB.shortName ?? metaB.name)}</p>
            {coachMode ? (
              <p className="tnum mt-1 rounded-full bg-white/15 px-3 py-0.5 text-xs font-bold text-amber-200">
                {moveLabel(1, slotB, liveSnap.pendingShield.moveId)} · {liveSnap.pendingShield.damage} {t.battle_damage}
                {liveSnap.pendingShield.damage >= frame.hp[0] ? ' (K.O. !)' : ''}
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-white/75">{t.battle_shield_hint(frame.shields[0])}</p>
            )}
            <div className="mt-3 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = liveRef.current?.answerShield(true);
                  if (next) {
                    setLiveSnap(next);
                    triggerFrameAudio(next.frame, next.finished, next.winner);
                  }
                }}
                className="pvp-press flex min-h-11 items-center gap-2 rounded-full bg-gradient-to-b from-pink-400 to-rose-600 px-5 text-sm font-extrabold text-white shadow-lg ring-2 ring-white/75"
              >
                <span aria-hidden="true">🛡️</span>
                {t.battle_use_shield} ({frame.shields[0]})
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = liveRef.current?.answerShield(false);
                  if (next) {
                    setLiveSnap(next);
                    triggerFrameAudio(next.frame, next.finished, next.winner);
                  }
                }}
                className="pvp-press min-h-11 rounded-full bg-white/15 px-5 text-sm font-bold text-white ring-1 ring-white/40 hover:bg-white/25"
              >
                {t.battle_no_shield}
              </button>
            </div>
          </div>
        )}

        {/* Interactive Forced Switch Overlay (3v3 KO) */}
        {mode === 'play' && liveSnap?.pendingSwitch && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/65 p-4 text-center backdrop-blur-[2px]"
          >
            <p className="text-sm font-extrabold text-white sm:text-base">{t.battle_choose_next}</p>
            <div className="mt-3 flex gap-3">
              {rosterA.map((rm, rIdx) => {
                const snap = frame.roster[0][rIdx];
                if (!snap || snap.hp <= 0) return null;
                return (
                  <button
                    key={rIdx}
                    type="button"
                    onClick={() => queueSwitch(rIdx, rm.name)}
                    className="pvp-press flex flex-col items-center rounded-2xl bg-white/15 px-4 py-2.5 ring-1 ring-white/40 hover:bg-white/25"
                  >
                    {rm.variant && <Sprite idx={idx} variant={rm.variant} size={52} />}
                    <span className="mt-1 text-xs font-bold text-white">{rm.shortName ?? rm.name}</span>
                    <span className="tnum text-[10px] text-white/75">
                      {snap.hp}/{snap.hpMax} · {snap.energy} E
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Final Verdict Overlay Banner */}
        {isEnd && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-4 top-1/2 z-20 mx-auto flex max-w-xs -translate-y-1/2 flex-col items-center rounded-2xl bg-black/72 px-4 py-3 text-center shadow-2xl ring-1 ring-white/30 backdrop-blur-sm"
          >
            <span
              className={`text-base font-black tracking-tight sm:text-lg ${activeWinner === 0 ? 'text-emerald-300' : activeWinner === 1 ? 'text-rose-300' : 'text-amber-200'}`}
            >
              {activeWinner === 0
                ? t.battle_victory
                : activeWinner === 1
                  ? t.battle_defeat
                  : t.battle_draw}
            </span>
            <span className="tnum mt-0.5 text-xs text-white/85">
              {mode === 'auto' ? `${t.battle_rating} ${rating[0]} – ${rating[1]} · ` : ''}
              {((frame.clock ?? frame.turn) / 2).toLocaleString(lang, { minimumFractionDigits: 1 })} s
            </span>
            {mode === 'auto' && chargedThrown > 0 && frame.clock === undefined && (
              <span className="tnum mt-0.5 text-[11px] text-white/65" title={t.battle_time_estimate_hint}>
                {t.battle_time_estimate(Math.round(frame.turn / 2 + chargedThrown * CHARGED_SEQUENCE_S), chargedThrown)}
              </span>
            )}
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              <button
                type="button"
                onClick={handleReplay}
                className="pvp-press rounded-full bg-white px-4 py-1 text-xs font-extrabold text-slate-900 shadow"
              >
                ↺ {t.battle_replay}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* DOCKED PLAYBACK & MODE TOOLBAR */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-paper-2/60 px-2.5 py-2 sm:px-3">
        <button
          type="button"
          onClick={handlePlayToggle}
          className="pvp-press inline-flex min-h-8 items-center gap-1 rounded-lg bg-ink px-3 text-xs font-bold text-card"
        >
          <span aria-hidden="true">{(mode === 'play' ? liveRunning : playing) ? '⏸' : '▶'}</span>
          <span>{(mode === 'play' ? liveRunning : playing) ? t.battle_pause : t.battle_play}</span>
        </button>
        <button
          type="button"
          onClick={handleReplay}
          title={t.battle_replay}
          aria-label={t.battle_replay}
          className="pvp-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-card text-xs font-bold text-ink hover:bg-paper-2"
        >
          ↺
        </button>

        {mode === 'auto' && (
          <div className="flex items-center rounded-lg border border-line bg-card">
            <button
              type="button"
              disabled={safeIdx <= 0}
              onClick={() => handleStep(-1)}
              aria-label={t.battle_step_prev}
              className="pvp-press h-8 w-7 text-xs font-bold text-ink disabled:opacity-35"
            >
              ◀
            </button>
            <span className="tnum border-x border-line px-1.5 text-[11px] font-semibold text-ink-2">
              {safeIdx}/{Math.max(0, frames.length - 1)}
            </span>
            <button
              type="button"
              disabled={safeIdx >= frames.length - 1}
              onClick={() => handleStep(1)}
              aria-label={t.battle_step_next}
              className="pvp-press h-8 w-7 text-xs font-bold text-ink disabled:opacity-35"
            >
              ▶
            </button>
          </div>
        )}

        {/* Speed pills */}
        <div className="flex items-center gap-0.5 rounded-lg border border-line bg-card p-0.5">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              aria-pressed={speed === sp}
              className={`tnum rounded-md px-1.5 py-1 text-[11px] font-bold transition ${speed === sp ? 'bg-go text-white' : 'text-ink-2 hover:bg-paper-2'}`}
            >
              ×{sp}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setSfxOn((v) => !v)}
          aria-pressed={sfxOn}
          aria-label={sfxOn ? t.battle_sfx_off : t.battle_sfx_on}
          title={sfxOn ? t.battle_sfx_off : t.battle_sfx_on}
          className="pvp-press ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-card text-sm"
        >
          {sfxOn ? '🔊' : '🔇'}
        </button>

        {allowInteractive && (
          <div className="flex items-center rounded-lg border border-line bg-card p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={exitPlayMode}
              aria-pressed={mode === 'auto'}
              className={`rounded-md px-2 py-1 ${mode === 'auto' ? 'bg-ink text-card' : 'text-ink-2'}`}
            >
              {t.battle_mode_auto}
            </button>
            <button
              type="button"
              onClick={enterPlayMode}
              aria-pressed={mode === 'play'}
              className={`rounded-md px-2 py-1 ${mode === 'play' ? 'bg-berry text-white' : 'text-ink-2'}`}
            >
              🎮 {t.battle_mode_play}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function HudBar({
  align,
  name,
  cp,
  shadow,
  hp,
  hpMax,
  pct,
  shields,
  atkStage,
  defStage,
  roster,
  activeSlot,
  form,
}: {
  align: 'left' | 'right';
  name: string;
  cp?: number;
  shadow?: boolean;
  hp: number;
  hpMax: number;
  pct: number;
  shields: number;
  atkStage: number;
  defStage: number;
  roster?: { hp: number; hpMax: number }[];
  activeSlot: number;
  /** The lasting state of a form-changing Pokémon (Disguise, prey in mouth, stance…). */
  form?: FormState | null;
}) {
  const right = align === 'right';
  return (
    <div className={`min-w-0 ${right ? 'text-right' : 'text-left'}`}>
      <div className={`flex items-center gap-1 ${right ? 'flex-row-reverse' : ''}`}>
        <span className="truncate text-xs font-extrabold leading-tight drop-shadow sm:text-sm">{name}</span>
        {shadow && (
          <span className="shrink-0 text-[10px]" title="Shadow" aria-label="Shadow">
            🔥
          </span>
        )}
        {cp !== undefined && (
          <span className="tnum hidden shrink-0 text-[10px] font-bold text-white/75 sm:inline">{cp} PC</span>
        )}
      </div>

      {/* HP Bar with delayed white damage trail */}
      <div className="relative mt-1 h-2.5 w-full overflow-hidden rounded-full bg-black/50 ring-1 ring-white/30">
        <div
          className={`pvp-hp-trail absolute top-0 h-full bg-white/80 ${right ? 'right-0' : 'left-0'}`}
          style={{ width: `${pct}%` }}
        />
        <div
          className={`pvp-hp-actual absolute top-0 h-full ${right ? 'right-0' : 'left-0'}`}
          style={{ width: `${pct}%`, backgroundColor: hpColor(pct) }}
        />
      </div>

      {/* Shields + HP number + 3v3 Poké Ball indicators + Stage chips */}
      <div className={`mt-1 flex flex-wrap items-center gap-1 text-[10px] ${right ? 'flex-row-reverse' : ''}`}>
        <span className="tnum font-bold text-white/90">
          {hp}/{hpMax}
        </span>
        <span className="inline-flex items-center gap-0.5" aria-label={`${shields} shields`}>
          {[0, 1].map((si) => (
            <ShieldPip key={si} active={si < shields} />
          ))}
        </span>
        {roster && (
          <span className="inline-flex items-center gap-0.5">
            {roster.map((m, ri) => (
              <span
                key={ri}
                className={`inline-block h-2.5 w-2.5 rounded-full ring-1 ring-white/70 ${
                  m.hp <= 0 ? 'bg-slate-600/70 opacity-45' : ri === activeSlot ? 'bg-rose-400 scale-110' : 'bg-white'
                }`}
              />
            ))}
          </span>
        )}
        {atkStage !== 0 && (
          <span className={`tnum rounded px-1 font-extrabold ${atkStage > 0 ? 'bg-sky-400/35 text-sky-100' : 'bg-rose-500/45 text-rose-100'}`}>
            A{atkStage > 0 ? `+${atkStage}` : atkStage}
          </span>
        )}
        {defStage !== 0 && (
          <span className={`tnum rounded px-1 font-extrabold ${defStage > 0 ? 'bg-emerald-400/35 text-emerald-100' : 'bg-amber-500/45 text-amber-100'}`}>
            D{defStage > 0 ? `+${defStage}` : defStage}
          </span>
        )}
        {form && <span className={`whitespace-nowrap rounded-full px-1.5 font-extrabold ring-1 ${FORM_TONE[form.tone]}`}>{form.label}</span>}
      </div>
    </div>
  );
}

function ShieldPip({ active }: { active: boolean }) {
  return (
    <svg width="13" height="14" viewBox="0 0 14 16" aria-hidden="true" className={active ? 'opacity-100' : 'opacity-22'}>
      <path
        d="M7 1 13 4v4.5c0 3.3-2.5 5.6-6 6.5-3.5-.9-6-3.2-6-6.5V4L7 1Z"
        fill={active ? '#f472b6' : '#334155'}
        stroke="#ffffff"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function EnergyOrb({
  move,
  label,
  energy,
  fastLeft,
  ready,
  doubleReady,
  compact = false,
  interactive = false,
  queued = false,
  onClick,
}: {
  move: BattleMove;
  label: string;
  energy: number;
  fastLeft: number;
  ready: boolean;
  doubleReady: boolean;
  compact?: boolean;
  interactive?: boolean;
  queued?: boolean;
  onClick?: () => void;
}) {
  const color = TYPE_COLORS[move.type] ?? '#475569';
  const fillPct = Math.max(0, Math.min(100, (100 * energy) / Math.max(1, move.energy)));
  const size = compact ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-12 w-12 sm:h-14 sm:w-14';
  const body = (
    <div className="flex flex-col items-center">
      <div
        className={`relative flex items-center justify-center overflow-hidden rounded-full bg-slate-900/80 ring-2 ${
          doubleReady ? 'ring-amber-300' : ready ? 'ring-white' : 'ring-white/30'
        } ${ready ? 'pvp-orb-ready' : ''} ${queued ? 'scale-95 ring-amber-300' : ''} ${size}`}
        style={{ ['--orb-glow' as string]: color }}
      >
        <div
          className="absolute inset-0 transition-[clip-path] duration-150 ease-out"
          style={{ background: color, clipPath: `inset(${100 - fillPct}% 0 0 0)` }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'radial-gradient(circle at 32% 28%, rgb(255 255 255 / 0.34), transparent 58%)' }}
        />
        <span className="tnum relative z-10 text-[11px] font-black leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] sm:text-xs">
          {doubleReady ? '×2' : ready ? '⚡' : fastLeft}
        </span>
      </div>
      <span className={`mt-1 truncate text-center text-[10px] font-bold leading-tight text-white/95 drop-shadow ${compact ? 'max-w-[54px]' : 'max-w-[68px] sm:max-w-[84px]'}`}>
        {label}
      </span>
      <span className="tnum text-[9px] leading-none text-white/65">
        {Math.min(energy, move.energy)}/{move.energy}
      </span>
    </div>
  );
  if (onClick && interactive) {
    return (
      <button type="button" onClick={onClick} className="pvp-press cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-white rounded-xl">
        {body}
      </button>
    );
  }
  return body;
}

function ShieldDome() {
  return (
    <svg
      viewBox="0 0 120 120"
      className="pvp-shield-pop pointer-events-none absolute inset-0 m-auto h-28 w-28 sm:h-36 sm:w-36"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="pvpShGrad" cx="40%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#fdf2f8" stopOpacity="0.82" />
          <stop offset="55%" stopColor="#ec4899" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#be185d" stopOpacity="0.88" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="50" fill="url(#pvpShGrad)" stroke="#ffffff" strokeWidth="2.5" />
      <polygon points="60,20 94,40 94,80 60,100 26,80 26,40" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.6" />
      <polygon points="60,34 82,47 82,73 60,86 38,73 38,47" fill="none" stroke="#fbcfe8" strokeOpacity="0.65" strokeWidth="1.2" />
    </svg>
  );
}

function ChargedVfx({ type }: { type: PokemonType }) {
  const color = TYPE_COLORS[type] ?? '#38bdf8';
  return (
    <svg
      viewBox="0 0 140 140"
      className="pvp-vfx-burst pointer-events-none absolute inset-0 m-auto h-32 w-32 sm:h-40 sm:w-40"
      aria-hidden="true"
    >
      <circle cx="70" cy="70" r="46" fill={color} fillOpacity="0.34" />
      {type === 'electric' ? (
        <>
          <polyline points="78,12 54,62 74,62 56,126" fill="none" stroke="#fef08a" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="104,26 78,66 94,72 68,112" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : type === 'water' || type === 'ice' ? (
        <>
          <circle cx="70" cy="70" r="34" fill="none" stroke="#e0f2fe" strokeWidth="4" />
          <circle cx="70" cy="70" r="54" fill="none" stroke={color} strokeWidth="3" strokeDasharray="12 8" />
          {type === 'ice' && (
            <path d="M70 16 L78 52 L116 42 L86 70 L116 98 L78 88 L70 124 L62 88 L24 98 L54 70 L24 42 L62 52 Z" fill="#e0f2fe" fillOpacity="0.6" />
          )}
        </>
      ) : type === 'fire' || type === 'dragon' ? (
        <>
          <path d="M70 14 C96 42 114 68 96 104 C82 122 58 122 44 104 C26 68 44 42 70 14 Z" fill={color} fillOpacity="0.65" />
          <circle cx="70" cy="74" r="22" fill="#fef08a" fillOpacity="0.82" />
        </>
      ) : type === 'grass' || type === 'bug' ? (
        <>
          {[0, 60, 120, 180, 240, 300].map((deg) => (
            <ellipse key={deg} cx="70" cy="28" rx="9" ry="18" fill={color} stroke="#ffffff" strokeWidth="1.2" transform={`rotate(${deg} 70 70)`} />
          ))}
        </>
      ) : type === 'psychic' || type === 'ghost' || type === 'fairy' ? (
        <>
          <circle cx="70" cy="70" r="24" fill="none" stroke="#ffffff" strokeWidth="3.5" />
          <circle cx="70" cy="70" r="42" fill="none" stroke={color} strokeWidth="3.5" />
          <circle cx="70" cy="70" r="58" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" />
        </>
      ) : (
        <>
          <line x1="22" y1="22" x2="118" y2="118" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" />
          <line x1="118" y1="22" x2="22" y2="118" stroke={color} strokeWidth="6" strokeLinecap="round" />
          <circle cx="70" cy="70" r="36" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="2.5" />
        </>
      )}
    </svg>
  );
}

const FLOAT_TONE: Record<FloatingTag['tone'], string> = {
  dmg: 'text-white',
  super: 'text-amber-300 text-xs sm:text-sm',
  resisted: 'text-slate-200/80 text-[10px]',
  shield: 'text-pink-200 text-xs sm:text-sm',
  buff: 'text-sky-200 text-[11px]',
  debuff: 'text-rose-200 text-[11px]',
  cmp: 'text-yellow-300 text-[11px]',
  meta: 'text-white/85 text-[10px]',
};

function FloatingLayer({ tags }: { tags: FloatingTag[] }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1 z-20 h-16">
      {tags.slice(0, 4).map((tag) => (
        <span
          key={tag.id}
          className={`pvp-float-text tnum absolute left-1/2 whitespace-nowrap font-black drop-shadow-[0_2px_4px_rgba(0,0,0,0.92)] ${FLOAT_TONE[tag.tone]}`}
          style={{ top: `${tag.offset * 15}px` }}
        >
          {tag.text}
        </span>
      ))}
    </div>
  );
}
