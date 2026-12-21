/**
 * Pure, deterministic Gen 5 Pokémon Black & White 1v1 Single Battle engine for Act III ("Palais de N")!
 *
 * Authentic Pokémon Black & White climax rules:
 * - Player picks their Gen 5 Starter (Serperior, Emboar, or Samurott) + Lead from an iconic 5-Pokémon Unova squad
 *   headed by their awakened Dragon (Reshiram or Zekrom).
 * - Phase 1: King N (Opposite Tao Dragon, Zoroark, Archeops, Klinklang) in N's Throne Room.
 * - Between phases: N fully restores your team & bag -> Ghetsis storms in with DNA-Spliced Kyurem!
 * - Phase 2: Ghetsis (Cofagrigus, Bisharp, Black/White Kyurem, Hydreigon).
 * - Every mon carries its verified Showdown Gen 5 animated sprite slug (`gen5ani/${slug}.gif` / `gen5ani-back/${slug}.gif`)
 *   and `moveType` on attack events for type-matched arena VFX!
 */
import type { UnovaPath } from './unovaQuest.js';

export type G5Type =
  | 'fire'
  | 'electric'
  | 'dragon'
  | 'ice'
  | 'water'
  | 'grass'
  | 'ghost'
  | 'bug'
  | 'dark'
  | 'steel'
  | 'fighting'
  | 'psychic'
  | 'rock'
  | 'flying'
  | 'ground'
  | 'normal';

export type UnovaStarterChoice = 'serperior' | 'emboar' | 'samurott';

export interface G5Move {
  id: string;
  fr: string;
  en: string;
  type: G5Type;
  power: number; // 0 = heal/support
  healFrac?: number;
  drainFrac?: number;
  category: 'phys' | 'spec' | 'status';
}

export interface G5Mon {
  id: string;
  dex: number;
  /** Verified Pokémon Showdown Gen 5 animated sprite slug (`gen5ani/${slug}.gif` & `gen5ani-back/${slug}.gif`). */
  slug: string;
  /** PokeAPI official-artwork ID fallback. */
  artId: number;
  fr: string;
  en: string;
  level: number;
  types: readonly [G5Type] | readonly [G5Type, G5Type];
  maxHp: number;
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
  moves: readonly [G5Move, G5Move, G5Move, G5Move];
}

export type UnovaBossPhase = 'n' | 'ghetsis';

export interface G5Bag {
  fullRestore: number;
  maxRevive: number;
}

export interface UnovaBattleState {
  path: UnovaPath;
  starter: UnovaStarterChoice;
  phase: UnovaBossPhase;
  player: G5Mon[];
  enemy: G5Mon[];
  playerIdx: number;
  enemyIdx: number;
  bag: G5Bag;
  needsSwitch: boolean;
  turn: number;
  status: 'ongoing' | 'n_defeated' | 'victory' | 'defeat';
}

export type G5PlayerAction =
  | { kind: 'move'; moveIdx: 0 | 1 | 2 | 3 }
  | { kind: 'switch'; targetIdx: number }
  | { kind: 'item'; item: 'fullRestore' | 'maxRevive'; targetIdx: number };

export interface G5BattleEvent {
  kind: 'attack' | 'heal' | 'item' | 'switch' | 'faint';
  actor: 'player' | 'enemy';
  monDex: number;
  monFr: string;
  monEn: string;
  moveFr?: string;
  moveEn?: string;
  moveType?: G5Type;
  damage?: number;
  eff?: number;
  crit?: boolean;
  healed?: number;
  snapPlayerIdx: number;
  snapEnemyIdx: number;
  snapPlayerHp: number[];
  snapEnemyHp: number[];
}

export interface G5TurnOutcome {
  state: UnovaBattleState;
  events: G5BattleEvent[];
}

export const G5_TYPE_COLORS: Record<G5Type, string> = {
  fire: '#ea580c',
  electric: '#eab308',
  dragon: '#6366f1',
  ice: '#06b6d4',
  water: '#0284c7',
  grass: '#16a34a',
  ghost: '#7c3aed',
  bug: '#65a30d',
  dark: '#334155',
  steel: '#64748b',
  fighting: '#dc2626',
  psychic: '#db2777',
  rock: '#a16207',
  flying: '#38bdf8',
  ground: '#b45309',
  normal: '#71717a',
};

export const G5_TYPE_NAME: Record<G5Type, { fr: string; en: string }> = {
  fire: { fr: 'Feu', en: 'Fire' },
  electric: { fr: 'Électrik', en: 'Electric' },
  dragon: { fr: 'Dragon', en: 'Dragon' },
  ice: { fr: 'Glace', en: 'Ice' },
  water: { fr: 'Eau', en: 'Water' },
  grass: { fr: 'Plante', en: 'Grass' },
  ghost: { fr: 'Spectre', en: 'Ghost' },
  bug: { fr: 'Insecte', en: 'Bug' },
  dark: { fr: 'Ténèbres', en: 'Dark' },
  steel: { fr: 'Acier', en: 'Steel' },
  fighting: { fr: 'Combat', en: 'Fighting' },
  psychic: { fr: 'Psy', en: 'Psychic' },
  rock: { fr: 'Roche', en: 'Rock' },
  flying: { fr: 'Vol', en: 'Flying' },
  ground: { fr: 'Sol', en: 'Ground' },
  normal: { fr: 'Normal', en: 'Normal' },
};

const CHART: Partial<Record<G5Type, Partial<Record<G5Type, number>>>> = {
  fire: { grass: 2, ice: 2, bug: 2, steel: 2, fire: 0.5, water: 0.5, rock: 0.5, dragon: 0.5 },
  electric: { water: 2, flying: 2, electric: 0.5, grass: 0.5, dragon: 0.5, ground: 0 },
  dragon: { dragon: 2, steel: 0.5 },
  ice: { grass: 2, dragon: 2, flying: 2, ground: 2, fire: 0.5, water: 0.5, ice: 0.5, steel: 0.5 },
  water: { fire: 2, ground: 2, rock: 2, water: 0.5, grass: 0.5, dragon: 0.5 },
  grass: { water: 2, ground: 2, rock: 2, fire: 0.5, grass: 0.5, flying: 0.5, bug: 0.5, dragon: 0.5, steel: 0.5 },
  ghost: { ghost: 2, psychic: 2, dark: 0.5, steel: 0.5, normal: 0 },
  bug: { grass: 2, dark: 2, psychic: 2, fire: 0.5, fighting: 0.5, flying: 0.5, ghost: 0.5, steel: 0.5 },
  dark: { ghost: 2, psychic: 2, fighting: 0.5, dark: 0.5, steel: 0.5 },
  steel: { ice: 2, rock: 2, fire: 0.5, water: 0.5, electric: 0.5, steel: 0.5 },
  fighting: { normal: 2, ice: 2, rock: 2, dark: 2, steel: 2, flying: 0.5, psychic: 0.5, bug: 0.5, ghost: 0 },
  psychic: { fighting: 2, psychic: 0.5, steel: 0.5, dark: 0 },
  rock: { fire: 2, ice: 2, flying: 2, bug: 2, fighting: 0.5, ground: 0.5, steel: 0.5 },
  flying: { grass: 2, fighting: 2, bug: 2, electric: 0.5, rock: 0.5, steel: 0.5 },
  ground: { fire: 2, electric: 2, rock: 2, steel: 2, grass: 0.5, bug: 0.5, flying: 0 },
  normal: { rock: 0.5, steel: 0.5, ghost: 0 },
};

export function g5Effectiveness(moveType: G5Type, defTypes: readonly G5Type[]): number {
  let mult = 1;
  const row = CHART[moveType];
  if (!row) return 1;
  for (const dt of defTypes) {
    const v = row[dt];
    if (v !== undefined) mult *= v;
  }
  return mult;
}

function makeReshiram(level: number, player: boolean): G5Mon {
  const maxHp = player ? 208 : 186;
  return {
    id: 'reshiram',
    dex: 643,
    slug: 'reshiram',
    artId: 643,
    fr: 'Reshiram',
    en: 'Reshiram',
    level,
    types: ['dragon', 'fire'],
    maxHp,
    hp: maxHp,
    atk: 132,
    def: 118,
    spa: player ? 172 : 148,
    spd: 136,
    spe: player ? 116 : 104,
    moves: [
      { id: 'fusion-flare', fr: 'Flamme Croix', en: 'Fusion Flare', type: 'fire', power: 100, category: 'spec' },
      { id: 'dragon-pulse', fr: 'Dracochoc', en: 'Dragon Pulse', type: 'dragon', power: 85, category: 'spec' },
      { id: 'aura-sphere', fr: 'Aurasphère', en: 'Aura Sphere', type: 'fighting', power: 80, category: 'spec' },
      { id: 'extrasensory', fr: 'Extrasenseur', en: 'Extrasensory', type: 'psychic', power: 80, category: 'spec' },
    ],
  };
}

function makeZekrom(level: number, player: boolean): G5Mon {
  const maxHp = player ? 208 : 186;
  return {
    id: 'zekrom',
    dex: 644,
    slug: 'zekrom',
    artId: 644,
    fr: 'Zekrom',
    en: 'Zekrom',
    level,
    types: ['dragon', 'electric'],
    maxHp,
    hp: maxHp,
    atk: player ? 172 : 148,
    def: 136,
    spa: 132,
    spd: 118,
    spe: player ? 116 : 104,
    moves: [
      { id: 'fusion-bolt', fr: 'Éclair Croix', en: 'Fusion Bolt', type: 'electric', power: 100, category: 'phys' },
      { id: 'dragon-claw', fr: 'Dracogriffe', en: 'Dragon Claw', type: 'dragon', power: 85, category: 'phys' },
      { id: 'crunch', fr: 'Mâchouille', en: 'Crunch', type: 'dark', power: 80, category: 'phys' },
      { id: 'stone-edge', fr: 'Lame de Roc', en: 'Stone Edge', type: 'rock', power: 95, category: 'phys' },
    ],
  };
}

export const UNOVA_STARTERS: Record<UnovaStarterChoice, G5Mon> = {
  serperior: {
    id: 'serperior',
    dex: 497,
    slug: 'serperior',
    artId: 497,
    fr: 'Majaspic',
    en: 'Serperior',
    level: 54,
    types: ['grass'],
    maxHp: 178,
    hp: 178,
    atk: 108,
    def: 118,
    spa: 122,
    spd: 118,
    spe: 138,
    moves: [
      { id: 'leaf-blade', fr: 'Lame-Feuille', en: 'Leaf Blade', type: 'grass', power: 90, category: 'phys' },
      { id: 'giga-drain', fr: 'Giga-Sangsue', en: 'Giga Drain', type: 'grass', power: 75, drainFrac: 0.5, category: 'spec' },
      { id: 'dragon-pulse', fr: 'Dracochoc', en: 'Dragon Pulse', type: 'dragon', power: 85, category: 'spec' },
      { id: 'aqua-tail', fr: 'Hydroqueue', en: 'Aqua Tail', type: 'water', power: 90, category: 'phys' },
    ],
  },
  emboar: {
    id: 'emboar',
    dex: 500,
    slug: 'emboar',
    artId: 500,
    fr: 'Roitiflam',
    en: 'Emboar',
    level: 54,
    types: ['fire', 'fighting'],
    maxHp: 214,
    hp: 214,
    atk: 158,
    def: 94,
    spa: 120,
    spd: 94,
    spe: 92,
    moves: [
      { id: 'flare-blitz', fr: 'Boutefeu', en: 'Flare Blitz', type: 'fire', power: 110, category: 'phys' },
      { id: 'hammer-arm', fr: 'Marto-Poing', en: 'Hammer Arm', type: 'fighting', power: 100, category: 'phys' },
      { id: 'wild-charge', fr: 'Éclair Fou', en: 'Wild Charge', type: 'electric', power: 90, category: 'phys' },
      { id: 'head-smash', fr: 'Fracass’Tête', en: 'Head Smash', type: 'rock', power: 105, category: 'phys' },
    ],
  },
  samurott: {
    id: 'samurott',
    dex: 503,
    slug: 'samurott',
    artId: 503,
    fr: 'Clamiral',
    en: 'Samurott',
    level: 54,
    types: ['water'],
    maxHp: 196,
    hp: 196,
    atk: 132,
    def: 110,
    spa: 138,
    spd: 98,
    spe: 102,
    moves: [
      { id: 'razor-shell', fr: 'Coquilame', en: 'Razor Shell', type: 'water', power: 85, category: 'phys' },
      { id: 'ice-beam', fr: 'Laser Glace', en: 'Ice Beam', type: 'ice', power: 90, category: 'spec' },
      { id: 'megahorn', fr: 'Mégacorne', en: 'Megahorn', type: 'bug', power: 110, category: 'phys' },
      { id: 'sacred-sword', fr: 'Lame Sainte', en: 'Sacred Sword', type: 'fighting', power: 90, category: 'phys' },
    ],
  },
};

export function buildUnovaPlayerSquad(path: UnovaPath, starter: UnovaStarterChoice = 'samurott'): G5Mon[] {
  const dragon = path === 'ideal' ? makeZekrom(55, true) : makeReshiram(55, true);
  const starterMon: G5Mon = { ...UNOVA_STARTERS[starter], hp: UNOVA_STARTERS[starter].maxHp };
  const volcarona: G5Mon = {
    id: 'volcarona',
    dex: 637,
    slug: 'volcarona',
    artId: 637,
    fr: 'Pyrax',
    en: 'Volcarona',
    level: 54,
    types: ['bug', 'fire'],
    maxHp: 182,
    hp: 182,
    atk: 82,
    def: 94,
    spa: 162,
    spd: 130,
    spe: 124,
    moves: [
      { id: 'fiery-dance', fr: 'Danse du Feu', en: 'Fiery Dance', type: 'fire', power: 85, category: 'spec' },
      { id: 'bug-buzz', fr: 'Bourdon', en: 'Bug Buzz', type: 'bug', power: 90, category: 'spec' },
      { id: 'hurricane', fr: 'Vent Violent', en: 'Hurricane', type: 'flying', power: 100, category: 'spec' },
      { id: 'roost', fr: 'Atterrissage', en: 'Roost', type: 'flying', power: 0, healFrac: 0.5, category: 'status' },
    ],
  };
  const excadrill: G5Mon = {
    id: 'excadrill',
    dex: 530,
    slug: 'excadrill',
    artId: 530,
    fr: 'Minotaupe',
    en: 'Excadrill',
    level: 54,
    types: ['ground', 'steel'],
    maxHp: 204,
    hp: 204,
    atk: 162,
    def: 92,
    spa: 70,
    spd: 92,
    spe: 114,
    moves: [
      { id: 'earthquake', fr: 'Séisme', en: 'Earthquake', type: 'ground', power: 100, category: 'phys' },
      { id: 'iron-head', fr: 'Tête de Fer', en: 'Iron Head', type: 'steel', power: 80, category: 'phys' },
      { id: 'rock-slide', fr: 'Éboulement', en: 'Rock Slide', type: 'rock', power: 75, category: 'phys' },
      { id: 'x-scissor', fr: 'Plaie-Croix', en: 'X-Scissor', type: 'bug', power: 80, category: 'phys' },
    ],
  };
  const mienshao: G5Mon = {
    id: 'mienshao',
    dex: 620,
    slug: 'mienshao',
    artId: 620,
    fr: 'Shaofouine',
    en: 'Mienshao',
    level: 54,
    types: ['fighting'],
    maxHp: 164,
    hp: 164,
    atk: 154,
    def: 88,
    spa: 110,
    spd: 88,
    spe: 132,
    moves: [
      { id: 'high-jump-kick', fr: 'Pied Voltige', en: 'High Jump Kick', type: 'fighting', power: 105, category: 'phys' },
      { id: 'drain-punch', fr: 'Vampipoing', en: 'Drain Punch', type: 'fighting', power: 75, drainFrac: 0.5, category: 'phys' },
      { id: 'u-turn', fr: 'Demi-Tour', en: 'U-turn', type: 'bug', power: 70, category: 'phys' },
      { id: 'stone-edge', fr: 'Lame de Roc', en: 'Stone Edge', type: 'rock', power: 95, category: 'phys' },
    ],
  };
  return [dragon, starterMon, volcarona, excadrill, mienshao];
}

export function buildNSquad(path: UnovaPath): G5Mon[] {
  const oppDragon = path === 'ideal' ? makeReshiram(52, false) : makeZekrom(52, false);
  const zoroark: G5Mon = {
    id: 'zoroark',
    dex: 571,
    slug: 'zoroark',
    artId: 571,
    fr: 'Zoroark',
    en: 'Zoroark',
    level: 52,
    types: ['dark'],
    maxHp: 146,
    hp: 146,
    atk: 122,
    def: 82,
    spa: 138,
    spd: 84,
    spe: 120,
    moves: [
      { id: 'night-daze', fr: 'Explonuit', en: 'Night Daze', type: 'dark', power: 85, category: 'spec' },
      { id: 'flamethrower', fr: 'Lance-Flammes', en: 'Flamethrower', type: 'fire', power: 85, category: 'spec' },
      { id: 'focus-blast', fr: 'Exploforce', en: 'Focus Blast', type: 'fighting', power: 95, category: 'spec' },
      { id: 'shadow-claw', fr: 'Griffe Ombre', en: 'Shadow Claw', type: 'ghost', power: 75, category: 'phys' },
    ],
  };
  const archeops: G5Mon = {
    id: 'archeops',
    dex: 567,
    slug: 'archeops',
    artId: 567,
    fr: 'Aéroptéryx',
    en: 'Archeops',
    level: 52,
    types: ['rock', 'flying'],
    maxHp: 158,
    hp: 158,
    atk: 142,
    def: 84,
    spa: 112,
    spd: 84,
    spe: 122,
    moves: [
      { id: 'acrobatics', fr: 'Acrobatie', en: 'Acrobatics', type: 'flying', power: 90, category: 'phys' },
      { id: 'stone-edge', fr: 'Lame de Roc', en: 'Stone Edge', type: 'rock', power: 95, category: 'phys' },
      { id: 'crunch', fr: 'Mâchouille', en: 'Crunch', type: 'dark', power: 80, category: 'phys' },
      { id: 'dragon-claw', fr: 'Dracogriffe', en: 'Dragon Claw', type: 'dragon', power: 80, category: 'phys' },
    ],
  };
  const klinklang: G5Mon = {
    id: 'klinklang',
    dex: 601,
    slug: 'klinklang',
    artId: 601,
    fr: 'Cliticlic',
    en: 'Klinklang',
    level: 52,
    types: ['steel'],
    maxHp: 154,
    hp: 154,
    atk: 122,
    def: 130,
    spa: 88,
    spd: 100,
    spe: 104,
    moves: [
      { id: 'gear-grind', fr: 'Lancécrou', en: 'Gear Grind', type: 'steel', power: 90, category: 'phys' },
      { id: 'discharge', fr: 'Coup d’Jus', en: 'Discharge', type: 'electric', power: 80, category: 'spec' },
      { id: 'flash-cannon', fr: 'Luminocanon', en: 'Flash Cannon', type: 'steel', power: 80, category: 'spec' },
      { id: 'return', fr: 'Retour', en: 'Return', type: 'normal', power: 80, category: 'phys' },
    ],
  };
  return [oppDragon, zoroark, archeops, klinklang];
}

export function buildGhetsisSquad(path: UnovaPath): G5Mon[] {
  const isWhiteKyurem = path === 'ideal';
  const cofagrigus: G5Mon = {
    id: 'cofagrigus',
    dex: 563,
    slug: 'cofagrigus',
    artId: 563,
    fr: 'Tutankafer',
    en: 'Cofagrigus',
    level: 52,
    types: ['ghost'],
    maxHp: 158,
    hp: 158,
    atk: 72,
    def: 146,
    spa: 114,
    spd: 118,
    spe: 58,
    moves: [
      { id: 'shadow-ball', fr: 'Ball’Ombre', en: 'Shadow Ball', type: 'ghost', power: 80, category: 'spec' },
      { id: 'psychic', fr: 'Psyko', en: 'Psychic', type: 'psychic', power: 85, category: 'spec' },
      { id: 'will-o-wisp', fr: 'Feu Follet', en: 'Flame Hex', type: 'fire', power: 65, category: 'spec' },
      { id: 'recover-hex', fr: 'Soin Spectral', en: 'Recover Hex', type: 'ghost', power: 0, healFrac: 0.35, category: 'status' },
    ],
  };
  const bisharp: G5Mon = {
    id: 'bisharp',
    dex: 625,
    slug: 'bisharp',
    artId: 625,
    fr: 'Scalproie',
    en: 'Bisharp',
    level: 53,
    types: ['dark', 'steel'],
    maxHp: 156,
    hp: 156,
    atk: 140,
    def: 114,
    spa: 78,
    spd: 88,
    spe: 96,
    moves: [
      { id: 'iron-head', fr: 'Tête de Fer', en: 'Iron Head', type: 'steel', power: 80, category: 'phys' },
      { id: 'night-slash', fr: 'Tranche-Nuit', en: 'Night Slash', type: 'dark', power: 75, category: 'phys' },
      { id: 'x-scissor', fr: 'Plaie-Croix', en: 'X-Scissor', type: 'bug', power: 80, category: 'phys' },
      { id: 'stone-edge', fr: 'Lame de Roc', en: 'Stone Edge', type: 'rock', power: 90, category: 'phys' },
    ],
  };
  const kyurem: G5Mon = {
    id: isWhiteKyurem ? 'kyurem-white' : 'kyurem-black',
    dex: 646,
    slug: isWhiteKyurem ? 'kyurem-white' : 'kyurem-black',
    artId: isWhiteKyurem ? 10023 : 10022,
    fr: isWhiteKyurem ? 'Kyurem Blanc' : 'Kyurem Noir',
    en: isWhiteKyurem ? 'White Kyurem' : 'Black Kyurem',
    level: 54,
    types: ['dragon', 'ice'],
    maxHp: 214,
    hp: 214,
    atk: isWhiteKyurem ? 130 : 158,
    def: 116,
    spa: isWhiteKyurem ? 158 : 130,
    spd: 116,
    spe: 110,
    moves: [
      isWhiteKyurem
        ? { id: 'ice-burn', fr: 'Feu Glacé', en: 'Ice Burn', type: 'ice', power: 105, category: 'spec' }
        : { id: 'freeze-shock', fr: 'Éclair Gelé', en: 'Freeze Shock', type: 'ice', power: 105, category: 'phys' },
      { id: 'dragon-breath', fr: 'Dracosouffle', en: 'Dragon Breath', type: 'dragon', power: 80, category: 'spec' },
      isWhiteKyurem
        ? { id: 'fusion-flare', fr: 'Flamme Croix', en: 'Fusion Flare', type: 'fire', power: 95, category: 'spec' }
        : { id: 'fusion-bolt', fr: 'Éclair Croix', en: 'Fusion Bolt', type: 'electric', power: 95, category: 'phys' },
      { id: 'slash', fr: 'Tranche', en: 'Slash', type: 'normal', power: 70, category: 'phys' },
    ],
  };
  const hydreigon: G5Mon = {
    id: 'hydreigon',
    dex: 635,
    slug: 'hydreigon',
    artId: 635,
    fr: 'Trioxhydre',
    en: 'Hydreigon',
    level: 54,
    types: ['dark', 'dragon'],
    maxHp: 190,
    hp: 190,
    atk: 120,
    def: 108,
    spa: 146,
    spd: 108,
    spe: 114,
    moves: [
      { id: 'dragon-pulse', fr: 'Dracochoc', en: 'Dragon Pulse', type: 'dragon', power: 85, category: 'spec' },
      { id: 'dark-pulse', fr: 'Vibrobscur', en: 'Dark Pulse', type: 'dark', power: 80, category: 'spec' },
      { id: 'earth-power', fr: 'Telluriforce', en: 'Earth Power', type: 'ground', power: 85, category: 'spec' },
      { id: 'fire-blast', fr: 'Déflagration', en: 'Fire Blast', type: 'fire', power: 95, category: 'spec' },
    ],
  };
  return [cofagrigus, bisharp, kyurem, hydreigon];
}

export function createUnovaBattle(
  path: UnovaPath,
  starter: UnovaStarterChoice = 'samurott',
  leadIdx = 0,
): UnovaBattleState {
  const player = buildUnovaPlayerSquad(path, starter);
  const clampedLead = Math.max(0, Math.min(player.length - 1, leadIdx));
  return {
    path,
    starter,
    phase: 'n',
    player,
    enemy: buildNSquad(path),
    playerIdx: clampedLead,
    enemyIdx: 0,
    bag: { fullRestore: 2, maxRevive: 1 },
    needsSwitch: false,
    turn: 1,
    status: 'ongoing',
  };
}

export function startGhetsisPhase(state: UnovaBattleState): UnovaBattleState {
  return {
    path: state.path,
    starter: state.starter,
    phase: 'ghetsis',
    player: state.player.map((m) => ({ ...m, hp: m.maxHp })),
    enemy: buildGhetsisSquad(state.path),
    playerIdx: 0,
    enemyIdx: 0,
    bag: { fullRestore: 2, maxRevive: 1 },
    needsSwitch: false,
    turn: 1,
    status: 'ongoing',
  };
}

function calcDamage(attacker: G5Mon, defender: G5Mon, move: G5Move, rng: () => number): { dmg: number; eff: number; crit: boolean } {
  const eff = g5Effectiveness(move.type, defender.types);
  if (eff === 0) return { dmg: 0, eff: 0, crit: false };
  const stab = attacker.types.includes(move.type) ? 1.5 : 1;
  const crit = rng() < 0.0625;
  const atk = move.category === 'phys' ? attacker.atk : attacker.spa;
  const def = move.category === 'phys' ? defender.def : defender.spd;
  const base = (((2 * attacker.level) / 5 + 2) * move.power * (atk / Math.max(40, def))) / 50 + 2;
  const variance = 0.88 + rng() * 0.14;
  const dmg = Math.max(1, Math.round(base * stab * eff * (crit ? 1.5 : 1) * variance));
  return { dmg, eff, crit };
}

function pickBestMove(attacker: G5Mon, defender: G5Mon): G5Move {
  if (attacker.hp < attacker.maxHp * 0.36) {
    const heal = attacker.moves.find((m) => m.healFrac);
    if (heal) return heal;
  }
  let best = attacker.moves[0];
  let bestScore = -1;
  for (const m of attacker.moves) {
    if (m.power <= 0) continue;
    const eff = g5Effectiveness(m.type, defender.types);
    const stab = attacker.types.includes(m.type) ? 1.5 : 1;
    const score = m.power * eff * stab;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function pickNextEnemyIdx(enemy: readonly G5Mon[], against: G5Mon): number {
  let bestIdx = -1;
  let bestScore = -1;
  for (let i = 0; i < enemy.length; i++) {
    const cand = enemy[i]!;
    if (cand.hp <= 0) continue;
    const mv = pickBestMove(cand, against);
    const score = mv.power * g5Effectiveness(mv.type, against.types);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function executeUnovaTurn(
  prev: UnovaBattleState,
  action: G5PlayerAction,
  rng: () => number = Math.random,
): G5TurnOutcome {
  if (prev.status !== 'ongoing') return { state: prev, events: [] };

  const player = prev.player.map((m) => ({ ...m }));
  const enemy = prev.enemy.map((m) => ({ ...m }));
  const bag: G5Bag = { ...prev.bag };
  let playerIdx = prev.playerIdx;
  let enemyIdx = prev.enemyIdx;
  let needsSwitch = prev.needsSwitch;
  const events: G5BattleEvent[] = [];

  const pushEv = (ev: Omit<G5BattleEvent, 'snapPlayerIdx' | 'snapEnemyIdx' | 'snapPlayerHp' | 'snapEnemyHp'>) => {
    events.push({
      ...ev,
      snapPlayerIdx: playerIdx,
      snapEnemyIdx: enemyIdx,
      snapPlayerHp: player.map((m) => m.hp),
      snapEnemyHp: enemy.map((m) => m.hp),
    });
  };

  if (needsSwitch) {
    if (action.kind !== 'switch' || !player[action.targetIdx] || player[action.targetIdx]!.hp <= 0) {
      return { state: prev, events: [] };
    }
    playerIdx = action.targetIdx;
    needsSwitch = false;
    const nextMon = player[playerIdx]!;
    pushEv({ kind: 'switch', actor: 'player', monDex: nextMon.dex, monFr: nextMon.fr, monEn: nextMon.en });
    return {
      state: { ...prev, player, enemy, bag, playerIdx, enemyIdx, needsSwitch },
      events,
    };
  }

  const applyEnemyAttack = () => {
    const eMon = enemy[enemyIdx]!;
    const pMon = player[playerIdx]!;
    if (eMon.hp <= 0 || pMon.hp <= 0) return;
    const eMove = pickBestMove(eMon, pMon);
    if (eMove.healFrac) {
      const healed = Math.max(1, Math.min(eMon.maxHp - eMon.hp, Math.round(eMon.maxHp * eMove.healFrac)));
      eMon.hp = Math.min(eMon.maxHp, eMon.hp + healed);
      pushEv({
        kind: 'heal',
        actor: 'enemy',
        monDex: eMon.dex,
        monFr: eMon.fr,
        monEn: eMon.en,
        moveFr: eMove.fr,
        moveEn: eMove.en,
        moveType: eMove.type,
        healed,
      });
      return;
    }
    const { dmg, eff, crit } = calcDamage(eMon, pMon, eMove, rng);
    pMon.hp = Math.max(0, pMon.hp - dmg);
    pushEv({
      kind: 'attack',
      actor: 'enemy',
      monDex: eMon.dex,
      monFr: eMon.fr,
      monEn: eMon.en,
      moveFr: eMove.fr,
      moveEn: eMove.en,
      moveType: eMove.type,
      damage: dmg,
      eff,
      crit,
    });
    if (pMon.hp <= 0) {
      pushEv({ kind: 'faint', actor: 'player', monDex: pMon.dex, monFr: pMon.fr, monEn: pMon.en });
      if (player.some((m) => m.hp > 0)) needsSwitch = true;
    }
  };

  const applyPlayerMove = (moveIdx: 0 | 1 | 2 | 3) => {
    const pMon = player[playerIdx]!;
    const eMon = enemy[enemyIdx]!;
    if (pMon.hp <= 0 || eMon.hp <= 0) return;
    const mv = pMon.moves[moveIdx];
    if (mv.healFrac) {
      const healed = Math.max(1, Math.min(pMon.maxHp - pMon.hp, Math.round(pMon.maxHp * mv.healFrac)));
      pMon.hp = Math.min(pMon.maxHp, pMon.hp + healed);
      pushEv({
        kind: 'heal',
        actor: 'player',
        monDex: pMon.dex,
        monFr: pMon.fr,
        monEn: pMon.en,
        moveFr: mv.fr,
        moveEn: mv.en,
        moveType: mv.type,
        healed,
      });
      return;
    }
    const { dmg, eff, crit } = calcDamage(pMon, eMon, mv, rng);
    eMon.hp = Math.max(0, eMon.hp - dmg);
    let drained = 0;
    if (mv.drainFrac && dmg > 0 && pMon.hp < pMon.maxHp) {
      drained = Math.min(pMon.maxHp - pMon.hp, Math.max(1, Math.round(dmg * mv.drainFrac)));
      pMon.hp += drained;
    }
    pushEv({
      kind: 'attack',
      actor: 'player',
      monDex: pMon.dex,
      monFr: pMon.fr,
      monEn: pMon.en,
      moveFr: mv.fr,
      moveEn: mv.en,
      moveType: mv.type,
      damage: dmg,
      eff,
      crit,
      healed: drained || undefined,
    });
    if (eMon.hp <= 0) {
      pushEv({ kind: 'faint', actor: 'enemy', monDex: eMon.dex, monFr: eMon.fr, monEn: eMon.en });
      const nextE = pickNextEnemyIdx(enemy, pMon);
      if (nextE >= 0) {
        enemyIdx = nextE;
        const sent = enemy[enemyIdx]!;
        pushEv({ kind: 'switch', actor: 'enemy', monDex: sent.dex, monFr: sent.fr, monEn: sent.en });
      }
    }
  };

  if (action.kind === 'switch') {
    const target = player[action.targetIdx];
    if (!target || target.hp <= 0 || action.targetIdx === playerIdx) return { state: prev, events: [] };
    playerIdx = action.targetIdx;
    pushEv({ kind: 'switch', actor: 'player', monDex: target.dex, monFr: target.fr, monEn: target.en });
    applyEnemyAttack();
  } else if (action.kind === 'item') {
    const target = player[action.targetIdx];
    if (!target) return { state: prev, events: [] };
    if (action.item === 'fullRestore') {
      if (bag.fullRestore <= 0 || target.hp <= 0 || target.hp >= target.maxHp) return { state: prev, events: [] };
      const healed = target.maxHp - target.hp;
      target.hp = target.maxHp;
      bag.fullRestore -= 1;
      pushEv({
        kind: 'item',
        actor: 'player',
        monDex: target.dex,
        monFr: target.fr,
        monEn: target.en,
        moveFr: 'Guérison',
        moveEn: 'Full Restore',
        healed,
      });
    } else {
      if (bag.maxRevive <= 0 || target.hp > 0) return { state: prev, events: [] };
      target.hp = target.maxHp;
      bag.maxRevive -= 1;
      pushEv({
        kind: 'item',
        actor: 'player',
        monDex: target.dex,
        monFr: target.fr,
        monEn: target.en,
        moveFr: 'Rappel Max',
        moveEn: 'Max Revive',
        healed: target.maxHp,
      });
    }
    applyEnemyAttack();
  } else {
    const pFirst = player[playerIdx]!.spe >= enemy[enemyIdx]!.spe;
    if (pFirst) {
      applyPlayerMove(action.moveIdx);
      if (enemy.some((m) => m.hp > 0) && enemy[enemyIdx]!.hp > 0) {
        const enemyJustFainted = events.some((ev) => ev.kind === 'faint' && ev.actor === 'enemy');
        if (!enemyJustFainted) applyEnemyAttack();
      }
    } else {
      applyEnemyAttack();
      if (!needsSwitch && player[playerIdx]!.hp > 0 && enemy[enemyIdx]!.hp > 0) {
        applyPlayerMove(action.moveIdx);
      }
    }
  }

  let status: UnovaBattleState['status'] = 'ongoing';
  if (enemy.every((m) => m.hp <= 0)) {
    status = prev.phase === 'n' ? 'n_defeated' : 'victory';
    needsSwitch = false;
  } else if (player.every((m) => m.hp <= 0)) {
    status = 'defeat';
    needsSwitch = false;
  }

  return {
    state: {
      ...prev,
      player,
      enemy,
      bag,
      playerIdx,
      enemyIdx,
      needsSwitch,
      turn: prev.turn + 1,
      status,
    },
    events,
  };
}
