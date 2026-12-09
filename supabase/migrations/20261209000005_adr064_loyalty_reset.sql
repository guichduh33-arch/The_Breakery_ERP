-- ADR-064 décision 5 — remise à zéro du solde de points à la mise en service.
--
-- Passe par le journal des points (choix de méthode de l'ADR) : un mouvement
-- 'adjust' par client dont le solde est positif, points = -solde,
-- points_balance_after = 0, description 'ADR-064 reset'. lifetime_points
-- n'est pas modifié. Aucune écriture comptable (gagner des points n'en crée
-- aucune ; le solde 2210 historique relève de la comptabilité, hors de ce lot).
--
-- Idempotent : un second passage ne trouve plus aucun solde positif et
-- n'écrit rien. Les clients supprimés (deleted_at) sont traités aussi : un
-- solde ne doit survivre nulle part. Le verrou FOR UPDATE fige le solde lu
-- face à une vente concurrente.

WITH reset AS (
  SELECT c.id, c.loyalty_points
    FROM public.customers c
   WHERE c.loyalty_points > 0
   FOR UPDATE
), journal AS (
  INSERT INTO public.loyalty_transactions (
    customer_id, order_id, transaction_type, points, points_balance_after, description, created_by
  )
  SELECT r.id, NULL, 'adjust', -r.loyalty_points, 0, 'ADR-064 reset', NULL
    FROM reset r
  RETURNING customer_id
)
UPDATE public.customers c
   SET loyalty_points = 0,
       updated_at     = now()
  FROM journal j
 WHERE c.id = j.customer_id;

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM public.customers WHERE loyalty_points > 0) THEN
    RAISE EXCEPTION 'adr064: a customer still holds loyalty points after the reset';
  END IF;
END
$mig$;
