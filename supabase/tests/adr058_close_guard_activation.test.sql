-- pgtap:exclusive
-- (écrit des lignes partagées : products, business_config, pos_sessions ; à lancer seul)
--
-- ADR-058, lot L1b — garde de clôture du dernier shift, geste d'activation,
-- approbation sans refus de vitrine et ajustement réservé au propriétaire
-- (spécification 058x sections 6.2, 6.8, 8, 10 et 11).
--
-- Les shifts ouverts de la base dev sont fermés dans la transaction pour que
-- les shifts de fixture soient les seuls, et les produits de vitrine existants
-- passent en `excluded` pour que l'amorçage ne porte que sur la fixture. Une
-- sonde exécute une commande dans une sous-transaction toujours annulée et
-- rend `ok` ou `SQLSTATE:message` (sa variante rend aussi le DETAIL).
-- Tout disparaît avec le ROLLBACK.
BEGIN;
\ir helpers/pin_session.sql
SELECT no_plan();

CREATE TEMP TABLE _a AS SELECT gen_random_uuid() oa, gen_random_uuid() op, gen_random_uuid() ca, gen_random_uuid() cp,
  gen_random_uuid() t1, gen_random_uuid() t2, gen_random_uuid() sa, gen_random_uuid() sb, gen_random_uuid() pg,
  gen_random_uuid() pg2, gen_random_uuid() pg3, gen_random_uuid() pg4,
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) cat;
INSERT INTO auth.users(id,email) SELECT oa, oa||'@adr058-close.invalid' FROM _a UNION ALL SELECT ca, ca||'@adr058-close.invalid' FROM _a;
INSERT INTO user_profiles(id,auth_user_id,employee_code,full_name,pin_hash,role_code,is_active)
SELECT op, oa, 'A58G-O-'||left(op::text,8), 'adr058 close owner', extensions.crypt('246810',extensions.gen_salt('bf')), 'SUPER_ADMIN', true FROM _a UNION ALL
SELECT cp, ca, 'A58G-C-'||left(cp::text,8), 'adr058 close cashier', 'invalid-test-hash', 'CASHIER', true FROM _a;
INSERT INTO user_permission_overrides(user_profile_id,permission_code,is_granted,reason)
SELECT cp, code, true, 'adr058 close fixture' FROM _a, (VALUES ('display.count'),('display.read'),('shift.close'),('pos.session.close_other'),('display.manage')) v(code)
ON CONFLICT(user_profile_id,permission_code) DO UPDATE SET is_granted=true, expires_at=NULL;
INSERT INTO lan_devices(id,code,name,device_type,is_active)
SELECT t1,'A58G-'||left(t1::text,8),'adr058 terminal 1','pos',true FROM _a UNION ALL
SELECT t2,'A58G-'||left(t2::text,8),'adr058 terminal 2','pos',true FROM _a;

CREATE FUNCTION pg_temp.as_owner() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',(SELECT oa FROM _a)::text,true),
         set_config('request.jwt.claims',jsonb_build_object('sub',(SELECT oa FROM _a),'role','authenticated')::text,true);
END $f$;
CREATE FUNCTION pg_temp.as_cashier() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM pg_temp.authenticate_pin((SELECT ca FROM _a));
END $f$;
CREATE FUNCTION pg_temp.probe(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'probe_rollback' USING ERRCODE='P0999';
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLSTATE='P0999' THEN 'ok' ELSE SQLSTATE||':'||SQLERRM END;
  END;
  RETURN r;
END $f$;
CREATE FUNCTION pg_temp.probe_detail(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text; d text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'probe_rollback' USING ERRCODE='P0999';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS d = PG_EXCEPTION_DETAIL;
    r := CASE WHEN SQLSTATE='P0999' THEN 'ok' ELSE SQLSTATE||':'||SQLERRM||' | '||COALESCE(d,'') END;
  END;
  RETURN r;
END $f$;
CREATE FUNCTION pg_temp.v3_qty(p uuid) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT e FROM jsonb_array_elements(public.get_operational_products_v3()) e WHERE (e->>'id')::uuid=p
$f$;
CREATE FUNCTION pg_temp.close_sql(p_session uuid) RETURNS text LANGUAGE sql AS $f$
  SELECT format('SELECT public.close_shift_v16(%L::uuid, 0)', p_session)
$f$;
CREATE FUNCTION pg_temp.status(p_session uuid) RETURNS text LANGUAGE sql AS $f$
  SELECT status::text FROM pos_sessions WHERE id=p_session
$f$;

-- Un seul produit de vitrine dû : pg. pg2 (solde 6) et pg3 (solde 0) restent
-- hors du comptage d'amorçage ; pg4 y est, avec pg.
UPDATE products SET display_count_mode='excluded' WHERE is_display_item AND display_count_mode<>'excluded';
INSERT INTO products(id,sku,name,category_id,retail_price,cost_price,current_stock,unit,track_inventory,is_active,
  is_display_item,display_day_end_rule,display_count_mode)
SELECT pg,'A58G-P-'||left(pg::text,8),'adr058 close piece',cat,10000,1000,100,'pcs',true,true,true,'keep'::display_day_end_rule,'required'::display_count_mode FROM _a UNION ALL
SELECT pg2,'A58G-2-'||left(pg2::text,8),'adr058 close uncounted',cat,10000,1000,100,'pcs',true,true,true,'keep','optional' FROM _a UNION ALL
SELECT pg3,'A58G-3-'||left(pg3::text,8),'adr058 close empty',cat,10000,1000,100,'pcs',true,true,true,'keep','optional' FROM _a UNION ALL
SELECT pg4,'A58G-4-'||left(pg4::text,8),'adr058 close second',cat,10000,1000,100,'pcs',true,true,true,'keep','optional' FROM _a;
INSERT INTO display_stock(product_id,quantity) SELECT x.id, x.q FROM _a,
  LATERAL (VALUES (pg,10),(pg2,6),(pg3,0),(pg4,5)) x(id,q)
ON CONFLICT(product_id) DO UPDATE SET quantity=EXCLUDED.quantity;

-- Shifts : les ouverts de la base sont fermés ; deux shifts de fixture du jour
-- (un par utilisateur : contrainte one_open_session_per_user).
UPDATE pos_sessions SET status='closed', closed_at=now() WHERE status='open';
-- ADR-063 : l'heure limite par défaut est 17 h. La fixture la met à minuit
-- pour que la garde joue quelle que soit l'heure du lancement ; la section H
-- l'éprouve à part.
SELECT is((SELECT display_count_close_cutoff FROM business_config LIMIT 1), '17:00'::time,
  'H0 ADR-063 : heure limite du comptage de vitrine à 17 h');
UPDATE business_config SET display_count_close_cutoff='00:00' WHERE id IS NOT NULL;
INSERT INTO pos_sessions(id,opened_by,opening_cash,status,terminal_id)
SELECT sa,cp,0,'open'::shift_status,t1 FROM _a UNION ALL SELECT sb,op,0,'open',t2 FROM _a;

-- ── Interrupteur éteint ───────────────────────────────────────────────────
SELECT pg_temp.as_cashier();
SELECT public.close_shift_v16((SELECT sa FROM _a), 0);
SELECT is(pg_temp.status((SELECT sa FROM _a)), 'closed', 'G1 un shift se ferme quand un autre reste ouvert');
SELECT is(pg_temp.probe(pg_temp.close_sql((SELECT sb FROM _a))), 'ok', 'G2 interrupteur éteint : le dernier shift se ferme sans comptage');
SELECT is((pg_temp.v3_qty(pg)->'display_stock'->>'quantity')::numeric, 10::numeric,
  'I1a interrupteur éteint : get_operational_products_v3 inchangée, quantité de vitrine rendue au caissier') FROM _a;

-- ── Activation ────────────────────────────────────────────────────────────
SELECT throws_ok($q$SELECT activate_display_count_v2(current_date-1)$q$, 'P0003', 'owner_required',
  'A1 le caissier n''active pas le comptage');
SELECT pg_temp.as_owner();
SELECT throws_ok($q$SELECT activate_display_count_v2(current_date-1)$q$, 'P0002', 'display_bootstrap_count_required',
  'A2 activation sans comptage ancien du jour : refus');
SELECT throws_ok($q$SELECT activate_display_count_v2(current_date-3)$q$, '22023', 'invalid_business_day',
  'A3 jour d''amorçage hors fenêtre : refus');
SELECT pg_temp.as_cashier();
SELECT ok((submit_display_day_closing_v2(current_date-1,
  jsonb_build_array(jsonb_build_object('product_id',pg,'remaining_qty',4,'waste_qty',0),
                    jsonb_build_object('product_id',pg4,'remaining_qty',2,'waste_qty',0)), gen_random_uuid())->>'closing_id') IS NOT NULL,
  'A4 interrupteur éteint : l''ancien comptage sert (veille)') FROM _a;
SELECT pg_temp.as_owner();
-- Amorçage incomplet : pg2 (solde 6) absent du comptage ; pg3 (solde 0) absent aussi, mais accepté.
CREATE TEMP TABLE _inc AS SELECT pg_temp.probe_detail('SELECT activate_display_count_v2(current_date-1)') r;
SELECT ok((SELECT r LIKE 'P0001:display_bootstrap_incomplete | %' FROM _inc),
  'A4b produit actif non exclu, absent du comptage, solde non nul : refus display_bootstrap_incomplete');
SELECT ok((SELECT r LIKE '%adr058 close uncounted ('||pg2::text||')%' AND r NOT LIKE '%'||pg3::text||'%'
   AND r NOT LIKE '%'||pg::text||'%' FROM _inc, _a),
  'A4c le DETAIL nomme le produit non compté à solde non nul, pas celui à solde nul ni les comptés');
SELECT is((SELECT display_count_blocks_close FROM business_config LIMIT 1), false, 'A4d refus : interrupteur toujours éteint');
UPDATE products SET display_count_mode='excluded' WHERE id=(SELECT pg2 FROM _a);
-- Amorçage périmé : une vente de vitrine après l'envoi du comptage D. Dans une
-- transaction, now() est figé : la révision 1 est vieillie de dix minutes
-- (garde d'immuabilité suspendue le temps du geste, transaction annulée) pour
-- qu'une vente réelle tombe entre elle et la correction du propriétaire.
ALTER TABLE public.display_day_closings DISABLE TRIGGER display_day_closings_immutable;
UPDATE display_day_closings SET recorded_at=now()-interval '10 minutes' WHERE business_day=current_date-1 AND revision=1;
ALTER TABLE public.display_day_closings ENABLE TRIGGER display_day_closings_immutable;
INSERT INTO display_movements(product_id,movement_type,quantity,reason,created_by,created_at)
SELECT pg,'sale',-1,'adr058 late sale',op,now()-interval '5 minutes' FROM _a;
CREATE TEMP TABLE _stale AS SELECT pg_temp.probe_detail('SELECT activate_display_count_v2(current_date-1)') r;
SELECT ok((SELECT r LIKE 'P0001:display_bootstrap_stale | %' FROM _stale),
  'A4e vente de vitrine postérieure au comptage : refus display_bootstrap_stale');
SELECT is(pg_temp.probe('SELECT activate_display_count_v2(current_date-1)'), 'P0001:display_bootstrap_stale',
  'A4e2 sans correction, le refus persiste (pas de blocage levé par un simple nouvel appel)');
-- Correction propriétaire du comptage D (révision 2, mêmes restes) : sa date
-- est postérieure à la vente, l'amorçage redevient à jour.
SELECT is((correct_display_day_count_v3((SELECT id FROM display_day_closings WHERE business_day=current_date-1 AND revision=1),
  jsonb_build_array(jsonb_build_object('product_id',pg,'remaining_qty',4),jsonb_build_object('product_id',pg4,'remaining_qty',2)),
  'Recount after the late sale', gen_random_uuid())->>'revision')::int, 2,
  'A4e3 correction propriétaire du comptage D : révision 2') FROM _a;
SELECT is(pg_temp.probe('SELECT activate_display_count_v2(current_date-1)'), 'ok',
  'A4e4 après la correction, l''activation passe : la date de la dernière révision fait foi');
SELECT ok((SELECT prosrc LIKE '%HINT=''Correct the day count (owner correction) after the last sale, then activate''%'
   FROM pg_proc WHERE oid='public.activate_display_count_v2(date)'::regprocedure),
  'A4e5 le HINT du refus périmé renvoie à la correction propriétaire');
SELECT ok(to_regprocedure('public.activate_display_count_v1(date)') IS NULL
   AND (SELECT prosrc LIKE '%display_count_blocks_close=true,updated_at=now() WHERE id=v_config_id;%'
     FROM pg_proc WHERE oid='public.activate_display_count_v2(date)'::regprocedure),
  'A4e6 v1 supprimée ; v2 vise la ligne de configuration (safeupdate refuse un UPDATE sans WHERE sous PostgREST)');
SELECT is(pg_temp.probe(format('INSERT INTO display_movements(product_id,movement_type,quantity,reason,created_by,created_at,reference_type) '
  ||'VALUES(%L,''sale'',-1,''adr058 late reserve sale'',%L,now()+interval ''1 minute'',''delight_reserve''); '
  ||'SELECT activate_display_count_v2(current_date-1)',
  (SELECT pg FROM _a),(SELECT op FROM _a))), 'ok',
  'A4f vente sur la réserve Delight postérieure : ne périme pas l''amorçage');
CREATE TEMP TABLE _act AS SELECT activate_display_count_v2(current_date-1) v;
SELECT ok((SELECT (v->>'active')::boolean AND (v->>'adjusted')::int=2 AND NOT (v->>'idempotent_replay')::boolean FROM _act),
  'A5 activation : deux produits amorcés, interrupteur allumé');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT pg FROM _a)), 4::numeric, 'A6 la vitrine prend le reste du dernier comptage');
SELECT ok((SELECT quantity FROM display_stock WHERE product_id=pg4)=2 AND (SELECT quantity FROM display_stock WHERE product_id=pg3)=0
   AND (SELECT quantity FROM display_stock WHERE product_id=pg2)=6, 'A6b second produit amorcé (2) ; non comptés intacts') FROM _a;
SELECT ok((SELECT quantity=-6 AND reason='amorçage ADR-058' AND created_by=(SELECT op FROM _a) FROM display_movements
   WHERE product_id=(SELECT pg FROM _a) AND movement_type='count_adjustment'), 'A7 amorçage tracé par un count_adjustment');
SELECT ok((SELECT display_count_blocks_close FROM business_config LIMIT 1), 'A8 interrupteur allumé');
SELECT is((activate_display_count_v2(current_date-1)->>'idempotent_replay')::boolean, true, 'A9 seconde activation : sans effet');
SELECT is((SELECT count(*) FROM display_movements WHERE product_id=(SELECT pg FROM _a) AND movement_type='count_adjustment'),
  1::bigint, 'A10 aucun second amorçage');
SELECT ok(EXISTS(SELECT 1 FROM audit_logs WHERE action='display.count_activated' AND actor_id=(SELECT op FROM _a)),
  'A11 activation auditée avec le profil du propriétaire');

-- ── Garde de clôture, interrupteur allumé ─────────────────────────────────
SELECT pg_temp.as_cashier();
SELECT ok((SELECT (e->'display_stock'->>'quantity') IS NULL AND (e->'display_stock') IS NOT NULL AND (e->>'is_sellable')::boolean
   FROM (SELECT pg_temp.v3_qty(pg) e FROM _a) x),
  'I1b interrupteur allumé : get_operational_products_v3 ne rend plus la quantité de vitrine au caissier');
SELECT ok(public.get_operational_products_v3() = public.get_operational_products_v4(),
  'I1c interrupteur allumé : v3 rend exactement la forme v4');
SELECT is(pg_temp.probe(pg_temp.close_sql(gen_random_uuid())), 'P0002:session_not_found',
  'G2b session inexistante, interrupteur allumé : erreur d''origine session_not_found');
SELECT is(pg_temp.probe(pg_temp.close_sql((SELECT sb FROM _a))), 'P0001:display_count_required',
  'G3 dernier shift sans comptage du jour : refus');
SELECT is(pg_temp.probe(format('INSERT INTO pos_sessions(opened_by,opening_cash,status) VALUES(%L,0,''open''); '
  ||'SELECT public.close_shift_v16(%L::uuid,0)', (SELECT cp FROM _a), (SELECT sb FROM _a))), 'ok',
  'G4 un autre shift ouvert, même sans terminal : la clôture passe');
SELECT is(pg_temp.probe(format('UPDATE pos_sessions SET status=''closed'',closed_at=now() WHERE id=%L; '
  ||'SELECT 1/((public.close_shift_v16(%L::uuid,0)->>''idempotent_replay'')::boolean::int)',
  (SELECT sb FROM _a), (SELECT sa FROM _a))), 'ok',
  'G5 rejeu d''un shift fermé : retour idempotent avant la garde');

-- ── ADR-063 : heure limite ────────────────────────────────────────────────
-- Heure limite à 23:59:59 : une clôture du jour même tombe avant (cas du shift
-- du midi) ; un shift ouvert deux jours plus tôt l'a dépassée.
UPDATE business_config SET display_count_close_cutoff='23:59:59' WHERE id IS NOT NULL;
SELECT is(pg_temp.probe(format('SELECT public.close_shift_v17(%L::uuid, 0)', (SELECT sb FROM _a))), 'ok',
  'H1 dernier shift fermé avant l''heure limite, sans comptage : la clôture passe');
-- sb est fermé dans la sonde : le shift inséré doit être le seul ouvert.
SELECT is(pg_temp.probe(format('UPDATE pos_sessions SET status=''closed'',closed_at=now() WHERE id=%4$L; '
  ||'INSERT INTO pos_sessions(id,opened_by,opening_cash,status,terminal_id,opened_at) '
  ||'VALUES(%1$L,%2$L,0,''open'',%3$L,now()-interval ''2 days''); SELECT public.close_shift_v17(%1$L::uuid,0)',
  gen_random_uuid(), (SELECT cp FROM _a), (SELECT t1 FROM _a), (SELECT sb FROM _a))), 'P0001:display_count_required',
  'H2 shift fermé un jour après son ouverture : l''heure limite est dépassée, refus');
SELECT is(pg_temp.probe(pg_temp.close_sql((SELECT sb FROM _a))), 'ok',
  'H3 relais close_shift_v16 (caisse installée) : même heure limite');
UPDATE business_config SET display_count_close_cutoff='00:00' WHERE id IS NOT NULL;
SELECT ok((submit_display_day_closing_v3(current_date,
  jsonb_build_array(jsonb_build_object('product_id',pg,'remaining_qty',3)), gen_random_uuid())->>'closing_id') IS NOT NULL,
  'G6 comptage du jour envoyé avec une pièce manquante') FROM _a;
SELECT is(pg_temp.probe(pg_temp.close_sql((SELECT sb FROM _a))), 'P0001:display_count_required',
  'G7 remarque due : la clôture reste refusée');
SELECT ok((submit_display_count_remarks_v1(current_date,
  jsonb_build_array(jsonb_build_object('product_id',pg,'waste_reason','damaged','note','Crushed in the tray')),
  gen_random_uuid())->>'complete')::boolean, 'G8 remarque enregistrée : comptage complet') FROM _a;
SELECT public.close_shift_v16((SELECT sb FROM _a), 0);
SELECT is(pg_temp.status((SELECT sb FROM _a)), 'closed', 'G9 comptage complet : le dernier shift se ferme');

-- ── Shift rouvert ─────────────────────────────────────────────────────────
SELECT pg_temp.as_owner();
SELECT is((undo_shift_close_v2((SELECT sb FROM _a), '246810', 'Recount requested')->>'ok'), 'true', 'G10 le propriétaire rouvre le shift');
SELECT pg_temp.as_cashier();
SELECT public.close_shift_v16((SELECT sb FROM _a), 0);
SELECT is(pg_temp.status((SELECT sb FROM _a)), 'closed', 'G11 shift rouvert : il se referme avec le comptage déjà envoyé');

-- ── Jour métier = date d'ouverture du shift ───────────────────────────────
CREATE FUNCTION pg_temp.past_shift_sql(p_age interval, p_fn text) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO pos_sessions(id,opened_by,opening_cash,status,terminal_id,opened_at) '
    ||'VALUES(%1$L,%2$L,0,''open'',%3$L,now()-%4$L::interval); SELECT public.%5$s(%1$L::uuid,0)',
    gen_random_uuid(), cp, t1, p_age, p_fn) FROM _a
$f$;
SELECT is(pg_temp.probe(pg_temp.past_shift_sql('1 day','close_shift_v16')), 'ok',
  'G12 shift ouvert la veille : le comptage de la veille vaut');
SELECT is(pg_temp.probe(pg_temp.past_shift_sql('2 days','close_shift_v16')), 'P0001:display_count_required',
  'G13 shift ouvert un jour sans comptage : refus');
SELECT is(pg_temp.probe(pg_temp.past_shift_sql('2 days','close_shift_v15')), 'P0001:display_count_required',
  'G14 relais close_shift_v15 : même garde');

-- ── Approbation sans refus de vitrine ──────────────────────────────────────
INSERT INTO stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,idempotency_key)
SELECT 'display_waste',pg,50,(SELECT quantity FROM display_stock WHERE product_id=pg),'adr058 large waste','damaged',cp,gen_random_uuid() FROM _a;
SELECT pg_temp.as_owner();
SELECT is((approve_stock_declaration_v6((SELECT id FROM stock_declarations WHERE reason='adr058 large waste'))->>'new_display_stock')::numeric,
  -47::numeric, 'P1 la vitrine devient négative sans refus');
SELECT ok((SELECT quantity<0 FROM display_stock WHERE product_id=(SELECT pg FROM _a)), 'P2 vitrine négative permise');

-- ── Ajustement réservé au propriétaire ─────────────────────────────────────
SELECT pg_temp.as_cashier();
SELECT throws_ok(format('SELECT adjust_display_stock_v7(%L::uuid,5,%L,gen_random_uuid())',(SELECT pg FROM _a),'Manual fix'),
  'P0003','forbidden','R1 display.manage ne suffit plus : propriétaire seulement');
SELECT throws_ok(format('SELECT adjust_display_stock_v6(%L::uuid,5,%L,gen_random_uuid())',(SELECT pg FROM _a),'Manual fix'),
  'P0003','forbidden','R2 relais v6 : propriétaire seulement');
SELECT pg_temp.as_owner();
SELECT lives_ok(format('SELECT adjust_display_stock_v7(%L::uuid,5,%L,gen_random_uuid())',(SELECT pg FROM _a),'Owner fix'),
  'R3 le propriétaire ajuste');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT pg FROM _a)), 5::numeric, 'R4 vitrine ajustée');

-- ── Droits ─────────────────────────────────────────────────────────────────
SELECT ok(NOT has_function_privilege('anon','public.close_shift_v16(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)','EXECUTE')
  AND NOT has_function_privilege('anon','public.approve_stock_declaration_v6(uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.adjust_display_stock_v7(uuid,numeric,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.activate_display_count_v2(date)','EXECUTE'), 'D1 anon n''exécute aucune RPC neuve');
SELECT ok(has_function_privilege('authenticated','public.close_shift_v16(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)','EXECUTE')
  AND has_function_privilege('authenticated','public.approve_stock_declaration_v6(uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.adjust_display_stock_v7(uuid,numeric,text,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.activate_display_count_v2(date)','EXECUTE'), 'D2 authenticated les exécute');
SELECT ok(NOT has_function_privilege('authenticated','stock_private.display_count_active_v1()','EXECUTE')
  AND NOT has_function_privilege('authenticated','stock_private.guard_display_count_switch_v1()','EXECUTE'), 'D3 helpers fermés au client');
SELECT ok((SELECT prosrc LIKE '%pg_advisory_xact_lock(hashtextextended(''display-close-guard'', 0))%'
   FROM pg_proc WHERE oid='public.close_shift_v17(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)'::regprocedure),
  'D4 la garde du dernier shift se prend sous un verrou consultatif commun');
SELECT ok(NOT has_function_privilege('anon','public.close_shift_v17(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)','EXECUTE')
  AND has_function_privilege('authenticated','public.close_shift_v17(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)','EXECUTE'),
  'D5 close_shift_v17 : anon refusé, authenticated autorisé');

SELECT * FROM finish();
ROLLBACK;
