-- Numéros de bon de commande, de réception et d'inventaire sans troncature.
--
-- `lpad(x, 4, '0')` TRONQUE une valeur plus longue que 4 caractères : à partir
-- de 10000, les numéros 10000 à 10009 devenaient tous « 1000 », et le deuxième
-- bon du même jour échouait sur la contrainte unique `po_number`. La largeur
-- suit désormais la valeur : quatre chiffres au minimum, jamais de troncature.
-- Même règle que les paiements B2B (20261125000006) et les productions
-- (20261108000003).
--
-- Méthode : chaque nouvelle version part du corps live (`pg_get_functiondef`),
-- dont l'empreinte md5 est contrôlée d'abord ; dev et prod portaient les mêmes
-- empreintes le 2026-12-03. Seuls changent le nom, l'expression du numéro et,
-- quand il existe, le marqueur `rpc_version`. Chaque remplacement doit
-- s'appliquer exactement une fois, sinon la migration échoue.
--
--   create_purchase_order_v3  -> create_purchase_order_v4
--   import_purchases_v2       -> import_purchases_v3
--   receive_purchase_order_v8 -> receive_purchase_order_v9
--   next_count_number()          remplacée en place (non versionnée,
--                                appelée par la famille create_opname)

ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE FUNCTION pg_temp.bump_without_truncation(
  p_old regprocedure, p_old_md5 text, p_old_name text, p_new_name text,
  p_pairs text[][]
) RETURNS void LANGUAGE plpgsql AS $bump$
DECLARE
  v_def text := pg_get_functiondef(p_old);
  v_from text;
  v_to text;
  i int;
BEGIN
  IF md5(v_def) <> p_old_md5 THEN
    RAISE EXCEPTION 'definition_drift: %', p_old;
  END IF;
  -- Le nom en tête de définition, puis les remplacements demandés.
  p_pairs := ARRAY[[format('public.%s(', p_old_name), format('public.%s(', p_new_name)]] || p_pairs;
  FOR i IN 1 .. array_length(p_pairs, 1) LOOP
    v_from := p_pairs[i][1];
    v_to := p_pairs[i][2];
    IF (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 THEN
      RAISE EXCEPTION 'replacement_not_unique in %: %', p_old, v_from;
    END IF;
    v_def := replace(v_def, v_from, v_to);
  END LOOP;
  -- pg_get_functiondef rend « CREATE OR REPLACE » : la nouvelle version ne
  -- doit écraser personne.
  IF left(v_def, 26) <> 'CREATE OR REPLACE FUNCTION' THEN
    RAISE EXCEPTION 'unexpected_header: %', p_old;
  END IF;
  EXECUTE 'CREATE FUNCTION' || substr(v_def, 27);
END $bump$;

SELECT pg_temp.bump_without_truncation(
  'public.create_purchase_order_v3(uuid, jsonb, date, date, text, numeric, text, uuid, numeric, numeric)'::regprocedure,
  '7b53228606fd9e9fba9adefda0638943',
  'create_purchase_order_v3', 'create_purchase_order_v4',
  ARRAY[
    [$q$lpad(nextval('purchase_orders_seq')::text, 4, '0')$q$,
     $q$(SELECT lpad(s, greatest(4, length(s)), '0') FROM (SELECT nextval('purchase_orders_seq')::text AS s) n)$q$],
    [$q$'rpc_version',     'v3'$q$, $q$'rpc_version',     'v4'$q$]
  ]);

SELECT pg_temp.bump_without_truncation(
  'public.import_purchases_v2(jsonb, boolean, uuid)'::regprocedure,
  'd49d0d5890daa664633a392e4c30fcc5',
  'import_purchases_v2', 'import_purchases_v3',
  ARRAY[
    [$q$lpad(nextval('purchase_orders_seq')::TEXT, 4, '0')$q$,
     $q$(SELECT lpad(s, greatest(4, length(s)), '0') FROM (SELECT nextval('purchase_orders_seq')::TEXT AS s) n)$q$]
  ]);

SELECT pg_temp.bump_without_truncation(
  'public.receive_purchase_order_v8(uuid, jsonb, uuid)'::regprocedure,
  '1f065db3368f005d3b281d710ed1a772',
  'receive_purchase_order_v8', 'receive_purchase_order_v9',
  ARRAY[
    [$q$lpad(nextval('goods_receipt_notes_seq')::text, 4, '0')$q$,
     $q$(SELECT lpad(s, greatest(4, length(s)), '0') FROM (SELECT nextval('goods_receipt_notes_seq')::text AS s) n)$q$],
    [$q$'rpc_version',        'v8'$q$, $q$'rpc_version',        'v9'$q$]
  ]);

DROP FUNCTION pg_temp.bump_without_truncation(regprocedure, text, text, text, text[]);

-- next_count_number : corps live repris tel quel, seule l'expression change.
DO $guard$
BEGIN
  IF md5(pg_get_functiondef('public.next_count_number()'::regprocedure)) <> '0f90ffab5b62f7c78e4a00d121b4d372' THEN
    RAISE EXCEPTION 'definition_drift: next_count_number()';
  END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.next_count_number()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_day TEXT := to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD');
  v_seq BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('next_count_number-' || v_day));
  v_seq := nextval('inventory_counts_seq');
  RETURN 'OPN-' || v_day || '-' || lpad(v_seq::TEXT, greatest(4, length(v_seq::TEXT)), '0');
END $function$;

-- Droits : miroir des versions remplacées (authenticated + service_role pour
-- les RPC, service_role seul pour next_count_number).
REVOKE EXECUTE ON FUNCTION public.create_purchase_order_v4(uuid, jsonb, date, date, text, numeric, text, uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_purchase_order_v4(uuid, jsonb, date, date, text, numeric, text, uuid, numeric, numeric) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.import_purchases_v3(jsonb, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_purchases_v3(jsonb, boolean, uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order_v9(uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order_v9(uuid, jsonb, uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.next_count_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_count_number() TO service_role;

COMMENT ON FUNCTION public.import_purchases_v3(jsonb, boolean, uuid) IS
  'Import achats historiques (groupés par po_reference, PO reçus sans GRN/stock/JE, reporting seul). Porte purchasing.po.create. v3 (2026-12-03) : numéro de bon sans troncature au-delà de 9999. v2 : audit_logs.actor_id, created_by et received_by = user_profiles.id.';

-- Retrait des anciennes versions : les appelants passent aux nouvelles.
DROP FUNCTION public.create_purchase_order_v3(uuid, jsonb, date, date, text, numeric, text, uuid, numeric, numeric);
DROP FUNCTION public.import_purchases_v2(jsonb, boolean, uuid);
DROP FUNCTION public.receive_purchase_order_v8(uuid, jsonb, uuid);
