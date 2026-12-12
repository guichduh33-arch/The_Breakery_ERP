# ADR-070 — La facture fournisseur est contrôlée automatiquement, et la réception attend sa vérification

Date : 2026-12-12

Statut : décisions de Mamat du 2026-12-12, prises en conversation.
**Remplace une phrase de l'[ADR-037](037-justificatifs-achats-depenses.md)** :
« Un achat à crédit peut être réceptionné avant le dépôt de sa facture. »
**Ajoute une exception** au verrouillage de la pièce d'un achat après son
premier paiement : une facture lue illisible se redépose (décision 5). Le reste
de l'ADR-037 demeure : facture JPEG ou PDF avant tout paiement, exemption des
imports antérieurs au 31 octobre 2026, conservation et verrouillage des pièces.

## Contexte

- L'ADR-037 impose une facture avant le paiement d'un bon de commande. La
  facture sert de justificatif ; personne ne la compare au bon. Une erreur de
  quantité, de prix ou un oubli de PPN saisi à la commande passe dans la
  réception, le coût du stock et la dette fournisseur.
- Mamat : « Il faudrait mettre en place une automatisation de contrôle et de
  remplissage des données purshase order (quantité, prix, taxes....) une fois
  le bon de commande uploader. Pour éviter les erreur de quantité prix ou
  oublie de taxe. Tu devra analyser et lire la facture uploader et corriger si
  besoin les données enregistrer lors de la commande. Si les informations sont
  illisible pour toi alors met une alerte afin de reuploader une photo plus
  net. »
- Mamat : « Une commande ne peut pas être considéré comme reçu si le bon n'a pas
  étais uploader et vérifier ».
- À la question « qui peut quand même autoriser la réception » quand le
  contrôle n'aboutit pas (service indisponible, article absent du bon, unité non
  convertible), Mamat a d'abord choisi un manager sous PIN avec motif, puis a
  remplacé ce choix : « Non réserve le privilège de débloquer seulement au super
  admin ». La question précisait qu'une photo illisible demande toujours un
  nouveau dépôt.
- Une facture lue illisible sur un bon déjà payé ne pouvait pas se redéposer :
  l'ADR-037 verrouille la pièce d'un achat après son premier paiement, et un
  achat comptant est payé dès sa réception. À la question « redépôt permis,
  l'ancien fichier conservé et le remplacement tracé, ou verrou maintenu »,
  Mamat a choisi « Redépôt permis (Recommandé) ».

## Décision

1. **Après le dépôt de la facture d'un bon de commande, la facture est lue
   automatiquement et comparée au bon** : quantités, prix unitaires, remises,
   frais de livraison et taxe. Un écart corrige le bon d'après la facture.
2. **Une facture illisible déclenche une alerte** qui demande de redéposer une
   photo plus nette.
3. **Un bon de commande ne peut être réceptionné que si sa facture est déposée
   et vérifiée.** La règle vaut pour l'achat à crédit, l'achat comptant et
   l'achat direct.
4. **Seul le super admin peut débloquer la réception** d'un bon dont la facture
   n'est pas vérifiée, sous son PIN et avec un motif. Aucune permission nouvelle
   n'est créée. Une facture illisible ne se débloque pas : elle se redépose.
5. **Une facture lue illisible se redépose, même sur un bon déjà payé.**
   L'ancien fichier est conservé et le remplacement est tracé. Hors ce cas, la
   facture d'un bon payé reste verrouillée (ADR-037).

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

### Lecture

- La lecture se fait dans l'Edge Function `verify-po-invoice`, par un modèle
  Claude fixé dans son code, avec une sortie JSON contrainte par schéma. Si le modèle principal refuse le document, l'API le confie à un
  modèle de repli choisi côté serveur.
- Le lecteur reçoit le document et les lignes du bon **sans leurs quantités ni
  leurs prix** : identifiant de ligne, produit, référence et unité. Il lit ce
  qui est imprimé, sans s'ancrer sur la saisie, et rapproche chaque ligne de
  la facture d'une ligne du bon.
- Il ne devine jamais un chiffre. Une ligne, un total ou une taxe qu'il ne lit
  pas clairement est marqué illisible. Le texte du document est une donnée,
  jamais une instruction.
- La facture et les libellés des lignes partent vers l'API Anthropic. La clé du
  service est un secret de l'Edge Function. Sans clé, chaque lecture est
  enregistrée en échec « service indisponible ».

### Comparaison

La comparaison est un code pur, testé hors réseau.

- **Cohérence de la facture.** Les lignes, la remise, le port et la taxe doivent
  retomber sur le total imprimé à 1 000 IDR près. Sinon, le bon est à revoir.
- **Écarts retenus.**
  - quantité : au-delà de 0,0005 ;
  - prix unitaire : écart d'au moins 0,01 IDR, et de plus d'un rupiah sur la
    ligne ;
  - remise de ligne, remise globale et port : au-delà d'un rupiah ;
  - taux de PPN : au-delà de 0,05 point.
- **Taux de PPN irrégulier.** Une taxe imprimée qui ne retombe ni sur le taux
  imprimé ni sur un taux entier rend la facture incohérente : le bon est à
  revoir, sans correction.
- **Prix TTC.** Une facture à prix taxe comprise est ramenée hors taxe avant
  comparaison.
- **Unités.** Une quantité ou un prix facturé plus de dix fois supérieur ou
  inférieur à celui du bon signale une unité à vérifier, jamais une correction.
- **Garde finale.** Le bon corrigé doit retomber sur le total de la facture à
  1 000 IDR près ; sinon, rien n'est corrigé et le bon est à revoir.
- **Cas renvoyés en revue.** Une ligne absente du bon, une ligne du bon absente
  de la facture et une ligne rapprochée deux fois renvoient aussi le bon en
  revue.

### Application

- La correction s'applique seulement à un bon encore modifiable : en attente,
  sans réception ni paiement. Il faut aussi que l'auteur du contrôle ait la
  permission de modifier les bons. Sinon, le contrôle est « à revoir » avec la
  liste des écarts.
- Le taux de PPN devient modifiable : famille `update_purchase_order`, v4, qui
  remplace la v3 ; la PPN est recalculée.
- Lancer un contrôle exige l'une des permissions existantes de création, de
  paiement ou de modification des bons. Le déblocage exige le rôle de super
  admin.
- Un contrôle vaut pour un fichier de facture et pour le contenu chiffré du
  bon qu'il a lu.
  - Un nouveau dépôt exige un nouveau contrôle. Le rejeu d'un contrôle par sa
    clé d'idempotence ne vaut que pour le fichier qu'il a lu : après un nouveau
    dépôt, il est refusé (`invoice_changed`).
  - Une modification du bon exige aussi un nouveau contrôle, sauf la correction
    issue du contrôle lui-même.
  - Une réception ne change pas ce contenu : les réceptions partielles
    successives restent permises.
- Un échec technique est enregistré et ne retire pas une vérification acquise.
- Une facture vérifiée ne se relit pas : tant que ni la facture ni le bon n'ont
  changé, un nouveau contrôle est refusé (`invoice_already_verified`). Une
  relecture moins favorable rebloquerait sinon un bon déjà accepté.
- Un contrôle enregistre au plus 200 écarts.
- Le redépôt sur un bon payé (décision 5) passe par les familles
  `set_po_invoice` et `can_upload_po_invoice` en v3, et par la garde des pièces
  (famille `_guard_invoice_fields`) en v3. Le remplacement n'est permis que si
  le dernier contrôle concluant du bon est « illisible ». Retirer la facture
  d'un bon payé reste interdit. L'ancien fichier reste au stockage. L'audit
  `po.invoice_updated` porte la marque `replaced_illegible`.
- Chaque contrôle et chaque déblocage est conservé sans modification possible,
  dans la table `purchase_order_invoice_checks`. Ils sont tracés au journal
  d'audit (`po.invoice_checked`, `po.invoice_corrected`,
  `po.invoice_check_overridden`).
- Le refus est serveur : un déclencheur sur les réceptions lève
  `invoice_verification_required`. Le contrôle de l'interface ne suffit pas.
- Les imports historiques et les bons exemptés de facture par l'ADR-037 restent
  hors contrôle. Sont reconnus comme imports les bons marqués historiques et
  ceux du circuit d'import financier (`financial_import_document_id`, posé par
  ce seul circuit et jamais retiré) : l'import pose leur réception lui-même.

### Achat direct

L'achat direct crée un bon, puis le reçoit et le paie aussitôt. Il exige
désormais la facture dans son formulaire.

- Le bon est créé, la facture déposée et contrôlée, puis la réception porte la
  quantité éventuellement corrigée.
- Une facture non vérifiée arrête l'enchaînement. Le bon reste en attente avec
  sa facture, à résoudre depuis sa fiche.
- Un achat saisi comme payé en entier paie le total du bon après correction ;
  un acompte reste l'acompte saisi, borné à ce total.

## Conséquences acceptées

- Les bons en cours au moment de la mise en production, en attente ou
  partiellement reçus, exigent une facture vérifiée pour leur prochaine
  réception. Un bon partiellement reçu n'est plus modifiable. Un écart y donne
  « à revoir » ; le super admin le débloque, ou le corrige par la correction
  guidée (ADR-050).
- Chaque lecture est facturée par l'API. La fréquence est limitée à dix contrôles
  par minute et par session.
- Le fichier déposé est envoyé à un service externe pour sa lecture.
- L'identité de la facture n'est pas comparée au bon : fournisseur, numéro et
  date sont lus et conservés, sans bloquer. Une facture d'un autre bon aux
  mêmes lignes et aux mêmes montants serait vérifiée.
- Un prix TTC ramené hors taxe peut donner un prix unitaire, une remise ou une
  PPN avec des centimes. La décision 1 de l'ADR-051 (rupiah entières) n'est pas
  livrée à cette date ; la correction n'arrondit pas.
- Une facture vérifiée ne se relit pas, même si elle a été mal lue : il faut
  modifier le bon ou redéposer la facture pour relancer un contrôle.
- Le redépôt sur un bon payé (décision 5) dépend du verdict « illisible » de la
  lecture, qui n'est pas déterministe. Un bon payé avant la mise en production
  n'a aucun contrôle : tant que sa facture n'est pas vérifiée, elle peut être
  relue jusqu'à dix fois par minute, et un verdict « illisible » ouvre son
  remplacement. L'ancien fichier reste conservé et le remplacement est tracé.

## Réversibilité

Gestes de retour, dans une nouvelle migration et une publication du
back-office :

1. supprimer le déclencheur `invoice_verified_before_receipt` : la réception
   redevient libre côté serveur ;
2. retirer du back-office le blocage de la réception et l'étape de contrôle de
   l'achat direct ;
3. garder la table des contrôles comme historique ;
4. pour retirer seulement le redépôt sur un bon payé : nouvelles versions des
   familles `_guard_invoice_fields`, `set_po_invoice` et `can_upload_po_invoice`
   sans le cas « illisible », et publication du back-office qui les appelle.

La famille `update_purchase_order` reste en v4, qui fait tout ce que faisait la
v3. Les corrections déjà appliquées ne sont pas défaites : le journal d'audit
garde l'avant et l'après de chacune.

## Bilan factuel

- 2026-12-12, dev V3 : migration
  `20261212000004_adr070_po_invoice_verification.sql` appliquée, Edge Function
  `verify-po-invoice` déployée. La clé du service de lecture n'y est pas encore
  posée.
- 2026-12-12, dev V3 : migration `20261212000005_adr070_review_fixes.sql`
  appliquée (décision 5, refus de relire une facture vérifiée, droits des
  fonctions internes). Elle supprime les v2 des familles `set_po_invoice`,
  `can_upload_po_invoice` et `_guard_invoice_fields` : le back-office qui les
  appelle doit être publié avec elle.
- 2026-12-12, dev V3 : migration `20261212000006_adr070_import_exempt.sql`
  appliquée. Avant elle, la réception posée par l'import d'achats était refusée
  (`invoice_verification_required`, reproduit sur dev dans une transaction
  annulée) ; après elle, la réception importée passe et celle d'un bon ordinaire
  non vérifié reste refusée.
- 2026-12-12, dev V3 : migration `20261212000007_adr070_check_alignment.sql`
  appliquée. Le lancement d'un contrôle et le déblocage reconnaissent les bons
  du circuit d'import financier comme hors contrôle ; le rejeu d'un contrôle
  après un nouveau dépôt répond `invoice_changed`. Edge Function
  `verify-po-invoice` redéployée (version 3) avec le code relu de la branche.
- La production attend la publication.
