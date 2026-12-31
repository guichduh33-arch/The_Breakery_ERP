-- ADR-070 — Contrôle de la facture d'un bon et réception conditionnée.
--   purchase_order_invoice_checks, begin/record_po_invoice_check_v1 (EF),
--   override_po_invoice_check_v1 (super admin), get_po_invoice_verification_v1,
--   update_purchase_order_v4 (taux de PPN), déclencheur invoice_verified_before_receipt,
--   set_po_invoice_v3 / can_upload_po_invoice_v3 (bon payé dont la facture est illisible).
-- N'inclut PAS helpers/po_invoice_verified.sql : la vraie garde est testée ici.
-- Les appels EF (service_role) tournent sous postgres ; les droits sont testés à part.
-- Comptes, bons, contrôles et réceptions disparaissent au ROLLBACK.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(73);

CREATE TEMP TABLE pic(k text PRIMARY KEY, id uuid);
CREATE FUNCTION pg_temp.v(p_key text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM pic WHERE k = p_key $$;
CREATE FUNCTION pg_temp.st(p_key text) RETURNS jsonb LANGUAGE sql
  AS $$ SELECT public._po_invoice_verification_v1(pg_temp.v(p_key)) $$;
-- Facture simulée : métadonnées Storage seulement, aucun octet.
CREATE FUNCTION pg_temp.attach_invoice(p_po uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text := 'purchase-orders/' || p_po || '/' || gen_random_uuid() || '.pdf';
BEGIN
  INSERT INTO storage.objects(bucket_id, name, owner_id, metadata)
    VALUES ('purchase-invoices', v, gen_random_uuid()::text, jsonb_build_object('mimetype', 'application/pdf', 'size', 7));
  UPDATE purchase_orders SET invoice_path = v WHERE id = p_po;
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.receive(p_po uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.receive_purchase_order_v10(p_po, (SELECT jsonb_agg(jsonb_build_object(
    'po_item_id', i.id, 'received_quantity', i.quantity)) FROM purchase_order_items i WHERE i.po_id = p_po),
    gen_random_uuid()) $$;
-- Enregistrement comme le fait l'EF : facture et empreinte lues au début.
CREATE FUNCTION pg_temp.rec(p_po uuid, p_key uuid, p_status text, p_reasons text[] DEFAULT '{}',
  p_corr jsonb DEFAULT NULL, p_fp text DEFAULT NULL, p_path text DEFAULT NULL, p_session uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.record_po_invoice_check_v1(COALESCE(p_session, (SELECT id FROM pic WHERE k = 's_owner')),
    p_po, p_key, COALESCE(p_path, (SELECT invoice_path FROM purchase_orders WHERE id = p_po)),
    COALESCE(p_fp, public._po_content_fingerprint_v1(p_po)), p_status, p_reasons, 'pgtap',
    '[]'::jsonb, p_corr, NULL, 'pgtap-model') $$;

DO $fixture$
DECLARE
  oa uuid := gen_random_uuid(); op uuid := gen_random_uuid();   -- super admin
  ba uuid := gen_random_uuid(); bp uuid := gen_random_uuid();   -- acheteur sans droit de modifier
  cat uuid := gen_random_uuid(); s uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  v_items jsonb; po uuid; v_k text;
BEGIN
  INSERT INTO auth.users(id) VALUES (oa), (ba);
  INSERT INTO user_profiles(id, auth_user_id, role_code, full_name, employee_code, is_active, pin_hash) VALUES
    (op, oa, 'SUPER_ADMIN', 'PIC owner', 'PIC-O-'||left(op::text,8), true, public.hash_pin('246810')),
    (bp, ba, 'ADMIN',       'PIC buyer', 'PIC-B-'||left(bp::text,8), true, public.hash_pin('135791'));
  INSERT INTO user_permission_overrides(user_profile_id, permission_code, is_granted, reason)
    VALUES (bp, 'purchasing.po.edit', false, 'pgtap: buyer without edit');
  INSERT INTO categories(id, name, slug, category_type)
    VALUES (cat, 'PIC fixture', 'pic-'||cat, 'raw_material');
  INSERT INTO suppliers(id, code, name, payment_terms_days, is_active)
    VALUES (s, 'PIC-'||left(s::text,8), 'PIC supplier', 30, true);
  INSERT INTO products(id, sku, name, category_id, retail_price, current_stock, cost_price,
    unit, product_type, is_active, track_inventory, deduct_stock)
    VALUES (p, 'PIC-'||left(p::text,8), 'PIC product', cat, 500, 0, 1000, 'pcs', 'finished', true, true, true);

  PERFORM pg_temp.authenticate_pin(ba);
  INSERT INTO pic VALUES ('s_buyer', (current_setting('request.jwt.claims')::jsonb->>'session_id')::uuid);
  PERFORM pg_temp.authenticate_pin(oa);
  INSERT INTO pic VALUES ('s_owner', (current_setting('request.jwt.claims')::jsonb->>'session_id')::uuid);

  -- 10 pièces à 1000, sans PPN : sous-total 10000.
  v_items := jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 10, 'unit', 'pcs', 'unit_cost', 1000));
  -- A : flux nominal. B : correction. C : sans facture. D : illisible.
  -- E : à revoir puis débloqué. F : modifié après vérification. H : import historique.
  FOREACH v_k IN ARRAY ARRAY['A','B','C','D','E','F','H'] LOOP
    po := (create_purchase_order_v4(p_supplier_id := s, p_items := v_items,
      p_payment_terms := 'credit', p_vat_rate := 0)->>'po_id')::uuid;
    INSERT INTO pic VALUES (v_k, po);
    IF v_k NOT IN ('C', 'H') THEN PERFORM pg_temp.attach_invoice(po); END IF;
  END LOOP;
  UPDATE purchase_orders SET is_historical_import = true WHERE id = (SELECT id FROM pic WHERE k = 'H');

  INSERT INTO pic VALUES ('oa', oa), ('ba', ba), ('op', op),
    ('kA', gen_random_uuid()), ('kB', gen_random_uuid()), ('kE', gen_random_uuid()), ('kD', gen_random_uuid());
END
$fixture$;

-- ─── Droits et objets ────────────────────────────────────────────────────────
SELECT ok(NOT has_table_privilege('authenticated', 'public.purchase_order_invoice_checks', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.purchase_order_invoice_checks', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.purchase_order_invoice_checks', 'UPDATE')
  AND NOT has_table_privilege('service_role', 'public.purchase_order_invoice_checks', 'DELETE'),
  'contrôles : fermés aux clients, append-only même pour service_role');
SELECT ok(NOT has_function_privilege('authenticated', 'public.begin_po_invoice_check_v1(uuid,uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.begin_po_invoice_check_v1(uuid,uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.begin_po_invoice_check_v1(uuid,uuid,uuid)', 'EXECUTE'),
  'begin : service_role seulement');
SELECT ok(NOT has_function_privilege('authenticated',
    'public.record_po_invoice_check_v1(uuid,uuid,uuid,text,text,text,text[],text,jsonb,jsonb,jsonb,text)', 'EXECUTE')
  AND has_function_privilege('service_role',
    'public.record_po_invoice_check_v1(uuid,uuid,uuid,text,text,text,text[],text,jsonb,jsonb,jsonb,text)', 'EXECUTE'),
  'record : service_role seulement');
SELECT ok(has_function_privilege('authenticated', 'public.override_po_invoice_check_v1(uuid,text,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.override_po_invoice_check_v1(uuid,text,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('public', 'public.override_po_invoice_check_v1(uuid,text,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_po_invoice_verification_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.get_po_invoice_verification_v1(uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.update_purchase_order_v4(uuid,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.update_purchase_order_v4(uuid,jsonb)', 'EXECUTE'),
  'override, lecture et update v4 : authenticated seulement');
SELECT ok(NOT has_function_privilege('authenticated', 'public._apply_po_patch_v1(uuid,jsonb,uuid,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._po_invoice_verification_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._po_content_fingerprint_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._po_invoice_check_actor_v1(uuid)', 'EXECUTE'),
  'les helpers restent internes');
SELECT ok(NOT has_function_privilege('service_role', 'public._apply_po_patch_v1(uuid,jsonb,uuid,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public._po_invoice_verification_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public._po_content_fingerprint_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public._po_invoice_check_actor_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public._po_invoice_check_result_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public._po_invoice_illegible_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._po_invoice_illegible_v1(uuid)', 'EXECUTE'),
  'les helpers restent internes, même pour service_role');
SELECT ok(has_function_privilege('authenticated', 'public.can_upload_po_invoice_v3(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.can_upload_po_invoice_v3(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('public', 'public.can_upload_po_invoice_v3(uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.set_po_invoice_v3(uuid,text,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.set_po_invoice_v3(uuid,text,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('public', 'public.set_po_invoice_v3(uuid,text,text,uuid)', 'EXECUTE'),
  'dépôt de facture v3 : authenticated seulement');
SELECT ok(to_regprocedure('public.update_purchase_order_v3(uuid,jsonb)') IS NULL
  AND to_regprocedure('public.set_po_invoice_v2(uuid,text,text,uuid)') IS NULL
  AND to_regprocedure('public.can_upload_po_invoice_v2(uuid)') IS NULL
  AND to_regprocedure('public._guard_invoice_fields_v2()') IS NULL, 'update v3 et dépôt v2 supprimés');
SELECT ok((SELECT bool_and(tgfoid = 'public._guard_invoice_fields_v3()'::regprocedure) AND count(*) = 2
    FROM pg_trigger WHERE tgname = 'invoice_fields_guard'
      AND tgrelid IN ('public.purchase_orders'::regclass, 'public.expenses'::regclass))
  AND (SELECT pg_get_expr(polwithcheck, polrelid) LIKE '%can_upload_po_invoice_v3%'
    FROM pg_policy WHERE polname = 'purchase_invoices_insert' AND polrelid = 'storage.objects'::regclass),
  'garde des factures et dépôt Storage sur la v3');
SELECT has_trigger('public', 'goods_receipt_notes', 'invoice_verified_before_receipt', 'garde de réception posée');

-- ─── Garde de réception ─────────────────────────────────────────────────────
SELECT throws_ok($q$SELECT pg_temp.receive(pg_temp.v('A'))$q$, '22023', 'invoice_verification_required',
  'A : facture déposée mais non vérifiée, réception refusée');
SELECT throws_ok($q$SELECT pg_temp.receive(pg_temp.v('C'))$q$, '22023', 'invoice_verification_required',
  'C : sans facture, réception refusée');
SELECT ok((pg_temp.st('H')->>'exempt')::boolean AND (pg_temp.st('H')->>'verified')::boolean,
  'H : un import historique est exempté');

-- ─── Début d'une lecture (EF) ───────────────────────────────────────────────
SELECT ok((SELECT r->'replay' = 'null'::jsonb
    AND r->'snapshot'->>'fingerprint' = public._po_content_fingerprint_v1(pg_temp.v('A'))
    AND (r->'snapshot'->>'editable')::boolean AND (r->'snapshot'->>'can_edit')::boolean
    AND jsonb_array_length(r->'snapshot'->'items') = 1
    AND r->'snapshot'->'items'->0->>'product_name' = 'PIC product'
  FROM (SELECT begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('A'), pg_temp.v('kA')) r) x),
  'begin : instantané du bon, modifiable par le super admin');
SELECT is((begin_po_invoice_check_v1(pg_temp.v('s_buyer'), pg_temp.v('A'), gen_random_uuid()))->'snapshot'->>'can_edit',
  'false', 'begin : l''acheteur sans droit de modifier ne corrige pas');
SELECT throws_ok($q$SELECT begin_po_invoice_check_v1(gen_random_uuid(), pg_temp.v('A'), gen_random_uuid())$q$,
  'PT401', 'session_expired', 'begin : session inconnue refusée');
SELECT throws_ok($q$SELECT begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('C'), gen_random_uuid())$q$,
  'P0002', 'invoice_not_found', 'begin : sans facture, rien à lire');
SELECT throws_ok($q$SELECT begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('H'), gen_random_uuid())$q$,
  '22023', 'invoice_check_not_applicable', 'begin : import historique non concerné');

-- ─── Enregistrement : validations ───────────────────────────────────────────
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'overridden')$q$,
  '22023', 'invalid_check_status', 'record : le déblocage ne passe pas par l''EF');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'needs_review', ARRAY['bogus'])$q$,
  '22023', 'invalid_check_reason', 'record : raison hors liste refusée');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'corrected')$q$,
  '22023', 'invalid_check_corrections', 'record : une correction sans contenu est refusée');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'verified', p_fp := 'stale')$q$,
  'PT409', 'po_changed', 'record : un bon modifié pendant la lecture est refusé');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'verified',
    p_path := 'purchase-orders/' || pg_temp.v('A') || '/old.pdf')$q$,
  'PT409', 'invoice_changed', 'record : une facture remplacée pendant la lecture est refusée');

-- ─── Vérification puis réception de A ───────────────────────────────────────
SELECT is((pg_temp.rec(pg_temp.v('A'), pg_temp.v('kA'), 'verified'))->>'idempotent_replay', 'false',
  'A : contrôle vérifié enregistré');
SELECT ok((pg_temp.st('A')->>'verified')::boolean AND pg_temp.st('A')->'decisive'->>'actor_name' = 'PIC owner',
  'A : vérifié, auteur lisible');
SELECT ok(EXISTS (SELECT 1 FROM audit_logs WHERE action = 'po.invoice_checked' AND entity_id = pg_temp.v('A')
  AND actor_id = pg_temp.v('op') AND metadata->>'status' = 'verified'), 'A : contrôle tracé au nom du profil');
SELECT is((pg_temp.rec(pg_temp.v('A'), pg_temp.v('kA'), 'verified'))->>'idempotent_replay', 'true',
  'record : rejeu de la même clé');
SELECT is((SELECT count(*)::int FROM purchase_order_invoice_checks WHERE po_id = pg_temp.v('A')), 1,
  'record : le rejeu n''ajoute aucune ligne');
SELECT ok((begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('A'), pg_temp.v('kA')))->'replay'->>'status' = 'verified',
  'begin : une clé déjà enregistrée rend le résultat');
SELECT throws_ok($q$SELECT begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('A'), gen_random_uuid())$q$,
  '22023', 'invoice_already_verified', 'begin : un bon vérifié ne se relit pas');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'needs_review', ARRAY['line_missing_on_invoice'])$q$,
  '22023', 'invoice_already_verified', 'record : une lecture concurrente ne déclasse pas un bon vérifié');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('E'), pg_temp.v('kA'), 'verified')$q$,
  '22023', 'invoice_check_key_conflict', 'record : une clé réutilisée sur un autre bon est refusée');
SELECT lives_ok($q$SELECT pg_temp.receive(pg_temp.v('A'))$q$, 'A : réception acceptée après vérification');
SELECT ok((pg_temp.st('A')->>'verified')::boolean AND NOT (pg_temp.st('A')->>'stale')::boolean,
  'A : la réception ne périme pas la vérification');
SELECT lives_ok($q$SELECT pg_temp.rec(pg_temp.v('A'), gen_random_uuid(), 'failed', ARRAY['service_unavailable'])$q$,
  'A : un échec technique s''enregistre');
SELECT ok((pg_temp.st('A')->>'verified')::boolean AND pg_temp.st('A')->'latest'->>'status' = 'failed',
  'A : un échec technique ne retire pas la vérification');

-- ─── Correction automatique de B ────────────────────────────────────────────
SELECT throws_ok(format($q$SELECT pg_temp.rec(pg_temp.v('B'), gen_random_uuid(), 'corrected',
    p_corr := '{"lines":[{"item_id":"%s","quantity":8}]}'::jsonb, p_session := pg_temp.v('s_buyer'))$q$,
    (SELECT id FROM purchase_order_items WHERE po_id = pg_temp.v('B'))),
  '42501', 'permission_denied: purchasing.po.edit', 'B : sans droit de modifier, pas de correction');
SELECT throws_ok($q$SELECT pg_temp.rec(pg_temp.v('B'), gen_random_uuid(), 'corrected',
    p_corr := jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('item_id', gen_random_uuid(), 'quantity', 8))))$q$,
  'PT409', 'po_changed', 'B : une ligne inconnue du bon est refusée');
SELECT is((pg_temp.rec(pg_temp.v('B'), pg_temp.v('kB'), 'corrected', p_corr := jsonb_build_object(
    'lines', jsonb_build_array(jsonb_build_object('item_id',
      (SELECT id FROM purchase_order_items WHERE po_id = pg_temp.v('B')), 'quantity', 8, 'unit_cost', 1200)),
    'vat_rate', 0.11)))->>'status', 'corrected', 'B : correction enregistrée');
SELECT ok((SELECT subtotal = 9600 AND vat_amount = 1056 AND total_amount = 10656
  FROM purchase_orders WHERE id = pg_temp.v('B')), 'B : quantité, prix et PPN corrigés, totaux recalculés');
SELECT ok((SELECT quantity = 8 AND unit_cost = 1200 AND unit = 'pcs'
  FROM purchase_order_items WHERE po_id = pg_temp.v('B')), 'B : la ligne garde son produit et son unité');
SELECT ok(EXISTS (SELECT 1 FROM audit_logs WHERE action = 'po.invoice_corrected' AND entity_id = pg_temp.v('B')
  AND actor_id = pg_temp.v('op') AND (payload->'before'->>'subtotal')::numeric = 10000
  AND (payload->'after'->>'vat_amount')::numeric = 1056), 'B : la correction est tracée avant/après');
SELECT ok((pg_temp.st('B')->>'verified')::boolean, 'B : vérifié sur le contenu corrigé');

-- ─── Modification après vérification : F ────────────────────────────────────
SELECT lives_ok($q$SELECT pg_temp.rec(pg_temp.v('F'), gen_random_uuid(), 'verified')$q$, 'F : vérifié');
SELECT pg_temp.authenticate_pin(pg_temp.v('ba'));
SELECT throws_ok($q$SELECT update_purchase_order_v4(pg_temp.v('F'), '{"vat_rate":0.11}'::jsonb)$q$,
  'P0003', 'permission_denied: purchasing.po.edit', 'update v4 : droit de modifier exigé');
SELECT pg_temp.authenticate_pin(pg_temp.v('oa'));
SELECT is((update_purchase_order_v4(pg_temp.v('F'), '{"vat_rate":0.11}'::jsonb))->>'vat_amount', '1100.00',
  'update v4 : le taux de PPN se modifie');
SELECT ok((pg_temp.st('F')->>'stale')::boolean AND NOT (pg_temp.st('F')->>'verified')::boolean,
  'F : la modification périme la vérification');
SELECT throws_ok($q$SELECT pg_temp.receive(pg_temp.v('F'))$q$, '22023', 'invoice_verification_required',
  'F : réception refusée tant que le bon n''est pas revérifié');
SELECT lives_ok($q$SELECT begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('F'), gen_random_uuid())$q$,
  'F : un bon modifié après vérification se relit');

-- ─── Déblocage par le super admin ───────────────────────────────────────────
SELECT lives_ok($q$SELECT pg_temp.rec(pg_temp.v('E'), gen_random_uuid(), 'needs_review', ARRAY['line_missing_on_invoice'])$q$,
  'E : à revoir');
SELECT ok(NOT (pg_temp.st('E')->>'verified')::boolean, 'E : non vérifié');
SELECT lives_ok($q$SELECT pg_temp.rec(pg_temp.v('D'), gen_random_uuid(), 'illegible', ARRAY['illegible'])$q$,
  'D : illisible');
SELECT pg_temp.authenticate_pin(pg_temp.v('ba'));
SELECT throws_ok($q$SELECT override_po_invoice_check_v1(pg_temp.v('E'), 'Checked by phone', '135791', gen_random_uuid())$q$,
  '42501', 'super_admin_only', 'déblocage : refusé hors super admin');
SELECT pg_temp.authenticate_pin(pg_temp.v('oa'));
SELECT throws_ok($q$SELECT override_po_invoice_check_v1(pg_temp.v('E'), 'x', '246810', gen_random_uuid())$q$,
  '22023', 'reason_required', 'déblocage : motif exigé');
SELECT is((override_po_invoice_check_v1(pg_temp.v('E'), 'Checked by phone', '000000', gen_random_uuid()))->>'error',
  'invalid_pin', 'déblocage : un PIN faux est retourné, pas levé');
SELECT throws_ok($q$SELECT override_po_invoice_check_v1(pg_temp.v('D'), 'Supplier confirmed', '246810', gen_random_uuid())$q$,
  '22023', 'invoice_illegible_reupload_required', 'déblocage : une facture illisible se redépose');
SELECT throws_ok($q$SELECT override_po_invoice_check_v1(pg_temp.v('C'), 'No paper invoice', '246810', gen_random_uuid())$q$,
  '22023', 'invoice_required', 'déblocage : une facture déposée reste exigée');
SELECT is((override_po_invoice_check_v1(pg_temp.v('E'), 'Checked by phone', '246810', pg_temp.v('kE')))->>'ok', 'true',
  'E : débloqué par le super admin');
SELECT ok((pg_temp.st('E')->>'verified')::boolean AND pg_temp.st('E')->'decisive'->>'status' = 'overridden'
  AND pg_temp.st('E')->'decisive'->>'override_reason' = 'Checked by phone', 'E : vérifié par déblocage, motif lisible');
SELECT ok(EXISTS (SELECT 1 FROM audit_logs WHERE action = 'po.invoice_check_overridden' AND entity_id = pg_temp.v('E')
  AND actor_id = pg_temp.v('op') AND metadata->>'previous_status' = 'needs_review'), 'E : déblocage tracé');
SELECT is((override_po_invoice_check_v1(pg_temp.v('E'), 'Checked by phone', '246810', pg_temp.v('kE')))->>'replayed', 'true',
  'déblocage : rejeu de la même clé');
SELECT throws_ok($q$SELECT override_po_invoice_check_v1(pg_temp.v('E'), 'Again', '246810', gen_random_uuid())$q$,
  '22023', 'invoice_already_verified', 'déblocage : inutile sur un bon vérifié');

-- ─── Bon payé dont la facture est illisible (ADR-070, décision 5) ───────────
-- B (vérifié) et D (illisible) sont payés. Paiement posé en direct : seule
-- compte ici l'existence d'un règlement, pas son circuit.
INSERT INTO purchase_payments(purchase_order_id, amount, method, idempotency_key)
  SELECT pg_temp.v(k), 100, 'cash', gen_random_uuid() FROM unnest(ARRAY['B', 'D']) k;
SELECT ok(can_upload_po_invoice_v3(pg_temp.v('D')) AND NOT can_upload_po_invoice_v3(pg_temp.v('B')),
  'payé : un nouveau dépôt n''est permis que sur une facture illisible');
SELECT throws_ok($q$UPDATE purchase_orders SET invoice_path = 'purchase-orders/' || pg_temp.v('B') || '/x.pdf'
    WHERE id = pg_temp.v('B')$q$,
  '22023', 'invoice_locked_after_payment', 'B payé et lisible : la facture reste verrouillée');
SELECT is((set_po_invoice_v3(pg_temp.v('D'), NULL,
    (SELECT invoice_path FROM purchase_orders WHERE id = pg_temp.v('D')), gen_random_uuid()))->>'reason',
  'invoice_requires_unpaid_order', 'D payé : la facture illisible ne se retire pas');
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata)
  VALUES ('purchase-invoices', 'purchase-orders/' || pg_temp.v('D') || '/' || pg_temp.v('kD') || '.pdf',
    pg_temp.v('oa')::text, jsonb_build_object('mimetype', 'application/pdf', 'size', 7));
SELECT is((set_po_invoice_v3(pg_temp.v('D'), 'purchase-orders/' || pg_temp.v('D') || '/' || pg_temp.v('kD') || '.pdf',
    (SELECT invoice_path FROM purchase_orders WHERE id = pg_temp.v('D')), pg_temp.v('kD')))->>'applied',
  'true', 'D payé : la facture illisible se remplace');
SELECT ok(EXISTS (SELECT 1 FROM audit_logs WHERE action = 'po.invoice_updated' AND entity_id = pg_temp.v('D')
  AND actor_id = pg_temp.v('op') AND (metadata->>'replaced_illegible')::boolean
  AND payload->'invoice_path'->>'to' LIKE '%' || pg_temp.v('kD') || '.pdf'), 'D : remplacement tracé');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'purchase-invoices'
    AND name LIKE 'purchase-orders/' || pg_temp.v('D') || '/%'), 2, 'D : l''ancien fichier est conservé');
SELECT ok(NOT (pg_temp.st('D')->>'verified')::boolean AND pg_temp.st('D')->'decisive' = 'null'::jsonb
  AND NOT can_upload_po_invoice_v3(pg_temp.v('D')),
  'D : la nouvelle facture attend son contrôle et se verrouille à nouveau');
SELECT throws_ok($q$SELECT begin_po_invoice_check_v1(pg_temp.v('s_owner'), pg_temp.v('D'),
    (SELECT idempotency_key FROM purchase_order_invoice_checks WHERE po_id = pg_temp.v('D') AND status = 'illegible'))$q$,
  'PT409', 'invoice_changed', 'begin : le rejeu d''un contrôle ne vaut pas pour une facture déposée depuis');

-- ─── Nouvelle facture et lecture côté back-office ───────────────────────────
SELECT pg_temp.attach_invoice(pg_temp.v('E'));
SELECT ok(NOT (pg_temp.st('E')->>'verified')::boolean AND pg_temp.st('E')->'decisive' = 'null'::jsonb,
  'E : une nouvelle facture repart sans vérification');
SELECT is((get_po_invoice_verification_v1(pg_temp.v('A')))->>'verified', 'true', 'lecture : sous session PIN');
SELECT set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
SELECT throws_ok($q$SELECT get_po_invoice_verification_v1(pg_temp.v('A'))$q$,
  '28000', 'not_authenticated', 'lecture : session exigée');

SELECT * FROM finish();
ROLLBACK;
