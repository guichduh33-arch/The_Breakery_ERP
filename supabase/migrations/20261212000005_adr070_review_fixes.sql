-- ADR-070 — Suites de la revue indépendante et décision de Mamat du 2026-12-12
-- sur la facture illisible d'un bon payé.
--
-- 1. `begin_po_invoice_check_v1` / `record_po_invoice_check_v1` : une facture
--    déjà vérifiée (ou débloquée) ne se relit plus. Sans cette garde, une
--    relecture « à revoir » ou « illisible » devenait le contrôle décisif et
--    retirait la vérification acquise, voire le déblocage du super admin.
--    Ces deux fonctions n'ont jamais été livrées (dev seulement) : elles sont
--    remplacées sur place, sans changement de signature ni de contrat.
-- 2. `_po_invoice_illegible_v1` : la facture courante a été lue illisible.
-- 3. Décision de Mamat : un bon payé peut recevoir une nouvelle facture
--    seulement si sa facture actuelle a été lue illisible. Le verrou de
--    l'ADR-037 reste partout ailleurs. L'ancien fichier reste dans le stockage
--    et le remplacement est tracé. Familles `can_upload_po_invoice` et
--    `set_po_invoice` en v3, garde `_guard_invoice_fields` en v3 ; les v2 sont
--    supprimées.
-- 4. Les helpers internes ne sont plus exécutables par service_role
--    (précédent : `_payment_invoice_valid_v1`, gardes de facture).

-- ─── 1. Pas de relecture d'une facture vérifiée ─────────────────────────────
CREATE OR REPLACE FUNCTION public.begin_po_invoice_check_v1(
  p_session_id uuid, p_po_id uuid, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor   record;
  p         public.purchase_orders%ROWTYPE;
  v_prior   public.purchase_order_invoice_checks%ROWTYPE;
  v_rate    numeric;
  v_taxable numeric;
BEGIN
  IF p_session_id IS NULL OR p_po_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_actor FROM public._po_invoice_check_actor_v1(p_session_id);

  SELECT * INTO v_prior FROM public.purchase_order_invoice_checks
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_prior.po_id IS DISTINCT FROM p_po_id OR v_prior.actor_id IS DISTINCT FROM v_actor.profile_id THEN
      RAISE EXCEPTION 'invoice_check_key_conflict' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('replay', public._po_invoice_check_result_v1(v_prior.id));
  END IF;

  SELECT * INTO p FROM public.purchase_orders WHERE id = p_po_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p.invoice_exempt OR p.is_historical_import THEN
    RAISE EXCEPTION 'invoice_check_not_applicable' USING ERRCODE = '22023';
  END IF;
  IF p.status = 'cancelled' THEN
    RAISE EXCEPTION 'po_cancelled' USING ERRCODE = '22023';
  END IF;
  IF NOT public._payment_invoice_valid_v1('purchase-invoices', p.invoice_path,
       'purchase-orders/' || p.id || '/') THEN
    RAISE EXCEPTION 'invoice_not_found' USING ERRCODE = 'P0002';
  END IF;
  -- Une facture vérifiée ou débloquée ne se relit pas : une relecture
  -- deviendrait le contrôle décisif et retirerait la vérification acquise.
  IF COALESCE((public._po_invoice_verification_v1(p.id)->>'verified')::boolean, false) THEN
    RAISE EXCEPTION 'invoice_already_verified' USING ERRCODE = '22023';
  END IF;

  v_taxable := p.subtotal - p.discount_amount;
  v_rate := CASE WHEN v_taxable > 0 THEN round(p.vat_amount / v_taxable, 4) ELSE 0 END;

  RETURN jsonb_build_object('replay', NULL, 'snapshot', jsonb_build_object(
    'po_id', p.id, 'po_number', p.po_number, 'status', p.status,
    'invoice_path', p.invoice_path,
    'fingerprint', public._po_content_fingerprint_v1(p.id),
    'supplier_name', (SELECT s.name FROM public.suppliers s WHERE s.id = p.supplier_id),
    'editable', p.status = 'pending'
      AND NOT EXISTS (SELECT 1 FROM public.goods_receipt_notes g WHERE g.po_id = p.id AND g.cancelled_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM public.purchase_payments x WHERE x.purchase_order_id = p.id
                        AND x.reversal_of_id IS NULL
                        AND NOT EXISTS (SELECT 1 FROM public.purchase_payments r WHERE r.reversal_of_id = x.id)),
    'can_edit', v_actor.can_edit,
    'subtotal', p.subtotal, 'discount_amount', p.discount_amount,
    'vat_amount', p.vat_amount, 'vat_rate', v_rate,
    'delivery_fee', p.delivery_fee, 'total_amount', p.total_amount,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'item_id', i.id, 'product_id', i.product_id, 'product_name', pr.name, 'sku', pr.sku,
        'unit', i.unit, 'quantity', i.quantity, 'unit_cost', i.unit_cost,
        'discount_amount', i.discount_amount, 'received_quantity', i.received_quantity)
        ORDER BY i.created_at, i.id)
      FROM public.purchase_order_items i JOIN public.products pr ON pr.id = i.product_id
      WHERE i.po_id = p.id), '[]'::jsonb)));
END $function$;

CREATE OR REPLACE FUNCTION public.record_po_invoice_check_v1(
  p_session_id uuid, p_po_id uuid, p_idempotency_key uuid,
  p_invoice_path text, p_fingerprint text, p_status text, p_reasons text[],
  p_message text, p_findings jsonb, p_corrections jsonb, p_extraction jsonb, p_model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor    record;
  p          public.purchase_orders%ROWTYPE;
  v_prior    public.purchase_order_invoice_checks%ROWTYPE;
  v_reason   text;
  v_item     record;
  v_line     jsonb;
  v_items    jsonb := '[]'::jsonb;
  v_patch    jsonb := '{}'::jsonb;
  v_known    int;
  v_fp       text := p_fingerprint;
  v_id       uuid;
BEGIN
  IF p_session_id IS NULL OR p_po_id IS NULL OR p_idempotency_key IS NULL
     OR p_invoice_path IS NULL OR p_fingerprint IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_actor FROM public._po_invoice_check_actor_v1(p_session_id);

  -- Même clé sérialisée : le rejeu renvoie le premier résultat.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 69));
  SELECT * INTO v_prior FROM public.purchase_order_invoice_checks
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_prior.po_id IS DISTINCT FROM p_po_id OR v_prior.actor_id IS DISTINCT FROM v_actor.profile_id THEN
      RAISE EXCEPTION 'invoice_check_key_conflict' USING ERRCODE = '22023';
    END IF;
    RETURN public._po_invoice_check_result_v1(v_prior.id) || jsonb_build_object('idempotent_replay', true);
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('verified','corrected','needs_review','illegible','failed') THEN
    RAISE EXCEPTION 'invalid_check_status' USING ERRCODE = '22023';
  END IF;
  FOREACH v_reason IN ARRAY COALESCE(p_reasons, '{}') LOOP
    IF v_reason NOT IN ('not_an_invoice','illegible','line_not_on_order','line_missing_on_invoice',
        'unit_unresolved','duplicate_line_match','totals_inconsistent','total_missing','tax_unreadable',
        'order_locked','edit_permission_required','service_unavailable','analysis_failed',
        'document_rejected') THEN
      RAISE EXCEPTION 'invalid_check_reason' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF p_findings IS NULL OR jsonb_typeof(p_findings) <> 'array'
     OR jsonb_array_length(p_findings) > 200 OR length(p_findings::text) > 100000 THEN
    RAISE EXCEPTION 'invalid_check_findings' USING ERRCODE = '22023';
  END IF;
  IF p_extraction IS NOT NULL AND (jsonb_typeof(p_extraction) <> 'object'
     OR length(p_extraction::text) > 200000) THEN
    RAISE EXCEPTION 'invalid_check_extraction' USING ERRCODE = '22023';
  END IF;
  IF (p_status = 'corrected') <> (p_corrections IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid_check_corrections' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO p FROM public.purchase_orders WHERE id = p_po_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002'; END IF;
  -- La lecture a porté sur une facture et un contenu précis : s'ils ont changé
  -- pendant l'analyse, le résultat ne s'applique plus.
  IF p.invoice_path IS DISTINCT FROM p_invoice_path THEN
    RAISE EXCEPTION 'invoice_changed' USING ERRCODE = 'PT409';
  END IF;
  IF public._po_content_fingerprint_v1(p.id) IS DISTINCT FROM p_fingerprint THEN
    RAISE EXCEPTION 'po_changed' USING ERRCODE = 'PT409';
  END IF;
  -- Deux lectures concurrentes : la seconde ne retire pas la vérification
  -- acquise par la première. Un échec technique, jamais décisif, s'enregistre.
  IF p_status <> 'failed'
     AND COALESCE((public._po_invoice_verification_v1(p.id)->>'verified')::boolean, false) THEN
    RAISE EXCEPTION 'invoice_already_verified' USING ERRCODE = '22023';
  END IF;

  IF p_status = 'corrected' THEN
    IF NOT v_actor.can_edit THEN
      RAISE EXCEPTION 'permission_denied: purchasing.po.edit' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_corrections) <> 'object'
       OR (p_corrections ? 'lines' AND jsonb_typeof(p_corrections->'lines') <> 'array') THEN
      RAISE EXCEPTION 'invalid_check_corrections' USING ERRCODE = '22023';
    END IF;
    -- Chaque ligne corrigée doit appartenir au bon tel qu'il a été lu.
    SELECT count(*) INTO v_known
      FROM jsonb_array_elements(COALESCE(p_corrections->'lines', '[]'::jsonb)) AS l(value)
     WHERE NOT EXISTS (SELECT 1 FROM public.purchase_order_items i
                        WHERE i.po_id = p.id AND i.id::text = l.value->>'item_id');
    IF v_known > 0 THEN
      RAISE EXCEPTION 'po_changed' USING ERRCODE = 'PT409';
    END IF;
    -- Le patch part des lignes en base : seuls quantité, prix unitaire et
    -- remise de ligne peuvent venir de la facture ; produit, unité et facteur
    -- de conversion restent ceux du bon.
    FOR v_item IN SELECT * FROM public.purchase_order_items WHERE po_id = p.id ORDER BY created_at, id LOOP
      SELECT l.value INTO v_line
        FROM jsonb_array_elements(COALESCE(p_corrections->'lines', '[]'::jsonb)) AS l(value)
       WHERE l.value->>'item_id' = v_item.id::text LIMIT 1;
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'product_id', v_item.product_id, 'unit', v_item.unit,
        'unit_factor_to_base', v_item.unit_factor_to_base, 'notes', v_item.notes,
        'quantity', COALESCE((v_line->>'quantity')::numeric, v_item.quantity),
        'unit_cost', COALESCE((v_line->>'unit_cost')::numeric, v_item.unit_cost),
        'discount_amount', COALESCE((v_line->>'discount_amount')::numeric, v_item.discount_amount)));
      v_line := NULL;
    END LOOP;
    v_patch := jsonb_build_object('items', v_items);
    IF p_corrections->>'discount_amount' IS NOT NULL THEN
      v_patch := v_patch || jsonb_build_object('discount_amount', (p_corrections->>'discount_amount')::numeric);
    END IF;
    IF p_corrections->>'delivery_fee' IS NOT NULL THEN
      v_patch := v_patch || jsonb_build_object('delivery_fee', (p_corrections->>'delivery_fee')::numeric);
    END IF;
    IF p_corrections->>'vat_rate' IS NOT NULL THEN
      v_patch := v_patch || jsonb_build_object('vat_rate', (p_corrections->>'vat_rate')::numeric);
    END IF;
    PERFORM public._apply_po_patch_v1(p.id, v_patch, v_actor.profile_id, 'po.invoice_corrected',
      jsonb_build_object('idempotency_key', p_idempotency_key, 'model', p_model));
    -- Le contrôle vaut pour le contenu corrigé.
    v_fp := public._po_content_fingerprint_v1(p.id);
  END IF;

  INSERT INTO public.purchase_order_invoice_checks(po_id, invoice_path, po_fingerprint, status,
    reasons, message, findings, corrections, extraction, model, actor_id, idempotency_key)
  VALUES (p.id, p_invoice_path, v_fp, p_status, COALESCE(p_reasons, '{}'),
    left(NULLIF(btrim(COALESCE(p_message, '')), ''), 1000), p_findings, p_corrections,
    p_extraction, left(p_model, 100), v_actor.profile_id, p_idempotency_key)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, metadata, payload)
  VALUES (v_actor.profile_id, 'po.invoice_checked', 'purchase_order', p.id,
    jsonb_build_object('po_number', p.po_number, 'check_id', v_id, 'status', p_status,
      'reasons', to_jsonb(COALESCE(p_reasons, '{}')), 'model', p_model),
    jsonb_build_object('findings', p_findings, 'corrections', p_corrections));

  RETURN public._po_invoice_check_result_v1(v_id) || jsonb_build_object('idempotent_replay', false);
END $function$;

-- ─── 2. Facture courante lue illisible ──────────────────────────────────────
CREATE FUNCTION public._po_invoice_illegible_v1(p_po_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(public._po_invoice_verification_v1(p_po_id)->'decisive'->>'status' = 'illegible', false)
$function$;

-- ─── 3. Nouvelle facture d'un bon payé, si l'actuelle est illisible ─────────
-- Corps de `can_upload_po_invoice_v2` (live), plus l'exception illisible.
CREATE FUNCTION public.can_upload_po_invoice_v3(p_po_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT coalesce(auth.uid() IS NOT NULL AND public.request_has_active_pin_session_v1()
 AND (public.has_permission(auth.uid(),'purchasing.po.create') OR public.has_permission(auth.uid(),'purchasing.po.pay'))
 AND EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.id=p_po_id AND p.deleted_at IS NULL AND p.status<>'cancelled'
  AND (NOT EXISTS(SELECT 1 FROM public.purchase_payments x WHERE x.purchase_order_id=p.id)
   OR NOT public._payment_invoice_valid_v1('purchase-invoices',p.invoice_path,'purchase-orders/'||p.id||'/')
   OR public._po_invoice_illegible_v1(p.id))),false)
$function$;

-- Corps de `set_po_invoice_v2` (live) : appelle la v3 de l'autorisation et
-- trace le remplacement d'une facture illisible sur un bon payé. Retirer la
-- facture d'un bon payé reste refusé.
CREATE FUNCTION public.set_po_invoice_v3(p_po_id uuid, p_storage_path text DEFAULT NULL::text,
  p_expected_path text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 p public.purchase_orders%ROWTYPE; a uuid; v_path text:=NULLIF(p_storage_path,'');
 v_request jsonb:=jsonb_build_object('storage_path',NULLIF(p_storage_path,''),'expected_path',NULLIF(p_expected_path,''));
 old_result public.po_invoice_results%ROWTYPE; v_result jsonb; v_owner text; v_replaced_illegible boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT public.request_has_active_pin_session_v1() THEN
  RAISE EXCEPTION 'not_authenticated' USING ERRCODE='28000'; END IF;
 a:=public._current_profile_id();
 IF a IS NULL THEN RAISE EXCEPTION 'profile_not_found' USING ERRCODE='28000'; END IF;
 IF NOT (public.has_permission(auth.uid(),'purchasing.po.create') OR public.has_permission(auth.uid(),'purchasing.po.pay')) THEN
  RAISE EXCEPTION 'permission_denied' USING ERRCODE='42501'; END IF;
 IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'invoice_key_required' USING ERRCODE='22023'; END IF;
 -- Même clé sérialisée, y compris si deux commandes différentes la présentent simultanément.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text,631));
 SELECT * INTO p FROM public.purchase_orders WHERE id=p_po_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO old_result FROM public.po_invoice_results WHERE idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF old_result.actor_id IS DISTINCT FROM a OR old_result.po_id IS DISTINCT FROM p.id
   OR old_result.request_payload IS DISTINCT FROM v_request THEN
   RAISE EXCEPTION 'po_invoice_key_conflict' USING ERRCODE='22023'; END IF;
  RETURN old_result.result||jsonb_build_object('idempotent_replay',true);
 END IF;
 IF p.invoice_path IS NOT DISTINCT FROM v_path THEN
  v_result:=jsonb_build_object('po_id',p.id,'invoice_path',v_path,'applied',true,'idempotent_replay',true);
 ELSIF NOT public.can_upload_po_invoice_v3(p.id)
   OR (v_path IS NULL AND EXISTS(SELECT 1 FROM public.purchase_payments WHERE purchase_order_id=p.id))
   OR p.invoice_path IS DISTINCT FROM NULLIF(p_expected_path,'') THEN
  v_result:=jsonb_build_object('po_id',p.id,'invoice_path',p.invoice_path,'applied',false,'idempotent_replay',false,
   'reason',CASE WHEN NOT public.can_upload_po_invoice_v3(p.id)
    OR (v_path IS NULL AND EXISTS(SELECT 1 FROM public.purchase_payments WHERE purchase_order_id=p.id))
    THEN 'invoice_requires_unpaid_order' ELSE 'invoice_changed' END);
 ELSE
  IF v_path IS NOT NULL THEN
   IF v_path !~ '^purchase-orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|pdf)$'
    OR public.storage_path_to_po_id_v1(v_path) IS DISTINCT FROM p.id THEN
    RAISE EXCEPTION 'invalid_invoice_path' USING ERRCODE='22023'; END IF;
   IF split_part(split_part(v_path,'/',3),'.',1)::uuid IS DISTINCT FROM p_idempotency_key THEN
    RAISE EXCEPTION 'invoice_path_key_mismatch' USING ERRCODE='22023'; END IF;
   SELECT COALESCE(NULLIF(owner_id,''),owner::text) INTO v_owner FROM storage.objects
    WHERE bucket_id='purchase-invoices' AND name=v_path AND archived_at IS NULL AND NOT COALESCE(is_delete_marker,false);
   IF NOT FOUND THEN RAISE EXCEPTION 'invoice_object_not_found' USING ERRCODE='P0002'; END IF;
   IF v_owner IS DISTINCT FROM auth.uid()::text THEN
    RAISE EXCEPTION 'invoice_object_owner_mismatch' USING ERRCODE='42501'; END IF;
   IF NOT public._payment_invoice_valid_v1('purchase-invoices',v_path,'purchase-orders/'||p.id||'/') THEN
    RAISE EXCEPTION 'invalid_invoice_file' USING ERRCODE='22023'; END IF;
  END IF;
  -- Lu avant le remplacement : après, la facture courante n'a plus de contrôle.
  v_replaced_illegible := EXISTS(SELECT 1 FROM public.purchase_payments WHERE purchase_order_id=p.id)
   AND public._po_invoice_illegible_v1(p.id);
  UPDATE public.purchase_orders SET invoice_path=v_path WHERE id=p.id;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
   VALUES(a,'po.invoice_updated','purchase_order',p.id,
    jsonb_build_object('po_number',p.po_number,'replaced_illegible',v_replaced_illegible),
    jsonb_build_object('invoice_path',jsonb_build_object('from',p.invoice_path,'to',v_path)));
  v_result:=jsonb_build_object('po_id',p.id,'invoice_path',v_path,'applied',true,'idempotent_replay',false);
 END IF;
 INSERT INTO public.po_invoice_results(idempotency_key,actor_id,po_id,request_payload,result)
  VALUES(p_idempotency_key,a,p.id,v_request,v_result);
 RETURN v_result;
END $function$;

-- Corps de `_guard_invoice_fields_v2` (live), plus l'exception illisible :
-- seul un remplacement par une autre facture passe, jamais un retrait.
CREATE FUNCTION public._guard_invoice_fields_v3()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF (TG_OP='INSERT' AND NEW.invoice_exempt) OR
    (TG_OP='UPDATE' AND NEW.invoice_exempt IS DISTINCT FROM OLD.invoice_exempt) THEN
  RAISE EXCEPTION 'invoice_exemption_immutable' USING ERRCODE='42501';
 END IF;
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF TG_OP='INSERT' AND NEW.invoice_path IS NOT NULL THEN
   RAISE EXCEPTION 'invoice_requires_saved_order' USING ERRCODE='22023';
  END IF;
  IF TG_OP='UPDATE' AND NEW.invoice_path IS DISTINCT FROM OLD.invoice_path THEN
   IF current_user NOT IN ('postgres','service_role') THEN
    RAISE EXCEPTION 'invoice_requires_rpc' USING ERRCODE='42501';
   END IF;
   IF public._payment_invoice_valid_v1('purchase-invoices',OLD.invoice_path,'purchase-orders/'||OLD.id||'/')
      AND EXISTS(SELECT 1 FROM public.purchase_payments WHERE purchase_order_id=OLD.id)
      AND NOT (NEW.invoice_path IS NOT NULL AND public._po_invoice_illegible_v1(OLD.id)) THEN
    RAISE EXCEPTION 'invoice_locked_after_payment' USING ERRCODE='22023';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $function$;

DROP TRIGGER invoice_fields_guard ON public.purchase_orders;
CREATE TRIGGER invoice_fields_guard BEFORE INSERT OR UPDATE ON public.purchase_orders
 FOR EACH ROW EXECUTE FUNCTION public._guard_invoice_fields_v3();
DROP TRIGGER invoice_fields_guard ON public.expenses;
CREATE TRIGGER invoice_fields_guard BEFORE INSERT OR UPDATE ON public.expenses
 FOR EACH ROW EXECUTE FUNCTION public._guard_invoice_fields_v3();

-- Le dépôt du fichier dans le stockage suit la même autorisation.
DROP POLICY purchase_invoices_insert ON storage.objects;
CREATE POLICY purchase_invoices_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(
 bucket_id='purchase-invoices' AND name ~ '^purchase-orders/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|pdf)$'
 AND public.can_upload_po_invoice_v3(public.storage_path_to_po_id_v1(name)));

DROP FUNCTION public._guard_invoice_fields_v2();
DROP FUNCTION public.set_po_invoice_v2(uuid, text, text, uuid);
DROP FUNCTION public.can_upload_po_invoice_v2(uuid);

-- ─── Droits ─────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.can_upload_po_invoice_v3(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_upload_po_invoice_v3(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_po_invoice_v3(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_po_invoice_v3(uuid, text, text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public._guard_invoice_fields_v3() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public._po_invoice_illegible_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public._po_content_fingerprint_v1(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public._apply_po_patch_v1(uuid, jsonb, uuid, text, jsonb) FROM service_role;
REVOKE EXECUTE ON FUNCTION public._po_invoice_verification_v1(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public._po_invoice_check_actor_v1(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public._po_invoice_check_result_v1(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public._guard_po_receipt_invoice_verified_v1() FROM service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMENT ON FUNCTION public._po_invoice_illegible_v1(uuid) IS
  'ADR-070 — vrai si le dernier contrôle concluant de la facture courante l''a lue illisible.';
COMMENT ON FUNCTION public.can_upload_po_invoice_v3(uuid) IS
  'ADR-037/070 — dépôt permis sur un bon non payé, ou payé dont la facture est absente, invalide ou lue illisible.';
COMMENT ON FUNCTION public.set_po_invoice_v3(uuid, text, text, uuid) IS
  'ADR-037/070 — attache ou remplace la facture d''un bon ; un bon payé ne la remplace que si elle a été lue illisible.';
