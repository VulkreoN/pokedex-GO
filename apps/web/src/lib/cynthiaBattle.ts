/**
 * Authentic Pokémon Platinum × Pokémon Showdown Gen 4 6v6 Turn-Based Battle Engine for Act III vs Champion Cynthia!
 *
 * Emits a rich ordered `events: BattleStepEvent[]` timeline for every turn so the arena animates each beat
 * one-by-one like Pokémon Showdown (lunge -> type VFX + SFX -> floating damage popup -> smooth HP bar drain ->
 * held item proc -> faint drop -> Poké Ball send-out -> next action!), while keeping state updates pure & testable.
 *
 * Authentic Generation IV mechanics:
 * - Pre-Fairy 17-type chart (Spiritomb has 0 weaknesses; Togekiss is Normal/Flying; Ice is 4× on Garchomp & Torterra!).
 * - Physical / Special split, STAB (1.5×), Priority moves, Setup moves (Swords Dance, Nasty Plot, Bulk Up),
 *   Status moves (Thunder Wave, Will-O-Wisp, Recover), Held Items (Focus Sash, Sitrus Berry, Leftovers, Life Orb,
 *   Expert Belt, type-boost items), Intimidate, Serene Grace, Marvel Scale, and selectable Lead Pokémon!
 */
import type { Lang } from '@mydexpogo/shared';

export type G4Type =
  | 'normal'
  | 'fire'
  | 'water'
  | 'electric'
  | 'grass'
  | 'ice'
  | 'fighting'
  | 'poison'
  | 'ground'
  | 'flying'
  | 'psychic'
  | 'bug'
  | 'rock'
  | 'ghost'
  | 'dragon'
  | 'dark'
  | 'steel';

export type MoveCat = 'phys' | 'spec' | 'status';
export type StatusId = 'none' | 'brn' | 'par' | 'psn';
export type StarterChoice = 'torterra' | 'infernape' | 'empoleon';

export type HeldItemId =
  | 'none'
  | 'sitrus_berry'
  | 'leftovers'
  | 'life_orb'
  | 'focus_sash'
  | 'expert_belt'
  | 'sharp_beak'
  | 'magnet'
  | 'mystic_water';

export const ITEM_LABELS: Record<HeldItemId, { fr: string; en: string; descFr: string; descEn: string }> = {
  none: { fr: '', en: '', descFr: '', descEn: '' },
  sitrus_berry: { fr: 'Baie Sitrus', en: 'Sitrus Berry', descFr: '+25% PV sous 50%', descEn: '+25% HP below 50%' },
  leftovers: { fr: 'Restes', en: 'Leftovers', descFr: '+6% PV/tour', descEn: '+6% HP/turn' },
  life_orb: { fr: 'Orbe Vie', en: 'Life Orb', descFr: 'Dégâts ×1,3 (-10% PV)', descEn: '1.3× power (-10% HP)' },
  focus_sash: { fr: 'Ceinture Force', en: 'Focus Sash', descFr: 'Survit à 1 K.O. (1 PV)', descEn: 'Survives 1 OHKO at 1 HP' },
  expert_belt: { fr: 'Ceinture Pro', en: 'Expert Belt', descFr: 'Super efficace ×1,2', descEn: '1.2× super-effective' },
  sharp_beak: { fr: 'Bec Pointu', en: 'Sharp Beak', descFr: 'Vol ×1,2', descEn: '1.2× Flying moves' },
  magnet: { fr: 'Aimant', en: 'Magnet', descFr: 'Électrik ×1,2', descEn: '1.2× Electric moves' },
  mystic_water: { fr: 'Eau Mystique', en: 'Mystic Water', descFr: 'Eau ×1,2', descEn: '1.2× Water moves' },
};

export interface G4MoveSpec {
  id: string;
  fr: string;
  en: string;
  noteFr?: string;
  noteEn?: string;
  type: G4Type;
  cat: MoveCat;
  power: number;
  acc: number;
  maxPp: number;
  priority?: number;
  recoil?: number;
  healFrac?: number;
  flinch?: number;
  status?: { id: Exclude<StatusId, 'none'>; chance: number };
  selfBoost?: { atk?: number; def?: number; spa?: number };
  selfDefDrop?: number;
}

export interface G4MoveState {
  spec: G4MoveSpec;
  pp: number;
}

export interface G4MonSpec {
  id: string;
  dex: number;
  fr: string;
  en: string;
  english: string;
  level: number;
  types: readonly [G4Type] | readonly [G4Type, G4Type];
  ability?: 'intimidate' | 'pressure' | 'serene_grace' | 'sand_veil' | 'marvel_scale';
  item: HeldItemId;
  stats: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  moves: readonly G4MoveSpec[];
}

export interface G4MonState {
  spec: G4MonSpec;
  hp: number;
  maxHp: number;
  status: StatusId;
  item: HeldItemId;
  atkStage: number;
  defStage: number;
  spaStage: number;
  moves: G4MoveState[];
}

export interface BattleLogLine {
  id: number;
  fr: string;
  en: string;
  tone?: 'info' | 'super' | 'resist' | 'ko' | 'cynthia' | 'heal' | 'boost';
}

/** Visual frame snapshot emitted at each beat of a turn so the UI animates Showdown-style step by step! */
export interface BattleFrameSnapshot {
  playerIdx: number;
  cynthiaIdx: number;
  playerHp: number;
  playerMaxHp: number;
  cynthiaHp: number;
  cynthiaMaxHp: number;
  playerStatus: StatusId;
  cynthiaStatus: StatusId;
  playerAtk: number;
  playerDef: number;
  playerSpa: number;
  cynthiaAtk: number;
  cynthiaDef: number;
  cynthiaSpa: number;
  playerItem: HeldItemId;
  cynthiaItem: HeldItemId;
  playerAlive: boolean[];
  cynthiaAlive: boolean[];
}

export interface BattleStepEvent {
  id: number;
  kind: 'attack' | 'hit' | 'miss' | 'status' | 'stat' | 'heal' | 'item' | 'faint' | 'sendout' | 'dialogue' | 'victory' | 'defeat';
  side: 'player' | 'cynthia' | 'none';
  fr: string;
  en: string;
  tone?: BattleLogLine['tone'];
  moveType?: G4Type;
  dmg?: number;
  dmgPct?: number;
  mult?: number;
  crit?: boolean;
  cryDex?: number;
  cryEnglish?: string;
  sfx?: 'hit' | 'super' | 'resist' | 'crit' | 'stat_up' | 'stat_down' | 'status' | 'heal' | 'faint' | 'ball' | 'miss';
  snap: BattleFrameSnapshot;
}

export interface CynthiaBattleState {
  turn: number;
  phase: 'choose' | 'force_switch' | 'won' | 'lost';
  playerTeam: G4MonState[];
  playerIdx: number;
  cynthiaTeam: G4MonState[];
  cynthiaIdx: number;
  fullRestoresLeft: number;
  cynthiaRestoresLeft: number;
  log: BattleLogLine[];
  lastTurnEvents: BattleStepEvent[];
  nextLogId: number;
  lastHitSide: 'player' | 'cynthia' | 'both' | null;
  lastCryDex: number | null;
}

/** Authentic Gen 4 (17-type, pre-Fairy) type effectiveness matrix. */
export const GEN4_TYPES: readonly G4Type[] = [
  'normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison',
  'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel',
];

export const TYPE_NAME: Record<G4Type, { fr: string; en: string }> = {
  normal: { fr: 'Normal', en: 'Normal' },
  fire: { fr: 'Feu', en: 'Fire' },
  water: { fr: 'Eau', en: 'Water' },
  electric: { fr: 'Électrik', en: 'Electric' },
  grass: { fr: 'Plante', en: 'Grass' },
  ice: { fr: 'Glace', en: 'Ice' },
  fighting: { fr: 'Combat', en: 'Fighting' },
  poison: { fr: 'Poison', en: 'Poison' },
  ground: { fr: 'Sol', en: 'Ground' },
  flying: { fr: 'Vol', en: 'Flying' },
  psychic: { fr: 'Psy', en: 'Psychic' },
  bug: { fr: 'Insecte', en: 'Bug' },
  rock: { fr: 'Roche', en: 'Rock' },
  ghost: { fr: 'Spectre', en: 'Ghost' },
  dragon: { fr: 'Dragon', en: 'Dragon' },
  dark: { fr: 'Ténèbres', en: 'Dark' },
  steel: { fr: 'Acier', en: 'Steel' },
};

const CHART: Partial<Record<G4Type, Partial<Record<G4Type, number>>>> = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
  water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
  grass: { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
  ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
  fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2 },
  poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0 },
  ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
  flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
  bug: { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5 },
  rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5, steel: 0.5 },
  dragon: { dragon: 2, steel: 0.5 },
  dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, steel: 0.5 },
  steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5 },
};

export const TYPE_COLOR: Record<G4Type, string> = {
  normal: '#94a3b8',
  fire: '#ea580c',
  water: '#2563eb',
  electric: '#ca8a04',
  grass: '#16a34a',
  ice: '#0891b2',
  fighting: '#b91c1c',
  poison: '#9333ea',
  ground: '#b45309',
  flying: '#6366f1',
  psychic: '#db2777',
  bug: '#65a30d',
  rock: '#78716c',
  ghost: '#581c87',
  dragon: '#4338ca',
  dark: '#334155',
  steel: '#475569',
};

export function typeEffectiveness(moveType: G4Type, defenderTypes: readonly G4Type[]): number {
  let mult = 1;
  for (const dt of defenderTypes) {
    mult *= CHART[moveType]?.[dt] ?? 1;
  }
  return mult;
}

const M: Record<string, G4MoveSpec> = {
  earthquake: { id: 'earthquake', fr: 'Séisme', en: 'Earthquake', type: 'ground', cat: 'phys', power: 100, acc: 100, maxPp: 10 },
  wood_hammer: { id: 'wood_hammer', fr: 'Martobois', en: 'Wood Hammer', noteFr: 'Contrecoup 25%', noteEn: '25% recoil', type: 'grass', cat: 'phys', power: 120, acc: 100, maxPp: 15, recoil: 0.25 },
  stone_edge: { id: 'stone_edge', fr: 'Lame de Roc', en: 'Stone Edge', noteFr: 'Haut taux crit.', noteEn: 'High crit rate', type: 'rock', cat: 'phys', power: 100, acc: 85, maxPp: 5 },
  crunch: { id: 'crunch', fr: 'Mâchouille', en: 'Crunch', type: 'dark', cat: 'phys', power: 80, acc: 100, maxPp: 15 },
  flare_blitz: { id: 'flare_blitz', fr: 'Boutefeu', en: 'Flare Blitz', noteFr: 'Contrecoup · 10% Brûl.', noteEn: 'Recoil · 10% Burn', type: 'fire', cat: 'phys', power: 120, acc: 100, maxPp: 15, recoil: 0.25, status: { id: 'brn', chance: 0.1 } },
  close_combat: { id: 'close_combat', fr: 'Close Combat', en: 'Close Combat', noteFr: '-1 Déf. lanceur', noteEn: '-1 self Def', type: 'fighting', cat: 'phys', power: 120, acc: 100, maxPp: 5, selfDefDrop: 1 },
  mach_punch: { id: 'mach_punch', fr: 'Mach Punch', en: 'Mach Punch', noteFr: 'Priorité +1', noteEn: 'Priority +1', type: 'fighting', cat: 'phys', power: 40, acc: 100, maxPp: 30, priority: 1 },
  grass_knot: { id: 'grass_knot', fr: 'Nœud Herbe', en: 'Grass Knot', type: 'grass', cat: 'spec', power: 85, acc: 100, maxPp: 20 },
  surf: { id: 'surf', fr: 'Surf', en: 'Surf', type: 'water', cat: 'spec', power: 95, acc: 100, maxPp: 15 },
  ice_beam: { id: 'ice_beam', fr: 'Laser Glace', en: 'Ice Beam', type: 'ice', cat: 'spec', power: 95, acc: 100, maxPp: 10 },
  flash_cannon: { id: 'flash_cannon', fr: 'Luminocanon', en: 'Flash Cannon', type: 'steel', cat: 'spec', power: 80, acc: 100, maxPp: 10 },
  brave_bird: { id: 'brave_bird', fr: 'Rapace', en: 'Brave Bird', noteFr: 'Contrecoup 25%', noteEn: '25% recoil', type: 'flying', cat: 'phys', power: 120, acc: 100, maxPp: 15, recoil: 0.25 },
  roost: { id: 'roost', fr: 'Atterrissage', en: 'Roost', noteFr: 'Soigne 50% PV', noteEn: 'Heals 50% HP', type: 'flying', cat: 'status', power: 0, acc: 100, maxPp: 10, healFrac: 0.5 },
  quick_attack: { id: 'quick_attack', fr: 'Vive-Attaque', en: 'Quick Attack', noteFr: 'Priorité +1', noteEn: 'Priority +1', type: 'normal', cat: 'phys', power: 40, acc: 100, maxPp: 30, priority: 1 },
  thunder_wave: { id: 'thunder_wave', fr: 'Cage-Éclair', en: 'Thunder Wave', noteFr: 'Paralyse (-50% Vit)', noteEn: 'Paralyzes (-50% Spe)', type: 'electric', cat: 'status', power: 0, acc: 100, maxPp: 20, status: { id: 'par', chance: 1 } },
  will_o_wisp: { id: 'will_o_wisp', fr: 'Feu Follet', en: 'Will-O-Wisp', noteFr: 'Brûle (-Atk Phys)', noteEn: 'Burns (-Phys Atk)', type: 'fire', cat: 'status', power: 0, acc: 85, maxPp: 15, status: { id: 'brn', chance: 1 } },
  swords_dance: { id: 'swords_dance', fr: 'Danse-Lames', en: 'Swords Dance', noteFr: 'Attaque +2', noteEn: 'Attack +2', type: 'normal', cat: 'status', power: 0, acc: 100, maxPp: 20, selfBoost: { atk: 2 } },
  nasty_plot: { id: 'nasty_plot', fr: 'Machination', en: 'Nasty Plot', noteFr: 'Atq. Spé +2', noteEn: 'Sp. Atk +2', type: 'dark', cat: 'status', power: 0, acc: 100, maxPp: 20, selfBoost: { spa: 2 } },
  bulk_up: { id: 'bulk_up', fr: 'Gonflette', en: 'Bulk Up', noteFr: 'Atk +1 · Déf +1', noteEn: 'Atk +1 · Def +1', type: 'fighting', cat: 'status', power: 0, acc: 100, maxPp: 20, selfBoost: { atk: 1, def: 1 } },
  thunderbolt: { id: 'thunderbolt', fr: 'Tonnerre', en: 'Thunderbolt', noteFr: '10% Paralyse', noteEn: '10% Paralyze', type: 'electric', cat: 'spec', power: 95, acc: 100, maxPp: 15, status: { id: 'par', chance: 0.1 } },
  ice_fang: { id: 'ice_fang', fr: 'Crocs Givre', en: 'Ice Fang', noteFr: '10% Trouille', noteEn: '10% Flinch', type: 'ice', cat: 'phys', power: 65, acc: 95, maxPp: 15, flinch: 0.1 },
  aura_sphere: { id: 'aura_sphere', fr: 'Aurasphère', en: 'Aura Sphere', noteFr: 'N’échoue jamais', noteEn: 'Never misses', type: 'fighting', cat: 'spec', power: 90, acc: 100, maxPp: 20 },
  bullet_punch: { id: 'bullet_punch', fr: 'Pisto-Poing', en: 'Bullet Punch', noteFr: 'Priorité +1', noteEn: 'Priority +1', type: 'steel', cat: 'phys', power: 40, acc: 100, maxPp: 30, priority: 1 },
  dark_pulse: { id: 'dark_pulse', fr: 'Vibrobscur', en: 'Dark Pulse', noteFr: '20% Trouille', noteEn: '20% Flinch', type: 'dark', cat: 'spec', power: 80, acc: 100, maxPp: 15, flinch: 0.2 },
  waterfall: { id: 'waterfall', fr: 'Cascade', en: 'Waterfall', noteFr: '20% Trouille', noteEn: '20% Flinch', type: 'water', cat: 'phys', power: 80, acc: 100, maxPp: 15, flinch: 0.2 },
  aqua_jet: { id: 'aqua_jet', fr: 'Aqua-Jet', en: 'Aqua Jet', noteFr: 'Priorité +1', noteEn: 'Priority +1', type: 'water', cat: 'phys', power: 40, acc: 100, maxPp: 20, priority: 1 },
  ice_shard: { id: 'ice_shard', fr: 'Éclats Glace', en: 'Ice Shard', noteFr: 'Priorité +1', noteEn: 'Priority +1', type: 'ice', cat: 'phys', power: 40, acc: 100, maxPp: 30, priority: 1 },
  ice_punch: { id: 'ice_punch', fr: 'Poinglace', en: 'Ice Punch', type: 'ice', cat: 'phys', power: 75, acc: 100, maxPp: 15 },
  night_slash: { id: 'night_slash', fr: 'Tranche-Nuit', en: 'Night Slash', noteFr: 'Haut taux crit.', noteEn: 'High crit rate', type: 'dark', cat: 'phys', power: 70, acc: 100, maxPp: 15 },
  shadow_ball: { id: 'shadow_ball', fr: 'Ball’Ombre', en: 'Shadow Ball', type: 'ghost', cat: 'spec', power: 80, acc: 100, maxPp: 15 },
  psychic: { id: 'psychic', fr: 'Psyko', en: 'Psychic', type: 'psychic', cat: 'spec', power: 90, acc: 100, maxPp: 10 },
  energy_ball: { id: 'energy_ball', fr: 'Éco-Sphère', en: 'Energy Ball', type: 'grass', cat: 'spec', power: 80, acc: 100, maxPp: 10 },
  sludge_bomb: { id: 'sludge_bomb', fr: 'Bombe Beurk', en: 'Sludge Bomb', noteFr: '25% Poison', noteEn: '25% Poison', type: 'poison', cat: 'spec', power: 90, acc: 100, maxPp: 10, status: { id: 'psn', chance: 0.25 } },
  extrasensory: { id: 'extrasensory', fr: 'Extrasenseur', en: 'Extrasensory', noteFr: '10% Trouille', noteEn: '10% Flinch', type: 'psychic', cat: 'spec', power: 80, acc: 100, maxPp: 20, flinch: 0.1 },
  air_slash: { id: 'air_slash', fr: 'Lame d’Air', en: 'Air Slash', noteFr: 'Trouille (Sérénité)', noteEn: 'Flinch (Serene Grace)', type: 'flying', cat: 'spec', power: 75, acc: 95, maxPp: 15, flinch: 0.25 },
  dragon_pulse: { id: 'dragon_pulse', fr: 'Dracochoc', en: 'Dragon Pulse', type: 'dragon', cat: 'spec', power: 90, acc: 100, maxPp: 10 },
  extreme_speed: { id: 'extreme_speed', fr: 'Vit. Extrême', en: 'Extreme Speed', noteFr: 'Priorité +2', noteEn: 'Priority +2', type: 'normal', cat: 'phys', power: 80, acc: 100, maxPp: 5, priority: 2 },
  recover: { id: 'recover', fr: 'Soin', en: 'Recover', noteFr: 'Soigne 50% PV', noteEn: 'Heals 50% HP', type: 'normal', cat: 'status', power: 0, acc: 100, maxPp: 5, healFrac: 0.5 },
  dragon_rush: { id: 'dragon_rush', fr: 'Dracocharge', en: 'Dragon Rush', noteFr: '20% Trouille', noteEn: '20% Flinch', type: 'dragon', cat: 'phys', power: 100, acc: 80, maxPp: 10, flinch: 0.2 },
  flamethrower: { id: 'flamethrower', fr: 'Lance-Flammes', en: 'Flamethrower', noteFr: '10% Brûlure', noteEn: '10% Burn', type: 'fire', cat: 'spec', power: 95, acc: 100, maxPp: 15, status: { id: 'brn', chance: 0.1 } },
};

export const STARTER_SPECS: Record<StarterChoice, G4MonSpec> = {
  torterra: {
    id: 'torterra',
    dex: 389,
    fr: 'Torterra',
    en: 'Torterra',
    english: 'Torterra',
    level: 62,
    types: ['grass', 'ground'],
    item: 'leftovers',
    stats: { hp: 215, atk: 168, def: 156, spa: 112, spd: 132, spe: 95 },
    moves: [M.earthquake!, M.wood_hammer!, M.stone_edge!, M.swords_dance!],
  },
  infernape: {
    id: 'infernape',
    dex: 392,
    fr: 'Simiabraz',
    en: 'Infernape',
    english: 'Infernape',
    level: 62,
    types: ['fire', 'fighting'],
    item: 'life_orb',
    stats: { hp: 192, atk: 162, def: 112, spa: 158, spd: 112, spe: 164 },
    moves: [M.flare_blitz!, M.close_combat!, M.mach_punch!, M.grass_knot!],
  },
  empoleon: {
    id: 'empoleon',
    dex: 395,
    fr: 'Pingoléon',
    en: 'Empoleon',
    english: 'Empoleon',
    level: 62,
    types: ['water', 'steel'],
    item: 'leftovers',
    stats: { hp: 204, atk: 122, def: 138, spa: 170, spd: 152, spe: 104 },
    moves: [M.surf!, M.ice_beam!, M.flash_cannon!, M.grass_knot!],
  },
};

export const PLAYER_CORE_SPECS: readonly G4MonSpec[] = [
  {
    id: 'staraptor',
    dex: 398,
    fr: 'Étouraptor',
    en: 'Staraptor',
    english: 'Staraptor',
    level: 61,
    types: ['normal', 'flying'],
    ability: 'intimidate',
    item: 'sharp_beak',
    stats: { hp: 196, atk: 176, def: 108, spa: 82, spd: 96, spe: 154 },
    moves: [M.brave_bird!, M.close_combat!, M.quick_attack!, M.roost!],
  },
  {
    id: 'luxray',
    dex: 405,
    fr: 'Luxray',
    en: 'Luxray',
    english: 'Luxray',
    level: 61,
    types: ['electric'],
    ability: 'intimidate',
    item: 'magnet',
    stats: { hp: 192, atk: 172, def: 118, spa: 142, spd: 118, spe: 118 },
    moves: [M.thunderbolt!, M.crunch!, M.ice_fang!, M.thunder_wave!],
  },
  {
    id: 'lucario_p',
    dex: 448,
    fr: 'Lucario',
    en: 'Lucario',
    english: 'Lucario',
    level: 62,
    types: ['fighting', 'steel'],
    item: 'expert_belt',
    stats: { hp: 186, atk: 168, def: 112, spa: 172, spd: 112, spe: 146 },
    moves: [M.aura_sphere!, M.close_combat!, M.bullet_punch!, M.swords_dance!],
  },
  {
    id: 'floatzel',
    dex: 419,
    fr: 'Mustéflott',
    en: 'Floatzel',
    english: 'Floatzel',
    level: 61,
    types: ['water'],
    item: 'mystic_water',
    stats: { hp: 196, atk: 158, def: 96, spa: 122, spd: 94, spe: 170 },
    moves: [M.waterfall!, M.ice_fang!, M.aqua_jet!, M.bulk_up!],
  },
  {
    id: 'weavile',
    dex: 461,
    fr: 'Dimoret',
    en: 'Weavile',
    english: 'Weavile',
    level: 62,
    types: ['dark', 'ice'],
    item: 'focus_sash',
    stats: { hp: 182, atk: 182, def: 104, spa: 72, spd: 128, spe: 186 },
    moves: [M.ice_shard!, M.ice_punch!, M.night_slash!, M.swords_dance!],
  },
];

export const CYNTHIA_TEAM_SPECS: readonly G4MonSpec[] = [
  {
    id: 'spiritomb',
    dex: 442,
    fr: 'Spiritomb',
    en: 'Spiritomb',
    english: 'Spiritomb',
    level: 58,
    types: ['ghost', 'dark'],
    ability: 'pressure',
    item: 'leftovers',
    stats: { hp: 164, atk: 128, def: 144, spa: 132, spd: 144, spe: 68 },
    moves: [M.dark_pulse!, M.shadow_ball!, M.psychic!, M.will_o_wisp!],
  },
  {
    id: 'roserade',
    dex: 407,
    fr: 'Roserade',
    en: 'Roserade',
    english: 'Roserade',
    level: 58,
    types: ['grass', 'poison'],
    item: 'expert_belt',
    stats: { hp: 168, atk: 98, def: 96, spa: 162, spd: 142, spe: 130 },
    moves: [M.energy_ball!, M.sludge_bomb!, M.extrasensory!, M.shadow_ball!],
  },
  {
    id: 'togekiss',
    dex: 468,
    fr: 'Togekiss',
    en: 'Togekiss',
    english: 'Togekiss',
    level: 60,
    types: ['normal', 'flying'],
    ability: 'serene_grace',
    item: 'leftovers',
    stats: { hp: 196, atk: 78, def: 134, spa: 160, spd: 154, spe: 124 },
    moves: [M.air_slash!, M.aura_sphere!, M.thunder_wave!, M.roost!],
  },
  {
    id: 'lucario_c',
    dex: 448,
    fr: 'Lucario',
    en: 'Lucario',
    english: 'Lucario',
    level: 60,
    types: ['fighting', 'steel'],
    item: 'life_orb',
    stats: { hp: 176, atk: 152, def: 106, spa: 158, spd: 106, spe: 136 },
    moves: [M.aura_sphere!, M.dragon_pulse!, M.extreme_speed!, M.nasty_plot!],
  },
  {
    id: 'milotic',
    dex: 350,
    fr: 'Milobellus',
    en: 'Milotic',
    english: 'Milotic',
    level: 60,
    types: ['water'],
    ability: 'marvel_scale',
    item: 'leftovers',
    stats: { hp: 204, atk: 88, def: 118, spa: 144, spd: 164, spe: 122 },
    moves: [M.surf!, M.ice_beam!, M.dragon_pulse!, M.recover!],
  },
  {
    id: 'garchomp',
    dex: 445,
    fr: 'Carchacrok',
    en: 'Garchomp',
    english: 'Garchomp',
    level: 62,
    types: ['dragon', 'ground'],
    ability: 'sand_veil',
    item: 'sitrus_berry',
    stats: { hp: 224, atk: 184, def: 140, spa: 118, spd: 126, spe: 158 },
    moves: [M.dragon_rush!, M.earthquake!, M.flamethrower!, M.swords_dance!],
  },
];

export function buildPlayerRoster(starter: StarterChoice): readonly G4MonSpec[] {
  return [STARTER_SPECS[starter], ...PLAYER_CORE_SPECS];
}

function instantiate(spec: G4MonSpec): G4MonState {
  return {
    spec,
    hp: spec.stats.hp,
    maxHp: spec.stats.hp,
    status: 'none',
    item: spec.item,
    atkStage: 0,
    defStage: 0,
    spaStage: 0,
    moves: spec.moves.map((m) => ({ spec: m, pp: m.maxPp })),
  };
}

function stageMult(stage: number): number {
  const s = Math.max(-6, Math.min(6, stage));
  return s >= 0 ? (2 + s) / 2 : 2 / (2 - s);
}

function effectiveSpe(m: G4MonState): number {
  return m.status === 'par' ? Math.floor(m.spec.stats.spe * 0.5) : m.spec.stats.spe;
}

export function snapshotBattle(s: CynthiaBattleState): BattleFrameSnapshot {
  const p = s.playerTeam[s.playerIdx]!;
  const c = s.cynthiaTeam[s.cynthiaIdx]!;
  return {
    playerIdx: s.playerIdx,
    cynthiaIdx: s.cynthiaIdx,
    playerHp: p.hp,
    playerMaxHp: p.maxHp,
    cynthiaHp: c.hp,
    cynthiaMaxHp: c.maxHp,
    playerStatus: p.status,
    cynthiaStatus: c.status,
    playerAtk: p.atkStage,
    playerDef: p.defStage,
    playerSpa: p.spaStage,
    cynthiaAtk: c.atkStage,
    cynthiaDef: c.defStage,
    cynthiaSpa: c.spaStage,
    playerItem: p.item,
    cynthiaItem: c.item,
    playerAlive: s.playerTeam.map((m) => m.hp > 0),
    cynthiaAlive: s.cynthiaTeam.map((m) => m.hp > 0),
  };
}

export function createCynthiaBattle(starter: StarterChoice, leadIdx = 0): CynthiaBattleState {
  const roster = buildPlayerRoster(starter).map(instantiate);
  const safeLead = leadIdx >= 0 && leadIdx < roster.length ? leadIdx : 0;
  const cynthiaTeam = CYNTHIA_TEAM_SPECS.map(instantiate);
  const state: CynthiaBattleState = {
    turn: 1,
    phase: 'choose',
    playerTeam: roster,
    playerIdx: safeLead,
    cynthiaTeam,
    cynthiaIdx: 0,
    fullRestoresLeft: 1,
    cynthiaRestoresLeft: 1,
    nextLogId: 2,
    lastHitSide: null,
    lastCryDex: cynthiaTeam[0]!.spec.dex,
    log: [
      {
        id: 1,
        fr: `Cynthia envoie Spiritomb ! À toi, ${roster[safeLead]!.spec.fr} !`,
        en: `Cynthia sent out Spiritomb! Go, ${roster[safeLead]!.spec.en}!`,
        tone: 'cynthia',
      },
    ],
    lastTurnEvents: [],
  };
  // Trigger lead entry ability (e.g. if player chose Staraptor or Luxray as lead!)
  triggerEntryAbility(state, 'player');
  return state;
}

function cloneState(s: CynthiaBattleState): CynthiaBattleState {
  return {
    ...s,
    playerTeam: s.playerTeam.map((m) => ({ ...m, moves: m.moves.map((mv) => ({ ...mv })) })),
    cynthiaTeam: s.cynthiaTeam.map((m) => ({ ...m, moves: m.moves.map((mv) => ({ ...mv })) })),
    log: [...s.log],
    lastTurnEvents: [],
  };
}

function emitEvent(
  s: CynthiaBattleState,
  ev: Omit<BattleStepEvent, 'id' | 'snap'> & { log?: boolean },
) {
  const id = s.nextLogId++;
  if (ev.log !== false) {
    s.log.push({ id, fr: ev.fr, en: ev.en, tone: ev.tone ?? 'info' });
    if (s.log.length > 48) s.log = s.log.slice(-48);
  }
  s.lastTurnEvents.push({
    ...ev,
    id,
    snap: snapshotBattle(s),
  });
}

function computeDamage(
  attacker: G4MonState,
  defender: G4MonState,
  move: G4MoveSpec,
  rng: () => number,
): { dmg: number; mult: number; crit: boolean } {
  const mult = typeEffectiveness(move.type, defender.spec.types);
  if (mult === 0 || move.power === 0) return { dmg: 0, mult, crit: false };
  const highCrit = move.id === 'stone_edge' || move.id === 'night_slash';
  const crit = rng() < (highCrit ? 0.125 : 0.0625);
  const isPhys = move.cat === 'phys';
  const atk =
    (isPhys
      ? attacker.spec.stats.atk * stageMult(crit && attacker.atkStage < 0 ? 0 : attacker.atkStage)
      : attacker.spec.stats.spa * stageMult(crit && attacker.spaStage < 0 ? 0 : attacker.spaStage)) *
    (isPhys && attacker.status === 'brn' ? 0.6 : 1);
  let def = isPhys
    ? defender.spec.stats.def * stageMult(crit && defender.defStage > 0 ? 0 : defender.defStage)
    : defender.spec.stats.spd;
  if (isPhys && defender.spec.ability === 'marvel_scale' && defender.status !== 'none') def *= 1.35;
  const base = (((2 * attacker.spec.level) / 5 + 2) * move.power * (atk / Math.max(1, def))) / 50 + 2;
  const stab = attacker.spec.types.includes(move.type) ? 1.5 : 1;
  let itemMult = 1;
  if (attacker.item === 'life_orb') itemMult *= 1.3;
  else if (attacker.item === 'expert_belt' && mult >= 2) itemMult *= 1.2;
  else if (attacker.item === 'sharp_beak' && move.type === 'flying') itemMult *= 1.2;
  else if (attacker.item === 'magnet' && move.type === 'electric') itemMult *= 1.2;
  else if (attacker.item === 'mystic_water' && move.type === 'water') itemMult *= 1.2;
  const variance = 0.88 + rng() * 0.12;
  const dmg = Math.max(1, Math.floor(base * stab * mult * itemMult * (crit ? 1.5 : 1) * variance));
  return { dmg, mult, crit };
}

function pickCynthiaMove(cynthia: G4MonState, target: G4MonState, rng: () => number): number {
  const usable = cynthia.moves.map((m, i) => ({ m, i })).filter(({ m }) => m.pp > 0);
  if (!usable.length) return 0;
  // Recover / Roost when low HP
  const rec = usable.find(({ m }) => m.spec.healFrac && cynthia.hp < cynthia.maxHp * 0.45);
  if (rec && rng() < 0.52) return rec.i;
  // Occasional tactical status / setup move when healthy
  const statusMv = usable.find(({ m }) => m.spec.cat === 'status' && m.spec.status && target.status === 'none');
  if (statusMv && cynthia.hp > cynthia.maxHp * 0.65 && rng() < 0.28) return statusMv.i;
  const boostMv = usable.find(({ m }) => m.spec.selfBoost && cynthia.atkStage < 2 && cynthia.spaStage < 2);
  if (boostMv && cynthia.hp > cynthia.maxHp * 0.72 && rng() < 0.22) return boostMv.i;

  const scored = usable
    .filter(({ m }) => m.spec.cat !== 'status')
    .map(({ m, i }) => {
      const mult = typeEffectiveness(m.spec.type, target.spec.types);
      const stab = cynthia.spec.types.includes(m.spec.type) ? 1.5 : 1;
      return { i, score: m.spec.power * mult * stab * (m.spec.acc / 100) };
    })
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return usable[0]!.i;
  if (scored.length > 1 && rng() > 0.75) return scored[1]!.i;
  return scored[0]!.i;
}

function pickNextCynthiaMon(s: CynthiaBattleState): number {
  const player = s.playerTeam[s.playerIdx]!;
  const alive = s.cynthiaTeam
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.hp > 0);
  if (!alive.length) return -1;
  if (alive.length === 1) return alive[0]!.i;
  // Keep Garchomp as Cynthia's dramatic ace for last!
  const nonAce = alive.filter(({ m }) => m.spec.id !== 'garchomp');
  const pool = nonAce.length ? nonAce : alive;
  let bestIdx = pool[0]!.i;
  let bestScore = -1;
  for (const { m, i } of pool) {
    let sc = 0;
    for (const mv of m.moves) {
      sc = Math.max(sc, mv.spec.power * typeEffectiveness(mv.spec.type, player.spec.types));
    }
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function triggerEntryAbility(s: CynthiaBattleState, side: 'player' | 'cynthia') {
  const active = side === 'player' ? s.playerTeam[s.playerIdx]! : s.cynthiaTeam[s.cynthiaIdx]!;
  const foe = side === 'player' ? s.cynthiaTeam[s.cynthiaIdx]! : s.playerTeam[s.playerIdx]!;
  if (active.spec.ability === 'intimidate' && foe.hp > 0) {
    foe.atkStage = Math.max(-6, foe.atkStage - 1);
    emitEvent(s, {
      kind: 'stat',
      side: side === 'player' ? 'cynthia' : 'player',
      sfx: 'stat_down',
      tone: 'boost',
      fr: `Intimidation de ${active.spec.fr} baisse l’Attaque de ${foe.spec.fr} !`,
      en: `${active.spec.en}’s Intimidate lowered ${foe.spec.en}’s Attack!`,
    });
  }
}

function checkSitrusBerry(s: CynthiaBattleState, side: 'player' | 'cynthia') {
  const mon = side === 'player' ? s.playerTeam[s.playerIdx]! : s.cynthiaTeam[s.cynthiaIdx]!;
  if (mon.hp > 0 && mon.hp <= mon.maxHp * 0.5 && mon.item === 'sitrus_berry') {
    mon.item = 'none';
    const gain = Math.max(1, Math.round(mon.maxHp * 0.25));
    mon.hp = Math.min(mon.maxHp, mon.hp + gain);
    emitEvent(s, {
      kind: 'item',
      side,
      sfx: 'heal',
      tone: 'heal',
      fr: `${mon.spec.fr} mange sa Baie Sitrus (+${gain} PV) !`,
      en: `${mon.spec.en} ate its Sitrus Berry (+${gain} HP)!`,
    });
  }
}

function executeMove(
  s: CynthiaBattleState,
  side: 'player' | 'cynthia',
  moveIdx: number,
  rng: () => number,
): { flinchedDefender: boolean } {
  const attacker = side === 'player' ? s.playerTeam[s.playerIdx]! : s.cynthiaTeam[s.cynthiaIdx]!;
  const defender = side === 'player' ? s.cynthiaTeam[s.cynthiaIdx]! : s.playerTeam[s.playerIdx]!;
  const targetSide: 'player' | 'cynthia' = side === 'player' ? 'cynthia' : 'player';
  if (attacker.hp <= 0 || defender.hp <= 0) return { flinchedDefender: false };

  if (attacker.status === 'par' && rng() < 0.25) {
    emitEvent(s, {
      kind: 'status',
      side,
      sfx: 'status',
      fr: `${attacker.spec.fr} est paralysé et ne peut pas attaquer !`,
      en: `${attacker.spec.en} is paralyzed! It can’t move!`,
    });
    return { flinchedDefender: false };
  }

  const mvState = attacker.moves[moveIdx] ?? attacker.moves[0]!;
  if (mvState.pp > 0) mvState.pp -= 1;
  const mv = mvState.spec;

  // Beat 1: Announce the move + lunge animation!
  emitEvent(s, {
    kind: 'attack',
    side,
    moveType: mv.type,
    fr: `${attacker.spec.fr} utilise ${mv.fr} !`,
    en: `${attacker.spec.en} used ${mv.en}!`,
    log: false,
  });

  // Self heal (Recover / Roost)
  if (mv.healFrac) {
    const gain = Math.max(1, Math.round(attacker.maxHp * mv.healFrac));
    attacker.hp = Math.min(attacker.maxHp, attacker.hp + gain);
    emitEvent(s, {
      kind: 'heal',
      side,
      sfx: 'heal',
      tone: 'heal',
      fr: `${attacker.spec.fr} utilise ${mv.fr} et récupère +${gain} PV !`,
      en: `${attacker.spec.en} used ${mv.en} and restored +${gain} HP!`,
    });
    return { flinchedDefender: false };
  }

  // Self stat boost (Swords Dance, Nasty Plot, Bulk Up)
  if (mv.selfBoost) {
    if (mv.selfBoost.atk) attacker.atkStage = Math.min(6, attacker.atkStage + mv.selfBoost.atk);
    if (mv.selfBoost.def) attacker.defStage = Math.min(6, attacker.defStage + mv.selfBoost.def);
    if (mv.selfBoost.spa) attacker.spaStage = Math.min(6, attacker.spaStage + mv.selfBoost.spa);
    emitEvent(s, {
      kind: 'stat',
      side,
      sfx: 'stat_up',
      tone: 'boost',
      fr: `${attacker.spec.fr} utilise ${mv.fr} ! Ses stats grimpent en flèche !`,
      en: `${attacker.spec.en} used ${mv.en}! Its stats sharply rose!`,
    });
    return { flinchedDefender: false };
  }

  // Pure status move (Thunder Wave, Will-O-Wisp)
  if (mv.cat === 'status' && mv.status) {
    const immune =
      (mv.status.id === 'par' && defender.spec.types.includes('ground')) ||
      (mv.status.id === 'brn' && defender.spec.types.includes('fire')) ||
      defender.status !== 'none';
    if (immune || rng() * 100 > mv.acc) {
      emitEvent(s, {
        kind: 'miss',
        side: targetSide,
        sfx: 'miss',
        fr: `${attacker.spec.fr} utilise ${mv.fr}… mais ça échoue !`,
        en: `${attacker.spec.en} used ${mv.en}… but it failed!`,
      });
      return { flinchedDefender: false };
    }
    defender.status = mv.status.id;
    const stFr = mv.status.id === 'brn' ? 'brûlé' : 'paralysé';
    const stEn = mv.status.id === 'brn' ? 'burned' : 'paralyzed';
    emitEvent(s, {
      kind: 'status',
      side: targetSide,
      sfx: 'status',
      tone: 'boost',
      fr: `${defender.spec.fr} est ${stFr} par ${mv.fr} !`,
      en: `${defender.spec.en} was ${stEn} by ${mv.en}!`,
    });
    return { flinchedDefender: false };
  }

  // Accuracy check
  if (rng() * 100 > mv.acc) {
    emitEvent(s, {
      kind: 'miss',
      side: targetSide,
      sfx: 'miss',
      fr: `${attacker.spec.fr} utilise ${mv.fr}… mais rate sa cible !`,
      en: `${attacker.spec.en} used ${mv.en}… but it missed!`,
    });
    return { flinchedDefender: false };
  }

  const { dmg, mult, crit } = computeDamage(attacker, defender, mv, rng);
  if (mult === 0) {
    emitEvent(s, {
      kind: 'miss',
      side: targetSide,
      sfx: 'resist',
      tone: 'resist',
      fr: `${attacker.spec.fr} utilise ${mv.fr}… Ça n’affecte pas ${defender.spec.fr} !`,
      en: `${attacker.spec.en} used ${mv.en}… It doesn’t affect ${defender.spec.en}!`,
    });
    return { flinchedDefender: false };
  }

  // Focus Sash clutch save (100% HP -> survives lethal blow at 1 HP!)
  let actualDmg = dmg;
  let sashTriggered = false;
  if (defender.hp === defender.maxHp && dmg >= defender.hp && defender.item === 'focus_sash') {
    actualDmg = defender.hp - 1;
    defender.hp = 1;
    defender.item = 'none';
    sashTriggered = true;
  } else {
    defender.hp = Math.max(0, defender.hp - dmg);
  }

  s.lastHitSide =
    s.lastHitSide && s.lastHitSide !== targetSide
      ? 'both'
      : targetSide;

  const dmgPct = Math.max(1, Math.round((actualDmg / Math.max(1, defender.maxHp)) * 100));
  const effFr = mult >= 4 ? ' Super efficace (×4) !!' : mult >= 2 ? ' Super efficace !' : mult < 1 ? ' Peu efficace…' : '';
  const effEn = mult >= 4 ? ' Super effective (4×)!!' : mult >= 2 ? ' Super effective!' : mult < 1 ? ' Not very effective…' : '';
  const critFr = crit ? ' Coup critique !' : '';
  const critEn = crit ? ' Critical hit!' : '';

  emitEvent(s, {
    kind: 'hit',
    side: targetSide,
    moveType: mv.type,
    dmg: actualDmg,
    dmgPct,
    mult,
    crit,
    sfx: crit ? 'crit' : mult >= 2 ? 'super' : mult < 1 ? 'resist' : 'hit',
    tone: mult >= 2 ? 'super' : mult < 1 ? 'resist' : 'info',
    fr: `${attacker.spec.fr} utilise ${mv.fr} (-${actualDmg} PV).${critFr}${effFr}`,
    en: `${attacker.spec.en} used ${mv.en} (-${actualDmg} HP).${critEn}${effEn}`,
  });

  if (sashTriggered) {
    emitEvent(s, {
      kind: 'item',
      side: targetSide,
      sfx: 'stat_up',
      tone: 'boost',
      fr: `${defender.spec.fr} tient bon grâce à sa Ceinture Force (1 PV) !`,
      en: `${defender.spec.en} hung on using its Focus Sash (1 HP)!`,
    });
  }

  // Sitrus Berry check right after taking damage!
  checkSitrusBerry(s, targetSide);

  // Recoil & Life Orb chip
  if (mv.recoil && actualDmg > 0 && attacker.hp > 0) {
    const rec = Math.max(1, Math.floor(actualDmg * mv.recoil));
    attacker.hp = Math.max(0, attacker.hp - rec);
    emitEvent(s, {
      kind: 'hit',
      side,
      dmg: rec,
      sfx: 'resist',
      fr: `${attacker.spec.fr} subit le contrecoup (-${rec} PV).`,
      en: `${attacker.spec.en} took recoil damage (-${rec} HP).`,
    });
  }
  if (attacker.item === 'life_orb' && actualDmg > 0 && attacker.hp > 0) {
    const chip = Math.max(1, Math.floor(attacker.maxHp / 10));
    attacker.hp = Math.max(0, attacker.hp - chip);
    emitEvent(s, {
      kind: 'item',
      side,
      fr: `${attacker.spec.fr} perd ${chip} PV à cause de l’Orbe Vie.`,
      en: `${attacker.spec.en} lost ${chip} HP from Life Orb.`,
    });
  }
  if (mv.selfDefDrop && attacker.hp > 0) {
    attacker.defStage = Math.max(-6, attacker.defStage - mv.selfDefDrop);
  }

  if (defender.hp > 0 && mv.status && defender.status === 'none' && rng() < mv.status.chance) {
    defender.status = mv.status.id;
    const stFr = mv.status.id === 'brn' ? 'brûlé' : mv.status.id === 'par' ? 'paralysé' : 'empoisonné';
    const stEn = mv.status.id === 'brn' ? 'burned' : mv.status.id === 'par' ? 'paralyzed' : 'poisoned';
    emitEvent(s, {
      kind: 'status',
      side: targetSide,
      sfx: 'status',
      fr: `${defender.spec.fr} est ${stFr} !`,
      en: `${defender.spec.en} was ${stEn}!`,
    });
  }

  const flinchRate = (mv.flinch ?? 0) * (attacker.spec.ability === 'serene_grace' ? 1.8 : 1);
  const flinchedDefender = defender.hp > 0 && flinchRate > 0 && rng() < flinchRate;
  return { flinchedDefender };
}

function applyEndOfTurnEffects(s: CynthiaBattleState) {
  for (const [side, mon] of [
    ['player', s.playerTeam[s.playerIdx]!] as const,
    ['cynthia', s.cynthiaTeam[s.cynthiaIdx]!] as const,
  ]) {
    if (mon.hp <= 0) continue;
    if (mon.item === 'leftovers' && mon.hp < mon.maxHp) {
      const gain = Math.max(1, Math.floor(mon.maxHp / 16));
      mon.hp = Math.min(mon.maxHp, mon.hp + gain);
      emitEvent(s, {
        kind: 'heal',
        side,
        sfx: 'heal',
        tone: 'heal',
        fr: `${mon.spec.fr} récupère un peu de PV grâce aux Restes (+${gain}).`,
        en: `${mon.spec.en} restored a little HP using Leftovers (+${gain}).`,
      });
    }
    if (mon.status === 'brn' || mon.status === 'psn') {
      const tick = Math.max(1, Math.floor(mon.maxHp / 10));
      mon.hp = Math.max(0, mon.hp - tick);
      emitEvent(s, {
        kind: 'hit',
        side,
        dmg: tick,
        sfx: 'resist',
        fr: `${mon.spec.fr} souffre de ${mon.status === 'brn' ? 'sa brûlure' : 'son poison'} (-${tick} PV).`,
        en: `${mon.spec.en} is hurt by ${mon.status === 'brn' ? 'its burn' : 'poison'} (-${tick} HP).`,
      });
    }
  }
}

function resolveFaints(s: CynthiaBattleState) {
  const cMon = s.cynthiaTeam[s.cynthiaIdx]!;
  if (cMon.hp <= 0) {
    emitEvent(s, {
      kind: 'faint',
      side: 'cynthia',
      sfx: 'faint',
      tone: 'ko',
      fr: `${cMon.spec.fr} ennemi est K.O. !`,
      en: `Cynthia’s ${cMon.spec.en} fainted!`,
    });
    const nextC = pickNextCynthiaMon(s);
    if (nextC < 0) {
      s.phase = 'won';
      emitEvent(s, {
        kind: 'victory',
        side: 'cynthia',
        tone: 'cynthia',
        fr: 'Cynthia : « Quel combat exceptionnel ! Tu es digne du Panthéon de Sinnoh. »',
        en: 'Cynthia: “What an unforgettable battle! You truly deserve the Sinnoh Hall of Fame.”',
      });
      return;
    }
    s.cynthiaIdx = nextC;
    const sent = s.cynthiaTeam[nextC]!;
    s.lastCryDex = sent.spec.dex;
    emitEvent(s, {
      kind: 'sendout',
      side: 'cynthia',
      sfx: 'ball',
      cryDex: sent.spec.dex,
      cryEnglish: sent.spec.english,
      tone: 'cynthia',
      fr:
        sent.spec.id === 'garchomp'
          ? 'Cynthia : « Montre-leur ta force, Carchacrok ! » — Carchacrok N.62 entre en scène !'
          : `Cynthia envoie ${sent.spec.fr} !`,
      en:
        sent.spec.id === 'garchomp'
          ? 'Cynthia: “Show them your power, Garchomp!” — Lv.62 Garchomp enters the arena!'
          : `Cynthia sent out ${sent.spec.en}!`,
    });
  }

  const pMon = s.playerTeam[s.playerIdx]!;
  if (pMon.hp <= 0) {
    emitEvent(s, {
      kind: 'faint',
      side: 'player',
      sfx: 'faint',
      tone: 'ko',
      fr: `${pMon.spec.fr} est K.O. !`,
      en: `${pMon.spec.en} fainted!`,
    });
    const anyAlive = s.playerTeam.some((m) => m.hp > 0);
    if (!anyAlive) {
      s.phase = 'lost';
      emitEvent(s, {
        kind: 'defeat',
        side: 'player',
        tone: 'cynthia',
        fr: 'Cynthia : « Ton équipe s’est battue avec cœur. Reviens me défier quand tu voudras ! »',
        en: 'Cynthia: “Your team fought with heart. Challenge me again anytime!”',
      });
    } else {
      s.phase = 'force_switch';
    }
  }
}

export type PlayerAction =
  | { kind: 'move'; moveIdx: number }
  | { kind: 'switch'; teamIdx: number }
  | { kind: 'full_restore' };

/** Advances one full Gen 4 turn (or handles forced replacement) and emits the ordered animation timeline. */
export function stepCynthiaBattle(
  prev: CynthiaBattleState,
  action: PlayerAction,
  rng: () => number = Math.random,
): CynthiaBattleState {
  if (prev.phase === 'won' || prev.phase === 'lost') return prev;
  const s = cloneState(prev);
  s.lastHitSide = null;
  s.lastCryDex = null;

  // Forced replacement after a player Pokémon fainted (free switch)
  if (s.phase === 'force_switch') {
    if (action.kind !== 'switch') return prev;
    const target = s.playerTeam[action.teamIdx];
    if (!target || target.hp <= 0 || action.teamIdx === s.playerIdx) return prev;
    s.playerIdx = action.teamIdx;
    s.phase = 'choose';
    s.lastCryDex = target.spec.dex;
    emitEvent(s, {
      kind: 'sendout',
      side: 'player',
      sfx: 'ball',
      cryDex: target.spec.dex,
      cryEnglish: target.spec.english,
      fr: `En avant, ${target.spec.fr} !`,
      en: `Go, ${target.spec.en}!`,
    });
    triggerEntryAbility(s, 'player');
    return s;
  }

  const cActive = s.cynthiaTeam[s.cynthiaIdx]!;
  const pActive = s.playerTeam[s.playerIdx]!;
  const cMoveIdx = pickCynthiaMove(cActive, pActive, rng);

  // Voluntary switch -> Cynthia attacks incoming Pokémon
  if (action.kind === 'switch') {
    const incoming = s.playerTeam[action.teamIdx];
    if (!incoming || incoming.hp <= 0 || action.teamIdx === s.playerIdx) return prev;
    s.playerIdx = action.teamIdx;
    s.lastCryDex = incoming.spec.dex;
    emitEvent(s, {
      kind: 'sendout',
      side: 'player',
      sfx: 'ball',
      cryDex: incoming.spec.dex,
      cryEnglish: incoming.spec.english,
      fr: `Reviens ${pActive.spec.fr} ! En avant, ${incoming.spec.fr} !`,
      en: `Come back, ${pActive.spec.en}! Go, ${incoming.spec.en}!`,
    });
    triggerEntryAbility(s, 'player');
    executeMove(s, 'cynthia', cMoveIdx, rng);
    applyEndOfTurnEffects(s);
    resolveFaints(s);
    s.turn += 1;
    return s;
  }

  // Player uses 1× Full Restore -> Cynthia still acts
  if (action.kind === 'full_restore') {
    if (s.fullRestoresLeft <= 0) return prev;
    s.fullRestoresLeft -= 1;
    pActive.hp = pActive.maxHp;
    pActive.status = 'none';
    emitEvent(s, {
      kind: 'heal',
      side: 'player',
      sfx: 'heal',
      tone: 'heal',
      fr: `Tu utilises Guérison sur ${pActive.spec.fr} ! PV et statut restaurés.`,
      en: `You used a Full Restore on ${pActive.spec.en}! HP and status restored.`,
    });
    executeMove(s, 'cynthia', cMoveIdx, rng);
    applyEndOfTurnEffects(s);
    resolveFaints(s);
    s.turn += 1;
    return s;
  }

  // Both sides choose a move -> compare priority then Speed!
  const pMove = pActive.moves[action.moveIdx]?.spec ?? pActive.moves[0]!.spec;
  const cMove = cActive.moves[cMoveIdx]?.spec ?? cActive.moves[0]!.spec;
  const pPri = pMove.priority ?? 0;
  const cPri = cMove.priority ?? 0;
  const playerFirst =
    pPri !== cPri ? pPri > cPri : effectiveSpe(pActive) !== effectiveSpe(cActive) ? effectiveSpe(pActive) > effectiveSpe(cActive) : rng() < 0.5;

  const cynthiaHeals =
    s.cynthiaRestoresLeft > 0 &&
    (cActive.spec.id === 'garchomp' || cActive.spec.id === 'milotic') &&
    cActive.hp > 0 &&
    cActive.hp < cActive.maxHp * 0.25 &&
    rng() < 0.6;

  if (cynthiaHeals) {
    s.cynthiaRestoresLeft -= 1;
    cActive.hp = cActive.maxHp;
    cActive.status = 'none';
    emitEvent(s, {
      kind: 'heal',
      side: 'cynthia',
      sfx: 'heal',
      tone: 'cynthia',
      fr: `Cynthia utilise Guérison sur ${cActive.spec.fr} !`,
      en: `Cynthia used a Full Restore on ${cActive.spec.en}!`,
    });
    executeMove(s, 'player', action.moveIdx, rng);
  } else if (playerFirst) {
    const { flinchedDefender } = executeMove(s, 'player', action.moveIdx, rng);
    if (s.cynthiaTeam[s.cynthiaIdx]!.hp > 0) {
      if (flinchedDefender) {
        emitEvent(s, {
          kind: 'status',
          side: 'cynthia',
          sfx: 'status',
          fr: `${cActive.spec.fr} a la trouille et n’attaque pas !`,
          en: `Cynthia’s ${cActive.spec.en} flinched!`,
        });
      } else {
        executeMove(s, 'cynthia', cMoveIdx, rng);
      }
    }
  } else {
    const { flinchedDefender } = executeMove(s, 'cynthia', cMoveIdx, rng);
    if (s.playerTeam[s.playerIdx]!.hp > 0) {
      if (flinchedDefender) {
        emitEvent(s, {
          kind: 'status',
          side: 'player',
          sfx: 'status',
          fr: `${pActive.spec.fr} a la trouille et n’attaque pas !`,
          en: `${pActive.spec.en} flinched and couldn’t move!`,
        });
      } else {
        executeMove(s, 'player', action.moveIdx, rng);
      }
    }
  }

  applyEndOfTurnEffects(s);
  resolveFaints(s);
  s.turn += 1;
  return s;
}

export function formatEffectivenessBadge(mult: number, lang: Lang): { text: string; tone: string } | null {
  if (mult === 0) return { text: lang === 'fr' ? 'Immunisé' : 'Immune', tone: 'bg-slate-800 text-slate-300' };
  if (mult >= 4) return { text: '×4 !!', tone: 'bg-emerald-400 text-slate-950' };
  if (mult >= 2) return { text: '×2', tone: 'bg-emerald-600 text-white' };
  if (mult < 1) return { text: `×${mult}`, tone: 'bg-rose-600/80 text-white' };
  return null;
}
