/** Languages the dataset and UI carry. English is always present. */
export type Lang = 'en' | 'fr';
export type LocalizedText = { en: string; fr?: string };

export type PokemonType =
  | 'normal' | 'fire' | 'water' | 'grass' | 'electric' | 'ice' | 'fighting' | 'poison'
  | 'ground' | 'flying' | 'psychic' | 'bug' | 'rock' | 'ghost' | 'dragon' | 'dark' | 'steel' | 'fairy';

export type Rarity = 'normal' | 'legendary' | 'mythic' | 'ultra_beast';

export type VariantKind =
  | 'base'      // the plain species
  | 'regional'  // Alolan, Galarian, Hisuian, Paldean
  | 'form'      // any other visual form (Unown letters, Vivillon patterns, Rotom...)
  | 'costume'   // event costume (hat, scarf, ...)
  | 'mega'      // Mega / Primal
  | 'gmax';     // Gigantamax / Eternamax

export type Gender = 'm' | 'f';

export interface Species {
  dex: number;
  /** Game master id, e.g. "PIKACHU" */
  id: string;
  name: LocalizedText;
  gen: number;
  types: PokemonType[];
  rarity: Rarity;
  /** Game master family id, e.g. "FAMILY_PIKACHU" */
  family: string;
  /** Dex number of the species it evolves from (Pikachu: 172, Pichu). */
  parent?: number;
  /** True when male and female look different in game. */
  genderDiff: boolean;
  /** Species-level shiny availability (null = unknown for this source). */
  shinyReleased: boolean | null;
  /** False when the species has no asset in the game yet. */
  released: boolean;
  /** True when this species is available as a Shadow Pokémon in Pokémon GO. */
  shadow?: boolean;
  /** False when the game never lets it be traded, so it can never be Lucky (Mew, Deoxys, Eternatus…). */
  tradable?: false;
  /** True when it can Dynamax in Pokémon GO (from the game's Max Battle settings). */
  dynamax?: true;
}

export interface Variant {
  /** Stable key, mirrors PokeMiners file naming: "25", "25.fALOLA", "25.cHALLOWEEN_2025", "25.fX.g2" */
  key: string;
  dex: number;
  form: string | null;
  costume: string | null;
  /** 'f' for a female-specific asset, 'm' when a female one exists and this is the male, null otherwise. */
  gender: Gender | null;
  kind: VariantKind;
  /** Human label for the form/costume part only (null for the base variant). */
  label: LocalizedText | null;
  /** Filename inside dataset.assetBase, or an absolute URL when it comes from a fallback source. Null = no picture yet. */
  img: string | null;
  /** Absolute shiny URL for fallback sources; omitted when derivable from img. */
  shinyImg?: string;
  hasShiny: boolean;
  /** false: a shiny picture exists but the shiny is not in the game yet (species shiny list, or a manager). */
  shinyReleased?: boolean;
  /** Found in datamined assets but not in the game master or costume list yet. */
  datamined: boolean;
  inGameMaster: boolean;
  /** Type override for this form, when the game master gives one. */
  types?: PokemonType[];
  /** Evolving is blocked for this costume (only set when the plain Pokémon evolves). */
  noEvolve?: boolean;
  /** This costume cannot Mega Evolve though the plain Pokémon can. */
  noMega?: boolean;
  /** Ids of special backgrounds this picture can carry (see Dataset.backgrounds). */
  backgrounds?: string[];
  /** When this variant first appeared (ISO date). Estimated from the costume name for the initial baseline, exact afterwards. */
  firstSeen?: string;
  /** Genders this variant exists in, from the game master (per form and costume). Empty = genderless. */
  genders?: Gender[];
  /** The game master has no gender data for this form yet (newer than the published file): genders are the species'. */
  gendersGuessed?: boolean;
  /** True when this specific form is available as a Shadow Pokémon in Pokémon GO. */
  shadow?: boolean;
}

export interface BackgroundInfo {
  id: string;
  label: string;
  image: string;
}

export interface Dataset {
  schema: 1;
  version: string;
  generatedAt: string;
  assetBase: string;
  sources: Record<string, string>;
  species: Species[];
  variants: Variant[];
  /** Special backgrounds catalog (location cards, event backgrounds), keyed by id. */
  backgrounds?: Record<string, BackgroundInfo>;
  /** Base stats, level multipliers and power-up costs for the PvP rank checker. */
  pvp?: PvpData;
  /** Variant keys that are gone, and the one that replaces each (a formless duplicate of a form). */
  aliases?: Record<string, string>;
}

export type PvpTop = [atk: number, def: number, sta: number, level: number, cp: number];

/** One battle-relevant form: costumes and copies with identical stats are folded into it. */
export interface PvpPokemon {
  /** Variant key of the form ("26", "26.fALOLA"); also used for the picture. */
  key: string;
  dex: number;
  name: LocalizedText;
  types: PokemonType[];
  atk: number;
  def: number;
  sta: number;
  /** Keys of the forms this one evolves into (Mega evolutions excluded). */
  evolutions?: string[];
  /** Rank 1 IVs per league at level 50 (no best buddy): [attack, defense, HP, level, CP]. */
  top?: { great: PvpTop; ultra: PvpTop };
}
/** A move as raids, gyms and Team GO Rocket use it (not the PvP numbers). */
export interface ToolMove {
  type: PokemonType;
  power: number;
  /** Milliseconds one use takes. */
  duration: number;
  /** Fast moves: energy gained; charged moves: energy spent. */
  energy: number;
}
/** One way a Pokémon evolves, and what it takes. */
export interface ToolEvolution {
  /** Key of the form it becomes. */
  to: string;
  candy?: number;
  /** Candy for a purified Pokémon, when it differs. */
  candyPurified?: number;
  /** Game item id ("ITEM_SUN_STONE"), named in ToolsData.items. */
  item?: string;
  /** Lure module needed nearby ("ITEM_TROY_DISK_MOSSY"). */
  lure?: string;
  /** Free when the Pokémon was received in a trade. */
  tradeFree?: boolean;
  /** Walked as buddy first, in km. */
  buddyKm?: number;
  daytime?: boolean;
  nighttime?: boolean;
  /** A special task comes with it (Espeon, Umbreon…), in the game's words when known. */
  quest?: boolean;
  questText?: LocalizedText;
  /** Only during a full moon (Ursaring), at dusk (Rockruff), with the phone upside down (Inkay). */
  fullMoon?: boolean;
  dusk?: boolean;
  upsideDown?: boolean;
  /** Only this gender evolves this way (Kirlia -> Gallade). */
  gender?: 'm' | 'f';
  /** How many of the item (50 Zygarde Cells). */
  itemCount?: number;
  /** Chance-based: one of several outcomes (Dunsparce; Eevee's first three; Wurmple; Toxel). */
  random?: boolean;
  /** Tyrogue: by its highest IV (Attack -> Hitmonlee, Defense -> Hitmonchan, HP -> Hitmontop). */
  byStat?: 'atk' | 'def' | 'sta' | 'equal';
  /** Eevee: a nickname picks this one, once per nickname (Sparky -> Jolteon). */
  nickname?: string;
}
export interface ToolPokemon {
  /** Variant key of the form ("94", "94.fMEGA", "26.fALOLA"). */
  key: string;
  dex: number;
  name: LocalizedText;
  types: PokemonType[];
  atk: number;
  def: number;
  sta: number;
  released: boolean;
  mega?: boolean;
  /** It exists as a Shadow Pokémon (Team GO Rocket, Shadow raids). */
  shadow?: boolean;
  /** Move ids it can learn; `elite` are the ones only an Elite TM or an event gives. */
  quick: string[];
  charged: string[];
  elite?: string[];
  /** Km walked as buddy for one candy. */
  buddyKm?: number;
  evolutions?: ToolEvolution[];
  /** Mega Energy for the first Mega Evolution, then for the next ones. */
  megaEnergy?: [number, number];
  /** A move it must know to Mega Evolve (Rayquaza: Dragon Ascent). */
  megaMove?: string;
  /** Stardust and candy for a second charged move. */
  secondMove?: [number, number];
}
/** What the Tools tab needs, served apart from the Pokédex (only loaded there). */
export interface ToolsData {
  version: string;
  moves: Record<string, ToolMove>;
  moveNames: Record<string, LocalizedText>;
  items: Record<string, LocalizedText>;
  pokemon: ToolPokemon[];
}

export interface PowerUpTable {
  stardust: number[];
  candy: number[];
  xlCandy: number[];
  xlFrom: number;
  maxLevel?: number;
}

export interface PvpData {
  /** CP multiplier per whole level: cpm[0] is level 1. */
  cpm: number[];
  /** Cost of each power-up from a level, indexed by whole level - 1 (both half steps of a level cost the same). */
  stardust: number[];
  candy: number[];
  /** XL Candy per power-up, indexed by whole level - xlFrom. */
  xlCandy: number[];
  xlFrom: number;
  /** Highest level reachable by powering up (best buddy adds one on top). */
  maxLevel: number;
  /** Per-Pokémon upgrade cost overrides from the game master (e.g. "890" for Eternatus). */
  overrides?: Record<string, PowerUpTable>;
  pokemon: PvpPokemon[];
  /** Move names by the game's move id ("MUD_SHOT"), the same ids PvPoke uses. */
  moves?: Record<string, LocalizedText>;
}

export interface DatasetManifest {
  version: string;
  generatedAt: string;
  speciesCount: number;
  variantCount: number;
}

/* ---------- Lists (API <-> web) ---------- */

export type ListVisibility = 'private' | 'friends' | 'link';

/** Optional extra traits of a hunted Pokémon. Empty string = none. Multiple traits can be combined with "+". */
export const BUILTIN_ENTRY_TAGS = ['hundo', 'nundo', 'lucky', 'shadow', 'purified', 'dynamax', 'xxl', 'xxs', 'background'] as const;
export type BuiltinEntryTag = (typeof BUILTIN_ENTRY_TAGS)[number];
export const ENTRY_TAGS = ['', ...BUILTIN_ENTRY_TAGS] as const;
/** Maximum number of combined tag tokens on a single entry (e.g. "hundo+lucky+xxl"). */
export const MAX_ENTRY_TAG_TOKENS = 5;
/**
 * '' (none), a built-in tag, "bg:<id>" for a specific special background, "c:<label>" for a custom user tag,
 * or a canonical "+"-joined combination of up to 5 tokens (e.g. "hundo+lucky", "bg:paris+hundo+lucky", "c:Échange+xxl").
 */
export type EntryTag = string;

const BUILTIN_TAG_SET = new Set<string>(BUILTIN_ENTRY_TAGS);
const BG_TOKEN_RE = /^bg:[A-Za-z0-9_.-]{1,80}$/;
/** Custom tag label after "c:": 1–24 visible characters, no "+" or "|" separators or control chars. */
const CUSTOM_TOKEN_RE = /^c:[^\s+|<>][\p{L}\p{N} _\-'.!?★%()]{0,23}$/u;

export const isCustomTag = (token: string): boolean => CUSTOM_TOKEN_RE.test(token) && !/\s$/.test(token);
export const customTagLabelOf = (token: string): string | null => (isCustomTag(token) ? token.slice(2) : null);

/** Builds a valid custom tag token ("c:<label>") from user input, or null if blank / invalid. */
export function makeCustomTag(raw: string): string | null {
  const clean = raw
    .replace(/[+|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
    .trim();
  if (!clean) return null;
  const tok = `c:${clean}`;
  return isCustomTag(tok) ? tok : null;
}

export function isEntryTagToken(token: string): boolean {
  return BUILTIN_TAG_SET.has(token) || BG_TOKEN_RE.test(token) || isCustomTag(token);
}

/** Splits an EntryTag string into its individual valid tokens ('' -> []). */
export function parseEntryTags(tag: string | null | undefined): string[] {
  if (!tag) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of tag.split('+')) {
    if (!part || seen.has(part) || !isEntryTagToken(part)) continue;
    seen.add(part);
    out.push(part);
    if (out.length >= MAX_ENTRY_TAG_TOKENS) break;
  }
  return out;
}

const BUILTIN_ORDER = new Map<string, number>(BUILTIN_ENTRY_TAGS.map((t, i) => [t, i]));

/** Serializes a set/list of tag tokens into a canonical "+"-joined EntryTag ('' when empty). */
export function serializeEntryTags(tokens: Iterable<string>): EntryTag {
  const unique = new Set<string>();
  for (const raw of tokens) {
    if (!raw) continue;
    for (const part of raw.split('+')) {
      if (part && isEntryTagToken(part)) unique.add(part);
    }
  }
  // A specific background ("bg:...") supersedes generic "background".
  if ([...unique].some((t) => t.startsWith('bg:'))) unique.delete('background');
  const sorted = [...unique].sort((a, b) => {
    const ra = BUILTIN_ORDER.get(a) ?? (a.startsWith('bg:') ? 100 : 200);
    const rb = BUILTIN_ORDER.get(b) ?? (b.startsWith('bg:') ? 100 : 200);
    return ra - rb || a.localeCompare(b);
  });
  return sorted.slice(0, MAX_ENTRY_TAG_TOKENS).join('+');
}

export const canonicalEntryTag = (tag: string): EntryTag => serializeEntryTags(parseEntryTags(tag));

export const hasEntryTag = (tag: string | null | undefined, token: string): boolean => {
  if (!token) return !tag;
  if (!tag) return false;
  if (token === 'background') return parseEntryTags(tag).some((t) => t === 'background' || t.startsWith('bg:'));
  return parseEntryTags(tag).includes(token);
};

export const isEntryTag = (s: string): s is EntryTag => {
  if (s === '') return true;
  if (s.length > 120) return false;
  const parts = s.split('+');
  if (parts.length > MAX_ENTRY_TAG_TOKENS) return false;
  const seen = new Set<string>();
  for (const p of parts) {
    if (!p || seen.has(p) || !isEntryTagToken(p)) return false;
    seen.add(p);
  }
  return true;
};

export const backgroundIdOf = (tag: EntryTag): string | null => {
  for (const tok of parseEntryTags(tag)) {
    if (tok.startsWith('bg:')) return tok.slice(3);
  }
  return null;
};

/** '' for genderless Pokémon, otherwise the gender this entry tracks. */
export type EntryGender = '' | Gender;

export interface ListEntry {
  /** Gender-neutral variant key (never ends with ".g2": the gender lives in `gender`). */
  variantKey: string;
  gender: EntryGender;
  /** The target is the shiny version of the variant. */
  shiny: boolean;
  tag: EntryTag;
  /** Caught / owned. */
  done: boolean;
  note: string | null;
}

export interface ListSummary {
  id: string;
  name: string;
  description: string | null;
  visibility: ListVisibility;
  ownerId: string;
  ownerName: string;
  entryCount: number;
  doneCount: number;
  /** Entries still to catch whose tag the game does not allow yet (a Lucky Mew): left out of the progress. */
  waitingCount?: number;
  createdAt: string;
  updatedAt: string;
  shareToken: string | null;
  /** Include guaranteed pre-evolutions in "My hunts" and hunt/raid alerts for this collection. */
  alertPreEvolutions?: boolean;
  /** Made from a template that adds new releases by itself (its id and tags). */
  autoTemplate?: { id: string; tag: string };
  /** Friend's list only: shown in my "Friends' lists" (followed by default). */
  following?: boolean;
  /** Friends' collections: I pinned this one / its owner. */
  favorite?: boolean;
  ownerFavorite?: boolean;
}

/** A friend saying "I have this one" on a list entry. */
export interface ListOffer {
  userId: string;
  username: string;
}

export interface ListDetailEntry extends ListEntry {
  /** Last change (added, ticked, unticked), for sorting. */
  updatedAt?: string;
  /** Owner view: every friend who has it. Friend view: absent. */
  offers?: ListOffer[];
  /** Friend view: whether I said I have it. */
  offeredByMe?: boolean;
}

export type ListEventKind = 'created' | 'added' | 'removed' | 'caught' | 'uncaught' | 'renamed' | 'visibility' | 'offer';
export interface ListEventItem {
  variantKey: string;
  gender: EntryGender;
  shiny: boolean;
  tag: string;
}
export interface ListEvent {
  id: number;
  kind: ListEventKind;
  actorName: string | null;
  count: number;
  items: ListEventItem[];
  data?: Record<string, unknown> | null;
  at: string;
  undoneAt?: string | null;
  /** True when the viewer (collection owner) can reverse this operation from history. */
  undoable?: boolean;
}

export interface ListDetail extends ListSummary {
  entries: ListDetailEntry[];
}

/** Compact membership entry across the signed-in player's collections (for "already in list" badges). */
export interface MembershipEntry {
  listId: string;
  variantKey: string;
  gender: EntryGender;
  shiny: boolean;
  tag: EntryTag;
  done: boolean;
  alertPreEvolutions?: boolean;
}

/** A trade match between the player and a friend: one caught (or explicitly offered) what the other is missing. */
export interface TradeMatch {
  variantKey: string;
  gender: EntryGender;
  shiny: boolean;
  tag: EntryTag;
  /** The collection where this Pokémon is missing. */
  listId: string;
  listName: string;
  /** The collection where the other player already caught it (omitted when only an explicit offer). */
  sourceListId?: string;
  sourceListName?: string;
  /** True when explicitly marked "I have it". */
  offered?: boolean;
}

/** Aggregated trade matches for one friend in the global multi-friend trade view. */
export interface FriendTradeGroup {
  friend: PublicUser & { favorite?: boolean; lucky?: boolean };
  theyHaveForMe: TradeMatch[];
  iHaveForThem: TradeMatch[];
}

/** One regional Vivillon postcard pattern a trainer can send (quantity null = home region / unlimited). */
export interface UserPostcard {
  pattern: import('./vivillon.js').VivillonPattern;
  quantity: number | null;
}

/** A suggested trainer to add as a friend for Vivillon regional postcards. */
export interface PostcardFriendSuggestion {
  user: Pick<PublicUser, 'id' | 'username' | 'friendCode'>;
  postcards: UserPostcard[];
  matchedPatterns: import('./vivillon.js').VivillonPattern[];
  requestStatus: 'none' | 'outgoing' | 'incoming';
  requestId?: string;
}

export type PvpLeague = 'great' | 'ultra' | 'master';

/** Per-member custom PvP build stored inside a saved team (IVs, level, moveset, Shadow, Mega form). */
export interface PvpTeamSlot {
  key: string;
  shadow?: boolean;
  iv?: { atk: number; def: number; sta: number };
  level?: number;
  moves?: string[];
  mega?: string;
}

/** A player's saved team of up to 6 PvP Pokémon (GBL 3 or Show 6) for a given league. */
export interface PvpTeam {
  id: string;
  name: string;
  league: PvpLeague;
  members: string[];
  slots?: PvpTeamSlot[] | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 'account': changes made to your account by an admin; always sent, cannot be switched off. */
export type NotificationType = 'friend_request' | 'friend_accepted' | 'offer' | 'offer_caught' | 'raid' | 'spawn' | 'quest' | 'announcement' | 'account' | 'admin';
/** Pushed only once switched on (the inbox gets them anyway): staff alerts, which an admin turns on if they want. */
export const PUSH_OPT_IN: readonly NotificationType[] = ['admin'];
/** Whether this kind is pushed with these switches. */
export const pushWanted = (prefs: Partial<Record<NotificationType, boolean>> | undefined, type: NotificationType): boolean => prefs?.[type] ?? !PUSH_OPT_IN.includes(type);

export interface AppNotification {
  id: string;
  type: NotificationType;
  actor: { id: string; username: string } | null;
  list: { id: string; name: string } | null;
  /** offer / offer_caught: { count, variants } (grouped per friend and list) */
  data: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

/** Live events pushed to the open app (Server-Sent Events). */
export type LiveEvent =
  | { type: 'list'; listId: string; ownerId: string; deleted?: boolean }
  | { type: 'friends' }
  | { type: 'notification' }
  /** The banner everyone sees changed. */
  | { type: 'announcement' }
  /** The Pokédex dataset or manager overrides changed: open clients refresh their dataset copy. */
  | { type: 'dataset' };

export type Role = 'user' | 'manager' | 'admin';

export interface PublicUser {
  id: string;
  username: string;
  friendCode: string;
  role: Role;
  createdAt: string;
  /** Finished or skipped the welcome tour. */
  onboarded?: boolean;
  /** Set by an admin: every medal shows at its top. */
  medalsMaxed?: boolean;
  /** Last time an admin reset this account's achievements (devices drop the secret themes they kept). */
  medalsResetAt?: string;
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'declined';

export type PendingUser = {
  id: string;
  username: string;
  createdAt: string;
  medalsMaxed?: boolean;
};

export interface FriendRequest {
  id: string;
  from: PendingUser;
  to: PendingUser;
  status: FriendRequestStatus;
  createdAt: string;
}

export type EventTemplateKind = 'max' | 'community_day' | 'spotlight' | 'raid_day' | 'event';

export interface EventDetailMon {
  name: string;
  image: string;
  canBeShiny: boolean;
  newShiny?: boolean;
  debut?: boolean;
}

export interface EventBonusItem {
  text: string;
  image?: string;
  group?: string;
  paid?: boolean;
}

export interface EventMonGroup {
  label: string;
  mons: EventDetailMon[];
  /**
   * Local hours of this group on the event's day, when its page gives its own ("6:00 a.m. to 9:00 p.m., except
   * during 2:00 p.m. to 5:00 p.m.", or rotating GO Tour habitats "10:00–11:00" & "14:00–15:00"): 24-hour "HH:MM".
   */
  hours?: EventHours;
  /** True when restricted to ticket holders (e.g. GO Tour ticketed Incense Unown). */
  paid?: boolean;
}

export interface EventHours {
  from: string;
  to: string;
  except?: { from: string; to: string };
  /** Additional rotating windows on the same day (e.g. GO Tour habitats "10:00–11:00" & "14:00–15:00"). */
  extra?: { from: string; to: string }[];
}

/** One reward of a research task or page: its words ("Razz Berry ×5", "Lucario") and picture; `mon` for an encounter. */
export interface ResearchReward {
  label: string;
  image?: string;
  mon?: boolean;
}

/** One page of a Timed or Special Research. */
export interface ResearchStep {
  name: string;
  tasks: { task: string; reward: ResearchReward | null }[];
  rewards: ResearchReward[];
}

/** A Timed or Special Research of an event, step by step. */
export interface ResearchLine {
  title: string;
  text: string | null;
  steps: ResearchStep[];
}

export interface EventHighlight {
  kind: 'debut' | 'shiny' | 'background' | 'move' | 'super_max' | 'evolution' | 'info';
  title: string;
  text: string;
  mons?: EventDetailMon[];
  /** Special backgrounds (kind 'background'), each with its picture: the Pokémon are the ones that can carry them. */
  pictures?: { name: string; image: string }[];
}

export interface EventPaidOffer {
  title: string;
  price?: string;
  rewards: string[];
  bonuses: EventBonusItem[];
}

export interface EventMoveEntry {
  pokemon: string;
  move: string;
  mons: EventDetailMon[];
}

export interface RichGameEvent {
  eventID: string;
  name: string;
  eventType: string;
  heading: string;
  template: EventTemplateKind;
  link: string;
  image: string;
  start: string | null;
  end: string | null;
  /** Regional/in-person location label when the event is restricted to specific places (e.g. "Japan", "Chicago, USA"). */
  location?: string | null;
  summary: string | null;
  bonuses: EventBonusItem[];
  highlights: EventHighlight[];
  featured: EventDetailMon[];
  spawnGroups: EventMonGroup[];
  /** Incense-attracted Pokémon groups (e.g. GO Tour / GO Fest Unown & Legendary Incense spawns). */
  incenseGroups?: EventMonGroup[];
  raidGroups: EventMonGroup[];
  eggGroups: EventMonGroup[];
  research: EventDetailMon[];
  researchNote: string | null;
  /** Timed / Special Research told step by step (tasks and their rewards, then each page's rewards). */
  researchLines?: ResearchLine[];
  rocket: EventDetailMon[];
  newShinies: EventDetailMon[];
  moves: EventMoveEntry[];
  goPass?: { title: string; freeRewards: string[]; deluxeRewards: string[]; price?: string };
  ticket?: EventPaidOffer;
  graphicUrl?: string | null;
}
