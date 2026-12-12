-- Rattrapage : la défense PIN restrictive de `pos_payment_attempt_keys`,
-- déclarée par 20261101000001_dev_prerequisite_pin_policies.sql, manquait en
-- production V3 au 2026-12-12 (RLS active, aucune policy), alors que les trois
-- autres tables de ce lot l'avaient. Idempotent : sans effet là où elle existe.
-- Aucun droit ni policy permissive ajouté : la table reste privée, accessible
-- aux seules RPC SECURITY DEFINER du paiement.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.pos_payment_attempt_keys'::regclass
      AND polname = 'pin_session_required'
  ) THEN
    CREATE POLICY pin_session_required ON public.pos_payment_attempt_keys
    AS RESTRICTIVE FOR ALL TO authenticated
    USING ((SELECT public.request_has_active_pin_session_v1()))
    WITH CHECK ((SELECT public.request_has_active_pin_session_v1()));
  END IF;
END
$$;
