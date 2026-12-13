import type { Variant } from '@mydexpogo/shared';

/**
 * Names & official Pokémon GO sprites for the battle forms of Pokémon whose form changes in battle
 * (Mimikyu, Cramorant, Aegislash, Morpeko, Minior): the lasting state shown under a fighter in the arena,
 * live form sprite swapping, and what each change means for floating tags, the timeline and the turn log.
 * Form ids are the engine's (PvPoke's gamemaster ids).
 */
type Lang = 'fr' | 'en';

export type FormTone = 'guard' | 'broken' | 'armed' | 'attack' | 'neutral';

export interface FormState {
  label: string;
  tone: FormTone;
}

const STATES: Record<string, { fr: string; en: string; tone: FormTone }> = {
  mimikyu: { fr: 'Déguisement intact', en: 'Disguise up', tone: 'guard' },
  mimikyu_busted: { fr: 'Déguisement brisé', en: 'Disguise busted', tone: 'broken' },
  cramorant_gulping: { fr: 'Embrochet en bouche', en: 'Arrokuda in mouth', tone: 'armed' },
  cramorant_gorging: { fr: 'Pikachu en bouche', en: 'Pikachu in mouth', tone: 'armed' },
  aegislash_shield: { fr: 'Forme Parade', en: 'Shield Forme', tone: 'guard' },
  aegislash_blade: { fr: 'Forme Assaut', en: 'Blade Forme', tone: 'attack' },
  morpeko_full_belly: { fr: 'Mode Rassasié', en: 'Full Belly Mode', tone: 'neutral' },
  morpeko_hangry: { fr: 'Mode Affamé', en: 'Hangry Mode', tone: 'attack' },
  minior_meteor: { fr: 'Forme Météore', en: 'Meteor Form', tone: 'guard' },
  minior_core: { fr: 'Forme Noyau', en: 'Core Form', tone: 'attack' },
};

/** Official PokeMiners / Pokémon GO image filenames (relative to `ds.assetBase`) for each in-battle form. */
const FORM_IMG: Record<string, string> = {
  aegislash_shield: 'pm681.fSHIELD.icon.png',
  aegislash_blade: 'pm681.fBLADE.icon.png',
  mimikyu: 'pm778.fDISGUISED.icon.png',
  mimikyu_busted: 'pm778.fBUSTED.icon.png',
  cramorant: 'pm845.icon.png',
  cramorant_gulping: 'pm845.fGULPING.icon.png',
  cramorant_gorging: 'pm845.fGORGING.icon.png',
  morpeko_full_belly: 'pm877.fFULL_BELLY.icon.png',
  morpeko_hangry: 'pm877.fHANGRY.icon.png',
  minior_meteor: 'pm774.fMETEOR.icon.png',
};

/**
 * Returns a `Variant` pointing to the fighter's current live battle form sprite (e.g. Aegislash Blade,
 * Morpeko Hangry, Mimikyu Busted, Cramorant Gulping/Gorging, Minior Meteor).
 * For `minior_core`, keeps `base` so the player's chosen core color is revealed when Shields Down triggers!
 */
export function battleFormVariant(base: Variant | undefined, form: string | undefined): Variant | undefined {
  if (!base || !form) return base;
  const img = FORM_IMG[form];
  if (!img || base.img === img) return base;
  return { ...base, img, shinyImg: undefined };
}

/** All alternate battle-form filenames a fighter may morph into during combat (used to preload sprites cleanly). */
export function battleFormImageFiles(forms: Record<string, unknown> | undefined): string[] {
  if (!forms) return [];
  const out: string[] = [];
  for (const id of Object.keys(forms)) {
    const img = FORM_IMG[id];
    if (img) out.push(img);
  }
  return out;
}

/** The lasting state of a form-changing Pokémon (null for other Pokémon, and for Cramorant with nothing to spit). */
export function formState(form: string | undefined, lang: Lang): FormState | null {
  const s = form ? STATES[form] : undefined;
  return s ? { label: s[lang], tone: s.tone } : null;
}

/** Whether `form` still has its Disguise (a shield then keeps it for later). */
export function hasDisguise(form: string | undefined): boolean {
  return form === 'mimikyu';
}

/** What a form change means, e.g. "Forme Assaut" or "Dégobage : Embrochet (−17)". */
export function formChangeText(from: string, to: string, lang: Lang, damage?: number): string {
  const fr = lang === 'fr';
  const hit = damage ? ` (−${damage})` : '';
  if (to === 'mimikyu_busted') return fr ? 'Déguisement brisé' : 'Disguise busted';
  if (from === 'cramorant' && to === 'cramorant_gulping') return fr ? 'Gobe un Embrochet' : 'Catches an Arrokuda';
  if (from === 'cramorant' && to === 'cramorant_gorging') return fr ? 'Gobe un Pikachu' : 'Catches a Pikachu';
  if (from === 'cramorant_gulping' && to === 'cramorant') return (fr ? 'Dégobage : Embrochet' : 'Gulp Missile: Arrokuda') + hit;
  if (from === 'cramorant_gorging' && to === 'cramorant') return (fr ? 'Dégobage : Pikachu' : 'Gulp Missile: Pikachu') + hit;
  if (to === 'minior_core') return fr ? 'Carapace brisée : Forme Noyau' : 'Shell broken: Core Form';
  const s = STATES[to];
  if (s) return s[lang];
  return fr ? 'Changement de forme' : 'Form change';
}
