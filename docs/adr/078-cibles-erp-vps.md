# ADR-078 — Cibles ERP et identité des publications

Décision de Mamat du 25 décembre 2026, après la [bascule du 21 décembre](../runbooks/vps-cutover-20261221.md).

## Décision

Supabase V3 auto-hébergé sur VPS assure la production ERP. Son origine publique
est `https://erp-api.the-breakery.com`. Cette décision remplace la mention de
Supabase Cloud dans [ADR-030](030-hebergement-back-office-vercel-terminaux-locaux.md).
Le BO reste publié sur Vercel. La distribution du POS et du bridge en boutique
et celle de la tablette restent régies par les ADR-033 et ADR-029.

La référence `yjhhhmjgsmyzyymvixot` reste la lignée V3 des manifestes.
Une nouvelle publication exige `SUPABASE_BACKEND_URL_PRODUCTION` égal à
l’origine VPS, le champ `backendUrl` correspondant et la vérification des
assets. Contrôler séparément l’URL du bridge au démarrage et la cible SQL.
Une identité absente, divergente ou mixte bloque la livraison.

## Continuité

Conserver l’ancien Cloud de production pour une reprise décidée explicitement.
Après des écritures VPS, geler les écritures, réconcilier les écarts et vérifier
la restauration avant toute réouverture. Le retour à un ancien lanceur ne
restaure ni les données ni les tâches planifiées.

Le DEV officiel et la CI restent sur le projet Cloud `ikcyvlovptebroadgtvd`.
La qualification du DEV VPS relève d’une décision de mise en service séparée.
Suivre les [preuves datées](../runbooks/etat-environnements.md) et la
[procédure de publication](../runbooks/production-v3-cutover.md).
