-- ADR-053 : relier une ligne bancaire à une écriture du compte banque datée
-- hors de la période du relevé (écriture passée en retard ou en avance).
--
-- detail_v3  : fenêtre facultative (jours) autour de la période pour afficher
--              les écritures libres hors période ; une écriture déjà reliée à
--              ce relevé reste toujours visible.
-- match_v3   : accepte toute écriture effective et libre du compte, quelle
--              que soit sa date.
-- finalize_v4: l'équation des soldes tient compte des écritures hors période :
--   ouverture : banque = livre avant la période − en transit reporté
--               + écritures datées de la période ou après, déjà reliées à un
--               relevé antérieur (déjà passées en banque) ;
--   clôture   : livre − banque = en transit − écritures datées après la
--               période mais reliées à ce relevé ou à un antérieur.
--   Une écriture de la période reliée à un relevé ULTÉRIEUR reste en transit
--   ici ; la finalisation la reporte d'office avec un motif écrit.
-- _bank_source_integrity : l'empreinte couvre aussi les écritures datées après
--   la période et reliées au relevé figé.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE OR REPLACE FUNCTION public._bank_source_integrity(p_reconciliation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE rec public.bank_reconciliations;live_hash text;live_close numeric;
BEGIN
 SELECT * INTO STRICT rec FROM public.bank_reconciliations WHERE id=p_reconciliation_id;
 IF rec.snapshot IS NULL THEN RETURN jsonb_build_object('state','draft'); END IF;
 SELECT coalesce(sum(l.debit-l.credit) FILTER(WHERE j.entry_date<=rec.period_end),0),encode(extensions.digest(coalesce(
  jsonb_agg(jsonb_build_array(l.id,j.entry_date,l.debit,l.credit) ORDER BY l.id),'[]')::text,'sha256'),'hex')
 INTO live_close,live_hash FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
 WHERE l.account_id=rec.account_id
  AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
  AND (j.entry_date<=rec.period_end OR EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c
   JOIN public.bank_reconciliation_matches m ON m.id=c.match_id WHERE c.gl_line_id=l.id AND m.reconciliation_id=rec.id));
 RETURN jsonb_build_object('reconciliation_id',rec.id,'state',
  CASE WHEN live_hash=rec.snapshot->>'gl_balance_sha256' THEN 'consistent' ELSE 'changed' END,
  'recorded_gl_closing',rec.snapshot->'gl_closing','current_gl_closing',live_close,
  'recorded_sha256',rec.snapshot->>'gl_balance_sha256','current_sha256',live_hash);
END $function$;

CREATE FUNCTION public.bank_reconciliation_detail_v3(p_reconciliation_id uuid, p_bank_after bigint DEFAULT 0,
 p_gl_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50, p_outside_days integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE actor uuid:=public._bank_actor('accounting.bank.read');rec public.bank_reconciliations;
 bank_rows jsonb;gl_rows jsonb;matches jsonb;imports jsonb;entries jsonb;gl_open numeric;gl_close numeric;integrity jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_bank_after IS NULL OR p_bank_after<0 THEN
  RAISE EXCEPTION 'invalid_page_size' USING ERRCODE='22023'; END IF;
 IF p_outside_days IS NULL OR p_outside_days NOT BETWEEN 0 AND 366 THEN
  RAISE EXCEPTION 'invalid_outside_window' USING ERRCODE='22023'; END IF;
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=p_reconciliation_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'reconciliation_not_found' USING ERRCODE='P0002'; END IF;
 integrity:=CASE WHEN rec.status='finalized' THEN public._bank_source_integrity(rec.id) ELSE
  (SELECT public._bank_source_integrity(r.id) FROM public.bank_reconciliations r WHERE r.account_id=rec.account_id
   AND r.status='finalized' AND r.period_end<rec.period_start ORDER BY r.period_end DESC LIMIT 1) END;
 IF rec.status='finalized' THEN
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'ordinal')::bigint),'[]') INTO bank_rows FROM (
   SELECT x FROM jsonb_array_elements(rec.snapshot->'bank_lines') x WHERE (x->>'ordinal')::bigint>p_bank_after
   ORDER BY (x->>'ordinal')::bigint LIMIT p_limit) t;
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'id')::uuid),'[]') INTO gl_rows FROM (
   SELECT x FROM jsonb_array_elements(rec.snapshot->'gl_lines') x WHERE p_gl_after IS NULL OR (x->>'id')::uuid>p_gl_after
   ORDER BY (x->>'id')::uuid LIMIT p_limit) t;
  PERFORM public._bank_audit(actor,'accounting.bank.detail_read',rec.id,jsonb_build_object('frozen',true));
  RETURN jsonb_build_object('reconciliation',to_jsonb(rec),'source_integrity',integrity,'bank_lines',bank_rows,'gl_lines',gl_rows,
   'matches',rec.snapshot->'matches','imports',rec.snapshot->'imports','entries',
   (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at),'[]') FROM public.bank_reconciliation_entries e WHERE reconciliation_id=rec.id),
   'balances',jsonb_build_object('bank_opening',rec.opening_balance,'bank_closing',rec.closing_balance,
    'gl_opening',rec.snapshot->'gl_opening','gl_closing',rec.snapshot->'gl_closing',
    'bank_total',rec.closing_balance-rec.opening_balance),
   'next_bank_after',CASE WHEN jsonb_array_length(bank_rows)=p_limit THEN bank_rows->-1->'ordinal' END,
   'next_gl_after',CASE WHEN jsonb_array_length(gl_rows)=p_limit THEN gl_rows->-1->>'id' END,
   'match_history_truncated',false);
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.ordinal),'[]') INTO bank_rows FROM (
  SELECT l.*,c.match_id FROM public.bank_statement_lines l
  LEFT JOIN public.bank_reconciliation_bank_claims c ON c.bank_line_id=l.id
  WHERE l.reconciliation_id=rec.id AND l.ordinal>p_bank_after ORDER BY l.ordinal LIMIT p_limit) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]') INTO gl_rows FROM (
  SELECT l.id,l.account_id,l.journal_entry_id,l.debit,l.credit,l.debit-l.credit amount,l.description,
   j.entry_number,j.entry_date,j.reference_type,j.reference_id,c.match_id,
   tr.reason transit_reason,
   -- Vrai quand la ligne n'appartient pas au périmètre du relevé : affichée
   -- par la fenêtre, ou déjà reliée ici malgré sa date.
   (j.entry_date NOT BETWEEN rec.period_start AND rec.period_end AND NOT k.carried) outside_period
  FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
  LEFT JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=l.id
  LEFT JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
  LEFT JOIN public.bank_reconciliation_transit tr ON tr.gl_line_id=l.id AND tr.reconciliation_id=rec.id
  CROSS JOIN LATERAL (SELECT j.entry_date<rec.period_start AND EXISTS(SELECT 1 FROM public.bank_reconciliation_transit t
    JOIN public.bank_reconciliations prior ON prior.id=t.reconciliation_id
    WHERE t.gl_line_id=l.id AND prior.account_id=rec.account_id AND prior.status='finalized' AND prior.period_end<rec.period_start) carried) k
  WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
   AND (c.gl_line_id IS NULL OR m.reconciliation_id=rec.id)
   AND (j.entry_date BETWEEN rec.period_start AND rec.period_end OR k.carried OR m.reconciliation_id=rec.id
    OR (p_outside_days>0 AND j.entry_date BETWEEN rec.period_start-p_outside_days AND rec.period_end+p_outside_days))
   AND (p_gl_after IS NULL OR l.id>p_gl_after) ORDER BY l.id LIMIT p_limit) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id),'[]') INTO matches FROM (
  SELECT * FROM public.bank_reconciliation_matches WHERE reconciliation_id=rec.id
  ORDER BY created_at DESC,id LIMIT 100) t;
 SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.created_at),'[]') INTO imports
 FROM public.bank_statement_imports i WHERE i.reconciliation_id=rec.id;
 SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at),'[]') INTO entries
 FROM public.bank_reconciliation_entries e WHERE e.reconciliation_id=rec.id;
 SELECT coalesce(sum(l.debit-l.credit) FILTER(WHERE j.entry_date<rec.period_start),0),
  coalesce(sum(l.debit-l.credit),0) INTO gl_open,gl_close
 FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
 WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND j.entry_date<=rec.period_end;
 PERFORM public._bank_audit(actor,'accounting.bank.detail_read',rec.id);
 RETURN jsonb_build_object('reconciliation',to_jsonb(rec),'source_integrity',integrity,'bank_lines',bank_rows,'gl_lines',gl_rows,
  'matches',matches,'imports',imports,'entries',entries,'balances',jsonb_build_object(
   'bank_opening',rec.opening_balance,'bank_closing',rec.closing_balance,
   'gl_opening',gl_open,'gl_closing',gl_close,'bank_total',
   (SELECT coalesce(sum(amount),0) FROM public.bank_statement_lines WHERE reconciliation_id=rec.id)),
  'next_bank_after',CASE WHEN jsonb_array_length(bank_rows)=p_limit THEN bank_rows->-1->'ordinal' END,
  'next_gl_after',CASE WHEN jsonb_array_length(gl_rows)=p_limit THEN gl_rows->-1->>'id' END,
  'match_history_truncated',(SELECT count(*)>100 FROM public.bank_reconciliation_matches WHERE reconciliation_id=rec.id));
END $function$;

CREATE FUNCTION public.bank_reconciliation_match_v3(p_reconciliation_id uuid, p_bank_line_ids uuid[], p_gl_line_ids uuid[], p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE actor uuid:=public._bank_actor('accounting.bank.manage');rec public.bank_reconciliations;
 payload jsonb:=jsonb_build_object('reconciliation_id',p_reconciliation_id,'bank_line_ids',p_bank_line_ids,'gl_line_ids',p_gl_line_ids);
 replay jsonb;result jsonb;bank_sum numeric;gl_sum numeric;cnt integer;match_id uuid:=gen_random_uuid();
BEGIN
 replay:=public._bank_replay(p_idempotency_key,'match',actor,payload);
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=p_reconciliation_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'reconciliation_not_found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('bank-account:'||rec.account_id::text,0));
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=rec.id FOR UPDATE;
 IF rec.status<>'draft' THEN RAISE EXCEPTION 'reconciliation_finalized' USING ERRCODE='22023'; END IF;
 IF coalesce(cardinality(p_bank_line_ids),0) NOT BETWEEN 1 AND 1000 OR
  coalesce(cardinality(p_gl_line_ids),0) NOT BETWEEN 1 AND 1000 OR
  cardinality(p_bank_line_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_bank_line_ids) x) OR
  cardinality(p_gl_line_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_gl_line_ids) x) THEN
  RAISE EXCEPTION 'unique_match_lines_required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.bank_statement_lines l WHERE l.id=ANY(p_bank_line_ids) ORDER BY l.id FOR UPDATE;
 PERFORM 1 FROM public.journal_entries j WHERE j.id IN
  (SELECT journal_entry_id FROM public.journal_entry_lines WHERE id=ANY(p_gl_line_ids)) ORDER BY j.id FOR UPDATE;
 PERFORM 1 FROM public.journal_entry_lines l WHERE l.id=ANY(p_gl_line_ids) ORDER BY l.id FOR UPDATE;
 SELECT count(*),sum(l.amount) INTO cnt,bank_sum FROM public.bank_statement_lines l
 WHERE l.id=ANY(p_bank_line_ids) AND l.reconciliation_id=rec.id;
 IF cnt<>cardinality(p_bank_line_ids) OR EXISTS(SELECT 1 FROM public.bank_reconciliation_bank_claims WHERE bank_line_id=ANY(p_bank_line_ids)) THEN
  RAISE EXCEPTION 'bank_line_unavailable' USING ERRCODE='22023'; END IF;
 -- ADR-053 : la date de l'écriture ne borne plus le lien ; la finalisation
 -- explique l'écart de date dans l'équation des soldes.
 SELECT count(*),sum(l.debit-l.credit) INTO cnt,gl_sum FROM public.journal_entry_lines l
 JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE l.id=ANY(p_gl_line_ids)
 AND l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id);
 IF cnt<>cardinality(p_gl_line_ids) OR EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims WHERE gl_line_id=ANY(p_gl_line_ids)) THEN
  RAISE EXCEPTION 'gl_line_unavailable' USING ERRCODE='22023'; END IF;
 IF bank_sum<>gl_sum THEN RAISE EXCEPTION 'match_amount_mismatch' USING ERRCODE='22023'; END IF;
 INSERT INTO public.bank_reconciliation_matches(id,reconciliation_id,bank_line_ids,gl_line_ids,amount,created_by)
 VALUES(match_id,rec.id,p_bank_line_ids,p_gl_line_ids,bank_sum,actor);
 INSERT INTO public.bank_reconciliation_bank_claims SELECT x,match_id FROM unnest(p_bank_line_ids) x;
 INSERT INTO public.bank_reconciliation_gl_claims SELECT x,match_id FROM unnest(p_gl_line_ids) x;
 result:=jsonb_build_object('ok',true,'match_id',match_id,'amount',bank_sum);
 PERFORM public._bank_audit(actor,'accounting.bank.matched',rec.id,payload||result);
 RETURN public._bank_remember(p_idempotency_key,'match',actor,payload,result);
END $function$;

CREATE FUNCTION public.bank_reconciliation_finalize_v4(p_reconciliation_id uuid, p_transit jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
DECLARE
 actor uuid:=public._bank_actor('accounting.bank.validate');rec public.bank_reconciliations;prior public.bank_reconciliations;
 payload jsonb:=jsonb_build_object('reconciliation_id',p_reconciliation_id,'transit',p_transit);
 replay jsonb;result jsonb;v_snapshot jsonb;transit_rows jsonb;gl_rows jsonb;bank_rows jsonb;match_rows jsonb;
 transit_ids uuid[];scope_ids uuid[];unmatched_ids uuid[];auto_ids uuid[];auto_transit jsonb;all_transit jsonb;
 gl_open numeric;gl_close numeric;bank_total numeric;transit_total numeric;carry_open numeric;
 late_total numeric;early_total numeric;gl_hash text;
BEGIN
 replay:=public._bank_replay(p_idempotency_key,'finalize',actor,payload);IF replay IS NOT NULL THEN RETURN replay;END IF;
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=p_reconciliation_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'reconciliation_not_found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('bank-account:'||rec.account_id::text,0));
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=rec.id FOR UPDATE;
 IF rec.status<>'draft' THEN RAISE EXCEPTION 'reconciliation_finalized' USING ERRCODE='22023'; END IF;
 IF rec.opening_balance IS NULL OR rec.closing_balance IS NULL THEN
  RAISE EXCEPTION 'statement_balances_required' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_transit) IS DISTINCT FROM 'array' OR jsonb_array_length(p_transit)>5000 THEN
  RAISE EXCEPTION 'transit_array_required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_transit) t WHERE
  coalesce(length(trim(t->>'reason')),0) NOT BETWEEN 3 AND 1000 OR t->>'gl_line_id' IS NULL) THEN
  RAISE EXCEPTION 'transit_reason_required' USING ERRCODE='22023'; END IF;
 SELECT coalesce(array_agg((t->>'gl_line_id')::uuid ORDER BY (t->>'gl_line_id')::uuid),'{}') INTO transit_ids
 FROM jsonb_array_elements(p_transit) t;
 IF cardinality(transit_ids)<>(SELECT count(DISTINCT x) FROM unnest(transit_ids) x) THEN
  RAISE EXCEPTION 'duplicate_transit_line' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.bank_reconciliations WHERE account_id=rec.account_id AND id<>rec.id
  AND ((period_end<rec.period_start AND status<>'finalized') OR (period_start>rec.period_end AND status='finalized'))) THEN
  RAISE EXCEPTION 'reconciliations_must_finalize_in_order' USING ERRCODE='22023'; END IF;
 -- Empêche un émetteur externe de modifier le GL pendant la capture finale.
 -- SHARE protège aussi les INSERTs absents lors du début de la transaction.
 -- _bank_actor tient déjà le profil FOR UPDATE : aucune FK audit/profil prise après SHARE.
 LOCK TABLE public.journal_entries,public.journal_entry_lines IN SHARE MODE;
 PERFORM 1 FROM public.accounts WHERE id=rec.account_id AND code IN ('1112','1113')
  AND is_active AND is_postable AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'eligible_bank_account_required' USING ERRCODE='22023'; END IF;
 SELECT * INTO prior FROM public.bank_reconciliations WHERE account_id=rec.account_id AND status='finalized'
  AND period_end<rec.period_start ORDER BY period_end DESC LIMIT 1;
 IF prior.id IS NOT NULL AND public._bank_source_integrity(prior.id)->>'state'<>'consistent' THEN
  RAISE EXCEPTION 'previous_reconciliation_source_changed' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.bank_statement_lines l WHERE l.reconciliation_id=rec.id
  AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_bank_claims c WHERE c.bank_line_id=l.id)) THEN
  RAISE EXCEPTION 'unmatched_bank_lines' USING ERRCODE='22023'; END IF;
 -- Relire les deux côtés : une liaison ne garantit pas l'immuabilité du journal source.
 -- ADR-053 : la date n'entre plus dans ce contrôle, une écriture reliée peut être hors période.
 IF EXISTS(SELECT 1 FROM public.bank_reconciliation_matches m WHERE m.reconciliation_id=rec.id AND m.removed_at IS NULL
  AND (m.amount IS DISTINCT FROM (SELECT sum(l.amount) FROM public.bank_statement_lines l WHERE l.id=ANY(m.bank_line_ids))
   OR m.amount IS DISTINCT FROM (SELECT sum(l.debit-l.credit) FROM public.journal_entry_lines l
    JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE l.id=ANY(m.gl_line_ids)
    AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND l.account_id=rec.account_id)
   OR cardinality(m.gl_line_ids)<>(SELECT count(*) FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
    WHERE l.id=ANY(m.gl_line_ids) AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND l.account_id=rec.account_id))) THEN
  RAISE EXCEPTION 'matched_source_changed' USING ERRCODE='22023'; END IF;
 -- Périmètre : la période, le transit reporté, ce qui est relié ici (toute
 -- date), et ce qui est daté jusqu'à la fin de période mais relié plus tard.
 SELECT coalesce(array_agg(l.id ORDER BY l.id),'{}') INTO scope_ids
 FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
 LEFT JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=l.id
 LEFT JOIN public.bank_reconciliation_matches cm ON cm.id=c.match_id
 LEFT JOIN public.bank_reconciliations cr ON cr.id=cm.reconciliation_id
 WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
  AND ((j.entry_date<=rec.period_end AND (j.entry_date>=rec.period_start OR EXISTS(SELECT 1 FROM public.bank_reconciliation_transit t
    JOIN public.bank_reconciliations r ON r.id=t.reconciliation_id WHERE t.gl_line_id=l.id
    AND r.account_id=rec.account_id AND r.status='finalized' AND r.period_end<rec.period_start)))
   OR cr.id=rec.id
   OR (j.entry_date<=rec.period_end AND cr.period_start>rec.period_end));
 SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO unmatched_ids FROM unnest(scope_ids) x
 WHERE NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c WHERE c.gl_line_id=x);
 IF transit_ids<>unmatched_ids THEN RAISE EXCEPTION 'every_unmatched_gl_requires_transit_reason' USING ERRCODE='22023'; END IF;
 -- Reliées à un relevé ultérieur : encore en transit à la fin de cette période.
 SELECT coalesce(array_agg(s.id ORDER BY s.id),'{}'),coalesce(jsonb_agg(jsonb_build_object('gl_line_id',s.id,
  'reason',format('Matched in the %s to %s reconciliation',r.period_start,r.period_end)) ORDER BY s.id),'[]')
 INTO auto_ids,auto_transit FROM unnest(scope_ids) s(id)
 JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=s.id
 JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
 JOIN public.bank_reconciliations r ON r.id=m.reconciliation_id WHERE r.period_start>rec.period_end;
 all_transit:=p_transit||auto_transit;
 IF EXISTS(SELECT 1 FROM public.bank_reconciliation_transit t JOIN public.bank_reconciliations r ON r.id=t.reconciliation_id
  JOIN LATERAL jsonb_array_elements(r.snapshot->'transit') s ON (s->>'gl_line_id')::uuid=t.gl_line_id
  LEFT JOIN public.journal_entry_lines l ON l.id=t.gl_line_id LEFT JOIN public.journal_entries j ON j.id=l.journal_entry_id
  WHERE r.account_id=rec.account_id AND r.status='finalized' AND r.period_end<rec.period_start
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
    JOIN public.bank_reconciliations mr ON mr.id=m.reconciliation_id WHERE c.gl_line_id=t.gl_line_id AND mr.period_end<rec.period_start)
   AND (l.id IS NULL OR NOT public._bank_gl_effective(j.status,j.reference_type,j.reference_id) OR l.account_id<>rec.account_id OR
    l.debit-l.credit IS DISTINCT FROM (s->>'amount')::numeric)) THEN
  RAISE EXCEPTION 'carried_transit_source_changed' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(l.debit-l.credit) FILTER(WHERE j.entry_date<rec.period_start),0),coalesce(sum(l.debit-l.credit),0)
 INTO gl_open,gl_close FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
 WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND j.entry_date<=rec.period_end;
 -- Même ensemble que _bank_source_integrity : période close + reliées ici après la fin.
 SELECT encode(extensions.digest(coalesce(jsonb_agg(jsonb_build_array(l.id,j.entry_date,l.debit,l.credit) ORDER BY l.id),'[]')::text,'sha256'),'hex')
 INTO gl_hash FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
 WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
  AND (j.entry_date<=rec.period_end OR EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c
   JOIN public.bank_reconciliation_matches m ON m.id=c.match_id WHERE c.gl_line_id=l.id AND m.reconciliation_id=rec.id));
 SELECT coalesce(sum(l.debit-l.credit),0) INTO carry_open FROM public.journal_entry_lines l
 JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE j.entry_date<rec.period_start AND l.id=ANY(scope_ids)
 AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
  JOIN public.bank_reconciliations r ON r.id=m.reconciliation_id WHERE c.gl_line_id=l.id AND r.period_end<rec.period_start);
 -- Passées en banque avant la période, mais datées de la période ou après.
 SELECT coalesce(sum(l.debit-l.credit),0) INTO early_total FROM public.journal_entry_lines l
 JOIN public.journal_entries j ON j.id=l.journal_entry_id
 JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=l.id
 JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
 JOIN public.bank_reconciliations r ON r.id=m.reconciliation_id
 WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
  AND j.entry_date>=rec.period_start AND r.account_id=rec.account_id AND r.period_end<rec.period_start;
 -- Passées en banque au plus tard à la fin de période, mais datées après.
 SELECT coalesce(sum(l.debit-l.credit),0) INTO late_total FROM public.journal_entry_lines l
 JOIN public.journal_entries j ON j.id=l.journal_entry_id
 JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=l.id
 JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
 JOIN public.bank_reconciliations r ON r.id=m.reconciliation_id
 WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
  AND j.entry_date>rec.period_end AND r.account_id=rec.account_id AND r.period_end<=rec.period_end;
 IF rec.opening_balance<>gl_open-carry_open+early_total THEN RAISE EXCEPTION 'opening_balance_unexplained' USING ERRCODE='22023'; END IF;
 SELECT * INTO prior FROM public.bank_reconciliations WHERE account_id=rec.account_id AND status='finalized'
  AND period_end<rec.period_start ORDER BY period_end DESC LIMIT 1;
 IF prior.id IS NOT NULL AND prior.period_end+1=rec.period_start AND prior.closing_balance<>rec.opening_balance THEN
  RAISE EXCEPTION 'previous_statement_balance_mismatch' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(amount),0),coalesce(jsonb_agg(to_jsonb(l) ORDER BY ordinal),'[]') INTO bank_total,bank_rows
 FROM public.bank_statement_lines l WHERE reconciliation_id=rec.id;
 SELECT coalesce(sum(l.debit-l.credit),0),coalesce(jsonb_agg(jsonb_build_object('gl_line_id',l.id,
  'amount',l.debit-l.credit,'entry_date',j.entry_date,'reference_type',j.reference_type,'reference_id',j.reference_id,
  'reason',trim(t->>'reason')) ORDER BY l.id),'[]') INTO transit_total,transit_rows
 FROM jsonb_array_elements(all_transit) t JOIN public.journal_entry_lines l ON l.id=(t->>'gl_line_id')::uuid
 JOIN public.journal_entries j ON j.id=l.journal_entry_id;
 IF rec.opening_balance+bank_total<>rec.closing_balance OR gl_close-rec.closing_balance<>transit_total-late_total THEN
  RAISE EXCEPTION 'closing_balance_unexplained' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id),'[]') INTO match_rows
 FROM public.bank_reconciliation_matches m WHERE reconciliation_id=rec.id;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]') INTO gl_rows FROM (
  SELECT l.*,j.entry_date,j.entry_number,j.reference_type,j.reference_id,
   j.entry_date NOT BETWEEN rec.period_start AND rec.period_end outside_period FROM public.journal_entry_lines l
  JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE l.id=ANY(scope_ids)) t;
 v_snapshot:=jsonb_build_object('captured_at',clock_timestamp(),'account_id',rec.account_id,'period_start',rec.period_start,
  'period_end',rec.period_end,'currency',rec.currency,'bank_opening',rec.opening_balance,'bank_closing',rec.closing_balance,
  'gl_opening',gl_open,'gl_closing',gl_close,'carry_open',carry_open,'early_total',early_total,'late_total',late_total,
  'gl_balance_sha256',gl_hash,'bank_lines',bank_rows,'gl_lines',gl_rows,'matches',match_rows,'transit',transit_rows,
  'imports',(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id),'[]') FROM public.bank_statement_imports i WHERE reconciliation_id=rec.id));
 INSERT INTO public.bank_reconciliation_transit(reconciliation_id,gl_line_id,reason)
 SELECT rec.id,(t->>'gl_line_id')::uuid,trim(t->>'reason') FROM jsonb_array_elements(all_transit) t;
 UPDATE public.bank_reconciliations SET status='finalized',finalized_by=actor,finalized_at=now(),snapshot=v_snapshot,
  snapshot_sha256=encode(extensions.digest(v_snapshot::text,'sha256'),'hex') WHERE id=rec.id;
 result:=jsonb_build_object('ok',true,'reconciliation_id',rec.id,'status','finalized','transit_count',cardinality(transit_ids),
  'auto_transit_count',cardinality(auto_ids),'transit_total',transit_total,'late_total',late_total,'early_total',early_total,
  'snapshot_sha256',encode(extensions.digest(v_snapshot::text,'sha256'),'hex'));
 PERFORM public._bank_audit(actor,'accounting.bank.finalized',rec.id,result||jsonb_build_object('transit',transit_rows));
 RETURN public._bank_remember(p_idempotency_key,'finalize',actor,payload,result);
END $function$;

REVOKE ALL ON FUNCTION public.bank_reconciliation_detail_v3(uuid,bigint,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bank_reconciliation_match_v3(uuid,uuid[],uuid[],uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bank_reconciliation_finalize_v4(uuid,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bank_reconciliation_detail_v3(uuid,bigint,uuid,integer,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_reconciliation_match_v3(uuid,uuid[],uuid[],uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_reconciliation_finalize_v4(uuid,jsonb,uuid) TO authenticated;
DROP FUNCTION public.bank_reconciliation_detail_v2(uuid,bigint,uuid,integer);
DROP FUNCTION public.bank_reconciliation_match_v2(uuid,uuid[],uuid[],uuid);
DROP FUNCTION public.bank_reconciliation_finalize_v3(uuid,jsonb,uuid);
