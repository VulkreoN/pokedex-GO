/** PvPoke's rankings, cup lists & meta snapshots (pvpoke.com), read and cached by our API, matched to our forms. */
import { useQuery } from '@tanstack/react-query';
import {
  buildFighter,
  defaultIvs,
  type Lang,
  type MetaOpponent,
  type PvpData,
  type PvpPokemon,
  type PvpokeMove as GameMove,
  type PvpokeSpecies,
  type WeightMode,
} from '@mydexpogo/shared';
import { localized } from './i18n.js';

export const PVPOKE_URL = 'https://pvpoke.com/rankings/';
export type League = 'great' | 'ultra' | 'master';
export const LEAGUE_LIST: League[] = ['great', 'ultra', 'master'];
export const LEAGUE_CP: Record<League, number> = { great: 1500, ultra: 2500, master: 10000 };

export interface FormRef {
  speciesId: string;
  name: string;
  dex: number;
  atk: number;
  def: number;
  hp: number;
  shadow: boolean;
}
export const ROLES = ['lead', 'closer', 'switch', 'charger', 'attacker', 'consistency'] as const;
export type PvpRole = (typeof ROLES)[number];

export interface RankedPokemon extends FormRef {
  rank: number;
  score: number;
  delta?: number | null;
  scores?: Partial<Record<PvpRole, number>>;
  types?: string[];
  /** Real-world share of played games (0..100 %) computed from training team logs. */
  usage?: number;
}
export interface PvpokeMove {
  id: string;
  name: string;
  type: string;
  power: number;
  energy: number;
  energyGain: number;
  turns?: number;
  buffs?: [number, number];
  buffTarget?: 'self' | 'opponent' | 'both';
  buffsSelf?: [number, number];
  buffsOpponent?: [number, number];
  buffApplyChance?: number;
  legacy?: boolean;
}
export interface PvpCupInfo {
  name: string;
  title: string;
  league?: number;
}
export interface RankedDetail extends RankedPokemon {
  league: League;
  of: number;
  scores: Partial<Record<PvpRole, number>>;
  moveset: PvpokeMove[];
  wins: (FormRef & { rating: number })[];
  losses: (FormRef & { rating: number })[];
}
export interface PreviewRankings {
  slug: string;
  title: string;
  url: string;
  great: RankedPokemon[];
  ultra: RankedPokemon[];
  master: RankedPokemon[];
}
export interface PvpRankingsData {
  great: RankedPokemon[];
  ultra: RankedPokemon[];
  master: RankedPokemon[];
  cups?: PvpCupInfo[];
  preview?: PreviewRankings;
}
export interface PvpDetailsData {
  rankings: RankedDetail[];
  preview?: { slug: string; title: string; url: string; rankings: RankedDetail[] };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

/** The top 100 of each league (plus cup catalog & next-season preview when PvPoke has one live). */
export const usePvpRankings = () =>
  useQuery({ queryKey: ['game', 'pvp-rankings'], queryFn: () => getJson<PvpRankingsData>('/api/game/pvp-rankings'), staleTime: 3600_000, retry: 1 });

/** Every ranked form of one species in every league (plus next-season preview when live). */
export const usePvpDetails = (dex: number) =>
  useQuery({
    queryKey: ['game', 'pvp-rankings', dex],
    queryFn: () => getJson<PvpDetailsData>(`/api/game/pvp-rankings/${dex}`),
    staleTime: 3600_000,
    retry: 1,
  });

/** On-demand Top 100 rankings for a themed GBL cup. */
export const useCupRankings = (cup: string | null, cp: number) =>
  useQuery({
    queryKey: ['game', 'pvp-cup', cup, cp],
    queryFn: () => getJson<{ cup: string; cp: number; rankings: RankedPokemon[] }>(`/api/game/pvp-cup/${encodeURIComponent(cup!)}/${cp}`),
    enabled: !!cup,
    staleTime: 3600_000,
    retry: 1,
  });

/** Our form for a PvPoke one: same dex number and base stats (a Shadow form has its normal form's stats). */
export function formOf(pvp: PvpData, r: FormRef): PvpPokemon | undefined {
  const same = pvp.pokemon.filter((p) => p.dex === r.dex);
  return same.find((p) => p.atk === r.atk && p.def === r.def && p.sta === r.hp) ?? same[0];
}

/** Every league rank PvPoke gives this form, the Shadow one apart. */
export function pvpokeRanks(pvp: PvpData, rankings: Record<League, RankedPokemon[]> | undefined, key: string) {
  if (!rankings) return [];
  return LEAGUE_LIST.flatMap((league) =>
    (rankings[league] ?? []).filter((r) => formOf(pvp, r)?.key === key).map((r) => ({ league, rank: r.rank, shadow: r.shadow })),
  );
}

/**
 * A move in the app language. PvPoke uses the game's move ids, plus a few of its own: "_PLUS" for a buffed copy
 * of a move and one Hidden Power per type; unreleased moves keep PvPoke's English name.
 */
export function moveName(pvp: PvpData, m: Pick<PvpokeMove, 'id' | 'name'>, lang: Lang): string {
  const names = pvp.moves ?? {};
  const n = names[m.id] ?? names[m.id.replace(/_PLUS$/, '')] ?? (m.id.startsWith('HIDDEN_POWER_') ? names.HIDDEN_POWER : undefined);
  return n ? localized(n, lang) || m.name : m.name;
}

export const pvpokeUrl = (r: { league: League; speciesId: string }, previewSlug?: string) =>
  `https://pvpoke.com/${previewSlug ? `${previewSlug}/` : ''}rankings/all/${LEAGUE_CP[r.league]}/overall/${r.speciesId}/`;

export const pvpokeCupUrl = (cup: string, cp: number) => `https://pvpoke.com/rankings/${cup}/${cp}/overall/`;

export const leagueName = (
  t: { league_great: string; league_ultra: string; league_master: string },
  l: League,
) => (l === 'great' ? t.league_great : l === 'ultra' ? t.league_ultra : t.league_master);

/**
 * Match a GBL schedule event cup string (e.g. "Retro Cup: Great League Edition") to a PvPoke cup slug + CP cap.
 * Little Cup (500 CP) is not covered by the PvP module: no match.
 */
export function resolveGblCup(raw: string, cups: PvpCupInfo[] | undefined): { cup: string; cp: number; league: League } | null {
  const low = raw.toLowerCase();
  if (low.includes('little') || low.includes('mini') || low.includes('500')) return null;
  const cp = low.includes('master')
      ? 10000
      : low.includes('ultra') || low.includes('hyper')
        ? 2500
        : 1500;
  const league: League = cp === 10000 ? 'master' : cp === 2500 ? 'ultra' : 'great';

  if (/^(great|ultra|master)\s+league$/i.test(raw.trim())) {
    return { cup: 'all', cp, league };
  }
  if (low.includes('premier')) {
    return { cup: 'premier', cp, league };
  }
  if (low.includes('remix')) {
    return { cup: 'remix', cp, league };
  }
  // GBL's "Great League: Mega Edition" and the like: PvPoke's `mega` cup at the league's cap.
  if (low.includes('mega')) {
    return { cup: 'mega', cp, league };
  }
  const clean = low
    .replace(/:\s*(great|ultra|master)\s+league\s+edition/g, '')
    .replace(/\b(great|ultra|master)\s+league\b/g, '')
    .replace(/\bcup\b/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
  if (!clean) return { cup: 'all', cp, league };
  if (cups?.length) {
    const exact = cups.find((c) => c.name === clean || c.title.toLowerCase().replace(/\bcup\b/g, '').replace(/[^a-z0-9]+/g, '') === clean);
    if (exact?.league === 500) return null;
    if (exact) return { cup: exact.name, cp: exact.league ?? cp, league: (exact.league ?? cp) === 10000 ? 'master' : (exact.league ?? cp) === 2500 ? 'ultra' : 'great' };
    const partial = cups.find((c) => c.name.length >= 3 && (clean.includes(c.name) || c.name.includes(clean)));
    if (partial) return { cup: partial.name, cp, league };
  }
  return { cup: clean, cp, league };
}

/* ---------- Battles, meta slices and popular teams ---------- */

export interface BattleData {
  species: PvpokeSpecies[];
  moves: GameMove[];
  recommended: Record<string, Partial<Record<League, string[]>>>;
}

/** PvPoke's data to battle with one species: its forms (and the ones it changes into), moves, recommended movesets. */
/** The one query for a species family's battle data, shared by single fighters and whole rosters (same cache entry). */
export const battleDataQuery = (dex: number | undefined) => ({
  queryKey: ['game', 'pvp-battle', dex],
  queryFn: () => getJson<BattleData>(`/api/game/pvp-battle/${dex}`),
  enabled: !!dex,
  staleTime: 3600_000,
  retry: 1,
});

export const useBattleData = (dex: number | undefined) => useQuery(battleDataQuery(dex));

export interface PvpMetaEntry extends FormRef {
  rank: number;
  score: number;
  moveset: string[];
  usage?: number;
}

/**
 * Build opponent weights map for unbiased / usage-weighted / rank-weighted simulations,
 * combined with optional per-species custom multipliers (`0` = ignore, `1` = normal, `2` = ×2, `3` = ×3).
 */
export function buildMetaWeights(
  entries: PvpMetaEntry[],
  mode: WeightMode,
  custom?: Record<string, number>,
): Map<string, number> {
  const m = new Map<string, number>();
  const hasUsage = entries.some((e) => (e.usage ?? 0) > 0);
  const total = entries.length || 1;
  for (const e of entries) {
    let base = 1;
    if (mode === 'usage' && hasUsage) {
      base = Math.max(0.25, e.usage ?? 0.25);
    } else if (mode === 'rank') {
      base = 0.5 + 1.5 * Math.pow(1 - (e.rank - 1) / total, 1.8);
    }
    const mult = custom?.[e.speciesId] ?? 1;
    m.set(e.speciesId, Math.max(0, base * mult));
  }
  return m;
}
export interface PvpMetaData {
  cup: string;
  cp: number;
  entries: PvpMetaEntry[];
  species: PvpokeSpecies[];
  moves: GameMove[];
}

/** How many meta Pokémon every PvP tool measures against: one size, so two panels never disagree on « the meta ». */
export const PVP_META_SIZE = 40;

/** Top meta Pokémon with full species & moves for instant client-side Multi-Battle, IV Matrix & Team Builder sims. */
export const usePvpMeta = (league: League, options?: { cup?: string; enabled?: boolean }) => {
  const cup = options?.cup ?? 'all';
  const limit = PVP_META_SIZE;
  const cp = LEAGUE_CP[league];
  return useQuery({
    queryKey: ['game', 'pvp-meta', league, cup, cp, limit],
    queryFn: () => getJson<PvpMetaData>(`/api/game/pvp-meta/${league}?cup=${encodeURIComponent(cup)}&cp=${cp}&limit=${limit}`),
    enabled: options?.enabled ?? true,
    staleTime: 3600_000,
    retry: 1,
  });
};

/** Materialize `MetaOpponent[]` fighters from a `PvpMetaData` payload. */
export function buildMetaOpponents(meta: PvpMetaData | undefined, pvp: PvpData | undefined, shields = 1): {
  opponents: MetaOpponent[];
  bySpecies: Map<string, PvpMetaEntry>;
  speciesMap: Map<string, PvpokeSpecies>;
  movesMap: Map<string, GameMove>;
} {
  const bySpecies = new Map<string, PvpMetaEntry>();
  const speciesMap = new Map<string, PvpokeSpecies>();
  const movesMap = new Map<string, GameMove>();
  if (!meta || !pvp) return { opponents: [], bySpecies, speciesMap, movesMap };
  for (const s of meta.species) speciesMap.set(s.speciesId, s);
  for (const m of meta.moves) movesMap.set(m.moveId, m);
  const opponents: MetaOpponent[] = [];
  for (const e of meta.entries) {
    bySpecies.set(e.speciesId, e);
    const sp = speciesMap.get(e.speciesId);
    if (!sp) continue;
    const set = e.moveset.length >= 2 ? e.moveset : [sp.fastMoves[0]!, ...sp.chargedMoves.slice(0, 2)];
    const [fast, ...charged] = set;
    if (!fast || !charged.length) continue;
    const [level, atk, def, sta] = defaultIvs(sp, meta.cp, pvp.cpm);
    const fighter = buildFighter({
      species: sp,
      byId: speciesMap,
      moves: movesMap,
      cpm: pvp.cpm,
      iv: { atk, def, sta },
      level,
      fast,
      charged,
      shields,
      bait: true,
      strategy: 'optimal',
    });
    if (fighter) opponents.push({ id: e.speciesId, rank: e.rank, fighter });
  }
  return { opponents, bySpecies, speciesMap, movesMap };
}

/** PvPoke's species for one of our forms: same dex and base stats, Shadow or not. */
export function speciesFor(list: PvpokeSpecies[], form: PvpPokemon, shadow: boolean, mega?: string | null): PvpokeSpecies | undefined {
  if (mega) {
    const m = list.find((p) => p.speciesId === mega && p.dex === form.dex && p.tags?.includes('mega'));
    if (m) return m;
  }
  const same = list.filter(
    (p) => p.dex === form.dex && !!p.tags?.includes('shadow') === shadow && !p.speciesId.endsWith('_xs') && !p.tags?.includes('mega'),
  );
  return same.find((p) => p.baseStats.atk === form.atk && p.baseStats.def === form.def && p.baseStats.hp === form.sta) ?? same[0];
}

/** The Mega Evolutions PvPoke has for a form (X and Y apart): only legal in GBL's Mega Edition (`mega` cup). */
export const megasOf = (list: PvpokeSpecies[], form: Pick<PvpPokemon, 'dex'>) =>
  list.filter((p) => p.dex === form.dex && p.tags?.includes('mega'));

/** "X" or "Y" for Megas that have two (PvPoke's "Charizard (Mega Y)"), "" otherwise. */
export const megaVariant = (p: PvpokeSpecies) => p.speciesName.match(/\(Mega ([XY])\)/)?.[1] ?? '';

export interface PopularTeam {
  members: (FormRef & { fast: string; charged: string[] })[];
  games: number;
  score: number;
}

/** The most played teams of a league on PvPoke's training mode. */
export const usePopularTeams = (league: League, enabled = true) =>
  useQuery({
    queryKey: ['game', 'pvp-teams', league],
    queryFn: () => getJson<{ updated: string | null; teams: PopularTeam[] }>(`/api/game/pvp-teams/${league}`),
    enabled,
    staleTime: 3600_000,
    retry: 1,
  });
