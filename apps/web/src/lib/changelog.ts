/**
 * What's new, in players' words: the newest first. Add an entry (with a new id and version) for each update worth
 * telling; players see the ones they have not seen yet in a banner, and all of them in About (by version or by date).
 */
export interface ChangelogEntry {
  id: string;
  /** Release version shown alongside the date (e.g. "1.3", "1.2.1"). */
  version: string;
  /** Day of the update (YYYY-MM-DD). */
  date: string;
  fr: string[];
  en: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-11-29-v1-5-medals',
    version: '1.5.11',
    date: '2026-11-29',
    fr: [
      'Médailles (dans Moi) : le platine correspond maintenant à tout ce qui existe dans le jeu, et monte tout seul quand de nouveaux Pokémon sortent. Les paliers intermédiaires suivent une progression régulière.',
      'Les collections presque impossibles (100 %, costumes, légendaires shiny…) cachent un palier secret au-dessus du platine. À toi de le trouver !',
      'La médaille Max devient deux médailles : Dynamax (les 58 espèces qui peuvent dynamaxer) et Gigamax (les formes Gigamax sorties).',
      'Tags : tu peux mettre Chanceux, Obscur, Purifié ou Dynamax sur n’importe quel Pokémon. S’il ne peut pas (encore) l’être dans le jeu, l’appli te le signale, et le tag comptera dans les médailles dès que ce sera possible.',
      'Pour moi : quand un Pokémon est cherché dans plusieurs collections, touche « +2 » pour les voir toutes et marquer « Attrapé » dans celle que tu veux.',
      'Nouveaux modèles de collection, rangés par thème : Tout le Pokédex, 100 %, Obscurs, XXL et XXS, Légendaires, Costumes shiny ou chanceux, Méga, Gigamax et Dynamax séparés, Zarbi, Prismillon…',
    ],
    en: [
      'Medals (in Me): Platinum is now everything that exists in the game, and rises by itself when new Pokémon come out. The tiers in between follow a steady progression.',
      'The nearly impossible collections (100%, costumes, shiny legendaries…) hide a secret tier above Platinum. Up to you to find it!',
      'The Max medal becomes two: Dynamax (the 58 species that can Dynamax) and Gigantamax (the released Gigantamax forms).',
      'Tags: put Lucky, Shadow, Purified or Dynamax on any Pokémon. If it cannot (yet) be so in the game, the app tells you, and the tag counts in medals as soon as it can.',
      'For me: when a Pokémon is wanted in several collections, tap “+2” to see them all and mark it Caught in the one you choose.',
      'New collection templates, sorted by theme: the whole Pokédex, 100%, Shadow, XXL and XXS, Legendaries, shiny or Lucky costumes, Mega, Gigantamax and Dynamax apart, Unown, Vivillon…',
    ],
  },
  {
    id: '2026-11-29-v1-5',
    version: '1.5',
    date: '2026-11-29',
    fr: [
      'Mets plusieurs tags sur un même Pokémon (100 %, Chanceux, Obscur…) ou crée les tiens.',
      'Change le tag d’un Pokémon depuis son menu, ou de plusieurs à la fois avec Sélectionner.',
      'Vois les PC à 100 % et combien de joueurs il faut pour chaque raid.',
      'Nouvelle médaille Parfaits pour tes Pokémon à 100 %.',
      'Rejoins le Discord de l’appli depuis À propos.',
    ],
    en: [
      'Put several tags on one Pokémon (100%, Lucky, Shadow…) or make your own.',
      'Change a Pokémon’s tag from its menu, or many at once with Select.',
      'See 100% CP and how many players each raid needs.',
      'New Perfect medal for your 100% Pokémon.',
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
      'Fais défiler une fiche d’événement en douceur sans faire bouger la page derrière.',
    ],
    en: [
      'See your full weekly schedule with every recurring daily bonus at a glance.',
      'Spot local and country-exclusive events around the world with their flags.',
      'Hide local events in one tap, or filter to browse only local ones.',
      'Add any event to your calendar in one tap with local times and a reminder.',
      'Scroll smoothly inside event sheets without moving the page behind.',
    ],
  },
  {
    id: '2026-11-27-v1-3-2',
    version: '1.3.2',
    date: '2026-11-27',
    fr: [
      'Les petits sons au clic refonctionnent sur téléphone et ordinateur.',
      'Les cris des Pokémon se lancent de nouveau sans coupure.',
    ],
    en: [
      'App tap and celebration sounds work reliably again on phone and desktop.',
      'Pokémon cries play smoothly again without cutting out.',
    ],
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
      'Tes chasses reconnaissent maintenant la forme, le costume, Méga, Gigamax et Obscur exacts.',
      'Active l’option pré-évolutions sur une collection pour être prévenu dès qu’une pré-évolution apparaît.',
    ],
    en: [
      'Pick which page the app opens on first in Me.',
      'Your hunts now match the exact form, costume, Mega, Gigantamax and Shadow.',
      'Turn on pre-evolutions per collection to get alerted when a safe pre-evolution spawns.',
    ],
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
      'En revenant d’une fiche Pokédex, tu retrouves exactement ta recherche et l’endroit où tu étais.',
      'Touche un Pokémon pour ouvrir sa fiche, avec le bouton « + Ajouter » juste dessous.',
      'Retrouve les évolutions spéciales, Debugant selon ses IV et l’astuce des surnoms d’Évoli.',
    ],
    en: [
      'Returning from a Pokédex page keeps your search, filters and exact spot.',
      'Tap a Pokémon to open its page, with the “+ Add” button right below.',
      'Check special evolutions, Tyrogue by IVs and Eevee’s nickname trick.',
    ],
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
      'Écoute les cris des Pokémon sans souci sur iPhone.',
      'Partage ta collection en image avec exactement les mêmes Pokémon que ta recherche du jeu.',
      'Consulte l’outil Évolutions spéciales (pleines lunes, jour/nuit, quêtes) et la page À propos.',
    ],
    en: [
      'Get ready for raids with CPs, types, best counters and upcoming bosses.',
      'Listen to Pokémon cries smoothly on iPhone.',
      'Share your collection picture with the exact same missing Pokémon as your game search.',
      'Use the Special Evolutions tool (full moons, day/night, tasks) and check the About page.',
    ],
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

let cachedUnseen: ChangelogEntry[] = computeUnseen();

function computeUnseen(seen = seenChangelog()): ChangelogEntry[] {
  if (!seen) return CHANGELOG.slice(0, 1);
  const i = CHANGELOG.findIndex((e) => e.id === seen);
  return i < 0 ? CHANGELOG.slice(0, 1) : CHANGELOG.slice(0, i);
}

export function markChangelogSeen() {
  try {
    localStorage.setItem(KEY, CHANGELOG[0]!.id);
  } catch {}
  cachedUnseen = [];
  listeners.forEach((l) => l());
}

/** The entries not seen on this device; only the newest one for a device that never saw any. */
export function unseenChangelog(seen = seenChangelog()): ChangelogEntry[] {
  return computeUnseen(seen);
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
