-- ADR-064 décision 6 — numéro tapé sur l'écran client : le préfixe
-- international « 00 » (« 0062 8… ») désigne aussi le numéro national.
--
-- * public._phone_national_digits_v2 : chiffres seuls, puis « 00 » retiré, puis
--   « 62 » ou « 0 » retiré. Miroir exact de `phoneNationalDigits`
--   (apps/pos/src/features/display/phoneEntry.ts), qui borne la saisie de
--   l'écran client et la validation de la caisse sur ce même numéro national
--   (8 à 15 chiffres) : « 08123456 » (7 chiffres nationaux) est refusé côté
--   client au lieu de partir pour rien.
-- * public.find_customers_by_phone_v1 → v2 : publiée, donc nouveau numéro et
--   DROP de la v1 dans la même migration. Corps live, trois substitutions
--   comptées (nom, deux appels du helper), empreintes avant/après. Même
--   signature, même gate, même forme de ligne.
-- * Le helper v1 n'avait que find_customers_by_phone_v1 pour appelant : supprimé.
-- Appelant repointé : apps/pos/src/pages/Pos.tsx (findCustomersByPhone).

CREATE OR REPLACE FUNCTION public._phone_national_digits_v2(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN d LIKE '62%' THEN substr(d, 3)
    WHEN d LIKE '0%'  THEN substr(d, 2)
    ELSE d
  END
  FROM (
    SELECT CASE WHEN r LIKE '00%' THEN substr(r, 3) ELSE r END AS d
      FROM (SELECT regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g') AS r) raw
  ) s;
$$;

COMMENT ON FUNCTION public._phone_national_digits_v2(text) IS
  'ADR-064 — numéro de téléphone réduit au numéro national indonésien (chiffres seuls, préfixe 00 puis +62/62/0 retiré). Helper interne ; miroir de phoneNationalDigits (POS).';

DO $mig$
DECLARE
  v_new text;
  v_pat text;
  v_rep text;
  v_n   int;
BEGIN
  v_new := regexp_replace(replace(pg_get_functiondef(
             'public.find_customers_by_phone_v1(text)'::regprocedure), E'\r', ''),
           '[ \t]+\n', E'\n', 'g');
  IF md5(v_new) <> 'fb95dbc331154eb94bbc818b90c14fd8' THEN
    RAISE EXCEPTION 'adr064: find_customers_by_phone_v1 live body drifted (md5 %)', md5(v_new);
  END IF;
  FOR v_pat, v_rep IN
    SELECT * FROM (VALUES
      ('public.find_customers_by_phone_v1(', 'public.find_customers_by_phone_v2('),
      ('public._phone_national_digits_v1(p_phone)', 'public._phone_national_digits_v2(p_phone)'),
      ('public._phone_national_digits_v1(c.phone)', 'public._phone_national_digits_v2(c.phone)')
    ) AS t(pat, rep)
  LOOP
    v_n := (length(v_new) - length(replace(v_new, v_pat, ''))) / length(v_pat);
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'adr064: find pattern % expected once, found %', v_pat, v_n;
    END IF;
    v_new := replace(v_new, v_pat, v_rep);
  END LOOP;
  IF md5(v_new) <> '66bf45eb0465e33594faae6f8291face' THEN
    RAISE EXCEPTION 'adr064: find_customers_by_phone_v2 result md5 %', md5(v_new);
  END IF;
  EXECUTE v_new;
END
$mig$;

DROP FUNCTION public.find_customers_by_phone_v1(text);
DROP FUNCTION public._phone_national_digits_v1(text);

COMMENT ON FUNCTION public.find_customers_by_phone_v2(text) IS
  'ADR-064 décision 6 — clients dont le téléphone est EXACTEMENT ce numéro (chiffres ; 0062, +62, 62 et 0 équivalents ; 8 à 15 chiffres nationaux), 5 au plus. Gate customers.read OU pos.sale.create. Remplace la v1.';

-- Droits : authenticated seulement ; anon n'hérite pas via PUBLIC ; helper interne.
REVOKE EXECUTE ON FUNCTION public._phone_national_digits_v2(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._phone_national_digits_v2(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public._phone_national_digits_v2(text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.find_customers_by_phone_v2(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.find_customers_by_phone_v2(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.find_customers_by_phone_v2(text) TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
