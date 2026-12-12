-- ADR-070 — Les achats importés restent hors contrôle de facture.
--
-- L'ADR-070 laisse hors contrôle les imports historiques. Le circuit d'import
-- financier (`_historical_import_document_v2`) crée pourtant ses bons avec
-- `is_historical_import = false` : seul `financial_import_document_id` les
-- marque. Il insère ensuite la réception directement ; le déclencheur
-- `invoice_verified_before_receipt` la refusait (`invoice_verification_required`)
-- et tout import d'achats échouait.
--
-- `financial_import_document_id` ne se pose que dans le circuit d'import
-- (`financial_import_requires_dedicated_workflow`) et ne se retire jamais
-- (`financial_import_marker_immutable`) : il ne fabrique aucune exemption hors
-- import. L'exigence de facture avant paiement (ADR-037) n'est pas touchée.
--
-- `_po_invoice_verification_v1` est un helper interne jamais livré (dev
-- seulement) : il est remplacé sur place, sans changement de signature ni de
-- droits. Le reste du corps est celui de la base vivante.

CREATE OR REPLACE FUNCTION public._po_invoice_verification_v1(p_po_id uuid)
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
  -- Exemptés : pièce exemptée (ADR-037), import historique, import financier.
  IF p.invoice_exempt OR p.is_historical_import OR p.financial_import_document_id IS NOT NULL THEN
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

-- Droits inchangés par CREATE OR REPLACE ; réaffirmés par défense en profondeur.
REVOKE ALL ON FUNCTION public._po_invoice_verification_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
