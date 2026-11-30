/**
 * The managers' own corrections ("trad maison"): sources are blogs writing freely, so whatever the automatic rules get
 * wrong, a manager types the right thing once and it wins everywhere it shows (app, exports, calendar, notifications).
 *
 * - `text`: an English source text -> its French. For every event, or only for one (`eventId`), the event's own wins.
 *   A source may hold tags, `$(pokemon)`, `$(forme)`, `$(heure)`, `$(date)`, `$(nombre)`, `$(texte)`, so one correction
 *   covers every sentence of that shape ("Increased Stardust for catching $(pokemon)"); what each tag caught is
 *   translated by the rules (French Pokémon name, 24-hour time...) and put where the French has the same tag.
 * - `mon`: a Pokémon as a source shows it (picture + name) -> the variant it really is, or `<dex>.fUNKNOWN` when nobody
 *   can tell (Minior's Meteor Form hides its core): then no hunt matches it.
 *
 * Loaded once by the app and by the server (setHouseFixes), read by the translators and the live-key resolver.
 */

export type HouseFixKind = 'text' | 'mon';

export interface HouseFix {
  kind: HouseFixKind;
  /** The text as the source writes it (spaces folded), possibly with tags; or `<picture>|<name>` for a Pokémon. */
  source: string;
  /** '' = everywhere; else only in this event. */
  eventId: string;
  /** The French text (with the source's tags), or the variant key. */
  value: string;
  updatedBy?: string | null;
  updatedAt?: string;
}

/** Context a translator may get: the event the text belongs to, so a fix made for that event alone applies. */
export interface FixContext {
  eventId?: string | null;
}

/** The form a manager picks when a Pokémon's exact form cannot be known. */
export const UNKNOWN_FORM = 'UNKNOWN';

/** The tags a sentence model may hold, and what each one catches in the English. */
export const FIX_TAGS = ['pokemon', 'forme', 'heure', 'date', 'nombre', 'texte'] as const;
export type FixTag = (typeof FIX_TAGS)[number];
const TAG_RE: Record<FixTag, string> = {
  pokemon: '(.+?)',
  forme: '(.+?)',
  heure: '(\\d{1,2}(?::\\d{2})?\\s*(?:[ap]\\.?\\s?m\\.?)?)',
  date: '(.+?)',
  nombre: '(\\d[\\d,.]*)',
  texte: '(.+?)',
};
const TAG_IN_TEXT = /\$\((pokemon|forme|heure|date|nombre|texte)\)/g;

/** How a source text is matched: spaces folded, case ignored. */
export const textFixKey = (raw: string) => raw.replace(/\s+/g, ' ').trim().toLowerCase();
/** The source of a Pokémon fix: its picture and its name as the source writes them. */
export const monFixSource = (image: string, name: string) => `${image.trim()}|${name.replace(/\s+/g, ' ').trim()}`;
/** The tags in a text, in order ("$(pokemon) ... $(heure)" -> ['pokemon', 'heure']). */
export const tagsOf = (text: string): FixTag[] => [...text.matchAll(TAG_IN_TEXT)].map((m) => m[1] as FixTag);

/** A French model is usable for its source when it only uses tags the source catches. */
export function fixTagsProblem(source: string, value: string): FixTag[] {
  const have = new Set(tagsOf(source));
  return [...new Set(tagsOf(value))].filter((t) => !have.has(t));
}

interface Model {
  fix: HouseFix;
  eventId: string;
  re: RegExp;
  tags: FixTag[];
  value: string;
  /** Letters that are not tags: the more, the more precise the model. */
  weight: number;
}

let texts = new Map<string, HouseFix>();
let models: Model[] = [];
let mons = new Map<string, string>();
let version = 0;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compileModel(f: HouseFix): Model | null {
  const src = f.source.replace(/\s+/g, ' ').trim();
  const tags = tagsOf(src);
  if (!tags.length) return null;
  let pattern = '';
  let last = 0;
  for (const m of src.matchAll(TAG_IN_TEXT)) {
    pattern += escapeRe(src.slice(last, m.index)).replace(/ /g, '\\s+');
    pattern += TAG_RE[m[1] as FixTag];
    last = m.index! + m[0].length;
  }
  pattern += escapeRe(src.slice(last)).replace(/ /g, '\\s+');
  return { fix: f, eventId: f.eventId ?? '', re: new RegExp(`^${pattern}$`, 'i'), tags, value: f.value, weight: src.replace(TAG_IN_TEXT, '').length };
}

/** Replaces every fix (the full list from the server). */
export function setHouseFixes(fixes: readonly HouseFix[]): void {
  const t = new Map<string, HouseFix>();
  const md: Model[] = [];
  const m = new Map<string, string>();
  for (const f of fixes) {
    const eventId = f.eventId ?? '';
    if (f.kind === 'mon') m.set(`${eventId}\u0000${f.source}`, f.value);
    else {
      const model = compileModel(f);
      if (model) md.push(model);
      else t.set(`${eventId}\u0000${textFixKey(f.source)}`, f);
    }
  }
  // The most precise model first; one made for an event before one for every event.
  md.sort((a, b) => Number(!!b.eventId) - Number(!!a.eventId) || b.weight - a.weight);
  texts = t;
  models = md;
  mons = m;
  version++;
}

/** Bumps on every change, for caches keyed on what the fixes were. */
export const houseFixesVersion = () => version;

/** Translates what a tag caught ("Minior" -> "Météno", "5:00 p.m." -> "17h00"); given by the translators. */
export type FixFiller = (tag: FixTag, caught: string) => string;

/**
 * A manager's French for this text: the exact sentence for this event, then for every event, then the most precise
 * sentence model that fits (its tags filled by `fill`).
 */
export function houseText(raw: string, ctx?: FixContext | null, fill?: FixFiller): string | undefined {
  const found = findTextFix(raw, ctx);
  if (!found) return undefined;
  return found.model ? fillModel(found.model, found.match, fill) : found.fix.value;
}

/** The fix that applies to this text, if any: the exact sentence (for this event, then for all), else a model. */
export function findTextFix(raw: string, ctx?: FixContext | null): { fix: HouseFix; model?: Model; match: RegExpExecArray | null } | undefined {
  if (!raw || (!texts.size && !models.length)) return undefined;
  const k = textFixKey(raw);
  const exact = (ctx?.eventId ? texts.get(`${ctx.eventId}\u0000${k}`) : undefined) ?? texts.get(`\u0000${k}`);
  if (exact) return { fix: exact, match: null };
  const folded = raw.replace(/\s+/g, ' ').trim();
  for (const md of models) {
    if (md.eventId && md.eventId !== ctx?.eventId) continue;
    const m = md.re.exec(folded);
    if (m) return { fix: md.fix, model: md, match: m };
  }
  return undefined;
}

function fillModel(md: Model, m: RegExpExecArray | null, fill?: FixFiller): string {
  if (!m) return md.value;
  // The n-th $(pokemon) of the French takes what the n-th $(pokemon) of the English caught.
  const caught = new Map<FixTag, string[]>();
  md.tags.forEach((tag, i) => (caught.get(tag) ?? caught.set(tag, []).get(tag)!).push(m[i + 1]!.trim()));
  const used = new Map<FixTag, number>();
  return md.value.replace(TAG_IN_TEXT, (_, tag: FixTag) => {
    const list = caught.get(tag) ?? [];
    const n = used.get(tag) ?? 0;
    used.set(tag, n + 1);
    const v = list[Math.min(n, list.length - 1)] ?? '';
    return fill ? fill(tag, v) : v;
  });
}

/**
 * What a correction being typed would give for this text: the French itself for an exact sentence; for a model, the
 * French with its tags filled, or null when the model does not fit the text.
 */
export function previewFix(source: string, value: string, raw: string, fill?: FixFiller): string | null {
  const md = compileModel({ kind: 'text', source, eventId: '', value: value.replace(/\s+/g, ' ').trim() });
  if (!md) return textFixKey(source) === textFixKey(raw) ? value : null;
  const m = md.re.exec(raw.replace(/\s+/g, ' ').trim());
  return m ? fillModel(md, m, fill) : null;
}

/** The variant a manager says this picture + name is. */
export function houseMon(image: string, name: string, ctx?: FixContext | null): string | undefined {
  if (!mons.size || !image) return undefined;
  const s = monFixSource(image, name);
  return (ctx?.eventId ? mons.get(`${ctx.eventId}\u0000${s}`) : undefined) ?? mons.get(`\u0000${s}`);
}

/** The automatic result alone, house fixes set aside (to show a manager what the rules give). */
export function withoutHouseFixes<T>(fn: () => T): T {
  const saved = { texts, models, mons };
  texts = new Map();
  models = [];
  mons = new Map();
  try {
    return fn();
  } finally {
    ({ texts, models, mons } = saved);
  }
}

/**
 * A sentence model from an English text: Pokémon names, times and numbers become tags ("Increased chance to encounter
 * Minior from 5:00 p.m." -> "... $(pokemon) from $(heure)"). `isPokemon` says whether words are a species' name.
 */
export function suggestModel(raw: string, isPokemon: (words: string) => boolean): string {
  let out = raw.replace(/\s+/g, ' ').trim();
  out = out.replace(/\b\d{1,2}(?::\d{2})?\s*[ap]\.?\s?m\.?/gi, '$(heure)');
  out = out.replace(/(?<![\w$(])\d[\d,.]*(?![\w)])/g, (n) => (/\d/.test(n) ? '$(nombre)' : n));
  // Longest Pokémon names first ("Mr. Mime" before "Mime"), several in a row ("Pikachu and Eevee") make one tag.
  const words = out.split(' ');
  const res: string[] = [];
  for (let i = 0; i < words.length; ) {
    let hit = 0;
    for (let len = Math.min(3, words.length - i); len >= 1; len--) {
      const w = words.slice(i, i + len).join(' ').replace(/[.,;:!?’']+$/, '');
      if (w && isPokemon(w)) {
        hit = len;
        break;
      }
    }
    if (hit) {
      const tail = words.slice(i, i + hit).join(' ').match(/[.,;:!?]+$/)?.[0] ?? '';
      res.push(`$(pokemon)${tail}`);
      i += hit;
    } else res.push(words[i++]!);
  }
  return res.join(' ').replace(/\$\(pokemon\)(?:,? (?:and|&) \$\(pokemon\)|, \$\(pokemon\))+/g, '$(pokemon)');
}
