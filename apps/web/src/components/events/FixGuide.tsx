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
        paras: ['La fenêtre montre trois choses :'],
        bullets: [
          '« Phrase d’origine » : l’anglais tel que la source l’écrit. C’est lui qui est reconnu, à l’espace et aux majuscules près.',
          '« Traduction automatique » : ce que donnent les règles, pour comparer.',
          '« Ta traduction » : pré-remplie avec la traduction automatique, corrige-la.',
          'Dessous, l’aperçu « Ici, ça donnera » montre le résultat exact sur ce texte. Vérifie-le avant d’enregistrer.',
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
          'Beaucoup de phrases reviennent avec juste un Pokémon, une heure ou un nombre qui change. Plutôt que de corriger chaque version, remplace la partie qui change par une balise : ta correction servira à toutes les phrases de cette forme, à chaque événement.',
          'Le bouton « Rendre générique » le fait pour toi : il remplace les noms de Pokémon, les heures et les nombres par leurs balises. Relis ensuite la phrase d’origine et ta traduction, et place la même balise au bon endroit en français.',
        ],
        examples: [
          {
            source: 'Increased chance to encounter $(pokemon) in the wild',
            value: '$(pokemon) apparaît plus souvent dans la nature',
            result: 'Évoli apparaît plus souvent dans la nature',
            note: 'Pour « Increased chance to encounter Eevee in the wild », et pareil avec n’importe quel Pokémon.',
          },
          {
            source: 'Lure Modules activated during the event will last $(nombre) minutes',
            value: 'Les Modules Leurres activés pendant l’événement durent $(nombre) minutes',
            result: 'Les Modules Leurres activés pendant l’événement durent 60 minutes',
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
        paras: ['Chaque balise reprend ce que la phrase anglaise contient à cet endroit, et le traduit avec les règles de l’appli :'],
        tags: [
          { tag: '$(pokemon)', catches: 'un ou plusieurs noms de Pokémon (« Pikachu and Eevee »)', becomes: 'leurs noms français (« Pikachu et Évoli »)' },
          { tag: '$(forme)', catches: 'une forme ou un costume (« Alolan », « Holiday Attire »)', becomes: 'son nom français' },
          { tag: '$(heure)', catches: 'une heure (« 5:00 p.m. », « 11 a.m. »)', becomes: 'l’heure sur 24 h (« 17h00 »)' },
          { tag: '$(date)', catches: 'une date (« Saturday, December 12 »)', becomes: 'la date française (« samedi 12 décembre »)' },
          { tag: '$(nombre)', catches: 'un nombre (« 1,000 », « 3 »)', becomes: 'le même nombre, à la française (« 1 000 »)' },
          { tag: '$(texte)', catches: 'n’importe quel passage', becomes: 'sa traduction automatique' },
        ],
        bullets: [
          'Ta traduction ne peut utiliser que des balises présentes dans la phrase d’origine : sinon l’enregistrement est refusé.',
          'Tu peux laisser une balise de côté en français (si le passage n’a pas besoin d’être répété), mais pas en inventer une.',
          'Si l’aperçu dit « La phrase modèle ne correspond plus à ce texte », un mot hors balise ne colle plus à l’anglais : relis la phrase d’origine.',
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
        paras: ['The sheet shows three things:'],
        bullets: [
          '“Original sentence”: the English as the source writes it. It is what is matched, spaces and case aside.',
          '“Automatic translation”: what the rules give, to compare.',
          '“Your French”: filled with the automatic translation, fix it.',
          'Below, the “Here it gives” preview shows the exact result on this text. Check it before saving.',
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
          'Many sentences come back with only a Pokémon, a time or a number changing. Rather than fixing each version, replace the changing part with a tag: your fix will serve every sentence of that shape, in every event.',
          'The “Make it generic” button does it for you: it replaces Pokémon names, times and numbers with their tags. Then read the original sentence and your French again, and put the same tag at the right place in French.',
        ],
        examples: [
          {
            source: 'Increased chance to encounter $(pokemon) in the wild',
            value: '$(pokemon) apparaît plus souvent dans la nature',
            result: 'Évoli apparaît plus souvent dans la nature',
            note: 'For “Increased chance to encounter Eevee in the wild”, and the same with any Pokémon.',
          },
          {
            source: 'Lure Modules activated during the event will last $(nombre) minutes',
            value: 'Les Modules Leurres activés pendant l’événement durent $(nombre) minutes',
            result: 'Les Modules Leurres activés pendant l’événement durent 60 minutes',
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
        paras: ['Each tag takes what the English sentence holds at that place, and translates it with the app’s rules:'],
        tags: [
          { tag: '$(pokemon)', catches: 'one or more Pokémon names (“Pikachu and Eevee”)', becomes: 'their French names (“Pikachu et Évoli”)' },
          { tag: '$(forme)', catches: 'a form or costume (“Alolan”, “Holiday Attire”)', becomes: 'its French name' },
          { tag: '$(heure)', catches: 'a time (“5:00 p.m.”, “11 a.m.”)', becomes: 'the 24-hour time (“17h00”)' },
          { tag: '$(date)', catches: 'a date (“Saturday, December 12”)', becomes: 'the French date (“samedi 12 décembre”)' },
          { tag: '$(nombre)', catches: 'a number (“1,000”, “3”)', becomes: 'the same number, French style (“1 000”)' },
          { tag: '$(texte)', catches: 'any passage', becomes: 'its automatic translation' },
        ],
        bullets: [
          'Your French may only use tags the original sentence has: otherwise saving is refused.',
          'You may leave a tag out in French (when the passage need not be repeated), not invent one.',
          'If the preview says “The model no longer fits this text”, a word outside the tags no longer matches the English: read the original sentence again.',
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
