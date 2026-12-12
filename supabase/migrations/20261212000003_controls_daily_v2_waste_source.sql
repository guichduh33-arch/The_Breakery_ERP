-- ADR-069 — la page Contrôles du propriétaire n'attribue plus une perte
-- automatique à l'employé qui a fait le comptage.
--
-- Famille `controls_daily` (v2). La v2 est construite DANS la base depuis le
-- corps LIVE de la v1 (pg_get_functiondef, md5 identique en dev et en prod V3
-- le 2026-12-12), par cinq remplacements textuels exacts. Chaque morceau
-- remplacé doit apparaître UNE seule fois, sinon la migration échoue : le
-- corps obtenu est donc entièrement déterminé par la garde md5 et ce fichier.
-- Changements, tous dans la section Q2 (pertes) :
--   1. la ligne `waste` (« Waste declared » par déclarant) ne compte que les
--      saisies du personnel (`source = 'staff'`) ;
--   2. une ligne `waste_automatic` distincte, sans déclarant, regroupe les
--      pertes automatiques du jour (réserve Delight expirée au comptage) ;
--   3. `waste_no_reason` et `waste_vague_reason` ne visent que le personnel :
--      une perte automatique porte toujours le motif `expired`.
--   4. `pending_declarations` (attente par déclarant) ne compte que le
--      personnel ; une ligne `pending_automatic` regroupe les pertes
--      automatiques en attente. Elles attendent toujours la revue du
--      propriétaire (décision du 2026-12-12, option A) : seule l'imputation
--      change.
-- Aucune fonction SQL n'appelle la v1 (relevé pg_proc, 2026-12-12) : seul le
-- back-office l'appelle, et il passe à la v2. La v1 est supprimée.

DO $build$
DECLARE
  v_body text := pg_get_functiondef('public.controls_daily_v1(date)'::regprocedure);
  r      record;
BEGIN
  IF md5(v_body) <> 'c56dc50b3d0f46c192d84a7c23f34238' THEN
    RAISE EXCEPTION 'adr069: controls_daily_v1 live body drifted (md5 %)', md5(v_body);
  END IF;

  FOR r IN SELECT * FROM (VALUES
    (1,
     E'CREATE OR REPLACE FUNCTION public.controls_daily_v1(',
     E'CREATE FUNCTION public.controls_daily_v2('),
    (2,
     E'   WHERE sd.declared_at >= v_from AND sd.declared_at < v_to AND sd.operation IN (''waste'',''display_waste'')\n'
     || E'   GROUP BY n.n, sd.declared_by\n'
     || E'   UNION ALL\n'
     || E'   SELECT ''Q2'', ''orange'', ''waste_no_reason''',
     E'   WHERE sd.declared_at >= v_from AND sd.declared_at < v_to AND sd.operation IN (''waste'',''display_waste'')\n'
     || E'     AND sd.source = ''staff''\n'
     || E'   GROUP BY n.n, sd.declared_by\n'
     || E'   UNION ALL\n'
     || E'   -- ADR-069 : pertes automatiques (réserve Delight expirée), sans déclarant.\n'
     || E'   SELECT ''Q2'', CASE WHEN sum(sd.quantity * pr.cost_price) >= 200000 THEN ''red'' ELSE ''orange'' END, ''waste_automatic'',\n'
     || E'     ''Automatic (display count)'',\n'
     || E'     ''Automatic waste: '' || string_agg(pr.name || '' x'' || round(sd.quantity, 1) || '' ('' || coalesce(sd.waste_reason::text, ''?'') || '')'', '', ''),\n'
     || E'     round(sum(sd.quantity * pr.cost_price)), ''Q2:waste_automatic''\n'
     || E'   FROM stock_declarations sd JOIN products pr ON pr.id = sd.product_id\n'
     || E'   WHERE sd.declared_at >= v_from AND sd.declared_at < v_to AND sd.operation IN (''waste'',''display_waste'')\n'
     || E'     AND sd.source <> ''staff''\n'
     || E'   HAVING count(*) > 0\n'
     || E'   UNION ALL\n'
     || E'   SELECT ''Q2'', ''orange'', ''waste_no_reason'''),
    (3,
     E'AND sd.operation IN (''waste'',''display_waste'') AND sd.waste_reason IS NULL\n',
     E'AND sd.operation IN (''waste'',''display_waste'') AND sd.waste_reason IS NULL\n'
     || E'     AND sd.source = ''staff''\n'),
    (4,
     E'     AND sd.waste_reason::text IN (''other'',''tasting'',''cosmetic'')\n',
     E'     AND sd.waste_reason::text IN (''other'',''tasting'',''cosmetic'')\n'
     || E'     AND sd.source = ''staff''\n'),
    (5,
     E'   FROM stock_declarations sd LEFT JOIN names n ON n.id = sd.declared_by WHERE sd.status = ''pending''\n'
     || E'   GROUP BY n.n, sd.declared_by\n',
     E'   FROM stock_declarations sd LEFT JOIN names n ON n.id = sd.declared_by WHERE sd.status = ''pending''\n'
     || E'     AND sd.source = ''staff''\n'
     || E'   GROUP BY n.n, sd.declared_by\n'
     || E'   UNION ALL\n'
     || E'   -- ADR-069 : pertes automatiques en attente, sans déclarant.\n'
     || E'   SELECT ''Q2'', CASE WHEN min(sd.declared_at) < now() - interval ''7 days'' THEN ''red'' ELSE ''orange'' END, ''pending_automatic'',\n'
     || E'     ''Automatic (display count)'',\n'
     || E'     count(*) || '' automatic waste declarations awaiting approval (oldest '' || min(sd.declared_at)::date || '')'', NULL,\n'
     || E'     ''Q2:pending_automatic''\n'
     || E'   FROM stock_declarations sd WHERE sd.status = ''pending'' AND sd.source <> ''staff''\n'
     || E'   HAVING count(*) > 0\n')
  ) AS t(n, old_text, new_text) ORDER BY n LOOP
    IF (length(v_body) - length(replace(v_body, r.old_text, ''))) / length(r.old_text) <> 1 THEN
      RAISE EXCEPTION 'adr069: controls_daily_v1 replacement % must match exactly once', r.n;
    END IF;
    v_body := replace(v_body, r.old_text, r.new_text);
  END LOOP;

  EXECUTE v_body;
END
$build$;

REVOKE ALL ON FUNCTION public.controls_daily_v2(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.controls_daily_v2(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.controls_daily_v2(date) TO authenticated, service_role;

DROP FUNCTION public.controls_daily_v1(date);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
