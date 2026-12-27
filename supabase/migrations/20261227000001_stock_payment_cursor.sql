-- P0 : un curseur FOR UPDATE sur la jointure lignes/produits peut ignorer
-- les occurrences suivantes d'un produit déjà modifié par le helper.
-- Deux corps internes issus d'ADR-064. Aucun changement des façades ni des ACL.
DO $patch$
DECLARE
  target record;
  original text;
  revised text;
  anchor constant text := $old$FOR v_item IN     SELECT oi.product_id, oi.quantity, oi.combo_components, oi.modifier_ingredients_deducted,            p.name, p.current_stock, p.unit, p.is_display_item, p.product_type,
           COALESCE(p.track_inventory, true) AS track_inventory,            COALESCE(p.deduct_stock, false)  AS deduct_stock       FROM order_items oi
      JOIN products p ON p.id = oi.product_id       WHERE oi.order_id = p_order_id         AND oi.is_cancelled = false
      FOR UPDATE OF p   LOOP$old$;
  replacement constant text := $new$/* Commande déjà verrouillée, cadeaux insérés. Conserver chaque ligne. */
  SELECT array_agg(oi ORDER BY oi.id) INTO v_stock_lines
    FROM public.order_items oi
   WHERE oi.order_id = p_order_id AND oi.is_cancelled = false;

  /* Verrouiller chaque produit vendu une fois, dans l'ordre de la vitrine.
     Les composants et ingrédients restent contrôlés par le helper. */
  PERFORM p.id FROM public.products p
   WHERE p.id IN (SELECT l.product_id FROM unnest(v_stock_lines) l)
   ORDER BY p.id FOR UPDATE OF p;

  IF EXISTS (SELECT 1 FROM unnest(v_stock_lines) l
             WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = l.product_id)) THEN
    RAISE EXCEPTION 'sale_product_missing' USING ERRCODE = 'P0002';
  END IF;

  FOR v_item IN
    SELECT l.product_id, l.quantity, l.combo_components, l.modifier_ingredients_deducted,
           p.unit, p.is_display_item, p.product_type,
           COALESCE(p.track_inventory, true) AS track_inventory,
           COALESCE(p.deduct_stock, false) AS deduct_stock
      FROM unnest(v_stock_lines) l JOIN public.products p ON p.id = l.product_id
     ORDER BY l.id
  LOOP$new$;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('stock_private.pay_existing_order_v24(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean,boolean)',
     '17cbdf8df9765eeecb062341e7f3a440', '94c845e2f9135d0cd1159a14693ed193'),
    ('pos_deferred_private.finalize_order_v4(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean)',
     '1af50a58931ba862008b32e54cc83719', 'e75bbaa351b42db3db8eb2765e441233')
  ) AS t(sig, before_hash, after_hash)
  LOOP
    original := regexp_replace(replace(pg_get_functiondef(target.sig::regprocedure), E'\r', ''),
                               '[ \t]+\n', E'\n', 'g');
    IF md5(original) <> target.before_hash OR
       length(original) - length(replace(original, anchor, '')) <> length(anchor) THEN
      RAISE EXCEPTION 'unexpected stock source %', target.sig;
    END IF;
    revised := replace(replace(original, E'DECLARE\n',
      E'DECLARE\n  v_stock_lines public.order_items[];\n'), anchor, replacement);
    IF md5(revised) <> target.after_hash THEN
      RAISE EXCEPTION 'unexpected stock result %', target.sig;
    END IF;
    EXECUTE revised;
  END LOOP;
END
$patch$;
