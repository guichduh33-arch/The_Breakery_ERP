-- Lot C de l'audit du parcours B2B (2026-12-16) : droits d'accès.
--
-- 8. b2b_payments et b2b_payment_allocations : lecture réservée à b2b.read au
--    lieu de tout compte connecté. Aucune lecture directe légitime hors des
--    écrans B2B du back-office (tous derrière b2b.read) : la caisse passe par
--    get_pos_b2b_debts_v4 (SECURITY DEFINER), les rapports par des fonctions
--    SECURITY DEFINER. Effet de bord assumé : view_b2b_invoices (security_invoker)
--    montre amount_paid = 0 à un compte sans b2b.read ; ses seuls lecteurs sont
--    les écrans B2B.
-- 9. orders et order_items : plus aucune écriture directe pour authenticated
--    (ni TRUNCATE, ni INSERT/UPDATE/DELETE, ni MAINTAIN, ni REFERENCES).
--    Aucun code applicatif n'écrit ces
--    tables hors RPC SECURITY DEFINER (vérifié dans apps/, packages/ et
--    supabase/functions/). Déjà le cas en dev depuis
--    20261205000005_antifraud_lot2_droits_directs.sql : ces REVOKE sont
--    idempotents et rattrapent un environnement qui aurait gardé ces droits.
--    La lecture des commandes B2B par tout compte connecté n'est PAS restreinte ici.
-- 10 (partie). get_b2b_invoice v3 -> v4 : b2b.read vérifié explicitement en
--    tête (la v3 ne le tenait que de stock_private.get_b2b_invoice_v1).

-- 8. Lecture des règlements B2B -------------------------------------------------
DROP POLICY auth_read ON public.b2b_payments;
CREATE POLICY b2b_payments_read ON public.b2b_payments
  FOR SELECT TO authenticated
  USING (public.has_permission((SELECT auth.uid()), 'b2b.read'));

DROP POLICY b2b_alloc_auth_read ON public.b2b_payment_allocations;
CREATE POLICY b2b_payment_allocations_read ON public.b2b_payment_allocations
  FOR SELECT TO authenticated
  USING (public.has_permission((SELECT auth.uid()), 'b2b.read'));

-- 9. Écritures directes sur les commandes ---------------------------------------
-- MAINTAIN (VACUUM/ANALYZE/REINDEX/REFRESH, PG17) et REFERENCES (poser une FK
-- vers ces tables) n'ont aucun usage applicatif : seul le propriétaire
-- (postgres) crée des tables et des FK vers orders/order_items.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN, REFERENCES ON public.orders FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN, REFERENCES ON public.order_items FROM authenticated, anon;

-- 10. get_b2b_invoice_v4 --------------------------------------------------------
CREATE FUNCTION public.get_b2b_invoice_v4(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 -- Contrôle explicite : la v3 ne le tenait que de la fonction interne.
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE='P0001'; END IF;
 IF NOT public.has_permission(auth.uid(), 'b2b.read') THEN
  RAISE EXCEPTION 'permission_denied: b2b.read' USING ERRCODE='P0003';
 END IF;
 IF NOT public.can_view_order_v2(p_order_id) THEN RAISE EXCEPTION 'business_day_not_released' USING ERRCODE='P0003'; END IF;
 RETURN stock_private.mask_stock_payload(stock_private.get_b2b_invoice_v1(p_order_id));
EXCEPTION WHEN OTHERS THEN
 IF NOT public.can_view_business_day_v2(current_date)
    AND (SQLERRM ~* '(stock|shortage)' OR COALESCE(SQLERRM,'') ~* 'have [0-9]')
 THEN RAISE EXCEPTION 'stock_operation_rejected' USING ERRCODE=SQLSTATE; END IF;
 RAISE;
END $function$;

REVOKE ALL ON FUNCTION public.get_b2b_invoice_v4(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_b2b_invoice_v4(uuid) TO authenticated, service_role;

DROP FUNCTION public.get_b2b_invoice_v3(uuid);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
