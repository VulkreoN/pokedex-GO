/**
 * Offline point-in-polygon lookup & instant city/country presets for the interactive Vivillon (Prismillon) Atlas.
 * All coordinates are `[lat, lon]` matching `apps/web/src/data/vivillonMap.json` and Leaflet's native order.
 */
import type { VivillonPattern } from '@mydexpogo/shared';
import { normalize } from './dataset.js';

export type VivillonBorderKind = 'known' | 'assumed' | 'unknown';

export interface VivillonMapRegion {
  p: VivillonPattern;
  /** Outer ring followed by optional hole rings; each point is `[lat, lon]`. */
  r: [number, number][][];
}

export interface VivillonMapBorder {
  k: VivillonBorderKind;
  c: [number, number][];
}

export interface VivillonMapData {
  source: {
    name: string;
    url: string;
  };
  regions: VivillonMapRegion[];
  borders: VivillonMapBorder[];
}

export interface VivillonPlace {
  name: string;
  /** Extra search terms (English name, country, region, alias). */
  sub: string;
  lat: number;
  lon: number;
  zoom?: number;
}

export interface VivillonJump {
  id: 'world' | 'france' | 'europe' | 'americas' | 'asia' | 'oceania' | 'africa';
  lat: number;
  lon: number;
  zoom: number;
}

export const REGION_JUMPS: readonly VivillonJump[] = [
  { id: 'world', lat: 24, lon: 12, zoom: 2 },
  { id: 'france', lat: 46.65, lon: 2.35, zoom: 6 },
  { id: 'europe', lat: 50.5, lon: 10.0, zoom: 4 },
  { id: 'americas', lat: 18.0, lon: -82.0, zoom: 3 },
  { id: 'asia', lat: 28.0, lon: 105.0, zoom: 3 },
  { id: 'oceania', lat: -24.0, lon: 145.0, zoom: 3 },
  { id: 'africa', lat: 4.0, lon: 21.0, zoom: 3 },
];

export const OVERSEAS_FRANCE_JUMPS: readonly (VivillonPlace & { labelFr: string; labelEn: string })[] = [
  { name: 'Guadeloupe', labelFr: 'Guadeloupe', labelEn: 'Guadeloupe', sub: 'Pointe-à-Pitre, Antilles, DOM-TOM, 971', lat: 16.241, lon: -61.533, zoom: 8 },
  { name: 'Martinique', labelFr: 'Martinique', labelEn: 'Martinique', sub: 'Fort-de-France, Antilles, DOM-TOM, 972', lat: 14.616, lon: -61.059, zoom: 8 },
  { name: 'La Réunion', labelFr: 'La Réunion', labelEn: 'Réunion', sub: 'Saint-Denis, Reunion, DOM-TOM, 974', lat: -20.879, lon: 55.448, zoom: 8 },
  { name: 'Guyane', labelFr: 'Guyane', labelEn: 'French Guiana', sub: 'Cayenne, Kourou, DOM-TOM, 973', lat: 4.922, lon: -52.314, zoom: 6 },
  { name: 'Mayotte', labelFr: 'Mayotte', labelEn: 'Mayotte', sub: 'Mamoudzou, DOM-TOM, 976', lat: -12.781, lon: 45.228, zoom: 8 },
  { name: 'Tahiti', labelFr: 'Polynésie (Tahiti)', labelEn: 'Tahiti', sub: 'Papeete, Polynésie française, 987', lat: -17.552, lon: -149.559, zoom: 7 },
  { name: 'Nouvelle-Calédonie', labelFr: 'Nouvelle-Calédonie', labelEn: 'New Caledonia', sub: 'Nouméa, 988', lat: -22.276, lon: 166.458, zoom: 7 },
  { name: 'Saint-Pierre-et-Miquelon', labelFr: 'St-Pierre-et-Miquelon', labelEn: 'St-Pierre & Miquelon', sub: '975', lat: 46.778, lon: -56.178, zoom: 7 },
];

/** Normalizes any longitude (e.g. from wrapped Leaflet clicks like `lon = 362`) into `[-180, 180]`. */
export function wrapLon(lon: number): number {
  let x = ((lon + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lon > 0) x = 180;
  return x;
}

function pipRing(lat: number, lon: number, ring: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i]!;
    const [yj, xj] = ring[j]!;
    const intersect = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Returns every Vivillon pattern whose estimated S2 boundary contains `(lat, lon)`.
 * Border-overlap zones (like Lille or Amiens in northern France) legitimately return 2 patterns so the UI
 * warns the trainer to confirm by pinning a local gift postcard.
 */
export function lookupVivillonAt(data: VivillonMapData, lat: number, rawLon: number): VivillonPattern[] {
  const lon = wrapLon(rawLon);
  const hits: VivillonPattern[] = [];
  for (const reg of data.regions) {
    const outer = reg.r[0];
    if (!outer) continue;
    if (pipRing(lat, lon, outer) && !reg.r.slice(1).some((hole) => pipRing(lat, lon, hole))) {
      if (!hits.includes(reg.p)) hits.push(reg.p);
    }
  }
  return hits;
}

/** Built-in zero-latency search index of French cities, overseas territories, francophone & global cities. */
export const VIVILLON_PLACES: readonly VivillonPlace[] = [
  // France métropolitaine (cités majeures + villes frontalières clés)
  { name: 'Paris', sub: 'France, Île-de-France, 75', lat: 48.857, lon: 2.352, zoom: 8 },
  { name: 'Lille', sub: 'France, Nord, Hauts-de-France, 59', lat: 50.629, lon: 3.057, zoom: 9 },
  { name: 'Dunkerque', sub: 'France, Nord, Dunkirk, 59', lat: 51.034, lon: 2.377, zoom: 9 },
  { name: 'Calais', sub: 'France, Pas-de-Calais, 62', lat: 50.951, lon: 1.859, zoom: 9 },
  { name: 'Arras', sub: 'France, Pas-de-Calais, 62', lat: 50.291, lon: 2.778, zoom: 9 },
  { name: 'Amiens', sub: 'France, Somme, Picardie, 80', lat: 49.894, lon: 2.296, zoom: 9 },
  { name: 'Reims', sub: 'France, Marne, Grand Est, 51', lat: 49.258, lon: 4.032, zoom: 8 },
  { name: 'Metz', sub: 'France, Moselle, Lorraine, 57', lat: 49.119, lon: 6.176, zoom: 8 },
  { name: 'Nancy', sub: 'France, Meurthe-et-Moselle, Lorraine, 54', lat: 48.692, lon: 6.184, zoom: 8 },
  { name: 'Strasbourg', sub: 'France, Bas-Rhin, Alsace, 67', lat: 48.573, lon: 7.752, zoom: 8 },
  { name: 'Colmar', sub: 'France, Haut-Rhin, Alsace, 68', lat: 48.079, lon: 7.359, zoom: 8 },
  { name: 'Mulhouse', sub: 'France, Haut-Rhin, Alsace, 68', lat: 47.751, lon: 7.336, zoom: 8 },
  { name: 'Dijon', sub: 'France, Côte-d’Or, Bourgogne, 21', lat: 47.322, lon: 5.041, zoom: 8 },
  { name: 'Besançon', sub: 'France, Doubs, Franche-Comté, 25', lat: 47.238, lon: 6.024, zoom: 8 },
  { name: 'Lyon', sub: 'France, Rhône, Auvergne-Rhône-Alpes, 69', lat: 45.764, lon: 4.836, zoom: 8 },
  { name: 'Saint-Étienne', sub: 'France, Loire, 42', lat: 45.44, lon: 4.387, zoom: 8 },
  { name: 'Grenoble', sub: 'France, Isère, Alpes, 38', lat: 45.189, lon: 5.725, zoom: 8 },
  { name: 'Annecy', sub: 'France, Haute-Savoie, Alpes, 74', lat: 45.899, lon: 6.129, zoom: 8 },
  { name: 'Clermont-Ferrand', sub: 'France, Puy-de-Dôme, Auvergne, 63', lat: 45.777, lon: 3.087, zoom: 8 },
  { name: 'Marseille', sub: 'France, Bouches-du-Rhône, PACA, 13', lat: 43.297, lon: 5.37, zoom: 8 },
  { name: 'Aix-en-Provence', sub: 'France, Bouches-du-Rhône, 13', lat: 43.53, lon: 5.447, zoom: 8 },
  { name: 'Toulon', sub: 'France, Var, 83', lat: 43.124, lon: 5.928, zoom: 8 },
  { name: 'Nice', sub: 'France, Alpes-Maritimes, Côte d’Azur, 06', lat: 43.71, lon: 7.262, zoom: 8 },
  { name: 'Avignon', sub: 'France, Vaucluse, 84', lat: 43.949, lon: 4.806, zoom: 8 },
  { name: 'Nîmes', sub: 'France, Gard, Occitanie, 30', lat: 43.837, lon: 4.36, zoom: 8 },
  { name: 'Montpellier', sub: 'France, Hérault, Occitanie, 34', lat: 43.611, lon: 3.877, zoom: 9 },
  { name: 'Béziers', sub: 'France, Hérault, Occitanie, 34', lat: 43.344, lon: 3.215, zoom: 9 },
  { name: 'Perpignan', sub: 'France, Pyrénées-Orientales, 66', lat: 42.689, lon: 2.895, zoom: 8 },
  { name: 'Toulouse', sub: 'France, Haute-Garonne, Occitanie, 31', lat: 43.605, lon: 1.444, zoom: 8 },
  { name: 'Pau', sub: 'France, Pyrénées-Atlantiques, 64', lat: 43.295, lon: -0.371, zoom: 8 },
  { name: 'Bayonne', sub: 'France, Pays basque, Biarritz, 64', lat: 43.493, lon: -1.475, zoom: 8 },
  { name: 'Bordeaux', sub: 'France, Gironde, Nouvelle-Aquitaine, 33', lat: 44.838, lon: -0.579, zoom: 8 },
  { name: 'La Rochelle', sub: 'France, Charente-Maritime, 17', lat: 46.16, lon: -1.151, zoom: 8 },
  { name: 'Limoges', sub: 'France, Haute-Vienne, 87', lat: 45.834, lon: 1.261, zoom: 9 },
  { name: 'Poitiers', sub: 'France, Vienne, 86', lat: 46.58, lon: 0.34, zoom: 9 },
  { name: 'Tours', sub: 'France, Indre-et-Loire, Centre, 37', lat: 47.394, lon: 0.685, zoom: 9 },
  { name: 'Orléans', sub: 'France, Loiret, Centre, 45', lat: 47.903, lon: 1.909, zoom: 8 },
  { name: 'Le Mans', sub: 'France, Sarthe, 72', lat: 48.006, lon: 0.199, zoom: 9 },
  { name: 'Angers', sub: 'France, Maine-et-Loire, 49', lat: 47.478, lon: -0.563, zoom: 8 },
  { name: 'Nantes', sub: 'France, Loire-Atlantique, 44', lat: 47.218, lon: -1.554, zoom: 8 },
  { name: 'Rennes', sub: 'France, Ille-et-Vilaine, Bretagne, 35', lat: 48.117, lon: -1.678, zoom: 8 },
  { name: 'Saint-Malo', sub: 'France, Bretagne, 35', lat: 48.649, lon: -2.026, zoom: 8 },
  { name: 'Vannes', sub: 'France, Morbihan, Bretagne, 56', lat: 47.659, lon: -2.76, zoom: 8 },
  { name: 'Quimper', sub: 'France, Finistère, Bretagne, 29', lat: 47.996, lon: -4.102, zoom: 8 },
  { name: 'Brest', sub: 'France, Finistère, Bretagne, 29', lat: 48.39, lon: -4.486, zoom: 8 },
  { name: 'Caen', sub: 'France, Calvados, Normandie, 14', lat: 49.183, lon: -0.371, zoom: 9 },
  { name: 'Cherbourg', sub: 'France, Manche, Normandie, 50', lat: 49.634, lon: -1.622, zoom: 8 },
  { name: 'Le Havre', sub: 'France, Seine-Maritime, Normandie, 76', lat: 49.494, lon: 0.108, zoom: 9 },
  { name: 'Rouen', sub: 'France, Seine-Maritime, Normandie, 76', lat: 49.443, lon: 1.099, zoom: 8 },
  { name: 'Ajaccio', sub: 'France, Corse, Corsica, 2A', lat: 41.919, lon: 8.739, zoom: 8 },
  { name: 'Bastia', sub: 'France, Corse, Corsica, 2B', lat: 42.703, lon: 9.45, zoom: 8 },
  // France Outre-Mer (7 motifs avec la métropole !)
  ...OVERSEAS_FRANCE_JUMPS,
  // Francophonie & Europe
  { name: 'Bruxelles', sub: 'Belgique, Brussels, Belgium', lat: 50.85, lon: 4.352, zoom: 8 },
  { name: 'Liège', sub: 'Belgique, Belgium', lat: 50.633, lon: 5.567, zoom: 8 },
  { name: 'Anvers', sub: 'Belgique, Antwerp, Belgium', lat: 51.219, lon: 4.402, zoom: 8 },
  { name: 'Luxembourg', sub: 'Luxembourg', lat: 49.612, lon: 6.132, zoom: 9 },
  { name: 'Genève', sub: 'Suisse, Geneva, Switzerland', lat: 46.204, lon: 6.143, zoom: 8 },
  { name: 'Lausanne', sub: 'Suisse, Switzerland', lat: 46.52, lon: 6.632, zoom: 8 },
  { name: 'Zurich', sub: 'Suisse, Switzerland', lat: 47.377, lon: 8.542, zoom: 8 },
  { name: 'Monaco', sub: 'Monaco', lat: 43.738, lon: 7.425, zoom: 9 },
  { name: 'Londres', sub: 'Royaume-Uni, London, UK, Angleterre', lat: 51.507, lon: -0.128, zoom: 7 },
  { name: 'Édimbourg', sub: 'Écosse, Edinburgh, Scotland, UK', lat: 55.953, lon: -3.188, zoom: 7 },
  { name: 'Dublin', sub: 'Irlande, Ireland', lat: 53.35, lon: -6.26, zoom: 7 },
  { name: 'Madrid', sub: 'Espagne, Spain', lat: 40.417, lon: -3.704, zoom: 6 },
  { name: 'Barcelone', sub: 'Espagne, Barcelona, Spain', lat: 41.387, lon: 2.169, zoom: 7 },
  { name: 'Lisbonne', sub: 'Portugal, Lisbon', lat: 38.722, lon: -9.139, zoom: 7 },
  { name: 'Açores', sub: 'Portugal, Azores', lat: 38.722, lon: -27.22, zoom: 6 },
  { name: 'Canaries', sub: 'Espagne, Tenerife, Canary Islands', lat: 28.124, lon: -15.43, zoom: 6 },
  { name: 'Rome', sub: 'Italie, Roma, Italy', lat: 41.903, lon: 12.496, zoom: 7 },
  { name: 'Milan', sub: 'Italie, Milano, Italy', lat: 45.464, lon: 9.19, zoom: 7 },
  { name: 'Berlin', sub: 'Allemagne, Germany', lat: 52.52, lon: 13.405, zoom: 6 },
  { name: 'Munich', sub: 'Allemagne, München, Bavière, Germany', lat: 48.135, lon: 11.582, zoom: 7 },
  { name: 'Amsterdam', sub: 'Pays-Bas, Netherlands', lat: 52.368, lon: 4.904, zoom: 7 },
  { name: 'Vienne', sub: 'Autriche, Vienna, Austria', lat: 48.208, lon: 16.374, zoom: 7 },
  { name: 'Prague', sub: 'Tchéquie, Czechia', lat: 50.076, lon: 14.438, zoom: 7 },
  { name: 'Varsovie', sub: 'Pologne, Warsaw, Poland', lat: 52.23, lon: 21.012, zoom: 6 },
  { name: 'Copenhague', sub: 'Danemark, Copenhagen, Denmark', lat: 55.676, lon: 12.568, zoom: 7 },
  { name: 'Stockholm', sub: 'Suède, Sweden', lat: 59.329, lon: 18.069, zoom: 6 },
  { name: 'Oslo', sub: 'Norvège, Norway', lat: 59.914, lon: 10.752, zoom: 6 },
  { name: 'Bergen', sub: 'Norvège, Norway', lat: 60.391, lon: 5.322, zoom: 6 },
  { name: 'Helsinki', sub: 'Finlande, Finland', lat: 60.17, lon: 24.938, zoom: 6 },
  { name: 'Reykjavik', sub: 'Islande, Iceland', lat: 64.147, lon: -21.943, zoom: 6 },
  { name: 'Nuuk', sub: 'Groenland, Greenland', lat: 64.181, lon: -51.722, zoom: 5 },
  { name: 'Athènes', sub: 'Grèce, Athens, Greece', lat: 37.984, lon: 23.728, zoom: 6 },
  { name: 'Istanbul', sub: 'Turquie, Turkey', lat: 41.008, lon: 28.978, zoom: 6 },
  // Amériques
  { name: 'Montréal', sub: 'Canada, Québec, Quebec', lat: 45.502, lon: -73.567, zoom: 6 },
  { name: 'Québec', sub: 'Canada, Quebec City', lat: 46.814, lon: -71.208, zoom: 6 },
  { name: 'Toronto', sub: 'Canada, Ontario', lat: 43.653, lon: -79.383, zoom: 6 },
  { name: 'Vancouver', sub: 'Canada, BC', lat: 49.283, lon: -123.121, zoom: 6 },
  { name: 'Anchorage', sub: 'USA, Alaska', lat: 61.218, lon: -149.9, zoom: 5 },
  { name: 'New York', sub: 'USA, États-Unis', lat: 40.713, lon: -74.006, zoom: 6 },
  { name: 'Chicago', sub: 'USA, Illinois', lat: 41.878, lon: -87.63, zoom: 6 },
  { name: 'Miami', sub: 'USA, Floride, Florida', lat: 25.762, lon: -80.192, zoom: 6 },
  { name: 'Los Angeles', sub: 'USA, Californie, California', lat: 34.052, lon: -118.244, zoom: 6 },
  { name: 'San Francisco', sub: 'USA, Californie', lat: 37.775, lon: -122.419, zoom: 6 },
  { name: 'Honolulu', sub: 'USA, Hawaï, Hawaii', lat: 21.307, lon: -157.858, zoom: 6 },
  { name: 'Mexico', sub: 'Mexique, Mexico City', lat: 19.433, lon: -99.133, zoom: 5 },
  { name: 'San Juan', sub: 'Porto Rico, Puerto Rico, Caraïbes', lat: 18.466, lon: -66.106, zoom: 7 },
  { name: 'Bogotá', sub: 'Colombie, Colombia', lat: 4.711, lon: -74.072, zoom: 5 },
  { name: 'Lima', sub: 'Pérou, Peru', lat: -12.046, lon: -77.043, zoom: 5 },
  { name: 'Galápagos', sub: 'Équateur, Ecuador', lat: -0.74, lon: -90.3, zoom: 6 },
  { name: 'São Paulo', sub: 'Brésil, Brazil', lat: -23.551, lon: -46.633, zoom: 5 },
  { name: 'Rio de Janeiro', sub: 'Brésil, Brazil', lat: -22.907, lon: -43.173, zoom: 5 },
  { name: 'Buenos Aires', sub: 'Argentine, Argentina', lat: -34.604, lon: -58.382, zoom: 5 },
  { name: 'Santiago', sub: 'Chili, Chile', lat: -33.449, lon: -70.669, zoom: 5 },
  // Afrique & Moyen-Orient
  { name: 'Casablanca', sub: 'Maroc, Morocco', lat: 33.573, lon: -7.589, zoom: 6 },
  { name: 'Alger', sub: 'Algérie, Algiers, Algeria', lat: 36.754, lon: 3.059, zoom: 6 },
  { name: 'Tunis', sub: 'Tunisie, Tunisia', lat: 36.806, lon: 10.182, zoom: 6 },
  { name: 'Le Caire', sub: 'Égypte, Cairo, Egypt', lat: 30.044, lon: 31.236, zoom: 6 },
  { name: 'Dakar', sub: 'Sénégal, Senegal', lat: 14.717, lon: -17.468, zoom: 6 },
  { name: 'Cap-Vert', sub: 'Praia, Cabo Verde, Cape Verde', lat: 14.933, lon: -23.513, zoom: 7 },
  { name: 'Nairobi', sub: 'Kenya', lat: -1.292, lon: 36.822, zoom: 5 },
  { name: 'Antananarivo', sub: 'Madagascar', lat: -18.879, lon: 47.508, zoom: 5 },
  { name: 'Île Maurice', sub: 'Port-Louis, Mauritius', lat: -20.161, lon: 57.501, zoom: 8 },
  { name: 'Le Cap', sub: 'Afrique du Sud, Cape Town, South Africa', lat: -33.925, lon: 18.424, zoom: 6 },
  { name: 'Johannesburg', sub: 'Afrique du Sud, South Africa', lat: -26.204, lon: 28.047, zoom: 6 },
  { name: 'Dubaï', sub: 'Émirats arabes unis, Dubai, UAE', lat: 25.205, lon: 55.271, zoom: 6 },
  { name: 'Riyad', sub: 'Arabie saoudite, Riyadh, Saudi Arabia', lat: 24.714, lon: 46.675, zoom: 5 },
  { name: 'Doha', sub: 'Qatar', lat: 25.285, lon: 51.531, zoom: 6 },
  // Asie & Océanie
  { name: 'Mumbai', sub: 'Inde, Bombay, India', lat: 19.076, lon: 72.878, zoom: 5 },
  { name: 'Bangkok', sub: 'Thaïlande, Thailand', lat: 13.756, lon: 100.502, zoom: 5 },
  { name: 'Singapour', sub: 'Singapore', lat: 1.352, lon: 103.82, zoom: 7 },
  { name: 'Taipei', sub: 'Taïwan, Taiwan', lat: 25.033, lon: 121.565, zoom: 7 },
  { name: 'Hong Kong', sub: 'Chine, China', lat: 22.319, lon: 114.169, zoom: 7 },
  { name: 'Séoul', sub: 'Corée du Sud, Seoul, Korea', lat: 37.567, lon: 126.978, zoom: 6 },
  { name: 'Tokyo', sub: 'Japon, Japan', lat: 35.676, lon: 139.65, zoom: 6 },
  { name: 'Osaka', sub: 'Japon, Kyoto, Japan', lat: 34.694, lon: 135.502, zoom: 6 },
  { name: 'Sapporo', sub: 'Japon, Hokkaido, Japan', lat: 43.062, lon: 141.355, zoom: 6 },
  { name: 'Okinawa', sub: 'Japon, Naha, Japan', lat: 26.212, lon: 127.681, zoom: 7 },
  { name: 'Guam', sub: 'Mariannes, Pacific', lat: 13.444, lon: 144.794, zoom: 7 },
  { name: 'Sydney', sub: 'Australie, Australia', lat: -33.869, lon: 151.209, zoom: 5 },
  { name: 'Darwin', sub: 'Australie, Northern Territory', lat: -12.463, lon: 130.846, zoom: 5 },
  { name: 'Perth', sub: 'Australie, Western Australia', lat: -31.951, lon: 115.861, zoom: 5 },
  { name: 'Hobart', sub: 'Tasmanie, Tasmania, Australia', lat: -42.882, lon: 147.327, zoom: 6 },
  { name: 'Auckland', sub: 'Nouvelle-Zélande, New Zealand', lat: -36.849, lon: 174.763, zoom: 6 },
  { name: 'Fidji', sub: 'Suva, Fiji', lat: -18.142, lon: 178.442, zoom: 6 },
];

/** Instant accent-insensitive search in the built-in city & country list (prefix matches ranked first). */
export function searchBuiltInPlaces(query: string, limit = 6): VivillonPlace[] {
  const q = normalize(query);
  if (!q) return [];
  const starts: VivillonPlace[] = [];
  const contains: VivillonPlace[] = [];
  for (const p of VIVILLON_PLACES) {
    const nName = normalize(p.name);
    if (nName.startsWith(q)) starts.push(p);
    else if (nName.includes(q) || normalize(p.sub).includes(q)) contains.push(p);
  }
  return [...starts, ...contains].slice(0, limit);
}
