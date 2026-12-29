-- supabase/tests/inventory_phase1_complete.test.sql
-- Session 12 / Phase 1 (complete) — pgTAP test suite
-- Couvre les 7 migrations Phase 1 (20260516000012-18) :
--   - sections + stock_locations
--   - unit_conversions + convert_quantity()
--   - extension enum movement_type (11 valeurs)
--   - extension products (unit + cost_price)
--   - extension stock_movements (sections + unit + metadata + CHECKs)
--   - section_stock cache + RLS lockdown
--   - 8 nouvelles permissions + has_permission v8 (MANAGER whitelist étendue)
--
-- Runner :
--   bash supabase/tests/run_pgtap.sh inventory_phase1
-- ou via pnpm db:reset puis run_pgtap.sh.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

-- Plan counts EVERY pgTAP assertion (some T-blocks emit multiple assertions
-- e.g. T9 has 2, T10 has 4). Total = 17.
-- ADR-027 (2026-08-16) : T3 (stock_locations FK — table droppée) et T11
-- (section_stock RLS — table droppée) supprimés. Numéros laissés vacants.
SELECT plan(17);

-- ---------------------------------------------------------------------------
-- T1 — 5 sections seedées avec les bons codes
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT COUNT(*)::INT FROM sections
    WHERE code IN ('MAIN_WAREHOUSE','PRODUCTION_KITCHEN','PASTRY','CAFE_STORAGE','FRONT_SALES')),
  5,
  'T1: 5 sections seedées par défaut avec les bons codes'
);

-- ---------------------------------------------------------------------------
-- T2 — sections.code est UNIQUE
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$INSERT INTO sections (code, name, kind) VALUES ('MAIN_WAREHOUSE', 'duplicate', 'warehouse')$$,
  '23505',
  NULL,
  'T2: sections.code UNIQUE constraint enforce duplicate insert'
);

-- ---------------------------------------------------------------------------
-- T3 — ADR-027 : stock_locations est droppée (table inutilisée, mono-section).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- T4 — unit_conversions seedée avec ≥14 lignes (6 identités + 8 conversions)
-- ---------------------------------------------------------------------------
SELECT cmp_ok(
  (SELECT COUNT(*)::INT FROM unit_conversions),
  '>=',
  14,
  'T4: unit_conversions seedée avec au moins 14 paires (6 identités + 8 conversions)'
);

-- ---------------------------------------------------------------------------
-- T5 — convert_quantity(1, 'kg', 'g') = 1000
-- ---------------------------------------------------------------------------
SELECT is(
  convert_quantity(1::DECIMAL(20,10), 'kg', 'g'),
  1000::DECIMAL(20,10),
  'T5: convert_quantity 1 kg → 1000 g'
);

-- ---------------------------------------------------------------------------
-- T6 — convert_quantity identité (from = to) renvoie qty inchangée
-- ---------------------------------------------------------------------------
SELECT is(
  convert_quantity(42.5::DECIMAL(20,10), 'pcs', 'pcs'),
  42.5::DECIMAL(20,10),
  'T6: convert_quantity identité (pcs → pcs) renvoie qty inchangée'
);

-- ---------------------------------------------------------------------------
-- T7 — convert_quantity raise unit_conversion_missing pour paire inconnue
-- ---------------------------------------------------------------------------
SELECT throws_ok(
  $$SELECT convert_quantity(1::DECIMAL(20,10), 'unknown_unit', 'pcs')$$,
  'P0002',
  NULL,
  'T7: convert_quantity raise unit_conversion_missing pour paire inconnue'
);

-- ---------------------------------------------------------------------------
-- T8 — enum movement_type contient les 11 nouvelles valeurs Phase 1
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT COUNT(*)::INT FROM unnest(enum_range(NULL::movement_type)) v
    WHERE v::TEXT IN (
      'transfer_in','transfer_out','production_in','production_out',
      'adjustment_in','adjustment_out','opname_in','opname_out',
      'incoming','purchase_return','reservation_hold','reservation_release'
    )),
  12,
  'T8: enum movement_type contient les 12 nouvelles valeurs Phase 1 (11 + reservation_release)'
);

-- ---------------------------------------------------------------------------
-- T9 — products a les colonnes unit + cost_price avec defaults
-- ---------------------------------------------------------------------------
SELECT col_default_is(
  'products', 'unit', 'pcs',
  'T9a: products.unit default = pcs'
);
SELECT col_not_null('products', 'unit',
  'T9b: products.unit NOT NULL'
);

-- ---------------------------------------------------------------------------
-- T10 — stock_movements a les nouvelles colonnes (from_section_id, to_section_id, unit, metadata)
-- ---------------------------------------------------------------------------
SELECT has_column('stock_movements', 'from_section_id',
  'T10a: stock_movements.from_section_id existe'
);
SELECT has_column('stock_movements', 'to_section_id',
  'T10b: stock_movements.to_section_id existe'
);
SELECT col_not_null('stock_movements', 'unit',
  'T10c: stock_movements.unit NOT NULL'
);
SELECT col_not_null('stock_movements', 'metadata',
  'T10d: stock_movements.metadata NOT NULL'
);

-- ---------------------------------------------------------------------------
-- T11 — ADR-027 : section_stock est droppée (cache dérivé, mono-section).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- T12 — has_permission v8 : MANAGER a opname.create / production.create.
-- ADR-027 : inventory.transfer.create / inventory.transfer.receive retirées
-- de l'assertion — ces permissions sont SUPPRIMÉES des tables
-- permissions/role_permissions (feature transferts droppée).
-- ---------------------------------------------------------------------------
DO $$
DECLARE v_uid UUID;
BEGIN
  SELECT auth_user_id INTO v_uid FROM user_profiles
   WHERE role_code='MANAGER' AND deleted_at IS NULL
     AND is_active AND auth_user_id IS NOT NULL ORDER BY created_at, id LIMIT 1;
  PERFORM set_config('breakery.t12_pass',
    (
      has_permission(v_uid, 'inventory.opname.create')    AND
      has_permission(v_uid, 'inventory.production.create')
    )::text, true);
END $$;

SELECT ok(
  current_setting('breakery.t12_pass', true)::BOOLEAN,
  'T12: MANAGER a les perms inventory Phase 1 standard restantes (opname.create, production.create)'
);

-- ---------------------------------------------------------------------------
-- T13 — has_permission v8 : MANAGER N'A PAS opname.finalize / production.delete /
--       sections.update (réservées ADMIN+).
-- S77 : inventory.recipes.update RETIRÉE de la liste — la spec recettes
-- (S13 Phase 2.A, migration 20260517000060) l'accorde DÉLIBÉRÉMENT à MANAGER
-- (« manager+ INSERT/UPDATE ») ; l'assertion Phase 1 était antérieure à ce grant.
-- ---------------------------------------------------------------------------
DO $$
DECLARE v_uid UUID;
BEGIN
  SELECT auth_user_id INTO v_uid FROM user_profiles
   WHERE role_code='MANAGER' AND deleted_at IS NULL
     AND is_active AND auth_user_id IS NOT NULL ORDER BY created_at, id LIMIT 1;
  PERFORM set_config('breakery.t13_pass',
    (
      NOT has_permission(v_uid, 'inventory.opname.finalize') AND
      NOT has_permission(v_uid, 'inventory.production.delete') AND
      has_permission(v_uid, 'inventory.recipes.update')       AND
      NOT has_permission(v_uid, 'inventory.sections.update')
    )::text, true);
END $$;

SELECT ok(
  current_setting('breakery.t13_pass', true)::BOOLEAN,
  'T13: MANAGER sans les 3 perms ADMIN+ Phase 1 (opname.finalize, production.delete, sections.update) mais AVEC recipes.update (manager+, S13 2.A)'
);

-- ---------------------------------------------------------------------------
-- T14 — has_permission v8 : ADMIN/SUPER_ADMIN a tout (branche unconditional-true)
-- Note: seed.sql only seeds a SUPER_ADMIN user; ADMIN role exists but no
-- demo user has it. Both roles share the same `unconditional-true` branch in
-- has_permission v8, so we accept either for this test.
-- ---------------------------------------------------------------------------
DO $$
DECLARE v_uid UUID;
BEGIN
  -- ADR-031 : les grants d'ADMIN sont éditables à chaud depuis /settings/roles ;
  -- seul SUPER_ADMIN a une ligne verrouillée par l'éditeur. On épingle donc le
  -- test sur SUPER_ADMIN pour qu'un réglage réel ne casse pas la CI.
  SELECT auth_user_id INTO v_uid FROM user_profiles
   WHERE role_code = 'SUPER_ADMIN' AND deleted_at IS NULL
     -- SYS-CRON (SUPER_ADMIN, inactif, sans compte auth) ferait sortir NULL,
     -- et has_permission(NULL, ...) repond faux : T14 rouge une fois sur deux.
     AND auth_user_id IS NOT NULL AND is_active
   ORDER BY created_at, id LIMIT 1;
  PERFORM set_config('breakery.t14_pass',
    (
      has_permission(v_uid, 'inventory.opname.finalize')  AND
      has_permission(v_uid, 'inventory.production.delete')AND
      has_permission(v_uid, 'inventory.recipes.update')   AND
      has_permission(v_uid, 'inventory.sections.update')
    )::text, true);
END $$;

SELECT ok(
  current_setting('breakery.t14_pass', true)::BOOLEAN,
  'T14: SUPER_ADMIN a les perms ADMIN+ inventory Phase 1 restantes (ligne verrouillée par l''éditeur ADR-031)'
);

-- ---------------------------------------------------------------------------
-- T15 — permissions inventory.* Phase 1 seedées dans la table permissions.
-- ADR-027 : inventory.transfer.create / inventory.transfer.receive retirées
-- de la liste et du compte attendu (8 -> 6) — SUPPRIMÉES des tables
-- permissions/role_permissions (feature transferts droppée).
-- ---------------------------------------------------------------------------
SELECT is(
  (SELECT COUNT(*)::INT FROM permissions WHERE code IN (
    'inventory.opname.create','inventory.opname.finalize',
    'inventory.production.create','inventory.production.delete',
    'inventory.recipes.update','inventory.sections.update'
  )),
  6,
  'T15: 6 permissions inventory.* Phase 1 restantes seedées dans la table permissions'
);

-- ---------------------------------------------------------------------------
SELECT * FROM finish();

ROLLBACK;
