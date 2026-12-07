/**
 * Pure model for Alcremie (#869 Charmilly)'s 63 forms (9 Creams × 7 Sweets).
 */
export type CreamId =
  | 'VANILLA_CREAM'
  | 'RUBY_CREAM'
  | 'MATCHA_CREAM'
  | 'MINT_CREAM'
  | 'LEMON_CREAM'
  | 'SALTED_CREAM'
  | 'RUBY_SWIRL'
  | 'CARAMEL_SWIRL'
  | 'RAINBOW_SWIRL';

export type SweetId = 'STRAWBERRY' | 'BERRY' | 'LOVE' | 'STAR' | 'CLOVER' | 'FLOWER' | 'RIBBON';

export interface CreamDef {
  id: CreamId;
  slug: string;
  en: string;
  enShort: string;
  fr: string;
  frShort: string;
  /** CSS gradient for the cream swirl swatch. */
  swatch: string;
  /** Soft radial tint behind the preview sprite. */
  glow: string;
}

export interface SweetDef {
  id: SweetId;
  slug: string;
  en: string;
  enShort: string;
  fr: string;
  frShort: string;
  accent: string;
}

const POKEAPI_HOME = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/';

/** Ordered identically to the classic 9×7 Pokédex table. */
export const ALCREMIE_CREAMS: readonly CreamDef[] = [
  { id: 'VANILLA_CREAM', slug: 'vanilla-cream', en: 'Vanilla Cream', enShort: 'Vanilla', fr: 'Lait Vanille', frShort: 'Vanille', swatch: 'linear-gradient(135deg, #fffdf4 0%, #f5e8c8 100%)', glow: 'rgb(245 228 184 / 0.42)' },
  { id: 'RUBY_CREAM', slug: 'ruby-cream', en: 'Ruby Cream', enShort: 'Ruby', fr: 'Lait Ruby', frShort: 'Ruby', swatch: 'linear-gradient(135deg, #ffe7f1 0%, #f2acc8 100%)', glow: 'rgb(244 174 203 / 0.36)' },
  { id: 'MATCHA_CREAM', slug: 'matcha-cream', en: 'Matcha Cream', enShort: 'Matcha', fr: 'Lait Matcha', frShort: 'Matcha', swatch: 'linear-gradient(135deg, #f0f8e0 0%, #bcd992 100%)', glow: 'rgb(188 217 146 / 0.36)' },
  { id: 'MINT_CREAM', slug: 'mint-cream', en: 'Mint Cream', enShort: 'Mint', fr: 'Lait Menthe', frShort: 'Menthe', swatch: 'linear-gradient(135deg, #e5faf9 0%, #9cd8dd 100%)', glow: 'rgb(156 216 221 / 0.36)' },
  { id: 'LEMON_CREAM', slug: 'lemon-cream', en: 'Lemon Cream', enShort: 'Lemon', fr: 'Lait Citron', frShort: 'Citron', swatch: 'linear-gradient(135deg, #fffbe0 0%, #f3dc76 100%)', glow: 'rgb(243 220 118 / 0.38)' },
  { id: 'SALTED_CREAM', slug: 'salted-cream', en: 'Salted Cream', enShort: 'Salted', fr: 'Lait Salé', frShort: 'Salé', swatch: 'linear-gradient(135deg, #ffffff 0%, #d2d9e8 100%)', glow: 'rgb(203 213 229 / 0.4)' },
  { id: 'RUBY_SWIRL', slug: 'ruby-swirl', en: 'Ruby Swirl', enShort: 'Ruby Swirl', fr: 'Mélange Ruby', frShort: 'Mél. Ruby', swatch: 'linear-gradient(135deg, #fff6e3 0% 30%, #f5b3ce 30% 66%, #f0deb8 66% 100%)', glow: 'rgb(245 186 210 / 0.38)' },
  { id: 'CARAMEL_SWIRL', slug: 'caramel-swirl', en: 'Caramel Swirl', enShort: 'Caramel', fr: 'Mélange Caramel', frShort: 'Caramel', swatch: 'linear-gradient(135deg, #fff6df 0% 30%, #e5b77c 30% 66%, #f1dfc0 66% 100%)', glow: 'rgb(229 183 124 / 0.38)' },
  { id: 'RAINBOW_SWIRL', slug: 'rainbow-swirl', en: 'Rainbow Swirl', enShort: 'Rainbow', fr: 'Mélange Tricolore', frShort: 'Tricolore', swatch: 'linear-gradient(135deg, #fde68a 0%, #f9a8d4 42%, #bae6fd 78%, #d9f99d 100%)', glow: 'rgb(249 168 212 / 0.34)' },
];

export const ALCREMIE_SWEETS: readonly SweetDef[] = [
  { id: 'STRAWBERRY', slug: 'strawberry-sweet', en: 'Strawberry Sweet', enShort: 'Strawberry', fr: 'Fraise en Sucre', frShort: 'Fraise', accent: '#ef4444' },
  { id: 'BERRY', slug: 'berry-sweet', en: 'Berry Sweet', enShort: 'Berry', fr: 'Baie en Sucre', frShort: 'Baie', accent: '#2563eb' },
  { id: 'LOVE', slug: 'love-sweet', en: 'Love Sweet', enShort: 'Love', fr: 'Cœur en Sucre', frShort: 'Cœur', accent: '#ec4899' },
  { id: 'STAR', slug: 'star-sweet', en: 'Star Sweet', enShort: 'Star', fr: 'Étoile en Sucre', frShort: 'Étoile', accent: '#eab308' },
  { id: 'CLOVER', slug: 'clover-sweet', en: 'Clover Sweet', enShort: 'Clover', fr: 'Trèfle en Sucre', frShort: 'Trèfle', accent: '#16a34a' },
  { id: 'FLOWER', slug: 'flower-sweet', en: 'Flower Sweet', enShort: 'Flower', fr: 'Fleur en Sucre', frShort: 'Fleur', accent: '#f97316' },
  { id: 'RIBBON', slug: 'ribbon-sweet', en: 'Ribbon Sweet', enShort: 'Ribbon', fr: 'Ruban en Sucre', frShort: 'Ruban', accent: '#9333ea' },
];

export const CREAM_BY_ID = new Map<CreamId, CreamDef>(ALCREMIE_CREAMS.map((c) => [c.id, c]));
export const SWEET_BY_ID = new Map<SweetId, SweetDef>(ALCREMIE_SWEETS.map((s) => [s.id, s]));

export function isCreamId(v: string | null | undefined): v is CreamId {
  return !!v && CREAM_BY_ID.has(v as CreamId);
}

export function isSweetId(v: string | null | undefined): v is SweetId {
  return !!v && SWEET_BY_ID.has(v as SweetId);
}

/** Variant key matching `packages/data/src/build.ts` (`869` is Vanilla Cream + Strawberry Sweet). */
export function alcremieVariantKey(cream: CreamId, sweet: SweetId): string {
  if (cream === 'VANILLA_CREAM' && sweet === 'STRAWBERRY') return '869';
  return `869.f${cream}_${sweet}`;
}

/** Fallback PokeAPI HOME sprite URL if an older local dataset snapshot lacks the generated form entries. */
export function alcremieFallbackUrl(cream: CreamId, sweet: SweetId, shiny: boolean): string {
  const dir = shiny ? 'shiny/' : '';
  if (cream === 'VANILLA_CREAM' && sweet === 'STRAWBERRY') return `${POKEAPI_HOME}${dir}869.png`;
  const c = CREAM_BY_ID.get(cream)!;
  const s = SWEET_BY_ID.get(sweet)!;
  return `${POKEAPI_HOME}${dir}869-${c.slug}-${s.slug}.png`;
}
