# MyDexPoGo

Application web installable (**PWA**) pour suivre ses collections **Pokémon GO**, planifier sa semaine d’événements, s’entraîner et préparer ses équipes **PvP** (avec arène temps réel et IA Rust/WebAssembly) et échanger entre amis — auto-hébergeable facilement avec Docker ou Kubernetes, **sans aucun service payant**.

> **Version actuelle : `1.11.8`** ([`VERSION`](VERSION)) · [Guide Utilisateur](docs/USER_GUIDE.md) · [Documentation Développeur](docs/DEVELOPER.md) · [Déploiement VPS](deploy/README.md) · [Déploiement Kubernetes](deploy/k8s/README.md)

---

## Fonctionnalités clés

- **Pokédex complet & à jour (1 025 espèces)** : formes régionales, costumes, Méga, Gigamax, sexes (♂ / ♀ / asexué), shinies, fonds spéciaux, explorateur interactif **Charmilly** (63 formes), cris dédiés (espèces, Méga, Gigamax et formes), filtres avancés, mode *Ajout 1 clic* et détection automatique des nouvelles sorties.
- **Collections de chasse partageables** :
  - **Modèles dynamiques** (*Living Dex*, *Shinys*, *100 %*, *Costumes*, *Obscurs*, *Chanceux*, *Méga / Dynamax / Gigamax*, *XXL / XXS*, *Zarbi*, *Prismillon*, *Gen 1 → 9*…) qui suivent automatiquement les nouvelles sorties du jeu.
  - **Multi-tags & tags personnalisés** avec statut `⏳` pour les variantes ou tags pas encore possibles en jeu, ajout rapide unifié, import d’une chaîne de recherche du jeu, sélection groupée, historique avec **annulation (Undo)**, notes perso, **export Image PNG / PDF** et générateur de **chaîne de recherche prête à coller dans Pokémon GO** (FR & EN).
- **Onglet Jeu & Calendrier « Ma semaine »** :
  - **Calendrier hebdo (Lun → Dim)** épuré (*Rendez-vous hebdo* et *Locaux & exclusifs* repliés par défaut, bande **Raids** dont Heures de Raids du mercredi avec boss/PC 100 %/contres, bande **Événements** mondiaux).
  - **Fil d’événements priorisé** (ponctuels, grands rendez-vous *GO Fest / GO Tour / Terres Sauvages* avec habitats rotatifs et Encens, événements à thème & *GO Pass*, récurrents) et **affiches d’événements** automatiques traduites en français, exportables en **Image PNG**, **PDF** et **Calendrier iCal (`.ics`)**.
  - **Hub « Pour moi »** : toutes tes chasses actives réunies (raids, pops sauvages, Combats Max, Team GO Rocket, études, œufs) avec alertes pré-évolutions optionnelles et alertes Météno intelligentes.
  - **Raids & Contres** (PC 100 %, nombre de joueurs conseillé, filtres *Shiny possible* et *Sans CT Élite*), **Combats Max**, **Team GO Rocket** (recherche par phrase d’accroche), **Études de terrain**, **Œufs**, **Codes promo** et **Outils** (*Contres, Évolutions spéciales, Coûts, Copain, Capsules / Hyper Training* et **carte interactive 🦋 Prismillon** par cellules S2).
- **PvP, Arène & IA** *(en aperçu administrateurs avant réouverture publique)* :
  - **Navigation unifiée** (*Combattre · Équipes · Classement · Outils*), calculateur de rangs d’IV (Super / Hyper / Master + **Édition Méga** & niv. 52 Super-Méga) et coûts exacts Poussières / Bonbons / XL.
  - **Arène 1:1 façon Pokémon GO** : plein écran PC/mobile, **18 mini-jeux d’attaques chargées**, jauge de cadence des immédiates, transformations visuelles en combat, projectiles par type et journal de combat tour par tour, en **Simulation IA** ou **Jouer vs IA** (*Rival / Vétéran / Légende*) propulsée par un **moteur Rust compilé en WebAssembly** (SO-ISMCTS + réseaux *policy / value* aux règles GBL 2026).
  - **Créateur d’équipes** : équipes de 3 (GBL) ou 6 (**Show 6 / Pick 3** BO3/BO5) sauvegardées avec builds complets (IV, niveau, attaques, Obscur, Méga), note face à la méta, suggestions de coéquipiers et import/export PvPoke.
  - **Classements & Outils** : **Méta 3v3 IA** (5 M de combats simulés), recommandations **Show 6** (26 M+ de matchs), classements **PvPoke**, **Méta MyDex** communautaire, test Top 40, comparateur d’IVs, Journal de combats et lexique PvP.
- **Amis, Échanges & Prismillon** : annuaire de dresseurs (désactivable), **QR code ami**, suivi des collections d’amis en temps réel (SSE), bouton *« Je l’ai »*, onglet **Échanges** automatique, **Amis Chanceux ✨**, suivi complet des **18 motifs 🦋 Prismillon** (carte S2, compteur d’épingles Lépidonille, cartes de voyage) et notifications in-app + **Web Push**.
- **Profil, Médailles & Personnalisation** : **27 médailles** à paliers dynamiques (*Bronze → Platine*, + médailles secrètes à découvrir), **7 thèmes** de base (clair & sombre dont *Nuit OLED*, blasons d’équipe et icône d’appli accordée au thème, plus des thèmes secrets à débloquer), page au démarrage, sons & vibrations, guides interactifs (`?`) et panneau **Administration / Gérant** complet (dont corrections de traductions « maison » en direct).

---

## Documentation

| Document | Contenu |
|---|---|
| **[docs/USER_GUIDE.md](docs/USER_GUIDE.md)** | Guide complet pour les dresseurs : prise en main, Pokédex, collections dynamiques & tags, calendrier *Ma semaine*, exports PNG/PDF/iCal, carte Prismillon S2, PvP & arène IA, amis, médailles et installation PWA. |
| **[docs/DEVELOPER.md](docs/DEVELOPER.md)** | Architecture du monorepo, installation locale, pipeline de données, schéma Postgres/Drizzle, routes API, moteur PvP TypeScript/Rust/WASM, entraînement IA, tests et CI/CD. |
| **[deploy/README.md](deploy/README.md)** | Mise en production clé en main sur un VPS (Docker Compose, Caddy HTTPS auto, alertes Discord, sauvegardes, CI/CD GitHub Actions). |
| **[deploy/k8s/README.md](deploy/k8s/README.md)** | Déploiement sur cluster Kubernetes avec ArgoCD. |

---

## Démarrage rapide

### En production (Docker)

```bash
cp .env.example .env            # modifie POSTGRES_PASSWORD
docker compose up -d --build
# -> http://localhost:8080
```

Trois conteneurs tournent ensemble :
- **`db`** : PostgreSQL 17 ;
- **`api`** : serveur Node (Hono + Drizzle), applique les migrations au démarrage et maintient le dataset Pokédex automatiquement ;
- **`web`** : Caddy qui sert le front PWA et proxifie `/api`.

Pour exposer l’app sur un nom de domaine public en HTTPS automatique (Caddy + Let’s Encrypt), renseigne dans `.env` :

```dotenv
DOMAIN=dex.example.com
WEB_PORT=80
WEB_HTTPS_PORT=443
COOKIE_SECURE=true
```

> Le premier compte créé devient automatiquement **administrateur**. Consulte [deploy/README.md](deploy/README.md) pour la mise en production complète (sauvegardes, CI/CD, push HTTPS) ou [deploy/k8s/README.md](deploy/k8s/README.md) pour Kubernetes.

### En développement local

Prérequis : **Node >= 22** (recommandé : **26**, voir [`.nvmrc`](.nvmrc)), **pnpm 10**, **Docker** (pour PostgreSQL). **Rust (`rustup` + cible `wasm32-unknown-unknown`)** n’est nécessaire que si tu modifies le moteur PvP.

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d   # démarre PostgreSQL seul
pnpm db:migrate                                   # applique les migrations Drizzle
pnpm dev                                          # API sur :3000, Web sur :5173 (proxy /api)
```

### Tests & qualité

```bash
pnpm typecheck     # vérification TypeScript de tous les workspaces
pnpm test          # tests unitaires (shared dont parité pvpBot.wasm, data, api, web)
pnpm test:all      # batterie complète : typecheck + unitaires + build + API intégration + E2E Playwright
```

`scripts/test-all.sh` lance une API jetable (port `3100`), une base `mydex_test` isolée et `vite preview` (port `4173`), puis nettoie tout à la fin sans toucher aux données de dev ni de prod (`--no-e2e` saute Playwright, `--keep` garde les services ouverts pour déboguer).

Si tu modifies les règles de combat PvP (`packages/shared/src/battle*.ts` ou `tools/pvp-rust`), vérifie la parité et recompile le WASM :

```bash
pnpm rust:build && pnpm rust:prep && pnpm rust:verify
pnpm rust:wasm
```

---

## Structure du dépôt

```text
apps/web        Front React 19 + Vite 8 + Tailwind 4 (PWA, Leaflet, Web Workers PvP)
apps/api        API Hono + Drizzle ORM (PostgreSQL), SSE, Web Push, jobs de données & alertes
packages/shared Types partagés, clés de variantes, recherche Pokémon GO, moteur PvP TS + données IA/WASM, contres, médailles, traductions FR
packages/data   Pipeline de construction du dataset Pokédex et des outils de combat
tools/pvp-rust  Moteur PvP Rust zéro-dépendance (parité exacte, SO-ISMCTS/PUCT, build WASM, simulateur Méta 3v3 & Show 6)
tools/pvp-train Scripts Python d’entraînement des modèles IA (value, policy, Show 6) + exécution Spot VM GCP
e2e             Tests end-to-end Playwright (app + contrôles lecture seule en prod)
docs            Guides Utilisateur et Développeur complets
deploy          Configurations VPS (Docker Compose, Caddy, backups) et Kubernetes / ArgoCD
scripts         Batterie de tests, build WASM, benchmarks PvP, smoke checks et versioning
```

> L’ancienne version Flutter est archivée sous le tag git `flutter-legacy`.
