-- ADR-079. Patch private helpers only. Keep the public
-- entry points, compatibility relays, owners, search paths and grants intact.
DO $patch$
DECLARE
  target regprocedure;
  src text;
  anchor text;
  replacement text;
  patch record;
BEGIN
  -- Both current and legacy submissions lock counted products in UUID
  -- order before INSERT. Evaluate the default there, after any wait.
  -- Explicit historical timestamps and existing observations are untouched.
  PERFORM set_config('lock_timeout', '2s', true);
  IF (SELECT pg_get_expr(d.adbin,d.adrelid)
      FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
      WHERE d.adrelid='public.display_day_closings'::regclass AND a.attname='recorded_at')
      IS DISTINCT FROM 'now()' THEN
    RAISE EXCEPTION 'adr079_unexpected_count_default';
  END IF;
  ALTER TABLE public.display_day_closings ALTER COLUMN recorded_at SET DEFAULT clock_timestamp();

  FOR patch IN SELECT * FROM (VALUES
    ('stock_private.record_batch_production_v13(jsonb,jsonb)', '6da3bbd66d7b83c874756cbb9b65d012'),
    ('stock_private.use_fresh_display_pieces_v1(uuid,uuid,numeric)', '74f74017a95332010efc435e66496614'),
    ('stock_private.feed_display_from_production_v1(uuid,uuid,boolean)', '8ae39ce37c11ba0c02e9722cc9a67296')
  ) AS patches(signature, fingerprint)
  LOOP
    target := patch.signature::regprocedure;
    SELECT pg_get_functiondef(oid) INTO STRICT src FROM pg_proc
      WHERE oid = target AND md5(prosrc) = patch.fingerprint;
    CASE split_part(patch.signature, '(', 1)
    WHEN 'stock_private.record_batch_production_v13' THEN
      -- The batch replay already returned above. Only the line writer knows
      -- whether it created this row or lost a race on its unique key.
      anchor := $a$v_production_id := (v_rec_result->>'production_id')::uuid;$a$;
      replacement := $b$
      IF (v_rec_result->'idempotent_replay') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'production_line_idempotency_conflict' USING ERRCODE='22023';
      END IF;
      $b$ || anchor;
    WHEN 'stock_private.use_fresh_display_pieces_v1' THEN
      anchor := 'SELECT id INTO v_closing FROM display_day_closings';
      replacement := $b$PERFORM 1 FROM public.products WHERE id = v_base.product_id FOR UPDATE;
  $b$ || anchor;
      src := replace(src, 'reference_id, created_by', 'reference_id, created_by, created_at');
      src := replace(src, 'p_production_id, p_actor' || chr(10) || '  );',
                          'p_production_id, p_actor, clock_timestamp()' || chr(10) || '  );');
      IF strpos(src, 'p_production_id, p_actor, clock_timestamp()') = 0 THEN
        RAISE EXCEPTION 'adr079_missing_movement_clock';
      END IF;
    WHEN 'stock_private.feed_display_from_production_v1' THEN
      anchor := 'IF EXISTS (SELECT 1 FROM display_day_closings c';
      replacement := $b$PERFORM 1 FROM public.products WHERE id = v_use.product_id FOR UPDATE;
      $b$ || anchor;
    END CASE;
    IF cardinality(string_to_array(src, anchor)) <> 2 THEN
      RAISE EXCEPTION 'adr079_unexpected_definition: %', target;
    END IF;
    EXECUTE replace(src, anchor, replacement);
  END LOOP;
END $patch$;
