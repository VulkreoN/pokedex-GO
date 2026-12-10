/**
 * Names for the battle forms of the Pokémon whose form changes in a battle (Mimikyu, Cramorant, Aegislash, Morpeko,
 * Minior): the lasting state shown under a fighter in the arena, and what each change means for the floating tags,
 * the timeline and the turn log. Form ids are the engine's (PvPoke's gamemaster ids).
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
