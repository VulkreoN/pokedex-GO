/**
 * Secret medals: hidden until won, then shown with the others. Some count what a player does for the app or with
 * friends (counted by the server), some are a whole collection (every Unown...): Platinum for all of them, Legend
 * when every shiny is there too. A medal won is never taken back.
 */
import { neutralKey } from './keys.js';
import type { Medal, MedalTier } from './medals.js';
import { tierFor } from './medals.js';
import type { Dataset, MembershipEntry, Species, Variant } from './types.js';

/** Easter eggs a player finds in the app (each one a one-of-a-kind medal). */
export const SECRET_EGGS = ['missingno', 'arceus', 'mew_truck', 'magikarp', 'pokemon_day', 'prof_oak', 'gengar', 'team_rocket', 'magikarp_team', 'pokeball', 'kecleon', 'rotom', 'mirror', 'slowpoke', 'christmas', 'halloween', 'anniversary', 'shedinja_team', 'ditto', 'inkay', 'jigglypuff', 'eevee_names', 'electrode', 'bidoof', 'giratina', 'snorlax', 'gholdengo', 'jirachi', 'mimikyu', 'cry_quiz', 'deoxys', 'caterpie', 'johto', 'sinnoh', 'unova'] as const;
export type SecretEggId = (typeof SECRET_EGGS)[number];
/** Counted by the server, from what the player did. */
export const SECRET_COUNTED = ['polyglot', 'corrector', 'whistleblower', 'network', 'loyal', 'first_on_it', 'soulmate', 'retro', 'pioneer', 'night_owl', ...SECRET_EGGS] as const;
/** Whole collections, from the player's own lists. */
export const SECRET_COLLECTIONS = ['alphabet', 'dizzy', 'stamped', 'florist', 'groomer'] as const;

export type SecretCountedId = (typeof SECRET_COUNTED)[number];
export type SecretCollectionId = (typeof SECRET_COLLECTIONS)[number];
export type SecretMedalId = SecretCountedId | SecretCollectionId;
export const SECRET_MEDAL_IDS: readonly SecretMedalId[] = [...SECRET_COUNTED, ...SECRET_COLLECTIONS];

type Five = readonly [number, number, number, number, number];

/** Bronze → Legend; a unique medal is Legend at once ([1, 1, 1, 1, 1]). */
export const SECRET_THRESHOLDS: Record<SecretCountedId, Five> = {
  polyglot: [5, 15, 30, 60, 100], // house translations
  corrector: [1, 2, 4, 7, 10], // manual corrections of the data
  whistleblower: [1, 3, 6, 12, 20], // reports that led to a fix
  network: [3, 5, 10, 15, 25], // friends
  loyal: [3, 7, 30, 90, 180], // longest run of days in a row
  first_on_it: [1, 5, 15, 30, 50], // Pokémon caught within 24 h of their release
  soulmate: [1, 2, 3, 5, 10], // friends with "I have it" marks both ways
  retro: [1, 10, 25, 50, 100], // past events opened
  pioneer: [1, 1, 1, 1, 1], // among the first 50 accounts
  night_owl: [1, 1, 1, 1, 1], // a list updated between 1 and 5 a.m.
  missingno: [1, 1, 1, 1, 1], // MissingNo. found in the Pokédex search
  arceus: [1, 1, 1, 1, 1], // Arceus searched three times (a medal of its own)
  mew_truck: [1, 1, 1, 1, 1], // the truck in About pushed: Mew, and the Game Boy theme
  magikarp: [1, 1, 1, 1, 1], // the version number tapped seven times
  pokemon_day: [1, 1, 1, 1, 1], // the app opened on Pokémon Day (27 February)
  prof_oak: [1, 1, 1, 1, 1], // the friend code 0000 0000 0000
  gengar: [1, 1, 1, 1, 1], // Gengar searched just after midnight
  team_rocket: [1, 1, 1, 1, 1], // a collection named Team Rocket
  magikarp_team: [1, 1, 1, 1, 1], // a PvP team of three Magikarp
  pokeball: [1, 1, 1, 1, 1], // the page pulled down again and again
  kecleon: [1, 1, 1, 1, 1], // the look changed ten times in a minute
  rotom: [1, 1, 1, 1, 1], // the notification bell tapped ten times in a row
  mirror: [1, 1, 1, 1, 1], // one's own friend code entered or scanned
  slowpoke: [1, 1, 1, 1, 1], // the app left untouched for ten minutes
  christmas: [1, 1, 1, 1, 1], // the app opened on 25 December
  halloween: [1, 1, 1, 1, 1], // the app opened on 31 October
  anniversary: [1, 1, 1, 1, 1], // the app opened on the account's birthday (a year or more)
  shedinja_team: [1, 1, 1, 1, 1], // a PvP team with Shedinja
  ditto: [1, 1, 1, 1, 1], // any Pokémon's cry played five times ("Oh?")
  inkay: [1, 1, 1, 1, 1], // Inkay tapped five times (the whole app flips upside down)
  jigglypuff: [1, 1, 1, 1, 1], // Jigglypuff's cry played three times (marker scribbles)
  eevee_names: [1, 1, 1, 1, 1], // one of the Eevee nickname tricks searched in the Pokédex
  electrode: [1, 1, 1, 1, 1], // Electrode / Voltorb tapped five times (Explosion!)
  bidoof: [1, 1, 1, 1, 1], // 0/0/0 Nundo or 15/15/15 Bidoof in the PvP IV ranker
  giratina: [1, 1, 1, 1, 1], // "distorsion" searched or Giratina tapped five times (a medal of its own)
  snorlax: [1, 1, 1, 1, 1], // "pokeflute" searched or Snorlax tapped five times
  gholdengo: [1, 1, 1, 1, 1], // 999 Gimmighoul Coins collected (4 hidden +200 coins + clicker on #999)!
  jirachi: [1, 1, 1, 1, 1], // "voeu" / "wish" searched or Jirachi opened at a mirror hour
  mimikyu: [1, 1, 1, 1, 1], // Mimikyu tapped five times (peeking under the disguise)
  cry_quiz: [1, 1, 1, 1, 1], // Sounds setting tapped five times (unlocks the secret Cry Quiz arena)
  deoxys: [1, 1, 1, 1, 1], // Birth Island triangle puzzle solved (unlocks the Deoxys 4-form Shiny/Normal theme)
  caterpie: [1, 1, 1, 1, 1], // Viridian Forest 9-step Game Boy treasure hunt & Fog-of-War maze solved (unlocks Caterpie theme)
  johto: [1, 1, 1, 1, 1], // Chronicles of the Brass Tower 5-act quest & Kimono bell trial (unlocks Johto Legends theme)
  sinnoh: [1, 1, 1, 1, 1], // Mount Coronet field-journal quest, Spear Pillar astrolabe & Azure Flute melody (unlocks Sinnoh Legends theme)
  unova: [1, 1, 1, 1, 1], // Truth or Ideal quest: Nimbasa Ferris Wheel, N's Room, 3v3 B&W Rotation Battle & N's Farewell (unlocks Unova Legends theme)
};

/** Secret themes and the egg that unlocks each. */
export const SECRET_THEMES = { gameboy: 'mew_truck', rocket: 'team_rocket', missingno: 'missingno', deoxys: 'deoxys', caterpie: 'caterpie', hooh: 'johto', sinnoh: 'sinnoh', unova: 'unova' } as const satisfies Record<string, SecretEggId>;

export function isSecretEggId(id: string): id is SecretEggId {
  return (SECRET_EGGS as readonly string[]).includes(id);
}

/** Collections: 1 = every form (Platinum), 2 = every form and every shiny one (Legend). */
const COLLECTION_THRESHOLDS: Five = [1, 1, 1, 1, 2];

/** Every released form of these Pokémon. */
export const SECRET_COLLECTION_DEX: Record<SecretCollectionId, readonly number[]> = {
  alphabet: [201], // Unown
  dizzy: [327], // Spinda
  stamped: [666], // Vivillon
  florist: [669, 670, 671], // Flabébé, Floette, Florges
  groomer: [676], // Furfrou
};

/** Accounts that count as pioneers. */
export const PIONEER_ACCOUNTS = 50;

export interface CollectionProgress {
  done: number;
  total: number;
  shinyDone: number;
  shinyTotal: number;
}

export interface SecretMedal extends Medal {
  id: SecretMedalId;
  category: 'secret';
  /** Won once, nothing to climb (shown as Legend). */
  unique?: true;
  /** A collection: what is caught of it, normal and shiny. */
  collection?: CollectionProgress;
  /** When the player first won it. */
  unlockedAt?: string;
}

/** Where every collection stands for these entries: released forms caught, and shinies of those whose shiny is out. */
export function computeSecretCollections(
  ds: Pick<Dataset, 'species' | 'variants'>,
  entries: Pick<MembershipEntry, 'variantKey' | 'shiny' | 'done'>[],
): Record<SecretCollectionId, CollectionProgress> {
  const speciesByDex = new Map<number, Species>(ds.species.map((s) => [s.dex, s]));
  const caught = new Set<string>();
  const caughtShiny = new Set<string>();
  for (const e of entries) {
    if (!e.done) continue;
    const k = neutralKey(e.variantKey);
    caught.add(k);
    if (e.shiny) caughtShiny.add(k);
  }
  const out = {} as Record<SecretCollectionId, CollectionProgress>;
  for (const id of SECRET_COLLECTIONS) {
    const dexes = new Set(SECRET_COLLECTION_DEX[id]);
    const forms = new Map<string, Variant>();
    for (const v of ds.variants) {
      const sp = speciesByDex.get(v.dex);
      if (!dexes.has(v.dex) || v.kind !== 'form' || v.datamined || !sp?.released || neutralKey(v.key) === '670.fETERNAL') continue;
      forms.set(neutralKey(v.key), v);
    }
    const p: CollectionProgress = { done: 0, total: forms.size, shinyDone: 0, shinyTotal: 0 };
    for (const [k, v] of forms) {
      if (caught.has(k)) p.done++;
      if (v.hasShiny && v.shinyReleased !== false && speciesByDex.get(v.dex)?.shinyReleased !== false) {
        p.shinyTotal++;
        if (caughtShiny.has(k)) p.shinyDone++;
      }
    }
    out[id] = p;
  }
  return out;
}

/** 0, 1 (every form) or 2 (every form and every shiny). An empty collection is never won. */
export function collectionLevel(p: CollectionProgress): number {
  if (!p.total || p.done < p.total) return 0;
  return p.shinyDone >= p.shinyTotal ? 2 : 1;
}

export function secretThresholds(id: SecretMedalId): Five {
  return (SECRET_THRESHOLDS as Record<string, Five>)[id] ?? COLLECTION_THRESHOLDS;
}

/** One secret medal for a count (or a collection level), with its tier. */
export function makeSecretMedal(id: SecretMedalId, value: number, extra: Pick<SecretMedal, 'collection' | 'unlockedAt'> = {}): SecretMedal {
  const thresholds = secretThresholds(id);
  const { tier, next, progress } = tierFor(value, thresholds);
  const unique = thresholds[0] === thresholds[4];
  return { id, category: 'secret', value, thresholds, tier, next, progress, ...(unique ? { unique: true } : {}), ...extra };
}

/** How many secret medals exist (what "found x / y" counts against). */
export const SECRET_MEDALS_TOTAL = SECRET_MEDAL_IDS.length;

export function isSecretMedalId(id: string): id is SecretMedalId {
  return (SECRET_MEDAL_IDS as readonly string[]).includes(id);
}

/** Trainers shown with every medal at its top (the app's author). */

/** A medal at its very top: its last threshold reached. */
export function maxMedal<M extends Medal>(m: M): M {
  const top = m.thresholds[m.thresholds.length - 1]!;
  const value = Math.max(m.value, top);
  return { ...m, value, ...tierFor(value, m.thresholds) };
}

/** Every secret medal at its top (for the maxed trainers). */
export function allSecretMedalsMaxed(): SecretMedal[] {
  return SECRET_MEDAL_IDS.map((id) => maxMedal(makeSecretMedal(id, 0)));
}

export type { MedalTier };
