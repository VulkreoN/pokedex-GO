/**
 * Epilogue of "Vérité ou Idéal" — "Les Adieux de N" (60fps Cinematic Dawn Breach & Dragon Ascent)!
 *
 * Parity with Sinnoh's Hall of Origin (`SinnohSpearPillarSheet`):
 *   1. Scene 1 (`ready`): Shattered stone breach of N's Castle overlooking Unova's twilight horizon, golden
 *      pre-dawn glow, drifting clouds, N & his Dragon awaiting your farewell (`farewell.mp3`).
 *   2. Scene 2 (`soaring` — 5.4s 60fps multi-phase Canvas cinematic):
 *        - 0.0s -> 1.8s : The golden sun rises over Unova's distant ridges; volumetric sunbeams sweep across the
 *                         sky and N's emerald Menger motes drift skyward.
 *        - 1.8s -> 4.1s : N's Dragon roars (`playPokemonCry`), unleashing luminous fire-feathers or azure
 *                         lightning arcs as N & his Dragon soar upward and the camera pans high above the Castle!
 *        - 4.1s -> 5.4s : Radiant golden-cyan flare unveils the rotating Yin-Yang Tao Creation Seal with
 *                         animated 5G Reshiram, Zekrom & Kyurem honoring your conviction!
 *   3. Scene 3 (`revealed`): Claim Unova's Legacy to unlock `"Légendes d'Unys"`, 48-skin DS C-Gear, 39 OSTs,
 *      and the `"Héros d'Unys"` secret medal!
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import { emitEgg } from '../lib/eggBus.js';
import { feedback, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { playG5BattleSfx, playUnovaTrack } from '../lib/unovaAudio.js';
import {
  BW_OFFICIAL_ART,
  completeUnovaQuest,
  useUnovaQuest,
  type UnovaActMode,
} from '../lib/unovaQuest.js';
import { Button, Sheet } from './ui.js';

interface Props {
  open: boolean;
  mode: UnovaActMode;
  onClose: () => void;
}

const GEN5_ANI = (slug: string) => `https://play.pokemonshowdown.com/sprites/gen5ani/${slug}.gif`;

export function UnovaFarewellSheet({ open, mode, onClose }: Props) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const quest = useUnovaQuest();
  const path = quest.path ?? 'truth';
  const oppIsReshiram = path === 'ideal';
  const oppSlug = oppIsReshiram ? 'reshiram' : 'zekrom';
  const oppDex = oppIsReshiram ? 643 : 644;

  const [phase, setPhase] = useState<'ready' | 'soaring' | 'revealed'>('ready');
  const [captionIdx, setCaptionIdx] = useState(0);
  const [sealShown, setSealShown] = useState(false);
  const [muted, setMuted] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(0);
  const phaseRef = useRef<'ready' | 'soaring' | 'revealed'>('ready');
  phaseRef.current = phase;
  const timersRef = useRef<number[]>([]);
  const keepMusicRef = useRef(false);
  const stopMusicRef = useRef<(() => void) | null>(null);

  const stars = useMemo(
    () =>
      Array.from({ length: 72 }, (_, i) => ({
        x: ((i * 67 + 19) % 100) / 100,
        y: ((i * 29 + 7) % 68) / 100,
        r: 0.7 + (i % 3) * 0.6,
        ph: i * 1.1,
      })),
    [],
  );

  const motes = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => ({
        x: ((i * 43 + 13) % 100) / 100,
        spd: 0.08 + (i % 5) * 0.03,
        sz: 1.5 + (i % 3) * 1.1,
        off: (i * 0.17) % 1,
      })),
    [],
  );

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const resetScene = useCallback(() => {
    clearTimers();
    keepMusicRef.current = false;
    setPhase('ready');
    setCaptionIdx(0);
    setSealShown(false);
    setMuted(false);
    startRef.current = 0;
  }, [clearTimers]);

  useEffect(() => {
    if (!open) {
      clearTimers();
      if (!keepMusicRef.current) stopMusicRef.current?.();
      stopMusicRef.current = null;
      return;
    }
    resetScene();
    stopMusicRef.current = playUnovaTrack('farewell', { keepIfSame: true });
    return () => {
      clearTimers();
      if (!keepMusicRef.current) stopMusicRef.current?.();
      stopMusicRef.current = null;
    };
  }, [open, resetScene, clearTimers]);

  // 60fps Dawn Breach -> Volumetric Sunrise -> Dragon Sky Ascent -> Tao Yin-Yang Seal Canvas!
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
      const h = canvas.clientHeight || 340;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const t = now * 0.001;
      const cur = phaseRef.current;
      const el = cur === 'ready' ? 0 : (now - startRef.current) * 0.001;

      const dawnRaw = Math.max(0, Math.min(1, el / 2.2));
      const panRaw = Math.max(0, Math.min(1, (el - 1.5) / 2.5));
      const pan = panRaw * panRaw * (3 - 2 * panRaw);
      const sealReveal = Math.max(0, Math.min(1, (el - 3.85) / 0.95));

      ctx.save();
      ctx.scale(dpr, dpr);

      // ── 1. Sky Gradient: Deep Twilight Indigo -> Luminous Unova Golden Sunrise -> Radiant Dawn Zenith ──
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      if (dawnRaw < 0.5) {
        sky.addColorStop(0, '#071228');
        sky.addColorStop(0.5, '#19355c');
        sky.addColorStop(1, '#a6623d');
      } else {
        sky.addColorStop(0, '#0c234d');
        sky.addColorStop(0.45, '#1d568a');
        sky.addColorStop(0.82, '#e89d54');
        sky.addColorStop(1, '#fde68a');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // ── 2. Fading Dawn Stars ──
      const starFade = Math.max(0.18, 1 - dawnRaw * 0.55);
      for (const s of stars) {
        const a = starFade * (0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.1 + s.ph)));
        ctx.fillStyle = `rgba(254, 249, 195, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, ((s.y * h + pan * h * 0.35) % h), s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 3. Rising Golden Sun + Volumetric Dawn God-Rays ──
      const sunX = w * 0.5;
      const sunY = h * (0.76 - dawnRaw * 0.28 + pan * 0.28);
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, Math.max(w, h) * (0.45 + dawnRaw * 0.3));
      sunGlow.addColorStop(0, `rgba(255, 251, 235, ${(0.55 + dawnRaw * 0.35).toFixed(2)})`);
      sunGlow.addColorStop(0.28, `rgba(253, 224, 71, ${(0.36 + dawnRaw * 0.24).toFixed(2)})`);
      sunGlow.addColorStop(0.65, `rgba(56, 189, 248, ${(0.12 + dawnRaw * 0.14).toFixed(2)})`);
      sunGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = sunGlow;
      ctx.fillRect(0, 0, w, h);

      // Rotating volumetric sunbeams fanning out from the rising sun!
      ctx.save();
      ctx.translate(sunX, sunY);
      ctx.rotate(t * 0.08);
      for (let r = 0; r < 10; r++) {
        ctx.rotate((Math.PI * 2) / 10);
        const rg = ctx.createLinearGradient(0, 0, w * 0.85, 0);
        rg.addColorStop(0, `rgba(254, 243, 199, ${(0.14 + dawnRaw * 0.12).toFixed(2)})`);
        rg.addColorStop(1, 'transparent');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(w * 0.85, -18);
        ctx.lineTo(w * 0.85, 18);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // ── 4. Drifting Dawn Clouds & Unova Horizon + Shattered Castle Breach Walls (pan smoothly downward!) ──
      const breachY = pan * h * 0.56;
      ctx.save();
      ctx.translate(0, breachY);
      ctx.globalAlpha = Math.max(0.18, 1 - pan * 0.78);

      // Distant emerald Unova hills
      ctx.fillStyle = '#0f2537';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.74);
      ctx.quadraticCurveTo(w * 0.24, h * 0.62, w * 0.5, h * 0.71);
      ctx.quadraticCurveTo(w * 0.78, h * 0.6, w, h * 0.72);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Shattered Stone Breach of N's Castle framing left & right edges!
      ctx.fillStyle = '#0b101d';
      // Left shattered gothic wall
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.16, 0);
      ctx.lineTo(w * 0.12, h * 0.26);
      ctx.lineTo(w * 0.21, h * 0.44);
      ctx.lineTo(w * 0.14, h * 0.66);
      ctx.lineTo(w * 0.26, h * 0.86);
      ctx.lineTo(w * 0.26, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      // Right shattered gothic wall
      ctx.beginPath();
      ctx.moveTo(w, 0);
      ctx.lineTo(w * 0.84, 0);
      ctx.lineTo(w * 0.88, h * 0.24);
      ctx.lineTo(w * 0.79, h * 0.46);
      ctx.lineTo(w * 0.86, h * 0.65);
      ctx.lineTo(w * 0.74, h * 0.86);
      ctx.lineTo(w * 0.74, h);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Stone terrace ledge at bottom of the breach
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, h * 0.82, w, h * 0.22);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.24, h * 0.82);
      ctx.lineTo(w * 0.76, h * 0.82);
      ctx.stroke();
      ctx.restore();

      // ── 5. Rising Luminous Emerald Menger Motes & Golden Fireflies ──
      for (const m of motes) {
        const my = h - (((t * m.spd * h * (cur === 'ready' ? 0.5 : 1.45) + m.off * h) % (h + 24)) - 12);
        const mx = m.x * w + Math.sin(t * 2 + m.off * 14) * 16;
        ctx.fillStyle = m.off > 0.5 ? 'rgba(254, 240, 138, 0.82)' : 'rgba(110, 231, 183, 0.75)';
        ctx.beginPath();
        ctx.arc(mx, my, m.sz, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 6. Dragon Ascent Luminous Trail (1.6s -> 4.2s) ──
      if (cur !== 'ready' && el > 1.5 && el < 4.5) {
        const fp = Math.min(1, (el - 1.5) / 2.3);
        const trailX = w * (0.52 + fp * 0.36);
        const trailY = h * (0.64 - fp * 0.56);
        const trailCol = oppIsReshiram ? '253, 186, 116' : '103, 232, 249';
        for (let k = 0; k < 14; k++) {
          const back = k * 0.045;
          const u = Math.max(0, fp - back);
          const px = w * (0.52 + u * 0.36) + Math.sin(t * 8 + k) * 6;
          const py = h * (0.64 - u * 0.56) + Math.cos(t * 7 + k) * 5;
          ctx.fillStyle = `rgba(${trailCol}, ${((1 - k / 14) * (1 - fp * 0.45) * 0.8).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px, py, 9 - k * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        // Bright burst halo at Dragon tip
        const tipG = ctx.createRadialGradient(trailX, trailY, 2, trailX, trailY, 44);
        tipG.addColorStop(0, 'rgba(255,255,255,0.85)');
        tipG.addColorStop(0.5, `rgba(${trailCol}, 0.35)`);
        tipG.addColorStop(1, 'transparent');
        ctx.fillStyle = tipG;
        ctx.beginPath();
        ctx.arc(trailX, trailY, 44, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 7. Rotating Yin-Yang Tao Dragon Constellation Seal (3.85s+) ──
      if (sealReveal > 0) {
        const cx = w * 0.5;
        const cy = h * 0.43;
        const R = Math.min(w, h) * 0.29 * (0.72 + 0.28 * sealReveal);

        ctx.save();
        ctx.globalAlpha = sealReveal;

        // Deep contrast cosmic backdrop behind the Trio so white Reshiram & dark Zekrom both POP!
        const med = ctx.createRadialGradient(cx, cy, 10, cx, cy, R * 1.25);
        med.addColorStop(0, 'rgba(6, 14, 34, 0.84)');
        med.addColorStop(0.68, 'rgba(13, 35, 68, 0.48)');
        med.addColorStop(1, 'transparent');
        ctx.fillStyle = med;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2);
        ctx.fill();

        // Rotating dual Yin-Yang Tao Rings (Fire-Gold + Bolt-Cyan)
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * 0.3);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
        ctx.beginPath();
        ctx.arc(0, 0, R, Math.PI, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(110, 231, 183, 0.48)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        for (let i = 0; i < 12; i++) {
          const ang = (Math.PI * 2 * i) / 12;
          ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * R, Math.sin(ang) * R, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        ctx.restore();

        // Radiant dawn arrival flash right at 4.15s!
        if (el >= 4.05 && el < 4.78) {
          const fa = Math.max(0, 1 - (el - 4.05) / 0.73);
          ctx.fillStyle = `rgba(255, 251, 235, ${(fa * 0.86).toFixed(2)})`;
          ctx.fillRect(0, 0, w, h);
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [open, stars, motes, oppIsReshiram]);

  const launchFarewell = () => {
    if (phase !== 'ready') return;
    clearTimers();
    startRef.current = performance.now();
    setPhase('soaring');
    setCaptionIdx(1);
    setSealShown(false);
    playG5BattleSfx('awaken');
    feedback('tick');

    const t1 = window.setTimeout(() => {
      setCaptionIdx(2);
      playPokemonCry({ dex: oppDex, english: oppIsReshiram ? 'Reshiram' : 'Zekrom' });
    }, 1750);

    const t2 = window.setTimeout(() => {
      setCaptionIdx(3);
      setSealShown(true);
      playUnovaChime('tao');
      feedback('milestone');
    }, 4150);

    const t3 = window.setTimeout(() => {
      setPhase('revealed');
    }, 5300);

    timersRef.current = [t1, t2, t3];
  };

  const claimLegacy = () => {
    keepMusicRef.current = true;
    if (mode === 'quest') {
      completeUnovaQuest();
      emitEgg('unova');
      feedback('success');
      onClose();
    } else {
      feedback('success');
      onClose();
    }
  };

  const caption =
    captionIdx === 0
      ? fr
        ? '« Vérité et Idéal partagent le même ciel… Tes Pokémon m’ont prouvé que les humains et les Pokémon peuvent s’unir. »'
        : '“Truth and Ideals share the same sky… Your Pokémon proved to me that people and Pokémon belong together.”'
      : captionIdx === 1
        ? fr
          ? '« Un jour, nous nous reverrons. D’ici là… fais de tes rêves une réalité. Adieu ! »'
          : '“Someday, we’ll meet again. Until then… turn your dreams into reality. Farewell!”'
        : captionIdx === 2
          ? fr
            ? '✦ N et son Dragon s’élancent dans les rayons dorés de l’aube d’Unys…'
            : '✦ N and his Dragon soar into the golden rays of Unova’s dawn…'
          : fr
            ? '✦ Les Dragons du Tao saluent ta conviction ! Le thème « Légendes d’Unys » & le C-Gear DS sont à toi !'
            : '✦ The Tao Dragons honor your conviction! “Unova Legends” & the DS C-Gear are now yours!';

  return (
    <Sheet
      open={open}
      onClose={() => {
        clearTimers();
        stopMusicRef.current?.();
        stopMusicRef.current = null;
        onClose();
      }}
      title={fr ? '🐉 Épilogue — Les Adieux de N' : "🐉 Epilogue — N's Farewell"}
    >
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl border-2 border-amber-300/75 bg-[#071228] shadow-[0_0_32px_rgba(251,191,36,0.25)]">
          <canvas ref={canvasRef} className="block h-[335px] w-full sm:h-[380px]" />

          {/* Top OST Tag + Mute Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              if (next) {
                stopMusicRef.current?.();
                stopMusicRef.current = null;
              } else {
                stopMusicRef.current = playUnovaTrack('farewell', { keepIfSame: true });
              }
            }}
            aria-label={muted ? (fr ? 'Activer la musique' : 'Unmute music') : fr ? 'Couper la musique' : 'Mute music'}
            className="absolute left-3 top-2.5 z-20 flex cursor-pointer items-center gap-1.5 rounded bg-black/65 px-2 py-0.5 font-mono text-[10px] font-black tracking-widest text-amber-200 hover:bg-black/85 active:scale-95"
          >
            <span>{muted ? '🔇' : '♪'}</span>
            <span>{fr ? 'Les Adieux de N · Aube d’Unys' : "N's Farewell · Unova Dawn"}</span>
          </button>

          {/* Scene 1 & Early Ascent: N + Animated Dragon on the Shattered Breach */}
          {!sealShown && (
            <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex items-end justify-center gap-2">
              <img
                src="/icons/team-n.png"
                alt="N"
                draggable={false}
                className={`h-44 w-28 object-contain drop-shadow-[0_6px_16px_rgba(16,185,129,0.55)] transition-all duration-[1800ms] ease-in sm:h-48 sm:w-32 ${
                  captionIdx >= 2 ? '-translate-y-28 translate-x-14 scale-75 opacity-0' : 'translate-y-0 opacity-100'
                }`}
              />
              <img
                src={GEN5_ANI(oppSlug)}
                alt={oppIsReshiram ? 'Reshiram' : 'Zekrom'}
                onError={(e) => {
                  e.currentTarget.src = BW_OFFICIAL_ART(oppDex);
                }}
                draggable={false}
                className={`pk-pixel h-36 w-36 object-contain transition-all duration-[1800ms] ease-in sm:h-44 sm:w-44 ${
                  captionIdx >= 2
                    ? '-translate-y-36 translate-x-24 scale-115 opacity-0 drop-shadow-[0_0_24px_rgba(253,224,71,0.95)]'
                    : 'translate-y-0 opacity-100 drop-shadow-[0_0_16px_rgba(253,224,71,0.6)]'
                }`}
              />
            </div>
          )}

          {/* Scene 2 Climax & Scene 3: Tao Trio Constellation Manifestation! */}
          {sealShown && (
            <div className="pointer-events-none absolute inset-x-0 top-6 bottom-16 z-20 flex flex-col items-center justify-center">
              <div className="mb-1.5 rounded-full border border-amber-300/75 bg-slate-950/85 px-3 py-0.5 font-mono text-[10px] font-black tracking-[0.18em] text-amber-200 uppercase shadow-lg">
                ✦ {fr ? 'VÉRITÉ & IDÉAL · HÉRITAGE D’UNYS' : 'TRUTH & IDEALS · UNOVA LEGACY'} ✦
              </div>
              <div className="relative flex items-center justify-center gap-1 sm:gap-4">
                <img
                  src={GEN5_ANI('reshiram')}
                  alt="Reshiram"
                  onError={(e) => {
                    e.currentTarget.src = BW_OFFICIAL_ART(643);
                  }}
                  draggable={false}
                  className="pk-pixel h-28 w-28 object-contain drop-shadow-[0_0_22px_rgba(251,146,60,0.9)] sm:h-36 sm:w-36"
                />
                <img
                  src={GEN5_ANI(oppIsReshiram ? 'kyurem-white' : 'kyurem-black')}
                  alt="Kyurem"
                  onError={(e) => {
                    e.currentTarget.src = BW_OFFICIAL_ART(646);
                  }}
                  draggable={false}
                  className="pk-pixel -mx-2 h-32 w-32 object-contain drop-shadow-[0_0_26px_rgba(56,189,248,0.95)] sm:h-40 sm:w-40"
                />
                <img
                  src={GEN5_ANI('zekrom')}
                  alt="Zekrom"
                  onError={(e) => {
                    e.currentTarget.src = BW_OFFICIAL_ART(644);
                  }}
                  draggable={false}
                  className="pk-pixel h-28 w-28 object-contain drop-shadow-[0_0_22px_rgba(56,189,248,0.9)] sm:h-36 sm:w-36"
                />
              </div>
            </div>
          )}

          {/* Authentic B&W Smoked Dialogue Strip */}
          <div className="bw-dialog absolute inset-x-0 bottom-0 z-20 px-3.5 py-2.5 font-mono text-[11.5px] font-bold leading-snug text-amber-50">
            {captionIdx <= 1 && (
              <span className="mr-1.5 rounded bg-emerald-500 px-1.5 py-0.5 text-[9.5px] font-black text-slate-950">N</span>
            )}
            {caption}
          </div>
        </div>

        {phase === 'ready' ? (
          <Button tone="primary" className="min-h-11 w-full text-sm font-extrabold" onClick={launchFarewell}>
            🐉 {fr ? 'Dire adieu à N sous l’aube d’Unys' : "Bid Farewell to N at Unova's Dawn"}
          </Button>
        ) : phase === 'soaring' ? (
          <p className="text-center font-mono text-[11px] font-bold text-ink-3 animate-pulse">
            ♪ {fr ? 'N s’envole dans le ciel d’Unys…' : 'N soars into the Unova dawn…'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {mode === 'replay' && (
              <Button tone="quiet" className="min-h-10 flex-1 text-xs" onClick={resetScene}>
                ↻ {fr ? 'Revoir les adieux' : 'Replay Farewell'}
              </Button>
            )}
            <Button tone="primary" className="min-h-10 flex-[1.6] text-sm font-extrabold" onClick={claimLegacy}>
              ⬡ {mode === 'quest' ? (fr ? 'Recevoir l’héritage d’Unys' : 'Claim Unova’s Legacy') : fr ? 'Fermer' : 'Close'}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
