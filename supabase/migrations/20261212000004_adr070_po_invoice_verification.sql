-- ADR-070 — Contrôle automatique de la facture fournisseur et réception
-- conditionnée à une facture vérifiée (décisions de Mamat du 2026-12-12).
--
-- 1. Table append-only `purchase_order_invoice_checks` : un contrôle par
--    lecture de la facture (statut, écarts, corrections) et les déblocages du
--    super admin.
-- 2. `_po_content_fingerprint_v1` : empreinte du contenu chiffré d'un bon. Un
--    contrôle ne vaut que pour la facture ET le contenu qu'il a lus ; une
--    réception ne change pas l'empreinte, une modification du bon la change.
-- 3. `_apply_po_patch_v1` : corps de `update_purchase_order_v3` (repris du
--    live) partagé avec la correction automatique, plus le taux de PPN, que la
--    v3 ne savait pas modifier. `update_purchase_order_v4` l'enveloppe ; la v3
--    est supprimée.
-- 4. `begin_po_invoice_check_v1` / `record_po_invoice_check_v1` : appelées par
--    l'EF `verify-po-invoice` sous service_role, après la session vérifiée.
-- 5. `override_po_invoice_check_v1` : déblocage réservé au super admin, sous
--    son PIN avec motif ; refusé pour une facture illisible.
-- 6. `get_po_invoice_verification_v1` : état lu par le back-office.
-- 7. Déclencheur `invoice_verified_before_receipt` : aucune réception d'un bon
--    sans facture vérifiée (imports historiques et bons exemptés exceptés).

-- ─── 1. Contrôles de facture ────────────────────────────────────────────────
CREATE TABLE public.purchase_order_invoice_checks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  po_id           uuid NOT NULL REFERENCES public.purchase_orders(id),
  invoice_path    text NOT NULL,
  po_fingerprint  text NOT NULL,
  status          text NOT NULL CHECK (status IN
                    ('verified','corrected','needs_review','illegible','failed','overridden')),
  reasons         text[] NOT NULL DEFAULT '{}',
  message         text CHECK (message IS NULL OR length(message) <= 1000),
  findings        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(findings) = 'array'),
  corrections     jsonb CHECK (corrections IS NULL OR jsonb_typeof(corrections) = 'object'),
  extraction      jsonb CHECK (extraction IS NULL OR jsonb_typeof(extraction) = 'object'),
  model           text CHECK (model IS NULL OR length(model) <= 100),
  override_reason text CHECK (override_reason IS NULL OR length(override_reason) BETWEEN 3 AND 500),
  actor_id        uuid NOT NULL REFERENCES public.user_profiles(id),
  idempotency_key uuid NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT po_invoice_checks_override_reason
    CHECK ((status = 'overridden') = (override_reason IS NOT NULL)),
  CONSTRAINT po_invoice_checks_corrections
    CHECK ((status = 'corrected') = (corrections IS NOT NULL))
);
CREATE INDEX purchase_order_invoice_checks_po_idx
  ON public.purchase_order_invoice_checks (po_id, seq DESC);

COMMENT ON TABLE public.purchase_order_invoice_checks IS
  'ADR-070 — contrôles append-only de la facture d''un bon : lecture automatique et déblocage du super admin. Écrit par RPC seulement.';

ALTER TABLE public.purchase_order_invoice_checks ENABLE ROW LEVEL SECURITY;
-- Policy restrictive standard (session PIN), exigée de toute table publique
-- sous RLS. Aucune policy permissive : lecture par
-- `get_po_invoice_verification_v1`, écriture par RPC.
CREATE POLICY pin_session_required ON public.purchase_order_invoice_checks
 AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.request_has_active_pin_session_v1())
 WITH CHECK (public.request_has_active_pin_session_v1());
REVOKE ALL ON public.purchase_order_invoice_checks FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.purchase_order_invoice_checks FROM service_role;

-- ─── 2. Empreinte du contenu chiffré ────────────────────────────────────────
-- `trim_scale` : 100 et 100.000 sont la même quantité, une ré-saisie identique
-- ne doit pas invalider un contrôle. Les identifiants de ligne sont exclus :
-- la modification d'un bon supprime et réinsère ses lignes.
CREATE FUNCTION public._po_content_fingerprint_v1(p_po_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT md5(jsonb_build_object(
    'supplier_id',     p.supplier_id,
    'subtotal',        trim_scale(p.subtotal),
    'discount_amount', trim_scale(p.discount_amount),
    'vat_amount',      trim_scale(p.vat_amount),
    'delivery_fee',    trim_scale(p.delivery_fee),
    'total_amount',    trim_scale(p.total_amount),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_array(
               i.product_id, trim_scale(i.quantity), i.unit, trim_scale(i.unit_factor_to_base),
               trim_scale(i.unit_cost), trim_scale(i.discount_amount))
             ORDER BY i.product_id, i.quantity, i.unit_cost, i.unit, i.discount_amount, i.unit_factor_to_base)
        FROM public.purchase_order_items i WHERE i.po_id = p.id), '[]'::jsonb)
  )::text)
  FROM public.purchase_orders p
  WHERE p.id = p_po_id
$function$;

-- ─── 3. Patch d'un bon : helper partagé + update v4 ─────────────────────────
-- Corps repris de `update_purchase_order_v3` (pg_get_functiondef du
-- 2026-12-12). Ajouts : `vat_rate` dans le patch, diff avant/après dans
-- `audit_logs.payload`, action d'audit choisie par l'appelant. Les contrôles
-- d'identité et de permission restent chez l'appelant.
CREATE FUNCTION public._apply_po_patch_v1(
  p_po_id uuid, p_patch jsonb, p_profile uuid, p_audit_action text, p_audit_extra jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_po            RECORD;
  v_item          JSONB;
  v_product_id    UUID;
  v_quantity      DECIMAL(14,3);
  v_unit          TEXT;
  v_unit_cost     DECIMAL(14,2);
  v_factor        NUMERIC(20,10);
  v_product_unit  TEXT;
  v_cat_type      TEXT;
  v_subtotal      DECIMAL(14,2) := 0;
  v_vat_rate      DECIMAL(6,4);
  v_vat_amount    DECIMAL(14,2);
  v_total_amount  DECIMAL(14,2);
  v_line_sub      DECIMAL(14,2);
  v_line_disc     DECIMAL(14,2);
  v_item_count    INT := 0;
  v_new_supplier  UUID;
  v_new_exp_date  DATE;
  v_new_terms     TEXT;
  v_new_notes     TEXT;
  v_new_discount  DECIMAL(14,2);
  v_new_fee       DECIMAL(14,2);
  v_old_taxable   DECIMAL(14,2);
  v_before        JSONB;
  v_after_items   JSONB;
BEGIN
  IF p_po_id IS NULL THEN
    RAISE EXCEPTION 'po_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_profile IS NULL OR p_audit_action IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_po FROM purchase_orders
    WHERE id = p_po_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_po.status <> 'pending' THEN
    RAISE EXCEPTION 'po_locked: status=%', v_po.status USING ERRCODE = 'P0001';
  END IF;
  -- Seule une réception ACTIVE verrouille (une réception annulée a déjà
  -- contre-passé son stock, son coût moyen et sa dette).
  IF EXISTS (SELECT 1 FROM goods_receipt_notes
              WHERE po_id = p_po_id AND cancelled_at IS NULL LIMIT 1) THEN
    RAISE EXCEPTION 'po_locked: goods_receipt_note_exists' USING ERRCODE = 'P0001';
  END IF;
  -- Seul un paiement VIVANT verrouille — ni une contre-passation, ni un
  -- paiement déjà contre-passé (ADR-048 : la paire se compense au grand livre).
  IF EXISTS (SELECT 1 FROM purchase_payments p
              WHERE p.purchase_order_id = p_po_id
                AND p.reversal_of_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM purchase_payments r WHERE r.reversal_of_id = p.id)
              LIMIT 1) THEN
    RAISE EXCEPTION 'po_locked: payment_exists' USING ERRCODE = 'P0001';
  END IF;

  v_before := jsonb_build_object(
    'subtotal', v_po.subtotal, 'discount_amount', v_po.discount_amount,
    'vat_amount', v_po.vat_amount, 'delivery_fee', v_po.delivery_fee,
    'total_amount', v_po.total_amount,
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'product_id', i.product_id, 'quantity', i.quantity, 'unit', i.unit,
        'unit_cost', i.unit_cost, 'discount_amount', i.discount_amount)
        ORDER BY i.created_at, i.id)
      FROM purchase_order_items i WHERE i.po_id = p_po_id), '[]'::jsonb));

  v_new_supplier := COALESCE((p_patch->>'supplier_id')::uuid, v_po.supplier_id);
  v_new_exp_date := CASE
    WHEN p_patch ? 'expected_date' AND p_patch->>'expected_date' IS NOT NULL
    THEN (p_patch->>'expected_date')::date
    ELSE v_po.expected_date
  END;
  v_new_terms    := COALESCE(NULLIF(p_patch->>'payment_terms',''), v_po.payment_terms);
  v_new_notes    := CASE
    WHEN p_patch ? 'notes' THEN p_patch->>'notes'
    ELSE v_po.notes
  END;
  v_new_discount := CASE
    WHEN p_patch ? 'discount_amount'
    THEN round(COALESCE((p_patch->>'discount_amount')::numeric, 0), 2)
    ELSE v_po.discount_amount
  END;
  v_new_fee      := CASE
    WHEN p_patch ? 'delivery_fee'
    THEN round(COALESCE((p_patch->>'delivery_fee')::numeric, 0), 2)
    ELSE v_po.delivery_fee
  END;

  IF v_new_supplier <> v_po.supplier_id THEN
    IF NOT EXISTS (
      SELECT 1 FROM suppliers WHERE id = v_new_supplier AND is_active = TRUE AND deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'supplier_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  IF v_new_terms NOT IN ('cash','credit') THEN
    RAISE EXCEPTION 'invalid_payment_terms: %', v_new_terms USING ERRCODE = 'P0001';
  END IF;
  IF v_new_discount < 0 THEN
    RAISE EXCEPTION 'discount_must_be_non_negative' USING ERRCODE = 'P0001';
  END IF;
  IF v_new_fee < 0 THEN
    RAISE EXCEPTION 'delivery_fee_must_be_non_negative' USING ERRCODE = 'P0001';
  END IF;

  -- Taux de PPN : celui du patch s'il est fourni (même borne que la création),
  -- sinon le rapport PPN / base taxable d'origine (avant patch).
  IF p_patch ? 'vat_rate' AND p_patch->>'vat_rate' IS NOT NULL THEN
    v_vat_rate := round((p_patch->>'vat_rate')::numeric, 4);
    IF v_vat_rate < 0 OR v_vat_rate > 1 THEN
      RAISE EXCEPTION 'invalid_vat_rate: %', v_vat_rate USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_old_taxable := v_po.subtotal - v_po.discount_amount;
    v_vat_rate := CASE
      WHEN v_old_taxable > 0 THEN ROUND(v_po.vat_amount / v_old_taxable, 4)
      ELSE 0.11
    END;
  END IF;

  IF p_patch ? 'items' AND jsonb_typeof(p_patch->'items') = 'array' THEN
    IF jsonb_array_length(p_patch->'items') = 0 THEN
      RAISE EXCEPTION 'items_required' USING ERRCODE = 'P0001';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_patch->'items') LOOP
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity   := (v_item->>'quantity')::numeric;
      v_unit       := NULLIF(v_item->>'unit', '');
      v_unit_cost  := (v_item->>'unit_cost')::numeric;
      v_factor     := COALESCE((v_item->>'unit_factor_to_base')::numeric, 1);
      v_line_disc  := round(COALESCE((v_item->>'discount_amount')::numeric, 0), 2);

      IF v_product_id IS NULL THEN
        RAISE EXCEPTION 'product_id_required' USING ERRCODE = 'P0001';
      END IF;
      IF v_quantity IS NULL OR v_quantity <= 0 THEN
        RAISE EXCEPTION 'quantity_must_be_positive' USING ERRCODE = 'P0001';
      END IF;
      IF v_unit_cost IS NULL OR v_unit_cost < 0 THEN
        RAISE EXCEPTION 'unit_cost_must_be_non_negative' USING ERRCODE = 'P0001';
      END IF;
      IF v_factor <= 0 THEN
        RAISE EXCEPTION 'unit_factor_must_be_positive' USING ERRCODE = 'P0001';
      END IF;

      SELECT p.unit, c.category_type
        INTO v_product_unit, v_cat_type
        FROM products p
        JOIN categories c ON c.id = p.category_id
        WHERE p.id = v_product_id AND p.is_active = TRUE AND p.deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'product_not_found: %', v_product_id USING ERRCODE = 'P0002';
      END IF;
      IF v_cat_type <> 'raw_material' THEN
        RAISE EXCEPTION 'product_not_raw_material: % (category_type=%)',
          v_product_id, v_cat_type USING ERRCODE = 'P0001';
      END IF;

      v_line_sub := round(v_quantity * v_unit_cost, 2);
      IF v_line_disc < 0 OR v_line_disc > v_line_sub THEN
        RAISE EXCEPTION 'line_discount_out_of_range: product=% discount=% line=%',
          v_product_id, v_line_disc, v_line_sub USING ERRCODE = 'P0001';
      END IF;
    END LOOP;

    DELETE FROM purchase_order_items WHERE po_id = p_po_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_patch->'items') LOOP
      v_product_id := (v_item->>'product_id')::uuid;
      v_quantity   := (v_item->>'quantity')::numeric;
      v_unit       := NULLIF(v_item->>'unit', '');
      v_unit_cost  := (v_item->>'unit_cost')::numeric;
      v_factor     := COALESCE((v_item->>'unit_factor_to_base')::numeric, 1);
      v_line_disc  := round(COALESCE((v_item->>'discount_amount')::numeric, 0), 2);

      SELECT unit INTO v_product_unit FROM products WHERE id = v_product_id;
      v_unit := COALESCE(v_unit, v_product_unit, 'pcs');

      INSERT INTO purchase_order_items (
        po_id, product_id, quantity, unit, unit_cost, unit_factor_to_base,
        discount_amount, notes
      ) VALUES (
        p_po_id, v_product_id, v_quantity, v_unit, v_unit_cost, v_factor,
        v_line_disc, NULLIF(v_item->>'notes', '')
      );
    END LOOP;
  END IF;

  -- Totaux toujours recalculés depuis les lignes en base : un patch d'escompte
  -- ou de port seul doit aussi changer le total.
  SELECT COALESCE(SUM(round(quantity * unit_cost, 2) - discount_amount), 0), COUNT(*)
    INTO v_subtotal, v_item_count
    FROM purchase_order_items WHERE po_id = p_po_id;

  IF v_new_discount > v_subtotal THEN
    RAISE EXCEPTION 'discount_exceeds_subtotal: discount=% subtotal=%',
      v_new_discount, v_subtotal USING ERRCODE = 'P0001';
  END IF;

  IF (p_patch ? 'items' AND jsonb_typeof(p_patch->'items') = 'array')
     OR p_patch ? 'discount_amount'
     OR (p_patch ? 'vat_rate' AND p_patch->>'vat_rate' IS NOT NULL) THEN
    v_vat_amount := round((v_subtotal - v_new_discount) * v_vat_rate, 2);
  ELSE
    v_vat_amount := v_po.vat_amount;
  END IF;
  v_total_amount := v_subtotal - v_new_discount + v_vat_amount + v_new_fee;

  UPDATE purchase_orders
    SET supplier_id     = v_new_supplier,
        expected_date   = v_new_exp_date,
        payment_terms   = v_new_terms,
        notes           = v_new_notes,
        subtotal        = v_subtotal,
        discount_amount = v_new_discount,
        vat_amount      = v_vat_amount,
        delivery_fee    = v_new_fee,
        total_amount    = v_total_amount,
        updated_at      = now()
    WHERE id = p_po_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'product_id', i.product_id, 'quantity', i.quantity, 'unit', i.unit,
      'unit_cost', i.unit_cost, 'discount_amount', i.discount_amount)
      ORDER BY i.created_at, i.id), '[]'::jsonb)
    INTO v_after_items
    FROM purchase_order_items i WHERE i.po_id = p_po_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
  VALUES (
    p_profile,
    p_audit_action,
    'purchase_orders',
    p_po_id,
    jsonb_build_object(
      'po_number',       v_po.po_number,
      'supplier_id',     v_new_supplier,
      'payment_terms',   v_new_terms,
      'subtotal',        v_subtotal,
      'discount_amount', v_new_discount,
      'vat_amount',      v_vat_amount,
      'delivery_fee',    v_new_fee,
      'total_amount',    v_total_amount,
      'item_count',      v_item_count,
      'items_patched',   (p_patch ? 'items')
    ) || COALESCE(p_audit_extra, '{}'::jsonb),
    jsonb_build_object(
      'before', v_before,
      'after',  jsonb_build_object(
        'subtotal', v_subtotal, 'discount_amount', v_new_discount,
        'vat_amount', v_vat_amount, 'delivery_fee', v_new_fee,
        'total_amount', v_total_amount, 'items', v_after_items))
  );

  RETURN jsonb_build_object(
    'po_id',           p_po_id,
    'po_number',       v_po.po_number,
    'subtotal',        v_subtotal,
    'discount_amount', v_new_discount,
    'vat_amount',      v_vat_amount,
    'delivery_fee',    v_new_fee,
    'total_amount',    v_total_amount,
    'item_count',      v_item_count,
    'status',          'pending'
  );
END $function$;

CREATE FUNCTION public.update_purchase_order_v4(p_po_id uuid, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid     UUID := auth.uid();
  v_profile UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_profile FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  IF NOT has_permission(v_uid, 'purchasing.po.edit') THEN
    RAISE EXCEPTION 'permission_denied: purchasing.po.edit' USING ERRCODE = 'P0003';
  END IF;

  RETURN public._apply_po_patch_v1(p_po_id, p_patch, v_profile, 'po.updated',
    jsonb_build_object('rpc_version', 'v4'));
END $function$;

DROP FUNCTION public.update_purchase_order_v3(uuid, jsonb);

-- ─── 4. Vérification : état courant d'un bon ────────────────────────────────
-- `decisive` : le dernier contrôle concluant de la facture courante (un échec
-- technique ne retire pas une vérification). `verified` exige aussi que le
-- contenu chiffré n'ait pas changé depuis ce contrôle.
CREATE FUNCTION public._po_invoice_verification_v1(p_po_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  p         public.purchase_orders%ROWTYPE;
  v_valid   boolean;
  v_fp      text;
  v_last    public.purchase_order_invoice_checks%ROWTYPE;
  v_dec     public.purchase_order_invoice_checks%ROWTYPE;
  v_stale   boolean := false;
  v_ok      boolean := false;
BEGIN
  SELECT * INTO p FROM public.purchase_orders WHERE id = p_po_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p.invoice_exempt OR p.is_historical_import THEN
    RETURN jsonb_build_object('po_id', p.id, 'exempt', true, 'verified', true,
      'has_invoice', p.invoice_path IS NOT NULL, 'stale', false, 'latest', NULL, 'decisive', NULL);
  END IF;
  v_valid := public._payment_invoice_valid_v1('purchase-invoices', p.invoice_path,
    'purchase-orders/' || p.id || '/');
  IF v_valid THEN
    v_fp := public._po_content_fingerprint_v1(p.id);
    SELECT * INTO v_last FROM public.purchase_order_invoice_checks
      WHERE po_id = p.id AND invoice_path = p.invoice_path ORDER BY seq DESC LIMIT 1;
    SELECT * INTO v_dec FROM public.purchase_order_invoice_checks
      WHERE po_id = p.id AND invoice_path = p.invoice_path AND status <> 'failed'
      ORDER BY seq DESC LIMIT 1;
    IF v_dec.id IS NOT NULL THEN
      v_stale := v_dec.po_fingerprint IS DISTINCT FROM v_fp;
      v_ok := v_dec.status IN ('verified', 'corrected', 'overridden') AND NOT v_stale;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'po_id', p.id, 'exempt', false, 'verified', v_ok, 'has_invoice', v_valid,
    'stale', v_stale,
    'latest',   CASE WHEN v_last.id IS NULL THEN NULL ELSE jsonb_build_object(
                  'id', v_last.id, 'status', v_last.status, 'reasons', to_jsonb(v_last.reasons),
                  'message', v_last.message, 'created_at', v_last.created_at) END,
    'decisive', CASE WHEN v_dec.id IS NULL THEN NULL ELSE jsonb_build_object(
                  'id', v_dec.id, 'status', v_dec.status, 'reasons', to_jsonb(v_dec.reasons),
                  'message', v_dec.message, 'findings', v_dec.findings,
                  'corrections', v_dec.corrections, 'override_reason', v_dec.override_reason,
                  'model', v_dec.model, 'created_at', v_dec.created_at,
                  'actor_name', (SELECT u.full_name FROM public.user_profiles u WHERE u.id = v_dec.actor_id)) END);
END $function$;

CREATE FUNCTION public.get_po_invoice_verification_v1(p_po_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.request_has_active_pin_session_v1() THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_permission(auth.uid(), 'purchasing.po.read') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  v_result := public._po_invoice_verification_v1(p_po_id);
  IF v_result IS NULL THEN
    RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_result;
END $function$;

-- ─── 5. Lecture automatique : début et enregistrement (EF seulement) ───────
-- Identité commune aux deux appels de l'EF : session PIN active et droit de
-- déposer une facture (création ou paiement d'achats) ou de modifier un bon.
CREATE FUNCTION public._po_invoice_check_actor_v1(p_session_id uuid)
 RETURNS TABLE(profile_id uuid, auth_user_id uuid, can_edit boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_profile uuid; v_auth uuid;
BEGIN
  SELECT u.id, u.auth_user_id INTO v_profile, v_auth
    FROM public.user_sessions s JOIN public.user_profiles u ON u.id = s.user_id
   WHERE s.id = p_session_id AND u.deleted_at IS NULL AND u.is_active;
  IF v_auth IS NULL OR NOT public.is_pin_session_active_v1(p_session_id, v_auth) THEN
    RAISE EXCEPTION 'session_expired' USING ERRCODE = 'PT401';
  END IF;
  IF NOT (public.has_permission(v_auth, 'purchasing.po.create')
       OR public.has_permission(v_auth, 'purchasing.po.pay')
       OR public.has_permission(v_auth, 'purchasing.po.edit')) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT v_profile, v_auth, public.has_permission(v_auth, 'purchasing.po.edit');
END $function$;

CREATE FUNCTION public.begin_po_invoice_check_v1(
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

-- Résultat public d'un contrôle : ce que l'EF renvoie au back-office.
CREATE FUNCTION public._po_invoice_check_result_v1(p_check_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'check_id', c.id, 'po_id', c.po_id, 'status', c.status,
    'reasons', to_jsonb(c.reasons), 'message', c.message,
    'findings', c.findings, 'corrections', c.corrections,
    'created_at', c.created_at,
    'verification', public._po_invoice_verification_v1(c.po_id))
  FROM public.purchase_order_invoice_checks c WHERE c.id = p_check_id
$function$;

CREATE FUNCTION public.record_po_invoice_check_v1(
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

-- ─── 6. Déblocage du super admin ────────────────────────────────────────────
-- Patron de `start_po_correction_v1` : propriétaire seulement, son propre PIN
-- (verrouillage compris), motif de 3 à 500 caractères. Une facture illisible
-- n'est jamais débloquée : elle se redépose.
CREATE FUNCTION public.override_po_invoice_check_v1(
  p_po_id uuid, p_reason text, p_manager_pin text, p_idempotency_key uuid)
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

  IF p.invoice_exempt OR p.is_historical_import THEN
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

-- ─── 7. Garde de réception ──────────────────────────────────────────────────
CREATE FUNCTION public._guard_po_receipt_invoice_verified_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT COALESCE((public._po_invoice_verification_v1(NEW.po_id)->>'verified')::boolean, false) THEN
    RAISE EXCEPTION 'invoice_verification_required' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $function$;

CREATE TRIGGER invoice_verified_before_receipt BEFORE INSERT ON public.goods_receipt_notes
  FOR EACH ROW EXECUTE FUNCTION public._guard_po_receipt_invoice_verified_v1();

-- ─── Droits ─────────────────────────────────────────────────────────────────
REVOKE EXECUTE ON FUNCTION public._po_content_fingerprint_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._apply_po_patch_v1(uuid, jsonb, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._po_invoice_verification_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._po_invoice_check_actor_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._po_invoice_check_result_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._guard_po_receipt_invoice_verified_v1() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.update_purchase_order_v4(uuid, jsonb) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.update_purchase_order_v4(uuid, jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_po_invoice_verification_v1(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_po_invoice_verification_v1(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.override_po_invoice_check_v1(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.override_po_invoice_check_v1(uuid, text, text, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.begin_po_invoice_check_v1(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.begin_po_invoice_check_v1(uuid, uuid, uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.record_po_invoice_check_v1(uuid, uuid, uuid, text, text, text, text[], text, jsonb, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.record_po_invoice_check_v1(uuid, uuid, uuid, text, text, text, text[], text, jsonb, jsonb, jsonb, text) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMENT ON FUNCTION public.begin_po_invoice_check_v1(uuid, uuid, uuid) IS
  'ADR-070 — service_role seulement (EF verify-po-invoice) : session et droits vérifiés, renvoie l''instantané du bon à comparer à la facture, ou le résultat d''un rejeu.';
COMMENT ON FUNCTION public.record_po_invoice_check_v1(uuid, uuid, uuid, text, text, text, text[], text, jsonb, jsonb, jsonb, text) IS
  'ADR-070 — service_role seulement : enregistre un contrôle de facture et applique la correction sur un bon encore modifiable, si l''acteur peut modifier les bons.';
COMMENT ON FUNCTION public.override_po_invoice_check_v1(uuid, text, text, uuid) IS
  'ADR-070 — déblocage de la réception par le super admin, sous son PIN avec motif ; refusé pour une facture illisible.';
COMMENT ON FUNCTION public.get_po_invoice_verification_v1(uuid) IS
  'ADR-070 — état de vérification de la facture d''un bon, pour le back-office.';
