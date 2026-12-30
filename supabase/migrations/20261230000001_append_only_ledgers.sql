-- Journaux et registres : l'ajout seul devient une propriété de la base.
--
-- Constat du 2026-12-30 : `audit_logs`, `stock_movements` et
-- `customer_store_credit_ledger` n'étaient protégés que par l'absence de droits
-- du rôle `authenticated`. Une clé `service_role` ou une requête SQL directe
-- pouvait modifier ou effacer une trace sans rien laisser derrière elle.
--
-- 1. Un trigger refuse UPDATE, DELETE et TRUNCATE, même au propriétaire des
--    tables. Aucune fonction vivante ne modifie ces trois tables. Le lever exige
--    un ALTER TABLE explicite. Une restauration en `session_replication_role =
--    replica` n'est pas gênée.
-- 2. `journal_entries`, `journal_entry_lines` et `order_payments` ont des
--    écritures correctives légitimes, portées par des RPC SECURITY DEFINER qui
--    tracent. Elles ne reçoivent donc pas de trigger : `service_role` perd
--    seulement l'écriture directe hors de ces RPC.
-- Limite : un administrateur de la base peut toujours désactiver un trigger.

CREATE FUNCTION public.block_ledger_mutation_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (% blocked)', TG_TABLE_NAME, TG_OP USING ERRCODE = '0A000';
END;
$$;
COMMENT ON FUNCTION public.block_ledger_mutation_v1() IS
  'Refuse UPDATE, DELETE et TRUNCATE sur les journaux et registres en ajout seul.';
REVOKE ALL ON FUNCTION public.block_ledger_mutation_v1() FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TRIGGER append_only_rows BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.block_ledger_mutation_v1();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON public.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.block_ledger_mutation_v1();
CREATE TRIGGER append_only_rows BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.block_ledger_mutation_v1();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON public.stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION public.block_ledger_mutation_v1();
CREATE TRIGGER append_only_rows BEFORE UPDATE OR DELETE ON public.customer_store_credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.block_ledger_mutation_v1();
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON public.customer_store_credit_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION public.block_ledger_mutation_v1();
-- `pos_events` refuse déjà UPDATE et DELETE ; il manquait TRUNCATE.
CREATE TRIGGER append_only_truncate BEFORE TRUNCATE ON public.pos_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.block_ledger_mutation_v1();

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE
  public.audit_logs, public.stock_movements, public.customer_store_credit_ledger, public.pos_events,
  public.journal_entries, public.journal_entry_lines, public.order_payments
  FROM service_role;
