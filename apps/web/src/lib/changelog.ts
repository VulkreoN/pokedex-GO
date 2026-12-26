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
    id: '2026-12-26-v1-12-7',
    version: '1.12.7',
    date: '2026-12-26',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Renforcement général de la sécurité et de la confidentialité de l’application.',
      ],
      en: [
        'General security and privacy hardening across the app.',
      ],
    },
  },
  {
    id: '2026-12-26-v1-12-6',
    version: '1.12.6',
    date: '2026-12-26',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Ajout des costumes Fêtes 2026 (Saquedeneud, Bouldeneu, Axoloto de Paldea et Terraiste).',
        'Sessions prolongées automatiquement tant que tu utilises l’appli (90 jours glissants) et meilleure tolérance aux coupures réseau pour éviter les déconnexions inattendues après une mise à jour ou sur iPhone.',
        'Flux temps réel (notifications et mises à jour en direct) stabilisé derrière le proxy et mis en pause quand l’app passe en arrière-plan.',
        'Sprites mis à jour dans deux mini-jeux d’exploration.',
      ],
      en: [
        'Added Winter Holiday 2026 costumes (Tangela, Tangrowth, Paldean Wooper, and Clodsire).',
        'Active sessions now renew automatically (rolling 90 days) and tolerate transient network hiccups so players are no longer logged out unexpectedly after updates or on iPhone.',
        'Stabilized live updates (SSE) behind the reverse proxy and paused background reconnect loops when the app is hidden.',
        'Updated overworld character sprites in two exploration mini-games.',
      ],
    },
  },
  {
    id: '2026-12-22-v1-12-5',
    version: '1.12.5',
    date: '2026-12-22',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Audio : les musiques d’ambiance des mini-jeux jouent désormais normalement même lorsque les petits effets sonores d’interface sont désactivés dans Moi → Préférences, avec un bouton muet dédié sur chaque fenêtre.',
        'Harmonisation visuelle, musicale et équipes complètes dans les mini-jeux de l’application.',
      ],
      en: [
        'Audio: mini-game music now plays properly even when UI click sound effects are turned off in Me → Preferences, with a dedicated mute toggle on each window.',
        'Harmonized sprites, music cues, and full rosters inside the app’s mini-games.',
      ],
    },
  },
  {
    id: '2026-12-22-v1-12-4',
    version: '1.12.4',
    date: '2026-12-22',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Audio (Opera / Chromium / Safari) : démarrage direct des musiques dès le clic d’ouverture (sans amorce muette ni rechargement parasite) avec reprise automatique en cas d’interruption ou de blocage autoplay.',
      ],
      en: [
        'Audio (Opera / Chromium / Safari): direct music start right on click (removing muted priming and redundant reload calls) with automatic recovery on interrupted or blocked playback.',
      ],
    },
  },
  {
    id: '2026-12-22-v1-12-3',
    version: '1.12.3',
    date: '2026-12-22',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Audio & PWA : fiabilisation de la lecture des musiques dans les fenêtres interactives (pré-déverrouillage au clic, reprise automatique si le navigateur bloque l’autoplay, streaming HTTP Range natif sans interférence du Service Worker sur Safari/mobile).',
      ],
      en: [
        'Audio & PWA: made music playback reliable inside interactive overlays (gesture pre-unlock on tap, automatic resume if the browser blocks autoplay, and native HTTP Range streaming bypassing Service Worker interference on Safari/mobile).',
      ],
    },
  },
  {
    id: '2026-12-22-v1-12-2',
    version: '1.12.2',
    date: '2026-12-22',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'PvP — Comparateur d’IVs : correction d’un plantage (erreur React #310) qui survenait au chargement ou au choix d’un Pokémon dans l’outil Comparateur d’IVs.',
      ],
      en: [
        'PvP — IV Comparer: fixed a crash (React error #310) triggered when loading or selecting a Pokémon in the IV Comparer tool.',
      ],
    },
  },
  {
    id: '2026-12-21-v1-12-1',
    version: '1.12.1',
    date: '2026-12-21',
    banner: true,
    fr: [
      'Thèmes favoris & mode Aléatoire : marque tes thèmes préférés d’une étoile (★) dans Moi → Préférences et active le mode « 🎲 Aléatoire (favoris) » pour changer automatiquement de style à chaque ouverture de l’app, ou relancer un tirage en un clic.',
      '…Et il paraît que la roche sonne creux sous la montagne, tandis qu’au loin une grande roue s’illumine entre vérité et idéal.',
    ],
    en: [
      'Favorite themes & Random mode: star (★) your favorite themes in Me → Preferences and enable “🎲 Random (favorites)” to automatically wear one of them each time you open the app, or reroll on demand in one tap.',
      '…And rumour has it the bedrock sounds hollow beneath the mountain, while in the distance a Ferris wheel lights up between truth and ideals.',
    ],
  },
  {
    id: '2026-12-15-v1-12-0',
    version: '1.12.0',
    date: '2026-12-15',
    banner: true,
    fr: [
      'L’onglet PvP fait peau neuve et ouvre à tous les dresseurs ! Retrouve tout au même endroit (Combattre · Équipes · Classement · Outils) pour les ligues Super, Hyper, Master et leurs Éditions Méga (niveau 52 Super-Méga inclus).',
      'Nouvelle arène de combat façon Pokémon GO (1v1, 3v3 et Show 6) : plein écran sur mobile comme sur ordinateur, animations pour les 18 types, bouclier protecteur, choix de relève après un K.O., les 18 mini-jeux d’attaques chargées au doigt ou à la souris et les changements de forme en plein combat (Exagide, Morpeko, Mimiqui, Nigosier, Météno).',
      'Entraîne-toi en « Jouer vs IA » avec 3 niveaux progressifs — Rival (facile, idéal pour s’échauffer), Vétéran (solide) et Légende (niveau max) — dans les vraies conditions de la Ligue Combat GO : l’IA ne triche pas et ne connaît ni ton équipe en réserve, ni tes IVs, ni tes attaques avant que tu les joues. Tu peux aussi lancer une « Simulation IA » pour observer un duel au niveau max.',
      'Classements « Méta 3v3 IA » (5 millions de combats simulés) aux côtés de PvPoke, aide au choix d’équipe Show 6, sauvegarde complète de tes équipes (IV, niveau, attaques, Obscur, Méga) avec import/export PvPoke, test face au Top 40, comparateur d’IVs, Journal de combats et Lexique PvP.',
    ],
    en: [
      'The reworked PvP hub is now open to all trainers! Everything in one place (Battle · Teams · Rankings · Tools) across Great, Ultra, Master, and their Mega Editions (including Lv 52 Super-Mega).',
      'Brand-new Pokémon GO-style Battle Arena (1v1, 3v3, and Show 6): fullscreen on mobile and desktop, animations for all 18 types, Protect Shield, post-KO switch picker, all 18 swipeable Charged Move minigames, and live in-battle form changes (Aegislash, Morpeko, Mimikyu, Cramorant, Minior).',
      'Practice in “Play vs AI” across 3 distinct difficulty levels — Rival (easy warm-up), Veteran (solid), and Legend (max challenge) — under true GO Battle League fair-play rules: the AI never peeks at your hidden bench, IVs, or unrevealed moves. You can also run “AI Simulation” to watch a max-level matchup unfold.',
      '“AI 3v3 Meta” rankings (5 million simulated battles) alongside PvPoke, Show 6 team picks, full team saving (IVs, level, movesets, Shadow, Mega) with PvPoke import/export, Top 40 matchup tester, IV comparer, personal Battle Log, and PvP Glossary.',
    ],
    fixes: {
      fr: [
        'Nombreux ajustements de confort sur mobile et ordinateur : menu Réglages plus lisible, séparation claire entre quitter un combat et réduire le plein écran, affichage fidèle des formes en relève, navigation au clavier et saisie plus confortable sur iPhone.',
      ],
      en: [
        'Smoothness and comfort tweaks across mobile and desktop: cleaner Settings menu, clear separation between fleeing a match and leaving fullscreen, accurate form sprites when switching after a KO, keyboard navigation, and smoother text inputs on iPhone.',
      ],
    },
  },
  {
    id: '2026-12-14-v1-11-7',
    version: '1.11.7',
    date: '2026-12-14',
    banner: false,
    fr: [
      'Aperçu PvP (admins) : refonte complète de l’interface, séparation nette entre « Simulation IA » (IA max vs IA max) et « Jouer vs IA » (lobby de difficulté Rival / Vétéran / Légende avec redémarrage propre au tour 0), icônes Obscur unifiées, affichage Édition Méga & niveau 52 Super-Méga, et « Méta 3v3 IA » paginée et triable.',
      'Sauvegarde complète d’équipes PvP (IV, niveau, attaques, Obscur, Méga) chargeables en un clic dans le Créateur d’équipe, l’arène 3v3 et Show 6.',
      'Classements « Méta 3v3 IA » recalculés sur 5 millions de combats (Super, Hyper, Master + leurs éditions Méga) et recommandations Show 6 entraînées sur plus de 26 millions de matchs.',
    ],
    en: [
      'PvP preview (admins): UI/UX overhaul with a clear split between “AI Simulation” (max AI vs max AI) and “Play vs AI” (Rival / Veteran / Legend lobby with clean turn-0 restart), unified Shadow icons, Mega Edition & Lv 52 Super-Mega visibility, and paginated/sortable “AI 3v3 Meta”.',
      'Full PvP team saving (IVs, level, movesets, Shadow, Mega) with one-tap loading across Team Builder, 3v3 arena, and Show 6.',
      '“AI 3v3 Meta” rankings recomputed across 5 million battles (Great, Ultra, Master + their Mega Editions) and Show 6 recommendations trained on over 26 million games.',
    ],
    fixes: {
      fr: [
        'Assainissement des attaques Méga (les Pokémon non-Méga sont strictement bornés à 2 attaques chargées sans attaques « + », et quitter l’Édition Méga nettoie les slots Méga).',
        'Correction de la collision de paramètre URL buffMode, enregistrement des égalités Show 6, navigation clavier sur la frise et ergonomie mobile.',
      ],
      en: [
        'Mega moveset sanitization (non-Mega Pokémon are strictly capped at 2 Charged Moves with no “+” moves, and leaving Mega Edition cleans Mega slots).',
        'Fixed buffMode URL parameter collision, Show 6 draw recording, BattleTimeline keyboard navigation, and mobile touch targets.',
      ],
    },
  },
  {
    id: '2026-12-13-v1-11-6',
    version: '1.11.6',
    date: '2026-12-13',
    banner: false,
    fr: [
      'Arène PvP : changements visuels réels des sprites lors des transformations en combat (Exagide Parade/Assaut, Morpeko Rassasié/Affamé, Mimiqui Déguisement brisé, Nigosier Embrochet/Pikachu, Météno Météore/Noyau) avec flash de transformation et préchargement instantané.',
      'Projectiles directionnels par type pour les attaques immédiates, les sneaks, les attaques chargées et le Dégobage de Nigosier, avec léger zoom de caméra sur les chargées.',
    ],
    en: [
      'PvP Arena: live sprite swaps during in-battle form changes (Aegislash Shield/Blade, Morpeko Full Belly/Hangry, Mimikyu Busted, Cramorant Gulping/Gorging, Minior Meteor/Core) with transformation flash and instant preloading.',
      'Type-styled directional projectiles for Fast Moves, sneaks, Charged Moves, and Cramorant Gulp Missile, plus a subtle zoom pulse on Charged releases.',
    ],
  },
  {
    id: '2026-12-13-v1-11-5',
    version: '1.11.5',
    date: '2026-12-13',
    banner: false,
    fr: [
      'Mode Jouer PvP : jauge de cadence des attaques immédiates calée tour par tour sous les PV (idéal pour compter les coups adverses et caler son timing), spam possible directement sur une orbe chargée pour taper en immédiate puis lancer la chargée dès qu’elle est pleine.',
    ],
    en: [
      'PvP Play mode: per-turn Fast Move cadence bar under HP bars (makes move counting and optimal timing clear) and Pokémon GO-style tap spamming directly on Charged Move orbs to throw Fast Moves until the orb fills.',
    ],
    fixes: {
      fr: [
        'Sneaks et attaques immédiates pendant une chargée désormais clairement visibles et audibles (impact et tag « SNEAK ! » décalés juste après la chargée) ; les attaques chargées bloquées par un bouclier affichent plus longtemps leur icône et leur nom.',
        'Double K.O. en aveugle (l’IA choisit sans voir votre sélection et les deux remplaçants entrent ensemble), CMP perdante découpée en deux temps nets, catch affiché immédiatement avec son timer de 45 s avant le choix de bouclier, et journal de combat corrigé.',
      ],
      en: [
        'Sneaks and in-progress Fast Moves completing through a Charged Move are now clearly shown and heard right after the Charged impact, and shielded Charged Moves stay visible longer with their type icon and move name.',
        'Blind simultaneous double-KO switches, distinct two-beat CMP resolution when AI wins CMP, immediate catcher & 45 s timer display before shield prompts on catches, and Battle Log fixes.',
      ],
    },
  },
  {
    id: '2026-12-13-v1-11-4',
    version: '1.11.4',
    date: '2026-12-13',
    banner: false,
    fr: [
      'Aperçu PvP (admins) : choix de la difficulté de l’IA (Rival, Vétéran, Légende), journal de combat tour par tour détaillé (copiable en un clic) et suivi anonyme des matchs Joueur vs IA côté Admin.',
      'Rythme et lisibilité de l’arène en direct ajustés sur le vrai tempo de Pokémon GO (0,5 s/tour, pauses sur les attaques chargées et les switchs, animations d’impact calées sur chaque attaque rapide).',
    ],
    en: [
      'PvP preview (admins): AI difficulty levels (Rival, Veteran, Legend), detailed turn-by-turn Battle Log with one-click copy, and anonymous Human-vs-AI stats in the Admin dashboard.',
      'Live arena pacing & animations tuned to authentic Pokémon GO tempo (0.5 s/turn, breathing beats on Charged Moves and switches, impact VFX synced to each Fast Move hit).',
    ],
    fixes: {
      fr: [
        'Suppression de l’ancien analyseur MCTS JavaScript au profit du moteur WebAssembly et préparation de la Méta 3v3 Méga Édition.',
      ],
      en: [
        'Removed the legacy JavaScript MCTS analyzer in favor of the WebAssembly engine and prepared Mega Edition 3v3 Meta support.',
      ],
    },
  },
  {
    id: '2026-12-13-v1-11-3',
    version: '1.11.3',
    date: '2026-12-13',
    banner: true,
    fr: [
      'Onglet Jeu allégé et plus visuel : « Ma semaine » épuré (bonus hebdomadaires repliés par défaut), cartes et fiches d’événements mettant les Pokémon en avant avant les bonus, et suppression des paragraphes d’aide superflus sur Raids, Pops, Dynamax, Rocket et Outils.',
    ],
    en: [
      'Cleaner, more visual Game tab: streamlined “This week” (weekly bonuses collapsed by default), event cards and sheets putting Pokémon first ahead of bonuses, and redundant help text removed across Raids, Spawns, Dynamax, Rocket, and Tools.',
    ],
    fixes: {
      fr: [
        'Les Heures de Raids du mercredi apparaissent désormais bien dans les Rendez-vous récurrents avec le sprite de leur boss, les PC 100 % et leurs contres.',
        'Météno : les formes Noyau déjà sorties (Vert, Jaune, Rouge, Bleu) et à venir sont désormais distinguées automatiquement, et les Pluies de Météno affichent directement les formes Noyau disponibles dans la nature au lieu de la forme Météore générique.',
      ],
      en: [
        'Wednesday Raid Hours now show up properly in Recurring appointments with their boss sprite, 100% CP, and counters.',
        'Minior: released Core forms (Green, Yellow, Red, Blue) and unreleased ones are now tracked automatically, and Minior Showers list the available Core forms directly under wild spawns instead of the generic Meteor Form.',
      ],
    },
  },
  {
    id: '2026-12-13-v1-11-2',
    version: '1.11.2',
    date: '2026-12-13',
    banner: false,
    fr: [
      'Aperçu PvP (admins) : nouvelle interface unifiée (Combattre · Équipes · Classement · Outils) et arène 1:1 façon Pokémon GO avec mode plein écran PC/mobile, vraies icônes/terrain et les 18 mini-jeux d’attaques chargées.',
      'Moteur et IA mis à jour aux règles live de la Ligue Combat GO (switch instantané après attaque chargée, horloge 4 min 30, Méga Édition, Show 6 / Pick 3 repensé et nouveau bot v2 + politique en WebAssembly).',
    ],
    en: [
      'PvP preview (admins): unified navigation (Battle · Teams · Rankings · Tools) and a 1:1 Pokémon GO battle arena with PC/mobile fullscreen, official icons/field, and all 18 Charged Move minigames.',
      'Battle engine & AI updated for live GO Battle League rules (0-turn post-charged switch, 4:30 clock, Mega Edition, rebuilt Show 6 / Pick 3, and upgraded v2 value + policy WebAssembly bot).',
    ],
    fixes: {
      fr: [
        'Déroulement en direct déplacé sur un Worker dédié pour une fluidité constante sur mobile et desktop.',
        'Correction du Déguisement de Mimiqui face aux boucliers et du pile-ou-face CMP.',
      ],
      en: [
        'Moved live Player-vs-AI turns to a dedicated Web Worker for smooth 60 fps play on mobile and desktop.',
        'Fixed Mimikyu Disguise interactions with Protect Shields and exact CMP tie-breaks.',
      ],
    },
  },
  {
    id: '2026-12-08-v1-11-1',
    version: '1.11.1',
    date: '2026-12-08',
    banner: true,
    fr: [
      'Le PvP part en rework 🛠️ : on refait les classements, le simulateur et les équipes pour les rendre plus justes et plus simples. L’onglet est en pause en attendant, il revient bientôt !',
    ],
    en: [
      'PvP is being reworked 🛠️: we are rebuilding rankings, the simulator and teams to make them more accurate and simpler. The tab is paused in the meantime and will be back soon!',
    ],
  },
  {
    id: '2026-12-08-v1-11-0',
    version: '1.11.0',
    date: '2026-12-08',
    banner: true,
    fr: [
      'Nouvelle arène PvP animée (effets d’attaques, boucliers, sons, barre de lecture interactive) avec un mode « Jouer » pour affronter l’IA en direct en 1v1 ou 3v3.',
      'Nouveaux modes de simulation : 3v3 complet, test face au Top 40, comparateur d’IVs, format tournoi « Show 6, Pick 3 » (BO3 / BO5) et Journal de combats personnel.',
      'Moteur de combat aux règles actuelles (chrono de switch 45 s, attaques dosées et changements de forme en combat : Mimiqui, Nigosier, Météno, Exagide, Morpeko) épaulé par une IA pour trouver tes meilleures ouvertures et analyser tes IVs face au Rang #1.',
      'Team Builder amélioré : équipes de 3 (Ligue Combat GO) ou de 6 (tournoi), note globale face à la méta, suggestions de coéquipiers, édition rapide des attaques/IVs et import/export PvPoke.',
      'Classements PvP enrichis : nouveau « Méta 3v3 IA » (basé sur 6 millions de combats simulés, avec pépites surprises 🌶️ et meilleurs duos), classement communautaire anonyme « Méta MyDex », filtres sur tes Pokémon, coupes du planning cliquables et lexique PvP intégré.',
    ],
    en: [
      'New animated PvP arena (attack effects, shields, sound effects, interactive replay bar) with a “Play” mode to practice live against the AI in 1v1 or 3v3.',
      'New simulator modes: full 3v3, Top 40 meta check, IV comparison, “Show 6, Pick 3” tournament format (BO3 / BO5), and a personal Battle Log.',
      'Up-to-date battle engine (45 s switch timer, undercharging, and in-battle form changes: Mimikyu, Cramorant, Minior, Aegislash, Morpeko) backed by an AI advisor to find your best openings and compare your IVs against Rank #1.',
      'Upgraded Team Builder: 3-Pokémon (GBL) or 6-Pokémon (tournament) teams, meta grades, teammate suggestions, quick move/IV editing, and PvPoke import/export.',
      'Richer PvP rankings & pages: new “AI 3v3 Meta” (based on 6 million simulated matches, with sleeper picks 🌶️ and top duos), anonymous community “MyDex Meta”, box filters, clickable schedule cups, and a built-in PvP glossary.',
    ],
    fixes: {
      fr: [
        'Priorité des attaques chargées (CMP) corrigée : comparée sur l’Attaque de base réelle, sans bonus/malus de stats ni bonus Obscur.',
        'Choisir un de « Mes Pokémon » (ou charger une équipe populaire) conserve désormais bien ses IVs, son niveau et son statut Obscur.',
        'Les cases de la matrice de boucliers sont maintenant cliquables pour changer de scénario en un geste.',
      ],
      en: [
        'Fixed Charged Move Priority (CMP) to compare raw Attack without stat buffs/debuffs or the Shadow bonus.',
        'Picking a saved Pokémon from “My Pokémon” (or loading a popular team) now keeps its IVs, level, and Shadow status.',
        'The shield matrix cells are now clickable to jump straight to any shield scenario.',
      ],
    },
  },
  {
    id: '2026-12-07-v1-10-2',
    version: '1.10.2',
    date: '2026-12-07',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'L’icône d’application affichée dans À propos (et la bannière d’installation) est désormais synchronisée avec celle de l’onglet navigateur pour tous les thèmes.',
        'Effets sonores complétés et harmonisés sur les thèmes débloquables (aperçu à la sélection, navigation et retours d’action).',
      ],
      en: [
        'The app icon shown in About (and the install banner) now matches the browser tab icon across every theme.',
        'Expanded and unified sound effects across unlockable themes (selection preview, navigation taps, and action feedback).',
      ],
    },
  },
  {
    id: '2026-12-07-v1-10-1',
    version: '1.10.1',
    date: '2026-12-07',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: ['Carte Prismillon : correction du bouton « Ma position » qui affichait à tort une erreur d’autorisation refusée (la localisation reste 100 % locale sur ton appareil).'],
      en: ['Vivillon map: fixed the “My position” button falsely reporting a denied permission error (location detection stays 100% local on your device).'],
    },
  },
  {
    id: '2026-12-07-v1-10-0',
    version: '1.10.0',
    date: '2026-12-07',
    banner: true,
    fr: [
      'Nouvelle carte interactive Prismillon (Jeu → Outils → 🦋 Prismillon et fiche #666) : vraie carte zoomable (claire/sombre) avec le découpage communautaire par cellules S2 (dont France métropolitaine et Outre-Mer sur 7 motifs), recherche de ville mondiale, détection locale « Ma position » et frontières S2 confirmées/probables.',
      'Suivi complet des 18 motifs Prismillon : progression de la médaille, compteur d’épingles Lépidonille (3 / 9 / 15) synchronisé sur ton compte, amis actuels et nouveaux dresseurs réunis avec compteurs de disponibilité, et bouton rapide −1 sur tes cartes postales de voyage.',
      'Alertes Météno intelligentes : quand un événement, une quête ou un raid annonce Météno sans préciser sa couleur (Forme Météore), les joueurs qui cherchent un noyau reçoivent désormais une alerte « peut-être » dédiée et un badge ambre « ? » dans l’onglet Jeu.',
      'Grosse refonte visuelle, sonore et d’animations 100 % sur plusieurs thèmes débloquables — avec quelques nouveaux petits détails cachés à redécouvrir…',
    ],
    en: [
      'New interactive Vivillon map (Game → Tools → 🦋 Vivillon and #666 Pokédex page): zoomable light/dark world map with crowdsourced S2-cell boundaries (including detailed France & overseas regions across 7 patterns), worldwide city search, local-only “My position” lookup, and toggleable S2 border lines.',
      'Full 18-pattern hub: medal progress bar, account-synced Scatterbug postcard-pin counter (3 / 9 / 15 tiers), current friends and new trainers unified with live supply counts, and 1-tap −1 decrement on finite travel postcards.',
      'Smarter Minior alerts: when an event, research task, or raid lists Meteor Form / unspecified Minior, trainers hunting any Core colour now get a dedicated soft “maybe” alert and an amber “?” badge in the Game tab.',
      'Major visual, audio, and 100% celebration overhaul across several unlockable themes — plus a few subtle extra details to rediscover…',
    ],
  },
  {
    id: '2026-12-07-v1-9-1',
    version: '1.9.1',
    date: '2026-12-07',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: ['Optimisations de fluidité au défilement et petits ajustements internes de textes et d’animations.'],
      en: ['Scroll performance optimizations and minor internal text and animation tweaks.'],
    },
  },
  {
    id: '2026-12-07-v1-9-0',
    version: '1.9.0',
    date: '2026-12-07',
    banner: true,
    fr: [
      '« Aux ruines d’Alpha / Les pierres anciennes murmurent / Un vieux chant s’éveille… » ⛩️',
    ],
    en: [
      '“In Ruins of Alph / Ancient carved stones softly hum / An old song awakes…” ⛩️',
    ],
    fixes: {
      fr: ['Animation d’apparition des grilles du Pokédex et des collections étendue à toute la page (les cartes au-delà de la 12e ne poppent plus brusquement).'],
      en: ['Extended the staggered card reveal in the Pokédex and collection grids across the whole page so cards past the 12th no longer pop in abruptly.'],
    },
  },
  {
    id: '2026-12-07-v1-8-7',
    version: '1.8.7',
    date: '2026-12-07',
    banner: true,
    fr: [
      'Explorateur interactif Charmilly (#869) : navigue facilement dans les 63 formes (9 crèmes × 7 sucres) par crème ou par sucre sur mobile et en tableau 9×7 sans scroll horizontal, avec icônes de sucres dédiées, suivi X/63, filtres Toutes / Manquantes / Capturées, sélection par ligne/colonne en mode multi-sélection et aperçu relié sur Crèmy (#868).',
    ],
    en: [
      'Interactive Alcremie (#869) explorer: browse all 63 forms (9 creams × 7 sweets) by cream or by sweet on mobile and in a zero-horizontal-scroll 9×7 chart, with dedicated Sweet icons, X/63 progress tracker, All / Missing / Caught filters, row/column toggle in multi-select, and a linked preview on Milcery (#868).',
    ],
    fixes: {
      fr: ['Noms français officiels des formes de Charmilly alignés (Lait Vanille, Lait Ruby, Mélange Ruby, etc.).'],
      en: ['Aligned official French Alcremie cream names (Lait Vanille, Lait Ruby, Mélange Ruby, etc.).'],
    },
  },
  {
    id: '2026-12-06-v1-8-6',
    version: '1.8.6',
    date: '2026-12-06',
    banner: true,
    fr: [
      'Quelque chose bruisse dans les feuilles… Une nouvelle chasse secrète en plusieurs étapes (avec une récompense bien particulière) attend les dresseurs les plus patients. 🍃',
    ],
    en: [
      'Something is rustling in the leaves… A new multi-step secret hunt (with a very special reward) awaits the most patient trainers. 🍃',
    ],
    fixes: {
      fr: [
        'Les thèmes ne changent plus de place lorsqu’on en sélectionne un dans les préférences.',
        'Améliorations internes de l’administration des comptes.',
      ],
      en: [
        'Themes no longer jump positions when selected in preferences.',
        'Internal improvements to account administration.',
      ],
    },
  },
  {
    id: '2026-12-04-v1-8-5',
    version: '1.8.5',
    date: '2026-12-04',
    banner: false,
    fr: [
      'Onglet PvP : bouton « Effacer » sur la section « Vus récemment » pour vider ton historique de Pokémon consultés en un clic (avec option « Annuler »).',
    ],
    en: [
      'PvP tab: added a “Clear” button on the “Recently viewed” section to wipe your viewed Pokémon history in one tap (with an “Undo” option).',
    ],
  },
  {
    id: '2026-12-04-v1-8-4',
    version: '1.8.4',
    date: '2026-12-04',
    banner: false,
    fr: [],
    en: [],
    fixes: {
      fr: [
        'Stabilité après mise à jour sur iOS / Safari : correction du crash qui pouvait survenir à l’ouverture d’un onglet (ex. Jeu) lorsqu’une nouvelle version venait d’être déployée ; l’appli recharge désormais proprement vers la dernière version.',
      ],
      en: [
        'Post-update stability on iOS / Safari: fixed a crash that could occur when opening a tab (e.g. Game) right after a new deploy; the app now cleanly reloads onto the latest version.',
      ],
    },
  },
  {
    id: '2026-12-04-v1-8-3',
    version: '1.8.3',
    date: '2026-12-04',
    banner: true,
    fr: [
      'Onglet Jeu › Événements repensé et allégé : les événements sont maintenant classés par priorité et format — Événements ponctuels (Community Days, Journées Raids, Max, Éclosion et études ponctuelles) en cartes compactes avec date et horaires, Grands rendez-vous (GO Fest, GO Tour, Terres Sauvages) mis en avant avec compte à rebours J-X, Gros événements à thème & GO Pass en dessous, puis Rendez-vous récurrents (Heures Vedettes, Heures de Raids, Lundis Max) regroupés en liste compacte tout en bas.',
      'Événements locaux & régionaux repliés par défaut : aussi bien dans « Ma semaine » qu’au bas du fil d’événements, les événements exclusifs à d’autres pays restent accessibles en un clic (ou via la recherche et le filtre Locaux) sans jamais encombrer la page.',
      'Nouveaux secrets & thèmes rares : deux nouveaux thèmes secrets à double ambiance (clair / sombre) ainsi qu’un nouveau défi caché se sont glissés dans l’appli, et plusieurs animations de médailles secrètes ont été enrichies.',
    ],
    en: [
      'Cleaner, prioritized Game › Events feed: events are now organized by urgency and scale — One-off events (Community Days, Raid, Max, Hatch Days, and Timed Research) as compact date-pillar cards, Major events (GO Fest, GO Tour, Wild Area) as highlighted Hero cards with D-day countdowns, Featured multi-day events & GO Pass below, and Recurring appointments (Spotlight Hours, Raid Hours, Max Mondays) tucked into a sleek compact list at the bottom.',
      'Local & regional events collapsed by default: both in “This week” and at the bottom of the Events feed, venue-exclusive events stay one tap away (and show up automatically in search or the Local filter) without crowding your feed.',
      'New secrets & rare themes: two new dual-mood (light / dark) secret themes and a new hidden challenge have landed in the app, alongside upgraded secret medal animations.',
    ],
    fixes: {
      fr: [
        'Pokédex complet des formes manquantes : ajout de Floette Éternelle (avec son cri dédié, badge « n’évolue pas », lien exclusif Floette Éternelle → Méga-Floette dans l’encart Évolution et badge « pas de Méga » sur les 5 fleurs classiques), Magearna Couleur du Passé & Méga-Magearna Couleur du Passé, Mistigrix Méga Femelle, Sylveroy Cavalier du Froid & Cavalier d’Effroi, Ursaking Lune Vermeille, Paragruel Femelle, les 3 autres masques d’Ogerpon, Mordudor Forme Coffre, Zarude Papa, Sachanobi, Pichu Troizépi, les 17 types de Silvallié et les 63 formes de Charmilly.',
        'Classements PvP : le bouton affiche bien « Afficher Top 100 » (et non Top 99), et Concombaffe (#771) est bien marqué comme sorti.',
      ],
      en: [
        'Completed missing Pokémon forms: added Eternal Flower Floette (dedicated cry, “can’t evolve” badge, explicit Eternal Floette → Mega Floette link in the Evolution card, and “no Mega” on the 5 regular Flower forms), Original Color Magearna & Mega Magearna (Original Color), Mega Meowstic (Female), Ice & Shadow Rider Calyrex, Bloodmoon Ursaluna, Female Basculegion, Ogerpon’s 3 other masks, Chest Form Gimmighoul, Dada Zarude, Ash-Greninja, Spiky-eared Pichu, all 17 Silvally types, and all 63 Alcremie forms.',
        'PvP rankings: the button now shows “Show Top 100” accurately (instead of Top 99), and Pyukumuku (#771) is marked as released.',
      ],
    },
  },
  {
    id: '2026-12-03-v1-8-1',
    version: '1.8.1',
    date: '2026-12-03',
    banner: false,
    fr: [
      'Prêt pour les Circuit Pokémon GO & GO Fest : les habitats rotatifs (avec leurs doubles créneaux horaires, ex. 10h–11h · 14h–15h), les apparitions à l’Encens (gratuites et réservées aux détenteurs de billet), les Raids séparés par jour (Samedi / Dimanche uniquement), les Études Magistrales, les évolutions limitées et les Effets Aventure sont désormais reconnus automatiquement dans les fiches, les chasses et les affiches.',
      'Grille 2×2 compacte et nouvelles icônes officielles : les grands événements multi-habitats ou multi-Œufs s’organisent côte à côte sur deux colonnes dans les affiches PNG/PDF, et les bonus Encens, Échanges, Cœurs de copain, Passes de Raid et Chances Shiny gagnent chacun leur icône officielle.',
      'Icône d’appli accordée au thème : l’icône Poké Ball dans l’appli, la favicon de l’onglet et l’icône d’ajout sur l’écran d’accueil iOS s’adaptent automatiquement aux couleurs de ton thème (équipes et thèmes secrets).',
      'Un nouveau secret sonore s’est glissé quelque part dans l’appli… les dresseurs à l’oreille affûtée pourraient bien y trouver une petite surprise compétitive à partager avec leurs amis.',
    ],
    en: [
      'Ready for Pokémon GO Tour & GO Fest: rotating habitats (with double hourly windows like 10 a.m.–11 a.m. · 2 p.m.–3 p.m.), Incense spawns (both free and ticket-only), day-split Raids (Saturday / Sunday only), Masterwork Research, limited evolutions, and Adventure Effects are now automatically parsed across sheets, hunts, and exported posters.',
      'Compact 2×2 habitat grid & new official icons: large multi-habitat and multi-Egg events pack cleanly side by side in PNG/PDF posters, and Incense, Trades, Buddy Hearts, Raid Passes, and Increased Shiny Chance bonuses all display official icons.',
      'Theme-matched app icon: the in-app Poké Ball icon, browser tab favicon, and iOS Home Screen icon automatically adopt your active team or secret theme’s colors.',
      'A new sound-themed secret has slipped somewhere into the app… trainers with sharp ears might stumble upon a competitive surprise to challenge their friends.',
    ],
    fixes: {
      fr: [
        'Cris de Shifours Gigamax : les deux formes Gigamax de Shifours (Style Mille Poings et Style Poing Final) affichent bien chacune leur cri dédié.',
        'Cris des Pokémon multi-formes sans forme de base (Plumeline, Shifours, Lougaroc, Boréas, Salarsen, Wimessir…) : le bouton de cri en haut de fiche disparaît au profit d’un bouton dédié directement sous chaque forme.',
        'Médailles secrètes sur les profils d’amis : les secrets qu’un ami a trouvés mais que tu n’as pas encore découverts restent désormais masqués (« ??? ») pour éviter tout spoiler.',
        'Mise à jour de l’appli : le bandeau « Nouvelle version prête · Recharger » s’affiche désormais réellement dès qu’une mise à jour arrive (y compris dans les onglets laissés ouverts et en navigation privée).',
      ],
      en: [
        'Gigantamax Urshifu cries: both Rapid Strike Style and Single Strike Style Gigantamax Urshifu now show their dedicated cry button.',
        'Multi-form species with no base form (Oricorio, Urshifu, Lycanroc, Forces of Nature, Toxtricity, Indeedee…): the ambiguous top cry button is removed and each form now gets its own cry button right underneath.',
        'Secret medals on friend profiles: secrets a friend unlocked that you haven’t discovered yet now stay masked (“???”) so nothing gets spoiled.',
        'App updates: the “New version ready · Reload” banner now reliably appears whenever a new build ships (including in long-lived tabs and private windows).',
      ],
    },
  },
  {
    id: '2026-12-03-v1-8',
    version: '1.8',
    date: '2026-12-03',
    banner: true,
    fr: [
      'Nouvelles affiches d’événements (PNG & PDF) : refonte graphique complète avec mises en page sur mesure selon le format — podium 3D + Méga-Évolutions conseillées et aperçu shiny pour les Heures Vedettes, scène multi-boss avec créneaux horaires pour les Journées Raids & Combats Max, et grille bento aérée avec sprites détourés et icônes officielles Pokémon GO (Raids, Nature, Méga, Œufs, Bonbons, Poussières Étoile, PX, Transporteur GO…) pour les événements longs.',
      'Animations des médailles secrètes entièrement retravaillées : chaque secret gagne sa propre mise en scène (avec quelques sons et visuels cultes à découvrir), tu peux rejouer l’animation de toutes tes médailles secrètes débloquées depuis Moi › Médailles (dont l’encart de détail reste épinglé en scrollant), et un certain Pokémon rose attend désormais ton retour.',
      'Onze nouveaux secrets et refonte des thèmes : les thèmes d’équipe affichent maintenant leur vrai blason officiel en filigrane discret, et les thèmes secrets (Arceus, Game Boy 1989, plus de nouveaux thèmes rares à débloquer !) ont été entièrement repensés avec leur propre ambiance.',
      'Cris des Méga-Évolutions, Gigamax & formes : écoute les cris dédiés de chaque Méga-Évolution (Méga X / Y / Z et Primo-Résurgences), des 32 formes Gigamax (et Éthernatos Infinimax) ainsi que des formes au cri distinct (Plumeline, Lougaroc, Salarsen Grave, Ramoloss de Galar…) directement depuis la fiche du Pokémon.',
    ],
    en: [
      'Redesigned event posters (PNG & PDF): tailored graphic compositions per template — 3D stage podium + PvP Rank #1 IVs + Recommended Megas and shiny preview for Spotlight Hours, multi-boss hero stage with time windows for Raid & Max Battle Days, and clean multi-column bento grids with free-floating sprites and official Pokémon GO icons (Raids, Wild, Mega, Eggs, Candy, Stardust, XP, GO Transporter…) for long events.',
      'Revamped secret medal animations: every secret gets its own handcrafted scene (including a few iconic sounds and visuals to discover), unlocked secret medals can be replayed on demand from Me › Medals (with a sticky detail header while scrolling), and a certain pink Pokémon now patiently waits for your return.',
      'Eleven new secrets & revamped themes: team themes now display their official emblem watermark subtly in the background, and secret themes (Arceus, 1989 Game Boy, plus new rare unlockable themes!) have been redesigned with their own atmosphere.',
      'Mega, Gigantamax & alternate form cries: play the unique cry of every Mega Evolution (including Mega X / Y / Z and Primal Reversions), all 32 Gigantamax forms (plus Eternamax Eternatus), and forms with distinct cries (Sky Shaymin, Black/White Kyurem, Necrozma, Crowned Zacian/Zamazenta, Hoopa Unbound, Zygarde, Oricorio, Lycanroc, Low Key Toxtricity, Galarian Slowpoke…) right from the Pokémon’s page.',
    ],
    fixes: {
      fr: [
        'Icônes de bonus partout : les bonus sans image (Bonbons de transfert et de capture, Bonbons L, Poussières Étoile, PX d’évolution, Énergie Transporteur GO…) affichent désormais leur icône officielle aussi bien au fil de la page Événements et Combats Max que dans les fiches et exports PNG/PDF.',
        'Traductions des affiches : les niveaux de Raids (1★ / 3★ / 5★), Mewtwo (en Armure), les bonus de PX en Raids et les passes gratuits horaires s’affichent bien en français sur les infographies exportées.',
      ],
      en: [
        'Bonus icons everywhere: bonuses without a source image (Transfer & Catch Candy, Candy XL, Stardust, Evolution XP, GO Transporter Energy…) now show their official icon across the Events feed, Max Battles, detail sheets, and exported PNG/PDF posters.',
        'Poster translations: Raid tiers (1★ / 3★ / 5★), Armored Mewtwo, Raid XP bonuses, and local-time free Raid Pass texts render cleanly in French on exported infographics.',
      ],
    },
  },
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
