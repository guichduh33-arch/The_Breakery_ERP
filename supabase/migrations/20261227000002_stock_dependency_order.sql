-- Préparer les appels exacts au helper existant, sans recalculer la recette.
-- Les quantités restent numeric. Le tableau préserve ordre, doublons et motifs.
CREATE FUNCTION stock_private.sale_step_v1(
  p_product_id uuid, p_quantity numeric, p_reference_id uuid, p_created_by uuid,
  p_reason text, p_unit text, p_allow_negative boolean,
  p_display_source text DEFAULT 'display', p_offline_replay boolean DEFAULT false
) RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('product_id', p_product_id, 'quantity', p_quantity,
    'reference_id', p_reference_id, 'created_by', p_created_by, 'reason', p_reason,
    'unit', p_unit, 'allow_negative', p_allow_negative,
    'display_source', p_display_source, 'offline_replay', p_offline_replay)
$$;
REVOKE ALL ON FUNCTION stock_private.sale_step_v1(uuid,numeric,uuid,uuid,text,text,boolean,text,boolean)
  FROM PUBLIC, anon, authenticated, service_role;

DO $patch$
DECLARE
  target record;
  original text;
  revised text;
  locks constant text := $old$  /* Verrouiller chaque produit vendu une fois, dans l'ordre de la vitrine.
     Les composants et ingrédients restent contrôlés par le helper. */
  PERFORM p.id FROM public.products p
   WHERE p.id IN (SELECT l.product_id FROM unnest(v_stock_lines) l)
   ORDER BY p.id FOR UPDATE OF p;$old$;
  boundary constant text := '   UPDATE orders SET     customer_id';
  apply_plan constant text := $new$
  -- Ordre commun aux deux chemins. La vitrine et la réserve ne sont
  -- touchées par le helper qu'après verrouillage du produit correspondant.
  PERFORM p.id FROM public.products p
   WHERE p.id IN (SELECT (step->>'product_id')::uuid FROM unnest(v_steps) step)
   ORDER BY p.id FOR UPDATE OF p;

  FOREACH v_step IN ARRAY v_steps LOOP
    PERFORM public._record_sale_stock_v2(
      p_product_id := (v_step->>'product_id')::uuid,
      p_quantity := (v_step->>'quantity')::numeric,
      p_reference_id := (v_step->>'reference_id')::uuid,
      p_created_by := (v_step->>'created_by')::uuid,
      p_reason := v_step->>'reason', p_unit := v_step->>'unit',
      p_allow_negative := (v_step->>'allow_negative')::boolean,
      p_display_source := v_step->>'display_source',
      p_offline_replay := (v_step->>'offline_replay')::boolean);
  END LOOP;
$new$;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('stock_private.pay_existing_order_v24(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean,boolean)',
     '94c845e2f9135d0cd1159a14693ed193','f55ca7f0b53a449a910809a688ab2d99'),
    ('pos_deferred_private.finalize_order_v4(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean)',
     'e75bbaa351b42db3db8eb2765e441233','82f36c0e0839e1257aa5b80feae296ea')
  ) AS t(sig, before_hash, after_hash)
  LOOP
    original := replace(pg_get_functiondef(target.sig::regprocedure), E'\r', '');
    IF md5(original) <> target.before_hash OR strpos(original, locks) = 0 OR
       strpos(original, boundary) = 0 OR
       regexp_count(original, 'PERFORM _record_sale_stock_v2') <> 5 THEN
      RAISE EXCEPTION 'unexpected stock source %', target.sig;
    END IF;
    revised := replace(original, E'DECLARE\n',
      E'DECLARE\n  v_steps jsonb[] := ARRAY[]::jsonb[];\n  v_step jsonb;\n');
    revised := replace(revised, locks, '');
    revised := replace(revised, 'PERFORM _record_sale_stock_v2(',
      'v_steps := v_steps || stock_private.sale_step_v1(');
    revised := replace(revised, boundary, apply_plan || boundary);
    IF md5(revised) <> target.after_hash THEN
      RAISE EXCEPTION 'unexpected stock result %', target.sig;
    END IF;
    EXECUTE revised;
  END LOOP;
END
$patch$;
