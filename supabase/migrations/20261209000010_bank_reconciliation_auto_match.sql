-- Rapprochement bancaire : contrepartie des écritures et suggestions élargies.
--
-- _bank_gl_counterparty_v1 : nom du client, du fournisseur ou du bénéficiaire
--   d'une écriture, résolu depuis sa source (paiement fournisseur, dépense,
--   règlement B2B, avance client, vente, encaissement d'un impayé caisse).
--   NULL quand la source ne porte aucun tiers (écriture manuelle).
-- detail_v4      : detail_v3 + `counterparty` et `counterparty_kind` sur chaque
--   ligne du grand livre d'un relevé en brouillon. Un relevé figé sert son
--   instantané tel quel : il ne porte pas ces champs.
-- suggestions_v2 : les règles des rapprochements conformes d'ADR-061, bornées
--   à ce relevé — même montant exact, candidat unique des deux côtés :
--   même jour ; date décalée de 5 jours au plus ; un virement qui règle
--   plusieurs paiements du même fournisseur (3 jours au plus). Une écriture
--   n'apparaît que dans une suggestion, et un groupe ne sert qu'une ligne.
--   Rien n'est relié par le serveur : chaque liaison reste un appel à
--   bank_reconciliation_match, déclenché par l'utilisateur (ADR-061).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE FUNCTION public._bank_gl_counterparty_v1(p_reference_type text, p_reference_id uuid)
 RETURNS TABLE(name text, kind text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT t.n, t.k FROM (
  SELECT s.name::text n, 'supplier'::text k, 1 o FROM public.purchase_payments pp
   JOIN public.purchase_orders po ON po.id=pp.purchase_order_id JOIN public.suppliers s ON s.id=po.supplier_id
   WHERE p_reference_type='purchase_payment' AND pp.id=p_reference_id
  UNION ALL
  SELECT nullif(btrim(e.vendor_name),''), 'payee', 2 FROM public.expenses e
   WHERE p_reference_type IN ('expense','expense_payment') AND e.id=p_reference_id
  UNION ALL
  SELECT coalesce(nullif(btrim(c.b2b_company_name),''),c.name), 'customer', 3 FROM public.b2b_payments bp
   JOIN public.customers c ON c.id=bp.customer_id
   WHERE p_reference_type IN ('b2b_payment','customer_advance_receipt') AND bp.id=p_reference_id
  UNION ALL
  SELECT coalesce(nullif(btrim(c.b2b_company_name),''),c.name), 'customer', 4 FROM public.orders o
   JOIN public.customers c ON c.id=o.customer_id
   WHERE p_reference_type='sale' AND o.id=p_reference_id
  UNION ALL
  SELECT coalesce(nullif(btrim(c.b2b_company_name),''),c.name), 'customer', 5 FROM public.order_payments op
   JOIN public.orders o ON o.id=op.order_id JOIN public.customers c ON c.id=o.customer_id
   WHERE p_reference_type='pos_outstanding_payment' AND op.id=p_reference_id
 ) t WHERE t.n IS NOT NULL ORDER BY t.o LIMIT 1;
$function$;

CREATE FUNCTION public.bank_reconciliation_detail_v4(p_reconciliation_id uuid, p_bank_after bigint DEFAULT 0, p_gl_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50, p_outside_days integer DEFAULT 0)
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
   (j.entry_date NOT BETWEEN rec.period_start AND rec.period_end AND NOT k.carried) outside_period,
   cp.name counterparty,cp.kind counterparty_kind
  FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
  LEFT JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=l.id
  LEFT JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
  LEFT JOIN public.bank_reconciliation_transit tr ON tr.gl_line_id=l.id AND tr.reconciliation_id=rec.id
  CROSS JOIN LATERAL (SELECT j.entry_date<rec.period_start AND EXISTS(SELECT 1 FROM public.bank_reconciliation_transit t
    JOIN public.bank_reconciliations prior ON prior.id=t.reconciliation_id
    WHERE t.gl_line_id=l.id AND prior.account_id=rec.account_id AND prior.status='finalized' AND prior.period_end<rec.period_start) carried) k
  LEFT JOIN LATERAL public._bank_gl_counterparty_v1(j.reference_type,j.reference_id) cp ON true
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

CREATE FUNCTION public.bank_reconciliation_suggestions_v2(p_reconciliation_id uuid, p_after bigint DEFAULT 0, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE actor uuid:=public._bank_actor('accounting.bank.read');rec public.bank_reconciliations;items jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_after IS NULL OR p_after<0 THEN
  RAISE EXCEPTION 'invalid_page_size' USING ERRCODE='22023'; END IF;
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=p_reconciliation_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'reconciliation_not_found' USING ERRCODE='P0002'; END IF;
 WITH b AS (
  SELECT l.id,l.ordinal,l.transaction_date d,l.amount,l.description FROM public.bank_statement_lines l
  WHERE l.reconciliation_id=rec.id
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_bank_claims c WHERE c.bank_line_id=l.id)
 ),g AS (
  SELECT l.id,j.entry_date d,l.debit-l.credit amt,j.entry_number,
   CASE WHEN j.reference_type='purchase_payment' THEN coalesce(pp.payment_group_id::text,po.supplier_id::text||j.entry_date) END grp,
   coalesce(cp.name,nullif(btrim(l.description),''),j.description) who
  FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
  LEFT JOIN public.purchase_payments pp ON j.reference_type='purchase_payment' AND pp.id=j.reference_id
  LEFT JOIN public.purchase_orders po ON po.id=pp.purchase_order_id
  LEFT JOIN LATERAL public._bank_gl_counterparty_v1(j.reference_type,j.reference_id) cp ON true
  WHERE l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c WHERE c.gl_line_id=l.id)
   AND j.entry_date BETWEEN rec.period_start-10 AND rec.period_end+10
 ),one AS (
  SELECT b.id bid,g.id gid,g.who,g.entry_number,abs(b.d-g.d) gap,
   count(*) OVER(PARTITION BY b.id) nb,count(*) OVER(PARTITION BY g.id) ng
  FROM b JOIN g ON g.amt=b.amount AND abs(b.d-g.d)<=5
 ),grp AS (
  SELECT grp,max(d) d,sum(amt) amt,count(*) n,min(who) who,array_agg(id ORDER BY id) ids,
   string_agg(entry_number,', ' ORDER BY entry_number) jes
  FROM g WHERE grp IS NOT NULL GROUP BY grp HAVING count(*)>=2
 ),many AS (
  SELECT b.id bid,x.grp,x.ids,x.n,x.who,x.jes,count(*) OVER(PARTITION BY b.id) nb,count(*) OVER(PARTITION BY x.grp) ngrp
  FROM b JOIN grp x ON x.amt=b.amount AND abs(b.d-x.d)<=3
 ),sel AS (
  SELECT b.*,ARRAY[o.gid] gl_ids,o.who||' ('||o.entry_number||')' label,
   CASE WHEN o.gap=0 THEN 'exact' ELSE 'date_shift' END rule
  FROM b JOIN one o ON o.bid=b.id AND o.nb=1 AND o.ng=1
  UNION ALL
  SELECT b.*,m.ids,m.who||' ('||m.n||' payments: '||m.jes||')','grouped'
  FROM b JOIN many m ON m.bid=b.id AND m.nb=1 AND m.ngrp=1
  WHERE NOT EXISTS(SELECT 1 FROM one o WHERE o.bid=b.id)
   AND NOT EXISTS(SELECT 1 FROM one o WHERE o.nb=1 AND o.ng=1 AND o.gid=ANY(m.ids))
 ),paged AS (
  SELECT s.id bank_line_id,s.ordinal bank_ordinal,s.d bank_date,s.amount bank_amount,s.description bank_description,
   to_jsonb(s.gl_ids) gl_line_ids,s.label,s.rule
  FROM sel s WHERE s.ordinal>p_after ORDER BY s.ordinal LIMIT p_limit
 ) SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.bank_ordinal),'[]') INTO items FROM paged p;
 PERFORM public._bank_audit(actor,'accounting.bank.suggestions_read',rec.id);
 RETURN jsonb_build_object('items',items,'next_after',CASE WHEN jsonb_array_length(items)=p_limit THEN items->-1->'bank_ordinal' END);
END $function$;

REVOKE ALL ON FUNCTION public._bank_gl_counterparty_v1(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bank_reconciliation_detail_v4(uuid,bigint,uuid,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bank_reconciliation_suggestions_v2(uuid,bigint,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bank_reconciliation_detail_v4(uuid,bigint,uuid,integer,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_reconciliation_suggestions_v2(uuid,bigint,integer) TO authenticated;
DROP FUNCTION public.bank_reconciliation_detail_v3(uuid,bigint,uuid,integer,integer);
DROP FUNCTION public.bank_reconciliation_suggestions_v1(uuid,bigint,integer);
