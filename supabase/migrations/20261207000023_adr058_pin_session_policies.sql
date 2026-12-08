-- ADR-058 — garde PIN restrictive sur les deux tables neuves du lot L1.
--
-- Toute table publique sous RLS porte la policy RESTRICTIVE `pin_session_required`
-- (gardée par `pin_session_enforcement.test.sql` et
-- `bank_reconciliation_pin_policies.test.sql`). Les tables de la réserve Delight
-- et des remarques de comptage ont été créées sans elle : on l'ajoute, sur le
-- modèle des tables d'immobilisations (ADR-047).

CREATE POLICY pin_session_required ON public.display_delight_reserve AS RESTRICTIVE
  FOR ALL TO authenticated USING (public.request_has_active_pin_session_v1())
  WITH CHECK (public.request_has_active_pin_session_v1());

CREATE POLICY pin_session_required ON public.display_day_count_remarks AS RESTRICTIVE
  FOR ALL TO authenticated USING (public.request_has_active_pin_session_v1())
  WITH CHECK (public.request_has_active_pin_session_v1());
