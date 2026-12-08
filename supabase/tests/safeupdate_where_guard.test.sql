-- Garde statique : aucun UPDATE ni DELETE sans WHERE dans une fonction de l'application.
--
-- En production, le rôle `authenticator` de PostgREST précharge l'extension
-- `safeupdate` : tout UPDATE ou DELETE sans WHERE y est refusé (« UPDATE requires
-- a WHERE clause »), même dans une fonction SECURITY DEFINER. pgTAP tourne sans
-- cette extension et ne peut pas la charger (« access to library "safeupdate" is
-- not allowed ») : un appel réel ne prouve donc rien ici. Cas vu le 2026-12-08 :
-- `activate_display_count_v1` échouait au back-office et passait en pgTAP.
--
-- La garde lit le source des fonctions plpgsql et sql des schémas `public` et
-- `*_private`, commentaires `--` retirés. Une instruction `UPDATE <table> SET` ou
-- `DELETE FROM`, jusqu'au `;`, doit contenir `WHERE`. `ON CONFLICT ... DO UPDATE
-- SET` est hors champ. Limite : un `;` dans une chaîne ou un commentaire `/* */`
-- peut couper ou masquer une instruction.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(2);

-- Un seul motif, lu par S0 et par la recherche : S0 prouve ce que S1 utilise.
CREATE TEMP TABLE _pattern AS SELECT
  '(\mDO\s+)?(\m(?:UPDATE\s+(?:ONLY\s+)?[a-z_."]+(?:\s+(?:AS\s+)?[a-z_]+)?\s+SET|DELETE\s+FROM)\M[^;]*);'::text re;

CREATE OR REPLACE FUNCTION pg_temp.unguarded(p_src text) RETURNS SETOF text LANGUAGE sql AS $f$
  SELECT x[2] FROM regexp_matches(regexp_replace(p_src, '--[^\n]*', '', 'g'), (SELECT re FROM _pattern), 'gi') x
  WHERE x[1] IS NULL AND x[2] !~* '\mwhere\M';
$f$;

CREATE TEMP TABLE _unguarded AS
SELECT n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' fn,
       left(regexp_replace(u.stmt,'\s+',' ','g'),160) stmt
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
CROSS JOIN LATERAL pg_temp.unguarded(p.prosrc) u(stmt)
WHERE (n.nspname='public' OR n.nspname LIKE '%\_private')
  AND p.prolang IN (SELECT oid FROM pg_language WHERE lanname IN ('plpgsql','sql'));

-- Le détecteur, avec le motif réel, voit un UPDATE et un DELETE nus et laisse
-- passer les formes filtrées (sans quoi la garde serait aveugle ou bruyante).
SELECT is(
  ARRAY(SELECT left(regexp_replace(s,'\s+',' ','g'),40) FROM pg_temp.unguarded(
    E'UPDATE public.business_config SET x=1;\n'
    || E'DELETE FROM public.t;\n'
    || E'UPDATE public.t SET x=1 WHERE id=1;\n'
    || E'INSERT INTO t VALUES(1) ON CONFLICT(id) DO UPDATE SET x=2;\n'
    || E'-- UPDATE public.t SET x=3;\n'
    || E'SELECT 1 FROM t FOR UPDATE;') s),
  ARRAY['UPDATE public.business_config SET x=1','DELETE FROM public.t'],
  'S0 le motif réel reconnaît UPDATE et DELETE sans WHERE, et seulement eux');

SELECT is(
  (SELECT string_agg(fn||' : '||stmt, E'\n' ORDER BY fn) FROM _unguarded),
  NULL,
  'S1 aucune fonction ne contient d''UPDATE ou de DELETE sans WHERE (refusé par safeupdate sous PostgREST)');

SELECT * FROM finish();
ROLLBACK;
