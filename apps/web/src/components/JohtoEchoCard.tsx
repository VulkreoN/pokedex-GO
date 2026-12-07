/**
 * Edo-era lore plaques ("Ema" / "Emaki" scrolls) shown on key Johto species pages strictly when the
 * secret Johto Legends (`hooh`) theme is active:
 *  - #243 Raikou / #244 Entei / #245 Suicune <-> #135 Jolteon / #136 Flareon / #134 Vaporeon (Burned Tower -150 yrs)
 *  - #250 Ho-Oh <-> #249 Lugia (Twin Towers of Ecruteak: Bell Tower & former Brass Tower)
 *  - #251 Celebi (Ilex Forest Shrine of Time & GS Ball nod)
 *  - #133 Eevee, #196 Espeon (陽 Sun / Ho-Oh), #197 Umbreon (陰 Moon / Lugia) — Ecruteak Kimono Girls
 *  - #201 Unown — Ruins of Alph stone rubbing linking glyphs to the Twin Towers
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { imageUrl, type DatasetIndex } from '../lib/dataset.js';
import { playSuzu } from '../lib/feedback.js';
import { localized, useLang } from '../lib/i18n.js';
import { useTeam, type JohtoGuardian } from '../lib/team.js';
import { UnownText } from './UnownGlyphs.js';

type Bilingual = { fr: string; en: string };

interface EchoPair {
  kind: 'beast' | 'martyr' | 'tower' | 'kimono_twin';
  guardian: JohtoGuardian;
  companionDex: number;
  companionIcon?: string;
  kanji: string;
  daisen: string;
  actIndex?: 0 | 1 | 2;
  accent: string;
  title: Bilingual;
  subtitle: Bilingual;
  hiddenHint: Bilingual;
  verse: Bilingual;
  revealedVerse: Bilingual;
}

const ECHO_PAIRS: Record<number, EchoPair> = {
  243: {
    kind: 'beast',
    guardian: 'raikou',
    companionDex: 135,
    kanji: '雷',
    daisen: '焼塔・壱',
    actIndex: 0,
    accent: '#eab308',
    title: { fr: 'Nuit de la Tour de Cuivre', en: 'Night of the Brass Tower' },
    subtitle: { fr: 'Chronique d’il y a 150 ans — Acte I, la Foudre', en: 'Chronicle of 150 years past — Act I, Lightning' },
    hiddenHint: { fr: 'Éveiller l’ombre d’encre', en: 'Awaken the ink shadow' },
    verse: {
      fr: 'Un premier éclair fendit le toit de cuivre. Sous la pluie d’or, une silhouette hérissée refusa de fuir.',
      en: 'A single bolt split the brass roof. Beneath sparks of gold, a bristled shadow refused to flee.',
    },
    revealedVerse: {
      fr: 'De l’éclat de Voltali naquit le rugissement du tonnerre : Raikou, gardien des nuées d’orage.',
      en: 'From Jolteon’s spark was born the roar of thunder: Raikou, bearer of the stormcloud.',
    },
  },
  244: {
    kind: 'beast',
    guardian: 'entei',
    companionDex: 136,
    kanji: '炎',
    daisen: '焼塔・弐',
    actIndex: 1,
    accent: '#dc3b26',
    title: { fr: 'Nuit de la Tour de Cuivre', en: 'Night of the Brass Tower' },
    subtitle: { fr: 'Chronique d’il y a 150 ans — Acte II, le Brasier', en: 'Chronicle of 150 years past — Act II, the Blaze' },
    hiddenHint: { fr: 'Éveiller l’ombre d’encre', en: 'Awaken the ink shadow' },
    verse: {
      fr: 'Trois jours durant, les flammes dévorèrent le bois sacré. Dans les braises veillait une crinière ardente.',
      en: 'For three days flames devoured the sacred timber. Within the embers kept watch a fiery mane.',
    },
    revealedVerse: {
      fr: 'Des cendres de Pyroli rugit la flamme réparée à l’or : Entei, fils du Feu Sacré.',
      en: 'From Flareon’s ashes roared the gold-mended flame: Entei, child of Sacred Fire.',
    },
  },
  245: {
    kind: 'beast',
    guardian: 'suicune',
    companionDex: 134,
    kanji: '水',
    daisen: '焼塔・参',
    actIndex: 2,
    accent: '#2aa4db',
    title: { fr: 'Nuit de la Tour de Cuivre', en: 'Night of the Brass Tower' },
    subtitle: { fr: 'Chronique d’il y a 150 ans — Acte III, l’Averse', en: 'Chronicle of 150 years past — Act III, the Downpour' },
    hiddenHint: { fr: 'Éveiller l’ombre d’encre', en: 'Awaken the ink shadow' },
    verse: {
      fr: 'Soudain, une averse glacée éteignit le bûcher. Dans la vapeur bleutée se reflétait une nageoire limpide.',
      en: 'At last a sudden downpour quelled the pyre. In the pale mist shimmered a translucent fin.',
    },
    revealedVerse: {
      fr: 'Du dernier souffle d’Aquali s’éleva le vent du Nord : Suicune, purificateur des eaux.',
      en: 'From Vaporeon’s final breath rose the North Wind: Suicune, purifier of waters.',
    },
  },
  135: {
    kind: 'martyr',
    guardian: 'raikou',
    companionDex: 243,
    companionIcon: '/icons/team-raikou.png',
    kanji: '雷',
    daisen: '雷獣の影',
    actIndex: 0,
    accent: '#eab308',
    title: { fr: 'Cendres de Rosalia', en: 'Ashes of Ecruteak' },
    subtitle: { fr: 'Écho d’une autre vie — Danse de la Foudre', en: 'Echo of another life — Dance of Thunder' },
    hiddenHint: { fr: 'Révéler l’écho légendaire', en: 'Reveal the legendary echo' },
    verse: {
      fr: 'Les anciens murmurent que lorsque le tonnerre gronde sur Rosalia, le pelage de Voltali répond à un fauve invisible.',
      en: 'Elders whisper that when thunder rolls over Ecruteak, Jolteon’s coat answers an unseen beast.',
    },
    revealedVerse: {
      fr: 'Sous les ailes arc-en-ciel de Ho-Oh, la foudre tombée renaquit sous le sceau de Raikou.',
      en: 'Beneath Ho-Oh’s rainbow wings, the fallen spark awoke beneath the seal of Raikou.',
    },
  },
  136: {
    kind: 'martyr',
    guardian: 'entei',
    companionDex: 244,
    companionIcon: '/icons/team-entei.png',
    kanji: '炎',
    daisen: '炎帝の影',
    actIndex: 1,
    accent: '#dc3b26',
    title: { fr: 'Cendres de Rosalia', en: 'Ashes of Ecruteak' },
    subtitle: { fr: 'Écho d’une autre vie — Danse du Brasier', en: 'Echo of another life — Dance of Embers' },
    hiddenHint: { fr: 'Révéler l’écho légendaire', en: 'Reveal the legendary echo' },
    verse: {
      fr: 'Devant la Tour Cendrée, la flamme de Pyroli crépite d’un éclat plus grave, comme le souvenir d’un incendie oublié.',
      en: 'Before the Burned Tower, Flareon’s ember crackles deeper, like the memory of a forgotten blaze.',
    },
    revealedVerse: {
      fr: 'Ranimée par la plume d’or de Ho-Oh, la braise fidèle devint le rugissement d’Entei.',
      en: 'Rekindled by Ho-Oh’s golden plume, the faithful ember became the roar of Entei.',
    },
  },
  134: {
    kind: 'martyr',
    guardian: 'suicune',
    companionDex: 245,
    companionIcon: '/icons/team-suicune.png',
    kanji: '水',
    daisen: '北風の影',
    actIndex: 2,
    accent: '#2aa4db',
    title: { fr: 'Cendres de Rosalia', en: 'Ashes of Ecruteak' },
    subtitle: { fr: 'Écho d’une autre vie — Danse de la Pluie', en: 'Echo of another life — Dance of Rain' },
    hiddenHint: { fr: 'Révéler l’écho légendaire', en: 'Reveal the legendary echo' },
    verse: {
      fr: 'Quand Aquali se fond dans l’eau claire des bassins de Rosalia, l’onde prend parfois la teinte d’une aurore boréale.',
      en: 'When Vaporeon melts into Ecruteak’s still pools, the ripples sometimes glow like the northern lights.',
    },
    revealedVerse: {
      fr: 'Bénie par l’averse qui sauva la ville, l’âme d’eau pure s’élança sous les traits de Suicune.',
      en: 'Blessed by the rain that spared the town, the soul of pure water bounded forth as Suicune.',
    },
  },
  250: {
    kind: 'tower',
    guardian: 'hooh',
    companionDex: 249,
    companionIcon: '/icons/team-lugia.png',
    kanji: '鳳',
    daisen: '双塔・東',
    accent: '#c9962b',
    title: { fr: 'Les Tours Jumelles de Rosalia', en: 'Twin Towers of Ecruteak' },
    subtitle: { fr: 'Tour Carillon (Est) — Miroir d’Or et d’Argent', en: 'Bell Tower (East) — Mirror of Gold & Silver' },
    hiddenHint: { fr: 'Contempler la Tour Ouest', en: 'Gaze at the West Tower' },
    verse: {
      fr: 'Autrefois, deux pagodes veillaient sur Rosalia : à l’est l’oiseau du soleil, à l’ouest le gardien des marées.',
      en: 'Long ago, twin pagodas watched over Ecruteak: eastward the bird of dawn, westward the keeper of tides.',
    },
    revealedVerse: {
      fr: 'Lorsque la Tour de Cuivre brûla, Lugia gagna les Tourb’Îles et Ho-Oh insuffla la vie aux trois Fauves.',
      en: 'When the Brass Tower burned, Lugia withdrew to the Whirl Islands while Ho-Oh revived the three Beasts.',
    },
  },
  249: {
    kind: 'tower',
    guardian: 'lugia',
    companionDex: 250,
    companionIcon: '/icons/team-hooh.png',
    kanji: '海',
    daisen: '双塔・西',
    accent: '#94a3b8',
    title: { fr: 'L’Exil de la Tour de Cuivre', en: 'Exile of the Brass Tower' },
    subtitle: { fr: 'Tourb’Îles — Ancien perchoir de l’Ouest', en: 'Whirl Islands — Former Perch of the West' },
    hiddenHint: { fr: 'Contempler la Tour Est', en: 'Gaze at the East Tower' },
    verse: {
      fr: 'Avant les abysses d’argent, les ailes de Lugia reposaient sur la Tour de Cuivre, aujourd’hui nommée Tour Cendrée.',
      en: 'Before the silver abyss, Lugia’s wings rested atop the Brass Tower, now known as the Burned Tower.',
    },
    revealedVerse: {
      fr: 'Au son du Glas Tempête et de la Cloche Claire, l’océan d’argent répond encore à l’aube d’or de Ho-Oh.',
      en: 'When Tidal Bell and Clear Bell ring together, the silver sea still answers Ho-Oh’s golden dawn.',
    },
  },
  196: {
    kind: 'kimono_twin',
    guardian: 'hooh',
    companionDex: 250,
    companionIcon: '/icons/team-hooh.png',
    kanji: '陽',
    daisen: '舞妓・陽',
    accent: '#d98a3c',
    title: { fr: 'Danseuses Kimono de Rosalia', en: 'Kimono Girls of Ecruteak' },
    subtitle: { fr: 'Rite de l’Aube — Cloche Claire', en: 'Rite of Dawn — Clear Bell' },
    hiddenHint: { fr: 'Écouter le carillon d’or', en: 'Hear the golden chime' },
    verse: {
      fr: 'Au Théâtre de Rosalia, Mentali guide la danse du jour qui appelle la lumière au sommet de la Tour Carillon.',
      en: 'At the Ecruteak Dance Theater, Espeon leads the morning dance that beckons dawn to the Bell Tower.',
    },
    revealedVerse: {
      fr: 'Face à son jumeau Noctali, le joyau de Mentali reflète les sept plumes de Ho-Oh.',
      en: 'Across from twin Umbreon, Espeon’s jewel mirrors the seven feathers of Ho-Oh.',
    },
  },
  197: {
    kind: 'kimono_twin',
    guardian: 'lugia',
    companionDex: 249,
    companionIcon: '/icons/team-lugia.png',
    kanji: '陰',
    daisen: '舞妓・陰',
    accent: '#94a3b8',
    title: { fr: 'Danseuses Kimono de Rosalia', en: 'Kimono Girls of Ecruteak' },
    subtitle: { fr: 'Rite de la Lune — Glas Tempête', en: 'Rite of Moon — Tidal Bell' },
    hiddenHint: { fr: 'Écouter le glas d’argent', en: 'Hear the silver bell' },
    verse: {
      fr: 'Sous la pleine lune, les anneaux de Noctali tracent le pas des Kimonos tourné vers les eaux des Tourb’Îles.',
      en: 'Beneath the full moon, Umbreon’s rings trace the Kimono step turned toward the Whirl Islands.',
    },
    revealedVerse: {
      fr: 'En écho au soleil de Mentali, l’ombre calme de Noctali salue le vol argenté de Lugia.',
      en: 'Echoing Espeon’s sun, Umbreon’s quiet shadow hails the silver flight of Lugia.',
    },
  },
};

const BURNED_ACTS = [
  { num: 'I', kanji: '雷', dex: 243, martyrDex: 135, label: { fr: 'Éclair', en: 'Lightning' } },
  { num: 'II', kanji: '炎', dex: 244, martyrDex: 136, label: { fr: 'Brasier', en: 'Blaze' } },
  { num: 'III', kanji: '水', dex: 245, martyrDex: 134, label: { fr: 'Averse', en: 'Downpour' } },
] as const;

const KIMONO_FIVE = [
  { dex: 135, kanji: '雷' },
  { dex: 136, kanji: '炎' },
  { dex: 134, kanji: '水' },
  { dex: 196, kanji: '陽' },
  { dex: 197, kanji: '陰' },
] as const;

const ALL_SIX_SEALS: readonly { dex: number; kanji: string; guardian: JohtoGuardian }[] = [
  { dex: 250, kanji: '鳳', guardian: 'hooh' },
  { dex: 243, kanji: '雷', guardian: 'raikou' },
  { dex: 244, kanji: '炎', guardian: 'entei' },
  { dex: 245, kanji: '水', guardian: 'suicune' },
  { dex: 251, kanji: '時', guardian: 'celebi' },
  { dex: 249, kanji: '海', guardian: 'lugia' },
];

function speciesLabel(idx: DatasetIndex, dex: number, lang: 'fr' | 'en'): string {
  const sp = idx.speciesByDex.get(dex);
  return sp ? localized(sp.name, lang) : `#${dex}`;
}

function dexSpriteUrl(idx: DatasetIndex, targetDex: number, shiny: boolean, localIcon?: string): string {
  if (localIcon && !shiny) return localIcon;
  const list = idx.variantsByDex.get(targetDex);
  const base = list?.find((v) => v.key === String(targetDex)) ?? list?.[0];
  if (base) {
    const u = imageUrl(idx, base, shiny) ?? imageUrl(idx, base, false);
    if (u) return u;
  }
  return shiny
    ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/shiny/${targetDex}.png`
    : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/${targetDex}.png`;
}

function dexHref(dex: number, targetListId?: string): string {
  return targetListId ? `/dex/${dex}?to=${encodeURIComponent(targetListId)}` : `/dex/${dex}`;
}

/** Tiny decorative red/gold Edo mizuhiki shrine cord tied at the top corner of an Ema plaque. */
function MizuhikiCord() {
  return (
    <svg viewBox="0 0 42 22" width="38" height="20" className="pointer-events-none shrink-0 opacity-80" aria-hidden="true">
      <circle cx="21" cy="5.5" r="2.6" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M21 8C16 12 10 11 5 16M21 8C26 12 32 11 37 16" fill="none" stroke="#c43b27" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M21 8C15 7 11 15 17 17C20 18 22 18 25 17C31 15 27 7 21 8Z" fill="none" stroke="#d9a63a" strokeWidth="1.15" />
    </svg>
  );
}

/** Hand-brushed Zen ensō circle framing the interactive sumi-e companion silhouette. */
function EnsoRing({ accent, revealed }: { accent: string; revealed: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
      <path
        d="M52 9C75 9 92 27 91 51C90 74 71 92 48 91C25 90 8 71 9 48C10 28 24 13 43 10"
        fill="none"
        stroke={revealed ? accent : 'currentColor'}
        strokeOpacity={revealed ? 0.85 : 0.34}
        strokeWidth={revealed ? '4.4' : '3.8'}
        strokeLinecap="round"
        style={{ transition: 'stroke 240ms ease, stroke-opacity 240ms ease' }}
      />
      <path
        d="M56 14C74 16 86 31 86 50"
        fill="none"
        stroke={accent}
        strokeOpacity={revealed ? 0.45 : 0.16}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function JohtoEchoCard({
  dex,
  idx,
  shiny,
  targetListId,
}: {
  dex: number;
  idx: DatasetIndex;
  shiny: boolean;
  targetListId?: string;
}) {
  const team = useTeam();
  const { lang } = useLang();
  const [revealed, setRevealed] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  useEffect(() => {
    setRevealed(false);
    setBurstKey(0);
  }, [dex]);

  if (team !== 'hooh') return null;

  const pair = ECHO_PAIRS[dex];
  if (pair) {
    const companionName = speciesLabel(idx, pair.companionDex, lang);
    const spriteSrc = dexSpriteUrl(idx, pair.companionDex, shiny, pair.companionIcon);
    const toggleReveal = () => {
      setRevealed((prev) => {
        const next = !prev;
        if (next) {
          setBurstKey((k) => k + 1);
          playSuzu(pair.guardian);
        }
        return next;
      });
    };

    return (
      <>
        <img
          src={spriteSrc}
          alt=""
          aria-hidden="true"
          className="johto-ghost-echo"
          data-revealed={revealed ? 'true' : 'false'}
          draggable={false}
        />
        <section className="johto-ema mb-3.5 rounded-[var(--radius-card)] p-3.5 sm:p-4" aria-label={pair.title[lang]}>
          <div className="flex items-start gap-3">
            {/* Interactive ensō medallion revealing the companion spirit (follows Normal / Shiny toggle!) */}
            <button
              type="button"
              onClick={toggleReveal}
              aria-pressed={revealed}
              aria-label={`${pair.hiddenHint[lang]} — ${companionName}`}
              className="johto-enso-btn relative flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center rounded-full bg-paper/65 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 sm:h-22 sm:w-22"
            >
              {burstKey > 0 && (
                <span
                  key={burstKey}
                  className="johto-enso-flash pointer-events-none absolute inset-1 rounded-full"
                  style={{ background: `radial-gradient(circle, ${pair.accent}66 0%, transparent 72%)` }}
                />
              )}
              <EnsoRing accent={pair.accent} revealed={revealed} />
              <img
                src={spriteSrc}
                alt={revealed ? companionName : ''}
                className="johto-enso-sprite pointer-events-none relative z-10 h-14 w-14 object-contain select-none sm:h-16 sm:w-16"
                data-revealed={revealed ? 'true' : 'false'}
                loading="lazy"
                draggable={false}
              />
              <span
                className="johto-hanko absolute -right-0.5 -bottom-0.5 z-20 h-5 w-5 rotate-6 text-[10px]"
                aria-hidden="true"
              >
                {pair.kanji}
              </span>
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="johto-serif text-sm font-bold leading-snug text-ink sm:text-[15px]">
                    {pair.title[lang]}
                  </h2>
                  <p className="text-[11px] text-ink-3">{pair.subtitle[lang]}</p>
                </div>
                <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  <MizuhikiCord />
                  <span className="johto-daisen border-l border-line/70 pl-1.5 text-[10px] font-bold text-ink-3" aria-hidden="true">
                    {pair.daisen}
                  </span>
                </div>
              </div>

              <p className="mt-2 max-w-[68ch] text-xs leading-relaxed text-ink-2">
                {revealed ? pair.revealedVerse[lang] : pair.verse[lang]}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleReveal}
                  aria-pressed={revealed}
                  className="johto-seal-link inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper/75 px-2.5 text-[11px] font-semibold text-ink hover:border-ink-3"
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ background: pair.accent }}
                    aria-hidden="true"
                  />
                  {revealed
                    ? (lang === 'fr' ? 'Voiler l’ombre' : 'Veil shadow')
                    : pair.hiddenHint[lang]}
                </button>
                <Link
                  to={dexHref(pair.companionDex, targetListId)}
                  className="johto-seal-link inline-flex min-h-7 items-center gap-1.5 rounded-full border border-line bg-card px-2.5 text-[11px] font-semibold text-sky hover:border-sky"
                >
                  <span>#{pair.companionDex} {companionName}</span>
                  {shiny && <span aria-hidden="true">✨</span>}
                </Link>
              </div>
            </div>
          </div>

          {/* 3-Act Burned Tower strip for Beasts & Martyrs */}
          {(pair.kind === 'beast' || pair.kind === 'martyr') && (
            <nav
              className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5"
              aria-label={lang === 'fr' ? 'Les trois actes de la Tour Cendrée' : 'Three acts of the Burned Tower'}
            >
              {BURNED_ACTS.map((act, i) => {
                const targetDex = pair.kind === 'beast' ? act.dex : act.martyrDex;
                const active = pair.actIndex === i;
                return (
                  <Link
                    key={act.num}
                    to={dexHref(targetDex, targetListId)}
                    aria-current={active ? 'page' : undefined}
                    className={`johto-seal-link inline-flex min-h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-semibold ${
                      active
                        ? 'border-transparent bg-go-soft text-go-ink'
                        : 'border-line/80 bg-paper/55 text-ink-2 hover:border-ink-3'
                    }`}
                  >
                    <span className="johto-serif font-bold opacity-80">{act.num}.</span>
                    <span className="johto-serif font-black">{act.kanji}</span>
                    <span>{act.label[lang]}</span>
                    <span className="text-ink-3">({speciesLabel(idx, targetDex, lang)})</span>
                  </Link>
                );
              })}
            </nav>
          )}

          {/* Twin Towers quick seal strip for Ho-Oh & Lugia */}
          {pair.kind === 'tower' && (
            <nav
              className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5"
              aria-label={lang === 'fr' ? 'Sceaux de Johto' : 'Seals of Johto'}
            >
              {ALL_SIX_SEALS.filter((s) => s.dex !== dex).map((s) => (
                <Link
                  key={s.dex}
                  to={dexHref(s.dex, targetListId)}
                  className="johto-seal-link inline-flex min-h-7 items-center gap-1.5 rounded-md border border-line/80 bg-paper/60 px-2 text-[11px] font-semibold text-ink-2 hover:border-ink-3"
                >
                  <span className="johto-hanko h-4 w-4 text-[9px]">{s.kanji}</span>
                  <span>{speciesLabel(idx, s.dex, lang)}</span>
                </Link>
              ))}
            </nav>
          )}

          {/* Kimono twin link for Espeon & Umbreon */}
          {pair.kind === 'kimono_twin' && (
            <nav
              className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5"
              aria-label={lang === 'fr' ? 'Les cinq Évolitions de Rosalia' : 'Five Eeveelutions of Ecruteak'}
            >
              {KIMONO_FIVE.map((k) => {
                const active = k.dex === dex;
                return (
                  <Link
                    key={k.dex}
                    to={dexHref(k.dex, targetListId)}
                    aria-current={active ? 'page' : undefined}
                    className={`johto-seal-link inline-flex min-h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold ${
                      active
                        ? 'border-transparent bg-go-soft text-go-ink'
                        : 'border-line/80 bg-paper/55 text-ink-2 hover:border-ink-3'
                    }`}
                  >
                    <span className="johto-serif font-black">{k.kanji}</span>
                    <span>{speciesLabel(idx, k.dex, lang)}</span>
                  </Link>
                );
              })}
            </nav>
          )}
        </section>
      </>
    );
  }

  // Celebi (#251): Ilex Forest Shrine of Time (shimenawa rope + shide + GS Ball nod + time leap links).
  if (dex === 251) {
    return (
      <section
        className="johto-ema mb-3.5 rounded-[var(--radius-card)] p-3.5 sm:p-4"
        aria-label={lang === 'fr' ? 'Autel du Bois aux Chênes' : 'Ilex Forest Shrine'}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {/* Subtle GS Ball shrine crest */}
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-paper/80" aria-hidden="true">
              <svg viewBox="0 0 28 28" width="22" height="22">
                <circle cx="14" cy="14" r="10.5" fill="#e5eef2" stroke="#2c4a42" strokeWidth="1.4" />
                <path d="M3.5 14a10.5 10.5 0 0 1 21 0Z" fill="#d9b24c" stroke="#2c4a42" strokeWidth="1.2" />
                <line x1="3.5" y1="14" x2="24.5" y2="14" stroke="#2c4a42" strokeWidth="1.8" />
                <circle cx="14" cy="14" r="3" fill="#fffdf5" stroke="#2c4a42" strokeWidth="1.3" />
                <text x="14" y="10.8" textAnchor="middle" fontSize="4.6" fontWeight="900" fill="#5e3e08">GS</text>
              </svg>
            </span>
            <div>
              <h2 className="johto-serif text-sm font-bold leading-snug text-ink sm:text-[15px]">
                {lang === 'fr' ? 'Autel du Bois aux Chênes' : 'Ilex Forest Shrine'}
              </h2>
              <p className="text-[11px] text-ink-3">
                {lang === 'fr' ? 'Gardien des âges — Offrande de la GS Ball' : 'Keeper of ages — Offering of the GS Ball'}
              </p>
            </div>
          </div>
          <svg viewBox="0 0 92 24" width="76" height="20" className="hidden shrink-0 sm:block" aria-hidden="true">
            <path d="M4 6Q46 15 88 6" fill="none" stroke="#c9a14a" strokeWidth="2.3" strokeLinecap="round" />
            <path d="M24 10l2.5 3.5-1.8 3.2 2.5 3.3-2.4 2.5-2.5-3.2 1.8-3.3-2.5-3.3Z" fill="#f9fcfa" stroke="#9db5aa" strokeWidth="0.6" />
            <path d="M46 11.5l2.5 3.5-1.8 3.2 2.5 3.3-2.4 2.5-2.5-3.2 1.8-3.3-2.5-3.3Z" fill="#f9fcfa" stroke="#9db5aa" strokeWidth="0.6" />
            <path d="M68 10l2.5 3.5-1.8 3.2 2.5 3.3-2.4 2.5-2.5-3.2 1.8-3.3-2.5-3.3Z" fill="#f9fcfa" stroke="#9db5aa" strokeWidth="0.6" />
          </svg>
        </div>
        <p className="max-w-[68ch] text-xs leading-relaxed text-ink-2">
          {lang === 'fr'
            ? 'Entre deux battements de feuilles, l’autel ouvre un passage vers le Johto d’il y a 150 ans — là où la Tour de Cuivre brillait encore sous la lune.'
            : 'Between two rustling leaves, the shrine opens a path to Johto 150 years ago — when the Brass Tower still shone beneath the moon.'}
        </p>
        <nav
          className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2.5"
          aria-label={lang === 'fr' ? 'Voyager vers une légende' : 'Step toward a legend'}
        >
          {ALL_SIX_SEALS.filter((s) => s.dex !== 251).map((s) => (
            <Link
              key={s.dex}
              to={dexHref(s.dex, targetListId)}
              onClick={() => playSuzu(s.guardian)}
              className="johto-seal-link inline-flex min-h-7 items-center gap-1.5 rounded-md border border-line/80 bg-paper/65 px-2 text-[11px] font-semibold text-ink-2 hover:border-ink-3"
            >
              <span className="johto-hanko h-4 w-4 text-[9px]">{s.kanji}</span>
              <span>{speciesLabel(idx, s.dex, lang)}</span>
            </Link>
          ))}
        </nav>
      </section>
    );
  }

  // Eevee (#133): Ecruteak Dance Theater Kimono Girls cameo.
  if (dex === 133) {
    return (
      <section
        className="johto-ema mb-3.5 rounded-[var(--radius-card)] p-3 sm:p-3.5"
        aria-label={lang === 'fr' ? 'Théâtre de Rosalia' : 'Ecruteak Dance Theater'}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="johto-serif text-sm font-bold text-ink">
              {lang === 'fr' ? 'Théâtre des Sœurs Kimono' : 'Kimono Girls’ Theater'}
            </h2>
            <p className="mt-1 max-w-[66ch] text-xs leading-relaxed text-ink-2">
              {lang === 'fr'
                ? 'Cinq danseuses de Rosalia perpétuent les rites anciens de Johto aux côtés des cinq évolutions d’Évoli : trois pour les cendres de la Tour, deux pour le soleil et la lune.'
                : 'Five dancers of Ecruteak keep Johto’s ancient rites beside Eevee’s five evolutions: three for the ashes of the Tower, two for sun and moon.'}
            </p>
          </div>
          <span className="johto-daisen hidden border-l border-line/70 pl-1.5 text-[10px] font-bold text-ink-3 sm:inline" aria-hidden="true">
            舞妓の舞台
          </span>
        </div>
        <nav className="mt-2.5 flex flex-wrap gap-1.5" aria-label={lang === 'fr' ? 'Les cinq Évolitions' : 'The five Eeveelutions'}>
          {KIMONO_FIVE.map((k) => (
            <Link
              key={k.dex}
              to={dexHref(k.dex, targetListId)}
              className="johto-seal-link inline-flex min-h-7 items-center gap-1.5 rounded-md border border-line/80 bg-paper/65 px-2 text-[11px] font-semibold text-ink-2 hover:border-ink-3"
            >
              <span className="johto-hanko h-4 w-4 text-[9px]">{k.kanji}</span>
              <span>{speciesLabel(idx, k.dex, lang)}</span>
            </Link>
          ))}
        </nav>
      </section>
    );
  }

  // Unown (#201): Ruins of Alph stone-rubbing tablet (100% accent-free & apostrophe-free so every glyph is genuine Unown.ttf).
  if (dex === 201) {
    const tabletLines =
      lang === 'fr'
        ? [
            'NOS MOTS PERDURENT ICI',
            'DEUX TOURS PORTAIENT LE CIEL',
            'SOUS UN VOL AUX SEPT COULEURS',
            'TROIS OMBRES MARCHENT ENFIN!',
          ]
        : [
            'OUR WORDS REMAIN HERE',
            'TWO TOWERS HELD THE SKY',
            'UNDER SEVEN BRIGHT WINGS',
            'THREE SHADOWS WALK AGAIN!',
          ];
    const toggleRubbing = () => {
      setRevealed((prev) => {
        const next = !prev;
        if (next) playSuzu('hooh');
        return next;
      });
    };
    return (
      <section
        className="johto-ema mb-3.5 rounded-[var(--radius-card)] p-3.5 sm:p-4"
        aria-label={lang === 'fr' ? 'Stèle des Ruines d’Alpha' : 'Ruins of Alph Tablet'}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="johto-serif text-sm font-bold text-ink">
              {lang === 'fr' ? 'Stèle des Ruines d’Alpha' : 'Ruins of Alph Tablet'}
            </h2>
            <p className="text-[11px] text-ink-3">
              {lang === 'fr' ? 'Estampage sur pierre ancienne — Chambre de Ho-Oh' : 'Ancient stone rubbing — Ho-Oh Chamber'}
            </p>
            <button
              type="button"
              onClick={toggleRubbing}
              aria-pressed={revealed}
              className="mt-2 block w-full cursor-pointer rounded border border-line/70 bg-paper/75 px-3 py-2.5 text-center text-ink transition hover:border-ink-3/60 active:scale-[0.99]"
            >
              {revealed ? (
                <span className="johto-serif block space-y-0.5 text-xs leading-relaxed text-ink-2">
                  {tabletLines.map((line) => (
                    <span key={line} className="block">
                      {line[0] + line.slice(1).toLowerCase()}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="block space-y-1.5" aria-label={tabletLines.join(' — ')}>
                  {tabletLines.map((line) => (
                    <span key={line} className="block">
                      <UnownText text={line} size={16} decorative />
                    </span>
                  ))}
                </span>
              )}
            </button>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={toggleRubbing}
                aria-pressed={revealed}
                className="johto-seal-link inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper/80 px-2.5 text-[11px] font-semibold text-ink hover:border-ink-3"
              >
                {revealed
                  ? (lang === 'fr' ? 'Voir les glyphes' : 'View glyphs')
                  : (lang === 'fr' ? 'Déchiffrer l’estampage' : 'Decipher rubbing')}
              </button>
              {[
                { dex: 250, kanji: '鳳' },
                { dex: 249, kanji: '海' },
                { dex: 251, kanji: '時' },
              ].map((s) => (
                <Link
                  key={s.dex}
                  to={dexHref(s.dex, targetListId)}
                  className="johto-seal-link inline-flex min-h-7 items-center gap-1 rounded-md border border-line/80 bg-card px-2 text-[11px] font-semibold text-ink-2 hover:border-ink-3"
                >
                  <span className="johto-hanko h-4 w-4 text-[9px]">{s.kanji}</span>
                  <span>{speciesLabel(idx, s.dex, lang)}</span>
                </Link>
              ))}
            </div>
          </div>
          <span className="johto-daisen hidden border-l border-line/70 pl-1.5 text-[10px] font-bold text-ink-3 sm:inline" aria-hidden="true">
            古代石碑
          </span>
        </div>
      </section>
    );
  }

  return null;
}
