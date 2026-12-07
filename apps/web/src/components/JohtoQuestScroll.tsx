/**
 * "Chroniques de la Tour de Cuivre" (5-Act Edo secret quest) UI pieces:
 *  - `useJohtoCryHandler` : tracks #135 -> #136 -> #134 cries during Act II.
 *  - `JohtoTabletTrigger` : discreet cracked Unown stone tucked at the bottom of #201 Unown (Stage 0 -> 1).
 *  - `JohtoScrollCard`    : unrolling Emaki scroll tracker with 6 hanko seals & Unown.ttf carved hints.
 *  - `JohtoSpeciesStep`   : contextual interactive seal on #243/#244/#245, #196/#197, #250/#249 and #251.
 *  - `HiddenGsBall`       : forgotten GS Ball hidden at the bottom of the Atlas version history (`/about`).
 */
import { Fragment, useEffect, useState } from 'react';
import { useMe } from '../lib/auth.js';
import { feedback, playSuzu } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  JOHTO_BEASTS_STAGE,
  JOHTO_BELLS_STAGE,
  JOHTO_CHIME_STAGE,
  JOHTO_DONE_STAGE,
  JOHTO_GSBALL_STAGE,
  JOHTO_TABLET_STAGE,
  awakenBeastSeal,
  awakenKimonoDance,
  collectGsBall,
  isJohtoQuestAvailable,
  noteJohtoCry,
  offerGsBall,
  openJohtoTrial,
  ringTowerBell,
  startJohtoQuest,
  useJohtoQuest,
  useJohtoSubProgress,
} from '../lib/johtoQuest.js';
import { useTheme } from '../lib/theme.js';
import { useToast } from './toast.js';
import { Button } from './ui.js';
import { UnownText } from './UnownGlyphs.js';

function GsBallIcon({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 28 28" width={size} height={size} aria-hidden="true" className="shrink-0">
      <circle cx="14" cy="14" r="11" fill="#e6edf3" stroke="#2c3e38" strokeWidth="1.5" />
      <path d="M3 14a11 11 0 0 1 22 0Z" fill="#e5b842" stroke="#2c3e38" strokeWidth="1.3" />
      <line x1="3" y1="14" x2="25" y2="14" stroke="#2c3e38" strokeWidth="2" />
      <circle cx="14" cy="14" r="3.2" fill="#fffdf5" stroke="#2c3e38" strokeWidth="1.3" />
      <text x="14" y="10.8" textAnchor="middle" fontSize="4.8" fontWeight="900" fill="#5b3b06">GS</text>
    </svg>
  );
}

/** Handles Act II Eeveelution cries (#135 Jolteon -> #136 Flareon -> #134 Vaporeon). */
export function useJohtoCryHandler() {
  const { lang } = useLang();
  const me = useMe();
  const toast = useToast();
  const isAdmin = me.data?.role === 'admin';
  return (dex: number) => {
    const res = noteJohtoCry(dex, isAdmin);
    if (res === 'primed') {
      playSuzu(dex === 135 ? 'raikou' : dex === 136 ? 'entei' : 'suicune');
      toast(
        lang === 'fr'
          ? 'L’écho traverse les cendres… un sceau frémit au loin.'
          : 'The echo carries through the ashes… a seal stirs in the distance.',
        { duration: 4200 },
      );
    } else if (res === 'wrong_order') {
      toast(
        lang === 'fr'
          ? 'La Tour reste muette… l’ordre des cendres n’est pas celui-ci.'
          : 'The Tower stays silent… this is not the order of the ashes.',
        { duration: 3400 },
      );
    }
  };
}

/** Discreet cracked Unown stone seal at the bottom of #201 Unown's page (Stage 0 -> 1). */
export function JohtoTabletTrigger({ dex }: { dex: number }) {
  const { lang } = useLang();
  const me = useMe();
  const toast = useToast();
  const quest = useJohtoQuest();
  const isAdmin = me.data?.role === 'admin';

  if (dex !== 201 || !isJohtoQuestAvailable(isAdmin) || quest.stage >= JOHTO_TABLET_STAGE) return null;

  return (
    <div className="mt-6 flex justify-center">
      <button
        type="button"
        onClick={() => {
          const r = startJohtoQuest(isAdmin);
          if (r === 'started') {
            feedback('milestone');
            playSuzu('hooh');
            toast(
              lang === 'fr'
                ? 'Une stèle se fissure… le Rouleau de la Tour de Cuivre se déroule plus haut !'
                : 'A stone tablet cracks open… the Brass Tower Scroll unrolls above!',
              { duration: 4800 },
            );
          }
        }}
        className="group inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line/80 bg-card/75 px-3 py-1.5 text-ink-3 opacity-75 transition hover:border-amber-500/60 hover:text-ink hover:opacity-100 active:scale-[0.97]"
        title={lang === 'fr' ? 'Examiner la fissure gravée' : 'Inspect the carved crack'}
      >
        <UnownText text={lang === 'fr' ? 'ALPHA' : 'ALPH'} size={14} className="text-amber-700/80 dark:text-amber-300/80" />
        <span className="text-[11px] font-medium">· · ·</span>
      </button>
    </div>
  );
}

/** The Emaki quest scroll shown on #201 Unown once started (and compactly on #250, #249, #251 while active). */
export function JohtoScrollCard({ dex }: { dex: number }) {
  const { lang } = useLang();
  const me = useMe();
  const quest = useJohtoQuest();
  const sub = useJohtoSubProgress();
  const isAdmin = me.data?.role === 'admin';
  const isDone = quest.stage >= JOHTO_DONE_STAGE;
  const [decodeRunes, setDecodeRunes] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [expandedWhenDone, setExpandedWhenDone] = useState(false);
  const progressSig = `${quest.stage}:${quest.beastStep}:${quest.bells.join(',')}:${quest.gsBall ? 1 : 0}`;

  useEffect(() => {
    setSelectedKey(null);
  }, [progressSig]);

  useEffect(() => {
    setExpandedWhenDone(false);
  }, [isDone]);

  if (!isJohtoQuestAvailable(isAdmin) || quest.stage === 0) return null;
  const isHome = dex === 201;
  const isShrine = dex === 250 || dex === 249 || dex === 251;
  if (!isHome && (!isShrine || isDone)) return null;

  const needGold = !quest.bells.includes('gold');
  const needSilver = !quest.bells.includes('silver');
  const bothBellsPending = quest.stage === JOHTO_BELLS_STAGE && needGold && needSilver;

  type ChapterEntry = {
    key: string;
    kanji: string;
    label: string;
    actTitle: string;
    runeHint: string;
    /** 3-line accent-free, apostrophe-free haiku so every letter is a genuine Unown.ttf glyph. */
    haiku: readonly [string, string, string];
    unlocked: boolean;
    done: boolean;
    /** Epilogue / finale seals sit past a hairline divider so the 7 core seals stay unmistakable. */
    finale?: boolean;
  };

  const chapters: ChapterEntry[] = [
    {
      key: 'tablet',
      kanji: '石',
      label: lang === 'fr' ? 'Stèle' : 'Tablet',
      actTitle: lang === 'fr' ? 'Acte I — Stèle ancienne' : 'Act I — Ancient Tablet',
      runeHint: lang === 'fr' ? 'ALPHA' : 'ALPH',
      haiku:
        lang === 'fr'
          ? ['NEUF PIERRES AU SOL', 'TOURNE LA ROCHE EN SILENCE', 'DEUX TOURS SONT UNIES']
          : ['NINE STONES SLEEP BELOW', 'TURN EACH SLAB WITH QUIET HANDS', 'TWIN TOWERS STAND WHOLE'],
      unlocked: quest.stage >= JOHTO_TABLET_STAGE,
      done: quest.stage >= JOHTO_BEASTS_STAGE,
    },
    {
      key: 'thunder',
      kanji: '雷',
      label: lang === 'fr' ? 'Foudre' : 'Thunder',
      actTitle: lang === 'fr' ? 'Acte II — Foudre (1/3)' : 'Act II — Thunder (1/3)',
      runeHint: lang === 'fr' ? 'FOUDRE' : 'THUNDER',
      haiku:
        quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep === 0 && sub.primedMartyr === 135
          ? lang === 'fr'
            ? ['UN CRI DANS LE CIEL', 'LA FOUDRE GRONDE PLUS FORT', 'VA VOIR LE GRAND TIGRE!']
            : ['THE SPARK CRIES ALOUD', 'STORM CLOUDS GATHER OVERHEAD', 'WAKE THE THUNDER BEAST!']
          : lang === 'fr'
            ? ['LA FOUDRE FRAPPA', 'FAIS HURLER LA TOISON VOLT', 'PUIS CHERCHE LE TIGRE']
            : ['FIRST THE THUNDER STRUCK', 'CALL THE SPIKY COAT OF VOLT', 'THEN SEEK THE STORM BEAST'],
      unlocked: quest.stage >= JOHTO_BEASTS_STAGE,
      done: quest.stage > JOHTO_BEASTS_STAGE || (quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep >= 1),
    },
    {
      key: 'fire',
      kanji: '炎',
      label: lang === 'fr' ? 'Feu' : 'Fire',
      actTitle: lang === 'fr' ? 'Acte II — Feu (2/3)' : 'Act II — Fire (2/3)',
      runeHint: lang === 'fr' ? 'FEU' : 'FIRE',
      haiku:
        quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep === 1 && sub.primedMartyr === 136
          ? lang === 'fr'
            ? ['TROIS BRAISES ROUGEOIENT', 'SOUS LA FLAMME DU VOLCAN', 'VA CALMER LE LION!']
            : ['THREE EMBERS STILL GLOW', 'DEEP WITHIN THE BURNING ASH', 'QUELL THE CRIMSON LION!']
          : lang === 'fr'
            ? ['LE FEU PRIT LA TOUR', 'APPELLE LA TOISON DE BRAISE', 'PUIS CALME LE LION']
            : ['NEXT THE FLAMES ROSE HIGH', 'CALL THE FLUFFY EMBER COAT', 'THEN CALM THE VOLCANO'],
      unlocked: quest.stage > JOHTO_BEASTS_STAGE || (quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep >= 1),
      done: quest.stage > JOHTO_BEASTS_STAGE || (quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep >= 2),
    },
    {
      key: 'rain',
      kanji: '水',
      label: lang === 'fr' ? 'Pluie' : 'Rain',
      actTitle: lang === 'fr' ? 'Acte II — Pluie (3/3)' : 'Act II — Rain (3/3)',
      runeHint: lang === 'fr' ? 'PLUIE' : 'RAIN',
      haiku:
        quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep === 2 && sub.primedMartyr === 134
          ? lang === 'fr'
            ? ['UNE ONDE PURE', 'LA PLUIE APAISE LA CENDRE', 'SUIS LE VENT DU NORD!']
            : ['CLEAR WATERS AWAKE', 'COOL RAIN QUENCHES EVERY COAL', 'CALL THE NORTHERN WIND!']
          : lang === 'fr'
            ? ['LA PLUIE VINT ENFIN', 'APPELLE LA VOIX DES EAUX', 'PUIS LE VENT DU NORD']
            : ['LAST THE DOWNPOUR FELL', 'CALL THE SIREN OF THE POOLS', 'THEN THE NORTHERN WIND'],
      unlocked: quest.stage > JOHTO_BEASTS_STAGE || (quest.stage === JOHTO_BEASTS_STAGE && quest.beastStep >= 2),
      done: quest.stage >= JOHTO_BELLS_STAGE,
    },
    {
      key: 'gold',
      kanji: '鳳',
      label: lang === 'fr' ? 'Or' : 'Gold',
      actTitle: bothBellsPending
        ? (lang === 'fr' ? 'Acte III — Or & Argent (0/2)' : 'Act III — Gold & Silver (0/2)')
        : (lang === 'fr' ? 'Acte III — Cloche d’Or' : 'Act III — Bell of Gold'),
      runeHint: bothBellsPending
        ? (lang === 'fr' ? 'JOUR  NUIT' : 'DAY  NIGHT')
        : (lang === 'fr' ? 'CLAIR' : 'LIGHT'),
      haiku: bothBellsPending
        ? lang === 'fr'
          ? ['DANSE SOUS LE JOUR', 'PUIS DANSE SOUS LA NUIT NOIRE', 'CLOCHE OR ET GLAS BLEU']
          : ['LIGHT SKY WAKES THE SUN', 'DARK SKY CALLS THE SILVER MOON', 'TWO DANCES TWO BELLS']
        : lang === 'fr'
          ? ['SOUS UN CIEL TOUT CLAIR', 'LE JOYAU DU JOUR SOURIT', 'SONNE LA TOUR OR!']
          : ['SWITCH TO BRIGHT DAYLIGHT', 'WAKE THE JEWEL OF THE DAWN', 'RING THE GOLDEN BELL!'],
      unlocked: quest.stage >= JOHTO_BELLS_STAGE,
      done: quest.stage > JOHTO_BELLS_STAGE || quest.bells.includes('gold'),
    },
    {
      key: 'silver',
      kanji: '海',
      label: lang === 'fr' ? 'Argent' : 'Silver',
      actTitle: bothBellsPending
        ? (lang === 'fr' ? 'Acte III — Or & Argent (0/2)' : 'Act III — Gold & Silver (0/2)')
        : (lang === 'fr' ? 'Acte III — Glas d’Argent' : 'Act III — Bell of Silver'),
      runeHint: bothBellsPending
        ? (lang === 'fr' ? 'JOUR  NUIT' : 'DAY  NIGHT')
        : (lang === 'fr' ? 'SOMBRE' : 'DARK'),
      haiku: bothBellsPending
        ? lang === 'fr'
          ? ['DANSE SOUS LE JOUR', 'PUIS DANSE SOUS LA NUIT NOIRE', 'CLOCHE OR ET GLAS BLEU']
          : ['LIGHT SKY WAKES THE SUN', 'DARK SKY CALLS THE SILVER MOON', 'TWO DANCES TWO BELLS']
        : lang === 'fr'
          ? ['SOUS UN CIEL TOUT NOIR', 'LES ANNEAUX DE LUNE BRILLENT', 'SONNE LA MER BLEUE!']
          : ['SWITCH TO QUIET NIGHT', 'WAKE THE RINGS OF MOONLIT FUR', 'RING THE SILVER BELL!'],
      unlocked: quest.stage >= JOHTO_BELLS_STAGE,
      done: quest.stage > JOHTO_BELLS_STAGE || quest.bells.includes('silver'),
    },
    {
      key: 'time',
      kanji: '時',
      label: lang === 'fr' ? 'Temps' : 'Time',
      actTitle: lang === 'fr' ? 'Acte IV — L’Offrande du Temps' : 'Act IV — Offering of Time',
      runeHint:
        quest.stage === JOHTO_GSBALL_STAGE && quest.gsBall
          ? (lang === 'fr' ? 'BOIS' : 'WOODS')
          : (lang === 'fr' ? 'TEMPS' : 'TIME'),
      haiku:
        quest.stage === JOHTO_GSBALL_STAGE && quest.gsBall
          ? lang === 'fr'
            ? ['LA GS BALL BRILLE', 'POSE TON OFFRANDE AU BOIS', 'DEVANT LE GARDIEN!']
            : ['THE GS BALL GLOWS WARM', 'CARRY IT TO ILEX WOODS', 'OFFER IT TO TIME!']
          : lang === 'fr'
            ? ['REMONTE LE TEMPS', 'AU FOND DES VIEILLES VERSIONS', 'DORT LA GS BALL!']
            : ['WALK BACK THROUGH THE YEARS', 'PAST THE OLDEST ATLAS LOG', 'SLEEPS THE GS BALL!'],
      unlocked: quest.stage >= JOHTO_GSBALL_STAGE,
      done: quest.stage >= JOHTO_CHIME_STAGE,
    },
  ];

  if (quest.stage >= JOHTO_CHIME_STAGE) {
    chapters.push({
      key: 'chime',
      kanji: '鈴',
      label: lang === 'fr' ? 'Carillon' : 'Chime',
      actTitle: lang === 'fr' ? 'Acte V — Carillon des Sœurs Kimono' : 'Act V — Kimono Girls’ Chime',
      runeHint: lang === 'fr' ? 'ROSALIA' : 'ECRUTEAK',
      haiku:
        lang === 'fr'
          ? ['SEPT SCEAUX SONT OUVERTS', 'FAIS TINTER LES CINQ CLOCHES', 'LE CIEL VA SOURIRE!']
          : ['SEVEN SEALS NOW SHINE', 'RING THE FIVE SHRINE BELLS IN TUNE', 'BOTH SKIES ANSWER YOU!'],
      unlocked: true,
      done: quest.stage >= JOHTO_DONE_STAGE,
      finale: true,
    });
  }

  if (quest.stage >= JOHTO_DONE_STAGE) {
    chapters.push({
      key: 'done',
      kanji: '完',
      label: lang === 'fr' ? 'Épilogue' : 'Epilogue',
      actTitle: lang === 'fr' ? 'Chroniques de la Tour de Cuivre' : 'Chronicles of the Brass Tower',
      runeHint: 'JOHTO!',
      haiku:
        lang === 'fr'
          ? ['DEUX AILES SE CROISENT', 'OR ET ARGENT DANS LE CIEL', 'JOHTO SE SOUVIENT!']
          : ['GOLD AND SILVER CROSS', 'SEVEN FEATHERS DRIFT BELOW', 'JOHTO REMEMBERS!'],
      unlocked: true,
      done: true,
      finale: true,
    });
  }

  const activeKey =
    quest.stage === JOHTO_TABLET_STAGE
      ? 'tablet'
      : quest.stage === JOHTO_BEASTS_STAGE
        ? quest.beastStep === 0
          ? 'thunder'
          : quest.beastStep === 1
            ? 'fire'
            : 'rain'
        : quest.stage === JOHTO_BELLS_STAGE
          ? needGold
            ? 'gold'
            : 'silver'
          : quest.stage === JOHTO_GSBALL_STAGE
            ? 'time'
            : quest.stage === JOHTO_CHIME_STAGE
              ? 'chime'
              : 'done';

  const currentChapter =
    chapters.find((c) => c.key === selectedKey && c.unlocked)
    ?? chapters.find((c) => c.key === activeKey)
    ?? chapters[0]!;
  const isReviewing = currentChapter.key !== activeKey && quest.stage < JOHTO_DONE_STAGE;
  const navChapters = chapters.filter((c) => c.unlocked && !(bothBellsPending && c.key === 'silver'));
  const navPos = navChapters.findIndex((c) => c.key === currentChapter.key);
  const canBrowse = navChapters.length > 1;
  const stepChapter = (delta: -1 | 1) => {
    const next = navChapters[navPos + delta];
    if (!next) return;
    setSelectedKey(next.key === activeKey ? null : next.key);
  };
  const { actTitle, runeHint, haiku } = currentChapter;

  const collapsed = isDone && !expandedWhenDone;

  return (
    <section
      className={`mb-3.5 rounded-xl border border-amber-500/40 bg-gradient-to-br from-amber-500/[0.08] via-card to-rose-500/[0.05] shadow-sm ${
        collapsed ? 'px-3.5 py-2.5' : 'p-3.5'
      }`}
      aria-label={lang === 'fr' ? 'Rouleau de la Tour de Cuivre' : 'Brass Tower Scroll'}
    >
      {collapsed ? (
        <button
          type="button"
          onClick={() => setExpandedWhenDone(true)}
          aria-expanded={false}
          className="flex w-full cursor-pointer items-center justify-between gap-2 text-left transition-opacity duration-150 hover:opacity-90 active:scale-[0.995]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="inline-grid h-6 w-6 shrink-0 place-items-center rounded bg-[#b83221] text-xs font-black text-[#faf2e0] shadow-sm" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', serif" }} aria-hidden="true">
              巻
            </span>
            <span className="truncate text-sm font-bold text-ink" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', Georgia, serif" }}>
              {lang === 'fr' ? 'Chroniques de la Tour de Cuivre' : 'Chronicles of the Brass Tower'}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-md border border-line/80 bg-paper/75 px-2 py-0.5 text-amber-800 sm:inline-flex dark:text-amber-300" aria-hidden="true">
              <UnownText text="JOHTO!" size={13} decorative />
            </span>
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-ink-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 6l4 4 4-4" />
            </svg>
          </span>
        </button>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {isDone ? (
              <button
                type="button"
                onClick={() => setExpandedWhenDone(false)}
                aria-expanded={true}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left transition-opacity duration-150 hover:opacity-85"
              >
                <span className="inline-grid h-6 w-6 shrink-0 place-items-center rounded bg-[#b83221] text-xs font-black text-[#faf2e0] shadow-sm" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', serif" }} aria-hidden="true">
                  巻
                </span>
                <h2 className="truncate text-sm font-bold text-ink" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', Georgia, serif" }}>
                  {actTitle}
                </h2>
              </button>
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-grid h-6 w-6 shrink-0 place-items-center rounded bg-[#b83221] text-xs font-black text-[#faf2e0] shadow-sm" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', serif" }} aria-hidden="true">
                  巻
                </span>
                <h2 className="text-sm font-bold text-ink" style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', Georgia, serif" }}>
                  {actTitle}
                </h2>
              </div>
            )}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDecodeRunes((v) => !v)}
                aria-pressed={decodeRunes}
                className="cursor-pointer rounded-md border border-line/80 bg-paper/75 px-2 py-0.5 text-amber-800 transition hover:border-amber-500/60 active:scale-95 dark:text-amber-300"
                title={lang === 'fr' ? 'Cliquer pour déchiffrer les glyphes Zarbi' : 'Tap to decipher Unown glyphs'}
              >
                {decodeRunes ? (
                  <span className="font-mono text-[11px] font-bold tracking-wider">{runeHint}</span>
                ) : (
                  <UnownText text={runeHint} size={15} />
                )}
              </button>
              {isDone && (
                <button
                  type="button"
                  onClick={() => setExpandedWhenDone(false)}
                  aria-label={lang === 'fr' ? 'Replier les chroniques' : 'Collapse chronicles'}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-ink-3 transition-[transform,color] duration-150 hover:text-ink active:scale-95"
                >
                  <svg viewBox="0 0 16 16" className="h-4 w-4 rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 6l4 4 4-4" />
                  </svg>
                </button>
              )}
            </div>
          </div>

      {/* Interactive hanko seal tabs — tap any unlocked seal to revisit its haiku */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={lang === 'fr' ? 'Étapes de la quête' : 'Quest chapters'}>
          {chapters.map((c, idx) => {
            const isActiveTwinBell = bothBellsPending && (c.key === 'gold' || c.key === 'silver');
            const isSelected = isActiveTwinBell ? currentChapter.key === 'gold' : c.key === currentChapter.key;
            const isCurrentTarget = (c.key === activeKey || isActiveTwinBell) && quest.stage < JOHTO_DONE_STAGE;
            const showDivider = c.finale && !chapters[idx - 1]?.finale;
            return (
              <Fragment key={c.key}>
                {showDivider && <span className="h-4 w-px bg-line/80" aria-hidden="true" />}
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={c.unlocked ? c.actTitle : '?'}
                  disabled={!c.unlocked}
                  title={c.unlocked ? c.actTitle : '?'}
                  onClick={() => setSelectedKey(c.key === activeKey || isActiveTwinBell ? null : c.key)}
                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 text-[11px] font-bold transition-[transform,opacity,background-color,border-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-amber-400 touch-manipulation ${
                    c.key === 'done'
                      ? 'cursor-pointer bg-amber-600 text-[#faf2e0] shadow-xs active:scale-95 dark:bg-amber-500 dark:text-[#171008]'
                      : c.done
                        ? 'cursor-pointer bg-[#b83221] text-[#faf2e0] shadow-xs active:scale-95'
                        : c.unlocked
                          ? 'cursor-pointer border border-amber-500/70 bg-amber-500/15 text-amber-800 active:scale-95 dark:text-amber-200'
                          : 'cursor-default border border-line/80 bg-paper/60 text-ink-3 opacity-50'
                  } ${
                    isSelected && canBrowse
                      ? 'ring-2 ring-amber-400/90 ring-offset-1 ring-offset-card'
                      : c.unlocked && !isSelected && isCurrentTarget
                        ? 'ring-1 ring-amber-500/50'
                        : c.unlocked && !isSelected && canBrowse
                          ? 'opacity-75 hover:opacity-100'
                          : ''
                  }`}
                  style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', serif" }}
                >
                  {c.kanji}
                </button>
              </Fragment>
            );
          })}
        </div>

        {canBrowse && (
          <div className="ml-auto inline-flex items-center gap-1">
            {isReviewing && (
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                className="cursor-pointer rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 transition-[transform,background-color,border-color] duration-150 hover:border-amber-500/80 active:scale-95 dark:text-amber-300"
              >
                {lang === 'fr' ? 'Étape actuelle' : 'Current step'}
              </button>
            )}
            <button
              type="button"
              onClick={() => stepChapter(-1)}
              disabled={navPos <= 0}
              aria-label={lang === 'fr' ? 'Indice précédent' : 'Previous clue'}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-line/80 bg-paper/70 text-xs font-bold text-ink-2 transition-[transform,opacity,border-color] duration-150 hover:border-amber-500/60 active:scale-95 disabled:cursor-default disabled:opacity-35"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => stepChapter(1)}
              disabled={navPos >= navChapters.length - 1}
              aria-label={lang === 'fr' ? 'Indice suivant' : 'Next clue'}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-line/80 bg-paper/70 text-xs font-bold text-ink-2 transition-[transform,opacity,border-color] duration-150 hover:border-amber-500/60 active:scale-95 disabled:cursor-default disabled:opacity-35"
            >
              ›
            </button>
          </div>
        )}
      </div>

      {/* Carved Unown haiku — tap directly (or via button) to toggle decoded Mincho text */}
      <button
        type="button"
        onClick={() => setDecodeRunes((v) => !v)}
        aria-pressed={decodeRunes}
        className="mt-2.5 block w-full cursor-pointer rounded-lg border border-line/70 bg-paper/75 px-3 py-2.5 text-center transition hover:border-amber-500/50 active:scale-[0.99]"
      >
        {decodeRunes ? (
          <span
            className="block space-y-0.5 text-xs leading-relaxed text-ink-2"
            style={{ fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', Georgia, serif" }}
          >
            {haiku.map((line) => (
              <span key={line} className="block">
                {line[0] + line.slice(1).toLowerCase()}
              </span>
            ))}
          </span>
        ) : (
          <span className="block space-y-1 text-ink" aria-label={haiku.join(' — ')}>
            {haiku.map((line) => (
              <span key={line} className="block">
                <UnownText text={line} size={15} decorative />
              </span>
            ))}
          </span>
        )}
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setDecodeRunes((v) => !v)}
          aria-pressed={decodeRunes}
          className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-line bg-paper/80 px-2.5 text-[11px] font-semibold text-ink-2 transition hover:border-ink-3 active:scale-95"
        >
          {decodeRunes
            ? (lang === 'fr' ? 'Voir en Zarbi' : 'View in Unown')
            : (lang === 'fr' ? 'Déchiffrer le haïku' : 'Decipher haiku')}
        </button>
        {quest.stage === JOHTO_TABLET_STAGE && (
          <Button className="min-h-9 px-3.5 text-xs" onClick={() => openJohtoTrial('tablet')}>
            {lang === 'fr' ? 'Ouvrir la stèle en pierre' : 'Open stone tablet'}
          </Button>
        )}
        {quest.stage === JOHTO_CHIME_STAGE && (
          <Button className="min-h-9 px-3.5 text-xs" onClick={() => openJohtoTrial('bells')}>
            🔔 {lang === 'fr' ? 'Sonner le Carillon des Sœurs Kimono' : 'Ring the Kimono Girls’ Chime'}
          </Button>
        )}
        {isDone && (
          <>
            <Button tone="quiet" className="min-h-8 px-3 text-xs" onClick={() => openJohtoTrial('tablet')}>
              {lang === 'fr' ? 'Rejouer la stèle' : 'Replay tablet'}
            </Button>
            <Button tone="quiet" className="min-h-8 px-3 text-xs" onClick={() => openJohtoTrial('bells')}>
              🔔 {lang === 'fr' ? 'Rejouer le carillon' : 'Replay chime'}
            </Button>
          </>
        )}
      </div>
        </>
      )}
    </section>
  );
}

/** Contextual interactive trial widget rendered on target species pages during the active quest stage. */
export function JohtoSpeciesStep({ dex }: { dex: number }) {
  const { lang } = useLang();
  const { dark } = useTheme();
  const me = useMe();
  const toast = useToast();
  const quest = useJohtoQuest();
  const sub = useJohtoSubProgress();
  const [embers, setEmbers] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const isAdmin = me.data?.role === 'admin';

  useEffect(() => {
    setEmbers([false, false, false]);
  }, [dex]);

  if (!isJohtoQuestAvailable(isAdmin)) return null;

  // Act II: #243 Raikou (Thunder), #244 Entei (3 tappable embers!), #245 Suicune (Rain)
  if (quest.stage === JOHTO_BEASTS_STAGE) {
    if (dex === 243 && quest.beastStep === 0) {
      const ready = sub.primedMartyr === 135;
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/60 bg-amber-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">
              雷 {lang === 'fr' ? 'Sceau de la Foudre — Acte II (1/3)' : 'Seal of Lightning — Act II (1/3)'}
            </p>
            <p className="text-[11px] text-ink-2">
              {ready
                ? (lang === 'fr' ? 'L’écho électrique crépite dans l’air !' : 'The electric echo crackles in the air!')
                : (lang === 'fr' ? 'La foudre attend d’abord la voix de son ombre d’antan.' : 'Lightning awaits the voice of its former shadow first.')}
            </p>
          </div>
          {ready && (
            <Button
              className="min-h-9 px-3.5 text-xs"
              onClick={() => {
                if (awakenBeastSeal(243) === 'step') {
                  feedback('milestone');
                  playSuzu('raikou');
                  toast(lang === 'fr' ? 'Sceau 雷 éveillé ! Le rouleau révèle le vers suivant.' : 'Seal 雷 awakened! The scroll reveals the next verse.', { duration: 4500 });
                }
              }}
            >
              ⚡ {lang === 'fr' ? 'Éveiller le sceau' : 'Awaken seal'}
            </Button>
          )}
        </div>
      );
    }

    if (dex === 244 && quest.beastStep === 1) {
      const ready = sub.primedMartyr === 136;
      const tapEmber = (idx: 0 | 1 | 2) => {
        if (!ready || embers[idx]) return;
        const next: [boolean, boolean, boolean] = [...embers] as [boolean, boolean, boolean];
        next[idx] = true;
        setEmbers(next);
        feedback('tick');
        if (next.every(Boolean)) {
          if (awakenBeastSeal(244) === 'step') {
            feedback('milestone');
            playSuzu('entei');
            toast(lang === 'fr' ? 'Sceau 炎 apaisé ! Le rouleau révèle le vers suivant.' : 'Seal 炎 calmed! The scroll reveals the next verse.', { duration: 4500 });
          }
        }
      };
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-500/60 bg-orange-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">
              炎 {lang === 'fr' ? 'Sceau du Brasier — Acte II (2/3)' : 'Seal of the Blaze — Act II (2/3)'}
            </p>
            <p className="text-[11px] text-ink-2">
              {ready
                ? (lang === 'fr' ? 'Étouffe les trois braises ardentes de la Tour Cendrée.' : 'Quell all three glowing embers of the Burned Tower.')
                : (lang === 'fr' ? 'Les cendres attendent d’abord la voix de leur ombre d’antan.' : 'The ashes await the voice of their former shadow first.')}
            </p>
          </div>
          {ready && (
            <div className="flex items-center gap-2">
              {([0, 1, 2] as const).map((i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => tapEmber(i)}
                  aria-pressed={embers[i]}
                  aria-label={`${lang === 'fr' ? 'Braise' : 'Ember'} ${i + 1}`}
                  className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border text-base transition active:scale-90 ${
                    embers[i]
                      ? 'border-amber-400/40 bg-paper/60 opacity-40'
                      : 'border-orange-400 bg-gradient-to-br from-amber-300 via-orange-500 to-red-600 shadow-[0_0_14px_rgb(249,115,22,0.55)]'
                  }`}
                >
                  {embers[i] ? '✦' : '🔥'}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (dex === 245 && quest.beastStep === 2) {
      const ready = sub.primedMartyr === 134;
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/60 bg-sky-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">
              水 {lang === 'fr' ? 'Sceau de l’Averse — Acte II (3/3)' : 'Seal of the Downpour — Act II (3/3)'}
            </p>
            <p className="text-[11px] text-ink-2">
              {ready
                ? (lang === 'fr' ? 'La pluie pure s’annonce sur Rosalia !' : 'Pure rain gathers over Ecruteak!')
                : (lang === 'fr' ? 'L’onde attend d’abord la voix de son ombre d’antan.' : 'The waters await the voice of their former shadow first.')}
            </p>
          </div>
          {ready && (
            <Button
              className="min-h-9 px-3.5 text-xs"
              onClick={() => {
                if (awakenBeastSeal(245) === 'act_done') {
                  feedback('milestone');
                  playSuzu('suicune');
                  toast(lang === 'fr' ? 'Les trois sceaux s’illuminent ! Le rouleau ouvre l’Acte III.' : 'All three seals glow! The scroll opens Act III.', { duration: 4800 });
                }
              }}
            >
              💧 {lang === 'fr' ? 'Appeler l’averse' : 'Summon the rain'}
            </Button>
          )}
        </div>
      );
    }
  }

  // Act III: Twin Bells using real Light (#196 -> #250) and Dark (#197 -> #249) modes!
  if (quest.stage === JOHTO_BELLS_STAGE) {
    if (dex === 196 && !quest.bells.includes('gold')) {
      const done = sub.primedDances.includes('gold');
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/55 bg-amber-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">陽 {lang === 'fr' ? 'Danse de l’Aube — Cloche Claire' : 'Dance of Dawn — Clear Bell'}</p>
            <p className="text-[11px] text-ink-2">
              {done
                ? (lang === 'fr' ? 'La danse du jour est accomplie. La tour d’or attend son carillon.' : 'The morning dance is done. The golden tower awaits its chime.')
                : dark
                  ? (lang === 'fr' ? 'Il fait trop nuit… la danse attend un ciel clair.' : 'It is too dark… the dance awaits a bright sky.')
                  : (lang === 'fr' ? 'Le soleil brille sur le Théâtre de Rosalia.' : 'Sunlight shines on the Ecruteak Dance Theater.')}
            </p>
          </div>
          {!done && (
            <Button
              tone={dark ? 'quiet' : 'primary'}
              className="min-h-9 px-3 text-xs"
              onClick={() => {
                const r = awakenKimonoDance(196, dark);
                if (r === 'awakened') {
                  feedback('tick');
                  playSuzu('hooh');
                  toast(lang === 'fr' ? 'Danse de l’aube éveillée ! La Cloche Claire peut sonner sous le jour.' : 'Dawn dance awakened! The Clear Bell can now ring in daylight.', { duration: 4200 });
                } else if (r === 'wrong_light') {
                  toast(lang === 'fr' ? 'Le jour doit d’abord se lever sur ton écran. ☀️' : 'Daylight must rise on your screen first. ☀️', { duration: 3000 });
                }
              }}
            >
              ☀️ {lang === 'fr' ? 'Danser à l’aube' : 'Dance at dawn'}
            </Button>
          )}
        </div>
      );
    }

    if (dex === 197 && !quest.bells.includes('silver')) {
      const done = sub.primedDances.includes('silver');
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-400/55 bg-slate-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">陰 {lang === 'fr' ? 'Danse de la Lune — Glas Tempête' : 'Dance of Moon — Tidal Bell'}</p>
            <p className="text-[11px] text-ink-2">
              {done
                ? (lang === 'fr' ? 'La danse nocturne est accomplie. La mer d’argent attend son glas.' : 'The night dance is done. The silver sea awaits its toll.')
                : !dark
                  ? (lang === 'fr' ? 'Il fait encore jour… la danse attend la nuit noire.' : 'It is still daylight… the dance awaits the dark night.')
                  : (lang === 'fr' ? 'La lune d’argent éclaire le Théâtre de Rosalia.' : 'The silver moon lights the Ecruteak Dance Theater.')}
            </p>
          </div>
          {!done && (
            <Button
              tone={!dark ? 'quiet' : 'primary'}
              className="min-h-9 px-3 text-xs"
              onClick={() => {
                const r = awakenKimonoDance(197, dark);
                if (r === 'awakened') {
                  feedback('tick');
                  playSuzu('lugia');
                  toast(lang === 'fr' ? 'Danse de la lune éveillée ! Le Glas Tempête peut sonner dans la nuit.' : 'Moon dance awakened! The Tidal Bell can now ring in the dark.', { duration: 4200 });
                } else if (r === 'wrong_light') {
                  toast(lang === 'fr' ? 'La nuit doit d’abord tomber sur ton écran. 🌙' : 'Night must fall on your screen first. 🌙', { duration: 3000 });
                }
              }}
            >
              🌙 {lang === 'fr' ? 'Danser sous la lune' : 'Dance by moonlight'}
            </Button>
          )}
        </div>
      );
    }

    if (dex === 250 && !quest.bells.includes('gold')) {
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/60 bg-amber-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">鳳 {lang === 'fr' ? 'Cloche Claire (Or)' : 'Clear Bell (Gold)'}</p>
            <p className="text-[11px] text-ink-2">
              {!sub.primedDances.includes('gold')
                ? (lang === 'fr' ? 'La danseuse du jour doit d’abord éveiller l’aube.' : 'The dancer of dawn must open the rite first.')
                : dark
                  ? (lang === 'fr' ? 'La Tour Carillon ne chante que sous un ciel clair.' : 'The Bell Tower sings only under a bright sky.')
                  : (lang === 'fr' ? 'La Tour Carillon attend la note d’or.' : 'The Bell Tower awaits its golden chime.')}
            </p>
          </div>
          <Button
            className="min-h-9 px-3.5 text-xs"
            onClick={() => {
              const r = ringTowerBell(250, dark);
              if (r === 'rang' || r === 'both_done') {
                feedback('milestone');
                playSuzu('hooh');
                toast(
                  r === 'both_done'
                    ? (lang === 'fr' ? 'Or et Argent résonnent ensemble ! Acte IV ouvert dans le rouleau.' : 'Gold & Silver chime together! Act IV opened in the scroll.')
                    : (lang === 'fr' ? 'Cloche Claire sonnée ! L’autre tour attend son heure.' : 'Clear Bell rung! The twin tower awaits its hour.'),
                  { duration: 4800 },
                );
              } else if (r === 'wrong_light') {
                toast(lang === 'fr' ? 'La Cloche Claire ne sonne qu’à la lumière du jour. ☀️' : 'The Clear Bell rings only in daylight. ☀️', { duration: 3000 });
              } else if (r === 'need_dance') {
                toast(lang === 'fr' ? 'La danse du jour n’a pas encore été accomplie.' : 'The dawn dance has not been performed yet.', { duration: 3200 });
              }
            }}
          >
            🔔 {lang === 'fr' ? 'Sonner la cloche d’or' : 'Ring gold bell'}
          </Button>
        </div>
      );
    }

    if (dex === 249 && !quest.bells.includes('silver')) {
      return (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-400/60 bg-slate-500/10 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-ink">海 {lang === 'fr' ? 'Glas Tempête (Argent)' : 'Tidal Bell (Silver)'}</p>
            <p className="text-[11px] text-ink-2">
              {!sub.primedDances.includes('silver')
                ? (lang === 'fr' ? 'La danseuse de la lune doit d’abord éveiller la nuit.' : 'The dancer of the moon must open the rite first.')
                : !dark
                  ? (lang === 'fr' ? 'Les Tourb’Îles ne résonnent que dans l’obscurité.' : 'The Whirl Islands resonate only in the dark.')
                  : (lang === 'fr' ? 'Les abysses d’argent attendent leur écho.' : 'The silver depths await their echo.')}
            </p>
          </div>
          <Button
            className="min-h-9 px-3.5 text-xs"
            onClick={() => {
              const r = ringTowerBell(249, dark);
              if (r === 'rang' || r === 'both_done') {
                feedback('milestone');
                playSuzu('lugia');
                toast(
                  r === 'both_done'
                    ? (lang === 'fr' ? 'Or et Argent résonnent ensemble ! Acte IV ouvert dans le rouleau.' : 'Gold & Silver chime together! Act IV opened in the scroll.')
                    : (lang === 'fr' ? 'Glas Tempête sonné ! L’autre tour attend son heure.' : 'Tidal Bell rung! The twin tower awaits its hour.'),
                  { duration: 4800 },
                );
              } else if (r === 'wrong_light') {
                toast(lang === 'fr' ? 'Le Glas Tempête ne sonne que sous la lune. 🌙' : 'The Tidal Bell rings only under moonlight. 🌙', { duration: 3000 });
              } else if (r === 'need_dance') {
                toast(lang === 'fr' ? 'La danse nocturne n’a pas encore été accomplie.' : 'The moonlit dance has not been performed yet.', { duration: 3200 });
              }
            }}
          >
            🌊 {lang === 'fr' ? 'Sonner le glas d’argent' : 'Ring silver bell'}
          </Button>
        </div>
      );
    }
  }

  // Act IV: Offer the forgotten GS Ball on #251 Celebi's shrine!
  if (quest.stage === JOHTO_GSBALL_STAGE && dex === 251 && quest.gsBall) {
    return (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/55 bg-emerald-500/10 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <GsBallIcon size={28} />
          <div>
            <p className="text-xs font-bold text-ink">時 {lang === 'fr' ? 'Autel du Bois aux Chênes' : 'Ilex Forest Shrine'}</p>
            <p className="text-[11px] text-ink-2">
              {lang === 'fr' ? 'La GS Ball vibre doucement devant le sanctuaire.' : 'The GS Ball trembles softly before the shrine.'}
            </p>
          </div>
        </div>
        <Button
          className="min-h-9 px-3.5 text-xs"
          onClick={() => {
            if (offerGsBall() === 'offered') {
              feedback('milestone');
              playSuzu('celebi');
              toast(
                lang === 'fr'
                  ? 'Le temps s’entrouvre ! Le Carillon final des Sœurs Kimono est prêt.'
                  : 'Time parts before you! The final Kimono Girls’ Chime awaits.',
                {
                  duration: 6000,
                  action: { label: lang === 'fr' ? 'Jouer' : 'Play', onClick: () => openJohtoTrial('bells') },
                },
              );
            }
          }}
        >
          {lang === 'fr' ? 'Déposer la GS Ball' : 'Offer the GS Ball'}
        </Button>
      </div>
    );
  }

  return null;
}

/** Forgotten GS Ball tucked at the very bottom of the Atlas changelog (`/about`) during Stage 4. */
export function HiddenGsBall() {
  const { lang } = useLang();
  const me = useMe();
  const toast = useToast();
  const quest = useJohtoQuest();
  const isAdmin = me.data?.role === 'admin';

  if (!isJohtoQuestAvailable(isAdmin) || quest.stage !== JOHTO_GSBALL_STAGE || quest.gsBall) return null;

  return (
    <div className="mt-4 flex justify-center border-t border-line/60 pt-4">
      <button
        type="button"
        onClick={() => {
          if (collectGsBall()) {
            feedback('milestone');
            playSuzu('celebi');
            toast(
              lang === 'fr'
                ? 'Tu as retrouvé la GS Ball oubliée ! Un vieux bois attend son offrande.'
                : 'You recovered the forgotten GS Ball! An ancient forest awaits its offering.',
              { duration: 5500 },
            );
          }
        }}
        className="inline-flex cursor-pointer items-center gap-2.5 rounded-full border border-amber-400/70 bg-gradient-to-r from-amber-500/15 via-card to-slate-400/15 px-4 py-2 text-xs font-bold text-ink shadow-[0_0_20px_rgb(229,184,66,0.28)] transition hover:scale-[1.03] active:scale-[0.97]"
      >
        <GsBallIcon size={24} />
        <span>{lang === 'fr' ? 'Ramasser la GS Ball oubliée' : 'Pick up the forgotten GS Ball'}</span>
        <UnownText text="GS" size={14} className="text-amber-600 dark:text-amber-300" decorative />
      </button>
    </div>
  );
}
