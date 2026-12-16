-- ADR-075 : vente non saisie en caisse, reconnue au rapprochement d'un versement.
--
-- Avant : un versement carte / QRIS supérieur aux ventes enregistrées ne pouvait
-- pas être rapproché (frais négatif refusé, `settlement_net_mismatch`).
--
-- 1. bank_reconciliation_entries.unrecorded_sale_amount : montant déclaré,
--    réservé au type `settlement`.
-- 2. bank_reconciliation_post_v9 : copie du corps live de la v8 (md5
--    8d64079328974c83509e226ef3f62643, vérifié en dev le 2026-12-16), plus le
--    paramètre p_unrecorded_sale. Le règlement vérifie
--    banque = ventes saisies + vente non saisie − frais, et crédite la vente non
--    saisie en 4100 (hors PB1) et 2110 (PB1 inclus au taux courant, arrondi à
--    100 IDR comme en caisse). Aucune commande ni mouvement de stock n'est créé.
-- 3. La v8 est retirée.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

ALTER TABLE public.bank_reconciliation_entries
 ADD COLUMN unrecorded_sale_amount numeric NOT NULL DEFAULT 0,
 ADD CONSTRAINT bank_reconciliation_entries_unrecorded_sale_check CHECK (
  unrecorded_sale_amount>=0 AND unrecorded_sale_amount=round(unrecorded_sale_amount,2)
  AND (unrecorded_sale_amount=0 OR kind='settlement'));

CREATE FUNCTION public.bank_reconciliation_post_v9(p_reconciliation_id uuid, p_bank_line_ids uuid[], p_clearing_line_ids uuid[], p_counter_account_id uuid, p_fee_amount numeric, p_entry_date date, p_description text, p_manager_pin text, p_idempotency_key uuid, p_kind text DEFAULT 'settlement'::text, p_bank_gl_line_ids uuid[] DEFAULT '{}'::uuid[], p_unrecorded_sale numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
 actor uuid:=public._bank_actor('accounting.bank.settle');rec public.bank_reconciliations;
 payload jsonb:=jsonb_build_object('reconciliation_id',p_reconciliation_id,'bank_line_ids',p_bank_line_ids,
  'clearing_line_ids',p_clearing_line_ids,'counter_account_id',p_counter_account_id,'fee_amount',p_fee_amount,
  'entry_date',p_entry_date,'description',p_description,'kind',p_kind,'bank_gl_line_ids',p_bank_gl_line_ids,
  'unrecorded_sale',p_unrecorded_sale);
 replay jsonb;result jsonb;je_result jsonb;lines jsonb:='[]';bank_sum numeric;clearing_sum numeric;fee numeric;
 bank_entry_amount numeric;bank_source_sum numeric;matched_gl_ids uuid[];
 cnt integer;line record;entry_id uuid:=gen_random_uuid();je_id uuid;bank_gl_id uuid;match_result jsonb;
 rounding_account uuid;
 unrecorded numeric;unrecorded_tax numeric;pb1_rate numeric;revenue_account uuid;tax_account uuid;
BEGIN
 replay:=public._bank_replay(p_idempotency_key,'post',actor,payload);
 IF replay IS NOT NULL THEN RETURN replay; END IF;
 -- Le créateur existant exige aussi son droit dédié ; aucun élargissement implicite.
 IF NOT public.has_permission(auth.uid(),'accounting.je.create_manual') THEN
  RAISE EXCEPTION 'manual_je_permission_required' USING ERRCODE='42501'; END IF;
 PERFORM public._bank_actor('accounting.bank.manage');
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=p_reconciliation_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'reconciliation_not_found' USING ERRCODE='P0002'; END IF;
 -- Profil déjà verrouillé par _bank_actor ; alignement avec les clôtures fiscales.
 PERFORM 1 FROM public.fiscal_periods WHERE p_entry_date BETWEEN period_start AND period_end
  ORDER BY period_start,id FOR SHARE;
 PERFORM pg_advisory_xact_lock(hashtextextended('bank-account:'||rec.account_id::text,0));
 SELECT * INTO rec FROM public.bank_reconciliations WHERE id=rec.id FOR UPDATE;
 IF rec.status<>'draft' THEN RAISE EXCEPTION 'reconciliation_finalized' USING ERRCODE='22023'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('settlement','fee','interest','net_fee','rounding') OR p_entry_date IS NULL OR
  p_entry_date NOT BETWEEN rec.period_start AND rec.period_end OR
  coalesce(length(trim(p_description)),0) NOT BETWEEN 3 AND 1000 THEN
  RAISE EXCEPTION 'invalid_bank_posting' USING ERRCODE='22023'; END IF;
 fee:=public._bank_money(to_jsonb(p_fee_amount));
 IF fee<0 THEN RAISE EXCEPTION 'negative_actual_fee' USING ERRCODE='22023'; END IF;
 -- v9 (ADR-075) : vente encaissée par la banque mais absente de la caisse.
 unrecorded:=public._bank_money(to_jsonb(coalesce(p_unrecorded_sale,0)));
 IF unrecorded<0 THEN RAISE EXCEPTION 'negative_unrecorded_sale' USING ERRCODE='22023'; END IF;
 IF unrecorded>0 AND p_kind<>'settlement' THEN
  RAISE EXCEPTION 'unrecorded_sale_settlement_only' USING ERRCODE='22023'; END IF;
 IF coalesce(cardinality(p_bank_line_ids),0) NOT BETWEEN 1 AND 1000 OR
  cardinality(p_bank_line_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_bank_line_ids) x) OR
  p_clearing_line_ids IS NULL OR cardinality(p_clearing_line_ids)>1000 OR
  cardinality(p_clearing_line_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_clearing_line_ids) x) THEN
  RAISE EXCEPTION 'unique_posting_lines_required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.accounts WHERE id=rec.account_id AND code IN ('1112','1113')
  AND is_active AND is_postable AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'eligible_bank_account_required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.bank_statement_lines l WHERE l.id=ANY(p_bank_line_ids) ORDER BY l.id FOR UPDATE;
 SELECT count(*),sum(l.amount) INTO cnt,bank_sum FROM public.bank_statement_lines l
 WHERE l.id=ANY(p_bank_line_ids) AND l.reconciliation_id=rec.id;
 IF cnt<>cardinality(p_bank_line_ids) OR bank_sum=0 OR
  EXISTS(SELECT 1 FROM public.bank_reconciliation_bank_claims WHERE bank_line_id=ANY(p_bank_line_ids)) OR
  EXISTS(SELECT 1 FROM public.bank_reconciliation_entry_bank_claims WHERE bank_line_id=ANY(p_bank_line_ids)) THEN
  RAISE EXCEPTION 'bank_line_unavailable_for_posting' USING ERRCODE='22023'; END IF;
 bank_entry_amount:=bank_sum;
 IF p_bank_gl_line_ids IS NULL OR cardinality(p_bank_gl_line_ids)>1000 OR
  cardinality(p_bank_gl_line_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_bank_gl_line_ids) x) OR
  (p_kind NOT IN ('net_fee','rounding') AND cardinality(p_bank_gl_line_ids)<>0) THEN
  RAISE EXCEPTION 'unique_bank_gl_sources_required' USING ERRCODE='22023'; END IF;
 IF p_kind IN ('net_fee','rounding') THEN
  -- v6 : encaissement net de frais OU virement sortant majoré de ses frais.
  -- v7 : 'rounding' — même sources, écart d'arrondi dans un sens ou dans
  -- l'autre (la banque paie en rupiah entières).
  IF cardinality(p_bank_gl_line_ids)=0 OR cardinality(p_clearing_line_ids)<>0
   OR (p_kind='net_fee' AND fee<=0) THEN
   RAISE EXCEPTION 'net_fee_sources_required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.journal_entries j WHERE j.id IN
   (SELECT journal_entry_id FROM public.journal_entry_lines WHERE id=ANY(p_bank_gl_line_ids)) ORDER BY j.id FOR UPDATE;
  PERFORM 1 FROM public.journal_entry_lines l WHERE l.id=ANY(p_bank_gl_line_ids) ORDER BY l.id FOR UPDATE;
  -- v8 (ADR-053) : la date de la ligne source ne borne plus le choix.
  SELECT count(*),sum(l.debit-l.credit) INTO cnt,bank_source_sum FROM public.journal_entry_lines l
  JOIN public.journal_entries j ON j.id=l.journal_entry_id WHERE l.id=ANY(p_bank_gl_line_ids)
   AND l.account_id=rec.account_id AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id)
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_entries e WHERE e.journal_entry_id=j.id);
  IF cnt<>cardinality(p_bank_gl_line_ids) OR
   EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims WHERE gl_line_id=ANY(p_bank_gl_line_ids)) OR
   EXISTS(SELECT 1 FROM public.bank_reconciliation_net_fee_claims WHERE gl_line_id=ANY(p_bank_gl_line_ids)) THEN
   RAISE EXCEPTION 'net_fee_gl_source_unavailable' USING ERRCODE='22023'; END IF;
  -- Un frais ne change jamais le sens du mouvement : un encaissement reste un
  -- encaissement, un virement sortant reste une sortie.
  IF bank_source_sum IS NULL OR sign(bank_sum)<>sign(bank_source_sum) THEN
   RAISE EXCEPTION 'net_fee_sign_mismatch' USING ERRCODE='22023'; END IF;
  IF p_kind='net_fee' THEN
   IF bank_sum<>bank_source_sum-fee THEN RAISE EXCEPTION 'net_fee_amount_mismatch' USING ERRCODE='22023'; END IF;
   bank_entry_amount:=-fee;
  ELSE
   -- L'écart signé est porté au compte bancaire ; sa valeur absolue est
   -- l'arrondi enregistré (fee_amount reste positif, contrainte de table).
   -- v8 (ADR-054) : jusqu'à 2 000 IDR inclus.
   bank_entry_amount:=bank_sum-bank_source_sum;
   IF bank_entry_amount=0 OR abs(bank_entry_amount)>2000 OR fee<>abs(bank_entry_amount) THEN
    RAISE EXCEPTION 'rounding_amount_mismatch' USING ERRCODE='22023'; END IF;
  END IF;
 ELSIF p_kind='settlement' THEN
  IF cardinality(p_clearing_line_ids)=0 THEN RAISE EXCEPTION 'clearing_lines_required' USING ERRCODE='22023'; END IF;
  -- Verrous déterministes entre deux banques et les remboursements négatifs.
  PERFORM 1 FROM public.journal_entries j WHERE j.id IN
   (SELECT journal_entry_id FROM public.journal_entry_lines WHERE id=ANY(p_clearing_line_ids)) ORDER BY j.id FOR UPDATE;
  PERFORM 1 FROM public.journal_entry_lines l WHERE l.id=ANY(p_clearing_line_ids) ORDER BY l.id FOR UPDATE;
  PERFORM 1 FROM public.accounts a WHERE a.id IN
   (SELECT account_id FROM public.journal_entry_lines WHERE id=ANY(p_clearing_line_ids)) ORDER BY a.id FOR SHARE;
  SELECT count(*),sum(l.debit-l.credit) INTO cnt,clearing_sum FROM public.journal_entry_lines l
  JOIN public.journal_entries j ON j.id=l.journal_entry_id JOIN public.accounts a ON a.id=l.account_id
  WHERE l.id=ANY(p_clearing_line_ids) AND a.code IN ('1115','1116') AND a.is_active AND a.is_postable
   AND a.deleted_at IS NULL AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND j.entry_date<=p_entry_date
   AND j.reference_type IN ('sale','sale_void','sale_refund','pos_outstanding_payment','b2b_payment');
  IF cnt<>cardinality(p_clearing_line_ids) OR
   EXISTS(SELECT 1 FROM public.bank_reconciliation_clearing_claims WHERE gl_line_id=ANY(p_clearing_line_ids)) THEN
   RAISE EXCEPTION 'clearing_line_unavailable' USING ERRCODE='22023'; END IF;
  IF bank_sum<>clearing_sum+unrecorded-fee THEN RAISE EXCEPTION 'settlement_net_mismatch' USING ERRCODE='22023'; END IF;
  -- La vente non saisie ne dépasse jamais l'encaissement lui-même.
  IF unrecorded>0 AND (bank_sum<=0 OR unrecorded>bank_sum) THEN
   RAISE EXCEPTION 'unrecorded_sale_amount_invalid' USING ERRCODE='22023'; END IF;
  FOR line IN SELECT l.account_id,sum(l.debit-l.credit) amount FROM public.journal_entry_lines l
   WHERE l.id=ANY(p_clearing_line_ids) GROUP BY l.account_id ORDER BY l.account_id LOOP
   IF line.amount<>0 THEN
    lines:=lines||jsonb_build_array(jsonb_build_object('account_id',line.account_id,
     'debit',greatest(-line.amount,0),'credit',greatest(line.amount,0),'description',p_description));
   END IF;
  END LOOP;
  IF unrecorded>0 THEN
   -- Comptes imposés, jamais choisis : ceux des ventes de caisse.
   SELECT id INTO revenue_account FROM public.accounts WHERE code='4100' AND is_active AND is_postable
    AND deleted_at IS NULL FOR SHARE;
   SELECT id INTO tax_account FROM public.accounts WHERE code='2110' AND is_active AND is_postable
    AND deleted_at IS NULL FOR SHARE;
   pb1_rate:=public.current_pb1_rate();
   IF revenue_account IS NULL OR tax_account IS NULL OR pb1_rate IS NULL OR pb1_rate<0 THEN
    RAISE EXCEPTION 'unrecorded_sale_accounts_required' USING ERRCODE='22023'; END IF;
   -- Le montant encaissé est TTC : PB1 inclus, arrondi comme en caisse.
   unrecorded_tax:=least(public.round_idr(unrecorded*pb1_rate/(1+pb1_rate)),unrecorded);
   lines:=lines||jsonb_build_array(jsonb_build_object('account_id',revenue_account,
    'debit',0,'credit',unrecorded-unrecorded_tax,'description',p_description));
   IF unrecorded_tax>0 THEN
    lines:=lines||jsonb_build_array(jsonb_build_object('account_id',tax_account,
     'debit',0,'credit',unrecorded_tax,'description',p_description));
   END IF;
  END IF;
 ELSE
  IF cardinality(p_clearing_line_ids)<>0 OR fee<>0 OR
   (p_kind='fee' AND bank_sum>=0) OR (p_kind='interest' AND bank_sum<=0) THEN
   RAISE EXCEPTION 'invalid_adjustment_direction' USING ERRCODE='22023'; END IF;
 END IF;
 IF p_kind='rounding' THEN
  -- Contrepartie imposée : le compte d'arrondi, jamais un compte choisi.
  SELECT id INTO rounding_account FROM public.accounts WHERE code='4960' AND is_active AND is_postable
   AND deleted_at IS NULL FOR SHARE;
  IF rounding_account IS NULL OR (p_counter_account_id IS NOT NULL AND p_counter_account_id<>rounding_account) THEN
   RAISE EXCEPTION 'rounding_account_required' USING ERRCODE='22023'; END IF;
  lines:=lines||jsonb_build_array(jsonb_build_object('account_id',rounding_account,
   'debit',greatest(-bank_entry_amount,0),'credit',greatest(bank_entry_amount,0),'description',p_description));
 ELSIF p_kind<>'settlement' OR fee>0 THEN
  PERFORM 1 FROM public.accounts WHERE id=p_counter_account_id AND is_active AND is_postable AND deleted_at IS NULL
   AND account_class=CASE WHEN p_kind='interest' THEN 4 ELSE 6 END FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'explicit_counter_account_required' USING ERRCODE='22023'; END IF;
  lines:=lines||jsonb_build_array(jsonb_build_object('account_id',p_counter_account_id,
   'debit',CASE WHEN p_kind='interest' THEN 0 WHEN p_kind='fee' THEN -bank_sum ELSE fee END,
   'credit',CASE WHEN p_kind='interest' THEN bank_sum ELSE 0 END,'description',p_description));
 END IF;
 lines:=lines||jsonb_build_array(jsonb_build_object('account_id',rec.account_id,
  'debit',greatest(bank_entry_amount,0),'credit',greatest(-bank_entry_amount,0),'description',p_description));
 -- Le refus JSON laisse commiter le compteur de PIN. Aucun claim ni JE avant cet appel.
 je_result:=public.create_manual_je_v2(p_description,p_entry_date,lines,p_manager_pin);
 IF je_result->>'ok'='false' THEN RETURN je_result; END IF;
 je_id:=(je_result->>'je_id')::uuid;
 SELECT l.id INTO STRICT bank_gl_id FROM public.journal_entry_lines l
  WHERE l.journal_entry_id=je_id AND l.account_id=rec.account_id;
 INSERT INTO public.bank_reconciliation_entries(id,reconciliation_id,kind,bank_line_ids,clearing_line_ids,
  journal_entry_id,bank_gl_line_id,fee_amount,created_by,bank_gl_source_ids,unrecorded_sale_amount)
 VALUES(entry_id,rec.id,p_kind,p_bank_line_ids,p_clearing_line_ids,je_id,bank_gl_id,fee,actor,p_bank_gl_line_ids,unrecorded);
 INSERT INTO public.bank_reconciliation_clearing_claims SELECT x,entry_id FROM unnest(p_clearing_line_ids) x;
 INSERT INTO public.bank_reconciliation_entry_bank_claims SELECT x,entry_id FROM unnest(p_bank_line_ids) x;
 INSERT INTO public.bank_reconciliation_net_fee_claims SELECT x,entry_id FROM unnest(p_bank_gl_line_ids) x;
 -- Même transaction : émission du journal, claims clearing et liaison bancaire.
 matched_gl_ids:=p_bank_gl_line_ids||ARRAY[bank_gl_id];
 match_result:=public.bank_reconciliation_match_v3(rec.id,p_bank_line_ids,matched_gl_ids,entry_id);
 result:=jsonb_build_object('ok',true,'entry_id',entry_id,'je_id',je_id,'bank_gl_line_id',bank_gl_id,
  'match_id',match_result->'match_id','amount',bank_sum,'actual_fee',fee,
  'unrecorded_sale',unrecorded,'unrecorded_sale_tax',coalesce(unrecorded_tax,0));
 PERFORM public._bank_audit(actor,'accounting.bank.posted',rec.id,payload||result);
 RETURN public._bank_remember(p_idempotency_key,'post',actor,payload,result);
END $function$;

DROP FUNCTION public.bank_reconciliation_post_v8(uuid, uuid[], uuid[], uuid, numeric, date, text, text, uuid, text, uuid[]);
REVOKE ALL ON FUNCTION public.bank_reconciliation_post_v9(uuid, uuid[], uuid[], uuid, numeric, date, text, text, uuid, text, uuid[], numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bank_reconciliation_post_v9(uuid, uuid[], uuid[], uuid, numeric, date, text, text, uuid, text, uuid[], numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.bank_reconciliation_post_v9(uuid, uuid[], uuid[], uuid, numeric, date, text, text, uuid, text, uuid[], numeric) TO authenticated, service_role;
