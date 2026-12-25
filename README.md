# The Breakery — ERP/POS Monorepo

ERP/POS pour The Breakery (boulangerie artisanale, Lombok).
Monorepo Turborepo + pnpm. 2 apps spécialisées par persona, 4 packages partagés.

## Architecture

| Path | Description |
|---|---|
| `apps/pos/` | SPA tactile : caisse, KDS, customer display, tablette serveur (port 5173) |
| `apps/backoffice/` | SPA desktop : manager, comptable, reports (port 5174) |
| `packages/ui/` | Composants partagés (shadcn vendus) + tokens Luxe Dark + tailwind preset |
| `packages/supabase/` | Client + types générés + auth wrappers |
| `packages/domain/` | Logique métier pure (cart, payment, orders) |
| `packages/utils/` | Plomberie partagée (idr, safeStorage, dates, env) |
| `supabase/` | Migrations SQL, seed, Edge Functions Deno |

## Prerequisites

- Node.js >= 22.12.0
- pnpm >= 9.0

> **Production ERP** depuis le 21 décembre 2026 : Supabase auto-hébergé sur VPS,
> API `https://erp-api.the-breakery.com`, back-office Vercel, terminaux locaux.
> `projectRef` indique la lignée historique. Les publications exigent
> `SUPABASE_BACKEND_URL_PRODUCTION` égal à cette origine et un manifeste concordant.
> Le DEV officiel et la CI restent sur Cloud V3 `ikcyvlovptebroadgtvd`.
> DEV VPS arrêté hors sauvegarde. Docker local retiré.
> Voir [ADR-078](docs/adr/078-cibles-erp-vps.md) et [état des environnements](docs/runbooks/etat-environnements.md).

## Quick start

```bash
# 1. Install deps
pnpm install

# 2. Configure env — create a repo-ROOT .env from .env.example, with
#    VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY pointing at the cloud V3 dev project.
#    Both apps set envDir to the repo root (apps/*/vite.config.ts), so Vite reads THAT
#    file — an apps/<app>/.env is NOT loaded.
#    Vitest reads apps/<app>/.env.local instead — copy the same values there to run
#    the live-RPC tests.

# 3. Start the apps (they connect to the cloud DB directly)
pnpm dev
```

POS : http://localhost:5173
Backoffice : http://localhost:5174
Tableau de bord DEV Cloud : https://supabase.com/dashboard/project/ikcyvlovptebroadgtvd

DEV migrations, SQL, pgTAP and type regen are applied through the Supabase MCP tools against the cloud project — never `supabase db reset`.

## Seeded credentials

| Role | PIN | Permissions |
|---|---|---|
| Mamat (Owner) — SUPER_ADMIN | `1234` | Toutes |
| Test Cashier — CASHIER | `5678` | POS sale + open shift seulement |

## Scripts

| Command | Effect |
|---|---|
| `pnpm context:snapshot:pos` | Liste le périmètre de contexte POS (surtout pour démarrage de session) |
| `pnpm context:snapshot:bo` | Liste le périmètre de contexte Backoffice |
| `pnpm context:snapshot:domain` | Liste le périmètre de contexte Domain |
| `pnpm context:snapshot:supabase` | Liste le périmètre de contexte Supabase |
| `pnpm dev` | Démarre les 2 apps en parallèle |
| `pnpm build` | Build prod des 2 apps |
| `pnpm lint` | ESLint sur tout (0 warning toléré) |
| `pnpm typecheck` | TypeScript strict 0 erreur |
| `pnpm test` | Vitest + couverture |
| `pnpm test:watch` | Vitest en watch |
| `pnpm format` | Prettier write |
| `pnpm db:types` | Régénère `packages/supabase/src/types.generated.ts` (préférer le MCP `generate_typescript_types`) |

> `pnpm db:start` / `pnpm db:reset` (Docker-based) sont obsolètes — la cible DEV est le projet Cloud V3 dev, géré via les outils Supabase MCP. Voir `CLAUDE.md`.

## Gestion du contexte par session

Quand une session porte uniquement sur un sous-domaine (POS, BO, domaine, Supabase), on charge d'abord un périmètre ciblé pour garder la fenêtre légère :

- `pnpm context:snapshot:pos`
- `pnpm context:snapshot:bo`
- `pnpm context:snapshot:domain`
- `pnpm context:snapshot:supabase`

La définition des profils et de leurs dépendances vit dans `scripts/agents/context.mjs`. La fiche qui les décrivait a été archivée le 2026-11-09 ; les commandes font foi.

## Contexte, reprise et outils optionnels

Les [règles agents](AGENTS.md), [décisions](docs/adr/) et
[observations datées](docs/runbooks/etat-environnements.md) restent les sources
de reprise. Les profils de contexte ne sont que des inventaires.

Headroom distingue un proxy local, un MCP de compression/récupération et un
cache temporaire. Le MCP projet fixe la version validée 0.37.0 ; la présence
d'une configuration ne prouve ni son chargement par le client ni son lancement.
Le proxy et ses réglages globaux ne sont pas provisionnés par le dépôt.

Le guide des outils de contexte a été archivé le 2026-11-09 : ses relevés de
preuves étaient datés et non revérifiés. Aucun nouvel outil n'est à installer
pour lire le dépôt ; aucune commande d'installation ne vaut autorisation de
modifier les réglages du client.

## Testing

```bash
pnpm test                                 # tous les packages
pnpm --filter @breakery/domain test       # un package
pnpm --filter @breakery/app-pos test:watch
pnpm --filter @breakery/supabase test inventory   # Vitest live RPC contre le cloud V3 dev (env requise)
```

Couverture : 90% domain, 85% utils, 70% ui, smoke tests apps.

## Documentation

- **Loi du dépôt — conventions et patterns critiques** : [`CLAUDE.md`](CLAUDE.md) (**source de vérité**)
- **Décisions arbitrées, immuables** : [`docs/adr/`](docs/adr/)
- **Vérité fonctionnelle — ce qui est, ce qui est décidé** : [`docs/SPECS_OFFICIELS_ERP_POS.md`](docs/SPECS_OFFICIELS_ERP_POS.md)
- **Relevé d'audit du 2026-11-09 et plan de finition** : [`docs/audit-2026-11/`](docs/audit-2026-11/)
- **Procédures opérationnelles** : [`docs/runbooks/`](docs/runbooks/)
- **Carte de la documentation + hiérarchie de vérité** : [`docs/README.md`](docs/README.md)

Les fiches d'objectifs par module et la référence produit ont été **archivées le
2026-11-09** dans `docs/_archive_obsolete/` : elles décrivaient au présent une
vingtaine de features inexistantes. `docs/SPECS_OFFICIELS_ERP_POS.md` les
remplace.

## Conventions

| Élément | Convention |
|---|---|
| Composants React | `PascalCase.tsx` |
| Hooks | `useCamelCase.ts` |
| Stores | `camelCaseStore.ts` |
| Tables DB | `snake_case_plural` |
| Migrations | `<YYYYMMDD><compteur 6 chiffres>_snake_case.sql` — numérotation **NAME-block monotone**, pas un horodatage : vérifier le numéro le plus haut de `supabase/migrations/` avant de choisir (cf. `CLAUDE.md` → *Critical patterns*) |
| Permissions | `module.action` (e.g. `pos.sale.create`) |
| Money | `DECIMAL(12,2)` IDR, `roundIdr()` à la centaine |
| Timezone | DB + apps en `Asia/Makassar` (WITA, UTC+8) |

## Sécurité

- PIN bcrypt 4-6 digits, lockout 5 fails / 15 min
- Custom session token (UUID v4 -> SHA-256 stored) + Supabase JWT en parallèle
- Timeout : 30 min inactivity / 24h hard cap
- RLS sur toutes les tables `public.*` (helper `is_authenticated()` + `has_permission()`)
- Edge Functions rate-limit IP 20/min

## License

Privé.
