-- ADR-069 — source des déclarations de perte : saisie du personnel ou perte
-- automatique. Vérifie la colonne, la reprise de l'historique et le rapport de
-- pertes v6, et la page Contrôles (controls_daily v2). L'écriture de la source par le comptage (expiration Delight) est
-- couverte par adr058_display_count (C31b, C39b).
-- Lancer via MCP execute_sql dans BEGIN/ROLLBACK.

BEGIN;
\ir helpers/cancel_contract.sql
\ir helpers/released_report_days.sql
SELECT pg_temp.fixture_released_days(current_date,current_date);
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(12);

-- ── Colonne ────────────────────────────────────────────────────────────────
SELECT has_column('public','stock_declarations','source','W1 colonne source présente');
SELECT col_not_null('public','stock_declarations','source','W2 source obligatoire');
SELECT col_default_is('public','stock_declarations','source','staff'::text,'W3 une saisie sans source est du personnel');
SELECT enum_has_labels('public','stock_declaration_source',ARRAY['staff','delight_reserve_expiry','closing_rule'],
  'W4 trois origines, source unique Postgres');

-- ── Reprise : toute expiration Delight tracée porte sa source ──────────────
SELECT ok(NOT EXISTS(SELECT 1 FROM stock_declarations d JOIN audit_logs a
   ON a.entity_type='stock_declarations' AND a.entity_id=d.id AND a.action='stock.declaration_submitted'
  WHERE a.metadata->>'source'='delight_reserve_expiry' AND d.source<>'delight_reserve_expiry'),
  'W5 aucune expiration Delight tracée n''est restée source staff');

-- ── Rapport v6 : une perte automatique et une perte du personnel ───────────
CREATE TEMP TABLE _w AS
SELECT (SELECT id FROM products WHERE deleted_at IS NULL ORDER BY id LIMIT 1) prod,
       (SELECT id FROM user_profiles WHERE role_code='SUPER_ADMIN' AND is_active AND deleted_at IS NULL
         AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1) owner_profile,
       (SELECT auth_user_id FROM user_profiles WHERE role_code='SUPER_ADMIN' AND is_active AND deleted_at IS NULL
         AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1) owner_auth,
       gen_random_uuid() d_auto, gen_random_uuid() d_staff, gen_random_uuid() m_auto, gen_random_uuid() m_staff;
INSERT INTO stock_declarations(id,operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,
  idempotency_key,status,display_withdrawal_applied,source)
SELECT d_auto,'display_waste',prod,3,3,'expired','expired'::waste_reason,owner_profile,gen_random_uuid(),'approved',true,
  'delight_reserve_expiry'::stock_declaration_source FROM _w
UNION ALL
SELECT d_staff,'display_waste',prod,2,2,'adr069 staff','damaged'::waste_reason,owner_profile,gen_random_uuid(),'approved',true,
  'staff'::stock_declaration_source FROM _w;
INSERT INTO stock_movements(id,product_id,movement_type,quantity,unit,unit_cost,reason,reference_type,reference_id,created_by)
SELECT m_auto,prod,'waste'::movement_type,-3,'pcs',1000,'expired','stock_declaration',d_auto,owner_profile FROM _w
UNION ALL
SELECT m_staff,prod,'waste',-2,'pcs',1000,'adr069 staff','stock_declaration',d_staff,owner_profile FROM _w;

CREATE TEMP TABLE _r(v jsonb);
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims',json_build_object('sub',(SELECT owner_auth FROM _w))::text,true);
  INSERT INTO _r SELECT get_wastage_report_v6(current_date::text,current_date::text);
END $$;

SELECT is((SELECT l->>'source' FROM _r, jsonb_array_elements(v->'lines') l WHERE l->>'id'=(SELECT m_auto::text FROM _w)),
  'delight_reserve_expiry','W6 la ligne automatique porte sa source');
SELECT is((SELECT l->>'source' FROM _r, jsonb_array_elements(v->'lines') l WHERE l->>'id'=(SELECT m_staff::text FROM _w)),
  'staff','W7 la ligne du personnel porte la source staff');
SELECT ok((SELECT (v->'summary'->>'total_automatic_waste_value')::numeric >= 3000
   AND (v->'summary'->>'total_automatic_waste_qty')::numeric >= 3 FROM _r),
  'W8 le résumé compte la perte automatique');
SELECT ok(NOT has_function_privilege('anon','public.get_wastage_report_v6(text,text)','EXECUTE')
  AND (SELECT valid AND has_function_privilege('authenticated',
    CASE WHEN active THEN 'public.get_wastage_report_v7(text,text)' ELSE 'public.get_wastage_report_v6(text,text)' END,
    'EXECUTE') FROM pg_temp.cancel_contract)
  AND to_regprocedure('public.get_wastage_report_v5(text,text)') IS NULL,
  'W9 version active fermée à anon, ouverte à authenticated ; v5 supprimée');

-- ── Contrôles du propriétaire (controls_daily v2) ─────────────────────────
-- Une expiration Delight d'hier, déclarée au nom d'un employé : elle doit
-- sortir dans `waste_automatic`, jamais dans la ligne `waste` de l'employé.
INSERT INTO stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,
  idempotency_key,status,display_withdrawal_applied,source,declared_at)
SELECT 'display_waste',prod,4,4,'adr069 auto','expired'::waste_reason,
  (SELECT id FROM user_profiles WHERE role_code<>'SUPER_ADMIN' AND is_active AND deleted_at IS NULL ORDER BY id LIMIT 1),
  gen_random_uuid(),'pending',true,'delight_reserve_expiry'::stock_declaration_source,
  (current_date-1)::timestamptz + interval '18 hours' FROM _w;
CREATE TEMP TABLE _c(v jsonb);
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims',json_build_object('sub',(SELECT owner_auth FROM _w))::text,true);
  PERFORM set_config('request.jwt.claim.sub',(SELECT owner_auth FROM _w)::text,true);
  INSERT INTO _c SELECT controls_daily_v2(current_date-1);
END $$;
SELECT ok((SELECT count(*)=1 FROM _c, jsonb_array_elements(v->'findings') f
   WHERE f->>'kind'='waste_automatic' AND f->>'subject'='Automatic (display count)'),
  'W10 contrôles : la perte automatique a sa propre ligne, sans déclarant');
SELECT ok(NOT EXISTS(SELECT 1 FROM _c, jsonb_array_elements(v->'findings') f
   WHERE f->>'kind'='waste' AND f->>'detail' LIKE '%' || (SELECT name FROM products WHERE id=(SELECT prod FROM _w)) || ' x4.0%'),
  'W11 contrôles : la perte automatique n''est pas imputée à l''employé du comptage');
SELECT ok((SELECT count(*)=1 FROM _c, jsonb_array_elements(v->'findings') f
   WHERE f->>'kind'='pending_automatic' AND f->>'subject'='Automatic (display count)')
  AND NOT EXISTS(SELECT 1 FROM _c, jsonb_array_elements(v->'findings') f
   WHERE f->>'kind'='pending_declarations' AND f->>'key' = 'Q2:pending_declarations:' ||
     (SELECT id FROM user_profiles WHERE role_code<>'SUPER_ADMIN' AND is_active AND deleted_at IS NULL ORDER BY id LIMIT 1)::text
     AND NOT EXISTS(SELECT 1 FROM stock_declarations d WHERE d.status='pending' AND d.source='staff'
       AND d.declared_by=(SELECT id FROM user_profiles WHERE role_code<>'SUPER_ADMIN' AND is_active AND deleted_at IS NULL ORDER BY id LIMIT 1))),
  'W12 contrôles : une perte automatique en attente a sa propre ligne, hors de l''attente de l''employé');

SELECT * FROM finish();
ROLLBACK;
