# Documentation Développeur — MyDexPoGo

Guide technique complet pour contribuer, faire tourner l’application localement, comprendre le pipeline de données, maintenir le moteur PvP (TypeScript + Rust/WebAssembly) et opérer la production.

---

## 1. Architecture & Stack

MyDexPoGo est un **monorepo pnpm** en **TypeScript**, accompagné d’un moteur de combat PvP en **Rust** (compilé en **WebAssembly** pour le navigateur) et de scripts Python d’entraînement IA :

| Package / Dossier | Rôle | Stack principale |
|---|---|---|
| [`apps/web`](../apps/web) | Front-end PWA responsive | React 19, Vite 8, Tailwind CSS 4, React Router 8, TanStack Query 5 (cache persisté IndexedDB), `vite-plugin-pwa`, `leaflet`, `jspdf`, `jsqr`, `qrcode-generator`, `@dnd-kit`, Web Workers PvP |
| [`apps/api`](../apps/api) | API REST + SSE + Jobs planifiés | Node 22+ (26 en CI), Hono 4, Drizzle ORM, PostgreSQL 17 (`postgres`), `@node-rs/argon2`, `web-push`, `zod` |
| [`packages/shared`](../packages/shared) | Logique métier & types isomorphes | Types API/Dataset, clés de variantes, compilateur de recherche Pokémon GO, moteur PvP TS + données IA/WASM (`src/data/`), contres, matching de chasses, médailles, Prismillon S2, traductions FR & corrections maison |
| [`packages/data`](../packages/data) | Pipeline de génération du Pokédex | Fetch & normalisation PokeMiners, pogoapi, pokemongopro, WatWowMap, ScrapedDuck, overrides permanents (`overrides.json`) |
| [`tools/pvp-rust`](../tools/pvp-rust) | Moteur PvP & IA en Rust (0 dépendance) | Rust 2021, parité stricte avec TS, SO-ISMCTS / PUCT, build `pvpBot.wasm`, simulateur Méta 3v3 & solveur Show 6 |
| [`tools/pvp-train`](../tools/pvp-train) | Entraînement IA PvP | Scripts Python (value net, policy net, Show 6), exécution sur VM Spot GCP ([`gcp/README.md`](../tools/pvp-train/gcp/README.md)) |
| [`e2e`](../e2e) | Tests end-to-end navigateur | Playwright (tests app complets + contrôles lecture seule de prod) |

### Schéma d’exécution en production

```text
Navigateur / PWA (+ Web Workers PvP / pvpBot.wasm)
   │  HTTPS (Caddy ou Ingress Kubernetes)
   ├──► /          → fichiers statiques Vite + Service Worker (Workbox)
   └──► /api/*     → Hono API (:3000)
                        ├──► PostgreSQL 17 (sessions, listes, amis, overrides, PvP, push, audit…)
                        ├──► Volume /data (pokedex.json, tools.json, events-archive.json, cache sources, vapid.json)
                        └──► Sources externes (PokeMiners, ScrapedDuck/Leek Duck, Pokémon GO Wiki, Serebii, PvPoke, pokemongo.com)
```

---

## 2. Installation & Développement local

### Prérequis
- **Node.js >= 22** (recommandé : **26**, voir [`.nvmrc`](../.nvmrc))
- **pnpm 10** (`corepack enable`)
- **Docker** (pour PostgreSQL)
- **Optionnel (moteur PvP Rust/WASM uniquement)** : `rustup` avec la cible `wasm32-unknown-unknown` (`rustup toolchain install stable --target wasm32-unknown-unknown`).

### Démarrer le projet

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL sur localhost:5432 (user/pass/db: mydex)
pnpm db:migrate                                   # applique les migrations Drizzle
pnpm dev                                          # lance API (:3000) et Web (:5173 avec proxy /api) en parallèle
```

Au premier démarrage de l’API, le job de données construit automatiquement `pokedex.json` et `tools.json` dans `apps/api/.data/` (environ 20–40 s la première fois, puis quelques secondes grâce au cache local `apps/api/.data/cache/`).

### Commandes utiles

```bash
pnpm typecheck                             # tsc --noEmit sur les 5 workspaces
pnpm test                                  # Vitest (shared dont parité pvpBot.wasm, data, api, web)
pnpm --filter @mydexpogo/web build         # build production + génération SW PWA
pnpm data:build                            # génère le dataset en CLI dans packages/data/dist
pnpm --filter @mydexpogo/api db:generate   # génère une nouvelle migration Drizzle après modif de schema.ts
pnpm test:all                              # batterie complète (statique + intégration API + Playwright E2E)

# Moteur PvP Rust & WASM (après toute modif des règles de combat ou des combattants)
pnpm rust:build && pnpm rust:prep && pnpm rust:verify
pnpm rust:wasm                             # recompile packages/shared/src/data/pvpBot.wasm
```

---

## 3. Variables d’environnement

Définies dans `.env` (modèle : [`.env.example`](../.env.example)), lues par [`apps/api/src/env.ts`](../apps/api/src/env.ts) :

| Variable | Défaut | Rôle |
|---|---|---|
| `DATABASE_URL` | `postgres://mydex:mydex@localhost:5432/mydex` | URL PostgreSQL |
| `PORT` | `3000` | Port d’écoute de l’API |
| `COOKIE_SECURE` | `false` | `true` en production HTTPS |
| `CORS_ORIGIN` | *(vide)* | Liste d’origines autorisées (séparées par `,`) si front séparé |
| `DATA_DIR` | `apps/api/.data` | Dossier persistant (dataset, archive événements, cache, `vapid.json`) |
| `DATA_REFRESH_AT` | `0,6,12,18` | Heures de reconstruction quotidienne du dataset |
| `DATA_TIME_ZONE` | `Europe/Paris` | Fuseau horaire des créneaux `DATA_REFRESH_AT` |
| `DATA_REFRESH_HOURS` | `6` | Utilisé uniquement si défini seul (sans `DATA_REFRESH_AT`) |
| `GITHUB_TOKEN` | *(vide)* | Token GitHub lecture seule (augmente le quota d’API pour lister les assets) |
| `DISCORD_ALERT_WEBHOOK` | *(vide)* | Webhook Discord (salon privé) pour les alertes pannes sources / erreurs dataset |
| `DISCORD_ALERT_USER_ID` | *(vide)* | Identifiant Discord mentionné sur les alertes webhook |
| `ADMIN_USERNAMES` | *(vide)* | Pseudos toujours promus admin (séparés par `,`) |
| `NEWS_LOCALES` | `fr` | Locales officielles sondées sur `pokemongo.com/<locale>/news` (vide = désactivé) |
| `FEED_POLL_MINUTES` | `5` | Fréquence de sondage des news officielles |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | Contact Web Push (clés générées automatiquement dans `DATA_DIR/vapid.json`) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | *(auto)* | Optionnel pour réutiliser une paire VAPID existante |
| `PUSH_DRY_RUN` | `0` | `1` en test : enregistre les push en mémoire sans appeler les services push |
| `APP_VERSION` / `APP_COMMIT` | `dev` | Injectés au build Docker par la CI (via `scripts/version.sh`) |
| `VITE_PVP_OPEN` *(build web)* | *(vide)* | `1` ouvre le module PvP à tous au build (`scripts/test-all.sh`) tant que `PVP_OPEN` est restreint aux admins dans `PvpGate.tsx` |

---

## 4. Pipeline de données & Sources live

### Dataset Pokédex (`packages/data`)
Construit à heures fixes par [`apps/api/src/data/service.ts`](../apps/api/src/data/service.ts) et servi en ETag sur `/api/data/pokedex.json` et `/api/data/tools.json` :
1. **PokeMiners `game_masters`** : espèces, formes, statistiques de base, attaques, évolutions, coûts, sexes par forme/costume.
2. **`trade.pokemongopro.com`** : inventaire complet des sprites PokeMiners (costumes dataminés inclus) et table des **fonds spéciaux**.
3. **PokeMiners `pogo_assets`** : textes officiels FR/EN du jeu et sprites des formes Méga.
4. **WatWowMap `pogo-data-api`** : libellés des costumes historiques.
5. **`pogoapi.net`** : espèces et shinies sortis, complétés par les observations Leek Duck, la détection automatique des sorties depuis les événements démarrés (`eventReleases.ts`) et les corrections manuelles.
6. **Overrides** : corrections permanentes dans [`packages/data/src/overrides.json`](../packages/data/src/overrides.json) + corrections dynamiques en base (`variant_overrides`) appliquées en mémoire sans reconstruire tout le dataset. *(Après modification de `overrides.json` ou `build.ts`, déclencher un rafraîchissement du dataset depuis la page Admin après déploiement.)*

### Données live de l’onglet Jeu & PvP (`apps/api/src/game/`)
- **Événements mondiaux** (`eventDetails.ts`, `catalogBackgrounds.ts`) : liste issue de [ScrapedDuck](https://github.com/bigfoott/ScrapedDuck) (`events.json`) enrichie en scrapant chaque fiche Leek Duck (bonus gratuits/payants, paliers GO Pass, billets, habitats rotatifs, apparitions Encens, raids par palier/jour, œufs, études, débuts, nouveaux shinies, fonds spéciaux, attaques exclusives). Cache 1 h + endpoint à la demande `/api/game/events/:id`.
- **Événements régionaux & locaux** (`regionalEvents.ts`) : agrège automatiquement les événements par pays/lieu absents de Leek Duck via l’API MediaWiki de **Pokémon GO Wiki** et **Serebii Real-Life Events**, dédupliqué contre Leek Duck (cache 2 h, dégradation silencieuse en `[]`).
- **Spawns d’événements** (`eventSpawns.ts`), **Études de terrain** (`research.ts`, traduites via les textes officiels du jeu), **Codes promo** (`promo.ts`), **Classements, coupes & données de combat PvPoke** (`pvpRankings.ts`).
- **Corrections « maison » (`house_fixes` / `routes/fixes.ts`)** : les gérants peuvent corriger en direct une traduction (ou un modèle de phrase à balises) ou une association image→variante, appliquée côté API et front-end.
- **Proxy d’assets CORS-safe** (`/api/game/asset`) : liste blanche stricte d’hôtes (`cdn.leekduck.com`, `leekduck.com`, `www.leekduck.com`, `raw.githubusercontent.com`, `trade.pokemongopro.com`, `static.wikia.nocookie.net`, `www.serebii.net`), vérification MIME image et taille max 3 Mo, utilisé pour composer les infographies PNG/PDF sur Canvas sans *taint*.

---

## 5. Base de données (PostgreSQL + Drizzle ORM)

Schéma source : [`apps/api/src/db/schema.ts`](../apps/api/src/db/schema.ts). Migrations dans `apps/api/drizzle/` (appliquées automatiquement au démarrage du conteneur API).

| Domaine | Tables |
|---|---|
| **Auth & comptes** | `users`, `sessions`, `invite_codes`, `deleted_users` (corbeille 30 j) |
| **Collections** | `lists`, `list_entries` (clé composite `list_id, variant_key, shiny, tag, gender`), `list_events` (journal + `undo_payload`), `list_offers` (« Je l’ai »), `list_unfollows`, `list_favorites`, `deleted_lists` (corbeille 30 j) |
| **Social & Prismillon** | `friend_requests`, `friendships` (2 lignes bidirectionnelles, flags `favorite` et `lucky`), `user_postcards` (18 motifs Vivillon) |
| **PvP** | `pvp_pokemon`, `pvp_teams` (dont colonne JSONB `slots` pour builds complets), `pvp_battle_logs` (journal perso + agrégat anonyme), `pvp_bot_matches` (télémétrie anonyme Joueur vs IA, rétention 90 j) |
| **Médailles & progression** | `user_medals`, `user_medal_marks`, `cry_quiz_scores` |
| **Notifications** | `notifications`, `push_subscriptions`, `raid_alerts` |
| **Modération & données** | `variant_overrides`, `house_fixes`, `feed_items`, `feed_cursors`, `posts`, `reports`, `announcements`, `app_settings`, `audit_log`, `client_errors` |

---

## 6. Routes API (`/api/*`)

Montées dans [`apps/api/src/index.ts`](../apps/api/src/index.ts) :

| Préfixe | Fichier | Responsabilité |
|---|---|---|
| `/api/health` | `index.ts` | Santé, version (`APP_VERSION`) et commit (`APP_COMMIT`) |
| `/api/auth` | `routes/auth.ts` | Inscription, connexion (cookie `HttpOnly` + hash SHA-256 en base, Argon2id), déconnexion, code de réinitialisation, profil, annuaire & cartes postales |
| `/api/lists` & `/api/shared` | `routes/lists.ts` | CRUD collections, entrées en masse, modèles dynamiques, import, réorganisation, historique & `POST /:id/events/:eventId/undo`, offres « Je l’ai », partage par lien public |
| `/api/friends` | `routes/friends.ts` | Annuaire, demandes d’ami, liste d’amis, favori/Chanceux, profil ami, correspondance d’échanges, annuaire Prismillon |
| `/api/data`, `/api/overrides`, `/api/users` | `routes/data.ts` | `pokedex.json`, `tools.json`, `events-archive.json`, statut des sources, corrections de gérant, liste utilisateurs |
| `/api/game` | `routes/game.ts` | `/events`, `/events/:id`, `/event-spawns`, `/research`, `/promo-codes`, `/pvp-rankings`, `/pvp-rankings/:dex`, `/pvp-battle/:dex`, `/pvp-teams/:league`, `/pvp-cup/:cup/:cp`, `/pvp-meta/:league`, `/asset` |
| `/api/fixes` | `routes/fixes.ts` | Lecture/édition par les gérants des corrections maison (`house_fixes`) |
| `/api/feed` | `routes/feed.ts` | File « À confirmer » des signaux issus des news officielles |
| `/api/notifications`, `/api/push`, `/api/stream` | `routes/notify.ts` | Boîte de réception, préférences push, abonnement VAPID, flux temps réel **SSE** (`/api/stream`) |
| `/api/pvp-pokemon`, `/api/pvp-teams`, `/api/pvp-logs`, `/api/pvp-telemetry` | `routes/pvp*.ts` | Pokémon PvP sauvegardés, équipes complètes (3 ou 6), journal de combats personnel et télémétrie anonyme Joueur vs IA |
| `/api/cry-quiz` | `routes/cryQuiz.ts` | Scores & classements du mini-jeu audio |
| `/api/admin`, `/api/announcements`, `/api/reports` | `routes/admin.ts` | Tableau de bord, santé/test push, gestion comptes, invitations, audit, corbeilles 30 j, annonces globales, signalements |
| `/api/client-errors` | `routes/clientErrors.ts` | Collecte dédupliquée des erreurs JS côté navigateur |

---

## 7. Moteur PvP (TypeScript + Rust/WebAssembly + IA)

Le moteur de combat suit les règles live de la Ligue Combat GO (tours de 0,5 s, horloge 4 min 30, timer de switch 45 s, switch 0-turn post-chargée, CMP sur l’Attaque brute, attaques dosées, changements de forme en combat, Édition Méga & niveau 52 Super-Méga).

### Double implémentation & parité stricte
- **TypeScript** ([`packages/shared/src/battle*.ts`](../packages/shared/src/)) : joue, anime et affiche les combats dans le navigateur, et expose les ponts WASM (`battleRust.ts`).
- **Rust** ([`tools/pvp-rust/`](../tools/pvp-rust/)) : crate zéro-dépendance qui implémente exactement le même moteur (`engine.rs`), la recherche temps réel **SO-ISMCTS / PUCT** avec gestion d’informations cachées (`mcts.rs`, `ismcts.rs`, `hidden.rs`, `nn.rs`), le simulateur **Méta 3v3** (`metasim.rs`), le générateur **Show 6** (`show6data.rs`) et l’interface WebAssembly (`wasm.rs`).
- **Règle d’or** : toute modification des règles de combat ou de la construction des combattants impose :
  1. `pnpm rust:build && pnpm rust:prep && pnpm rust:verify` (la parité 1v1 et 3v3 doit être exacte) ;
  2. `pnpm rust:wasm` pour régénérer [`packages/shared/src/data/pvpBot.wasm`](../packages/shared/src/data/pvpBot.wasm) (committé tel quel).
  - La suite `pnpm test` vérifie automatiquement que `pvpBot.wasm` reste synchronisé avec le moteur TypeScript (`packages/shared/src/battle.test.ts`).

### Artéfacts IA & entraînement
- Données précalculées / poids committés dans [`packages/shared/src/data/`](../packages/shared/src/data/) :
  - `pvpBot.wasm` : binaire WebAssembly du bot fort ;
  - `pvpNnWeights.ts`, `pvpValueV2Weights.ts`, `pvpPolicyWeights.ts` : réseaux de valeur et de politique ;
  - `pvpMeta3v3.ts` : classements Méta 3v3 IA (Super, Hyper, Master + Éditions Méga) ;
  - `show6/{great,ultra,master}.json` : modèles Show 6 / Pick 3.
- Ré-entraînement local ou sur VM Spot Google Cloud via [`tools/pvp-train/`](../tools/pvp-train/) (voir [`tools/pvp-train/gcp/README.md`](../tools/pvp-train/gcp/README.md)).
- Dans le navigateur, le bot tourne dans des **Web Workers dédiés** (`apps/web/src/lib/liveBot.worker.ts`, `botBattle.worker.ts`, `botDuel.worker.ts`, `show6.worker.ts`) pour maintenir 60 fps sur mobile et desktop.
- L’accès aux routes `/pvp*` est contrôlé par [`apps/web/src/components/PvpGate.tsx`](../apps/web/src/components/PvpGate.tsx) (`PVP_OPEN`).

---

## 8. Points clés du Front-end (`apps/web`) & `packages/shared`

### Clés de variantes & recherche dans le jeu (`packages/shared`)
- Une variante est identifiée par une clé neutre (`keys.ts`), ex. `25`, `25.cFALL_2019`, `105.fALOLA`, `6.mY`, `818.gmax`.
- Le compilateur de recherche [`packages/shared/src/search.ts`](../packages/shared/src/search.ts) transforme une collection en **une unique chaîne Pokémon GO** en respectant la priorité de `,` / `&` / `!` du jeu et ses mots-clés FR/EN. La suite property-based [`search.semantics.test.ts`](../packages/shared/src/search.semantics.test.ts) valide ces règles sur des centaines de collections aléatoires.
- **Matching de chasses** ([`huntMatch.ts`](../packages/shared/src/huntMatch.ts)) : correspondance stricte par forme, costume, Méga, Gigamax, Obscur et multi-tags + résolution sûre des pré-évolutions (`alertPreEvolutions`) et alertes « peut-être » (ex. Météno Météore).
- **Traductions live FR** ([`eventNames.ts`](../packages/shared/src/eventNames.ts) & [`houseFixes.ts`](../packages/shared/src/houseFixes.ts)) : dictionnaire partagé Web + Export + Push, surchargeable à chaud par les gérants.

### Front-end (`apps/web/src/`)
- **Cache hors-ligne & rechargement propre** : `pokedex.json` est conservé dans IndexedDB (`idb-keyval`) avec revalidation silencieuse par ETag (`lib/dataset.ts`), et `lib/chunkReload.ts` gère proprement les erreurs de chunks après un nouveau déploiement (notamment sur iOS Safari).
- **Infographies & Calendrier** :
  - `components/EventInfographic.tsx` : `WeeklySchedule` (*Ma semaine*), `EventFeed`, `EventInfographicSheet`, `EventDetailModal`.
  - `lib/eventInfographicExport.ts` : rendu Canvas haute résolution → PNG & PDF multi-pages A4 (mises en page dédiées par type d’événement).
  - `lib/eventIcal.ts` : générateur **RFC 5545 (`.ics`)** en heures locales flottantes + rappel 15 min (`VALARM`).
- **Carte Prismillon S2** : `components/VivillonMap.tsx` + `components/VivillonPostcards.tsx` (Leaflet, découpage communautaire par cellules S2, géolocalisation 100 % locale).
- **Audio & retours haptiques** (`lib/feedback.ts`, `lib/battleAudio.ts`) : déverrouillage Web Audio sur geste utilisateur + récupération automatique de l’état iOS Safari `interrupted` + cris dédiés (espèces, Méga, Gigamax et formes).
- **Modales (`Sheet`)** (`components/ui.tsx`) : basées sur `<dialog>`, verrouillage du scroll arrière-plan et support des modales imbriquées.

---

## 9. Tests, Versioning & CI/CD

### Batterie complète (`pnpm test:all`)
[`scripts/test-all.sh`](../scripts/test-all.sh) exécute 5 étapes isolées :
1. `pnpm -r typecheck`, `pnpm -r test` (tests unitaires Vitest), `VITE_PVP_OPEN=1 pnpm --filter @mydexpogo/web build` ;
2. Démarrage d’une API jetable (`PORT=3100`, `PUSH_DRY_RUN=1`) sur une base Postgres temporaire `mydex_test` ;
3. Tests d’intégration API (`pnpm --filter @mydexpogo/api test:int`) ;
4. Tests navigateur **Playwright** (`e2e/tests/app`) contre `vite preview` (port `4173`, mobile `360px` & desktop `1280px`) ;
5. Contrôles lecture seule contre un serveur déployé si `DEPLOY_URL` est défini (`e2e/tests/deploy`).

### Versioning (`VERSION` + `scripts/version.sh` + `changelog.ts`)
- Le fichier [`VERSION`](../VERSION) épingle la version courante au format `X.Y.Z` (ex. `1.11.8`), incrémentée à chaque correctif ou release (voir [`AGENTS.md`](../AGENTS.md)). Si `VERSION` est au format `X.Y`, `scripts/version.sh` calcule automatiquement le patch depuis le nombre de commits hors `release:`.
- Chaque release dispose d’une entrée correspondante (FR & EN, `id: 'YYYY-MM-DD-vX-Y-Z'`, `banner: true` pour les fonctionnalités visibles, `banner: false` pour les correctifs ou aperçus internes) en tête de [`apps/web/src/lib/changelog.ts`](../apps/web/src/lib/changelog.ts).

### CI / CD (`.github/workflows/ci.yml`)
Chaque push sur `main` (sous Node 26) :
1. Exécute la batterie complète `scripts/test-all.sh` avec PostgreSQL 17 ;
2. Construit et publie les images Docker `ghcr.io/vulkreon/pokedex-go-api` et `pokedex-go-web` (taguées par commit puis `latest` une fois les tests verts) ;
3. Déploie automatiquement selon les variables/secrets configurés :
   - **Kubernetes + ArgoCD** (`K8S_RELEASE=true`) : commit `release: <sha> [skip ci]` sur `deploy/k8s/kustomization.yaml` *(penser à faire `git fetch origin && git rebase origin/main` avant de pousser)*, attente de `/api/health` puis tests E2E lecture seule ([`deploy/k8s/README.md`](../deploy/k8s/README.md)) ;
   - **VPS Docker Compose** (`VPS_HOST` défini) : déploiement SSH avec sauvegarde préalable, rollback automatique si `/api/health` échoue et tests E2E lecture seule ([`deploy/README.md`](../deploy/README.md)).
