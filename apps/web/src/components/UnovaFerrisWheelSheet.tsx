/**
 * Act I of "Vérité ou Idéal" — 60fps Interactive Nimbasa Ferris Wheel & Dragon Awakening Cinematic!
 *
 * Parity with Sinnoh's 60fps cinematics:
 * - Full-frame 60fps HTML5 Canvas Nimbasa City night skyline, sweeping stadium spotlights, glowing neon
 *   Rondez-View Ferris Wheel, floating bokeh lights, and fireworks at the summit!
 * - Phase 0 (Boarding): Board the golden gondola with N (`ferris-wheel.mp3`).
 * - Phase 1 (Summit Ascent -> Choice): Smooth 1.7s upward camera ride to the apex -> N reveals he is King
 *   of Team Plasma; pick Reshiram (Light Stone · Truth) or Zekrom (Dark Stone · Ideals) with live 5G sprites!
 * - Phase 2 (Stone Resonance): Tap the hovering Stone 3 times to build blazing flame / lightning vortices &
 *   cracking shockwaves directly on the 60fps Canvas!
 * - Phase 3 (Dragon Awakening): Full-frame flash, 44 shattering crystal shards, twin elemental pillars,
 *   official `dragon-awakes.mp3`, authentic Pokémon cry (`playPokemonCry`), and animated 5G Dragon arrival!
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import { feedback, playCgearBeep, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { playG5BattleSfx, playUnovaTrack } from '../lib/unovaAudio.js';
import {
  BW_OFFICIAL_ART,
  UNOVA_ITEM_SPRITE,
  completeUnovaFerris,
  openUnovaNsRoom,
  type UnovaActMode,
  type UnovaPath,
} from '../lib/unovaQuest.js';
import { useToast } from './toast.js';
import { Button, Sheet } from './ui.js';

interface Props {
  open: boolean;
  mode: UnovaActMode;
  onClose: () => void;
}

type FerrisPhase = 'board' | 'climb' | 'pick' | 'charge' | 'awaken';

const GEN5_ANI = (slug: string) => `https://play.pokemonshowdown.com/sprites/gen5ani/${slug}.gif`;

interface Shard {
  ang: number;
  spd: number;
  len: number;
  col: string;
}

export function UnovaFerrisWheelSheet({ open, mode, onClose }: Props) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const toast = useToast();

  const [phase, setPhase] = useState<FerrisPhase>('board');
  const [chosen, setChosen] = useState<UnovaPath>('truth');
  const [charge, setCharge] = useState(0);
  const [dragonShown, setDragonShown] = useState(false);
  const [muted, setMuted] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<FerrisPhase>('board');
  const chosenRef = useRef<UnovaPath>('truth');
  const chargeRef = useRef(0);
  const climbStartRef = useRef(0);
  const awakenStartRef = useRef(0);
  const pulseAtRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const stopMusicRef = useRef<(() => void) | null>(null);

  phaseRef.current = phase;
  chosenRef.current = chosen;
  chargeRef.current = charge;

  const stars = useMemo(
    () =>
      Array.from({ length: 76 }, (_, i) => ({
        x: ((i * 61 + 17) % 100) / 100,
        y: ((i * 31 + 11) % 76) / 100,
        r: 0.7 + (i % 3) * 0.65,
        ph: i * 0.9,
      })),
    [],
  );

  const shards = useMemo<Shard[]>(
    () =>
      Array.from({ length: 44 }, (_, i) => ({
        ang: (Math.PI * 2 * i) / 44 + (i % 3) * 0.08,
        spd: 90 + (i % 7) * 34,
        len: 7 + (i % 4) * 5,
        col: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#fde047' : '#38bdf8',
      })),
    [],
  );

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  useEffect(() => {
    if (!open) {
      clearTimers();
      return;
    }
    clearTimers();
    setPhase('board');
    setChosen('truth');
    setCharge(0);
    setDragonShown(false);
    setMuted(false);
    climbStartRef.current = 0;
    awakenStartRef.current = 0;
    pulseAtRef.current = 0;
    const stop = playUnovaTrack('ferris-wheel', { keepIfSame: true });
    stopMusicRef.current = stop;
    return () => {
      clearTimers();
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    };
  }, [open]);

  // 60fps Nimbasa Ferris Wheel, Fireworks, Stone Resonance & Dragon Awakening Canvas!
  useEffect(() => {
    if (!open) return;
    let raf = 0;

    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(render);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 380;
      const h = canvas.clientHeight || 310;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const t = now * 0.001;
      const cur = phaseRef.current;
      const isTruth = chosenRef.current === 'truth';
      const ch = chargeRef.current;

      const climbRaw =
        cur === 'board'
          ? 0
          : cur === 'climb'
            ? Math.min(1, (now - climbStartRef.current) / 1650)
            : 1;
      const climb = climbRaw * climbRaw * (3 - 2 * climbRaw);
      const awakenEl = cur === 'awaken' ? (now - awakenStartRef.current) * 0.001 : 0;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Subtle screen shake during Stone Charge pulses & Dragon Eruption!
      const pulseEl = pulseAtRef.current ? (now - pulseAtRef.current) * 0.001 : 9;
      if (pulseEl < 0.24 || (cur === 'awaken' && awakenEl < 0.65)) {
        const amp = cur === 'awaken' ? (1 - awakenEl / 0.65) * 6 : (1 - pulseEl / 0.24) * 3.5;
        ctx.translate((Math.sin(t * 72) * amp), (Math.cos(t * 64) * amp));
      }

      // ── 1. Nighttime Nimbasa Sky Gradient -> Elemental Awakening Storm ──
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      if (cur === 'awaken' && awakenEl > 0.22) {
        sky.addColorStop(0, isTruth ? '#1e0a06' : '#030c20');
        sky.addColorStop(0.55, isTruth ? '#45140d' : '#0b2248');
        sky.addColorStop(1, isTruth ? '#7c2d12' : '#083358');
      } else {
        sky.addColorStop(0, '#030614');
        sky.addColorStop(0.55, '#0b1738');
        sky.addColorStop(1, '#182b59');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // ── 2. Twinkling Constellations ──
      for (const s of stars) {
        const a = 0.25 + 0.7 * (0.5 + 0.5 * Math.sin(t * 2.4 + s.ph));
        ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h + climb * 16, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 3. Sweeping Nimbasa Stadium Searchlights ──
      if (cur !== 'awaken') {
        for (let b = 0; b < 3; b++) {
          const bx = w * (0.16 + b * 0.34);
          const ang = -Math.PI / 2 + Math.sin(t * (0.55 + b * 0.2) + b * 2) * 0.38;
          ctx.save();
          ctx.translate(bx, h + 12);
          ctx.rotate(ang);
          const lg = ctx.createLinearGradient(0, 0, h * 1.15, 0);
          lg.addColorStop(0, b === 1 ? 'rgba(52, 211, 153, 0.2)' : 'rgba(56, 189, 248, 0.16)');
          lg.addColorStop(1, 'transparent');
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(h * 1.15, -28);
          ctx.lineTo(h * 1.15, 28);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // ── 4. Nimbasa Skyline & Glowing Neon Rondez-View Ferris Wheel (pans down as you ascend!) ──
      const wheelAlpha = cur === 'awaken' ? Math.max(0.18, 1 - awakenEl * 0.7) : 1;
      ctx.save();
      ctx.globalAlpha = wheelAlpha;
      const panY = climb * 54;

      // Skyline buildings with twinkling neon windows
      ctx.fillStyle = '#060c1d';
      const blds: readonly [number, number, number][] = [
        [0, 38, 62], [36, 32, 86], [66, 44, 52], [108, 34, 96], [278, 38, 84], [314, 42, 64], [352, 46, 92],
      ];
      const sx = w / 390;
      for (const [bx, bw, bh] of blds) {
        const yTop = h - bh + panY;
        ctx.fillRect(bx * sx, yTop, bw * sx, bh + 40);
        ctx.fillStyle = 'rgba(253, 224, 71, 0.38)';
        for (let wy = yTop + 8; wy < h + 20; wy += 12) {
          for (let wx = bx * sx + 5; wx < (bx + bw) * sx - 6; wx += 9) {
            if (((Math.round(wx + wy) % 3) !== 0)) ctx.fillRect(wx, wy, 3.5, 4.5);
          }
        }
        ctx.fillStyle = '#060c1d';
      }

      // Giant Luminous Rondez-View Ferris Wheel!
      const wheelX = w * 0.54;
      const wheelY = h * 0.56 + panY * 0.72;
      const wheelR = Math.min(w, h) * 0.37;

      // Support A-frame legs
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(wheelX - wheelR * 0.56, h + panY + 20);
      ctx.lineTo(wheelX, wheelY);
      ctx.lineTo(wheelX + wheelR * 0.56, h + panY + 20);
      ctx.stroke();

      // Wheel outer halo glow
      const halo = ctx.createRadialGradient(wheelX, wheelY, wheelR * 0.4, wheelX, wheelY, wheelR * 1.28);
      halo.addColorStop(0, 'rgba(16, 185, 129, 0.16)');
      halo.addColorStop(0.6, 'rgba(56, 189, 248, 0.12)');
      halo.addColorStop(1, 'transparent');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(wheelX, wheelY, wheelR * 1.28, 0, Math.PI * 2);
      ctx.fill();

      const rot = t * 0.22 + climb * Math.PI * 0.92;
      ctx.save();
      ctx.translate(wheelX, wheelY);
      ctx.rotate(rot);

      // Outer & inner neon rims
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, wheelR * 0.68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 14 Spokes + Neon Gondolas
      const count = 14;
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count;
        const gx = Math.cos(a) * wheelR;
        const gy = Math.sin(a) * wheelR;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(56, 189, 248, 0.55)' : 'rgba(52, 211, 153, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(gx, gy);
        ctx.stroke();

        const isHeroCabin = i === 10;
        ctx.fillStyle = isHeroCabin ? '#fde047' : i % 2 === 0 ? '#0f172a' : '#172554';
        ctx.strokeStyle = isHeroCabin ? '#f97316' : i % 3 === 0 ? '#f472b6' : '#38bdf8';
        ctx.lineWidth = isHeroCabin ? 2.6 : 1.5;
        ctx.beginPath();
        ctx.arc(gx, gy, isHeroCabin ? 8.5 : 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();

      // ── 5. Summit Fireworks & Emerald Menger Cube Aura (`climb` -> `pick`) ──
      if (climb > 0.55 && (cur === 'climb' || cur === 'pick')) {
        for (let f = 0; f < 3; f++) {
          const cycle = (t * 0.55 + f * 0.37) % 1;
          const fx = w * (0.2 + f * 0.32);
          const fy = h * (0.2 + (f % 2) * 0.14);
          const frad = cycle * 44;
          const fa = Math.max(0, 1 - cycle);
          const col = f === 0 ? '52,211,153' : f === 1 ? '56,189,248' : '253,224,71';
          for (let k = 0; k < 10; k++) {
            const ang = (Math.PI * 2 * k) / 10;
            ctx.fillStyle = `rgba(${col}, ${(fa * 0.85).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(fx + Math.cos(ang) * frad, fy + Math.sin(ang) * frad, 2.2 * fa + 0.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // ── 6. Phase 2 (`charge`): Live Stone Resonance Vortex, Lightning/Flame Arcs & Shockwaves! ──
      if (cur === 'charge') {
        const cx = w * 0.5;
        const cy = h * 0.42;
        const power = 0.4 + ch * 0.35;
        const mainCol = isTruth ? '251, 146, 60' : '56, 189, 248';
        const coreCol = isTruth ? '254, 240, 138' : '165, 243, 252';

        // Pulsing aura behind Stone
        const aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, 115 * power);
        aura.addColorStop(0, `rgba(${coreCol}, 0.55)`);
        aura.addColorStop(0.5, `rgba(${mainCol}, 0.28)`);
        aura.addColorStop(1, 'transparent');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, 115 * power, 0, Math.PI * 2);
        ctx.fill();

        // Spiraling energy ribbons pulled into the Stone
        for (let r = 0; r < 6 + ch * 3; r++) {
          const ang = t * (2.2 + ch * 0.7) + (Math.PI * 2 * r) / (6 + ch * 3);
          const rad = 28 + ((1 - ((t * 0.85 + r * 0.17) % 1)) * 96);
          ctx.fillStyle = r % 2 === 0 ? `rgba(${coreCol}, 0.9)` : `rgba(${mainCol}, 0.85)`;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad * 0.72, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }

        // Expanding tap shockwave ring!
        if (pulseEl < 0.65) {
          const rp = pulseEl / 0.65;
          ctx.strokeStyle = `rgba(${coreCol}, ${((1 - rp) * 0.95).toFixed(2)})`;
          ctx.lineWidth = 4 * (1 - rp * 0.6);
          ctx.beginPath();
          ctx.arc(cx, cy, 24 + rp * 155, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // ── 7. Phase 3 (`awaken`): Full-Frame Dragon Awakening Pillar, Shattering Shards & Yin-Yang Seal! ──
      if (cur === 'awaken') {
        const cx = w * 0.5;
        const cy = h * 0.42;
        const pCol = isTruth ? '251, 146, 60' : '56, 189, 248';
        const hiCol = isTruth ? '254, 249, 195' : '186, 230, 253';

        // Vertical Elemental Pillar erupting skyward!
        const beamW = Math.min(92, 24 + awakenEl * 95);
        const beamG = ctx.createLinearGradient(cx - beamW, 0, cx + beamW, 0);
        beamG.addColorStop(0, 'transparent');
        beamG.addColorStop(0.5, `rgba(${pCol}, 0.42)`);
        beamG.addColorStop(1, 'transparent');
        ctx.fillStyle = beamG;
        ctx.fillRect(cx - beamW, 0, beamW * 2, h);

        // Rotating Tao Dragon Seal Ring behind the awakened Dragon
        const sealP = Math.min(1, awakenEl / 0.9);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * 0.55);
        ctx.strokeStyle = `rgba(${hiCol}, ${(0.75 * sealP).toFixed(2)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 74 * sealP, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(${pCol}, ${(0.65 * sealP).toFixed(2)})`;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, 92 * sealP, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // 44 Crystal Shards exploding from the shattered Stone (0.0s -> 1.4s)
        if (awakenEl < 1.5) {
          const sp = awakenEl / 1.5;
          for (const sh of shards) {
            const dist = sh.spd * sp * 1.45;
            const sx2 = cx + Math.cos(sh.ang) * dist;
            const sy2 = cy + Math.sin(sh.ang) * dist;
            ctx.save();
            ctx.translate(sx2, sy2);
            ctx.rotate(sh.ang);
            ctx.fillStyle = sh.col;
            ctx.globalAlpha = Math.max(0, 1 - sp);
            ctx.fillRect(-sh.len * 0.5, -2, sh.len, 4);
            ctx.restore();
          }
          ctx.globalAlpha = 1;
        }

        // Rising Embers (Reshiram) or Crackling Lightning Bolts (Zekrom)
        if (isTruth) {
          for (let i = 0; i < 26; i++) {
            const ey = h - (((t * (75 + (i % 5) * 20) + i * 39) % (h + 24)) - 12);
            const ex = ((i * 53) % 100) / 100 * w + Math.sin(t * 3 + i) * 14;
            ctx.fillStyle = i % 2 === 0 ? 'rgba(253, 224, 71, 0.85)' : 'rgba(251, 146, 60, 0.8)';
            ctx.beginPath();
            ctx.arc(ex, ey, 2.2 + (i % 3), 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Periodic high-voltage Zekrom bolts framing the awakening
          for (let b = 0; b < 2; b++) {
            const bx = b === 0 ? w * 0.22 : w * 0.78;
            ctx.strokeStyle = `rgba(125, 249, 255, ${(0.35 + 0.45 * Math.abs(Math.sin(t * 8 + b * 2))).toFixed(2)})`;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(bx, 0);
            ctx.lineTo(bx + Math.sin(t * 14 + b) * 18, h * 0.36);
            ctx.lineTo(bx - Math.cos(t * 12 + b) * 16, h * 0.68);
            ctx.lineTo(bx + 8, h);
            ctx.stroke();
          }
        }

        // Blinding Awakening Flash right at impact (0.0s -> 0.55s)
        if (awakenEl < 0.58) {
          const fa = Math.max(0, 1 - awakenEl / 0.58);
          ctx.fillStyle = `rgba(255, 255, 255, ${(fa * 0.92).toFixed(2)})`;
          ctx.fillRect(0, 0, w, h);
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [open, stars, shards]);

  const startRide = () => {
    playCgearBeep('ok');
    climbStartRef.current = performance.now();
    setPhase('climb');
    const t = window.setTimeout(() => {
      playG5BattleSfx('clue');
      setPhase('pick');
    }, 1680);
    timersRef.current.push(t);
  };

  const pickDragon = (path: UnovaPath) => {
    playCgearBeep('next');
    setChosen(path);
    setCharge(0);
    setPhase('charge');
  };

  const tapStone = () => {
    const next = charge + 1;
    setCharge(next);
    pulseAtRef.current = performance.now();
    if (next < 3) {
      playG5BattleSfx('clue');
      feedback('tick');
      return;
    }
    awakenStartRef.current = performance.now();
    setPhase('awaken');
    playG5BattleSfx('awaken');
    if (!muted) stopMusicRef.current = playUnovaTrack('dragon-awakes', { loop: false });
    completeUnovaFerris(chosen);
    feedback('milestone');
    playUnovaChime('tao');

    const t = window.setTimeout(() => {
      setDragonShown(true);
      playPokemonCry({
        dex: chosen === 'truth' ? 643 : 644,
        english: chosen === 'truth' ? 'Reshiram' : 'Zekrom',
      });
      toast(
        chosen === 'truth'
          ? fr
            ? '🔥 Reshiram s’éveille du Galet Blanc ! Acte II débloqué : Frégate Plasma.'
            : '🔥 Reshiram awakens from the Light Stone! Act II unlocked: Plasma Frigate.'
          : fr
            ? '⚡ Zekrom s’éveille du Galet Noir ! Acte II débloqué : Frégate Plasma.'
            : '⚡ Zekrom awakens from the Dark Stone! Act II unlocked: Plasma Frigate.',
        { duration: 4500 },
      );
    }, 340);
    timersRef.current.push(t);
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        clearTimers();
        stopMusicRef.current?.();
        stopMusicRef.current = null;
        onClose();
      }}
      title={fr ? '🎡 Acte I — La Grande Roue de Méanville' : '🎡 Act I — Nimbasa Ferris Wheel'}
    >
      <div className="space-y-3">
        {/* Full 60fps Canvas Cinematic Stage */}
        <div className="relative overflow-hidden rounded-2xl border-2 border-emerald-400/60 bg-[#030614] shadow-[0_0_30px_rgba(16,185,129,0.22)]">
          <canvas ref={canvasRef} className="block h-[290px] w-full sm:h-[330px]" />

          {/* Top OST Badge + Mute Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              if (next) {
                stopMusicRef.current?.();
                stopMusicRef.current = null;
              } else {
                stopMusicRef.current = playUnovaTrack(phase === 'awaken' ? 'dragon-awakes' : 'ferris-wheel', {
                  loop: phase !== 'awaken',
                  keepIfSame: true,
                });
              }
            }}
            aria-label={muted ? (fr ? 'Activer la musique' : 'Unmute music') : fr ? 'Couper la musique' : 'Mute music'}
            className="absolute left-3 top-2.5 z-20 flex cursor-pointer items-center gap-1.5 rounded bg-black/70 px-2 py-0.5 font-mono text-[10px] font-black tracking-wider text-emerald-300 hover:bg-black/85 active:scale-95"
          >
            <span>{muted ? '🔇' : '♪'}</span>
            <span>{phase === 'awaken' ? (fr ? 'L’Éveil du Dragon' : 'The Dragon Awakes') : fr ? 'Grande Roue · Méanville' : 'Ferris Wheel · Nimbasa'}</span>
          </button>

          {/* N Artwork on Left during Boarding / Climb / Pick */}
          {(phase === 'board' || phase === 'climb' || phase === 'pick') && (
            <img
              src="/icons/team-n.png"
              alt="N"
              className={`pointer-events-none absolute bottom-11 left-3 z-10 h-44 w-28 object-contain drop-shadow-[0_6px_16px_rgba(16,185,129,0.65)] transition-all duration-700 sm:h-52 sm:w-32 ${
                phase === 'climb' ? '-translate-y-2 scale-105' : ''
              }`}
              draggable={false}
            />
          )}

          {/* Phase 2: Interactive Hovering Stone right inside the 60fps Energy Vortex! */}
          {phase === 'charge' && (
            <div className="absolute inset-x-0 top-6 bottom-16 z-20 flex flex-col items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={tapStone}
                className={`group relative flex h-28 w-28 cursor-pointer items-center justify-center rounded-full border-4 shadow-2xl transition active:scale-90 ${
                  chosen === 'truth'
                    ? 'border-orange-300 bg-orange-500/20 shadow-[0_0_32px_rgba(251,146,60,0.75)]'
                    : 'border-cyan-300 bg-cyan-500/20 shadow-[0_0_32px_rgba(56,189,248,0.75)]'
                }`}
              >
                <img
                  src={UNOVA_ITEM_SPRITE(chosen === 'truth' ? 'light-stone' : 'dark-stone')}
                  alt=""
                  className="pk-pixel h-16 w-16 transition-transform duration-150 group-hover:scale-110"
                  draggable={false}
                />
              </button>
              <div className="flex w-40 gap-1.5 rounded-full bg-black/65 p-1">
                {[1, 2, 3].map((step) => (
                  <div
                    key={step}
                    className={`h-2 flex-1 rounded-full transition-all ${
                      charge >= step
                        ? chosen === 'truth'
                          ? 'bg-orange-400 shadow-[0_0_8px_#fb923c]'
                          : 'bg-cyan-400 shadow-[0_0_8px_#38bdf8]'
                        : 'bg-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Phase 3: Awakened Animated 5G Dragon Manifestation! */}
          {phase === 'awaken' && dragonShown && (
            <div className="pointer-events-none absolute inset-x-0 top-6 bottom-16 z-20 flex flex-col items-center justify-center">
              <span
                className={`mb-1 rounded-full border px-3 py-0.5 font-mono text-[10px] font-black tracking-[0.2em] uppercase shadow-lg ${
                  chosen === 'truth'
                    ? 'border-orange-300/80 bg-slate-950/85 text-amber-200'
                    : 'border-cyan-300/80 bg-slate-950/85 text-cyan-200'
                }`}
              >
                ✦ {chosen === 'truth' ? (fr ? 'RESHIRAM · DRAGON DE LA VÉRITÉ' : 'RESHIRAM · DRAGON OF TRUTH') : fr ? 'ZEKROM · DRAGON DE L’IDÉAL' : 'ZEKROM · DRAGON OF IDEALS'} ✦
              </span>
              <img
                src={GEN5_ANI(chosen === 'truth' ? 'reshiram' : 'zekrom')}
                alt={chosen === 'truth' ? 'Reshiram' : 'Zekrom'}
                onError={(e) => {
                  e.currentTarget.src = BW_OFFICIAL_ART(chosen === 'truth' ? 643 : 644);
                }}
                className={`pk-pixel h-36 w-36 object-contain sm:h-44 sm:w-44 ${
                  chosen === 'truth'
                    ? 'drop-shadow-[0_0_28px_rgba(251,146,60,0.95)]'
                    : 'drop-shadow-[0_0_28px_rgba(56,189,248,0.95)]'
                }`}
                draggable={false}
              />
            </div>
          )}

          {/* Crisp 1-Line Authentic B&W Smoked Dialogue Strip at bottom */}
          <div className="bw-dialog absolute inset-x-0 bottom-0 z-20 px-3 py-2 font-mono text-[11.5px] font-bold text-white">
            <span className="mr-1.5 rounded bg-emerald-500 px-1.5 py-0.5 text-[9.5px] font-black text-slate-950">N</span>
            {phase === 'board' &&
              (fr
                ? '« Monte avec moi jusqu’au sommet de Méanville… J’ai une vérité à te confier. »'
                : '“Ride to the top of Nimbasa with me… I have a truth to share with you.”')}
            {phase === 'climb' &&
              (fr
                ? '« Regarde les lumières d’Unys… Les Pokémon méritent-ils vraiment d’être enfermés ? »'
                : '“Look at Unova’s lights… Do Pokémon truly belong inside Poké Balls?”')}
            {phase === 'pick' &&
              (fr
                ? '« Je suis le Roi de la Team Plasma. Choisis ton Dragon : Vérité ou Idéal ! »'
                : '“I am the King of Team Plasma. Choose your Dragon: Truth or Ideals!”')}
            {phase === 'charge' &&
              (fr
                ? `« Frappe le ${chosen === 'truth' ? 'Galet Blanc' : 'Galet Noir'} pour briser son sceau ! (${charge}/3) »`
                : `“Tap the ${chosen === 'truth' ? 'Light Stone' : 'Dark Stone'} to shatter its seal! (${charge}/3)”`)}
            {phase === 'awaken' &&
              (fr
                ? '« Le Dragon a répondu à ton cœur ! Ghetis prépare la Frégate Plasma — arrête-le ! »'
                : '“The Dragon answered your heart! Ghetsis is launching the Plasma Frigate — stop him!”')}
          </div>
        </div>

        {/* Phase-Specific Crisp Interactive Controls */}
        {phase === 'board' && (
          <Button tone="primary" className="min-h-11 w-full text-sm font-extrabold" onClick={startRide}>
            🎡 {fr ? 'Monter au sommet de la Grande Roue' : 'Ride to the Summit'}
          </Button>
        )}

        {phase === 'climb' && (
          <p className="text-center font-mono text-[11px] font-bold text-ink-3 animate-pulse">
            🎡 {fr ? 'Ascension vers le sommet de Méanville…' : 'Ascending above Nimbasa City…'}
          </p>
        )}

        {phase === 'pick' && (
          <div className="grid grid-cols-2 gap-2.5">
            {(['truth', 'ideal'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => pickDragon(p)}
                className={`flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 p-2.5 text-center transition hover:scale-[1.02] active:scale-95 ${
                  p === 'truth'
                    ? 'border-orange-500/75 bg-gradient-to-b from-orange-500/18 to-card'
                    : 'border-cyan-400/75 bg-gradient-to-b from-cyan-500/18 to-card'
                }`}
              >
                <img
                  src={GEN5_ANI(p === 'truth' ? 'reshiram' : 'zekrom')}
                  alt={p === 'truth' ? 'Reshiram' : 'Zekrom'}
                  onError={(e) => {
                    e.currentTarget.src = BW_OFFICIAL_ART(p === 'truth' ? 643 : 644);
                  }}
                  className="pk-pixel h-20 w-20 object-contain"
                />
                <div className="flex items-center gap-1">
                  <img
                    src={UNOVA_ITEM_SPRITE(p === 'truth' ? 'light-stone' : 'dark-stone')}
                    alt=""
                    className="pk-pixel h-5 w-5"
                  />
                  <span className="text-xs font-black text-ink">{p === 'truth' ? 'Reshiram' : 'Zekrom'}</span>
                </div>
                <span className="font-mono text-[10px] font-bold text-ink-3">
                  {p === 'truth' ? (fr ? 'GALET BLANC · VÉRITÉ' : 'LIGHT STONE · TRUTH') : fr ? 'GALET NOIR · IDÉAL' : 'DARK STONE · IDEALS'}
                </span>
              </button>
            ))}
          </div>
        )}

        {phase === 'charge' && (
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono text-[11px] font-bold text-ink-3">
              ✦ {fr ? 'Clique sur le Galet ci-dessus pour l’éveiller !' : 'Tap the floating Stone above to awaken it!'}
            </span>
            <button
              type="button"
              onClick={() => setPhase('pick')}
              className="cursor-pointer font-semibold text-ink-3 underline"
            >
              {fr ? 'Changer de Dragon' : 'Switch Dragon'}
            </button>
          </div>
        )}

        {phase === 'awaken' && dragonShown && (
          <div className="flex flex-wrap gap-2">
            <Button
              tone="quiet"
              className="min-h-10 flex-1 text-xs"
              onClick={() => {
                stopMusicRef.current?.();
                stopMusicRef.current = null;
                onClose();
              }}
            >
              {fr ? 'Fermer' : 'Close'}
            </Button>
            <Button
              tone="primary"
              className="min-h-10 flex-[1.6] text-sm font-extrabold"
              onClick={() => {
                playUnovaTrack('plasma-frigate', { keepIfSame: true });
                onClose();
                window.setTimeout(() => openUnovaNsRoom(mode), 100);
              }}
            >
              🛸 {fr ? 'Acte II : Frégate Plasma' : 'Act II: Plasma Frigate'}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
