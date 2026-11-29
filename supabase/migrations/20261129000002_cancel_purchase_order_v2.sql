-- 20261129000002_cancel_purchase_order_v2.sql
--
-- `cancel_purchase_order_v2` : copie du corps LIVE de la v1 (relevé du
-- 2026-11-29 sur dev), où seules changent les règles de refus.
--
-- La v1 comptait TOUTES les lignes de `goods_receipt_notes`, annulées comprises.
-- Un bon passé par « Correct order » (ADR-050) ou dont la réception avait été
-- annulée (S3-05) ne pouvait donc plus jamais être annulé : il restait
-- « pending » pour toujours. Même règle que `update_purchase_order_v3` :
--
-- 1. seule une réception ACTIVE (`cancelled_at IS NULL`) bloque ; une réception
--    annulée a déjà contre-passé son stock, son coût moyen et sa dette ;
-- 2. un paiement VIVANT bloque désormais aussi (ni contre-passation, ni
--    paiement déjà contre-passé — ADR-048). La v1 laissait annuler un bon
--    payé d'avance, ce qui laissait un règlement sur un bon mort.
--
-- Les codes d'erreur existants sont conservés ; `PO_HAS_PAYMENT` est neuf.
-- La v1 est supprimée dans la même migration.

CREATE OR REPLACE FUNCTION public.cancel_purchase_order_v2(p_po_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid       UUID := auth.uid();
  v_profile   UUID;
  v_po        RECORD;
  v_grn_count INT;
BEGIN
  IF NOT has_permission(v_uid, 'purchasing.po.cancel') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='P0003';
  END IF;

  IF p_po_id IS NULL THEN
    RAISE EXCEPTION 'po_id_required' USING ERRCODE='P0001';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE='P0001';
  END IF;

  SELECT id INTO v_profile FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='P0003';
  END IF;

  SELECT * INTO v_po FROM purchase_orders
    WHERE id = p_po_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'po_not_found' USING ERRCODE='P0002';
  END IF;

  IF v_po.status = 'received' THEN
    RAISE EXCEPTION 'PO_ALREADY_RECEIVED' USING ERRCODE='P0002';
  END IF;
  IF v_po.status = 'cancelled' THEN
    RAISE EXCEPTION 'PO_ALREADY_CANCELLED' USING ERRCODE='P0002';
  END IF;

  -- v2 : seule une réception ACTIVE bloque.
  SELECT COUNT(*) INTO v_grn_count FROM goods_receipt_notes
    WHERE po_id = p_po_id AND cancelled_at IS NULL;
  IF v_grn_count > 0 THEN
    RAISE EXCEPTION 'PO_PARTIALLY_RECEIVED' USING ERRCODE='P0002',
      DETAIL = format('grn_count=%s', v_grn_count);
  END IF;

  -- v2 : un paiement VIVANT bloque (même définition que update_purchase_order_v3).
  IF EXISTS (SELECT 1 FROM purchase_payments p
              WHERE p.purchase_order_id = p_po_id
                AND p.reversal_of_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM purchase_payments r WHERE r.reversal_of_id = p.id)
              LIMIT 1) THEN
    RAISE EXCEPTION 'PO_HAS_PAYMENT' USING ERRCODE='P0002';
  END IF;

  UPDATE purchase_orders
    SET status        = 'cancelled',
        cancel_reason = p_reason,
        cancelled_by  = v_profile,
        cancelled_at  = now(),
        updated_at    = now()
    WHERE id = p_po_id;

  INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
  VALUES (
    'purchase_order.cancel', 'purchase_orders', p_po_id,
    jsonb_build_object(
      'po_number',      v_po.po_number,
      'previous_status', v_po.status,
      'reason',         p_reason
    ),
    v_profile
  );

  RETURN jsonb_build_object(
    'po_id',     p_po_id,
    'po_number', v_po.po_number,
    'status',    'cancelled',
    'reason',    p_reason
  );
END $function$;

COMMENT ON FUNCTION public.cancel_purchase_order_v2(uuid, text) IS
  'Cancels a non-received PO. Refuses an active GRN or a live payment; cancelled GRNs and reversed payments do not block.';

DROP FUNCTION IF EXISTS public.cancel_purchase_order_v1(uuid, text);

REVOKE ALL ON FUNCTION public.cancel_purchase_order_v2(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_purchase_order_v2(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.cancel_purchase_order_v2(uuid, text) TO authenticated, service_role;
