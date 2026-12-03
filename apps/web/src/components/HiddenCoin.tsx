/**
 * Gimmighoul Coin treasure hunt + Mordudor (#999) Cookie Clicker:
 * - 4 hidden bonus coins across Pokédex, Game, PvP & About (+200 coins each toward 999).
 * - 1 clickable coin with a live `count / 999` counter on Mordudor's page (/dex/999).
 * Reaching 999 coins unlocks Gholdengo's golden celebration & secret medal!
 */
import { useEffect, useRef, useState } from 'react';
import {
  GHOLDENGO_COIN_GOAL,
  clickMordudorCoin,
  collectHiddenCoin,
  getCoinCount,
  getCollectedCoins,
  isGholdengoDone,
  onCoinsChange,
  type CoinSpot,
} from '../lib/eggBus.js';
import { feedback, useFeedbackPref } from '../lib/feedback.js';
import { useT } from '../lib/i18n.js';
import { useToast } from './toast.js';

let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  try {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume().catch(() => {});
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playCoinChime(sounds: boolean, big = false, combo = 0) {
  if (!sounds) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime;
    const semitones = Math.min(12, combo % 13);
    const mult = big ? 1 : Math.pow(2, semitones / 24);
    const notes: [number, number, number][] = big
      ? [
          [987.77, 0, 0.08],      // B5
          [1318.51, 0.075, 0.24], // E6
        ]
      : [[1046.5 * mult, 0, 0.075]]; // crisp single metallic ding for fast clicking
    for (const [freq, start, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0 + start);
      gain.gain.setValueAtTime(0.0001, t0 + start);
      gain.gain.exponentialRampToValueAtTime(big ? 0.09 : 0.055, t0 + start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + start);
      osc.stop(t0 + start + dur + 0.02);
    }
  } catch {}
}

function CoinSvg({ id, size = 18 }: { id: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="drop-shadow-[0_1px_3px_rgba(245,158,11,0.45)]">
      <defs>
        <radialGradient id={`coin-g-${id}`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="45%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#b45309" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="10" fill={`url(#coin-g-${id})`} stroke="#92400e" strokeWidth="1.4" />
      <circle cx="12" cy="12" r="7.2" fill="none" stroke="#fef08a" strokeWidth="1" strokeDasharray="2 1.5" opacity="0.85" />
      <circle cx="12" cy="12" r="2.2" fill="#92400e" opacity="0.65" />
      <path d="M7.5 6.5 L9.5 8.5" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

/** Discreet hidden bonus coin (+200 toward 999) tucked into Pokédex, Game, PvP & About. */
export function HiddenCoin({ spot, className = '' }: { spot: CoinSpot; className?: string }) {
  const t = useT();
  const toast = useToast();
  const sounds = useFeedbackPref('sounds');
  const [hidden, setHidden] = useState(() => isGholdengoDone() || getCollectedCoins().has(spot));
  const [popping, setPopping] = useState(false);

  useEffect(() => {
    const sync = () => setHidden(isGholdengoDone() || getCollectedCoins().has(spot));
    sync();
    return onCoinsChange(sync);
  }, [spot]);

  if (hidden && !popping) return null;

  const pick = () => {
    if (popping || hidden) return;
    setPopping(true);
    feedback('tick');
    playCoinChime(sounds, true);
    const res = collectHiddenCoin(spot);
    if (!res.completed && res.bonus > 0) {
      toast(t.egg_coin_bonus(res.bonus, res.count, res.goal), { duration: 3000 });
    }
    window.setTimeout(() => {
      setPopping(false);
      setHidden(true);
    }, 260);
  };

  return (
    <button
      type="button"
      onClick={pick}
      title={t.egg_coin}
      aria-label={t.egg_coin}
      className={`group inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full opacity-55 transition duration-200 hover:scale-125 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 active:scale-90 ${
        popping ? 'scale-150 opacity-0' : ''
      } ${className}`}
    >
      <CoinSvg id={spot} size={18} />
    </button>
  );
}

/** Clickable Gimmighoul Coin with a live `count / 999` counter on Mordudor (#999)'s species page. */
export function GimmighoulCoinClicker() {
  const t = useT();
  const sounds = useFeedbackPref('sounds');
  const [count, setCount] = useState(getCoinCount);
  const [done, setDone] = useState(isGholdengoDone);
  const [pops, setPops] = useState<{ id: number; dx: number }[]>([]);
  const nextPop = useRef(0);
  const combo = useRef(0);
  const comboTimer = useRef<number | null>(null);

  useEffect(() => {
    const sync = () => {
      setCount(getCoinCount());
      setDone(isGholdengoDone());
    };
    sync();
    return onCoinsChange(sync);
  }, []);

  const tap = () => {
    if (done) return;
    combo.current++;
    if (comboTimer.current) window.clearTimeout(comboTimer.current);
    comboTimer.current = window.setTimeout(() => { combo.current = 0; }, 900);
    feedback('tick');
    playCoinChime(sounds, false, combo.current);
    const res = clickMordudorCoin();
    setCount(res.count);
    if (res.completed) setDone(true);
    const id = ++nextPop.current;
    const dx = ((id % 5) - 2) * 7;
    setPops((prev) => [...prev.slice(-6), { id, dx }]);
    window.setTimeout(() => setPops((prev) => prev.filter((p) => p.id !== id)), 550);
  };

  if (done) {
    return (
      <span className="tnum inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-600 dark:text-amber-300">
        <CoinSvg id="done" size={16} />
        {GHOLDENGO_COIN_GOAL} / {GHOLDENGO_COIN_GOAL} ✓
      </span>
    );
  }

  return (
    <div className="relative inline-flex items-center gap-1.5">
      {pops.map((p) => (
        <span
          key={p.id}
          aria-hidden="true"
          style={{ left: `${10 + p.dx}px` }}
          className="pointer-events-none absolute -top-5 select-none text-xs font-black text-amber-500 animate-bounce dark:text-amber-300"
        >
          +1
        </span>
      ))}
      <button
        type="button"
        onClick={tap}
        title={t.egg_coin}
        aria-label={`${t.egg_coin} (${count} / ${GHOLDENGO_COIN_GOAL})`}
        className="inline-flex min-h-9 touch-manipulation select-none items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-700 transition hover:bg-amber-500/20 active:scale-95 dark:text-amber-300"
      >
        <CoinSvg id="clicker" size={20} />
        <span className="tnum">{count} / {GHOLDENGO_COIN_GOAL}</span>
      </button>
    </div>
  );
}
