import { useQuery, useQueryClient } from '@tanstack/react-query';
import { buildHuntIndex, customTagLabelOf, neutralKey, parseEntryTags, variantImageUrl, type Dataset, type EntryGender, type HuntIndex, type PvpPokemon, type Species, type Variant } from '@mydexpogo/shared';
import { get as idbGet, set as idbSet } from 'idb-keyval';

export interface DatasetIndex {
  ds: Dataset;
  speciesByDex: Map<number, Species>;
  variantsByDex: Map<number, Variant[]>;
  variantByKey: Map<string, Variant>;
  /** The variant used as the species picture: base male if any, else the first one. */
  coverOf: Map<number, Variant>;
  searchText: Map<number, string>;
  /** PvP forms by key (base stats, rank 1 IVs). */
  pvpByKey: Map<string, PvpPokemon>;
  /** Strict hunt & evolution index for "My hunts" and safe pre-evolutions. */
  hunt: HuntIndex;
}

export function buildIndex(ds: Dataset): DatasetIndex {
  const speciesByDex = new Map(ds.species.map((s) => [s.dex, s]));
  const variantsByDex = new Map<number, Variant[]>();
  const variantByKey = new Map<string, Variant>();
  for (const v of ds.variants) {
    variantByKey.set(v.key, v);
    const arr = variantsByDex.get(v.dex);
    if (arr) arr.push(v);
    else variantsByDex.set(v.dex, [v]);
  }
  const coverOf = new Map<number, Variant>();
  for (const [dex, vs] of variantsByDex) {
    coverOf.set(dex, vs.find((v) => v.kind === 'base' && v.gender !== 'f') ?? vs[0]!);
  }
  const searchText = new Map(ds.species.map((s) => [s.dex, normalize(`${s.dex} ${s.name.en} ${s.name.fr ?? ''}`)]));
  const pvpByKey = new Map((ds.pvp?.pokemon ?? []).map((p) => [p.key, p]));
  const hunt = buildHuntIndex(ds);
  return { ds, speciesByDex, variantsByDex, variantByKey, coverOf, searchText, pvpByKey, hunt };
}

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/** The Pokédex as last downloaded, kept on the device with its ETag. */
const SAVED_KEY = 'dataset';
type Saved = { etag: string | null; ds: Dataset };

async function download(): Promise<Saved> {
  const res = await fetch('/api/data/pokedex.json');
  if (!res.ok) throw new Error('dataset');
  const saved = { etag: res.headers.get('etag'), ds: (await res.json()) as Dataset };
  void idbSet(SAVED_KEY, saved).catch(() => {});
  return saved;
}

/**
 * The Pokédex opens from the copy kept on the device, at once, and the server's is checked behind (a 304 when
 * nothing changed); a newer one (data update, a manager's correction) replaces it on screen. Without a copy, or
 * when asked to refresh (after a correction), it waits for the server.
 */
export function useDataset() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['dataset'],
    queryFn: async () => {
      if (!qc.getQueryData(['dataset'])) {
        const saved = await idbGet<Saved>(SAVED_KEY).catch(() => undefined);
        if (saved?.ds) {
          void download()
            .then((fresh) => {
              if (fresh.etag !== saved.etag) qc.setQueryData(['dataset'], buildIndex(fresh.ds));
            })
            .catch(() => {});
          return buildIndex(saved.ds);
        }
      }
      return buildIndex((await download()).ds);
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export function imageUrl(idx: DatasetIndex, v: Variant, shiny = false): string | null {
  return variantImageUrl(idx.ds, v, shiny);
}

/** Human label for a single tag token ("hundo", "bg:<id>", "c:<label>", …). */
export function singleTagLabel(idx: DatasetIndex | undefined, token: string, t: { [k: string]: unknown }): string {
  if (!token) return (t.tag_ as string | undefined) ?? '';
  if (token.startsWith('bg:')) return idx?.ds.backgrounds?.[token.slice(3)]?.label ?? token.slice(3);
  const custom = customTagLabelOf(token);
  if (custom) return custom;
  return (t[`tag_${token}`] as string | undefined) ?? token;
}

/** Human label for an entry tag (single or "+"-combined, e.g. "hundo+lucky" -> "100 % · Chanceux"). */
export function tagLabel(idx: DatasetIndex | undefined, tag: string, t: { [k: string]: unknown }): string {
  if (!tag) return (t.tag_ as string | undefined) ?? '';
  const tokens = parseEntryTags(tag);
  if (!tokens.length) return singleTagLabel(idx, tag, t);
  return tokens.map((tok) => singleTagLabel(idx, tok, t)).join(' · ');
}

export function matchesQuery(idx: DatasetIndex, dex: number, q: string): boolean {
  if (!q) return true;
  const text = idx.searchText.get(dex) ?? '';
  if (/^\d+$/.test(q)) return String(dex) === q || text.startsWith(`${q} `) === false && String(dex).startsWith(q);
  return text.includes(q);
}

/** Genders a list entry of this variant can have ('' alone = genderless), from the game master. */
export function entryGenders(idx: DatasetIndex, key: string): EntryGender[] {
  const v = idx.variantByKey.get(neutralKey(key));
  const g = v?.genders ?? ['m', 'f'];
  return g.length ? g : [''];
}

/** The picture of an entry: the female one when the Pokémon has a distinct female look. */
export function entryVariant(idx: DatasetIndex, key: string, gender: EntryGender): Variant | undefined {
  const k = neutralKey(key);
  return (gender === 'f' ? idx.variantByKey.get(`${k}.g2`) : undefined) ?? idx.variantByKey.get(k);
}

export const genderSymbol = (g: EntryGender | null | undefined) => (g === 'm' ? '♂' : g === 'f' ? '♀' : '');

/**
 * Family order: each evolution family sits at its lowest dex number, members by evolution stage then dex
 * (Pichu, Pikachu, Raichu at #25; Eevee then every Eeveelution at #133).
 */
export function familyOrder(idx: DatasetIndex, species: Species[]): Species[] {
  const familyMin = new Map<string, number>();
  for (const s of idx.ds.species) familyMin.set(s.family, Math.min(familyMin.get(s.family) ?? Infinity, s.dex));
  const stage = (s: Species): number => {
    let n = 0;
    let cur: Species | undefined = s;
    const seen = new Set<number>();
    while (cur?.parent && !seen.has(cur.dex) && n < 10) {
      seen.add(cur.dex);
      cur = idx.speciesByDex.get(cur.parent);
      n++;
    }
    return n;
  };
  return [...species].sort(
    (a, b) =>
      (familyMin.get(a.family) ?? a.dex) - (familyMin.get(b.family) ?? b.dex) || a.family.localeCompare(b.family) || stage(a) - stage(b) || a.dex - b.dex,
  );
}

/** PvP form of a variant: its own form, else the species' (costumes and Gigantamax share the base stats). Megas: none. */
export function pvpOf(idx: DatasetIndex, v: Variant): PvpPokemon | undefined {
  if (v.kind === 'mega') return undefined;
  return idx.pvpByKey.get(neutralKey(v.key)) ?? idx.pvpByKey.get(String(v.dex));
}
