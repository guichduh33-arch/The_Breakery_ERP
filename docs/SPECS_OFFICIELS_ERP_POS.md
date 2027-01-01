# Spécifications officielles — ERP / POS The Breakery

> **Source unique de vérité fonctionnelle.** Établie le **2026-11-09** à partir
> de l'audit intégral (`docs/audit-2026-11/`) et des 44 arbitrages rendus par
> Mamat.
>
> Ce fichier remplace les 20 fiches de `docs/objectifs/`, `docs/product/` et les
> rapports d'audit antérieurs, tous déplacés dans `docs/_archive_obsolete/`.
>
> **Hiérarchie de vérité inchangée.** `AGENTS.md` reste la loi du dépôt. Les
> décisions arbitrées vivent dans `docs/adr/` et y restent **immuables**. Ce
> fichier décrit *ce qui est* et *ce qui a été décidé* ; il ne remplace ni l'un
> ni l'autre. En cas de conflit : le code et le schéma établissent les faits,
> `docs/adr/` les décisions, ce fichier la synthèse.

## Comment lire ce document

Chaque énoncé porte une marque. **Ne jamais écrire de code sur un énoncé non
marqué.**

| Marque | Signification |
|---|---|
| **FAIT** | Vérifié en production le 2026-11-09, sur le corps live des fonctions ou par comptage. Opposable. |
| **RÈGLE** | Règle métier décidée par Mamat. Opposable, même si le code ne la respecte pas encore. |
| **À LIVRER** | Décidé, pas encore codé. Le détail et l'ordre sont dans `audit-2026-11/05_MASTER_PLAN_FINITION.md`. |
| **ABANDONNÉ** | Explicitement écarté. Ne pas rouvrir sans nouvel arbitrage. |
| **OUVERT** | Pas encore tranché. Ne pas deviner. |

---

## 1. Le produit

**FAIT** — Un ERP et un point de vente pour une boulangerie artisanale unique, à
Lombok (Indonésie). Monnaie IDR. Fuseau métier `Asia/Makassar` (UTC+8), posé
comme **constante de déploiement** au niveau de la base (ADR-019), pas comme un
réglage.

**FAIT** — Trois applications et quatre paquets partagés :

| Surface | Rôle | Hébergement |
|---|---|---|
| `apps/pos` | Caisse, écran cuisine, écran client, tablette de salle | LAN, servi par le PC boutique |
| `apps/backoffice` | Gestion, comptabilité, rapports | Vercel, `backoffice.the-breakery.com` |
| `apps/print-bridge` | Pont d'impression thermique, hub réseau local, serveur du bundle POS | PC boutique |

**FAIT** — Le POS n'est **jamais** publié sur Vercel (ADR-030, ADR-033). Un
fichier `apps/pos/vercel.json` existe mais aucun projet Vercel POS n'existe.

**FAIT** — L'interface parle **anglais**, les commentaires et la documentation
parlent **français**. Vérifié : zéro libellé français dans le JSX du
back-office. Aucune bibliothèque d'internationalisation, aucune garde CI sur la
langue.

---

## 2. Environnements

**FAIT** — Cibles Supabase :

| Environnement | Référence | État |
|---|---|---|
| Production V3 | `https://erp-api.the-breakery.com` | Supabase auto-hébergé VPS depuis le 21 décembre 2026, BO Vercel |
| Cloud V3 historique | `yjhhhmjgsmyzyymvixot` | Ouverture le 29 octobre 2026, lignée conservée et reprise explicite uniquement |
| DEV VPS | Pile arrêtée | Copie de sauvegarde PostgreSQL et fichiers active, qualification séparée |
| Dev V3 | `ikcyvlovptebroadgtvd` | Cloud officiel pour développement et CI |
| Répétition V3 | `getctmbpjnrrjzncaqze` | Disponibilité à recontrôler |
| Ancienne V2 | `abjabuniwkqpfsenxljp` | Historique, lignée incompatible |

**RÈGLE** — [ADR-078](adr/078-cibles-erp-vps.md). Une release exige l’origine VPS explicite,
le manifeste et les fichiers compilés concordants. Les trois constats ci-dessous
décrivent le Cloud avant la bascule, à recontrôler séparément sur VPS.

**FAIT** — Production Cloud historique : 133 tables, **RLS activée sur les 133**, 286 policies,
491 fonctions applicatives dont 445 `SECURITY DEFINER`. 17 Edge Functions
déployées sur 19 présentes au dépôt.

**FAIT** — La production Cloud initiale **n'a pas été construite par la lignée de migrations** :
elle vient d'un dump de schéma en 16 parties (candidat `aa7b34ed`, 2026-10-06)
puis de 21 paquets de livraison. Son journal ne compte que **37 entrées** pour
1 240 fichiers de migration au dépôt. **Savoir « quelle migration est appliquée
en production » n'a de réponse qu'au niveau du paquet, pas du fichier.**

**FAIT** — Au relevé Cloud initial, aucune tâche planifiée en production (`cron.job` vide), alors que la
base de dev en porte 9. Conséquences : deux vues matérialisées jamais peuplées,
aucune purge du rate-limit, aucune sauvegarde autonome, aucun envoi de
notification.

---

## 3. Activité réelle

**FAIT** — Du 2026-10-29 au 2026-11-08 : **110 à 140 commandes par jour**, **12
à 18 M IDR par jour**. Le 2026-11-02 n'enregistre que 3 commandes pour 570 000
IDR — **OUVERT** : fermeture de boutique ou panne de caisse, à confirmer.

**FAIT** — Volumétrie au 2026-11-09 :

| Objet | Nombre |
|---|---|
| Commandes | 5 033 (dont 4 171 issues de la reprise historique d'octobre) |
| Lignes de commande | 12 462 |
| Lignes de paiement | 4 716 |
| Écritures comptables | 11 855 en-têtes, 28 863 lignes, **0 déséquilibrée** |
| Mouvements de stock | 7 682 |
| Journal d'audit | 21 172 |
| Produits | 379, dont **249 suivis en stock** |
| Recettes | 809 lignes de nomenclature, 3 952 versions figées |
| Fournées | 495 unitaires, 282 lots groupés |
| Clients | 43, dont **21 en B2B** |
| Comptes utilisateurs | 11, tous actifs |

**FAIT** — Moyens de paiement réellement utilisés :

| Moyen | Opérations | Montant |
|---|---|---|
| EDC (terminal bancaire) | 1 994 | 254 611 000 IDR |
| Espèces | 1 672 | 160 192 000 IDR |
| QRIS | 1 019 | 149 338 000 IDR |
| Virement | 30 | 6 882 000 IDR |
| Carte | 1 | 55 000 IDR |

---

## 4. Configuration métier en vigueur

**FAIT** — Contenu réel de `business_config` (un seul enregistrement) :

| Réglage | Valeur | Commentaire |
|---|---|---|
| `tax_rate` | `0.1000` | PB1 à 10 % |
| `tax_inclusive` | `true` | **La taxe est incluse dans le prix affiché** |
| `timezone` | `Asia/Makassar` | Miroir ; l'autorité est le paramètre de session |
| `currency` | `IDR` | |
| `allow_negative_stock` | **`true`** | Le stock négatif est autorisé à la vente |
| `offline_payments_enabled` | **`false`** | **Toute la machinerie hors ligne est éteinte** |
| `enabled_payment_methods` | `cash, card, qris, edc, transfer` | GoPay, OVO et DANA existent dans le code et sont **désactivés** |
| `shift_variance_threshold_abs` / `_pct` | 50 000 IDR / 0,5 % | Seuil d'écart de caisse signalé |
| `shift_variance_pin_threshold_abs` / `_pct` | 200 000 IDR / 2 % | Au-delà, PIN manager exigé |
| `shift_denomination_count_enabled` | `false` | Comptage par coupure désactivé |
| `pin_max_failed` / `pin_lockout_minutes` | 5 / 15 | |
| `store_credit_expiry_months` | `0` | Les avoirs n'expirent jamais |
| `pos_opening_cash_presets` | `[500000]` | |
| `pos_quick_payment_amounts` | 25 000 → 250 000 | |
| `pos_discount_presets` | 5, 10, 15, 20, 25 % | |
| `display_showcase_product_ids` | **`[]`** | **La vitrine de l'écran client est vide** |
| `display_show_ready_orders` | `false` | |
| `kds_warning` / `urgent` / `auto_archive` | 5 / 10 / 5 minutes | Réglages **globaux**, pas par poste |
| `npwp`, `fiscal_address`, `phone`, `logo_url`, `alert_email` | **vides** | Les factures B2B n'ont aucune identité fiscale |
| `payment_method_fees` | `{}` | |
| `business_hours` | `{}` | |

**FAIT** — Deux seuils métier existent en base **hors** du dictionnaire de
réglages, donc non modifiables depuis l'interface :
`production_yield_variance_threshold_pct` = 0,15 et
`retail_tab_credit_limit_default` = 300 000 IDR.
**FAIT** — Le 2026-11-18, le retrait de la cause d'écart de rendement (`S2-08`)
supprime le premier seuil en dev. La production le garde jusqu'à la mise en
production de ce lot.

---

## 5. Droits d'accès

### 5.1 Les rôles réels

**FAIT** — La matrice de droits est de la **donnée**, éditable à chaud par le
propriétaire (ADR-031, ADR-032). 162 permissions au catalogue, 301 attributions.

| Rôle | Système | Permissions | Comptes | Créé le |
|---|---|---|---|---|
| `SUPER_ADMIN` | oui | 162 | mamat | 2026-10-06 |
| `ADMIN` | oui | 59 | Annisa, Riyanti, test | 2026-10-06 |
| `office` | non | 42 | **aucun** | 2026-11-06 |
| `CASHIER` | oui | 26 | Agus, Bambang, Enti ajah | 2026-10-06 |
| `Waiter` | non | 12 | Aini, Gafar, Jaka, Pito | 2026-10-25 |
| `MANAGER` | oui | **0** | **aucun** | 2026-10-06 |

**FAIT** — `MANAGER` est un rôle vide et inutilisé. `office` a été créé le
2026-11-06 et n'a aucun compte. Le compte `test` (ADMIN, 59 permissions) est
**assumé par Mamat**. Aucun compte de démonstration du dépôt n'est présent en
production.

**FAIT** — `Waiter` porte 12 permissions : lecture du catalogue, des clients, des
tables, de la vitrine et des appareils LAN, plus `sales.create`,
`pos.session.open` et `pos.session.close_own`. **Il ne peut pas encaisser** (pas
de `payments.process`).

**FAIT** — `CASHIER` porte `b2b.order.create` et `display.manage`.

### 5.2 Visibilité du stock et des comptes

**FAIT** — `is_business_owner_v1()` ne reconnaît que `role_code = 'SUPER_ADMIN'`
(2 comptes actifs en production au relevé du 2026-11-17). Les fonctions de
lecture du stock et des états financiers l'exigent, directement ou par une
fonction d'aide : tous les états de stock, l'inventaire, le bilan, le résultat,
la balance, le grand livre, la PB1, la marge.

**FAIT** — Les 3 comptes `ADMIN` **détiennent** `inventory.read`,
`reports.financial.read` et `reports.export` : ces permissions sont des lettres
mortes, la fonction les refuse.

**RÈGLE** — La visibilité du stock et des états financiers doit se piloter **par
permission**, pas par rôle codé en dur, pour redevenir déléguable depuis
l'écran RBAC.
**À LIVRER** — Remplacer le contrôle de rôle par `reports.inventory.read` pour
le stock et par `reports.statements.read` pour les états financiers, dans les
fonctions de lecture concernées (ADR-039, précision de Mamat du 2026-11-17).
Le rôle ADMIN ne gagne aucune visibilité à la livraison.

**FAIT** — Depuis le paquet 1 de `S1-08` (2026-11-17), les règles d'accès des
tables confidentielles lisent une permission : `reports.inventory.read` pour le
stock, `reports.audit.read` pour les journaux, `reports.statements.read` pour
les rapports Z. Les fonctions de lecture exigent encore le rôle propriétaire.

### 5.3 Authentification

**FAIT** — PIN à **6 chiffres**, non réglable. Verrouillage après **5** échecs
pendant **15** minutes, tous deux réglables. Hachage bcrypt.

**FAIT** — L'Edge Function `auth-verify-pin` émet un jeton HS256 d'une heure,
injecté par un *fetch wrapper* dans `packages/supabase`. Jamais de
`auth.setSession`, jamais d'en-tête `Authorization` brut sur le client.

**FAIT** — Les permissions sont figées dans l'écran **jusqu'au prochain
rechargement d'onglet**. Côté serveur, `has_permission` est une lecture vivante :
**un retrait de droit prend effet immédiatement** sur toute opération gatée. Un
bouton peut donc rester affiché alors que le serveur refuse.

**FAIT** — `has_permission` et les helpers qui identifient l'appelant exigent
un profil **non supprimé et actif** (en production depuis le 2026-11-12). La
désactivation et la réactivation d'un compte passent par la famille
`set_user_active`, gardée par `users.update` : elle clôt les sessions du
compte, refuse l'auto-désactivation et protège le dernier administrateur actif.
**RÈGLE** — Désactiver un compte doit couper ses droits immédiatement.

**ABANDONNÉ** — L'expiration automatique des PIN. Trois documents l'annonçaient
« déjà implémentée », dont l'ADR-006 : c'est faux et ce n'est pas voulu. La
désactivation de compte suffit, dès que la règle ci-dessus est livrée.

**FAIT** — Aucune connexion par e-mail et mot de passe n'existe. Les comptes
`auth.users` portent un mot de passe volontairement inutilisable. Une panne de
`auth-verify-pin` ferme les deux applications à tout le monde. **OUVERT** : faut-il
un chemin de secours pour les comptes ADMIN et plus.

---

## 6. Caisse et vente

### 6.1 Le chemin de l'argent

**FAIT** — Une vente neuve passe **toujours** par l'Edge Function
`process-payment`, qui appelle côté serveur la fonction de paiement courante. Le
POS n'appelle jamais cette fonction directement.

**FAIT** — Trois fonctions de money-path sont en revanche appelées **en direct**
depuis le navigateur, avec compensation documentée dans le code : le règlement
d'une commande existante, le report d'une commande en ardoise, et le règlement
d'une ardoise. Chacune porte sa clé d'idempotence. La règle d'`AGENTS.md` qui dit
« le POS n'appelle jamais la RPC directement » vise la **création** de vente.

**FAIT** — Ordre d'application des prix et remises, côté serveur, autorité unique :

1. Prix unitaire de base — ligne cadeau à 0, ligne de combo au prix du combo,
   sinon prix négocié du client, puis prix de sa catégorie, puis prix public.
2. Ajustements de modificateurs, relus serveur. Le montant envoyé par la caisse
   est ignoré. Une option inconnue fait refuser la vente.
3. Pour un combo : le prix est **écrasé** par le prix du combo plus les
   surcharges d'options plus les ajustements des modificateurs de composants
   (ADR-017).
4. Sous-total de ligne, arrondi à la centaine **après** empilement.
5. Moins la remise de ligne — montant envoyé par la caisse, **refusé** s'il est
   négatif ou supérieur au sous-total serveur de sa ligne.
6. Moins les promotions, chacune revalidée serveur et dont le montant doit être
   **strictement égal** à celui calculé par le serveur.
7. Moins le rachat de points : par paquets de points, chaque paquet vaut un bon
   (réglages de fidélité, ADR-064).
8. Moins la remise de commande — **montant libre envoyé par la caisse**.
9. Toute remise, de ligne ou de commande, exige un jeton d'autorisation à usage
   unique émis par Edge Function après vérification du PIN manager, et la
   permission `sales.discount` sur l'autorisateur.
10. Gardes étagées : total après promotions ≥ 0, rachat ≤ total après
    promotions, total ≥ 0.
11. Extraction de la PB1 (taxe incluse).
12. Points gagnés = partie entière de (montant éligible / montant d'une
    tranche). Le montant éligible exclut les lignes remisées et les lignes de
    combo Morning Delight, vaut 0 si le ticket entier porte une remise, et
    retire la valeur du bon utilisé (ADR-064).

**RÈGLE** — La remise de ligne doit être **plafonnée au sous-total serveur de la
ligne** concernée.
**FAIT** — Plafond en production depuis le 2026-11-14, sur la vente directe. La
vente d'une commande envoyée en cuisine bornait déjà sa remise de ligne.

**RÈGLE** — Le contrôle par PIN d'une remise est **systématique**, jamais
au-delà d'un seuil.

**FAIT** — Le PIN manager reste en mémoire après un paiement **échoué** : il
n'est effacé qu'au succès. Exposition mémoire seulement, jamais persistée.

### 6.2 Statuts de commande

**FAIT** — Les seuls statuts existants sont `draft`, `paid`, `voided`,
`pending_payment`, `completed`, `b2b_pending`. **Il n'existe ni `unpaid`, ni
`preparing`, ni `ready`, ni `refunded`** — ces trois derniers ont été tués par
l'ADR-025.

**FAIT** — Une ardoise est un `pending_payment` porteur de `outstanding_at`. Au
2026-11-09 : **6 ardoises ouvertes, 769 000 IDR**, la plus ancienne du
2026-11-03.

**RÈGLE** — L'ardoise d'un membre du personnel se règle par retenue sur
salaire, au prix public taxe PB1 comprise, sans encaissement : la créance
passe en charge de salaire et les commandes passent à l'état payé, brouillons
de tablette compris (ADR-066, décision de Mamat du 2026-12-09).

**FAIT** — Types de commande : `dine_in`, `take_out`, `delivery`, `b2b`.

**RÈGLE** — La reprise d'une commande de tablette en caisse **conserve
`pending_payment`** (décision de Mamat du 2026-12-03). Une commande partie en
cuisine et numérotée n'est jamais un `draft` (ADR-022). Ce qui distingue une
commande tablette en attente d'une commande reprise est la session de caisse
qui lui est rattachée, pas son statut.

**FAIT** — Au 2026-12-03, l'ancienne reprise remettait le statut à `draft`. La
correction (migration `20261203000001_tablet_pickup_keeps_pending_payment.sql`,
famille `pickup_tablet_order`) est appliquée en dev seulement ; elle repasse
en `pending_payment` les commandes tablette ouvertes restées en `draft`. Les
ardoises tablette déjà en `draft` le restent jusqu'à leur règlement : 9 en
production au relevé du 2026-12-03.

### 6.3 Sessions de caisse

**FAIT** — Statuts `open` et `closed` uniquement. Il n'existe **aucun** état de
recomptage. Une session ouverte par caissier **et** par terminal : l'ouverture
passe par la famille `open_shift`, qui exige un terminal de caisse actif, et un
index unique refuse une seconde session ouverte sur un terminal (migration
`20261119000002_s3_01_open_shift_terminal_required.sql`). Les sessions
antérieures à cette règle peuvent être sans terminal : 6 en production au relevé
du 2026-11-19, toutes clôturées, marquées comme telles et non rattachées.

**FAIT** — La clôture enregistre le comptage, l'attendu, l'écart, le comptage
carte et QRIS, les coupures et l'approbateur d'écart. Depuis la migration
`20261119000004_s3_02_freeze_shift_totals.sql`, elle fige aussi sur la session
les encaissements par moyen de paiement, le chiffre d'affaires et le nombre de
commandes, lus dans l'instantané du rapport Z ; un déclencheur refuse de les
réécrire tant que la session reste clôturée. Les sessions clôturées avant n'ont
pas de totaux figés.

**FAIT** — 22 sessions, **2 à cheval sur plusieurs jours**, la plus longue de
**75 heures**.

**RÈGLE** — Une session ne se clôture pas tant qu'une de ses commandes reste
ouverte et impayée sans être en ardoise ni en attente : le caissier l'encaisse,
la met en ardoise, la met en attente ou l'annule d'abord (décision de Mamat du
2026-11-16, après une commande tablette abandonnée à la clôture du 2026-11-16).
**FAIT** — La famille `close_shift` porte cette garde côté serveur depuis la
migration `20261116000004_open_orders_tabs_and_close_shift_guard.sql`. Une
commande en attente reste permise : l'attente est conçue pour franchir le shift.

**RÈGLE** — Une session ouverte depuis plus de 24 h déclenche une **alerte**, pas
une clôture automatique : clôturer sans comptage physique créerait un écart pire.
**RÈGLE** — Une session est unique **par terminal**, et le terminal est
obligatoire à l'ouverture.
**RÈGLE** — Les totaux par moyen de paiement, le chiffre d'affaires et le nombre
de commandes sont **figés** à la clôture.
**RÈGLE** — La dernière clôture peut être **annulée** par le propriétaire, ce qui
contre-passe l'écriture d'écart et remet la session en `open`.
**RÈGLE** — « La dernière » s'entend par terminal : aucune session plus récente
n'a été ouverte sur ce terminal. Un rapport Z signé interdit l'annulation ; elle
défait aussi le règlement du tiroir et retire le rapport Z brouillon. Elle est
refusée si l'argent déposé par la clôture a déjà quitté les fonds non déposés
(décisions de Mamat du 2026-11-19,
[ADR-043](adr/043-sessions-de-caisse-terminal-et-annulation-de-cloture.md)).
**RÈGLE** — Un utilisateur qui détient la permission de clôturer les sessions des
autres clôture, depuis le POS, la session ouverte d'un autre caissier ; sans
elle, on ne clôture que la sienne (même ADR).
**FAIT** — La famille `close_shift` porte cette garde, et la liste des sessions
en cours du POS propose la clôture à qui détient la permission (migrations
`20261119000004_s3_02_freeze_shift_totals.sql` et
`20261119000007_s3_01_close_other_shift_preview.sql`).
**FAIT** — L'alerte des 24 h : la liste des sessions en cours du POS marque une
session ouverte depuis plus de 24 h. Elle ne se voit qu'à l'ouverture de cette
liste ; aucune clôture automatique n'existe.
**FAIT** — L'annulation : la famille `undo_shift_close` (migration
`20261119000005_s3_03_undo_shift_close.sql`), PIN du propriétaire vérifié avec
verrouillage, trace `shift.close_undone` dans le journal d'audit avec l'état
d'avant. Le rapport des sessions du POS la propose au propriétaire sur une
session clôturée.
**ABANDONNÉ** — L'état intermédiaire `recounting` : remplacé par l'annulation de
clôture.
**OUVERT** — Le numéro de session lisible (`SHF-YYYYMMDD-NN`) : recommandé, non
tranché.

### 6.4 Hors ligne

**FAIT** — `offline_payments_enabled` = `false` : **la vente hors ligne est
désactivée en production.** Toute la machinerie existe et est testée (file
d'attente durable en IndexedDB, rejeu ordonné, quarantaine ADR-018), mais elle ne
s'arme pas.

**FAIT** — Quatre genres d'intention en file : envoi comptoir, encaissement
multi-règlement, encaissement espèces mono-règlement (**lecture seule**, plus
jamais émis) et commande de tablette. Format **append-only** : un genre publié ne
se supprime jamais.

**FAIT** — La décision 5 de l'ADR-018 est implémentée : un règlement
définitivement rejeté au rejeu affiche, sur l'écran de vente du POS, une alerte
**sans bouton de fermeture**, lue dans le registre durable de quarantaine. Elle
nomme le numéro local et la raison du serveur, et reste tant que l'enregistrement
existe. La tablette de salle n'encaisse pas et ne l'affiche pas.

**OUVERT** — Un article peut-il même entrer au panier hors ligne ? Le prix client
est demandé au serveur à chaque ajout et n'est pas préchargé. À confirmer en
boutique, cloud coupé, hub allumé.

---

## 7. Cuisine, tablette, écran client, impression

**FAIT** — **Trois** postes de dispatch : `kitchen`, `barista`, `display`, plus
`none`. Il n'existe ni quatrième poste, ni vue serveur consolidée, ni code
`hot_kitchen`.

**FAIT** — Les seuils d'âge de ticket et l'archivage automatique sont des
réglages **globaux**. Le son n'a qu'un interrupteur global, sans volume ni
réglage par poste.

**FAIT** — Le KDS fonctionne **hors ligne** : cache local, journal, rejeu et
réconciliation au retour du réseau.

**FAIT** — Le seul son existant est celui de l'écran cuisine. Il n'y a **aucun**
signal sonore au comptoir ni au back-office.
**À LIVRER** — Le son « commande prête » au comptoir.

**FAIT** — Une commande envoyée en cuisine est **verrouillée** : la retirer ou en
baisser la quantité exige un PIN et déclare une perte sur le différentiel
(ADR-010). La tablette de salle ne modifie ni n'annule une commande envoyée.

**FAIT** — L'écran client est une **fenêtre du même navigateur** que la caisse,
pas un client réseau. Posé sur un appareil séparé, il ne reçoit pas le panier. Il
reste la vitrine et la file de retrait. Aucun écran n'est appairé en production, et
la vitrine n'a aucun produit sélectionné.
**RÈGLE** — Ce fonctionnement est celui voulu. Les quatre réglages d'écran client
existants font le périmètre.
**ABANDONNÉ** — Le panier sur appareil séparé, la promo et les points en direct,
l'atténuation d'écran après inactivité.

**FAIT** — Impression : il **n'y a pas** de file d'attente persistante au sens
d'un rejeu automatique, mais il **y a** un journal persistant par terminal et un
bouton de relance manuelle par travail. Un ticket de poste déjà confirmé ne se
relance pas.

**RÈGLE** — *(Demande de Mamat, 2026-11-09.)* Avant le paiement, on peut
imprimer une **addition chiffrée** à présenter au client : le prix de chaque
ligne et les totaux. Celui qui l'imprime choisit l'imprimante : celle de la
caisse ou celle des serveurs. Elle s'imprime depuis la caisse **et** depuis la
tablette des serveurs *(précision de Mamat, 2026-11-09)*.
**À LIVRER** — Cette addition. Aujourd'hui elle n'affiche aucun prix, et pour
une commande de table elle sort toujours sur l'imprimante des serveurs.

**RÈGLE** — *(Demande de Mamat, 2026-11-09.)* Le nombre d'exemplaires du ticket
de commande imprimé sur l'imprimante des serveurs se règle, comme celui des
postes de préparation : un exemplaire par défaut, zéro pour ne pas imprimer
*(précision de Mamat, 2026-11-09)*.
**À LIVRER** — Ce réglage. Aujourd'hui ce ticket sort toujours en un seul
exemplaire.

**FAIT** — Le hub réseau autorise **par appareil** : code d'appairage à usage
unique, secret individuel, permissions par sujet, comparaison en temps constant
(ADR-034). Le modèle « secret partagé de boutique avec repli ouvert » n'existe
plus. TLS obligatoire au démarrage.
**À LIVRER** — Le runbook de mise en service du hub, éprouvé sur un poste neuf.
**FAIT** — Rédigé le 2026-11-20 :
[mise en service du hub réseau](runbooks/hub-reseau-mise-en-service.md). Aucun
poste neuf ne l'a encore suivi ; cette première mise en service en est la preuve.

**FAIT** — La coquille Android **refuse le trafic en clair par défaut** et
n'autorise qu'une liste d'hôtes nommés : les trois adresses de développement et
le seul hub de la boutique. C'est exactement ce que demande l'**ADR-029, ACTÉ**,
dont la conséquence 1 exige que cette autorisation reste étroite. Le schéma
`http` de la coquille est ce qui permet au bus LAN en `ws://` de passer : une
page servie en `https` ne peut pas l'ouvrir.

**RÈGLE** — Le LAN doit passer en HTTPS et WSS (**ADR-034**). Mais cet ADR porte
le statut **projet**, et il subordonne lui-même sa mise en production à un
certificat accepté par les terminaux, un compte de service, des ACL système et
une mise à jour coordonnée des terminaux. Il écrit qu'il n'autorise aucun
déploiement production ni installation boutique.
**À LIVRER** — Ce chantier entier, gouverné par l'ADR-034 et sa spécification
d'exécution `docs/specs/006x-lan-device-security.md`.
**Ne jamais retirer l'autorisation en clair seule** : la cuisine cesserait de
recevoir dès la première coupure d'internet, c'est-à-dire la panne même que
l'ADR-029 corrige.

**RÈGLE** — *(Demandes de Mamat, 2026-12-13 et 2026-12-14, ADR-072.)* Une
commande sur place reçoit un seul code Wi-Fi : deux appareils au plus, deux
heures, expiration à la fermeture. Le code se donne avant paiement (ticket
« Wi-Fi code » à la tablette, addition) et ressort sur le ticket payé ; toute
réimpression rend le même code. Rien pour une vente à emporter, livrée, B2B ou
annulée. Sans code disponible, le ticket sort sans ligne Wi-Fi.
**À LIVRER** — Ce code. Proposé en PR brouillon le 2026-12-14, appliqué sur la
base de test seulement.

---

## 8. Stock, inventaire, vitrine

### 8.1 Principes

**FAIT** — Le stock est un **ledger append-only** : une erreur ne se corrige pas
en réécrivant le passé, mais par un mouvement inverse daté. 19 types de mouvement
existent. Les écritures passent exclusivement par des fonctions
`SECURITY DEFINER` ; la RLS révoque la modification et la suppression.

**FAIT** — Le coût unitaire d'un mouvement est exprimé en **unité de base**
(quantité multipliée par le facteur, coût divisé par le facteur à la réception).

**FAIT** — Le coût moyen pondéré est recalculé par un seul déclencheur, sur les
réceptions et les entrées de production. Il **se réinitialise** — il ne se pondère
pas — quand le stock de départ est nul ou négatif. Il se pondère contre le stock
**au moment de la saisie**, pas à la date de réception.
**RÈGLE** — Ces deux comportements sont ceux voulus, gravés le 2026-11-18
([ADR-042](adr/042-comportement-cout-moyen-pondere.md)).

**FAIT** — Le stock négatif est autorisé à la vente (réglage global), **toujours
bloqué** pour une commande B2B quel que soit le réglage (ADR-036), et bloqué en
production sauf forçage sous permission dédiée (ADR-008). Depuis le 2027-01-01,
en dev et en production, la réception d'un bon de commande passe même si le stock
reste sous zéro après l'entrée.

**FAIT** — Depuis le 2026-11-14, sur les deux bases, une vente, une annulation,
un remboursement ou une perte sur commande annulée ne change plus le compteur
d'un produit dont le suivi est désactivé. Le mouvement de stock reste écrit : il
porte le coût des ventes. Le blocage B2B du stock négatif ne vise que les
produits suivis. Les compteurs dérivés avant cette date restent tels quels
(décision de Mamat du 2026-11-14) : 47 produits non suivis à compteur non nul en
production ce jour-là, dont un négatif.
**RÈGLE** — Le compteur d'un produit non suivi ne doit plus bouger.

### 8.2 Péremption et lots — **ABANDONNÉ**

**FAIT** — Contrairement à l'ADR-004, la mécanique de lots **tourne** : la
fonction qui écrit tous les mouvements de stock sélectionne les lots par date de
péremption et les consomme en premier entré premier sorti ; les lots sont créés à
chaque réception et à chaque fournée dès que le produit porte une durée de
conservation. 21 lots actifs au 2026-11-09, créés du 2026-10-31 au 2026-11-08,
**tous avec une date de péremption**. 8 produits portent une durée de
conservation. Les deux grilles du POS lisent les lots toutes les 60 secondes et
peuvent désactiver une tuile.

**RÈGLE** — **Pas de dates de péremption, pas de consommation premier entré
premier sorti.** L'ADR-004 reste la règle.
**À LIVRER** — Retirer le bloc de résolution de lot de la primitive d'écriture,
la création de lots déclenchée par la durée de conservation, la lecture POS et la
désactivation de tuile. Décider du sort des 21 lots existants.
**ABANDONNÉ** — Le rapport de rotation des périssables, dont la route survivait.
**FAIT** — Livré en dev le 2026-11-18 (`S2-01`, `S2-02`) : la primitive refuse
un lot fourni, réceptions et fournées n'en créent plus, les grilles du POS ne
lisent plus les lots, et le rapport de rotation est supprimé. La table des lots
reste en lecture seule, avec ses lignes historiques. La production attend la
mise en production de ce lot.

### 8.3 Vitrine

**RÈGLE** — **Le stock de vitrine n'influence pas le stock général : il est
dissocié. Il sert seulement à éviter les ventes sans stock disponible.**
Modifiée par l'[ADR-058](adr/058-comptage-vitrine-cloture-et-reserve-delight.md) :
le blocage de vente ne vaut plus que pour la réserve Delight (voir la règle
plus bas). La dissociation reste.

**FAIT** — Le code est conforme : aucune des six fonctions de vitrine ne touche
le stock général, n'écrit de mouvement général ni n'émet d'écriture comptable. Le
journal de vitrine distingue chaque type de geste.

**FAIT** — Du 2026-10-31 au 2026-11-08 : 1 416 ventes (−1 866,57 unités), 398
entrées (+2 491), 8 pertes déclarées (−14), **4 recomptages (−30)**.

**RÈGLE** — Le dernier shift du jour ne se clôture pas avant le comptage de la
vitrine. Le comptage est à l'aveugle ; l'écart est montré ensuite, avec un motif
et une note par produit perdu. La caisse ne montre aucune quantité de vitrine.
La vente d'un produit frais n'est plus bloquée par la vitrine : la règle
ci-dessus (« éviter les ventes sans stock disponible ») ne vaut plus que pour la
réserve Delight. La production enregistrée alimente la vitrine. Chaque produit
de vitrine a une règle de fin de journée, et les invendus désignés forment une réserve vendue seulement dans le combo Morning Delight
([ADR-058](adr/058-comptage-vitrine-cloture-et-reserve-delight.md), décisions
de Mamat du 2026-12-07).
Le dernier shift du jour est celui qui ferme à 17 h ou plus tard, heure de la
boutique ; un shift fermé plus tôt ne demande pas le comptage
([ADR-063](adr/063-dernier-shift-du-jour-apres-17h.md), décision de Mamat du
2026-12-09).
Une production saisie alors que le jour a déjà un comptage de vitrine ne va pas
en vitrine ; elle garde son effet sur le stock général, et le comptage suivant
règle la vitrine ([ADR-067](adr/067-production-saisie-apres-le-comptage-hors-vitrine.md),
décision de Mamat du 2026-12-10).
Le comptage du soir ne déclare plus de perte pour un produit jeté le soir ni pour
un produit à durée maximale : l'équipe déclare ce qu'elle jette. Seule la réserve
Delight non vendue le lendemain reste déclarée en perte par le comptage
([ADR-068](adr/068-comptage-sans-perte-automatique-sauf-reserve-delight.md),
décision de Mamat du 2026-12-11).
À la saisie d'une production d'almonds, l'équipe indique combien de pièces
viennent du frais : elles sortent de la vitrine du produit de base, sans toucher
le stock général. Les pièces en trop du comptage du soir sont signalées d'abord
au super admin seulement, dans la page Contrôles ; la caisse ne les montre pas
([ADR-079](adr/079-viennoiseries-fraiches-pour-almonds-et-surplus.md), décision
de Mamat du 2027-01-01).
**FAIT** — Depuis le 2027-01-01, la règle de l'ADR-079 est en production pour la
saisie au back-office et la page Contrôles. L'écran de production de la cuisine
ne demande pas encore les pièces venues du frais (limite écrite dans l'ADR-079).

**RÈGLE** — Chaque perte dit son origine : saisie par le personnel, ou
automatique (réserve Delight expirée au comptage). La revue des déclarations, le
rapport des pertes et la page Contrôles montrent cette origine ; une perte
automatique n'est pas attribuée à l'employé qui a fait le comptage. Elle attend
la revue du propriétaire comme toute autre perte
([ADR-069](adr/069-origine-des-pertes-automatique-ou-personnel.md), décision de
Mamat du 2026-12-12).
**À LIVRER** — La règle ci-dessus.

**RÈGLE** — Le Croffle n'est pas un produit de vitrine. Chaque Croffle vendu,
seul ou dans un Morning Delight, retire un Croissant de la vitrine. Les ventes
de Croissant salés en retirent un aussi ; celles de Croissant Almond n'en
retirent pas ([ADR-059](adr/059-croffle-retire-un-croissant-de-la-vitrine.md),
décision de Mamat du 2026-12-07).
**À LIVRER** — La règle ci-dessus.

### 8.4 Inventaire tournant

**FAIT** — Le comptage est à l'aveugle. L'attendu est figé **à l'ajout de la
ligne** ; l'écart est une colonne calculée ; la finalisation applique **l'écart**
au stock du moment. Tout ce qui bouge entre l'ajout et la finalisation est donc
compté deux fois. 3 inventaires, 2 finalisés.

**FAIT** — La finalisation exige le rôle propriétaire **et** refuse si celui qui
finalise a compté. Avec un seul compte propriétaire, un inventaire compté par
Mamat ne peut pas être finalisé.

**RÈGLE** — La finalisation **pose le stock à la quantité comptée** (valeur
absolue), conformément à l'ADR-027, **au moment de la création de
l'inventaire** : les mouvements enregistrés depuis restent appliqués
([ADR-073](adr/073-inventaire-photographie-a-la-creation.md), décision de Mamat
du 2026-12-14).
**RÈGLE** — Le propriétaire **peut** finaliser un inventaire qu'il a compté. La
séparation des tâches disparaît de l'inventaire, en connaissance de cause.
**À LIVRER** — Les deux règles ci-dessus.

### 8.5 Déclaration et approbation

**FAIT** — Les ajustements et les pertes de stock des rôles autres que le
propriétaire passent par un circuit **déclaration puis approbation** : le geste
ne touche le stock qu'après approbation du propriétaire. La règle est gravée
depuis le 2026-11-18
([ADR-041](adr/041-circuit-declaration-approbation-stock.md)).
**3 déclarations étaient en attente** au relevé du 2026-11-09.

**FAIT** — Sur la base dev depuis le 2026-12-08, et en production depuis le
2026-12-09 (base et back-office), un ajustement ou une perte saisi par le
propriétaire est approuvé à son nom dès la saisie, marqué comme revu par son
déclarant et tracé dans le journal d'audit. Le propriétaire peut aussi approuver
ou rejeter lui-même ses déclarations en attente
([ADR-062](adr/062-ajustements-et-pertes-du-proprietaire-sans-seconde-verification.md)).

**RÈGLE** — Le circuit est voulu, avec une cadence de traitement de la file. Pas
d'alerte automatique.
**RÈGLE** — Un ajustement ou une perte de stock fait par le propriétaire touche
le stock dès sa saisie, sans seconde vérification ; l'exemption est tracée. Les
autres rôles gardent le circuit
([ADR-062](adr/062-ajustements-et-pertes-du-proprietaire-sans-seconde-verification.md),
décision du 2026-12-08).
**À LIVRER** — Le traitement des déclarations en attente (3 au relevé du
2026-11-09).
**OUVERT** — La valeur de la cadence.

### 8.6 Motifs de perte

**FAIT** — La production a une liste fermée de motifs : `mis_baked`,
`poor_proofing`, `cosmetic`, `demo`, `recipe_test`, `tasting`.

**FAIT** — Sur la base dev depuis le 2026-11-14, et en production depuis le
2026-11-15 (base, back-office publié et caisse installée), la liste reçoit `expired`,
`leftover`, `damaged` et `other` (décision de Mamat du 2026-11-14) et devient
commune à la production, au stock et à la vitrine. Une perte de stock, une perte
de vitrine et une perte du comptage de vitrine du jour portent un motif de cette
liste et une note facultative ; `other` exige une note. Un motif hors liste est
refusé par la base. Les pertes d'avant gardent leur texte, sans motif : elles se
lisent « non précisé ».

**RÈGLE** — Les pertes de stock et de vitrine doivent avoir une **liste fermée**
de motifs, côté base, comme la production.
**FAIT** — En production, les anciennes versions des fonctions de perte sont
retirées depuis le 2026-11-15 : la base n'accepte plus de perte sans motif de la
liste. Aucune perte n'a encore été saisie à l'écran depuis cette livraison.

### 8.7 Alertes

**FAIT** — L'alerte de stock bas ne peut pas se déclencher : **245 des 249
produits suivis ont un seuil à zéro**, et aucune adresse de notification n'est
configurée. L'écran affiche une liste vide qui se lit comme « tout va bien ».

**RÈGLE** — L'écran doit **dire qu'il ne sait pas** : bandeau comptant les
produits suivis sans seuil. Pas de promesse d'e-mail.
**FAIT** — Le bandeau : l'onglet de stock bas compte les produits actifs suivis
dont le seuil est à zéro, et ne dit plus « tout est au-dessus du seuil » tant
que ce compte n'est pas nul.
**À LIVRER** — La saisie des seuils par Mamat.

### 8.8 Abandonné dans ce domaine

**ABANDONNÉ** — La réservation de stock (table, fonctions, module de calcul et
les deux filtres d'écran qui ne ramènent jamais rien). Les transferts entre
zones, supprimés par l'ADR-027. Les allergènes, supprimés par l'ADR-011 : **ne
pas rebâtir**.
**FAIT** — Depuis le 2026-11-18, la réservation de stock n'existe plus, en dev ni
en production : table, vue de disponibilité, fonctions, module de calcul et
filtres retirés. Les deux types de mouvement de réservation restent dans
l'énumération du registre du stock, qui ne perd aucune valeur.

---

## 9. Production et recettes

**FAIT** — Nomenclature avec sous-recettes, versions figées à chaque changement,
pourcentages boulanger, semi-finis stockés. La cascade de production **s'arrête
au premier intermédiaire suivi en stock** (ADR-016), côté serveur comme à
l'affichage.

**FAIT** — Le calcul du **coût de revient** reste hors de cette règle et descend
jusqu'aux feuilles. Écart connu de l'ADR-016, jamais mesuré.

**FAIT** — L'annulation d'une fournée contre-passe le stock et les écritures mais
**ne défait pas le coût moyen** qu'elle a posé.
**OUVERT** — Restaurer le coût antérieur : recommandé, non tranché.

**FAIT** — Une fournée dont une partie est déjà vendue ne peut pas être annulée,
et le message d'erreur renvoie vers un ajustement qui ne corrige que le produit
fini : la matière consommée à tort reste sortie.
**RÈGLE** — Un ajustement de stock doit pouvoir porter **à la fois** sur le
produit fini et sur les matières, saisi par le propriétaire.
**À LIVRER** — Ce chemin de correction.

**FAIT** — Le chiffrage du manque avant une fournée n'est visible **que** par le
propriétaire ; le boulanger voit les quantités requises et découvre la pénurie au
refus serveur. Levé par la règle de visibilité par permission (§5.2).

**FAIT** — Les suggestions de production couvrent **3 jours**, en dur, et
l'arrondi est entier.
**RÈGLE** — La quantité suggérée s'arrondit au pas métier (douzaines, dizaines).
La couverture reste à 3 jours.
**À LIVRER** — L'arrondi, en production.
**FAIT** — Développé en dev le 2026-11-20 (`S3-09`) : un pas facultatif par
produit, réglé dans l'onglet des suggestions de production ; la quantité
suggérée s'arrondit au pas supérieur. La production attend la publication.

**ABANDONNÉ** — Le suivi des causes d'écart de rendement : l'écran de saisie
n'était importé par personne. Les trois composants, leurs tests et le réglage de
seuil sont à supprimer. Les rapports montreront l'écart **sans** la cause.
**FAIT** — Écart relevé le 2026-11-18 : l'écran de saisie de la cause **est**
importé par le formulaire de production, qui l'ouvre au-delà du seuil et envoie
la cause à la fonction d'enregistrement. La décision reste ; son retrait touche
ce parcours.
**FAIT** — Retiré en dev le 2026-11-18 (`S2-08`) : le formulaire de production
n'ouvre plus l'écran de cause, le seuil est supprimé, et le rapport de rendement
montre l'écart sans cause. La production attend la mise en production de ce lot.
**ABANDONNÉ** — Le planning de production hebdomadaire : table et fonction sans
aucun appelant, zéro ligne en production.
**FAIT** — Retiré le 2026-11-18, en dev et en production.

---

## 10. Achats et fournisseurs

**FAIT** — Cycle de vie réel d'un bon de commande : `draft`, `pending`,
`partial`, `received`, `cancelled`. Il n'existe ni `sent`, ni `confirmed`, ni
`partially_received`. La réception partielle existe, sous le nom `partial`.

**FAIT** — 123 bons de commande, 119 réceptions, 51 paiements fournisseur.

**FAIT** — La TVA d'une réception est **non récupérable** et foldée dans le coût
du stock, ce qui est correct pour un statut NON-PKP (ADR-003, ADR-005).

**FAIT** — Une réception erronée n'a **aucun** geste de correction. L'annulation
du bon est refusée dès qu'une réception existe et renvoie vers un retour
fournisseur inexistant.
**RÈGLE** — Une réception doit pouvoir être **annulée**, en contre-passant le
mouvement de stock, le coût moyen et la dette fournisseur.
**À LIVRER** — Cette annulation. La marchandise avariée rendue au fournisseur
reste sans chemin : à noter comme limite.
**FAIT** — Développée en dev le 2026-11-20 (`S3-05`) : action « Cancel receipt »
sur chaque réception. Une réception payée au comptant reste refusée, faute de
chemin pour annuler un paiement fournisseur. La production attend la
publication.
**FAIT** — Livré en production le 2026-11-27 (ADR-048) : la contre-passation du
paiement remet le solde payé à zéro, et l'annulation de la réception, qui lit
ce solde, redevient possible.

**FAIT** — Jusqu'au 2026-11-20, ni frais de port, ni escompte n'existaient sur
un bon de commande : une facture avec port ne pouvait pas être saisie à son
montant réel.
**RÈGLE** — Les frais de livraison **et** les escomptes (global et par ligne)
doivent exister, le port étant réparti au prorata sur les lignes.
**FAIT** — Livrés en production le 2026-11-20 (`S3-06`, PR #752) : escompte
par ligne, escompte global et port sur le bon ; port réparti au prorata de la
valeur des lignes, au centime, et intégré au coût du stock à la réception. Le
port se saisit tel que facturé : le système n'y ajoute pas de PPN. Au relevé du
2026-11-21, aucun bon de production ne porte encore de port ni d'escompte.
Preuves datées dans le
[runbook des environnements](runbooks/etat-environnements.md).

**RÈGLE** — Une seule réponse à « combien je lui dois », celle du journal des
paiements.
**FAIT** — La fiche fournisseur lit le journal des paiements, avec la règle du
rapport : bons reçus, hors imports historiques, total moins paiements, compté
s'il reste positif. Un bon non reçu ne porte pas de dette. Le montant « en
retard » de l'onglet des paiements suit encore l'ancienne règle de livraison
attendue.

**RÈGLE** — Un paiement fournisseur porte la date réelle du décaissement,
choisie à la saisie : elle date le paiement, son écriture et le contrôle de
période. La saisie ne retient jamais le jour courant par défaut (ADR-048).
**RÈGLE** — Plusieurs bons d'un même fournisseur se règlent en un seul
paiement (ADR-048).
**RÈGLE** — Un paiement fournisseur erroné se corrige par une
contre-passation, réservée au super admin sous son PIN avec motif, datée du
jour d'origine et refusée si cette période est fermée. Un paiement déjà
rapproché avec la banque reste contre-passable (ADR-048).
**RÈGLE** — Chaque bon de commande montre l'historique détaillé de ses actions,
avec la date, l'heure et l'auteur (ADR-048).
**FAIT** — Livrés en production le 2026-11-27 : champ « Paid at » obligatoire sur
le paiement d'un bon ; action « Pay several orders » sur l'onglet des paiements
de la fiche fournisseur, répartie du bon le plus ancien au plus récent ; action
« Reverse » par paiement, visible du super admin, qui ajoute au grand livre une
ligne négative et une écriture inverse ; section « Activity » sur la fiche du
bon, lue dans le journal d'audit. La famille `record_po_payment` garde côté
serveur un défaut à l'instant courant. Preuves datées dans le
[runbook des environnements](runbooks/etat-environnements.md).

**RÈGLE** — Le super admin peut corriger un bon de commande déjà reçu et/ou
payé, en cas d'erreur, par une correction guidée sous son PIN avec motif : les
paiements sont contre-passés, les réceptions annulées, puis le bon redevient
modifiable ; réception et paiement se refont ensuite. Rien n'est modifié sur
place (ADR-050).
**FAIT** — Développée en dev le 2026-11-28 (ADR-050) : action « Correct order »
sur la fiche du bon. La production attend la publication.

**RÈGLE** — Un bon de commande non reçu doit pouvoir être annulé, y compris
après une correction guidée ou l'annulation de ses réceptions : une réception
annulée ne bloque plus l'annulation du bon (décision de Mamat du 2026-11-29).
**FAIT** — Développée en dev le 2026-11-29 (famille `cancel_purchase_order`,
migration `20261129000002_cancel_purchase_order_v2.sql`) : seules une réception
active ou un paiement non contre-passé bloquent l'annulation ; jusque-là, toute
réception, même annulée, la bloquait, et un bon payé d'avance pouvait être
annulé avec son paiement. Aucun geste ne supprime un bon : l'annulation le
garde dans la liste. La production attend la publication.
**FAIT** — Livrée en production le 2026-11-29 (back-office `54bffbb6`) ; la
version précédente est retirée. Preuves datées dans le
[runbook des environnements](runbooks/etat-environnements.md).

**RÈGLE** — Les montants d'achat s'expriment en rupiah entières (ADR-051) ; un
écart d'au plus 2 000 IDR entre la banque et le grand livre se solde au
rapprochement sur le compte 4960 « Rounding differences » (ADR-054).
**FAIT** — Le seuil de 2 000 IDR est développé en dev le 2026-12-02 ; la
production garde le seuil d'un rupiah jusqu'à la publication.
**FAIT** — Livré en production le 2026-12-02 (back-office `cd0051ef`) ; la
version au seuil d'un rupiah est retirée de la base.
**FAIT** — Au relevé de production du 2026-11-28, 33 bons, 31 réceptions et 22
paiements fournisseurs portent des centimes.
**FAIT** — Le solde de l'écart au rapprochement est développé en dev le
2026-11-29 ; la prévention sur les nouveaux bons reste à livrer.

**RÈGLE** — Chaque écran des achats distingue les dates d'un bon : création de
la saisie, jour de commande, livraison prévue, réception, jour réel du paiement
et instant de saisie du paiement, sous les mêmes noms partout.
**FAIT** — Harmonisé en dev le 2026-11-28 sur la liste des bons, la fiche du
bon, la fiche fournisseur, l'onglet achats d'un article, le rapport des
paiements fournisseurs et le détail des lignes d'achat. La production attend la
publication.

**RÈGLE** — La facture déposée sur un bon de commande est lue automatiquement
et comparée au bon : quantités, prix unitaires, remises, frais de livraison et
taxe. Un écart corrige le bon d'après la facture. Une facture illisible
déclenche une alerte qui demande une photo plus nette (ADR-070).
**RÈGLE** — Un bon de commande ne se réceptionne que si sa facture est déposée
et vérifiée, à crédit, au comptant ou en achat direct. Seul le super admin
débloque la réception d'un bon non vérifié, sous son PIN avec motif ; une
facture illisible ne se débloque pas, elle se redépose. Les imports historiques
et les bons exemptés de facture restent hors contrôle (ADR-070).
**RÈGLE** — Une facture lue illisible se redépose, même sur un bon déjà payé ;
l'ancien fichier est conservé et le remplacement est tracé. Hors ce cas, la
facture d'un bon payé reste verrouillée (ADR-037, ADR-070).
**FAIT** — Développé en dev le 2026-12-12 (ADR-070) : Edge Function
`verify-po-invoice`, déblocage par la famille `override_po_invoice_check`, refus
serveur `invoice_verification_required` de toute réception d'un bon non
vérifié. Une correction ne s'applique qu'à un bon en attente sans réception ni
paiement ; sinon le bon est signalé à revoir. Le redépôt d'une facture
illisible sur un bon payé passe par les familles `set_po_invoice` et
`can_upload_po_invoice`. La clé du service de lecture n'est pas posée en dev.
La production attend la publication.

---

## 11. Comptabilité et taxes

### 11.1 Régime fiscal

**FAIT** — Statut **NON-PKP** : pas de TVA nationale en sortie. Taxe locale
**PBJT / PB1 à 10 %, incluse dans le prix** (`total × 10 / 110`), juridiction
Lombok Tengah (ADR-003, ADR-005).

**FAIT** — La PB1 crédite le compte **2110 « PB1 (10%) Payable »**, et lui seul.
Le compte 2143 existe, est actif et postable, et n'est la cible d'aucun mapping.
Le compte 2142 « VAT Output » est actif, postable et agrégé au bilan avec la taxe
à payer, dans un plan NON-PKP.
**RÈGLE** — Désactiver 2143 et 2142, comme 1151 l'a été.
**À LIVRER** — Les deux désactivations.

**RÈGLE** — **La vente B2B n'est pas assujettie à la PB1.** Exonération
confirmée, gravée le 2026-11-18
([ADR-040](adr/040-exoneration-pb1-ventes-b2b.md)).
**OUVERT** — Le traitement de la PB1 déjà portée par les commandes B2B de la
reprise historique.
**FAIT** — Chiffre d'affaires B2B 63 534 500 IDR, dont 4 181 133 IDR portent une
PB1 issue de la reprise historique d'octobre.

### 11.2 Plan de comptes réel

**FAIT** — Les comptes mouvementés sont `1110` Caisse, `1111` Petite caisse,
`1112` Banque, `1115` Attente QRIS, `1116` Attente carte, `1131` Clients,
`1132` Clients B2B, `1141` Stock général, `1142` Matières premières,
`1143` Produits finis, `2110` PB1 à payer, `2141` Fournisseurs,
`2210` Fidélité, `2220` Avoirs client, `2230` Avances client, `3100` Capital,
`3110` Prélèvements, `4100` Ventes, `4131` Ventes B2B, `4510` Produit
d'ajustement, `4900` Remises, `4910` Gain d'écart de caisse, `4920` Avoirs
périmés, `5110` Coût de production, `5210` Pertes, `5910` Perte d'écart de
caisse, `6111`-`6117` et `6190` Charges, `6510` Charge d'ajustement,
`6520` Créances irrécouvrables. 46 mappings événement vers compte.

**Les comptes `1120`, `1300`, `1400`, `5200` et les douze comptes de charge
annoncés par les anciennes fiches n'existent pas.** `2100` et `5100` existent
mais sont des groupes non postables. `4900` est un **contre-produit** (remises),
pas un produit exceptionnel.

### 11.3 Le défaut structurel à corriger

**FAIT** — **La vente ne produit aucune écriture de coût de revient.** Le
déclencheur comptable des mouvements de stock ne traite pas le type `sale`.
Conséquences mesurées au 2026-11-09 :

| Compte | Solde |
|---|---|
| `4100` Ventes | **529 959 445 IDR** |
| `5110` Coût de production | **1 700 IDR** |
| `5210` Pertes | 122 900 IDR |
| `1141` Stock général | **+283 800 003 IDR** |
| `1142` Matières premières | **−34 767 500 IDR** (actif à solde créditeur) |
| `1143` Produits finis | **+34 765 800 IDR** |
| `1115` Attente QRIS | **+152 165 000 IDR**, jamais soldé |
| `1116` Attente carte | **+254 666 000 IDR**, jamais soldé |
| `1112` Banque | **−130 180 205 IDR** |
| `4510` Produit d'ajustement | **−91 225 600 IDR** |

**FAIT** — La chaîne des comptes de stock ne se raccorde pas : les achats
débitent `1141`, la production consomme `1142` que rien n'alimente, produit
`1143` que rien ne solde, et la vente ne touche rien.

**RÈGLE** — **La vente doit reconnaître le coût de revient** et relever le stock.
La chaîne de comptes doit être raccordée : achats vers matières premières,
production vers produits finis, vente vers coût des ventes.
**À LIVRER** — Ce chantier, qui conditionne tout résultat et tout bilan.

**RÈGLE** — Un règlement B2B doit utiliser **la même** table moyen-vers-compte
que la vente (ADR-013 décision 3). Aujourd'hui un règlement B2B en QRIS va en
banque alors qu'une vente QRIS va au compte d'attente.
**À LIVRER** — Unifier, **avant** tout rapprochement bancaire.

**RÈGLE** — Un règlement B2B porte la date réelle d'encaissement, choisie par
l'opérateur à la saisie : elle date le règlement, la facture qu'il solde et son
écriture. La saisie ne retient jamais le jour courant par défaut (décision de
Mamat du 2026-11-26).
**FAIT** — L'écran d'enregistrement d'un règlement B2B du back-office refuse
l'envoi d'une saisie neuve tant que cette date est vide ; une tentative en
attente est rejouée telle qu'elle a été enregistrée. La famille `record_b2b_payment` garde
côté serveur un défaut à l'instant courant lorsque l'argument est omis.

**RÈGLE** — Une ligne de relevé bancaire peut être reliée à une écriture du
compte banque datée hors de la période du relevé, avant comme après (ADR-053).
**FAIT** — Développé en dev le 2026-12-02 ; la production attend la publication.
**FAIT** — Livré en production le 2026-12-02 (back-office `cd0051ef`). Aucun
lien hors période n'y a encore été fait à cette date.

**RÈGLE** — Une écriture posée par le rapprochement bancaire se contre-passe
depuis le rapprochement ; la contre-passation rend ses lignes de relevé et ses
lignes du compte banque (décision de Mamat du 2026-12-06, ADR-057).
**FAIT** — Développée en dev le 2026-12-06 (ADR-057) : action « Reverse » de
l'historique du relevé, sous PIN et motif. Non publiée en production à cette
date.

**RÈGLE** — Le rapprochement bancaire trie les lignes du relevé et du compte
banque par montant ou par nom, nomme le client, le fournisseur ou le
bénéficiaire de chaque écriture, signale les écritures enregistrées comme
payées ou encaissées sans ligne correspondante sur le relevé, et automatise au
maximum le rapprochement dès l'import du relevé (demande de Mamat du 2026-12-09).
**FAIT** — Développé en dev le 2026-12-09 : tri par date, taille du montant ou
nom ; tiers résolu depuis la source de l'écriture ; liste des écritures sans
ligne de relevé, à vérifier au-delà de 5 jours ; suggestions selon les règles
d'ADR-061 bornées au relevé, reliées toutes par « Match all » après une
confirmation, sans liaison automatique (ADR-061). Non publié en production à
cette date.

**RÈGLE** — Les comptes d'attente doivent être soldés par le **rapprochement
bancaire**, mois par mois depuis l'ouverture.
**À LIVRER** — Les 4 fonctions de rapprochement absentes de la production, puis
le rapprochement lui-même.

### 11.4 Écritures par événement

**FAIT** — Émetteurs réels, après vérification des corps live :

| Événement | Débit | Crédit |
|---|---|---|
| Vente payée | compte du moyen de paiement, une ligne par règlement | Ventes + PB1 |
| Correction du moyen d'un règlement (ADR-046) | compte du nouveau moyen ; gain d'écart (réduit) si le shift est clos et le nouveau moyen est espèces | compte de l'ancien moyen ; perte d'écart (réduite) si le shift est clos et l'ancien moyen est espèces |
| Annulation | Ventes + PB1 (+ fidélité si rachat) | comptes des règlements |
| Remboursement | Ventes + PB1 | compte du règlement |
| Remise | Remises | contre-produit |
| **Coût de la vente** | **aucune écriture** | — |
| Perte de stock | Pertes | Stock général |
| Production, sortie matière | Coût de production | Matières premières |
| Production, entrée produit | Produits finis | Coût de production |
| Ajustement, inventaire | Stock ou charge d'ajustement | Produit d'ajustement ou stock |
| Réception | Stock général (sous-total + TVA) | Fournisseurs |
| Paiement fournisseur | Fournisseurs | **petite caisse si espèces**, sinon banque |
| Dépense approuvée | compte de la catégorie, montant TTC | Fournisseurs si crédit, **sinon petite caisse immédiatement** |
| Écart de caisse | Perte d'écart | Gain d'écart |
| Avoir client | selon le geste | Avoirs client |
| Vente B2B | Clients B2B | Ventes B2B, **taxe à zéro** |

**RÈGLE** — Seul le super admin corrige le moyen d'un règlement de vente de la
caisse actuelle, sous son PIN et avec un motif. L'écriture d'origine reste
intacte, le rapport Z et les totaux figés du shift aussi ; un règlement déjà
rapproché avec la banque ne se corrige pas (décision de Mamat du 2026-11-23,
ADR-046).

**RÈGLE** — Toute dépense payée en espèces, charge ou paiement fournisseur,
sort de la **petite caisse** (`1111`), jamais du compte d'encaissements non
déposés (`1110`). Décision de Mamat du 2026-11-15.
**FAIT** — Le changement est prospectif : les paiements fournisseurs en espèces
postés avant lui restent crédités au `1110`.

**FAIT** — Un mouvement dont la valorisation est nulle n'émet **aucune**
écriture. 14 produits suivis sont à coût zéro.
**RÈGLE** — Ce comportement doit être écrit comme une limite assumée.

### 11.5 Périodes fiscales

**FAIT** — Statuts `draft`, `open`, `closed`, `locked`. Il n'existe pas de
`pending_closure`. Le contrôle de période est appelé par **tous** les émetteurs,
**y compris l'écriture de vente** : clôturer le mois en cours **arrête la
caisse**. 24 périodes, **toutes ouvertes**, jusqu'au 2027-12-31 (relevé de
production du 2026-12-01).

**RÈGLE** — Une réouverture de période doit exister, réservée au propriétaire,
sous PIN et tracée.
**FAIT** — Livrée par le lot `S1-03` (famille `reopen_fiscal_period`), présente
en production au 2026-12-01 : propriétaire seul, sous PIN, tracée. Une période
verrouillée, ou d'un exercice clôturé, ne se rouvre pas.

**RÈGLE** — Verrouiller une période et la rouvrir exigent un motif ; la clôture
simple du mois n'en exige pas. L'écran des périodes montre qui a clôturé ou
verrouillé chaque période, et quand (décisions de Mamat du 2026-12-01,
ADR-052).
**À LIVRER** — Le motif obligatoire et l'affichage des auteurs.
**FAIT** — Développé en dev le 2026-12-01 (ADR-052) : motif exigé au
verrouillage et à la réouverture, auteurs et motif affichés sur l'écran des
périodes. Non publié en production à cette date.
**FAIT** — Livré en production le 2026-12-01 (back-office `7da06b2d`). Les
anciennes versions sans motif obligatoire sont retirées de la base.

**RÈGLE** — Une écriture de type manuel se contre-passe : datée du jour en
période ouverte, sous le droit de création des écritures manuelles, le PIN et
un motif. Une écriture ne se
contre-passe qu'une fois ; une contre-passation ne se contre-passe pas. Une
écriture d'un flux métier se corrige par le geste de ce flux (décisions de
Mamat du 2026-12-01, ADR-052).
**À LIVRER** — La contre-passation des écritures manuelles.
**FAIT** — Développée en dev le 2026-12-01 (ADR-052) : action « Reverse entry »
du détail d'une écriture, sous PIN et motif, liens entre l'originale et sa
contre-passation. Non publiée en production à cette date.
**FAIT** — Livrée en production le 2026-12-01 (back-office `7da06b2d`). Aucune
contre-passation n'y a encore été faite à cette date.

### 11.6 Dépenses

**FAIT** — Statuts `draft`, `submitted`, `approved`, `rejected`, `paid`. Il
n'existe ni `cancelled`, ni `pending_approval`, et **aucun geste n'annule une
dépense soumise ou approuvée**.

**RÈGLE** — Pour une dépense en **espèces**, approbation et paiement sont le même
geste : l'argent sort de la petite caisse à l'approbation. Assumé.

**RÈGLE** — Toute dépense sous le seuil de 100 000 IDR est **auto-approuvée par
son créateur**, sans contrôle de rôle ni PIN. Assumé. **Conséquence** : la
permission `expenses.create` devient un droit sensible, à ne donner qu'à des
personnes de confiance.
**FAIT** — 11 dépenses en production, dont 2 auto-approuvées pour 92 000 IDR.

**FAIT** — Six catégories de dépense sur douze atterrissent **toutes** sur le
compte « autres charges ».
**RÈGLE** — Créer un compte dédié par nature (transport, assurance, taxes, frais
bancaires, bureau) et réaffecter les catégories.
**À LIVRER** — Les comptes et la réaffectation.

**OUVERT** — Annuler une dépense après soumission : recommandé, non tranché.

### 11.7 Équipements et amortissement

**FAIT** — Les comptes `1600` équipement et mobilier, `1610` machines de
production, `1690` amortissements cumulés et `6950` dotation existent. Le code
livre le registre des équipements, la marque « équipement » des dépenses, la
dotation automatique, la sortie et le compte `6970` de perte de sortie
(bilan factuel de l'ADR-047). Le module est publié en production le
2026-11-25 : base, page du registre au back-office, et machine de production
inscrite au registre avec son cumul au 2026-09-30. La dotation automatique la
reprend à octobre 2026.

**RÈGLE** — Un achat d'au moins 2 000 000 IDR TTC par article est un
équipement. Il se saisit dans le circuit des dépenses ; à l'approbation, le
débit va au compte d'équipement et non au compte de la catégorie (voir la table
de la section 11.4 pour les autres dépenses). L'équipement entre au registre et
s'amortit en linéaire selon son groupe fiscal (4 ou 8 ans). Le serveur passe la
dotation à chaque fin de mois ; la sortie d'un équipement se fait dans le
registre. Le registre se lit avec la permission des états financiers (décisions
de Mamat du 2026-11-25, ADR-047).

---

## 12. Clients, fidélité, B2B

**FAIT** — 4 catégories de clients : `Corporate` (tarif de gros, 21 clients),
`Staff` (public, 15), `Cafe Customer` (public, 6), `Owner` (public, 1). **Aucune
catégorie n'est en mode prix personnalisé.**

**FAIT** — Deux leviers de prix client existent : le prix négocié par client (10
clients, 21 lignes) et le mode tarifaire de la catégorie. Le troisième palier,
prix par catégorie et par produit, est câblé et **vide**.
**ABANDONNÉ** — Ce troisième palier. Piège signalé : il s'édite depuis la fiche
d'**un** client alors qu'il s'applique à **toute** sa catégorie.

**FAIT** — Fidélité : types de mouvement `earn`, `redeem`, `adjust`, `refund`.
Conversion des points en avoir disponible.
**RÈGLE** — Carte à dix points (ADR-064) : 1 point par tranche complète de
50 000 IDR de montant éligible d'une commande ; 10 points donnent un bon de
30 000 IDR, utilisé à la caisse par paquets de 10 points. Ne comptent pas : une
ligne de combo Morning Delight, une ligne qui porte une remise (remise de
ligne, promotion, remise de catégorie client), ni aucune ligne d'une commande
qui porte une remise sur le ticket entier. Un bon utilisé n'est pas une remise :
sa valeur est retirée du montant éligible. Les trois valeurs se règlent dans le
back-office, page Loyalty.
**FAIT** — Le 2026-12-09, la règle de l'ADR-064 est appliquée sur la base dev,
pas en production. Jusqu'à sa mise en production, la production applique
l'ancienne règle : 1 point par 1 000 IDR, 1 point = 10 IDR au rachat par
multiples de 100 points, et 20 clients y ont des points.
**RÈGLE** — À la mise en service de l'ADR-064, le solde de points de chaque
client est remis à 0.
**RÈGLE** — Créditer des points depuis le back-office exige un PIN manager ;
débiter des points n'en exige pas (ADR-045).
**FAIT** — Depuis le 2026-11-21, en production, le serveur refuse tout crédit
de points sans autorisation de PIN manager à usage unique.

**ABANDONNÉ** — La remise automatique par palier de fidélité, le bonus
anniversaire configurable et la livraison offerte.
**ABANDONNÉ** — Les paliers de fidélité (Bronze, Silver, Gold, Platinum) et
leur multiplicateur de points (ADR-064).
**ABANDONNÉ** — Le numéro de membre et le code QR client.
**RÈGLE** — Le client se reconnaît en tapant son numéro de téléphone sur l'écran
client ouvert par la caisse. La caisse affiche le client trouvé ; le caissier
confirme le nom avant de rattacher la commande. L'écran client n'affiche que le
prénom. Aucun PIN client, ni pour gagner des points, ni pour utiliser un bon
(ADR-064).
**RÈGLE** — *(Demande de Mamat, 2026-12-12.)* Pendant la saisie d'une commande
sans client rattaché, l'écran client invite le client à devenir membre par
un seul message court et bien visible (« Not a member yet? Join now and enjoy
your favourite pastries for free »), sans règle des points, avec la cible qui
ouvre la saisie du téléphone. Un client déjà rattaché ne la voit pas.

**FAIT** — Un combo est facturé au **prix public**.
**RÈGLE** — C'est voulu : un combo est une formule à prix fixe, ni le prix
négocié ni la remise de catégorie ne s'y appliquent.

**FAIT** — B2B : 21 clients, **les 21 sans plafond de crédit**, 14 avec un
encours, **24 285 400 IDR** au total.
**RÈGLE** — **Un plafond absent vaut crédit illimité.** Assumé. Le suivi de
l'encours reste humain ; aucun garde-fou applicatif ne sera ajouté. Le blocage
dur ne joue que sur les clients dont un plafond est saisi volontairement.

**FAIT** — `b2b_settings` porte son enregistrement unique en production depuis
le 2026-11-14, avec les valeurs par défaut du dépôt ; la famille
`get_b2b_settings` le rend. L'autre table à enregistrement unique du schéma,
`business_config`, porte aussi le sien (relevé du même jour).

**FAIT** — Le 2026-11-20, le contrat de stock au retrait est en production,
DB V3 et back-office `c51737cf` (PR #753). L'avertissement de stock insuffisant
et le bouton de création actif ont été observés dans un formulaire fermé sans
enregistrement. Les 85 natives antérieures sont marquées comme consommées ;
les 192 imports financiers restent sans mouvement. Aucun stock historique
n'a été réinjecté. Le statut `b2b_pending` désigne un solde à payer, pas un
retrait à faire.
**RÈGLE** — Le stock sort **au retrait**. À la création, la disponibilité est
contrôlée et un manque avertit sans bloquer ; au passage à livré, un manque de
stock général bloque. Paiement et retrait restent indépendants. Les imports
financiers historiques restent sans mouvement de stock
([ADR-044](adr/044-stock-b2b-au-retrait.md)).
**FAIT** — Le 2026-11-20, les contrôles du candidat final ont réussi : CI
applicative et 388 fichiers pgTAP sur DEV. Les quantités, coûts, vitrine, écritures, encours
et imports sont identiques avant et après bascule. Aucun retrait ni paiement
de test n'a été effectué en production ; la concurrence de deux retraits
réels reste non exercée. Preuves datées dans le
[runbook des environnements](runbooks/etat-environnements.md).
**RÈGLE** — Toute reprise de masse éventuelle reste soumise aux sauvegardes
et à une restauration éprouvée.

**FAIT** — La facture B2B est numérotée `INV/<année>/<séquence>`, en dur.
L'imputation des règlements est en premier entré premier sorti, avec ciblage
manuel possible.

---

## 13. Promotions et combos

**FAIT** — Six mécaniques existent et sont évaluées par le serveur :
pourcentage, montant fixe, un acheté un offert, produit offert, palier, formule.
**FAIT** — Le formulaire du back-office propose les six. Un palier en
pourcentage exige un plafond : le serveur lit la présence du plafond comme le
mode pourcentage. La suppression physique d'une promotion est tracée dans le
journal d'audit, comme sa suppression logique.

**RÈGLE** — Activer une promotion demande une confirmation qui dit quand elle
s'appliquera à la caisse ; la désactiver reste direct (ADR-045).
**FAIT** — Depuis le 2026-11-21, en production, le back-office demande cette
confirmation depuis la liste et depuis le formulaire de création ou d'édition.

**FAIT** — Le **cumul** de promotions existe, piloté par un drapeau par
promotion. **Il n'y a aucune sélection de la « meilleure » promo** : l'ordre est
la priorité saisie, puis la date de création.

**FAIT** — L'évaluation est **serveur d'abord**, à chaque changement de panier,
avec repli silencieux sur un moteur TypeScript local en cas d'échec. Ce repli
ignore les plafonds d'usage par conception.

**RÈGLE** — L'évaluation doit relire les prix serveur. **Prérequis à la création
de la première promotion ciblée produit ou catégorie.**
**FAIT** — Depuis le 2026-11-14, en production, le paiement fait évaluer les
promotions au prix résolu par le serveur. Le contrôle de cohérence compare donc
le montant de la caisse à un calcul serveur. L'aperçu en caisse évalue encore
avec les prix de la caisse : il n'encaisse rien, le paiement fait foi.

**FAIT** — Le seuil de montant minimum de panier n'est pas évalué sur la même
base à l'affichage et au paiement.
**OUVERT** — Harmoniser avant les remises de ligne : recommandé, non tranché.

**ABANDONNÉ** — Les codes promo. Les conditions par type de commande, par moyen
de paiement, par plafond journalier et par ticket. Le ciblage par palier de
fidélité.

**FAIT** — Combos : groupes d'options avec minimum, maximum et obligation,
surcharge par option, modificateurs de composants déduits et restitués
(ADR-017). La période de disponibilité d'un combo a été **supprimée** : le seul
mécanisme horaire du produit est la promotion.
**FAIT** — L'ordre d'affichage des combos enregistré par le back-office est
appliqué au POS : les combos se rangent par cet ordre, puis par nom ; les autres
produits restent triés par nom.

---

## 14. Catalogue

**FAIT** — 379 produits, 35 catégories, 484 modificateurs, 10 groupes de combo,
76 options. Variantes liées par parent et enfant, unités alternatives avec
facteurs, contextes d'unité par produit, sections, postes de dispatch.

**FAIT** — Les énumérations ont **une seule source : Postgres**. Aucune chaîne
littérale dérivée côté TypeScript. Le miroir `enums.ts` omet néanmoins quatre
valeurs de statut de commande : à corriger.

**FAIT** — Le libellé d'une variante **n'est pas modifiable** : la fonction
serveur et le crochet existent, aucun bouton ne les appelle.
**À LIVRER** — Câbler l'édition.

**FAIT** — Il n'existe **aucune photo du coût au moment de la vente** : la marge
est toujours valorisée au coût moyen du jour de lecture. Limite connue, dont le
coût de report augmente chaque jour.

**ABANDONNÉ** — L'interrupteur « produit test » (ADR-035). Le crochet orphelin
est à supprimer.
**FAIT** — Le crochet orphelin est supprimé (PR #729, 2026-11-18). Le drapeau, sa
fonction et l'exclusion des rapports restent.

---

## 15. Rapports

**FAIT** — **40 rapports réels**, répartis en 7 sections dans un hub de 45
tuiles. Socle commun avec bannière d'erreur unifiée et état vide distinct de
l'état d'erreur. Les 214 fonctions de rapport appelées existent toutes.

**FAIT** — Les anciennes fiches décrivaient **au présent** une vingtaine de
rapports inexistants (prévision de recettes, analyse ABC, valeur vie client,
mouvements fantômes, stock périmé, et une quinzaine d'autres). Aucun n'existe.

**FAIT** — Deux vues matérialisées (`mv_sales_daily`, `mv_pl_monthly`) ne sont
**jamais peuplées** en production, et aucune fonction applicative ne les lit.
**ABANDONNÉ** — La tendance de rentabilité sur 12 mois. Les deux vues sont à
supprimer : tout rapport qui s'y brancherait échouerait.
**FAIT** — Les deux vues et leurs fonctions de rafraîchissement sont retirées
depuis le 2026-11-18, en dev et en production.

**RÈGLE** — Une vente entre dans les rapports de ventes à une seule date :
l'ardoise de caisse au jour de l'ardoise, la vente de caisse payée au jour du
paiement, la vente B2B au jour de sa livraison, qu'elle soit impayée ou soldée.
Une vente B2B pas encore livrée n'y entre pas ; une commande B2B importée sans
suivi de livraison garde sa date de commande. L'écriture comptable B2B garde sa
date de commande. Le rapport PB1 garde la règle antérieure pour le B2B, hors PB1
([ADR-049](adr/049-vente-b2b-reconnue-a-la-date-de-commande.md),
[ADR-053](adr/053-vente-b2b-reconnue-a-la-date-de-livraison.md)).
**FAIT** — La règle de l'ADR-049 (B2B à la date de commande) est en production
depuis le 2026-11-27 (PR #781). Preuves datées dans le
[runbook des environnements](runbooks/etat-environnements.md).
**FAIT** — La date de livraison de l'ADR-053 est en production depuis le
2026-12-02 (migration `20261202000003_b2b_sales_recognized_at_delivery_date.sql`,
PR #812).
**OUVERT** — La base taxable du rapport PB1 inclut le sous-total des commandes
B2B soldées, alors que l'ADR-040 les met hors PB1 : décision fiscale à prendre.

**FAIT** — Le « rapport de coût de production » mesure en réalité des **achats
commandés**, réception non incluse.
**RÈGLE** — Le renommer « dépense d'achat ». Un vrai coût des ventes viendra du
chantier comptable.

**FAIT** — Le rapport des dépenses inclut les dépenses **soumises** non
approuvées, alors que l'écriture n'est émise qu'à l'approbation.
**OUVERT** — Afficher « engagé » et « comptabilisé » séparément : recommandé, non
tranché.

**FAIT** — Quatre pages de marketing existent, routées et navigables : retour sur
investissement par promotion, segments, cohortes, anniversaires.

**FAIT** — Relevé du 2026-11-10 : aucun rapport ne compare la production aux
ventes ; le rapport des lignes d'achat n'a que deux filtres, aucun tri, et
calcule ses totaux sur un maximum de 1 000 lignes ; aucune liste ne montre
ensemble l'heure de création, l'heure de paiement et la table d'une vente ;
aucune page du dossier des rapports de vente ne filtre par type de commande,
moyen de paiement ou table (la liste des commandes filtre déjà par type et par
moyen de paiement, pas par table).
**À LIVRER** — Demande de Mamat du 2026-11-10 :
- un rapport qui compare la production quotidienne aux ventes, par article et
  par catégorie ;
- des achats par article aussi détaillés et filtrables que les ventes par
  article ;
- l'heure de création, l'heure de paiement et le numéro de table visibles sur
  les ventes ;
- des rapports filtrables, faciles à lire, accompagnés de graphiques utiles.
**FAIT** — Achats par article développés en dev le 2026-11-20 (`S3-20`) :
agrégat par article serveur sans plafond de lignes, filtres fournisseur,
catégorie, article et statut, comparaison à la période précédente, descente
paginée vers les lignes. La production attend la publication.
**OUVERT** — Le sort des rapports qui se recouvrent (fusion ou rôle distinct) :
à trancher par Mamat, paire par paire. Plan d'exécution : le bloc « qualité des
rapports » de `audit-2026-11/05_MASTER_PLAN_FINITION.md`.

---

## 16. Piste d'audit

**FAIT** — Deux journaux distincts et **append-only** : `audit_logs` (21 172
lignes) pour les gestes métier, et `pos_events` pour le journal opérationnel du
POS, partitionné par mois.

**FAIT** — `audit_logs.actor_id` attend un identifiant de **profil applicatif**,
jamais l'identifiant d'authentification. Les colonnes `metadata` (contexte) et
`payload` (différentiel) sont distinctes et ne se fusionnent pas. Aucune
insertion directe depuis le code applicatif.

**FAIT** — Les sept tables écrites en direct par le back-office (fournisseurs,
promotions, appareils LAN, jours fériés, trois familles de modèles) **sont**
auditées par déclencheur depuis le 2026-11-04. Seule exception : le déclencheur
des promotions ne couvre pas la **suppression**.
**À LIVRER** — Étendre ce déclencheur à la suppression.

**FAIT** — Le journal du POS écrit tout dans sa partition par **défaut** depuis
le 2026-10-07 : 9 741 lignes, et il n'existe aucune partition pour octobre ni
novembre. Créer ces partitions échouera désormais sans déplacer les lignes
d'abord.
**À LIVRER** — Régulariser le partitionnement.

**FAIT** — Trois permissions du catalogue ne contrôlent **rien** :
`audit_log.read`, `users.view_audit`, `settings.kiosk.manage`.
**À LIVRER** — Les retirer du catalogue.
**FAIT** — Retirées du catalogue et de leurs attributions le 2026-11-18, en dev et
en production.

---

## 17. Exploitation

**FAIT** — Le [relevé de bascule](runbooks/vps-cutover-20261221.md) constate
une sauvegarde chiffrée VPS et l’activation du minuteur quotidien. La chaîne
Windows historique est décrite dans [sauvegardes et reprise](runbooks/sauvegardes-et-reprise.md).

**RÈGLE** — Conserver séparément les clés et éprouver la restauration sur une cible
isolée. Vérifier la dernière exécution, la copie indépendante et sa lisibilité
avant de conclure à la capacité de reprise.

**RÈGLE** — L'adresse du projet passe par un réglage lu en base.
**FAIT** — Depuis le 2026-11-14, sur les deux bases, les tâches qui appellent une
Edge Function lisent l'adresse dans un secret par base. Sans ce secret, elles
n'envoient rien. Les trois anciennes migrations gardent leur adresse en dur ;
rejouées dans l'ordre, elles sont réécrites par la suivante. Ce relevé Cloud ne prouve pas la configuration des tâches du VPS.

**ABANDONNÉ** — Les notifications par e-mail. Les deux Edge Functions d'envoi ne
sont pas déployées, aucune clé de prestataire n'est posée, et les tables
concernées sont vides. La promesse d'envoi est à retirer des documents. Le code
reste dormant.
**FAIT** — Depuis la PR #729 (2026-11-18), les pages de réglages des
notifications et des modèles d'e-mail disent qu'aucun e-mail n'est envoyé.

**FAIT** — Quatre fonctions appelées par le back-office **déployé** n'existent pas
en production : comptabilisation et lecture du compte d'attente du rapprochement
bancaire, aperçu et application de l'import de journal de caisse. Quatre écrans
sont donc cassés en production dès maintenant.
**À LIVRER** — Les livrer. C'est la seule panne **active**.

**RÈGLE** — Le back-office offre au personnel un assistant qui répond, toujours
en indonésien, aux seules questions d'utilisation du back-office et
d'explication des erreurs. Il consulte un guide des écrans, l'écran ouvert et,
en lecture seule, les données de l'employé qui l'interroge. Il ne modifie rien,
ne révèle ni secret ni donnée d'un autre employé, et n'explique jamais comment
contourner un contrôle. Les échanges sont conservés et lisibles par le super
admin seul (ADR-071).
**FAIT** — Développé en dev les 2026-12-12 et 2026-12-13 (ADR-071) : Edge
Function `staff-assistant`, familles `begin_staff_assistant_turn`,
`record_staff_assistant_answer`, `list_staff_assistant_conversations` et
`get_staff_assistant_conversation`, page « Assistant history » du super admin
(`/backoffice/assistant-history`). Un PIN, un mot de passe ou un jeton tapé dans
une question est masqué avant l'enregistrement. La clé du service n'est pas
posée en dev. En production depuis le 2026-12-13 : base, Edge Function et
back-office `371168fa` ; aucune question réelle posée lors de la livraison.

---

## 18. Invariants techniques opposables

Ces règles ne sont pas négociables sans nouvel arbitrage. Elles complètent
`AGENTS.md`, qui reste la loi.

1. **Les écritures de commande passent exclusivement par des fonctions
   `SECURITY DEFINER`.** Jamais d'insertion brute. La création de vente passe par
   l'Edge Function de paiement.
2. **Le ledger de stock est append-only.** Aucune modification, aucune
   suppression. Écritures par fonction serveur uniquement.
3. **La piste d'audit est append-only** et ne reçoit aucune insertion directe du
   code applicatif.
4. **Le PIN voyage en en-tête HTTP vers une Edge Function, en argument vers une
   fonction Postgres.** Jamais dans un corps JSON : les corps sont journalisés.
   Le critère d'audit n'est pas le véhicule mais : la cible vérifie-t-elle le PIN,
   avec verrouillage ?
5. **Les versions de fonction sont monotones.** Jamais éditer une version
   publiée : créer la suivante et supprimer l'ancienne dans la même migration.
   Tout nouveau corps part du **corps live**, jamais du fichier d'origine.
6. **Deux saveurs d'idempotence** : en-tête HTTP pour le retry d'Edge Function,
   argument de fonction pour l'idempotence métier.
7. **Le format de la file hors ligne est append-only.** Un genre d'intention
   publié ne se supprime jamais : on ajoute, on garde l'ancien en lecture.
8. **`packages/domain` est sans entrée-sortie** : ni requête, ni React, ni
   stockage. Imposé par la configuration de lint.
9. **Les énumérations ont une source unique : Postgres.**
10. **Le prix d'une ligne se calcule par les fonctions du domaine.** Jamais de
    recomposition manuelle. Une garde d'intégration continue l'impose.
11. **Pas d'alpha sur un jeton de couleur nu.** Seule la famille des couleurs de
    catégorie l'accepte.
12. **Les noms de canaux temps réel sont uniques par montage.**
13. **Production sur VPS, DEV et CI sur Cloud V3.** Jamais Docker local.
14. **Toute migration régénère les types TypeScript.** Première cause
    d'intégration continue cassée.

---

## 19. Ce qui reste ouvert

À trancher avant la fin du projet. Ne pas deviner.

| # | Sujet | Recommandation |
|---|---|---|
| 3 | Base du seuil de montant minimum de panier | Avant les remises de ligne, partout |
| 4 | L'annulation de fournée ne défait pas le coût moyen | Restaurer le coût antérieur |
| 5 | Aucune annulation de dépense après soumission | Ouvrir ce geste |
| 6 | Le rapport des dépenses compte les dépenses soumises | Séparer « engagé » et « comptabilisé » |
| 7 | Numéro de session de caisse lisible | Le livrer |
| 8 | Chemin de secours d'authentification si l'Edge Function tombe | À décider |
| 9 | Un article peut-il entrer au panier hors ligne ? | À confirmer en boutique |
| 10 | La journée du 2026-11-02 : fermeture ou panne ? | À confirmer |

---

## 20. Documents vivants

| Document | Rôle |
|---|---|
| `AGENTS.md` | **La loi du dépôt.** Gagne sur tout autre document. |
| `docs/adr/` | Les 34 décisions arbitrées, **immuables**. |
| **Ce fichier** | La synthèse fonctionnelle : ce qui est, ce qui est décidé. |
| `docs/audit-2026-11/01` à `04` | Le relevé d'audit du 2026-11-09 et les arbitrages, avec leurs preuves. |
| `docs/audit-2026-11/05_MASTER_PLAN_FINITION.md` | Le plan de fin de projet en 4 sprints. |
| `docs/runbooks/` | Les procédures d'exploitation et les relevés datés. |
| `docs/_archive_obsolete/` | **Ne pas lire.** Documents périmés conservés pour l'historique. |
