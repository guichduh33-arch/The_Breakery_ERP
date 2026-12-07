-- ADR-058, lot L1a, spécification 058x section 4 — la production enregistrée
-- alimente la vitrine.
--
-- 1. `stock_private.feed_display_from_production_v1(production, acteur,
--    inverse)` (neuf). Sens direct : si le produit est `is_display_item` et
--    `display_feed = 'production'`, écrit un mouvement `production_in`
--    (+ `actual_yield_qty`, sinon `quantity_produced` ; `reference_type
--    'production_record'`, référence = la production) et augmente
--    `display_stock`. Idempotent : une production déjà versée en vitrine ne
--    l'est pas deux fois. Sens inverse (annulation) : écrit le `production_in`
--    inverse de ce que la production a réellement versé, même référence ;
--    une production d'avant ce lot, qui n'avait rien versé, ne retire rien.
--    Aucun effet sur `products.current_stock`, `stock_movements` ni la
--    comptabilité (spécification, section 3, « Stock général »).
--
-- 2. `stock_private.record_production_v10` remplacé EN PLACE (même signature ;
--    grant postgres seul ; appelée par le seul enveloppant publié
--    `record_production_v12`, lui-même appelé par
--    `stock_private.record_batch_production_v13` (via
--    `record_batch_production_v14`) et par la production cuisine
--    (`record_kitchen_production_v7`)). Précédent : le même remplacement en
--    place de cette fonction par 20261118000006. C'est le seul point
--    d'insertion de `production_records` dans les corps live du 2026-12-07 :
--    le versement en vitrine y est appelé juste après la fin des écritures,
--    avant la trace d'audit. Les contrats publiés (`record_production_v12`,
--    `record_batch_production_v14`, `record_kitchen_production_v7`) ne
--    changent pas : ils versent désormais en vitrine, quel que soit l'écran
--    appelant. Le rejeu idempotent d'une production sort avant ce point.
--    Écart de forme à la spécification (section 10) : pas de nouvelle
--    version publiée ni de relais pour ces familles — l'effet est le même
--    pour toute version appelante.
--
-- L'annulation de production (famille `revert_production`) suit dans
-- `20261207000008_adr058_revert_production_v6.sql`.

CREATE FUNCTION stock_private.feed_display_from_production_v1(p_production_id uuid, p_actor uuid, p_reverse boolean DEFAULT false)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pr  production_records%ROWTYPE;
  v_qty numeric;
  v_fed numeric;
BEGIN
  SELECT * INTO v_pr FROM production_records WHERE id = p_production_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO v_fed
    FROM display_movements
   WHERE reference_type = 'production_record'
     AND reference_id = p_production_id
     AND movement_type = 'production_in';

  IF p_reverse THEN
    IF v_fed = 0 THEN
      RETURN 0;
    END IF;
    v_qty := -v_fed;
  ELSE
    IF v_fed <> 0 OR NOT EXISTS (
         SELECT 1 FROM products
          WHERE id = v_pr.product_id
            AND COALESCE(is_display_item, false)
            AND display_feed = 'production') THEN
      RETURN 0;
    END IF;
    v_qty := COALESCE(v_pr.actual_yield_qty, v_pr.quantity_produced);
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RETURN 0;
    END IF;
  END IF;

  INSERT INTO display_movements (
    product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
  ) VALUES (
    v_pr.product_id, 'production_in', v_qty,
    CASE WHEN p_reverse THEN 'Reversal of production ' ELSE 'Production ' END || v_pr.production_number,
    'production_record', p_production_id, p_actor
  );

  INSERT INTO display_stock (product_id, quantity, updated_at)
  VALUES (v_pr.product_id, v_qty, now())
  ON CONFLICT (product_id) DO UPDATE
    SET quantity = display_stock.quantity + EXCLUDED.quantity, updated_at = now();

  RETURN v_qty;
END
$function$;

REVOKE EXECUTE ON FUNCTION stock_private.feed_display_from_production_v1(uuid, uuid, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION stock_private.feed_display_from_production_v1(uuid, uuid, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION stock_private.feed_display_from_production_v1(uuid, uuid, boolean) FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stock_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $mig$
DECLARE
  v_src text;
  v_new text;
  v_pat text := '(INSERT INTO audit_logs \(action, entity_type, entity_id, metadata, actor_id\)\s+VALUES \(\s+''production\.create'')';
  v_n   int;
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(
             'stock_private.record_production_v10(uuid,numeric,uuid,text,numeric,text,uuid,boolean,numeric,numeric,text,boolean,waste_reason)'::regprocedure),
             E'\r', ''), '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> 'f5346ca5bca6362ca58b5b9527335653' THEN
    RAISE EXCEPTION 'adr058: record_production_v10 live body drifted (md5 %)', md5(v_src);
  END IF;
  v_n := (SELECT count(*) FROM regexp_matches(v_src, v_pat, 'g'));
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'adr058: record_production_v10 audit anchor expects 1, found %', v_n;
  END IF;
  v_new := regexp_replace(v_src, v_pat,
    'PERFORM stock_private.feed_display_from_production_v1(v_production_id, v_profile); /* ADR-058 : la production alimente la vitrine. */ \1');
  IF md5(v_new) <> 'c29b6e07d7beceda320e6d746e3360ab' THEN
    RAISE EXCEPTION 'adr058: record_production_v10 result md5 %', md5(v_new);
  END IF;
  EXECUTE v_new;
END
$mig$;
