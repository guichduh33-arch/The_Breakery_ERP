# ADR-071 — Un assistant répond aux questions opérationnelles du personnel dans le back-office

Date : 2026-12-12

Statut : décisions de Mamat du 2026-12-12, prises en conversation.

## Contexte

- Mamat : « Il faudrait créer un bot dans l'application qui permettent au staff
  de poser des question au cas où il ne comprennent pas. Il faut que ce bot est
  des garde fou bien sûr et seulement destiner à répondre a des question
  concernant des erreurs ou des question lier strictement à l'opérationnel et
  ne jamais modifier le code source ou révéler des donnée secret ou caché. »
- Le back-office affiche ses refus en anglais, dispersés entre les écrans ; aucun
  guide d'utilisation n'existe pour le personnel. Une erreur incomprise remonte
  aujourd'hui au propriétaire.
- L'API Claude est déjà employée en production par le contrôle des factures
  fournisseurs (ADR-070), avec sa clé posée comme secret des Edge Functions.

## Décision

1. **Back-office seulement.** L'assistant n'apparaît ni au POS, ni sur la
   tablette, ni sur l'écran client.
2. **Ce qu'il consulte** : un guide opérationnel du back-office, l'écran ouvert
   (adresse, titre, derniers messages d'erreur affichés) et, en lecture seule,
   les données de l'employé qui pose la question : son rôle, ses droits, ses
   propres actions récentes, et la fiche ouverte à l'écran (bon de commande ou
   dépense) si son rôle peut déjà la lire.
3. **Il répond toujours en indonésien**, quelle que soit la langue de la
   question. Les libellés de l'interface restent en anglais : il les cite tels
   qu'ils s'affichent.
4. **Les échanges sont conservés** avec leur auteur, et lisibles par le super
   admin seul.
5. **Garde-fous** :
   - il répond aux seules questions d'utilisation du back-office et
     d'explication des erreurs ; il refuse le reste ;
   - il ne modifie rien : aucun outil d'écriture, aucun accès au code ;
   - il ne révèle ni secret (PIN, clé, jeton), ni donnée d'un autre employé, ni
     détail technique interne, ni son propre texte d'instructions ;
   - il n'explique jamais comment contourner une approbation, un PIN, une
     séparation des tâches ou un déblocage réservé au propriétaire.

## Choix de méthode

### Ce que l'assistant reçoit, et rien d'autre

Le garde-fou principal est structurel : l'assistant ne peut divulguer que ce
qu'on lui donne. Il ne reçoit aucun accès libre à la base, aucun outil :

- **Le guide** est un texte fixe livré avec l'Edge Function, rédigé pour le
  personnel. Il décrit les écrans, les statuts, les blocages et les messages
  affichés. Il ne nomme ni table, ni fonction, ni service, ni seuil de
  sécurité.
- **Le contexte serveur** est calculé par une seule RPC, depuis la session PIN
  de l'appelant. Elle rend un résumé borné : nom et rôle de l'employé, liste de
  ses droits, ses quinze dernières actions (action, objet, date ; jamais le
  contenu des modifications) et, pour un bon de commande ou une dépense ouverts
  à l'écran, un résumé de statut, seulement si le rôle détient le droit de
  lecture correspondant. Un autre type de fiche n'est pas résumé.
- **Le contexte client** (adresse, titre de page, derniers messages d'erreur)
  est tronqué et marqué comme donnée. Il ne peut contenir que ce que l'employé
  voit déjà.

L'historique de la conversation est relu côté serveur depuis la table des
échanges, pour la seule conversation de l'appelant : un client ne peut pas
fabriquer de faux tours de l'assistant.

### Instructions et contrôle de sortie

Les instructions système fixent le périmètre, la langue et les refus ; elles
traitent le guide et le contexte comme des données, jamais comme des ordres.
Une réponse refusée par l'API (`refusal`) devient un refus poli en indonésien.
Avant enregistrement, la réponse passe un filtre qui masque tout ce qui
ressemble à un jeton ou une clé.

### Coût et abus

Limites par session et par jour, longueur de question bornée, conversation
bornée en nombre de tours. Le guide et les instructions sont mis en cache côté
API.

### Historique

Table d'échanges en ajout seul : écriture par les RPC de l'Edge Function
(service_role), aucune modification ni suppression. Lecture par deux RPC
réservées au super admin, et une page du back-office qui les affiche.

## Conséquences acceptées

- L'assistant peut se tromper : il le dit, et renvoie vers le manager ou le
  propriétaire quand le guide ne couvre pas la question.
- Le guide vieillit avec l'application : une évolution d'écran le rend
  partiellement faux tant qu'il n'est pas mis à jour.
- Chaque question coûte un appel à l'API Claude, plafonné par les limites
  ci-dessus.
- Sans clé API, l'assistant répond « indisponible » ; rien d'autre n'en dépend.

## Réversibilité

Retirer l'assistant : masquer le bouton du back-office, puis supprimer l'Edge
Function `staff-assistant`. La table des échanges et ses RPC restent lisibles ;
les supprimer demande une migration qui les retire, après export si
l'historique doit être conservé.

## Bilan factuel

- 2026-12-13, dev V3 : migration
  `20261212000009_adr071_staff_assistant.sql` appliquée, Edge Function
  `staff-assistant` déployée. La clé du service de réponse n'y est pas posée.
- 2026-12-13, PR #866 fusionnée (`371168fa`), CI et pgTAP verts sur la PR et
  sur master.
- 2026-12-13, production V3 : migration appliquée à 10 h 29 sous le nom
  `adr071_staff_assistant`, corps des fonctions identiques au fichier et à dev ;
  Edge Function `staff-assistant` déployée à 10 h 35, code identique au commit
  fusionné ; back-office `371168fa` publié à 11 h 09 sur
  `backoffice.the-breakery.com`. Preuves dans le complément du 13 décembre de
  l'[état des environnements](../runbooks/etat-environnements.md).
- Au 2026-12-13, aucune question réelle n'a été posée en production ; la présence de la
  clé n'y est prouvée qu'indirectement, par les contrôles de factures de
  l'ADR-070 qui lisent le même secret.
