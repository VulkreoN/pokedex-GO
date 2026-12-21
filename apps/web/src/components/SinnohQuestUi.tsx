/**
 * Interactive UI pieces for the 100% Lore-Accurate Pokémon Platinum Quest ("Les Chroniques de Sinnoh"):
 * - `SinnohEntrySpark`  : Inviting Explorer Kit spark on iconic Gen 4 flagship Pokémon pages (Stage 0 -> 1).
 * - `SinnohQuestCard`   : Pokémontre-styled Quest Tracker shown compactly on key Sinnoh species while active.
 * - `SinnohSpeciesStep` : Contextual Gen 4 interactions on SpeciesPage:
 *     - Act II (`stage === 2`): The 3 Lakes & Red Chain
 *         #480 Créhelf  (Lac Savoir)  -> Gem of Knowledge
 *         #481 Créfollet (Lac Vérité) -> Gem of Emotion
 *         #482 Créfadet (Lac Courage) -> Gem of Willpower
 *     - Act III (`stage === 3`): Spear Pillar Rift -> Distortion World 3D & Giratina Screamer
 *         #483 Dialga / #484 Palkia / #487 Giratina -> Red Chain resonates -> opens Distortion World!
 *     - Act IV (`stage === 4`): Sinnoh Pokémon League — Champion Cynthia
 *         #448 Lucario   -> Aura whisper guiding toward the Champion's Chamber (#445)
 *         #445 Carchacrok -> Champion's Chamber -> launches Cynthia Piano & 6v6 Platinum Battle!
 *     - Epilogue (`stage === 5`): Spear Pillar & Hall of Origin
 *         #493 Arceus -> Sound the Azure Flute entrusted by Cynthia -> Crystalline Stairway cinematic!
 */
import { useMe } from '../lib/auth.js';
import { playPokemonCry } from '../lib/cry.js';
import { feedback, playSinnohFlute } from '../lib/feedback.js';
import { useLang } from '../lib/i18n.js';
import {
  DPPT_SPRITE,
  ITEM_SPRITE,
  SINNOH_CYNTHIA_STAGE,
  SINNOH_DIG_STAGE,
  SINNOH_DISTORTION_STAGE,
  SINNOH_DONE_STAGE,
  SINNOH_ENTRY_DEX,
  SINNOH_EPILOGUE_STAGE,
  SINNOH_LAKES_STAGE,
  SINNOH_MYSTERIES,
  isSinnohQuestAvailable,
  openCynthiaBattle,
  openSinnohDistortion,
  openSinnohSpearPillar,
  openSinnohUnderground,
  solveSinnohMystery,
  startSinnohQuest,
  useSinnohQuest,
} from '../lib/sinnohQuest.js';
import { useToast } from './toast.js';
import { Button } from './ui.js';

/** Inviting Explorer Kit discovery spark on iconic Gen 4 flagship species (Stage 0 -> 1). */
export function SinnohEntrySpark({ dex }: { dex: number }) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const toast = useToast();
  const quest = useSinnohQuest();
  const isAdmin = me.data?.role === 'admin';

  if (!SINNOH_ENTRY_DEX.has(dex) || !isSinnohQuestAvailable(isAdmin) || quest.stage >= SINNOH_DIG_STAGE) return null;

  return (
    <section className="card mb-3 flex flex-wrap items-center justify-between gap-3 border-amber-500/45 bg-gradient-to-r from-amber-500/10 via-sky-500/8 to-card p-3 shadow-xs">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="pk-lcd flex h-10 w-10 shrink-0 items-center justify-center rounded-lg shadow-inner">
          <img src={ITEM_SPRITE('explorer-kit')} alt="" className="pk-pixel h-7 w-7 object-contain" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-ink">
            ⛏️ {fr ? 'Un vieil Explorakit vibre dans la roche…' : 'A dusty Explorer Kit hums in the stone…'}
          </p>
          <p className="text-[11px] text-ink-3">
            {fr
              ? 'Quelque chose résonne sous Sinnoh — examine l’Explorakit pour explorer les Souterrains !'
              : 'Something ancient resonates beneath Sinnoh — inspect the Explorer Kit to dig the Underground!'}
          </p>
        </div>
      </div>
      <Button
        tone="primary"
        className="min-h-8 px-3 text-xs"
        onClick={() => {
          if (startSinnohQuest(isAdmin) === 'started') {
            feedback('milestone');
            playSinnohFlute('creation');
            toast(
              fr
                ? '⛏️ Explorakit déterré ! Les Chroniques de Sinnoh commencent (Acte I : Souterrains).'
                : '⛏️ Explorer Kit unearthed! The Sinnoh Chronicles begin (Act I: Grand Underground).',
              { duration: 4800 },
            );
          }
          openSinnohUnderground('quest');
        }}
      >
        ⛏️ {fr ? 'Examiner' : 'Inspect'}
      </Button>
    </section>
  );
}

const SINNOH_TRACKER_DEX = new Set([
  387, 388, 389, 390, 391, 392, 393, 394, 395, 442, 445, 448, 480, 481, 482, 483, 484, 487, 493,
]);

/** Pokémontre-styled Sinnoh Chronicles Quest Tracker Card (shown compactly on key Sinnoh species while active). */
export function SinnohQuestCard({ compact = false, dex }: { compact?: boolean; dex?: number }) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const q = useSinnohQuest();

  if (!isSinnohQuestAvailable(isAdmin) || q.stage === 0) return null;
  if (dex !== undefined && (!SINNOH_TRACKER_DEX.has(dex) || q.stage >= SINNOH_DONE_STAGE)) return null;

  const done = q.stage >= SINNOH_DONE_STAGE;
  const acts = [
    {
      num: 'I',
      done: q.stage >= SINNOH_LAKES_STAGE,
      active: q.stage === SINNOH_DIG_STAGE,
      label: fr ? 'Souterrains' : 'Underground',
    },
    {
      num: 'II',
      done: q.stage >= SINNOH_DISTORTION_STAGE,
      active: q.stage === SINNOH_LAKES_STAGE,
      label: fr
        ? `3 Lacs (${q.mysteries.length}/${SINNOH_MYSTERIES.length})`
        : `3 Lakes (${q.mysteries.length}/${SINNOH_MYSTERIES.length})`,
    },
    {
      num: 'III',
      done: q.stage >= SINNOH_CYNTHIA_STAGE,
      active: q.stage === SINNOH_DISTORTION_STAGE,
      label: fr ? 'Distorsion 3D' : 'Distortion 3D',
    },
    {
      num: 'IV',
      done: q.stage >= SINNOH_EPILOGUE_STAGE,
      active: q.stage === SINNOH_CYNTHIA_STAGE,
      label: fr ? 'Ligue (Cynthia)' : 'League (Cynthia)',
    },
    {
      num: 'V',
      done,
      active: q.stage === SINNOH_EPILOGUE_STAGE,
      label: fr ? 'Flûte Azur' : 'Azure Flute',
    },
  ];

  const hint =
    q.stage === SINNOH_DIG_STAGE
      ? fr
        ? 'Acte I — Creuse une paroi des Souterrains pour déterrer la Plaque Draco et les vestiges antiques de Sinnoh.'
        : 'Act I — Excavate a Grand Underground wall to unearth the Ancient Draco Plate & Sinnoh relics.'
      : q.stage === SINNOH_LAKES_STAGE
        ? fr
          ? `Acte II (Chaîne Rouge) — Éveille les Gardiens des 3 Lacs dans le Pokédex : ${!q.mysteries.includes('uxie') ? '#480 Créhelf (Lac Savoir), ' : ''}${!q.mysteries.includes('mesprit') ? '#481 Créfollet (Lac Vérité), ' : ''}${!q.mysteries.includes('azelf') ? '#482 Créfadet (Lac Courage)' : ''}`.replace(
              /,\s*$/,
              '.',
            )
          : `Act II (Red Chain) — Awaken the 3 Lake Guardians in the Pokédex: ${!q.mysteries.includes('uxie') ? '#480 Uxie (Acuity), ' : ''}${!q.mysteries.includes('mesprit') ? '#481 Mesprit (Verity), ' : ''}${!q.mysteries.includes('azelf') ? '#482 Azelf (Valor)' : ''}`.replace(
              /,\s*$/,
              '.',
            )
        : q.stage === SINNOH_DISTORTION_STAGE
          ? fr
            ? 'Acte III — La Chaîne Rouge est forgée ! Va sur #483 Dialga, #484 Palkia ou #487 Giratina pour franchir la brèche du Monde Distorsion.'
            : 'Act III — The Red Chain is forged! Visit #483 Dialga, #484 Palkia, or #487 Giratina to cross into the Distortion World.'
          : q.stage === SINNOH_CYNTHIA_STAGE
            ? fr
              ? 'Acte IV — Faille stabilisée ! Cynthia t’attend au sommet de la Ligue de Sinnoh sur #445 Carchacrok (indice sur #448 Lucario).'
              : 'Act IV — Rift sealed! Champion Cynthia awaits you at the Sinnoh League on #445 Garchomp (hint on #448 Lucario).'
            : q.stage === SINNOH_EPILOGUE_STAGE
              ? fr
                ? 'Épilogue — Cynthia t’a confié la Flûte Azur ! Va aux Colonnes Lances sur #493 Arceus pour faire apparaître l’Escalier Originel.'
                : 'Epilogue — Cynthia entrusted you with the Azure Flute! Visit #493 Arceus at Spear Pillar to summon the Hall of Origin.'
              : fr
                ? 'Chroniques de Sinnoh accomplies ! Rejoue les Souterrains, le Monde Distorsion, Cynthia 6v6 ou la Salle Originelle à volonté.'
                : 'Sinnoh Chronicles complete! Replay Underground, Distortion World, Cynthia 6v6, or Hall of Origin anytime.';

  return (
    <section className="card mt-3 mb-3 space-y-2.5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="pk-lcd flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
            <img src={ITEM_SPRITE('explorer-kit')} alt="" className="pk-pixel h-7 w-7 object-contain" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold">{fr ? 'Chroniques de Sinnoh' : 'Sinnoh Chronicles'}</p>
            <p className="text-[11px] font-semibold text-ink-3">
              {done
                ? fr
                  ? 'Quête accomplie · Pokémontre & Panthéon débloqués'
                  : 'Quest complete · Pokétch & Hall of Fame unlocked'
                : fr
                  ? `Étape ${Math.min(5, q.stage)} / 5 en cours`
                  : `Step ${Math.min(5, q.stage)} / 5 active`}
            </p>
          </div>
        </div>

        {/* Contextual primary action button */}
        {q.stage === SINNOH_DIG_STAGE && (
          <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={() => openSinnohUnderground('quest')}>
            ⛏️ {fr ? 'Creuser (Acte I)' : 'Excavate (Act I)'}
          </Button>
        )}
        {q.stage === SINNOH_DISTORTION_STAGE && (
          <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={() => openSinnohDistortion('quest')}>
            🌀 {fr ? 'Monde Distorsion' : 'Distortion World'}
          </Button>
        )}
        {q.stage === SINNOH_CYNTHIA_STAGE && (
          <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={() => openCynthiaBattle('quest')}>
            🎹 {fr ? 'Défier Cynthia' : 'Challenge Cynthia'}
          </Button>
        )}
        {q.stage === SINNOH_EPILOGUE_STAGE && (
          <Button tone="primary" className="min-h-8 px-3 text-xs" onClick={() => openSinnohSpearPillar('quest')}>
            🪈 {fr ? 'Colonnes Lances' : 'Spear Pillar'}
          </Button>
        )}
        {done && (
          <div className="flex flex-wrap gap-1.5">
            <Button tone="quiet" className="min-h-8 px-2.5 text-xs" onClick={() => openSinnohUnderground('free')}>
              ⛏️ {fr ? 'Souterrains' : 'Underground'}
            </Button>
            <Button tone="quiet" className="min-h-8 px-2.5 text-xs" onClick={() => openSinnohDistortion('replay')}>
              🌀 {fr ? 'Distorsion' : 'Distortion'}
            </Button>
            <Button tone="quiet" className="min-h-8 px-2.5 text-xs" onClick={() => openCynthiaBattle('rematch')}>
              🎹 Cynthia
            </Button>
            <Button tone="quiet" className="min-h-8 px-2.5 text-xs" onClick={() => openSinnohSpearPillar('replay')}>
              🪈 {fr ? 'Arceus' : 'Arceus'}
            </Button>
          </div>
        )}
      </div>

      {!compact && (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
          {acts.map((a) => (
            <div
              key={a.num}
              className={`rounded-lg border px-2 py-1.5 text-[11px] ${
                a.done
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : a.active
                    ? 'border-amber-500/60 bg-amber-500/10 font-bold text-ink'
                    : 'border-line/60 bg-paper-2/40 text-ink-3'
              }`}
            >
              <span className="font-mono font-black">{a.done ? '✓' : a.num}</span> <span>{a.label}</span>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs leading-relaxed text-ink-2">{hint}</p>

      {/* Live Red Chain 3-Gem & Relic Strip */}
      {q.stage >= SINNOH_LAKES_STAGE && !compact && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2">
          {([
            ['uxie', 480, fr ? 'Savoir' : 'Knowledge', 'border-amber-400/60 bg-amber-400/15'],
            ['mesprit', 481, fr ? 'Émotion' : 'Emotion', 'border-pink-400/60 bg-pink-400/15'],
            ['azelf', 482, fr ? 'Volonté' : 'Willpower', 'border-sky-400/60 bg-sky-400/15'],
          ] as const).map(([id, d, label, activeCls]) => {
            const lit = q.mysteries.includes(id) || q.stage >= SINNOH_DISTORTION_STAGE;
            return (
              <span
                key={id}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                  lit ? activeCls : 'border-line/70 bg-paper-2/60 opacity-45 grayscale'
                }`}
              >
                <img src={DPPT_SPRITE(d)} alt="" className="pk-pixel h-4 w-4 object-contain" />
                <span>{label}</span>
              </span>
            );
          })}
          {q.stage >= SINNOH_CYNTHIA_STAGE && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/60 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold">
              <img src={ITEM_SPRITE('griseous-orb')} alt="" className="pk-pixel h-4 w-4 object-contain" />
              <span>{fr ? 'Orbe Platiné' : 'Griseous Orb'}</span>
            </span>
          )}
          {q.stage >= SINNOH_EPILOGUE_STAGE && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold">
              <img src={ITEM_SPRITE('azure-flute')} alt="" className="pk-pixel h-4 w-4 object-contain" />
              <span>{fr ? 'Flûte Azur' : 'Azure Flute'}</span>
            </span>
          )}
        </div>
      )}
    </section>
  );
}

/** Contextual Act II, Act III, Act IV & Epilogue interactive encounters mounted on SpeciesPage. */
export function SinnohSpeciesStep({ dex }: { dex: number }) {
  const { lang } = useLang();
  const fr = lang === 'fr';
  const me = useMe();
  const toast = useToast();
  const isAdmin = me.data?.role === 'admin';
  const q = useSinnohQuest();

  if (!isSinnohQuestAvailable(isAdmin) || q.stage < SINNOH_LAKES_STAGE) return null;

  /* ── ACT II: The 3 Lake Guardians -> Forge the Red Chain! ── */
  const lakeSpecs = {
    480: {
      id: 'uxie' as const,
      english: 'Uxie',
      lakeFr: 'Lac Savoir — Créhelf (Savoir)',
      lakeEn: 'Lake Acuity — Uxie (Knowledge)',
      descFr: 'L’esprit du Savoir veille sous les eaux glacées. Éveille son éclat pour forger la Chaîne Rouge !',
      descEn: 'The Being of Knowledge slumbers beneath the icy waters. Awaken its gem to forge the Red Chain!',
      btnFr: 'Éveiller l’Éclat du Savoir',
      btnEn: 'Awaken Gem of Knowledge',
      cardCls: 'border-amber-400/60 from-[#161428] via-[#2c2542] to-[#171222] text-amber-50',
      titleCls: 'text-amber-300',
    },
    481: {
      id: 'mesprit' as const,
      english: 'Mesprit',
      lakeFr: 'Lac Vérité — Créfollet (Émotion)',
      lakeEn: 'Lake Verity — Mesprit (Emotion)',
      descFr: 'L’esprit de l’Émotion effleure la surface du lac. Éveille son éclat pour forger la Chaîne Rouge !',
      descEn: 'The Being of Emotion glides across the calm lake. Awaken its gem to forge the Red Chain!',
      btnFr: 'Éveiller l’Éclat de l’Émotion',
      btnEn: 'Awaken Gem of Emotion',
      cardCls: 'border-pink-400/60 from-[#1a0f26] via-[#34163b] to-[#160e24] text-pink-50',
      titleCls: 'text-pink-300',
    },
    482: {
      id: 'azelf' as const,
      english: 'Azelf',
      lakeFr: 'Lac Courage — Créfadet (Volonté)',
      lakeEn: 'Lake Valor — Azelf (Willpower)',
      descFr: 'L’esprit de la Volonté brille dans la caverne du lac. Éveille son éclat pour forger la Chaîne Rouge !',
      descEn: 'The Being of Willpower shines within the lake cavern. Awaken its gem to forge the Red Chain!',
      btnFr: 'Éveiller l’Éclat de la Volonté',
      btnEn: 'Awaken Gem of Willpower',
      cardCls: 'border-sky-400/60 from-[#0a1529] via-[#132b4d] to-[#0a1426] text-sky-50',
      titleCls: 'text-sky-300',
    },
  } as const;

  const lake = lakeSpecs[dex as keyof typeof lakeSpecs];
  if (lake && q.stage === SINNOH_LAKES_STAGE && !q.mysteries.includes(lake.id)) {
    return (
      <section className={`card mb-3 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r p-3.5 shadow-lg ${lake.cardCls}`}>
        <div className="flex min-w-0 items-center gap-3">
          <img
            src={DPPT_SPRITE(dex)}
            alt={lake.english}
            className="pk-pixel h-14 w-14 shrink-0 object-contain drop-shadow-[0_0_14px_rgba(251,191,36,0.65)]"
            draggable={false}
          />
          <div className="min-w-0">
            <p className={`text-xs font-extrabold ${lake.titleCls}`}>
              💎 {fr ? lake.lakeFr : lake.lakeEn}
            </p>
            <p className="mt-0.5 text-xs opacity-90">{fr ? lake.descFr : lake.descEn}</p>
          </div>
        </div>
        <Button
          tone="primary"
          className="min-h-9 px-3.5 text-xs font-bold"
          onClick={() => {
            const res = solveSinnohMystery(lake.id);
            playPokemonCry({ dex, english: lake.english });
            playSinnohFlute('creation', 0.9);
            feedback('milestone');
            toast(
              res === 'act_complete'
                ? fr
                  ? '⛓️ Les 3 Gardiens résonnent — la Chaîne Rouge est forgée ! Va sur #483 Dialga, #484 Palkia ou #487 Giratina pour ouvrir la brèche du Monde Distorsion !'
                  : '⛓️ All 3 Lake Guardians resonate — the Red Chain is forged! Visit #483 Dialga, #484 Palkia, or #487 Giratina to enter the Distortion World!'
                : fr
                  ? `💎 ${lake.lakeFr} éveillé ! (${q.mysteries.length + 1}/3 éclats de la Chaîne Rouge)`
                  : `💎 ${lake.lakeEn} awakened! (${q.mysteries.length + 1}/3 Red Chain gems)`,
              { duration: 5400 },
            );
          }}
        >
          ✦ {fr ? lake.btnFr : lake.btnEn}
        </Button>
      </section>
    );
  }

  /* ── ACT III: Spear Pillar Red Chain Rift -> Distortion World 3D (#483 Dialga / #484 Palkia / #487 Giratina) ── */
  if ((dex === 483 || dex === 484 || dex === 487) && q.stage === SINNOH_DISTORTION_STAGE) {
    return (
      <section className="card mb-3 flex flex-wrap items-center justify-between gap-3 border-rose-500/65 bg-gradient-to-r from-[#12061e] via-[#3d0a24] to-[#111938] p-3.5 text-white shadow-lg">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex shrink-0 -space-x-2">
            <img src={DPPT_SPRITE(483)} alt="Dialga" className="pk-pixel h-10 w-10 object-contain" draggable={false} />
            <img src={DPPT_SPRITE(484)} alt="Palkia" className="pk-pixel h-10 w-10 object-contain" draggable={false} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-rose-300">
              ⛓️ {fr ? 'Acte III — Brèche des Colonnes Lances (Chaîne Rouge)' : 'Act III — Spear Pillar Red Chain Tear'}
            </p>
            <p className="mt-0.5 text-xs text-slate-200">
              {fr
                ? 'La Chaîne Rouge lie le Temps et l’Espace… Le déséquilibre déchire le ciel : le Monde Distorsion s’ouvre sous tes pieds !'
                : 'The Red Chain binds Time and Space… The imbalance tears reality open: the Distortion World yawns beneath you!'}
            </p>
          </div>
        </div>
        <Button tone="primary" className="min-h-9 px-3.5 text-xs font-bold" onClick={() => openSinnohDistortion('quest')}>
          🌀 {fr ? 'Plonger dans la Distorsion' : 'Enter the Distortion World'}
        </Button>
      </section>
    );
  }

  /* ── ACT IV: Sinnoh Pokémon League — Champion Cynthia (#448 Lucario Aura Hint & #445 Garchomp) ── */
  if (dex === 448 && q.stage === SINNOH_CYNTHIA_STAGE) {
    return (
      <section className="card mb-3 flex items-center gap-3 border-sky-500/50 bg-sky-500/10 p-3 text-xs">
        <img src={DPPT_SPRITE(448)} alt="Lucario" className="pk-pixel h-12 w-12 shrink-0 object-contain" draggable={false} />
        <p className="font-semibold text-ink">
          🔵{' '}
          {fr
            ? 'L’Aura de Lucario vibre… « La Maîtresse Cynthia t’attend au sommet de la Ligue Pokémon de Sinnoh… va voir #445 Carchacrok ! »'
            : 'Lucario’s Aura trembles… “Champion Cynthia awaits you atop the Sinnoh Pokémon League… visit #445 Garchomp!”'}
        </p>
      </section>
    );
  }

  if (dex === 445 && q.stage === SINNOH_CYNTHIA_STAGE) {
    return (
      <section className="card mb-3 flex flex-wrap items-center justify-between gap-3 border-amber-400/75 bg-gradient-to-r from-[#0a0d17] via-[#1f243b] to-[#0f1324] p-3.5 text-slate-100 shadow-lg">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-400/50 bg-amber-400/15 text-2xl"
            aria-hidden="true"
          >
            🎹
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-amber-300">
              {fr ? 'Acte IV — Ligue Pokémon de Sinnoh · Salle de la Maîtresse' : 'Act IV — Sinnoh Pokémon League · Champion’s Room'}
            </p>
            <p className="mt-0.5 text-xs text-slate-200">
              {fr
                ? 'Les grandes portes de la salle du Panthéon s’ouvrent. Un piano résonne dans le silence… Cynthia t’attend !'
                : 'The grand Hall of Fame doors swing open. A haunting piano echoes in the silence… Champion Cynthia awaits!'}
            </p>
          </div>
        </div>
        <Button tone="primary" className="min-h-9 px-3.5 text-xs font-bold" onClick={() => openCynthiaBattle('quest')}>
          ⚔️ {fr ? 'Défier Maîtresse Cynthia' : 'Challenge Champion Cynthia'}
        </Button>
      </section>
    );
  }

  /* ── EPILOGUE: Spear Pillar & Azure Flute (#493 Arceus) -> Hall of Origin Cinematic! ── */
  if (dex === 493 && q.stage === SINNOH_EPILOGUE_STAGE) {
    return (
      <section className="card mb-3 flex flex-wrap items-center justify-between gap-3 border-amber-300/80 bg-gradient-to-r from-[#13183b] via-[#2c2559] to-[#1a1530] p-3.5 text-amber-50 shadow-lg">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src={ITEM_SPRITE('azure-flute')}
            alt=""
            className="pk-pixel h-11 w-11 shrink-0 object-contain drop-shadow-[0_0_14px_rgba(251,191,36,0.85)]"
            draggable={false}
          />
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-amber-300">
              ✦ {fr ? 'Épilogue — Colonnes Lances · La Flûte Azur' : 'Epilogue — Spear Pillar · The Azure Flute'}
            </p>
            <p className="mt-0.5 text-xs text-amber-100/90">
              {fr
                ? 'La Flûte Azur confiée par Cynthia scintille au sommet du Mont Couronné… Fais-la résonner pour ouvrir la Salle Originelle !'
                : 'The Azure Flute entrusted by Cynthia gleams atop Mt. Coronet… Sound it to summon the Hall of Origin!'}
            </p>
          </div>
        </div>
        <Button tone="primary" className="min-h-9 px-3.5 text-xs font-extrabold" onClick={() => openSinnohSpearPillar('quest')}>
          🪈 {fr ? 'Monter aux Colonnes Lances' : 'Ascend Spear Pillar'}
        </Button>
      </section>
    );
  }

  return null;
}
