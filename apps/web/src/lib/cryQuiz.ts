/**
 * Secret Pokémon Cry Quiz game engine (QCM 4-choice & Expert free-typing Survival modes).
 * Pure, deterministic-friendly helpers for building the cry pool (all 1,025 base species plus
 * Mega Evolutions, Primals, 32 Gigantamax forms, and distinct-cry alternate forms starting at streak 10).
 */
import type { Lang, Species, Variant } from '@mydexpogo/shared';
import { variantCryId } from './cry.js';
import { imageUrl, type DatasetIndex } from './dataset.js';
import { localized } from './i18n.js';

export type CryQuizMode = 'qcm' | 'expert';
export type CryQuizScope = 'all' | 'friends';

/** Streak threshold at which Mega Evolutions, Gigantamax & distinct alternate forms enter the pool. */
export const CRY_QUIZ_SPECIAL_STREAK = 10;

export interface CryEntry {
  /** Unique key: `"25"` for base Pikachu, `"25:/sounds/gmax/25.mp3"` or `"6:charizard-megax"` for distinct forms. */
  id: string;
  dex: number;
  gen: number;
  english: string;
  /** Display name in the active UI language (e.g. "Dracaufeu", "Méga-Dracaufeu X", "Pikachu (Gigamax)"). */
  label: string;
  /** Other-language label so Expert mode accepts both French and English names seamlessly. */
  altLabel: string;
  /** Pre-normalized primary label for fast matching. */
  normLabel: string;
  /** Pre-normalized secondary label. */
  normAlt: string;
  cryId: string | null;
  isSpecial: boolean;
  image: string | null;
}

export interface CryPool {
  base: CryEntry[];
  special: CryEntry[];
  all: CryEntry[];
}

export interface CryQuestion {
  answer: CryEntry;
  /** Always 4 distinct entries (shuffled) for QCM mode. */
  choices: CryEntry[];
}

export interface CryLeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  bestScore: number;
  gamesPlayed: number;
  achievedAt: string;
  isMe: boolean;
  isFriend: boolean;
}

export interface CryLeaderboardResponse {
  mode: CryQuizMode;
  scope: CryQuizScope;
  total: number;
  entries: CryLeaderboardEntry[];
  myBest: { rank: number; bestScore: number; gamesPlayed: number; achievedAt: string } | null;
}

export interface CryScoreResponse {
  mode: CryQuizMode;
  bestScore: number;
  isNewBest: boolean;
  gamesPlayed: number;
  rank: number | null;
  achievedAt: string;
}

/** Accent-insensitive, punctuation-tolerant normalization for Expert mode search & matching. */
export function normalizeCryGuess(raw: string): string {
  return raw
    .replace(/♀/g, ' f ')
    .replace(/♂/g, ' m ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function formatSpecialLabel(sp: Species, v: Variant, lang: Lang): string {
  const base = localized(sp.name, lang);
  const form = v.form?.toUpperCase() ?? '';
  if (v.kind === 'mega') {
    if (form === 'PRIMAL') return lang === 'fr' ? `Primo-${base}` : `Primal ${base}`;
    if (form === 'MEGA_X') return lang === 'fr' ? `Méga-${base} X` : `Mega ${base} X`;
    if (form === 'MEGA_Y') return lang === 'fr' ? `Méga-${base} Y` : `Mega ${base} Y`;
    if (form === 'MEGA_Z') return lang === 'fr' ? `Méga-${base} Z` : `Mega ${base} Z`;
    return lang === 'fr' ? `Méga-${base}` : `Mega ${base}`;
  }
  if (v.kind === 'gmax') {
    if (form === 'ETERNAMAX') return lang === 'fr' ? `${base} (Infinimax)` : `Eternamax ${base}`;
    if (sp.dex === 892) {
      const hint = `${form} ${v.label?.en ?? ''} ${v.label?.fr ?? ''}`.toLowerCase();
      if (/rapid|mille\s*poings/.test(hint)) {
        return lang === 'fr' ? `${base} Mille Poings (Gigamax)` : `Gigantamax ${base} (Rapid Strike)`;
      }
      if (/single|poing\s*final/.test(hint)) {
        return lang === 'fr' ? `${base} Poing Final (Gigamax)` : `Gigantamax ${base} (Single Strike)`;
      }
    }
    return lang === 'fr' ? `${base} (Gigamax)` : `Gigantamax ${base}`;
  }
  const vl = v.label ? localized(v.label, lang) : form.replace(/_/g, ' ');
  return vl && vl.toLowerCase() !== base.toLowerCase() ? `${base} (${vl})` : base;
}

/** Builds the playable pool of base species cries + verified Mega / Gigantamax / distinct form cries. */
export function buildCryPool(idx: DatasetIndex, lang: Lang): CryPool {
  const otherLang: Lang = lang === 'fr' ? 'en' : 'fr';
  const base: CryEntry[] = [];
  const special: CryEntry[] = [];
  const seenSpecial = new Set<string>();

  for (const sp of idx.ds.species) {
    const baseVar = idx.coverOf.get(sp.dex) ?? idx.variantsByDex.get(sp.dex)?.[0];
    const label = localized(sp.name, lang);
    const altLabel = localized(sp.name, otherLang);
    base.push({
      id: String(sp.dex),
      dex: sp.dex,
      gen: sp.gen,
      english: sp.name.en,
      label,
      altLabel,
      normLabel: normalizeCryGuess(label),
      normAlt: normalizeCryGuess(altLabel),
      cryId: null,
      isSpecial: false,
      image: baseVar ? imageUrl(idx, baseVar, false) : null,
    });

    for (const v of idx.variantsByDex.get(sp.dex) ?? []) {
      const cryId = variantCryId(sp, v);
      if (!cryId) continue;
      const specKey = `${sp.dex}:${cryId}`;
      if (seenSpecial.has(specKey)) continue;
      seenSpecial.add(specKey);
      const specLabel = formatSpecialLabel(sp, v, lang);
      const specAlt = formatSpecialLabel(sp, v, otherLang);
      special.push({
        id: specKey,
        dex: sp.dex,
        gen: sp.gen,
        english: sp.name.en,
        label: specLabel,
        altLabel: specAlt,
        normLabel: normalizeCryGuess(specLabel),
        normAlt: normalizeCryGuess(specAlt),
        cryId,
        isSpecial: true,
        image: imageUrl(idx, v, false) ?? (baseVar ? imageUrl(idx, baseVar, false) : null),
      });
    }
  }

  return { base, special, all: [...base, ...special] };
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Picks the next Survival round:
 * - Streak 0..9: base species cries.
 * - Streak 10+: Mega Evolutions, Gigantamax & distinct alternate forms join with escalating probability!
 * - Distractors match the category (special vs base) so players can't spot the answer by its label alone.
 */
export function pickCryQuestion(
  pool: CryPool,
  streak: number,
  recentIds: Set<string>,
  rng: () => number = Math.random,
): CryQuestion {
  const specialChance =
    pool.special.length >= 4 ? (streak < CRY_QUIZ_SPECIAL_STREAK ? 0 : streak < 20 ? 0.22 : 0.35) : 0;
  const wantSpecial = rng() < specialChance;
  const source = wantSpecial ? pool.special : pool.base;
  const fresh = source.filter((e) => !recentIds.has(e.id));
  const candidates = fresh.length ? fresh : source;
  const answer = candidates[Math.floor(rng() * candidates.length)]!;

  const distractors: CryEntry[] = [];
  const usedIds = new Set([answer.id]);
  const usedLabels = new Set([answer.normLabel]);

  const tryAdd = (list: CryEntry[], count: number) => {
    for (const item of shuffle(list, rng)) {
      if (distractors.length >= count) break;
      if (usedIds.has(item.id) || usedLabels.has(item.normLabel)) continue;
      usedIds.add(item.id);
      usedLabels.add(item.normLabel);
      distractors.push(item);
    }
  };

  if (answer.isSpecial) {
    // Prefer sibling special forms (e.g. Mega X vs Mega Y vs Gigamax) + other special forms so label format never leaks the answer!
    const siblings = pool.special.filter((e) => e.dex === answer.dex && e.id !== answer.id);
    if (siblings.length) tryAdd(siblings, 1);
    tryAdd(pool.special, 3);
    if (distractors.length < 3) tryAdd(pool.base, 3);
  } else {
    // 1–2 distractors from the same generation for spicy similarity, then random across all gens.
    const sameGen = pool.base.filter((e) => e.gen === answer.gen && e.id !== answer.id);
    tryAdd(sameGen, 2);
    tryAdd(pool.base, 3);
  }

  return {
    answer,
    choices: shuffle([answer, ...distractors.slice(0, 3)], rng),
  };
}

/** Fast autocomplete search for Expert mode (matches FR name, EN name, or Pokédex number). */
export function searchCryCandidates(
  pool: CryPool,
  rawQuery: string,
  includeSpecial: boolean,
  limit = 7,
): CryEntry[] {
  const q = normalizeCryGuess(rawQuery);
  if (!q) return [];
  const wantsSpecial = includeSpecial || /\b(?:mega|giga|gigamax|gigantamax|primo|primal|infini|eternamax|galar|sky|celeste|noir|blanc|black|white|couronne|crowned|dusk|dawn|ultra|midnight|school|hero|roaming)\b/.test(q);
  const src = wantsSpecial ? pool.all : pool.base;
  const num = /^\d+$/.test(q) ? Number(q) : null;

  const exact: CryEntry[] = [];
  const prefix: CryEntry[] = [];
  const word: CryEntry[] = [];
  const contains: CryEntry[] = [];

  for (const e of src) {
    if (num !== null && e.dex === num) {
      exact.push(e);
      continue;
    }
    if (e.normLabel === q || e.normAlt === q) {
      exact.push(e);
    } else if (e.normLabel.startsWith(q) || e.normAlt.startsWith(q)) {
      prefix.push(e);
    } else if (` ${e.normLabel}`.includes(` ${q}`) || ` ${e.normAlt}`.includes(` ${q}`)) {
      word.push(e);
    } else if (e.normLabel.includes(q) || e.normAlt.includes(q)) {
      contains.push(e);
    }
  }

  return [...exact, ...prefix, ...word, ...contains].slice(0, limit);
}

/** Checks whether a free-typed Expert answer matches the target (FR or EN, accent/punctuation-insensitive). */
export function isExpertMatch(answer: CryEntry, rawInput: string): boolean {
  const q = normalizeCryGuess(rawInput);
  if (!q) return false;
  return q === answer.normLabel || q === answer.normAlt;
}

const localKey = (mode: CryQuizMode) => `cry-quiz-best-${mode}`;

export function readLocalCryBest(mode: CryQuizMode): number {
  try {
    const n = Number(localStorage.getItem(localKey(mode)) ?? '0');
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function saveLocalCryBest(mode: CryQuizMode, score: number): number {
  const best = Math.max(readLocalCryBest(mode), score);
  try {
    localStorage.setItem(localKey(mode), String(best));
  } catch {}
  return best;
}
