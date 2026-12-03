/**
 * Official Pokémon GO bonus icon resolution for both EventSheet cards and exported PNG/PDF infographics.
 * Keeps LeekDuck's bonus icon when available, and falls back to crisp local official Pokémon GO icons
 * whenever an event bonus has no image (e.g. Spotlight Hour Evolution XP / Stardust, GO Transporter Energy).
 */
export function fallbackBonusIcon(text: string): string | null {
  const t = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/\b(?:transporter|transporteur|transpondeur|pokemon\s*home)\b/.test(t)) return '/icons/transporter-icon.png';
  if (/\b(?:stardust|poussieres?\s*(?:d['’]?\s*)?etoiles?)\b/.test(t)) return '/icons/stardust-icon.png';
  if (/\b(?:xp|px)\b/.test(t)) return '/icons/xp-icon.png';
  if (/\bmega[-\s]?(?:energy|energie|evolve|evolution)\b/.test(t)) return '/icons/mega-icon.png';
  if (/\b(?:candy\s*xl|xl\s*candy|bonbons?\s*l)\b/.test(t)) return '/icons/candy-xl-icon.png';
  if (/\b(?:rare\s*cand(?:y|ies)|super\s*bonbons?)\b/.test(t)) return '/icons/rare-candy-icon.png';
  if (/\b(?:cand(?:y|ies)|bonbons?)\b/.test(t)) return '/icons/candy-icon.png';
  if (/\b(?:hatch|eclosion|egg|oeuf|incubat)/.test(t)) return '/icons/egg-icon.png';
  if (/\b(?:team\s*go\s*rocket|rocket)\b/.test(t)) return '/icons/team-rocket.png';
  return null;
}

const GENERIC_ICON_RE = /(?:^|\/)(?:default|generic|bonus)(?:\.[a-z]+)?$/i;

/** Returns the best icon URL for an event bonus (explicit image unless missing/generic, else inferred local icon). */
export function resolveBonusIcon(image: string | null | undefined, text: string): string | null {
  const trimmed = image?.trim() || null;
  const fallback = fallbackBonusIcon(text);
  if (trimmed && (!fallback || !GENERIC_ICON_RE.test(trimmed))) return trimmed;
  return fallback ?? trimmed;
}
