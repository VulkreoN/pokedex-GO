/**
 * Lazy-loaded Edo interactive trials for the secret Johto Legends (`hooh`) quest:
 *  - `tablet` (Act I): 3×3 rotating stone tablet of the Ruins of Alph (reconstruct the Twin Towers & Ho-Oh emblem)
 *                      with an optional synthesized 13.5 kHz Ruins of Alph mysterious radio pulse.
 *  - `bells`  (Act V): Kimono Girls' 5-bell pentatonic *suzu* chime trial (3 progressive lore sequences,
 *                      100% playable muted via clear colour halos, swinging motion & kanji labels).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { feedback, playSuzu, useFeedbackPref } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  JOHTO_DONE_STAGE,
  completeAlphTablet,
  completeJohtoQuest,
  useJohtoQuest,
  type JohtoTrialMode,
} from '../lib/johtoQuest.js';
import { useEasterEgg } from './EasterEggs.js';
import { useToast } from './toast.js';
import { Button, Sheet } from './ui.js';
import { UnownText } from './UnownGlyphs.js';

/* ── Shared stone-tablet artwork sliced into 9 rotatable tiles (`0..3` × 90° clockwise) ── */
const INITIAL_TURNS = [1, 2, 3, 2, 1, 2, 3, 1, 2] as const;

/** Eerie low-volume Ruins of Alph radio pulse synthesizer (starts only on explicit toggle, cleans up on close). */
function startAlphRadio(): () => void {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return () => {};
  let ctx: AudioContext | null = null;
  let timer = 0;
  try {
    ctx = new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    const master = ctx.createGain();
    master.gain.value = 0.045;
    master.connect(ctx.destination);
    const notes = [440, 466.16, 392, 587.33, 415.3, 349.23, 523.25, 369.99];
    let step = 0;
    const pulse = () => {
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const f = notes[step % notes.length]!;
      step++;
      const osc = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * (step % 2 === 0 ? 1.07 : 0.94), now + 0.34);
      mod.type = 'triangle';
      mod.frequency.value = 7.5;
      modGain.gain.value = 14;
      mod.connect(modGain).connect(osc.frequency);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.9, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      osc.connect(g).connect(master);
      osc.onended = () => {
        try {
          osc.disconnect();
          mod.disconnect();
          modGain.disconnect();
          g.disconnect();
        } catch {}
      };
      osc.start(now);
      mod.start(now);
      osc.stop(now + 0.44);
      mod.stop(now + 0.44);
    };
    pulse();
    timer = window.setInterval(pulse, 490);
  } catch {
    return () => {};
  }
  return () => {
    window.clearInterval(timer);
    try {
      void ctx?.close();
    } catch {}
  };
}

/** Crisp stone clack when rotating a Ruins of Alph tile. */
function playStoneClack(enabled: boolean, aligned: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    const ctx = new Ctor();
    const now = ctx.currentTime + 0.004;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(aligned ? 540 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(aligned ? 720 : 140, now + 0.055);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.16, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(g).connect(ctx.destination);
    osc.onended = () => { void ctx.close().catch(() => {}); };
    osc.start(now);
    osc.stop(now + 0.09);
  } catch {}
}

/** One sliced viewport (`0..2` col × `0..2` row) of the carved Twin Towers & Ho-Oh stone relief. */
function TabletSliceSvg({ index, aligned }: { index: number; aligned: boolean }) {
  const col = index % 3;
  const row = Math.floor(index / 3);
  const stroke = aligned ? '#f5cf6e' : '#cfc2a6';
  const accent = aligned ? '#f08a5d' : '#a89a7e';
  const silver = aligned ? '#cbd5e1' : '#9ca3af';
  return (
    <svg viewBox={`${col * 100} ${row * 100} 100 100`} className="pointer-events-none h-full w-full select-none" aria-hidden="true">
      {/* Stone relief frame + concentric celestial ring */}
      <rect x="8" y="8" width="284" height="284" rx="10" fill="none" stroke={stroke} strokeWidth="4" strokeOpacity="0.55" />
      <circle cx="150" cy="144" r="108" fill="none" stroke={stroke} strokeWidth="3.2" strokeDasharray="10 7" strokeOpacity="0.45" />
      {/* Sacred Rainbow / Solar Crest crossing the top */}
      <path d="M26 116 Q150 6 274 116" fill="none" stroke={accent} strokeWidth="7" strokeOpacity="0.82" />
      <path d="M40 128 Q150 28 260 128" fill="none" stroke={stroke} strokeWidth="5.5" strokeOpacity="0.9" />
      {/* Ho-Oh stylized wing & crown emblem in the center-top */}
      <path
        d="M150 48 L150 96 M136 58 L150 44 L164 58 M62 96 Q104 72 142 108 L112 126 Q86 114 62 96 Z M238 96 Q196 72 158 108 L188 126 Q214 114 238 96 Z"
        fill={aligned ? 'rgb(245 207 110 / 0.28)' : 'rgb(207 194 166 / 0.14)'}
        stroke={stroke}
        strokeWidth="4.2"
        strokeLinejoin="round"
      />
      <circle cx="150" cy="112" r="14" fill="none" stroke={accent} strokeWidth="4.5" />
      <circle cx="150" cy="112" r="5" fill={stroke} />
      {/* Twin Towers of Ecruteak: West Brass Tower (left, Silver moon) & East Bell Tower (right, Gold sun) */}
      <g fill="none" stroke={silver} strokeWidth="4.2" strokeLinejoin="round">
        <circle cx="72" cy="156" r="13" strokeOpacity="0.85" />
        <path d="M44 268 H102 M52 268 V212 H94 V268 M38 212 Q73 196 108 212 M58 202 V176 H88 V202 M48 178 Q73 166 98 178" />
        {/* Lightning fracture across West Tower */}
        <path d="M74 148 L66 172 L78 176 L64 202" stroke={aligned ? '#fde047' : stroke} strokeWidth="3.2" />
      </g>
      <g fill="none" stroke={stroke} strokeWidth="4.2" strokeLinejoin="round">
        <circle cx="228" cy="156" r="13" fill={aligned ? 'rgb(245 207 110 / 0.25)' : 'none'} />
        <path d="M198 268 H256 M206 268 V212 H248 V268 M192 212 Q227 196 262 212 M212 202 V176 H242 V202 M202 178 Q227 166 252 178 M227 168 V142" />
      </g>
      {/* Center shrine bridge & 3 Beast elemental jewels (Thunder, Fire, Rain) along the bottom */}
      <path d="M104 236 Q150 206 196 236 M112 254 H188" fill="none" stroke={stroke} strokeWidth="4" />
      <polygon points="150,152 166,184 150,214 134,184" fill={aligned ? 'rgb(240 138 93 / 0.24)' : 'none'} stroke={accent} strokeWidth="3.8" />
      <circle cx="122" cy="272" r="9" fill={aligned ? '#fde047' : 'none'} stroke={stroke} strokeWidth="3" />
      <circle cx="150" cy="272" r="9" fill={aligned ? '#f04832' : 'none'} stroke={accent} strokeWidth="3" />
      <circle cx="178" cy="272" r="9" fill={aligned ? '#38bdf8' : 'none'} stroke={silver} strokeWidth="3" />
      {/* Corner orientation pips so edge alignment is unmistakable */}
      <circle cx="28" cy="28" r="5" fill={stroke} opacity="0.7" />
      <circle cx="272" cy="28" r="5" fill={stroke} opacity="0.7" />
      <path d="M24 276 L34 266 M276 276 L266 266" stroke={stroke} strokeWidth="3.5" opacity="0.7" />
    </svg>
  );
}

function AlphTabletPuzzle({ onClose }: { onClose: () => void }) {
  const { lang } = useLang();
  const toast = useToast();
  const sounds = useFeedbackPref('sounds');
  const [turns, setTurns] = useState<number[]>(() => [...INITIAL_TURNS]);
  const [solved, setSolved] = useState(false);
  const [radioOn, setRadioOn] = useState(false);
  const stopRadioRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopRadioRef.current?.();
      stopRadioRef.current = null;
    };
  }, []);

  const toggleRadio = () => {
    if (radioOn) {
      stopRadioRef.current?.();
      stopRadioRef.current = null;
      setRadioOn(false);
    } else {
      stopRadioRef.current = startAlphRadio();
      setRadioOn(true);
    }
  };

  const rotateTile = (i: number) => {
    if (solved) return;
    setTurns((prev) => {
      const next = [...prev];
      next[i] = next[i]! + 1;
      const isAligned = next[i]! % 4 === 0;
      playStoneClack(sounds, isAligned);
      if (next.every((t) => t % 4 === 0)) {
        setSolved(true);
        stopRadioRef.current?.();
        stopRadioRef.current = null;
        setRadioOn(false);
        const advanced = completeAlphTablet();
        feedback('milestone');
        playSuzu('hooh');
        if (advanced) {
          toast(
            lang === 'fr'
              ? 'La stèle s’illumine ! Acte II débloqué dans le Rouleau de la Tour.'
              : 'The stone tablet glows! Act II unlocked in the Brass Tower Scroll.',
            { duration: 4800 },
          );
        }
      }
      return next;
    });
  };

  const alignedCount = turns.filter((t) => t % 4 === 0).length;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-[#1a1612] px-3 py-2 text-amber-100">
        <div className="min-w-0">
          <UnownText text="HO-OH  LUGIA" size={17} className="text-amber-300" />
          <p className="mt-0.5 text-[11px] text-amber-100/75">
            {lang === 'fr'
              ? `Tourne chaque dalle jusqu’à réaligner les Tours Jumelles (${alignedCount}/9).`
              : `Rotate each stone slab until the Twin Towers align (${alignedCount}/9).`}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleRadio}
          aria-pressed={radioOn}
          className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition active:scale-95 ${
            radioOn
              ? 'border-amber-300 bg-amber-400/20 text-amber-200'
              : 'border-amber-100/25 bg-black/30 text-amber-100/80 hover:border-amber-200/50'
          }`}
        >
          <span aria-hidden="true">{radioOn ? '📻' : '🔇'}</span>
          <span>13.5 kHz</span>
        </button>
      </div>

      {/* 3×3 carved stone grid */}
      <div
        className={`mx-auto grid max-w-[312px] grid-cols-3 gap-1 rounded-xl border-2 p-1.5 transition-colors duration-300 ${
          solved ? 'border-amber-400 bg-amber-950/50 shadow-[0_0_28px_rgb(245,207,110,0.35)]' : 'border-stone-600/70 bg-[#12100d]'
        }`}
      >
        {turns.map((turn, i) => {
          const aligned = turn % 4 === 0;
          return (
            <button
              key={i}
              type="button"
              onClick={() => rotateTile(i)}
              disabled={solved}
              aria-label={
                lang === 'fr'
                  ? `Dalle ${i + 1}${aligned ? ' (alignée)' : ''}`
                  : `Tile ${i + 1}${aligned ? ' (aligned)' : ''}`
              }
              className={`relative aspect-square cursor-pointer overflow-hidden rounded border bg-[#26211a] touch-manipulation transition-[border-color,box-shadow] duration-200 active:scale-[0.97] ${
                aligned
                  ? 'border-amber-400/75 shadow-[0_0_10px_rgb(245,207,110,0.28)_inset]'
                  : 'border-stone-500/45 hover:border-amber-200/55'
              }`}
            >
              <div
                className="h-full w-full"
                style={{
                  transform: `rotate(${turn * 90}deg)`,
                  transition: 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)',
                }}
              >
                <TabletSliceSvg index={i} aligned={aligned} />
              </div>
            </button>
          );
        })}
      </div>

      {solved ? (
        <div className="space-y-2.5 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-center">
          <UnownText
            text={lang === 'fr' ? 'FOUDRE  FEU  PLUIE' : 'THUNDER  FIRE  RAIN'}
            size={16}
            className="text-amber-600 dark:text-amber-300"
          />
          <p className="text-xs leading-relaxed text-ink-2" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', Georgia, serif" }}>
            {lang === 'fr' ? (
              <>
                <span className="block">Trois cris dans la nuit</span>
                <span className="block">Foudre puis feu puis la pluie</span>
                <span className="block">Suis le rouleau saint!</span>
              </>
            ) : (
              <>
                <span className="block">Three cries in the night</span>
                <span className="block">Thunder then fire then the rain</span>
                <span className="block">Follow the old scroll!</span>
              </>
            )}
          </p>
          <div className="flex justify-center gap-2 pt-1">
            <Button
              tone="quiet"
              className="min-h-9 px-3 text-xs"
              onClick={() => {
                setTurns([...INITIAL_TURNS]);
                setSolved(false);
              }}
            >
              {lang === 'fr' ? 'Rejouer' : 'Replay'}
            </Button>
            <Button className="min-h-9 px-4 text-xs" onClick={onClose}>
              {lang === 'fr' ? 'Continuer la quête' : 'Continue quest'}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-center text-[11px] text-ink-3">
          {lang === 'fr'
            ? 'Astuce : une dalle bien orientée s’illumine d’or sur ses bords.'
            : 'Tip: a properly oriented slab glows gold along its seams.'}
        </p>
      )}
    </div>
  );
}

/* ── Act V: Kimono Girls' 5-bell pentatonic *suzu* trial ── */
const BELL_SPECS = [
  { id: 0, guardian: 'raikou', kanji: '雷', color: '#eab308', glow: 'rgb(250 204 21 / 0.65)', fr: 'Tonnerre', en: 'Thunder' },
  { id: 1, guardian: 'entei', kanji: '炎', color: '#dc3b26', glow: 'rgb(224 65 40 / 0.65)', fr: 'Feu', en: 'Fire' },
  { id: 2, guardian: 'suicune', kanji: '水', color: '#2aa4db', glow: 'rgb(56 189 248 / 0.65)', fr: 'Averse', en: 'Rain' },
  { id: 3, guardian: 'hooh', kanji: '陽', color: '#d9962b', glow: 'rgb(245 196 84 / 0.68)', fr: 'Aube', en: 'Dawn' },
  { id: 4, guardian: 'lugia', kanji: '陰', color: '#94a3b8', glow: 'rgb(203 213 225 / 0.68)', fr: 'Lune', en: 'Moon' },
] as const;

/** 3 meaningful lore phrases (Thunder->Fire->Rain, Twin Bells around the storm, Awakening of all five). */
const MELODIES: readonly (readonly number[])[] = [
  [0, 1, 2],
  [3, 0, 1, 4],
  [0, 1, 2, 3, 4],
];

function KimonoBellsTrial({ onClose }: { onClose: () => void }) {
  const { lang } = useLang();
  const findEgg = useEasterEgg();
  const quest = useJohtoQuest();
  const [round, setRound] = useState(0);
  const [lit, setLit] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [input, setInput] = useState<number[]>([]);
  const [status, setStatus] = useState<'ready' | 'listen' | 'your_turn' | 'miss' | 'won'>('ready');
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const playMelody = useCallback(
    (roundIndex: number) => {
      clearTimers();
      const seq = MELODIES[roundIndex]!;
      setPlaying(true);
      setInput([]);
      setStatus('listen');
      seq.forEach((bellId, i) => {
        const tOn = window.setTimeout(() => {
          setLit(bellId);
          playSuzu(BELL_SPECS[bellId]!.guardian);
        }, 380 + i * 620);
        const tOff = window.setTimeout(() => setLit(null), 380 + i * 620 + 400);
        timersRef.current.push(tOn, tOff);
      });
      const tDone = window.setTimeout(() => {
        setPlaying(false);
        setStatus('your_turn');
      }, 380 + seq.length * 620 + 120);
      timersRef.current.push(tDone);
    },
    [clearTimers],
  );

  // Auto-play the first phrase gently when opening the sheet.
  useEffect(() => {
    const id = window.setTimeout(() => playMelody(0), 280);
    return () => window.clearTimeout(id);
  }, [playMelody]);

  const tapBell = (bellId: number) => {
    if (playing || status === 'won') return;
    setLit(bellId);
    playSuzu(BELL_SPECS[bellId]!.guardian);
    const off = window.setTimeout(() => setLit((cur) => (cur === bellId ? null : cur)), 260);
    timersRef.current.push(off);

    const seq = MELODIES[round]!;
    const expected = seq[input.length];
    if (bellId !== expected) {
      feedback('untick');
      setStatus('miss');
      setInput([]);
      const retry = window.setTimeout(() => playMelody(round), 850);
      timersRef.current.push(retry);
      return;
    }

    const next = [...input, bellId];
    setInput(next);
    if (next.length < seq.length) return;

    if (round + 1 < MELODIES.length) {
      feedback('tick');
      const nextRound = round + 1;
      setRound(nextRound);
      setPlaying(true);
      const goNext = window.setTimeout(() => playMelody(nextRound), 760);
      timersRef.current.push(goNext);
      return;
    }

    // All 3 melodies completed!
    setStatus('won');
    const firstTime = completeJohtoQuest();
    feedback('success');
    if (firstTime || quest.stage < JOHTO_DONE_STAGE) {
      const doneTimer = window.setTimeout(() => {
        onClose();
        void findEgg('johto');
      }, 900);
      timersRef.current.push(doneTimer);
    }
  };

  const seq = MELODIES[round]!;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-paper/75 px-3.5 py-2.5 text-center">
        <UnownText text={lang === 'fr' ? 'ROSALIA' : 'ECRUTEAK'} size={16} className="text-ink-3" />
        <p className="mt-1 text-xs font-semibold text-ink">
          {status === 'listen' && (lang === 'fr' ? `Phrase ${round + 1}/3 — Observe et écoute le carillon…` : `Phrase ${round + 1}/3 — Watch and listen to the bells…`)}
          {status === 'your_turn' && (lang === 'fr' ? `Phrase ${round + 1}/3 — À toi ! (${input.length}/${seq.length})` : `Phrase ${round + 1}/3 — Your turn! (${input.length}/${seq.length})`)}
          {status === 'miss' && (lang === 'fr' ? 'Fausse note… les cloches reprennent la phrase.' : 'Missed note… the bells repeat the phrase.')}
          {status === 'won' && (lang === 'fr' ? 'Les deux Tours répondent à l’unisson ! ✨' : 'Both Towers answer in unison! ✨')}
          {status === 'ready' && (lang === 'fr' ? 'Préparation du carillon…' : 'Preparing the bells…')}
        </p>
        {/* Visual step dots (accessible even completely muted) */}
        <div className="mt-2 flex items-center justify-center gap-1.5" aria-hidden="true">
          {seq.map((_, i) => (
            <span
              key={i}
              className="h-2 w-2 rounded-full transition-colors duration-200"
              style={{
                background: i < input.length ? BELL_SPECS[seq[i]!]!.color : 'color-mix(in srgb, var(--ink) 20%, transparent)',
              }}
            />
          ))}
        </div>
      </div>

      {/* Shrine wooden beam + 5 hanging Edo suzu bells */}
      <div className="relative rounded-xl border border-line bg-gradient-to-b from-[#231914] via-[#1a1310] to-[#120d0b] px-2 pt-3 pb-4 shadow-inner">
        <div className="mx-2 mb-3 h-2 rounded-full bg-gradient-to-r from-[#8f6834] via-[#d9b25f] to-[#8f6834] shadow" aria-hidden="true" />
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
          {BELL_SPECS.map((b) => {
            const active = lit === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => tapBell(b.id)}
                disabled={playing || status === 'won'}
                aria-label={`${b.kanji} ${lang === 'fr' ? b.fr : b.en}`}
                className="group flex cursor-pointer flex-col items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-amber-300 disabled:cursor-default touch-manipulation"
              >
                <span className="h-3 w-0.5 bg-amber-300/60" aria-hidden="true" />
                <span
                  className="flex h-14 w-12 items-center justify-center rounded-t-2xl rounded-b-xl border-2 text-lg font-black transition-[transform,box-shadow,background-color] duration-150 sm:h-16 sm:w-14 sm:text-xl"
                  style={{
                    fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif",
                    borderColor: active ? '#fff8dc' : b.color,
                    background: active
                      ? `radial-gradient(circle at 40% 30%, #fff8dc, ${b.color})`
                      : `radial-gradient(circle at 40% 30%, ${b.color}55, #1f1713 85%)`,
                    color: active ? '#171008' : '#f8f3e6',
                    boxShadow: active ? `0 0 24px 6px ${b.glow}` : '0 4px 10px rgb(0 0 0 / 0.45)',
                    transform: active ? 'scale(1.08) rotate(-5deg)' : 'scale(1)',
                  }}
                >
                  {b.kanji}
                </span>
                <span className="text-[10px] font-semibold text-amber-100/80">{lang === 'fr' ? b.fr : b.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="flex gap-2">
          {status !== 'won' ? (
            <Button tone="quiet" className="min-h-9 px-3 text-xs" disabled={playing} onClick={() => playMelody(round)}>
              {lang === 'fr' ? 'Réécouter' : 'Replay phrase'}
            </Button>
          ) : (
            <Button
              tone="quiet"
              className="min-h-9 px-3 text-xs"
              onClick={() => {
                setRound(0);
                setStatus('ready');
                playMelody(0);
              }}
            >
              {lang === 'fr' ? 'Rejouer' : 'Play again'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function JohtoTrialSheet({
  open,
  mode,
  onClose,
}: {
  open: boolean;
  mode: JohtoTrialMode;
  onClose: () => void;
}) {
  const { lang } = useLang();
  const title =
    mode === 'tablet'
      ? (lang === 'fr' ? 'Stèle des Ruines d’Alpha' : 'Ruins of Alph Tablet')
      : (lang === 'fr' ? 'Carillon des Sœurs Kimono' : 'Kimono Girls’ Chime');

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {mode === 'tablet' ? <AlphTabletPuzzle onClose={onClose} /> : <KimonoBellsTrial onClose={onClose} />}
    </Sheet>
  );
}
