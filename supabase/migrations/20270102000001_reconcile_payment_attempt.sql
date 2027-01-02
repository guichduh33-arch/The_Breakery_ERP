-- Sortie contrôlée d'un encaissement au résultat inconnu (caisse).
--
-- La caisse bloque le ticket tant qu'elle ne sait pas si un règlement a été
-- enregistré. Le caissier ne peut pas le vérifier lui-même : la confidentialité
-- des ventes du jour lui masque les commandes payées, donc une lecture directe
-- répondrait « introuvable » à tort. Un manager s'identifie (nonce à usage
-- unique minté par l'EF verify-manager-pin, scope 'payment_recovery',
-- permission pos.sale.void) et cette fonction dit ce que l'ERP a réellement
-- enregistré. Elle ne modifie aucune commande ni aucun règlement.
--
-- Répondre « rien n'est enregistré » n'est vrai que si le premier envoi ne peut
-- plus aboutir ensuite. La fonction condamne donc ses clés : un envoi tardif est
-- refusé à l'écriture, par des triggers communs à toutes les voies de vente.

ALTER TABLE public.discount_authorizations
  DROP CONSTRAINT discount_authorizations_scope_check;
ALTER TABLE public.discount_authorizations
  ADD CONSTRAINT discount_authorizations_scope_check
  CHECK (scope IN ('discount', 'order_item_edit', 'store_credit_grant', 'loyalty_points_grant', 'payment_recovery'));

-- ── Clés condamnées ─────────────────────────────────────────────────────────

CREATE TABLE public.released_payment_keys (
  key         uuid PRIMARY KEY,
  released_by uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.released_payment_keys IS
  'Clés d''idempotence condamnées par reconcile_payment_attempt : plus aucune vente ne peut s''écrire avec elles. Accès par fonctions seulement.';
ALTER TABLE public.released_payment_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.released_payment_keys FROM PUBLIC, anon, authenticated;
-- Défense PIN commune à toutes les tables publiques, en plus des ACL fermées.
CREATE POLICY pin_session_required ON public.released_payment_keys
 AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.request_has_active_pin_session_v1())
 WITH CHECK (public.request_has_active_pin_session_v1());

-- Le verrou est celui que prend reconcile_payment_attempt : l'écriture en cours
-- se termine avant la réponse, ou bien elle lit la condamnation.
CREATE FUNCTION public._refuse_released_payment_key_v1() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_key uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF v_key IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(TG_ARGV[1] || v_key::text, 0));
  IF EXISTS (SELECT 1 FROM released_payment_keys WHERE key = v_key) THEN
    RAISE EXCEPTION 'payment_attempt_released' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public._refuse_released_payment_key_v1() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER refuse_released_payment_key BEFORE INSERT ON public.orders
  FOR EACH ROW WHEN (NEW.idempotency_key IS NOT NULL)
  EXECUTE FUNCTION public._refuse_released_payment_key_v1('idempotency_key', '');
CREATE TRIGGER refuse_released_payment_key BEFORE INSERT ON public.pos_payment_attempt_keys
  FOR EACH ROW EXECUTE FUNCTION public._refuse_released_payment_key_v1('key', '');
CREATE TRIGGER refuse_released_payment_key BEFORE INSERT ON public.counter_fire_idempotency_keys
  FOR EACH ROW EXECUTE FUNCTION public._refuse_released_payment_key_v1('client_uuid', 'counter-fire:');

-- ── Vérification ────────────────────────────────────────────────────────────

CREATE FUNCTION public.reconcile_payment_attempt_v1(
  p_authorization_id uuid,
  p_idempotency_key  uuid DEFAULT NULL,
  p_client_uuid      uuid DEFAULT NULL,
  p_order_id         uuid DEFAULT NULL
) RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid         uuid := auth.uid();
  v_actor       uuid;
  v_manager     uuid;
  v_manager_uid uuid;
  v_order_id    uuid;
  v_by_key      boolean := false;
  v_order       orders%ROWTYPE;
  v_paid        numeric := 0;
  v_status      text;
BEGIN
  IF v_uid IS NULL OR NOT has_permission(v_uid, 'payments.process') THEN
    RAISE EXCEPTION 'permission_denied: payments.process' USING ERRCODE = 'P0003';
  END IF;
  SELECT id INTO v_actor FROM user_profiles WHERE auth_user_id = v_uid AND deleted_at IS NULL;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'permission_denied: payments.process' USING ERRCODE = 'P0003';
  END IF;

  UPDATE discount_authorizations
     SET consumed_at = now()
   WHERE id = p_authorization_id
     AND consumed_at IS NULL
     AND expires_at > now()
     AND scope = 'payment_recovery'
  RETURNING manager_profile_id INTO v_manager;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired manager authorization for payment recovery' USING ERRCODE = 'P0003';
  END IF;
  SELECT auth_user_id INTO v_manager_uid FROM user_profiles WHERE id = v_manager AND deleted_at IS NULL;
  IF v_manager_uid IS NULL OR NOT has_permission(v_manager_uid, 'pos.sale.void') THEN
    RAISE EXCEPTION 'Authorizing manager lacks pos.sale.void' USING ERRCODE = 'P0003';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
    SELECT order_id INTO v_order_id FROM pos_payment_attempt_keys WHERE key = p_idempotency_key;
    IF v_order_id IS NULL THEN
      SELECT id INTO v_order_id FROM orders WHERE idempotency_key = p_idempotency_key;
    END IF;
    v_by_key := v_order_id IS NOT NULL;
  END IF;
  IF v_order_id IS NULL AND p_client_uuid IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('counter-fire:' || p_client_uuid::text, 0));
    SELECT order_id INTO v_order_id FROM counter_fire_idempotency_keys WHERE client_uuid = p_client_uuid;
    IF v_order_id IS NULL THEN
      INSERT INTO released_payment_keys(key, released_by) VALUES (p_client_uuid, v_actor) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  IF p_idempotency_key IS NOT NULL AND NOT v_by_key THEN
    INSERT INTO released_payment_keys(key, released_by) VALUES (p_idempotency_key, v_actor) ON CONFLICT DO NOTHING;
  END IF;
  v_order_id := COALESCE(v_order_id, p_order_id);

  -- Verrou partagé : un règlement en vol sur cette commande aboutit ou échoue
  -- avant la lecture de son état.
  SELECT * INTO v_order FROM orders WHERE id = v_order_id FOR SHARE;
  IF FOUND THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_paid FROM order_payments WHERE order_id = v_order.id;
  END IF;

  v_status := CASE
    WHEN v_by_key THEN 'recorded'
    WHEN v_order.id IS NULL THEN 'not_recorded'
    WHEN v_order.status = 'voided' THEN 'order_voided'
    -- Une ardoise se règle en plusieurs fois : seul son solde dit si elle est close.
    WHEN v_order.outstanding_at IS NOT NULL THEN CASE WHEN v_paid >= v_order.total THEN 'settled_otherwise' ELSE 'not_recorded' END
    WHEN v_order.status IN ('paid', 'completed') OR v_paid > 0 THEN 'settled_otherwise'
    ELSE 'not_recorded'
  END;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'payment.attempt_reconciled', 'orders', v_order.id, jsonb_build_object(
    'authorized_by', v_manager, 'result', v_status, 'idempotency_key', p_idempotency_key,
    'client_uuid', p_client_uuid, 'requested_order_id', p_order_id));

  RETURN jsonb_build_object('status', v_status)
    || CASE WHEN v_order.id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
         'order_id', v_order.id, 'order_number', v_order.order_number,
         'total', v_order.total, 'amount_paid', v_paid) END
    -- La commande encore ouverte est rendue entière : la caisse y raccorde son
    -- panier au lieu de renvoyer des lignes déjà enregistrées.
    || CASE WHEN v_status = 'not_recorded' AND v_order.id IS NOT NULL
         THEN jsonb_build_object('order_snapshot', stock_private.mask_stock_payload(public._pos_order_snapshot_data_v1(v_order.id)))
         ELSE '{}'::jsonb END;
END $function$;

COMMENT ON FUNCTION public.reconcile_payment_attempt_v1(uuid, uuid, uuid, uuid) IS
  'Vérifie, sous nonce manager (scope payment_recovery), ce que l''ERP a enregistré pour une tentative d''encaissement au résultat inconnu. Condamne les clés non enregistrées, ne modifie aucune vente ; audit payment.attempt_reconciled.';

REVOKE ALL ON FUNCTION public.reconcile_payment_attempt_v1(uuid, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_payment_attempt_v1(uuid, uuid, uuid, uuid) TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
