/**
 * Pokémon cries: base species cries plus verified distinct cries for Mega Evolutions, Primal Reversions,
 * and alternate forms whose in-game cry actually differs from the base species.
 * Audio comes from Pokémon Showdown's MP3 archive (iOS-friendly) with fallback to the base cry / PokeAPI OGG.
 */
import type { Species, Variant } from '@mydexpogo/shared';

/** Showdown's id of a species ("Mr. Mime" -> "mrmime", "Nidoran♀" -> "nidoranf", "Flabébé" -> "flabebe"). */
export const showdownId = (english: string): string =>
  english
    .replace('♀', 'f')
    .replace('♂', 'm')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Exact Showdown cry suffixes for non-Mega forms whose in-game cry genuinely differs from the base species,
 * verified against `https://play.pokemonshowdown.com/audio/cries/`.
 * Keyed by `${dex}:${FORM_UPPER}` so forms sharing the base cry never show a redundant cry button.
 */
const FORM_CRY_SUFFIX: Record<string, string> = {
  '79:GALARIAN': 'galar',
  '79:GALAR': 'galar',
  '492:SKY': 'sky',
  '641:THERIAN': 'therian',
  '642:THERIAN': 'therian',
  '645:THERIAN': 'therian',
  '646:BLACK': 'black',
  '646:WHITE': 'white',
  '670:ETERNAL': 'eternal',
  '710:SUPER': 'super',
  '711:SUPER': 'super',
  '718:TEN_PERCENT': '10',
  '718:COMPLETE_TEN_PERCENT': '10',
  '718:COMPLETE': 'complete',
  '720:UNBOUND': 'unbound',
  '741:POMPOM': 'pompom',
  '741:PAU': 'pau',
  '741:SENSU': 'sensu',
  '745:MIDNIGHT': 'midnight',
  '745:DUSK': 'dusk',
  '746:SCHOOL': 'school',
  '800:DUSK_MANE': 'duskmane',
  '800:DAWN_WINGS': 'dawnwings',
  '800:ULTRA': 'ultra',
  '845:GULPING': 'gulping',
  '845:GORGING': 'gorging',
  '849:LOW_KEY': 'lowkey',
  '875:NOICE': 'noice',
  '876:FEMALE': 'f',
  '877:HANGRY': 'hangry',
  '888:CROWNED_SWORD': 'crowned',
  '889:CROWNED_SHIELD': 'crowned',
  '890:ETERNAMAX': 'eternamax',
  '892:RAPID_STRIKE': 'rapidstrike',
  '898:ICE_RIDER': 'ice',
  '898:SHADOW_RIDER': 'shadow',
  '905:THERIAN': 'therian',
  '916:FEMALE': 'f',
  '925:FAMILY_OF_FOUR': 'four',
  '964:HERO': 'hero',
  '978:DROOPY': 'droopy',
  '978:STRETCHY': 'stretchy',
  '999:ROAMING': 'roaming',
};

/** Mega forms that do not yet have a dedicated MP3 in Showdown's cry archive. */
const UNHOSTED_MEGA_CRIES = new Set([718]);

/** All 32 species with official Pokémon HOME Gigantamax cries bundled under `/sounds/gmax/<dex>.mp3`. */
const GMAX_CRY_DEXES = new Set([
  3, 6, 9, 12, 25, 52, 68, 94, 99, 131, 133, 143, 569, 809,
  812, 815, 818, 823, 826, 834, 839, 841, 842, 844, 849, 851, 858, 861, 869, 879, 884, 892,
]);

/**
 * Returns the cry identifier for a variant when its in-game cry genuinely differs from the base species:
 * - Showdown cry stem (e.g. `"charizard-megax"`, `"kyogre-primal"`, `"shaymin-sky"`, `"eternatus-eternamax"`), or
 * - Local MP3 path (e.g. `"/sounds/gmax/6.mp3"`) for official Pokémon HOME Gigantamax cries, or
 * - `null` when it shares the base species cry (including regular Dynamax forms).
 */
export function variantCryId(
  species: Pick<Species, 'dex' | 'name'>,
  variant: Pick<Variant, 'kind' | 'form'> & { label?: Variant['label'] },
): string | null {
  const form = variant.form?.toUpperCase() ?? '';
  const base = showdownId(species.name.en);

  if (variant.kind === 'mega') {
    if (UNHOSTED_MEGA_CRIES.has(species.dex)) return null;
    if (form === 'PRIMAL') return `${base}-primal`;
    if (form === 'MEGA_X') return `${base}-megax`;
    if (form === 'MEGA_Y') return `${base}-megay`;
    if (form === 'MEGA_Z') return `${base}-megaz`;
    return `${base}-mega`;
  }

  if (variant.kind === 'gmax') {
    if (form === 'ETERNAMAX') return `${base}-eternamax`;
    if (species.dex === 892) {
      const hint = `${form} ${variant.label?.en ?? ''} ${variant.label?.fr ?? ''}`.toLowerCase();
      if (/rapid|mille\s*poings/.test(hint)) return '/sounds/gmax/892-rapid.mp3';
      if (/single|poing\s*final/.test(hint)) return '/sounds/gmax/892.mp3';
      if (form === 'BREAD_DOUGH_MODE_2') return '/sounds/gmax/892-rapid.mp3';
      return '/sounds/gmax/892.mp3';
    }
    return GMAX_CRY_DEXES.has(species.dex) ? `/sounds/gmax/${species.dex}.mp3` : null;
  }

  if (!form) return null;
  const suffix = FORM_CRY_SUFFIX[`${species.dex}:${form}`];
  return suffix ? `${base}-${suffix}` : null;
}

/**
 * True when a species has no `base` variant and multiple `form` variants with distinct cries
 * (e.g. Oricorio, Urshifu, Lycanroc, Toxtricity, Indeedee, Forces of Nature, Kyurem, Zygarde, Maushold, Tatsugiri).
 * Species pages omit the ambiguous header cry button and show each form's cry directly underneath its card instead.
 */
export function hasPerFormCriesOnly(
  species: Pick<Species, 'dex' | 'name'>,
  variants: ReadonlyArray<Pick<Variant, 'kind' | 'form'> & { label?: Variant['label'] }>,
): boolean {
  if (variants.some((v) => v.kind === 'base')) return false;
  const forms = variants.filter((v) => v.kind === 'form');
  if (new Set(forms.map((v) => v.form ?? '')).size < 2) return false;
  return forms.some((v) => variantCryId(species, v) !== null);
}

/** One player for the whole app: a new cry stops the one playing instead of piling up. */
let activeAudio: HTMLAudioElement | null = null;
let activeNotify: ((playing: boolean) => void) | null = null;

/** Stops any currently playing Pokémon cry immediately. */
export function stopPokemonCry() {
  if (!activeAudio) return;
  const a = activeAudio;
  const notify = activeNotify;
  activeAudio = null;
  activeNotify = null;
  a.pause();
  notify?.(false);
}

/**
 * Plays a Pokémon's cry (base species or distinct Mega/form cry).
 * Tries Showdown's form MP3 -> Showdown's base MP3 (if form 404s) -> PokeAPI latest OGG.
 */
export function playPokemonCry({
  dex,
  english,
  cryId,
  onState,
}: {
  dex: number;
  english: string;
  cryId?: string | null;
  onState?: (playing: boolean) => void;
}) {
  stopPokemonCry();
  const baseId = showdownId(english);
  const sources = [
    ...(cryId ? [cryId.startsWith('/') ? cryId : `https://play.pokemonshowdown.com/audio/cries/${cryId}.mp3`] : []),
    `https://play.pokemonshowdown.com/audio/cries/${baseId}.mp3`,
    `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/${dex}.ogg`,
  ];

  let idx = 0;
  let switching = false;
  const audio = new Audio(sources[0]!);
  audio.preload = 'auto';
  audio.volume = 0.6;
  activeAudio = audio;
  activeNotify = onState ?? null;
  onState?.(true);

  const done = () => {
    if (activeAudio === audio) {
      activeAudio = null;
      activeNotify = null;
      onState?.(false);
    }
  };

  const tryNext = (err?: unknown) => {
    if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'AbortError') return done();
    if (activeAudio !== audio || idx + 1 >= sources.length) return done();
    idx++;
    switching = true;
    audio.src = sources[idx]!;
    void audio.play().catch(() => {
      switching = false;
      tryNext();
    });
  };

  audio.onplaying = () => { switching = false; };
  audio.onended = () => { switching = false; done(); };
  audio.onpause = () => { if (!switching) done(); };
  audio.onerror = () => tryNext();
  void audio.play().catch((err) => tryNext(err));
}
