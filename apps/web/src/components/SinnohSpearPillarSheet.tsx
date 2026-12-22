/**
 * Epilogue of "Les Chroniques de Sinnoh" — Spear Pillar, Azure Flute & The Hall of Origin (Arceus)!
 *
 * 100% lore-accurate Pokémon Diamond / Pearl / Platinum finale:
 *   1. Scene 1 (Ready): Twilight summit of Mt. Coronet's ancient Spear Pillar columns with the hovering Azure Flute.
 *   2. Scene 2 (Playing — synced to official `azure-flute.mp3`):
 *        - 0.0s -> 1.8s : Golden-cyan harmonic ripples illuminate the 6 ancient marble pillars & part the clouds.
 *        - 1.8s -> 4.3s : 18 crystalline golden steps of the Hall of Origin Stairway materialize upward into the stars
 *                         as the camera ascends above Spear Pillar.
 *        - 4.3s -> 6.0s : Arrival at the celestial Hall of Origin — rotating 18-Plate Creation Wheel unfolds,
 *                         a vertical pillar of light descends, and #493 Arceus appears majestically with its cry!
 *   3. Scene 3 (Revealed): Arceus hovers over the crystal altar; player claims Sinnoh's blessing to unlock the secret theme!
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import { playSinnohTrack } from '../lib/cynthiaAudio.js';
import { feedback } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  DPPT_SPRITE,
  ITEM_SPRITE,
  completeSinnohEpilogue,
  type SinnohEpilogueMode,
} from '../lib/sinnohQuest.js';
import { useEasterEgg } from './EasterEggs.js';
import { Button, Sheet } from './ui.js';

const ARCEUS_FALLBACK_ART =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/493.png';

export function SinnohSpearPillarSheet({
  open,
  mode,
  onClose,
}: {
  open: boolean;
  mode: SinnohEpilogueMode;
  onClose: () => void;
}) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const findEgg = useEasterEgg();

  const [phase, setPhase] = useState<'ready' | 'playing' | 'revealed'>('ready');
  const [captionIdx, setCaptionIdx] = useState(0);
  const [arceusVisible, setArceusVisible] = useState(false);
  const [muted, setMuted] = useState(false);
  const [arceusSrc, setArceusSrc] = useState(() => DPPT_SPRITE(493));

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playStartRef = useRef<number>(0);
  const phaseRef = useRef<'ready' | 'playing' | 'revealed'>('ready');
  phaseRef.current = phase;
  const timersRef = useRef<number[]>([]);
  const keepMusicRef = useRef(false);
  const stopMusicRef = useRef<(() => void) | null>(null);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const resetScene = useCallback(() => {
    clearTimers();
    keepMusicRef.current = false;
    setPhase('ready');
    setCaptionIdx(0);
    setArceusVisible(false);
    setMuted(false);
    playStartRef.current = 0;
  }, [clearTimers]);

  useEffect(() => {
    if (open) {
      resetScene();
      stopMusicRef.current = playSinnohTrack('spear-pillar', { keepIfSame: true });
    } else {
      clearTimers();
      if (!keepMusicRef.current) stopMusicRef.current?.();
      stopMusicRef.current = null;
    }
  }, [open, resetScene, clearTimers]);

  useEffect(() => {
    return () => {
      clearTimers();
      if (!keepMusicRef.current) stopMusicRef.current?.();
      stopMusicRef.current = null;
    };
  }, [clearTimers]);

  const soundAzureFlute = () => {
    if (phase !== 'ready') return;
    clearTimers();
    playStartRef.current = performance.now();
    setPhase('playing');
    setCaptionIdx(1);
    setArceusVisible(false);
    if (!muted) stopMusicRef.current = playSinnohTrack('azure-flute', { loop: false });
    feedback('tick');

    const t1 = window.setTimeout(() => setCaptionIdx(2), 1850);
    const t2 = window.setTimeout(() => {
      setCaptionIdx(3);
      setArceusVisible(true);
      playPokemonCry({ dex: 493, english: 'Arceus' });
      feedback('milestone');
    }, 4550);
    const t3 = window.setTimeout(() => {
      setPhase('revealed');
    }, 5900);
    timersRef.current = [t1, t2, t3];
  };

  const claimBlessing = () => {
    keepMusicRef.current = true;
    if (mode === 'quest') {
      completeSinnohEpilogue();
      onClose();
      window.setTimeout(() => void findEgg('sinnoh'), 180);
    } else {
      feedback('success');
      onClose();
    }
  };

  const stars = useMemo(
    () =>
      Array.from({ length: 84 }, (_, i) => ({
        x: ((i * 67 + 13) % 100) / 100,
        y: ((i * 37 + 7) % 100) / 100,
        r: 0.7 + (i % 3) * 0.65,
        phase: i * 1.13,
      })),
    [],
  );

  const motes = useMemo(
    () =>
      Array.from({ length: 38 }, (_, i) => ({
        x: ((i * 53 + 17) % 100) / 100,
        speed: 0.09 + (i % 5) * 0.03,
        size: 1.4 + (i % 3) * 1.1,
        offset: (i * 0.19) % 1,
      })),
    [],
  );

  // 60fps Spear Pillar -> Crystal Stairway -> Hall of Origin Backdrop & Light Effects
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
      const w = canvas.clientWidth || 360;
      const h = canvas.clientHeight || 360;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const t = now * 0.001;
      const curPhase = phaseRef.current;
      const el = curPhase === 'ready' ? 0 : (now - playStartRef.current) * 0.001;
      const climbRaw = Math.max(0, Math.min(1, (el - 2.0) / 2.4));
      const climb = climbRaw * climbRaw * (3 - 2 * climbRaw);
      const hallReveal = Math.max(0, Math.min(1, (el - 3.9) / 0.95));

      ctx.save();
      ctx.scale(dpr, dpr);

      // ── 1. Sky Gradient: Twilight Mt. Coronet -> Deep Celestial Indigo & Gold Cosmos ──
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#05081a');
      sky.addColorStop(0.48, climb < 0.5 ? '#151f4d' : '#1b1a4d');
      sky.addColorStop(1, climb < 0.5 ? '#26204a' : '#312054');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Celestial golden zenith rays intensifying as we climb
      const zenith = ctx.createRadialGradient(
        w * 0.5,
        h * (0.16 + climb * 0.22),
        14,
        w * 0.5,
        h * (0.24 + climb * 0.2),
        Math.max(w, h) * (0.46 + climb * 0.3),
      );
      zenith.addColorStop(0, `rgba(253, 224, 71, ${(0.18 + climb * 0.24 + hallReveal * 0.14).toFixed(2)})`);
      zenith.addColorStop(0.5, `rgba(99, 102, 241, ${(0.12 + hallReveal * 0.14).toFixed(2)})`);
      zenith.addColorStop(1, 'transparent');
      ctx.fillStyle = zenith;
      ctx.fillRect(0, 0, w, h);

      // ── 2. Twinkling Constellations ──
      for (const s of stars) {
        const sy = ((s.y * h + climb * h * 0.55) % h + h) % h;
        const a = 0.28 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + s.phase));
        ctx.fillStyle = `rgba(254, 249, 195, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 3. Spear Pillar Mountain Horizon & 6 Ancient Marble Columns (softly remain visible at bottom!) ──
      const pillarShiftY = climb * h * 0.42;
      ctx.save();
      ctx.translate(0, pillarShiftY);
      ctx.globalAlpha = Math.max(0.24, 1 - climb * 0.72);

      // Mt. Coronet ridge
      ctx.fillStyle = '#0e1430';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.72);
      ctx.lineTo(w * 0.18, h * 0.6);
      ctx.lineTo(w * 0.36, h * 0.69);
      ctx.lineTo(w * 0.64, h * 0.68);
      ctx.lineTo(w * 0.84, h * 0.58);
      ctx.lineTo(w, h * 0.7);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Spear Pillar stone terrace floor
      const floorG = ctx.createLinearGradient(0, h * 0.74, 0, h);
      floorG.addColorStop(0, '#334155');
      floorG.addColorStop(1, '#0f172a');
      ctx.fillStyle = floorG;
      ctx.fillRect(0, h * 0.75, w, h * 0.26);

      // 6 Ancient Spear Pillar Marble Columns with golden Sinnoh runes
      const colGlow = curPhase === 'ready' ? 0.28 + 0.15 * Math.sin(t * 2.4) : Math.min(1, el / 1.4);
      const colSpecs = [
        { x: w * 0.08, top: h * 0.24, cw: 24 },
        { x: w * 0.19, top: h * 0.33, cw: 20 },
        { x: w * 0.29, top: h * 0.43, cw: 16 },
        { x: w * 0.71, top: h * 0.43, cw: 16 },
        { x: w * 0.81, top: h * 0.33, cw: 20 },
        { x: w * 0.92, top: h * 0.24, cw: 24 },
      ];
      for (const c of colSpecs) {
        const ch = h * 0.83 - c.top;
        const cg = ctx.createLinearGradient(c.x - c.cw / 2, c.top, c.x + c.cw / 2, c.top);
        cg.addColorStop(0, '#94a3b8');
        cg.addColorStop(0.45, '#e2e8f0');
        cg.addColorStop(1, '#475569');
        ctx.fillStyle = cg;
        ctx.fillRect(c.x - c.cw / 2, c.top, c.cw, ch);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(c.x - c.cw * 0.68, c.top, c.cw * 1.36, 8);
        ctx.fillRect(c.x - c.cw * 0.68, c.top + ch - 8, c.cw * 1.36, 10);
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.25 + colGlow * 0.72).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(c.x, c.top + 14);
        ctx.lineTo(c.x, c.top + ch - 14);
        ctx.stroke();
      }

      // Sacred Flute Altar Seal on Spear Pillar ground
      const altarY = h * 0.83;
      ctx.strokeStyle = `rgba(125, 211, 252, ${(0.55 + colGlow * 0.4).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, altarY, 56, 18, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.45 + colGlow * 0.5).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, altarY, 34, 11, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Harmonic ripples expanding from the Azure Flute (0.0s -> 2.8s)
      if (curPhase !== 'ready' && el < 3.0) {
        for (let r = 0; r < 4; r++) {
          const rp = (el * 0.8 + r * 0.25) % 1;
          const rad = 18 + rp * Math.min(w, h) * 0.54;
          ctx.strokeStyle =
            r % 2 === 0
              ? `rgba(125, 211, 252, ${((1 - rp) * 0.85).toFixed(2)})`
              : `rgba(253, 224, 71, ${((1 - rp) * 0.85).toFixed(2)})`;
          ctx.lineWidth = 2.6 * (1 - rp * 0.5);
          ctx.beginPath();
          ctx.ellipse(w * 0.5, h * 0.62, rad, rad * 0.42, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();

      // ── 4. Translucent Golden-Crystal Stairway of Light (1.3s -> 4.5s+) ──
      if (curPhase !== 'ready' && el > 1.25) {
        const totalSteps = 18;
        const revealedSteps = Math.min(totalSteps, Math.floor((el - 1.25) / 0.12));
        const stairAlpha = Math.max(0.32, 1 - hallReveal * 0.5);
        ctx.save();
        for (let s = 0; s < revealedSteps; s++) {
          const u = s / totalSteps;
          const sy = h * (0.86 - u * 0.72) + climb * h * 0.3;
          if (sy > h + 24 || sy < -20) continue;
          const stepW = (132 - u * 62) * (0.88 + 0.12 * Math.sin(t * 3 + s * 0.4));
          const stepH = 7 - u * 2.1;
          const stepAppear = Math.min(1, (el - (1.25 + s * 0.12)) / 0.22);
          ctx.save();
          ctx.globalAlpha = stairAlpha * stepAppear;
          const sg = ctx.createLinearGradient(w * 0.5 - stepW / 2, sy, w * 0.5 + stepW / 2, sy);
          sg.addColorStop(0, 'rgba(125, 211, 252, 0.28)');
          sg.addColorStop(0.5, 'rgba(254, 249, 195, 0.92)');
          sg.addColorStop(1, 'rgba(125, 211, 252, 0.28)');
          ctx.fillStyle = sg;
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(w * 0.5 - stepW / 2, sy, stepW, stepH, 3);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      // ── 5. Rising Luminous Starlight Motes ──
      if (curPhase !== 'ready') {
        for (const m of motes) {
          const my = h - (((t * m.speed * h + m.offset * h) % (h + 30)) - 15);
          const mx = m.x * w + Math.sin(t * 1.8 + m.offset * 12) * 14;
          ctx.fillStyle = 'rgba(254, 243, 199, 0.75)';
          ctx.beginPath();
          ctx.arc(mx, my, m.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // ── 6. Hall of Origin Crystalline Sanctuary + Pillar of Light + Rotating 18-Plate Wheel ──
      if (hallReveal > 0) {
        const centerX = w * 0.5;
        const centerY = h * 0.42;
        ctx.save();
        ctx.globalAlpha = hallReveal;

        // Vertical celestial beam of light descending from the heavens
        const beamW = 92 * hallReveal;
        const beamG = ctx.createLinearGradient(centerX - beamW, 0, centerX + beamW, 0);
        beamG.addColorStop(0, 'transparent');
        beamG.addColorStop(0.5, 'rgba(253, 224, 71, 0.22)');
        beamG.addColorStop(1, 'transparent');
        ctx.fillStyle = beamG;
        ctx.fillRect(centerX - beamW, 0, beamW * 2, h * 0.72);

        // Crystalline Hall of Origin suspended altar disc
        const discY = h * 0.65;
        const discG = ctx.createRadialGradient(centerX, discY, 10, centerX, discY, 124);
        discG.addColorStop(0, 'rgba(254, 249, 195, 0.45)');
        discG.addColorStop(0.55, 'rgba(125, 211, 252, 0.26)');
        discG.addColorStop(1, 'rgba(251, 191, 36, 0.04)');
        ctx.fillStyle = discG;
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(centerX, discY, 118 * hallReveal, 26 * hallReveal, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Deep cosmic contrast medallion directly behind Arceus so its white-and-gold body POPS crisply!
        const wheelR = Math.min(w, h) * 0.28 * (0.72 + 0.28 * hallReveal);
        const haloBg = ctx.createRadialGradient(centerX, centerY, 10, centerX, centerY, wheelR * 1.15);
        haloBg.addColorStop(0, 'rgba(15, 23, 62, 0.82)');
        haloBg.addColorStop(0.65, 'rgba(49, 36, 107, 0.45)');
        haloBg.addColorStop(1, 'transparent');
        ctx.fillStyle = haloBg;
        ctx.beginPath();
        ctx.arc(centerX, centerY, wheelR * 1.15, 0, Math.PI * 2);
        ctx.fill();

        // Rotating 18-Plate Creation Wheel Halo!
        ctx.save();
        ctx.translate(centerX, centerY);
        ctx.rotate(t * 0.24);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.5)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, wheelR * 0.78, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 18; i++) {
          const ang = (Math.PI * 2 * i) / 18;
          ctx.fillStyle = i % 3 === 0 ? '#fde047' : i % 3 === 1 ? '#7dd3fc' : '#f9a8d4';
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * wheelR, Math.sin(ang) * wheelR, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        ctx.restore();

        // Celestial golden arrival flash right when Arceus manifests (4.55s -> 5.2s)
        if (el >= 4.55 && el < 5.25) {
          const fa = Math.max(0, 1 - (el - 4.55) / 0.7);
          ctx.fillStyle = `rgba(255, 251, 235, ${(fa * 0.85).toFixed(2)})`;
          ctx.fillRect(0, 0, w, h);
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [open, stars, motes]);

  const caption =
    captionIdx === 0
      ? fr
        ? 'Colonnes Lances · Sommet du Mont Couronné. La Flûte Azur confiée par Cynthia résonne entre tes mains…'
        : 'Spear Pillar · Summit of Mt. Coronet. The Azure Flute entrusted by Cynthia hums in your hands…'
      : captionIdx === 1
        ? fr
          ? '♪ Une mélodie céleste s’élève entre les Colonnes Lances… Les cieux s’écartent !'
          : '♪ A celestial melody echoes across Spear Pillar… The heavens part!'
        : captionIdx === 2
          ? fr
            ? '✦ L’Escalier de Cristal vers la Salle Originelle se matérialise dans les étoiles…'
            : '✦ The Crystalline Stairway to the Hall of Origin materializes into the stars…'
          : fr
            ? '✦ Arceus, Créateur de Sinnoh, descend au sommet des Colonnes Lances et reconnaît ton voyage !'
            : '✦ Arceus, Creator of Sinnoh, descends above Spear Pillar and honors your journey!';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={fr ? 'Épilogue — Colonnes Lances & Salle Originelle' : 'Epilogue — Spear Pillar & Hall of Origin'}
    >
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl border-2 border-amber-300/80 bg-[#05081a] shadow-[0_0_32px_rgba(251,191,36,0.28)]">
          <canvas ref={canvasRef} className="block h-[340px] w-full sm:h-[395px]" />

          {/* Top OST Mute Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              if (next) {
                stopMusicRef.current?.();
                stopMusicRef.current = null;
              } else {
                stopMusicRef.current = playSinnohTrack(phase === 'ready' ? 'spear-pillar' : 'azure-flute', {
                  loop: phase === 'ready',
                  keepIfSame: true,
                });
              }
            }}
            aria-label={muted ? (fr ? 'Activer la musique' : 'Unmute music') : fr ? 'Couper la musique' : 'Mute music'}
            className="absolute left-3 top-2.5 z-20 flex cursor-pointer items-center gap-1.5 rounded bg-black/65 px-2 py-0.5 font-mono text-[10px] font-black tracking-widest text-amber-200 hover:bg-black/85 active:scale-95"
          >
            <span>{muted ? '🔇' : '♪'}</span>
            <span>{phase === 'ready' ? (fr ? 'Colonnes Lances' : 'Spear Pillar') : fr ? 'Flûte Azur' : 'Azure Flute'}</span>
          </button>

          {/* Hovering Official Azure Flute Sprite on Spear Pillar before ascension */}
          {!arceusVisible && captionIdx <= 1 && (
            <div className="pointer-events-none absolute inset-x-0 top-[54%] flex -translate-y-1/2 justify-center">
              <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-sky-300/20 shadow-[0_0_28px_rgba(125,211,252,0.75)]">
                <img
                  src={ITEM_SPRITE('azure-flute')}
                  alt={fr ? 'Flûte Azur' : 'Azure Flute'}
                  className="pk-pixel h-12 w-12 animate-bounce object-contain drop-shadow-[0_0_12px_rgba(253,224,71,0.9)]"
                  draggable={false}
                />
              </div>
            </div>
          )}

          {/* Guaranteed High-Contrast Celestial Manifestation of ARCEUS + Creation Trio Echoes! */}
          {arceusVisible && (
            <div className="pointer-events-none absolute inset-x-0 top-4 bottom-16 flex flex-col items-center justify-center">
              <div className="mb-1 rounded-full border border-amber-300/70 bg-slate-950/85 px-3 py-0.5 font-mono text-[10px] font-black tracking-[0.18em] text-amber-200 uppercase shadow-lg">
                ✦ {fr ? 'ARCEUS · SALLE ORIGINELLE' : 'ARCEUS · HALL OF ORIGIN'} ✦
              </div>
              <div className="relative flex items-center justify-center gap-2 sm:gap-5">
                <img
                  src={DPPT_SPRITE(483)}
                  alt="Dialga"
                  className="pk-pixel h-16 w-16 object-contain opacity-65 drop-shadow-[0_0_14px_rgba(56,189,248,0.8)] sm:h-20 sm:w-20"
                  draggable={false}
                />
                <img
                  src={arceusSrc}
                  alt="Arceus"
                  onError={() => {
                    if (arceusSrc !== ARCEUS_FALLBACK_ART) setArceusSrc(ARCEUS_FALLBACK_ART);
                  }}
                  className="pk-pixel relative h-40 w-40 object-contain drop-shadow-[0_0_28px_rgba(253,224,71,0.95)] transition-transform duration-700 sm:h-48 sm:w-48"
                  draggable={false}
                />
                <img
                  src={DPPT_SPRITE(484)}
                  alt="Palkia"
                  className="pk-pixel h-16 w-16 object-contain opacity-65 drop-shadow-[0_0_14px_rgba(244,114,182,0.8)] sm:h-20 sm:w-20"
                  draggable={false}
                />
              </div>
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border border-amber-300/45 bg-slate-950/88 px-3.5 py-2.5 text-center backdrop-blur-md">
            <p className="text-xs font-bold leading-snug text-amber-100">{caption}</p>
          </div>
        </div>

        {phase === 'ready' ? (
          <Button tone="primary" className="min-h-11 w-full text-sm font-extrabold" onClick={soundAzureFlute}>
            <img src={ITEM_SPRITE('azure-flute')} alt="" className="pk-pixel h-5 w-5 object-contain" />
            <span>{fr ? 'Jouer la Flûte Azur aux Colonnes Lances' : 'Sound the Azure Flute at Spear Pillar'}</span>
          </Button>
        ) : phase === 'playing' ? (
          <p className="text-center font-mono text-[11px] font-bold text-ink-3 animate-pulse">
            ♪ {fr ? 'Ascension vers la Salle Originelle en cours…' : 'Ascending to the Hall of Origin…'}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {mode === 'replay' && (
              <Button tone="quiet" className="min-h-10 flex-1 text-xs" onClick={resetScene}>
                ↻ {fr ? 'Revoir l’ascension' : 'Replay Ascension'}
              </Button>
            )}
            <Button tone="primary" className="min-h-10 flex-[1.5] text-sm font-extrabold" onClick={claimBlessing}>
              <span>
                ✦ {mode === 'quest' ? (fr ? 'Recevoir la bénédiction de Sinnoh' : 'Receive Sinnoh’s Blessing') : fr ? 'Fermer' : 'Close'}
              </span>
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
