# État des environnements et reprise factuelle

Relevé initial du 8 octobre 2026 (UTC+8), validé par Mamat.
Le [complément du lot 1](#complément-du-8-octobre-2026--lot-1-de-préparation-production)
est validé par Mamat le 9 octobre 2026 ; les sections hors complément conservent
les limites du relevé initial et ne sont pas réécrites en état actuel.
Le complément du 29 octobre décrit séparément la mise en service observée.

## Relevé consolidé du 25 décembre 2026 (WITA)

- ERP en production depuis la [bascule du 21 décembre](vps-cutover-20261221.md)
  sur Supabase auto-hébergé, API `https://erp-api.the-breakery.com`.
  BO Vercel observé au SHA court `4276d87`, bundle ciblant le VPS.
  Rekana observé au SHA court `9c1ea85`, publication indépendante.
- Paquet Windows du 24 décembre, [run 51608348491](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/51608348491),
  SHA court `4276d87`. Contrôle hors ligne rapporté : empreintes vérifiées,
  `backendUrl` VPS explicite et bundle concordant. Ce constat ne prouve pas
  l’installation ni la version ouverte sur un terminal.
- DEV et CI sur Cloud `the-breakery-v3-dev` (`ikcyvlovptebroadgtvd`).
  DEV VPS installé et testé le 21 décembre, pile complète arrêtée au relevé.
  La copie de sauvegarde DEV PostgreSQL et fichiers reste active.
  Aucune redirection CI ni suppression Cloud avant qualification distincte.
- L’ancien Cloud PROD reste conservé. Les références Cloud des observations
  antérieures à la bascule sont historiques. Voir [ADR-078](../adr/078-cibles-erp-vps.md)
  et [conditions de reprise](sauvegardes-et-reprise.md).

## Usage et sources

Ce document est le point d'entrée des observations opérationnelles. Une date
décrit un relevé, jamais la durée de validité d'un environnement. Recontrôler
la cible et l'artefact réellement chargé avant toute action qui en dépend.
Ni une mémoire, ni un numéro de version, ni un résultat CI ne prouve une
installation. Aucune autorisation opérationnelle n'est accordée par ce bilan.

Les décisions restent dans les ADR et les règles dans [AGENTS](../../AGENTS.md).
Les procédures et bilans d'import restent dans le [runbook V3](production-v3-cutover.md).
Pour reprendre un chantier, utiliser le [bilan de lot](agent-tooling.md#reprise-et-clôture-dun-lot),
Git, les PR et leurs preuves. Les plans de session restent en conversation.

| Qualification | Signification |
|---|---|
| Observé directement | Lecture effectuée à la date indiquée, sur la surface nommée |
| Rapporté par une preuve datée | Constat d'un autre relevé ; non relu sur la surface réelle |
| Configuré mais non vérifié | Déclaration ou mécanisme présent, sans preuve d'exécution |
| Inconnu | Accès ou preuve insuffisants ; ne pas compléter par déduction |

## Complément du 1er janvier 2027, 18 h 39 — lot #897 à #900 : base et back-office `c156d2f`, caisse `6764afb3`

Relevé du 1er janvier 2027, UTC+8. Base de production du VPS, back-office et
poste de caisse ; aucune Edge Function, aucune APK. Observé directement, sauf
les lignes rapportées par GitHub.

Motif : demande de Mamat du 1er janvier, livrer ensemble les PR #897, #898, #899
et #900 après la fermeture de la caisse. La première demande de publication, sur
`af5f9201`, avait été refusée par Mamat pour tout regrouper.

| Surface | Observation | Limite |
|---|---|---|
| Preuves | CI `53061041494` et pgTAP `53061527325` verts sur `c156d2f8` | Rapporté par GitHub |
| Avant la bascule | Dernière session de caisse close à 18 h 26, aucune ouverte. Corps des fonctions de départ égaux aux empreintes attendues ; aucune des dix migrations présente | — |
| Sauvegarde | `vps-prod-20270101-182937.cms`, 308 471 288 octets, SHA-256 `11602134…` égal à son fichier `.sha256` | Restauration non rejouée |
| Base de production | Répétition complète avec annulation, sans reste en base, puis application à 18 h 31 en trois transactions : `20261230000001` à `20261230000004` et `20261231000001` ; `20270101000001` seule (valeur d'énumération) ; `20270101000002` à `20270101000005`. Contrôle final réussi : corps et droits des fonctions, retrait des anciennes, déclencheurs, tâche planifiée des partitions, horodatage du comptage | Aucune réception, production ou vente créée pour vérifier |
| Back-office | Préparé sans domaine par le run `53065469471`, approuvé dans GitHub, puis promu sans reconstruction à 18 h 31 : `dpl_5cegHgpcEwDop9xPvfH3CBndwi59`. Les 387 fichiers HTML, JS et CSS servis par `backoffice.the-breakery.com` sont égaux au manifeste ; cible `https://erp-api.the-breakery.com` seule | Écrans non parcourus avec un compte |
| Paquet caisse | `package-shop-release.yml`, run `52749366883`. Cible `https://erp-api.the-breakery.com` seule, dans le manifeste et les scripts. Archive `6764afb3`, SHA-256 `aa1a22e7…`, égale à son `.sha256`. Ses appels de fonctions existent tous dans la base migrée | — |
| Poste de caisse `Pos` | Installation par MeshCentral dans `C:\BreakeryV3\updates-6764afb3`, configuration reprise de `updates-vps-4beda7b3`, empreintes du lanceur et de la configuration externe relues sur le poste. `SHOP_RELEASE_VERIFIED 6764afb3`, état `verified` à 18 h 38 ; les deux `/health` rendent `6764afb3` ; tâche planifiée en cours. Signal d'une imprimante reçu en base à 18 h 39 | Écran caisse non rechargé, impression papier non contrôlée |
| Tablettes | Non mises à jour : l'APK embarque son propre paquet | Version installée non relue |

Retour possible : paquet caisse `4beda7b3` et lanceur sauvegardé gardés sur le
poste ; back-office précédent `dpl_7sf4SRPEJ1oKbdkAiEDfz6QHG4ZQ` ; scripts SQL de
retour hors Git sous `.release-manifests/db-c156d2f-20270101/`. Le back-office et
la base se ramènent ensemble : l'ancien back-office appelle des fonctions que ce
lot a retirées. La valeur d'énumération ajoutée reste en base après un retour.

## Complément du 21 décembre 2026, 21 h 42 — production ERP et Rekana sur VPS

La bascule autorisée de la base, de l'API, des fichiers et des clients de
production a été observée le 21 décembre, UTC+8. Le bilan détaillé, les SHA,
les contrôles et les limites sont dans le [relevé de bascule VPS](vps-cutover-20261221.md).
Le projet Supabase hébergé antérieur est conservé pour le retour contrôlé ; la
CI de développement utilise encore son environnement distinct. Les sections
historiques ci-dessous ne décrivent donc pas la cible de production actuelle.

## Complément du 16 décembre 2026, 19 h 58 — extras multiples et extras ajoutés après envoi en cuisine (ADR-074, PR #871) : base, caisse `1836c8b4` et APK tablettes 1.29

Relevé du 15 décembre 2026, 16 h 14, au 16 décembre 2026, 19 h 58, UTC+8.
Base de production, poste de caisse `Pos` et tablettes ; aucune Edge Function,
aucun back-office republié. Observé directement, sauf les lignes rapportées
par GitHub.

Motif : demande de Mamat — plusieurs extras sur un même produit, et ajout d'un
extra depuis la tablette serveur quand la commande est déjà partie en cuisine.
Mise en production décidée par Mamat le 15 décembre, sans code manager.

| Surface | Observation | Limite |
|---|---|---|
| Base de production | Avant : corps des fonctions appelées identiques au dev (`md5`), table absente. Migration `20261215000001_adr074_tablet_item_extras` appliquée sous `20261215161418`. Après : `add_order_item_extras_v1` exécutable par `authenticated`, pas par `anon` ; RLS active sur `order_item_extras_idempotency_keys` ; 399 options `multi_select` actives, aucun groupe d'extras en `single_select` | Aucun extra ajouté en production pour vérifier |
| Paquet caisse | `package-shop-release.yml`, run `49535225423`, vert sur `1836c8b4` (fusion de #871), après la preuve pgTAP `workflow_dispatch` (run `49529333960`). Archive SHA-256 `ab3be1b3…`, égale à son `.sha256` ; `release.json` porte `1836c8b4` | Rapporté par GitHub pour le run |
| Poste de caisse `Pos` | Aucune session de caisse ouverte (dernière close à 18 h 11). Installation par MeshCentral dans `C:\BreakeryV3\updates-1836c8b4`, configuration reprise de `updates-779e4ed2`. `install-shop` : `SHOP_RELEASE_VERIFIED 1836c8b4`, code 0, état `verified` à 19 h 23. Les deux `/health` répondent `ok`, `release_sha` `1836c8b4` ; tâche planifiée en cours. Release précédente gardée : `779e4ed2` | Écran caisse non rechargé et imprimante non contrôlée au relevé |
| APK 1.29 | Fabriquée sur `DESKTOP-EUP9I15` depuis le `dist` du paquet `1836c8b4` (point d'entrée `index-DqZgvGn-.js`), `assembleDebug` (JDK 21). `com.thebreakery.pos` 1.29 (code 30), SHA-256 `5e7a3ab6f7b786eecad8410b8fabc8f06fc85612673c646bb4b3be87ab10c4b8`, certificat `100d48b8…`, égal à celui de la 1.28. Conservée hors Git sous `.release-manifests/tablet-apk-1.29-20261216/` | — |
| CS30 (`A59T11BGT3A01119`) | USB. Avant : 1.28 (code 29), certificat installé `100d48b8…`. `adb install -r` : 1.29 (code 30) à 19 h 55, première installation inchangée (8 octobre) ; l'application démarre | Écran non relu |
| Galaxy Tab A8 (`R9RT200NJHB`) | USB. Avant : 1.28 (code 29), certificat installé `100d48b8…`. `adb install -r` : 1.29 (code 30) à 19 h 58, première installation inchangée (22 août) ; l'application démarre | Écran non relu. Batterie à 8 % au relevé |

## Complément du 16 décembre 2026, 15 h 32 — vente non saisie au rapprochement bancaire (ADR-075, PR #872) en production côté base et back-office `aeb6e157`

Relevé du 16 décembre 2026, UTC+8. Base de production, base de dev et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK.
Observé directement, sauf les lignes rapportées par GitHub.

Motif : rapprocher le versement QRIS du 13 décembre (2 965 368 IDR), supérieur
aux ventes QRIS saisies du 12 (2 952 000 IDR) parce qu'une vente de 30 000 IDR
n'a pas été saisie en caisse.

| Surface | Observation | Limite |
|---|---|---|
| Base de dev | `20261216000001_bank_reconciliation_unrecorded_sale` appliquée le 16 décembre avec l'accord de Mamat. Types régénérés : identiques à ceux de la PR pour `bank_reconciliation_post_v9` et `unrecorded_sale_amount` | — |
| Preuves sur `aeb6e157` | `ci.yml` run `49730233956` (push) vert. `pgtap-pr.yml` run `49730428861` (`workflow_dispatch`) vert, `pgtap-exclusive` compris ; le nouveau fichier `bank_reconciliation_unrecorded_sale.test.sql` est passé sur la PR | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | `bank_reconciliation_post_v8` : même corps (`md5` `8d64079328974c83509e226ef3f62643`) qu'en dev avant la migration ; comptes `4100`, `2110`, `1112`, `1115` actifs ; `current_pb1_rate`, `round_idr` et `_bank_money` présents | — |
| Migration additive | `20261216000001` appliquée sans son `DROP FUNCTION` sous `20261216135524` (`bank_reconciliation_unrecorded_sale_additive`). Après : `bank_reconciliation_post_v9` de même corps qu'en dev (`md5` `7f2cfce23e54df82e042ef56558a7acb`), `anon` sans `EXECUTE`, `authenticated` avec | — |
| Publication | `production-backoffice.yml`, run `49735022793`, approuvé par Mamat, job `publish` vert à 15 h 05 ; alias `backoffice.the-breakery.com` posé sur le build de `aeb6e157`, qui appelle `bank_reconciliation_post_v9` | Rapporté par GitHub. Fichiers servis non relus : le domaine n'était pas joignable depuis la session |
| Retrait | Avant : aucune fonction de la base et aucun fichier de `apps` ou `supabase/functions` hors tests ne citaient `bank_reconciliation_post_v8`. Retrait appliqué sous `20261216153155` (`bank_reconciliation_unrecorded_sale_retire_v8`). Après : seule `bank_reconciliation_post_v9` reste, de même corps qu'en dev | Un onglet resté ouvert sur l'ancien back-office voit son envoi refusé jusqu'au rechargement |
| Versement du 13 décembre | Non rapproché à la date du relevé | À faire par Mamat, avec son PIN : vente non saisie 30 000, frais 16 632 |

## Complément du 15 décembre 2026, 0 h 49 — APK tablettes 1.28 (bouton « Print Wi-Fi code », ADR-072) installée sur le CS30 et la Galaxy Tab A8

Relevé du 14 décembre 2026, 23 h 28, au 15 décembre 2026, 0 h 49, UTC+8.
Tablettes et lecture seule de la base de production ; aucune migration, aucune
Edge Function, aucun back-office, aucun paquet caisse installé. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : demande de Mamat du 14 décembre — fabriquer l'APK 1.28 depuis `master`
avec le certificat de la 1.27, et s'arrêter avant installation si le
certificat ne correspond pas à celui des tablettes.

| Surface | Observation | Limite |
|---|---|---|
| Source | Archive `shop-release-779e4ed2…` du run `Package Shop Production` 49266589060, vert sur `779e4ed2` (pointe de `master`, fusion de #868). SHA-256 de l'archive égal à son `.sha256` (`920f5405…`) ; `release.json` porte `779e4ed2` | Rapporté par GitHub pour le run |
| Base de production, avant installation | `wifi_vouchers` existe ; `claim_wifi_voucher_v1` et `import_wifi_vouchers_v1` existent | Lecture seule. Stock de codes Wi-Fi non relu |
| APK 1.28 | `dist` du paquet copié, `cap sync android`, `assembleDebug` (JDK 21). `com.thebreakery.pos`, version 1.28 (code 29), SHA-256 `0292d68c3775adba66815a951df99e183feb385ccba14d3c3df53d5c5bf8f872`. Point d'entrée `index-B4Q5Vt1G.js`, égal à celui du paquet ; seule la référence de production ; libellé « Print Wi-Fi code » présent. Certificat `100d48b8…`, égal à celui du fichier 1.27. Conservée hors Git sous `.release-manifests/tablet-apk-1.28-20261214/` | — |
| CS30 (`A59T11BGT3A01119`) | Câble sans données : connexion par débogage sans fil. Avant écriture : 1.27 (code 28) ; APK installée extraite, certificat `100d48b8…`. `adb install -r` : 1.28 (code 29), première installation inchangée (8 octobre) ; l'application démarre sur l'écran PIN avec l'utilisateur mémorisé | Aucun ticket Wi-Fi imprimé |
| Galaxy Tab A8 (`R9RT200NJHB`) | Débogage sans fil. Avant écriture : 1.27 (code 28), certificat installé `100d48b8…`. `adb install -r` : 1.28 (code 29), première installation inchangée (22 août) ; écran PIN avec l'utilisateur mémorisé | Batterie à 6 % au relevé. Aucun ticket Wi-Fi imprimé |

Le ticket Wi-Fi part de la tablette vers le pont d'impression de la caisse avec
un nouveau type de travail (`wifi`), que seul un pont construit depuis
`779e4ed2` sait contrôler. L'installation du paquet caisse correspondant n'a
pas été vérifiée dans ce relevé : la contrôler avant le premier essai du bouton.

## Complément du 13 décembre 2026, 11 h 09 — assistant du back-office (ADR-071, PR #866) en production côté base, Edge Function et back-office `371168fa`

Relevé du 13 décembre 2026, UTC+8. Base de production, Edge Function
`staff-assistant` et back-office ; aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub et la preuve indirecte de la
clé.

Motif : Mamat a demandé un assistant qui répond au personnel, en indonésien,
sur l'utilisation du back-office et les erreurs, sans rien modifier ni révéler
de secret. Mise en production demandée par Mamat le 13 décembre.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur la PR #866 | `ci.yml` et `pgtap-pr.yml` verts au SHA `921c63b9` (`staff_assistant.test.sql` : 50 assertions, 0 échec), fusion `371168fa` | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Preuves sur master | Au SHA `371168fa` : `ci.yml` déclenché par le push vert (run 49055839853), `pgtap-pr.yml` lancé à la main vert (run 49057210450, dont `pgtap-exclusive`, `pgtap` et `db-gate`) | Rapporté par GitHub |
| Base de production, avant écriture | Table et fonctions de l'assistant absentes. Les cinq fonctions dont dépend la migration ont un `md5` de corps identique à dev ; les colonnes des treize tables lues par ses fonctions sont identiques (178 colonnes) | Une session de caisse était ouverte : délai d'attente de verrou de 5 s posé avant la migration |
| Migration | Texte du fichier `20261212000009_adr071_staff_assistant`, appliqué à 10 h 29 sous le nom `adr071_staff_assistant`. Après : `md5` des six corps identiques au fichier et à dev ; droits identiques à dev, rien à `anon` ; table en ajout seul, RLS active avec une seule policy restrictive ; 0 ligne | Aucun échange encore enregistré en production |
| Edge Function `staff-assistant` | Version 1, déployée à 10 h 35. Les 21 fichiers téléchargés sont identiques à `371168fa`. Appel sans session : 401 `session_token_required` ; jeton inventé : 401 `session_not_found` ; réponses `no-store` | Aucune question réelle posée : il faut une session PIN, et chaque question est facturée |
| Clé de l'API Claude | Les contrôles de factures de l'ADR-070, qui lisent le même secret du projet, ont obtenu une réponse du modèle entre le 12 décembre à 23 h 42 et le 13 décembre à 10 h 14 | Preuve indirecte : l'outil ne lit pas les secrets |
| Back-office | `production-backoffice.yml` (run 49059742432), approuvé dans l'environnement `Production`, publié à 11 h 09 sur `backoffice.the-breakery.com`. Le site sert `index-YLNR6peC.js` ; ses 379 scripts contiennent la page « Assistant history », l'appel à `staff-assistant` et les deux lectures de l'historique ; seule la référence Supabase de production y figure | Les onglets déjà ouverts gardent l'ancien code jusqu'au rechargement |

## Complément du 11 décembre 2026, 10 h 47 — comptage sans perte automatique sauf réserve Delight (ADR-068, PR #856) en production côté base

Relevé du 11 décembre 2026, UTC+8. Base de production seulement ; aucune Edge
Function, aucun paquet caisse, aucune APK. Observé directement, sauf les lignes
rapportées par GitHub.

Motif : décision de Mamat du 11 décembre (option A). Le comptage du soir ne
déclare plus de perte pour les produits jetés le soir ni pour ceux à durée
maximale ; seule la réserve Delight non vendue reste déclarée en perte.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur la PR #856 | `ci.yml` et `pgtap-pr.yml` verts au SHA `05fc83b7` (dont `pgtap-exclusive`, qui porte `adr058_display_count`), fusion `f980077c` | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | Corps live v3 des familles `submit_display_day_closing` et `correct_display_day_count` : `md5` normalisés `2b5a2e8c…` et `0b3c23bc…`, identiques à dev ; aucun comptage du 11 enregistré | — |
| Migration | Texte du fichier `20261211000001_display_count_no_auto_waste`, appliqué à 10 h 47 sous le nom `display_count_no_auto_waste`. Après : v4 créées, v3 devenues relais ; `md5` des quatre corps identiques à dev ; EXECUTE à `postgres`, `authenticated` et `service_role`, rien à `anon` | Aucun comptage réel encore passé sur la nouvelle règle |
| Caisse et tablettes installées | Appellent encore la v3, qui relaie vers la v4 : la nouvelle règle s'applique sans reconstruction | Le paquet suivant appellera la v4 directement |
| Back-office | Le code fusionné appelle la v4 de la correction et porte les nouveaux textes d'aide | Déploiement Vercel non vérifié dans ce relevé |

## Complément du 10 décembre 2026, 22 h 31 — production saisie après le comptage hors vitrine (ADR-067, PR #854) en production côté base

Relevé du 10 décembre 2026, UTC+8. Base de production seulement ; aucune Edge
Function, aucun back-office, aucun paquet caisse, aucune APK. Observé
directement, sauf la ligne rapportée par GitHub.

Motif : le 9 décembre, une production de Cruffin oubliée le matin a été saisie
à 18 h 51, après le comptage de 18 h 14. La vitrine a reçu deux fois les mêmes
5 pièces ; le comptage du 10 a déclaré un faux manque de 4 (déclaration
« Sedang di cari », en attente).

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur la PR #854 | `ci.yml` et `pgtap-pr.yml` verts au SHA `a8a713e3`, fusion `ff0cbce7` | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | Corps live du helper `stock_private` de la famille `feed_display_from_production` : `md5` `9d203dde…`, identique à dev avant application | — |
| Migration | Texte du fichier `20261210000002_production_feed_after_display_count`, appliqué à 22 h 31 sous le nom `production_feed_after_display_count`. Après : `md5` `441a6a6d…`, identique à dev ; droits inchangés (EXECUTE à `postgres` seul) | Aucune production saisie en production pour vérifier ; le premier cas réel laissera une trace `display.production_feed_skipped` |
| Déclarations du 10 décembre | Cruffin : « Sedang di cari » (4) et « sisa kemarin malam » (1) toujours en attente, toutes deux à rejeter (les 4 pièces sont dans la réserve du 11 ; la pièce Delight a été vendue) | Geste de Mamat dans la revue des déclarations |

## Complément du 10 décembre 2026, 19 h 10 — affectation des pièces de combo aux groupes (PR #852) en production côté base, et vente « Morning Delight » de 12 h 57 saisie après coup

Relevé du 10 décembre 2026, de 18 h 40 à 19 h 10, UTC+8, boutique fermée
(dernière session close à 18 h 33). Base de production seulement ; aucune
Edge Function, aucun back-office, aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : la caisse refusait tout « Morning Delight »
(`combo_group_violation: group "choice 1" allows at most 1 option(s), got 4`,
cinq refus entre 12 h 57 et 13 h 32 dans les journaux de `process-payment`).
Le correctif était fusionné (#852) mais pas appliqué en production. Demande de
Mamat : corriger, puis saisir la vente refusée (option retenue : saisie datée du
jour, sur la session d'origine).

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur la PR #852 | `ci.yml` run `48482088798` et `pgtap-pr.yml` run `48482088855` verts, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | `_combo_groups_assignable_v1` absente ; `_resolve_combo_price_v1` à l'ancienne boucle. Corps live de `BEGIN` à la fin de la boucle des composants égal au fichier de `master` (`md5`, sans CR) : seule la boucle finale change | — |
| Migration | Texte du fichier `20261210000001_combo_group_assignment`, sans ses commentaires hors corps de fonction (taille d'appel), appliqué sous `20261210185347` (`combo_group_assignment`). Après : un panier de quatre pièces prises dans des groupes partagés est pricé 60 000 IDR au lieu d'être refusé (lecture seule, sans vente) | Aucune vente caisse faite pour vérifier |
| Vente saisie après coup | Preuve de l'encaissement : session ouverte à 12 h 56, QRIS compté 180 000 IDR pour 120 000 IDR enregistrés. Pièces données par Mamat : 2 Chocolatine Almond, 1 Danish Raisin, 1 Cruffin. Saisie par `complete_order_with_payment_v33`, au nom du caissier de la session, dans une seule transaction qui rouvre puis referme la session sans toucher ses totaux de clôture figés. Résultat : commande `P10122026079`, 60 000 IDR, QRIS, datée 12 h 57 ; écriture du 10 décembre (1115 au débit, 2110 et 4100 au crédit) ; quatre sorties de la réserve Delight du jour et du stock. QRIS de la session : 180 000 IDR. Audit `order.late_entry` | Totaux de clôture de la session inchangés par conception (120 000 IDR QRIS) : l'écart de cette session s'explique par cette commande |
| Pertes du soir | Les pièces vendues étaient comptées en perte « expired » par la clôture vitrine de 18 h 20. Déclarations encore en attente corrigées avant approbation : Chocolatine Almond 5 → 3, Danish Raisin 4 → 3, Cruffin rejetée avec motif. Réserve du 10 décembre : vendu 2/1/1, expiré 3/3/0 | L'approbation des autres pertes reste un geste de Mamat |

### Constat laissé ouvert au 10 décembre 2026, 19 h 10

- Comptage du soir : plusieurs pièces de réserve sont comptées en vitrine
  alors que la réserve du jour les déclare expirées (mini choco almond +4,
  Chocolatine Almond +3, Danish Raisin +3). Cause non établie ; à vérifier avec
  l'équipe avant d'en tirer une règle.

## Complément du 10 décembre 2026, 0 h 20 — fidélité (ADR-064, PR #844), rapprochement bancaire automatique (PR #843) et retrait B2B qui déduit la vitrine (ADR-065, PR #845) en production côté base, Edge Functions et back-office `5474ba89` ; caisse non installée

Relevé du 9 décembre 2026, 23 h 05, au 10 décembre, 0 h 20, UTC+8, boutique
fermée. Base de production, base de dev, Edge Functions et back-office.
Observé directement, sauf les lignes rapportées par GitHub.

Motif : livrer ensemble trois PR qui se bloquaient mutuellement sur la base de
dev partagée (décision de Mamat du 9 décembre, « les trois ensemble »). Le
ruleset refusant une fusion sans contrôles verts, elles sont entrées par la PR
#846, qui reprend leurs têtes exactes (`443d5625`, `33457bd8`, `c3224d28`).

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `5474ba89` | Fusion de #846. `ci.yml` run `48331489155` (push) vert. `pgtap-pr.yml` run `48333714564` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris. Sur #846, run `48316365035` vert après relance des fichiers en interblocage | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | À 23 h 05 : aucune session de caisse ouverte. Corps live égaux aux empreintes des gardes (`md5`, sans CR) : les trois corps privés de paiement, `convert_loyalty_to_store_credit_v2`, `refund_order_rpc_v15`, `void_order_rpc_v14`, `create_sale_journal_entry`, `_record_sale_stock_v2` et `_restore_sale_stock_v1` | — |
| Migrations | Douze migrations de `20261209230616` `adr064_loyalty_settings` à `20261210001834` `bank_reconciliation_auto_match_retire`. Les fichiers `20261209000010` et `20261209000020`, trop longs pour un seul appel, sont passés en deux parties ; les deux `DROP` de `20261209000010` sont appliqués à part, après la publication du back-office | — |
| Écart sur `adr064_loyalty_money_paths` | La garde finale du fichier `20261209000004` a refusé la migration : quatre corps privés hérités que le dev n'a plus (`complete_order_with_payment_v30`, `pay_existing_order_v22`, `pay_existing_order_v23`, `finalize_order_v3`) portent encore l'ancienne règle de gain. Ils servent les relais `complete_order_with_payment_v32`, `pay_existing_order_v25` et `defer_pos_order_v5`, gardés pour les anciens clients. Transaction annulée, puis migration rejouée avec ces quatre noms exclus de la garde, comme le 8 décembre | Le fichier du dépôt n'est pas modifié. Une vente passée par ces relais gagne encore des points à l'ancienne règle, jusqu'au retrait des anciennes versions |
| Après écriture | Les 21 fonctions créées ou remplacées ont le même corps (`md5`, sans CR) et les mêmes droits qu'en dev. Réglages : tranche 50 000 IDR, 10 points par bon, bon de 30 000 IDR. `loyalty_card_since` posé au 9 décembre, 23 h 09. Remise à zéro : 20 clients, 26 773 points, une ligne `adjust` « ADR-064 reset » chacun ; plus aucun solde positif. `refund_order_rpc_v15`, `void_order_rpc_v14`, `convert_loyalty_to_store_credit_v2`, `find_customers_by_phone_v1`, `bank_reconciliation_detail_v3` et `bank_reconciliation_suggestions_v1` supprimées | Aucune vente ni aucun retrait B2B de production fait pour vérifier |
| Edge Functions `refund-order` et `void-order` | Version 5 de chacune déployée depuis `5474ba89` à 15 h 11 UTC, `verify_jwt` inactif comme dans `supabase/config.toml`. Le code téléchargé de `refund-order` est égal au fichier de `master` et appelle `refund_order_rpc_v16` | Remboursement et annulation indisponibles une minute environ, entre la migration et le déploiement, caisse fermée |
| Publication | `production-backoffice.yml`, run `48339979529`, approuvé par Mamat, job `publish` vert à 16 h 09 UTC | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-BmPDCZ3C.js`. Sur 348 fichiers JS parcourus : `bank_reconciliation_detail_v4`, `bank_reconciliation_suggestions_v2`, `convert_loyalty_to_store_credit_v3` et `set_loyalty_settings_v1` citées ; ni `bank_reconciliation_detail_v3` ni `bank_reconciliation_suggestions_v1`. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Paquet caisse | `package-shop-release.yml`, run `48340036539`, approuvé par Mamat. SHA-256 de l'archive `c02f014c…`, égal au fichier `.sha256` ; `release.json` : SHA `5474ba89`, projet de production. Le bundle caisse `index-BlNySLAg.js` ne cite que la référence de production et appelle `find_customers_by_phone_v2` | Non installé |

### Non installé au 10 décembre 2026, 0 h 20

- Caisse : le paquet `5474ba89` attend son installation. Jusque-là, la caisse
  ne propose pas la saisie du téléphone sur l'écran client (ADR-064,
  décision 6) ; le serveur applique déjà la nouvelle règle de points. L'écran
  de l'ancienne caisse n'a pas été relu.
- Tablettes : non modifiées ; le paiement ne passe pas par elles.
- Onglets du back-office ouverts avant la publication : ils gardent l'ancien
  code, dont le rapprochement bancaire et la conversion de points appellent des
  versions retirées ; un rechargement les met à jour.

## Complément du 9 décembre 2026 — ajustements et pertes du propriétaire sans seconde vérification (ADR-062, PR #840) en production côté base et back-office `49fcea0c`

Relevé du 9 décembre 2026, de 7 h 53 à 15 h 15, UTC+8, boutique ouverte.
Base de production, base de dev et back-office ; aucune Edge Function, aucun
paquet caisse, aucune APK. Observé directement, sauf les lignes rapportées par GitHub.

Motif : rendre au propriétaire ses ajustements et pertes de stock sans seconde
connexion SUPER_ADMIN (décision de Mamat du 8 décembre, ADR-062).

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `49fcea0c` | `ci.yml` run `48129460318` (push) vert. `pgtap-pr.yml` run `48129519155` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris. Sur la PR, run `48121191108` vert | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | À 7 h 53 : une session de caisse ouverte, dernière commande à 7 h 50, dernière migration `20261208211926`. `submit_stock_declaration_v4`, `approve_stock_declaration_v5` et `reject_stock_declaration_v1` portent les empreintes de la garde (`md5`, sans CR). Fonctions appelées (`get_current_profile_id`, `has_permission`, `is_business_owner_v1`, `record_stock_movement_v2`) : même corps qu'en dev ; colonnes de `stock_declarations` et `display_movements` égales au dev avant la migration | Migration appliquée boutique ouverte : elle ne touche ni la vente ni le paiement |
| Migration additive | Texte appliqué : celui du fichier `20261208000006_adr062_owner_stock_declarations`, sans ses trois `DROP FUNCTION` et précédé de `SET LOCAL lock_timeout = '5s'`, sous `20261209075546` (`adr062_owner_stock_declarations_additive` ; versions horodatées en UTC+8). Après : `approve_stock_declaration_v6`, `reject_stock_declaration_v2`, `submit_stock_declaration_v5` et le relais `submit_stock_declaration_v4` de même corps (`md5`, sans CR) qu'en dev ; `EXECUTE` pour `authenticated` et `service_role` seulement ; contraintes de `stock_declarations` égales au dev | — |
| Publication | `production-backoffice.yml`, run `48191574704`, approuvé par Mamat, job `publish` vert à 0 h 11 UTC | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-CsGjAwca.js`. Sur 374 fichiers JS parcourus : `submit_stock_declaration_v5`, `approve_stock_declaration_v6` et `reject_stock_declaration_v2` citées ; ni `submit_stock_declaration_v3`, ni `submit_stock_declaration_v4`, ni `approve_stock_declaration_v4`/`v5`, ni `reject_stock_declaration_v1`. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Retrait | Avant : seul `approve_stock_declaration_v4`, relais retiré avec elle, appelait `approve_stock_declaration_v5` ; aucun fichier de `apps`, `packages` ou `supabase/functions` de `master` hors tests ne citait les anciennes versions. Retrait appliqué sous `20261209151356` (`adr062_owner_stock_declarations_retire`) : `approve_stock_declaration_v4`, `approve_stock_declaration_v5` et `reject_stock_declaration_v1` supprimées. Après : la famille porte `approve_stock_declaration_v6`, `reject_stock_declaration_v2`, `submit_stock_declaration_v5` et les relais `submit_stock_declaration_v3` et `v4`, de même corps qu'en dev | Les relais `v3` et `v4` restent pour la caisse installée (`waste_display_stock_v6`) |
| Autre migration entre les deux temps | `20261209122317` (`20261209000001_adr063_display_close_cutoff`, PR #841) appliquée en production entre la migration additive et le retrait, hors de ce lot | Les corps de la famille ont été relus après le retrait : inchangés |
| File des déclarations | À 15 h 13 : 12 déclarations en attente ; aucune ligne marquée revue par son déclarant | Le traitement de la file reste un geste de Mamat |

### Non installé au 9 décembre 2026

- Caisse et tablettes : non modifiées. Une perte de vitrine saisie par le
  propriétaire à la caisse est désormais appliquée tout de suite, mais l'écran
  annonce encore une approbation.
- Onglets du back-office ouverts avant la publication : ils gardent l'ancien
  code, dont l'approbation et le rejet appellent des versions retirées ;
  un rechargement les met à jour.

## Complément du 8 décembre 2026, soir — vitrine (ADR-058, ADR-059) et contrôles (ADR-060, ADR-061) en production côté base, Edge Function et back-office `4307f9a3`, caisse et APK 1.27 installées

Relevé du 8 décembre 2026, de 18 h 08 à 20 h 06, UTC+8, boutique
fermée. Base de production, base de dev, Edge Function `process-payment`,
back-office, caisse, CS30 et Galaxy Tab A8. Observé directement, sauf les lignes rapportées par GitHub.

Motif : mettre en production la PR #835 (ADR-058, ADR-059), la PR #837
(ADR-060, ADR-061) et les correctifs de caisse sans migration #834 et #836. L'interrupteur
`display_count_blocks_close` est resté éteint pendant ce relevé : son activation
attendait que la caisse et chaque tablette portent le nouveau code. Mamat l'a
activé le 9 décembre (ligne « Activation »).

| Surface | Observation | Limite |
|---|---|---|
| Base de production, avant écriture | À 18 h 08 : aucune session de caisse ouverte, aucune commande depuis 30 minutes, dernière migration `20261206224045` | — |
| Migrations ADR-058 et ADR-059 | Les 23 fichiers `20261207000001` à `20261207000023` appliqués de `20261208180916` `adr058_display_settings_enums` à `20261208181957` `adr058_pin_session_policies`, chacun avec `SET LOCAL lock_timeout = '5s'`. Les 48 fonctions créées ou remplacées ont le même corps (`md5`, sans CR) et les mêmes droits qu'en dev. `stock_private.add_display_stock_v2` et `stock_private.return_display_to_kitchen_v2` supprimées. Interrupteur éteint. Croffle n'est plus un produit vitrine (`excluded`). Règles de fin de journée : `discard` 2, `freeze` 11, `delight_reserve` 12, `keep` 26 | Voir l'écart de la ligne suivante |
| Écart sur `adr058_sale_helper_callers` | La garde finale du fichier `20261207000006` a refusé la migration en production : `_record_sale_stock_v1` y a encore quatre appelants internes que le dev n'a plus (`complete_order_with_payment_v30`, `pay_existing_order_v22`, `pay_existing_order_v23`, `finalize_order_v3`). Ils servent les relais publics `complete_order_with_payment_v32`, `pay_existing_order_v25` et `defer_pos_order_v5`, gardés pour les anciens clients. Transaction annulée, puis migration rejouée avec ces quatre noms ajoutés à la liste d'exclusion de la garde. Ces chemins anciens passent par la cale v1, qui délègue au helper v2 en mode `display` sans refus ni réserve Delight | Le fichier du dépôt n'est pas modifié. Les relais tombent au retrait des anciennes versions, après installation de la caisse et des tablettes |
| Migrations ADR-060 et ADR-061 | Les 4 fichiers `20261208000001` à `20261208000004` appliqués de `20261208185420` `adr060_control_explanations` à `20261208185434` `adr061_controls_conforming`, par une table de transit vérifiée par `md5` puis supprimée. Table `control_explanations` et sa politique restrictive `pin_session_required` égales au dev. Sept fonctions : mêmes droits qu'en dev ; même corps pour cinq d'entre elles | `controls_conforming_v1` et `controls_weekly_v1` diffèrent du dev par des commentaires seulement ; la production porte ceux du fichier fusionné |
| Edge Function `process-payment` | Version 6 déployée depuis les fichiers de `master` à 10 h 21 UTC, `verify_jwt` actif | Aucun paiement de production fait pour la vérifier |
| Preuves sur `4307f9a3` | `ci.yml` run `48044032728` (push) vert. `pgtap-pr.yml` run `48044821403` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Publication | `production-backoffice.yml`, run `48051978796`, approuvé par Mamat, job `publish` vert à 11 h 42 UTC | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-C1zgna3b.js`. Sur 373 fichiers JS parcourus : `controls_daily_v1`, `controls_weekly_v1`, `controls_conforming_v1`, `control_explanation_set_v1`, `control_explanation_remove_v1`, `activate_display_count_v1`, `correct_display_day_count_v3`, `get_display_day_review_v1`, `set_delight_combo_v1` et `set_product_display_settings_v1` citées. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Paquet caisse | `package-shop-release.yml`, run `48051984954`, approuvé par Mamat. SHA-256 de l'archive `efac15ce…`, égal au fichier `.sha256` ; `release.json` : SHA `4307f9a3`, projet de production. Le bundle caisse `index-DoNS_V1S.js` ne cite que la référence de production | — |
| Caisse, installation | Avant : aucune session de caisse ouverte en production à 19 h 59, dernière commande à 17 h 21. Archive copiée par MeshCentral en deux parts, recollée et relue sur la caisse (`certutil`, SHA-256 `efac15ce…` égal au fichier `.sha256`), extraite par le `tar` de `System32`. `shop-update.json` généré sur la caisse par script depuis celui de `bda02a30` : tâche en cours sous `Cashier`, une action ; lanceur `a6fb50ed…` relu et citant `bda02a30` ; Node et configuration externe inchangés. `Mettre-a-jour.cmd` : `SHOP_RELEASE_VERIFIED 4307f9a3`. `installation.json` à l'état `verified`, 12 h 01 UTC ; lanceur `a6fb50ed…` → `484d27fc…` | — |
| Caisse servie | `/health` des deux origines : `release_sha` `4307f9a3`. Point d'entrée servi `index-DoNS_V1S.js`, égal à celui du paquet | Écrans caisse et client non rechargés au relevé |
| Tablettes, APK 1.27 | Fabriquée par `assembleDebug` après copie du `dist` du paquet et `cap sync android` : `com.thebreakery.pos`, version 1.27 (code 28), SHA-256 `50227952541e631633c80d586945f223c591ba69c9cd95e01837e20514f61158`. Point d'entrée `index-DoNS_V1S.js`, égal à celui du paquet ; seule la référence de production. Certificat `100d48b8…`, égal à celui de l'APK 1.26. Conservée hors Git sous `.release-manifests/tablet-apk-1.27-20261208/` | — |
| CS30 | `adb install -r` à 20 h 06 sur `A59T11BGT3A01119`, qui portait la 1.26 (code 27). Après : 1.27 (code 28), fichier installé de même SHA-256, date de première installation inchangée (2026-10-08). L'application s'ouvre sur l'écran du PIN | Aucune connexion par PIN, aucune commande, aucune impression essayées |
| Galaxy Tab A8 | `adb install -r` à 20 h 05 sur `R9RT200NJHB`, qui portait la 1.26 (code 27). Après : 1.27 (code 28), fichier installé de même SHA-256, date de première installation inchangée (2026-08-22). L'application s'ouvre sur l'écran du PIN | Aucune connexion par PIN, aucune commande, aucune impression essayées |
| Activation refusée, puis corrigée | Premier essai de Mamat dans le back-office : refus « UPDATE requires a WHERE clause ». Le rôle `authenticator` précharge `safeupdate`, et `activate_display_count_v1` mettait à jour `business_config` sans `WHERE`. Relu après le refus : interrupteur éteint, aucun `count_adjustment` d'amorçage, aucune ligne d'audit `display.count_activated`. Une recherche sur le source des fonctions de `public` et `*_private` ne trouve que ce cas, en dev comme en production. PR #839 fusionnée (`36a55ecd`) : `activate_display_count_v2` et garde pgTAP `safeupdate_where_guard`. Migration `adr058_activate_display_count_v2` appliquée en production : v2 de même corps (`md5`, sans CR) et mêmes droits qu'en dev, v1 supprimée, interrupteur toujours éteint | Back-office `36a55ecd` publié par le run 48077632112 (fin 16:01 UTC, rapporté par GitHub). Le servi n'a pas été relu ; l'activation qui suit passe par lui |
| Activation, 9 décembre 2026, 00 h 21 UTC+8 | Relu le 9 décembre en production : une ligne d'audit `display.count_activated`, jour métier `2026-12-08`, comptage d'amorçage `6b82568c…` (révision 2), 11 produits ajustés. Table `display_delight_reserve` vide : l'amorçage remet la vitrine au reste compté, il ne crée pas de réserve (spécification 058x, « Activation et amorçage »). Aucun produit n'a `is_delight_combo` : ni « Morning Delight » ni « Morning Delight 5 », tous deux actifs | Les invendus Delight du 8 décembre sont en vitrine, pas en réserve. La première réserve naîtra du comptage du 9 au soir, pour le 10, et ne servira qu'un combo marqué au back-office |
| Réserve Delight du 9 décembre, geste unique | Décision de Mamat du 9 décembre (option B) : passer les invendus Delight du comptage d'amorçage dans la réserve du jour, comme le ferait un comptage neuf. Script SQL ponctuel, hors dépôt, essai à blanc annulé puis application vers 00 h 40 UTC+8. Relu : 6 lignes `display_delight_reserve` du `2026-12-09` (Croissant Almond 3, Cruffin 2, mini choco almond 2, Croissant Nutella 1, Chocolatine Almond 1, New York Roll Strawberry 1), 6 mouvements `reserve_transfer`, vitrine de ces produits à 0, une ligne d'audit `display.delight_reserve_seeded`. `get_delight_reserve_availability_v1` lit la réserve du jour courant | Pas d'essai sur dev : aucune activation n'y existe. Les lignes du comptage du 8 gardent `transfer_qty` à 0. La réserve non vendue expirera au comptage du 9 au soir. Les combos doivent encore être marqués « Morning Delight combo » |
| Contrôle quotidien hors dépôt | La requête vitrine du contrôle quotidien lit désormais les règles par produit au lieu de listes de noms. Lecture seule en production : 51 produits vitrine, 2 signalés | Fichier hors dépôt, sans revue Git |

Retour de la caisse : republier le paquet `bda02a30` par le même installeur,
avec un `shop-update.json` rafraîchi ; il reste sur la caisse sous `releases\`,
et l'installeur garde `start.cjs.rollback-4307f9a3…`. Pour la livraison caisse
suivante : `previousRelease` =
`releases\4307f9a37db738c574fcc0ed82429399ccc3cba2`, empreinte du lanceur
`484d27fc…`.

### Non installé au 8 décembre 2026

- Tout appareil Android autre que le CS30 et la Galaxy Tab A8 : non mis à
  jour. Tant qu'un appareil ne porte pas l'APK 1.27, il utilise les anciens
  relais.
- Écrans caisse et client : pas rechargés au relevé.
- Interrupteur `display_count_blocks_close` : éteint au relevé du 8 décembre.
  Mamat l'a activé lui-même le 9 décembre à 00 h 21 (voir la ligne
  « Activation »). L'activation est sans retour.
- Combo Morning Delight : aucun combo marqué `is_delight_combo` au 9 décembre.
- Retrait des anciennes versions et des relais : non fait.

Retour d'une tablette à la 1.26 : il exigerait une désinstallation, donc la
perte de ses données.

## Complément du 6 décembre 2026, soir — contre-passation bancaire (#832, ADR-057) en production côté base et back-office `49b2ad0e`

Relevé du 6 décembre 2026, UTC+8. Base de production, base de dev et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK.
Observé directement, sauf les lignes rapportées par GitHub.

Motif : rendre en production la ligne de relevé tenue par l'écriture
`JE-20261027-0238` (frais de 99 900 posté à tort), puis permettre l'arrondi
de Rp 100 refusé par `bank_line_unavailable_for_posting`.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `49b2ad0e` | `ci.yml` run `47649434089` (push) vert. `pgtap-pr.yml` run `47651978137` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | Les fonctions appelées par la migration (`_bank_actor`, `_bank_audit`, `_bank_gl_effective`, `_bank_remember`, `_bank_replay`, `_bank_source_integrity`, `create_manual_je_v2`, `has_permission`) et les autres fonctions `bank_reconciliation_*` : même corps (`md5`, sans CR) et mêmes droits qu'en dev. Contrainte `bank_reconciliation_matches_check` dans sa forme d'avant la migration | La première migration additive a été appliquée avant le lancement de pgTAP sur `49b2ad0e` ; pgTAP était vert sur la PR |
| Migrations additives | `20261206000001_bank_reconciliation_reverse_entry` appliquée sans ses deux `DROP FUNCTION`, en deux morceaux avec `SET LOCAL lock_timeout = '5s'` : `20261206205510` `bank_reconciliation_reverse_entry_additive_1` (colonnes, contraintes, `bank_reconciliation_finalize_v5`) et `20261206214051` `bank_reconciliation_reverse_entry_additive_2` (`bank_reconciliation_unmatch_v2`, `bank_reconciliation_reverse_entry_v1`). Après : corps (`md5`, sans CR) et droits des trois fonctions, colonnes de `bank_reconciliation_entries` et contraintes des deux tables égaux au dev ; `anon` sans `EXECUTE` | — |
| Publication | `production-backoffice.yml`, run `47656438936`, approuvé par Mamat, job `publish` vert à 14 h 38 UTC | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-CY-HACxH.js`. Sur 367 fichiers JS parcourus : `bank_reconciliation_finalize_v5`, `bank_reconciliation_unmatch_v2` et `bank_reconciliation_reverse_entry_v1` citées, ni `finalize_v4` ni `unmatch_v1`. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Retrait | Avant : aucune fonction de la base et aucun fichier de `supabase/functions`, `apps` ou `packages` hors tests ne citaient les anciennes versions. Retrait appliqué sous `20261206224045` (`bank_reconciliation_reverse_entry_retire`) : `bank_reconciliation_finalize_v4` et `bank_reconciliation_unmatch_v1` supprimées. Après : la famille `bank_reconciliation_*` de production porte les mêmes treize fonctions que le dev | — |
| Écriture à contre-passer | Lecture seule : entrée bancaire `c19f2154` (`net_fee`, 99 900), écriture `JE-20261027-0238` comptabilisée et non contre-passée, relevé du 1er au 31 octobre 2026 en brouillon, aucune association active sur sa ligne banque. Aucun relevé finalisé ne couvre le jour du relevé ; une période comptable ouverte le couvre | La contre-passation et l'arrondi restent à faire par Mamat, avec son PIN |

## Complément du 6 décembre 2026, 15 h 30 — antifraude (#824 à #829) et tablette (#818) en production côté base et back-office `786c915c` ; caisse non installée

Relevé du 6 décembre 2026, de 10 h 50 à 15 h 30, UTC+8. Base de production,
base de dev et back-office ; aucune Edge Function, aucun paquet caisse, aucune
APK. Observé directement, sauf les lignes rapportées par GitHub.

Motif : mettre en production ce qui est fusionné sur `master` (PR #818, #824 à
#829, retraits du lot C et de #819). La partie caisse est reportée par Mamat :
elle demande la boutique fermée.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `786c915c` | `ci.yml` run `47598918176` (push) vert. `pgtap-pr.yml` run `47600150427` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | Aucune des 22 nouvelles fonctions n'existait. Aucun brouillon tablette. Une session de caisse ouverte, dernière commande à 11 h 15. `_verify_pin_with_lockout` : même corps qu'en dev, à l'appel de `record_pin_failure` près (v1 au lieu de v2) | — |
| Migrations additives | Onze migrations sans leurs retraits, de `20261206112347` `tablet_pickup_keeps_pending_payment_additive` à `20261206113113` `antifraud_lot4_second_profil_additive_2`. Les 22 fonctions créées ou remplacées (dont `fire_counter_order_v15`, `pay_existing_order_v27`, `_verify_pin_with_lockout`, `submit_expense_v4`, `create_manual_je_v3`, `list_second_approvers_v1`) ont le même corps (`md5`, sans CR), les mêmes droits et un commentaire comme en dev | Le bloc de données de #818 et les droits de table de #825 ne sont pas appliqués : ils font partie des retraits différés |
| Publication | `production-backoffice.yml`, run `47603719943`, approuvé par Mamat, job `publish` vert à 15 h 22 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-DUsIE5m-.js`. Sur 366 fichiers JS parcourus : les 17 nouvelles versions des familles du back-office citées, aucune des 16 anciennes. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Retrait ciblé | Après la relecture du bundle, migration `20261206152938` `retire_old_versions_bo_d1` : `DROP` des anciennes versions du lot C (`get_stock_variance_v6`, `get_stock_movement_ledger_v5`, `get_wastage_report_v4`), de #819 (`create_purchase_order_v3`, `import_purchases_v2`, `receive_purchase_order_v8`), de #827, #828 et #829 (`submit_expense_v3`, `set_expense_threshold_v3`, `cancel_b2b_order_v5`, `close_fiscal_period_v3`, `close_fiscal_year_v3`, `record_po_payment_v3`, `record_supplier_payment_v2`, `record_cash_wallet_movement_v3`, `adjust_b2b_balance_v3`). `create_manual_je_v2` reste, réservée à `postgres` et `service_role`, avec le même corps, les mêmes droits et le même commentaire qu'en dev. Avant : aucune fonction de la base, aucune Edge Function du dépôt, ni le bundle servi ni la caisse `bda02a30` ne citaient ces versions ; les trois appelants de `create_manual_je_v2` (`create_manual_je_v3`, `bank_reconciliation_post_v8`, `apply_cash_journal_import_v4`) sont `SECURITY DEFINER` | — |
| Base de dev | `get_stock_variance_v6`, `get_stock_movement_ledger_v5` et `get_wastage_report_v4` y existent encore, alors que les migrations `20261205000001` à `20261205000003` les retirent | Écart non expliqué ; non retirées ce jour |

### Non installé au 6 décembre 2026, 15 h 30

La caisse installée n'est pas relue ici : le dernier état observé est celui du
complément du 28 novembre, 1 h 04 (caisse `bda02a30`, APK 1.26). Aucun paquet
caisse ni aucune APK construits sur `786c915c` ne sont installés.

Les retraits différés ne sont pas appliqués. Ce sont les `DROP`, `REVOKE`,
`ALTER POLICY` et blocs de données des migrations `20261203000001` et
`20261205000004` à `20261205000006` que les migrations additives n'ont pas
repris. Les versions qu'ils suppriment et qui existent encore en production :
`pickup_tablet_order`, `fire_counter_order_v12` et `v13`, `hold_fired_order_v3`,
`reopen_held_order_v10`, `pay_existing_order_v25` et `v26`, `defer_pos_order_v1`
et `v5`, `settle_pos_outstanding_v1`, `record_pin_failure_v1`,
`stock_private.pay_existing_order_v23`, `pos_deferred_private.finalize_order_v3`.
`discard_held_order_v3` n'est pas supprimée : son droit d'exécution est
révoqué. Le bloc de données `$fix$` de `20261203000001` passe les brouillons
tablette ouverts en `pending_payment` ; il s'arrête si l'un d'eux est sur une
journée publiée.

`_receive_pos_outstanding_v1`, `_assert_pos_credit_v1` et
`_post_pos_outstanding_v1` existent en dev et sont absentes de la production.
Aucune migration du dépôt ne les crée. `pay_existing_order_v25` à `v27`
appellent `_receive_pos_outstanding_v1` ; `stock_private.pay_existing_order_v23`
et `v24` appellent les deux autres. La branche ardoise (crédit client) de ces
fonctions échoue donc en production. Ce défaut est antérieur à ce relevé ;
il n'est pas corrigé.

Les restes du lot C (PDF de `generate-pdf`) sont inchangés.

## Complément du 6 décembre 2026 — lot C de l'audit des rapports publié (PR #823), back-office `c268c5a5` ; fusions non publiées

Relevé du 6 décembre 2026, UTC+8, en lecture seule : aucune écriture en base,
aucune publication, aucune installation. Ce relevé constate une publication du
5 décembre qui n'avait pas de complément. Base de production, base de dev et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK relus.

Motif : le lot C (PR #823) corrige les rapports de stock et de production :
Stock Variance valorisé en IDR, solde réel du grand livre des mouvements,
pertes par motif.

| Surface | Observation | Limite |
|---|---|---|
| Publication | `production-backoffice.yml`, run `47402290782`, sur `c268c5a5` (fusion de #823), conclusion `success`, créé le 2026-12-04 à 18 h 52 UTC (5 décembre, 2 h 52 UTC+8). C'est le dernier run de ce workflow | Rapporté par GitHub. L'approbation et les preuves CI de `c268c5a5` ne sont pas relues ici |
| Migrations de production | `schema_migrations` porte trois migrations additives : `20261205020637` `stock_variance_v7_valued_additive`, `20261205020703` `stock_movement_ledger_v6_true_balance_additive`, `20261205020736` `wastage_report_v5_by_reason_additive`. Aucune migration après elles | Corps non comparés à ceux du dev |
| Bundle servi | `backoffice.the-breakery.com` sert `index-BrN_OxuO.js`. Sur ce fichier et 339 fichiers JS chargés par lui : `get_stock_variance_v7`, `get_stock_movement_ledger_v6`, `get_wastage_report_v5`, et les trois RPC de #819 ; aucune ancienne version de ces six familles. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Anciennes versions en production | `get_stock_variance_v6`, `get_stock_movement_ledger_v5` et `get_wastage_report_v4` existent encore, comme `create_purchase_order_v3`, `receive_purchase_order_v8` et `import_purchases_v2` (#819) | Retraits non faits. Le bundle ne les cite plus ; les autres appelants ne sont pas relus |
| Base de dev | Les trois anciennes versions du lot C existent encore à côté de `get_stock_variance_v7`. Les anciennes versions de #819 n'y sont plus | — |

Restes de ce lot, rapportés par les PR #821 et #823 : le PDF Stock Variance
n'imprime ni Other ni l'unité, le PDF du P&L dit encore « Adjustments ». Ils
demandent de redéployer l'Edge Function `generate-pdf`. Ce n'est pas fait.

### Fusionné sur `master`, non installé au 6 décembre 2026

`master` est à `21f3c47c`. Les PR suivantes sont fusionnées et ne sont pas
installées en production : la base de production garde les versions listées.
#824 à #829 sont fusionnées après la publication de `c268c5a5`. #818 est
antérieure : son code est dans l'ascendance de `c268c5a5`, mais sa migration
et sa partie caisse ne sont pas en production. Les paquets caisse et les APK
installés ne sont pas relus ici ; le dernier état observé est celui du
complément du 28 novembre, 1 h 04 (caisse `bda02a30`, APK 1.26).

| PR | Sujet | Migration | Ce que la production garde |
|---|---|---|---|
| #818 | La tablette reprise garde `pending_payment` | Antérieure à `c268c5a5` | Entre autres `pickup_tablet_order`, `fire_counter_order_v12`, `hold_fired_order_v3`, `pay_existing_order_v25` (schéma `public` seul relu). Demande la migration et un paquet caisse ensemble |
| #824 | Antifraude, lot 1 : remise, session et prix de la caisse | `20261205000004` | `fire_counter_order_v12`, `pay_existing_order_v25` |
| #825 | Antifraude, lot 2 : droits directs de la base | `20261205000005` | `record_pin_failure_v1` ; droits de table non relus en production |
| #826 | Antifraude, lot 3 : session de la caisse | `20261205000006` | `pickup_tablet_order`, `hold_fired_order_v3`, `fire_counter_order_v12` |
| #827 | Antifraude, lot 4 : dépenses sans approbateur | `20261205000007` | `submit_expense_v3`, `set_expense_threshold_v3` ; le bundle servi appelle ces deux versions |
| #828 | Antifraude, lot 4 : comptabilité et B2B | `20261205000008` | `cancel_b2b_order_v5`, `record_po_payment_v3`, `record_supplier_payment_v2`, `close_fiscal_period_v3`, `close_fiscal_year_v3` |
| #829 | Antifraude, lot 4 : second profil au-dessus de 1 000 000 IDR | `20261205000009` | `create_manual_je_v2`, `record_cash_wallet_movement_v3`, `adjust_b2b_balance_v3` |

Les migrations de #818, #824 et #826 se suivent sur les mêmes familles
(`fire_counter_order`, `hold_fired_order`, `pickup_tablet_order`,
`pay_existing_order`) : chacune retire la version créée par la précédente.
Elles s'appliquent dans l'ordre de leur numéro.

`complete_order_with_payment_v32` existe toujours en production à côté de la
v33 : son retrait reste différé.

## Complément du 4 décembre 2026, 20 h 40 — audit des rapports, lots A et B (PR #820, #821), back-office `c735def2`

Relevé du 4 décembre 2026, de 17 h 30 à 20 h 40, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK.
Observé directement, sauf les lignes rapportées par GitHub.

Motif : publier les rapports corrigés par l'audit des rapports. Le lot A
(PR #820) corrige les chiffres des ventes. Le lot B (PR #821) corrige les états
financiers : passif long terme du bilan, postes du P&L, filtres du cash flow,
bons partiels dans les dettes fournisseurs, équipements hors des charges.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `c735def2` | Fusion de #821 après #820. `ci.yml` run `47326520648` (push) vert. `pgtap-pr.yml` run `47326540173` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub. pgTAP tourne sur la base de dev |
| Base de production, avant écriture | Les anciennes versions et les vues `reporting_private` lues ont le même corps (`md5`, sans CR) qu'en dev, sauf `get_staff_performance_v3`, déjà retirée du dev : son corps de production égale le fichier du lot A, aux trois lignes voulues près. Les RPC de #819 (`create_purchase_order_v4`, `receive_purchase_order_v9`, `import_purchases_v3`) existaient déjà | — |
| Migrations additives | Sept migrations sans leur `DROP` : `get_staff_performance_v4`, `get_sales_by_hour_range_v1`, `get_profit_loss_v6`, `get_cash_flow_v6`, `get_balance_sheet_v7`, `get_supplier_payments_v2`, `get_expenses_by_category_v2`. Corps, commentaires, `search_path` et droits égaux à ceux du dev ; `anon` sans `EXECUTE` | — |
| Lecture sous l'identité d'un propriétaire | Un seul `SELECT`, aucune écriture. P&L du 1er janvier au 4 décembre : la v5 laissait 391 235 IDR hors des postes de produits ; en v6, ventes + remises + autres produits = total (4 440 066 698,6), résultat net inchangé. Bilan au 4 décembre : passif long terme 292 669 139, total du passif et équilibre inchangés. Cash flow : résultat net égal au P&L, trésorerie de fin égale à v5. Dépenses du 1er novembre au 4 décembre : une dépense immobilisée de 13 950 000 sort des charges. Dettes fournisseurs et performance des employés : chiffres égaux aux anciennes versions | Aucun bon partiel ouvert ni annulation complète remboursée sur la période : ces deux règles n'ont pas changé de chiffre en production |
| RPC du back-office | Les 236 noms de RPC cités par `apps/backoffice/src` et `packages` existent en production, sauf `adjust_stock` (commentaire) et `import_widgets_v1` (tests) | Relevé par recherche textuelle |
| Publication | `production-backoffice.yml`, run `47332350341`, approuvé par Mamat, job `publish` vert à 20 h 22 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-DqV_XCkj.js`. Sur 364 fichiers JS parcourus : les sept nouvelles versions et les trois RPC de #819 citées, aucune des anciennes. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Retrait ciblé | Après la relecture du bundle : `DROP` de `get_staff_performance_v3`, `get_profit_loss_v5`, `get_cash_flow_v5`, `get_balance_sheet_v6`, `get_supplier_payments_v1` et `get_expenses_by_category_v1`. Aucune fonction, vue, Edge Function ni application ne les citait. Même retrait sur la base de dev | — |

Le back-office publié contient aussi la PR #819 (numéros de bon sans
troncature). Ses anciennes versions `create_purchase_order_v3`,
`receive_purchase_order_v8` et `import_purchases_v2` restent en production :
leur retrait n'appartenait pas à ce lot. La PR #818 ne change que la caisse
et la base ; elle n'est pas installée par cette publication.

Retour : la publication n'accepte que la tête de `master`. Revenir demande une
PR qui annule #820 et #821, puis la publication de la nouvelle tête et la
recréation des anciennes versions retirées. Ce geste n'a pas été essayé.

## Complément du 3 décembre 2026, 2 h 40 — relevé de compte client B2B (PR #816), back-office `af88c12c`

Relevé du 3 décembre 2026, de 1 h 20 à 2 h 40, UTC+8. Back-office seul ;
aucune migration, aucune Edge Function, aucun paquet caisse, aucune APK.
Observé directement, sauf les lignes rapportées par GitHub.

Motif : publier la page `/backoffice/b2b/statement` (PR #816) : relevé
imprimable d'un client B2B sur une période, commandes, règlements et solde dû.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `af88c12c` | `ci.yml` run `46921014083` (push) vert. `pgtap-pr.yml` run `46933374191` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub |
| Base dev, avant la preuve pgTAP | Un premier run (`46925280860`) a échoué sur `po_receive_conversion.test.sql` : collision de `po_number`. La famille `create_purchase_order` tronque le compteur `purchase_orders_seq` à 4 chiffres (`lpad`) ; le compteur dev était à 10002, donc tous les numéros de 10000 à 10009 donnaient `1000`. Compteur dev remis à 1000 par `setval` (dev comptait 2 bons, aucun du jour) | Défaut non corrigé. Compteur de production à 124 le même jour |
| Publication | `production-backoffice.yml`, run `46941111655`, approuvé par Mamat, terminé en succès à 2 h 35. Deux essais précédents (`46924877758`, `46935876824`) arrêtés au contrôle d'entrée : preuve pgTAP absente, puis invisible pendant une panne partielle de GitHub | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-B6OFDNKN.js`, qui charge `B2BStatementPage-P1hJL5_Q.js` ; ce fichier contient « STATEMENT OF ACCOUNT ». Seule la référence Supabase de production apparaît dans le fichier principal | Aucun parcours fait dans l'interface de production |

Effet attendu : un utilisateur qui a `b2b.read` ouvre le relevé depuis le menu
Sales > Wholesale, le tableau B2B ou le détail d'une commande B2B, et l'imprime.
Aucune donnée n'est écrite.

Retour : la publication n'accepte que la tête de `master`. Revenir demande une
PR qui annule la PR #816, puis la publication de la nouvelle tête. Ce geste n'a
pas été essayé.

## Complément du 2 décembre 2026, 14 h 10 — vente B2B reconnue à la date de livraison (ADR-053, PR #812)

Relevé du 2 décembre 2026, vers 14 h 10, UTC+8. Base de production seule ;
aucun back-office, aucune Edge Function, aucun paquet caisse, aucune APK : la
PR #812 ne change que la projection `reporting_private.recognized_sales_v2`.
Observé directement.

| Surface | Observation | Limite |
|---|---|---|
| Preuves | pgTAP de `cd0051ef`, qui contient la PR #812 : run `46809694174` vert | Rapporté par GitHub |
| Base de production, avant écriture | Définition de la projection : règle de l'ADR-049 (B2B à la date de commande), soit le corps de départ de la migration. Ventes B2B de la projection : octobre 146 commandes pour 36 787 000 IDR, novembre 111 pour 33 661 500 IDR, décembre 7 pour 1 326 500 IDR | — |
| Base de production, écriture | `20261202000001_b2b_sales_recognized_at_delivery_date` appliquée telle quelle sous `20261202140840`. Après : `md5` de la définition et droits égaux au dev. Octobre 143 commandes pour 36 252 000 IDR, novembre 114 pour 34 196 500 IDR, décembre inchangé | Aucun écran de rapport ouvert en production |

Effet attendu : les rapports de ventes datent une vente B2B au jour de sa
livraison ; une commande B2B pas encore livrée n'y entre pas. L'écriture
comptable et le rapport PB1 ne changent pas.

Retour : un nouvel ADR, puis la définition de
`20261126000020_b2b_sales_recognized_at_order_date.sql`. Aucune donnée n'a été
modifiée.

## Complément du 2 décembre 2026, 13 h 40 — rapprochement bancaire hors période et arrondi jusqu'à 2 000 IDR (ADR-053, ADR-054), back-office `cd0051ef`

Relevé du 2 décembre 2026, de 12 h 10 à 13 h 40, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : livrer la PR #813 (ADR-053 pour le rapprochement, ADR-054) : relier une
ligne de relevé à une écriture du compte banque datée hors de la période du
relevé, et solder un écart d'arrondi jusqu'à 2 000 IDR inclus sur le compte
4960.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `cd0051ef` | `ci.yml` run `46796728778` (push) vert. `pgtap-pr.yml` run `46809694174` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub |
| Base de production, avant écriture | Fonctions d'aide de la famille (`_bank_actor`, `_bank_audit`, `_bank_gl_effective`, `_bank_money`, `_bank_remember`, `_bank_replay`), `create_manual_je_v2`, `has_permission` et colonnes des tables `bank_reconciliation*` et `bank_statement_*` : `md5` égaux au dev. Tables `accounts`, `fiscal_periods`, `journal_entries` et `journal_entry_lines` : mêmes colonnes, seul le défaut d'identifiant diffère par son préfixe de schéma | — |
| Base de production, partie additive | `20261202000001_bank_reconciliation_outside_period` appliquée sans ses trois `DROP FUNCTION`, en trois morceaux : versions `20261202125159`, `20261202125219` et `20261202125312`. `20261202000002_bank_reconciliation_post_v8_rounding_2000` appliquée sans son `DROP FUNCTION` sous `20261202125400`. Après : `md5` et droits de `_bank_source_integrity`, `bank_reconciliation_detail_v3`, `bank_reconciliation_match_v3`, `bank_reconciliation_finalize_v4` et `bank_reconciliation_post_v8` égaux au dev | Appliquées sans `lock_timeout` |
| Publication | `production-backoffice.yml`, run `46813201111`, approuvé par Mamat, terminé en succès à 13 h 33 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-C6k4W8Gy.js`. Sur 335 fichiers JS parcourus : `bank_reconciliation_detail_v3`, `bank_reconciliation_match_v3`, `bank_reconciliation_finalize_v4` et `bank_reconciliation_post_v8` cités ; aucune des quatre anciennes versions citée. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production |
| Retrait | Aucune fonction de la base ne citait les anciennes versions. Retrait appliqué sous `20261202133716` (`bank_reconciliation_outside_period_retire`) : `bank_reconciliation_detail_v2`, `bank_reconciliation_match_v2`, `bank_reconciliation_finalize_v3` et `bank_reconciliation_post_v7` supprimées. Après : la famille `bank_reconciliation_*` de production porte les mêmes douze fonctions que le dev | — |

Effet attendu : l'écran de rapprochement peut afficher et relier une écriture
du compte banque datée avant ou après la période du relevé. Un écart d'arrondi
jusqu'à 2 000 IDR se solde sur 4960. Un onglet ouvert avant la publication
appelle les anciennes versions, supprimées, jusqu'à son rechargement.

Retour : republier `7da06b2d` exige d'abord de recréer les quatre anciennes
versions depuis leurs migrations d'origine ; ce geste n'a pas été essayé. Une
écriture passée en production se corrige par une nouvelle écriture, jamais par
suppression.

## Complément du 1er décembre 2026, 18 h 35 — contre-passation des écritures manuelles et clôture motivée (ADR-052), back-office `7da06b2d`

Relevé du 1er décembre 2026, de 17 h 00 à 18 h 35, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : livrer la PR #810 (ADR-052, évolutions F9-01 et F9-04 de l'audit
Finance) : contre-passation d'une écriture manuelle sous PIN et motif, motif
obligatoire au verrouillage et à la réouverture d'une période, auteurs affichés
sur l'écran des périodes.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `7da06b2d` | `ci.yml` run `46611079973` (push) vert. `pgtap-pr.yml` run `46612648153` (`workflow_dispatch`) vert, `pgtap-exclusive`, `pgtap` et `db-gate` compris | Rapporté par GitHub |
| Base de production, avant publication | Corps live de `close_fiscal_period_v2` et `reopen_fiscal_period_v1` égaux aux corps de départ des nouvelles versions, retours chariot retirés. `20261201000001_reverse_manual_je` appliqué tel quel sous la version `20261201170410`. `20261201000002_fiscal_period_reasons` appliqué sans ses deux `DROP FUNCTION` sous `20261201170500` (`fiscal_period_reasons_additive`). Après : `md5` et droits de `reverse_manual_je_v1`, `close_fiscal_period_v3` et `reopen_fiscal_period_v2` égaux au dev ; index `journal_entries_reverses_idx`, colonne `fiscal_periods.lock_reason` et sa contrainte présents ; clés `fiscal_periods_closed_by_fkey` et `fiscal_periods_locked_by_fkey` présentes | Appliquées sans `lock_timeout` |
| Publication | `production-backoffice.yml`, run `46617583594`, approuvé par Mamat, terminé en succès à 18 h 27 ; alias `backoffice.the-breakery.com` posé | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-R7TYr80A.js`. Sur 361 fichiers JS parcourus : `reverse_manual_je_v1` et « Reverse entry » cités par la page du journal, `close_fiscal_period_v3` et `reopen_fiscal_period_v2` par la page des réglages comptables, l'embed `fiscal_periods_locked_by_fkey` par le hook des périodes. Aucune ancienne version citée. Seule la référence Supabase de production apparaît | Aucun parcours fait dans l'interface de production ; sélections PostgREST non appelées en production |
| Retrait | Aucune fonction de la base ne citait les anciennes versions. Retrait appliqué sous `20261201183200` (`fiscal_period_reasons_retire`) ; après, seules `close_fiscal_period_v3`, `reopen_fiscal_period_v2` et `reverse_manual_je_v1` restent dans ces familles | — |

Effet attendu : le détail d'une écriture manuelle propose « Reverse entry ». Le
verrouillage et la réouverture d'une période demandent un motif. L'écran des
périodes montre qui a clôturé ou verrouillé. Un onglet ouvert avant la
publication appelle les anciennes versions, supprimées, jusqu'à son
rechargement.

Retour : republier `3385fd10` exige d'abord de recréer `close_fiscal_period_v2`
et `reopen_fiscal_period_v1` depuis leurs migrations d'origine ; ce geste n'a
pas été essayé. Une contre-passation faite en production se corrige par une
nouvelle écriture, jamais par suppression.

## Complément du 1er décembre 2026, 12 h 35 — domaine Finance (lots F1 à F8 et F5), back-office `3385fd10`

Relevé du 1er décembre 2026, de 10 h 40 à 12 h 35, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : livrer les lots de l'audit Finance du 30 novembre, fusionnés par les
PR #800 à #807 : gestes d'argent, traçabilité, langage, système commun,
navigation à cinq colonnes, lisibilité des livres, listes et tableau de bord
« Finance overview ». Le code est front seul, plus une migration de données.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `3385fd10` | `ci.yml` run `46544349101` (push) vert. `pgtap-pr.yml` run `46549496295` (`workflow_dispatch`) vert | Rapporté par GitHub |
| Base de production | Avant : 1110 « Cash on Hand », 11101 « Undeposited Funds – Safe », trois descriptions de mappings en français. Migration de données `20261130000004_finance_wording_account_names` appliquée sur accord de Mamat, sous la version `20261201104743`. Après : 1110 « Cash to deposit », 11101 « Safe », descriptions de `CASH_WALLET_UNDEPOSITED`, `SALE_PAYMENT_STORE_CREDIT`, `STORE_CREDIT_GRANT_EXPENSE` et `STORE_CREDIT_EXPIRY_INCOME` en anglais. `POS_RECEIVABLE` était déjà en anglais : la garde l'a laissée | Codes de compte inchangés ; aucun DDL |
| Publication, tentative 1 | `production-backoffice.yml`, run `46554742488`, approuvé par Mamat. Preflight et manifeste (419 fichiers) réussis, envoi à Vercel terminé, puis `Error: fetch failed` après cinq minutes. Aucun déploiement Vercel créé ; le domaine servait encore `8dbfdd18` (`index-DiGdNSm3.js`) | Coupure réseau, sans cause relevée |
| Publication, tentative 2 | Même run relancé sans changement, approuvé de nouveau par Mamat, terminé en succès. Déploiement Vercel de production `dpl_2FTemj9xpQXivCNWLw7kqT7rYjkX` sur `3385fd10` | Rapporté par GitHub et Vercel |
| Bundle servi | `backoffice.the-breakery.com` sert `index-1hC1vsaZ.js`. Sur 359 fichiers JS parcourus, seule la référence Supabase de production apparaît ; les textes du tableau de bord Finance, du pied de liste des dépenses, de la facture à la création et du bandeau de plafond des Z-reports sont présents | Aucun parcours fait dans l'interface de production ; chronométrage de bout en bout de la liste des dépenses non fait |

Effet attendu : le menu Finance a cinq colonnes, et les anciennes adresses
redirigent. Le hub « Finance overview » affiche quinze tuiles à valeur. La
liste des dépenses se charge par 50, les dépenses à approuver et à payer en
premier. Les pages Cash & safe et Chart of accounts affichent « Cash to
deposit » et « Safe ».

Retour : republier `8dbfdd18` par le même workflow ne demande aucun geste en
base. Les noms de comptes se rétablissent par une migration de données
inverse ; ce geste n'a pas été essayé.

## Complément du 30 novembre 2026, 4 h 05 — coffre physique 11101 et reclassement des Boss withdrawal, back-office `8dbfdd18`

Relevé du 30 novembre 2026, de 3 h 00 à 4 h 10, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : livrer les PR #796 (compte 11101 « Undeposited Funds – Safe » et
reclassement des retraits « Boss withdrawal » sur le coffre, décision de Mamat
du 2026-11-30) et #797 (marque « Equipment » dans la liste des dépenses).

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `8dbfdd18` | `ci.yml` run `46300093982` (push) vert. `pgtap-pr.yml` run `46300152449` (`workflow_dispatch`) vert, `pgtap` et `db-gate` compris | Rapporté par GitHub |
| Base de production, avant publication | Corps live de `record_cash_wallet_movement_v2`, `get_cash_wallet_balances_v4`, `_dashboard_cash_on_hand_v2` et `get_dashboard_overview_v8` égaux au dev, retours chariot retirés. Partie additive appliquée sous la version `20261130030900` (`cash_safe_wallet`) : compte 11101 (classe 1, `cash_flow_section = 'none'`), mapping `CASH_WALLET_SAFE`, et `md5` des quatre nouvelles versions égaux au fichier et au dev. Fonction de reclassement appliquée sous `20261130030936`, exécutable par le seul `service_role` | Appliquées sans `lock_timeout` |
| Reclassement | Simulation puis passage réel de `reclass_boss_withdrawals_to_safe_v1` sur les 12 écritures débit 3110 / crédit 1110 du 31 octobre au 27 novembre, acteur = profil SUPER_ADMIN de Mamat. 12 écritures de reclassement équilibrées et une ligne d'audit. Soldes du grand livre avant → après : 1110 `3 591 000` → `3 591 000`, 11101 `0` → `207 424 100`, 3110 `193 354 144` → `−14 069 956` | Montant au coffre non compté physiquement |
| Publication | `production-backoffice.yml`, run `46303648089`, approuvé par Mamat, terminé en succès à 3 h 58 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-DiGdNSm3.js`. Sur 334 fichiers JS parcourus, les nouvelles versions et la marque Equipment sont citées, aucune ancienne version ne l'est, et seule la référence Supabase de production apparaît. Lecture par la RPC des soldes, sous l'identité de Mamat et dans une transaction annulée : 11101 = `207 424 100` | Aucun mouvement ni rapprochement fait dans l'interface de production |
| Retrait | La seule fonction qui citait une ancienne version était `get_dashboard_overview_v8`, elle-même retirée. Retrait appliqué sous `20261130040403` (`cash_safe_wallet_retire`) ; après, seules les nouvelles versions restent. Base dev : même retrait appliqué après la fusion | — |

Effet attendu : la page Cash Treasury montre le coffre, ses mouvements et sa
fiche Reconcile. La tuile « Cash on hand » compte le coffre et dit
« outside drawer » pour la part hors tiroir. Les futurs « Boss withdrawal »
restent débit 3110 / crédit 1110. Un onglet ouvert avant la publication
appelle les anciennes versions, supprimées, jusqu'à son rechargement.

Retour : republier un back-office antérieur exige d'abord de recréer les
anciennes versions depuis leurs migrations d'origine ; ce geste n'a pas été
essayé. Les 12 reclassements se contre-passent par écriture, jamais par
suppression.

## Complément du 29 novembre 2026, 21 h 30 — annulation d'un bon corrigé (`cancel_purchase_order` v2), back-office `54bffbb6`

Relevé du 29 novembre 2026, de 20 h 35 à 21 h 35, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK. Observé
directement, sauf les lignes rapportées par GitHub.

Motif : livrer la PR #794. Un bon passé par « Correct order » (ADR-050), ou dont
les réceptions étaient annulées, ne pouvait plus être annulé.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `54bffbb6` | `ci.yml` run `46260442405` (push) vert. `pgtap-pr.yml` run `46263389944` (`workflow_dispatch`) vert | Rapporté par GitHub |
| Base de production, avant publication | Corps live de `cancel_purchase_order_v1` identique à celui relevé sur dev. Partie additive appliquée sous la version `20261129203957` (`cancel_purchase_order_v2_additive`), avec `SET LOCAL lock_timeout = '5s'` : `_v2` présente, exécutable par `authenticated`, pas par `anon` ; `md5` de sa définition (retours chariot retirés) `b5269ca8…`, égal au dev | — |
| Publication | `production-backoffice.yml`, run `46267327598`, approuvé par Mamat, terminé en succès à 21 h 27 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-D1SO9bA8.js` ; sur 334 fichiers JS parcourus, un cite `cancel_purchase_order_v2` et `PO_HAS_PAYMENT`, aucun ne cite `_v1` ; référence Supabase de production seule, aucune de dev | Lecture des fichiers servis ; aucune annulation faite dans l'interface de production |
| Retrait | Aucune fonction ni vue ne citait `_v1`. Retrait appliqué sous la version `20261129212941` (`cancel_purchase_order_v2_drop_v1`), avec `SET LOCAL lock_timeout = '5s'`. Après : seule `_v2` reste, pas exécutable par `anon` | — |

Effet attendu : le bouton « Cancel » d'un bon `pending` apparaît dès qu'aucune
réception active ni aucun paiement non contre-passé ne reste. Un onglet ouvert
avant la publication appelle `_v1`, supprimée, jusqu'à son rechargement.

Retour : republier `3d315d2e` exige d'abord de recréer `_v1` depuis la
migration qui l'a introduite ; ce geste n'a pas été essayé.

## Complément du 29 novembre 2026, 18 h 27 — arrondi bancaire sur 4960 (ADR-051), back-office `3d315d2e`

Relevé du 29 novembre 2026, de 18 h 05 à 18 h 30, UTC+8. Base de production et
back-office ; aucune Edge Function, aucun paquet caisse, aucune APK. Un shift
était ouvert en production au relevé. Observé directement, sauf les lignes
rapportées par GitHub ou par une autre session.

Motif : inventaire de ce qui est fusionné sur `master` sans être en production.
Seul écart trouvé : la PR #791 (migration `20261129000001_bank_reconciliation_rounding`
et écrans de rapprochement bancaire). Depuis `bda02a30`, la caisse et les tablettes
n'ont reçu qu'un numéro de version Android (APK déjà installée) et des lignes de
types sans effet d'exécution : aucune installation nécessaire.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `3d315d2e` | `ci.yml` run `46226365630` (push) vert. `pgtap-pr.yml` run `46246523006` (`workflow_dispatch`) vert, onze jobs en succès | Rapporté par GitHub |
| Base de production, avant publication | Partie additive appliquée par une autre session sous la version `20261129174550` (`bank_reconciliation_rounding_additive`) : compte `4960` « Rounding differences » présent, `bank_reconciliation_post_v7` et `_v6` présentes, ni l'une ni l'autre exécutable par `anon` | Geste de l'autre session, non rejoué ici |
| Premier essai de publication | `production-backoffice.yml`, run `46249022883` : échec à l'envoi vers Vercel (`fetch failed` après cinq minutes). Le domaine servait encore `index-D2GPMsbq.js` (`51e0907e`), qui appelle `_v6` | Rapporté par GitHub ; relevé du bundle servi fait ici |
| Publication | `production-backoffice.yml`, run `46251302675`, approuvé par Mamat, job `publish` vert à 18 h 23 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-CvcKJHck.js` ; ses 307 fichiers citent `bank_reconciliation_post_v7`, aucun `_v6` ; référence Supabase de production seule, aucune de dev | Lecture des fichiers servis ; aucun rapprochement passé dans l'interface de production |
| Retrait | Aucune fonction ni vue ne citait `_v6`. Retrait appliqué par MCP sous la version `20261129182712` (`bank_reconciliation_rounding_drop_v6`), avec `SET LOCAL lock_timeout = '5s'`. Après : seule `_v7` reste, exécutable par `authenticated`, pas par `anon` ; `md5` de sa définition (retours chariot retirés) `33d16403…`, égal au dev | — |

Effet attendu : un écart d'arrondi de moins d'un rupiah se solde sur le compte
`4960` au rapprochement. Un onglet ouvert avant la publication appelle `_v6`,
supprimée, jusqu'à son rechargement.

Retour : republier `51e0907e` exige d'abord de recréer `_v6` depuis la
migration qui l'a introduite ; ce geste n'a pas été essayé.

## Complément du 29 novembre 2026, 10 h 12 — back-office `51e0907e` publié (terminaux POS, correction guidée des bons de commande)

Relevé du 29 novembre 2026, UTC+8. Back-office de production seul ; aucune
migration appliquée par cette livraison, aucune Edge Function, aucun paquet
caisse. Observé directement, sauf les lignes rapportées par GitHub ou par la
session des bons de commande.

Motif : publier l'écran des terminaux POS (PR #788), resté en attente le
28 novembre. Le SHA publié inclut la PR #790 (correction guidée des bons de
commande, ADR-050), fusionnée entre-temps.

| Surface | Observation | Limite |
|---|---|---|
| Preuves sur `51e0907e` | `ci.yml` run `46167620736` vert. `pgtap-pr.yml` run `46167676820` (`workflow_dispatch`) vert : six morceaux, `pgtap-exclusive`, `pgtap` et `db-gate` | Rapporté par GitHub |
| Base de production, avant publication | `update_purchase_order_v3`, `start_po_correction_v1`, `po_paid_amount` et `po_payment_status` présentes, exécutables par `authenticated`, pas par `anon`. `update_purchase_order_v2` conservée. Les RPC appelées par `apps/backoffice/src` et `packages` à `51e0907e` existent toutes ; seul `adjust_stock` manque, cité dans un commentaire de test | Partie additive de `20261128000002_po_guided_correction` appliquée par la session des bons de commande ; non rejouée ici |
| Publication | `production-backoffice.yml`, run `46214414593`, approuvé par Mamat, job `publish` vert à 10 h 12 | Rapporté par GitHub |
| Bundle servi | `backoffice.the-breakery.com` sert `index-D2GPMsbq.js`. Ses fichiers citent `update_purchase_order_v3`, `start_po_correction_v1`, `register_pos_device_v1` et le libellé « POS terminals » ; aucune mention de `update_purchase_order_v2` ; référence Supabase de production seule, aucune de dev | Lecture des fichiers servis ; aucun parcours exécuté dans l'interface de production |

Effet attendu : l'écran « POS terminals » permet de nommer les appareils du
journal ; l'édition d'un bon de commande passe par `update_purchase_order_v3`.
Un onglet ouvert avant la publication garde l'ancien bundle jusqu'à son
rechargement.

Après publication, la session des bons de commande a retiré
`update_purchase_order_v2` en production (version MCP
`po_guided_correction_final_drop_update_v2`, étape finale de
`20261128000002`, désormais entière en production). Relevé ensuite ici :
`update_purchase_order_v2` absente, `update_purchase_order_v3` et
`start_po_correction_v1` présentes.

Retour : republier `c04b8775` par le même workflow exige d'abord de recréer
`update_purchase_order_v2` depuis la migration qui l'a introduite ; ce geste
n'a pas été essayé.

Reste à faire : aucun renommage d'appareil n'a été fait en production.

## Complément du 28 novembre 2026, 22 h 38 — retraits S3-01 et S3-02 appliqués en production, back-office `c04b8775` en attente

Relevé du 28 novembre 2026, de 21 h 50 à 23 h 10, UTC+8. Base de production
seule ; aucune Edge Function, aucun paquet caisse, aucune APK. Boutique fermée,
aucun shift ouvert. Observé directement, sauf les lignes rapportées par GitHub.

Motif : inventaire de ce qui est fusionné sur `master` sans être en production,
demandé par Mamat après la PR #788, fusionnée mais non publiée.

| Surface | Observation | Limite |
|---|---|---|
| Inventaire, back-office | Production sur `9c4c96c7`. Fusions suivantes touchant `apps/backoffice` ou `packages` : #786 (une ligne de `types.generated.ts`, sans effet d'exécution) et #788 (écran des terminaux POS) | — |
| Inventaire, caisse et tablettes | Caisse `bda02a30`, APK 1.26. Fusions suivantes : #785 (numéro de version Android, APK déjà installée) et #786 (même ligne de types) | — |
| Inventaire, fonctions SQL | Les 291 RPC appelées par `master` (`apps`, `packages`, `supabase/functions`, hors tests) existent en production. Seuls écarts : les retraits ci-dessous et la suppression de `complete_order_with_payment_v32`, différée par le complément du 14 novembre jusqu'à vérification des ventes réelles sur `v33` | Comparaison de noms et d'empreintes de définition ; pas d'exécution |
| Inventaire, Edge Functions | Les 18 fonctions déployées sont à jour du code qu'elles servent. `customer-birthday-notify` et `notification-dispatch` ne sont pas déployées et la production ne porte aucune tâche planifiée vers elles : l'envoi de notifications aux clients reste un geste distinct, non décidé | — |
| Avant migration | 24 h de `edge_logs` : 4 `open_shift_v1`, 4 `close_shift_v15`, 35 `get_shift_close_preview_v2` ; aucun appel aux versions retirées ni écriture directe sur `pos_sessions`. Aucun appelant SQL ni vue sur les versions retirées hors des enveloppes `close_shift_v10` et `close_shift_v13`. En-têtes de ces enveloppes égaux à ceux du fichier (SQL, `SECURITY INVOKER`, même `search_path`) | — |
| Migrations | Corps des fichiers `20261119000003_s3_01_revoke_direct_session_insert` et `20261119000006_s3_02_retire_close_shift_v14` à `c04b8775`, avec `SET LOCAL lock_timeout = '5s'` ajouté pour la livraison, appliqués par MCP sous les versions `20261128223836` et `20261128223852` | — |
| Après migration | `authenticated` ne garde que `SELECT`, `REFERENCES`, `TRIGGER` sur `pos_sessions` ; policies `perm_create` et `perm_update` absentes. `close_shift_v14`, `get_pos_sessions_report_v4` et `get_shift_close_preview_v1` absentes. `close_shift_v10` et `close_shift_v13` appellent `close_shift_v15`, droits inchangés. `close_shift_v12` sans droit d'exécution pour `authenticated` | Aucune ouverture ni clôture de shift essayée |
| Back-office `c04b8775` | `production-backoffice.yml`, run `46154238507`, approuvé par Mamat, arrêté au contrôle préalable : « Preuve absente : pgtap-pr.yml ». Rien n'a été publié. `pgtap-pr.yml`, run `46154526999` (`workflow_dispatch`) : six morceaux verts, `pgtap-exclusive` rouge sur `po_update.test.sql` et `s3_06_po_delivery_fee_discounts.test.sql`, qui appellent `update_purchase_order_v2`, retirée de la base de dev par une migration de bons de commande non fusionnée | La base de dev est partagée ; le rouge ne vient pas du diff de #788 |

Effet attendu : une session de caisse ne s'ouvre, ne se modifie et ne se clôt
plus que par les fonctions dédiées. Une APK antérieure à `e7c43cfd` sur un
appareil Android inconnu ne pourrait plus ouvrir ni clôturer de shift ; aucun
relevé ne garantit qu'il n'en existe pas.

Retour : rendre `INSERT, UPDATE, DELETE` sur `pos_sessions` à `authenticated` et
recréer `perm_create` et `perm_update` depuis leur définition d'avant ; recréer
`close_shift_v14` depuis la migration qui l'a introduite, puis rebrancher les
enveloppes. Aucun de ces gestes n'a été essayé.

Reste à faire : publier le back-office `c04b8775` (ou un SHA suivant) dès qu'un
`pgtap-pr.yml` passe sur le SHA exact, c'est-à-dire après la fusion des bons de
commande ou le retour de la base de dev à l'état de `master`.

## Complément du 28 novembre 2026, 10 h 58 — visibilité des commandes sans appel par ligne (PR #786), base de production migrée

Relevé du 28 novembre 2026, 7 h à 11 h, UTC+8. Base de production seule : aucune
Edge Function, aucun paquet caisse, aucune APK, aucun back-office. Boutique
ouverte, un shift ouvert pendant la migration. Observé directement, sauf la ligne
« Preuves du SHA », rapportée par GitHub.

Motif : délai d'affichage sur la caisse des commandes envoyées par la tablette,
resté après la PR #784. La lecture caisse de la liste des commandes en attente
(`orders`, filtre de statut, `limit=100`) durait 4,1 s en moyenne
(`pg_stat_statements`, 53 590 appels) et dépassait le `statement_timeout` de 8 s
du rôle `authenticated` : 248 réponses 500 sur 512 lectures entre 10 h et 10 h 58.
Cause : la policy restrictive `confidentiality_finished_orders` appelait
`can_view_order_v2(id)` sur chaque commande avant le filtre (égalité d'enum non
leakproof) ; `EXPLAIN ANALYZE` : 6 593 ms pour 7 209 commandes.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `b9f29d48` | Fusion de #786. `ci.yml` et `pgtap-pr.yml` réussis sur `5505606d`, tête de la PR, dont pgTAP `orders_visibility_fast_path.test.sql` et `dashboard_overview.test.sql` corrigé dans la même PR (série horaire en journée, ADR-049) | pgTAP tourne sur la base de dev |
| Avant migration, production | Expression de la nouvelle policy évaluée hors policy, en lecture seule, avec les claims d'un CASHIER puis d'un ADMIN : 42 ms au lieu de 6 593 ms ; 0 écart avec `can_view_order_v2` sur les 7 212 commandes, pour les deux rôles | Hors policy et sans session PIN ; la lecture PostgREST réelle n'est pas rejouée |
| Migration | `orders_visibility_fast_path` appliquée par MCP à 10 h 58, corps du fichier à `b9f29d48`, avec `SET LOCAL lock_timeout = '5s'` ajouté pour la livraison | — |
| Après migration | Policy restrictive relue : `sales_day_visible_before_v1()` puis `can_view_order_v2(id)` en dernier recours. `anon` sans droit d'exécution, `authenticated` avec. Borne du jour : `2026-11-28`, donc journée courante privée pendant le shift ouvert | — |
| Lecture caisse | De 10 h 58 à 10 h 59 : 7 réponses 200, aucune 500 ; aucun `statement timeout` dans `postgres_logs` après 10 h 58 | Mesure d'une minute ; à confirmer sur une journée de service |

Effet attendu : plus de réponse 500 sur la liste des commandes en attente, et
une commande tablette visible sur la caisse au plus tard au tour de lecture suivant.
Les policies d'`order_items`, `promotion_applications`, `refund_lines` et des clés
de rejeu appellent toujours `can_view_order_v2` par ligne.

Retour : `ALTER POLICY confidentiality_finished_orders ON public.orders USING
(can_view_order_v2(id));` restitue la policy d'avant ; la fonction
`sales_day_visible_before_v1()` peut rester, ou se supprimer ensuite.

## Complément du 28 novembre 2026, 1 h 04 — paquet caisse `bda02a30` (une lecture des options, PR #784) et APK 1.26, installés

Relevé du 27 novembre 2026, 23 h 41, au 28 novembre, 1 h 04, UTC+8. Paquet caisse et
APK tablettes ; aucune migration, aucune Edge Function, aucun back-office.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.
Boutique fermée : aucune session de caisse ouverte en production à 23 h 41,
dernière commande à 18 h 05 le 27 novembre.

Motif : délai d'affichage sur la caisse des commandes envoyées par la tablette.
Relevé des journaux de production du 27 novembre : envoi tablette rapide côté
serveur (médiane ~0,1 s), Realtime connecté, mais 176 337 lectures
`product_modifiers` par la caisse pour 100 commandes — une query d'options par
produit, toutes relues à chaque push catalogue. La PR #784 les fait partager une
seule lecture.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `bda02a30` | Fusion de #784 sur la fusion de #783. `ci.yml` run `46025327779` (push) réussi ; `pgtap-pr.yml` run `46027118550` (`workflow_dispatch`) réussi à la seconde tentative : la première a échoué sur une garde de durée (2,58 s pour 2 s) dans le morceau `exclusive`, relancé seul par « Re-run failed jobs » | pgTAP tourne sur la base de dev |
| Paquet | `package-shop-release.yml`, run `46035013927`, réussi après approbation Production de Mamat. SHA-256 de l'archive `058fbb52…`, égal au fichier `.sha256` ; `release.json` : SHA `bda02a30`, projet de production. Le script d'entrée `index-FrJqC4-C.js` contient la clé partagée des options ; référence de production seule | — |
| Caisse, installation | Archive copiée par MeshCentral en deux parts, recollée et relue sur la caisse (même SHA-256). `shop-update.json` généré sur la caisse par script : `previousRelease` = `970d8d22`, lanceur `77517bc3…` relu. `Mettre-a-jour.cmd` : `SHOP_RELEASE_VERIFIED bda02a30`. `installation.json` à l'état `verified`, 16 h 58 UTC ; lanceur `77517bc3…` → `a6fb50ed…` | — |
| Caisse servie | `/health` des deux origines : `release_sha` `bda02a30`. Point d'entrée servi `index-FrJqC4-C.js`, égal à celui du paquet | Écrans caisse et client non rechargés au relevé |
| Tablettes, APK 1.26 | Fabriquée par `assembleDebug` après copie du `dist` du paquet et `cap sync android` : `com.thebreakery.pos`, version 1.26 (code 27), SHA-256 `fce7800211f01f731177649bac345b9e57ad9d93193a7e61dc1e94cd893a14f9`. Les 89 fichiers de `assets/public/assets` sont identiques à ceux du paquet. Certificat `100d48b8…`, égal à celui des APK 1.24 et 1.25. Conservée hors Git sous `.release-manifests/tablet-apk-1.26-20261128/` | — |
| CS30 | `adb install -r` à 0 h 54 le 28 novembre sur `A59T11BGT3A01119`, qui portait la 1.25 (code 26). Après : 1.26 (code 27), fichier installé de même SHA-256, date de première installation inchangée (2026-10-08). L'application s'ouvre sur l'écran du PIN | Aucune connexion par PIN, aucune commande, aucune impression essayées |
| Galaxy Tab A8 | `adb install -r` à 1 h 04 le 28 novembre sur `R9RT200NJHB`, qui portait la 1.25 (code 26). Après : 1.26 (code 27), fichier installé de même SHA-256, date de première installation inchangée (2026-08-22). L'application s'ouvre sur l'écran du PIN | Batterie à 4 % au relevé. Aucune connexion par PIN, aucune commande, aucune impression essayées. Tout autre appareil Android reste non mis à jour |

Effet attendu, non mesuré au relevé : une lecture `product_modifiers` par push
catalogue et par appareil, au lieu d'une par produit. À vérifier dans les
journaux d'une journée de service.

Retour : republier le paquet `970d8d22` par le même installeur, avec un
`shop-update.json` rafraîchi ; il reste sur la caisse sous `releases\`, et
l'installeur garde `start.cjs.rollback-bda02a30…`. Le retour d'une tablette à la
1.25 exigerait une désinstallation, donc la perte de ses données.

Pour la livraison caisse suivante : `previousRelease` =
`releases\bda02a30d083b76127945538246a2c23e5cb30b2`, empreinte du lanceur
`a6fb50ed…`.

## Complément du 27 novembre 2026, 22 h 41 — paquet caisse `970d8d22` (journal fidèle, PR #779) et APK 1.25, installés

Relevé du 27 novembre 2026 entre 21 h 13 et 22 h 41, UTC+8. Paquet caisse et
APK tablettes ; aucune migration, aucune Edge Function, aucun back-office.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.
Boutique fermée : aucune session de caisse ouverte en production à 21 h 14 ni
à 22 h 30, dernière commande à 18 h 05. Le paquet précédent, `e7c43cfd`, ne
contenait ni #779 ni les autres changements POS fusionnés depuis le 20 novembre ;
leurs parties serveur étaient déjà en production (compléments antérieurs).

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `970d8d22` | Pointe de `master` (fusion de #782 après #779). `ci.yml` run `45947157244` (push) réussi ; `pgtap-pr.yml` run `46005308879` (`workflow_dispatch`) réussi, avec `pgtap-exclusive`, `pgtap` et `db-gate` | pgTAP tourne sur la base de dev |
| Paquet | `package-shop-release.yml`, run `46010497834`, réussi après approbation Production de Mamat. Artefact `shop-release-970d8d2246f2e11cb49fc407d492c0151db8d093-1` ; SHA-256 de l'archive `10bf7935…`, égal au fichier `.sha256` ; `release.json` : SHA `970d8d22`, projet de production | — |
| Caisse, installation | Archive copiée par MeshCentral en deux parts, recollée et relue sur la caisse (`certutil`, même SHA-256). `shop-update.json` généré sur la caisse par script, depuis la tâche « Breakery V3 Production » (nom avec espaces), le lanceur, le Node et la configuration externe relus. `Mettre-a-jour.cmd` : `SHOP_RELEASE_VERIFIED 970d8d22`. `installation.json` à l'état `verified`, 14 h 32 UTC ; lanceur `2bd2377d…` → `77517bc3…` | — |
| Caisse servie | `/health` des deux origines : `release_sha` `970d8d22`. Point d'entrée servi `index-DLJk8K99.js`, égal à celui du paquet ; ce script contient le détail `outstanding_due` de #779 ; référence de production présente, références dev et V2 absentes | La console du pont s'ouvre au premier plan après la bascule : réduite, pas fermée. Rechargement des écrans caisse et client envoyé par MeshCentral, effet non constaté |
| Tablettes, APK 1.25 | Fabriquée par `assembleDebug` après copie du `dist` du paquet et `cap sync android`, sans reconstruction du bundle : `com.thebreakery.pos`, version 1.25 (code 26), SHA-256 `85081bd99e5b58d176f080e55a3d37538eba7880e4284435ed9a9fe0cc88455b`. Les 89 fichiers de `assets/public/assets` sont identiques à ceux du paquet. Certificat `100d48b8…`, égal à celui de l'APK 1.24. Conservée hors Git sous `.release-manifests/tablet-apk-1.25-20261127/` | — |
| Galaxy Tab A8 | `adb install -r` à 22 h 39 sur `R9RT200NJHB`, qui portait la 1.24 (code 25). Après : 1.25 (code 26), fichier installé de même SHA-256, date de première installation inchangée (2026-08-22). L'application s'ouvre sur l'écran du PIN et reconnaît le dernier utilisateur | Batterie à 4 % au relevé. Aucune connexion par PIN, aucune commande, aucune impression essayées |
| CS30 | `adb install -r` à 22 h 41 sur `A59T11BGT3A01119`, qui portait la 1.24 (code 25). Après : 1.25 (code 26), fichier installé de même SHA-256, date de première installation inchangée (2026-10-08). L'application charge le personnel puis s'ouvre sur l'écran du PIN | Idem. Tout autre appareil Android reste non mis à jour |

Retour : republier le paquet `e7c43cfd` par le même installeur, avec un
`shop-update.json` rafraîchi ; il reste sur la caisse sous `releases\`.
L'installeur garde aussi `start.cjs.rollback-970d8d22…`. Le retour d'une
tablette à la 1.24 exigerait une désinstallation, donc la perte de ses données.

Pour la livraison caisse suivante : `previousRelease` =
`releases\970d8d2246f2e11cb49fc407d492c0151db8d093`, empreinte du lanceur
`77517bc3…`.

## Complément du 27 novembre 2026, 1 h 05 — paiements fournisseurs (ADR-048) et vente B2B à la date de commande (ADR-049), `9c4c96c7`

Relevé du 27 novembre 2026, vers 1 h 05 UTC+8. PR #781, qui intègre la PR #780 :
trois migrations et le back-office ; aucune Edge Function, aucune installation
POS. Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Base de production, avant | Cible `yjhhhmjgsmyzyymvixot`. `record_po_payment_v2`, `_guard_po_payment_invoice_v1` et `get_pb1_report_v7` présentes ; `md5` de la définition de `reporting_private.recognized_sales_v2` : `65f4c71b…` ; 84 lignes dans `purchase_payments`. Les trois fichiers chargés dans la table temporaire `migration_staging.chunks`, `md5` égaux aux fichiers du dépôt en fins de ligne LF (`21322450…`, `8567a765…`, `665f12ef…`) ; essai à blanc annulé le 26 novembre | Lecture seule |
| Preuves du SHA `9c4c96c7` | Fusion de #781 par commit de fusion, tête `bf25daf9`. `ci.yml` run `45847059865` (push) réussi ; `pgtap-pr.yml` run `45854758093` (`workflow_dispatch`) réussi, avec `pgtap-exclusive`, `pgtap` et `db-gate` | pgTAP tourne sur la base de dev |
| Back-office préparé | `production-backoffice.yml`, run `45861097631`, `stage_only` vrai, réussi après approbation Production de Mamat. Construction vérifiée sur la cible `yjhhhmjgsmyzyymvixot` (329 scripts) ; manifeste vérifié sur 389 fichiers ; empreinte de l'artefact manifeste `37dde690…`. Déploiement `dpl_FpKH5K9Mz3Nv6UHJMBkpFACNY9Tu` `READY`, sans alias ; le domaine servait encore `dpl_HYsAEqPBeX5LctXwkkASrxfxshLK` | — |
| Base de production, après | Migrations `20261126000001`, `20261126000002` et `20261126000020` appliquées dans cet ordre, sous les versions `20261127010118`, `20261127010128` et `20261127010138`. Présentes : `record_po_payment_v3`, `record_supplier_payment_v2`, `reverse_po_payment_v1`, `_record_po_payment_internal_v2`, `_guard_po_payment_invoice_v2` (branchée sur le trigger `invoice_required_before_payment`), `get_pb1_report_v8` et la vue `reporting_private.pb1_recognized_sales_v1`. Absentes : `record_po_payment_v2`, `record_supplier_payment_v1`, `_guard_po_payment_invoice_v1`, `get_pb1_report_v7`. Les neuf objets relus ont le même `md5` de définition qu'en dev, retours chariot retirés ; `anon` n'en exécute aucun. 84 lignes dans `purchase_payments`, inchangé. Schéma `migration_staging` supprimé | Aucun paiement fournisseur saisi en production au relevé |
| Bascule | Promotion du déploiement préparé, sans reconstruction : alias `backoffice.the-breakery.com` sur `dpl_FpKH5K9Mz3Nv6UHJMBkpFACNY9Tu` le 26 novembre à 17 h 02 UTC, environ une minute après la première migration | Un onglet resté ouvert sur l'ancien code échoue au paiement d'un bon et au rapport PB1 jusqu'à son rechargement |
| BO servi | `backoffice.the-breakery.com`, 304 fichiers JS atteints depuis la page d'entrée : appels `record_po_payment_v3`, `record_supplier_payment_v2`, `reverse_po_payment_v1` et `get_pb1_report_v8` présents ; anciens appels absents ; référence Supabase de production présente, référence de dev absente | Lecture des fichiers servis, pas d'un parcours à l'écran |
| Rapports de ventes | Projection partagée : 295 commandes B2B non annulées, toutes datées à la commande (219 payées, 76 `b2b_pending`), 78 426 500 IDR. Projection figée du PB1 : 219 commandes payées, 61 432 500 IDR, comme avant la migration | Lecture des projections, pas des écrans de rapport |

Retour : aucun geste essayé. L'ancien back-office appelle des fonctions
supprimées : le republier ne rétablit rien sans recréer ces fonctions. Corriger
en avant ; les paiements saisis depuis la bascule restent valides.

## Complément du 26 novembre 2026, 18 h 30 — date de paiement obligatoire au règlement B2B, back-office `8dde9529`

Relevé du 26 novembre 2026, vers 18 h 30 UTC+8. PR #777 : back-office seul ;
aucune migration, aucune Edge Function, aucune installation POS.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `8dde9529` | Fusion de #777. `ci.yml` run `45738643183` (push) réussi ; `pgtap-pr.yml` run `45790637230` (`workflow_dispatch`) réussi, avec `pgtap-exclusive`, `pgtap` et `db-gate` | pgTAP tourne sur la base de dev |
| Back-office | `production-backoffice.yml`, run `45794893763` sur `8dde9529`, réussi après approbation Production de Mamat ; manifeste vérifié sur 389 fichiers ; alias `backoffice.the-breakery.com` posé le 26 novembre à 10 h 24 UTC ; empreinte de l'artefact manifeste `9f820fae…`. Un premier run, `45739587463`, s'est arrêté au contrôle préalable faute de preuve pgTAP sur le SHA exact : rien n'avait été publié | — |
| BO servi | `backoffice.the-breakery.com`, 329 fichiers JS relus : le texte d'aide du champ « Paid at » de la modale de règlement B2B est présent ; référence Supabase de production présente, référence de dev absente | Lecture des fichiers servis, pas d'un parcours à l'écran ; aucun règlement saisi en production |

Retour : republier le SHA précédent, `4f250a34`, par le même workflow. Aucune
donnée n'est à reprendre : le changement ne touche que l'écran de saisie.

## Complément du 25 novembre 2026, 17 h 10 — règlement des dettes importées, base `9c51bd40`

Relevé du 25 novembre 2026, vers 17 h 10 UTC+8. PR #775 : une migration de
base ; aucun back-office, aucune Edge Function, aucune installation POS.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Base de production, avant | Cible `yjhhhmjgsmyzyymvixot`. `md5` du corps de `_historical_import_entity_guard_v3` égal au contrôle de la migration, `284149b2…`, sur 10 triggers. Dettes importées ouvertes : 45 bons fournisseurs (22 fournisseurs) et 90 factures B2B `b2b_pending` (14 clients) ; aucun paiement fournisseur sur un bon importé en novembre | Lecture seule |
| Preuves du SHA `8b38fc8a` | Tête de #775, fusionnée en `9c51bd40`. `ci.yml` run `45575253605` réussi ; `pgtap-pr.yml` run `45575253506` réussi, avec `pgtap` et `db-gate` | pgTAP tourne sur la base de dev |
| Base de production, après | Migration `20261125000007_imported_debt_settlement_guard.sql` appliquée sous la version `20261125170902`. `_historical_import_entity_guard_v4` : même `md5` du corps qu'en dev, `58a7e96f…`, sur les 10 triggers ; v3 supprimée ; ni `anon` ni `authenticated` ne l'exécutent. Nombre de lignes de `purchase_payments` et de `b2b_payment_allocations` inchangé par l'application | Aucun règlement passé en production au relevé |

Hors périmètre : les 81 ventes de caisse importées `pending_payment`, sans
`outstanding_at`, restent sans geste de règlement.

Retour, déduit du contenu de la migration et non essayé : recréer la v3 depuis
le fichier `20261116000013` et y repointer les 10 triggers rétablit le refus.
Les règlements enregistrés entre-temps restent valides et ne se suppriment pas.

## Complément du 25 novembre 2026, 14 h 45 — équipements et amortissement (ADR-047) et numéro de règlement B2B, back-office `4f250a34`

Relevé du 25 novembre 2026, vers 14 h 45 UTC+8. PR #772 (ADR-047) et PR #773
(numéro de règlement B2B sans troncature au-delà de 9999) : six migrations et le
back-office ; aucune Edge Function, aucune installation POS nécessaire.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Base de production, avant | Cible `yjhhhmjgsmyzyymvixot`. Corps de `_emit_expense_je` égal au corps de départ de `20261125000002` (seuls les blocs ADR-047 diffèrent) ; `md5` du corps de `record_b2b_payment_v6` égal à celui du fichier `20261111000011`, `c8113f23…`. Liste `journal_entries_reference_type_check` égale à l'ancienne. Comptes `1600`, `1610`, `1690`, `4950`, `6950` actifs ; `pg_cron` 1.6.4 ; périodes d'octobre et de novembre 2026 ouvertes. Soldes : `1610` = 28 791 300, `1690` au 2026-09-30 = 7 197 825, `1690` après = 0. Séquence `b2b_payment_seq` à 29 | Lecture seule |
| Preuves du SHA `4f250a34` | Fusion de #773 sur la fusion de #772. `ci.yml` run `45547331467` (push) réussi ; `pgtap-pr.yml` run `45557115534` (`workflow_dispatch`) réussi | pgTAP tourne sur la base de dev |
| Base de production, après | Migrations `20261125000001` à `20261125000005` appliquées telles quelles ; `20261125000006` en deux temps : création de `record_b2b_payment_v7` (`_additive`), puis retrait de la v6 après la publication du BO (`_drop_v6`). Les 17 fonctions du lot ont le même `md5` du corps et les mêmes droits qu'en dev ; `anon` n'exécute ni `record_b2b_payment_v7`, ni `dispose_fixed_asset_v1`, ni `get_fixed_assets_v1`. Machine inscrite : `FA-0001`, coût 28 791 300, cumul 7 197 825 au 2026-09-30, 48 mois, 599 818,75 par mois à partir d'octobre 2026. Tâche `fixed-asset-depreciation` planifiée à `30 16 * * *` UTC | Aucun appel sous identité utilisateur en production ; aucune dotation passée au relevé |
| Back-office | `production-backoffice.yml`, run `45561707271` sur `4f250a34`, réussi après approbation Production de Mamat ; manifeste vérifié sur 389 fichiers ; empreinte de l'artefact manifeste `e05b3ee7…` | — |
| BO servi | Les 304 chunks nommés par l'entrée `index-Ia-WDSLJ.js` sont lus. Ils appellent `record_b2b_payment_v7`, `get_fixed_assets_v1`, `dispose_fixed_asset_v1` et `set_expense_equipment_v1` ; aucun n'appelle `record_b2b_payment_v6`. Référence de production seule, pas celle du dev | Lecture des fichiers servis, pas d'un parcours à l'écran |

Attendu, non observé au relevé : la première dotation d'octobre 2026 (datée du
31 octobre) au premier passage de la tâche planifiée, le 26 novembre à 00 h 30
UTC+8. À contrôler ensuite : une écriture de 599 818,75 au débit du `6950` et
au crédit du `1690`, et une ligne `posted` pour octobre dans le registre. Les
imports bancaires d'octobre 2026 et suivants ne doivent plus porter de ligne de
dotation pour cette machine (ADR-047, conséquences).

Retour, déduit du contenu des migrations et non essayé : le back-office
précédent (`553da7f0`) appelle `record_b2b_payment_v6`, retirée ; il ne peut donc
plus enregistrer de règlement B2B sur la base courante. Un retour du BO
exigerait de recréer la v6 depuis le fichier `20261111000011`. Les tables du
registre se conservent : les retirer effacerait des écritures déjà liées.

## Complément du 24 novembre 2026, 13 h 50 — correction du moyen de paiement (ADR-046), back-office `553da7f0`

Relevé du 24 novembre 2026, vers 13 h 50 UTC+8. PR #769 : une migration, le
back-office ; aucune Edge Function, aucune installation POS nécessaire.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Base de production | Cible `yjhhhmjgsmyzyymvixot`. Migration `20261123000001_payment_method_correction.sql` appliquée sous la version `20261124110126`. `correct_order_payment_method_v1` : même `md5` du corps (sans CR) qu'en dev et que le fichier, `62c3df4c…` ; non exécutable par `anon`. Table `payment_method_corrections` vide au relevé | Lecture seule, aucun appel sous identité utilisateur en production |
| Preuves du SHA `553da7f0` | Fusion de #769. `ci.yml` run `45217068719` (push) réussi ; `pgtap-pr.yml` run `45316662230` (`workflow_dispatch`) réussi, avec `pgtap` et `db-gate` | pgTAP tourne sur la base de dev |
| Back-office | `production-backoffice.yml`, run `45319869650` sur `553da7f0`, réussi après approbation Production de Mamat ; alias `backoffice.the-breakery.com` posé le 24 novembre à 05 h 46 UTC ; empreinte de l'artefact manifeste `0af6c264…`. Embarque aussi #767 (annulation d'une commande B2B depuis sa fiche) | — |
| BO servi | Les 380 fichiers publics correspondent au manifeste. Appelle `correct_order_payment_method_v1` et `cancel_b2b_order_v5` ; contient « Correct method » et « Payment method corrected » ; référence de production seule, ni dev ni V2 | Lecture des fichiers servis, pas d'un parcours à l'écran. Aucune correction réelle passée en production |

Retour, déduit du contenu de la migration et non essayé : elle ajoute une table
et une fonction, sans modifier d'objet existant ; le back-office précédent
(`6c886700`) ne les appelle pas et reste donc utilisable sur la base courante.
Ce retour retirerait aussi #767, fusionnée après `6c886700`.

## Complément du 22 novembre 2026, 01 h 15 — lot 3 du domaine Sales, back-office `6c886700`

Relevé du 22 novembre 2026, vers 01 h 15 UTC+8. Lot front-only (PR #765) :
aucune migration, aucune Edge Function, aucune installation POS nécessaire.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Backend production, prérequis | Cible `yjhhhmjgsmyzyymvixot`. `get_pos_product_price_v1`, `_resolve_b2b_line_price_v1` et `get_customer_product_price` : même `md5` du corps (sans CR) et mêmes droits `authenticated` qu'en dev | Lecture seule, aucun appel sous identité utilisateur en production |
| Preuves du SHA `6c886700` | Fusion de #765. `ci.yml` run `44925369757` (push) réussi ; `pgtap-pr.yml` run `44925560176` (`workflow_dispatch`) réussi | pgTAP tourne sur la base de dev |
| Back-office | `production-backoffice.yml`, run `44928181043` sur `6c886700`, réussi après approbation Production de Mamat ; alias `backoffice.the-breakery.com` posé le 21 novembre à 17 h 08 UTC ; empreinte de l'artefact manifeste `c4e74b04…` | — |
| BO servi | Code servi relu (326 fichiers) : appelle `get_pos_product_price_v1` ; contient « Net after refunds », « Checkout completed » et « Unavailable — see the error above. » ; ne contient plus la clé `order.completed` ; référence de production seule, jamais le dev | Lecture des fichiers servis, pas d'un parcours à l'écran |

Retour : le lot ne change ni schéma ni droit ; le back-office précédent
(`f7fd1fe0`) reste compatible avec la base courante.

## Complément du 21 novembre 2026, 21 h 07 — APK 1.24 sur le bundle de la caisse `e7c43cfd`, installée sur le CS30 et la Galaxy Tab A8

Relevé du 21 novembre 2026 entre 20 h 50 et 21 h 07, UTC+8. Observé directement.
Boutique fermée : aucune session de caisse ouverte en production à 21 h 01 ni
à 21 h 06, dernière commande à 18 h 04. La caisse sert toujours `e7c43cfd` (complément du
20 novembre, 1 h 30) ; aucun paquet caisse plus récent n'est consigné.

| Surface | Observation | Limite |
|---|---|---|
| Paquet source | Artefact `shop-release-e7c43cfd814b535a8bcc35e5e441f585da052e2f-1` du run `44568270215`, retéléchargé ; SHA-256 de l'archive `851250f1…` égal au fichier `.sha256` ; `release.json` : SHA `e7c43cfd`, projet de production | — |
| Tablettes, APK 1.24 | Fabriquée sur le poste de développement par `assembleDebug` après copie du `dist` du paquet et `cap sync android`, sans reconstruction du bundle : `com.thebreakery.pos`, version 1.24 (code 25), SHA-256 `b5fa9e13946a1782af0beb9eeb69cd37ad4fdbdc6ab976a23b48192c158b61ed`. Les 89 fichiers de `assets/public/assets` sont identiques à ceux du paquet. Bundle : référence de production seule, ni dev ni V2 ; appelle `open_shift_v1` et `close_shift_v15`, jamais `close_shift_v14`. Certificat `100d48b8…`, égal à celui de l'APK 1.23 ; `network_security_config` compilé identique à celui de la 1.23. Conservée hors Git sous `.release-manifests/tablet-apk-1.24-20261121/` | — |
| CS30, APK 1.24 | `adb install -r` à 21 h 01 sur `A59T11BGT3A01119`, qui portait la 1.23 (code 24). Après : 1.24 (code 25), fichier installé de même SHA-256, date de première installation inchangée (2026-10-08). L'application s'ouvre sur l'écran du PIN et reconnaît le dernier utilisateur | Aucune connexion par PIN, aucune commande, aucune impression essayées. File hors ligne de l'appareil non relue |
| Galaxy Tab A8, APK 1.24 | `adb install -r` à 21 h 06 sur `R9RT200NJHB` (SM-X205), qui portait la 1.23 (code 24). Après : 1.24 (code 25), fichier installé de même SHA-256, date de première installation inchangée (2026-08-22). L'application s'ouvre sur l'écran du PIN et reconnaît le dernier utilisateur | Idem. Tout autre appareil Android reste non mis à jour |

Les retraits `20261119000003_s3_01_revoke_direct_session_insert` et
`20261119000006_s3_02_retire_close_shift_v14` restent non appliqués. Leurs
deux prérequis consignés sont désormais observés : caisse rechargée sur
`e7c43cfd` (complément du 20 novembre, 1 h 30) et APK tirée de ce paquet sur
les deux tablettes connues. Aucun relevé ne garantit l'absence d'un autre
appareil Android portant une APK antérieure.

Retour : le retour d'une tablette à la 1.23 exigerait une désinstallation, donc
la perte de ses données. La 1.23 reste compatible avec la production tant que
les deux retraits ci-dessus ne sont pas appliqués.

## Complément du 21 novembre 2026, 20 h 30 — lot 2 du domaine Sales, PIN pour créditer des points (`f7fd1fe0`)

Relevé du 21 novembre 2026, vers 20 h 30 UTC+8. Lot de la PR #761 :
une migration, une Edge Function et le back-office (ADR-045). Publication dans
l'ordre migration additive → EF → BO → retrait de l'ancienne version. Observé
directement, sauf la ligne « Preuves du SHA », rapportée par GitHub. Les
versions de migration sont en UTC+8.

| Surface | Observation | Limite |
|---|---|---|
| Backend production, étape additive | Cible `yjhhhmjgsmyzyymvixot`. Version `20261121184448`, `loyalty_points_grant_manager_pin_additive` : scope `loyalty_points_grant` ajouté à `discount_authorizations_scope_check`, création de `adjust_loyalty_points_v4`. Avant le geste, le corps de v3 en production était la base exacte de v4 | — |
| Égalité avec le dev | `adjust_loyalty_points_v4` : même `md5` du corps (sans CR), mêmes droits (`authenticated`, `service_role`), même `search_path`, `SECURITY DEFINER` | — |
| Edge Function production | `verify-manager-pin` version 4, `verify_jwt = false`, source relue : `MINT_SCOPES` contient `loyalty_points_grant` → `loyalty.adjust` | Aucun PIN saisi en production |
| Preuves du SHA `f7fd1fe0` | Fusion de #761. `ci.yml` run `44895917435` (push) réussi ; `pgtap-pr.yml` run `44895930394` (`workflow_dispatch`) réussi | pgTAP tourne sur la base de dev |
| Back-office | `production-backoffice.yml`, run `44898173930` sur `f7fd1fe0`, réussi après approbation Production de Mamat ; alias `backoffice.the-breakery.com` posé le 21 novembre vers 12 h 20 UTC ; empreinte de l'artefact manifeste `b3386db4…` | — |
| BO servi | Code servi relu (326 fichiers) : appelle `adjust_loyalty_points_v4` et le scope `loyalty_points_grant`, jamais `adjust_loyalty_points_v3` ; référence de production seule, jamais le dev | Lecture des fichiers servis, pas d'un parcours à l'écran |
| Backend production, retrait | Aucune fonction de la base n'appelait v3. Version `20261121202443`, `loyalty_points_grant_manager_pin_drop_v3` : seule `adjust_loyalty_points_v4` reste | — |

Retour : le BO précédent appelait v3, qui n'existe plus. Un retour du BO exige
donc de recréer v3 avant de republier l'ancien SHA. Son dernier corps relevé
en production avait le `md5` (sans CR) `94b2317c…`. L'EF reste compatible avec l'ancien BO : le nouveau scope est additif.

## Complément du 21 novembre 2026, 14 h 30 — défauts du domaine Sales, back-office `7cb1bd91`

Relevé du 21 novembre 2026, vers 14 h 30 UTC+8. Lot front-only (PR #759) :
aucune migration, aucune Edge Function, aucune installation POS nécessaire.
Observé directement, sauf la ligne « Preuves du SHA », rapportée par GitHub.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `7cb1bd91` | Fusion de #759. `ci.yml` run `44862631827` (push) réussi ; `pgtap-pr.yml` run `44862653757` (`workflow_dispatch`) réussi, jobs `pgtap` et `db-gate` en succès | pgTAP tourne sur la base de dev |
| Back-office | `production-backoffice.yml`, run `44865057511` sur `7cb1bd91`, réussi après approbation Production de Mamat ; alias `backoffice.the-breakery.com` posé le 21 novembre à 06 h 24 UTC ; empreinte de l'artefact manifeste `03a8188e…` | — |
| BO servi, B2B Payments | Onglet « Outstanding (17) », 17 lignes de débiteurs ; avant publication, 4 lignes pour 17 débiteurs en base | Lu avec la session de Mamat, sans geste d'écriture |
| BO servi, B2B orders | Tri par défaut sur la création, plus récentes d'abord | — |
| BO servi, fiche client | Onglet Analytics refait, rendu sur un client réel ; ses chiffres (ventes reconnues) diffèrent des tuiles d'en-tête de la fiche, qui lisent les compteurs stockés du client | Écart des tuiles d'en-tête non traité |

Retour : le lot ne change ni schéma ni appel de RPC ; le déploiement précédent
reste compatible avec la base courante.

## Complément du 21 novembre 2026 — port et escomptes des bons de commande en production (`S3-06`)

Relevé du 21 novembre 2026, en lecture seule. Observé directement, sauf la
ligne « Preuves du SHA », rapportée par GitHub. La publication date du
20 novembre ; elle n'avait pas été consignée. Aucune action n'a été faite lors
de ce relevé. Les horodatages de version de migration sont en UTC+8, comme
ceux des compléments `S1-15` et `S3-22` ci-dessous.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `536d0e7c` | Fusion de #752. `ci.yml` run `44689894681` (push) réussi ; `pgtap-pr.yml` run `44690958668` (`workflow_dispatch`) réussi | pgTAP tourne sur la base de dev |
| Backend production, étapes additives | Cible `yjhhhmjgsmyzyymvixot`. Versions `20261120145414` à `20261120145611` : `s3_06_po_delivery_fee_discounts_additive_part1`, puis les étapes additives de `create_purchase_order_v3`, `update_purchase_order_v2` et `receive_purchase_order_v8` | Opérateur de ces gestes non relevé |
| Back-office | `production-backoffice.yml`, run `44693948304` sur `536d0e7c`, réussi ; job `publish` du 20 novembre, 08 h 55 à 08 h 57 UTC | Les publications suivantes (`c51737cf`, `e79f91b7`) contiennent ce code |
| Backend production, retrait | Version `20261120165958`, `s3_06_drop_previous_versions` : plus aucune ancienne version de ces trois fonctions | — |
| Égalité avec le dev | `_split_pro_rata_v1`, `_po_cost_allocation_v1`, `create_purchase_order_v3`, `update_purchase_order_v2`, `receive_purchase_order_v8` : même `md5` du corps (sans CR) et mêmes droits qu'en dev ; les deux aides internes ne sont exécutables que par `service_role` | — |
| BO servi | `backoffice.the-breakery.com`, 301 fichiers JS relus : seuls `create_purchase_order_v3`, `update_purchase_order_v2` et `receive_purchase_order_v8` sont appelés ; référence de production présente, référence de dev absente | — |
| Données | Bons par statut : 151 reçus, 2 en attente, 2 annulés ; aucun reçu en partie ; aucun ne porte de port ni d'escompte | Parcours non vu en production avec un compte connecté |

Retour : le back-office antérieur à `536d0e7c` appelle des versions supprimées
et n'est plus un recours pour la création, la modification et la réception de
bon.

## Complément du 21 novembre 2026, 00 h 17 — analyse de panier en production (`S3-22`)

Relevés du 21 novembre 2026, 00 h 13 à 00 h 17 UTC+8. Observés directement.
Source applicative : `e79f91b7fa20a6289b4b4d79a25c90cf721199bd`, fusion de
la PR #755. Aucune installation POS nécessaire. Ce lot est publié ; sa
vérification en usage connecté reste ouverte.

| Surface | Observation | Limite |
|---|---|---|
| Candidat intégré | CI `44766165198` et pgTAP manuel `44766272557` réussis ; 389 fichiers SQL, 48 reports tous relancés seuls avec succès. BO complet local : 2 611 tests réussis, un ignoré préexistant ; Basket : 23 tests réussis. POS CI : 1 569 tests réussis | Le skip BO concerne un ancien scénario fournisseur ; la voie shared ignore 258 tests live dans 49 fichiers |
| Préparation BO | Workflow protégé `44770803640`, tentative 1, `stage_only`, réussi. Déploiement `dpl_DZtcpmY8UitAUHFLFXbaf1A2tyFG` READY, projet BO et métadonnée SHA conformes ; domaine encore sur `dpl_HaKB7Q4BJp69YMSnA5zcbgLSTAbW` avant migration | Approbation technique via le mécanisme Production par le compte désigné `guichduh33-arch`, dans le mandat ; aucun nouvel accord personnel de Mamat attribué |
| Production V3 | Cible `yjhhhmjgsmyzyymvixot` ; seule migration `20261120000048_basket_analysis_filters.sql` appliquée. Corps normalisé de la famille `get_basket_analysis` égal au DEV testé ; ancienne signature supprimée ; exécution anon refusée, authenticated et service_role autorisées | Aucun test avec création de commande, paiement ou autre écriture métier en production |
| Résultat SQL | Période fixe du 14 au 20 novembre : 926 paires avant/après, empreinte identique `b1761f4639d6eb5b4774cc2d6c585bd8`. Lecture sous contexte propriétaire transactionnel, puis ROLLBACK | Cette preuve sans filtre ne vaut pas authentification UI ; filtres et droits couverts par les tests DEV |
| BO servi | Promotion du même déploiement, sans reconstruction ; alias `backoffice.the-breakery.com` associé. Les 383 fichiers publics correspondent au manifeste ; référence production seule, nouvel appel Basket présent, ancien absent | Les cinq fichiers non publics du manifeste ne sont pas déclarés relus par HTTP |
| Navigateur et exports | Recette locale sur données simulées en clair/sombre, 1024 et 1280 px, filtres et recherche ; CSV téléchargé et relu. Données PDF alignées sur les lignes visibles et vérifiées en tests | Pilote navigateur indisponible malgré récupération : aucune recette connectée de ce BO. Aucun PDF final ouvert ; son en-tête ne mentionne toujours pas les filtres |

Manifeste SHA-256 :
`74f5ba48a600ca0a8273acba8026f58979e2ffe1e742bd9a4439ea090b68d301`.
Preuves privées du worktree `C:/Dev/breakery-reports-basket`, sous
`.release-manifests/basket-analysis/` : `stage-production-proof.json`,
`prod-sql-proof.json`, `prod-sql-tool-response.json`, `served-production.json`,
`staged-release/release-manifest.json`, `master-pgtap-summary.json` et
`bo-report-extraction.json`. Elles ne sont pas transportées par un clone.

Retour : l'ancien BO appelle une signature supprimée ; une simple réaffectation
d'alias n'est pas un retour compatible. Les corps précédents sont conservés en
preuve privée ; toute reprise du contrat exige une migration relue et un BO
compatible. Le graphique Basket reste dans `S3-23` ; les ventes du jour restent
en attente de l'arbitrage métier indiqué au master plan.

## Complément du 20 novembre 2026, 22 h 43 — stock B2B au retrait en production (`S1-15`)

Relevés du 20 novembre, 22 h 38 à 22 h 43 UTC+8. Observés directement.
Source applicative : `c51737cf7bc440db5253d02f7b25d40eb89a708c`, fusion de
la PR #753 ; aucune installation POS nécessaire. Décision :
[ADR-044](../adr/044-stock-b2b-au-retrait.md).

| Surface | Observation | Limite |
|---|---|---|
| Candidat final | CI push `44750342179` réussie : BO complet, 397 fichiers et 2 599 tests réussis, un test/fichier ignoré préexistant ; POS 286 fichiers et 1 569 tests réussis. pgTAP manuel `44750356869` réussi : 388 fichiers, 52 reports tous relancés seuls avec succès, aucune assertion ignorée détectée | La voie shared ignore 49 fichiers / 258 tests du package live ; elle ne prouve pas leur exécution |
| Préparation BO | Workflow protégé `44754730840`, mode `stage_only`, réussi ; approbation par le mécanisme Production du compte `guichduh33-arch`, validation technique de l'agent dans le mandat. Déploiement `dpl_HaKB7Q4BJp69YMSnA5zcbgLSTAbW` READY, domaine encore sur l'ancien `536d0e7c` avant migration | Ce contrôle technique n'est pas présenté comme un nouvel accord personnel de Mamat |
| Production V3 | Cible `yjhhhmjgsmyzyymvixot`, zéro native non retirée et zéro caisse ouverte. Anciens appels gelés, transactions antérieures drainées, huit migrations appliquées en une transaction. Résultat : 85 natives marquées, 237 groupes de consommation conservés, zéro import marqué ; anciennes fonctions retirées, cinq fonctions finales avec droits anon refusés | Aucune reprise des quantités historiques ; les 192 imports financiers restent exclus |
| Intégrité DB | Les 18 ensembles d'invariants sont identiques avant/après : quantités, coûts, vitrine, ledgers, écritures et lignes comptables, encours, règlements, allocations, imports et champs B2B. Les cinq RPC et la garde des marqueurs ont leurs corps conformes aux sources | Le coût d'annulation courant est préservé ; pas de reconstitution des anciens drapeaux de suivi |
| BO servi | Promotion du même déploiement, sans reconstruction. Les deux domaines personnalisés sont associés ; les 383 fichiers publics correspondent au manifeste. Référence Supabase de production seule, cinq appels B2B attendus présents, anciens appels absents | Les cinq fichiers non publics du manifeste ne sont pas déclarés comme relus par HTTP |
| Navigateur connecté | Bundle chargé `/assets/index-CCRsoZa8.js` ; warning de manque observé avec bouton de création actif. Formulaire fermé par Cancel, sans soumission ; liste inchangée à 277 commandes | Refus et déduction au retrait prouvés par pgTAP DEV ; aucun retrait réel, paiement de test ou retrait simultané à deux sessions en production |

Manifeste SHA-256 :
`1f735d383ff8ef158f72933f0eab8650005421bf0249a7a192d8b063ceee8e43`.
Paquet SQL atomique SHA-256 :
`72341ede009636ce0a5d5710b185cc7e4eef5d7ddcbeda147b0c560ba525e156`.
Les preuves privées du worktree sont dans `.release-manifests/s1-15/` :
`production-cutover-execution-c517.json`, `stage-proof-c517.json`,
`served-c517.json`, `ui-production-c517.json`, les rapports `master-c517/`
et les avis Supabase avant/après. Elles ne sont pas transportées par un clone.
La capture de l'avertissement reste hors Git avec les visualisations du poste.

Avis Supabase du lot : les nouvelles fonctions SECURITY DEFINER accessibles
aux comptes authentifiés sont intentionnelles, sous leurs gates ; aucune
nouvelle exécution anon. Un [avis INFO de clé étrangère sans index couvrant](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys)
concerne le produit de l'instantané. Les opérations du lot recherchent par
commande et utilisent la clé primaire ; aucun benchmark de volumétrie ni
optimisation indépendante n'est déclaré livré.

Retour : les anciennes fonctions ont été supprimées. Un ancien BO ne suffit
pas à revenir au contrat précédent ; conserver les mouvements et corriger en
avant selon l'ADR. Le prérequis de sauvegarde et de restauration éprouvée reste
entier pour une éventuelle reprise de masse. Ni PITR, ni copie hors site, ni
restauration n'ont été activés ou certifiés par cette livraison.

## Complément du 20 novembre 2026 — stock B2B au retrait, vérification DEV

Relevé en UTC+8, branche `feat/s1-15-b2b-stock-pickup`, base Git `d2266ed3`.
Ce complément ne constate aucune livraison en production du lot.

| Surface | Observation | Limite |
|---|---|---|
| Production V3, lecture seule | 85 commandes natives toutes retirées ; 192 imports financiers sans mouvement de vente, répartis entre septembre et octobre. Mamat confirme que l'absence de mouvement de ces imports est normale | Un solde à payer ne prouve pas une absence de retrait ; refaire ce relevé avant bascule |
| DEV V3 | Migrations `20261120000040` à `20261120000047` appliquées sur `ikcyvlovptebroadgtvd` : consommation au retrait, disponibilité informative, instantané des sorties et annulation selon le suivi courant | Aucune réinjection de stock en production ; préflight bloquant si une native non retirée apparaît |
| pgTAP DEV | Relevé à 21 h 12 : 17 fichiers, 20 transactions annulées, 218 assertions réussies, zéro ignorée. Couvre 13 anciennes suites adaptées et quatre nouvelles | Les fichiers `antifraud_owner_visibility`, `b2b_foundation`, `b2b_settlement` et `recipe_reversal_compatibility` attendent la CI ; retraits simultanés non exercés |
| Types | Régénération MCP fraîche, puis projection AST reproductible sur les seuls objets B2B du lot ; types hors périmètre conservés depuis la base Git | Ce fichier représente `master` plus le lot, pas la parité globale avec DEV. La dérive indépendante de la famille `hold_fired_order` n'est ni livrée ni corrigée ici ; l'ancienne version appelée par le POS existe en production |
| Helpers de vente et de restitution | Corps relus sur DEV et production : empreintes normalisées égales ; compteur modifié uniquement si le produit est suivi au moment du geste, indépendance B2B/vitrine conservée | Coût d'annulation toujours courant ; l'instantané initial des natives livrées ne reconstitue pas leurs anciens drapeaux de suivi |

Décision et limites : [ADR-044](../adr/044-stock-b2b-au-retrait.md).
Les preuves privées sont dans `.release-manifests/s1-15/` du worktree du lot :
`dev-regressions-final.json`, `types-projection-proof.json`,
`project-types-s1-15.cjs` et les définitions live. Elles ne sont pas transportées
par un clone. La projection des types n'a changé aucun corps hors B2B.

La production devra appliquer atomiquement le changement de contrat après
préparation du BO, puis basculer celui-ci. Le préflight refuse une reprise de
quantités non examinée ; les imports financiers restent exclus. Aucun retour
automatique vers les anciennes fonctions n'est réputé compatible avec les
commandes créées après bascule.

## Complément du 20 novembre 2026, 12 h 40 — achats par article (`S3-20`), arrondi de production (`S3-09`), annulation de réception (`S3-05`) et back-office `b0ed05d6`

Relevé du 20 novembre 2026 entre 12 h 29 et 12 h 40, UTC+8. Observé directement.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `b0ed05d6` | Fusion de #750 (après #749, qui porte aussi `S3-09`). `ci.yml` run `44667117665` réussi ; pgTAP PR run `44668700416` réussi | pgTAP tourne sur la base de dev |
| Backend production, avant | Étapes additives déjà présentes, appliquées entre 11 h 35 et 11 h 38 : `s3_09_production_rounding_step_additive`, `s3_20_purchase_items_by_article_additive`, `s3_05_cancel_goods_receipt_additive_part1_columns`, `s3_05_cancel_goods_receipt_additive_part2_function`. Empreintes `md5(prosrc)` égales au dev pour `cancel_goods_receipt_v1`, `get_production_suggestions_v5`, `get_purchase_item_lines_v1`, `get_purchase_items_v2`, `set_production_rounding_step_v1` ; aucune exécutable par `anon`, toutes par `authenticated` | Auteur de l'étape additive non retrouvé ; colonnes de la partie 1 non relues |
| Back-office | `production-backoffice.yml`, run `44675245835`, réussi après l'approbation de l'environnement Production par le compte `guichduh33-arch` (Mamat) ; déploiement `dpl_HaDxTigSfy5quMKTQkKrJs4jt4Xo` sur `b0ed05d6`, associé à `backoffice.the-breakery.com`. Code servi relu (326 fichiers) : référence de production seule ; appelle les cinq fonctions neuves, jamais `get_production_suggestions_v4` ni `get_purchase_items_v1` | Lecture des fichiers servis, pas d'un parcours à l'écran |
| Backend production, retrait | Avant : aucune autre fonction ne cite les deux anciennes versions ; ni la caisse `e7c43cfd`, ni les Edge Functions. `s3_09_s3_20_drop_previous_versions` : `DROP` de `get_production_suggestions_v4` et `get_purchase_items_v1`, les deux `DROP` de `20261120000010` et `20261120000020`. Après : seules `get_production_suggestions_v5` et `get_purchase_items_v2` restent | — |
| POS | Aucun changement de la caisse depuis `e7c43cfd` ; rien à installer | — |

Toujours non appliqués : les retraits `20261119000003` et `20261119000006`
du complément ci-dessous, pour les mêmes raisons.

Retour : le back-office `e7c43cfd` appelle les deux fonctions supprimées et n'est
plus un recours pour les écrans des suggestions de production et des achats par
article.

## Complément du 20 novembre 2026, 1 h 30 — rapprochement groupé (#745), annulation de clôture (`S3-03`) et caisse `e7c43cfd`

Relevé du 20 novembre 2026 entre 0 h 10 et 1 h 30, UTC+8. Observé directement.
Boutique fermée : aucune session de caisse ouverte, dernière commande le
19 novembre à 17 h 58.

| Surface | Observation | Limite |
|---|---|---|
| Backend production, avant | Dernière migration `20261119170112`. Déjà présents (relevé sans trace de session) : `open_shift_v1`, `close_shift_v15`, `get_pos_sessions_report_v5`, `get_shift_close_preview_v2`, `_guard_frozen_shift_totals_v1`. Absents : `_reverse_shift_journal_entry_v1`, `undo_shift_close_v2`, `bank_reconciliation_post_v6`, `bank_reconciliation_clearing_days_v1`. Les fonctions d'aide du rapprochement ont le même corps qu'en dev | Auteur et heure de l'application partielle de #743 non retrouvés |
| Preuves du SHA `e7c43cfd` | Fusion de #745. `ci.yml` run `44560373860` réussi ; pgTAP lancé à la main, run `44562903552`, réussi (`pgtap` et `db-gate`) | pgTAP tourne sur la base de dev |
| Backend production, étape additive | `bank_reconciliation_grouped_fees_additive` (`20261119000010` sans le `DROP`) puis `s3_03_undo_shift_close_v2_additive` (`_reverse_shift_journal_entry_v1` de `20261119000005`, sans `undo_shift_close_v1` ; `20261119000008` sans son `DROP`). Empreintes `md5(prosrc)` égales au dev pour les quatre fonctions ; aucune exécutable par `anon` ; `_reverse_shift_journal_entry_v1` non exécutable par `authenticated` | — |
| Back-office | `production-backoffice.yml`, run `44568258255`, réussi après l'approbation de Mamat ; déploiement `dpl_HVnw2kQ1coVS76jm6qTWkNrEV5j8` sur `e7c43cfd`. Code servi par `backoffice.the-breakery.com` relu (301 fichiers) : référence de production seule, appelle `bank_reconciliation_post_v6` et `bank_reconciliation_clearing_days_v1`, jamais `bank_reconciliation_post_v5` | Lecture des fichiers servis, pas d'un parcours à l'écran |
| Backend production, retrait | `bank_reconciliation_grouped_fees_drop_post_v5` : `bank_reconciliation_post_v5` supprimée après la bascule du back-office | — |
| Paquet caisse | `package-shop-release.yml`, run `44568270215`, approuvé par Mamat ; artefact `shop-release-e7c43cfd814b535a8bcc35e5e441f585da052e2f-1`, SHA-256 de l'archive `851250f167f5fcae68a4c0a464e55d50334e60f150ca5101a2f82ea5d3ae5800` égal au fichier `.sha256`. `release.json` : SHA `e7c43cfd`, projet de production, preuves CI et pgTAP ci-dessus. Bundle : référence de production seule ; appelle `open_shift_v1`, `close_shift_v15`, `get_shift_close_preview_v2`, `undo_shift_close_v2`. Les 55 fonctions versionnées qu'il appelle existent en production | Liste extraite du bundle par motif de nom, pas par exécution |
| POS production, installation | Archive envoyée en deux parts par la console de supervision, recollée dans `C:\BreakeryV3\updates-e7c43cfd` ; empreinte égale au `.sha256`. `shop-update.json` repris de la livraison `6854931a`, empreintes du Node, du lanceur et de la configuration externe relues sur le poste, release précédente `6854931a`. Installateur lancé vers 1 h 18 ; sortie `SHOP_RELEASE_VERIFIED e7c43cfd814b535a8bcc35e5e441f585da052e2f`, code 0 | — |
| POS production, après | Sur le poste, à 1 h 24 : `https://pos.the-breakery.com/health` et `:3001/health` rendent `e7c43cfd` ; la page servie sur 3001 charge `index-BvR7I9Te.js`, fichier du paquet | Écran de la caisse, écran client et KDS non rechargés sous observation ; aucune vente, aucune impression, aucune ouverture de session constatée |
| Caisse, rechargement | Vers 1 h 33, par le bureau à distance de la console de supervision : page de caisse en plein écran sur l'écran de saisie du PIN, aucun utilisateur connecté ; touche F5 envoyée, la page revient sur le même écran. Le pont affiche `POS SPA: C:\BreakeryV3\releases\e7c43cfd…\apps\pos\dist`. L'écran client indique la perte de liaison avec la caisse et attend d'être rouvert depuis le menu de la caisse. Vers 1 h 40, un utilisateur s'est connecté par PIN : la grille des produits s'affiche, le bandeau indique « No shift · Open », l'écran client est de nouveau relié. Aucune session ouverte en production à ce moment (dernière : 19 novembre, 14 h 37 – 18 h 32, clôturée) | Bundle chargé par le navigateur non lu : le rechargement est constaté à l'écran, pas prouvé par le nom du fichier |
| Tablettes | Non mises à jour : elles portent l'APK 1.23 (bundle `6854931a`), qui ouvre une session par insertion directe et clôture par `close_shift_v14` | — |

Non appliqué : les retraits `20261119000003_s3_01_revoke_direct_session_insert`
et `20261119000006_s3_02_retire_close_shift_v14`. Ils bloqueraient la page de
caisse déjà chargée tant qu'elle n'est pas rechargée, et les tablettes en 1.23.
Les appliquer après le rechargement de la caisse et l'installation d'une APK
tirée du paquet `e7c43cfd`.

Retour : le lanceur sauvegardé `start.cjs.rollback-e7c43cfd…` et la release
`6854931a` restent sur le poste ; `6854931a` appelle `close_shift_v14`, encore
présente. Le back-office précédent `9be05a02` appelle `bank_reconciliation_post_v5`,
supprimée : il n'est plus un recours pour l'écran de rapprochement. Pour la
livraison suivante, la release précédente devient
`e7c43cfd814b535a8bcc35e5e441f585da052e2f` et l'empreinte du lanceur a changé.

## Complément du 19 novembre 2026, 0 h 15 — retrait des lots (`S2-01`, `S2-02`, `S2-08`), audit de suppression de promotion (`S3-12`) et back-office `47ac4756`

Relevé du 18 novembre 2026 à 23 h 15 au 19 novembre 2026 à 0 h 15, UTC+8.
Observé directement. Boutique fermée : aucune session de caisse ouverte,
dernière commande à 18 h 03.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `47ac4756` | Fusion de #739 (après #738). `ci.yml` run `44320527684` réussi ; pgTAP lancé à la main, run `44333947398`, réussi (`pgtap` et `db-gate`) | pgTAP tourne sur la base de dev |
| Backend production, avant | Dernière migration `20261118194839` ; ni `20261118000006` ni `20261118000007`. Les cinq fonctions remplacées portent les marqueurs du dev (même lignée) ; seules `record_production_v10` et `receive_purchase_order_v6` appellent les fonctions de lots retirées. Aucun appel dans le code des applications, des Edge Functions ni des types | — |
| Back-office, préparation | `production-backoffice.yml` en `stage_only`, run `44338988561`, réussi après l'approbation de l'environnement Production par Mamat ; déploiement `dpl_5exWss8amH6NHep5ydk6Uj2W1oEA` READY, sans alias ; empreinte de l'artefact du manifeste `93bee28c5d0236046e0c1a2e4a58ff37f83ec7de778ae6bed14eff644e9c45b9`. Le domaine servait encore `a2d3a285` (`dpl_5SE8NAvj5JpDDo21aN5t6M6A61yy`) | — |
| Backend production, étape additive | Entre 0 h 03 et 0 h 06, `apply_migration` des sections 1 à 5 de `20261118000006_s2_01_retire_stock_lots.sql`, sans les trois `DROP` des anciennes versions. Empreintes `pg_get_functiondef` égales au dev pour `record_stock_movement_v2`, `stock_private.record_production_v10`, `receive_purchase_order_v7`, `revert_production_v5`, `get_product_dashboard_v9` ; les trois versions neuves exécutables par `authenticated`, pas par `anon` | — |
| Back-office, bascule | Promotion de `dpl_5exWss8amH6NHep5ydk6Uj2W1oEA` par l'API Vercel ; `backoffice.the-breakery.com` lui est associé. Code servi relu (299 fichiers) : il vise la production, jamais le dev ni la V2 ; il appelle `receive_purchase_order_v7`, `get_product_dashboard_v9`, `revert_production_v5`, aucune ancienne version ni fonction retirée | Lecture des fichiers servis, pas d'un parcours à l'écran |
| Backend production, retrait | `apply_migration` de `20261118000007_s3_12_audit_promotion_hard_delete.sql`. Le premier essai du retrait a échoué en entier : la publication `supabase_realtime` y publie `business_config` avec une **liste de colonnes** (le dev publie la table entière). Le retrait appliqué ensuite retire la table de la publication, supprime la colonne et la remet avec la même liste moins `production_yield_variance_threshold_pct` | Écart non traité : la liste de production omet `kot_copies_waiter`, que le dev publie |
| Backend production, après | Aucune des neuf fonctions retirées ni la colonne ; publication de `business_config` sur 42 colonnes ; déclencheur `audit_promotion_hard_delete` présent ; 41 lots dans `stock_lots` et 15 614 mouvements, comme avant ; aucune tâche planifiée de lots. Sous l'identité simulée d'un `SUPER_ADMIN`, `get_product_dashboard_v9` répond, transaction annulée | Identité simulée par `request.jwt.claims` |
| POS | Non installé : la caisse reste sur `6854931a`, qui n'appelle aucun objet retiré. Le lot caisse de #738 (`S3-04`, `S3-13`, `S3-17`) attend un paquet et une installation | — |

Retour : le back-office `a2d3a285` appelle des fonctions supprimées et n'est plus
un recours. Les fonctions retirées se recréent seulement par une nouvelle
migration, depuis leur corps dans l'historique Git ; la valeur de la colonne de
seuil n'a pas été relevée avant sa suppression.

## Complément du 18 novembre 2026, 19 h 50 — partitions du journal du POS (`S1-16`) et lectures `S1-08`, paquets 2 et 3

Relevé du 18 novembre 2026, UTC+8. Observé directement sur la production V3.

| Surface | Observation | Limite |
|---|---|---|
| `S1-08`, étape additive | Vers 8 h 30, `apply_migration` du bloc additif (`s1_08_stock_and_statements_reads_additive`) : 29 versions neuves des lectures de stock et d'états financiers, attributs et droits égaux au dev, gardes non exécutables par `anon`. `generate-pdf` redéployée (version 9) | — |
| `S1-08`, back-office | `5665eeb9` (fusion de #727) publié après l'approbation de l'environnement Production par Mamat. Code servi relu : 26 des 29 versions neuves appelées, les 3 autres sans appel direct depuis le BO ; aucune ancienne version ; il vise la production, jamais le dev | Lecture des fichiers servis, pas d'un parcours à l'écran |
| `S1-08`, retrait | `apply_migration` du texte de `20261118000002_s1_08_drop_owner_only_reads.sql`, en production puis en dev. Après : aucune ancienne version ; sous l'identité simulée d'un `SUPER_ADMIN`, le bilan et les compteurs de stock répondent | Identité simulée par `request.jwt.claims` |
| `S1-16`, avant | 19 h 47 : dernière commande à 18 h 03, aucune session de caisse ouverte. 23 908 lignes dans `pos_events`, toutes dans `pos_events_default`. Huit événements d'une tablette entre 19 h 28 et 19 h 29 (articles ajoutés puis retirés, aucune commande) | — |
| `S1-16`, migrations | `apply_migration` du texte de `20261118000003_s1_16_pos_events_partitions.sql`, puis de `20261118000004_s1_16_partition_pin_policy.sql` (PR #727, `5665eeb9`) | — |
| `S1-16`, après | 23 908 lignes : 920 dans `pos_events_2026_10`, 22 988 dans `pos_events_2026_11`, 0 dans la partition par défaut. Partitions de 2026-07 à 2027-02 et défaut : RLS active, règle `pin_session_required`, aucune lecture pour `anon` ni `authenticated`, déclencheurs `pos_events_no_update` et `pos_events_no_delete`. `create_pos_events_partition_v2` seule, non exécutable par `anon` ni `authenticated` ; tâche `pos-events-partitions-ahead` (`0 3 20 * *`) sur la v2 ; aucune table `pos_events_default_s116` restante | Aucune écriture de caisse observée après la migration |

Retour : aucun geste simple ne remet le journal dans une seule partition par
défaut, et ce retour n'est pas utile ; les lignes sont intactes. Les anciennes
lectures `S1-08` sont supprimées : leur retour exigerait une nouvelle migration.

## Complément du 18 novembre 2026, 19 h 25 — paquet caisse et APK 1.23 sur `6854931a`, installés

Relevé du 18 novembre 2026 entre 17 h et 19 h 25, UTC+8. Observé directement.
Boutique fermée à l'installation : aucune session de caisse ouverte, aucune
commande ouverte du jour, dernière commande à 18 h 03.

| Surface | Observation | Limite |
|---|---|---|
| POS production, avant | `https://pos.the-breakery.com:3001/health` rend `f46a4eeb` (vers 17 h 30) ; 443 répond 403 hors du poste | — |
| Compatibilité | Les 54 fonctions SQL appelées par le POS de `6854931a` existent en production, dont `close_shift_v14` ; les 13 Edge Functions qu'il appelle sont actives. `close_shift_v13` et `close_shift_v10` y sont des enveloppes vers `close_shift_v14` ; `close_shift_v12` existe encore sans la garde des commandes impayées, sans appelant dans `master` | Lecture du schéma, pas d'appel exécuté |
| Preuves du SHA `6854931a` | Fusion de #733. `ci.yml` run `44282889463` réussi ; pgTAP lancé à la main, run `44283595879`, réussi (`pgtap` et `db-gate`) | pgTAP tourne sur la base de dev |
| Paquet caisse | `package-shop-release.yml`, run `44287258563`, approuvé par Mamat ; artefact `shop-release-6854931afe98444d138381288121484a923f8533-1`, SHA-256 de l'archive `70a69558c770ad60db6384e2936bfa318ce7a551c7a0c9645df37ba3490d7965` égal au fichier `.sha256`. `release.json` : SHA `6854931a`, projet de production. Bundle : référence de production seule, ni dev ni V2 ; `close_shift_v14` présent, `close_shift_v13` absent ; le mode `background` de la synchronisation présent | — |
| POS production, installation | Archive envoyée en deux parts par la console de supervision, recollée sur le poste dans `C:\BreakeryV3\updates-6854931a` ; empreinte égale au `.sha256`. `shop-update.json` (version 2) produit sur le poste par un script qui relit les empreintes du Node, du lanceur et de la configuration externe et vérifie que le lanceur nomme `f46a4eeb`. Installateur du paquet lancé vers 19 h 15 ; sortie `SHOP_RELEASE_VERIFIED 6854931afe98444d138381288121484a923f8533` | — |
| POS production, après | Sur le poste, `https://pos.the-breakery.com/health` et `:3001/health` rendent `6854931a` (19 h 18). Depuis le LAN, la page servie sur 3001 charge `index-B4q0kfzo.js`, fichier du paquet | Rechargement de la caisse, de l'écran client et du KDS non vu ; aucune impression, aucune vente constatées. Vers 19 h 23, une commande de listage destinée au terminal a été tapée par erreur dans la vue « Bureau » de la caisse, ouverte entre-temps par un autre observateur : l'écran montrait la page des rapports, sans champ de saisie, et rien n'y a paru modifié |
| Tablettes, APK 1.23 | Fabriquée sur le poste de développement : `com.thebreakery.pos`, version 1.23 (code 24), SHA-256 `e98dbf582b2e61b80d41eacf7ff91ee192fec4d56cdd98fd1d710bad97a14fda`. Les 88 fichiers de `assets/public/assets` sont identiques au bundle du paquet ci-dessus, repris de l'archive sans reconstruction. Certificat `100d48b8…`, égal à celui de l'APK 1.21. Conservée hors Git sous `.release-manifests/tablet-apk-1.23-20261118/` | — |
| CS30, APK 1.23 | `adb install -r` à 19 h 18 sur `A59T11BGT3A01119`, qui portait la 1.22 (code 23). Après : 1.23 (code 24), fichier installé de même SHA-256, date de première installation inchangée (2026-10-08) | Application non ouverte, aucune commande essayée |
| Galaxy Tab A8, APK 1.23 | `adb install -r` à 19 h 22 sur `R9RT200NJHB` (SM-X205), qui portait la 1.22 (code 23). Après : 1.23 (code 24), fichier installé de même SHA-256, date de première installation inchangée (2026-08-22) | Idem. Tout autre appareil Android reste non mis à jour |

Retour : le lanceur sauvegardé `start.cjs.rollback-6854931a…` et la release
`f46a4eeb` restent sur le poste ; `f46a4eeb` appelle `close_shift_v13`, encore
présente en production comme enveloppe. Pour la livraison suivante : la release
précédente devient `6854931afe98444d138381288121484a923f8533`, et l'empreinte du
lanceur a changé. Le retour d'une tablette à la 1.22 exigerait une
désinstallation, donc la perte de ses données.

## Complément du 18 novembre 2026, 11 h — retrait des objets abandonnés (`S2-03`, `S2-04`, `S2-05`, `S2-09`)

Relevé du 18 novembre 2026 vers 11 h, UTC+8. Observé directement. Boutique
ouverte : la migration ne touche aucune table de vente ni de stock en écriture.

| Surface | Observation | Limite |
|---|---|---|
| Backend production, avant | `stock_reservations` et `production_schedules` à 0 ligne ; `mv_sales_daily` et `mv_pl_monthly` non peuplées ; aucune tâche planifiée de ces objets ; les 3 permissions `audit_log.read`, `users.view_audit`, `settings.kiosk.manage` détenues par `SUPER_ADMIN` seul, sans dérogation ; 163 permissions ; aucune règle ni fonction ne cite ces codes ; seule dépendance des tables : la vue `v_product_available_stock` | — |
| Back-office servi, avant | Le code servi n'appelle aucun objet retiré ; il vise la production, pas le dev | Lecture des fichiers servis, pas d'un parcours à l'écran |
| Backend production, migration | Essai en transaction annulée, puis `apply_migration` du texte de `20261118000005_s2_retire_abandoned_objects.sql` (PR #729, fusionnée sur `a2d3a285` après une CI et un pgTAP verts) | — |
| Backend production, après | 160 permissions ; aucune des 5 relations ni des 9 fonctions retirées ; `mv_stock_variance` et `refresh_mv_stock_variance` présentes ; les deux valeurs `reservation_*` de `movement_type` présentes ; registre du stock intact (15 327 mouvements) | — |
| Back-office | `a2d3a285` publié (run `44233470065`, réussi à 12 h 53 après l'approbation de l'environnement Production). Code servi relu ensuite : les nouveaux textes des réglages e-mail sont présents ; il vise la production, jamais le dev ; aucun appel aux objets retirés ; `reservation_hold` et `reservation_release` restent seulement comme libellés de valeurs d'enum conservées | Lecture des fichiers servis, pas d'un parcours à l'écran |

Retour : aucun geste ne rend les objets supprimés ; ils étaient vides et sans
appelant. Les trois permissions se recréent par leur ligne d'origine de
`supabase/seed.sql` (historique Git) et une attribution à `SUPER_ADMIN`.

## Complément du 18 novembre 2026, 1 h 30 — visibilité confidentielle par permission (`S1-08`, paquet 1)

Relevé du 18 novembre 2026 entre 1 h 25 et 1 h 40, UTC+8. Observé directement.
Boutique fermée : aucune session de caisse ouverte, dernière commande le 17 à
17 h 40.

| Surface | Observation | Limite |
|---|---|---|
| Backend production, avant | Les neuf règles visées et les fonctions `has_permission`, `can_view_stock_v1`, `can_view_business_day_v2` égales au dev d'avant la migration. `SUPER_ADMIN` (2 comptes actifs) détient `reports.inventory.read` et `reports.audit.read` ; aucun autre rôle ni aucune dérogation individuelle | — |
| Backend production, migration | `apply_migration` du texte de `20261117000005_s1_08_visibility_permissions_and_policies.sql` (PR #725, fusionnée sur `9347514b` après un pgTAP vert) | — |
| Backend production, après | Permission `reports.statements.read` au catalogue, détenue par `SUPER_ADMIN` seul. `can_view_stock_v2` et `can_view_statements_v1` présentes, corps égaux au dev, non exécutables par `anon`. Les huit règles restrictives et la règle `admin_read` d'`audit_logs` lisent une permission dans un `(SELECT …)` | — |
| Backend production, identités | Lecture seule, identité simulée par `request.jwt.claims` : propriétaire → stock et états financiers visibles ; compte ADMIN → ni stock, ni états financiers, ni journaux | Fonctions d'aide appelées directement, sans session PIN : les tables elles-mêmes n'ont pas été lues sous ces identités |
| Back-office et caisse | Aucune publication : aucun écran ne change dans ce paquet | — |

Retour, relevé sur la production avant la migration : remettre par
`ALTER POLICY … USING (…)` les expressions précédentes rétablit l'état d'avant.

- `stock_movements.confidentiality_stock_movements`,
  `display_movements.confidentiality_display_movements`,
  `audit_logs.confidentiality_audit_logs`,
  `notification_outbox.confidentiality_notifications` :
  `can_view_business_day_v2((created_at)::date)`.
- `pos_events.confidentiality_pos_events` :
  `can_view_business_day_v2((occurred_at)::date)`.
- `display_stock.confidentiality_display_stock` :
  `can_view_business_day_v2(CURRENT_DATE)`.
- `inventory_count_items.count_items_owner_only` : `is_business_owner_v1()`.
- `z_reports.confidentiality_zreports` : `EXISTS (SELECT 1 FROM pos_sessions s
  WHERE s.id = z_reports.shift_id AND can_view_business_day_v2((s.opened_at)::date))`.
- `audit_logs.admin_read` : `get_current_role() = ANY (ARRAY['SUPER_ADMIN','ADMIN'])`.

Les deux fonctions neuves et la permission peuvent rester : elles n'ouvrent
rien seules.

## Complément du 17 novembre 2026, 23 h 15 — inventaire `S1-10`, charte de comptes, bilan v5 et retrait

Relevé du 17 novembre 2026 entre 22 h 00 et 23 h 15, UTC+8. Observé directement,
sauf mention contraire. Boutique fermée au moment du retrait : aucune session de
caisse ouverte, aucun inventaire en cours, dernière commande à 17 h 40.

| Surface | Observation | Limite |
|---|---|---|
| Backend production, migrations | Présentes dans l'historique de la base de production : `finalize_opname_v7_absolute`, `coa_company_chart`, `balance_sheet_v5_fixed_assets` (PR #719 et #722), et quatre migrations de factures du même jour | Gestes d'application **non observés** par ce relevé : seule leur présence est lue |
| Backend production, fonctions | `finalize_opname_v7` et `get_balance_sheet_v5` présentes, corps égaux au dev (`md5` du source sans retour chariot). Aucune fonction SQL ne nomme `finalize_opname_v6` ni `get_balance_sheet_v4` | — |
| Back-office production | Run « Publish Backoffice Production » `44080901277` sur `60c20d79`, réussi, de 20 h 12 à 20 h 40 (lu sur GitHub). Bundle servi par `backoffice.the-breakery.com` relu en entier (324 fichiers JS) : `finalize_opname_v7` et `get_balance_sheet_v5` présents ; `finalize_opname_v6`, `get_balance_sheet_v4` et la référence dev absents ; la référence de production présente. Fichier d'entrée inchangé entre 22 h et 23 h 15 | Lecture du bundle, pas un parcours d'écran : aucun inventaire finalisé, aucun bilan ouvert |
| Backend production, retrait | À 23 h 15, `apply_migration` du texte de `20261117000004_drop_finalize_opname_v6_balance_sheet_v4.sql` (PR #723, fusionnée sur `a3039af7` après un pgTAP vert). Après : seules `finalize_opname_v7(uuid,uuid)` et `get_balance_sheet_v5(date)` restent dans ces deux familles | — |
| Dev | Même retrait appliqué avant l'ouverture de la PR #723 | — |
| POS production | Non relevé ce soir. La PR #720 (`S2-13`, fichiers orphelins) touche du code du POS : elle ne change aucun appel, et la caisse n'a pas été réinstallée | — |

Retour : recréer `finalize_opname_v6` ou `get_balance_sheet_v4` à partir de leur
migration d'origine n'est utile qu'avec un back-office antérieur à `60c20d79` ;
le back-office publié n'appelle plus ces versions.

## Complément du 15 novembre 2026, 21 h 40 — motifs de perte `S1-18`, caisse installée et retrait

Relevé du 15 novembre 2026 entre 21 h 20 et 21 h 40, UTC+8. Observé directement,
sauf mention contraire. Boutique fermée : aucune session de caisse ouverte,
dernière commande à 18 h 01.

| Surface | Observation | Limite |
|---|---|---|
| POS production, avant | Les deux origines servaient `a35fd5f5` ; tâche « Breakery V3 Production » en marche | — |
| POS production, installation | Paquet `shop-release-f46a4eeb4712dd5e1f5f858de96a8bd138764942-1` installé à 21 h 36 par l'installateur du paquet, lancé depuis le terminal de la console de supervision du poste. Empreinte de l'archive sur le poste égale à celle du workflow. Sortie : `SHOP_RELEASE_VERIFIED f46a4eeb4712dd5e1f5f858de96a8bd138764942` | Premier passage réel de cet installateur en boutique. L'archive a voyagé en deux parts, recollées sur le poste |
| POS production, après | `https://pos.the-breakery.com/health` et `https://pos.the-breakery.com:3001/health` rendent `f46a4eeb` ; tâche en marche. Les fichiers installés nomment la référence Supabase de production, `waste_display_stock_v5` et `submit_display_day_closing_v2` ; ils ne nomment ni `waste_display_stock_v4`, ni `submit_display_day_closing_v1`, ni la référence de dev | Lecture des fichiers installés, pas un parcours d'écran |
| POS production, écrans | Rechargement de la caisse, de l'écran client et des tablettes **rapporté par Mamat**, non vu | Aucune impression, aucune vente et aucune perte constatées après l'installation |
| Tablettes | L'application Android embarque son propre bundle : la version 1.21 du 2026-11-09 n'est **pas** mise à jour par ce paquet. Son bundle nomme encore les anciennes fonctions de perte de vitrine et de comptage du jour | Version réellement installée sur les tablettes non relevée ; accès du profil serveur à ces écrans non vérifié. Une perte de vitrine ou un comptage du jour saisi depuis une tablette non mise à jour échouerait |
| Tablettes, APK 1.22 | Fabriquée à 21 h 49 sur le poste de développement : `com.thebreakery.pos`, version 1.22 (code 23), SHA-256 `9ddf16b50da6a78c69f6e6774d77bbb47228a796be3744f0ac1315e76560d6d4`. Son bundle est celui du paquet de la caisse `f46a4eeb`, repris de l'archive du workflow sans reconstruction : il nomme la référence Supabase de production et les nouvelles fonctions, aucune ancienne. Certificat de signature égal à celui des APK relevées sur les appareils le 2026-10-08 | Aucun appareil joint par `adb` au moment de la fabrication |
| CS30, APK 1.22 | Installée à 21 h 51 par `adb install -r` sur l'appareil `A59T11BGT3A01119`, qui portait la 1.21 du 2026-11-09. Après : version 1.22 (code 23), fichier installé de même SHA-256 que l'APK fabriquée, date de première installation inchangée. L'application s'ouvre sur l'écran du PIN et reconnaît le dernier utilisateur | Aucune connexion par PIN, aucune commande, aucune impression essayées. — |
| Galaxy Tab A8, APK 1.22 | Installée à 21 h 52 par `adb install -r` sur l'appareil `R9RT200NJHB` (SM-X205), qui portait la 1.21 du 2026-11-09. Après : version 1.22 (code 23), fichier installé de même SHA-256, date de première installation inchangée. L'application s'ouvre sur l'écran du PIN et reconnaît le dernier utilisateur | Aucune commande, aucune impression essayées. Tout autre appareil Android reste **non mis à jour** tant qu'il n'est pas relevé |
| Backend production | Appelants relevés avant le retrait : seules les anciennes versions s'appelaient entre elles ; aucun appel dans les applications ni les Edge Functions de `master` à `e4ff8f85`. Les huit anciennes versions retirées à 21 h 39 : `submit_stock_declaration_v2`, `adjust_stock_v4`, `waste_stock_v4`, `waste_display_stock_v4`, `submit_display_day_closing_v1`, `get_display_day_closing_v1`, `correct_display_day_count_v1`, `stock_private.submit_day_waste_v1`. Les huit nouvelles sont présentes | Retrait par requête directe, texte des `DROP` de `20261114000006_loss_reason_closed_list.sql` |

Retour : le lanceur précédent est conservé à côté du lanceur courant, et la
release `a35fd5f5` reste dans le répertoire des releases. Un retour de la caisse
à `a35fd5f5` exigerait de recréer d'abord les huit anciennes fonctions : cette
release les appelle.

Pour la livraison suivante de la caisse : la release précédente devient
`f46a4eeb4712dd5e1f5f858de96a8bd138764942`, et l'empreinte du lanceur a changé.

## Complément du 15 novembre 2026, 15 h 30 — vente d'un produit à recette, vitrine, attente de la caisse

Relevé du 15 novembre 2026 vers 15 h 30, UTC+8. Lecture seule sur la base de
production `yjhhhmjgsmyzyymvixot`. Observé directement. Aucune écriture.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `83c5b374` : la fusion de #709 (lecture du journal d'audit) s'est ajoutée. Son back-office appelle `get_activity_logs_v4` | — |
| Backend production | Seule `get_activity_logs_v3` existe : la migration `20261115000001_activity_log_resolved_context.sql` n'y est pas appliquée. Les huit anciennes versions des fonctions de perte sont toujours présentes | Le back-office publié vient de `f46a4eeb` et appelle encore la version présente. **Toute publication ou tout paquet construit depuis `master` exige d'abord cette migration en production** |
| POS production | Paquet `shop-release-f46a4eeb4712dd5e1f5f858de96a8bd138764942-1` toujours **non installé** : le poste de la boutique est en service, Mamat a demandé d'attendre la fin du service | — |
| Vente d'un produit à recette | « Beef Cheese Croissant » et « Banh Mi Croissant » ne sont pas suivis en stock ; leur recette contient un « Croissant », suivi et vendu en vitrine. Commandes `T114112026089` (deux vendus) et `T115112026107` (un vendu) : le stock général du Croissant baisse de 2 puis de 1, avec le bœuf, la mozzarella et la béchamel ; le compteur de la vitrine du Croissant baisse des mêmes quantités, motif « POS recipe consumption (pay existing) » | Deux commandes réglées après coup. Aucune vente réglée directement n'a été relue ; les autres chemins de vente appellent le même helper de la famille `_record_sale_stock` |
| Compteurs du Croissant | Stock général 115, vitrine 279 | Écart **non expliqué**, cause non cherchée : la vitrine dépasse le stock général |

Suite : inchangée pour `S1-18` — installation du paquet de la caisse, puis
retrait des huit anciennes versions.

## Complément du 15 novembre 2026, 13 h 50 — motifs de perte `S1-18`, back-office publié

Relevé du 15 novembre 2026 entre 13 h 50 et 14 h 20, UTC+8. Observé directement.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `f46a4eeb` : la fusion de #707 (export du journal d'audit, back-office seul, sans changement de base) s'est ajoutée à celle de #706. CI de `master` et pgTAP lancé à la main verts sur ce SHA | — |
| BO production | Publication par `production-backoffice.yml`, run `43681181421`, source `f46a4eeb`, approbation de l'environnement « Production » par Mamat ; alias `backoffice.the-breakery.com` posé à 13 h 50. Un premier run, `43620957573`, a échoué au contrôle du SHA exact : `master` avait avancé entre son lancement et son approbation. Rien n'avait été publié | Aucune session ouverte sur le back-office publié : les écrans de perte n'y ont pas été vus, et aucune perte n'y a été saisie |
| BO production, artefact servi | Les fichiers servis par `backoffice.the-breakery.com` nomment la référence Supabase de production, `submit_stock_declaration_v3` et `get_display_day_closing_v2`, et ne nomment plus `submit_stock_declaration_v2` ni `get_display_day_closing_v1` | Lecture des fichiers servis, pas un parcours d'écran |
| Backend production | Inchangé depuis le relevé de 00 h 35 : nouvelles et anciennes versions présentes | Les huit anciennes versions restent en place |
| POS production | Paquet de la caisse construit à 14 h 06 par `package-shop-release.yml`, run `43683176243`, source `f46a4eeb`, artefact `shop-release-f46a4eeb4712dd5e1f5f858de96a8bd138764942-1`. **Non installé** en boutique | La caisse appelle encore les anciennes versions et envoie du texte libre |

Suite : installation du paquet de la caisse, puis retrait des huit anciennes
versions.

## Complément du 15 novembre 2026, 00 h 35 — motifs de perte `S1-18`, étape additive

Relevé du 15 novembre 2026 entre 00 h 32 et 00 h 40, UTC+8. Observé directement.
PR #706. Aucune commande, aucun paiement, aucune déclaration ni aucun mouvement
de stock n'a été créé en production.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `6d735128` (fusion de #706). CI et pgTAP de la PR verts avant fusion | — |
| Backend production, avant | 0 session de caisse ouverte, dernière commande le 14 à 17 h 34. Type `waste_reason` à six valeurs. Corps de production des fonctions remplacées égaux à ceux du dev d'avant le lot, après normalisation des retours chariot. 17 déclarations de stock, toutes des pertes de vitrine, 9 en attente | — |
| Backend production, livraison | Application **additive** : texte de `20261114000005`, puis texte de `20261114000006` **sans ses `DROP`**. Le type reçoit `expired`, `leftover`, `damaged`, `other` ; deux colonnes de motif ; huit fonctions créées, corps égaux au fichier du dépôt (md5 de `prosrc`), EXECUTE pour `authenticated` et `service_role`, `anon` sans droit ; le helper privé réservé à `postgres` | Les anciennes versions **restent en place** : `submit_stock_declaration_v2`, `adjust_stock_v4`, `waste_stock_v4`, `waste_display_stock_v4`, `submit_display_day_closing_v1`, `get_display_day_closing_v1`, `correct_display_day_count_v1`, `stock_private.submit_day_waste_v1` |
| Backend production, après | 17 déclarations, aucune ne porte de motif : aucune ligne réécrite. Les versions nouvelles de la lecture et de la correction du comptage égalent les anciennes, au motif près | Aucun appel réel n'est passé par les nouvelles fonctions au moment du relevé |
| BO et POS production | Non republiés à ce relevé : ils appellent encore les anciennes versions, qui acceptent le texte libre | La liste fermée ne s'impose en production qu'après le retrait des anciennes versions |

Suite, dans cet ordre : publication du back-office, installation du paquet de la
caisse, puis retrait des huit anciennes versions, comme le fait la migration.

Retour arrière, si nécessaire, tant qu'aucune ligne ne porte de motif : retirer
les huit nouvelles fonctions, puis les deux colonnes. Les quatre valeurs du type
restent : une valeur d'énumération ne se retire pas, et rien ne l'utilise alors.

## Complément du 14 novembre 2026, 20 h 40 — compteur des produits non suivis `S1-11`

Relevé du 14 novembre 2026 à 20 h 40, UTC+8. Observé directement. PR #703.
Aucune commande, aucun paiement ni aucun mouvement de stock n'a été créé en
production.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `708b5751`. CI et pgTAP de la PR #703 verts avant fusion ; CI de `master` verte sur ce SHA | — |
| Backend production, avant | 0 session de caisse ouverte, dernière commande à 17 h 34. Les trois helpers `_record_sale_stock_v1`, `_restore_sale_stock_v1` et `_record_cancel_waste_stock_v1` ont l'empreinte attendue par la migration (`43b76a7c…`, `41310d19…`, `59341f76…`). 47 produits non suivis à compteur non nul, dont 1 négatif | — |
| Backend production, livraison | Migration `20261114000004` appliquée, texte du dépôt. Les trois helpers sont remplacés en place : définitions égales au dev (`495f5122…`, `316bcfef…`, `9a32de1d…`), EXECUTE pour `postgres` et `service_role` seulement, `anon` et `authenticated` sans droit | — |
| Backend production, après | 47 produits non suivis à compteur non nul, dont 1 négatif : inchangé, comme décidé | Aucune vente réelle n'est passée par les nouveaux helpers au moment du relevé |
| BO et POS production | Non republiés : le lot ne change aucun fichier d'application | — |

Retour arrière, si nécessaire : recréer les trois helpers depuis leur corps
d'avant, en retirant la condition `AND COALESCE(track_inventory, true)` et en
remettant `ELSIF v_track OR v_is_b2b THEN` dans `_record_sale_stock_v1`. Les
empreintes d'avant ci-dessus servent de contrôle.

## Complément du 14 novembre 2026, fin de soirée — adresse des tâches planifiées `S1-14`

Relevé du 14 novembre 2026 après 19 h 40, UTC+8. Observé directement. PR #701.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `c6a69096` (fusion de #701). CI et pgTAP de la PR verts avant fusion | — |
| Backend production, avant | 0 tâche planifiée, aucun secret Vault | — |
| Backend production, livraison | Migration `20261114000003` appliquée : schéma `scheduling_private` et helper `edge_function_url`, corps égal au dev (md5 de `prosrc` `280478e4…`), EXECUTE pour `postgres` seul, `anon` et `authenticated` sans droit sur le schéma | — |
| Backend production, usage | 0 tâche après livraison : la migration n'en installe aucune. Le helper rend NULL, faute de secret `project_url` | Le secret se pose avec l'installation des tâches |
| Backend dev | Secret `project_url` posé sur l'adresse du projet dev. La tâche d'envoi des notifications y répond 200 | — |

Retour arrière, si nécessaire : `DROP SCHEMA scheduling_private CASCADE`, tant
qu'aucune tâche de production ne l'appelle.

## Complément du 14 novembre 2026 au soir — lot money-path `S1-09` et `S1-12`

Relevé du 14 novembre 2026 entre 17 h 48 et 19 h 20, UTC+8. Observé directement.
PR #700. Aucune commande ni aucun paiement n'a été créé en production.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `04b55bb4` (fusion de #700). CI et pgTAP de la PR verts avant fusion | — |
| Backend production, 17 h 48 | Boutique ouverte : 1 session de caisse, 9 commandes dans l'heure. Livraison reportée | — |
| Backend production, avant, 18 h 52 | 0 session de caisse ouverte, dernière commande à 17 h 34. Corps de `stock_private.complete_order_with_payment_v30` normalisé égal à l'empreinte épinglée par la migration (`dcf1ae89…`). Edge Function `process-payment` version 4 égale aux fichiers de `master` d'avant le lot | — |
| Backend production, livraison | Application additive `payment_line_discount_cap_server_priced_promos_additive` : texte de `20261114000002` **sans ses `DROP`**. Les deux `complete_order_with_payment_v33` créées, corps égaux au dev (md5 de `prosrc` `21361069…` public, `6fe8f72a…` privé), mêmes droits, `anon` sans EXECUTE | `public.complete_order_with_payment_v32` et `stock_private.complete_order_with_payment_v30` **restent en place** |
| Edge Function production, 19 h 19 | `process-payment` redéployée, version 5, `verify_jwt` actif. Les 10 fichiers servis sont égaux à ceux de `master`. `OPTIONS` répond 200, un `POST` sans en-tête d'autorisation répond 401 | Aucun paiement réel n'est passé par la version 5 au moment du relevé |
| BO et POS production | Non republiés : le lot ne change aucun fichier d'application | — |

Retour arrière, si nécessaire : redéployer `process-payment` sur les fichiers de
`db37a505^` (appel de `v32`), puis retirer les deux `v33`. Une fois les ventes
réelles vérifiées sur `v33`, retirer `public.complete_order_with_payment_v32` et
`stock_private.complete_order_with_payment_v30`, comme le fait la migration.

## Complément du 14 novembre 2026 — réglages B2B `S1-04`

Relevé du 14 novembre 2026 vers 12 h, UTC+8. Observé directement. PR #698.
Aucune commande, aucun paiement ni aucun réglage métier n'a été saisi en
production ; la seule écriture est la ligne décrite ci-dessous.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `d014d9e8` (fusion de #698). CI et pgTAP de la PR verts avant fusion | pgTAP de la PR, pas un lancement manuel sur le commit de fusion : aucune publication du back-office n'en dépendait |
| Backend production, avant, 12 h 02 | `b2b_settings` : 0 ligne. Valeurs par défaut des colonnes et contraintes égales au dev, aucun déclencheur sur la table | — |
| Backend production, livraison | Migration `20261114000001` appliquée : une ligne `id = 1` insérée aux valeurs par défaut (`net_30`, cinq délais proposés, seuil critique 30 jours, trois tranches d'ancienneté) | — |
| Backend production, usage | `get_b2b_settings_v1` rend la ligne sous l'identité d'un `SUPER_ADMIN` actif | Lecture seule, par requête SQL. La page de réglages B2B n'a pas été ouverte dans un navigateur connecté |
| BO production | Non republié : le lot ne change aucun fichier du back-office | — |

Retour arrière, si nécessaire : `DELETE FROM public.b2b_settings WHERE id = 1`,
tant qu'aucun réglage n'a été saisi depuis. La page de réglages retombe alors
dans l'erreur d'avant la livraison.

## Complément du 12 novembre 2026 au soir — lot sécurité `S1-07` et `S1-13`

Relevé du 12 novembre 2026 entre 20 h et 22 h, UTC+8. Observé directement.
PR #695. Aucune commande, aucun paiement ni aucun compte n'a été créé ou
désactivé en production ; les essais ont eu lieu sur dev, en transaction annulée.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `ec4a3707` (fusion de #695). CI et pgTAP verts sur ce commit exact, pgTAP lancé à la main | — |
| Backend production, avant, 20 h 04 | Corps de `has_permission` et des trois helpers d'identité égaux au dev d'avant modification (md5). 11 profils actifs, aucun inactif, aucune session de caisse ouverte | Un compte inactif aurait perdu ses droits à la livraison : il n'y en avait pas |
| Backend production, livraison | Migrations `20261112000002` et `20261112000003` appliquées : `has_permission`, `get_current_role`, `get_current_profile_id` et `_current_profile_id` exigent un profil actif ; `set_user_active_v1` créée | Livraison en deux appels, quelques minutes d'écart |
| Backend production, corps | md5 de `prosrc`, retours chariot retirés, égaux au dev et aux fichiers du dépôt : `has_permission` `5918a8f5…`, `set_user_active_v1` `eeed733e…`, `get_current_role` `a09c1984…`, `get_current_profile_id` `01aa1f50…`, `_current_profile_id` `beb9759b…`. `anon` sans EXECUTE sur `set_user_active_v1` | — |
| Backend production, usage | Chacun des 11 profils actifs garde au moins une permission de son rôle par `has_permission` | Lecture seule ; aucune désactivation réelle n'a été jouée en production |
| BO production, 21 h 58 | Publication réussie sur `ec4a3707`, approuvée par Mamat dans l'environnement « Production » de GitHub | — |
| BO production, bundle servi | `https://backoffice.the-breakery.com` : le bundle chargé nomme `set_user_active_v1` et ne porte que la référence Supabase de production | Lu par téléchargement des fichiers servis, pas dans un onglet connecté. Le parcours du bouton à l'écran n'a pas été joué |

Retour arrière, si nécessaire : recréer `has_permission` depuis
`20260517000030_refactor_has_permission.sql` (md5 du corps de production avant
livraison : `34064863…`) et les helpers depuis `20260510000002_init_rls_helpers.sql`
et la migration qui définit `_current_profile_id` ; retirer `set_user_active_v1`
seulement après retour du back-office au bundle précédent, qui ne l'appelle pas.

## Complément des 11 et 12 novembre 2026 — lot comptable

Relevé du 11 novembre 2026 au soir, puis du 12 novembre à midi et en début
d'après-midi, UTC+8. Observé directement. Lot : `S1-03`, `S1-05`, `S1-06`,
`S1-17`, `S3-15` (PR #691, #692 et #693).
Aucune commande ni aucun paiement n'a été créé ; les essais ont eu lieu dans des
transactions annulées.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `01e9de59` (fusion de #692) | — |
| Backend production, 11 nov. vers 21 h 40 | Aucune session de caisse ouverte, période de novembre ouverte. Appliqué en **phase additive** : réouverture de période, clé `SALE_COGS`, helper du compte de stock par article, fonction de régularisation, déclencheur des mouvements de stock et écriture de réception remplacés, `record_b2b_payment_v6` créée **sans retirer** `v5`, `2142` et `2143` non postables, cinq comptes de charge, catégorie « Office » réaffectée | La sauvegarde la plus récente datait de 03 h 30 le même jour |
| Backend production, corps | md5 de `prosrc`, retours chariot retirés, égaux au dev et aux fichiers du dépôt : `reopen_fiscal_period_v1` `0401b9fa…`, `_stock_inventory_mapping_key_v1` `39ee54cc…`, `tr_stock_movement_je` `c75a9af9…`, `create_purchase_journal_entry` `0f309097…`, `post_stock_chain_catchup_v1` `2c8bcab9…`, `record_b2b_payment_v6` `c8113f23…`. `anon` sans EXECUTE sur aucune | `record_b2b_payment_v6` a été dérivée du `v5` live par remplacement, puis créée seulement si l'empreinte égalait celle du fichier |
| Backend production, essai annulé | Vente d'un article fabriqué : débit `5110`, crédit `1143`. Vente d'un article acheté : débit `5110`, crédit `1142` | Deux articles seulement |
| Backend production, « Office » | Compte `6190` → `6123`, 2 dépenses passées inchangées, trace `expense.category.account_reassigned` au journal d'audit, garde de catégorie de nouveau active | — |
| Régularisation, à blanc, 11 nov. | 5 966 mouvements de vente sans écriture, coût 37 759 000 ; réceptions reclassées 55 754 502,48 ; écriture équilibrée à 182 628 202,48 | **Non enregistrée.** Elle ne voyait pas les ventes payées sans mouvement de stock. Mesuré le même soir par une requête de lecture sur `orders`, `order_items` et `products`, hors de la fonction : 3 917 commandes payées sans mouvement, coût de fiche 96 935 058, dont 3 915 de l'import historique. Une migration préparée (`20261112000001`) remplace la fonction pour les compter ; **elle n'est pas appliquée en production à ce relevé** |
| BO production, 12 nov. 12 h 05 | Publication n° 29 réussie sur `01e9de59`, après un premier refus du contrôle préalable faute de passage pgTAP sur ce commit exact (lancé à la main, vert) | Lu dans la liste des déploiements GitHub, pas dans le bundle chargé |
| Backend production, 12 nov. 12 h 10 | `record_b2b_payment_v5` retirée après la publication | Un onglet du back-office resté ouvert sur l'ancien bundle échouera sur un règlement B2B jusqu'à son rechargement ; aucun règlement B2B n'avait été saisi entre-temps |
| Backend production, usage, 12 nov. 12 h 09 | 70 ventes payées (7 126 000). 340 mouvements de vente, 337 avec écriture, coût des ventes du jour 2 065 900, aucune écriture déséquilibrée depuis la livraison | Les 3 mouvements sans écriture valent zéro après arrondi |
| Backend production, 12 nov. 13 h 35 | Migration `20261112000001` appliquée (PR #693, `master` à `ee8b4fa6`) : `post_stock_chain_catchup_v2` créée, `v1` retirée. md5 du corps `04a4f6ea…`, égal au dev et au fichier. `anon` et `authenticated` sans EXECUTE | L'outil a rendu une erreur « already exists » alors que la migration figurait déjà au registre une minute plus tôt : lue comme une seconde tentative automatique. Une session de caisse était ouverte ; aucune fonction de caisse n'est touchée |
| Régularisation, à blanc, 12 nov. 13 h 37 | 5 969 mouvements de vente sans écriture (18 à coût zéro), coût 37 801 100 ; 3 915 commandes de l'import historique, coût 96 924 700 ; réceptions reclassées 55 754 502,48 ; mouvements reclassés 102 191 500, tous antérieurs à la livraison du 11 nov. Écriture équilibrée à 279 552 702,48 : débit `5110` 134 725 800 et `1142` 144 826 902,48, crédit `1141` 240 643 802,48 et `1143` 38 908 900 | Lignes historiques valant zéro : 615 articles à coût zéro, 545 combos sans composants. Coût actuel des fiches, pas celui du jour de la vente |
| Régularisation, enregistrée, 12 nov. | Sur accord de Mamat : `JE-20261112-0785`, statut `posted`, datée du 12 nov., mêmes montants et mêmes quatre lignes que le passage à blanc. Auteur : le seul profil `SUPER_ADMIN` actif. Une trace `accounting.stock_chain.catchup_posted` au journal d'audit. Un nouveau passage à blanc répond `already_posted` | Les lignes à coût zéro restent à zéro : les corriger demandera une écriture manuelle complémentaire |
| Backend production, soldes, 12 nov. après l'écriture | `5110` 137 749 100 ; `1142` 98 161 701,78 ; `1143` 6 067 800 ; `1141` 46 431 023,94. Aucune écriture déséquilibrée, en en-tête comme en lignes | Soldes cumulés de toutes les écritures `posted` ou `locked`, toutes périodes |

Retour arrière, si nécessaire : recréer `tr_stock_movement_je` depuis
`20260727000246_adjustment_je_emit_types_noop.sql` (md5 du corps de production
avant livraison : `30fbda51…`, égal à ce fichier) et `create_purchase_journal_entry`
depuis la migration qui la précède dans le dépôt ; les écritures de coût déjà
émises resteraient et devraient être contre-passées à la main.

## Complément du 10 novembre 2026 — fonctions de rapport `S3-21` et `S3-22`

Relevé du 10 novembre 2026 en fin d'après-midi, UTC+8. Observé directement.
Aucun essai créant une écriture, une commande ou un paiement n'a été effectué.

| Surface | Observation | Limite |
|---|---|---|
| Git | `master` à `b095fc27` (fusion de #676, qui porte `S3-21` et `S3-22`) ; sa source appelle `get_orders_list_v8`, `get_orders_counters_v6`, `get_product_sales_lines_v7` et `get_sales_by_product_v6` | — |
| BO production | Dernier déploiement de production : `a35fd5f5`, du 2026-11-09. Les fusions du 10 novembre ne sont **pas publiées** ; ce code appelle encore `get_orders_list_v7`, `get_orders_counters_v5`, `get_product_sales_lines_v5` et `get_sales_by_product_v5` | Lu dans la liste des déploiements GitHub, pas dans le bundle chargé |
| Backend production | Phase **additive** des migrations `20261110000001` et `20261110000002`, sur décision de Mamat : les quatre fonctions nouvelles sont créées, **aucune ancienne n'est retirée**. Quatre applications : `sales_by_product_filters_aggregate_additive`, `sales_by_product_filters_lines_additive`, `sales_created_paid_table_orders_list_additive`, `sales_created_paid_table_orders_counters_additive` | Le texte appliqué est celui des fichiers, **sans leurs `DROP`** ; `get_product_sales_lines_v6`, intermédiaire, n'est pas créée |
| Backend production | Corps des quatre fonctions nouvelles **égaux au dev** (md5 de `prosrc` : `d63888b7…`, `29fc8f6f…`, `0db669e8…`, `0a61d206…`) ; mêmes droits qu'en dev, `anon` sans EXECUTE ; les quatre anciennes toujours présentes, corps inchangés | — |
| Backend production, lecture | Sous l'identité du propriétaire, dans une transaction annulée, sur le 2026-11-08 : liste v7 et v8, mêmes 114 commandes ; compteurs v5 et v6 égaux ; ventes par article v5 et v6 égales, résumé et lignes ; 46 lignes de la liste portent une table | Un seul jour comparé ; aucun appel depuis le back-office |

**Reste dû, dans cet ordre** : publier le back-office depuis `master` (workflow
« Publish Backoffice Production », approbation de Mamat) ; vérifier la liste des
commandes et Sales by Product sur le back-office publié ; **puis seulement**
retirer les quatre anciennes fonctions (`get_orders_list_v7`,
`get_orders_counters_v5`, `get_product_sales_lines_v5`,
`get_sales_by_product_v5`), par un retrait ciblé. Les fichiers ne se rejouent
pas tels quels : le second retire aussi `get_product_sales_lines_v6`, absente
de la production, et ce `DROP` échouerait. Après ce retrait, la production
porte le même état final que les deux fichiers.
Retirer avant de publier casserait le back-office en service. Tant que le
retrait n'est pas fait, la production porte les deux générations : état
transitoire voulu, pas une dérive.

La fonction de `S3-19` (`get_production_vs_sales_v1`, migration
`20261110000003`) est **absente** de la production à ce relevé (lecture du
catalogue des fonctions) ; sa PR #678 n'est pas fusionnée.

### Même jour, en soirée — publication du back-office et retrait

Relevé du 10 novembre 2026 vers 19 h 30, UTC+8, candidat `a577f82a` (fusions
#676, #678, #679), sur demande de Mamat de publier tout le travail du jour.
Observé directement. Ce relevé **clôt** l'état transitoire décrit ci-dessus.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA | `ci.yml` sur `master`, run 42800017228, réussi ; pgTAP lancé à la main, run 42800184564, réussi (`pgtap` et `db-gate`) | pgTAP tourne sur la base de dev |
| Backend production | Migration `production_vs_sales_report` appliquée avant la publication : `get_production_vs_sales_v1`, corps égal au dev (md5 `58bc9622…`), `anon` sans EXECUTE. Additive : rien de retiré | — |
| Backend production, lecture | Sous l'identité du propriétaire, dans une transaction annulée, du 2026-11-01 au 2026-11-08 : 8 catégories, 8 jours, 52 articles ; produit 2 864, vendu 1 773 dont 238 en B2B, pertes approuvées 0, écart 1 091 | Aucun appel depuis le back-office |
| BO production | Workflow « Publish Backoffice Production », run 42805598428, réussi, approuvé par Mamat ; déploiement de production sur `a577f82a` | — |
| BO production, bundle servi | `backoffice.the-breakery.com` sert `index-DT-QkAzg.js` (avant : `index-CZtgSqXd.js`). Dans les fichiers servis : les cinq fonctions nouvelles sont appelées, aucune des quatre anciennes ; référence du projet de production présente, référence du projet de dev absente | Fichiers téléchargés et relus, pas un parcours connecté |
| Backend production | Retrait ciblé `sales_reports_drop_superseded_versions`, après la publication : `get_orders_list_v7`, `get_orders_counters_v5`, `get_product_sales_lines_v5`, `get_sales_by_product_v5` retirées | Un onglet du back-office ouvert avant la publication appelle encore les anciennes : il faut le recharger |
| Backend production, état final | Cinq fonctions seulement dans ces familles, corps égaux au dev, `authenticated` avec EXECUTE, `anon` sans | — |
| API | Appel anonyme de `get_orders_list_v8` et de `get_production_vs_sales_v1` : HTTP 401 | Aucun appel authentifié par l'API |

**Non fait** : aucun parcours dans le back-office publié avec un compte
connecté. La liste des commandes, Sales by Product et Production vs Sales
restent à ouvrir une fois en production.

**Retour** : les corps retirés ne sont pas sauvegardés hors Git. Ils se
retrouvent dans les fichiers `20261107000002` (liste et compteurs) et
`20261105000036` (ventes par article et ses lignes) ; les empreintes des corps
de production retirés, relevées avant le retrait, sont `0b3b1bd6…`,
`647328b9…`, `ae37eacf…` et `4ea0817e…`. Un retour demande de recréer ces
quatre fonctions **puis** de republier le back-office précédent (`a35fd5f5`).

### Nuit du 10 au 11 novembre — bilan Production vs Sales (PR #681)

Relevé de la nuit du 10 au 11 novembre 2026, vers 0 h 45, UTC+8, candidat
`10a815f8` (fusions #680 et #681), sur demande de Mamat. Observé directement.
Aucun essai créant une écriture, une commande ou un paiement n'a été effectué.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA | `ci.yml` sur `master`, run 42827502415, réussi ; pgTAP lancé à la main, run 42841826618, réussi (`pgtap` et `db-gate`) | pgTAP tourne sur la base de dev |
| Backend production, avant | `get_production_vs_sales_v1` seule dans sa famille ; tables, vues et gardes lues par la version suivante présentes | — |
| Backend production | Application additive `production_vs_sales_display_balance_additive`, avant la publication : `get_production_vs_sales_v3` créée, corps égal au dev (md5 `307758e9…`), mêmes droits, `anon` sans EXECUTE | Texte du fichier `20261110000005` **sans son `DROP`** ; `get_production_vs_sales_v2`, intermédiaire, n'est pas créée et le fichier `20261110000004` n'est pas joué |
| Backend production, lecture | Sous l'identité du propriétaire, sans écriture, du 2026-11-01 au 2026-11-08, anciennes et nouvelle versions côte à côte : produit 2 864 et comptoir 1 535 égaux ; vendu B2B 238 → 599 (commandes livrées, payées ou non) ; pertes 0 → 3 ; 8 catégories, 8 jours, 52 articles ; deux jours portent une clôture de vitrine (06 et 07) ; 290 cellules au non-expliqué inconnu | Un seul intervalle comparé ; aucun appel depuis le back-office |
| BO production | Workflow « Publish Backoffice Production », run 42848794540, réussi, approuvé par Mamat ; déploiement de production sur `10a815f8` | — |
| BO production, bundle servi | `backoffice.the-breakery.com` sert `index-Dc2HyGfM.js` (avant : `index-DT-QkAzg.js`). Dans les fichiers servis : `get_production_vs_sales_v3` appelée, aucune autre version de la famille ; référence du projet de production présente, référence du projet de dev absente | Fichiers téléchargés et relus, pas un parcours connecté |
| Backend production | Retrait ciblé `production_vs_sales_drop_superseded_version`, après la publication : `get_production_vs_sales_v1` retirée | Un onglet du back-office ouvert avant la publication appelle encore l'ancienne : il faut le recharger |
| Backend production, état final | `get_production_vs_sales_v3` seule dans sa famille, corps égal au dev, `authenticated` avec EXECUTE, `anon` sans | — |
| API | Appel anonyme de `get_production_vs_sales_v3` : HTTP 401 | Aucun appel authentifié par l'API |

**Non fait** : aucun parcours dans le back-office publié avec un compte
connecté. Production vs Sales reste à ouvrir une fois en production, comme la
liste des commandes et Sales by Product.

**Retour** : le corps retiré n'est pas sauvegardé hors Git. Il se retrouve dans
le fichier `20261110000003` ; son empreinte en production, relevée avant le
retrait, est `58bc9622…`. Un retour demande de recréer cette fonction **puis**
de republier le back-office précédent (`a577f82a`).

### 11 novembre 2026 — filtres de vente, articles de combo, lenteur du propriétaire

Relevé du 11 novembre 2026 en matinée, UTC+8, sur demande de Mamat. Candidat du
back-office : `d4fdc4f1` (fusions #683 et #684). Correctif de vue : `40d0dd69`
(fusion #685). Observé directement. Aucun essai créant une écriture, une
commande ou un paiement n'a été effectué.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `d4fdc4f1` | `ci.yml` sur `master`, run 42884721040, réussi ; pgTAP lancé à la main, run 42931506865, réussi | pgTAP tourne sur la base de dev |
| Backend production, avant | `get_sales_by_category_v6`, `get_sales_by_staff_v5` et `get_production_vs_sales_v3` seules dans leurs familles ; le corps de la troisième égal au dev d'avant le bump (md5 `307758e9…`) ; vues et gardes lues par les versions suivantes présentes | — |
| Backend production | Applications additives `sales_by_category_staff_filters_additive` et `production_vs_sales_combo_components_additive`, avant la publication : `get_sales_by_category_v7`, `get_sales_by_staff_v6` et `get_production_vs_sales_v4` créées, corps égaux au dev (md5 `399c4b1c…`, `5ab8fd92…`, `35a3648c…`), mêmes droits, `anon` sans EXECUTE | Texte des fichiers `20261111000001` à `20261111000003` **sans leur `DROP`** |
| Backend production, lecture | Sous l'identité du propriétaire, sans écriture, sur 7 jours, anciennes et nouvelles versions côte à côte : ventes par catégorie 20 lignes et 86 557 000 des deux côtés, 17 lignes et 39 325 000 sous le filtre `dine_in` ; ventes par vendeur 4 lignes et 86 557 000 des deux côtés ; production contre ventes, vendu 1 974 → 2 062, dont 88 en combo, non expliqué 200 → 159 | Un seul intervalle comparé ; aucun appel depuis le back-office |
| BO production | Workflow « Publish Backoffice Production », run 42937311668, réussi, approuvé par Mamat ; déploiement de production sur `d4fdc4f1` | — |
| BO production, bundle servi | `backoffice.the-breakery.com` sert `index-DJhDSxYs.js`. Dans les fichiers servis : les trois nouvelles versions appelées, aucune des trois anciennes ; référence du projet de production présente, référence du projet de dev absente | Fichiers téléchargés et relus, pas un parcours connecté |
| Backend production | Retrait ciblé `sales_filters_and_combo_components_drop_replaced`, après la publication : les trois anciennes versions retirées | Un onglet du back-office ouvert avant la publication appelle encore les anciennes : il faut le recharger |
| Lenteur, constat | Avant correctif, sous l'identité du propriétaire, production contre ventes sur 7 jours : 42 s (ancienne version) et 23 s (nouvelle), pour une limite de 8 s du rôle `authenticated`. Une lecture complète de `reporting_private.closed_pos_orders_v1` (5 290 commandes) : 1,2 s, le contrôle de visibilité tournant une fois par commande | L'échec à l'écran n'a pas été observé : il est déduit des deux mesures |
| Preuves du correctif | PR #685 : `pgtap` et `db-gate` réussis, run 42938315631, sur `95a6f47d` | Aucun pgTAP manuel sur `40d0dd69` : le changement ne touche pas le back-office et n'a pas demandé de publication |
| Backend production | Application `reporting_owner_check_once` : la vue teste le propriétaire une fois par requête. Définition égale au dev (md5 `cc6c9d92…`), aucun droit direct, le propriétaire voit 5 310 commandes sur 5 310 | Texte entier du fichier `20261111000004` |
| Lenteur, après | Sous l'identité du propriétaire : production contre ventes 4,6 s sur 7 jours (premier appel), 2,3 s sur 30 jours, 4,4 s sur 91 jours ; ventes par catégorie sur 7 jours 0,03 s (avant : 2,2 s) | Mesures uniques ; la marge sous 8 s reste mince pour production contre ventes |

**Non fait** : aucun parcours dans le back-office publié avec un compte
connecté. Sales by Category, Sales by Staff et Production vs Sales restent à
ouvrir une fois en production.

**Limites du correctif de lenteur** : un compte non propriétaire garde le
contrôle par ligne ; les vues de confidentialité des règlements, des
remboursements et des sessions gardent le leur.

**Retour** : les corps retirés ne sont pas sauvegardés hors Git. Ils se
retrouvent dans `20261105000023` (ventes par catégorie), `20261105000027`
(ventes par vendeur) et `20261110000005` (production contre ventes, md5
`307758e9…`). Un retour des fonctions demande de les recréer **puis** de
republier le back-office précédent (`10a815f8`). Un retour de la vue se fait en
rejouant sa définition du fichier `20261105000001` ; il ne dépend pas du
back-office.

### Même jour, après-midi — filtres des ventes par origine et par client (PR #687)

Relevé du 11 novembre 2026 après-midi, UTC+8, sur demande de Mamat. Candidat
du back-office : `d2744da4` (fusion #687). Observé directement. Aucun essai
créant une écriture, une commande ou un paiement n'a été effectué.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `d2744da4` | `ci.yml` sur `master`, run 42954307200, réussi ; pgTAP lancé à la main, run 42954334692, réussi | pgTAP tourne sur la base de dev |
| Backend production, avant | `get_sales_by_origin_v3` et `get_sales_by_customer_v3` seules dans leurs familles ; corps égaux au dev d'avant le bump, fins de ligne mises à part (md5 sans retour chariot `ebc92e68…` et `d8c5e259…`) ; vues et garde lues par les versions suivantes présentes | — |
| Backend production | Applications additives `sales_by_origin_filters_additive` et `sales_by_customer_filters_additive`, avant la publication : `get_sales_by_origin_v4` et `get_sales_by_customer_v4` créées, corps égaux au dev (md5 `5cc4f206…`, `60dd6fab…`), mêmes commentaire et droits, `anon` sans EXECUTE | Texte des fichiers `20261111000005` et `20261111000006` **sans leur `DROP`** |
| BO production | Workflow « Publish Backoffice Production », run 42966889206, réussi, approuvé par Mamat ; déploiement de production sur `d2744da4` | — |
| BO production, bundle servi | `backoffice.the-breakery.com` sert `index-jhCi2DSt.js`. Dans les 321 fichiers servis : les deux nouvelles versions appelées, aucune des deux anciennes ; référence du projet de production présente, référence du projet de dev absente | Fichiers téléchargés et relus, pas un parcours connecté |
| Backend production | Retrait ciblé `sales_origin_customer_filters_drop_v3`, après la publication : les deux anciennes versions retirées ; seules les v4 restent | Un onglet du back-office ouvert avant la publication appelle encore les anciennes : il faut le recharger |
| Backend production, lecture | Sous l'identité du propriétaire, sans écriture, sur 7 jours : ventes par origine 84 572 000, dont 39 606 000 sous le filtre `dine_in` ; ventes par client, identifié 6 604 000, dont 771 000 sous le filtre `cash` ; les quatre appels en 0,53 s | Un seul intervalle ; mesure unique |

**Non fait** : aucun parcours dans le back-office publié avec un compte
connecté. Sales by Origin et Sales by Customer restent à ouvrir une fois en
production.

**Retour** : les corps retirés ne sont pas sauvegardés hors Git. Ils se
retrouvent dans `20261105000026` (ventes par origine) et `20261105000024`
(ventes par client). Un retour demande de les recréer **puis** de republier le
back-office précédent (`d4fdc4f1`).

### Même jour, soir — filtres des ventes de combos et par table (PR #689)

Relevé du 11 novembre 2026 en soirée, UTC+8, sur demande de Mamat. Candidat du
back-office : `f2249dfb` (fusion #689). Observé directement. Aucun essai créant
une écriture, une commande ou un paiement n'a été effectué.

| Surface | Observation | Limite |
|---|---|---|
| Preuves du SHA `f2249dfb` | `ci.yml` sur `master`, run 42987909552, réussi ; pgTAP lancé à la main, run 42988150709, réussi | pgTAP tourne sur la base de dev |
| Backend production, avant | `get_combo_sales_v4` et `get_sales_by_table_v3` seules dans leurs familles (md5 sans retour chariot `ace5fbb2…` et `22e9f6bf…`) ; vues et garde lues par les versions suivantes présentes | — |
| Backend production | Applications additives `combo_sales_filters_additive` et `sales_by_table_filters_additive`, avant la publication : `get_combo_sales_v5` et `get_sales_by_table_v4` créées, corps égaux au dev (md5 `c4234732…`, `56af9681…`), mêmes droits, `anon` sans EXECUTE | Texte des fichiers `20261111000007` et `20261111000008` **sans leur `DROP`** |
| Backend production, lecture | Sous l'identité d'un compte autorisé aux rapports de vente, dans une transaction annulée, sur 7 jours : sans filtre, anciennes et nouvelles versions rendent le même résultat ; combos 7 018 000, dont 5 725 000 sous le filtre `dine_in` ; ventes par table 39 047 000, dont 8 677 000 sous le filtre `cash` | Un seul intervalle ; aucun appel depuis le back-office |
| BO production | Workflow « Publish Backoffice Production », run 42993676805, réussi, approuvé par Mamat ; déploiement de production sur `f2249dfb` | — |
| BO production, bundle servi | `backoffice.the-breakery.com` sert `index-DfI1FoNk.js`. Dans les 322 fichiers servis : les deux nouvelles versions appelées, aucune des deux anciennes ; référence du projet de production présente, référence du projet de dev absente | Fichiers téléchargés et relus, pas un parcours connecté |
| Backend production | Retrait ciblé `combo_table_filters_drop_replaced`, après la publication : les deux anciennes versions retirées ; seules `get_combo_sales_v5` et `get_sales_by_table_v4` restent, `authenticated` avec EXECUTE, `anon` sans | Un onglet du back-office ouvert avant la publication appelle encore les anciennes : il faut le recharger |

**Non fait** : aucun parcours dans le back-office publié avec un compte
connecté. Combo Sales et Sales by Table restent à ouvrir une fois en
production.

**Retour** : les corps retirés ne sont pas sauvegardés hors Git. Ils se
retrouvent dans `20261105000011` (ventes de combos) et `20261105000026` (ventes
par table). Un retour demande de les recréer **puis** de republier le
back-office précédent (`d2744da4`).

## Complément du 9 novembre 2026 — rattrapage `S1-02` et sauvegarde

Relevé du 9 novembre 2026, UTC+8. Observé directement, sauf mention contraire.
Aucun essai créant une écriture, une commande ou un paiement n'a été effectué.

| Surface | Observation | Limite |
|---|---|---|
| BO production | Vercel READY sur `e204d57a` (PR #662) ; à ce SHA, la source appelle les 4 RPC du rattrapage | Source relue, pas le bundle compilé |
| Sauvegarde | Tâche « Breakery V3 Daily Backup » lancée à la main sur `Pos` à 16 h 42, résultat 0 ; archive de production de 59 830 263 octets et son reçu, listage vérifié | Déchiffrement de cette archive non refait ; déclenchement de 03 h 30 non constaté |
| Backend | Migration `prod_catchup_cash_import_bank_clearing` appliquée à 17 h 10 ; texte reçu identique au fichier (md5) | — |
| Backend | 5 fonctions et table `cash_journal_import_rows` : corps, droits et politiques égaux au dev ; `post_v4` et `clearing_v2` retirées | — |
| API | Les 4 RPC répondent `42501` à un appel anonyme ; `clearing_v2` répond `PGRST202` | Aucun appel authentifié |
| BO, compte connecté | Rapprochement bancaire (« No bank statements ») et trésorerie de caisse, panneau d'import compris, ouverts sans erreur console | Les 4 RPC ne partent qu'avec un relevé ou un import : non exercées, faute d'écriture autorisée |

Retour préparé hors Git, sous `.release-manifests/s1-02-prod-catchup-20261109/` :
corps exacts de production des deux versions retirées, empreintes vérifiées.

### Même jour — copies du ticket serveur (`S1-22`, PR #670)

| Surface | Observation | Limite |
|---|---|---|
| Backend | Migration `kot_copies_waiter` appliquée en production (version enregistrée `20261109232338`) après fusion de la PR #670 ; texte reçu identique au fichier de `master` (md5) | Additive : rien de retiré, pas de geste de retour nécessaire |
| Backend | Colonne `business_config.kot_copies_waiter` NOT NULL DEFAULT 1, CHECK 0..5, valeur 1 ; fonction `set_kot_copies_waiter_v1` : corps et droits égaux au dev, `anon` sans EXECUTE ; copies par poste inchangées (1/1/1) | — |
| API | `set_kot_copies_waiter_v1` répond `42501` à un appel anonyme | Aucun appel authentifié |
| BO production, avant publication | `e204d57a` (PR #662) : les fusions du jour (#668, #669, #670) n'étaient pas publiées ; la publication est un geste distinct de la fusion | — |

### 10 novembre 2026 — publications et installations

Relevé du 10 novembre 2026 peu après minuit, UTC+8, candidat `a35fd5f5`
(fusions #668, #669, #670). Preuves de ce SHA : CI `ci.yml` run 42637243405 et
pgTAP lancé à la main run 42644979774, tous deux réussis.

| Surface | Observation | Limite |
|---|---|---|
| BO production | Workflow « Publish Backoffice Production » run 42651670138 réussi, approuvé par Mamat ; `backoffice.the-breakery.com` aliasé sur le déploiement de `a35fd5f5` | — |
| BO, compte connecté | Settings → Printing affiche la section « Waiter ticket » sans erreur console ; Mamat y a réglé **2** copies à 00 h 16 : ligne d'audit `setting.update` (1 → 2, acteur `mamat`) | Premier appel authentifié réel de `set_kot_copies_waiter_v1` |
| Tablette Samsung SM-X205 | APK 1.21 / code 22 installée par ADB (`install -r`), signature identique (`100d48b8…`), APK relue sur l'appareil identique à l'APK fabriquée (SHA-256 `c413df1a…`) ; avant : 1.20 / code 21 du 2026-11-08 | Aucune impression ni connexion constatées après mise à jour |
| CS30 | Même APK 1.21 / code 22, même vérification ; date de première installation conservée (2026-10-08) ; avant : APK identique à celle de la Samsung | Idem |
| Bundle des APK | Cible production seule (`yjhhhmjgsmyzyymvixot`), aucune référence dev ni V2 ; aucun texte d'interface de la 1.20 absent de la 1.21 | Comparaison de textes, pas de recette fonctionnelle |
| Paquet PC boutique | Workflow « Package Shop Production » run 42651675723 réussi ; `shop-release.zip`, SHA-256 `1cc5d1ad…` conforme au fichier `.sha256` ; `release.json` : SHA `a35fd5f5`, projet production ; rendu de l'addition et copies du ticket serveur présents | Voir la ligne d'installation ci-dessous |
| Installation PC boutique `Pos` | Vers 00 h 34, depuis le terminal MeshCentral, par la procédure adaptée « imported-bridge-launcher » (scripts de la livraison du 2026-11-06, seuls SHA attendu et empreinte d'archive changés) : étape *stage* (6 901 fichiers vérifiés), bascule du lanceur, redémarrage de la tâche « Breakery V3 Production », vérification sur les deux origines ; marqueur `CASHIER_RELEASE_VERIFIED_a35fd5f5`, code de sortie 0. Release précédente `ce1d4a39` conservée ; lanceur sauvegardé (`start.cjs.rollback-a35fd5f5…`) | — |
| Service boutique | `https://pos.the-breakery.com:3001/health` : `ok`, `release_sha` `a35fd5f5` ; page servie : `index-QRgUTh-Z.js`, identique au paquet ; fenêtre du pont : « POS SPA: …\releases\a35fd5f5… », synchronisation de 5 appareils | Rechargement de la page POS de la caisse non confirmé ; aucune impression ni vente constatée |
| Contrôle du service, 01 h 20 | Depuis le terminal MeshCentral du nœud `Pos`, en lecture seule : `/health` sur `https://pos.the-breakery.com/` **et** `:3001` rend `ok`, `release_sha` `a35fd5f5` ; page servie sur 443 : `index-QRgUTh-Z.js`. Depuis le LAN : les 92 fichiers POS servis sur 3001 sont identiques au paquet ; 443 répond 403 hors du PC lui-même | Écran de la caisse non regardé : rechargement de la page toujours non confirmé |

Le paquet ne s'extrait pas avec `Expand-Archive` (chemins trop longs dans
`node_modules`) : `tar -xf` l'extrait correctement. L'installeur générique du
paquet (`install-shop.ps1`) ne reconnaît pas le lanceur actuel, dont les chemins
sont échappés à la manière de JavaScript : la procédure adaptée a donc servi.
L'installeur du dépôt est corrigé par la PR #673, fusionnée le 2026-11-10
(`c173f9fb`) ; voir l'[installation boutique](shop-install.md). Il n'a pas
encore servi en boutique. Il ne voyage que dans un paquet construit depuis un
SHA qui contient cette fusion, et il exige une configuration version 2 : le
paquet `a35fd5f5` porte encore l'ancien installeur.

Numéro de version des APK : les fabrications antérieures portaient un numéro
jamais commité (1.20 / code 21 sur les appareils, 1.13 / code 14 au dépôt). La
1.21 / code 22 est commitée (branche `chore/tablet-apk-1.21`).

APK et paquet conservés hors Git, sous `.release-manifests/tablet-apk-1.21-20261109/`
(nouvelle APK et ancienne 1.20 relue sur la Samsung) et
`.release-manifests/shop-release-a35fd5f5-20261110/`. Un retour à la 1.20 sur
les tablettes exigerait une désinstallation, donc la perte de leurs données :
l'ancienne APK est une trace, pas un retour prêt à l'emploi.

## Complément du 29 octobre 2026 — mise en service V3

Statut documentaire : contenu validé par Mamat le 29 octobre 2026.
Relevé de livraison du 29 octobre 2026, UTC+8, jusqu’à 03 h 26.
Le backend, le BO et le POS sont déployés ; la recette financière de production
et le premier shift ne sont pas encore vérifiés. Cette distinction ne vaut
ni certification générale des fonctions ni autorisation d’inventer un fond de caisse.

### Candidat et cibles observés

Le candidat Git est `b29c78ee771d857f919a390af5ae16971ef43922`.
Le BO est compilé depuis ce candidat ; les artefacts POS/Android proviennent de
`82d820c92750d060fecd01806f9caaa557dbc00d`. Les deux commits ont le même arbre
`250c8316b07c972267f54b908fda9494693b2138`.
La cible compilée et déployée est la production V3 `yjhhhmjgsmyzyymvixot`.

| Surface | Observation du 29 octobre | Limite |
|---|---|---|
| Backend | Paquet de 62 migrations appliqué atomiquement ; 15 Edge Functions livrées et relues | Aucune vente de test production |
| BO | Vercel READY, domaine https://backoffice.the-breakery.com ; connexion confirmée par Mamat | Aucun parcours financier authentifié complet |
| POS caisse | https://pos.the-breakery.com ; catalogue chargé, Mamat connecté, panier vide | Shift fermé, premier encaissement non vérifié |
| Service Windows | Tâche « Breakery V3 Production » Running sous Cashier ; santé HTTPS 200 | Redémarrage du PC non testé |
| POS1 | Navigateur appairé au terminal existant ; droits conservés ; heartbeat récent | Aucun droit ajouté |
| Imprimantes | Cinq heartbeats récents ; un envoi de ticket TEST accepté par le bridge | Sortie papier physique non observée ; tiroir non actionné |
| Écran client | État « CONNECTED TO CHECKOUT » observé après retour au POS | Parcours après paiement non testé en production |
| Samsung SM-X205 | Mise à jour conservant les données, version 1.6/code 7 ; APK relue et conforme ; écran PIN observé | Connexion authentifiée et contenu des files locales non vérifiés |
| CS30 | Appareil absent du relevé USB | Aucune mise à jour constatée dans ce lot |

À 03 h 25 UTC+8, commandes, paiements, remboursements et journaux sont à zéro.
Les paiements hors ligne restent désactivés. Les stocks initiaux restent à zéro
et la configuration autorise le stock global négatif ; cela ne prouve aucun inventaire physique.

### Installation caisse et empreintes

La release caisse est `C:/BreakeryV3/releases/b29c78ee-20261029`.
Le compte existant Cashier a reçu uniquement lecture/exécution et traversée du
dossier `C:/BreakeryV3/security/production-b29c78ee`, après accord explicite.
La tâche démarre à l’ouverture de session Cashier, avec reprise sur échec.
Apache conserve l’origine LAN et relaie le bridge sur 3001 ; Olsera est conservé.
Ces réglages ne prouvent pas une reprise après reboot.

| Artefact | SHA-256 relevé |
|---|---|
| Paquet SQL production, 687 808 octets | `c0f79a452a4ae0372079c819f93e848df0dc41c3b1c4bd3f09b25360b74e541e` |
| Entrée BO `index-CJy2xbpy.js` | `a9fd8eeeeb7679b83a18376a7f97e4cc5e9b44448e083d4137f159d3b55f3551` |
| Entrée POS servie `index-B6QcfkWC.js` | `d0bd05fbf0cce1e8c5beb5d0ee1b51a603e59550ea619953ea261c8fd733c2bb` |
| APK Samsung installée | `1ea52dc8849510643cf308745d4fd9a9fa10fb0bce021f804f1161bc6d19c6ed` |

Publication BO : [workflow réussi](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/40739207119),
déploiement `dpl_HitfVyNBWA8LEvmznsbW6Nawf8Bi`.
La CI du candidat rapporte 1 366 tests POS, 1 934 BO et un BO ignoré ;
la preuve pgTAP porte sur 298 fichiers avec deux assertions ignorées.
Ces résultats concernent le candidat, pas le diff local de reprise historique.

### Sauvegarde, reprise historique et réserves

La sauvegarde physique Supabase disponible est datée du 29 octobre à 00 h 04 UTC+8.
Mamat a explicitement accepté la réserve : aucun nouvel export natif complet ni
restauration fraîche n’est prouvé avant cette livraison. Un complément logique
chiffré a été conservé ; ce fichier partiel ne remplace pas un dump restaurable
complet. La sauvegarde quotidienne autonome n’est pas activée.

La décision d’importer les ventes historiques d’octobre remplace l’ancienne
consigne de conserver zéro vente. Au présent relevé, les imports réels et le
socle local d’import historique ne sont pas installés en production. Les produits
et recettes sont conservés ; aucune purge n’est effectuée.

Restent non vérifiés : ouverture du premier shift avec fond réel, premier
encaissement, sortie papier sur place, connexion Samsung authentifiée,
mise à jour CS30, reprise après reboot et sauvegarde quotidienne autonome.

### Preuves privées de ce relevé

Les justificatifs sont hors Git, sous le profil utilisateur, dans
`.codex/visualizations/2026/10/17/01a14a32-8220-7fd2-bd43-ffcff5d86720/` :
`production-cutover-backend-20261029.json`, `production-bo-verification-20261029.json`,
`production-edge-source-readback-20261029.json`,
`samsung-production-installed-observed-20261029.json` et les captures
`production-pos-live-paired-20261029.png`, `production-pos-print-test-20261029.png`,
`production-windows-service-observed-20261029.png`.
Le JSON backend relu après correction porte l’empreinte
`38c80a8b7df199386e36ddcf897c5abcadaf84d56f3ee1f2404fb7b4ea70322a`.
Il conserve l’ancien blocage Windows et les observations qui le lèvent.
Ces preuves privées ne sont pas transportées par un clone ; aucun secret, code
d’activation ou jeu de données client n’est ajouté à ce bilan.

## Complément du 8 octobre 2026 — lot 1 de préparation production

Statut documentaire : validé par Mamat le 9 octobre 2026.
Le lot termine un inventaire en lecture seule, pas une recette de production.
Les inconnues ci-dessous restent des conditions de départ non satisfaites.
Aucun démarrage applicatif, reboot, déploiement, installation sur appareil,
restauration ou essai créant une vente ou un paiement n'a été effectué.

### Sauvegardes et conservation

Observé directement dans le dashboard du projet `yjhhhmjgsmyzyymvixot` :
sept sauvegardes physiques quotidiennes du 1er au 7 octobre UTC, la dernière
au 8 octobre à 00:04:42 UTC+8. Le PITR est désactivé. Le dashboard précise que
les objets Storage sont exclus ; aucune sauvegarde n'a été téléchargée.
La liste visible ne prouve ni une restauration, ni la conservation contractuelle.

La restauration métier sur cible isolée, la copie externe des objets Storage,
des secrets, des configurations boutique et des files offline restent inconnues.
Les fichiers présents sur le PC ne prouvent pas une sauvegarde indépendante.
Le responsable et l'emplacement de conservation externe ne sont pas établis.

### Installations et exécution observées

| Composant | Observation directe datée du 8 octobre | Limite |
|---|---|---|
| POS conservé sur PC | `C:/BreakeryV3/releases/1fc54978/pos` : 122 fichiers conformes au manifeste, aucun fichier supplémentaire ; cible compilée production | SHA `1fc549787c0ae1b735553282747ce458c65b2815` déclaré par le manifeste ; provenance de compilation et application chargée non certifiées |
| Bridge corrigé conservé | Release `bridge-prod-printer-presence-20261008`, empreinte du `server.cjs` relevée | SHA source et intégrité complète des dépendances inconnus ; processus non observé |
| PC `Pos`, `192.168.1.92` | À 21:35:49 UTC+8, aucun processus Node ni écoute sur 3001/3443 ; runtime Node installé 24.13.1 | Observation ponctuelle ; pas de preuve TLS servi, de service actif ou de reprise après reboot |
| Démarrage Cashier | Raccourci vers `Desktop/breakery-caisse/demarrer-caisse.cmd`, port 3001 et dossier `pos-dist` de ce répertoire | Autre bundle que la release vérifiée ; asset d'entrée production, anciens assets dev présents ; leur présence ne prouve pas leur chargement |
| Samsung SM-X205 | ADB USB : POS 1.5/code 6, mise à jour rapportée 00:45:14 ; APK exact lu et ciblant production | Aucun processus POS détecté ; WebView/cache chargé et SHA source inconnus |
| CS30 Android 11 | ADB USB : POS 1.5/code 6, mise à jour rapportée 00:50:40 ; même APK que la Samsung | Aucun processus POS détecté ; WebView/cache chargé et SHA source inconnus |
| KDS et écran client | Aucune identité de bundle chargé établie sur les surfaces accessibles | Recette physique et versions chargées inconnues |

SHA-256 commun aux deux APK installés :
`e0814960e7d0ad856231aa3001671793c7b49738a358f11c3db73b81c73f6ca0`.
Les copies privées sont conservées sous `.release-manifests/android-delivery-20260930/`,
dans `installed-samsung-observed-20261008.apk` et `installed-cs30-observed-20261008.apk`.
Elles diffèrent des APK historiques du 30 septembre ; aucun SHA source ne leur
est attribué par déduction. L'ADB local a été démarré pour la lecture USB.

Certificat public sur disque pour `pos.the-breakery.com` : expiration le
29 décembre 2026 à 10:48:45 UTC+8. La tâche `Breakery V3 TLS Renewal` rapporte
un résultat 0 le 8 octobre à 03:08:46, selon l'horloge du PC distant.
Cela ne certifie ni le certificat servi, ni le prochain renouvellement.

### Écarts cloud et limites de livraison

Relecture directe à 21:38:33 UTC+8 sur production : `business_config` ne contient
aucune ligne, commandes et paiements sont à zéro. Les réglages métier ne sont
donc pas réputés initialisés ; l'ancien constat de paiements offline désactivés
ne vaut pas preuve d'une configuration métier effective.
L'inventaire des Edge Functions expose sept fonctions actives, dont le heartbeat,
mais pas `process-payment`, `refund-order`, `void-order` ou `cancel-unpaid-order`.

Rapporté par la conversation du 8 octobre : comparaison de 380 signatures SQL
applicatives sur dev, production et répétition, avec égalité des corps après
normalisation des seuls retours à la ligne. Ce résultat ne certifie pas les
données, les Edge Functions ou un parcours métier. Les sorties intégrales de
cette comparaison ne sont pas disponibles dans le justificatif local de reprise.
Le BO relevé sur `23fbbf0903c3ec136f0e63d9e6d3f6521c567c08` et le candidat Git
`17b2ea37112b277bcb69f521efff9e76dd27aaa8` restent des identités distinctes.
La preuve pgTAP du candidat n'est pas établie par ce lot ; aucune suite cloud
n'a été déclenchée pour compléter ce contrôle.

### Références de preuve et clôture

Les observations boutique, ADB et dashboard sont transcrites dans le justificatif
privé `.release-manifests/production-candidate-20261005/lot1-backups-installation-observed-20261008.json`.
La relecture cloud finale est conservée dans `lot1-production-final-observed-20261008.json`
du même dossier. Leurs empreintes sont restituées dans le bilan conversationnel.
Ces fichiers ignorés ne sont ni une sauvegarde DB, ni un export des captures,
ni un contenu transporté par un clone propre. Les observations brutes de l'UI
et de l'ADB restent dans la conversation ; les secrets et données clients ne
sont pas recopiés dans ce document.

L'inventaire est terminé avec réserves explicites. Les corrections de configuration,
le déploiement des fonctions manquantes et la répétition physique restent des
travaux ultérieurs exigeant leur propre périmètre et autorisation.
Les contrôles locaux du 8 octobre ont réussi : liens relatifs, miroirs agents,
garde des références documentaires interdites et `git diff --check`.
La garde signale une baseline préexistante trop permissive dans `kiosk-issue-jwt`,
laissée hors périmètre. Aucun test applicatif, pgTAP ou E2E n'a été exécuté.
La conservation du complément sur `docs/production-lot1-observations` est validée,
sans PR ni push ; la validation documentaire reste distincte d'une permission de bascule.

## Développement et livraison POS

Observé directement le 8 octobre 2026 : la
[PR #560](https://github.com/guichduh33-arch/The_Breakery_ERP/pull/560) est fusionnée
dans `ade24e2294ce0c6a742088ff72a7066b0aa2415c`, le 8 octobre à 02:58:57 UTC+8.
Le contrôle CI principal et la gouvernance de ce commit sont réussis dans le
[run 37670993875](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/37670993875).
Le contrôle Supabase Preview est ignoré ; ce n'est pas une preuve SQL.

Le relevé physique antérieur décrit les optimisations du panier et des
variantes, le préchargement des options tablette, le routage cuisine et la
présence des imprimantes. La fusion prouve la livraison Git du lot, pas son
installation intégrale sur les terminaux. Les mesures p95 PC/Android, les prix
avec client, les réponses promotionnelles désordonnées, la reconnexion et
l'écran client après paiement ne sont pas certifiés par ce relevé.

## Back-office et Vercel

| Observation | Date | Qualification et preuve | Limite |
|---|---|---|---|
| BO production sur le SHA `23fbbf0903c3ec136f0e63d9e6d3f6521c567c08` | 8 octobre 2026 | Observé directement : API Vercel, déploiement `dpl_6Vd7MVZYV8fo7DVR3eiKN6DcHMRE`, état READY, cible production | État Vercel ; bundle dans un navigateur et connexion non relus |
| Alias `backoffice.the-breakery.com` associé à ce déploiement | 8 octobre 2026 | Observé directement : API des alias du déploiement | Ni test HTTP ni parcours métier |
| Publication manuelle réussie sur ce SHA | 8 octobre 2026 | Observé directement : [run 37391497089](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/37391497089) | Résultat d'une publication datée, pas des changements ultérieurs |
| Tentative production du SHA de fusion #560 | 8 octobre 2026 | Observé directement : API Vercel, `dpl_4w5SWTLm5sDaEK25892dJM9Edwos`, état CANCELED | Fusion Git distincte d'une publication BO |

L'API projet a retourné `live: false` et une dernière tentative annulée.
Ces champs ne suffisent pas à conclure que le BO est indisponible : le
déploiement READY et ses alias ont été inspectés séparément. L'état réellement
servi au navigateur reste inconnu dans ce relevé.

## Supabase et données

| Cible | Référence | Dernière preuve disponible | Qualification et limite |
|---|---|---|---|
| V3 dev | `ikcyvlovptebroadgtvd` | Bilans et CI ; migration de garde rapportée le 5 octobre dans le [guide de coupure](pos-internet-outage.md#livraison-vérifiée-le-2026-10-05) | Rapporté ; schéma et fonctions actuels non relus |
| V3 répétition | `getctmbpjnrrjzncaqze` | Relevé de préparation du 29 septembre 2026 | Rapporté ; disponibilité, état actuel et conservation à décider |
| V3 production | `yjhhhmjgsmyzyymvixot` | [Imports et coûts des 6 et 7 octobre](production-v3-cutover.md) | Rapporté ; aucune certification actuelle de l'ensemble du schéma, des droits ou des données |
| Ancienne V2 | `abjabuniwkqpfsenxljp` | Identité historique | Ne reçoit pas la lignée V3 ; usage actuel inconnu |

Le MCP Supabase sous le préfixe imposé par AGENTS n'était pas exposé pendant
ce relevé. Aucune requête DB ni inspection de fonctions live n'a été effectuée.
Les identités ne prouvent pas la cible d'une application chargée.

Les imports rapportés ne constituent pas une ouverture réelle : les stocks
physiques et soldes restent à intégrer selon le bilan V3. Les coûts exclus
ou absents ne sont pas réputés validés. La restauration complète n'est pas
prouvée par ces imports ou par leurs essais sous rollback.

## Boutique, terminaux et matériel

Les observations suivantes sont rapportées par la note de reprise V3 et les
preuves locales datées. Aucun appareil boutique n'a été relu pendant ce relevé.

| Composant | Cible / identité | Date et version rapportées | Résultat rapporté | Limite |
|---|---|---|---|---|
| PC caisse / POS1 | PC `POS`, LAN `192.168.1.92`, V3 production | 7–8 octobre : PC servant POS et bridge | Appairage et présence observés ; Mesh utilisé comme télécommande | SHA/empreinte du POS réellement chargé inconnus ici ; reboot non éprouvé |
| Print bridge | V3 production ; `C:/BreakeryV3/releases/bridge-prod-printer-presence-20261008` | 8 octobre | Release corrigée démarrée ; premier paquet incomplet remplacé après remise temporaire de l'ancienne release | SHA et empreinte du bridge non établis ; service permanent non certifié |
| Galaxy Tab A8 SM-X205 | Tablette serveur, V3 production rapportée | 30 septembre : 1.4 / code 5 ; 7–8 octobre : 1.5 rapportée | Installation conservant les données ; ajout Fresh Juice / Orange observé dans le relevé récent | Empreinte de l'APK actuellement installée inconnue ; version seule insuffisante |
| CS30 Android 11 | Tablette serveur, V3 production rapportée | 30 septembre : 1.5 / code 6 ; 7–8 octobre : 1.5 rapportée | Installation ADB et activité observées ; pas une caisse | Bundle actuellement chargé non relu |
| KDS et écran client | Service local prévu par ADR-033 | Versions installées inconnues | Parcours locaux décrits dans le code et les bilans | Aucune recette actuelle complète |
| Imprimantes | Caisse `.8`, cuisine `.13`, waiter `.14`, display `.15`, barista `.32` sur `192.168.1.*:9100` | 7–8 octobre | Sondes TCP sans octet d'impression et enrichissement du registre rapportés | Aucune imprimante coupée ; aucune impression physique dans ce lot |
| EF heartbeat | `lan-heartbeat-batch`, V3 production | 8 octobre | Déploiement et présence BO rapportés | Version/corps/configuration live non relus |

La version Android ne désigne pas un bundle unique : le relevé du 30 septembre
distingue deux APK 1.4 de contenu différent. Le candidat des bundles Android
à cette date était `1fc549787c0ae1b735553282747ce458c65b2815` ; cela n'attribue
pas ce SHA aux applications modifiées ensuite.

Le relevé récent rapporte les deux tablettes devenues `stale` après arrêt de
leurs heartbeats, ainsi que les paiements hors ligne désactivés dans le BO.
Recontrôler ces états avant toute action. Aucun paiement n'a été créé pendant
les essais récents rapportés. Ces essais n'autorisent pas une vente future.

## Certificats, démarrage et retour arrière

Rapporté au 30 septembre : certificat public pour `pos.the-breakery.com`,
tâche de renouvellement testée et sonde HTTPS/WSS à `:3443` ; accès protégé
refusé sans identité appareil. Le certificat et les secrets sont hors Git.
Le serveur lit les fichiers TLS au démarrage ; rechargement, ACL et démarrage
permanent LocalService n'étaient pas acquis dans ce relevé. Leur état actuel
est inconnu. Apache et l'ancien service caisse étaient préservés.

La signature Android était identique pour les remplacements rapportés du
30 septembre, sans désinstallation. Le contenu des files offline n'était pas
inspecté ; la conservation des données ne certifie pas leur rejeu.

Observé directement le 8 octobre sur les artefacts locaux : les SHA-256 des
APK concordent avec `tablet-proof.json` et `cs30-proof.json` du dossier Android :

- APK tablette 1.4 : `105b885af39ea1e6faf67f53544ec628beb17a0b4d557e772c2d654da6eca58f`.
- APK V3 1.5 : `5e99d90dd6d045ab417f8176ab05431ae14add8b75b824e63e8c1ba2e71935d8`.
- Certificat public rapporté par ces preuves : `100d48b8b0070544183a6437fe4139f1bc54ebd8d82318af5e226833b26c1477`.

Ces empreintes identifient les fichiers locaux, pas les APK actuellement
chargées sur les appareils. Les preuves JSON rapportent la vérification des
versions après installation au 30 septembre ; aucun appareil n'est relu ici.

La remise temporaire de l'ancien bridge le 8 octobre prouve uniquement ce
geste rapporté. Aucun rollback général ni restauration DB complète n'est
certifié. Utiliser les limites du [retour arrière V3](production-v3-cutover.md#arrêt-et-retour-arrière)
avant de promettre une réversibilité.

## Conservation des preuves et transfert

| Preuve privée ou locale | Date | Emplacement déclaré | Empreinte / disponibilité |
|---|---|---|---|
| Imports catalogue, recettes et coûts | 6–7 octobre | `.release-manifests/production-candidate-20261005/` ; noms détaillés dans le bilan V3 | Non versionnés ; empreintes non relevées ici |
| APK et empreintes Android | 30 septembre, fichiers relus le 8 octobre | `.release-manifests/android-delivery-20260930/` | Non versionnés ; empreintes locales ci-dessus, appareil actuel non relu |
| Préparation, schéma et répétition | 29 septembre–5 octobre | `.release-manifests/v3-bootstrap/` et preuves locales mentionnées dans la note | Non certifiés comme dossier complet transférable |
| Note source de reprise | Jusqu'au 8 octobre | Ancien chemin `.release-manifests/v3-bootstrap/memoire-mise-en-production.md` ; historique Git | Observations transférées ; retrait validé par Mamat le 8 octobre |

Un clone transporte les documents commités, pas les justificatifs privés,
APK, accès, certificats ou chats locaux. La date, la référence et l'empreinte
d'un justificatif doivent accompagner son transfert privé autorisé ; aucun
secret ou jeu de données client ne doit être ajouté au bilan Git.

Mamat a validé le transfert et le retrait de la note source le 8 octobre 2026.
Les observations utiles sont reprises ici ; les préparations renvoient aux
procédures existantes. Les autorisations rapportées et anciennes premières
actions ne sont pas des permissions nouvelles. L'historique reste dans Git ;
ne pas y puiser une consigne plus ancienne contre les sources actuelles.
