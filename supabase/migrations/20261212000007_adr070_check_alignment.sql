-- ADR-070 — Contrôle et déblocage alignés sur l'exemption ; rejeu borné à sa facture.
--
-- 1. Depuis 20261212000006, un bon issu d'un import financier
--    (`financial_import_document_id` renseigné) est exempté du contrôle. Le
--    lancement d'un contrôle et le déblocage testaient encore l'exemption
--    sans ce marqueur : ils répondaient « facture déjà vérifiée » au lieu de
--    « contrôle non applicable ». Ils testent désormais la même exemption.
-- 2. Le rejeu d'un contrôle par sa clé d'idempotence ne vaut que pour la
--    facture qu'il a lue. Si une autre facture a été déposée depuis (autre
--    onglet, réponse perdue), le contrôle rejoué la décrirait à tort :
--    `begin_po_invoice_check_v1` répond alors `invoice_changed`, et le
--    back-office, qui abandonne sa clé après toute réponse reçue, relance un
--    contrôle neuf au clic suivant.
--
-- `begin_po_invoice_check_v1` et `override_po_invoice_check_v1` ne sont pas
-- encore livrés (dev seulement) : ils sont remplacés sur place, sans
-- changement de signature. Le reste des corps est celui de la base vivante.

CREATE OR REPLACE FUNCTION public.begin_po_invoice_check_v1(p_session_id uuid, p_po_id uuid, p_idempotency_key uuid)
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
    -- Le contrôle rejoué décrit la facture qu'il a lue : une facture déposée
    -- depuis ne se voit pas attribuer son verdict.
    IF EXISTS (SELECT 1 FROM public.purchase_orders x
                WHERE x.id = p_po_id AND x.invoice_path IS DISTINCT FROM v_prior.invoice_path) THEN
      RAISE EXCEPTION 'invoice_changed' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object('replay', public._po_invoice_check_result_v1(v_prior.id));
  END IF;

  SELECT * INTO p FROM public.purchase_orders WHERE id = p_po_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p.invoice_exempt OR p.is_historical_import OR p.financial_import_document_id IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION public.override_po_invoice_check_v1(p_po_id uuid, p_reason text, p_manager_pin text, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_profile uuid;
  v_reason  text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  p         public.purchase_orders%ROWTYPE;
  v_prior   public.purchase_order_invoice_checks%ROWTYPE;
  v_state   jsonb;
  v_dec     jsonb;
  v_id      uuid;
BEGIN
  IF p_po_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(btrim(p_manager_pin), '') = '' THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;
  IF v_uid IS NULL OR NOT public.request_has_active_pin_session_v1() THEN
    RAISE EXCEPTION 'super_admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_profile FROM user_profiles
   WHERE auth_user_id = v_uid AND deleted_at IS NULL AND is_active
   LIMIT 1;
  IF v_profile IS NULL OR NOT public.is_business_owner_v1() THEN
    RAISE EXCEPTION 'super_admin_only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO p FROM purchase_orders WHERE id = p_po_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_prior FROM purchase_order_invoice_checks WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_prior.po_id IS DISTINCT FROM p_po_id OR v_prior.actor_id IS DISTINCT FROM v_profile
       OR v_prior.status <> 'overridden' THEN
      RAISE EXCEPTION 'invoice_check_key_conflict' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('ok', true, 'check_id', v_prior.id, 'status', 'overridden',
      'replayed', true);
  END IF;

  -- Un PIN faux se RETOURNE au lieu de lever : le compteur de verrouillage
  -- incrémenté par _verify_pin_with_lockout doit survivre à la réponse.
  IF p_manager_pin !~ '^\d{6}$'
     OR NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  IF p.invoice_exempt OR p.is_historical_import OR p.financial_import_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'invoice_check_not_applicable' USING ERRCODE = '22023';
  END IF;
  IF p.status = 'cancelled' THEN
    RAISE EXCEPTION 'po_cancelled' USING ERRCODE = '22023';
  END IF;
  v_state := public._po_invoice_verification_v1(p.id);
  IF NOT COALESCE((v_state->>'has_invoice')::boolean, false) THEN
    RAISE EXCEPTION 'invoice_required' USING ERRCODE = '22023';
  END IF;
  IF COALESCE((v_state->>'verified')::boolean, false) THEN
    RAISE EXCEPTION 'invoice_already_verified' USING ERRCODE = '22023';
  END IF;
  v_dec := v_state->'decisive';
  -- L'illisibilité tient au fichier, pas au contenu du bon : elle bloque même
  -- si le bon a changé depuis.
  IF v_dec IS NOT NULL AND jsonb_typeof(v_dec) = 'object' AND v_dec->>'status' = 'illegible' THEN
    RAISE EXCEPTION 'invoice_illegible_reupload_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO purchase_order_invoice_checks(po_id, invoice_path, po_fingerprint, status, reasons,
    findings, override_reason, actor_id, idempotency_key)
  VALUES (p.id, p.invoice_path, public._po_content_fingerprint_v1(p.id), 'overridden',
    COALESCE(ARRAY(SELECT jsonb_array_elements_text(v_dec->'reasons')), '{}'),
    COALESCE(v_dec->'findings', '[]'::jsonb), v_reason, v_profile, p_idempotency_key)
  RETURNING id INTO v_id;

  INSERT INTO audit_logs(actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_profile, 'po.invoice_check_overridden', 'purchase_order', p.id,
    jsonb_build_object('po_number', p.po_number, 'check_id', v_id, 'reason', v_reason,
      'previous_status', v_dec->>'status', 'idempotency_key', p_idempotency_key));

  RETURN jsonb_build_object('ok', true, 'check_id', v_id, 'status', 'overridden', 'replayed', false);
END $function$;

-- Droits inchangés par CREATE OR REPLACE ; réaffirmés par défense en profondeur.
REVOKE ALL ON FUNCTION public.begin_po_invoice_check_v1(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.begin_po_invoice_check_v1(uuid, uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.override_po_invoice_check_v1(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.override_po_invoice_check_v1(uuid, text, text, uuid) TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
