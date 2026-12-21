/**
 * Interactive UI pieces for the 100% Lore-Accurate Gen 5 Quest ("Vérité ou Idéal"):
 * - `UnovaEntrySpark`  : Pulsing translucent emerald Cube of N on #643 Reshiram, #644 Zekrom, #646 Kyurem, #571 Zoroark (Stage 0 -> 1).
 * - `UnovaQuestCard`   : Sleek B&W Hexagonal Quest Tracker shown compactly on key Gen 5 species while active.
 * - `UnovaSpeciesStep` : Contextual Gen 5 species act launchers so players can continue smoothly from the Pokédex.
 */
import { useMe } from '../lib/auth.js';
import { feedback, playUnovaChime } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  BW_SPRITE,
  UNOVA_BATTLE_STAGE,
  UNOVA_CLUES,
  UNOVA_DONE_STAGE,
  UNOVA_ENTRY_DEX,
  UNOVA_FAREWELL_STAGE,
  UNOVA_FERRIS_STAGE,
  UNOVA_ITEM_SPRITE,
  UNOVA_ROOM_STAGE,
  isUnovaQuestAvailable,
  openUnovaBattle,
  openUnovaFarewell,
  openUnovaFerrisWheel,
  openUnovaNsRoom,
  startUnovaQuest,
  useUnovaQuest,
} from '../lib/unovaQuest.js';
import { useToast } from './toast.js';
import { Button } from './ui.js';

const UNOVA_TRACKER_DEX = new Set([
  494, 570, 571, 612, 635, 637, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649,
]);

/** Pulsing emerald Menger Cube of N on iconic Gen 5 species pages (Stage 0 -> 1). */
export function UnovaEntrySpark({ dex }: { dex: number }) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const toast = useToast();
  const quest = useUnovaQuest();
  const isAdmin = me.data?.role === 'admin';

  if (!UNOVA_ENTRY_DEX.has(dex) || !isUnovaQuestAvailable(isAdmin) || quest.stage >= UNOVA_FERRIS_STAGE) return null;

  return (
    <section className="card mb-3 flex flex-wrap items-center justify-between gap-3 border-emerald-500/45 bg-gradient-to-r from-emerald-500/12 via-cyan-500/8 to-card p-3 shadow-xs">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/50 bg-slate-950 text-lg text-emerald-300 shadow-inner">
          <span className="animate-pulse">⬡</span>
        </span>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-ink">
            {fr ? 'Un étrange cube vert résonne dans l’air…' : 'A strange emerald cube hums in the air…'}
          </p>
          <p className="text-[11px] text-ink-3">
            {fr
              ? '« Tes Pokémon me parlent… Retrouvons-nous à la Grande Roue de Méanville. »'
              : '“Your Pokémon are speaking to me… Meet me at the Nimbasa Ferris Wheel.”'}
          </p>
        </div>
      </div>
      <Button
        tone="primary"
        className="min-h-8 px-3 text-xs"
        onClick={() => {
          if (startUnovaQuest(isAdmin) === 'started') {
            feedback('milestone');
            playUnovaChime('tao');
            toast(
              fr
                ? '🎡 N t’attend à la Grande Roue de Méanville ! La quête « Vérité ou Idéal » commence.'
                : '🎡 N awaits you at the Nimbasa Ferris Wheel! The "Truth or Ideal" quest begins.',
              { duration: 4800 },
            );
          }
          openUnovaFerrisWheel('quest');
        }}
      >
        🎡 {fr ? 'Rejoindre N' : 'Meet N'}
      </Button>
    </section>
  );
}

/** Compact B&W Hexagonal Quest Tracker Card shown on iconic Unova species while active. */
export function UnovaQuestCard({ compact = false, dex }: { compact?: boolean; dex?: number }) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const q = useUnovaQuest();

  if (!isUnovaQuestAvailable(isAdmin) || q.stage === 0) return null;
  if (dex !== undefined && (!UNOVA_TRACKER_DEX.has(dex) || q.stage >= UNOVA_DONE_STAGE)) return null;

  const done = q.stage >= UNOVA_DONE_STAGE;
  const acts = [
    { num: 'I', done: q.stage >= UNOVA_ROOM_STAGE, active: q.stage === UNOVA_FERRIS_STAGE, label: fr ? 'Grande Roue' : 'Ferris Wheel' },
    {
      num: 'II',
      done: q.stage >= UNOVA_BATTLE_STAGE,
      active: q.stage === UNOVA_ROOM_STAGE,
      label: fr ? `Frégate Plasma (${q.clues.length}/${UNOVA_CLUES.length})` : `Plasma Frigate (${q.clues.length}/${UNOVA_CLUES.length})`,
    },
    { num: 'III', done: q.stage >= UNOVA_FAREWELL_STAGE, active: q.stage === UNOVA_BATTLE_STAGE, label: fr ? 'Palais de N' : "N's Castle" },
    { num: 'IV', done, active: q.stage === UNOVA_FAREWELL_STAGE, label: fr ? 'Adieux de N' : "N's Farewell" },
  ];

  const stoneLabel =
    q.path === 'ideal'
      ? fr
        ? 'Galet Noir · Idéal (Zekrom)'
        : 'Dark Stone · Ideal (Zekrom)'
      : q.path === 'truth'
        ? fr
          ? 'Galet Blanc · Vérité (Reshiram)'
          : 'Light Stone · Truth (Reshiram)'
        : null;

  const hint =
    q.stage === UNOVA_FERRIS_STAGE
      ? fr
        ? 'Acte I — Monte dans la Grande Roue de Méanville avec N pour révéler ta conviction (Vérité ou Idéal).'
        : 'Act I — Ride the Nimbasa Ferris Wheel with N to awaken your Stone (Truth or Ideal).'
      : q.stage === UNOVA_ROOM_STAGE
        ? fr
          ? 'Acte II — Infiltre la Frégate Plasma, évite les sbires et pirate les 4 terminaux pour récupérer le Pointeau ADN.'
          : 'Act II — Infiltrate the Plasma Frigate, dodge grunts and hack all 4 terminals to claim the DNA Splicers.'
        : q.stage === UNOVA_BATTLE_STAGE
          ? fr
            ? 'Acte III — Le Palais de N jaillit autour de la Ligue ! Affronte N puis Ghetis en combat 5G.'
            : "Act III — N's Castle rises around the League! Battle N then Ghetsis in a classic Gen 5 clash."
          : q.stage === UNOVA_FAREWELL_STAGE
            ? fr
              ? 'Épilogue — Rejoins N sur la brèche du Palais à l’aube d’Unys pour entendre ses derniers mots.'
              : "Epilogue — Meet N atop the Castle breach at Unova's dawn for his farewell."
            : fr
              ? 'Quête « Vérité ou Idéal » accomplie ! Rejoue chaque acte depuis le C-Gear ou ici.'
              : '"Truth or Ideal" complete! Replay any act anytime from the C-Gear.';

  const openCurrent = () => {
    if (q.stage === UNOVA_FERRIS_STAGE) openUnovaFerrisWheel('quest');
    else if (q.stage === UNOVA_ROOM_STAGE) openUnovaNsRoom('quest');
    else if (q.stage === UNOVA_BATTLE_STAGE) openUnovaBattle('quest');
    else if (q.stage === UNOVA_FAREWELL_STAGE) openUnovaFarewell('quest');
    else openUnovaBattle('replay');
  };

  return (
    <section className="card mt-3 mb-3 space-y-2.5 border-cyan-500/35 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <img
            src={q.path === 'ideal' ? UNOVA_ITEM_SPRITE('dark-stone') : UNOVA_ITEM_SPRITE('light-stone')}
            alt=""
            className="pk-pixel h-6 w-6 object-contain"
          />
          <div>
            <p className="text-xs font-extrabold text-ink">
              ⬡ {fr ? 'Vérité ou Idéal — Chroniques d’Unys' : 'Truth or Ideal — Unova Chronicles'}
            </p>
            {stoneLabel && <p className="text-[10px] font-bold text-ink-3">{stoneLabel}</p>}
          </div>
        </div>
        <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={openCurrent}>
          {q.stage === UNOVA_FERRIS_STAGE
            ? fr
              ? '🎡 Grande Roue'
              : '🎡 Ferris Wheel'
            : q.stage === UNOVA_ROOM_STAGE
              ? fr
                ? '🛸 Frégate Plasma'
                : '🛸 Plasma Frigate'
              : q.stage === UNOVA_BATTLE_STAGE
                ? fr
                  ? '⚔️ Palais de N'
                  : "⚔️ N's Castle"
                : q.stage === UNOVA_FAREWELL_STAGE
                  ? fr
                    ? '🐉 Adieux de N'
                    : "🐉 N's Farewell"
                  : fr
                    ? '⚔️ Rejouer'
                    : '⚔️ Replay'}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {acts.map((a) => (
          <div
            key={a.num}
            className={`rounded-lg border px-2 py-1 text-[10.5px] font-bold ${
              a.done
                ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : a.active
                  ? 'border-cyan-500/55 bg-cyan-500/12 text-ink'
                  : 'border-line/70 bg-paper-2/50 text-ink-3'
            }`}
          >
            {a.done ? '✓ ' : a.active ? '▶ ' : ''}
            {a.num}. {a.label}
          </div>
        ))}
      </div>

      {!compact && <p className="text-xs text-ink-2">{hint}</p>}
      {compact && <p className="text-[11px] text-ink-2">{hint}</p>}
    </section>
  );
}

/** Contextual Gen 5 species quick-action banner when visiting key dragons or N/Ghetsis signature Pokémon. */
export function UnovaSpeciesStep({ dex }: { dex: number }) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const q = useUnovaQuest();

  if (!isUnovaQuestAvailable(isAdmin) || q.stage === 0 || q.stage >= UNOVA_DONE_STAGE) return null;

  const isKeyMon =
    (q.stage === UNOVA_FERRIS_STAGE && (dex === 571 || dex === 643 || dex === 644)) ||
    (q.stage === UNOVA_ROOM_STAGE && (dex === 571 || dex === 646 || dex === 635)) ||
    (q.stage === UNOVA_BATTLE_STAGE && (dex === 643 || dex === 644 || dex === 646 || dex === 635)) ||
    (q.stage === UNOVA_FAREWELL_STAGE && (dex === 643 || dex === 644 || dex === 571));

  if (!isKeyMon) return null;

  return (
    <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-cyan-500/40 bg-slate-950/90 px-3 py-2 text-slate-100">
      <div className="flex items-center gap-2">
        <img src={BW_SPRITE(dex)} alt="" className="pk-pixel h-8 w-8 object-contain" />
        <p className="text-[11px] font-bold">
          {q.stage === UNOVA_FERRIS_STAGE
            ? fr
              ? 'Les lumières de Méanville scintillent… N t’attend à la Grande Roue.'
              : 'Nimbasa’s lights shimmer… N awaits at the Ferris Wheel.'
            : q.stage === UNOVA_ROOM_STAGE
              ? fr
                ? 'La Frégate Plasma survole Unys… Infiltre le pont et récupère le Pointeau ADN !'
                : 'The Plasma Frigate looms over Unova… Infiltrate the deck and claim the DNA Splicers!'
              : q.stage === UNOVA_BATTLE_STAGE
                ? fr
                  ? 'Le Galet brûle dans ta main : le Palais de N encercle la Ligue !'
                  : 'The Stone blazes in your hand: N’s Castle has encircled the League!'
                : fr
                  ? 'L’aube se lève sur la brèche du Palais — N attend de te dire adieu.'
                  : 'Dawn breaks across the Castle breach — N waits to bid farewell.'}
        </p>
      </div>
      <Button
        tone="primary"
        className="min-h-8 shrink-0 px-3 text-xs"
        onClick={() => {
          if (q.stage === UNOVA_FERRIS_STAGE) openUnovaFerrisWheel('quest');
          else if (q.stage === UNOVA_ROOM_STAGE) openUnovaNsRoom('quest');
          else if (q.stage === UNOVA_BATTLE_STAGE) openUnovaBattle('quest');
          else openUnovaFarewell('quest');
        }}
      >
        {fr ? 'Ouvrir' : 'Open'}
      </Button>
    </div>
  );
}
