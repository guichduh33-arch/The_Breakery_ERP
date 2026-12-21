# Bascule ERP et Rekana vers le VPS — relevé du 21 décembre 2026

Relevé arrêté à 21 h 42 (UTC+8). Bascule autorisée par Mamat après clôture du
shift. Les éléments ci-dessous sont des constatations datées, non une preuve
permanente, ni une autorisation de publier une nouvelle version.

## Architecture et livraison

- Production : Supabase auto-hébergé sur VPS (PostgreSQL 17.6), API HTTPS
  `https://erp-api.the-breakery.com`. Onze services sains au relevé.
- ERP : source `4beda7b3bd339cb4a003ce356f0849f45b34b943`, PR #880 et #881
  fusionnées. GitHub CI [50795588725](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/50795588725) et
  [pgTAP 50795592403](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/50795592403)
  réussis (six shards, test exclusif et db-gate).
- Back-office : build candidat du run [50802173134](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/50802173134),
  déploiement Vercel `dpl_14VXK7So2DFANtjVLQv4LG317thx`, alias public vérifié.
  Rekana : `dpl_DtVjNMDPLGDVoTr1pNEU1HzYfMaD`, alias public vérifié ;
  réécriture vers l'API VPS et rôle d'accès HR limité.
- Caisse Windows : paquet du run [50802179481](https://github.com/guichduh33-arch/The_Breakery_ERP/actions/runs/50802179481),
  SHA-256 `66d02a5ccfa8f7a0de28151db2f4c6a2fc2ca76fe3649c83aca912afa9f368ad`.
- Android : APK 1.30, code 31, SHA-256
  `bb905fee35a641c77594372b38ee9ae35b2d5aab6890f4c74d20df2b023a509d`.
  Certificat identique aux installations précédentes (`100d48b8…`), 93 assets
  d'exécution identiques au paquet. Installation en mise à jour (`adb install -r`)
  sur CS30 et tablette Samsung, première installation inchangée ; aucun effacement.
- Les déploiements automatiques de `master` restent désactivés. Une fusion
  ultérieure ne change pas les artefacts actuellement servis ou installés.

## Copie des données et contrôles de cohérence

Instantané final de la source à 21 h 14, avant bascule. 243 tables copiées :
243/243 comptes de lignes identiques ; 73/74 comparaisons critiques identiques.
La différence restante est la réécriture volontaire de l'URL d'un produit et
de son `updated_at`, vérifiée sur cette seule ligne. Schéma identique en fin de
synchronisation ; dix tables non métier modifiées et deux séquences ajustées
dans une transaction sur le candidat. Trois tables cloud analytics/vector
vides hors copie supportée ; source brute conservée.

| Donnée | Nombre au snapshot |
|---|---:|
| Commandes | 9 474 |
| Paiements | 8 912 |
| Écritures comptables | 45 895 |
| Mouvements de stock | 38 751 |
| Pointages RH | 1 285 |
| Objets stockage | 670 |

Les métadonnées de 670/670 objets concordaient ; leurs octets avaient tous été
comparés avant le rafraîchissement final, sans changement de stockage source.
Les deux tâches cron de production ont été désactivées sur l'ancienne cible
et activées avec les mêmes horaires sur la nouvelle.

## Recette sur les surfaces réelles vers 21 h 40

| Surface | Observation | Limite |
|---|---|---|
| API/TLS | Auth/stockage publics 200 ; accès commandes anonyme 401 ; hub sans secret 401 ; route inconnue 404 ; Realtime WSS 101 | Contrôles ponctuels |
| Back-office | Session authentifiée, commandes API 200 ; ventes, inventaire, banque, production et facture visibles | Pas de mutation comptable de test |
| PDF | Fonction generate-pdf 200 et nouveau PDF signé VPS lisible sur une vente réelle existante ; 671 objets après génération | Pas de vente artificielle |
| Rekana | Session authentifiée ; tableau de bord et pointages API 200 | Pas de nouveau pointage artificiel |
| POS Windows | Version prévue, hub joignable et catalogue réel ; test de connexion impression réussi | Pas de nouveau ticket papier |
| CS30 et Samsung | En ligne, catalogue et plan de salle réels, zéro vente en attente | Travaux d'impression historiques inconnus conservés ; un travail CS30 en quarantaine n'a pas été rejoué |
| Réseau atelier | Huit équipements (caisse, deux tablettes, cinq imprimantes) observés à 21 h 40 | Un état en ligne ne prouve pas l'impression physique |

Deux sessions POS nouvelles observées sur la cible. Le service est rouvert ;
la première vente réelle après reprise doit encore être contrôlée de bout en
bout (commande, montant, paiement, journal, ticket, impression, synchronisation).

## Sauvegardes, retour et travail restant

- Sauvegarde source finale chiffrée et copie indépendante Windows vérifiée
  par SHA-256 `259ad6ed3af3b6b409767dcce8c946b2d94baa85c3a677588148340c4025eed4`.
- Sauvegarde VPS post-bascule chiffrée créée à 21 h 40 (246 Mio environ) ;
  déchiffrement/lecture et copie indépendante encore à contrôler au relevé.
  Minuteur de sauvegarde quotidien activé, première échéance 22 décembre à
  03 h 30 UTC+8. Conserver séparément les clés de reprise, jamais dans Git.
- Ancien Supabase hébergé conservé : ne pas résilier ni supprimer tant que les
  sauvegardes restaurables et la reprise opérationnelle ne sont pas établies.
  Déploiements précédents BO `dpl_75afE9MkQME9AxkaF7g8UuxU6sBn` et HR
  `dpl_41CiftCPysBqXGhgge7kY2m8e9P5` conservés. Un retour après la première
  écriture VPS exige arrêt des écritures et réconciliation des données depuis
  la bascule ; ne pas réactiver aveuglément l'ancienne base ou ses cron.
- CI dev toujours sur son environnement géré distinct : la migration prod
  n'autorise pas à supprimer la dépendance de dev. À migrer et valider à part.
- Les secrets optionnels de l'assistant du personnel ne sont pas attestés sur
  le VPS ; la recette de cette fonctionnalité reste à faire.
- Ne pas confondre une nouvelle fusion dans `master` avec une mise en service.
  Toute livraison suivante suit les protections et la recette du dépôt.
