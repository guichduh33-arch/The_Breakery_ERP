# AGENTS.md — The Breakery ERP

> Ce fichier est la loi. En cas de conflit avec tout autre document, wiki,
> session précédente ou résumé : **ce fichier gagne**.
> Il régit le travail des agents ; le code et le schéma établissent les faits.
> Un écart entre une décision et son implémentation se signale, sans effacer la décision.

## Mandat et autonomie

Mamat définit l’objectif et ses contraintes. Sa demande autorise les étapes
nécessaires pour obtenir ce résultat : cadrage, choix techniques, délégation,
documentation, corrections, tests, commits, push, PR, intégration et livraison
sur les cibles concernées. L’agent principal organise, décide et valide la
procédure de bout en bout, sans validation intermédiaire de Mamat.

Une restriction explicite (« lecture seule », « sans publier », « dev uniquement »)
reste impérative. L’autonomie ne permet ni d’élargir l’objectif, ni d’inventer une
décision métier manquante, ni de contourner un contrôle d’accès ou un filet de test.
Demander seulement l’information indispensable absente, un arbitrage hors objectif
ou la résolution d’un blocage externe. Poursuivre le travail indépendant entre-temps.
Une ancienne consigne demandant une validation procédurale s’interprète selon ce mandat.

## Hiérarchie de vérité

```
1. Le CODE et le SCHÉMA DB        ← ce qui EST. Vérité factuelle.
2. docs/adr/                      ← ce qui DOIT ÊTRE. Décisions de Mamat, immuables.
3. docs/SPECS_OFFICIELS_ERP_POS.md ← la synthèse : ce qui EST, et ce qui est VOULU
                                     et validé par Mamat. Chaque énoncé porte sa
                                     marque (FAIT, RÈGLE, À LIVRER, ABANDONNÉ,
                                     OUVERT). Un énoncé non marqué n'autorise rien.
4. docs/runbooks/                 ← opérationnel, daté.
5. docs/_archive_obsolete/        ← MORTE, mais DANS le dépôt. 43 documents périmés
                                     archivés le 2026-11-09 : fiches d'objectifs
                                     décrivant au présent des features inexistantes,
                                     audits datés, specs livrées. Interdiction de
                                     lire/citer — c'est une règle de CONDUITE, et
                                     c'est elle qui tient. Un refus `Read` dans
                                     `.claude/settings.json` l'épaule sans couvrir
                                     un grep de shell ; `.claudeignore` ne bloque
                                     RIEN (sans effet, par conception du client).
                                     Exemptée de la garde des liens relatifs.
6. quarantaine (hors dépôt)       ← MORTE. Sortie de l'arbre (lot Q) : elle vit dans
                                     le tag `quarantine/2026-07-27`, pas dans docs/.
                                     Interdiction de lire/citer/grep. La garde CI
                                     `scripts/ci/quarantined-paths.mjs` refuse toute
                                     référence neuve (baseline = plafond, jamais plancher).
```

Les anciennes fiches `docs/objectifs/` et `docs/product/` n'existent plus comme
zones vivantes. Un skill, un agent ou un document qui les cite encore cite
l'archive : la bonne cible est `docs/SPECS_OFFICIELS_ERP_POS.md`. Ce qu'une
fiche portait comme **intention non livrée** vit désormais sous la marque
`À LIVRER`, et le plan d'exécution dans
`docs/audit-2026-11/05_MASTER_PLAN_FINITION.md`. Le nom de ce dossier est **daté
à dessein** : le même nom sans date est un chemin **quarantainé** (lot Q) que la
garde 1 refuse dans tout fichier tracké. Ne pas le « simplifier ».

Si une affirmation **factuelle** d'un document contredit le code ou le schéma,
**signale l'écart avant toute correction**. Une décision ou une intention non
implémentée reste valable : l'écart est du backlog, pas une erreur documentaire.

## Règles documentaires — non négociables

1. **L’agent rédige, vérifie, fait relire et commite la documentation nécessaire
   à l’objectif.** Branche dédiée, jamais de commit direct sur `master`.
   Commit, push et PR suivent les contrôles du dépôt, sans validation documentaire
   intermédiaire de Mamat. Ne jamais présenter une validation technique comme son accord.
2. **Les plans de session vivent dans la conversation** (mode plan), jamais en
   fichier. Ce qui mérite de survivre à une session devient un ADR — que tu
   rédiges et vérifies dans le mandat (règle 1) — ou disparaît avec le contexte.
3. **Specs d'exécution (`docs/specs/`)** : uniquement quand un ADR l'exige
   explicitement pour un chantier lourd. Nom : `<ADR>x-<sujet>.md`. Rédigée par
   l'agent, relue indépendamment (création/commit selon règle 1). Une
   spec meurt à la livraison du chantier : supprimée, son
   résiduel éventuel noté dans le bilan factuel de l'ADR après vérification.
   Jamais plus de 3 specs vivantes.
4. **Le texte de décision d'un ADR est immuable.** Changement d'avis = nouvel ADR
   numéroté qui supersede l'ancien. Le statut (`Statut: remplacé par ADR-00XX`)
   et le bilan factuel peuvent être mis à jour après vérification et revue,
   sans réécrire la décision ni transformer une intention en fait livré.
5. **Information nécessaire manquante → tu demandes avant l'action qui en dépend.**
   Tu peux poursuivre les vérifications indépendantes. Tu n'inventes pas,
   tu ne déduis pas « ce qui semble logique », tu ne vas pas fouiller la quarantaine.
6. **L’objectif est le mandat ; l’agent assume la procédure.** Dans ce périmètre,
   l’agent choisit et vérifie architecture, librairies, découpage et corrections,
   puis les livre sans redemander une validation de méthode. Il explique les choix
   significatifs et leurs preuves. Les améliorations indépendantes de la demande
   restent des propositions ; une absence de réponse n’élargit pas le mandat.
7. **Périmètre strict** : tu touches les fichiers nécessaires à la tâche, rien d'autre.

## Règles d'écriture des documents de gouvernance

- **Séparer les registres.** Un énoncé **factuel** (nom d'objet, chemin, comptage, statut
  de livraison) se corrige contre le code. Un énoncé **intentionnel** (« le caissier doit
  pouvoir… ») ne se corrige **jamais** pour coller au code : l'écart est du backlog. En cas
  de doute sur le registre d'une ligne, on ne touche pas et on demande.
- **Aucun `_vN` hors ADR.** Une fiche, une skill, un agent citent la **famille**
  (`close_shift`), jamais la version. Le test porte sur le SENS : métavariable, fait
  historique daté et version fixée par un ADR sont légitimes ; un `_vN` présenté comme le
  pointeur de l'objet **vivant** ne l'est pas.
- **Aucun `Sxx` de plan.** Même test : « planifié pour S28 » est mort et se retire ; un
  identifiant (`DEV-S25-2.A-01`) ou un fait daté (« droppés S56 ») est un nom propre ou un
  événement — on garde.
- **Aucun composant de code dans un énoncé d'intention** (une ligne `À LIVRER` ou `RÈGLE`
  de `docs/SPECS_OFFICIELS_ERP_POS.md`). Un identifiant PascalCase y
  est une affirmation sur le code : il pourrit au premier renommage et contraint
  l'implémentation sans y être autorisé. On désigne l'écran, la fonction, le parcours. Les
  **routes** et les **familles de RPC** restent citables ; un **nom de fichier** est un fait.
- **Aucun compteur vivant, aucun numéro de ligne dans un document évergreen.** Un compte est
  soit retiré (le système de fichiers compte mieux), soit **daté**. On désigne par ancre
  stable — titre de section, nom de pattern, texte cité — jamais par `fichier:ligne`.
- **Une ligne réécrite sort conforme** aux règles en vigueur et **vraie**. Le mandat d'un lot
  borne les lignes touchées, pas la conformité de celles produites — et le rayon d'action
  inclut les lignes que l'édition rend fausses.
- **On ne déclare pas un ADR applicable sans avoir lu son corps.** Un titre n'est pas un
  périmètre ; un bandeau trop large trompe autant qu'un bandeau faux.
- **Un archivage invalide toute promesse de réversibilité qui en dépendait.** Toute
  affirmation de réversibilité nomme la liste complète des gestes de retour et se vérifie
  après le dernier déplacement.
- **Le contenu ne transite jamais par un shell** (`echo`, heredoc) : un `>` de citation y
  devient une redirection. `Write`/`Edit` le garantissent, un script qui lit et écrit des
  fichiers côté langage aussi. L'automatisation est permise ; le shell comme véhicule de
  contenu ne l'est pas.
- **On cible ce qui vit, on n'exclut pas ce qui est mort.** Une commande de relevé énumère
  les zones vivantes : une exclusion pointe un chemin qui peut disparaître, et une exclusion
  oubliée est silencieuse.
- **Un commit de merge ne contient jamais une réécriture.** Résoudre un conflit, c'est
  choisir entre deux versions existantes ; toute transformation se fait dans un commit
  suivant, relisable seul.

## Mémoire entre sessions

- **La mémoire est un aide-mémoire, jamais une autorité.** Elle ne remplace
  ni ce fichier, ni le code, ni les ADR. Revalider tout fait susceptible
  d'avoir changé avant d'agir ; un souvenir ne vaut pas preuve de test,
  de déploiement ou d'autorisation pour un nouveau lot.
- **Au début d'une session**, consulter les souvenirs pertinents si la
  mémoire du client est activée et accessible. Retrouver les sources citées,
  vérifier la branche et l'état réel du chantier avant de reprendre.
- **Pour reprendre une livraison ou intervenir sur un environnement**, lire
  `docs/runbooks/etat-environnements.md` et les preuves qu'il référence.
  Une observation datée ne prouve pas l'état courant : recontrôler la cible
  et l'artefact chargé avant l'action qui en dépend. Les bilans factuels peuvent
  vivre dans Git après validation documentaire ; les plans restent en conversation.
- **À la clôture d'un lot**, restituer dans la conversation le résultat,
  les décisions validées, commits/PR, environnement, tests exécutés et ignorés,
  installations observées, limites et travail restant. Les preuves se rattachent
  à leur date, cible et SHA ou artefact ; une fusion n'est pas une installation.
  La conservation documentaire suit le mandat et la revue, sans écriture
  automatique par un hook. Ce bilan fournit du contexte à la génération automatique de
  mémoire lorsque le client l'autorise ; il n'est pas un plan en fichier.
- **Ne jamais annoncer une mémorisation non vérifiée.** La génération native
  peut être différée ou désactivée. Si aucun outil ne permet de confirmer
  l'écriture, le préciser ; ne pas modifier les bases internes du client
  ni ses fichiers de mémoire générés pour contourner cette limite.
- **Aucun secret en mémoire** : ni PIN, mot de passe, jeton, clé API ou URL
  contenant des identifiants. Les décisions durables et règles obligatoires
  restent dans les sources du dépôt, selon les validations documentaires.

## Règles générales

- Do what has been asked; nothing more, nothing less.
- ALWAYS read a file before editing it.
- NEVER commit secrets, credentials, or .env files.
- Keep files under 500 lines — **hors fichiers générés** (`types.generated.ts` est
  régénéré à chaque changement de schéma, la règle ne s'y applique pas).
- Validate input at system boundaries.
- Monorepo pnpm/turbo : code dans `apps/{pos,backoffice,print-bridge}/src`,
  `packages/{domain,supabase,ui,utils}/src`, `supabase/{functions,migrations,tests}`.
  Tests co-localisés dans `__tests__/` — un même module en a souvent PLUSIEURS
  (`pages/<x>/__tests__` ET `features/<x>/__tests__`) : chercher par glob, jamais
  conclure « pas de test » depuis un seul répertoire.
- **Sous-agents (outil `Agent`, ex-`Task`) : autorisés dans une session, sous régime strict.**
  Sous-agents lecture-seule : libres dans le périmètre de la tâche.
  L’agent principal cadre la délégation avant tout dispatch impliquant une écriture ;
  les sous-agents exécutent ce mandat, les écarts reviennent à l’agent principal.
  Un écart hors objectif remonte à Mamat. Écrivain : UN à la fois, périmètre de
  fichiers déclaré. Reviewer : contexte vierge, reçoit le diff + la spec + les
  invariants (jamais le résumé de l'implémenteur), findings montrés à Mamat ;
  corrections et contrôles sont poursuivis jusqu’à résolution des constats bloquants ;
  ne pas répéter une tentative identique sans information nouvelle.
  Les consignes aux sous-agents citent fichiers/ADR précis ; leurs rapports
  citent fichier:ligne. La review ne remplace jamais les tests exécutés.
  L’agent principal coordonne et valide la procédure. session-coordinator est aboli.

## Circuit de livraison commun

- Une demande principale active jusqu’à clôture ; une urgence de production peut
  l’interrompre sur décision de Mamat. Les demandes suivantes restent en attente,
  sans branche créée par anticipation. Les travaux déjà ouverts restent préservés :
  l’inventaire ne les abandonne pas et ne change pas leur priorité implicitement.
- Une demande = un sujet, une branche de travail et une PR principale. Un chantier
  lourd exige un découpage justifié par l’agent principal. Reprendre la branche existante
  quand elle convient ; un blocage ne justifie pas une copie « production » automatique.
  **Lot par domaine** (décision de Mamat du 2026-11-11, pour le master plan de
  finition) : plusieurs tâches d'un même domaine peuvent partager une branche, une PR,
  une revue et une mise en production. Le lot est alors le sujet. Les filets ne
  changent pas : chaque tâche garde sa preuve, ses tests et sa ligne d'état. Une tâche
  lourde ou risquée reste seule ; une tâche qui bloque sort du lot au lieu de le retenir.
- Étapes constantes : cadrée → développée → vérifiée dev → relue → intégrée → prête
  à livrer → déployée → vérifiée en usage → clôturée. Une étape non applicable se
  justifie ; un blocage ou une suspension conserve le dernier état prouvé.
- L’agent principal conduit l’objectif demandé. BO/POS : spécialiste de surface ;
  SQL : `db-engineer` ; EF : `edge-functions-engineer` ; preuves : `test-engineer` ;
  revue indépendante : `pattern-guardian`. Les spécialistes utiles seulement, avec
  les limites de délégation et la boucle de correction déjà imposées ci-dessus.
- Au départ et à la reprise : `node scripts/agents/pipeline.mjs inspect --base origin/master`.
  Le routage suggère les rôles et preuves ; l’agent complète selon le métier. Pour
  les restes locaux : `node scripts/agents/inventory.mjs`. Aucun de ces relevés ne
  supprime, ne déploie, ne teste ni ne déclare un travail abandonné.
- Les preuves nomment le SHA, la base, la cible et leur date. Nouveau code ou
  nouvelle base invalide leur rattachement automatique ; l’état DB peut aussi
  changer sans commit. Recontrôler les preuves affectées avant de poursuivre.
  La commande `pipeline.mjs check` contrôle leur cohérence, pas la vérité d’une
  attestation déclarative ; sa réussite ne remplace ni la revue ni la recette métier.
- Un seul candidat de livraison en attente, sauf nécessité justifiée. L’agent
  décide la livraison nécessaire à l’objectif après vérification des composants,
  du paquet, de la cible, des dépendances, du créneau et du retour. Respecter les
  restrictions explicites de Mamat. Une fusion ne clôture pas une livraison.
- À la clôture, inventorier le travail suivi, non suivi, les stashes et commits
  uniques avant de proposer un nettoyage. Un squash ou cherry-pick peut intégrer
  le code sans fusionner la branche. Conserver les artefacts nécessaires au retour ;
  ni l’âge, ni l’équivalence Git ne donne l’autorisation de supprimer.
- Procédure commune : [modification et livraison](docs/runbooks/delivery-standard.md).
  Formats des preuves : [outillage agents](docs/runbooks/agent-tooling.md).
  Les plans restent en conversation ; aucun hook n’enregistre de plan ni de mémoire.

## Commandes

- pnpm 11 depuis le 2026-08-10 ; le champ `packageManager` fait foi, ne jamais
  épingler une version dans un workflow en plus (« Multiple versions of pnpm
  specified » tue le job). Premier install sur un poste resté en pnpm 9 :
  `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` — pnpm veut purger le
  `node_modules` bâti par l'ancienne version. Confirmer en interactif, ou
  `pnpm install --config.confirmModulesPurge=false`. La CI part d'un checkout
  neuf, elle n'est pas concernée.
- Apps : les packages sont `@breakery/app-pos` / `@breakery/app-backoffice`
  (PAS `@breakery/pos`). Dev : `pnpm --filter @breakery/app-pos dev`.
- Tests JS : `pnpm --filter <pkg> test` (vitest). Les filtres vitest matchent le
  NOM DE FICHIER, pas le describe — et beaucoup de tests du BO sont en
  **kebab-case** (`daily-sales-page.smoke.test.tsx`) : un filtre `DailySales` ne
  les matche pas et fait croire que tout passe. Localiser par glob, jamais par
  nom de composant. Ajouter `--passWithNoTests=false` aux tests ciblés et vérifier
  les nombres exécutés/ignorés ; une suite entièrement ignorée n'est pas validée.
  La suite **BO** complète doit tourner avant livraison d'une modification BO
  pour détecter les régressions inter-fichiers. Suite POS complète = timeout en local ;
  la CI est le seul filet full-suite. Le lint-ratchet CI bloque aussi sur les
  erreurs préexistantes des fichiers touchés par la PR.
- pgTAP sur DEV Cloud uniquement après réservation du créneau et vérification de la cible, via MCP `execute_sql` (BEGIN/ROLLBACK), pas de runner local. SQL
  >~12 KB : POST le fichier sur l'API `database/query` (troncature inline MCP).
- E2E Playwright : specs dans `tests/e2e/`, `pnpm e2e` (config racine, apps
  buildées et servies en local contre la base dev V3). Le workflow
  `playwright-e2e.yml` est manuel ; l’agent confirme les mutations dev nécessaires
  à l’objectif dans ses paramètres de lancement :
  une PR POS ou money-path n'est pas automatiquement couverte par l'E2E.
- Filets CI : `ci.yml` (gardes gouvernance nues + lint-ratchet + build/tests) ;
  `pgtap-pr.yml` classe toutes les PR : pgTAP est requis pour
  `supabase/{migrations,tests,functions}`, son workflow, son classificateur et
  son script de découpage (`scripts/ci/pgtap-shards.mjs`). La suite tourne en
  morceaux parallèles, plus un morceau `exclusive` lancé seul ensuite pour les
  fichiers qui posent un DDL sur un objet partagé. Les fichiers tournent sous
  verrous partagés et s'interbloquent parfois en parallèle, parfois sans trace :
  un fichier qui n'y passe pas est relancé seul par ce morceau `exclusive`, et
  seule cette relance décide de son verdict. Le job `pgtap` agrège : il
  n'est vert que si chaque morceau l'est et si les fichiers exécutés égalent
  exactement le plan. Un fichier instable se relance par « Re-run failed jobs ».
  Le contrôle `db-gate` exige soit cette preuve réussie, soit une non-applicabilité
  justifiée ; un test applicable ignoré ne suffit pas, même pour Dependabot.
  Une PR front-only n'exécute pas de tests DB. Le lancement manuel exige toujours
  pgTAP ; `pgtap-nightly.yml` contient une programmation périodique dont l’activation
  effective se vérifie sur GitHub. Un horaire déclaré ne prouve pas une exécution.
  Les gardes gouvernance
  (`scripts/ci/`) passent avant le build ; leur liste courante est dans le job
  `governance-guards` de `ci.yml`, sans compteur dupliqué ici. Plusieurs utilisent
  `_guard-lib.mjs` ; les gardes à baseline appliquent la règle : plafond, jamais
  plancher. Une PR frontend BO les croise toutes. La garde `line-total-formula`
  impose `lineTotalOf`/`lineUnitEach` du domaine pour le prix d'une ligne : jamais
  de recomposition `unit_price + price_adjustment`.
  **Le lint-ratchet ne lint que les fichiers CHANGÉS par la PR** : toucher une
  seule ligne d'un vieux fichier l'y fait entrer et réveille ses erreurs
  préexistantes. Le rejouer en local se fait par lots — `xargs` sur ~170 fichiers
  dépasse la limite de ligne de commande Windows et **échoue en silence**, ce qui
  rend un « propre » qui ne vaut rien.
  `vitest-live.yml` = dispatch MANUEL des tests du package
  `@breakery/supabase-tests` (pas `@breakery/supabase`). Ne pas le lancer pendant
  une autre suite connectée ou le cron pgTAP : même base dev partagée.
  `staging-deploy.yml` s'arrête volontairement avant déploiement tant qu'une
  procédure DB ciblée n'est pas validée ; provisionner des secrets ne l'active pas.
- Env : Vite lit `.env` à la RACINE du repo ; vitest lit `apps/<app>/.env.local`
  (copier les deux dans un worktree).
- Hébergement (ADR-030/033) : BO sur Vercel ; POS/KDS/écran client en LAN,
  servis par le PC boutique. `print-bridge` sait servir le bundle avec
  `POS_DIST_DIR`. Ne pas publier le POS sur Vercel.

## Sources communes des agents

- Modifier les règles racines dans `AGENTS.md`, les skills métier dans
  `.agents/skills`, les profils de rôle dans `.claude/agents/*.md`.
  `AGENTS.md` est la seule copie du texte des règles racines : `CLAUDE.md` n'est
  qu'un pointeur généré qui l'importe, et une règle écrite là serait invisible
  pour Codex. Ce pointeur, les copies métier `.claude/skills` et les profils
  `.codex/agents` sont générés par `node scripts/agents/sync.mjs --write` puis
  contrôlés par `node scripts/agents/sync.mjs --check`. Les copies Playwright CLI
  et Impeccable restent gérées par leurs outils. Ne pas éditer les miroirs à la
  main. Les skills citent `CLAUDE.md` ou `AGENTS.md` selon leur arbre : les deux
  chemins mènent au même texte.
- Diagnostic local sans installation ni nettoyage : `node scripts/agents/doctor.mjs`.
  Repères ciblés par chemin : `node scripts/agents/context.mjs <chemin>`.
  Les profils `context:snapshot` restent des inventaires, pas des listes à tout lire.
- Preuve Vitest ciblée : `node scripts/agents/test.mjs <fichier-test>`.
  Le lanceur refuse les tests absents ou tous ignorés. Les tests live exigent
  le rattachement à l’objectif et `--allow-dev-mutations`, sur dev uniquement.

## Critical patterns — don't break these

- **Production ERP depuis le 21 décembre 2026** : Supabase auto-hébergé sur VPS,
  API `https://erp-api.the-breakery.com`, BO Vercel, POS et bridge locaux.
  `yjhhhmjgsmyzyymvixot` identifie la lignée V3 et l'ancien Cloud conservé
  pour une reprise explicitement décidée. Ne jamais en déduire une URL,
  écrire sur cette copie ou réactiver ses tâches par défaut. V2
  `abjabuniwkqpfsenxljp` reste incompatible. Voir [ADR-078](docs/adr/078-cibles-erp-vps.md)
  et [état des environnements](docs/runbooks/etat-environnements.md).
- **DEV et CI** : Cloud V3 `ikcyvlovptebroadgtvd` (`the-breakery-v3-dev`).
  Le DEV VPS reste arrêté hors copie de sauvegarde, sans bascule de CI.
  MCP DEV : `apply_migration`, `execute_sql`, `generate_typescript_types`.
  Ne jamais lancer `pnpm db:reset`, `supabase start` ou `supabase db reset`.
  Vérifier séparément la cible SQL et l'API avant intervention. Une référence
  Cloud ou un résultat DEV ne prouve ni l'accès ni l'état du VPS.
  Ces identités ne prouvent ni une bascule des applications ni
  l'autorisation d'écrire en production.
- **Release réelle** : exiger `SUPABASE_BACKEND_URL_PRODUCTION` égal à
  `https://erp-api.the-breakery.com`, la lignée V3 et le même `backendUrl`
  dans le manifeste. Refuser les origines absentes, mixtes ou divergentes.
- **Avant une installation ou un essai POS sur appareil, prouver la cible.**
  Identifier l'environnement demandé et vérifier l’origine API exacte dans le
  bundle exact à installer, puis dans l'application réellement chargée. Restituer
  la cible et l'identifiant du bundle avant les interactions de test. Si les
  cibles diffèrent, arrêter l'installation ou les essais qui en dépendent et
  signaler l'écart. Une configuration locale, un souvenir ou un catalogue aux
  mêmes identifiants ne prouve pas la cible du terminal. Une demande concernant
  le catalogue de production se vérifie en lecture seule sur la production V3 ;
  les constats dev ne s'y transposent pas. Les migrations, écritures et essais
  production restent limités aux gestes nécessaires à l’objectif demandé, sur une
  cible prouvée. Aucun essai créant une commande ou un paiement ne découle d’une
  simple demande d’audit.
- **PIN auth fetch wrapper** — l'EF `auth-verify-pin` émet des JWT HS256 que GoTrue
  (ES256) ne valide pas par le header par défaut. Le client Supabase utilise un fetch
  wrapper qui injecte le PIN JWT via `setSupabaseAccessToken` (`packages/supabase`).
  Jamais de `Authorization` brut ni `auth.setSession`.
- **Realtime channel names uniques par mount** — StrictMode double-monte, les noms
  partagés collisionnent en silence. Voir `useKdsRealtime.ts`.
- **`packages/domain` est IO-free** — pas de fetch, pas de Supabase, pas de React.
- **Order writes = RPCs uniquement, jamais d'insert brut.** Le POS poste l'EF
  `process-payment`, qui appelle côté serveur la RPC money-path courante. Le POS
  n'appelle jamais la RPC directement. PIN discount vérifié in-EF, transporté par
  nonce `discount_authorizations`. Combos validés ET pricés serveur
  (famille `_resolve_combo_price`) — y compris les modificateurs des composants :
  ajustements résolus contre le composant, groupes requis exigés serveur,
  ingrédients déduits/restitués (ADR-017). Plafonds promo hard-gatés sous
  advisory lock.
  Prix B2B résolu serveur (négocié > catégorie > retail), `unit_price` client ignoré.
  Déduction stock de vente via le helper de la famille `_record_sale_stock`.
  **Les versions de RPC bumpent souvent — TOUJOURS vérifier la version live dans
  `supabase/migrations/` + le call-site avant de te fier à un numéro.**
- **Audit-trail = table `audit_logs` UNIQUEMENT** (la vue `audit_log` singulier est
  droppée). `metadata` (contexte) et `payload` (diff) sont deux colonnes distinctes —
  ne pas fusionner. Jamais d'INSERT direct depuis le code app.
  **`actor_id` attend un `user_profiles.id`, JAMAIS `auth.uid()`** — tout compte créé
  par le back-office a `id <> auth_user_id`. Résoudre le profil
  (`WHERE auth_user_id = auth.uid() AND deleted_at IS NULL`) avant d'écrire.
- **`stock_movements` = ledger append-only.** RLS révoque UPDATE/DELETE. Écritures
  via RPCs SECURITY DEFINER seulement. `unit` NOT NULL (auto-résolu par
  la famille `record_stock_movement` si NULL). `unit_cost` en unité de BASE (qty ×factor,
  cost ÷factor à la réception). Contrainte section movement-type-aware.
- **Idempotence, 2 saveurs** : (1) header HTTP `x-idempotency-key` pour le retry
  EF (UUID en `useRef`, helper `_shared/idempotency.ts`) ; (2) arg RPC
  `p_client_uuid`/`p_idempotency_key` pour l'idempotence métier (table dédiée,
  race gérée par catch `unique_violation` + re-read). Replay renvoie le résultat
  de la 1ʳᵉ exécution.
- **Outbox offline = formats append-only.** Un `kind` d'intent publié
  (`offlineOutbox.ts`) ne se supprime JAMAIS sans purge prouvée des terminaux :
  un poste mis à jour avec des ventes en file rejouerait dans le vide, et ces
  enregistrements sont de l'argent déjà encaissé. On ajoute un kind, on garde
  l'ancien en LECTURE (`offlineReplay.ts`). Ne mettre en file que les opérations
  autorisées hors ligne (ADR-015, exclusion de `store_credit`). Au rejeu, un échec
  transitoire conserve la file et arrête le drain ; un rejet définitif classé
  explicitement met l'intent et ses dépendances en quarantaine durable, puis le
  drain continue sur les opérations indépendantes (ADR-018). Un code inconnu
  reste transitoire. Cette quarantaine opérationnelle n'est pas la quarantaine
  documentaire : elle conserve des faits à régulariser, sans purge automatique,
  avec une trace et une alerte pour les règlements concernés. Elle n'autorise
  jamais un moyen de paiement exclu hors ligne.
- **RPC versioning monotone** — jamais éditer une `_vN` publiée. Créer `_vN+1` et
  DROP l'ancienne dans la même migration.
- **Tout bump/copie de RPC part du corps live `pg_get_functiondef`, jamais du
  fichier de migration d'origine.**
- **Migrations** : numérotation NAME-block monotone (vérifier le plus haut dans
  `supabase/migrations/` avant de choisir). **Jamais de `BEGIN;`/`COMMIT;` dans le
  corps** — MCP wrappe déjà, un COMMIT interne casse l'atomicité. Toujours régénérer
  les types après un changement de schéma (cause n°1 de CI cassée) : cible
  `packages/supabase/src/types.generated.ts`, via MCP `generate_typescript_types`
  (le script `pnpm db:types` existe mais exige `SUPABASE_DB_URL`).
- **Grants anon, defense-in-depth** : `REVOKE ... FROM anon` est INSUFFISANT seul —
  anon hérite EXECUTE via PUBLIC. Toute migration REVOKE-on-functions doit aussi
  `REVOKE ... FROM PUBLIC` + `ALTER DEFAULT PRIVILEGES ... REVOKE ... FROM PUBLIC`.
  Besoin anon légitime = grant explicite par objet + `COMMENT ... 'anon-callable: <raison>'`.
- **Overrides de sécurité = `pnpm-workspace.yaml`, JAMAIS `package.json`.** pnpm 11
  ne lit plus le champ `pnpm` de `package.json` : un pin dependabot ajouté là est
  ignoré EN SILENCE — install verte, dépôt non protégé. Le bloc `overrides:` vit
  dans `pnpm-workspace.yaml`. La seule preuve qu'il s'applique est sa recopie en
  tête de `pnpm-lock.yaml` : le lire après l'install, ne pas se fier au fichier
  source. Symétriquement, un `pnpm-workspace.yaml` lu par un pnpm 9 ignore ces
  mêmes overrides sans rien dire — toute la CI doit rester sur la version du
  `packageManager`.
- **PIN / secrets en header HTTP, jamais en body JSON** (les bodies sont loggés).
  Header dédié type `x-manager-pin`, hard cutover dans le même commit.
  **Portée : les Edge Functions** (arbitrage 2026-08-31). Vers une **RPC Postgres**
  appelée par PostgREST, le PIN est au contraire un **argument** (`p_manager_pin`) :
  c'est le seul véhicule que la fonction peut réellement valider, et une RPC ne lit
  pas les en-têtes. `approve_expense` a justement été déplacée du header vers l'argument
  le 2026-06-01 parce que la RPC ne lisait jamais l'en-tête — le PIN était affiché,
  jamais vérifié. Ne pas « re-corriger » ces RPC vers le header. Le critère d'audit
  n'est pas le véhicule mais : **la cible vérifie-t-elle le PIN, avec verrouillage ?**
- **Enums : source unique = Postgres.** Aucun string littéral dérivé côté TS
  (`take_away` vs `take_out` = la classe de bug à tuer).
- **L'interface parle ANGLAIS, les commentaires et la doc parlent français.**
  Aucune lib i18n : les chaînes sont en dur dans le JSX, et aucune garde CI ne
  surveille la langue. Le français y glisse par réflexe de session — deux PR
  consécutives (#429, #433) n'ont servi qu'à l'en ressortir. Tout libellé,
  placeholder, toast, message d'erreur ou titre de page s'écrit en anglais.
- **Pas d'alpha sur un token de couleur `var()` nu** (`bg-danger/15`, `bg-gold/5`) :
  Tailwind supprime la déclaration EN SILENCE, la couleur n'apparaît jamais. Seule la
  famille `cat-*` est déclarée `rgb(var(--x) / <alpha-value>)`. La vérité est dans
  `packages/ui/tailwind-preset.ts` — un nom hors famille (`bg-bg-card`) meurt pareil.
  Garde CI n°3 (`tailwind-dead-classes.mjs`).
- **Fuseau métier = paramètre de session PostgreSQL**, posé pour toute la base
  (`Asia/Makassar`) par `20260503000000_init_extensions_enums.sql`. Un cast
  `::date` sur un `timestamptz` rend donc DÉJÀ le bon jour métier : ne jamais
  conclure à un décalage de fuseau sans l'avoir vérifié sur les données. La
  colonne `business_config.timezone` est un miroir, pas l'autorité. Le fuseau est
  une constante de déploiement (ADR-019), pas un réglage à chaud.
- ⚠️ **Bookkeeping cloud `schema_migrations` abîmé** (repair historique, ~400 lignes
  supprimées) — schéma réel intact, workflow MCP non affecté. Ne pas « réparer ».

## Git

- **Avant chaque création de PR, y compris une draft : audit agents obligatoire.**
  L'agent charge `.agents/skills/agents-maintenance/SKILL.md`, vérifie le worktree
  et le diff avec la branche cible, puis confronte les passages concernés
  d'`AGENTS.md` au code, aux workflows et à la documentation vivante. Il présente
  les écarts, améliorations et alternatives avec leurs preuves avant l'ouverture.
  L’agent corrige et valide les écarts nécessaires à l’objectif avant l’ouverture ;
  un choix hors objectif ou une information indispensable manquante reste bloquant.
  Après les corrections, vérifier les miroirs et les
  gardes documentaires applicables. Restituer dans la PR le périmètre audité,
  les corrections validées, les contrôles et les limites. Une modification
  ultérieure du diff impose de revalider les conclusions qu'elle affecte.
- Branches : `feat/<scope>`, `fix/<scope>`, `chore/<scope>` ; `docs/<scope>` pour
  un sujet documentaire. Une branche = un sujet.
  (Le préfixe `swarm/` est aboli avec le mode multi-session.)
- Commits conventionnels (`feat(scope): …`). Co-author l'agent qui a assisté,
  nommé par l'agent lui-même : ce fichier sert les deux outils.
- **Les commits documentaires suivent la revue et les contrôles, sans validation
  intermédiaire du propriétaire dans le périmètre de l’objectif.**
- **Jamais de commit direct sur master.** Tout changement passe par une branche
  (`feat/`, `fix/`, `chore/`) puis une PR — même un fix d'une ligne. Si la session
  démarre sur master, créer la branche AVANT le premier commit.
- Windows : des fichiers 0-byte apparaissent à la racine (redirections ratées :
  `0`, `5`, `limite`…). `git status` avant chaque commit, suppression par chemin
  exact — JAMAIS `git clean -f` (risque d'emporter du travail non tracké).

## MCP

- Pour le DEV Cloud, utiliser les outils du connecteur Supabase actif dans le client courant.
  Vérifier leurs noms réellement exposés ; ne pas déduire un préfixe depuis un
  ancien client ou une ancienne session. Leur présence ne prouve pas l’accès à la cible.
