/**
 * Act III of "Les Chroniques de Sinnoh" — Champion Cynthia Piano Jumpscare & Authentic Pokémon Platinum (DPPt) Dual-Screen 6v6 Battle!
 *
 * - Authentic Nintendo DS Pokémon Platinum Top Screen (Sinnoh Champion Hall arena, metallic beveled HUD plates with
 *   exact live-ticking HP numbers on BOTH sides, ultra-slow Gen 4 HP bar drain, cyan EXP bar, 6-Poké Ball trainer
 *   party strip, and dark-slate Platinum dialogue box with bouncing red ▼ caret).
 * - Authentic Nintendo DS Pokémon Platinum Bottom Touch Screen (`ATTAQUE / SAC / POKÉMON / FUITE` main menu,
 *   2×2 type-trimmed Move grid with Gen 4 Phys/Spec/Status icons & PP, 6-slot teal Party touch grid, Bag pocket,
 *   and brushed-steel Poké Ball standby screen during turn playback).
 * - Continuous official DPPt OST playback (`cynthia-piano.mp3` -> `cynthia-battle.mp3` -> `cynthia-victory.mp3`)
 *   that NEVER restarts on Pokémon switches or phase transitions!
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import {
  playG4BattleSfx,
  playSinnohTrack,
  setSinnohPlaybackRate,
  startCynthiaBattleMusic,
  startCynthiaEncounterMusic,
  startCynthiaVictoryMusic,
} from '../lib/cynthiaAudio.js';
import {
  CYNTHIA_TEAM_SPECS,
  ITEM_LABELS,
  STARTER_SPECS,
  TYPE_COLOR,
  TYPE_NAME,
  buildPlayerRoster,
  createCynthiaBattle,
  formatEffectivenessBadge,
  snapshotBattle,
  stepCynthiaBattle,
  type BattleFrameSnapshot,
  type BattleStepEvent,
  type CynthiaBattleState,
  type G4MonState,
  type G4Type,
  type MoveCat,
  type PlayerAction,
  type StarterChoice,
  type StatusId,
  typeEffectiveness,
} from '../lib/cynthiaBattle.js';
import { feedback, playPoketchBeep } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  DPPT_BACK_SPRITE,
  DPPT_SPRITE,
  ITEM_SPRITE,
  completeCynthiaBattle,
  openSinnohSpearPillar,
  type SinnohCynthiaMode,
} from '../lib/sinnohQuest.js';
import { Button, Sheet } from './ui.js';

const CYNTHIA_GEN4_SPRITE = 'https://play.pokemonshowdown.com/sprites/trainers/cynthia-gen4.png';
const CYNTHIA_FALLBACK_SPRITE = 'https://play.pokemonshowdown.com/sprites/trainers/cynthia.png';

const FLEE_LINES_FR = [
  'Impossible de fuir face à la Maîtresse de Sinnoh !',
  'Attends… pourquoi le piano accélère-t-il ?!',
  'Cynthia sourit. Carchacrok bloque la porte de la salle !',
];
const FLEE_LINES_EN = [
  'There’s no running from the Champion of Sinnoh!',
  'Wait… why is the piano playing faster?!',
  'Cynthia smiles. Garchomp is blocking the hall door!',
];

type TouchView = 'menu' | 'moves' | 'party' | 'bag';

function CynthiaSprite({ className = '' }: { className?: string }) {
  const [src, setSrc] = useState(CYNTHIA_GEN4_SPRITE);
  return (
    <img
      src={src}
      alt="Cynthia"
      onError={() => {
        if (src !== CYNTHIA_FALLBACK_SPRITE) setSrc(CYNTHIA_FALLBACK_SPRITE);
      }}
      className={`pk-pixel select-none object-contain ${className}`}
      draggable={false}
    />
  );
}

/** Authentic Pokémon Diamond & Pearl (4G) ultra-slow linear HP bar crawl! (24% max HP/sec in 1× = ~4.2s full OHKO drain!) */
const GEN4_HP_RATE_1X = 0.24;
const GEN4_HP_RATE_2X = 0.56;

function useGen4SlowHp(targetHp: number, maxHp: number, monKey: string, fastSpeed: boolean): number {
  const [shownHp, setShownHp] = useState(targetHp);
  const shownRef = useRef(targetHp);
  const monKeyRef = useRef(monKey);

  useEffect(() => {
    if (monKeyRef.current !== monKey) {
      monKeyRef.current = monKey;
      shownRef.current = targetHp;
      setShownHp(targetHp);
      return;
    }
    if (Math.abs(shownRef.current - targetHp) < 0.05) {
      shownRef.current = targetHp;
      setShownHp(targetHp);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const ratePerSec = Math.max(12, maxHp * (fastSpeed ? GEN4_HP_RATE_2X : GEN4_HP_RATE_1X));
    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      const cur = shownRef.current;
      const diff = targetHp - cur;
      const step = ratePerSec * dt;
      if (Math.abs(diff) <= step) {
        shownRef.current = targetHp;
        setShownHp(targetHp);
        return;
      }
      const next = cur + Math.sign(diff) * step;
      shownRef.current = next;
      setShownHp(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [targetHp, maxHp, monKey, fastSpeed]);

  return shownHp;
}

/** Glossy 2-tone Pokémon Platinum HP bar with amber PV/HP capsule. */
function DppHpBar({ hp, maxHp, fr, compact = false }: { hp: number; maxHp: number; fr: boolean; compact?: boolean }) {
  const pct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const fillColor = pct > 50 ? 'bg-[#22e564]' : pct > 20 ? 'bg-[#f8c628]' : 'bg-[#f43f5e]';
  const lowDanger = pct > 0 && pct <= 20;
  return (
    <div className="dpp-hp-well flex items-center gap-1 rounded-full px-1 py-[2px]">
      <span
        className={`shrink-0 font-mono font-black leading-none tracking-tight text-amber-300 ${
          compact ? 'text-[7.5px]' : 'text-[8.5px]'
        }`}
      >
        {fr ? 'PV' : 'HP'}
      </span>
      <div className={`flex-1 overflow-hidden rounded-full bg-[#0a0d13] ${compact ? 'h-1.5' : 'h-2'}`}>
        <div
          className={`dpp-hp-fill h-full rounded-full ${fillColor} ${lowDanger ? 'animate-pulse' : ''}`}
          style={{ width: `${pct.toFixed(2)}%` }}
        />
      </div>
    </div>
  );
}

/** Authentic Gen 4 Status Badge (BRÛ/BRN, PAR, PSN). */
function DppStatusBadge({ status, fr }: { status: StatusId; fr: boolean }) {
  if (status === 'none') return null;
  const meta =
    status === 'brn'
      ? { label: fr ? 'BRÛ' : 'BRN', cls: 'border-rose-300/70 bg-rose-600 text-white' }
      : status === 'par'
        ? { label: 'PAR', cls: 'border-amber-200/80 bg-amber-500 text-slate-950' }
        : { label: 'PSN', cls: 'border-fuchsia-300/70 bg-purple-600 text-white' };
  return (
    <span className={`rounded border px-1 py-[0.5px] font-mono text-[8px] font-black leading-none tracking-wide ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

/** Iconic Gen 4 Physical / Special / Status category emblem (introduced in Diamond & Pearl!). */
function G4CategoryBadge({ cat, fr }: { cat: MoveCat; fr: boolean }) {
  if (cat === 'phys') {
    return (
      <span
        title={fr ? 'Capacité Physique' : 'Physical Move'}
        className="inline-flex items-center gap-0.5 rounded border border-orange-300/60 bg-[#b91c1c] px-1 py-[1px] text-[8px] font-black text-amber-200"
      >
        <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true">
          <polygon
            points="8,1 10,5.2 14.8,3.6 11.8,7.6 15,11 10.2,10.6 9,15 6.8,10.8 2,12 4.6,8 1.5,4.2 6.2,5.4"
            fill="#fde047"
            stroke="#ea580c"
            strokeWidth="1"
          />
        </svg>
        {fr ? 'Phy' : 'Phy'}
      </span>
    );
  }
  if (cat === 'spec') {
    return (
      <span
        title={fr ? 'Capacité Spéciale' : 'Special Move'}
        className="inline-flex items-center gap-0.5 rounded border border-sky-300/60 bg-[#312e81] px-1 py-[1px] text-[8px] font-black text-sky-200"
      >
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <ellipse cx="8" cy="8" rx="6.5" ry="4.6" stroke="#93c5fd" strokeWidth="1.5" />
          <ellipse cx="8" cy="8" rx="3.4" ry="2.3" stroke="#e0f2fe" strokeWidth="1.3" />
          <circle cx="8" cy="8" r="1.1" fill="#fff" />
        </svg>
        {fr ? 'Spé' : 'Spc'}
      </span>
    );
  }
  return (
    <span
      title={fr ? 'Capacité Statut' : 'Status Move'}
      className="inline-flex items-center gap-0.5 rounded border border-slate-300/50 bg-slate-600 px-1 py-[1px] text-[8px] font-black text-slate-100"
    >
      <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="#cbd5e1" stroke="#334155" strokeWidth="1.4" />
        <path d="M8 2a6 6 0 0 1 0 12a3 3 0 0 1 0-6a3 3 0 0 0 0-6Z" fill="#475569" />
      </svg>
      {fr ? 'Sta' : 'Sta'}
    </span>
  );
}

/** Authentic Gen 4 Trainer Party Poké Ball Strip (red-and-white Poké Balls for healthy, dimmed dark balls for fainted). */
function DppBallStrip({ alive }: { alive: readonly boolean[] }) {
  return (
    <div className="flex items-center gap-1" aria-hidden="true">
      {alive.map((ok, i) => (
        <span
          key={i}
          className={`relative inline-block h-2.5 w-2.5 overflow-hidden rounded-full border ${
            ok ? 'border-slate-950 bg-white shadow-[0_0_4px_rgba(248,113,113,0.5)]' : 'border-slate-800 bg-slate-700 opacity-45'
          }`}
        >
          {ok && (
            <>
              <span className="absolute inset-x-0 top-0 h-[48%] bg-rose-500" />
              <span className="absolute inset-x-0 top-[46%] h-[1.5px] bg-slate-950" />
              <span className="absolute left-1/2 top-1/2 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-950 bg-white" />
            </>
          )}
        </span>
      ))}
    </div>
  );
}

function TypePills({ types, fr }: { types: readonly G4Type[]; fr: boolean }) {
  return (
    <div className="flex items-center gap-0.5">
      {types.map((tp) => (
        <span
          key={tp}
          className="rounded-[3px] border border-black/35 px-1 py-[0.5px] text-[7.5px] font-black uppercase tracking-wide text-white shadow-sm"
          style={{ backgroundColor: TYPE_COLOR[tp] }}
        >
          {fr ? TYPE_NAME[tp].fr : TYPE_NAME[tp].en}
        </span>
      ))}
    </div>
  );
}

function StagePills({ atk, def, spa }: { atk: number; def: number; spa: number }) {
  const pills: { label: string; val: number }[] = [];
  if (atk !== 0) pills.push({ label: 'ATK', val: atk });
  if (spa !== 0) pills.push({ label: 'SPA', val: spa });
  if (def !== 0) pills.push({ label: 'DEF', val: def });
  if (!pills.length) return null;
  return (
    <>
      {pills.map((p) => (
        <span
          key={p.label}
          className={`rounded px-1 py-[0.5px] font-mono text-[7.5px] font-black leading-none ${
            p.val > 0 ? 'bg-sky-500/35 text-sky-200' : 'bg-rose-500/40 text-rose-200'
          }`}
        >
          {p.label} {p.val > 0 ? `+${p.val}` : p.val}
        </span>
      ))}
    </>
  );
}

/** Translucent centered Poké Ball silhouette watermark used on Pokémon Platinum's bottom DS touch screen. */
function PokeballWatermark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      fill="none"
    >
      <circle cx="60" cy="60" r="52" stroke="currentColor" strokeWidth="7" />
      <line x1="8" y1="60" x2="43" y2="60" stroke="currentColor" strokeWidth="7" />
      <line x1="77" y1="60" x2="112" y2="60" stroke="currentColor" strokeWidth="7" />
      <circle cx="60" cy="60" r="17" stroke="currentColor" strokeWidth="7" />
      <circle cx="60" cy="60" r="7" fill="currentColor" />
    </svg>
  );
}

export function CynthiaBattleSheet({
  open,
  mode,
  onClose,
}: {
  open: boolean;
  mode: SinnohCynthiaMode;
  onClose: () => void;
}) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const [phase, setPhase] = useState<'jumpscare' | 'vs' | 'battle'>('jumpscare');
  const [starter, setStarter] = useState<StarterChoice>('infernape');
  const [leadIdx, setLeadIdx] = useState(0);
  const [fleeCount, setFleeCount] = useState(0);
  const [fleeBanner, setFleeBanner] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [fastSpeed, setFastSpeed] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [touchView, setTouchView] = useState<TouchView>('menu');
  const [victoryCueFired, setVictoryCueFired] = useState(false);

  const [battle, setBattle] = useState<CynthiaBattleState>(() => createCynthiaBattle('infernape', 0));
  const [displaySnap, setDisplaySnap] = useState<BattleFrameSnapshot>(() =>
    snapshotBattle(createCynthiaBattle('infernape', 0)),
  );
  const [activeEvent, setActiveEvent] = useState<BattleStepEvent | null>(null);
  const [queue, setQueue] = useState<BattleStepEvent[]>([]);
  const [actAdvanced, setActAdvanced] = useState(false);

  const vsTimerRef = useRef<number | null>(null);
  const stepTimerRef = useRef<number | null>(null);
  const stopMusicRef = useRef<(() => void) | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const prevSnapRef = useRef<BattleFrameSnapshot>(displaySnap);
  const fleeCountRef = useRef(0);
  fleeCountRef.current = fleeCount;

  const previewRoster = useMemo(() => buildPlayerRoster(starter), [starter]);
  const animating = queue.length > 0;

  // Reset full local state when sheet closes
  useEffect(() => {
    if (open) return;
    if (vsTimerRef.current) window.clearTimeout(vsTimerRef.current);
    if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
    setPhase('jumpscare');
    setFleeCount(0);
    setFleeBanner(null);
    setActAdvanced(false);
    setMuted(false);
    setQueue([]);
    setActiveEvent(null);
    setShowLog(false);
    setTouchView('menu');
    setVictoryCueFired(false);
  }, [open]);

  // Stable music state machine: NEVER depends on `battle.phase`, `fleeCount`, or switches!
  // Battle theme plays continuously from VS cut-in through every Pokémon switch until Victory fires!
  const desiredTrack: 'none' | 'piano' | 'battle' | 'victory' = !open || muted
    ? 'none'
    : phase === 'jumpscare'
      ? 'piano'
      : victoryCueFired
        ? 'victory'
        : 'battle';

  useEffect(() => {
    if (desiredTrack === 'none') {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    } else if (desiredTrack === 'piano') {
      stopMusicRef.current = startCynthiaEncounterMusic({
        tempoScale: 1 + Math.min(0.24, fleeCountRef.current * 0.08),
      });
    } else if (desiredTrack === 'battle') {
      stopMusicRef.current = startCynthiaBattleMusic();
    } else {
      stopMusicRef.current = startCynthiaVictoryMusic();
    }
  }, [desiredTrack]);

  // Smoothly accelerate Cynthia's piano tempo on the villa jumpscare flee meme without restarting the track!
  useEffect(() => {
    if (desiredTrack === 'piano') {
      setSinnohPlaybackRate(1 + Math.min(0.24, fleeCount * 0.08));
    }
  }, [desiredTrack, fleeCount]);

  useEffect(() => {
    return () => {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
      if (vsTimerRef.current) window.clearTimeout(vsTimerRef.current);
      if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
    };
  }, []);

  const toggleMuted = () => {
    const next = !muted;
    setMuted(next);
    if (next) {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    } else if (phase === 'jumpscare') {
      stopMusicRef.current = startCynthiaEncounterMusic({
        tempoScale: 1 + Math.min(0.24, fleeCountRef.current * 0.08),
        force: true,
      });
    } else if (victoryCueFired) {
      stopMusicRef.current = startCynthiaVictoryMusic({ force: true });
    } else {
      stopMusicRef.current = startCynthiaBattleMusic({ force: true });
    }
  };

  // Choreographed Showdown × Platinum Turn Playback Loop (respects ultra-slow 4G HP bar drain!)
  useEffect(() => {
    if (!open || phase !== 'battle') return;
    if (queue.length === 0) {
      setDisplaySnap(snapshotBattle(battle));
      return;
    }
    const [head, ...rest] = queue;
    if (!head) return;

    const prev = prevSnapRef.current;
    prevSnapRef.current = head.snap;
    setActiveEvent(head);
    setDisplaySnap(head.snap);

    if (head.sfx) playG4BattleSfx(head.sfx);
    if (head.cryDex && head.cryEnglish) {
      playPokemonCry({ dex: head.cryDex, english: head.cryEnglish });
    }
    if (head.kind === 'hit') feedback('tick');
    if (head.kind === 'victory') {
      feedback('milestone');
      setVictoryCueFired(true);
      if (mode === 'quest' && completeCynthiaBattle() === 'advanced') {
        setActAdvanced(true);
      }
    }

    // Authentic Gen 4 Diamond/Pearl slow HP crawl duration when HP changes on the active Pokémon!
    let hpDeltaPct = 0;
    if (prev.cynthiaIdx === head.snap.cynthiaIdx && head.snap.cynthiaHp !== prev.cynthiaHp) {
      hpDeltaPct = Math.max(
        hpDeltaPct,
        Math.abs(head.snap.cynthiaHp - prev.cynthiaHp) / Math.max(1, head.snap.cynthiaMaxHp),
      );
    }
    if (prev.playerIdx === head.snap.playerIdx && head.snap.playerHp !== prev.playerHp) {
      hpDeltaPct = Math.max(
        hpDeltaPct,
        Math.abs(head.snap.playerHp - prev.playerHp) / Math.max(1, head.snap.playerMaxHp),
      );
    }

    const baseDelay =
      head.kind === 'attack'
        ? 460
        : head.kind === 'hit'
          ? 760
          : head.kind === 'faint'
            ? 840
            : head.kind === 'sendout'
              ? 780
              : 620;
    let ms = fastSpeed ? Math.round(baseDelay * 0.5) : baseDelay;
    if (hpDeltaPct > 0.005) {
      const rate = fastSpeed ? GEN4_HP_RATE_2X : GEN4_HP_RATE_1X;
      const crawlMs = Math.round((hpDeltaPct / rate) * 1000) + (fastSpeed ? 280 : 520);
      ms = Math.max(ms, crawlMs);
    }

    stepTimerRef.current = window.setTimeout(() => {
      setQueue(rest);
    }, ms);

    return () => {
      if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
    };
  }, [open, phase, queue, fastSpeed, battle, mode]);

  useEffect(() => {
    if (showLog) logEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [battle.log.length, showLog]);

  const startBattle = () => {
    const fresh = createCynthiaBattle(starter, leadIdx);
    const snap = snapshotBattle(fresh);
    setBattle(fresh);
    setDisplaySnap(snap);
    prevSnapRef.current = snap;
    setQueue(fresh.lastTurnEvents);
    setActiveEvent(null);
    setActAdvanced(false);
    setVictoryCueFired(false);
    setFleeBanner(null);
    setTouchView('menu');
    setPhase('vs');
    if (!muted) stopMusicRef.current = startCynthiaBattleMusic();
    feedback('milestone');
    if (vsTimerRef.current) window.clearTimeout(vsTimerRef.current);
    vsTimerRef.current = window.setTimeout(() => {
      setPhase('battle');
      playPokemonCry({ dex: fresh.cynthiaTeam[0]!.spec.dex, english: fresh.cynthiaTeam[0]!.spec.english });
    }, 1350);
  };

  const act = (action: PlayerAction) => {
    if (animating) return;
    playPoketchBeep('tap');
    setFleeBanner(null);
    const next = stepCynthiaBattle(battle, action);
    if (next === battle) return;
    setBattle(next);
    setTouchView('menu');
    if (next.lastTurnEvents.length > 0) {
      setQueue(next.lastTurnEvents);
    } else {
      setDisplaySnap(snapshotBattle(next));
    }
  };

  const skipCurrentBeat = () => {
    if (!animating) return;
    if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
    setQueue((q) => q.slice(1));
  };

  const triggerFleeMeme = () => {
    const nextCount = fleeCount + 1;
    setFleeCount(nextCount);
    const lines = fr ? FLEE_LINES_FR : FLEE_LINES_EN;
    setFleeBanner(lines[Math.min(nextCount - 1, lines.length - 1)]!);
    playPoketchBeep('prev');
    feedback('drop');
  };

  const pActive: G4MonState = battle.playerTeam[displaySnap.playerIdx] ?? battle.playerTeam[battle.playerIdx]!;
  const cActive: G4MonState = battle.cynthiaTeam[displaySnap.cynthiaIdx] ?? battle.cynthiaTeam[battle.cynthiaIdx]!;
  const shownCynthiaHp = useGen4SlowHp(
    displaySnap.cynthiaHp,
    displaySnap.cynthiaMaxHp,
    `${phase}-c-${displaySnap.cynthiaIdx}-${cActive.spec.id}`,
    fastSpeed,
  );
  const shownPlayerHp = useGen4SlowHp(
    displaySnap.playerHp,
    displaySnap.playerMaxHp,
    `${phase}-p-${displaySnap.playerIdx}-${pActive.spec.id}`,
    fastSpeed,
  );

  // Exact integer HP values for BOTH Cynthia's Pokémon and the Player's Pokémon (NO percentages!)
  const cShownHpInt = Math.max(0, Math.min(displaySnap.cynthiaMaxHp, Math.round(shownCynthiaHp)));
  const pShownHpInt = Math.max(0, Math.min(displaySnap.playerMaxHp, Math.round(shownPlayerHp)));

  const playerLunging = activeEvent?.kind === 'attack' && activeEvent.side === 'player';
  const cynthiaLunging = activeEvent?.kind === 'attack' && activeEvent.side === 'cynthia';
  const playerHit = activeEvent?.kind === 'hit' && activeEvent.side === 'player';
  const cynthiaHit = activeEvent?.kind === 'hit' && activeEvent.side === 'cynthia';
  const playerSendout = activeEvent?.kind === 'sendout' && activeEvent.side === 'player';
  const cynthiaSendout = activeEvent?.kind === 'sendout' && activeEvent.side === 'cynthia';
  const vfxColor = activeEvent?.moveType ? TYPE_COLOR[activeEvent.moveType] : '#fbbf24';

  const showOutcome = !animating && (battle.phase === 'won' || battle.phase === 'lost');
  const forceSwitch = !animating && battle.phase === 'force_switch';
  const effectiveTouchView: TouchView = forceSwitch ? 'party' : touchView;
  const playerAliveCount = battle.playerTeam.filter((m) => m.hp > 0).length;

  const narrativeText =
    fleeBanner && !animating
      ? fleeBanner
      : animating && activeEvent
        ? fr
          ? activeEvent.fr
          : activeEvent.en
        : forceSwitch
          ? fr
            ? 'Envoie un autre Pokémon au combat !'
            : 'Send out your next Pokémon!'
          : !showOutcome && battle.phase === 'choose'
            ? fr
              ? `Que doit faire ${pActive.spec.fr} ?`
              : `What will ${pActive.spec.en} do?`
            : battle.log.length > 0
              ? fr
                ? battle.log[battle.log.length - 1]!.fr
                : battle.log[battle.log.length - 1]!.en
              : '';

  const openRematch = () => {
    setVictoryCueFired(false);
    setFleeBanner(null);
    setTouchView('menu');
    setPhase('jumpscare');
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        phase === 'jumpscare'
          ? fr
            ? 'Ligue de Sinnoh — Salle de la Maîtresse'
            : 'Sinnoh League — Champion’s Room'
          : fr
            ? 'Maîtresse Cynthia · Combat 6v6 (Platine)'
            : 'Champion Cynthia · 6v6 Battle (Platinum)'
      }
    >
      {phase === 'jumpscare' ? (
        <div className="space-y-3">
          {/* Music bar on Jumpscare */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-slate-950/92 px-2.5 py-1.5 text-[11px] text-amber-200">
            <div className="flex min-w-0 items-center gap-1.5 font-mono">
              <span className="truncate font-bold">
                {muted
                  ? fr
                    ? '🔇 Musique coupée'
                    : '🔇 Music muted'
                  : '♪ Champion Cynthia (Piano)'}
              </span>
              {!muted && (
                <span className="shrink-0 rounded bg-amber-400/15 px-1.5 py-[1px] text-[9px] font-black uppercase text-amber-300">
                  OST DPPt
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={toggleMuted}
              className="shrink-0 cursor-pointer rounded border border-amber-300/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-black text-amber-100 hover:bg-amber-400/25 active:scale-95"
            >
              {muted ? (fr ? '🔊 Son' : '🔊 Sound') : fr ? '🔇 Couper' : '🔇 Mute'}
            </button>
          </div>

          {/* Dramatic obsidian DS encounter stage featuring official Gen 4 CYNTHIA! */}
          <div className="relative overflow-hidden rounded-xl border-2 border-amber-400/75 bg-gradient-to-b from-[#070811] via-[#13182b] to-[#0b0d16] p-3.5 text-slate-100 shadow-xl">
            <div
              className="pointer-events-none absolute inset-0 opacity-30"
              style={{
                background: 'radial-gradient(circle at 50% 38%, rgba(250,204,21,0.34) 0%, transparent 62%)',
              }}
            />
            <div className="relative flex items-end justify-center gap-3 py-1">
              <img
                src={DPPT_SPRITE(442)}
                alt="Spiritomb"
                className="pk-pixel h-16 w-16 object-contain opacity-90 drop-shadow-[0_0_14px_rgba(168,85,247,0.65)]"
                draggable={false}
              />
              <CynthiaSprite className="h-32 w-32 drop-shadow-[0_6px_22px_rgba(250,204,21,0.5)]" />
              <img
                src={DPPT_SPRITE(445)}
                alt={fr ? 'Carchacrok' : 'Garchomp'}
                className="pk-pixel h-20 w-20 object-contain opacity-95 drop-shadow-[0_0_18px_rgba(239,68,68,0.55)]"
                draggable={false}
              />
            </div>

            {/* Cynthia's 6-Pokémon Preview Strip */}
            <div className="relative mt-2 flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/25 bg-black/45 px-2 py-1">
              <span className="mr-1 font-mono text-[9px] font-black uppercase tracking-wider text-amber-300">
                {fr ? 'Équipe Cynthia' : 'Cynthia’s 6'}
              </span>
              {CYNTHIA_TEAM_SPECS.map((m) => (
                <img
                  key={m.id}
                  src={DPPT_SPRITE(m.dex)}
                  alt={fr ? m.fr : m.en}
                  title={`${fr ? m.fr : m.en} N.${m.level}`}
                  className="pk-pixel h-8 w-8 object-contain"
                  draggable={false}
                />
              ))}
            </div>

            {/* Authentic Nintendo DS Platinum dialogue frame */}
            <div className="dpp-dialog relative mt-2 rounded-lg p-3 font-mono text-xs leading-relaxed text-slate-100">
              <p className="font-black tracking-wide text-amber-300">
                {fr ? 'CYNTHIA — Maîtresse de la Ligue de Sinnoh' : 'CYNTHIA — Sinnoh League Champion'}
              </p>
              <p className="mt-1">
                {fleeCount > 0
                  ? (fr ? FLEE_LINES_FR : FLEE_LINES_EN)[Math.min(fleeCount - 1, 2)]
                  : fr
                    ? '« Tu as traversé le Monde Distorsion et atteint la Ligue de Sinnoh… Choisis ton équipe 4G et ton Lead, et montre-moi ton lien avec tes Pokémon ! »'
                    : '“You braved the Distortion World and reached the Sinnoh League… Pick your Gen 4 squad and lead, and show me your bond with your Pokémon!”'}
              </p>
            </div>
          </div>

          {/* Step 1: Starter Picker + Step 2: Lead Selector */}
          <div className="space-y-2.5 rounded-xl border border-line bg-paper-2/70 p-3">
            <div>
              <p className="text-xs font-bold text-ink">
                {fr ? '1. Choisis ton Starter 4G :' : '1. Choose your Gen 4 Starter:'}
              </p>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {(['torterra', 'infernape', 'empoleon'] as const).map((id) => {
                  const sp = STARTER_SPECS[id];
                  const active = starter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setStarter(id);
                        playPoketchBeep('tap');
                      }}
                      className={`flex cursor-pointer flex-col items-center rounded-xl border-2 p-1.5 text-center transition active:scale-95 ${
                        active ? 'border-go bg-go-soft/70 shadow-sm' : 'border-line bg-card hover:bg-paper-2'
                      }`}
                    >
                      <img src={DPPT_SPRITE(sp.dex)} alt="" className="pk-pixel h-12 w-12 object-contain" draggable={false} />
                      <span className="text-xs font-bold">{fr ? sp.fr : sp.en}</span>
                      <span className="text-[9px] text-ink-3">{fr ? ITEM_LABELS[sp.item].fr : ITEM_LABELS[sp.item].en}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-ink">
                {fr ? '2. Choisis ton Lead (clic sur le Pokémon qui commence) :' : '2. Pick your Lead Pokémon (tap to send out first):'}
              </p>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {previewRoster.map((mon, idx) => {
                  const isLead = leadIdx === idx;
                  return (
                    <button
                      key={mon.id}
                      type="button"
                      onClick={() => {
                        setLeadIdx(idx);
                        playPoketchBeep('tap');
                      }}
                      className={`relative flex cursor-pointer flex-col items-center rounded-lg border p-1 text-center transition active:scale-95 ${
                        isLead ? 'border-amber-400 bg-amber-400/15 ring-1 ring-amber-400' : 'border-line bg-card hover:border-go/60'
                      }`}
                    >
                      {isLead && (
                        <span className="absolute -top-1.5 rounded bg-amber-400 px-1 text-[8px] font-black text-slate-950">
                          LEAD
                        </span>
                      )}
                      <img src={DPPT_SPRITE(mon.dex)} alt="" className="pk-pixel h-10 w-10 object-contain" draggable={false} />
                      <span className="w-full truncate text-[9.5px] font-bold">{fr ? mon.fr : mon.en}</span>
                      <span className="w-full truncate text-[8px] text-ink-3">
                        {fr ? ITEM_LABELS[mon.item].fr : ITEM_LABELS[mon.item].en}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Fight vs Dodging Flee Meme Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              tone="quiet"
              className={`min-h-10 px-4 text-xs transition-transform ${fleeCount % 2 === 1 ? 'translate-x-2' : ''}`}
              onClick={triggerFleeMeme}
            >
              🏃 {fr ? 'Fuir' : 'Run'}
            </Button>
            <Button tone="primary" className="min-h-10 flex-1 text-sm font-extrabold" onClick={startBattle}>
              ⚔️ {fr ? 'Lancer le combat 6v6' : 'Start 6v6 Battle'}
            </Button>
          </div>
        </div>
      ) : phase === 'vs' ? (
        /* Authentic Pokémon Platinum horizontal VS CHAMPION CYNTHIA mugshot cut-in! */
        <div className="dpp-shell overflow-hidden rounded-2xl p-2">
          <div className="relative flex min-h-[270px] flex-col justify-between overflow-hidden rounded-xl border-2 border-black bg-[#070912] text-white">
            {/* Top cinematic letterbox bar */}
            <div className="flex items-center justify-between bg-black/95 px-3 py-2 font-mono text-[10px] font-black tracking-[0.22em] text-amber-300">
              <span>PLATINUM · SINNOH LEAGUE</span>
              <span>CHAMPION BATTLE</span>
            </div>

            {/* Iconic Platinum horizontal VS stripe band */}
            <div className="relative flex flex-1 items-center justify-center overflow-hidden border-y-4 border-amber-400 bg-gradient-to-r from-[#0e1733] via-[#273468] to-[#3b1548] px-4 py-4">
              <div
                className="pointer-events-none absolute inset-0 opacity-45"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-18deg, transparent 0 14px, rgba(250,204,21,0.22) 14px 18px, transparent 18px 34px, rgba(96,165,250,0.2) 34px 37px)',
                }}
              />
              <div className="dpp-vs-slide relative flex items-center gap-4">
                <div className="flex flex-col items-end text-right">
                  <span className="rounded border border-amber-300/80 bg-black/65 px-2 py-0.5 font-mono text-[10px] font-black tracking-widest text-amber-300">
                    {fr ? 'MAÎTRESSE' : 'CHAMPION'}
                  </span>
                  <span className="mt-1 font-mono text-3xl font-black italic tracking-wider text-white drop-shadow-[0_3px_0_#000]">
                    VS
                  </span>
                  <span className="font-mono text-lg font-black tracking-widest text-amber-200 drop-shadow-[0_2px_0_#000]">
                    CYNTHIA
                  </span>
                </div>
                <CynthiaSprite className="h-36 w-36 drop-shadow-[0_0_24px_rgba(250,204,21,0.85)]" />
              </div>
            </div>

            {/* Bottom cinematic letterbox bar */}
            <div className="flex items-center justify-between bg-black/95 px-3 py-2">
              <DppBallStrip alive={displaySnap.cynthiaAlive} />
              <span className="font-mono text-[10px] font-black tracking-widest text-slate-300">
                ♪ Battle! (Champion Cynthia)
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* ═══════════════════════════════════════════════════════════════════════════════════
         * AUTHENTIC NINTENDO DS POKÉMON PLATINUM (DPPt) DUAL-SCREEN BATTLE CONSOLE!
         * ═══════════════════════════════════════════════════════════════════════════════════ */
        <div className="space-y-2">
          <div className="dpp-shell overflow-hidden rounded-2xl p-1.5 sm:p-2">
            {/* ── TOP SCREEN: Champion Hall Arena + Platinum Beveled HUDs + Dialogue Box ── */}
            <div className="dpp-top-screen rounded-xl text-white">
              {/* Battle Arena Field */}
              <div className="relative px-0 pb-1.5 pt-2">
                {/* TOP ROW: Platinum Enemy HUD (left-anchored) + Enemy Front Sprite on Marble Pad (right) */}
                <div className="relative flex items-start justify-between gap-1">
                  <div className="z-10 flex w-[61%] max-w-[266px] flex-col">
                    {/* Cynthia portrait + 6-Poké Ball trainer party rail sitting right atop the enemy HUD */}
                    <div className="mb-0.5 flex items-center gap-1.5 pl-2">
                      <div className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-amber-300/75 bg-slate-950 shadow">
                        <CynthiaSprite className="h-7 w-7 translate-y-1 object-cover object-top" />
                      </div>
                      <DppBallStrip alive={displaySnap.cynthiaAlive} />
                    </div>

                    {/* Platinum Dark Gunmetal Beveled Enemy Plate */}
                    <div className="dpp-hud dpp-hud-foe px-2.5 py-1.5">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="truncate font-mono text-[12px] font-black tracking-tight text-white drop-shadow-[0_1px_0_#000]">
                          {fr ? cActive.spec.fr : cActive.spec.en}
                        </span>
                        <span className="tnum shrink-0 font-mono text-[10.5px] font-black text-amber-300 drop-shadow-[0_1px_0_#000]">
                          {fr ? 'N.' : 'Lv.'}
                          {cActive.spec.level}
                        </span>
                      </div>

                      <div className="mt-1">
                        <DppHpBar hp={shownCynthiaHp} maxHp={displaySnap.cynthiaMaxHp} fr={fr} />
                      </div>

                      {/* Exact Opponent HP Numbers (NO %!) + Status / Type / Item / Stage Badges */}
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                          <DppStatusBadge status={displaySnap.cynthiaStatus} fr={fr} />
                          <TypePills types={cActive.spec.types} fr={fr} />
                          <StagePills
                            atk={displaySnap.cynthiaAtk}
                            def={displaySnap.cynthiaDef}
                            spa={displaySnap.cynthiaSpa}
                          />
                        </div>
                        <span className="tnum shrink-0 font-mono text-[10.5px] font-black tracking-tight text-slate-100 drop-shadow-[0_1px_0_#000]">
                          {cShownHpInt}/{displaySnap.cynthiaMaxHp}
                        </span>
                      </div>

                      {displaySnap.cynthiaItem !== 'none' && (
                        <div className="mt-0.5 truncate font-mono text-[8px] font-bold text-slate-300/90">
                          ◆ {fr ? ITEM_LABELS[displaySnap.cynthiaItem].fr : ITEM_LABELS[displaySnap.cynthiaItem].en}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Opponent Champion Pad + Front Sprite + Impact VFX + Exact PV Damage Badge */}
                  <div className="relative mr-1.5 mt-1 flex h-[102px] w-[124px] shrink-0 items-center justify-center sm:mr-4 sm:w-[144px]">
                    <div className="dpp-pad-foe absolute bottom-1 h-7 w-[112px] rounded-[50%] sm:w-[130px]" />
                    {cynthiaHit && activeEvent && (
                      <>
                        <span
                          key={`vfx-c-${activeEvent.id}`}
                          className="pointer-events-none absolute inset-1 animate-ping rounded-full opacity-75"
                          style={{
                            background: `radial-gradient(circle, #ffffff 0%, ${vfxColor} 55%, transparent 75%)`,
                            animationIterationCount: 1,
                            animationDuration: '380ms',
                          }}
                        />
                        {activeEvent.dmg && (
                          <span
                            key={`dmg-c-${activeEvent.id}`}
                            className="pop pointer-events-none absolute -top-1 right-0 z-20 rounded border border-white/60 bg-slate-950/92 px-1.5 py-0.5 font-mono text-[10px] font-black text-white shadow-lg"
                          >
                            -{activeEvent.dmg} {fr ? 'PV' : 'HP'}
                            {activeEvent.crit
                              ? ' CRIT!'
                              : activeEvent.mult && activeEvent.mult >= 2
                                ? ` ×${activeEvent.mult}`
                                : ''}
                          </span>
                        )}
                      </>
                    )}
                    <img
                      key={`c-${cActive.spec.id}-${cynthiaHit || cynthiaSendout ? activeEvent?.id : 0}`}
                      src={DPPT_SPRITE(cActive.spec.dex)}
                      alt={fr ? cActive.spec.fr : cActive.spec.en}
                      className={`pk-pixel relative h-24 w-24 object-contain drop-shadow-[0_6px_8px_rgba(0,0,0,0.72)] transition-transform duration-200 ${
                        cynthiaSendout ? 'dpp-sendout' : ''
                      } ${cynthiaLunging ? '-translate-x-5 translate-y-2 scale-110' : ''} ${
                        cynthiaHit ? 'egg-shake brightness-150' : ''
                      } ${shownCynthiaHp <= 0.5 ? 'translate-y-5 opacity-15 transition-all duration-500' : ''}`}
                      draggable={false}
                    />
                  </div>
                </div>

                {/* BOTTOM ROW: Player Back Sprite on Foreground Pad (left) + Platinum Player HUD (right-anchored) */}
                <div className="relative -mt-1 flex items-end justify-between gap-1">
                  {/* Player Foreground Pad + Gen 4 Back Sprite */}
                  <div className="relative ml-1 flex h-[106px] w-[126px] shrink-0 items-end justify-center sm:ml-4 sm:w-[152px]">
                    <div className="dpp-pad-player absolute bottom-0 h-7 w-[124px] rounded-[50%] sm:w-[148px]" />
                    {playerHit && activeEvent && (
                      <>
                        <span
                          key={`vfx-p-${activeEvent.id}`}
                          className="pointer-events-none absolute inset-1 animate-ping rounded-full opacity-75"
                          style={{
                            background: `radial-gradient(circle, #ffffff 0%, ${vfxColor} 55%, transparent 75%)`,
                            animationIterationCount: 1,
                            animationDuration: '380ms',
                          }}
                        />
                        {activeEvent.dmg && (
                          <span
                            key={`dmg-p-${activeEvent.id}`}
                            className="pop pointer-events-none absolute -top-1 left-0 z-20 rounded border border-rose-300/70 bg-rose-950/92 px-1.5 py-0.5 font-mono text-[10px] font-black text-rose-100 shadow-lg"
                          >
                            -{activeEvent.dmg} {fr ? 'PV' : 'HP'}
                            {activeEvent.crit
                              ? ' CRIT!'
                              : activeEvent.mult && activeEvent.mult >= 2
                                ? ` ×${activeEvent.mult}`
                                : ''}
                          </span>
                        )}
                      </>
                    )}
                    <img
                      key={`p-${pActive.spec.id}-${playerHit || playerSendout ? activeEvent?.id : 0}`}
                      src={DPPT_BACK_SPRITE(pActive.spec.dex)}
                      alt={fr ? pActive.spec.fr : pActive.spec.en}
                      className={`pk-pixel relative h-[100px] w-[100px] translate-y-1 object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.75)] transition-transform duration-200 sm:h-[108px] sm:w-[108px] ${
                        playerSendout ? 'dpp-sendout' : ''
                      } ${playerLunging ? 'translate-x-5 -translate-y-2 scale-110' : ''} ${
                        playerHit ? 'egg-shake brightness-150' : ''
                      } ${shownPlayerHp <= 0.5 ? 'translate-y-6 opacity-15 transition-all duration-500' : ''}`}
                      draggable={false}
                    />
                  </div>

                  {/* Platinum Dark Gunmetal Beveled Player Plate + Iconic Cyan EXP Strip */}
                  <div className="z-10 mb-0.5 flex w-[61%] max-w-[268px] flex-col">
                    <div className="mb-0.5 flex items-center justify-end pr-2">
                      <DppBallStrip alive={displaySnap.playerAlive} />
                    </div>
                    <div className="dpp-hud dpp-hud-player px-2.5 pb-1 pt-1.5">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="truncate font-mono text-[12px] font-black tracking-tight text-white drop-shadow-[0_1px_0_#000]">
                          {fr ? pActive.spec.fr : pActive.spec.en}
                        </span>
                        <span className="tnum shrink-0 font-mono text-[10.5px] font-black text-sky-300 drop-shadow-[0_1px_0_#000]">
                          {fr ? 'N.' : 'Lv.'}
                          {pActive.spec.level}
                        </span>
                      </div>

                      <div className="mt-1">
                        <DppHpBar hp={shownPlayerHp} maxHp={displaySnap.playerMaxHp} fr={fr} />
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                          <DppStatusBadge status={displaySnap.playerStatus} fr={fr} />
                          <TypePills types={pActive.spec.types} fr={fr} />
                          <StagePills
                            atk={displaySnap.playerAtk}
                            def={displaySnap.playerDef}
                            spa={displaySnap.playerSpa}
                          />
                        </div>
                        <span className="tnum shrink-0 font-mono text-[10.5px] font-black tracking-tight text-white drop-shadow-[0_1px_0_#000]">
                          {pShownHpInt}/{displaySnap.playerMaxHp}
                        </span>
                      </div>

                      {displaySnap.playerItem !== 'none' && (
                        <div className="mt-0.5 truncate font-mono text-[8px] font-bold text-sky-200/90">
                          ◆ {fr ? ITEM_LABELS[displaySnap.playerItem].fr : ITEM_LABELS[displaySnap.playerItem].en}
                        </div>
                      )}

                      {/* Signature Pokémon Platinum thin cyan EXP bar */}
                      <div className="mt-1.5 flex items-center gap-1" aria-hidden="true">
                        <span className="font-mono text-[6.5px] font-black leading-none tracking-wider text-sky-300">
                          EXP
                        </span>
                        <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-slate-950">
                          <div className="h-full w-[72%] bg-gradient-to-r from-sky-400 via-cyan-300 to-sky-200" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Authentic Pokémon Platinum Top-Screen Dark-Slate Dialogue Box (fixed min-height!) */}
              <button
                type="button"
                onClick={skipCurrentBeat}
                className="dpp-dialog flex min-h-[60px] w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left font-mono text-[12px] font-bold leading-snug text-white"
              >
                <span className="min-w-0 flex-1">{narrativeText}</span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="dpp-caret text-[11px] leading-none">▼</span>
                  <span className="font-mono text-[8.5px] font-black text-slate-300/80">
                    {animating ? '▸▸' : `T${battle.turn}`}
                  </span>
                </span>
              </button>
            </div>

            {/* ── NINTENDO DS LITE PLATINUM HINGE BAR (OST + Speed + Mute + Log) ── */}
            <div className="dpp-hinge my-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-md px-2.5 py-1 text-[10px] text-slate-200">
              <div className="flex min-w-0 items-center gap-1.5 font-mono">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    muted
                      ? 'bg-slate-600'
                      : victoryCueFired
                        ? 'animate-pulse bg-amber-300 shadow-[0_0_6px_#fcd34d]'
                        : 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate font-bold text-amber-200">
                  {muted
                    ? fr
                      ? '🔇 Musique coupée'
                      : '🔇 Muted'
                    : victoryCueFired
                      ? '♪ Victory! (Champion)'
                      : '♪ Battle! (Champion Cynthia)'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFastSpeed((f) => !f)}
                  title={fr ? 'Vitesse du combat (1× = barre PV lente 4G)' : 'Battle speed (1× = slow Gen 4 HP bar)'}
                  className={`cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-black transition active:scale-95 ${
                    fastSpeed
                      ? 'border-sky-400 bg-sky-500/25 text-sky-200'
                      : 'border-slate-500/70 bg-slate-800/90 text-slate-200'
                  }`}
                >
                  {fastSpeed ? '2×' : '1×'}
                </button>
                <button
                  type="button"
                  onClick={toggleMuted}
                  aria-label={muted ? (fr ? 'Activer le son' : 'Unmute') : fr ? 'Couper le son' : 'Mute'}
                  className="cursor-pointer rounded border border-amber-400/45 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[9.5px] font-black text-amber-200 active:scale-95"
                >
                  {muted ? '🔇' : '🔊'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowLog((s) => !s)}
                  className={`cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-black transition active:scale-95 ${
                    showLog
                      ? 'border-amber-300/70 bg-amber-400/20 text-amber-200'
                      : 'border-slate-500/70 bg-slate-800/90 text-slate-300'
                  }`}
                >
                  📜 {battle.log.length}
                </button>
              </div>
            </div>

            {/* ── BOTTOM TOUCH SCREEN: Authentic Pokémon Platinum DS Touch Command Console! ── */}
            <div
              className={`dpp-touch-screen relative flex min-h-[214px] flex-col justify-between rounded-xl p-2.5 text-white ${
                !animating && !showOutcome && effectiveTouchView === 'party' ? 'dpp-party-bg' : ''
              }`}
            >
              {/* Centered Platinum Touch Screen Poké Ball Watermark */}
              <PokeballWatermark className="absolute left-1/2 top-1/2 h-36 w-36 -translate-x-1/2 -translate-y-1/2 text-slate-400/10" />

              {showOutcome && battle.phase === 'won' ? (
                /* HALL OF FAME VICTORY TOUCH SCREEN */
                <div className="relative z-10 flex flex-1 flex-col justify-between gap-2.5 rounded-lg border border-amber-400/60 bg-gradient-to-b from-amber-500/20 via-slate-900/75 to-slate-950/90 p-3">
                  <div className="flex items-center gap-3">
                    <CynthiaSprite className="h-16 w-16 shrink-0 drop-shadow-[0_0_12px_rgba(250,204,21,0.55)]" />
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] font-black uppercase tracking-widest text-amber-300">
                        ★ {fr ? 'PANTHÉON DE SINNOH' : 'SINNOH HALL OF FAME'}
                      </p>
                      <p className="mt-1 text-xs font-bold leading-snug text-amber-100">
                        {actAdvanced
                          ? fr
                            ? 'Acte IV validé ! Cynthia s’incline et te confie la Flûte Azur ! Retourne aux Colonnes Lances (#493 Arceus) pour ouvrir la Salle Originelle !'
                            : 'Act IV cleared! Cynthia honors your victory and entrusts you with the Azure Flute! Return to Spear Pillar (#493 Arceus) to open the Hall of Origin!'
                          : fr
                            ? 'Victoire face à la Maîtresse Cynthia ! Ton équipe de Sinnoh entre au Panthéon !'
                            : 'Victory over Champion Cynthia! Your Sinnoh squad enters the Hall of Fame!'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {actAdvanced ? (
                      <button
                        type="button"
                        onClick={() => {
                          playSinnohTrack('spear-pillar', { keepIfSame: true });
                          onClose();
                          window.setTimeout(() => openSinnohSpearPillar('quest'), 120);
                        }}
                        className="dpp-touch-btn dpp-btn-bag flex-1 cursor-pointer rounded-xl px-3 py-2 font-mono text-xs font-black tracking-wide text-white"
                      >
                        🪈 {fr ? 'COLONNES LANCES (FLÛTE AZUR) →' : 'SPEAR PILLAR (AZURE FLUTE) →'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onClose}
                        className="dpp-touch-btn dpp-btn-poke flex-1 cursor-pointer rounded-xl px-3 py-2 font-mono text-xs font-black tracking-wide text-white"
                      >
                        {fr ? 'FERMER' : 'CLOSE'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openRematch}
                      className="dpp-touch-btn dpp-btn-back cursor-pointer rounded-xl px-3 py-2 font-mono text-xs font-black text-slate-100"
                    >
                      ↻ {fr ? 'REVANCHE' : 'REMATCH'}
                    </button>
                  </div>
                </div>
              ) : showOutcome && battle.phase === 'lost' ? (
                /* DEFEAT REMATCH TOUCH SCREEN */
                <div className="relative z-10 flex flex-1 flex-col justify-between gap-2.5 rounded-lg border border-rose-400/55 bg-gradient-to-b from-rose-950/60 to-slate-950/90 p-3">
                  <div className="flex items-center gap-3">
                    <CynthiaSprite className="h-16 w-16 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] font-black uppercase tracking-widest text-rose-300">
                        {fr ? 'CYNTHIA CONSERVE SON TITRE' : 'CYNTHIA HOLDS HER CROWN'}
                      </p>
                      <p className="mt-1 text-xs font-semibold leading-snug text-rose-100">
                        {fr
                          ? 'Astuce : Dimoret tient une Ceinture Force + Éclats Glace (×4 sur Carchacrok) et Luxray a Cage-Éclair !'
                          : 'Tip: Weavile holds a Focus Sash + 4× Ice Shard for Garchomp, and Luxray has Thunder Wave!'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={openRematch}
                    className="dpp-touch-btn dpp-btn-fight w-full cursor-pointer rounded-xl px-4 py-2.5 font-mono text-xs font-black tracking-wider text-white"
                  >
                    ↻ {fr ? 'REVANCHE IMMÉDIATE' : 'INSTANT REMATCH'}
                  </button>
                </div>
              ) : animating ? (
                /* PLATINUM TURN RESOLUTION STANDBY TOUCH SCREEN */
                <button
                  type="button"
                  onClick={skipCurrentBeat}
                  className="relative z-10 flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg text-center"
                >
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-full border-2 border-slate-400/35 bg-slate-900/55 shadow-inner">
                    <PokeballWatermark className="h-14 w-14 animate-pulse text-sky-300/60" />
                  </div>
                  <p className="font-mono text-xs font-black tracking-widest text-slate-200">
                    {fr ? `TOUR ${battle.turn} · COMBAT EN COURS` : `TURN ${battle.turn} · RESOLVING`}
                  </p>
                  <span className="rounded-full border border-slate-500/60 bg-slate-900/80 px-3 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    ▸▸ {fr ? 'Toucher pour passer l’étape' : 'Tap to advance beat'}
                  </span>
                </button>
              ) : effectiveTouchView === 'menu' ? (
                /* ═══ ICONIC POKÉMON PLATINUM 4-BUTTON TOUCH MENU (ATTAQUE / SAC / POKÉMON / FUITE) ═══ */
                <div className="relative z-10 flex flex-1 flex-col gap-2">
                  {/* Giant Crimson Center-Top ATTAQUE / FIGHT Poké Ball Button */}
                  <button
                    type="button"
                    onClick={() => {
                      playPoketchBeep('tap');
                      setFleeBanner(null);
                      setTouchView('moves');
                    }}
                    className="dpp-touch-btn dpp-btn-fight flex min-h-[112px] flex-1 cursor-pointer flex-col items-center justify-center rounded-2xl px-4 py-3 text-white"
                  >
                    <PokeballWatermark className="absolute right-4 top-1/2 h-24 w-24 -translate-y-1/2 text-white/15" />
                    <PokeballWatermark className="absolute left-4 top-1/2 h-24 w-24 -translate-y-1/2 text-white/10" />
                    <span className="relative font-mono text-2xl font-black tracking-[0.14em] text-white sm:text-[26px]">
                      {fr ? 'ATTAQUE' : 'FIGHT'}
                    </span>
                    <span className="relative mt-1 rounded-full bg-black/28 px-2.5 py-0.5 font-mono text-[10px] font-bold text-rose-100">
                      {fr ? pActive.spec.fr : pActive.spec.en} · 4 {fr ? 'capacités' : 'moves'}
                    </span>
                  </button>

                  {/* Bottom 3 Classic DPPt Color-Coded Touch Buttons: SAC · POKÉMON · FUITE */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('tap');
                        setFleeBanner(null);
                        setTouchView('bag');
                      }}
                      className="dpp-touch-btn dpp-btn-bag flex min-h-[68px] cursor-pointer flex-col items-center justify-center rounded-xl px-2 py-2 text-white"
                    >
                      <span className="font-mono text-xs font-black tracking-wider sm:text-sm">
                        {fr ? 'SAC' : 'BAG'}
                      </span>
                      <span className="mt-0.5 rounded bg-black/28 px-1.5 py-[1px] font-mono text-[9.5px] font-bold text-amber-100">
                        {fr ? `Guérison ×${battle.fullRestoresLeft}` : `Restore ×${battle.fullRestoresLeft}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('tap');
                        setFleeBanner(null);
                        setTouchView('party');
                      }}
                      className="dpp-touch-btn dpp-btn-poke flex min-h-[68px] cursor-pointer flex-col items-center justify-center rounded-xl px-2 py-2 text-white"
                    >
                      <span className="font-mono text-xs font-black tracking-wider sm:text-sm">
                        POKÉMON
                      </span>
                      <span className="mt-0.5 rounded bg-black/28 px-1.5 py-[1px] font-mono text-[9.5px] font-bold text-emerald-100">
                        {playerAliveCount}/6 {fr ? 'prêts' : 'ready'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={triggerFleeMeme}
                      className="dpp-touch-btn dpp-btn-run flex min-h-[68px] cursor-pointer flex-col items-center justify-center rounded-xl px-2 py-2 text-white"
                    >
                      <span className="font-mono text-xs font-black tracking-wider sm:text-sm">
                        {fr ? 'FUITE' : 'RUN'}
                      </span>
                      <span className="mt-0.5 font-mono text-[9px] font-bold text-sky-100/90">
                        {fr ? 'Sortir ?' : 'Escape?'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : effectiveTouchView === 'moves' ? (
                /* ═══ PLATINUM 2×2 TYPE-TRIMMED MOVE TOUCH GRID ═══ */
                <div className="relative z-10 flex flex-1 flex-col justify-between gap-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {pActive.moves.map((mv, idx) => {
                      const mult = typeEffectiveness(mv.spec.type, cActive.spec.types);
                      const eff = mv.spec.cat === 'status' ? null : formatEffectivenessBadge(mult, lang);
                      const bg = TYPE_COLOR[mv.spec.type];
                      const note = fr ? mv.spec.noteFr : mv.spec.noteEn;
                      return (
                        <button
                          key={mv.spec.id}
                          type="button"
                          disabled={mv.pp <= 0}
                          onClick={() => act({ kind: 'move', moveIdx: idx })}
                          style={{ borderTopColor: bg, borderLeftColor: bg }}
                          className="dpp-move-btn flex min-h-[72px] cursor-pointer flex-col justify-between rounded-xl border-l-4 border-t-[3px] px-2.5 py-2 text-left disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="truncate font-mono text-[12px] font-black text-white drop-shadow-[0_1px_0_#000]">
                              {fr ? mv.spec.fr : mv.spec.en}
                            </span>
                            {eff && (
                              <span
                                className={`shrink-0 rounded px-1 py-[1px] font-mono text-[8.5px] font-black leading-none ${eff.tone}`}
                              >
                                {eff.text}
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex w-full items-center justify-between gap-1">
                            <div className="flex items-center gap-1">
                              <span
                                className="rounded px-1.5 py-[1px] font-mono text-[8px] font-black uppercase text-white shadow-sm"
                                style={{ backgroundColor: bg }}
                              >
                                {fr ? TYPE_NAME[mv.spec.type].fr : TYPE_NAME[mv.spec.type].en}
                              </span>
                              <G4CategoryBadge cat={mv.spec.cat} fr={fr} />
                            </div>
                            <span className="tnum shrink-0 rounded bg-slate-950/85 px-1.5 py-[1px] font-mono text-[9.5px] font-black text-slate-200">
                              PP {mv.pp}/{mv.spec.maxPp}
                            </span>
                          </div>

                          <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[8.5px] text-slate-300">
                            <span className="truncate">{note ?? (mv.spec.power > 0 ? (fr ? 'Attaque directe' : 'Direct attack') : '')}</span>
                            {mv.spec.power > 0 && (
                              <span className="tnum shrink-0 font-bold text-amber-300/90">
                                {fr ? 'Puis.' : 'Pwr'} {mv.spec.power}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Classic Platinum Bottom Cancel / Quick Switch Bar */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('prev');
                        setTouchView('menu');
                      }}
                      className="dpp-touch-btn dpp-btn-back flex-1 cursor-pointer rounded-xl py-2 font-mono text-[11px] font-black tracking-wider text-white"
                    >
                      ◀ {fr ? 'RETOUR' : 'CANCEL'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('tap');
                        setTouchView('party');
                      }}
                      className="dpp-touch-btn dpp-btn-poke cursor-pointer rounded-xl px-3 py-2 font-mono text-[10.5px] font-black text-white"
                    >
                      POKÉMON
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('tap');
                        setTouchView('bag');
                      }}
                      className="dpp-touch-btn dpp-btn-bag cursor-pointer rounded-xl px-3 py-2 font-mono text-[10.5px] font-black text-white"
                    >
                      {fr ? 'SAC' : 'BAG'}
                    </button>
                  </div>
                </div>
              ) : effectiveTouchView === 'party' ? (
                /* ═══ PLATINUM 6-SLOT PARTY TOUCH SCREEN (Teal Striped DS Party UI!) ═══ */
                <div className="relative z-10 flex flex-1 flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span
                      className={`font-mono text-[10px] font-black uppercase tracking-wider ${
                        forceSwitch ? 'text-amber-300' : 'text-teal-200'
                      }`}
                    >
                      {forceSwitch
                        ? fr
                          ? '⚠ Choisis le prochain Pokémon à envoyer !'
                          : '⚠ Choose your next Pokémon!'
                        : fr
                          ? 'Équipe Sinnoh · Touche pour changer'
                          : 'Sinnoh Party · Tap to switch in'}
                    </span>
                    <span className="tnum font-mono text-[10px] font-black text-teal-200/85">
                      {playerAliveCount}/6
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {battle.playerTeam.map((m, idx) => {
                      const isCurrent = idx === displaySnap.playerIdx;
                      const fainted = m.hp <= 0;
                      return (
                        <button
                          key={m.spec.id}
                          type="button"
                          disabled={isCurrent || fainted}
                          onClick={() => act({ kind: 'switch', teamIdx: idx })}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-xl border-2 px-2 py-1.5 text-left transition active:scale-[0.97] ${
                            isCurrent
                              ? 'border-emerald-300 bg-emerald-900/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                              : fainted
                                ? 'cursor-not-allowed border-slate-700/70 bg-slate-900/55 opacity-45 grayscale'
                                : 'border-teal-400/55 bg-[#1b404e]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:border-amber-300 hover:bg-[#235162]'
                          }`}
                        >
                          <img
                            src={DPPT_SPRITE(m.spec.dex)}
                            alt=""
                            className="pk-pixel h-10 w-10 shrink-0 object-contain"
                            draggable={false}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-mono text-[10px] font-black text-white">
                                {fr ? m.spec.fr : m.spec.en}
                              </span>
                              <span className="tnum shrink-0 font-mono text-[8.5px] font-bold text-teal-200">
                                {fainted ? 'K.O.' : isCurrent ? (fr ? 'ACTIF' : 'IN') : `${fr ? 'N.' : 'Lv'}${m.spec.level}`}
                              </span>
                            </div>
                            <div className="mt-0.5">
                              <DppHpBar hp={m.hp} maxHp={m.maxHp} fr={fr} compact />
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[8.5px]">
                              <DppStatusBadge status={m.status} fr={fr} />
                              <span className="tnum ml-auto font-black text-slate-100">
                                {m.hp}/{m.maxHp}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {!forceSwitch && (
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('prev');
                        setTouchView('menu');
                      }}
                      className="dpp-touch-btn dpp-btn-back w-full cursor-pointer rounded-xl py-2 font-mono text-[11px] font-black tracking-wider text-white"
                    >
                      ◀ {fr ? 'RETOUR' : 'CANCEL'}
                    </button>
                  )}
                </div>
              ) : (
                /* ═══ PLATINUM BAG MEDICINE POCKET TOUCH SCREEN ═══ */
                <div className="relative z-10 flex flex-1 flex-col justify-between gap-2">
                  <div className="flex items-center justify-between px-0.5 font-mono text-[10px] font-black uppercase tracking-wider text-amber-300">
                    <span>🎒 {fr ? 'POCHE SOINS · SAC SINNOH' : 'MEDICINE POCKET · SINNOH BAG'}</span>
                    <span>×{battle.fullRestoresLeft}</span>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border-2 border-amber-400/55 bg-slate-900/80 p-3 shadow-inner">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-amber-300/45 bg-amber-500/15">
                      <img
                        src={ITEM_SPRITE('full-restore')}
                        alt={fr ? 'Guérison' : 'Full Restore'}
                        className="pk-pixel h-9 w-9 object-contain"
                        draggable={false}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-black text-amber-200">
                          {fr ? 'Guérison' : 'Full Restore'}
                        </span>
                        <span className="tnum rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-200">
                          ×{battle.fullRestoresLeft}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-slate-300">
                        {fr
                          ? `Restaure tous les PV et le statut de ${pActive.spec.fr} (${pActive.hp}/${pActive.maxHp} PV).`
                          : `Fully restores ${pActive.spec.en}’s HP & status (${pActive.hp}/${pActive.maxHp} HP).`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        playPoketchBeep('prev');
                        setTouchView('menu');
                      }}
                      className="dpp-touch-btn dpp-btn-back flex-1 cursor-pointer rounded-xl py-2.5 font-mono text-[11px] font-black tracking-wider text-white"
                    >
                      ◀ {fr ? 'RETOUR' : 'CANCEL'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        battle.fullRestoresLeft <= 0 ||
                        (pActive.hp === pActive.maxHp && pActive.status === 'none')
                      }
                      onClick={() => act({ kind: 'full_restore' })}
                      className="dpp-touch-btn dpp-btn-bag flex-[1.4] cursor-pointer rounded-xl py-2.5 font-mono text-[11px] font-black tracking-wider text-white disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {battle.fullRestoresLeft <= 0
                        ? fr
                          ? 'ÉPUISÉ'
                          : 'EMPTY'
                        : pActive.hp === pActive.maxHp && pActive.status === 'none'
                          ? fr
                            ? 'PV DÉJÀ AU MAX'
                            : 'ALREADY FULL HP'
                          : fr
                            ? 'UTILISER GUÉRISON'
                            : 'USE FULL RESTORE'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Toggleable full Showdown turn log drawer below the DS console */}
          {showLog && (
            <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-line bg-paper-2/85 p-2.5 font-mono text-[10.5px] leading-snug">
              {battle.log.map((l) => (
                <p
                  key={l.id}
                  className={
                    l.tone === 'super'
                      ? 'font-bold text-emerald-700 dark:text-emerald-300'
                      : l.tone === 'ko'
                        ? 'font-bold text-rose-700 dark:text-rose-300'
                        : l.tone === 'cynthia'
                          ? 'font-bold text-amber-700 dark:text-amber-300'
                          : l.tone === 'heal'
                            ? 'font-bold text-sky-700 dark:text-sky-300'
                            : 'text-ink-2'
                  }
                >
                  ▸ {fr ? l.fr : l.en}
                </p>
              ))}
              <div ref={logEndRef} />
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
