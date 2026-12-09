-- ADR-066 — défense PIN commune aux tables de retenue sur salaire, en plus des
-- ACL fermées et des policies de lecture posées par 20261209000030.
CREATE POLICY pin_session_required ON public.payroll_deductions
 AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.request_has_active_pin_session_v1())
 WITH CHECK (public.request_has_active_pin_session_v1());
CREATE POLICY pin_session_required ON public.payroll_deduction_orders
 AS RESTRICTIVE FOR ALL TO authenticated
 USING (public.request_has_active_pin_session_v1())
 WITH CHECK (public.request_has_active_pin_session_v1());
