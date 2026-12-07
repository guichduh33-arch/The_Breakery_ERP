-- ADR-058, lot L1a, spécification 058x sections 3, 10 et 11 — la perte de
-- vitrine ne refuse plus pour vitrine insuffisante.
--
-- La perte de vitrine (famille `waste_display_stock`) passe par la
-- déclaration de stock (famille `submit_stock_declaration`, ADR-041), qui
-- portait le refus `insufficient_display_stock`.
--
-- 1. `submit_stock_declaration_v4` (neuve) : corps repris du corps LIVE de
--    `submit_stock_declaration_v3` (pg_get_functiondef, dev V3, 2026-12-07),
--    sans le refus de quantité pour `display_waste`. Le retrait de la vitrine
--    reste immédiat (`display_withdrawal_applied`), la vitrine peut devenir
--    négative. Droits, idempotence, motifs et audit inchangés.
--    `submit_stock_declaration_v3` devient un relais vers la v4, même contrat :
--    ses appelants live (`waste_stock_v5`, `adjust_stock_v5`) et le
--    back-office la gardent jusqu'au retrait des relais (lot L5).
-- 2. `waste_display_stock_v6` (neuve) appelle la v4 ;
--    `waste_display_stock_v5` devient un relais vers la v6 (même contrat).
--
-- L'approbation (famille `approve_stock_declaration`) d'une perte déjà
-- retirée de la vitrine ne touche pas la vitrine : inchangée.

CREATE FUNCTION public.submit_stock_declaration_v4(p_operation text, p_product_id uuid, p_quantity numeric, p_reason text, p_idempotency_key uuid, p_waste_reason waste_reason DEFAULT NULL::waste_reason)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_profile uuid; v_permission text; v_saved stock_declarations%ROWTYPE; v_id uuid; v_baseline numeric; v_display_movement uuid; v_constraint text;
v_is_waste boolean; v_note text; v_reason text;
BEGIN
v_profile:=get_current_profile_id();
v_permission:=CASE p_operation WHEN 'adjust' THEN 'inventory.adjust'
WHEN 'waste' THEN 'inventory.waste' WHEN 'display_adjust' THEN 'display.manage'
WHEN 'display_waste' THEN 'display.manage' END;
IF v_profile IS NULL OR v_permission IS NULL OR NOT has_permission(auth.uid(),v_permission)
THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='P0003'; END IF;
IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE='22023'; END IF;
IF p_quantity IS NULL OR p_quantity::text IN ('NaN','Infinity','-Infinity')
OR p_quantity<0 OR p_quantity>9999999.999 OR p_quantity<>round(p_quantity,3)
OR (p_operation IN ('waste','display_waste') AND p_quantity=0)
THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE='22023'; END IF;
v_is_waste:=p_operation IN ('waste','display_waste');
v_note:=NULLIF(btrim(coalesce(p_reason,'')),'');
IF v_is_waste THEN
-- Perte : le motif vient de la liste fermée ; la note est facultative, sauf pour `other`.
IF p_waste_reason IS NULL THEN RAISE EXCEPTION 'waste_reason_required' USING ERRCODE='22023'; END IF;
IF (v_note IS NULL AND p_waste_reason='other') OR (v_note IS NOT NULL AND length(v_note)<3)
THEN RAISE EXCEPTION 'reason_required'; END IF;
v_reason:=COALESCE(v_note,p_waste_reason::text);
ELSE
IF p_waste_reason IS NOT NULL THEN RAISE EXCEPTION 'waste_reason_not_allowed' USING ERRCODE='22023'; END IF;
IF v_note IS NULL OR length(v_note)<3 THEN RAISE EXCEPTION 'reason_required'; END IF;
v_reason:=v_note;
END IF;
PERFORM pg_advisory_xact_lock(hashtextextended('stock-declaration:'||p_idempotency_key::text,0));
SELECT * INTO v_saved FROM stock_declarations WHERE idempotency_key=p_idempotency_key;
IF FOUND THEN
IF v_saved.declared_by<>v_profile OR v_saved.operation<>p_operation OR
v_saved.product_id IS DISTINCT FROM p_product_id OR v_saved.quantity<>p_quantity OR v_saved.reason<>v_reason
OR v_saved.waste_reason IS DISTINCT FROM p_waste_reason
THEN RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
RETURN jsonb_build_object('declaration_id',v_saved.id,'status',v_saved.status,'display_withdrawal_applied',v_saved.display_withdrawal_applied,'idempotent_replay',true);
END IF;
SELECT current_stock INTO v_baseline FROM products WHERE id=p_product_id AND deleted_at IS NULL
AND (p_operation NOT LIKE 'display_%' OR is_display_item) FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found' USING ERRCODE='P0002'; END IF;
IF p_operation LIKE 'display_%' THEN
SELECT quantity INTO v_baseline FROM display_stock WHERE product_id=p_product_id FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'display_stock_not_found'; END IF;
END IF;
-- ADR-058 section 3 : une perte de vitrine ne refuse plus pour vitrine insuffisante.
INSERT INTO stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,idempotency_key,display_withdrawal_applied)
VALUES(p_operation,p_product_id,p_quantity,v_baseline,v_reason,p_waste_reason,v_profile,p_idempotency_key,p_operation='display_waste') RETURNING id INTO v_id;
IF p_operation='display_waste' THEN
INSERT INTO display_movements(product_id,movement_type,quantity,reason,created_by,idempotency_key,reference_type,reference_id)
VALUES(p_product_id,'waste',-p_quantity,v_reason,v_profile,v_id,'stock_declaration',v_id)
RETURNING id INTO v_display_movement;
UPDATE display_stock SET quantity=quantity-p_quantity,updated_at=now() WHERE product_id=p_product_id;
INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
VALUES(v_profile,'display.waste','display_movement',v_display_movement,
jsonb_build_object('declaration_id',v_id,'declared_by',v_profile),
jsonb_build_object('product_id',p_product_id,'quantity',-p_quantity,'reason',v_reason,'waste_reason',p_waste_reason));
END IF;
INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
VALUES(v_profile,'stock.declaration_submitted','stock_declarations',v_id,
jsonb_build_object('operation',p_operation),
jsonb_build_object('product_id',p_product_id,'quantity',p_quantity,'reason',v_reason)
||CASE WHEN v_is_waste THEN jsonb_build_object('waste_reason',p_waste_reason) ELSE '{}'::jsonb END);
RETURN jsonb_build_object('declaration_id',v_id,'status','pending','display_withdrawal_applied',p_operation='display_waste','idempotent_replay',false);
EXCEPTION WHEN unique_violation THEN
GET STACKED DIAGNOSTICS v_constraint=CONSTRAINT_NAME;
IF v_constraint<>'stock_declarations_idempotency_key_key' THEN RAISE; END IF;
SELECT * INTO v_saved FROM stock_declarations WHERE idempotency_key=p_idempotency_key;
IF NOT FOUND OR v_saved.declared_by IS DISTINCT FROM v_profile OR v_saved.operation IS DISTINCT FROM p_operation
OR v_saved.product_id IS DISTINCT FROM p_product_id OR v_saved.quantity IS DISTINCT FROM p_quantity
OR v_saved.reason IS DISTINCT FROM v_reason OR v_saved.waste_reason IS DISTINCT FROM p_waste_reason THEN
RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023';
END IF;
RETURN jsonb_build_object('declaration_id',v_saved.id,'status',v_saved.status,'display_withdrawal_applied',v_saved.display_withdrawal_applied,'idempotent_replay',true);
END $function$;

REVOKE EXECUTE ON FUNCTION public.submit_stock_declaration_v4(text, uuid, numeric, text, uuid, waste_reason) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.submit_stock_declaration_v4(text, uuid, numeric, text, uuid, waste_reason) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_stock_declaration_v4(text, uuid, numeric, text, uuid, waste_reason) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_stock_declaration_v3(p_operation text, p_product_id uuid, p_quantity numeric, p_reason text, p_idempotency_key uuid, p_waste_reason waste_reason DEFAULT NULL::waste_reason)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.submit_stock_declaration_v4(p_operation, p_product_id, p_quantity, p_reason, p_idempotency_key, p_waste_reason)
$function$;

COMMENT ON FUNCTION public.submit_stock_declaration_v3(text, uuid, numeric, text, uuid, waste_reason) IS
  'ADR-058 : relais vers submit_stock_declaration_v4, retiré après bascule de ses appelants (lot L5).';

CREATE FUNCTION public.waste_display_stock_v6(p_product_id uuid, p_quantity numeric, p_waste_reason waste_reason, p_note text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
SELECT submit_stock_declaration_v4('display_waste',p_product_id,p_quantity,p_note,p_idempotency_key,p_waste_reason)
$function$;

REVOKE EXECUTE ON FUNCTION public.waste_display_stock_v6(uuid, numeric, waste_reason, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.waste_display_stock_v6(uuid, numeric, waste_reason, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.waste_display_stock_v6(uuid, numeric, waste_reason, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.waste_display_stock_v5(p_product_id uuid, p_quantity numeric, p_waste_reason waste_reason, p_note text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
SELECT public.waste_display_stock_v6(p_product_id, p_quantity, p_waste_reason, p_note, p_idempotency_key)
$function$;

COMMENT ON FUNCTION public.waste_display_stock_v5(uuid, numeric, waste_reason, text, uuid) IS
  'ADR-058 : relais vers waste_display_stock_v6, retiré après installation vérifiée (lot L5).';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
