/**
 * The managers' guide to the "trad maison": what a correction does, where it applies, sentence models and their
 * tags, scope, priority, fixing a Pokémon, going back to automatic, and good habits. Opened from the fix bar of an
 * event sheet, from the fix sheets themselves, and from Me (managers only).
 */
import { useRef } from 'react';
import type { Lang } from '@mydexpogo/shared';
import { useLang, useT } from '../../lib/i18n.js';
import { Sheet } from '../ui.js';

interface Example {
  source: string;
  value: string;
  result?: string;
  note?: string;
}

interface Section {
  id: string;
  icon: string;
  title: string;
  paras: string[];
  bullets?: string[];
  examples?: Example[];
  tags?: { tag: string; catches: string; becomes: string }[];
}

interface Guide {
  title: string;
  intro: string;
  toc: string;
  labels: { source: string; value: string; result: string; tag: string; catches: string; becomes: string };
  sections: Section[];
}

const GUIDES: Record<Lang, Guide> = {
  fr: {
    title: 'Guide de la traduction',
    intro:
      'Les événements viennent de blogs anglais (Leek Duck, Serebii) qui écrivent librement. L’appli les traduit avec des règles automatiques ; quand elles se trompent, tu écris la bonne traduction une fois, et elle s’applique partout, pour tout le monde.',
    toc: 'Sommaire',
    labels: { source: 'Phrase d’origine', value: 'Ta traduction', result: 'Ce que les joueurs verront', tag: 'Balise', catches: 'Reprend', becomes: 'Devient' },
    sections: [
      {
        id: 'what',
        icon: '🌍',
        title: 'Ce que fait une correction',
        paras: ['Une correction remplace la traduction automatique d’un texte précis, partout où il apparaît :'],
        bullets: [
          'les fiches d’événements, le calendrier « Ma semaine » et l’onglet Raids ;',
          'les infographies partagées (image PNG et PDF) ;',
          'l’export calendrier (.ics) et les notifications ;',
          'pour tous les joueurs, dès qu’ils rechargent l’appli (et tout de suite pour toi).',
        ],
      },
      {
        id: 'where',
        icon: '✏️',
        title: 'Où corriger',
        paras: [
          'Ouvre la fiche d’un événement : en haut, touche « ✏️ Corriger ». La fiche passe en mode correction : les textes et les Pokémon deviennent touchables.',
          'Touche le texte mal traduit (ou le Pokémon mal reconnu) : une fenêtre s’ouvre pour le corriger. Touche « Terminer » pour quitter le mode correction.',
        ],
      },
      {
        id: 'text',
        icon: '📝',
        title: 'Corriger un texte, pas à pas',
        paras: ['Par défaut, la fenêtre va à l’essentiel :'],
        bullets: [
          '« Texte anglais d’origine » : affiché en lecture seule pour référence, impossible de casser la correspondance par erreur.',
          '« Ta traduction » : pré-remplie avec la traduction automatique, corrige-la et touche « Enregistrer ».',
          'Si tu modifies le texte, la traduction automatique reste visible juste dessous avec un bouton « Reprendre ».',
        ],
        examples: [
          {
            source: 'Trade evolutions will not require Candy',
            value: 'Les évolutions par échange ne coûtent aucun Bonbon',
            result: 'Les évolutions par échange ne coûtent aucun Bonbon',
            note: 'Une phrase exacte : elle ne corrige que ce texte-là, mot pour mot.',
          },
        ],
      },
      {
        id: 'models',
        icon: '🧩',
        title: 'Phrases modèles et balises',
        paras: [
          'Beaucoup de phrases reviennent avec juste un Pokémon, un nombre, une heure ou une attaque qui change. Ouvre la section « 🔁 Réutiliser pour d’autres événements » pour créer un modèle qui servira à tous les prochains événements.',
          'Le bouton « ✨ Rendre générique » remplace automatiquement les noms de Pokémon, nombres (même écrits en lettres comme « six » ou « three »), heures et types dans l’anglais ET dans ta traduction française. Tu peux aussi sélectionner un mot puis toucher une puce balise sans rien taper au clavier.',
        ],
        examples: [
          {
            source: 'Increased chance to encounter $(pokemon) in the wild',
            value: '$(pokemon) apparaît plus souvent dans la nature',
            result: 'Évoli apparaît plus souvent dans la nature',
            note: 'Pour « Increased chance to encounter Eevee in the wild », et pareil avec n’importe quel Pokémon.',
          },
          {
            source: 'Up to $(nombre) Special Trades per day',
            value: 'Jusqu’à $(nombre) échanges spéciaux par jour',
            result: 'Jusqu’à 6 échanges spéciaux par jour',
            note: 'Marche avec « 6 » comme avec « six » écrit en lettres.',
          },
          {
            source: 'Evolve $(pokemon) to learn $(attaque)',
            value: 'Fais évoluer $(pokemon) pour apprendre $(attaque)',
            result: 'Fais évoluer Météno pour apprendre Pouvoir Lunaire +',
          },
          {
            source: 'Raid Hour from $(heure) to $(heure)',
            value: 'Heure de raids de $(heure) à $(heure)',
            result: 'Heure de raids de 18h00 à 19h00',
            note: 'Plusieurs balises du même type sont remplies dans l’ordre.',
          },
        ],
      },
      {
        id: 'tags',
        icon: '🏷️',
        title: 'Les balises',
        paras: ['Pas besoin de les taper à la main : clique sur les puces sous le champ. Chaque balise reprend ce que la phrase anglaise contient à cet endroit et le traduit :'],
        tags: [
          { tag: '$(pokemon)', catches: 'un ou plusieurs noms de Pokémon (« Pikachu and Eevee »)', becomes: 'leurs noms français (« Pikachu et Évoli »)' },
          { tag: '$(forme)', catches: 'une forme ou un costume (« Alolan », « Holiday Attire »)', becomes: 'son nom français' },
          { tag: '$(attaque)', catches: 'un nom d’attaque (« Moonblast+ », « Hydro Cannon »)', becomes: 'son nom français (« Pouvoir Lunaire + », « Hydroblast »)' },
          { tag: '$(type)', catches: 'un ou plusieurs types (« Fairy », « Water- and Flying »)', becomes: 'leurs noms français (« Fée », « Eau et Vol »)' },
          { tag: '$(objet)', catches: 'un objet du jeu (« Lure Module », « 2 Incense »)', becomes: 'son nom français (« Module Leurre », « 2 Encens »)' },
          { tag: '$(nombre)', catches: 'un chiffre ou un nombre en lettres (« 1,000 », « 3 », « six »)', becomes: 'le chiffre à la française (« 1 000 », « 3 », « 6 »)' },
          { tag: '$(heure)', catches: 'une heure (« 5:00 p.m. », « 11 a.m. »)', becomes: 'l’heure sur 24 h (« 17h00 »)' },
          { tag: '$(date)', catches: 'une date ou un jour (« Saturday, December 12 »)', becomes: 'la date française (« samedi 12 décembre »)' },
          { tag: '$(texte)', catches: 'n’importe quel passage', becomes: 'sa traduction automatique' },
        ],
        bullets: [
          'Sous « Ta traduction », seules les balises présentes dans le modèle anglais sont proposées : impossible de se tromper.',
          'Si ton modèle capture une balise mais que tu oublies de la placer en français, un bandeau orange te prévient avant d’enregistrer.',
          'L’aperçu vert montre le rendu exact sur cet événement + un exemple fictif pour vérifier que ton modèle s’adapte bien ailleurs.',
        ],
      },
      {
        id: 'scope',
        icon: '🎯',
        title: 'Pour tous les événements, ou un seul',
        paras: [
          'Par défaut, une correction vaut pour tous les événements. Coche « Seulement pour cet événement » quand la bonne traduction dépend du contexte (un nom d’événement, une formule propre à une collaboration).',
          'Quand plusieurs corrections pourraient s’appliquer au même texte, l’appli prend, dans l’ordre :',
        ],
        bullets: [
          '1. la phrase exacte faite pour cet événement ;',
          '2. la phrase exacte faite pour tous les événements ;',
          '3. la phrase modèle qui colle, celle de l’événement d’abord, puis la plus précise (celle qui a le plus de mots hors balises).',
        ],
      },
      {
        id: 'mon',
        icon: '🔎',
        title: 'Corriger un Pokémon mal reconnu',
        paras: [
          'En mode correction, touche un Pokémon dont la forme est mal lue (mauvais costume, mauvaise forme régionale, Météno au mauvais noyau…) : choisis sa forme exacte dans la liste. La correction vaut pour cette image et ce nom, partout où ils apparaissent.',
          '« Forme inconnue » sert quand personne ne peut savoir laquelle c’est (Météno Forme Météore cache son noyau) : le Pokémon reste affiché, mais aucune chasse ne lui correspondra, pour ne pas envoyer de fausses alertes.',
        ],
        bullets: ['Ça compte : la forme lue décide des chasses (« Me manque », « Pour moi », alertes) et des sorties automatiques par événement.'],
      },
      {
        id: 'undo',
        icon: '↩️',
        title: 'Revenir en arrière',
        paras: [
          'Rouvre le texte ou le Pokémon corrigé : le bouton « Revenir à l’automatique » supprime ta correction et rend la main aux règles.',
          'Chaque correction et chaque retour à l’automatique sont écrits dans le journal admin, avec leur auteur.',
        ],
      },
      {
        id: 'tips',
        icon: '💡',
        title: 'Bonnes habitudes',
        paras: [],
        bullets: [
          'Une phrase qui reviendra (bonus, durées, horaires) : fais-en un modèle plutôt qu’une phrase exacte.',
          'Garde les noms officiels du jeu en français : Poussière Étoile, Bonbon, Bonbon L, Module Leurre, Passe de Raid à distance, Méga-Énergie…',
          'Une heure à la française s’écrit « 17h00 » : laisse la balise $(heure) s’en charger.',
          'Vérifie toujours l’aperçu avant d’enregistrer : c’est exactement ce que verront les joueurs.',
          'Un doute sur une formulation ? Mieux vaut « Seulement pour cet événement » qu’une correction trop large.',
        ],
      },
    ],
  },
  en: {
    title: 'Translation guide',
    intro:
      'Events come from English blogs (Leek Duck, Serebii) that write freely. The app translates them with automatic rules; when they get it wrong, you type the right French once, and it applies everywhere, for everyone.',
    toc: 'Contents',
    labels: { source: 'Original sentence', value: 'Your French', result: 'What players will see', tag: 'Tag', catches: 'Takes', becomes: 'Becomes' },
    sections: [
      {
        id: 'what',
        icon: '🌍',
        title: 'What a fix does',
        paras: ['A fix replaces the automatic translation of one text, wherever it shows:'],
        bullets: [
          'event sheets, the “This week” calendar and the Raids tab;',
          'shared infographics (PNG picture and PDF);',
          'the calendar export (.ics) and notifications;',
          'for every player, as soon as they reload the app (and at once for you).',
        ],
      },
      {
        id: 'where',
        icon: '✏️',
        title: 'Where to fix',
        paras: [
          'Open an event sheet: at the top, tap “✏️ Fix”. The sheet switches to fix mode: texts and Pokémon become tappable.',
          'Tap the badly translated text (or the misread Pokémon): a sheet opens to fix it. Tap “Done” to leave fix mode.',
        ],
      },
      {
        id: 'text',
        icon: '📝',
        title: 'Fixing a text, step by step',
        paras: ['By default, the sheet keeps things simple:'],
        bullets: [
          '“Original English text”: read-only for reference, so you cannot break matching by mistake.',
          '“Your French”: pre-filled with the automatic translation — fix it and tap “Save”.',
          'Once edited, the automatic translation stays visible right below with a “Use this” button.',
        ],
        examples: [
          {
            source: 'Trade evolutions will not require Candy',
            value: 'Les évolutions par échange ne coûtent aucun Bonbon',
            result: 'Les évolutions par échange ne coûtent aucun Bonbon',
            note: 'An exact sentence: it only fixes that very text, word for word.',
          },
        ],
      },
      {
        id: 'models',
        icon: '🧩',
        title: 'Sentence models and tags',
        paras: [
          'Many sentences come back with only a Pokémon, a number, a time or a move changing. Open “🔁 Reuse for other events” to build a reusable model.',
          '“✨ Make it generic” automatically replaces Pokémon names, numbers (including written words like “six” or “three”), times and types in BOTH English and your French translation. You can also highlight any word and tap a tag chip without typing syntax.',
        ],
        examples: [
          {
            source: 'Increased chance to encounter $(pokemon) in the wild',
            value: '$(pokemon) apparaît plus souvent dans la nature',
            result: 'Évoli apparaît plus souvent dans la nature',
            note: 'For “Increased chance to encounter Eevee in the wild”, and the same with any Pokémon.',
          },
          {
            source: 'Up to $(nombre) Special Trades per day',
            value: 'Jusqu’à $(nombre) échanges spéciaux par jour',
            result: 'Jusqu’à 6 échanges spéciaux par jour',
            note: 'Works for both digits (“6”) and English words (“six”).',
          },
          {
            source: 'Evolve $(pokemon) to learn $(attaque)',
            value: 'Fais évoluer $(pokemon) pour apprendre $(attaque)',
            result: 'Fais évoluer Météno pour apprendre Pouvoir Lunaire +',
          },
          {
            source: 'Raid Hour from $(heure) to $(heure)',
            value: 'Heure de raids de $(heure) à $(heure)',
            result: 'Heure de raids de 18h00 à 19h00',
            note: 'Several tags of the same kind are filled in order.',
          },
        ],
      },
      {
        id: 'tags',
        icon: '🏷️',
        title: 'The tags',
        paras: ['No need to type them by hand: tap the tag chips under the field. Each tag captures what the English sentence holds there and translates it:'],
        tags: [
          { tag: '$(pokemon)', catches: 'one or more Pokémon names (“Pikachu and Eevee”)', becomes: 'their French names (“Pikachu et Évoli”)' },
          { tag: '$(forme)', catches: 'a form or costume (“Alolan”, “Holiday Attire”)', becomes: 'its French name' },
          { tag: '$(attaque)', catches: 'a move name (“Moonblast+”, “Hydro Cannon”)', becomes: 'its French name (“Pouvoir Lunaire +”, “Hydroblast”)' },
          { tag: '$(type)', catches: 'one or more types (“Fairy”, “Water- and Flying”)', becomes: 'their French names (“Fée”, “Eau et Vol”)' },
          { tag: '$(objet)', catches: 'an in-game item (“Lure Module”, “2 Incense”)', becomes: 'its French name (“Module Leurre”, “2 Encens”)' },
          { tag: '$(nombre)', catches: 'digits or English words (“1,000”, “3”, “six”)', becomes: 'French numerals (“1 000”, “3”, “6”)' },
          { tag: '$(heure)', catches: 'a time (“5:00 p.m.”, “11 a.m.”)', becomes: 'the 24-hour time (“17h00”)' },
          { tag: '$(date)', catches: 'a date or weekday (“Saturday, December 12”)', becomes: 'the French date (“samedi 12 décembre”)' },
          { tag: '$(texte)', catches: 'any passage', becomes: 'its automatic translation' },
        ],
        bullets: [
          'Under “Your French”, only tags present in the English model are offered so you cannot insert an invalid tag.',
          'If your model captures a tag you forgot to use in French, an amber warning alerts you before saving.',
          'The green preview shows both the exact result on this event and a sample preview on another event.',
        ],
      },
      {
        id: 'scope',
        icon: '🎯',
        title: 'For every event, or one only',
        paras: [
          'By default, a fix applies to every event. Tick “Only for this event” when the right French depends on the context (an event name, a wording proper to a collaboration).',
          'When several fixes could apply to the same text, the app takes, in this order:',
        ],
        bullets: [
          '1. the exact sentence made for this event;',
          '2. the exact sentence made for every event;',
          '3. the sentence model that fits, the event’s first, then the most precise (the one with the most words outside tags).',
        ],
      },
      {
        id: 'mon',
        icon: '🔎',
        title: 'Fixing a misread Pokémon',
        paras: [
          'In fix mode, tap a Pokémon whose form is misread (wrong costume, wrong regional form, Minior with the wrong core…): pick its exact form in the list. The fix applies to that picture and name, wherever they show.',
          '“Unknown form” is for when nobody can tell which it is (Meteor Form Minior hides its core): the Pokémon still shows, but no hunt will match it, so no false alerts go out.',
        ],
        bullets: ['It matters: the form read decides hunts (“Missing”, “For me”, alerts) and automatic releases by event.'],
      },
      {
        id: 'undo',
        icon: '↩️',
        title: 'Going back',
        paras: [
          'Open the fixed text or Pokémon again: “Back to automatic” removes your fix and hands back to the rules.',
          'Every fix and every return to automatic is written in the admin journal, with its author.',
        ],
      },
      {
        id: 'tips',
        icon: '💡',
        title: 'Good habits',
        paras: [],
        bullets: [
          'A sentence that will come back (bonuses, durations, times): make it a model rather than an exact sentence.',
          'Keep the game’s official French names: Poussière Étoile, Bonbon, Bonbon L, Module Leurre, Passe de Raid à distance, Méga-Énergie…',
          'A French time is written “17h00”: let the $(heure) tag do it.',
          'Always check the preview before saving: it is exactly what players will see.',
          'Unsure about a wording? “Only for this event” is better than too broad a fix.',
        ],
      },
    ],
  },
};

/** The guide, in a sheet. */
export function FixGuideSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { lang } = useLang();
  const g = GUIDES[lang];
  const refs = useRef<Record<string, HTMLElement | null>>({});
  return (
    <Sheet open={open} onClose={onClose} title={`📘 ${g.title}`}>
      {open && (
        <div className="space-y-5">
          <p className="text-sm leading-relaxed text-ink-2">{g.intro}</p>
          <nav aria-label={g.toc}>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-3">{g.toc}</p>
            <div className="flex flex-wrap gap-1.5">
              {g.sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => refs.current[s.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-ink-2 hover:border-ink-3"
                >
                  <span aria-hidden="true">{s.icon}</span> {s.title}
                </button>
              ))}
            </div>
          </nav>
          {g.sections.map((s) => (
            <section key={s.id} ref={(el) => { refs.current[s.id] = el; }} className="scroll-mt-4 space-y-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <span aria-hidden="true">{s.icon}</span>
                {s.title}
              </h3>
              {s.paras.map((p) => <p key={p} className="text-sm leading-relaxed text-ink-2">{p}</p>)}
              {s.tags && (
                <div className="overflow-hidden rounded-xl border border-line">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-paper-2 text-ink-3">
                      <tr>
                        <th className="px-2 py-1.5 font-semibold">{g.labels.tag}</th>
                        <th className="px-2 py-1.5 font-semibold">{g.labels.catches}</th>
                        <th className="px-2 py-1.5 font-semibold">{g.labels.becomes}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.tags.map((row) => (
                        <tr key={row.tag} className="border-t border-line align-top">
                          <td className="whitespace-nowrap px-2 py-1.5 font-mono font-semibold text-sky">{row.tag}</td>
                          <td className="px-2 py-1.5 text-ink-2">{row.catches}</td>
                          <td className="px-2 py-1.5 text-ink-2">{row.becomes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {s.bullets && (
                <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-2">
                  {s.bullets.map((b) => <li key={b} className={/^\d\./.test(b) ? 'list-none -ml-4' : ''}>{b}</li>)}
                </ul>
              )}
              {s.examples?.map((ex) => (
                <div key={ex.source} className="space-y-1.5 rounded-xl border border-line bg-paper-2/40 p-3 text-xs">
                  <div>
                    <p className="font-semibold text-ink-3">{g.labels.source}</p>
                    <p className="font-mono text-ink">{ex.source}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-ink-3">{g.labels.value}</p>
                    <p className="font-mono text-ink">{ex.value}</p>
                  </div>
                  {ex.result && (
                    <div className="rounded-lg bg-go-soft/50 px-2 py-1.5">
                      <p className="font-semibold text-go-ink">{g.labels.result}</p>
                      <p className="text-ink">{ex.result}</p>
                    </div>
                  )}
                  {ex.note && <p className="text-ink-3">{ex.note}</p>}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </Sheet>
  );
}

/** A small link that opens the guide (in the fix bar and the fix sheets). */
export function FixGuideLink({ onOpen, className = '' }: { onOpen: () => void; className?: string }) {
  const t = useT();
  return (
    <button type="button" onClick={onOpen} className={`text-xs font-semibold text-sky hover:underline ${className}`}>
      📘 {t.fix_guide_open}
    </button>
  );
}
