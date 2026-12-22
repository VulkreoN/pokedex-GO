/**
 * Act III of "Les Chroniques de Sinnoh" — True 3D Multi-Surface Distortion World & Giratina Screamer!
 *
 * Real 3D Pokémon Platinum Escher architecture where FLOORS, VERTICAL WALLS, and UPSIDE-DOWN CEILINGS
 * coexist simultaneously in 3D `(x, y, z)` space — NO fake text labels telling you which way gravity flips!
 *   - Drag freely 360° around the 3D monuments and tilt vertically (-65° to +65°) to peek UNDER ceilings,
 *     behind rear cliffs, and around 90° exterior wall corners to spot hidden paths!
 *   - Automatic edge-to-edge 3D graph adjacency: walk seamlessly from horizontal floors up vertical walls,
 *     wrap upside-down underneath floating ceilings (with upward-pointing stalactites!), and step through
 *     paired spatial rifts (`1`↔`1`) across disconnected Escher shards!
 *   - Effortless controls from ANY 3D camera angle:
 *       * Click/tap any visible 3D floor, wall, or ceiling tile to auto-walk right across corners!
 *       * Screen-aligned keyboard (Arrows / WASD / ZQSD) & tactile D-Pad automatically pick the neighbor
 *         best matching your pressed screen direction from the current camera viewpoint!
 *       * Quick camera peek buttons (`⬇ Dessus` / `⬆ Plafond` / `🎯 Joueur`) + `↩ Annuler` undo stack.
 *   - Climax: Stepping onto the Abyssal Altar (`A`) at the end of Sector III unleashes the iconic
 *     Pokémon Platinum Giratina (Origin Forme) full-frame Screamer + `Battle! Giratina` OST!
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playPokemonCry } from '../lib/cry.js';
import { playG4BattleSfx, playSinnohTrack } from '../lib/cynthiaAudio.js';
import { feedback } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  DPPT_SPRITE,
  ITEM_SPRITE,
  completeDistortionWorld,
  type SinnohDistortionMode,
} from '../lib/sinnohQuest.js';
import { Button, Sheet } from './ui.js';

export type NormalId = '+y' | '-y' | '+x' | '-x' | '+z' | '-z';
export type Tile3DKind = '#' | 'S' | 'M' | 'C' | 'K' | 'B' | '1' | '2' | 'W' | 'A';

export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Tile3DSpec {
  x: number;
  y: number;
  z: number;
  n: NormalId;
  k?: Tile3DKind;
}
export interface Tile3D {
  id: string;
  idx: number;
  pos: Vec3;
  normal: NormalId;
  nVec: Vec3;
  uVec: Vec3;
  vVec: Vec3;
  kind: Tile3DKind;
  corners: Vec3[];
  neighbors: number[];
}

interface SectorPalette {
  floorA: string;
  floorB: string;
  wallA: string;
  wallB: string;
  ceilA: string;
  ceilB: string;
  sideDark: string;
  spireLit: string;
  spireDark: string;
  auroraA: string;
  auroraB: string;
}

export interface DistortionSector3D {
  id: 0 | 1 | 2;
  fr: string;
  en: string;
  subFr: string;
  subEn: string;
  accent: string;
  accentSoft: string;
  voidTop: string;
  voidMid: string;
  voidBot: string;
  initYaw: number;
  initPitch: number;
  center: Vec3;
  dist: number;
  palette: SectorPalette;
  tiles: Tile3D[];
}

const NORMAL_BASIS: Record<NormalId, { n: Vec3; u: Vec3; v: Vec3 }> = {
  '+y': { n: { x: 0, y: 1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 } },
  '-y': { n: { x: 0, y: -1, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } },
  '-x': { n: { x: -1, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 } },
  '+x': { n: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } },
  '+z': { n: { x: 0, y: 0, z: 1 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
  '-z': { n: { x: 0, y: 0, z: -1 }, u: { x: -1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
};

const add3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale3 = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const distSq3 = (a: Vec3, b: Vec3): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
const norm3 = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

function buildTileGraph(specs: readonly Tile3DSpec[]): Tile3D[] {
  const tiles: Tile3D[] = specs.map((sp, idx) => {
    const basis = NORMAL_BASIS[sp.n];
    const pos: Vec3 = { x: sp.x, y: sp.y, z: sp.z };
    const h = 0.5;
    const corners: Vec3[] = [
      add3(pos, add3(scale3(basis.u, -h), scale3(basis.v, -h))),
      add3(pos, add3(scale3(basis.u, h), scale3(basis.v, -h))),
      add3(pos, add3(scale3(basis.u, h), scale3(basis.v, h))),
      add3(pos, add3(scale3(basis.u, -h), scale3(basis.v, h))),
    ];
    return {
      id: `${sp.x},${sp.y},${sp.z}:${sp.n}`,
      idx,
      pos,
      normal: sp.n,
      nVec: basis.n,
      uVec: basis.u,
      vVec: basis.v,
      kind: sp.k ?? '#',
      corners,
      neighbors: [],
    };
  });

  // Two 3D tiles are walkable neighbors iff they share an exact 3D edge (2 matching surface corners!)
  // That automatically connects flat floors, 90° concave floor->wall->ceiling seams, and 90° convex pillar wraps!
  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) {
      const a = tiles[i]!;
      const b = tiles[j]!;
      // Prevent opposing faces at the same spot from linking directly
      if (dot3(a.nVec, b.nVec) < -0.5) continue;
      let shared = 0;
      for (const ca of a.corners) {
        for (const cb of b.corners) {
          if (distSq3(ca, cb) < 0.0025) {
            shared++;
            break;
          }
        }
      }
      if (shared === 2) {
        a.neighbors.push(j);
        b.neighbors.push(i);
      }
    }
  }
  return tiles;
}

const t3 = (x: number, y: number, z: number, n: NormalId, k: Tile3DKind = '#'): Tile3DSpec => ({ x, y, z, n, k });

export const DISTORTION_ZONES: readonly DistortionSector3D[] = [
  {
    id: 0,
    fr: 'Secteur I · Le Labyrinthe Suspendu',
    en: 'Sector I · The Suspended Labyrinth',
    subFr: 'Grimpe la paroi, trouve le Sceau caché sous le plafond inversé pour matérialiser le pont !',
    subEn: 'Climb the wall and find the Seal hidden under the inverted ceiling to materialize the bridge!',
    accent: '#38bdf8',
    accentSoft: 'rgba(56,189,248,0.28)',
    voidTop: '#040a1c',
    voidMid: '#102247',
    voidBot: '#060c1b',
    initYaw: -0.44,
    initPitch: 0.44,
    center: { x: 0.1, y: 1.35, z: -0.2 },
    dist: 13.6,
    palette: {
      floorA: '#50769c',
      floorB: '#5c84ad',
      wallA: '#655694',
      wallB: '#7363a6',
      ceilA: '#3e8494',
      ceilB: '#4995a6',
      sideDark: '#1b2840',
      spireLit: '#1a2c47',
      spireDark: '#0d1729',
      auroraA: 'rgba(56,189,248,0.24)',
      auroraB: 'rgba(129,140,248,0.18)',
    },
    tiles: buildTileGraph([
      // 1. Entry Floor (+y, y=0) with tempting false spurs
      t3(-2, 0, 2, '+y', 'S'),
      t3(-1, 0, 2, '+y', 'M'),
      t3(0, 0, 2, '+y'),
      t3(0, 0, 3, '+y'), // false overlook spur
      t3(1, 0, 3, '+y'), // false overlook spur
      t3(0, 0, 1, '+y'),
      t3(1, 0, 1, '+y', 'M'),
      t3(2, 0, 1, '+y'),
      t3(2, 0, 0, '+y'),
      // 2. East Vertical Wall climbing UP (-x, x=2.5) with cliff balcony branch
      t3(2.5, 0.5, 0, '-x'),
      t3(2.5, 0.5, 1, '-x'), // false wall ledge
      t3(2.5, 1.5, 0, '-x', 'C'), // crumbling climb (no seal before it -> zero softlock)
      t3(2.5, 1.5, -1, '-x', 'M'),
      t3(2.5, 2.5, -1, '-x'),
      t3(2.5, 2.5, 0, '-x'), // false high balcony
      t3(2.5, 2.5, -2, '-x'),
      // 3. Upside-Down Ceiling Vault (-y, y=3.0) — tilt camera UP underneath to spot the hidden Seal!
      t3(2, 3, -2, '-y'),
      t3(1, 3, -2, '-y', 'M'),
      t3(1, 3, -1, '-y'), // dead-end ceiling branch
      t3(1, 3, 0, '-y'), // dead-end ceiling branch
      t3(0, 3, -2, '-y'),
      t3(-1, 3, -2, '-y'),
      t3(-1, 3, -1, '-y', 'M'),
      t3(-1, 3, 0, '-y', 'K'), // HIDDEN SEAL under the upside-down ceiling!
      t3(-2, 3, -2, '-y'),
      // 4. West Vertical Wall descending (+x, x=-2.5) down to the Sealed Bridge & Exit Portal
      t3(-2.5, 2.5, -2, '+x'),
      t3(-2.5, 1.5, -2, '+x', 'M'),
      t3(-2.5, 1.5, -1, '+x'),
      t3(-2.5, 0.5, -1, '+x'),
      // 5. Lower Exit Island (+y, y=0) separated from Entry Floor -> Sealed Bridge B -> Portal W!
      t3(-2, 0, -1, '+y'),
      t3(-2, 0, -2, '+y', 'B'),
      t3(-2, 0, -3, '+y', 'B'),
      t3(-1, 0, -3, '+y', 'W'),
    ]),
  },
  {
    id: 1,
    fr: 'Secteur II · La Spirale des Failles',
    en: 'Sector II · The Spiral of Rifts',
    subFr: 'Allume les 2 Sceaux (paroi arrière & îlot inférieur) via les failles pour ouvrir le pont du plafond !',
    subEn: 'Ignite both Seals (rear cliff & lower shard) via paired rifts to open the ceiling bridge!',
    accent: '#e879f9',
    accentSoft: 'rgba(232,121,249,0.28)',
    voidTop: '#120624',
    voidMid: '#2a1348',
    voidBot: '#0b0518',
    initYaw: -0.36,
    initPitch: 0.36,
    center: { x: -0.2, y: 1.2, z: -0.6 },
    dist: 15.0,
    palette: {
      floorA: '#64548a',
      floorB: '#72609c',
      wallA: '#4e6f99',
      wallB: '#5a7fad',
      ceilA: '#8b4a8c',
      ceilB: '#9c569e',
      sideDark: '#231838',
      spireLit: '#291b42',
      spireDark: '#130b22',
      auroraA: 'rgba(232,121,249,0.22)',
      auroraB: 'rgba(139,92,246,0.18)',
    },
    tiles: buildTileGraph([
      // 1. Entry Floor (+y, y=0)
      t3(-2, 0, 2, '+y', 'S'),
      t3(-1, 0, 2, '+y'),
      t3(0, 0, 2, '+y', 'M'),
      t3(0, 0, 3, '+y'), // decoy overlook
      t3(1, 0, 3, '+y'), // decoy overlook
      t3(1, 0, 2, '+y'),
      t3(2, 0, 2, '+y'),
      t3(2, 0, 1, '+y'),
      t3(2, 0, 0, '+y'),
      // 2. East Inner Wall climbing UP (-x, x=2.5)
      t3(2.5, 0.5, 0, '-x'),
      t3(2.5, 1.5, 0, '-x'),
      t3(2.5, 1.5, 1, '-x'), // decoy wall ledge
      t3(2.5, 2.5, 0, '-x'),
      t3(2.5, 2.5, -1, '-x', 'C'), // crumbling climb (before both seals -> zero softlock)
      t3(2.5, 2.5, -2, '-x'),
      // 3. Upper Upside-Down Ceiling Vault (-y, y=3.0) with Rift 1 & Locked Exit Bridge B -> W
      t3(2, 3, -2, '-y'),
      t3(1, 3, -2, '-y'),
      t3(0, 3, -2, '-y', 'M'),
      t3(0, 3, -1, '-y'),
      t3(0, 3, 0, '-y'),
      t3(-1, 3, 0, '-y', '1'), // Rift 1 -> Hidden Rear Cliff!
      t3(-1, 3, -2, '-y'),
      t3(-2, 3, -2, '-y', 'B'), // Sealed Bridge tile 1 (unlocks once BOTH K are lit!)
      t3(-3, 3, -2, '-y', 'B'), // Sealed Bridge tile 2
      t3(-3, 3, -1, '-y', 'W'), // Sector II Exit Portal!
      // 4. Hidden Rear Vertical Cliff (-z, z=-3.5 — spin camera 180° behind!)
      t3(-1, 2.5, -3.5, '-z', '1'), // Rift 1 twin
      t3(0, 2.5, -3.5, '-z'),
      t3(1, 2.5, -3.5, '-z', 'M'),
      t3(1, 1.5, -3.5, '-z'),
      t3(1, 0.5, -3.5, '-z'),
      t3(2, 0.5, -3.5, '-z', 'K'), // SEAL #1 on hidden rear cliff!
      t3(0, 0.5, -3.5, '-z'),
      t3(-1, 0.5, -3.5, '-z', 'M'),
      t3(-2, 0.5, -3.5, '-z'),
      t3(-2, 1.5, -3.5, '-z', '2'), // Rift 2 -> West Wall & Lower Suspended Island!
      // 5. West Wall (+x, x=-2.5) + Suspended Basement Floor (+y, y=-1) holding SEAL #2!
      t3(-2.5, 0.5, 1, '+x', '2'), // Rift 2 twin
      t3(-2.5, -0.5, 1, '+x'),
      t3(-2, -1, 1, '+y'), // Suspended lower shard underneath entry floor!
      t3(-1, -1, 1, '+y', 'M'),
      t3(0, -1, 1, '+y', 'K'), // SEAL #2 beneath the main terrace!
      t3(-2.5, 0.5, 0, '+x'),
      t3(-2.5, 1.5, 0, '+x', 'M'),
      t3(-2.5, 2.5, 0, '+x'),
      t3(-2.5, 2.5, -1, '+x'),
      t3(-2.5, 2.5, -2, '+x'), // Connects straight up to the Ceiling Sealed Bridge (-2, 3, -2, '-y', 'B')!
    ]),
  },
  {
    id: 2,
    fr: 'Secteur III · La Cathédrale de Giratina',
    en: 'Sector III · Giratina’s Cathedral',
    subFr: 'Traverse les 6 faces de l’abîme et allume les 2 Sceaux pour ouvrir le pont vers Giratina…',
    subEn: 'Traverse all 6 abyssal faces and ignite both Seals to open the bridge to Giratina…',
    accent: '#fb7185',
    accentSoft: 'rgba(244,63,94,0.34)',
    voidTop: '#14040c',
    voidMid: '#2f0c20',
    voidBot: '#0a0207',
    initYaw: -0.46,
    initPitch: 0.34,
    center: { x: 0.1, y: 0.9, z: -1.2 },
    dist: 16.4,
    palette: {
      floorA: '#6b4d6e',
      floorB: '#7a587d',
      wallA: '#4e5d8a',
      wallB: '#5c6d9e',
      ceilA: '#8a3c5c',
      ceilB: '#9e476b',
      sideDark: '#241321',
      spireLit: '#2b1424',
      spireDark: '#130710',
      auroraA: 'rgba(244,63,94,0.25)',
      auroraB: 'rgba(245,158,11,0.16)',
    },
    tiles: buildTileGraph([
      // 1. Entry Terrace (+y, y=0)
      t3(-2, 0, 2, '+y', 'S'),
      t3(-1, 0, 2, '+y'),
      t3(-1, 0, 3, '+y'), // false overlook
      t3(0, 0, 2, '+y', 'M'),
      t3(1, 0, 2, '+y'),
      // 2. Convex Front Drop-Wall plunging straight DOWN (+z, z=2.5)
      t3(1, -0.5, 2.5, '+z'),
      t3(1, -1.5, 2.5, '+z'),
      t3(2, -1.5, 2.5, '+z', 'C'), // crumbling plunge (before both seals -> zero softlock)
      t3(2, -0.5, 2.5, '+z'),
      t3(2, 0.5, 2.5, '+z'), // decoy front balcony
      // 3. Exterior East Wall wrapping 90° around the pillar (+x, x=2.5) -> SEAL #1 tucked below!
      t3(2.5, -0.5, 2, '+x'),
      t3(2.5, 0.5, 2, '+x'),
      t3(2.5, 0.5, 1, '+x', 'M'),
      t3(2.5, -0.5, 1, '+x'),
      t3(2.5, -1.5, 1, '+x', 'K'), // SEAL #1 on exterior lower east cliff!
      t3(2.5, 1.5, 1, '+x'),
      t3(2.5, 2.5, 1, '+x'),
      t3(2.5, 2.5, 0, '+x'),
      // 4. Rear Exterior Wall wrapping behind (-z, z=-0.5) -> Rift 1
      t3(2, 2.5, -0.5, '-z'),
      t3(1, 2.5, -0.5, '-z'),
      t3(1, 3.5, -0.5, '-z'), // decoy spire perch
      t3(0, 2.5, -0.5, '-z', 'M'),
      t3(0, 1.5, -0.5, '-z'),
      t3(-1, 1.5, -0.5, '-z', '1'), // Rift 1 -> Upside-Down Ceiling!
      // 5. High Upside-Down Ceiling Vault (-y, y=3.0) -> Rift 2
      t3(-1, 3, 0, '-y', '1'), // Rift 1 twin
      t3(-1, 3, -1, '-y', 'M'),
      t3(-2, 3, -1, '-y'), // decoy ceiling dead-end
      t3(-2, 3, 0, '-y'), // decoy ceiling dead-end
      t3(-1, 3, -2, '-y'),
      t3(0, 3, -2, '-y'),
      t3(1, 3, -2, '-y'),
      t3(1, 3, -3, '-y', '2'), // Rift 2 -> Deep Inner Cliff (-x)!
      // 6. Deep Inner Cliff (-x, x=2.5 — 6th unique 3D face!) holding SEAL #2!
      t3(2.5, 2.5, -3, '-x', '2'), // Rift 2 twin
      t3(2.5, 1.5, -3, '-x'),
      t3(2.5, 0.5, -3, '-x', 'M'),
      t3(2.5, 0.5, -4, '-x'),
      t3(2.5, 1.5, -4, '-x', 'K'), // SEAL #2 on deep inner cliff!
      // 7. Deep Abyss Floor (+y, y=0) + Sealed Bridge B -> Giratina's Abyssal Altar (A)!
      t3(2, 0, -3, '+y'),
      t3(1, 0, -3, '+y'),
      t3(0, 0, -3, '+y', 'M'),
      t3(-1, 0, -3, '+y'), // decorative overlook spur
      t3(-2, 0, -3, '+y'),
      t3(-2.5, 0.5, -3, '+x'), // decorative west spire buttress
      t3(0, 0, -4, '+y', 'B'), // Sealed Ethereal Bridge 1 (unlocks once BOTH K are lit!)
      t3(0, 0, -5, '+y', 'B'), // Sealed Ethereal Bridge 2
      t3(0, 0, -6, '+y', 'A'), // Giratina's Abyssal Altar -> SCREAMER!
    ]),
  },
];

interface ProjectedPt {
  x: number;
  y: number;
  z: number;
  scale: number;
}
interface ProjectedHitPoly {
  tileIdx: number;
  pts: Vec2[];
  depth: number;
}
interface Particle3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: 'dot' | 'shard' | 'ring';
}
interface HistorySnapshot {
  tileIdx: number;
  broken: number[];
  revealed: number[];
  seals: number[];
  stepsCount: number;
}

const GIRATINA_ORIGIN_PLATINUM_URL =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iv/platinum/10007.png';

export function findStartTileIdx(tiles: readonly Tile3D[]): number {
  const idx = tiles.findIndex((t) => t.kind === 'S');
  return idx >= 0 ? idx : 0;
}

function findTwinRiftIdx(tiles: readonly Tile3D[], kind: '1' | '2', fromIdx: number): number | null {
  for (const t of tiles) {
    if (t.kind === kind && t.idx !== fromIdx) return t.idx;
  }
  return null;
}

function revealIndicesAround(tiles: readonly Tile3D[], fromIdx: number): number[] {
  const out: number[] = [];
  const origin = tiles[fromIdx];
  if (!origin) return out;
  for (const t of tiles) {
    if (t.kind === 'M' && distSq3(t.pos, origin.pos) <= 4.5) {
      out.push(t.idx);
    }
  }
  return out;
}

function countSectorSeals(tiles: readonly Tile3D[]): number {
  let n = 0;
  for (const t of tiles) if (t.kind === 'K') n++;
  return n;
}

function areBridgesUnlocked(tiles: readonly Tile3D[], sealsLit: Set<number>): boolean {
  const total = countSectorSeals(tiles);
  return total === 0 || sealsLit.size >= total;
}

function canStandOnTile(
  tiles: readonly Tile3D[],
  idx: number,
  revealed: Set<number>,
  broken: Set<number>,
  sealsLit: Set<number>,
): boolean {
  const t = tiles[idx];
  if (!t) return false;
  if (broken.has(idx)) return false;
  if (t.kind === 'M' && !revealed.has(idx)) return false;
  if (t.kind === 'B' && !areBridgesUnlocked(tiles, sealsLit)) return false;
  return true;
}

/** Shortest safe path along the 3D wall/ceiling graph (avoids shattering C tiles unnecessarily). */
function findPath3D(
  tiles: readonly Tile3D[],
  fromIdx: number,
  toIdx: number,
  revealed: Set<number>,
  broken: Set<number>,
  sealsLit: Set<number>,
): number[] {
  if (fromIdx === toIdx) return [];
  const dist = new Map<number, number>([[fromIdx, 0]]);
  const prev = new Map<number, number>();
  const heap: { idx: number; cost: number }[] = [{ idx: fromIdx, cost: 0 }];

  while (heap.length > 0) {
    let best = 0;
    for (let i = 1; i < heap.length; i++) {
      if (heap[i]!.cost < heap[best]!.cost) best = i;
    }
    const cur = heap.splice(best, 1)[0]!;
    if (cur.cost > (dist.get(cur.idx) ?? Infinity)) continue;
    if (cur.idx === toIdx) break;

    const curTile = tiles[cur.idx]!;
    // Stop auto-walk on spatial rifts unless clicked directly
    if (cur.idx !== fromIdx && (curTile.kind === '1' || curTile.kind === '2')) continue;

    for (const nxt of curTile.neighbors) {
      const nt = tiles[nxt]!;
      const ok =
        nt.kind === 'M' ? !broken.has(nxt) : canStandOnTile(tiles, nxt, revealed, broken, sealsLit);
      if (!ok) continue;
      const stepCost = nt.kind === 'C' && nxt !== toIdx ? 16 : 1;
      const nextCost = cur.cost + stepCost;
      if (nextCost < (dist.get(nxt) ?? Infinity)) {
        dist.set(nxt, nextCost);
        prev.set(nxt, cur.idx);
        heap.push({ idx: nxt, cost: nextCost });
      }
    }
  }

  if (!prev.has(toIdx)) return [];
  const out: number[] = [];
  let cur = toIdx;
  while (cur !== fromIdx) {
    out.push(cur);
    const p = prev.get(cur);
    if (p === undefined) return [];
    cur = p;
  }
  out.reverse();
  return out;
}

/** Pure BFS solver exported for unit tests: mathematically proves every 3D sculpture + Seal bridge is 100% solvable! */
export function solveDistortionSectorMinSteps(tiles: readonly Tile3D[]): number | null {
  const start = findStartTileIdx(tiles);
  const initRev = new Set<number>(revealIndicesAround(tiles, start));
  interface Node {
    idx: number;
    broken: number[];
    seals: number[];
    rev: Set<number>;
    steps: number;
  }
  const sig = (n: Node) =>
    `${n.idx}|${[...n.seals].sort((a, b) => a - b).join(',')}|${[...n.broken].sort((a, b) => a - b).join(',')}`;
  const startNode: Node = { idx: start, broken: [], seals: [], rev: initRev, steps: 0 };
  const q: Node[] = [startNode];
  const seen = new Set<string>([sig(startNode)]);

  while (q.length > 0) {
    const cur = q.shift()!;
    const curT = tiles[cur.idx]!;
    if (curT.kind === 'W' || curT.kind === 'A') return cur.steps;
    const brokenSet = new Set(cur.broken);
    const sealsSet = new Set(cur.seals);
    for (const nxt of curT.neighbors) {
      if (!canStandOnTile(tiles, nxt, cur.rev, brokenSet, sealsSet)) continue;
      const nt = tiles[nxt]!;
      const nextBroken = curT.kind === 'C' ? [...cur.broken, cur.idx] : cur.broken;
      let landed = nxt;
      if (nt.kind === '1' || nt.kind === '2') {
        const twin = findTwinRiftIdx(tiles, nt.kind, nxt);
        if (twin !== null) landed = twin;
      }
      const landedT = tiles[landed]!;
      const nextSeals =
        landedT.kind === 'K' && !sealsSet.has(landed) ? [...cur.seals, landed] : cur.seals;
      const nextRev = new Set(cur.rev);
      for (const r of revealIndicesAround(tiles, landed)) nextRev.add(r);
      const nextNode: Node = {
        idx: landed,
        broken: nextBroken,
        seals: nextSeals,
        rev: nextRev,
        steps: cur.steps + 1,
      };
      const s = sig(nextNode);
      if (seen.has(s)) continue;
      seen.add(s);
      q.push(nextNode);
    }
  }
  return null;
}

function pointInPoly(pt: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface Cam3D {
  yaw: number;
  pitch: number;
  dist: number;
  target: Vec3;
  cx: number;
  cy: number;
  fov: number;
  camWorld: Vec3;
}

function makeCam3D(yaw: number, pitch: number, dist: number, target: Vec3, cx: number, cy: number, fov: number): Cam3D {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const camWorld: Vec3 = {
    x: target.x + dist * cp * syaw,
    y: target.y + dist * sp,
    z: target.z + dist * cp * cyaw,
  };
  return { yaw, pitch, dist, target, cx, cy, fov, camWorld };
}

function project3D(p: Vec3, cam: Cam3D): ProjectedPt {
  const qx = p.x - cam.target.x;
  const qy = p.y - cam.target.y;
  const qz = p.z - cam.target.z;
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const x1 = qx * cy - qz * sy;
  const z1 = qx * sy + qz * cy;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const y2 = qy * cp - z1 * sp;
  const depth = Math.max(0.8, cam.dist - qy * sp - z1 * cp);
  const scale = cam.fov / depth;
  return {
    x: cam.cx + x1 * scale,
    y: cam.cy - y2 * scale,
    z: depth,
    scale,
  };
}

function drawQuad(ctx: CanvasRenderingContext2D, pts: readonly Vec2[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  ctx.lineTo(pts[1]!.x, pts[1]!.y);
  ctx.lineTo(pts[2]!.x, pts[2]!.y);
  ctx.lineTo(pts[3]!.x, pts[3]!.y);
  ctx.closePath();
}

function quadInset(pts: readonly Vec2[], t: number): Vec2[] {
  const cx = (pts[0]!.x + pts[1]!.x + pts[2]!.x + pts[3]!.x) * 0.25;
  const cy = (pts[0]!.y + pts[1]!.y + pts[2]!.y + pts[3]!.y) * 0.25;
  return pts.map((p) => ({ x: cx + (p.x - cx) * t, y: cy + (p.y - cy) * t }));
}

function shadeHex(hex: string, factor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}

const KEY_LIGHT = norm3({ x: 0.32, y: 0.72, z: 0.56 });

function surfaceOrientationBadge(n: NormalId, fr: boolean): { text: string; bg: string } {
  if (n === '+y') return { text: fr ? 'Sol' : 'Floor', bg: '#38bdf8' };
  if (n === '-y') return { text: fr ? 'Plafond inversé' : 'Upside-Down Ceiling', bg: '#e879f9' };
  return { text: fr ? 'Mur vertical' : 'Vertical Wall', bg: '#a78bfa' };
}

export function SinnohDistortionSheet({
  open,
  mode,
  onClose,
}: {
  open: boolean;
  mode: SinnohDistortionMode;
  onClose: () => void;
}) {
  const { lang } = useLang();
  const fr = lang === 'fr';

  const [zoneIdx, setZoneIdx] = useState<0 | 1 | 2>(0);
  const [tileIdx, setTileIdx] = useState<number>(() => findStartTileIdx(DISTORTION_ZONES[0]!.tiles));
  const [brokenTiles, setBrokenTiles] = useState<number[]>([]);
  const [litSeals, setLitSeals] = useState<number[]>([]);
  const [stage, setStage] = useState<'explore' | 'screamer'>('explore');
  const [screamerPhase, setScreamerPhase] = useState<'shadow' | 'jump' | 'calm'>('shadow');
  const [warping, setWarping] = useState(false);
  const [muted, setMuted] = useState(false);
  const [stepsCount, setStepsCount] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [hintBanner, setHintBanner] = useState<{ text: string; tone: 'info' | 'warn' | 'good' } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const screamerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const revealedRef = useRef<Map<number, number>>(new Map());
  const bridgeUnlockAtRef = useRef<number | null>(null);
  const historyRef = useRef<HistorySnapshot[]>([]);
  const visualPosRef = useRef<Vec3>({ ...DISTORTION_ZONES[0]!.tiles[findStartTileIdx(DISTORTION_ZONES[0]!.tiles)]!.pos });
  const visualNormRef = useRef<Vec3>({ ...DISTORTION_ZONES[0]!.tiles[findStartTileIdx(DISTORTION_ZONES[0]!.tiles)]!.nVec });
  const walkHopRef = useRef(0);
  const pathQueueRef = useRef<number[]>([]);
  const polyHitRef = useRef<ProjectedHitPoly[]>([]);
  const lastCamRef = useRef<Cam3D | null>(null);
  const hoverTileRef = useRef<number | null>(null);
  const particlesRef = useRef<Particle3D[]>([]);
  const warpFlashRef = useRef(0);
  const hintTimerRef = useRef<number | null>(null);
  const screamerTimersRef = useRef<number[]>([]);
  const stopMusicRef = useRef<(() => void) | null>(null);
  const dragRef = useRef<{ active: boolean; x: number; y: number; moved: boolean }>({
    active: false,
    x: 0,
    y: 0,
    moved: false,
  });
  const camCtrlRef = useRef({
    yaw: DISTORTION_ZONES[0]!.initYaw,
    pitch: DISTORTION_ZONES[0]!.initPitch,
    targetYaw: DISTORTION_ZONES[0]!.initYaw,
    targetPitch: DISTORTION_ZONES[0]!.initPitch,
  });
  const spritesRef = useRef<Record<string, HTMLImageElement>>({});

  const zone = DISTORTION_ZONES[zoneIdx]!;
  const currentTile = zone.tiles[tileIdx] ?? zone.tiles[0]!;
  const orientBadge = surfaceOrientationBadge(currentTile.normal, fr);
  const totalSeals = countSectorSeals(zone.tiles);
  const bridgeUnlocked = totalSeals === 0 || litSeals.length >= totalSeals;

  const clearScreamerTimers = useCallback(() => {
    for (const id of screamerTimersRef.current) window.clearTimeout(id);
    screamerTimersRef.current = [];
  }, []);

  const showHint = useCallback((text: string, tone: 'info' | 'warn' | 'good' = 'info', ms = 3000) => {
    setHintBanner({ text, tone });
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      setHintBanner(null);
      hintTimerRef.current = null;
    }, ms);
  }, []);

  const spawnBurst = useCallback((pos: Vec3, nVec: Vec3, kind: 'rift' | 'shatter' | 'reveal' | 'surface', color: string) => {
    const list = particlesRef.current;
    if (kind === 'shatter') {
      for (let i = 0; i < 12; i++) {
        const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.4;
        const spd = 0.5 + Math.random() * 1.1;
        list.push({
          x: pos.x + (Math.random() - 0.5) * 0.4,
          y: pos.y + (Math.random() - 0.5) * 0.4,
          z: pos.z + (Math.random() - 0.5) * 0.4,
          vx: Math.cos(ang) * spd - nVec.x * 0.8,
          vy: Math.sin(ang) * spd - nVec.y * 0.8,
          vz: (Math.random() - 0.5) * spd - nVec.z * 0.8,
          gravity: -2.4,
          life: 0,
          maxLife: 0.65 + Math.random() * 0.3,
          size: 3.4 + Math.random() * 2.2,
          color: i % 3 === 0 ? '#fda4af' : '#9d174d',
          shape: 'shard',
        });
      }
    } else if (kind === 'rift' || kind === 'surface') {
      list.push({
        x: pos.x + nVec.x * 0.1,
        y: pos.y + nVec.y * 0.1,
        z: pos.z + nVec.z * 0.1,
        vx: nVec.x * 0.35,
        vy: nVec.y * 0.35,
        vz: nVec.z * 0.35,
        gravity: 0,
        life: 0,
        maxLife: 0.5,
        size: 0.25,
        color,
        shape: 'ring',
      });
      for (let i = 0; i < 14; i++) {
        const ang = (Math.PI * 2 * i) / 14;
        list.push({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: Math.cos(ang) * 1.1 + nVec.x * 1.2,
          vy: Math.sin(ang) * 1.1 + nVec.y * 1.2,
          vz: (Math.random() - 0.5) * 1.1 + nVec.z * 1.2,
          gravity: 0,
          life: 0,
          maxLife: 0.5 + Math.random() * 0.3,
          size: 2.5 + Math.random() * 1.8,
          color: i % 2 === 0 ? '#ffffff' : color,
          shape: 'dot',
        });
      }
    } else {
      for (let i = 0; i < 8; i++) {
        list.push({
          x: pos.x + (Math.random() - 0.5) * 0.4,
          y: pos.y + (Math.random() - 0.5) * 0.4,
          z: pos.z + (Math.random() - 0.5) * 0.4,
          vx: nVec.x * 1.4 + (Math.random() - 0.5) * 0.4,
          vy: nVec.y * 1.4 + (Math.random() - 0.5) * 0.4,
          vz: nVec.z * 1.4 + (Math.random() - 0.5) * 0.4,
          gravity: 0,
          life: 0,
          maxLife: 0.55,
          size: 2.4,
          color,
          shape: 'dot',
        });
      }
    }
    if (list.length > 140) list.splice(0, list.length - 140);
  }, []);

  // Preload official Platinum Giratina Origin Forme & Griseous Orb sprites (no crossOrigin to avoid cache CORS block)
  useEffect(() => {
    if (!open) return;
    const entries: readonly [string, string, string?][] = [
      ['giratina', GIRATINA_ORIGIN_PLATINUM_URL, DPPT_SPRITE(487)],
      ['griseous-orb', ITEM_SPRITE('griseous-orb')],
    ];
    for (const [k, url, fallback] of entries) {
      if (spritesRef.current[k]) continue;
      const img = new Image();
      if (fallback) {
        img.onerror = () => {
          img.onerror = null;
          img.src = fallback;
        };
      }
      img.src = url;
      spritesRef.current[k] = img;
    }
  }, [open]);

  const revealAround = useCallback(
    (tiles: readonly Tile3D[], idx: number, accent?: string) => {
      const now = performance.now();
      for (const rIdx of revealIndicesAround(tiles, idx)) {
        if (!revealedRef.current.has(rIdx)) {
          revealedRef.current.set(rIdx, now);
          const rt = tiles[rIdx];
          if (rt && accent) spawnBurst(rt.pos, rt.nVec, 'reveal', accent);
        }
      }
    },
    [spawnBurst],
  );

  const initZone = useCallback(
    (zId: 0 | 1 | 2) => {
      const z = DISTORTION_ZONES[zId]!;
      const startIdx = findStartTileIdx(z.tiles);
      const startTile = z.tiles[startIdx]!;
      revealedRef.current = new Map();
      bridgeUnlockAtRef.current = null;
      revealAround(z.tiles, startIdx);
      historyRef.current = [];
      setCanUndo(false);
      visualPosRef.current = { ...startTile.pos };
      visualNormRef.current = { ...startTile.nVec };
      pathQueueRef.current = [];
      particlesRef.current = [];
      setZoneIdx(zId);
      setTileIdx(startIdx);
      setBrokenTiles([]);
      setLitSeals([]);
      camCtrlRef.current = {
        yaw: z.initYaw,
        pitch: z.initPitch,
        targetYaw: z.initYaw,
        targetPitch: z.initPitch,
      };
    },
    [revealAround],
  );

  const reset = useCallback(() => {
    clearScreamerTimers();
    setStage('explore');
    setScreamerPhase('shadow');
    setWarping(false);
    setStepsCount(0);
    setHintBanner(null);
    initZone(0);
  }, [clearScreamerTimers, initZone]);

  useEffect(() => {
    if (open) {
      setMuted(false);
      reset();
    } else {
      clearScreamerTimers();
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    }
  }, [open, reset, clearScreamerTimers]);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      clearScreamerTimers();
      stopMusicRef.current?.();
      stopMusicRef.current = null;
    };
  }, [clearScreamerTimers]);

  useEffect(() => {
    if (!open || stage !== 'explore') return;
    if (muted) {
      stopMusicRef.current?.();
      stopMusicRef.current = null;
      return;
    }
    stopMusicRef.current = playSinnohTrack('distortion', { keepIfSame: true });
  }, [open, stage, muted]);

  const triggerGiratinaScreamer = useCallback(() => {
    clearScreamerTimers();
    pathQueueRef.current = [];
    stopMusicRef.current?.();
    stopMusicRef.current = null;
    setStage('screamer');
    setScreamerPhase('shadow');
    playG4BattleSfx('resist');

    const t1 = window.setTimeout(() => {
      setScreamerPhase('jump');
      playPokemonCry({ dex: 487, english: 'Giratina' });
      if (!muted) stopMusicRef.current = playSinnohTrack('giratina-battle');
      feedback('milestone');
    }, 1150);

    const t2 = window.setTimeout(() => {
      setScreamerPhase('calm');
    }, 2850);

    screamerTimersRef.current = [t1, t2];
  }, [clearScreamerTimers, muted]);

  const stateRef = useRef({ zoneIdx, tileIdx, brokenTiles, litSeals, stage, warping, stepsCount });
  stateRef.current = { zoneIdx, tileIdx, brokenTiles, litSeals, stage, warping, stepsCount };

  const undoStep = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev || stateRef.current.warping || stateRef.current.stage !== 'explore') return;
    pathQueueRef.current = [];
    const now = performance.now() - 450;
    const revMap = new Map<number, number>();
    for (const r of prev.revealed) revMap.set(r, now);
    revealedRef.current = revMap;
    const z = DISTORTION_ZONES[stateRef.current.zoneIdx]!;
    if (prev.seals.length < countSectorSeals(z.tiles)) bridgeUnlockAtRef.current = null;
    setTileIdx(prev.tileIdx);
    setBrokenTiles(prev.broken);
    setLitSeals(prev.seals);
    setStepsCount(prev.stepsCount);
    setCanUndo(historyRef.current.length > 0);
    playG4BattleSfx('step');
    feedback('tick');
  }, []);

  /** Aims the 3D camera directly toward the side/underside where the explorer is currently standing! */
  const focusCameraOnExplorer = useCallback(() => {
    const st = stateRef.current;
    const z = DISTORTION_ZONES[st.zoneIdx]!;
    const cur = z.tiles[st.tileIdx]!;
    if (cur.normal === '-y') {
      camCtrlRef.current.targetPitch = -0.58;
    } else if (cur.normal === '+y') {
      camCtrlRef.current.targetPitch = 0.45;
    } else if (cur.normal === '-z') {
      camCtrlRef.current.targetYaw = Math.PI - 0.25;
      camCtrlRef.current.targetPitch = 0.14;
    } else if (cur.normal === '+z') {
      camCtrlRef.current.targetYaw = 0.25;
      camCtrlRef.current.targetPitch = 0.08;
    } else if (cur.normal === '+x') {
      camCtrlRef.current.targetYaw = Math.PI * 0.42;
      camCtrlRef.current.targetPitch = 0.16;
    } else if (cur.normal === '-x') {
      camCtrlRef.current.targetYaw = -Math.PI * 0.32;
      camCtrlRef.current.targetPitch = 0.18;
    }
  }, []);

  const stepToTile = useCallback(
    (nextIdx: number) => {
      const st = stateRef.current;
      if (st.stage !== 'explore' || st.warping) return false;
      const z = DISTORTION_ZONES[st.zoneIdx]!;
      const curTile = z.tiles[st.tileIdx]!;
      if (!curTile.neighbors.includes(nextIdx)) return false;

      const brokenSet = new Set(st.brokenTiles);
      const sealsSet = new Set(st.litSeals);
      const revealedSet = new Set(revealedRef.current.keys());
      if (!canStandOnTile(z.tiles, nextIdx, revealedSet, brokenSet, sealsSet)) {
        const destAttempt = z.tiles[nextIdx];
        if (destAttempt?.kind === 'B' && !areBridgesUnlocked(z.tiles, sealsSet)) {
          showHint(
            fr
              ? `🔒 Pont scellé ! Allume d’abord tous les Sceaux dorés (${sealsSet.size}/${countSectorSeals(z.tiles)}).`
              : `🔒 Sealed bridge! Ignite all golden Seals first (${sealsSet.size}/${countSectorSeals(z.tiles)}).`,
            'warn',
            2600,
          );
        }
        feedback('drop');
        return false;
      }

      historyRef.current.push({
        tileIdx: st.tileIdx,
        broken: [...st.brokenTiles],
        revealed: [...revealedRef.current.keys()],
        seals: [...st.litSeals],
        stepsCount: st.stepsCount,
      });
      if (historyRef.current.length > 160) historyRef.current.shift();
      setCanUndo(true);

      const nextBroken = curTile.kind === 'C' ? [...st.brokenTiles, st.tileIdx] : st.brokenTiles;
      if (curTile.kind === 'C') spawnBurst(curTile.pos, curTile.nVec, 'shatter', z.accent);

      const destTile = z.tiles[nextIdx]!;
      let landedIdx = nextIdx;
      let rifted = false;

      if (destTile.kind === '1' || destTile.kind === '2') {
        const twin = findTwinRiftIdx(z.tiles, destTile.kind, nextIdx);
        if (twin !== null) {
          landedIdx = twin;
          rifted = true;
          pathQueueRef.current = [];
          warpFlashRef.current = 0.6;
          const twinTile = z.tiles[twin]!;
          visualPosRef.current = { ...twinTile.pos };
          visualNormRef.current = { ...twinTile.nVec };
          const col = destTile.kind === '1' ? '#c084fc' : '#fb7185';
          spawnBurst(destTile.pos, destTile.nVec, 'rift', col);
          spawnBurst(twinTile.pos, twinTile.nVec, 'rift', col);
          showHint(
            fr
              ? '🌀 Téléporté sur une autre face ! Tourne la caméra 3D pour explorer.'
              : '🌀 Warped to another 3D face! Drag the camera around to explore.',
            'info',
            3200,
          );
        }
      }

      const landedTile = z.tiles[landedIdx]!;
      let nextSeals = st.litSeals;
      let sealJustLit = false;
      let bridgeJustOpened = false;
      if (landedTile.kind === 'K' && !sealsSet.has(landedIdx)) {
        sealJustLit = true;
        pathQueueRef.current = [];
        nextSeals = [...st.litSeals, landedIdx];
        spawnBurst(landedTile.pos, landedTile.nVec, 'rift', '#fde047');
        const total = countSectorSeals(z.tiles);
        if (nextSeals.length >= total) {
          bridgeJustOpened = true;
          bridgeUnlockAtRef.current = performance.now();
          warpFlashRef.current = 0.45;
          for (const bt of z.tiles) {
            if (bt.kind === 'B') spawnBurst(bt.pos, bt.nVec, 'rift', '#34d399');
          }
          showHint(
            fr
              ? '✦ Tous les Sceaux sont allumés ! Le pont dimensionnel vient de se matérialiser !'
              : '✦ All Seals ignited! The dimensional bridge has materialized!',
            'good',
            3600,
          );
        } else {
          showHint(
            fr
              ? `✦ Sceau allumé (${nextSeals.length}/${total}) ! Cherche le suivant sur une autre face.`
              : `✦ Seal ignited (${nextSeals.length}/${total})! Find the next one on another 3D face.`,
            'good',
            3000,
          );
        }
      }

      const surfaceChanged = landedTile.normal !== curTile.normal;
      if (surfaceChanged && !rifted) {
        spawnBurst(landedTile.pos, landedTile.nVec, 'surface', z.accent);
      }

      walkHopRef.current = rifted ? 0.4 : 1;
      setTileIdx(landedIdx);
      setBrokenTiles(nextBroken);
      if (sealJustLit) setLitSeals(nextSeals);
      setStepsCount((c) => c + 1);
      revealAround(z.tiles, landedIdx, z.accent);

      if (bridgeJustOpened) {
        playG4BattleSfx('warp');
        feedback('milestone');
      } else if (sealJustLit) {
        playG4BattleSfx('stat_up');
        feedback('success');
      } else if (rifted) {
        playG4BattleSfx('warp');
        feedback('milestone');
      } else if (curTile.kind === 'C') {
        playG4BattleSfx('resist');
      } else if (surfaceChanged) {
        playG4BattleSfx('stat_up');
        feedback('tick');
      } else {
        playG4BattleSfx('step');
      }

      if (landedTile.kind === 'W') {
        pathQueueRef.current = [];
        playG4BattleSfx('warp');
        feedback('milestone');
        const nextZone = Math.min(DISTORTION_ZONES.length - 1, st.zoneIdx + 1) as 0 | 1 | 2;
        setWarping(true);
        warpFlashRef.current = 1;
        window.setTimeout(() => {
          initZone(nextZone);
          setWarping(false);
          const nz = DISTORTION_ZONES[nextZone]!;
          showHint(fr ? `✦ ${nz.fr}` : `✦ ${nz.en}`, 'good', 2600);
        }, 480);
      } else if (landedTile.kind === 'A') {
        triggerGiratinaScreamer();
      }
      return true;
    },
    [fr, initZone, revealAround, showHint, spawnBurst, triggerGiratinaScreamer],
  );

  /** Screen-aligned movement: picks the walkable neighbor whose projected 2D screen direction matches (sx, sy)! */
  const moveScreenDir = useCallback(
    (sx: number, sy: number) => {
      const st = stateRef.current;
      const cam = lastCamRef.current;
      if (!cam || st.stage !== 'explore' || st.warping) return;
      const z = DISTORTION_ZONES[st.zoneIdx]!;
      const curTile = z.tiles[st.tileIdx]!;
      const curP = project3D(curTile.pos, cam);
      const brokenSet = new Set(st.brokenTiles);
      const sealsSet = new Set(st.litSeals);
      const revealedSet = new Set(revealedRef.current.keys());

      let bestIdx = -1;
      let bestScore = 0.28;
      for (const nIdx of curTile.neighbors) {
        if (!canStandOnTile(z.tiles, nIdx, revealedSet, brokenSet, sealsSet)) continue;
        const np = project3D(z.tiles[nIdx]!.pos, cam);
        const dx = np.x - curP.x;
        const dy = np.y - curP.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const align = (dx / len) * sx + (dy / len) * sy;
        if (align > bestScore) {
          bestScore = align;
          bestIdx = nIdx;
        }
      }
      if (bestIdx >= 0) {
        pathQueueRef.current = [];
        stepToTile(bestIdx);
      } else {
        feedback('drop');
      }
    },
    [stepToTile],
  );

  // Smooth step-by-step auto-walk on click
  useEffect(() => {
    if (!open || stage !== 'explore') return;
    const id = window.setInterval(() => {
      if (stateRef.current.warping || pathQueueRef.current.length === 0) return;
      const next = pathQueueRef.current.shift()!;
      if (!stepToTile(next)) pathQueueRef.current = [];
    }, 150);
    return () => window.clearInterval(id);
  }, [open, stage, stepToTile]);

  // Camera-relative keyboard controls (Arrow / WASD / ZQSD + U/Ctrl+Z Undo + R Reset)
  useEffect(() => {
    if (!open || stage !== 'explore') return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        undoStep();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'arrowup' || k === 'w' || k === 'z') {
        e.preventDefault();
        moveScreenDir(0, -1);
      } else if (k === 'arrowdown' || k === 's') {
        e.preventDefault();
        moveScreenDir(0, 1);
      } else if (k === 'arrowleft' || k === 'a' || k === 'q') {
        e.preventDefault();
        moveScreenDir(-1, 0);
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        moveScreenDir(1, 0);
      } else if (k === 'u' || k === 'backspace') {
        e.preventDefault();
        undoStep();
      } else if (k === 'r') {
        e.preventDefault();
        initZone(stateRef.current.zoneIdx);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stage, moveScreenDir, undoStep, initZone]);

  const stars = useMemo(
    () =>
      Array.from({ length: 72 }, (_, i) => ({
        x: ((i * 73 + 11) % 100) / 100,
        y: ((i * 41 + 19) % 100) / 100,
        r: 0.7 + (i % 3) * 0.65,
        depth: 0.35 + (i % 4) * 0.22,
        phase: i * 1.17,
      })),
    [],
  );

  // ── Main 60fps True-3D Multi-Surface Walls & Ceiling Renderer ──
  useEffect(() => {
    if (!open || stage !== 'explore') return;
    let raf = 0;
    let lastTs = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) * 0.001));
      lastTs = now;

      const canvas = canvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(render);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 360;
      const h = canvas.clientHeight || 365;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      const st = stateRef.current;
      const z = DISTORTION_ZONES[st.zoneIdx]!;
      const pal = z.palette;
      const curTile = z.tiles[st.tileIdx]!;
      const brokenSet = new Set(st.brokenTiles);
      const sealsSet = new Set(st.litSeals);
      const bridgesOpen = areBridgesUnlocked(z.tiles, sealsSet);
      const revealedKeys = new Set(revealedRef.current.keys());
      const t = now * 0.001;

      // Smoothly interpolate explorer position & 3D surface normal (tilts smoothly onto walls & upside-down ceilings!)
      const lerpAmt = Math.min(1, dt * 15);
      visualPosRef.current.x += (curTile.pos.x - visualPosRef.current.x) * lerpAmt;
      visualPosRef.current.y += (curTile.pos.y - visualPosRef.current.y) * lerpAmt;
      visualPosRef.current.z += (curTile.pos.z - visualPosRef.current.z) * lerpAmt;
      visualNormRef.current = norm3({
        x: visualNormRef.current.x + (curTile.nVec.x - visualNormRef.current.x) * lerpAmt,
        y: visualNormRef.current.y + (curTile.nVec.y - visualNormRef.current.y) * lerpAmt,
        z: visualNormRef.current.z + (curTile.nVec.z - visualNormRef.current.z) * lerpAmt,
      });
      walkHopRef.current = Math.max(0, walkHopRef.current - dt * 5.2);
      warpFlashRef.current = Math.max(0, warpFlashRef.current - dt * 2.1);

      // Smooth 360° free orbit camera
      const ctrl = camCtrlRef.current;
      ctrl.yaw += (ctrl.targetYaw - ctrl.yaw) * Math.min(1, dt * 10);
      ctrl.pitch += (ctrl.targetPitch - ctrl.pitch) * Math.min(1, dt * 10);
      const cam = makeCam3D(
        ctrl.yaw,
        ctrl.pitch,
        z.dist,
        z.center,
        w * 0.5,
        h * 0.52,
        Math.min(w, h) * 1.18,
      );
      lastCamRef.current = cam;

      // ── 1. Cosmic Distortion Void Backdrop ──
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, z.voidTop);
      bg.addColorStop(0.54, z.voidMid);
      bg.addColorStop(1, z.voidBot);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const neb = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
      neb.addColorStop(0, z.accentSoft);
      neb.addColorStop(1, 'transparent');
      ctx.fillStyle = neb;
      ctx.fillRect(0, 0, w, h);

      // ── 2. Undulating Distortion Aurora Ribbons ──
      for (let band = 0; band < 2; band++) {
        ctx.save();
        ctx.beginPath();
        const baseY = h * (0.18 + band * 0.16);
        ctx.moveTo(0, baseY);
        for (let x = 0; x <= w; x += 28) {
          const wave = Math.sin(x * 0.011 + t * (0.7 + band * 0.25) + band * 2) * 16;
          ctx.lineTo(x, baseY + wave);
        }
        ctx.lineTo(w, baseY + 54);
        for (let x = w; x >= 0; x -= 28) {
          const wave = Math.sin(x * 0.011 + t * (0.7 + band * 0.25) + band * 2) * 16;
          ctx.lineTo(x, baseY + wave + 38);
        }
        ctx.closePath();
        const aurG = ctx.createLinearGradient(0, baseY - 16, 0, baseY + 56);
        aurG.addColorStop(0, 'transparent');
        aurG.addColorStop(0.5, band === 0 ? pal.auroraA : pal.auroraB);
        aurG.addColorStop(1, 'transparent');
        ctx.fillStyle = aurG;
        ctx.fill();
        ctx.restore();
      }

      // ── 3. Parallax 360° Twinkling Stars ──
      for (const s of stars) {
        const px = ((s.x * w - ctrl.yaw * 75 * s.depth) % w + w) % w;
        const py = ((s.y * h + ctrl.pitch * 65 * s.depth) % h + h) % h;
        const a = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * 2.1 + s.phase));
        ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 4. Watching Giratina Origin Floating in the Distant Abyss ──
      const giratinaImg = spritesRef.current['giratina'];
      const gp = project3D({ x: 0, y: 3.4 + Math.sin(t * 1.5) * 0.25, z: -5.8 }, cam);
      if (giratinaImg && giratinaImg.complete && giratinaImg.naturalWidth > 0 && gp.z > 2) {
        const gSize = (st.zoneIdx === 2 ? 2.4 : 1.7) * gp.scale;
        ctx.save();
        const aura = ctx.createRadialGradient(gp.x, gp.y, 4, gp.x, gp.y, gSize * 0.72);
        aura.addColorStop(0, 'rgba(244,63,94,0.34)');
        aura.addColorStop(1, 'transparent');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(gp.x, gp.y, gSize * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = st.zoneIdx === 2 ? 0.85 : 0.45;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(giratinaImg, gp.x - gSize / 2, gp.y - gSize / 2, gSize, gSize);
        ctx.restore();
      }

      // Compute hover path preview across walls & ceilings
      const hoverPreviewSet = new Set<number>();
      if (hoverTileRef.current !== null && hoverTileRef.current !== st.tileIdx) {
        const p = findPath3D(z.tiles, st.tileIdx, hoverTileRef.current, revealedKeys, brokenSet, sealsSet);
        for (const step of p) hoverPreviewSet.add(step);
      }

      // ── 5. Collect ALL Visible 3D Faces (Walkable Surfaces, Thickness Sides, Back Roofs, Rocky Spires & Explorer) ──
      interface DrawItem {
        depth: number;
        draw: () => void;
      }
      const drawList: DrawItem[] = [];
      const hitPolys: ProjectedHitPoly[] = [];

      for (const tile of z.tiles) {
        if (brokenSet.has(tile.idx)) continue;

        const isUnrevealedM = tile.kind === 'M' && !revealedKeys.has(tile.idx);
        const isLockedB = tile.kind === 'B' && !bridgesOpen;
        let lift = 0;
        let alpha = 1;
        let hSize = 0.492;
        const thick = tile.kind === 'M' || tile.kind === 'B' ? 0.22 : 0.3;

        if (tile.kind === 'M') {
          hSize = 0.44;
          const revAt = revealedRef.current.get(tile.idx);
          if (revAt === undefined) {
            lift = -0.25 + Math.sin(t * 2.8 + tile.idx) * 0.06;
            alpha = 0.36;
          } else {
            const prog = Math.min(1, (now - revAt) / 360);
            const ease = 1 - Math.pow(1 - prog, 3);
            lift = -1.1 * (1 - ease);
            alpha = 0.45 + 0.55 * ease;
          }
        } else if (tile.kind === 'B') {
          hSize = 0.46;
          if (!bridgesOpen) {
            lift = -0.22 + Math.sin(t * 2.2 + tile.idx) * 0.05;
            alpha = 0.44;
          } else if (bridgeUnlockAtRef.current !== null) {
            const prog = Math.min(1, (now - bridgeUnlockAtRef.current) / 480);
            const ease = 1 - Math.pow(1 - prog, 3);
            lift = -1.2 * (1 - ease);
            alpha = 0.45 + 0.55 * ease;
          }
        }

        const basePos = add3(tile.pos, scale3(tile.nVec, lift));
        const topW: Vec3[] = [
          add3(basePos, add3(scale3(tile.uVec, -hSize), scale3(tile.vVec, -hSize))),
          add3(basePos, add3(scale3(tile.uVec, hSize), scale3(tile.vVec, -hSize))),
          add3(basePos, add3(scale3(tile.uVec, hSize), scale3(tile.vVec, hSize))),
          add3(basePos, add3(scale3(tile.uVec, -hSize), scale3(tile.vVec, hSize))),
        ];
        const botW: Vec3[] = topW.map((v) => sub3(v, scale3(tile.nVec, thick)));
        const topP = topW.map((v) => project3D(v, cam));
        const botP = botW.map((v) => project3D(v, cam));
        const centerP = project3D(basePos, cam);

        // Unrevealed appearing stone OR locked Sealed Bridge -> glowing 3D wireframe hologram!
        if (isUnrevealedM || isLockedB) {
          drawList.push({
            depth: centerP.z,
            draw: () => {
              ctx.save();
              ctx.globalAlpha = alpha;
              ctx.strokeStyle = isLockedB ? '#fbbf24' : z.accent;
              ctx.lineWidth = isLockedB ? 1.8 : 1.4;
              ctx.setLineDash([4, 4]);
              drawQuad(ctx, topP);
              ctx.fillStyle = isLockedB ? 'rgba(251, 191, 36, 0.14)' : 'rgba(56, 189, 248, 0.14)';
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);
              if (isLockedB) {
                ctx.fillStyle = '#fde047';
                ctx.font = '900 10px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('🔒', centerP.x, centerP.y);
              }
              ctx.restore();
            },
          });
          continue;
        }

        // Base surface color distinct by orientation (Floor vs Wall vs Upside-Down Ceiling!)
        const checker = (Math.round(tile.pos.x + tile.pos.y + tile.pos.z) & 1) === 0;
        let baseHex =
          tile.normal === '+y'
            ? checker
              ? pal.floorA
              : pal.floorB
            : tile.normal === '-y'
              ? checker
                ? pal.ceilA
                : pal.ceilB
              : checker
                ? pal.wallA
                : pal.wallB;
        if (tile.kind === 'M') baseHex = '#0ea5e9';
        else if (tile.kind === 'C') baseHex = '#9d174d';
        else if (tile.kind === 'K') baseHex = sealsSet.has(tile.idx) ? '#10b981' : '#d97706';
        else if (tile.kind === 'B') baseHex = '#059669';
        else if (tile.kind === '1') baseHex = '#7e22ce';
        else if (tile.kind === '2') baseHex = '#be123c';
        else if (tile.kind === 'W') baseHex = '#d97706';
        else if (tile.kind === 'A') baseHex = '#be123c';

        const isAdj = curTile.neighbors.includes(tile.idx);
        const isHover = hoverTileRef.current === tile.idx;
        const walkable = canStandOnTile(z.tiles, tile.idx, revealedKeys, brokenSet, sealsSet);

        // (A) Walkable Front Surface (`+nVec`)
        const frontVisible = dot3(tile.nVec, sub3(cam.camWorld, basePos)) > 0;
        if (frontVisible) {
          const lightFactor = 0.72 + 0.34 * Math.max(0, dot3(tile.nVec, KEY_LIGHT));
          const fillCol = shadeHex(baseHex, lightFactor);
          const avgDepth = (topP[0]!.z + topP[1]!.z + topP[2]!.z + topP[3]!.z) * 0.25;
          hitPolys.push({ tileIdx: tile.idx, pts: topP.map((p) => ({ x: p.x, y: p.y })), depth: avgDepth });

          drawList.push({
            depth: avgDepth,
            draw: () => {
              ctx.save();
              ctx.globalAlpha = alpha;
              drawQuad(ctx, topP);
              ctx.fillStyle = fillCol;
              ctx.fill();

              // Carved flagstone inner bevel so floors, walls, and ceilings all feel like sculpted Platinum ruins
              const inset = quadInset(topP, 0.82);
              drawQuad(ctx, inset);
              ctx.fillStyle = 'rgba(255,255,255,0.08)';
              ctx.fill();
              ctx.strokeStyle = 'rgba(15,23,42,0.24)';
              ctx.lineWidth = 0.8;
              ctx.stroke();

              drawQuad(ctx, topP);
              if (isHover && walkable) {
                ctx.fillStyle = 'rgba(255,255,255,0.22)';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2.2;
              } else if (isAdj && walkable) {
                ctx.strokeStyle = 'rgba(224,242,254,0.9)';
                ctx.lineWidth = 1.7;
              } else {
                ctx.strokeStyle = tile.normal === '-y' ? 'rgba(240,171,252,0.55)' : 'rgba(226,232,240,0.34)';
                ctx.lineWidth = 1.05;
              }
              ctx.stroke();

              // Hover path breadcrumb dot
              if (hoverPreviewSet.has(tile.idx)) {
                ctx.fillStyle = 'rgba(255,255,255,0.85)';
                ctx.beginPath();
                ctx.arc(centerP.x, centerP.y, 3.5, 0, Math.PI * 2);
                ctx.fill();
              }

              // Cracked tile lightning fissures
              if (tile.kind === 'C') {
                ctx.strokeStyle = '#ffe4e6';
                ctx.lineWidth = 1.7;
                ctx.beginPath();
                ctx.moveTo(topP[0]!.x * 0.72 + topP[2]!.x * 0.28, topP[0]!.y * 0.72 + topP[2]!.y * 0.28);
                ctx.lineTo(centerP.x + 2, centerP.y - 2);
                ctx.lineTo(topP[2]!.x * 0.75 + topP[0]!.x * 0.25, topP[2]!.y * 0.75 + topP[0]!.y * 0.25);
                ctx.moveTo(centerP.x - 1, centerP.y);
                ctx.lineTo(topP[1]!.x * 0.65 + topP[3]!.x * 0.35, topP[1]!.y * 0.65 + topP[3]!.y * 0.35);
                ctx.stroke();
              }

              // Golden Seal Rune (`K`) — ignites & unlocks the sector's Sealed Bridge (`B`)!
              if (tile.kind === 'K') {
                const isLit = sealsSet.has(tile.idx);
                const rr = Math.max(7, 0.28 * centerP.scale);
                ctx.strokeStyle = isLit ? '#a7f3d0' : '#fef08a';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.arc(centerP.x, centerP.y, rr * (0.76 + 0.16 * Math.sin(t * 5)), 0, Math.PI * 2);
                ctx.stroke();

                const orbP = project3D(add3(basePos, scale3(tile.nVec, 0.56 + Math.sin(t * 4.2 + tile.idx) * 0.08)), cam);
                ctx.fillStyle = isLit ? '#34d399' : '#fde047';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(orbP.x, orbP.y - 7);
                ctx.lineTo(orbP.x + 6, orbP.y);
                ctx.lineTo(orbP.x, orbP.y + 7);
                ctx.lineTo(orbP.x - 6, orbP.y);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
              }

              // Paired Spatial Rift vortex (`1` / `2`)
              if (tile.kind === '1' || tile.kind === '2') {
                const rr = Math.max(7, 0.28 * centerP.scale);
                ctx.strokeStyle = tile.kind === '1' ? '#f3e8ff' : '#ffe4e6';
                ctx.lineWidth = 2.1;
                ctx.beginPath();
                ctx.arc(centerP.x, centerP.y, rr * (0.72 + 0.2 * Math.sin(t * 6)), 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(centerP.x, centerP.y, 3.2, 0, Math.PI * 2);
                ctx.fill();
              }

              // Exit Portal (`W`) or Giratina Altar (`A`) glowing beacon jutting along tile normal!
              if (tile.kind === 'W' || tile.kind === 'A') {
                const isAltar = tile.kind === 'A';
                const beamEnd = project3D(add3(basePos, scale3(tile.nVec, 1.8)), cam);
                const beamG = ctx.createLinearGradient(centerP.x, centerP.y, beamEnd.x, beamEnd.y);
                beamG.addColorStop(0, isAltar ? 'rgba(244,63,94,0.82)' : 'rgba(253,224,71,0.78)');
                beamG.addColorStop(1, 'transparent');
                ctx.strokeStyle = beamG;
                ctx.lineWidth = Math.max(9, 0.32 * centerP.scale);
                ctx.beginPath();
                ctx.moveTo(centerP.x, centerP.y);
                ctx.lineTo(beamEnd.x, beamEnd.y);
                ctx.stroke();

                const lblP = project3D(add3(basePos, scale3(tile.nVec, 0.78 + Math.sin(t * 4) * 0.08)), cam);
                ctx.font = '900 10px ui-monospace, SFMono-Regular, Menlo, monospace';
                const txt = isAltar ? '👁 GIRATINA' : '✦ PORTAIL';
                const tw = ctx.measureText(txt).width + 12;
                ctx.fillStyle = isAltar ? 'rgba(136,19,55,0.92)' : 'rgba(120,53,15,0.92)';
                ctx.strokeStyle = isAltar ? '#fda4af' : '#fef08a';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.roundRect(lblP.x - tw / 2, lblP.y - 10, tw, 20, 6);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = '#ffffff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(txt, lblP.x, lblP.y + 0.5);
              }
              ctx.restore();
            },
          });
        }

        // (B) Underside / Back Rock Cap (`-nVec`) + Tapered Floating-Island Spire (pointing DOWN for floor, SIDEWAYS for walls, UPWARD for ceilings!!)
        const backCenter = sub3(basePos, scale3(tile.nVec, thick));
        const backNormal = scale3(tile.nVec, -1);
        const backVisible = dot3(backNormal, sub3(cam.camWorld, backCenter)) > 0;
        if (backVisible) {
          const backDepth = (botP[0]!.z + botP[1]!.z + botP[2]!.z + botP[3]!.z) * 0.25;
          const hash = Math.abs(Math.sin(tile.idx * 17.13 + st.zoneIdx * 7.7));
          const spireLen = tile.kind === 'M' ? 0 : 0.42 + hash * 0.52;
          const tipP = project3D(sub3(backCenter, scale3(tile.nVec, spireLen)), cam);

          drawList.push({
            depth: backDepth,
            draw: () => {
              ctx.save();
              ctx.globalAlpha = alpha * 0.96;
              // Dark carved back rock cap (so looking from above a ceiling shows dark obsidian roof!)
              drawQuad(ctx, botP);
              ctx.fillStyle = pal.sideDark;
              ctx.fill();
              ctx.strokeStyle = 'rgba(255,255,255,0.1)';
              ctx.lineWidth = 0.8;
              ctx.stroke();

              // Jagged crystalline Distortion stalactite pointing out along `-nVec` (UPWARD on ceilings!)
              if (spireLen > 0) {
                for (let e = 0; e < 4; e++) {
                  const n = (e + 1) % 4;
                  ctx.beginPath();
                  ctx.moveTo(botP[e]!.x, botP[e]!.y);
                  ctx.lineTo(botP[n]!.x, botP[n]!.y);
                  ctx.lineTo(tipP.x, tipP.y);
                  ctx.closePath();
                  ctx.fillStyle = e % 2 === 0 ? pal.spireLit : pal.spireDark;
                  ctx.fill();
                }
                if (tile.idx % 3 === 0) {
                  ctx.strokeStyle = z.accent;
                  ctx.globalAlpha = 0.3;
                  ctx.lineWidth = 1;
                  ctx.beginPath();
                  ctx.moveTo((botP[0]!.x + botP[2]!.x) * 0.5, (botP[0]!.y + botP[2]!.y) * 0.5);
                  ctx.lineTo(tipP.x, tipP.y);
                  ctx.stroke();
                }
              }
              ctx.restore();
            },
          });
        }

        // (C) 4 Thickness Side Walls of the 3D Tile Slab
        const sideNormals: readonly Vec3[] = [
          scale3(tile.vVec, -1), // edge 0->1
          tile.uVec, // edge 1->2
          tile.vVec, // edge 2->3
          scale3(tile.uVec, -1), // edge 3->0
        ];
        for (let e = 0; e < 4; e++) {
          const n = (e + 1) % 4;
          const sNorm = sideNormals[e]!;
          const midW = scale3(add3(add3(topW[e]!, topW[n]!), add3(botW[e]!, botW[n]!)), 0.25);
          if (dot3(sNorm, sub3(cam.camWorld, midW)) <= 0) continue;
          const sShade = 0.44 + 0.36 * Math.max(0, dot3(sNorm, KEY_LIGHT));
          const sFill = shadeHex(baseHex, sShade);
          const sPts = [topP[e]!, topP[n]!, botP[n]!, botP[e]!];
          const sDepth = (sPts[0]!.z + sPts[1]!.z + sPts[2]!.z + sPts[3]!.z) * 0.25;
          drawList.push({
            depth: sDepth,
            draw: () => {
              ctx.save();
              ctx.globalAlpha = alpha;
              drawQuad(ctx, sPts);
              ctx.fillStyle = sFill;
              ctx.fill();
              ctx.strokeStyle = 'rgba(255,255,255,0.12)';
              ctx.lineWidth = 0.7;
              ctx.stroke();
              ctx.restore();
            },
          });
        }
      }

      // ── 6. Chibi Platinum Explorer Standing Perpendicular to Floor, Wall, OR Upside-Down Ceiling!! ──
      const hop = Math.sin(walkHopRef.current * Math.PI) * 0.22 + Math.abs(Math.sin(t * 4.5)) * 0.03;
      const footW = add3(visualPosRef.current, scale3(visualNormRef.current, 0.03));
      const headW = add3(visualPosRef.current, scale3(visualNormRef.current, 0.72 + hop));
      const torsoW = add3(visualPosRef.current, scale3(visualNormRef.current, 0.36 + hop * 0.5));
      const footP = project3D(footW, cam);
      const headP = project3D(headW, cam);
      const torsoP = project3D(torsoW, cam);
      const explorerVisibleSide = dot3(visualNormRef.current, sub3(cam.camWorld, footW)) > -0.15;

      drawList.push({
        depth: torsoP.z - 0.14,
        draw: () => {
          const r = Math.max(7.2, 0.21 * footP.scale);
          const upAngle = Math.atan2(headP.y - footP.y, headP.x - footP.x) + Math.PI * 0.5;
          const liftPx = Math.max(r * 0.5, Math.hypot(headP.x - footP.x, headP.y - footP.y) * 0.44);

          ctx.save();
          ctx.translate(footP.x, footP.y);
          ctx.rotate(upAngle);

          // Glowing turquoise ground locator ring
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.92)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.24, r * 0.62, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = 'rgba(0,0,0,0.48)';
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 0.88, r * 0.42, 0, 0, Math.PI * 2);
          ctx.fill();

          const bodyY = -liftPx;
          const headY = bodyY - r * 1.12;

          // Platinum winter coat + red scarf
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(-r * 0.7, bodyY - r * 0.45, r * 1.4, r * 1.08, r * 0.34);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#e11d48';
          ctx.beginPath();
          ctx.roundRect(-r * 0.74, bodyY - r * 0.56, r * 1.48, r * 0.4, r * 0.18);
          ctx.fill();

          // Chibi head
          ctx.fillStyle = '#fde2c4';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(0, headY, r * 0.76, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(0, headY - r * 0.08, r * 0.76, Math.PI * 1.05, Math.PI * 1.95);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(-r * 0.25, headY + r * 0.12, r * 0.13, 0, Math.PI * 2);
          ctx.arc(r * 0.25, headY + r * 0.12, r * 0.13, 0, Math.PI * 2);
          ctx.fill();

          // Iconic Red Platinum Beret with White Crest
          ctx.fillStyle = '#dc2626';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(0, headY - r * 0.52, r * 0.94, r * 0.5, -0.05, Math.PI, Math.PI * 2);
          ctx.lineTo(r * 0.94, headY - r * 0.36);
          ctx.ellipse(0, headY - r * 0.36, r * 0.94, r * 0.24, 0, 0, Math.PI);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, headY - r * 0.54, r * 0.26, Math.PI, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        },
      });

      // Sort ALL 3D faces + explorer back-to-front (largest depth first)
      drawList.sort((a, b) => b.depth - a.depth);
      for (const item of drawList) item.draw();

      // Hit polygons sorted front-to-back (closest clickable surface wins!)
      hitPolys.sort((a, b) => a.depth - b.depth);
      polyHitRef.current = hitPolys;

      // Subtle X-ray cyan ping when explorer is on the hidden underside/backside so you know to orbit the camera!
      if (!explorerVisibleSide) {
        const pulse = 0.45 + 0.45 * Math.sin(t * 6);
        ctx.save();
        ctx.strokeStyle = `rgba(103, 232, 249, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(torsoP.x, torsoP.y, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // ── 7. Curved Dimensional Ribbons Linking Paired Rifts (`1`↔`1` violet & `2`↔`2` rose) ──
      for (const [riftKind, ribbonColor] of [
        ['1', 'rgba(192, 132, 252, 0.48)'],
        ['2', 'rgba(251, 113, 133, 0.5)'],
      ] as const) {
        const pair = z.tiles.filter((tl) => tl.kind === riftKind);
        if (pair.length >= 2) {
          const a = pair[0]!;
          const b = pair[1]!;
          const mid = add3(scale3(add3(a.pos, b.pos), 0.5), { x: 0, y: riftKind === '1' ? 1.2 : -1.1, z: 0 });
          ctx.save();
          ctx.strokeStyle = ribbonColor;
          ctx.lineWidth = 1.7;
          ctx.setLineDash([5, 5]);
          ctx.lineDashOffset = -t * 28;
          ctx.beginPath();
          for (let s = 0; s <= 14; s++) {
            const u = s / 14;
            const inv = 1 - u;
            const pt3: Vec3 = {
              x: inv * inv * a.pos.x + 2 * inv * u * mid.x + u * u * b.pos.x,
              y: inv * inv * a.pos.y + 2 * inv * u * mid.y + u * u * b.pos.y,
              z: inv * inv * a.pos.z + 2 * inv * u * mid.z + u * u * b.pos.z,
            };
            const pp = project3D(pt3, cam);
            if (s === 0) ctx.moveTo(pp.x, pp.y);
            else ctx.lineTo(pp.x, pp.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // ── 8. Update & Draw 3D Particles ──
      const plist = particlesRef.current;
      for (let i = plist.length - 1; i >= 0; i--) {
        const pt = plist[i]!;
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          plist.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.vy += pt.gravity * dt;
        const a = 1 - pt.life / pt.maxLife;
        const pp = project3D({ x: pt.x, y: pt.y, z: pt.z }, cam);
        ctx.save();
        ctx.globalAlpha = a;
        if (pt.shape === 'ring') {
          const rr = (pt.size + (pt.life / pt.maxLife) * 0.7) * pp.scale;
          ctx.strokeStyle = pt.color;
          ctx.lineWidth = 2.4 * a;
          ctx.beginPath();
          ctx.arc(pp.x, pp.y, rr, 0, Math.PI * 2);
          ctx.stroke();
        } else if (pt.shape === 'shard') {
          ctx.fillStyle = pt.color;
          ctx.translate(pp.x, pp.y);
          ctx.rotate(pt.life * 8 + i);
          ctx.fillRect(-pt.size * 0.5, -pt.size * 0.35, pt.size, pt.size * 0.7);
        } else {
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pp.x, pp.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (warpFlashRef.current > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(255,255,255,${(warpFlashRef.current * 0.45).toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [open, stage, stars]);

  // ── 60fps Dramatic Pokémon Platinum Giratina (Origin Forme) SCREAMER Canvas!! ──
  useEffect(() => {
    if (!open || stage !== 'screamer') return;
    let raf = 0;
    const startMs = performance.now();
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const drawScreamer = (now: number) => {
      const canvas = screamerCanvasRef.current;
      if (!canvas) {
        raf = requestAnimationFrame(drawScreamer);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 360;
      const h = canvas.clientHeight || 340;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const elapsed = (now - startMs) * 0.001;
      ctx.save();
      ctx.scale(dpr, dpr);

      let shakeX = 0;
      let shakeY = 0;
      if (!reducedMotion && elapsed >= 1.15 && elapsed < 2.4) {
        const intensity = Math.max(0, 1 - (elapsed - 1.15) / 1.25) * 14;
        shakeX = (Math.random() - 0.5) * 2 * intensity;
        shakeY = (Math.random() - 0.5) * 2 * intensity;
      }
      ctx.translate(shakeX, shakeY);

      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      if (elapsed < 1.15) {
        bg.addColorStop(0, '#1c0512');
        bg.addColorStop(1, '#030106');
      } else {
        bg.addColorStop(0, '#4c0519');
        bg.addColorStop(0.5, '#190414');
        bg.addColorStop(1, '#040108');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(-20, -20, w + 40, h + 40);

      if (elapsed >= 1.15) {
        const burst = Math.min(1, (elapsed - 1.15) / 0.45);
        ctx.save();
        ctx.translate(w * 0.5, h * 0.48);
        for (let i = 0; i < 14; i++) {
          const ang = (Math.PI * 2 * i) / 14 + elapsed * 0.18;
          const inner = 32 + (i % 3) * 16;
          const outer = (110 + (i % 4) * 55) * burst;
          ctx.strokeStyle = i % 2 === 0 ? 'rgba(244, 63, 94, 0.72)' : 'rgba(251, 191, 36, 0.55)';
          ctx.lineWidth = i % 3 === 0 ? 3 : 1.6;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
          ctx.lineTo(Math.cos(ang + 0.08) * (inner + outer) * 0.5, Math.sin(ang + 0.08) * (inner + outer) * 0.5);
          ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
          ctx.stroke();
        }
        ctx.restore();
      }

      const giratinaImg = spritesRef.current['giratina'];
      if (elapsed < 1.15) {
        const p = elapsed / 1.15;
        const cy = h * (0.72 - p * 0.22);
        const rad = 28 + p * 44;
        ctx.save();
        const shadowG = ctx.createRadialGradient(w * 0.5, cy, 4, w * 0.5, cy, rad * 1.45);
        shadowG.addColorStop(0, 'rgba(0, 0, 0, 0.96)');
        shadowG.addColorStop(0.7, 'rgba(88, 12, 36, 0.65)');
        shadowG.addColorStop(1, 'transparent');
        ctx.fillStyle = shadowG;
        ctx.beginPath();
        ctx.arc(w * 0.5, cy, rad * 1.45, 0, Math.PI * 2);
        ctx.fill();

        const eyeSpread = 12 + p * 12;
        const eyeR = 3.2 + p * 3;
        ctx.fillStyle = '#fb7185';
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.ellipse(w * 0.5 - eyeSpread, cy - 4, eyeR * 1.4, eyeR * 0.75, 0.2, 0, Math.PI * 2);
        ctx.ellipse(w * 0.5 + eyeSpread, cy - 4, eyeR * 1.4, eyeR * 0.75, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        const lungeT = Math.min(1, (elapsed - 1.15) / 0.22);
        const easeOut = 1 - Math.pow(1 - lungeT, 3);
        const settleT = Math.max(0, Math.min(1, (elapsed - 2.35) / 0.55));
        const baseSize = Math.min(w, h) * 0.88;
        const spriteSize = baseSize * (0.28 + easeOut * 0.92 - settleT * 0.24);
        const bob = Math.sin(elapsed * 3.4) * 6 * settleT;

        ctx.save();
        const glow = ctx.createRadialGradient(w * 0.5, h * 0.48, 12, w * 0.5, h * 0.48, spriteSize * 0.65);
        glow.addColorStop(0, 'rgba(244, 63, 94, 0.58)');
        glow.addColorStop(0.6, 'rgba(251, 191, 36, 0.16)');
        glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.48, spriteSize * 0.65, 0, Math.PI * 2);
        ctx.fill();

        if (giratinaImg && giratinaImg.complete && giratinaImg.naturalWidth > 0) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(giratinaImg, w * 0.5 - spriteSize / 2, h * 0.48 - spriteSize / 2 + bob, spriteSize, spriteSize);
        }
        ctx.restore();

        if (elapsed < 1.58) {
          const flashA = Math.max(0, 1 - (elapsed - 1.15) / 0.43);
          ctx.fillStyle = `rgba(255, 228, 230, ${(flashA * 0.9).toFixed(2)})`;
          ctx.fillRect(-20, -20, w + 40, h + 40);
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(drawScreamer);
    };

    raf = requestAnimationFrame(drawScreamer);
    return () => cancelAnimationFrame(raf);
  }, [open, stage]);

  const canvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Vec2 => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = canvasPoint(e);
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.x;
      const dy = e.clientY - dragRef.current.y;
      if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
      if (dragRef.current.moved) {
        // Free 360° horizontal orbit + vertical tilt from -65° (under ceiling!) to +65° (above floor!)
        camCtrlRef.current.targetYaw += dx * 0.011;
        camCtrlRef.current.targetPitch = Math.max(-1.12, Math.min(1.12, camCtrlRef.current.targetPitch + dy * 0.009));
        dragRef.current.x = e.clientX;
        dragRef.current.y = e.clientY;
        return;
      }
    }
    const hit = polyHitRef.current.find((p) => pointInPoly(pt, p.pts));
    hoverTileRef.current = hit ? hit.tileIdx : null;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.moved = false;
    if (wasMoved || stateRef.current.warping) return;
    const pt = canvasPoint(e);
    const hit = polyHitRef.current.find((p) => pointInPoly(pt, p.pts));
    if (!hit) return;

    const st = stateRef.current;
    const z = DISTORTION_ZONES[st.zoneIdx]!;
    const path = findPath3D(
      z.tiles,
      st.tileIdx,
      hit.tileIdx,
      new Set(revealedRef.current.keys()),
      new Set(st.brokenTiles),
      new Set(st.litSeals),
    );
    if (path.length === 1) {
      pathQueueRef.current = [];
      stepToTile(path[0]!);
    } else if (path.length > 1) {
      pathQueueRef.current = path;
    }
  };

  const finishDistortion = () => {
    stopMusicRef.current?.();
    stopMusicRef.current = null;
    if (mode === 'quest') {
      completeDistortionWorld();
      feedback('success');
    }
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={fr ? 'Acte III — Le Monde Distorsion (3D)' : 'Act III — The Distortion World (3D)'}
    >
      {stage === 'explore' ? (
        <div className="space-y-2.5">
          {/* Header: Sector Title + Current 3D Surface Orientation + 3-Sector Progress + Mute */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-paper-2/75 px-3 py-2 text-xs">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-ink">
                <span>{fr ? zone.fr : zone.en}</span>
                <span
                  className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-950"
                  style={{ backgroundColor: orientBadge.bg }}
                >
                  {orientBadge.text}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-ink-3">{fr ? zone.subFr : zone.subEn}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  if (next) {
                    stopMusicRef.current?.();
                    stopMusicRef.current = null;
                  } else {
                    stopMusicRef.current = playSinnohTrack(
                      stage === 'explore' ? 'distortion' : 'giratina-battle',
                      { keepIfSame: true, force: true },
                    );
                  }
                }}
                aria-label={muted ? (fr ? 'Activer la musique' : 'Unmute music') : fr ? 'Couper la musique' : 'Mute music'}
                className="cursor-pointer rounded-lg border border-line bg-card px-2 py-1 font-mono text-[10px] font-black text-ink hover:bg-paper-2 active:scale-95"
              >
                {muted ? '🔇' : '♪ OST'}
              </button>
              {DISTORTION_ZONES.map((zItem) => {
                const passed = zItem.id < zoneIdx;
                const current = zItem.id === zoneIdx;
                return (
                  <span
                    key={zItem.id}
                    className={`flex h-6 w-6 items-center justify-center rounded-md border font-mono text-[10px] font-black ${
                      passed
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : current
                          ? 'border-amber-400 bg-amber-400/20 text-amber-800 dark:text-amber-200'
                          : 'border-line bg-card text-ink-3 opacity-50'
                    }`}
                  >
                    {passed ? '✓' : zItem.id + 1}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Interactive 360° True 3D Walls & Ceiling Distortion Stage */}
          <div
            className="relative overflow-hidden rounded-2xl border-2 bg-[#040814] shadow-2xl"
            style={{ borderColor: `${zone.accent}88` }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={() => {
                hoverTileRef.current = null;
                dragRef.current.active = false;
              }}
              className="block h-[375px] w-full cursor-grab touch-none active:cursor-grabbing sm:h-[430px]"
            />
            <div className="pointer-events-none absolute top-2 left-2.5 flex items-center gap-1.5">
              <span className="rounded-md bg-slate-950/75 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-200 backdrop-blur-sm">
                {fr ? `Pas ${stepsCount}` : `Steps ${stepsCount}`}
              </span>
              {totalSeals > 0 && (
                <span
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-black backdrop-blur-sm ${
                    bridgeUnlocked
                      ? 'border-emerald-400/70 bg-emerald-950/85 text-emerald-200'
                      : 'border-amber-400/70 bg-amber-950/85 text-amber-200'
                  }`}
                >
                  {bridgeUnlocked
                    ? fr
                      ? '✦ Pont ouvert'
                      : '✦ Bridge open'
                    : fr
                      ? `◆ Sceaux ${litSeals.length}/${totalSeals}`
                      : `◆ Seals ${litSeals.length}/${totalSeals}`}
                </span>
              )}
            </div>
            <span className="pointer-events-none absolute top-2 right-2.5 rounded-md bg-slate-950/75 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-200 backdrop-blur-sm">
              ↻ {fr ? 'Glisser 360° : murs & sous le plafond' : 'Drag 360°: walls & under ceiling'}
            </span>

            {/* Quick Camera Angle Peeks floating cleanly at bottom-right inside viewport */}
            <div className="absolute right-2 bottom-2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  camCtrlRef.current.targetPitch = 0.52;
                }}
                title={fr ? 'Vue du dessus (sol)' : 'Look from above (floor)'}
                className="cursor-pointer rounded-md border border-slate-400/40 bg-slate-950/80 px-2 py-1 font-mono text-[10px] font-bold text-sky-200 backdrop-blur-sm hover:bg-slate-800 active:scale-95"
              >
                ⬇ {fr ? 'Sol' : 'Floor'}
              </button>
              <button
                type="button"
                onClick={() => {
                  camCtrlRef.current.targetPitch = -0.62;
                }}
                title={fr ? 'Regarder sous le plafond inversé' : 'Peek under upside-down ceiling'}
                className="cursor-pointer rounded-md border border-fuchsia-400/50 bg-slate-950/80 px-2 py-1 font-mono text-[10px] font-bold text-fuchsia-200 backdrop-blur-sm hover:bg-slate-800 active:scale-95"
              >
                ⬆ {fr ? 'Plafond' : 'Ceiling'}
              </button>
              <button
                type="button"
                onClick={focusCameraOnExplorer}
                title={fr ? 'Orienter la caméra sur le dresseur' : 'Aim camera at explorer'}
                className="cursor-pointer rounded-md border border-amber-400/50 bg-slate-950/80 px-2 py-1 font-mono text-[10px] font-bold text-amber-200 backdrop-blur-sm hover:bg-slate-800 active:scale-95"
              >
                🎯
              </button>
            </div>

            {hintBanner && (
              <div
                className={`pointer-events-none absolute inset-x-3 bottom-11 mx-auto w-fit max-w-[92%] rounded-xl border px-3 py-1.5 text-center text-[11px] font-bold shadow-lg backdrop-blur-md ${
                  hintBanner.tone === 'good'
                    ? 'border-emerald-400/70 bg-emerald-950/85 text-emerald-100'
                    : hintBanner.tone === 'warn'
                      ? 'border-amber-400/70 bg-amber-950/85 text-amber-100'
                      : 'border-sky-400/60 bg-slate-950/85 text-sky-100'
                }`}
              >
                {hintBanner.text}
              </div>
            )}
          </div>

          {/* Action Row + Camera-Aligned Tactile D-Pad */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                tone="quiet"
                className="min-h-9 px-2.5 text-xs"
                disabled={!canUndo}
                onClick={undoStep}
                title={fr ? 'Annuler (U / Ctrl+Z)' : 'Undo (U / Ctrl+Z)'}
              >
                ↩ {fr ? 'Annuler' : 'Undo'}
              </Button>
              <Button
                tone="quiet"
                className="min-h-9 px-2.5 text-xs"
                onClick={() => {
                  initZone(zoneIdx);
                  playG4BattleSfx('resist');
                }}
              >
                ↺ {fr ? 'Reset' : 'Reset'}
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              <span />
              <button
                type="button"
                aria-label={fr ? 'Haut' : 'Up'}
                onClick={() => moveScreenDir(0, -1)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card font-bold hover:bg-paper-2 active:scale-95"
              >
                ▲
              </button>
              <span />
              <button
                type="button"
                aria-label={fr ? 'Gauche' : 'Left'}
                onClick={() => moveScreenDir(-1, 0)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card font-bold hover:bg-paper-2 active:scale-95"
              >
                ◀
              </button>
              <button
                type="button"
                aria-label={fr ? 'Bas' : 'Down'}
                onClick={() => moveScreenDir(0, 1)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card font-bold hover:bg-paper-2 active:scale-95"
              >
                ▼
              </button>
              <button
                type="button"
                aria-label={fr ? 'Droite' : 'Right'}
                onClick={() => moveScreenDir(1, 0)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-card font-bold hover:bg-paper-2 active:scale-95"
              >
                ▶
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ═══ CLIMAX: ICONIC POKÉMON PLATINUM GIRATINA (ORIGIN FORME) SCREAMER!! ═══ */
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-2xl border-2 border-rose-500/80 bg-[#05010a] shadow-[0_0_32px_rgba(244,63,94,0.35)]">
            <canvas ref={screamerCanvasRef} className="block h-[300px] w-full sm:h-[340px]" />
            <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border border-rose-400/50 bg-slate-950/90 px-3.5 py-2.5 text-center backdrop-blur-md">
              {screamerPhase === 'shadow' ? (
                <p className="font-mono text-xs font-bold tracking-wide text-rose-200 animate-pulse">
                  {fr
                    ? '…La gravité s’arrête. Une ombre colossale jaillit sous l’autel…'
                    : '…Gravity halts. A colossal shadow rises beneath the altar…'}
                </p>
              ) : screamerPhase === 'jump' ? (
                <p className="font-mono text-sm font-black tracking-widest text-rose-300 uppercase">
                  {fr ? '⚡ GIRATINA (FORME ORIGINE) SURGIT DE L’OMBRE !' : '⚡ GIRATINA (ORIGIN FORME) LUNGES FROM THE SHADOWS!'}
                </p>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-center gap-2 font-mono text-xs font-black text-amber-300">
                    <img src={ITEM_SPRITE('griseous-orb')} alt="" className="pk-pixel h-5 w-5 object-contain" />
                    <span>
                      {fr ? 'ORBE PLATINÉ OBTENU · FAILLE STABILISÉE !' : 'GRISEOUS ORB OBTAINED · RIFT STABILIZED!'}
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-snug text-slate-200">
                    {mode === 'quest'
                      ? fr
                        ? 'Tu as tenu tête à Giratina et refermé la brèche ! Cynthia t’attend désormais au sommet de la Ligue de Sinnoh (#445 Carchacrok).'
                        : 'You withstood Giratina’s roar and sealed the tear! Champion Cynthia now awaits you at the Sinnoh League (#445 Garchomp).'
                      : fr
                        ? 'Giratina retourne dans les profondeurs de l’antimatière…'
                        : 'Giratina recedes into the depths of antimatter…'}
                  </p>
                </div>
              )}
            </div>
          </div>

          {screamerPhase === 'calm' && (
            <div className="flex flex-wrap gap-2">
              {mode === 'replay' && (
                <Button tone="quiet" className="min-h-10 flex-1 text-xs" onClick={reset}>
                  ↻ {fr ? 'Retraverser la Distorsion' : 'Replay Distortion World'}
                </Button>
              )}
              <Button tone="primary" className="min-h-10 flex-[1.6] text-xs font-extrabold" onClick={finishDistortion}>
                <img src={ITEM_SPRITE('griseous-orb')} alt="" className="pk-pixel h-4 w-4 object-contain" />
                <span>
                  {mode === 'quest'
                    ? fr
                      ? 'Sceller la faille → Ligue de Sinnoh (Acte IV)'
                      : 'Seal the Rift → Sinnoh League (Act IV)'
                    : fr
                      ? 'Quitter le Monde Distorsion'
                      : 'Leave Distortion World'}
                </span>
              </Button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
