-- ADR-070 — Contrôle de facture SIMULÉ pour les suites qui réceptionnent un bon.
-- Avant chaque réception, attache une facture simulée si le bon n'en a pas, puis
-- enregistre un contrôle `verified` sur le contenu courant du bon. Aucun octet
-- n'est uploadé et aucune lecture automatique n'a lieu.
-- Ne pas inclure ce helper dans les tests de la garde de réception
-- (po_invoice_check) : la vraie garde reste active, ce helper la satisfait.
-- Le déclencheur `invoice_check_fixture_before_receipt` passe avant
-- `invoice_verified_before_receipt` : PostgreSQL ordonne par nom les
-- déclencheurs BEFORE d'une même table. Tout disparaît au ROLLBACK.
-- À inclure AVANT `payment_invoice.sql` : les suites parallèles prennent ainsi
-- le verrou de déclencheur sur goods_receipt_notes avant celui sur
-- purchase_orders, toujours dans le même ordre.
CREATE FUNCTION pg_temp.po_invoice_verified_fixture(p_po_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE v_po public.purchase_orders%ROWTYPE; v_path text; v_actor uuid;
BEGIN
 IF COALESCE((public._po_invoice_verification_v1(p_po_id)->>'verified')::boolean,false) THEN
  RETURN; END IF;
 SELECT * INTO STRICT v_po FROM public.purchase_orders WHERE id=p_po_id;
 v_actor:=COALESCE(
  (SELECT id FROM public.user_profiles WHERE auth_user_id=auth.uid() AND deleted_at IS NULL LIMIT 1),
  v_po.created_by,
  (SELECT id FROM public.user_profiles WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1));
 v_path:=v_po.invoice_path;
 IF NOT public._payment_invoice_valid_v1('purchase-invoices',v_path,'purchase-orders/'||p_po_id||'/') THEN
  v_path:='purchase-orders/'||p_po_id||'/'||gen_random_uuid()||'.pdf';
  INSERT INTO storage.objects(bucket_id,name,owner_id,metadata)
   VALUES('purchase-invoices',v_path,COALESCE(auth.uid(),gen_random_uuid())::text,
    jsonb_build_object('mimetype','application/pdf','size',7));
  UPDATE public.purchase_orders SET invoice_path=v_path WHERE id=p_po_id;
 END IF;
 INSERT INTO public.purchase_order_invoice_checks(po_id,invoice_path,po_fingerprint,status,actor_id,idempotency_key)
  VALUES(p_po_id,v_path,public._po_content_fingerprint_v1(p_po_id),'verified',v_actor,gen_random_uuid());
END $$;

CREATE FUNCTION pg_temp.po_invoice_verified_before_receipt() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_temp.po_invoice_verified_fixture(NEW.po_id);
 RETURN NEW;
END $$;
CREATE TRIGGER invoice_check_fixture_before_receipt BEFORE INSERT ON public.goods_receipt_notes
 FOR EACH ROW EXECUTE FUNCTION pg_temp.po_invoice_verified_before_receipt();
