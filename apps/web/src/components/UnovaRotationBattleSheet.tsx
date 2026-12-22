/**
 * Act III of "Vérité ou Idéal" — 100% Authentic Nintendo DS Pokémon Black & White Dual-Screen Climax!
 *
 * Faithful to Pokémon Black & White's iconic DS presentation:
 * 1. Throne Room Entrance (`intro`): Official N's Castle Throne Room (`/icons/unova-throne.png`), 5G N sprite
 *    flanked by animated 5G Dragon & Zoroark, Gen 5 Starter picker (Serperior / Emboar / Samurott) + Lead picker.
 * 2. Authentic Animated Pokémon Black & White `VS` Cut-In (`vs_n` & `vs_ghetsis`):
 *    - Pitch-black void -> horizontal electric plasma lightning ribbon rendered live at 60fps on Canvas
 *    - Official 128×64 DS VS mugshot (`/icons/unova-vs-n.png` / `/icons/unova-vs-ghetsis.png`) sliding in on the left
 *    - Crisp white pixel name (`N` / `GHETIS`) below the band
 *    - Official Team Plasma Shield Crest (`/icons/unova-plasma-crest.png`) slamming in & overlapping the band on the right!
 * 3. Animated 60fps DNA Splicers Kyurem Fusion Cutscene (`ghetsis_fusion`) between N & Ghetsis!
 * 4. Authentic Nintendo DS Pokémon Black & White Dual-Screen Battle Console (`bw-shell`):
 *    - Top Screen: Real official N's Castle battle terrain (`/icons/unova-battle-bg.png`, ornate blue/gold pedestals!),
 *      dynamic Gen 5 camera punch, animated `gen5ani` front/back sprites, 60fps type-specific attack VFX canvas
 *      (flames, thunderbolts, ice shards, dragon shockwaves, shadow orbs, slashes!), floating razor-sharp
 *      silver-white arrow-bar HUDs with exact integer HP & cyan EXP rail, and smoked-glass full-width dialogue bar
 *      with crimson top hairline!
 *    - Bottom Touch Screen: Authentic DS black status strip (`HH:MM · ■ IR · ■ ONLINE · ■ WIRELESS · [bat]`)
 *      over the iconic Giant Poké Ball touch deck (crimson upper half + opponent pips, central charcoal `ATTAQUE !` / `FIGHT !`
 *      button, ice-white lower half + player pips, and 3 white-beveled chamfered octagonal carbon buttons:
 *      `SAC` amber, `FUITE` sky-cyan, `POKÉMON` emerald)!
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import { feedback, playCgearBeep, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { playG5BattleSfx, playUnovaTrack } from '../lib/unovaAudio.js';
import {
  G5_TYPE_COLORS,
  G5_TYPE_NAME,
  UNOVA_STARTERS,
  buildNSquad,
  buildUnovaPlayerSquad,
  createUnovaBattle,
  executeUnovaTurn,
  g5Effectiveness,
  startGhetsisPhase,
  startKyuremPhase,
  type G5BattleEvent,
  type G5Mon,
  type G5PlayerAction,
  type G5Type,
  type UnovaBattleState,
  type UnovaStarterChoice,
} from '../lib/unovaBattle.js';
import {
  BW_OFFICIAL_ART,
  BW_SPRITE,
  UNOVA_ITEM_SPRITE,
  completeUnovaBattle,
  openUnovaFarewell,
  useUnovaQuest,
  type UnovaActMode,
} from '../lib/unovaQuest.js';
import { useToast } from './toast.js';
import { Button, Sheet } from './ui.js';

interface Props {
  open: boolean;
  mode: UnovaActMode;
  onClose: () => void;
}

type Stage = 'intro' | 'vs_n' | 'battle' | 'ghetsis_fusion' | 'vs_ghetsis';
type TouchView = 'menu' | 'moves' | 'party' | 'bag';

const SHOWDOWN_ANI_FRONT = (slug: string) => `https://play.pokemonshowdown.com/sprites/gen5ani/${slug}.gif`;
const SHOWDOWN_ANI_BACK = (slug: string) => `https://play.pokemonshowdown.com/sprites/gen5ani-back/${slug}.gif`;
const N_G5_SPRITE = '/icons/unova-sprite-n.png';
const N_G5_SPRITE_FALLBACK = 'https://play.pokemonshowdown.com/sprites/trainers/n.png';
const GHETSIS_B2W2_SPRITE = '/icons/unova-sprite-ghetsis-b2w2.png';
const GHETSIS_B2W2_FALLBACK = 'https://play.pokemonshowdown.com/sprites/trainers/ghetsis.png';

const FLEE_LINES_FR = [
  'N : « Tu ne peux pas fuir ta propre conviction ! »',
  'Ghetis : « Les portes du Palais sont verrouillées ! »',
  'Ton Dragon rugit : il veut aller jusqu’au bout !',
];
const FLEE_LINES_EN = [
  'N: “You cannot run from your own conviction!”',
  'Ghetsis: “The Castle gates are sealed shut!”',
  'Your Dragon roars — it refuses to back down!',
];

/** Authentic fast-ticking Gen 5 HP number animation (~220ms smooth drop, true to Black & White!). */
function useGen5FastHp(targetHp: number, maxHp: number, monKey: string): number {
  const [shown, setShown] = useState(targetHp);
  const shownRef = useRef(targetHp);
  const keyRef = useRef(monKey);

  useEffect(() => {
    if (keyRef.current !== monKey) {
      keyRef.current = monKey;
      shownRef.current = targetHp;
      setShown(targetHp);
      return;
    }
    if (Math.abs(shownRef.current - targetHp) < 0.1) {
      shownRef.current = targetHp;
      setShown(targetHp);
      return;
    }
    let raf = 0;
    const from = shownRef.current;
    const start = performance.now();
    const dur = Math.max(150, Math.min(340, (Math.abs(targetHp - from) / Math.max(1, maxHp)) * 380));
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const val = from + (targetHp - from) * p;
      shownRef.current = val;
      setShown(val);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [targetHp, maxHp, monKey]);

  return shown;
}

function useLiveClock(): string {
  const fmt = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')} : ${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const [clock, setClock] = useState(fmt);
  useEffect(() => {
    const id = window.setInterval(() => setClock(fmt()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return clock;
}

function Gen5MonSprite({
  mon,
  back = false,
  className = '',
}: {
  mon: G5Mon;
  back?: boolean;
  className?: string;
}) {
  const [fallback, setFallback] = useState(0);
  useEffect(() => setFallback(0), [mon.slug, back]);

  const src =
    fallback === 0
      ? back
        ? SHOWDOWN_ANI_BACK(mon.slug)
        : SHOWDOWN_ANI_FRONT(mon.slug)
      : fallback === 1 && mon.artId === mon.dex
        ? BW_SPRITE(mon.dex)
        : BW_OFFICIAL_ART(mon.artId);

  return (
    <img
      src={src}
      alt={mon.fr}
      onError={() => setFallback((f) => Math.min(2, f + 1))}
      draggable={false}
      className={`select-none object-contain ${fallback < 2 ? 'pk-pixel' : ''} ${className}`}
    />
  );
}

/**
 * Authentic Pokémon Black & White Animated VS Cut-In Screen!
 * Pitch-black background -> live 60fps scrolling electric plasma lightning band -> official 128×64 DS VS mugshot
 * (`unova-vs-n.png` / `unova-vs-ghetsis.png`) on the left, crisp white pixel name underneath, and the giant
 * metallic Team Plasma Shield Crest (`unova-plasma-crest.png`) slamming in & breaking out above/below the band!
 */
function BwVsCutIn({ boss }: { boss: 'n' | 'ghetsis' }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(performance.now());
  const isN = boss === 'n';

  useEffect(() => {
    startRef.current = performance.now();
    let raf = 0;

    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(render);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 380;
      const h = canvas.clientHeight || 240;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const el = (now - startRef.current) * 0.001;
      const t = now * 0.001;
      ctx.save();
      ctx.scale(dpr, dpr);

      // Pitch-black DS VS void
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Expanding horizontal plasma ribbon (exact ~40% middle strip from Pokémon Black & White!)
      const openP = Math.min(1, el / 0.24);
      const bandH = h * 0.42 * openP;
      const bandY = h * 0.5 - bandH * 0.5;

      if (bandH > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, bandY, w, bandH);
        ctx.clip();

        // Deep electric cobalt (N) or storm crimson-indigo (Ghetsis) gradient
        const bg = ctx.createLinearGradient(0, bandY, 0, bandY + bandH);
        if (isN) {
          bg.addColorStop(0, '#0a3a8c');
          bg.addColorStop(0.32, '#1d8cf8');
          bg.addColorStop(0.52, '#38d9ff');
          bg.addColorStop(0.75, '#0b5fd1');
          bg.addColorStop(1, '#062463');
        } else {
          bg.addColorStop(0, '#2e0619');
          bg.addColorStop(0.32, '#991b3a');
          bg.addColorStop(0.52, '#e11d48');
          bg.addColorStop(0.76, '#4c1d95');
          bg.addColorStop(1, '#1a0414');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, bandY, w, bandH);

        // Live scrolling high-voltage plasma lightning ribbons (authentic BW electric wave effect!)
        for (let layer = 0; layer < 4; layer++) {
          const speed = (layer % 2 === 0 ? 1 : -1) * (150 + layer * 65);
          const scroll = (t * speed) % w;
          ctx.beginPath();
          const midY = bandY + bandH * (0.28 + layer * 0.16);
          const amp = bandH * (0.14 + (layer === 1 ? 0.12 : 0));
          for (let x = -20; x <= w + 20; x += 10) {
            const nx = (x - scroll) * 0.045;
            const jag = Math.sin(nx * 2.7 + layer * 1.9) * amp + Math.cos(nx * 6.1 - t * 9) * (amp * 0.48);
            const py = midY + jag;
            if (x === -20) ctx.moveTo(x, py);
            else ctx.lineTo(x, py);
          }
          ctx.strokeStyle =
            layer === 1
              ? 'rgba(255, 255, 255, 0.92)'
              : isN
                ? 'rgba(186, 245, 255, 0.65)'
                : 'rgba(253, 164, 175, 0.65)';
          ctx.lineWidth = layer === 1 ? 4.5 : 2.2;
          ctx.stroke();
        }

        // Fast horizontal electric speed streaks
        for (let i = 0; i < 16; i++) {
          const sx = ((w - ((t * (380 + (i % 4) * 120) + i * 73) % (w + 140))) + w + 140) % (w + 140) - 70;
          const sy = bandY + ((i * 29) % Math.max(10, bandH - 4)) + 2;
          const sw = 38 + (i % 5) * 18;
          ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.85)' : isN ? 'rgba(125,249,255,0.55)' : 'rgba(251,113,133,0.55)';
          ctx.fillRect(sx, sy, sw, i % 3 === 0 ? 2.5 : 1.5);
        }

        ctx.restore();

        // Razor-crisp top & bottom electric white border lines on the band
        ctx.fillStyle = isN ? 'rgba(186, 230, 253, 0.85)' : 'rgba(254, 205, 211, 0.85)';
        ctx.fillRect(0, bandY, w, 1.5);
        ctx.fillRect(0, bandY + bandH - 1.5, w, 1.5);
      }

      // Impact white flash when crest slams in (~0.32s) & right before entering battle (~1.85s)
      if (el > 0.26 && el < 0.48) {
        const fa = Math.max(0, 1 - (el - 0.26) / 0.22);
        ctx.fillStyle = `rgba(255, 255, 255, ${(fa * 0.52).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }
      if (el > 1.72) {
        const fa = Math.min(1, (el - 1.72) / 0.26);
        ctx.fillStyle = `rgba(255, 255, 255, ${(fa * 0.92).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [isN]);

  return (
    <div className="bw-shell overflow-hidden rounded-2xl p-2">
      <div className="relative h-[250px] w-full overflow-hidden rounded-xl border-2 border-black bg-black select-none sm:h-[275px]">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Left: Official 128×64 DS VS Mugshot pinned cleanly inside the electric ribbon! */}
        <div className="bw-mug-enter pointer-events-none absolute left-[4%] top-1/2 z-10 h-[42%] -translate-y-1/2 sm:left-[6%]">
          <img
            src={isN ? '/icons/unova-vs-n.png' : '/icons/unova-vs-ghetsis.png'}
            alt={isN ? 'N' : 'Ghetis'}
            draggable={false}
            className="pk-pixel h-full w-auto object-contain drop-shadow-[0_0_10px_rgba(255,255,255,0.4)]"
          />
        </div>

        {/* Crisp white DS Pixel Name directly below the mugshot on the pitch-black bottom void (exact match!) */}
        <div className="bw-mug-enter pointer-events-none absolute left-[12%] top-[76%] z-10 font-mono text-lg font-black tracking-[0.22em] text-white sm:left-[14%] sm:text-xl">
          {isN ? 'N' : 'GHETIS'}
        </div>

        {/* Right: Giant Official Team Plasma Shield Crest (authentic White/Black + Sky-Cobalt Blue P/Z on BOTH N & Ghetsis!) */}
        <div className="bw-crest-slam pointer-events-none absolute right-[6%] top-1/2 z-20 -translate-y-1/2 sm:right-[10%]">
          <img
            src="/icons/unova-plasma-crest.png"
            alt="Team Plasma"
            draggable={false}
            className="pk-pixel h-[168px] w-[168px] object-contain drop-shadow-[0_0_18px_rgba(56,189,248,0.85)] sm:h-[192px] sm:w-[192px]"
          />
        </div>

        {/* Subtle OST tag at top-right */}
        <span className="pointer-events-none absolute right-2.5 top-2 z-20 font-mono text-[9.5px] font-black tracking-widest text-slate-400">
          {isN ? '♪ FINAL BATTLE! N' : '♪ BATTLE! GHETSIS (B2W2)'}
        </span>
      </div>
    </div>
  );
}

/**
 * 60fps Animated DNA Splicers Kyurem Fusion Cutscene between King N & Ghetsis!
 */
function BwKyuremFusionScene({
  isWhiteKyurem,
  fr,
  onLaunch,
}: {
  isWhiteKyurem: boolean;
  fr: boolean;
  onLaunch: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(performance.now());
  const [fused, setFused] = useState(false);

  useEffect(() => {
    startRef.current = performance.now();
    setFused(false);
    playG5BattleSfx('awaken');
    const t = window.setTimeout(() => {
      setFused(true);
      playPokemonCry({ dex: 646, english: 'Kyurem' });
      feedback('milestone');
    }, 1550);
    return () => window.clearTimeout(t);
  }, [isWhiteKyurem]);

  useEffect(() => {
    let raf = 0;
    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(render);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 380;
      const h = canvas.clientHeight || 220;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const el = (now - startRef.current) * 0.001;
      const t = now * 0.001;
      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#07020c');
      bg.addColorStop(0.5, isWhiteKyurem ? '#260b16' : '#08182e');
      bg.addColorStop(1, '#04060e');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.45;
      const accentA = isWhiteKyurem ? '#fb923c' : '#38bdf8';
      const accentB = '#67e8f9';

      // Spiraling DNA Splicers Double-Helix Energy Streams converging into Kyurem!
      for (let strand = 0; strand < 2; strand++) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const u = i / 48;
          const x = u * w;
          const spread = (1 - Math.abs(u - 0.5) * 1.45) * 44;
          const y = cy + Math.sin(u * Math.PI * 5 - t * 7 + strand * Math.PI) * spread;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = strand === 0 ? accentA : accentB;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // Expanding Cryo-Plasma Shockwave Rings
      for (let r = 0; r < 3; r++) {
        const rp = (t * 0.9 + r * 0.33) % 1;
        ctx.strokeStyle = r % 2 === 0 ? `rgba(103, 232, 249, ${((1 - rp) * 0.7).toFixed(2)})` : `rgba(244, 63, 94, ${((1 - rp) * 0.6).toFixed(2)})`;
        ctx.lineWidth = 2.4 * (1 - rp * 0.5);
        ctx.beginPath();
        ctx.arc(cx, cy, 18 + rp * 155, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Blinding Fusion Flash right at 1.55s!
      if (el > 1.38 && el < 2.05) {
        const peak = el < 1.56 ? (el - 1.38) / 0.18 : Math.max(0, 1 - (el - 1.56) / 0.49);
        ctx.fillStyle = `rgba(224, 248, 255, ${(peak * 0.92).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [isWhiteKyurem]);

  const fusedSlug = isWhiteKyurem ? 'kyurem-white' : 'kyurem-black';

  return (
    <div className="space-y-3">
      <div className="bw-shell overflow-hidden rounded-2xl p-2">
        <div className="relative overflow-hidden rounded-xl border-2 border-rose-500/80 bg-[#05030a] text-white">
          <canvas ref={canvasRef} className="block h-[225px] w-full sm:h-[245px]" />

          {/* Foreground Ghetsis + DNA Splicers -> Fused Kyurem */}
          <div className="pointer-events-none absolute inset-x-0 top-2 bottom-14 flex items-center justify-around px-3">
            <img
              src={GHETSIS_B2W2_SPRITE}
              alt="Ghetis"
              onError={(e) => {
                if (e.currentTarget.src !== GHETSIS_B2W2_FALLBACK) {
                  e.currentTarget.src = GHETSIS_B2W2_FALLBACK;
                }
              }}
              className="pk-pixel h-28 w-28 object-contain drop-shadow-[0_0_16px_rgba(244,63,94,0.8)]"
            />
            <div className="flex flex-col items-center gap-1">
              <img
                src={UNOVA_ITEM_SPRITE('dna-splicers')}
                alt="DNA Splicers"
                className="pk-pixel h-11 w-11 animate-spin drop-shadow-[0_0_14px_rgba(34,211,238,0.95)]"
                style={{ animationDuration: fused ? '5s' : '0.9s' }}
              />
              <span className="rounded bg-cyan-400 px-2 py-0.5 font-mono text-[9px] font-black text-slate-950 shadow">
                {fused ? (isWhiteKyurem ? 'KYUREM BLANC' : 'KYUREM NOIR') : 'POINTEAU ADN'}
              </span>
            </div>
            <img
              src={SHOWDOWN_ANI_FRONT(fused ? fusedSlug : 'kyurem')}
              alt="Kyurem"
              className={`pk-pixel object-contain transition-all duration-500 ${
                fused
                  ? 'h-32 w-32 scale-110 drop-shadow-[0_0_26px_rgba(34,211,238,0.95)]'
                  : 'h-24 w-24 opacity-85 brightness-125'
              }`}
            />
          </div>

          <div className="bw-dialog absolute inset-x-0 bottom-0 z-10 px-3 py-2 font-mono text-xs text-slate-100">
            <span className="mr-1.5 rounded bg-rose-600 px-1.5 py-0.5 text-[9.5px] font-black text-white">GHETIS</span>
            {fr
              ? '« Place au vrai Roi d’Unys ! Kyurem, ABSORBE le Dragon ! » (N soigne ton équipe ♥)'
              : '“Behold the true ruler of Unova! Kyurem, ABSORB the Dragon!” (N heals your squad ♥)'}
          </div>
        </div>
      </div>

      <Button tone="primary" className="w-full min-h-10 font-extrabold" onClick={onLaunch}>
        ⚡{' '}
        {isWhiteKyurem
          ? fr ? 'Combattre Kyurem Blanc !' : 'Battle White Kyurem!'
          : fr ? 'Combattre Kyurem Noir !' : 'Battle Black Kyurem!'}
      </Button>
    </div>
  );
}

/**
 * 60fps Type-Specific Battle Attack VFX Canvas overlay!
 * Renders flames, lightning bolts, ice crystal bursts, dragon shockwaves, dark eclipse orbs, or slash impacts!
 */
function BwBattleVfxCanvas({
  activeEv,
}: {
  activeEv: (G5BattleEvent & { seq: number; phase: 'lunge' | 'impact' }) | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!activeEv || activeEv.phase !== 'impact') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || 380;
    const h = canvas.clientHeight || 220;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const targetIsEnemy = activeEv.kind === 'attack' ? activeEv.actor === 'player' : activeEv.actor === 'enemy';
    const tx = targetIsEnemy ? w * 0.74 : w * 0.25;
    const ty = targetIsEnemy ? h * 0.34 : h * 0.68;
    const col = activeEv.moveType ? G5_TYPE_COLORS[activeEv.moveType] : '#22d3ee';
    const moveType = activeEv.moveType ?? 'normal';
    const isHeal = activeEv.kind === 'heal' || activeEv.kind === 'item';
    const isBig = Boolean(activeEv.crit || (activeEv.eff ?? 1) >= 2);

    const start = performance.now();
    const dur = 480;
    let raf = 0;

    const particles = Array.from({ length: isBig ? 28 : 18 }, (_, i) => {
      const ang = (Math.PI * 2 * i) / (isBig ? 28 : 18) + (i % 3) * 0.14;
      const spd = 48 + (i % 5) * 26;
      return { ang, spd, sz: 2.5 + (i % 4) * 1.4 };
    });

    const draw = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const fade = 1 - p;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      if (isHeal) {
        // Rising emerald sparkles
        for (let i = 0; i < 14; i++) {
          const px = tx + Math.sin(i * 1.7 + p * 6) * 34;
          const py = ty + 24 - p * 66 - (i % 4) * 10;
          ctx.fillStyle = i % 2 === 0 ? `rgba(134, 239, 172, ${fade.toFixed(2)})` : `rgba(255, 255, 255, ${fade.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px, py, 3.2 * fade + 1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Core radial impact flash
        const rad = (isBig ? 74 : 52) * (0.35 + p * 0.85);
        const g = ctx.createRadialGradient(tx, ty, 4, tx, ty, rad);
        g.addColorStop(0, `rgba(255,255,255,${(fade * 0.92).toFixed(2)})`);
        g.addColorStop(0.45, `${col}${Math.round(fade * 210).toString(16).padStart(2, '0')}`);
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(tx, ty, rad, 0, Math.PI * 2);
        ctx.fill();

        if (moveType === 'electric') {
          // High-voltage jagged lightning bolt striking down from sky!
          ctx.strokeStyle = `rgba(254, 240, 138, ${fade.toFixed(2)})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(tx - 16, 0);
          ctx.lineTo(tx + 12, ty * 0.35);
          ctx.lineTo(tx - 10, ty * 0.65);
          ctx.lineTo(tx + 6, ty);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${fade.toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        } else if (moveType === 'ice') {
          // Sharp rotating diamond ice shards!
          for (let i = 0; i < 8; i++) {
            const ang = (Math.PI * 2 * i) / 8 + p * 0.8;
            const d = 14 + p * 56;
            const sx = tx + Math.cos(ang) * d;
            const sy = ty + Math.sin(ang) * d;
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(ang);
            ctx.fillStyle = i % 2 === 0 ? `rgba(186, 230, 253, ${fade.toFixed(2)})` : `rgba(34, 211, 238, ${fade.toFixed(2)})`;
            ctx.beginPath();
            ctx.moveTo(10, 0);
            ctx.lineTo(0, 4);
            ctx.lineTo(-10, 0);
            ctx.lineTo(0, -4);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        } else if (moveType === 'fire' || moveType === 'dragon') {
          // Twin expanding plasma shockwave rings!
          for (let r = 0; r < 2; r++) {
            ctx.strokeStyle = r === 0 ? `rgba(255,255,255,${fade.toFixed(2)})` : col;
            ctx.globalAlpha = fade;
            ctx.lineWidth = 3.5 - r;
            ctx.beginPath();
            ctx.ellipse(tx, ty, 18 + p * (72 + r * 18), 10 + p * (36 + r * 10), -0.22, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        } else {
          // Dynamic anime cross-slashes!
          ctx.strokeStyle = `rgba(255,255,255,${fade.toFixed(2)})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(tx - 38 * p, ty - 28 * p);
          ctx.lineTo(tx + 38 * p, ty + 28 * p);
          ctx.moveTo(tx + 34 * p, ty - 26 * p);
          ctx.lineTo(tx - 34 * p, ty + 26 * p);
          ctx.stroke();
        }

        // Flying sparks / embers
        for (const pt of particles) {
          const px = tx + Math.cos(pt.ang) * pt.spd * p;
          const py = ty + Math.sin(pt.ang) * pt.spd * p;
          ctx.fillStyle = col;
          ctx.globalAlpha = fade;
          ctx.beginPath();
          ctx.arc(px, py, pt.sz * fade, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      ctx.restore();
      if (p < 1) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [activeEv]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      aria-hidden="true"
    />
  );
}

/** Exact Pokémon Black & White Party Ball Pips shown on the Giant Poké Ball bottom screen! */
function BwDeckBallPips({ alive, total = 6, align = 'left' }: { alive: readonly boolean[]; total?: number; align?: 'left' | 'right' }) {
  const slots = Array.from({ length: total }, (_, i) => {
    const idx = align === 'right' ? i - (total - alive.length) : i;
    if (idx < 0 || idx >= alive.length) return 'empty';
    return alive[idx] ? 'alive' : 'ko';
  });
  return (
    <div className="flex items-center justify-center gap-2" aria-hidden="true">
      {slots.map((st, i) =>
        st === 'alive' ? (
          <span
            key={i}
            className="relative inline-block h-3.5 w-3.5 overflow-hidden rounded-full border-[1.5px] border-slate-950 bg-white shadow-sm"
          >
            <span className="absolute inset-x-0 top-0 h-[48%] bg-[#e11d48]" />
            <span className="absolute inset-x-0 top-[46%] h-[1.5px] bg-slate-950" />
            <span className="absolute left-1/2 top-1/2 h-[4px] w-[4px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-950 bg-white" />
          </span>
        ) : (
          <span
            key={i}
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              st === 'ko' ? 'bg-slate-600/80 ring-1 ring-slate-900' : 'bg-black/25'
            }`}
          />
        ),
      )}
    </div>
  );
}

function BwArrowHpBar({ hp, maxHp, fr }: { hp: number; maxHp: number; fr: boolean }) {
  const pct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
  const fillColor = pct > 50 ? '#18d95c' : pct > 20 ? '#f8c628' : '#ef4444';
  const lowDanger = pct > 0 && pct <= 20;
  return (
    <div className="flex items-center gap-1">
      <span
        className="shrink-0 font-mono text-[9px] font-black leading-none tracking-tight text-[#16a34a]"
        style={{ textShadow: '0.5px 0.5px 0 #052e16' }}
      >
        {fr ? 'PV' : 'HP'}
      </span>
      <div className="bw-hp-track h-[7px] flex-1 overflow-hidden rounded-[1px]">
        <div
          className={`h-full transition-[width] duration-75 ${lowDanger ? 'animate-pulse' : ''}`}
          style={{ width: `${pct.toFixed(2)}%`, backgroundColor: fillColor }}
        />
      </div>
    </div>
  );
}

function G5CategoryBadge({ cat, fr }: { cat: 'phys' | 'spec' | 'status'; fr: boolean }) {
  if (cat === 'phys') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-orange-300/60 bg-[#b91c1c] px-1 py-[1px] text-[8px] font-black text-amber-200">
        <svg width="9" height="9" viewBox="0 0 16 16" aria-hidden="true">
          <polygon points="8,1 10,5.2 14.8,3.6 11.8,7.6 15,11 10.2,10.6 9,15 6.8,10.8 2,12 4.6,8 1.5,4.2 6.2,5.4" fill="#fde047" stroke="#ea580c" strokeWidth="1" />
        </svg>
        Phy
      </span>
    );
  }
  if (cat === 'spec') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded border border-sky-300/60 bg-[#312e81] px-1 py-[1px] text-[8px] font-black text-sky-200">
        <svg width="9" height="9" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <ellipse cx="8" cy="8" rx="6.5" ry="4.6" stroke="#93c5fd" strokeWidth="1.5" />
          <ellipse cx="8" cy="8" rx="3.4" ry="2.3" stroke="#e0f2fe" strokeWidth="1.3" />
          <circle cx="8" cy="8" r="1.1" fill="#fff" />
        </svg>
        {fr ? 'Spé' : 'Spc'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded border border-slate-300/50 bg-slate-600 px-1 py-[1px] text-[8px] font-black text-slate-100">
      Sta
    </span>
  );
}

function PokeballWatermark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className={`pointer-events-none select-none ${className}`} fill="none">
      <circle cx="60" cy="60" r="52" stroke="currentColor" strokeWidth="7" />
      <line x1="8" y1="60" x2="43" y2="60" stroke="currentColor" strokeWidth="7" />
      <line x1="77" y1="60" x2="112" y2="60" stroke="currentColor" strokeWidth="7" />
      <circle cx="60" cy="60" r="17" stroke="currentColor" strokeWidth="7" />
      <circle cx="60" cy="60" r="7" fill="currentColor" />
    </svg>
  );
}

function formatEventLine(ev: G5BattleEvent, fr: boolean): string {
  if (ev.kind === 'switch') {
    return ev.actor === 'player'
      ? fr ? `Go ! ${ev.monFr} !` : `Go! ${ev.monEn}!`
      : fr ? `L’adversaire envoie ${ev.monFr} !` : `Opponent sends out ${ev.monEn}!`;
  }
  if (ev.kind === 'item') {
    return fr
      ? `${ev.moveFr} restaure ${ev.monFr} (+${ev.healed} PV) !`
      : `${ev.moveEn} restores ${ev.monEn} (+${ev.healed} HP)!`;
  }
  if (ev.kind === 'heal') {
    return fr
      ? `${ev.monFr} utilise ${ev.moveFr} (+${ev.healed} PV) !`
      : `${ev.monEn} used ${ev.moveEn} (+${ev.healed} HP)!`;
  }
  if (ev.kind === 'faint') {
    return fr ? `${ev.monFr} est K.O. !` : `${ev.monEn} fainted!`;
  }
  const effTag =
    ev.eff === 0
      ? fr ? ' Ça n’a aucun effet !' : ' It had no effect!'
      : (ev.eff ?? 1) > 1
        ? fr ? ' C’est super efficace !' : ' It’s super effective!'
        : (ev.eff ?? 1) < 1
          ? fr ? ' Ce n’est pas très efficace…' : ' It’s not very effective…'
          : '';
  const critTag = ev.crit ? (fr ? ' Coup critique !' : ' Critical hit!') : '';
  return fr
    ? `${ev.monFr} lance ${ev.moveFr} !${critTag}${effTag}`
    : `${ev.monEn} used ${ev.moveEn}!${critTag}${effTag}`;
}

export function UnovaRotationBattleSheet({ open, mode, onClose }: Props) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const toast = useToast();
  const quest = useUnovaQuest();
  const path = quest.path ?? 'truth';
  const liveClock = useLiveClock();

  const [stage, setStage] = useState<Stage>('intro');
  const [starter, setStarter] = useState<UnovaStarterChoice>('samurott');
  const [leadIdx, setLeadIdx] = useState(0);
  const [fleeCount, setFleeCount] = useState(0);
  const [muted, setMuted] = useState(false);
  const [fastSpeed, setFastSpeed] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [touchView, setTouchView] = useState<TouchView>('menu');

  const [battle, setBattle] = useState<UnovaBattleState>(() => createUnovaBattle(path, 'samurott', 0));
  const [dispPlayerIdx, setDispPlayerIdx] = useState(0);
  const [dispEnemyIdx, setDispEnemyIdx] = useState(0);
  const [dispPlayerHp, setDispPlayerHp] = useState<number[]>([]);
  const [dispEnemyHp, setDispEnemyHp] = useState<number[]>([]);
  const [log, setLog] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [activeEv, setActiveEv] = useState<(G5BattleEvent & { seq: number; phase: 'lunge' | 'impact' }) | null>(null);
  const [sendoutSide, setSendoutSide] = useState<'player' | 'enemy' | 'both' | null>(null);
  const timersRef = useRef<number[]>([]);
  const seqRef = useRef(0);
  const stopMusicRef = useRef<(() => void) | null>(null);

  const previewRoster = useMemo(() => buildUnovaPlayerSquad(path, starter), [path, starter]);
  const nPreview = useMemo(() => buildNSquad(path), [path]);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  const syncDisplay = (b: UnovaBattleState) => {
    setDispPlayerIdx(b.playerIdx);
    setDispEnemyIdx(b.enemyIdx);
    setDispPlayerHp(b.player.map((m) => m.hp));
    setDispEnemyHp(b.enemy.map((m) => m.hp));
  };

  useEffect(() => {
    if (!open) {
      clearTimers();
      return;
    }
    clearTimers();
    const fresh = createUnovaBattle(path, starter, leadIdx);
    setStage('intro');
    setFleeCount(0);
    setMuted(false);
    setShowLog(false);
    setTouchView('menu');
    setBattle(fresh);
    syncDisplay(fresh);
    setHistory([]);
    setBusy(false);
    setActiveEv(null);
    setSendoutSide(null);
  }, [open, path]);

  // Stable music state machine — NEVER restarts on switches or turns!
  const desiredTrack: 'none' | 'league-besieged' | 'final-battle-n' | 'battle-kyurem-fusion' | 'battle-ghetsis-bw2' = !open || muted
    ? 'none'
    : stage === 'intro'
      ? 'league-besieged'
      : stage === 'vs_n' || (stage === 'battle' && battle.phase === 'n')
        ? 'final-battle-n'
        : stage === 'ghetsis_fusion' || (stage === 'battle' && battle.phase === 'kyurem')
          ? 'battle-kyurem-fusion'
          : 'battle-ghetsis-bw2';

  useEffect(() => {
    if (desiredTrack === 'none') {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
      return;
    }
    stopMusicRef.current = playUnovaTrack(desiredTrack, { keepIfSame: true });
  }, [desiredTrack]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    };
  }, []);

  const toggleMuted = () => {
    const next = !muted;
    setMuted(next);
    if (next) {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    } else {
      const tr =
        stage === 'intro'
          ? 'league-besieged'
          : stage === 'vs_n' || (stage === 'battle' && battle.phase === 'n')
            ? 'final-battle-n'
            : stage === 'ghetsis_fusion' || (stage === 'battle' && battle.phase === 'kyurem')
              ? 'battle-kyurem-fusion'
              : 'battle-ghetsis-bw2';
      stopMusicRef.current = playUnovaTrack(tr, { keepIfSame: true, force: true });
    }
  };

  const launchBattleVsN = () => {
    clearTimers();
    const fresh = createUnovaBattle(path, starter, leadIdx);
    setBattle(fresh);
    syncDisplay(fresh);
    setTouchView('menu');
    setHistory([]);
    setStage('vs_n');
    if (!muted) stopMusicRef.current = playUnovaTrack('final-battle-n', { keepIfSame: true });
    playG5BattleSfx('awaken');
    feedback('milestone');

    const t = window.setTimeout(() => {
      setStage('battle');
      setSendoutSide('both');
      const p0 = fresh.player[fresh.playerIdx]!;
      const e0 = fresh.enemy[fresh.enemyIdx]!;
      playPokemonCry({ dex: e0.dex, english: e0.en });
      setLog(
        fr
          ? `Le Roi N envoie ${e0.fr} ! Que doit faire ${p0.fr} ?`
          : `King N sends out ${e0.en}! What will ${p0.en} do?`,
      );
      const t2 = window.setTimeout(() => setSendoutSide(null), 480);
      timersRef.current.push(t2);
    }, 1980);
    timersRef.current.push(t);
  };

  const launchKyuremBoss = () => {
    clearTimers();
    const next = startKyuremPhase(battle);
    setBattle(next);
    syncDisplay(next);
    setTouchView('menu');
    setStage('battle');
    setSendoutSide('both');
    if (!muted) stopMusicRef.current = playUnovaTrack('battle-kyurem-fusion', { keepIfSame: true });
    const p0 = next.player[0]!;
    const e0 = next.enemy[0]!;
    playPokemonCry({ dex: e0.dex, english: 'Kyurem' });
    setLog(
      fr
        ? `${e0.fr} (N.${e0.level}) surgit de la fusion ! Que doit faire ${p0.fr} ?`
        : `${e0.en} (Lv.${e0.level}) emerges from the fusion! What will ${p0.en} do?`,
    );
    const t2 = window.setTimeout(() => setSendoutSide(null), 480);
    timersRef.current.push(t2);
  };

  const launchGhetsisVs = (baseState: UnovaBattleState = battle) => {
    clearTimers();
    const next = startGhetsisPhase(baseState);
    setBattle(next);
    syncDisplay(next);
    setTouchView('menu');
    setStage('vs_ghetsis');
    if (!muted) stopMusicRef.current = playUnovaTrack('battle-ghetsis-bw2', { keepIfSame: true });
    playG5BattleSfx('awaken');
    feedback('milestone');

    const t = window.setTimeout(() => {
      setStage('battle');
      setSendoutSide('both');
      const p0 = next.player[0]!;
      const e0 = next.enemy[0]!;
      playPokemonCry({ dex: e0.dex, english: e0.en });
      setLog(
        fr
          ? `Ghetis envoie ${e0.fr} ! Que doit faire ${p0.fr} ?`
          : `Ghetsis sends out ${e0.en}! What will ${p0.en} do?`,
      );
      const t2 = window.setTimeout(() => setSendoutSide(null), 480);
      timersRef.current.push(t2);
    }, 1980);
    timersRef.current.push(t);
  };

  const dispatchAction = (action: G5PlayerAction) => {
    if (busy || battle.status !== 'ongoing') return;
    const outcome = executeUnovaTurn(battle, action);
    if (outcome.events.length === 0) return;

    setBusy(true);
    setTouchView('menu');
    clearTimers();

    const stepMs = fastSpeed ? 440 : 760;
    const lungeMs = fastSpeed ? 140 : 240;
    let offset = 0;

    outcome.events.forEach((ev) => {
      const seq = ++seqRef.current;
      const line = formatEventLine(ev, fr);

      if (ev.kind === 'attack') {
        const tA = window.setTimeout(() => {
          setLog(line);
          setHistory((h) => [...h.slice(-18), line]);
          setActiveEv({ ...ev, seq, phase: 'lunge' });
        }, offset);
        timersRef.current.push(tA);

        const tB = window.setTimeout(() => {
          setDispPlayerIdx(ev.snapPlayerIdx);
          setDispEnemyIdx(ev.snapEnemyIdx);
          setDispPlayerHp(ev.snapPlayerHp);
          setDispEnemyHp(ev.snapEnemyHp);
          setActiveEv({ ...ev, seq, phase: 'impact' });
          if (ev.crit) playG5BattleSfx('crit');
          else if ((ev.eff ?? 1) > 1) playG5BattleSfx('super');
          else if ((ev.eff ?? 1) < 1) playG5BattleSfx('resist');
          else playG5BattleSfx('hit');
          feedback('tick');
        }, offset + lungeMs);
        timersRef.current.push(tB);
        offset += stepMs + lungeMs;
      } else {
        const t = window.setTimeout(() => {
          setDispPlayerIdx(ev.snapPlayerIdx);
          setDispEnemyIdx(ev.snapEnemyIdx);
          setDispPlayerHp(ev.snapPlayerHp);
          setDispEnemyHp(ev.snapEnemyHp);
          setLog(line);
          setHistory((h) => [...h.slice(-18), line]);
          setActiveEv({ ...ev, seq, phase: 'impact' });

          if (ev.kind === 'heal' || ev.kind === 'item') {
            playG5BattleSfx('heal');
          } else if (ev.kind === 'switch') {
            playG5BattleSfx('rotate');
            setSendoutSide(ev.actor);
            playPokemonCry({ dex: ev.monDex, english: ev.monEn });
            const c = window.setTimeout(() => setSendoutSide(null), 400);
            timersRef.current.push(c);
          } else if (ev.kind === 'faint') {
            playG5BattleSfx('faint');
          }
        }, offset);
        timersRef.current.push(t);
        offset += Math.round(stepMs * 0.82);
      }
    });

    const endTid = window.setTimeout(() => {
      setBattle(outcome.state);
      syncDisplay(outcome.state);
      setActiveEv(null);
      setBusy(false);

      if (outcome.state.needsSwitch) {
        setTouchView('party');
        setLog(fr ? 'Quel Pokémon veux-tu envoyer ?' : 'Which Pokémon will you send out?');
      } else if (outcome.state.status === 'n_defeated') {
        feedback('milestone');
        setStage('ghetsis_fusion');
      } else if (outcome.state.status === 'kyurem_defeated') {
        feedback('milestone');
        setLog(
          fr
            ? 'Kyurem est libéré ! N soigne ton équipe ♥ — Ghetis entre dans une colère noire !'
            : 'Kyurem breaks free! N heals your team ♥ — Ghetsis snaps in fury!',
        );
        const tG = window.setTimeout(() => launchGhetsisVs(outcome.state), 1150);
        timersRef.current.push(tG);
      } else if (outcome.state.status === 'victory') {
        feedback('success');
        playUnovaChime('tao');
        if (mode === 'quest') completeUnovaBattle();
        toast(
          fr
            ? '🏆 Ghetis vaincu ! Rejoins N sur la brèche pour l’Épilogue !'
            : '🏆 Ghetsis defeated! Meet N on the breach for the Epilogue!',
          { duration: 4800 },
        );
      } else if (outcome.state.status === 'ongoing') {
        const curP = outcome.state.player[outcome.state.playerIdx]!;
        setLog(fr ? `Que doit faire ${curP.fr} ?` : `What will ${curP.en} do?`);
      }
    }, offset + 120);
    timersRef.current.push(endTid);
  };

  const pActive = battle.player[dispPlayerIdx] ?? battle.player[0]!;
  const eActive = battle.enemy[dispEnemyIdx] ?? battle.enemy[0]!;
  const pTargetHp = dispPlayerHp[dispPlayerIdx] ?? pActive.hp;
  const eTargetHp = dispEnemyHp[dispEnemyIdx] ?? eActive.hp;

  const shownPlayerHp = useGen5FastHp(pTargetHp, pActive.maxHp, `${battle.phase}-p-${pActive.id}`);
  const shownEnemyHp = useGen5FastHp(eTargetHp, eActive.maxHp, `${battle.phase}-e-${eActive.id}`);
  const pHpInt = Math.max(0, Math.round(shownPlayerHp));
  const eHpInt = Math.max(0, Math.round(shownEnemyHp));

  const enemyLunging = activeEv?.kind === 'attack' && activeEv.actor === 'enemy' && activeEv.phase === 'lunge';
  const playerLunging = activeEv?.kind === 'attack' && activeEv.actor === 'player' && activeEv.phase === 'lunge';
  const enemyHit = activeEv?.kind === 'attack' && activeEv.actor === 'player' && activeEv.phase === 'impact';
  const playerHit = activeEv?.kind === 'attack' && activeEv.actor === 'enemy' && activeEv.phase === 'impact';
  const bigHitShake =
    (enemyHit || playerHit) && Boolean(activeEv?.crit || (activeEv?.eff ?? 1) >= 2);

  const isKyuremBoss = battle.phase === 'kyurem';
  const isGhetsis = battle.phase === 'ghetsis';
  const enemyAliveArr = battle.enemy.map((m, i) => (dispEnemyHp[i] ?? m.hp) > 0);
  const playerAliveArr = battle.player.map((m, i) => (dispPlayerHp[i] ?? m.hp) > 0);

  return (
    <Sheet
      open={open}
      onClose={() => {
        clearTimers();
        stopMusicRef.current?.();
        stopMusicRef.current = null;
        onClose();
      }}
      title={
        stage === 'intro'
          ? fr ? 'Palais de N — Salle du Trône' : "N's Castle — Throne Room"
          : stage === 'ghetsis_fusion' || (stage === 'battle' && isKyuremBoss)
            ? path === 'ideal'
              ? fr ? 'Kyurem Blanc · Pointeau ADN (Noir 2 & Blanc 2)' : 'White Kyurem · DNA Splicers (Black 2 & White 2)'
              : fr ? 'Kyurem Noir · Pointeau ADN (Noir 2 & Blanc 2)' : 'Black Kyurem · DNA Splicers (Black 2 & White 2)'
            : isGhetsis || stage === 'vs_ghetsis'
              ? fr ? 'Ghetis · Néo-Team Plasma (Noir 2 & Blanc 2)' : 'Ghetsis · Neo-Team Plasma (Black 2 & White 2)'
              : fr ? 'Roi N · Palais de N (Noir & Blanc)' : "King N · N's Castle (Black & White)"
      }
    >
      {/* ═════════════════════════════════════════════════════════════════════════
          STAGE 1: N'S THRONE ROOM ENTRANCE + GEN 5 STARTER & LEAD PICKER
         ═════════════════════════════════════════════════════════════════════════ */}
      {stage === 'intro' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/35 bg-slate-950 px-2.5 py-1.5 text-[11px] text-emerald-200">
            <div className="flex min-w-0 items-center gap-1.5 font-mono">
              <span className="truncate font-bold">
                {muted ? (fr ? '🔇 Musique coupée' : '🔇 Muted') : '♪ The Pokémon League Besieged!'}
              </span>
              {!muted && (
                <span className="shrink-0 rounded bg-emerald-400/20 px-1.5 py-[1px] text-[9px] font-black uppercase text-emerald-300">
                  OST 5G
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={toggleMuted}
              className="shrink-0 cursor-pointer rounded border border-emerald-300/40 bg-emerald-400/15 px-2 py-0.5 text-[10px] font-black text-emerald-100 hover:bg-emerald-400/25"
            >
              {muted ? (fr ? '🔊 Son' : '🔊 Sound') : fr ? '🔇 Couper' : '🔇 Mute'}
            </button>
          </div>

          <div className="relative overflow-hidden rounded-xl border-2 border-emerald-400/70 bg-[#050a0e] p-3 text-slate-100 shadow-xl">
            <img
              src="/icons/unova-throne.png"
              alt=""
              className="pk-pixel pointer-events-none absolute inset-0 h-full w-full object-cover object-top opacity-40"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#04120e]/65 via-transparent to-[#050a0e]/95" />

            <div className="relative z-10 flex items-end justify-center gap-2 py-1">
              <Gen5MonSprite mon={nPreview[4]!} className="h-20 w-20 drop-shadow-[0_0_12px_rgba(244,63,94,0.55)]" />
              <img
                src={N_G5_SPRITE}
                alt="N"
                onError={(e) => {
                  if (e.currentTarget.src !== N_G5_SPRITE_FALLBACK) {
                    e.currentTarget.src = N_G5_SPRITE_FALLBACK;
                  }
                }}
                className="pk-pixel h-28 w-28 object-contain drop-shadow-[0_6px_18px_rgba(16,185,129,0.65)]"
                draggable={false}
              />
              <Gen5MonSprite mon={nPreview[0]!} className="h-24 w-24 drop-shadow-[0_0_16px_rgba(56,189,248,0.65)]" />
            </div>

            <div className="relative z-10 mt-1.5 flex flex-wrap items-center justify-center gap-1.5 rounded-lg border border-emerald-400/30 bg-black/60 px-2 py-1">
              <span className="font-mono text-[9px] font-black uppercase tracking-wider text-emerald-300">
                {fr ? 'Équipe du Roi N (6)' : 'King N’s Squad (6)'}
              </span>
              {nPreview.map((m) => (
                <img
                  key={m.id}
                  src={BW_SPRITE(m.dex)}
                  alt={fr ? m.fr : m.en}
                  title={`${fr ? m.fr : m.en} N.${m.level}`}
                  className="pk-pixel h-7 w-7 object-contain"
                  draggable={false}
                />
              ))}
            </div>

            <div className="bw-dialog relative z-10 mt-2 rounded-lg px-3 py-2 font-mono text-xs text-slate-100">
              <span className="mr-1.5 rounded bg-emerald-500 px-1.5 py-0.5 text-[9.5px] font-black text-slate-950">N</span>
              {fleeCount > 0
                ? (fr ? FLEE_LINES_FR : FLEE_LINES_EN)[(fleeCount - 1) % 3]
                : fr
                  ? '« Le Palais a encerclé la Ligue ! Prépare ton équipe 5G et affrontons nos Dragons ! »'
                  : '“My Castle has risen around the League! Pick your Gen 5 squad and let our Dragons clash!”'}
            </div>
          </div>

          {/* Starter 5G + Lead Selector */}
          <div className="space-y-2 rounded-xl border border-line bg-paper-2/70 p-2.5">
            <div>
              <p className="text-[11px] font-extrabold text-ink">
                {fr ? '1. Choisis ton Starter 5G :' : '1. Choose your Gen 5 Starter:'}
              </p>
              <div className="mt-1 grid grid-cols-3 gap-1.5">
                {(['serperior', 'emboar', 'samurott'] as const).map((id) => {
                  const sp = UNOVA_STARTERS[id];
                  const active = starter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setStarter(id);
                        playCgearBeep('next');
                      }}
                      className={`flex cursor-pointer flex-col items-center rounded-xl border-2 p-1.5 text-center transition active:scale-95 ${
                        active ? 'border-emerald-500 bg-emerald-500/15 shadow-sm' : 'border-line bg-card hover:bg-paper-2'
                      }`}
                    >
                      <Gen5MonSprite mon={sp} className="h-12 w-12" />
                      <span className="text-[11px] font-black">{fr ? sp.fr : sp.en}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-extrabold text-ink">
                {fr ? '2. Choisis ton Lead :' : '2. Pick your Lead Pokémon:'}
              </p>
              <div className="mt-1 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {previewRoster.map((mon, idx) => {
                  const isLead = leadIdx === idx;
                  return (
                    <button
                      key={mon.id}
                      type="button"
                      onClick={() => {
                        setLeadIdx(idx);
                        playCgearBeep('next');
                      }}
                      className={`relative flex cursor-pointer flex-col items-center rounded-lg border p-1 text-center transition active:scale-95 ${
                        isLead ? 'border-cyan-400 bg-cyan-400/15 ring-1 ring-cyan-400' : 'border-line bg-card hover:border-go/60'
                      }`}
                    >
                      {isLead && (
                        <span className="absolute -top-1.5 rounded bg-cyan-400 px-1 text-[7.5px] font-black text-slate-950">
                          LEAD
                        </span>
                      )}
                      <img src={BW_SPRITE(mon.dex)} alt="" className="pk-pixel h-9 w-9 object-contain" draggable={false} />
                      <span className="w-full truncate text-[9px] font-bold">{fr ? mon.fr : mon.en}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Button
              tone="quiet"
              className={`min-h-10 px-4 text-xs transition-transform ${fleeCount % 2 === 1 ? 'translate-x-2' : ''}`}
              onClick={() => {
                playG5BattleSfx('cipher_err');
                setFleeCount((c) => c + 1);
              }}
            >
              🏃 {fr ? 'Fuir' : 'Run'}
            </Button>
            <Button tone="primary" className="min-h-10 flex-1 text-sm font-extrabold" onClick={launchBattleVsN}>
              ⚔️ {fr ? 'Affronter le Roi N' : 'Battle King N'}
            </Button>
          </div>
        </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          STAGE 2: EXACT POKÉMON BLACK & WHITE ANIMATED `VS` MUGSHOT + PLASMA CREST!
         ═════════════════════════════════════════════════════════════════════════ */}
      {stage === 'vs_n' && <BwVsCutIn boss="n" />}
      {stage === 'vs_ghetsis' && <BwVsCutIn boss="ghetsis" />}

      {/* ═════════════════════════════════════════════════════════════════════════
          STAGE 3: 60FPS ANIMATED KYUREM DNA SPLICERS FUSION CUTSCENE!
         ═════════════════════════════════════════════════════════════════════════ */}
      {stage === 'ghetsis_fusion' && (
        <BwKyuremFusionScene
          isWhiteKyurem={path === 'ideal'}
          fr={fr}
          onLaunch={launchKyuremBoss}
        />
      )}

      {/* ═════════════════════════════════════════════════════════════════════════
          STAGE 4: PIXEL-ACCURATE NINTENDO DS POKÉMON BLACK & WHITE BATTLE CONSOLE!
         ═════════════════════════════════════════════════════════════════════════ */}
      {stage === 'battle' && (
        <div className="space-y-2">
          <div className="bw-shell overflow-hidden rounded-2xl p-1.5 sm:p-2">
            {/* ── TOP DS SCREEN (256×192 proportion · Real N's Castle Arena · Razor-Sharp Arrow HUDs) ── */}
            <div
              className={`bw-top-screen relative rounded-xl text-white transition-transform duration-200 ${
                isGhetsis || isKyuremBoss ? 'bw-top-screen--ghetsis' : ''
              } ${bigHitShake ? 'bw-shake' : ''} ${
                playerLunging ? 'scale-[1.03]' : enemyLunging ? 'scale-[1.025]' : ''
              }`}
            >
              {/* Official Pokémon Black & White N's Castle Battle Terrain! */}
              <img
                src="/icons/unova-battle-bg.png"
                alt=""
                draggable={false}
                className="pk-pixel pointer-events-none absolute inset-0 h-full w-full object-cover"
              />

              {/* 60fps Type-Specific Battle Attack VFX Canvas */}
              <BwBattleVfxCanvas activeEv={activeEv} />

              <div className="relative z-10 flex min-h-[218px] flex-col justify-between pt-2.5 sm:min-h-[246px]">
                {/* TOP ROW: Floating Sharp Silver-White Enemy Arrow HUD (Left) + Enemy Sprite on Blue/Gold Pedestal (Right) */}
                <div className="relative flex items-start justify-between">
                  {/* EXACT Pokémon B&W Floating Enemy HUD (No bulky rounded box!) */}
                  <div className="z-10 w-[56%] max-w-[235px]">
                    <div className="bw-hud-name flex items-baseline justify-between px-2 pb-[2px] font-mono">
                      <span className="truncate text-[13px] font-black tracking-tight text-white">
                        {fr ? eActive.fr : eActive.en}
                      </span>
                      <span className="tnum shrink-0 text-[11px] font-black text-amber-200">
                        {fr ? 'N.' : 'Lv.'}
                        {eActive.level}
                      </span>
                    </div>
                    <div className="bw-bar-foe py-[3px] pl-2 pr-4">
                      <BwArrowHpBar hp={shownEnemyHp} maxHp={eActive.maxHp} fr={fr} />
                    </div>
                    {/* Compact dark bevel sub-tag showing exact integer HP */}
                    <div className="bw-hp-num-plate inline-flex items-center gap-1.5 rounded-br px-2 py-[1px] font-mono text-[9.5px] font-black text-slate-200">
                      <span className="tnum">{eHpInt}/{eActive.maxHp}</span>
                    </div>
                  </div>

                  {/* Enemy Animated 5G Front Sprite standing right on the Castle blue/gold pedestal! */}
                  <div className="relative mr-3 mt-1 flex h-[104px] w-[130px] shrink-0 items-end justify-center sm:mr-6 sm:h-[118px] sm:w-[150px]">
                    {enemyHit && activeEv?.damage !== undefined && (
                      <span
                        key={`dmg-e-${activeEv.seq}`}
                        className="pop pointer-events-none absolute -top-2 right-0 z-30 rounded border border-white/80 bg-black/90 px-1.5 py-0.5 font-mono text-[10px] font-black text-white shadow-lg"
                      >
                        -{activeEv.damage} {fr ? 'PV' : 'HP'}
                        {activeEv.crit ? ' CRIT!' : activeEv.eff && activeEv.eff >= 2 ? ` ×${activeEv.eff}` : ''}
                      </span>
                    )}
                    <div
                      className="pointer-events-none absolute bottom-1 h-3.5 w-20 rounded-[50%] bg-black/50 blur-[2px]"
                      aria-hidden="true"
                    />
                    <Gen5MonSprite
                      mon={eActive}
                      className={`relative h-[96px] w-[96px] transition-transform duration-200 sm:h-[112px] sm:w-[112px] ${
                        sendoutSide === 'enemy' || sendoutSide === 'both' ? 'bw-sendout' : ''
                      } ${enemyLunging ? '-translate-x-7 translate-y-2 scale-110' : ''} ${
                        enemyHit ? 'egg-shake brightness-150' : ''
                      } ${shownEnemyHp <= 0.5 ? 'translate-y-7 opacity-10 transition-all duration-300' : ''}`}
                    />
                  </div>
                </div>

                {/* BOTTOM ROW: Player Animated 5G Back Sprite (Left) + Floating Sharp Silver-White Player Arrow HUD (Right) */}
                <div className="relative -mt-4 flex items-end justify-between pb-0.5">
                  <div className="relative ml-2 flex h-[106px] w-[136px] shrink-0 items-end justify-center sm:ml-6 sm:h-[122px] sm:w-[158px]">
                    {playerHit && activeEv?.damage !== undefined && (
                      <span
                        key={`dmg-p-${activeEv.seq}`}
                        className="pop pointer-events-none absolute -top-2 left-0 z-30 rounded border border-white/80 bg-black/90 px-1.5 py-0.5 font-mono text-[10px] font-black text-rose-200 shadow-lg"
                      >
                        -{activeEv.damage} {fr ? 'PV' : 'HP'}
                        {activeEv.crit ? ' CRIT!' : activeEv.eff && activeEv.eff >= 2 ? ` ×${activeEv.eff}` : ''}
                      </span>
                    )}
                    <div
                      className="pointer-events-none absolute bottom-0.5 h-3.5 w-24 rounded-[50%] bg-black/45 blur-[2px]"
                      aria-hidden="true"
                    />
                    <Gen5MonSprite
                      mon={pActive}
                      back
                      className={`relative h-[102px] w-[102px] transition-transform duration-200 sm:h-[118px] sm:w-[118px] ${
                        sendoutSide === 'player' || sendoutSide === 'both' ? 'bw-sendout' : ''
                      } ${playerLunging ? 'translate-x-7 -translate-y-2 scale-110' : ''} ${
                        playerHit ? 'egg-shake brightness-150' : ''
                      } ${shownPlayerHp <= 0.5 ? 'translate-y-7 opacity-10 transition-all duration-300' : ''}`}
                    />
                  </div>

                  {/* EXACT Pokémon B&W Floating Player HUD (Razor-sharp white arrow pointing left + 131/170 + cyan EXP rail!) */}
                  <div className="z-10 mb-2 w-[57%] max-w-[240px]">
                    <div className="bw-hud-name flex items-baseline justify-between px-2.5 pb-[2px] font-mono">
                      <span className="truncate text-[13px] font-black tracking-tight text-white">
                        {fr ? pActive.fr : pActive.en}
                      </span>
                      <span className="tnum shrink-0 text-[11px] font-black text-amber-200">
                        {fr ? 'N.' : 'Lv.'}
                        {pActive.level}
                      </span>
                    </div>
                    <div className="bw-bar-player py-[3px] pl-4 pr-2">
                      <BwArrowHpBar hp={shownPlayerHp} maxHp={pActive.maxHp} fr={fr} />
                    </div>
                    <div className="bw-hp-num-plate ml-3 flex items-center justify-between px-2.5 py-[2px] font-mono text-[11px] font-black text-white">
                      <span className="text-[8.5px] font-bold uppercase text-slate-400">
                        {pActive.types.map((t) => (fr ? G5_TYPE_NAME[t].fr : G5_TYPE_NAME[t].en)).join('/')}
                      </span>
                      <span className="tnum tracking-wider">
                        {pHpInt}/{pActive.maxHp}
                      </span>
                    </div>
                    {/* Thin Pokémon B&W blue EXP bar */}
                    <div className="ml-3 h-[3px] overflow-hidden bg-slate-950">
                      <div className="h-full w-3/4 bg-gradient-to-r from-sky-400 to-cyan-300" />
                    </div>
                  </div>
                </div>

                {/* EXACT Pokémon B&W Full-Width Smoked-Glass Dialogue Strip with thin crimson top hairline! */}
                <div className="bw-dialog relative z-20 flex min-h-[44px] items-center justify-between gap-2 px-3 py-2 font-mono text-[12px] font-bold text-white">
                  <span>{log}</span>
                  {!busy && battle.status === 'ongoing' && <span className="bw-caret shrink-0 text-[10px]">▼</span>}
                </div>
              </div>
            </div>

            {/* Subtle DS Hinge separator */}
            <div className="my-1.5 h-[5px] rounded-full bg-gradient-to-r from-slate-900 via-slate-600 to-slate-900 opacity-80" />

            {/* ── BOTTOM DS TOUCH SCREEN (EXACT Pokémon Black & White Giant Poké Ball Command Screen!) ── */}
            <div className="bw-touch-screen rounded-xl text-white">
              {/* Authentic DS Black Top Telemetry Strip (`14:44 · ■ IR · ■ ONLINE · ■ WIRELESS · [bat]`) */}
              <div className="bw-ds-topbar flex items-center justify-between gap-2 px-2.5 py-1 font-mono text-[9.5px] font-bold">
                <span className="tnum text-white">{liveClock}</span>
                <div className="hidden items-center gap-2 text-[8.5px] tracking-wider text-slate-400 sm:flex">
                  <span>▪ IR</span>
                  <span>▪ ONLINE</span>
                  <span>▪ WIRELESS</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFastSpeed((f) => !f)}
                    className={`cursor-pointer rounded border px-1.5 py-[1px] text-[9px] font-black ${
                      fastSpeed ? 'border-cyan-400 bg-cyan-400/20 text-cyan-200' : 'border-white/20 bg-white/5 text-slate-300'
                    }`}
                  >
                    {fastSpeed ? '2×' : '1×'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLog((s) => !s)}
                    className={`cursor-pointer rounded border px-1.5 py-[1px] text-[9px] font-black ${
                      showLog ? 'border-emerald-400 bg-emerald-400/20 text-emerald-200' : 'border-white/20 bg-white/5 text-slate-300'
                    }`}
                  >
                    LOG
                  </button>
                  <button
                    type="button"
                    onClick={toggleMuted}
                    className="cursor-pointer rounded border border-white/20 bg-white/5 px-1.5 py-[1px] text-[9px] font-black text-slate-200"
                  >
                    {muted ? '🔇' : '🔊'}
                  </button>
                  {/* Tiny DS Battery icon */}
                  <span className="inline-flex h-3 w-4 items-center rounded-[2px] border border-slate-300 p-[1.5px]" aria-hidden="true">
                    <span className="h-full w-full bg-emerald-400" />
                  </span>
                </div>
              </div>

              {showLog && history.length > 0 && (
                <div className="max-h-20 overflow-y-auto border-b border-white/15 bg-black/85 px-2.5 py-1.5 font-mono text-[10px] text-slate-300 space-y-0.5">
                  {history.map((line, i) => (
                    <p key={i}>▸ {line}</p>
                  ))}
                </div>
              )}

              {/* STANDBY SCREEN DURING TURN PLAYBACK */}
              {busy && (
                <div className="bw-pokeball-deck flex h-[196px] flex-col items-center justify-center">
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[50%] bw-pokeball-lower" />
                  <div className="pointer-events-none absolute inset-x-0 top-1/2 h-6 -translate-y-1/2 bg-[#232024] border-y-[3px] border-[#0a0b0e]" />
                  <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border-4 border-[#0a0b0e] bg-[#2a282c] text-white/40 shadow-xl">
                    <PokeballWatermark className="h-11 w-11 animate-spin" />
                  </div>
                </div>
              )}

              {/* ═══════════════════════════════════════════════════════════════════
                  MAIN COMMAND MENU — PIXEL-ACCURATE GIANT POKÉ BALL B&W TOUCH DECK!
                 ═══════════════════════════════════════════════════════════════════ */}
              {!busy && battle.status === 'ongoing' && !battle.needsSwitch && touchView === 'menu' && (
                <div className="bw-pokeball-deck relative flex h-[206px] flex-col justify-between select-none">
                  {/* Bottom ice-lavender hemisphere */}
                  <div className="bw-pokeball-lower pointer-events-none absolute inset-x-0 bottom-0 h-[54%]" />

                  {/* Curved Poké Ball dark-charcoal center equator band */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-[44%] h-[28px] -translate-y-1/2 border-y-[3px] border-[#090a0d] bg-[#2d272a]"
                    aria-hidden="true"
                  />

                  {/* TOP RED HEMISPHERE: Opponent Party Poké Ball Pips */}
                  <div className="relative z-10 pt-4">
                    <BwDeckBallPips alive={enemyAliveArr} total={isKyuremBoss ? 1 : 6} align="right" />
                  </div>

                  {/* CENTER GIANT POKÉ BALL BUTTON: `ATTAQUE !` / `FIGHT !` */}
                  <div className="relative z-20 flex justify-center px-6">
                    <button
                      type="button"
                      onClick={() => {
                        playCgearBeep('ok');
                        setTouchView('moves');
                      }}
                      className="bw-fight-pill flex h-[54px] w-full max-w-[270px] cursor-pointer items-center justify-center rounded-[28px] font-mono text-xl font-black tracking-[0.14em]"
                    >
                      <span className="bw-fight-label">{fr ? 'ATTAQUE !' : 'FIGHT !'}</span>
                    </button>
                  </div>

                  {/* LOWER WHITE HEMISPHERE: Player Party Poké Ball Pips + 3 Octagonal Carbon Buttons! */}
                  <div className="relative z-10 flex flex-col justify-end gap-2">
                    <BwDeckBallPips alive={playerAliveArr} total={6} align="left" />

                    {/* Bottom 3 Chamfered White-Beveled Carbon Buttons (`SAC` · `FUITE` · `POKÉMON`) */}
                    <div className="grid grid-cols-3 items-end gap-2 px-1.5">
                      {/* Left: BAG / SAC (amber-orange) */}
                      <button
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          setTouchView('bag');
                        }}
                        className="bw-oct-wrap cursor-pointer"
                      >
                        <span className="bw-oct-btn flex h-[52px] flex-col items-center justify-center pt-1.5 font-mono">
                          <span className="text-[13px] font-black tracking-wider text-[#fbbf24] drop-shadow-[0_1.5px_0_#000]">
                            {fr ? 'SAC' : 'BAG'}
                          </span>
                          <span className="text-[8.5px] font-bold text-amber-200/80">
                            ×{battle.bag.fullRestore + battle.bag.maxRevive}
                          </span>
                        </span>
                      </button>

                      {/* Center (nestled slightly lower just like DS B&W!): RUN / FUITE (sky-cyan) */}
                      <button
                        type="button"
                        onClick={() => {
                          playG5BattleSfx('cipher_err');
                          setLog(
                            isGhetsis
                              ? fr ? 'Impossible de fuir face à Ghetis !' : 'No running from Ghetsis!'
                              : fr ? 'Impossible de fuir ce combat décisif !' : 'No running from this decisive clash!',
                          );
                        }}
                        className="bw-oct-wrap cursor-pointer"
                      >
                        <span className="bw-oct-btn flex h-[44px] items-center justify-center pt-1.5 font-mono text-[13px] font-black tracking-wider text-[#38bdf8] drop-shadow-[0_1.5px_0_#000]">
                          {fr ? 'FUITE' : 'RUN'}
                        </span>
                      </button>

                      {/* Right: POKÉMON (vivid emerald-green) */}
                      <button
                        type="button"
                        onClick={() => {
                          playCgearBeep('next');
                          setTouchView('party');
                        }}
                        className="bw-oct-wrap cursor-pointer"
                      >
                        <span className="bw-oct-btn flex h-[52px] items-center justify-center pt-1.5 font-mono text-[12.5px] font-black tracking-wider text-[#4ade80] drop-shadow-[0_1.5px_0_#000]">
                          POKÉMON
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* MOVES 2×2 SLEEK METALLIC GEN 5 MOVE PLATES */}
              {!busy && battle.status === 'ongoing' && !battle.needsSwitch && touchView === 'moves' && (
                <div className="space-y-2 bg-[#161a24] p-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    {pActive.moves.map((mv, idx) => {
                      const eff = mv.power > 0 ? g5Effectiveness(mv.type, eActive.types) : null;
                      const col = G5_TYPE_COLORS[mv.type];
                      return (
                        <button
                          key={mv.id}
                          type="button"
                          onClick={() => dispatchAction({ kind: 'move', moveIdx: idx as 0 | 1 | 2 | 3 })}
                          className="bw-move-plate flex cursor-pointer flex-col justify-between gap-1.5 rounded-xl px-2.5 pb-2 pt-2.5 text-left text-white"
                          style={{ borderColor: col }}
                        >
                          {/* Top type-colored metallic stripe */}
                          <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: col }} aria-hidden="true" />
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-mono text-xs font-black">{fr ? mv.fr : mv.en}</span>
                            <G5CategoryBadge cat={mv.category} fr={fr} />
                          </div>
                          <div className="flex items-center justify-between gap-1 font-mono text-[9.5px]">
                            <span
                              className="rounded px-1.5 py-[1px] font-black uppercase text-white"
                              style={{ backgroundColor: col }}
                            >
                              {fr ? G5_TYPE_NAME[mv.type].fr : G5_TYPE_NAME[mv.type].en}
                            </span>
                            <span className="text-slate-300">
                              {mv.healFrac ? (fr ? 'Soin 50%' : 'Heal') : `P.${mv.power}`}
                            </span>
                            {eff !== null && eff !== 1 && (
                              <span
                                className={
                                  eff > 1
                                    ? 'font-black text-emerald-300'
                                    : eff === 0
                                      ? 'font-black text-rose-400'
                                      : 'text-amber-300'
                                }
                              >
                                ×{eff}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playCgearBeep('prev');
                      setTouchView('menu');
                    }}
                    className="bw-cancel-bar w-full cursor-pointer rounded-lg py-1.5 font-mono text-[11px] font-black tracking-[0.2em] text-slate-100"
                  >
                    ◂ {fr ? 'RETOUR' : 'CANCEL'}
                  </button>
                </div>
              )}

              {/* PARTY TOUCH GRID */}
              {!busy && battle.status === 'ongoing' && (touchView === 'party' || battle.needsSwitch) && (
                <div className="space-y-2 bg-[#161a24] p-2.5">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {battle.player.map((mon, idx) => {
                      const active = idx === battle.playerIdx;
                      const ko = mon.hp <= 0;
                      const pct = Math.round((mon.hp / mon.maxHp) * 100);
                      return (
                        <button
                          key={mon.id}
                          type="button"
                          disabled={ko || active}
                          onClick={() => dispatchAction({ kind: 'switch', targetIdx: idx })}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-xl border-2 p-1.5 text-left transition disabled:cursor-not-allowed ${
                            active
                              ? 'border-amber-400 bg-amber-500/20'
                              : ko
                                ? 'border-slate-800 bg-black/40 opacity-40'
                                : 'border-emerald-400/60 bg-[#0b2024] hover:border-cyan-300'
                          }`}
                        >
                          <img src={BW_SPRITE(mon.dex)} alt="" className="pk-pixel h-9 w-9 shrink-0 object-contain" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-mono text-[10.5px] font-black text-white">{fr ? mon.fr : mon.en}</p>
                            <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-black/70">
                              <div
                                className="h-full"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: pct > 50 ? '#18d95c' : pct > 20 ? '#f8c628' : '#ef4444',
                                }}
                              />
                            </div>
                            <p className="tnum mt-0.5 font-mono text-[9px] font-bold text-slate-300">
                              {mon.hp}/{mon.maxHp}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {!battle.needsSwitch && (
                    <button
                      type="button"
                      onClick={() => {
                        playCgearBeep('prev');
                        setTouchView('menu');
                      }}
                      className="bw-cancel-bar w-full cursor-pointer rounded-lg py-1.5 font-mono text-[11px] font-black tracking-[0.2em] text-slate-100"
                    >
                      ◂ {fr ? 'RETOUR' : 'CANCEL'}
                    </button>
                  )}
                </div>
              )}

              {/* BAG TOUCH POCKET */}
              {!busy && battle.status === 'ongoing' && !battle.needsSwitch && touchView === 'bag' && (
                <div className="space-y-2 bg-[#161a24] p-2.5">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-black/55 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <img src={UNOVA_ITEM_SPRITE('full-restore')} alt="" className="pk-pixel h-7 w-7" />
                      <div>
                        <p className="text-xs font-black text-white">
                          {fr ? `Guérison ×${battle.bag.fullRestore}` : `Full Restore ×${battle.bag.fullRestore}`}
                        </p>
                        <p className="text-[10px] text-slate-400">100% PV</p>
                      </div>
                    </div>
                    <Button
                      tone="primary"
                      disabled={battle.bag.fullRestore <= 0 || pActive.hp >= pActive.maxHp}
                      onClick={() => dispatchAction({ kind: 'item', item: 'fullRestore', targetIdx: battle.playerIdx })}
                    >
                      {fr ? pActive.fr : pActive.en}
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/45 bg-black/55 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <img src={UNOVA_ITEM_SPRITE('max-revive')} alt="" className="pk-pixel h-7 w-7" />
                      <div>
                        <p className="text-xs font-black text-white">
                          {fr ? `Rappel Max ×${battle.bag.maxRevive}` : `Max Revive ×${battle.bag.maxRevive}`}
                        </p>
                        <p className="text-[10px] text-slate-400">{fr ? 'Réanime 100% PV' : 'Revives 100% HP'}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {battle.player
                        .map((m, i) => ({ m, i }))
                        .filter(({ m }) => m.hp <= 0)
                        .map(({ m, i }) => (
                          <Button
                            key={m.id}
                            tone="primary"
                            disabled={battle.bag.maxRevive <= 0}
                            onClick={() => dispatchAction({ kind: 'item', item: 'maxRevive', targetIdx: i })}
                          >
                            {fr ? m.fr : m.en}
                          </Button>
                        ))}
                      {battle.player.every((m) => m.hp > 0) && (
                        <span className="font-mono text-[10px] text-slate-400">{fr ? 'Aucun K.O.' : 'None fainted'}</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playCgearBeep('prev');
                      setTouchView('menu');
                    }}
                    className="bw-cancel-bar w-full cursor-pointer rounded-lg py-1.5 font-mono text-[11px] font-black tracking-[0.2em] text-slate-100"
                  >
                    ◂ {fr ? 'RETOUR' : 'CANCEL'}
                  </button>
                </div>
              )}

              {/* KYUREM FREED -> TRANSITIONING TO GHETSIS */}
              {!busy && battle.status === 'kyurem_defeated' && (
                <div className="flex h-[180px] flex-col items-center justify-center gap-2.5 bg-[#101622] px-4 text-center">
                  <p className="font-mono text-xs font-black tracking-wider text-rose-300 animate-pulse">
                    ⚡ {fr ? 'KYUREM LIBÉRÉ ! GHETIS PASSE À L’ATTAQUE…' : 'KYUREM FREED! GHETSIS STEPS FORWARD…'}
                  </p>
                  <Button tone="primary" onClick={() => launchGhetsisVs(battle)}>
                    ⚔️ {fr ? 'Affronter Ghetis' : 'Battle Ghetsis'}
                  </Button>
                </div>
              )}

              {/* VICTORY */}
              {!busy && battle.status === 'victory' && (
                <div className="flex h-[180px] flex-col items-center justify-center gap-3 bg-[#101622] px-4 text-center">
                  <p className="font-mono text-sm font-black text-emerald-300">
                    🏆 {fr ? 'GHETIS VAINCU ! LE PALAIS S’ILLUMINE !' : 'GHETSIS DEFEATED! DAWN BREAKS OVER THE CASTLE!'}
                  </p>
                  <Button
                    tone="primary"
                    onClick={() => {
                      playUnovaTrack('farewell', { keepIfSame: true });
                      onClose();
                      window.setTimeout(() => openUnovaFarewell(mode), 100);
                    }}
                  >
                    🐉 {fr ? 'Épilogue : Les Adieux de N' : "Epilogue: N's Farewell"}
                  </Button>
                </div>
              )}

              {/* DEFEAT */}
              {!busy && battle.status === 'defeat' && (
                <div className="flex h-[180px] flex-col items-center justify-center gap-3 bg-[#101622] px-4 text-center">
                  <p className="font-mono text-xs font-bold text-rose-300">
                    {fr ? 'Ton équipe est K.O. — prêt pour la revanche ?' : 'Your team fainted — ready for a rematch?'}
                  </p>
                  <Button
                    tone="primary"
                    onClick={() => {
                      const fresh =
                        battle.phase === 'ghetsis'
                          ? startGhetsisPhase(createUnovaBattle(path, starter, leadIdx))
                          : battle.phase === 'kyurem'
                            ? startKyuremPhase(createUnovaBattle(path, starter, leadIdx))
                            : createUnovaBattle(path, starter, leadIdx);
                      setBattle(fresh);
                      syncDisplay(fresh);
                      setTouchView('menu');
                      setLog(fr ? 'Revanche !' : 'Rematch started!');
                    }}
                  >
                    ↻ {fr ? 'Recommencer' : 'Retry'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}
