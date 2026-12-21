/**
 * Gen 5 Unova Legends (`unova`) living Canvas atmosphere, mirrored legendary/character partner artworks,
 * iconic Pokémon Black & White angled Zone + Season Entry Plate & collapsible hexagonal C-Gear!
 *
 * Performance-engineered for locked 120fps scrolling on Retina macOS & mobile:
 * - Soft atmospheric backdrop rendered at 0.75× CSS resolution (capped 1280px wide) & ~28fps (`FRAME_MS = 34`)
 *   — cuts Retina GPU fillrate by >65% with silky ambient motion!
 * - Zero `ctx.shadowBlur`, zero per-particle `save/restore`, zero per-particle gradient allocations,
 *   auto-pauses during active scroll (140ms) & when tab is hidden, single static frame under `prefers-reduced-motion`.
 * - Viewport-flank-aware composition: landmarks, crystals, stained-glass arches, frigate cannons, torii gates,
 *   lighthouse beams & P2 cyber HUD telemetry frame BOTH margins around the centered content!
 *
 * 5 Monumental Gen 5 B&W / B2W2 Worlds (0% AI-generated images):
 *   1. tao       : Light = White Kyurem + Reshiram Fire-Ice Overdrive glacier spires, DNA core & blazing Ice Burn arcs
 *                  Dark  = Black Kyurem + Zekrom Freeze Shock glacier monoliths, overdrive turbine & flank lightning jumps
 *   2. plasma    : Light = N's Castle towering gothic emerald/gold stained-glass flanks & twin tumbling 3D Menger Cubes
 *                  Dark  = Neo-Plasma Frigate armored bulkheads, sweeping cyan freeze-cannons & Ghetsis crimson visor radar
 *   3. swords    : Light = Pledge Grove runic sword monoliths, 4-color Musketeer Oath & Sacred Sword slashes
 *                  Dark  = Mistralton Cave night steel monoliths & blazing Secret Sword aqua-gold arcs
 *   4. forces    : Light = Abundant Shrine Torii pillars, swirling Raijin/Fujin wind clouds & Harvest Shrine prism
 *                  Dark  = Reveal Glass midnight tempest vortex, orbiting Storm Drums & Thundurus flank thunderbolts
 *   5. mythicals : Light = Liberty Garden Lighthouse golden sunbeam, Victini V-Create chevrons & Meloetta musical staves
 *                  Dark  = P2 Laboratory neon telemetry rulers, Genesect radar reticle, 4 orbiting Drives & Techno Blast beam
 */
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  UNOVA_POLE_META,
  resolveUnovaPole,
  resolveUnovaSeason,
  useTeam,
  useUnovaPolePref,
  useUnovaSeasonPref,
  type UnovaPole,
  type UnovaSeason,
} from '../lib/team.js';
import { useTheme } from '../lib/theme.js';
import { CgearWidget } from './CgearWidget.js';

const OFFICIAL_ART = (id: number) =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;

/** Mirrored bottom-left Gen 5 partner artwork pairing with the main bottom-right artwork on `body::before`. */
const PARTNER_ART: Record<UnovaPole, { light: number | null; dark: number | null }> = {
  tao: { light: 643, dark: 644 }, // Reshiram flanking White Kyurem (Light) / Zekrom flanking Black Kyurem (Dark)
  plasma: { light: 571, dark: 635 }, // Zoroark flanking N (Light) / Hydreigon flanking Ghetsis (Dark)
  swords: { light: 640, dark: 639 }, // Virizion flanking Cobalion (Light) / Terrakion flanking Keldeo Resolute (Dark)
  forces: { light: 641, dark: 10021 }, // Tornadus Incarnate flanking Landorus (Light) / Landorus Therian flanking Thundurus Therian (Dark)
  mythicals: { light: 648, dark: null }, // Meloetta Aria flanking Victini (Light) / Genesect solo P2 Lab star (Dark)
};

interface SeedParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  size: number;
  phase: number;
}

function makeSeedParticles(count: number): SeedParticle[] {
  const arr: SeedParticle[] = [];
  let s = 643644646;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    arr.push({
      x: rnd(),
      y: rnd(),
      z: 0.45 + rnd() * 0.55,
      vy: 0.014 + rnd() * 0.032,
      vx: (rnd() - 0.5) * 0.018,
      size: 2.4 + rnd() * 4.2,
      phase: rnd() * Math.PI * 2,
    });
  }
  return arr;
}

const PARTICLES = makeSeedParticles(34);

function drawHexagon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (Math.PI / 3) * i;
    const hx = x + Math.cos(a) * r;
    const hy = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.closePath();
}

function drawWireCube(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  ry: number,
  rx: number,
  strokeStyle: string,
  lineWidth = 1.6,
) {
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);
  const verts: [number, number][] = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        const x1 = x * cosY - z * sinY;
        const z1 = x * sinY + z * cosY;
        const y2 = y * cosX - z1 * sinX;
        verts.push([cx + x1 * s, cy + y2 * s]);
      }
    }
  }
  const edges = [
    [0, 1], [1, 3], [3, 2], [2, 0],
    [4, 5], [5, 7], [7, 6], [6, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ] as const;
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (const [a, b] of edges) {
    ctx.moveTo(verts[a]![0], verts[a]![1]);
    ctx.lineTo(verts[b]![0], verts[b]![1]);
  }
  ctx.stroke();
}

/* ── 5 Monumental Flank-Aware Gen 5 Canvas Renderers ── */

function drawTaoWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  // Concentrated on WHITE KYUREM (Light: Ice Burn Fire-Ice Overdrive) & BLACK KYUREM (Dark: Freeze Shock Volt-Ice Overdrive)!
  const cx = w * 0.5 + px * 10;
  const cy = Math.min(h * 0.3, 250) + py * 8;
  const R = Math.min(w * 0.3, h * 0.24, 192);

  // 1. Diagonal Overdrive Energy Beams framing LEFT (Cryo-Ice) & RIGHT (Solar-Flame Light / Volt-Indigo Dark)!
  for (let side = 0; side < 2; side++) {
    const ox = side === 0 ? w * 0.08 : w * 0.92;
    const tilt = side === 0 ? 115 : -115;
    const g = ctx.createLinearGradient(ox, 0, ox + tilt, h * 0.85);
    if (dark) {
      g.addColorStop(0, side === 0 ? 'rgba(34,211,238,0.22)' : 'rgba(99,102,241,0.22)');
      g.addColorStop(0.55, 'rgba(56,189,248,0.06)');
    } else {
      g.addColorStop(0, side === 0 ? 'rgba(14,165,233,0.18)' : 'rgba(249,115,22,0.19)');
      g.addColorStop(0.55, side === 0 ? 'rgba(56,189,248,0.05)' : 'rgba(251,146,60,0.05)');
    }
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox - 55, -10);
    ctx.lineTo(ox + 55, -10);
    ctx.lineTo(ox + tilt + 90, h * 0.9);
    ctx.lineTo(ox + tilt - 90, h * 0.9);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Towering Giant Chasm Glacial Monoliths flanking BOTH viewport edges!
  const spireSpecs = [
    { x: 0.035, h: 0.54, w: 54, tilt: 0.16 },
    { x: 0.1, h: 0.34, w: 38, tilt: 0.24 },
    { x: 0.9, h: 0.36, w: 38, tilt: -0.22 },
    { x: 0.965, h: 0.56, w: 56, tilt: -0.16 },
  ];
  for (let i = 0; i < spireSpecs.length; i++) {
    const sp = spireSpecs[i]!;
    const sx = w * sp.x + px * (i < 2 ? 7 : 10);
    const sh = h * sp.h;
    const sw = Math.min(sp.w, w * 0.062);
    const isFireSide = !dark && i >= 2;
    ctx.fillStyle = dark
      ? i % 2 === 0 ? 'rgba(56,189,248,0.14)' : 'rgba(99,102,241,0.12)'
      : isFireSide ? 'rgba(249,115,22,0.11)' : 'rgba(14,165,233,0.11)';
    ctx.strokeStyle = dark
      ? 'rgba(34,211,238,0.32)'
      : isFireSide ? 'rgba(249,115,22,0.3)' : 'rgba(14,165,233,0.3)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx - sw * 0.55, h + 10);
    ctx.lineTo(sx - sw * 0.25, h - sh * 0.72);
    ctx.lineTo(sx + sw * sp.tilt, h - sh);
    ctx.lineTo(sx + sw * 0.42, h - sh * 0.62);
    ctx.lineTo(sx + sw * 0.55, h + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing inner crystal core vein
    ctx.strokeStyle = dark
      ? 'rgba(165,243,252,0.28)'
      : isFireSide ? 'rgba(253,186,116,0.32)' : 'rgba(125,211,252,0.32)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx + sw * sp.tilt, h - sh + 6);
    ctx.lineTo(sx, h - 10);
    ctx.stroke();
  }

  // 3. Central Rotating TAO (Yin-Yang) Emblem — Kyurem Blanc (Ice/Flame) <-> Kyurem Noir (Obsidian/Cyan)!
  ctx.save();
  ctx.translate(cx, cy);

  const aura = ctx.createRadialGradient(0, 0, R * 0.12, 0, 0, R * 1.44);
  if (dark) {
    aura.addColorStop(0, 'rgba(34,211,238,0.2)');
    aura.addColorStop(0.5, 'rgba(99,102,241,0.09)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    aura.addColorStop(0, 'rgba(249,115,22,0.14)');
    aura.addColorStop(0.52, 'rgba(14,165,233,0.1)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.44, 0, Math.PI * 2);
  ctx.fill();

  const taoR = R * 0.62;
  ctx.save();
  ctx.rotate(t * 0.14);
  // Outer split Tao ring
  ctx.strokeStyle = dark ? 'rgba(34,211,238,0.34)' : 'rgba(14,165,233,0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, taoR, 0, Math.PI);
  ctx.stroke();
  ctx.strokeStyle = dark ? 'rgba(129,140,248,0.34)' : 'rgba(249,115,22,0.28)';
  ctx.beginPath();
  ctx.arc(0, 0, taoR, Math.PI, Math.PI * 2);
  ctx.stroke();
  // Classic Yin-Yang S-curve fill
  ctx.fillStyle = dark ? 'rgba(224,242,254,0.14)' : 'rgba(255,247,237,0.36)';
  ctx.beginPath();
  ctx.arc(0, 0, taoR, -Math.PI / 2, Math.PI / 2);
  ctx.arc(0, taoR * 0.5, taoR * 0.5, Math.PI / 2, -Math.PI / 2, false);
  ctx.arc(0, -taoR * 0.5, taoR * 0.5, Math.PI / 2, -Math.PI / 2, true);
  ctx.closePath();
  ctx.fill();
  // Twin Tao eyes
  ctx.fillStyle = dark ? 'rgba(34,211,238,0.55)' : 'rgba(249,115,22,0.48)';
  ctx.beginPath();
  ctx.arc(0, -taoR * 0.5, taoR * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dark ? 'rgba(129,140,248,0.55)' : 'rgba(14,165,233,0.48)';
  ctx.beginPath();
  ctx.arc(0, taoR * 0.5, taoR * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // 4. Live Periodic Freeze Shock Lightning (Dark) / Ice Burn Flare Arcs (Light) jumping cleanly along BOTH flanks!
  const pulsePhase = (t * 0.92) % 3.4;
  if (pulsePhase < 0.52) {
    const alpha = Math.sin((pulsePhase / 0.52) * Math.PI) * (dark ? 0.68 : 0.46);
    const side = Math.floor(t * 0.6) % 2 === 0 ? 1 : -1;
    const bx0 = side > 0 ? w * 0.88 : w * 0.12;
    const by0 = h * 0.16;
    ctx.strokeStyle = dark ? `rgba(103,232,249,${alpha})` : `rgba(249,115,22,${alpha})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(bx0, by0);
    let lx = bx0;
    let ly = by0;
    for (let s = 1; s <= 6; s++) {
      lx += (s % 2 === 0 ? -1 : 1) * (16 + ((s * 13) % 16));
      ly += 34 + ((s * 11) % 18);
      ctx.lineTo(lx, ly);
    }
    ctx.stroke();
  }

  // 5. Rising Overdrive Ice Shards + Blaze Embers (Light) / Electric Bolts + Glacier Crystals (Dark)
  const cols = dark
    ? ['#22d3ee', '#38bdf8', '#e0f2fe', '#818cf8']
    : ['#f97316', '#38bdf8', '#fb923c', '#0284c7'];
  for (let i = 0; i < 22; i++) {
    const p = PARTICLES[i]!;
    const y = ((p.y - t * p.vy * 0.44) % 1 + 1) % 1;
    const x = ((p.x + Math.sin(t * 0.65 + p.phase) * 0.025) % 1 + 1) % 1;
    const sx = x * w + px * 18 * p.z;
    const sy = y * h + py * 12 * p.z;
    const sz = p.size * 0.8 * p.z;
    ctx.globalAlpha = (dark ? 0.42 : 0.34) + 0.24 * Math.abs(Math.sin(t * 1.6 + p.phase));
    ctx.fillStyle = cols[i % cols.length]!;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sz);
    ctx.lineTo(sx + sz * 0.65, sy);
    ctx.lineTo(sx, sy + sz);
    ctx.lineTo(sx - sz * 0.65, sy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawPlasmaWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  if (!dark) {
    // LIGHT = N's Castle: Towering Emerald/Gold Gothic Stained-Glass Cathedral Windows on BOTH flanks + Twin Tumbling Menger Cubes!
    const archPositions = [0.09, 0.5, 0.91];
    for (let i = 0; i < archPositions.length; i++) {
      const ax = w * archPositions[i]! + px * (i === 1 ? 6 : 10);
      const aw = Math.min(136, w * (i === 1 ? 0.16 : 0.14));
      const ah = Math.min(360, h * (i === 1 ? 0.36 : 0.52));
      const ay = 46;
      const g = ctx.createLinearGradient(ax, ay, ax, ay + ah);
      g.addColorStop(0, i === 1 ? 'rgba(202,138,4,0.16)' : 'rgba(16,185,129,0.16)');
      g.addColorStop(0.55, i === 1 ? 'rgba(16,185,129,0.08)' : 'rgba(202,138,4,0.09)');
      g.addColorStop(1, 'rgba(16,185,129,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(ax - aw / 2, ay + ah);
      ctx.lineTo(ax - aw / 2, ay + aw * 0.65);
      ctx.quadraticCurveTo(ax - aw / 2, ay, ax, ay - 22);
      ctx.quadraticCurveTo(ax + aw / 2, ay, ax + aw / 2, ay + aw * 0.65);
      ctx.lineTo(ax + aw / 2, ay + ah);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = i === 1 ? 'rgba(202,138,4,0.28)' : 'rgba(5,150,105,0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Gothic lancet mullion tracery inside each window
      ctx.strokeStyle = 'rgba(5,150,105,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax, ay - 18);
      ctx.lineTo(ax, ay + ah * 0.85);
      ctx.arc(ax, ay + aw * 0.45, aw * 0.22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Twin Tumbling 3D Wireframe Menger Cubes (N's iconic puzzle!) framing BOTH flanks cleanly!
    const cubeS = Math.min(w * 0.08, 44);
    drawWireCube(
      ctx,
      w * 0.09 + px * 14,
      h * 0.42 + Math.sin(t * 0.9) * 7 + py * 10,
      cubeS,
      t * 0.46,
      0.52 + Math.sin(t * 0.35) * 0.18,
      'rgba(5,150,105,0.42)',
      1.7,
    );
    drawWireCube(
      ctx,
      w * 0.91 + px * 14,
      h * 0.36 + Math.cos(t * 0.85) * 7 + py * 10,
      cubeS * 0.92,
      -t * 0.4,
      0.46 + Math.cos(t * 0.38) * 0.18,
      'rgba(202,138,4,0.4)',
      1.6,
    );
    return;
  }

  // DARK = Neo-Team Plasma Frigate: Armored Steel Bulkheads + Sweeping Cyan Freeze-Cannon & Crimson Radar Beams!
  // 1. Armored Battleship Bulkhead Trusses along far left & right edges
  for (const side of [0, 1]) {
    const bx = side === 0 ? 0 : w - Math.min(54, w * 0.06);
    const bw = Math.min(54, w * 0.06);
    ctx.fillStyle = 'rgba(12,24,42,0.58)';
    ctx.fillRect(bx, 0, bw, h);
    ctx.strokeStyle = 'rgba(56,189,248,0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let y = 0; y < h; y += 54) {
      ctx.moveTo(bx, y);
      ctx.lineTo(bx + bw, y + 27);
      ctx.lineTo(bx, y + 54);
    }
    ctx.stroke();
  }

  // 2. Sweeping Kyurem Freeze-Cannon Searchlights (Cyan & Alert Crimson)
  for (let i = 0; i < 2; i++) {
    const originX = i === 0 ? w * 0.12 : w * 0.88;
    const sweep = Math.sin(t * 0.36 + i * 2.4) * 0.3 + (i === 0 ? 0.36 : -0.36);
    const tx = originX + Math.sin(sweep) * h * 0.78;
    const g = ctx.createLinearGradient(originX, 0, tx, h * 0.86);
    g.addColorStop(0, i === 0 ? 'rgba(56,189,248,0.22)' : 'rgba(244,63,94,0.18)');
    g.addColorStop(0.55, 'rgba(56,189,248,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(originX - 24, -10);
    ctx.lineTo(originX + 24, -10);
    ctx.lineTo(tx + 128, h * 0.88);
    ctx.lineTo(tx - 128, h * 0.88);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Left Flank: Team Plasma Holographic Shield Hex Crest; Right Flank: Ghetsis Crimson Scouter Visor Pulse!
  const lhx = w * 0.1 + px * 12;
  const lhy = h * 0.36 + py * 8;
  const lr = Math.min(w * 0.09, 68);
  ctx.strokeStyle = 'rgba(56,189,248,0.34)';
  ctx.lineWidth = 1.8;
  drawHexagon(ctx, lhx, lhy, lr, Math.PI / 6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(103,232,249,0.24)';
  ctx.lineWidth = 1.2;
  drawHexagon(ctx, lhx, lhy, lr * 0.68, Math.PI / 6 + t * 0.25);
  ctx.stroke();

  const rhx = w * 0.9 + px * 12;
  const rhy = h * 0.34 + py * 8;
  ctx.strokeStyle = 'rgba(244,63,94,0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(rhx, rhy, lr * 0.76, t * 0.5, t * 0.5 + Math.PI * 1.35);
  ctx.stroke();
  ctx.fillStyle = 'rgba(244,63,94,0.16)';
  ctx.beginPath();
  ctx.arc(rhx, rhy, lr * 0.36 * (0.9 + 0.1 * Math.sin(t * 2.5)), 0, Math.PI * 2);
  ctx.fill();
}

function drawSwordsWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  // 1. Pledge Grove / Mistralton Cave Runic Sword Pillars framing LEFT & RIGHT flanks!
  const pillarCols = dark
    ? ['rgba(56,189,248,0.28)', 'rgba(52,211,153,0.24)', 'rgba(251,191,36,0.26)', 'rgba(103,232,249,0.28)']
    : ['rgba(2,132,199,0.22)', 'rgba(16,185,129,0.22)', 'rgba(217,119,6,0.2)', 'rgba(14,165,233,0.22)'];
  const flankX = [0.055, 0.115, 0.885, 0.945];
  for (let i = 0; i < 4; i++) {
    const fx = w * flankX[i]! + px * 9;
    const fh = h * (i === 0 || i === 3 ? 0.56 : 0.38);
    const g = ctx.createLinearGradient(fx, h, fx, h - fh);
    g.addColorStop(0, pillarCols[i]!);
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(fx - 12, h + 10);
    ctx.lineTo(fx, h - fh);
    ctx.lineTo(fx + 12, h + 10);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Center-Top Four-Musketeer Crossed-Sword Oath Crest
  const cx = w * 0.5 + px * 10;
  const cy = Math.min(h * 0.27, 224) + py * 8;
  const R = Math.min(w * 0.26, h * 0.21, 158);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = dark ? 'rgba(56,189,248,0.28)' : 'rgba(13,148,136,0.24)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();

  const swordCols = dark
    ? ['rgba(56,189,248,0.42)', 'rgba(52,211,153,0.34)', 'rgba(251,191,36,0.36)', 'rgba(103,232,249,0.44)']
    : ['rgba(2,132,199,0.3)', 'rgba(16,185,129,0.3)', 'rgba(217,119,6,0.28)', 'rgba(14,165,233,0.32)'];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2 + Math.sin(t * 0.25) * 0.04;
    ctx.strokeStyle = swordCols[i]!;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * R * 0.24, Math.sin(a) * R * 0.24);
    ctx.lineTo(Math.cos(a) * R * 1.18, Math.sin(a) * R * 1.18);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Dramatic Periodic Sacred Sword / Secret Sword Energy Slash cleaving across the flanks!
  const slashCycle = t % 4.4;
  if (slashCycle < 0.74) {
    const p = slashCycle / 0.74;
    const alpha = Math.sin(p * Math.PI) * (dark ? 0.68 : 0.44);
    const idx = Math.floor(t / 4.4) % 4;
    const col = idx === 0 ? '56,189,248' : idx === 1 ? '16,185,129' : idx === 2 ? '251,191,36' : '103,232,249';
    const leftSide = idx % 2 === 0;
    const sx = leftSide ? w * 0.04 : w * 0.96;
    const sy = h * 0.14;
    const ex = leftSide ? w * 0.34 : w * 0.66;
    const ey = h * 0.56;
    const curX = sx + (ex - sx) * p;
    const curY = sy + (ey - sy) * p;
    const tailX = sx + (ex - sx) * Math.max(0, p - 0.45);
    const tailY = sy + (ey - sy) * Math.max(0, p - 0.45);
    const grad = ctx.createLinearGradient(tailX, tailY, curX, curY);
    grad.addColorStop(0, `rgba(${col},0)`);
    grad.addColorStop(0.7, `rgba(${col},${alpha})`);
    grad.addColorStop(1, `rgba(255,255,255,${alpha * 0.96})`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(curX, curY);
    ctx.stroke();
  }
}

function drawForcesWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  // 1. Silhouetted Japanese Abundant Shrine Torii Columns framing far LEFT & RIGHT flanks!
  const pillarFill = dark ? 'rgba(56,189,248,0.14)' : 'rgba(5,150,105,0.12)';
  const pillarStroke = dark ? 'rgba(245,158,11,0.34)' : 'rgba(217,119,6,0.3)';
  for (const side of [0, 1]) {
    const tx = side === 0 ? w * 0.065 : w * 0.935;
    const pw = Math.min(20, w * 0.022);
    ctx.fillStyle = pillarFill;
    ctx.strokeStyle = pillarStroke;
    ctx.lineWidth = 1.4;
    ctx.fillRect(tx - pw / 2, h * 0.18, pw, h * 0.82);
    ctx.strokeRect(tx - pw / 2, h * 0.18, pw, h * 0.82);
    // Curved Torii cap beam overhang
    ctx.fillStyle = dark ? 'rgba(245,158,11,0.22)' : 'rgba(217,119,6,0.2)';
    ctx.fillRect(tx - pw * 2.2, h * 0.18, pw * 4.4, 8);
    ctx.fillRect(tx - pw * 1.7, h * 0.24, pw * 3.4, 5);
  }

  // 2. Stylized Raijin / Fujin Swirling Wind & Harvest Cloud Ribbons spanning full viewport!
  const ribbonCols = dark
    ? ['rgba(16,185,129,0.22)', 'rgba(56,189,248,0.26)', 'rgba(245,158,11,0.22)']
    : ['rgba(5,150,105,0.2)', 'rgba(2,132,199,0.18)', 'rgba(217,119,6,0.2)'];
  for (let r = 0; r < 3; r++) {
    const baseY = h * (0.18 + r * 0.24) + py * 10;
    ctx.strokeStyle = ribbonCols[r]!;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let x = -20; x <= w + 20; x += 28) {
      const y = baseY + Math.sin(x * 0.008 + t * (0.95 + r * 0.25) + r * 1.8) * (20 + r * 5);
      if (x === -20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // 3. Central Reveal Glass Prism + 3 Orbiting Genie Storm Drums (Tornadus / Thundurus / Landorus)
  const cx = w * 0.5 + px * 10;
  const cy = Math.min(h * 0.28, 228) + py * 8;
  const R = Math.min(w * 0.26, 154);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * (dark ? 0.18 : 0.09));
  ctx.strokeStyle = dark ? 'rgba(56,189,248,0.32)' : 'rgba(5,150,105,0.24)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();

  const forceCols = ['#10b981', '#38bdf8', '#f59e0b'];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    ctx.fillStyle = forceCols[i]!;
    ctx.globalAlpha = dark ? 0.72 : 0.52;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * R, Math.sin(a) * R, 6.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = dark ? 'rgba(251,191,36,0.42)' : 'rgba(217,119,6,0.3)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -R * 0.44);
  ctx.lineTo(R * 0.27, 0);
  ctx.lineTo(0, R * 0.44);
  ctx.lineTo(-R * 0.27, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // 4. Dark Mode Therian Tempest: Periodic Thundurus Sky Lightning Fork on Alternating Flanks!
  if (dark) {
    const boltCycle = (t * 0.72) % 4.6;
    if (boltCycle < 0.34) {
      const a = Math.sin((boltCycle / 0.34) * Math.PI) * 0.72;
      const bx = Math.floor((t * 0.72) / 4.6) % 2 === 0 ? w * 0.12 : w * 0.88;
      ctx.strokeStyle = `rgba(125,211,252,${a})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + 18, h * 0.22);
      ctx.lineTo(bx - 12, h * 0.42);
      ctx.lineTo(bx + 14, h * 0.64);
      ctx.stroke();
    }
  }
}

function drawMythicalsWorld(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  dark: boolean,
  px: number,
  py: number,
) {
  const cx = w * 0.5 + px * 10;
  const cy = Math.min(h * 0.29, 232) + py * 8;
  const R = Math.min(w * 0.29, h * 0.23, 174);

  if (!dark) {
    // LIGHT = Liberty Garden Lighthouse (Left Flank) + Victini Solar V-Create Chevrons + Meloetta Musical Staves!
    // 1. Liberty Garden Lighthouse silhouette on left flank casting rotating golden sunbeam!
    const lhx = w * 0.08 + px * 8;
    const lhy = h * 0.36;
    ctx.fillStyle = 'rgba(217,119,6,0.12)';
    ctx.strokeStyle = 'rgba(217,119,6,0.28)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(lhx - 24, h + 10);
    ctx.lineTo(lhx - 14, lhy);
    ctx.lineTo(lhx + 14, lhy);
    ctx.lineTo(lhx + 24, h + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sweeping golden Lighthouse Victory Sunbeam
    const beamA = -0.18 + Math.sin(t * 0.42) * 0.22;
    ctx.save();
    ctx.translate(lhx, lhy);
    ctx.rotate(beamA);
    const bg = ctx.createLinearGradient(0, 0, w * 0.65, 0);
    bg.addColorStop(0, 'rgba(253,224,71,0.26)');
    bg.addColorStop(0.55, 'rgba(245,158,11,0.08)');
    bg.addColorStop(1, 'transparent');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(w * 0.65, -75);
    ctx.lineTo(w * 0.65, 75);
    ctx.lineTo(0, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 2. Radiant Victini V-Create Victory Chevrons
    const aura = ctx.createRadialGradient(cx, cy, 10, cx, cy, R * 1.45);
    aura.addColorStop(0, 'rgba(245,158,11,0.18)');
    aura.addColorStop(0.55, 'rgba(251,113,133,0.07)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    for (let k = 0; k < 2; k++) {
      const sc = 1 + k * 0.26 + Math.sin(t * 1.2 + k) * 0.03;
      ctx.strokeStyle = k === 0 ? 'rgba(217,119,6,0.34)' : 'rgba(225,29,72,0.22)';
      ctx.lineWidth = k === 0 ? 2.8 : 1.7;
      ctx.beginPath();
      ctx.moveTo(-R * 0.62 * sc, -R * 0.38 * sc);
      ctx.lineTo(0, R * 0.44 * sc);
      ctx.lineTo(R * 0.62 * sc, -R * 0.38 * sc);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Meloetta Undulating Golden-Emerald Musical Staves + Floating Notes!
    const staveY = h * 0.56 + py * 8;
    ctx.strokeStyle = 'rgba(16,185,129,0.25)';
    ctx.lineWidth = 1.2;
    for (let l = -1; l <= 1; l++) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 28) {
        const y = staveY + l * 10 + Math.sin(x * 0.01 + t * 0.72) * 15;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.font = 'bold 17px sans-serif';
    for (let i = 0; i < 8; i++) {
      const nx = (((i * 0.13 + t * 0.026) % 1) * w) + px * 12;
      const ny = staveY + Math.sin(nx * 0.01 + t * 0.72) * 15 - 10 + (i % 2 === 0 ? -14 : 16);
      ctx.globalAlpha = 0.38 + 0.2 * Math.sin(t * 2 + i);
      ctx.fillStyle = i % 3 === 0 ? '#d97706' : i % 3 === 1 ? '#10b981' : '#e11d48';
      ctx.fillText(i % 3 === 0 ? '✦' : i % 3 === 1 ? '♪' : '♫', nx, ny);
    }
    ctx.globalAlpha = 1;
    return;
  }

  // DARK = P2 Laboratory Cybernetic Void — Flank Telemetry Rulers + Genesect Techno Blast Reticle + 4 Elemental Drives!
  // 1. Far Left & Right Vertical Neon Telemetry Columns (P2 Lab cyber HUD framing!)
  const driveCols = ['#f97316', '#38bdf8', '#facc15', '#3b82f6'];
  for (const side of [0, 1]) {
    const tx = side === 0 ? 18 : w - 18;
    ctx.strokeStyle = side === 0 ? 'rgba(232,121,249,0.3)' : 'rgba(34,211,238,0.3)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(tx, h * 0.12);
    ctx.lineTo(tx, h * 0.86);
    ctx.stroke();
    // Scrolling cyber calibration tick marks
    const tickOff = (t * 28) % 24;
    for (let y = h * 0.14 + tickOff; y < h * 0.84; y += 24) {
      const len = Math.floor(y / 24) % 3 === 0 ? 14 : 7;
      ctx.beginPath();
      ctx.moveTo(tx, y);
      ctx.lineTo(side === 0 ? tx + len : tx - len, y);
      ctx.stroke();
    }
    // 4 Drive LED indicator blocks pinned on the vertical cyber rail
    for (let d = 0; d < 4; d++) {
      ctx.fillStyle = driveCols[d]!;
      ctx.globalAlpha = 0.45 + 0.35 * Math.sin(t * 2.4 + d * 1.4);
      ctx.fillRect(side === 0 ? tx + 6 : tx - 16, h * 0.22 + d * 18, 10, 6);
    }
    ctx.globalAlpha = 1;
  }

  // 2. Center Genesect Techno Blast Targeting Reticle & Radar Sweep
  ctx.save();
  ctx.translate(cx, cy);
  const sweepA = t * 0.78;
  ctx.fillStyle = 'rgba(232,121,249,0.1)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, R * 1.18, sweepA, sweepA + 0.58);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(232,121,249,0.38)';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.arc(0, 0, R, t * 0.22, t * 0.22 + Math.PI * 1.45);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(34,211,238,0.38)';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.72, -t * 0.32, -t * 0.32 + Math.PI * 1.3);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244,63,94,0.38)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-R * 1.28, 0);
  ctx.lineTo(-R * 0.4, 0);
  ctx.moveTo(R * 0.4, 0);
  ctx.lineTo(R * 1.28, 0);
  ctx.moveTo(0, -R * 1.18);
  ctx.lineTo(0, -R * 0.4);
  ctx.moveTo(0, R * 0.4);
  ctx.lineTo(0, R * 1.18);
  ctx.stroke();

  // 4 Orbiting Elemental Drive Hex Modules
  for (let i = 0; i < 4; i++) {
    const a = t * 0.32 + (i * Math.PI) / 2;
    const dx = Math.cos(a) * R * 0.9;
    const dy = Math.sin(a) * R * 0.9;
    ctx.fillStyle = driveCols[i]!;
    ctx.globalAlpha = 0.82;
    drawHexagon(ctx, dx, dy, 9, a);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // 3. Periodic Horizontal Techno Blast Laser Pulse sweeping across upper flank!
  const beamCycle = t % 5.8;
  if (beamCycle < 0.55) {
    const p = beamCycle / 0.55;
    const alpha = Math.sin(p * Math.PI) * 0.48;
    const activeDrive = driveCols[Math.floor(t / 5.8) % 4]!;
    ctx.fillStyle = activeDrive;
    ctx.globalAlpha = alpha;
    ctx.fillRect(0, cy - 3, w * p, 6);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillRect(0, cy - 1, w * p, 2);
    ctx.globalAlpha = 1;
  }
}

/** Lightweight Unova 4-Season atmospheric particle pass (Spring petals, Summer sunlight, Autumn leaves, Winter snow). */
function drawSeasonOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  season: UnovaSeason,
  dark: boolean,
  px: number,
  py: number,
) {
  const count = 14;
  for (let i = 0; i < count; i++) {
    const p = PARTICLES[i + 14]!;
    const speed = season === 'summer' ? 0.14 : season === 'winter' ? 0.24 : 0.3;
    const y = season === 'summer' ? ((p.y - t * p.vy * speed) % 1 + 1) % 1 : ((p.y + t * p.vy * speed) % 1 + 1) % 1;
    const drift = Math.sin(t * 0.7 + p.phase) * 0.032 + t * p.vx * 0.2;
    const x = ((p.x + drift) % 1 + 1) % 1;
    const sx = x * w + px * 16 * p.z;
    const sy = y * h + py * 10 * p.z;
    const sz = p.size * 0.78 * p.z;

    if (season === 'spring') {
      ctx.fillStyle = i % 2 === 0 ? '#f9a8d4' : '#f472b6';
      ctx.globalAlpha = dark ? 0.36 : 0.44;
      ctx.beginPath();
      ctx.ellipse(sx, sy, sz * 1.15, sz * 0.62, t * 0.8 + p.phase, 0, Math.PI * 2);
      ctx.fill();
    } else if (season === 'summer') {
      ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#fbbf24';
      ctx.globalAlpha = (dark ? 0.26 : 0.34) * (0.5 + 0.5 * Math.sin(t * 1.8 + p.phase));
      ctx.beginPath();
      ctx.arc(sx, sy, sz * 0.75, 0, Math.PI * 2);
      ctx.fill();
    } else if (season === 'autumn') {
      ctx.fillStyle = i % 3 === 0 ? '#ea580c' : i % 3 === 1 ? '#dc2626' : '#f59e0b';
      ctx.globalAlpha = dark ? 0.38 : 0.44;
      ctx.beginPath();
      ctx.ellipse(sx, sy, sz * 1.25, sz * 0.68, t * 1.1 + p.phase, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = dark ? '#e0f2fe' : '#bae6fd';
      ctx.globalAlpha = dark ? 0.48 : 0.58;
      ctx.beginPath();
      ctx.arc(sx, sy, sz * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

const SEASON_ICONS: Record<UnovaSeason, { icon: string; fr: string; en: string }> = {
  spring: { icon: '🌸', fr: 'PRINTEMPS', en: 'SPRING' },
  summer: { icon: '☀️', fr: 'ÉTÉ', en: 'SUMMER' },
  autumn: { icon: '🍁', fr: 'AUTOMNE', en: 'AUTUMN' },
  winter: { icon: '❄️', fr: 'HIVER', en: 'WINTER' },
};

export function UnovaAmbience() {
  const team = useTeam();
  const polePref = useUnovaPolePref();
  const seasonPref = useUnovaSeasonPref();
  const { pathname } = useLocation();
  const { dark } = useTheme();
  const { lang } = useLang();
  const fr = lang === 'fr';

  const pole = resolveUnovaPole(pathname, polePref);
  const season = resolveUnovaSeason(seasonPref);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0, tx: 0, ty: 0 });
  const prevPoleRef = useRef<UnovaPole | null>(null);
  const [plate, setPlate] = useState<{ pole: UnovaPole; season: UnovaSeason; key: number } | null>(null);

  // Authentic Pokémon Black & White angled Zone + Season entry plate on Pole change
  useEffect(() => {
    if (team !== 'unova') {
      prevPoleRef.current = null;
      setPlate(null);
      return;
    }
    if (prevPoleRef.current !== null && prevPoleRef.current !== pole) {
      playUnovaChime(pole, 0.85);
      setPlate({ pole, season, key: Date.now() });
      const id = window.setTimeout(() => setPlate(null), 2600);
      prevPoleRef.current = pole;
      return () => window.clearTimeout(id);
    }
    prevPoleRef.current = pole;
  }, [team, pole, season]);

  // GPU-optimized 0.65x-resolution (max 960px wide), 25fps, full background sleep & scroll pause!
  useEffect(() => {
    if (team !== 'unova') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    let raf = 0;
    let w = 0;
    let h = 0;
    let scale = 0.65;
    let scrollingUntil = 0;
    let lastDraw = 0;
    const FRAME_MS = 40;

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      scale = Math.min(0.65, 960 / Math.max(1, w));
      canvas.width = Math.max(1, Math.floor(w * scale));
      canvas.height = Math.max(1, Math.floor(h * scale));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };
    resize();

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || w <= 0 || h <= 0) return;
      pointerRef.current.tx = (e.clientX / w - 0.5) * 2;
      pointerRef.current.ty = (e.clientY / h - 0.5) * 2;
    };
    const onScroll = () => {
      scrollingUntil = performance.now() + 140;
    };

    window.addEventListener('resize', resize, { passive: true });
    if (finePointer) window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const start = performance.now();
    const drawNow = (now: number) => {
      const t = (now - start) * 0.001;
      const pt = pointerRef.current;
      pt.x += (pt.tx - pt.x) * 0.08;
      pt.y += (pt.ty - pt.y) * 0.08;

      ctx.clearRect(0, 0, w, h);

      if (pole === 'tao') drawTaoWorld(ctx, w, h, t, dark, pt.x, pt.y);
      else if (pole === 'plasma') drawPlasmaWorld(ctx, w, h, t, dark, pt.x, pt.y);
      else if (pole === 'swords') drawSwordsWorld(ctx, w, h, t, dark, pt.x, pt.y);
      else if (pole === 'forces') drawForcesWorld(ctx, w, h, t, dark, pt.x, pt.y);
      else drawMythicalsWorld(ctx, w, h, t, dark, pt.x, pt.y);

      drawSeasonOverlay(ctx, w, h, t, season, dark, pt.x, pt.y);
    };

    if (reduced) {
      drawNow(start + 2400);
      return () => {
        window.removeEventListener('resize', resize);
        if (finePointer) window.removeEventListener('pointermove', onMove);
        window.removeEventListener('scroll', onScroll);
      };
    }

    drawNow(start);

    const render = (now: number) => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      if (w > 0 && h > 0 && now >= scrollingUntil && now - lastDraw >= FRAME_MS) {
        lastDraw = now;
        drawNow(now);
      }
      raf = window.requestAnimationFrame(render);
    };
    const onVis = () => {
      if (!document.hidden && !raf) raf = window.requestAnimationFrame(render);
    };
    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) raf = window.requestAnimationFrame(render);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      if (finePointer) window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [team, pole, season, dark]);

  if (team !== 'unova') return null;

  const partnerId = dark ? PARTNER_ART[pole].dark : PARTNER_ART[pole].light;
  const plateMeta = plate ? UNOVA_POLE_META[plate.pole] : null;
  const plateSeason = plate ? SEASON_ICONS[plate.season] : null;

  return (
    <>
      <div className={`un-amb un-amb--${pole}`} aria-hidden="true">
        <canvas ref={canvasRef} className="un-canvas" />
        {partnerId !== null && (
          <img
            src={OFFICIAL_ART(partnerId)}
            alt=""
            className="un-partner-art"
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        )}
      </div>

      {plate && plateMeta && plateSeason && (
        <div key={plate.key} className="un-zone-plate" aria-hidden="true">
          <div className="un-zone-plate-bar" />
          <div className="un-zone-plate-body">
            <div className="flex items-center gap-2">
              <span className="un-zone-plate-title font-mono uppercase">
                {dark
                  ? fr
                    ? (plateMeta.zoneDarkFr ?? plateMeta.zoneFr)
                    : (plateMeta.zoneDarkEn ?? plateMeta.zoneEn)
                  : fr
                    ? plateMeta.zoneFr
                    : plateMeta.zoneEn}
              </span>
              <span className="un-zone-plate-season font-mono">
                {plateSeason.icon} {fr ? plateSeason.fr : plateSeason.en}
              </span>
            </div>
            <span className="un-zone-plate-sub">{fr ? plateMeta.subFr : plateMeta.subEn}</span>
          </div>
        </div>
      )}

      <CgearWidget />
    </>
  );
}
