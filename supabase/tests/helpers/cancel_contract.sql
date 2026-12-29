-- Contrats pgTAP de la CI Supabase. Les empreintes du registre décident de la
-- phase, jamais les droits observés. Ni activation partielle ni surcharge admise.
-- La phase initiale n'a aucun successeur. Après activation, les anciennes
-- signatures restent privées pour leurs wrappers. Aucun grant de transition.
CREATE TEMP VIEW cancel_contract AS
WITH markers AS (
  SELECT count(*) FILTER (WHERE digest = 'de3dbb88da78d5bce58655e88e727e224fc58a476bdef7f843d7b0f961fb4985') AS prepared,
         count(*) FILTER (WHERE digest = 'dda18e15651f1de03d3c82a680e877a3e8ed795ae38f92c3108eb49f56a0482b') AS activated,
         -- Socle indépendant déjà livré sur master (20261226000005_controls_register_mirror_notes).
         count(*) FILTER (WHERE digest = '41b0e8746e31b685612097c587a83e322d9ad1e16fd08e835aa2f145f13dd1f4') AS anchors
  FROM (
    SELECT encode(sha256(convert_to(array_to_string(statements, chr(10)), 'UTF8')), 'hex') AS digest
    FROM supabase_migrations.schema_migrations
  ) r
), phase AS (
  SELECT prepared = 1 AND activated = 1 AS active,
         anchors = 1 AND (prepared,activated) IN ((0,0),(1,1)) AS known
  FROM markers
), contracts(legacy, successor, old_auth, old_service, new_auth, new_service) AS (
  VALUES
    ('cancel_order_item_rpc_v7(uuid,text,uuid,uuid,uuid,numeric)',
     'cancel_order_item_rpc_v8(uuid,text,uuid,uuid,uuid,jsonb)', false,true,false,true),
    ('cancel_unpaid_order_v2(uuid,timestamptz,jsonb,jsonb,text,uuid,uuid,uuid)',
     'cancel_unpaid_order_v3(uuid,timestamptz,jsonb,jsonb,text,uuid,uuid,uuid)', false,true,false,true),
    ('update_order_item_qty_v7(uuid,integer,uuid,uuid,numeric,text)',
     'update_order_item_qty_v8(uuid,integer,uuid,uuid,jsonb,text)', true,true,true,false),
    ('get_display_day_review_v1(date)','get_display_day_review_v2(date)', true,true,true,true),
    ('get_wastage_report_v6(text,text)','get_wastage_report_v7(text,text)', true,true,true,true),
    ('controls_weekly_v1(date)','controls_weekly_v2(date)', true,true,true,false)
), expected AS (
  SELECT legacy AS sig, true AS present, old_auth AND NOT active AS client,
         old_service AND NOT active AS service FROM contracts CROSS JOIN phase
  UNION ALL
  SELECT successor, active, new_auth, new_service FROM contracts CROSS JOIN phase
), checked AS (
  SELECT CASE WHEN NOT present THEN p.oid IS NULL ELSE
    p.oid IS NOT NULL AND p.oid = to_regprocedure('public.' || sig)
    AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND has_function_privilege('authenticated',p.oid,'EXECUTE') = client
    AND has_function_privilege('service_role',p.oid,'EXECUTE') = service
    AND NOT EXISTS (
      SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE a.grantee <> p.proowner AND (a.is_grantable OR a.grantee = 0 OR pg_get_userbyid(a.grantee) NOT IN
        ('authenticated','service_role'))
    ) END AS valid
  FROM expected LEFT JOIN pg_proc p
    ON p.pronamespace='public'::regnamespace AND p.proname=split_part(sig,'(',1)
)
SELECT active, known AND (SELECT count(*)=12 AND bool_and(valid IS TRUE) FROM checked) AS valid
FROM phase;
