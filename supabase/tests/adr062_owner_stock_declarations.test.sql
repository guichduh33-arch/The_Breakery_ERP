-- supabase/tests/adr062_owner_stock_declarations.test.sql
--
-- ADR-062 (2026-12-08) — migration 20261208000006.
--   Un ajustement ou une perte de stock déclaré par le propriétaire
--   (SUPER_ADMIN) est approuvé à son nom dans la même transaction : le stock
--   bouge tout de suite, l'auto-approbation est tracée. Les autres rôles
--   gardent le circuit de l'ADR-041. Le propriétaire peut approuver ou rejeter
--   ses propres déclarations restées en attente.
-- Autonome (aucun helper) : exécutable via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(22);
CREATE TEMP TABLE adr062_results (name text, passed boolean);

DO $test$
DECLARE
  owner_auth uuid := '00000000-0000-0000-0000-000000000001';
  manager_auth uuid := '00000000-0000-0000-0000-000000000004';
  owner_profile uuid; manager_profile uuid;
  cat uuid := (SELECT id FROM categories LIMIT 1);
  stk uuid := gen_random_uuid(); dsp uuid := gen_random_uuid();
  k_adjust uuid := gen_random_uuid(); k_waste uuid := gen_random_uuid();
  k_big uuid := gen_random_uuid(); k_manager uuid := gen_random_uuid();
  legacy_a uuid := gen_random_uuid(); legacy_b uuid := gen_random_uuid();
  r jsonb; r2 jsonb; d stock_declarations%ROWTYPE; refused boolean; v_err text;
BEGIN
  SELECT id INTO owner_profile FROM user_profiles WHERE auth_user_id = owner_auth AND deleted_at IS NULL;
  SELECT id INTO manager_profile FROM user_profiles WHERE auth_user_id = manager_auth AND deleted_at IS NULL;
  IF owner_profile IS NULL OR manager_profile IS NULL OR cat IS NULL THEN RAISE EXCEPTION 'Missing seeded rows'; END IF;

  INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, track_inventory, is_display_item)
  VALUES (stk, 'A62-STK-' || left(stk::text, 8), 'adr062 stock', cat, 1000, 10, 'pcs', true, false),
         (dsp, 'A62-DSP-' || left(dsp::text, 8), 'adr062 display', cat, 1000, 20, 'pcs', true, true);
  INSERT INTO display_stock (product_id, quantity) VALUES (dsp, 5)
    ON CONFLICT (product_id) DO UPDATE SET quantity = 5;

  -- ── Le propriétaire : appliqué tout de suite ────────────────────────────
  PERFORM set_config('request.jwt.claim.sub', owner_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_auth, 'role', 'authenticated')::text, true);

  r := submit_stock_declaration_v5('adjust', stk, 7, 'adr062 owner recount', k_adjust);
  SELECT * INTO d FROM stock_declarations WHERE idempotency_key = k_adjust;
  INSERT INTO adr062_results VALUES ('T1 an owner adjustment is approved at once and moves stock',
    r->>'status' = 'approved' AND (r->>'self_approved')::boolean AND NOT (r->>'idempotent_replay')::boolean
    AND (SELECT current_stock FROM products WHERE id = stk) = 7
    AND d.status = 'approved' AND d.reviewed_by = owner_profile AND d.declared_by = owner_profile AND d.self_reviewed);
  INSERT INTO adr062_results VALUES ('T2 the owner adjustment writes exactly one ledger movement',
    (SELECT count(*) FROM stock_movements WHERE idempotency_key = d.id) = 1
    AND EXISTS (SELECT 1 FROM stock_movements WHERE idempotency_key = d.id
                  AND movement_type = 'adjustment' AND quantity = -3));
  INSERT INTO adr062_results VALUES ('T3 the owner adjustment is audited as submitted then self-approved',
    EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = d.id AND action = 'stock.declaration_submitted' AND actor_id = owner_profile)
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = d.id AND action = 'stock.declaration_self_approved'
                  AND actor_id = owner_profile AND (metadata->>'self_approved')::boolean)
    AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = d.id AND action = 'stock.declaration_approved'));

  r2 := submit_stock_declaration_v5('adjust', stk, 7, 'adr062 owner recount', k_adjust);
  INSERT INTO adr062_results VALUES ('T4 a replay returns the approved declaration without a second movement',
    (r2->>'idempotent_replay')::boolean AND r2->>'status' = 'approved' AND (r2->>'self_approved')::boolean
    AND r2->>'declaration_id' = d.id::text
    AND (SELECT count(*) FROM stock_movements WHERE idempotency_key = d.id) = 1);

  r := submit_stock_declaration_v5('waste', stk, 2, NULL, k_waste, 'damaged');
  INSERT INTO adr062_results VALUES ('T5 an owner loss is approved at once and moves stock',
    r->>'status' = 'approved' AND (r->>'self_approved')::boolean
    AND (SELECT current_stock FROM products WHERE id = stk) = 5
    AND EXISTS (SELECT 1 FROM stock_movements m JOIN stock_declarations s ON s.id = m.idempotency_key
                 WHERE s.idempotency_key = k_waste AND m.movement_type = 'waste' AND m.quantity = -2));

  refused := false;
  BEGIN
    PERFORM submit_stock_declaration_v5('waste', stk, 50, NULL, k_big, 'expired');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    refused := v_err LIKE '%insufficient_stock%';
  END;
  INSERT INTO adr062_results VALUES ('T6 an owner loss above stock is refused and leaves no declaration',
    refused AND NOT EXISTS (SELECT 1 FROM stock_declarations WHERE idempotency_key = k_big)
    AND (SELECT current_stock FROM products WHERE id = stk) = 5);

  r := submit_stock_declaration_v3('adjust', stk, 6, 'adr062 owner via relay', gen_random_uuid());
  INSERT INTO adr062_results VALUES ('T7 the v3 relay applies the owner adjustment too',
    r->>'status' = 'approved' AND (SELECT current_stock FROM products WHERE id = stk) = 6);

  r := waste_display_stock_v6(dsp, 2, 'leftover', NULL, gen_random_uuid());
  INSERT INTO adr062_results VALUES ('T8 an owner display loss from the till removes the display and global stock at once',
    r->>'status' = 'approved' AND (r->>'display_withdrawal_applied')::boolean
    AND (SELECT quantity FROM display_stock WHERE product_id = dsp) = 3
    AND (SELECT current_stock FROM products WHERE id = dsp) = 18);

  -- ── Un manager : circuit de l'ADR-041 inchangé ──────────────────────────
  PERFORM set_config('request.jwt.claim.sub', manager_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', manager_auth, 'role', 'authenticated')::text, true);
  r := submit_stock_declaration_v5('waste', stk, 1, NULL, k_manager, 'expired');
  INSERT INTO adr062_results VALUES ('T9 a manager loss stays pending and does not move stock',
    r->>'status' = 'pending' AND NOT (r->>'self_approved')::boolean
    AND (SELECT current_stock FROM products WHERE id = stk) = 6
    AND NOT EXISTS (SELECT 1 FROM stock_movements m JOIN stock_declarations s ON s.id = m.idempotency_key
                     WHERE s.idempotency_key = k_manager));
  refused := false;
  BEGIN
    PERFORM approve_stock_declaration_v6((r->>'declaration_id')::uuid);
  EXCEPTION WHEN SQLSTATE 'P0003' THEN refused := SQLERRM = 'owner_required'; END;
  INSERT INTO adr062_results VALUES ('T10 a manager still cannot approve', refused);

  -- ── Le propriétaire approuve la déclaration d'un autre ──────────────────
  PERFORM set_config('request.jwt.claim.sub', owner_auth::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', owner_auth, 'role', 'authenticated')::text, true);
  r := approve_stock_declaration_v6((r->>'declaration_id')::uuid);
  SELECT * INTO d FROM stock_declarations WHERE idempotency_key = k_manager;
  INSERT INTO adr062_results VALUES ('T11 approving another declarant stays an independent approval',
    d.status = 'approved' AND NOT d.self_reviewed AND d.reviewed_by = owner_profile
    AND NOT (r->>'self_approved')::boolean
    AND (SELECT current_stock FROM products WHERE id = stk) = 5
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = d.id AND action = 'stock.declaration_approved'
                  AND NOT (metadata->>'self_approved')::boolean));

  -- ── Déclarations du propriétaire restées en attente (d'avant l'ADR-062) ─
  INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, declared_by, idempotency_key)
  VALUES (legacy_a, 'adjust', stk, 4, 5, 'adr062 legacy pending A', owner_profile, gen_random_uuid()),
         (legacy_b, 'adjust', stk, 9, 5, 'adr062 legacy pending B', owner_profile, gen_random_uuid());
  r := approve_stock_declaration_v6(legacy_a);
  SELECT * INTO d FROM stock_declarations WHERE id = legacy_a;
  INSERT INTO adr062_results VALUES ('T12 the owner approves an own pending declaration, traced',
    d.status = 'approved' AND d.self_reviewed AND d.reviewed_by = owner_profile
    AND (r->>'self_approved')::boolean
    AND (SELECT current_stock FROM products WHERE id = stk) = 4
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = legacy_a AND action = 'stock.declaration_self_approved'));

  r := reject_stock_declaration_v2(legacy_b, 'adr062 stale count');
  SELECT * INTO d FROM stock_declarations WHERE id = legacy_b;
  INSERT INTO adr062_results VALUES ('T13 the owner rejects an own pending declaration, traced',
    r->>'status' = 'rejected' AND d.status = 'rejected' AND d.self_reviewed
    AND (SELECT current_stock FROM products WHERE id = stk) = 4
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = legacy_b AND action = 'stock.declaration_rejected'
                  AND (metadata->>'self_rejected')::boolean));

  -- ── La contrainte refuse une auto-revue non marquée ─────────────────────
  refused := false;
  BEGIN
    UPDATE stock_declarations SET status = 'approved', reviewed_by = declared_by, reviewed_at = now(), self_reviewed = false
     WHERE idempotency_key = k_manager;
  EXCEPTION WHEN check_violation THEN refused := true; END;
  INSERT INTO adr062_results VALUES ('T14 the table refuses an unmarked self-review', refused);
  refused := false;
  BEGIN
    UPDATE stock_declarations SET self_reviewed = true WHERE idempotency_key = k_manager;
  EXCEPTION WHEN check_violation THEN refused := true; END;
  INSERT INTO adr062_results VALUES ('T15 the table refuses a self-review mark on an independent review', refused);
END $test$;

SELECT ok(passed, name) FROM adr062_results ORDER BY name;

-- Schéma et droits.
SELECT col_type_is('public', 'stock_declarations', 'self_reviewed', 'boolean', 'T16 self_reviewed is a boolean');
SELECT col_not_null('public', 'stock_declarations', 'self_reviewed', 'T17 self_reviewed is not null');
SELECT ok(NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.stock_declarations'::regclass
                        AND conname = 'stock_declarations_check')
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.stock_declarations'::regclass
                    AND conname = 'stock_declarations_independent_review_check')
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.stock_declarations'::regclass
                    AND conname = 'stock_declarations_self_review_check'),
  'T18 the blanket self-review ban is replaced by the two review constraints');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('approve_stock_declaration_v4','approve_stock_declaration_v5',
                                                         'reject_stock_declaration_v1')), 0,
  'T19 replaced approval and rejection versions are dropped');
SELECT ok((SELECT prosrc FROM pg_proc WHERE oid = 'public.submit_stock_declaration_v4(text,uuid,numeric,text,uuid,public.waste_reason)'::regprocedure)
            LIKE '%submit_stock_declaration_v5(%',
  'T20 submit v4 is a relay to v5');
SELECT ok(NOT has_function_privilege('anon', 'public.submit_stock_declaration_v5(text,uuid,numeric,text,uuid,public.waste_reason)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.approve_stock_declaration_v6(uuid)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.reject_stock_declaration_v2(uuid,text)', 'EXECUTE'),
  'T21 anon executes none of the new versions');
SELECT ok(has_function_privilege('authenticated', 'public.submit_stock_declaration_v5(text,uuid,numeric,text,uuid,public.waste_reason)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.approve_stock_declaration_v6(uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.reject_stock_declaration_v2(uuid,text)', 'EXECUTE'),
  'T22 a signed-in account executes the new versions');

SELECT * FROM finish();
ROLLBACK;
