/**
 * What's new, in players' words: the newest first. Add an entry (with a new id and version) for each update worth
 * telling; players see the ones they have not seen yet in a banner, and all of them in About (by version or by date).
 */
export interface ChangelogEntry {
  id: string;
  /** Release version shown alongside the date (e.g. "1.8", "1.7.11"). */
  version: string;
  /** Day of the update (YYYY-MM-DD). */
  date: string;
  /** What is new. */
  fr: string[];
  en: string[];
  /** What was fixed, told apart. */
  fixes?: { fr: string[]; en: string[] };
  /**
   * Show in the startup "What's new" banner.
   * Defaults to true when the update adds new features, and false when it only contains bug fixes.
   */
  banner?: boolean;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-12-03-v1-7-12',
    version: '1.7.12',
    date: '2026-12-03',
    fr: [
      'Événements plus clairs : une seule barre de filtres au-dessus des fiches (En cours, À venir, catégories, Mes chasses et Masquer les locaux), cartes allégées et bandeau « chasses actives » plus discret.',
      'Combats Max et Raids enrichis : l’onglet Dynamax affiche les vrais Pokémon et bonus de chaque événement, les Raids gagnent un filtre « Shiny possible », et les fiches d’événements précisent les créneaux horaires de chaque groupe de boss.',
      'Onglet Jeu allégé : « Pour moi » affiche uniquement tes collections sans le bouton « Attrapé » superflu, et « Ligue de combat » n’est plus en double dans Outils (tout reste dans PvP).',
      'Traductions gérants plus simples : mode direct par défaut, puces balises cliquables, nouvelles balises Attaque / Type / Objet, nombres en lettres (« six », « three »…) reconnus et synchro automatique du français.',
    ],
    en: [
      'Cleaner Events view: a single filter bar above event cards (Now, Upcoming, categories, My hunts and Hide local), lighter cards, and a more compact active hunts strip.',
      'Richer Max Battles and Raids: the Dynamax tab shows each event’s actual Pokémon and bonuses, Raids get a “Shiny possible” filter, and event sheets show the time windows of each raid boss group.',
      'Slimmer Game tab: “For me” shows only your collection links without the extra “Caught” button, and “Battle League” is no longer duplicated under Tools (everything lives in PvP).',
      'Simpler manager translations: plain mode by default, clickable tag chips, new Move / Type / Item tags, English number words (“six”, “three”…) supported, and automatic French tag sync.',
    ],
    fixes: {
      fr: [
        'Journée de Raids spéciale clones & Mewtwo en Armure : tes Pokémon Clones et Mewtwo (Armure) avec un tag (Chanceux, 100 %…) ressortent bien comme cibles dans Raids et « Pour moi », et Mewtwo (Armure) a ses propres statistiques, ses vrais PC de raid (1 740–1 821) et ses contres dédiés.',
        'Ma semaine & fiches d’événements : les événements renommés gardent leur vrai titre et leur fiche complète, les corrections maison s’appliquent dans tous les onglets de Jeu, et toucher un boss dans « Pour moi » ouvre ses contres sur le bon niveau de raid.',
      ],
      en: [
        'Clone Special Raid Day & Armored Mewtwo: your Clone Pokémon and Armored Mewtwo tagged as Lucky, 100%… now highlight as active hunts in Raids and “For me”, and Armored Mewtwo has its own stats, accurate Raid CP (1,740–1,821), and dedicated counters.',
        'This week & event sheets: renamed events keep their full title and details, house translation fixes apply across every Game tab, and tapping a boss in “For me” opens counters on the right raid tier.',
      ],
    },
  },
  {
    id: '2026-12-01-v1-7-11',
    version: '1.7.11',
    date: '2026-12-01',
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Événements terminés : un événement dont la source retire les dates (comme Souhaits du crépuscule) s’arrête bien au lieu de rester affiché en cours sans date.',
        'Journées de Raids : les événements renommés (comme la Journée de Raids spéciale clones) apparaissent dans Raids et « Pour moi » sans doublon, avec les créneaux horaires de chaque groupe et les noms français.',
        'Pokédex complet : toutes les 1 025 espèces sont bien listées (Paragruel inclus).',
        'Confort : tirer la page vers le bas ne recharge plus l’appli par erreur sur Android, et une médaille gagnée ne masque plus la confirmation de ton action.',
      ],
      en: [
        'Ended events: an event whose dates disappear from the source (such as Twilight Wishes) ends properly instead of staying live without dates.',
        'Raid Days: renamed events (such as Clone Special Raid Day) show in Raids and “For me” without duplicates, with per-group hours and proper names.',
        'Complete Pokédex: all 1,025 species are listed (including Basculegion).',
        'Polish: pulling down no longer reloads the app by accident on Android, and winning a medal no longer hides the confirmation of what you just did.',
      ],
    },
  },
  {
    id: '2026-11-30-v1-7',
    version: '1.7',
    date: '2026-11-30',
    fr: [
      'Médailles secrètes : elles restent cachées jusqu’à ce que tu les obtiennes, puis s’ajoutent à tes médailles dans Moi. Certaines récompensent ce que tu fais pour l’appli et avec tes amis, d’autres des collections complètes… et une médaille gagnée ne se perd jamais. Tes amis voient les tiennes sur ton profil.',
      'Plus besoin de code ami pour ajouter quelqu’un : dans Amis › Ajouter, tu vois maintenant la liste de tous les dresseurs de l’appli. Trouve ton ami, touche « Ajouter », et il n’a plus qu’à accepter ta demande. Tu préfères ne pas être dans cette liste ? Désactive « Je suis visible dans l’annuaire » : on pourra toujours t’ajouter avec ton code ami.',
      'Des secrets se sont glissés un peu partout dans l’appli. Certains débloquent même des thèmes qu’on ne trouve nulle part ailleurs. À toi de chercher.',
    ],
    en: [
      'Secret medals: they stay hidden until you win them, then join your medals in Me. Some reward what you do for the app and with your friends, others whole collections… and a medal won is never lost. Your friends see yours on your profile.',
      'No friend code needed to add someone anymore: Friends › Add now shows every trainer on the app. Find your friend, tap “Add”, and they just have to accept your request. Rather not be in that list? Turn off “I am visible in the directory”: you can still be added with your friend code.',
      'Secrets have slipped in all over the app. Some even unlock themes you won’t find anywhere else. Go look for them.',
    ],
  },
  {
    id: '2026-11-30-v1-6',
    version: '1.6',
    date: '2026-11-30',
    fr: [
      'Les collections créées à partir d’un modèle suivent le jeu : les nouvelles sorties (Méga, Gigamax, costumes, Dynamax, shinies…) s’y ajoutent toutes seules à chaque mise à jour du Pokédex, sans jamais remettre ce que tu as retiré. Une collection existante peut aussi suivre les nouveautés depuis ses réglages (« Les nouveaux costumes », « Les nouvelles Méga »…).',
      'Plus lisible dans tous les thèmes, clairs comme sombres : pastilles, boutons, onglet actif et en-tête bien contrastés, champs de saisie mieux délimités, plus de texte minuscule.',
      'Les gérants peuvent corriger directement dans l’appli une traduction ou un Pokémon mal lu dans un événement : la correction vaut pour tout le monde.',
    ],
    en: [
      'Collections made from a template keep up with the game: new releases (Megas, Gigantamax, costumes, Dynamax, shinies…) are added by themselves with each Pokédex update, never bringing back what you removed. An existing collection can also follow new releases from its settings (“New costumes”, “New Megas”…).',
      'Easier to read in every theme, light and dark: badges, buttons, the active tab and the header stand out clearly, input fields are better outlined, no more tiny text.',
      'Managers can fix a translation or a misread Pokémon in an event right in the app: the fix applies for everyone.',
    ],
    fixes: {
      fr: [
        'Événements : les Lundis Max affichent de nouveau leur Pokémon Dynamax, et Météno Forme Météore n’est plus pris pour Météno Noyau Bleu (fausses alertes de chasse, mauvaise image dans l’infographie). Les formes dont le nom a un tiret ou une apostrophe (Plumeline Style Pom-Pom, Style Pa’u…) sont reconnues, et une forme inconnue n’est plus prise pour une autre.',
        'Ouvrir un événement ne fait plus remonter la page tout en haut.',
      ],
      en: [
        'Events: Max Mondays show their Dynamax Pokémon again, and Meteor Form Minior is no longer taken for Blue Core Minior (wrong hunt alerts, wrong picture in the infographic). Forms whose name has a hyphen or an apostrophe (Oricorio’s Pom-Pom Style, Pa’u Style…) are recognised, and an unknown form is no longer taken for another one.',
        'Opening an event no longer sends the page back to the top.',
      ],
    },
  },
  {
    id: '2026-11-29-v1-5-all',
    version: '1.5',
    date: '2026-11-29',
    fr: [
      'Tags : mets-en plusieurs sur un même Pokémon (100 %, Chanceux, Obscur…) ou crée les tiens, et change-les depuis le menu d’une carte ou pour plusieurs à la fois avec Sélectionner. Un tag pas encore possible dans le jeu (un Mew chanceux…) est gardé avec un ⏳, qui part tout seul le jour où il devient possible. Pareil pour un shiny ou une forme pas encore sortis : ils restent dans tes collections avec un ⏳ au lieu de disparaître.',
      'Nouveaux modèles de collection, rangés par thème : Tout le Pokédex, 100 %, Obscurs, XXL et XXS, Légendaires, Costumes shiny ou chanceux, Méga, Gigamax et Dynamax séparés, Zarbi, Prismillon…',
      'Médailles (dans Moi) : le platine correspond à tout ce qui existe dans le jeu et monte avec les nouvelles sorties, avec des paliers réguliers. Nouvelles médailles Parfaits (100 %), Dynamax et Gigamax, et un palier secret à découvrir sur les collections les plus dures.',
      'Raids : les PC à 100 % et le nombre de joueurs conseillé pour chaque boss.',
      'Pour moi : quand un Pokémon est cherché dans plusieurs collections, touche « +2 » pour les voir toutes et marquer « Attrapé » dans celle que tu veux.',
      'Rejoins le Discord de l’appli depuis À propos.',
    ],
    en: [
      'Tags: put several on one Pokémon (100%, Lucky, Shadow…) or make your own, and change them from a card’s menu or for many at once with Select. A tag not possible in the game yet (a Lucky Mew…) is kept with a ⏳, which goes away by itself the day it becomes possible. Same for a shiny or a form not out yet: it stays in your collections with a ⏳ instead of disappearing.',
      'New collection templates, sorted by theme: the whole Pokédex, 100%, Shadow, XXL and XXS, Legendaries, shiny or Lucky costumes, Mega, Gigantamax and Dynamax apart, Unown, Vivillon…',
      'Medals (in Me): Platinum is everything that exists in the game and rises with new releases, with steady tiers. New Perfect (100%), Dynamax and Gigantamax medals, and a secret tier to find on the hardest collections.',
      'Raids: 100% CP and the suggested number of players for each boss.',
      'For me: when a Pokémon is wanted in several collections, tap “+2” to see them all and mark it Caught in the one you choose.',
      'Join the app’s Discord from About.',
    ],
  },
  {
    id: '2026-11-27-v1-4',
    version: '1.4',
    date: '2026-11-27',
    fr: [
      'Retrouve le programme complet de la semaine avec les bonus de chaque jour.',
      'Découvre les événements locaux et exclusifs dans le monde avec leurs pays.',
      'Masque les événements locaux en un clic, ou filtre pour ne voir qu’eux.',
      'Ajoute un événement à ton agenda en un clic avec ses horaires et un rappel.',
    ],
    en: [
      'See your full weekly schedule with every recurring daily bonus at a glance.',
      'Spot local and country-exclusive events around the world with their flags.',
      'Hide local events in one tap, or filter to browse only local ones.',
      'Add any event to your calendar in one tap with local times and a reminder.',
    ],
    fixes: {
      fr: [
        'Fais défiler une fiche d’événement en douceur sans faire bouger la page derrière.',
      ],
      en: [
        'Scroll smoothly inside event sheets without moving the page behind.',
      ],
    },
  },
  {
    id: '2026-11-27-v1-3-2',
    version: '1.3.2',
    date: '2026-11-27',
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Les petits sons au clic refonctionnent sur téléphone et ordinateur.',
        'Les cris des Pokémon se lancent de nouveau sans coupure.',
      ],
      en: [
        'App tap and celebration sounds work reliably again on phone and desktop.',
        'Pokémon cries play smoothly again without cutting out.',
      ],
    },
  },
  {
    id: '2026-11-27-v1-3-1',
    version: '1.3.1',
    date: '2026-11-27',
    fr: [
      'Ajoute tes Pokémon plus vite avec un seul bouton « + Ajouter » et un mode 1 clic.',
      'Débloque 26 médailles inspirées des vrais Pokédex du jeu jusqu’au niveau Platine.',
      'Coche tes captures directement dans « Pour moi » et reconnais les sbires Rocket à leurs phrases.',
      'Consulte les coupes de la Ligue Combat GO de la semaine dans l’onglet PvP.',
      'Retrouve tes amis par recherche et tes cartes postales Prismillon dans leur propre onglet.',
    ],
    en: [
      'Add Pokémon faster with one “+ Add” button and a 1-tap mode in the Pokédex.',
      'Unlock 26 medals inspired by the in-game Pokédexes all the way to Platinum.',
      'Tick catches right from “For me” and spot Rocket grunts by their catchphrases.',
      'Check this week’s GO Battle League cups right inside the PvP tab.',
      'Search your friends and manage your Vivillon postcards in their own tab.',
    ],
  },
  {
    id: '2026-11-26-v1-3',
    version: '1.3',
    date: '2026-11-27',
    fr: [
      'Suis les événements du moment avec le calendrier « Ma semaine » et des fiches illustrées à partager.',
      'Retrouve toutes tes chasses en cours au même endroit dans le nouvel onglet « Pour moi ».',
      'Partage tes cartes postales Prismillon et trouve des dresseurs ayant les motifs qu’il te manque.',
      'Marque tes Amis Chanceux et ouvre le profil complet de tes amis pour voir leurs collections et médailles.',
      'Enregistre tes équipes PvP de 3 Pokémon et calcule exactement tes coûts en poussières et bonbons.',
    ],
    en: [
      'Follow current events with the “This week” calendar and shareable visual event sheets.',
      'See all your active hunts in one place in the new “For me” tab.',
      'Share your Vivillon postcards and find trainers with the patterns you still need.',
      'Mark Lucky Friends and open any friend’s profile to view their collections and medals.',
      'Save your 3-Pokémon PvP teams and calculate exact Stardust and Candy power-up costs.',
    ],
  },
  {
    id: '2026-11-26-hunts-startup',
    version: '1.2.1',
    date: '2026-11-26',
    fr: [
      'Choisis sur quelle page ouvrir l’appli dès le lancement dans Moi.',
      'Active l’option pré-évolutions sur une collection pour être prévenu dès qu’une pré-évolution apparaît.',
    ],
    en: [
      'Pick which page the app opens on first in Me.',
      'Turn on pre-evolutions per collection to get alerted when a safe pre-evolution spawns.',
    ],
    fixes: {
      fr: [
        'Tes chasses reconnaissent maintenant la forme, le costume, Méga, Gigamax et Obscur exacts.',
      ],
      en: [
        'Your hunts now match the exact form, costume, Mega, Gigantamax and Shadow.',
      ],
    },
  },
  {
    id: '2026-11-26-ux',
    version: '1.2',
    date: '2026-11-26',
    fr: [
      'Crée une collection en un clin d’œil avec des modèles prêts à l’emploi et ajoute des notes perso.',
      'Repère tes chasses dans Raids, Œufs, Études et Rocket grâce au badge « Me manque ».',
      'Compare automatiquement vos échanges possibles sur la fiche de chaque ami.',
      'Personnalise l’appli avec de nouveaux thèmes de couleur (Sagesse, Bravoure, Intuition, Rocket, Sakura, Forêt).',
    ],
    en: [
      'Start collections faster with ready-made templates and add personal notes to any Pokémon.',
      'Spot your missing hunts across Raids, Eggs, Research and Rocket with the “Missing” badge.',
      'See automatic trade matches right on each friend’s page.',
      'Customize the app with new color themes (Mystic, Valor, Instinct, Rocket, Sakura, Forest).',
    ],
  },
  {
    id: '2026-11-26-styles',
    version: '1.1',
    date: '2026-11-26',
    fr: [
      'Partage ta collection en image ou en PDF avec le style de ton choix et ton code ami.',
      'Un avertissement t’indique quand certains Pokémon ont plusieurs formes ou couleurs dans une recherche du jeu.',
      'L’appli s’ouvre plus vite sur téléphone avec des couleurs plus lisibles en mode clair comme sombre.',
    ],
    en: [
      'Share your collection as a picture or PDF with your favorite style and friend code.',
      'Get a heads-up when a game search includes Pokémon with multiple forms or colors.',
      'The app opens faster on phones with clearer colors in both light and dark mode.',
    ],
  },
  {
    id: '2026-11-25-dex',
    version: '1.0.2',
    date: '2026-11-25',
    fr: [
      'Touche un Pokémon pour ouvrir sa fiche, avec le bouton « + Ajouter » juste dessous.',
      'Retrouve les évolutions spéciales, Debugant selon ses IV et l’astuce des surnoms d’Évoli.',
    ],
    en: [
      'Tap a Pokémon to open its page, with the “+ Add” button right below.',
      'Check special evolutions, Tyrogue by IVs and Eevee’s nickname trick.',
    ],
    fixes: {
      fr: [
        'En revenant d’une fiche Pokédex, tu retrouves exactement ta recherche et l’endroit où tu étais.',
      ],
      en: [
        'Returning from a Pokédex page keeps your search, filters and exact spot.',
      ],
    },
  },
  {
    id: '2026-11-25-events',
    version: '1.0.1',
    date: '2026-11-25',
    fr: [
      'Les Pokémon liés à un événement en cours ressortent en bleu dans Raids, Œufs, Études et Rocket.',
      'Vois tous les Pokémon qui apparaissent en ce moment et reçois un rappel la veille pour tes chasses.',
    ],
    en: [
      'Current event Pokémon stand out in blue across Raids, Eggs, Research and Rocket.',
      'See every Pokémon spawning right now and get a reminder the day before your hunts arrive.',
    ],
  },
  {
    id: '2026-11-25',
    version: '1.0',
    date: '2026-11-25',
    fr: [
      'Prépare tes raids avec les PC, les types, les meilleurs contres et les prochains boss.',
      'Consulte l’outil Évolutions spéciales (pleines lunes, jour/nuit, quêtes) et la page À propos.',
    ],
    en: [
      'Get ready for raids with CPs, types, best counters and upcoming bosses.',
      'Use the Special Evolutions tool (full moons, day/night, tasks) and check the About page.',
    ],
    fixes: {
      fr: [
        'Écoute les cris des Pokémon sans souci sur iPhone.',
        'Partage ta collection en image avec exactement les mêmes Pokémon que ta recherche du jeu.',
      ],
      en: [
        'Listen to Pokémon cries smoothly on iPhone.',
        'Share your collection picture with the exact same missing Pokémon as your game search.',
      ],
    },
  },
  {
    id: '2026-11-24',
    version: '0.9',
    date: '2026-11-24',
    fr: [
      'Ouvre l’appli instantanément même avec peu de réseau et annule une erreur en un clic.',
      'Range tes collections dans l’ordre que tu veux et cherche un Pokémon dans n’importe quelle liste.',
      'Découpe automatiquement les longues recherches pour les coller facilement sur iPhone.',
    ],
    en: [
      'Open the app right away even on weak signal and undo a mistake in one tap.',
      'Arrange your collections in any order and search inside any list.',
      'Split long game searches automatically so they paste smoothly on iPhone.',
    ],
  },
];

import { useSyncExternalStore } from 'react';

const KEY = 'changelogSeen';
const listeners = new Set<() => void>();

export function seenChangelog(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Whether an entry triggers the startup "What's new" banner (fix-only entries stay silent unless `banner: true`). */
export function showsInBanner(entry: ChangelogEntry): boolean {
  return entry.banner ?? (entry.fr.length > 0 || entry.en.length > 0);
}

/** Pure selector used by `unseenChangelog` (and unit tests): returns unseen banner-triggering entries. */
export function selectUnseenChangelog(entries: readonly ChangelogEntry[], seen: string | null): ChangelogEntry[] {
  if (!seen) {
    const latest = entries.find(showsInBanner);
    return latest ? [latest] : [];
  }
  const i = entries.findIndex((e) => e.id === seen);
  if (i < 0) {
    const latest = entries.find(showsInBanner);
    return latest ? [latest] : [];
  }
  const unseen = entries.slice(0, i);
  return unseen.some(showsInBanner) ? unseen : [];
}

let cachedUnseen: ChangelogEntry[] = selectUnseenChangelog(CHANGELOG, seenChangelog());

export function markChangelogSeen() {
  try {
    localStorage.setItem(KEY, CHANGELOG[0]!.id);
  } catch {}
  cachedUnseen = [];
  listeners.forEach((l) => l());
}

/** The entries not seen on this device; silent fix-only updates do not pop the banner on their own. */
export function unseenChangelog(seen = seenChangelog()): ChangelogEntry[] {
  return selectUnseenChangelog(CHANGELOG, seen);
}

export function useUnseenChangelog(): ChangelogEntry[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => cachedUnseen,
    () => cachedUnseen,
  );
}
