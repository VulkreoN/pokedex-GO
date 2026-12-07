/**
 * Renders any FR/EN phrase in the self-hosted Ruins of Alph `Unown.ttf` typeface (`A–Z`, `a–z`, `!`, `?`).
 * Strips French diacritics (`É→E`, `Œ→OE`, …) so accented words stay 100% in genuine Unown glyphs,
 * while `@font-face` `unicode-range` prevents missing-glyph boxes on spaces, digits, dashes or punctuation.
 */
export function toUnownString(raw: string): string {
  return raw
    .replace(/œ/gi, 'OE')
    .replace(/æ/gi, 'AE')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function UnownText({
  text,
  size = 18,
  className = '',
  decorative = false,
}: {
  text: string;
  size?: number;
  className?: string;
  decorative?: boolean;
}) {
  const normalized = toUnownString(text);
  return (
    <span
      className={`font-unown inline-block leading-[1.2] tracking-[0.06em] select-none ${className}`}
      style={{ fontSize: `${size}px` }}
      aria-label={decorative ? undefined : text}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {normalized}
    </span>
  );
}
