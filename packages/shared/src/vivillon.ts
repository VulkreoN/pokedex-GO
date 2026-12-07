/**
 * The 18 regional Vivillon (Prismillon) postcard patterns obtainable from Pokémon GO gifts,
 * plus exact Scatterbug postcard-pin counter tiers (3 -> 9 -> 15 repeatable).
 * Excludes non-regional patterns (Fancy, Poké Ball), currently unreleased in Pokémon GO.
 */
import type { Lang } from './types.js';

export const VIVILLON_PATTERNS = [
  'ARCHIPELAGO',
  'CONTINENTAL',
  'ELEGANT',
  'GARDEN',
  'HIGH_PLAINS',
  'ICY_SNOW',
  'JUNGLE',
  'MARINE',
  'MEADOW',
  'MODERN',
  'MONSOON',
  'OCEAN',
  'POLAR',
  'RIVER',
  'SANDSTORM',
  'SAVANNA',
  'SUN',
  'TUNDRA',
] as const;

export type VivillonPattern = (typeof VIVILLON_PATTERNS)[number];

/** Non-regional Vivillon patterns (Fancy & Poké Ball), not yet released in Pokémon GO. */
export const VIVILLON_EVENT_KEYS = ['666.fFANCY', '666.fPOKEBALL'] as const;

export const VIVILLON_PATTERN_SET: ReadonlySet<string> = new Set(VIVILLON_PATTERNS);

export function isVivillonPattern(v: string): v is VivillonPattern {
  return VIVILLON_PATTERN_SET.has(v);
}

/** Extracts a regional Vivillon pattern from a collection variantKey ("666.fOCEAN" -> "OCEAN"). */
export function vivillonPatternFromKey(variantKey: string): VivillonPattern | null {
  const m = /^666\.f([A-Z_]+)(?:\.g2)?$/.exec(variantKey);
  if (!m) return null;
  return isVivillonPattern(m[1]!) ? m[1]! : null;
}

export interface VivillonPatternMeta {
  fr: string;
  en: string;
  regionFr: string;
  regionEn: string;
  /** Distinct wing-inspired accent colour chosen so adjacent regions separate sharply on light & dark maps. */
  color: string;
  /** Default Leaflet view `[lat, lon, zoom]` when focusing this pattern on the world map. */
  focus: readonly [number, number, number];
  /** Optional precision for French mainland / overseas territories (France spans 7 patterns!). */
  franceFr?: string;
  franceEn?: string;
  variantKey: string;
}

export const VIVILLON_META: Record<VivillonPattern, VivillonPatternMeta> = {
  ARCHIPELAGO: {
    fr: 'Archipel',
    en: 'Archipelago',
    regionFr: 'Caraïbes, Antilles, Floride, Ouest Afrique du Sud',
    regionEn: 'Caribbean, Florida, Western South Africa',
    color: '#14b8a6',
    focus: [19.5, -72.0, 4],
    franceFr: 'Guadeloupe, Martinique, Saint-Martin, Saint-Barthélemy',
    franceEn: 'Guadeloupe, Martinique, Saint-Martin, Saint-Barthélemy',
    variantKey: '666.fARCHIPELAGO',
  },
  CONTINENTAL: {
    fr: 'Continent',
    en: 'Continental',
    regionFr: 'Extrême-Nord France, Belgique, Pays-Bas, Allemagne, Pologne, Corée',
    regionEn: 'Far-north France, Benelux, Germany, Poland, Denmark, Korea',
    color: '#eab308',
    focus: [52.0, 12.0, 4],
    franceFr: 'Extrême-Nord (Dunkerque, Calais, frontière belge ; Lille en zone mixte)',
    franceEn: 'Far north (Dunkirk, Calais; Lille sits on the Meadow/Continental border)',
    variantKey: '666.fCONTINENTAL',
  },
  ELEGANT: {
    fr: 'Monarchie',
    en: 'Elegant',
    regionFr: 'Japon (Honshu, Kyushu, Shikoku)',
    regionEn: 'Japan (Honshu, Kyushu, Shikoku)',
    color: '#9333ea',
    focus: [36.0, 138.0, 5],
    variantKey: '666.fELEGANT',
  },
  GARDEN: {
    fr: 'Verdure',
    en: 'Garden',
    regionFr: 'Royaume-Uni, Irlande, Nouvelle-Zélande, Tasmanie',
    regionEn: 'UK, Ireland, New Zealand, Tasmania',
    color: '#16a34a',
    focus: [54.0, -3.0, 5],
    variantKey: '666.fGARDEN',
  },
  HIGH_PLAINS: {
    fr: 'Sécheresse',
    en: 'High Plains',
    regionFr: 'Ouest USA, Ouest Canada, Nord Mexique, Asie centrale',
    regionEn: 'Western US, Western Canada, Northern Mexico, Central Asia',
    color: '#d97706',
    focus: [38.5, -113.0, 4],
    variantKey: '666.fHIGH_PLAINS',
  },
  ICY_SNOW: {
    fr: 'Blizzard',
    en: 'Icy Snow',
    regionFr: 'Finlande, Groenland, Alaska, Nord Canada, Sibérie',
    regionEn: 'Finland, Greenland, Alaska, Northern Canada, Siberia',
    color: '#94a3b8',
    focus: [65.0, 26.0, 3],
    variantKey: '666.fICY_SNOW',
  },
  JUNGLE: {
    fr: 'Jungle',
    en: 'Jungle',
    regionFr: 'Guyane fr., Colombie, Pérou, Amérique centrale, Indonésie, Singapour, Afrique centrale',
    regionEn: 'French Guiana, Colombia, Peru, Indonesia, Singapore, Central Africa',
    color: '#15803d',
    focus: [2.0, -68.0, 3],
    franceFr: 'Guyane française (Cayenne, Kourou)',
    franceEn: 'French Guiana (Cayenne, Kourou)',
    variantKey: '666.fJUNGLE',
  },
  MARINE: {
    fr: 'Rivage',
    en: 'Marine',
    regionFr: 'Ouest & Sud-Ouest France, Espagne, Portugal, Italie Sud, Grèce, Maghreb Nord, Chili',
    regionEn: 'West & SW France, Iberia, Southern Italy, Greece, Chile',
    color: '#2563eb',
    focus: [42.0, -2.0, 4],
    franceFr: 'Bretagne, Pays de la Loire, Nouvelle-Aquitaine, ouest Occitanie (Brest, Rennes, Nantes, Bordeaux, Toulouse, Perpignan)',
    franceEn: 'Brittany, Loire, SW France (Brest, Rennes, Nantes, Bordeaux, Toulouse, Perpignan)',
    variantKey: '666.fMARINE',
  },
  MEADOW: {
    fr: 'Floraison',
    en: 'Meadow',
    regionFr: 'Centre, Est & Sud-Est France, Corse, Suisse, Nord Italie, Sud Allemagne',
    regionEn: 'Central & East France, Corsica, Switzerland, Northern Italy, Bavaria',
    color: '#ec4899',
    focus: [46.6, 5.2, 5],
    franceFr: 'Majorité centre/est/sud-est (Paris, Reims, Strasbourg, Lyon, Marseille, Nice, Montpellier, Corse)',
    franceEn: 'Most of central, east & SE France (Paris, Strasbourg, Lyon, Marseille, Nice, Montpellier, Corsica)',
    variantKey: '666.fMEADOW',
  },
  MODERN: {
    fr: 'Métropole',
    en: 'Modern',
    regionFr: 'Est, Midwest & Sud-Est USA',
    regionEn: 'Eastern, Midwest & Southeastern US',
    color: '#e11d48',
    focus: [36.5, -86.0, 4],
    variantKey: '666.fMODERN',
  },
  MONSOON: {
    fr: 'Cyclone',
    en: 'Monsoon',
    regionFr: 'Inde, Thaïlande, Vietnam, Taïwan, Okinawa, Philippines',
    regionEn: 'India, Thailand, Vietnam, Taiwan, Okinawa, Philippines',
    color: '#6366f1',
    focus: [19.0, 98.0, 4],
    variantKey: '666.fMONSOON',
  },
  OCEAN: {
    fr: 'Soleil Levant',
    en: 'Ocean',
    regionFr: 'Hawaï, La Réunion, Maurice, Polynésie fr., Nouvelle-Calédonie, Fidji, Cap-Vert, Galápagos',
    regionEn: 'Hawaii, Réunion, Mauritius, French Polynesia, New Caledonia, Fiji, Cabo Verde, Galápagos',
    color: '#f43f5e',
    focus: [-15.0, -152.0, 3],
    franceFr: 'La Réunion, Polynésie française (Tahiti), Nouvelle-Calédonie, Wallis-et-Futuna',
    franceEn: 'Réunion, French Polynesia (Tahiti), New Caledonia, Wallis & Futuna',
    variantKey: '666.fOCEAN',
  },
  POLAR: {
    fr: 'Banquise',
    en: 'Polar',
    regionFr: 'Québec, Est Canada, Nord-Est USA, Nord Suède/Norvège, Patagonie',
    regionEn: 'Quebec, Eastern Canada, NE US, Northern Scandinavia, Patagonia',
    color: '#4338ca',
    focus: [48.0, -73.0, 4],
    franceFr: 'Saint-Pierre-et-Miquelon',
    franceEn: 'Saint-Pierre and Miquelon',
    variantKey: '666.fPOLAR',
  },
  RIVER: {
    fr: 'Delta',
    en: 'River',
    regionFr: 'Australie, Égypte, Sahel, Afrique du Sud (intérieur)',
    regionEn: 'Australia, Egypt, West Africa, Inland South Africa',
    color: '#a16207',
    focus: [-25.0, 134.0, 4],
    variantKey: '666.fRIVER',
  },
  SANDSTORM: {
    fr: 'Sable',
    en: 'Sandstorm',
    regionFr: 'Moyen-Orient, Émirats, Arabie saoudite, Qatar, Oman, Jordanie',
    regionEn: 'Middle East, UAE, Saudi Arabia, Qatar, Oman, Jordan',
    color: '#c2410c',
    focus: [25.0, 45.0, 4],
    variantKey: '666.fSANDSTORM',
  },
  SAVANNA: {
    fr: 'Mangrove',
    en: 'Savanna',
    regionFr: 'Brésil, Uruguay, Nord Argentine, Paraguay, Bolivie',
    regionEn: 'Brazil, Uruguay, Northern Argentina, Paraguay, Bolivia',
    color: '#06b6d4',
    focus: [-17.0, -52.0, 4],
    variantKey: '666.fSAVANNA',
  },
  SUN: {
    fr: 'Zénith',
    en: 'Sun',
    regionFr: 'Mexique, Madagascar, Mayotte, Afrique de l’Est/australe, Nord Australie',
    regionEn: 'Mexico, Madagascar, Mayotte, East/Southern Africa, Northern Australia',
    color: '#f97316',
    focus: [19.0, -98.0, 4],
    franceFr: 'Mayotte',
    franceEn: 'Mayotte',
    variantKey: '666.fSUN',
  },
  TUNDRA: {
    fr: 'Glace',
    en: 'Tundra',
    regionFr: 'Islande, Hokkaido (Japon), Ouest Norvège',
    regionEn: 'Iceland, Hokkaido (Japan), Western Norway',
    color: '#38bdf8',
    focus: [63.5, -14.0, 4],
    variantKey: '666.fTUNDRA',
  },
};

export function vivillonName(pattern: VivillonPattern, lang: Lang): string {
  return lang === 'fr' ? VIVILLON_META[pattern].fr : VIVILLON_META[pattern].en;
}

export function vivillonRegion(pattern: VivillonPattern, lang: Lang): string {
  return lang === 'fr' ? VIVILLON_META[pattern].regionFr : VIVILLON_META[pattern].regionEn;
}

export function vivillonFranceNote(pattern: VivillonPattern, lang: Lang): string | undefined {
  return lang === 'fr' ? VIVILLON_META[pattern].franceFr : VIVILLON_META[pattern].franceEn;
}

/** Exact Pokémon GO Scatterbug postcard-pin thresholds per region: 3 (1st), 9 (2nd), 15 (3rd+ repeatable). */
export const VIVILLON_PIN_TIERS = [3, 9, 15] as const;
export type VivillonPinTier = (typeof VIVILLON_PIN_TIERS)[number];

export interface VivillonPinProgress {
  /** Postcards currently pinned toward the next Scatterbug encounter (`0..tier`). */
  count: number;
  /** Current threshold (`3` -> `9` -> `15`). */
  tier: VivillonPinTier;
  /** Number of Scatterbug encounters already claimed in this region. */
  encounters: number;
}

export type VivillonPinsMap = Partial<Record<VivillonPattern, VivillonPinProgress>>;

export const DEFAULT_VIVILLON_PIN: VivillonPinProgress = { count: 0, tier: 3, encounters: 0 };

function normalizeTier(raw: unknown): VivillonPinTier {
  return raw === 9 ? 9 : raw === 15 ? 15 : 3;
}

/** Sanitizes an arbitrary JSON payload (from `users.quests.vivillonPins` or `localStorage`) into a clean pin map. */
export function parseVivillonPins(raw: unknown): VivillonPinsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: VivillonPinsMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isVivillonPattern(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    const obj = v as Record<string, unknown>;
    const tier = normalizeTier(obj.tier);
    const rawCount = typeof obj.count === 'number' && Number.isFinite(obj.count) ? Math.trunc(obj.count) : 0;
    const rawEnc = typeof obj.encounters === 'number' && Number.isFinite(obj.encounters) ? Math.trunc(obj.encounters) : 0;
    const count = Math.max(0, Math.min(tier, rawCount));
    const encounters = Math.max(0, Math.min(9999, rawEnc));
    if (count === 0 && tier === 3 && encounters === 0) continue;
    out[k] = { count, tier, encounters };
  }
  return out;
}

/** Increments or decrements the pin count for one region without passing below 0 or above the current tier. */
export function stepVivillonPin(cur: VivillonPinProgress | undefined, delta: number): VivillonPinProgress {
  const base = cur ?? DEFAULT_VIVILLON_PIN;
  return {
    tier: base.tier,
    encounters: base.encounters,
    count: Math.max(0, Math.min(base.tier, base.count + delta)),
  };
}

/** Claims a ready Scatterbug encounter: resets count to 0, advances tier (3 -> 9 -> 15), and increments encounters. */
export function claimVivillonPin(cur: VivillonPinProgress | undefined): VivillonPinProgress {
  const base = cur ?? DEFAULT_VIVILLON_PIN;
  const nextTier: VivillonPinTier = base.tier === 3 ? 9 : 15;
  return {
    count: 0,
    tier: nextTier,
    encounters: Math.min(9999, base.encounters + 1),
  };
}
