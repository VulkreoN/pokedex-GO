/**
 * Gen 4 Sinnoh Legends (`sinnoh`) living Canvas atmosphere, mirrored legendary echo artworks,
 * iconic DS Platinum Zone Entry Plate & collapsible Pokémontre!
 *
 * Performance-engineered for locked 120fps scrolling on Retina macOS & mobile:
 * - Soft atmospheric backdrop rendered at 0.75× CSS resolution (max 1280px wide) & ~28fps (`FRAME_MS = 34`)
 *   — cuts Retina GPU fillrate by >65% with identical silky ambient softness!
 * - Zero `ctx.shadowBlur`, zero per-particle `save/restore`, zero per-particle gradient allocations,
 *   auto-pauses during active scroll (140ms) & when tab is hidden, single static frame under `prefers-reduced-motion`.
 * - Viewport-flank-aware composition: landmarks, beams, gears, islands, pillars & aura cores frame BOTH sides
 *   of the centered page content so every sub-theme is unmistakably epic on desktop & mobile alike!
 *
 * 5 Monumental Gen 4 Platinum Worlds (0% AI-generated images):
 *   1. creation   : Spear Pillar marble columns on both flanks, Dialga interlocking time-gears (left),
 *                   Palkia tilted 3D space armillary rings (right), Arceus 18-Plate Creation Wheel & golden shafts
 *                   (+ translucent Hall of Origin Crystal Stairway in Dark!)
 *   2. distortion : Light = Inverted Escher obsidian islands, upward crimson/violet waterfalls on both flanks & rift tears
 *                   Dark  = Pure pitch-black OLED abyss with ONLY Giratina's sculpted golden crown & solid crimson eyes!
 *   3. eclipse    : Light = Cresselia 3-layer rose/jade/gold Lunar Aurora curtains, Full Moon, crescent runes & drifting feathers
 *                   Dark  = Darkrai Total Crimson/Ice Eclipse corona, Dark Void expanding rings & inward shadow vortex
 *   4. aura       : Light = Lucario Iron Island pulsing Aura Sphere core, hex steel conduits & rising cobalt aura waves
 *                   Dark  = Champion Cynthia & Garchomp Sinnoh League Hall spotlights, twin pillars, 8-star Crest & triple Dragon Claw slashes
 *   5. lakes      : Pure 3 Lakes (Uxie · Mesprit · Azelf) — tri-color psychic aurora, twin Lake Cavern shore arches,
 *                   crystalline mirror water reflections & 3 orbiting Lake Guardian orbs casting concentric ripples!
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { playSinnohFlute } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import { DPPT_SPRITE } from '../lib/sinnohQuest.js';
import {
  SINNOH_POLE_META,
  resolveSinnohPole,
  useSinnohPolePref,
  useTeam,
  type SinnohPole,
} from '../lib/team.js';
import { useTheme } from '../lib/theme.js';
import { PoketchWidget } from './PoketchWidget.js';

const OFFICIAL_ART = (dex: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${dex}.png`;

/** Mirrored bottom-left Gen 4 partner legend pairing with the main bottom-right artwork on `body::before`. */
const PARTNER_ART: Record<SinnohPole, { light: number; dark: number }> = {
  creation: { light: 484, dark: 483 }, // Palkia (Light) / Dialga (Dark) flanking Dialga / Arceus
  distortion: { light: 442, dark: 442 }, // Spiritomb haunting opposite Giratina (Light only)
  eclipse: { light: 491, dark: 488 }, // Darkrai <-> Cresselia lunar duality
  aura: { light: 447, dark: 445 }, // Riolu flanking Lucario (Light) / Garchomp flanking Cynthia (Dark)
  lakes: { light: 481, dark: 482 }, // Mesprit flanking Azelf (Light) / Azelf flanking Uxie (Dark)
};

/** 18 elemental Plate colors for Arceus's Creation Astrolabe Wheel. */
const PLATE_COLORS = [
  '#f87171', '#60a5fa', '#fbbf24', '#4ade80', '#38bdf8', '#fb923c',
  '#a855f7', '#d97706', '#93c5fd', '#f472b6', '#a3e635', '#eab308',
  '#818cf8', '#6366f1', '#94a3b8', '#cbd5e1', '#f9a8d4', '#fef08a',
] as const;

interface SeedParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  size: number;
  phase: number;
}

interface EscherIsland {
  x: number;
  y: number;
  z: number;
  size: number;
  invert: boolean;
  yaw: number;
  pitch: number;
  vYaw: number;
  bobAmp: number;
  bobPhase: number;
}

function makeSeedParticles(count: number): SeedParticle[] {
  const arr: SeedParticle[] = [];
  let s = 4871337;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    arr.push({
      x: rnd(),
      y: rnd(),
      z: 0.42 + rnd() * 0.58,
      vy: 0.015 + rnd() * 0.036,
      size: 2.4 + rnd() * 4.4,
      phase: rnd() * Math.PI * 2,
    });
  }
  return arr;
}

const PARTICLES = makeSeedParticles(34);

const ESCHER_ISLANDS: readonly EscherIsland[] = [
  { x: 0.09, y: 0.24, z: 0.9, size: 46, invert: true, yaw: 0.4, pitch: 0.46, vYaw: 0.16, bobAmp: 11, bobPhase: 0.3 },
  { x: 0.9, y: 0.22, z: 0.95, size: 50, invert: true, yaw: -0.6, pitch: 0.42, vYaw: -0.14, bobAmp: 12, bobPhase: 1.7 },
  { x: 0.14, y: 0.62, z: 0.74, size: 36, invert: false, yaw: 1.1, pitch: -0.4, vYaw: 0.22, bobAmp: 9, bobPhase: 2.9 },
  { x: 0.86, y: 0.6, z: 0.8, size: 40, invert: false, yaw: -1.2, pitch: -0.36, vYaw: -0.19, bobAmp: 10, bobPhase: 4.1 },
  { x: 0.52, y: 0.14, z: 0.58, size: 28, invert: true, yaw: 0.2, pitch: 0.52, vYaw: 0.24, bobAmp: 7, bobPhase: 5.2 },
  { x: 0.06, y: 0.44, z: 0.6, size: 26, invert: true, yaw: 0.9, pitch: 0.34, vYaw: -0.21, bobAmp: 10, bobPhase: 0.9 },
  { x: 0.94, y: 0.42, z: 0.6, size: 28, invert: true, yaw: -0.8, pitch: 0.36, vYaw: 0.2, bobAmp: 9, bobPhase: 3.4 },
];

const WATERFALL_X = [0.05, 0.15, 0.46, 0.84, 0.94] as const;

/* ── 5 Monumental Flank-Aware Pole Canvas Renderers (Zero shadowBlur, flat loops) ── */

function drawCreationWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  const alphaBoost = dark ? 1 : 0.82;

  // 1. Volumetric Celestial Spear Pillar Light Shafts descending across flanks & zenith
  for (let i = 0; i < 3; i++) {
    const bx = w * (0.12 + i * 0.38) + Math.sin(t * 0.22 + i * 2.1) * 26 + px * 12;
    const bw = Math.min(240, w * 0.24);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw * 0.42, h * 0.92);
    if (i === 1) {
      grad.addColorStop(0, dark ? 'rgba(253,224,71,0.18)' : 'rgba(217,119,6,0.14)');
      grad.addColorStop(0.52, dark ? 'rgba(232,121,249,0.08)' : 'rgba(192,38,211,0.06)');
    } else if (i === 0) {
      grad.addColorStop(0, dark ? 'rgba(96,165,250,0.22)' : 'rgba(37,99,235,0.15)');
      grad.addColorStop(0.55, dark ? 'rgba(56,189,248,0.07)' : 'rgba(56,189,248,0.05)');
    } else {
      grad.addColorStop(0, dark ? 'rgba(232,121,249,0.2)' : 'rgba(192,38,211,0.14)');
      grad.addColorStop(0.55, dark ? 'rgba(251,191,36,0.07)' : 'rgba(217,119,6,0.05)');
    }
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.36, -10);
    ctx.lineTo(bx + bw * 0.36, -10);
    ctx.lineTo(bx + bw * 0.92, h * 0.94);
    ctx.lineTo(bx - bw * 0.16, h * 0.94);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Monumental Spear Pillar Ancient Marble Columns framing BOTH viewport flanks with glowing golden runes!
  const cols = [
    { x: 0.035, ch: 0.66, cw: 30, broken: false },
    { x: 0.105, ch: 0.42, cw: 22, broken: true },
    { x: 0.895, ch: 0.44, cw: 22, broken: true },
    { x: 0.965, ch: 0.68, cw: 30, broken: false },
  ];
  const runeGlow = 0.24 + 0.18 * Math.sin(t * 1.4);
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i]!;
    const cx = w * c.x + px * (i < 2 ? 7 : 10);
    const cw = Math.min(c.cw, w * 0.03);
    const ch = h * c.ch;
    const cy = h - ch;
    ctx.fillStyle = dark ? 'rgba(30,48,88,0.22)' : 'rgba(30,58,138,0.085)';
    ctx.strokeStyle = dark ? 'rgba(147,197,253,0.24)' : 'rgba(37,99,235,0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - cw / 2, h + 12);
    ctx.lineTo(cx - cw / 2, cy);
    if (c.broken) {
      ctx.lineTo(cx - cw * 0.1, cy - 10);
      ctx.lineTo(cx + cw * 0.2, cy + 5);
      ctx.lineTo(cx + cw / 2, cy - 4);
    } else {
      ctx.lineTo(cx + cw / 2, cy);
    }
    ctx.lineTo(cx + cw / 2, h + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (!c.broken) {
      ctx.fillRect(cx - cw * 0.78, cy - 7, cw * 1.56, 7);
      ctx.strokeRect(cx - cw * 0.78, cy - 7, cw * 1.56, 7);
    }
    // Glowing vertical golden Sinnoh rune inlay running down each pillar
    ctx.strokeStyle = dark ? `rgba(253,224,71,${runeGlow.toFixed(2)})` : `rgba(217,119,6,${(runeGlow * 0.85).toFixed(2)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 16);
    ctx.lineTo(cx, h - 16);
    ctx.stroke();
  }

  // 3. Left Flank Hero: Dialga Interlocking Twin Temporal Clockwork Gears (Sapphire & Gold!)
  const gx = Math.max(76, w * 0.1) + px * 15;
  const gy = h * 0.34 + py * 10;
  const gR = Math.min(w * 0.15, h * 0.2, 140);
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(t * 0.1);
  ctx.strokeStyle = dark ? 'rgba(96,165,250,0.34)' : 'rgba(37,99,235,0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, gR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, gR * 0.7, 0, Math.PI * 2);
  ctx.stroke();
  // Gear teeth & Roman clock ticks
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * gR * 0.7, Math.sin(a) * gR * 0.7);
    ctx.lineTo(Math.cos(a) * gR * 1.12, Math.sin(a) * gR * 1.12);
  }
  ctx.stroke();
  // Inner counter-rotating golden escapement gear
  ctx.rotate(-t * 0.28);
  ctx.strokeStyle = dark ? 'rgba(253,224,71,0.3)' : 'rgba(217,119,6,0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, gR * 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4. Right Flank Hero: Palkia Tilted 3D Spatial Armillary Rings + Orbiting Pearl Moons!
  const rx = w - Math.max(78, w * 0.1) + px * 18;
  const ry = h * 0.33 + py * 9;
  const rR = Math.min(w * 0.15, h * 0.19, 136);
  ctx.save();
  ctx.translate(rx, ry);
  for (let ring = 0; ring < 3; ring++) {
    ctx.save();
    ctx.rotate(ring * 0.92 + t * (ring % 2 === 0 ? 0.16 : -0.12));
    ctx.strokeStyle =
      ring === 1
        ? dark ? 'rgba(244,114,182,0.34)' : 'rgba(192,38,211,0.25)'
        : dark ? 'rgba(232,121,249,0.26)' : 'rgba(162,28,175,0.2)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, rR, rR * (0.34 + ring * 0.18), 0, 0, Math.PI * 2);
    ctx.stroke();
    const oa = t * (0.64 + ring * 0.22) + ring * 2.1;
    ctx.fillStyle = dark ? 'rgba(253,242,248,0.72)' : 'rgba(219,39,119,0.52)';
    ctx.beginPath();
    ctx.arc(Math.cos(oa) * rR, Math.sin(oa) * rR * (0.34 + ring * 0.18), 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 5. Center-Top Hero: Arceus Golden Creation Astrolabe & 18 Elemental Plate Gems!
  const ax = w * 0.5 + px * 9;
  const ay = Math.min(h * 0.24, 212) + py * 8;
  const aR = Math.min(w * 0.28, h * 0.22, 180);
  ctx.save();
  ctx.translate(ax, ay);
  ctx.fillStyle = dark ? 'rgba(253,224,71,0.08)' : 'rgba(217,119,6,0.06)';
  ctx.beginPath();
  ctx.arc(0, 0, aR * 1.24, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(t * 0.075);
  ctx.strokeStyle = dark ? 'rgba(251,191,36,0.34)' : 'rgba(217,119,6,0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, aR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = i % 2 === 0 ? aR * 1.08 : aR * 0.25;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = dark ? 'rgba(251,191,36,0.09)' : 'rgba(217,119,6,0.06)';
  ctx.fill();
  ctx.strokeStyle = dark ? 'rgba(253,224,71,0.32)' : 'rgba(217,119,6,0.24)';
  ctx.stroke();

  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    ctx.fillStyle = PLATE_COLORS[i]!;
    ctx.globalAlpha = dark ? 0.64 : 0.48;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * aR * 1.12, Math.sin(a) * aR * 1.12, 3.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 6. Dark Mode Signature: Translucent Golden Crystal Stairway of the Hall of Origin ascending at bottom center!
  if (dark) {
    for (let s = 0; s < 8; s++) {
      const u = s / 8;
      const sy = h * (0.94 - u * 0.28);
      const sw = (150 - u * 66) * (0.94 + 0.06 * Math.sin(t * 2 + s));
      ctx.fillStyle = `rgba(253,224,71,${(0.11 - u * 0.07).toFixed(3)})`;
      ctx.strokeStyle = `rgba(147,197,253,${(0.18 - u * 0.11).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.fillRect(w * 0.5 - sw / 2, sy, sw, 4.5);
      ctx.strokeRect(w * 0.5 - sw / 2, sy, sw, 4.5);
    }
  }

  // 7. Rising diamond/gold Spear Pillar stardust (flat loop)
  const dustCols = dark
    ? ['#60a5fa', '#e879f9', '#fde047', '#f8fafc']
    : ['#2563eb', '#c026d3', '#d97706', '#0284c7'];
  for (let i = 0; i < 26; i++) {
    const p = PARTICLES[i]!;
    const y = ((p.y - t * p.vy * 0.36) % 1 + 1) % 1;
    const x = ((p.x + Math.sin(t * 0.4 + p.phase) * 0.024) % 1 + 1) % 1;
    const sx = x * w + px * 20 * p.z;
    const sy = y * h + py * 12 * p.z;
    const sz = p.size * 0.72 * p.z;
    ctx.globalAlpha = (0.28 + 0.28 * Math.abs(Math.sin(t * 1.4 + p.phase))) * alphaBoost;
    ctx.fillStyle = dustCols[i % dustCols.length]!;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sz);
    ctx.lineTo(sx + sz * 0.7, sy);
    ctx.lineTo(sx, sy + sz);
    ctx.lineTo(sx - sz * 0.7, sy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Dark Distortion: Pure pitch-black OLED void with ONLY Giratina's sculpted golden crown & solid glowing red eyes! */
function drawGiratinaAbyss(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  px: number,
  py: number,
) {
  const cx = w * 0.5 + px * 10;
  const cy = h * 0.46 + Math.sin(t * 0.8) * 3.5 + py * 8;
  const s = Math.min(w * 0.42, h * 0.4, 295);
  const pulse = 0.86 + 0.14 * Math.sin(t * 1.15);

  // Occasional slow menacing blink (~260ms every 11s)
  const blinkPhase = (t + 3.5) % 11;
  const blinkClose = blinkPhase < 0.26 ? Math.sin((blinkPhase / 0.26) * Math.PI) : 0;

  ctx.save();
  ctx.translate(cx, cy);

  for (const side of [-1, 1] as const) {
    // Outer sweeping golden blade-horn emerging cleanly from pitch black
    const outerGrad = ctx.createLinearGradient(side * s * 0.34, s * 0.08, side * s * 0.98, -s * 0.92);
    outerGrad.addColorStop(0, `rgba(234, 146, 22, ${0.86 * pulse})`);
    outerGrad.addColorStop(0.45, 'rgba(154, 84, 14, 0.58)');
    outerGrad.addColorStop(0.82, 'rgba(48, 22, 4, 0.2)');
    outerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.moveTo(side * s * 0.52, s * 0.14);
    ctx.quadraticCurveTo(side * s * 0.78, -s * 0.26, side * s * 0.98, -s * 0.94);
    ctx.quadraticCurveTo(side * s * 0.68, -s * 0.66, side * s * 0.52, -s * 0.52);
    ctx.lineTo(side * s * 0.42, -s * 0.12);
    ctx.closePath();
    ctx.fill();

    // Inner twin crown spike rising above the brow
    const innerGrad = ctx.createLinearGradient(side * s * 0.26, -s * 0.16, side * s * 0.46, -s * 0.88);
    innerGrad.addColorStop(0, `rgba(245, 162, 26, ${0.84 * pulse})`);
    innerGrad.addColorStop(0.55, 'rgba(148, 82, 14, 0.48)');
    innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = innerGrad;
    ctx.beginPath();
    ctx.moveTo(side * s * 0.18, -s * 0.16);
    ctx.quadraticCurveTo(side * s * 0.38, -s * 0.5, side * s * 0.45, -s * 0.88);
    ctx.quadraticCurveTo(side * s * 0.55, -s * 0.52, side * s * 0.58, -s * 0.22);
    ctx.closePath();
    ctx.fill();

    // Sculpted golden brow & pointed chin V-frame
    const rimGrad = ctx.createRadialGradient(
      side * s * 0.26,
      -s * 0.04,
      s * 0.04,
      side * s * 0.34,
      s * 0.08,
      s * 0.62,
    );
    rimGrad.addColorStop(0, `rgba(251, 174, 24, ${0.9 * pulse})`);
    rimGrad.addColorStop(0.45, `rgba(186, 98, 16, ${0.78 * pulse})`);
    rimGrad.addColorStop(0.85, 'rgba(84, 40, 8, 0.48)');
    rimGrad.addColorStop(1, 'rgba(18, 8, 2, 0.12)');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.2);
    ctx.lineTo(side * s * 0.54, -s * 0.3);
    ctx.lineTo(side * s * 0.66, -s * 0.12);
    ctx.lineTo(side * s * 0.52, s * 0.18);
    ctx.lineTo(side * s * 0.22, s * 0.3);
    ctx.lineTo(0, s * 0.5);
    ctx.closePath();
    ctx.fill();

    // Pitch-black eye socket cutout
    ctx.fillStyle = '#020203';
    ctx.beginPath();
    ctx.moveTo(side * s * 0.07, -s * 0.08);
    ctx.lineTo(side * s * 0.42, -s * 0.21);
    ctx.lineTo(side * s * 0.36, s * 0.08);
    ctx.lineTo(side * s * 0.08, s * 0.2);
    ctx.closePath();
    ctx.fill();

    // Crisp metallic gold bevel edge highlight
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.38 * pulse})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(side * s * 0.44, -s * 0.23);
    ctx.lineTo(side * s * 0.51, s * 0.17);
    ctx.lineTo(side * s * 0.21, s * 0.29);
    ctx.lineTo(0, s * 0.49);
    ctx.stroke();

    // Pure Glowing Solid Red Dragon Eyes (NO pupils — pure crimson!)
    const ex = side * s * 0.265;
    const ey = -s * 0.055;
    const eyScale = Math.max(0.06, 1 - blinkClose * 0.94);

    ctx.fillStyle = `rgba(220, 38, 38, ${0.22 * pulse * eyScale})`;
    ctx.beginPath();
    ctx.ellipse(ex, ey, s * 0.19, s * 0.11 * eyScale, side * -0.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(239, 68, 68, ${0.38 * pulse * eyScale})`;
    ctx.beginPath();
    ctx.ellipse(ex, ey, s * 0.13, s * 0.065 * eyScale, side * -0.28, 0, Math.PI * 2);
    ctx.fill();

    const eyeFill = ctx.createRadialGradient(ex, ey, 0, ex, ey, s * 0.11);
    eyeFill.addColorStop(0, '#ff5c66');
    eyeFill.addColorStop(0.55, '#ef4444');
    eyeFill.addColorStop(1, '#b91c1c');
    ctx.fillStyle = eyeFill;
    ctx.beginPath();
    ctx.moveTo(ex + side * s * 0.108, ey - s * 0.06 * eyScale);
    ctx.quadraticCurveTo(ex + side * s * 0.02, ey - s * 0.024 * eyScale, ex - side * s * 0.104, ey + s * 0.024 * eyScale);
    ctx.quadraticCurveTo(ex - side * s * 0.01, ey + s * 0.066 * eyScale, ex + side * s * 0.108, ey - s * 0.06 * eyScale);
    ctx.closePath();
    ctx.fill();
  }

  // Central golden nose-bridge crest
  const beakGrad = ctx.createLinearGradient(0, -s * 0.24, 0, s * 0.25);
  beakGrad.addColorStop(0, `rgba(176, 94, 14, ${0.84 * pulse})`);
  beakGrad.addColorStop(0.5, `rgba(251, 174, 24, ${0.95 * pulse})`);
  beakGrad.addColorStop(1, 'rgba(120, 52, 8, 0.88)');
  ctx.fillStyle = beakGrad;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.24);
  ctx.quadraticCurveTo(s * 0.118, -s * 0.04, 0, s * 0.25);
  ctx.quadraticCurveTo(-s * 0.118, -s * 0.04, 0, -s * 0.24);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawDistortionWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  if (dark) {
    drawGiratinaAbyss(ctx, w, h, t, px, py);
    return;
  }

  // LIGHT = Inverted Escher Ruins: Anti-gravity upward waterfalls on both flanks + 3D floating islands + golden rifts!
  for (let i = 0; i < WATERFALL_X.length; i++) {
    const wx = w * WATERFALL_X[i]! + px * (10 + (i % 3) * 6);
    const colW = 14 + (i % 3) * 6;
    ctx.fillStyle = 'rgba(190,18,60,0.095)';
    ctx.fillRect(wx - colW / 2, 0, colW, h);
    for (let s = 0; s < 6; s++) {
      const sy = h - (((t * (96 + i * 16) + s * (h / 6) + i * 73) % (h + 100)) - 50);
      const sh = 26 + ((i + s) % 3) * 14;
      ctx.fillStyle = s % 2 === 0 ? 'rgba(190,18,60,0.28)' : 'rgba(124,58,237,0.24)';
      ctx.fillRect(wx - colW * 0.26 + ((s % 3) - 1) * (colW * 0.22), sy, 2.5, sh);
    }
  }

  // True 3D-projected floating & upside-down Escher obsidian islands framing left & right flanks!
  for (const isl of ESCHER_ISLANDS) {
    const cx = isl.x * w + px * 22 * isl.z;
    const cy = isl.y * h + Math.sin(t * 0.72 + isl.bobPhase) * isl.bobAmp + py * 12 * isl.z;
    const yaw = isl.yaw + t * isl.vYaw;
    const s = isl.size * (w < 640 ? 0.68 : 1);
    const inv = isl.invert ? -1 : 1;
    const cyw = Math.cos(yaw);
    const syw = Math.sin(yaw);
    const cp = Math.cos(isl.pitch);
    const sp = Math.sin(isl.pitch);

    const proj = (x: number, y: number, z: number) => ({
      x: cx + (x * cyw - z * syw),
      y: cy + (y * cp - (x * syw + z * cyw) * sp),
    });

    const topPts = [
      proj(-s, 0, -s * 0.8),
      proj(s, 0, -s * 0.8),
      proj(s, 0, s * 0.8),
      proj(-s, 0, s * 0.8),
    ];
    const apex = proj(0, inv * s * 1.48, 0);

    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(190,18,60,0.28)';
    for (let f = 0; f < 4; f++) {
      const a = topPts[f]!;
      const b = topPts[(f + 1) % 4]!;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(apex.x, apex.y);
      ctx.closePath();
      ctx.fillStyle = f % 2 === 0 ? 'rgba(88,28,135,0.19)' : 'rgba(159,18,57,0.16)';
      ctx.fill();
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(topPts[0]!.x, topPts[0]!.y);
    for (let f = 1; f < 4; f++) ctx.lineTo(topPts[f]!.x, topPts[f]!.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(109,40,217,0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(217,119,6,0.42)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Periodic jagged golden/crimson dimensional rift tears on alternating flanks!
  const riftCycle = t % 6.4;
  if (riftCycle < 1.9) {
    const riftAlpha = Math.sin((riftCycle / 1.9) * Math.PI) * 0.42;
    const side = Math.floor(t / 6.4) % 2;
    const rx0 = side === 0 ? w * 0.11 : w * 0.89;
    const ry0 = h * 0.14;
    ctx.beginPath();
    ctx.moveTo(rx0, ry0);
    ctx.lineTo(rx0 + (side === 0 ? 32 : -30), ry0 + 54);
    ctx.lineTo(rx0 + (side === 0 ? -14 : 16), ry0 + 112);
    ctx.lineTo(rx0 + (side === 0 ? 26 : -26), ry0 + 178);
    ctx.lineTo(rx0 + (side === 0 ? -8 : 10), ry0 + 240);
    ctx.strokeStyle = `rgba(190,18,60,${riftAlpha * 0.5})`;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = `rgba(251,191,36,${riftAlpha})`;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // Anti-gravity rising crimson/gold shards (flat loop)
  const shardCols = ['#be123c', '#d97706', '#7c3aed', '#f43f5e'];
  for (let i = 0; i < 24; i++) {
    const p = PARTICLES[i]!;
    const y = ((p.y - t * p.vy * 0.85) % 1 + 1) % 1;
    const x = ((p.x + Math.sin(t * 0.6 + p.phase) * 0.02) % 1 + 1) % 1;
    const sx = x * w + px * 18 * p.z;
    const sy = y * h;
    const sz = p.size * 0.78 * p.z;
    ctx.globalAlpha = 0.36 * p.z;
    ctx.fillStyle = shardCols[i % shardCols.length]!;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sz);
    ctx.lineTo(sx + sz * 0.55, sy + sz * 0.45);
    ctx.lineTo(sx - sz * 0.55, sy + sz * 0.85);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawEclipseWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  if (!dark) {
    // LIGHT = Cresselia Fullmoon Island: 3-Layer Rose/Jade/Gold Aurora Curtains + Full Moon + Crescent Runes + Lunar Feathers!
    for (let layer = 0; layer < 3; layer++) {
      const baseY = h * (0.16 + layer * 0.17);
      const grad = ctx.createLinearGradient(0, baseY - 90, w, baseY + 120);
      if (layer === 0) {
        grad.addColorStop(0, 'rgba(244,114,182,0.05)');
        grad.addColorStop(0.32, 'rgba(244,114,182,0.24)');
        grad.addColorStop(0.68, 'rgba(45,212,191,0.24)');
        grad.addColorStop(1, 'rgba(253,224,71,0.06)');
      } else if (layer === 1) {
        grad.addColorStop(0, 'rgba(192,132,252,0.04)');
        grad.addColorStop(0.4, 'rgba(45,212,191,0.2)');
        grad.addColorStop(0.75, 'rgba(244,114,182,0.2)');
        grad.addColorStop(1, 'rgba(192,132,252,0.04)');
      } else {
        grad.addColorStop(0, 'rgba(253,224,71,0.05)');
        grad.addColorStop(0.5, 'rgba(244,114,182,0.14)');
        grad.addColorStop(1, 'rgba(45,212,191,0.06)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, baseY + 115);
      for (let x = 0; x <= w; x += 42) {
        const wy =
          baseY +
          Math.sin(x * 0.0055 + t * (0.4 + layer * 0.12) + layer * 2) * 32 +
          Math.cos(x * 0.011 - t * 0.26) * 14 +
          py * 10;
        ctx.lineTo(x, wy);
      }
      ctx.lineTo(w, baseY + 145);
      ctx.closePath();
      ctx.fill();
    }

    // Right Flank Hero: Radiant Fullmoon Island Moon & Dream Halo
    const mx = w * 0.87 + px * 14;
    const my = Math.min(h * 0.26, 210) + py * 10;
    const mR = Math.min(w, h) * 0.115;
    const mGlow = ctx.createRadialGradient(mx, my, mR * 0.2, mx, my, mR * 2.8);
    mGlow.addColorStop(0, 'rgba(254,240,138,0.58)');
    mGlow.addColorStop(0.36, 'rgba(244,114,182,0.26)');
    mGlow.addColorStop(0.72, 'rgba(45,212,191,0.12)');
    mGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mGlow;
    ctx.beginPath();
    ctx.arc(mx, my, mR * 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(219,39,119,0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(mx, my, mR * 1.44 + Math.sin(t * 0.8) * 5, 0, Math.PI * 2);
    ctx.stroke();

    // Left Flank Hero: Glowing Cresselia Lunar Crescent Seal
    const lx = w * 0.1 + px * 12;
    const ly = h * 0.34 + Math.sin(t * 0.7) * 6 + py * 9;
    const lR = Math.min(w * 0.09, 68);
    ctx.strokeStyle = 'rgba(20,184,166,0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(lx, ly, lR, 0.4, Math.PI * 1.6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(219,39,119,0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(lx + lR * 0.32, ly, lR * 0.78, 0.55, Math.PI * 1.45);
    ctx.stroke();

    // Drifting Iridescent Lunar Feathers (flat loop)
    const fCols = ['#ec4899', '#14b8a6', '#eab308', '#a855f7'];
    for (let i = 0; i < 24; i++) {
      const p = PARTICLES[i]!;
      const y = ((p.y + t * p.vy * 0.42) % 1 + 1) % 1;
      const x = ((p.x + Math.sin(t * 0.6 + p.phase) * 0.05) % 1 + 1) % 1;
      const sx = x * w + px * 18 * p.z;
      const sy = y * h;
      const len = p.size * 2 * p.z;
      ctx.globalAlpha = 0.44 * p.z;
      ctx.fillStyle = fCols[i % fCols.length]!;
      ctx.beginPath();
      ctx.ellipse(sx, sy, len * 0.36, len, Math.sin(t * 0.8 + p.phase) * 0.6 + 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return;
  }

  // DARK = Darkrai Newmoon Island: Total Crimson/Cyan Eclipse Disk on Right Flank + Dark Void Vortex on Left Flank!
  const ex = w * 0.86 + px * 16;
  const ey = Math.min(h * 0.28, 240) + py * 12;
  const eR = Math.min(w * 0.14, h * 0.15, 118);
  const pulse = 1 + Math.sin(t * 1.35) * 0.06;

  // Blazing Crimson-Ice Eclipse Corona
  const corona = ctx.createRadialGradient(ex, ey, eR * 0.86, ex, ey, eR * 3.1 * pulse);
  corona.addColorStop(0, 'rgba(225,29,72,0.58)');
  corona.addColorStop(0.28, 'rgba(225,29,72,0.22)');
  corona.addColorStop(0.6, 'rgba(56,189,248,0.14)');
  corona.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = corona;
  ctx.beginPath();
  ctx.arc(ex, ey, eR * 3.1 * pulse, 0, Math.PI * 2);
  ctx.fill();

  // Expanding Dark Void Nightmare Rings
  for (let r = 0; r < 3; r++) {
    const prog = (t * 0.22 + r / 3) % 1;
    const rad = eR * (1.05 + prog * 3.2);
    const al = (1 - prog) * 0.46;
    ctx.strokeStyle = r % 2 === 0 ? `rgba(225,29,72,${al})` : `rgba(56,189,248,${al * 0.92})`;
    ctx.lineWidth = 2.2 - prog * 1.3;
    ctx.beginPath();
    ctx.ellipse(ex, ey, rad, rad * 0.78, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Pitch-black Eclipse Umbra Disk + Crimson Rim + Darkrai Ice-Blue Eye Crescent!
  ctx.beginPath();
  ctx.arc(ex, ey, eR * 0.96, 0, Math.PI * 2);
  ctx.fillStyle = '#03050d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244,63,94,0.82)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(ex, ey, eR * 0.98, -0.7 + Math.sin(t * 0.3) * 0.2, 0.8 + Math.sin(t * 0.3) * 0.2);
  ctx.strokeStyle = 'rgba(125,211,252,0.92)';
  ctx.lineWidth = 3.4;
  ctx.stroke();

  // Left Flank: Swirling Dark Void Nightmare Spiral Portal
  const vx = w * 0.1 + px * 12;
  const vy = h * 0.36 + py * 10;
  for (let k = 0; k < 3; k++) {
    const prog = (t * 0.18 + k / 3) % 1;
    ctx.strokeStyle = k % 2 === 0 ? `rgba(192,132,252,${((1 - prog) * 0.34).toFixed(2)})` : `rgba(225,29,72,${((1 - prog) * 0.38).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(vx, vy, 16 + prog * 105, t * 0.6 + k, t * 0.6 + k + Math.PI * 1.25);
    ctx.stroke();
  }

  // Inward Shadow Wisps pulled into the Eclipse (flat loop)
  for (let i = 0; i < 28; i++) {
    const p = PARTICLES[i]!;
    const prog = (t * 0.15 + p.phase / (Math.PI * 2)) % 1;
    const dist = (1 - prog) * Math.max(w, h) * 0.56 + eR * 1.05;
    const ang = p.phase + prog * 3.4 + t * 0.18;
    const sx = ex + Math.cos(ang) * dist;
    const sy = ey + Math.sin(ang) * dist * 0.82;
    ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.64;
    ctx.fillStyle = i % 3 === 0 ? '#38bdf8' : i % 3 === 1 ? '#f43f5e' : '#c084fc';
    ctx.beginPath();
    ctx.arc(sx, sy, p.size * 0.48 * (1 - prog * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawAuraWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  if (!dark) {
    // LIGHT = Lucario Iron Island: Pulsing Cobalt Aura Sphere Core (Left Flank) + Iron Steel Hex Columns (Right Flank)!
    const cx = w * 0.11 + px * 14;
    const cy = h * 0.35 + py * 12;
    const baseR = Math.min(w * 0.15, h * 0.18, 128);

    const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, baseR * 2.1);
    core.addColorStop(0, 'rgba(56,189,248,0.38)');
    core.addColorStop(0.45, 'rgba(2,132,199,0.16)');
    core.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 2.1, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 4; i++) {
      const prog = (t * 0.28 + i / 4) % 1;
      const r = baseR * (0.28 + prog * 2.25);
      ctx.strokeStyle = i % 2 === 0 ? `rgba(2,132,199,${(1 - prog) * 0.42})` : `rgba(217,119,6,${(1 - prog) * 0.32})`;
      ctx.lineWidth = 2.8 - prog * 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.16);
    ctx.strokeStyle = 'rgba(2,132,199,0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const x = Math.cos(a) * baseR * 0.92;
      const y = Math.sin(a) * baseR * 0.92;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Right Flank: Rising Cobalt/Gold Aura Stream Pillars
    for (let s = 0; s < 3; s++) {
      const rx = w * (0.85 + s * 0.045) + px * 10;
      const rg = ctx.createLinearGradient(rx, h, rx, h * 0.12);
      rg.addColorStop(0, s === 1 ? 'rgba(217,119,6,0.18)' : 'rgba(2,132,199,0.2)');
      rg.addColorStop(1, 'transparent');
      ctx.fillStyle = rg;
      ctx.fillRect(rx - 7, h * 0.12, 14, h * 0.88);
    }

    // Rising diagonal steel-aura shards (flat loop)
    for (let i = 0; i < 24; i++) {
      const p = PARTICLES[i]!;
      const prog = (p.y + t * p.vy * 0.58) % 1;
      const sx = ((p.x + prog * 0.16) % 1) * w + px * 18 * p.z;
      const sy = (1 - prog) * h;
      ctx.globalAlpha = 0.38 * p.z;
      ctx.fillStyle = i % 3 === 0 ? '#d97706' : '#0284c7';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + p.size * 1.4, sy - p.size * 1.8);
      ctx.lineTo(sx + p.size * 1.9, sy - p.size * 1.4);
      ctx.lineTo(sx + p.size * 0.5, sy + p.size * 0.4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return;
  }

  // DARK = Champion Cynthia & Garchomp Sinnoh League Hall (ZERO piano — pure Champion Hall + Garchomp power!):
  // 1. Sweeping Royal Gold & Cobalt Arena Spotlights
  const spots = [
    { x: 0.1, ang: -0.24, speed: 0.32, col: 'rgba(250,204,21,0.22)' },
    { x: 0.5, ang: 0.04, speed: -0.26, col: 'rgba(56,189,248,0.16)' },
    { x: 0.9, ang: 0.24, speed: 0.3, col: 'rgba(250,204,21,0.22)' },
  ];
  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i]!;
    const ox = w * sp.x + px * 12;
    const sway = sp.ang + Math.sin(t * sp.speed + i * 1.5) * 0.16;
    const spread = Math.min(w * 0.24, 215);
    const ex = ox + Math.sin(sway) * h * 0.95;
    const grad = ctx.createLinearGradient(ox, 0, ex, h * 0.9);
    grad.addColorStop(0, sp.col);
    grad.addColorStop(0.62, 'rgba(56,189,248,0.045)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox - 18, -10);
    ctx.lineTo(ox + 18, -10);
    ctx.lineTo(ex + spread, h * 0.95);
    ctx.lineTo(ex - spread, h * 0.95);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Champion Hall Twin Flank Marble Pillars with Gilded Trim
  for (const fx of [0.04, 0.96]) {
    const mx = w * fx + px * 8;
    const mw = Math.min(28, w * 0.028);
    ctx.fillStyle = 'rgba(15,24,42,0.55)';
    ctx.strokeStyle = 'rgba(250,204,21,0.28)';
    ctx.lineWidth = 1.4;
    ctx.fillRect(mx - mw / 2, h * 0.12, mw, h * 0.88);
    ctx.strokeRect(mx - mw / 2, h * 0.12, mw, h * 0.88);
    ctx.fillStyle = 'rgba(250,204,21,0.34)';
    ctx.fillRect(mx - mw * 0.72, h * 0.12, mw * 1.44, 6);
  }

  // 3. Rotating 8-Point Sinnoh Champion Hall of Fame Crest
  const cx = w * 0.5 + px * 12;
  const cy = Math.min(h * 0.28, 240) + py * 10;
  const cR = Math.min(w * 0.26, h * 0.2, 168);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.08);
  ctx.strokeStyle = 'rgba(250,204,21,0.26)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, cR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(56,189,248,0.26)';
  ctx.beginPath();
  ctx.arc(0, 0, cR * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 === 0 ? cR * 0.98 : cR * 0.36;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(250,204,21,0.065)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(250,204,21,0.3)';
  ctx.stroke();
  ctx.restore();

  // 4. Periodic Sweeping Garchomp Dragon Claw Triple Slash Energy Arcs (Cobalt + Crimson + Gold!)
  const slashCycle = t % 5.6;
  if (slashCycle < 1.5) {
    const prog = slashCycle / 1.5;
    const alpha = Math.sin(prog * Math.PI) * 0.46;
    const syBase = h * 0.52 + py * 10;
    const slashCols = ['rgba(56,189,248,', 'rgba(244,63,94,', 'rgba(250,204,21,'];
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = `${slashCols[k]}${alpha})`;
      ctx.lineWidth = 3.4 - k * 0.5;
      ctx.beginPath();
      const offset = (k - 1) * 18;
      ctx.moveTo(w * 0.08 + prog * 45, syBase + offset + 56);
      ctx.quadraticCurveTo(w * 0.5, syBase + offset - 62, w * 0.92 + prog * 45, syBase + offset + 12);
      ctx.stroke();
    }
  }

  // 5. Rising Golden Champion Embers & Garchomp Cobalt/Crimson Sparks (flat loop)
  for (let i = 0; i < 28; i++) {
    const p = PARTICLES[i]!;
    const y = ((p.y - t * p.vy * 0.48) % 1 + 1) % 1;
    const x = ((p.x + Math.sin(t * 0.5 + p.phase) * 0.024) % 1 + 1) % 1;
    const sx = x * w + px * 18 * p.z;
    const sy = y * h;
    ctx.globalAlpha = (0.28 + 0.34 * Math.abs(Math.sin(t * 1.9 + p.phase))) * p.z;
    ctx.fillStyle = i % 4 === 0 ? '#38bdf8' : i % 5 === 0 ? '#f43f5e' : '#facc15';
    ctx.beginPath();
    ctx.arc(sx, sy, p.size * 0.48 * p.z, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawLakesWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  // 1. Tri-Spirit Psychic Lake Mist Aurora across upper sky (Uxie Gold · Mesprit Rose · Azelf Azure)
  const aGrad = ctx.createLinearGradient(0, 0, w, h * 0.42);
  aGrad.addColorStop(0, dark ? 'rgba(253,224,71,0.18)' : 'rgba(234,179,8,0.12)');
  aGrad.addColorStop(0.5, dark ? 'rgba(244,114,182,0.2)' : 'rgba(236,72,153,0.13)');
  aGrad.addColorStop(1, dark ? 'rgba(56,189,248,0.24)' : 'rgba(2,132,199,0.16)');
  ctx.fillStyle = aGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  for (let x = w; x >= 0; x -= 42) {
    const y = h * 0.24 + Math.sin(x * 0.006 + t * 0.34) * 26 + Math.cos(x * 0.012 - t * 0.22) * 14 + py * 8;
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // 2. Twin Silhouetted Sinnoh Lake Shore Pine Groves & Cavern Arches framing left & right edges!
  const lakeY = h - 104;
  ctx.fillStyle = dark ? 'rgba(7,28,48,0.55)' : 'rgba(8,47,73,0.12)';
  // Left Lake Shore Arch
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, lakeY - 125);
  ctx.quadraticCurveTo(w * 0.08, lakeY - 150, w * 0.16, lakeY);
  ctx.lineTo(w * 0.16, h);
  ctx.closePath();
  ctx.fill();
  // Right Lake Shore Arch
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, lakeY - 130);
  ctx.quadraticCurveTo(w * 0.92, lakeY - 154, w * 0.84, lakeY);
  ctx.lineTo(w * 0.84, h);
  ctx.closePath();
  ctx.fill();

  // 3. Serene Mirror Lake Horizon & Shimmering Water Ripples
  const waterGrad = ctx.createLinearGradient(0, lakeY, 0, h);
  waterGrad.addColorStop(0, dark ? 'rgba(14,165,233,0.16)' : 'rgba(2,132,199,0.12)');
  waterGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, lakeY, w, h - lakeY);

  ctx.lineWidth = 1.3;
  for (let r = 0; r < 6; r++) {
    const ry = lakeY + r * 14;
    const rw = w * (0.56 + (r % 2) * 0.18);
    const rx = w * 0.5 + Math.sin(t * 0.45 + r) * 22;
    ctx.strokeStyle = dark ? `rgba(125,211,252,${0.22 - r * 0.028})` : `rgba(2,132,199,${0.2 - r * 0.026})`;
    ctx.beginPath();
    ctx.moveTo(rx - rw * 0.5, ry);
    ctx.lineTo(rx + rw * 0.5, ry);
    ctx.stroke();
  }

  // 4. The 3 Orbiting Lake Guardian Orbs (Uxie Gold · Mesprit Rose · Azelf Azure) + Psychic Resonance Triangle
  const orbs = [
    { col: '#facc15', glow: 'rgba(250,204,21,0.28)', off: 0 },
    { col: '#f472b6', glow: 'rgba(244,114,182,0.28)', off: (Math.PI * 2) / 3 },
    { col: '#38bdf8', glow: 'rgba(56,189,248,0.3)', off: (Math.PI * 4) / 3 },
  ];
  const ampX = Math.min(w * 0.36, 320);
  const orbPts: { x: number; y: number }[] = [];
  for (const orb of orbs) {
    const a = t * 0.48 + orb.off;
    orbPts.push({
      x: w * 0.5 + Math.sin(a) * ampX + px * 14,
      y: lakeY - 40 + Math.sin(a * 2) * 22,
    });
  }

  ctx.strokeStyle = dark ? 'rgba(186,230,253,0.28)' : 'rgba(2,132,199,0.24)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(orbPts[0]!.x, orbPts[0]!.y);
  ctx.lineTo(orbPts[1]!.x, orbPts[1]!.y);
  ctx.lineTo(orbPts[2]!.x, orbPts[2]!.y);
  ctx.closePath();
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const pt = orbPts[i]!;
    const orb = orbs[i]!;
    ctx.fillStyle = orb.glow;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = orb.col;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 6.8, 0, Math.PI * 2);
    ctx.fill();
    // Mirror reflection ripple right below on the lake surface
    ctx.strokeStyle = orb.glow;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(pt.x, lakeY + 14, 22 + Math.sin(t * 1.8 + orb.off) * 5, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5. Rising Bioluminescent Lake Mist Fireflies (flat loop)
  const moteCols = dark
    ? ['#fde047', '#f472b6', '#38bdf8', '#e0f2fe']
    : ['#eab308', '#ec4899', '#0284c7', '#38bdf8'];
  for (let i = 0; i < 28; i++) {
    const p = PARTICLES[i]!;
    const y = ((p.y - t * p.vy * 0.36) % 1 + 1) % 1;
    const x = ((p.x + Math.sin(t * 0.65 + p.phase) * 0.03) % 1 + 1) % 1;
    const sx = x * w + px * 18 * p.z;
    const sy = y * h;
    ctx.globalAlpha = (dark ? 0.56 : 0.44) * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.5 + p.phase))) * p.z;
    ctx.fillStyle = moteCols[i % moteCols.length]!;
    ctx.beginPath();
    ctx.arc(sx, sy, p.size * 0.48 * p.z, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function SinnohAmbience() {
  const team = useTeam();
  const pref = useSinnohPolePref();
  const { pathname } = useLocation();
  const { dark } = useTheme();
  const { lang } = useLang();
  const fr = lang === 'fr';
  const pole = resolveSinnohPole(pathname, pref);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerTarget = useRef({ x: 0, y: 0 });
  const pointerSmooth = useRef({ x: 0, y: 0 });
  const scrollingUntil = useRef(0);

  const prevPole = useRef<SinnohPole | null>(null);
  const prevPath = useRef(pathname);
  const [banner, setBanner] = useState<{ pole: SinnohPole; visible: boolean }>({ pole, visible: false });

  // Authentic Nintendo DS Pokémon Platinum top-left Zone Entry Plate when crossing between Sinnoh Poles!
  useEffect(() => {
    if (team !== 'sinnoh') {
      prevPole.current = null;
      return;
    }
    if (prevPole.current === null) {
      prevPole.current = pole;
      return;
    }
    if (prevPole.current === pole) return;
    prevPole.current = pole;
    if (prevPath.current !== pathname) playSinnohFlute(pole, 0.45);
    setBanner({ pole, visible: true });
    const hideId = window.setTimeout(() => {
      setBanner((b) => ({ ...b, visible: false }));
    }, 1750);
    return () => window.clearTimeout(hideId);
  }, [team, pole, pathname]);

  useEffect(() => {
    prevPath.current = pathname;
  }, [pathname]);

  // GPU-optimized 25fps 0.65x-resolution (max 960px wide) Ambient Canvas Engine
  // Fully halts rAF when hidden, skips pointermove on touch, and yields 100% GPU during scroll for 120Hz scrolling!
  useEffect(() => {
    if (team !== 'sinnoh') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
    let raf = 0;
    let w = window.innerWidth;
    let h = window.innerHeight;
    let scale = 0.65;

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      // Soft ambient atmosphere rendered at 0.65x CSS pixels (capped at 960px wide) cuts Retina GPU fillrate by >80%!
      scale = Math.min(0.65, 960 / Math.max(1, w));
      canvas.width = Math.max(1, Math.floor(w * scale));
      canvas.height = Math.max(1, Math.floor(h * scale));
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };
    resize();

    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pointerTarget.current.x = (e.clientX / Math.max(1, w) - 0.5) * 2;
      pointerTarget.current.y = (e.clientY / Math.max(1, h) - 0.5) * 2;
    };
    const onScroll = () => {
      scrollingUntil.current = performance.now() + 140;
    };
    window.addEventListener('resize', resize, { passive: true });
    if (finePointer) window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const renderFrame = (sec: number) => {
      ctx.clearRect(0, 0, w, h);
      pointerSmooth.current.x += (pointerTarget.current.x - pointerSmooth.current.x) * 0.08;
      pointerSmooth.current.y += (pointerTarget.current.y - pointerSmooth.current.y) * 0.08;
      const px = pointerSmooth.current.x;
      const py = pointerSmooth.current.y;

      if (pole === 'creation') drawCreationWorld(ctx, w, h, sec, dark, px, py);
      else if (pole === 'distortion') drawDistortionWorld(ctx, w, h, sec, dark, px, py);
      else if (pole === 'eclipse') drawEclipseWorld(ctx, w, h, sec, dark, px, py);
      else if (pole === 'aura') drawAuraWorld(ctx, w, h, sec, dark, px, py);
      else drawLakesWorld(ctx, w, h, sec, dark, px, py);
    };

    if (reducedMotion) {
      renderFrame(2.4);
      return () => {
        window.removeEventListener('resize', resize);
        if (finePointer) window.removeEventListener('pointermove', onPointer);
        window.removeEventListener('scroll', onScroll);
      };
    }

    const start = performance.now();
    let lastDraw = 0;
    const FRAME_MS = 40; // silky 25fps ambient drift
    renderFrame(0);

    const tick = (now: number) => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      if (now >= scrollingUntil.current && now - lastDraw >= FRAME_MS) {
        lastDraw = now;
        renderFrame((now - start) / 1000);
      }
      raf = window.requestAnimationFrame(tick);
    };
    const onVis = () => {
      if (!document.hidden && !raf) raf = window.requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) raf = window.requestAnimationFrame(tick);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      if (finePointer) window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [team, pole, dark]);

  if (team !== 'sinnoh') return null;

  const partnerDex = dark ? PARTNER_ART[pole].dark : PARTNER_ART[pole].light;

  const meta = SINNOH_POLE_META[banner.pole];
  const zoneTitle = dark
    ? fr
      ? (meta.zoneDarkFr ?? meta.zoneFr)
      : (meta.zoneDarkEn ?? meta.zoneEn)
    : fr
      ? meta.zoneFr
      : meta.zoneEn;
  const zoneSub = fr ? meta.subFr : meta.subEn;
  const zoneDex = dark ? meta.dexDark : meta.dexLight;

  const showPartner = !(pole === 'distortion' && dark);

  return (
    <>
      <div className={`sn-amb sn-amb--${pole}`} data-pole={pole} data-tone={dark ? 'dark' : 'light'} aria-hidden="true">
        <canvas ref={canvasRef} className="h-full w-full" />

        {/* Mirrored Bottom-Left Gen 4 Legendary Partner Artwork (hidden in pitch-black Distortion Dark so Giratina looms alone!) */}
        {showPartner && (
          <img
            src={OFFICIAL_ART(partnerDex)}
            alt=""
            className="sn-partner-art"
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        )}
      </div>

      {/* Authentic Nintendo DS Pokémon Platinum Top-Left Route / Zone Name Plate */}
      <div className="sn-zone-plate" data-visible={banner.visible ? 'true' : 'false'} aria-hidden="true">
        <span className="sn-zone-sprite">
          <img src={DPPT_SPRITE(zoneDex)} alt="" className="pk-pixel h-8 w-8 object-contain" />
        </span>
        <div className="min-w-0 pr-1.5">
          <p className="font-mono text-[11px] font-black tracking-wider text-white">{zoneTitle}</p>
          <p className="truncate text-[10px] font-semibold text-slate-300">{zoneSub}</p>
        </div>
        <span className="sn-zone-badge">PLATINE</span>
      </div>

      <PoketchWidget />
    </>
  );
}
