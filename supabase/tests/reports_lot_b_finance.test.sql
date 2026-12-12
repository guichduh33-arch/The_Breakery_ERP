-- supabase/tests/reports_lot_b_finance.test.sql
-- Audit des rapports, lot B (2026-12-04) — 14 assertions.
--
-- CE QUE CETTE SUITE PROTÈGE :
--  · get_profit_loss_v6 : sales + discounts + adjustments = total ; 4190 ne
--    compte qu'en remises, 7100 entre dans adjustments ;
--  · get_balance_sheet_v7 : le passif long terme porte 2200, 2250, 2300 et
--    2400 (décision de Mamat du 2026-12-04), sans changer le total ;
--  · get_cash_flow_v6 : mêmes écritures que le P&L et le bilan (ni clôture
--    annuelle, ni doublon sale_void d'une commande remboursée) ;
--  · get_supplier_payments_v2 : un bon partiellement reçu doit ses réceptions
--    non annulées ;
--  · get_expenses_by_category_v2 : un équipement immobilisé (ADR-047) sort
--    des charges et se totalise à part.
--
--   T1  : P&L mars 2093 — sales 1000, discounts −100, adjustments 50
--   T2  : P&L mars 2093 — les trois postes somment au total (950)
--   T3  : bilan — le passif long terme monte de 5 300 (2200 + 2400)
--   T4  : bilan — « other » courant inchangé ; courant + long terme = total
--   T5  : bilan — l'écart d'équilibre n'est pas modifié par la fixture
--   T6  : flux 2093 — résultat net = P&L 2093 = 650 (clôture exclue)
--   T7  : flux 2093 — variation de trésorerie = variation de 111x au bilan
--         = 5 950 (le sale_void doublon est exclu)
--   T8  : flux 2093 — operating + investing + financing = fin − début
--   T9  : payables — bon partiel : statut, dû 400k, réglé 100k, encours 300k
--   T10 : payables — bon partiel dont la seule réception est annulée : absent
--   T11 : dépenses — total 100k / 1 note ; immobilisé 2 M / 1 note
--   T12 : dépenses — catégories et jours somment au total hors immobilisé
--   T13 : droits — ni PUBLIC ni anon, authenticated oui, search_path fixé
--   T14 : CASHIER refusé (42501) sur les cinq fonctions
--
-- Fixture en 2093 (aucune écriture réelle), sous BEGIN/ROLLBACK — auto-nettoyante.
-- Auth simulée par request.jwt.claim.sub (EMP000, comme close_fiscal_year_v2).

BEGIN;
\ir helpers/session.sql
\ir helpers/po_invoice_verified.sql
\ir helpers/payment_invoice.sql

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(14);

SELECT set_config('request.jwt.claim.sub',
  (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);

-- Photographies du bilan AVANT les écritures de la fixture (aucune donnée en 2093).
CREATE TEMP TABLE _lb_bs ON COMMIT DROP AS
SELECT get_balance_sheet_v7('2093-01-01') AS before_bs;

-- ==== Écritures 2093 ====
-- Mars : vente 1000 (4100), remise promo 100 (4190), intérêts 50 (7100),
-- emprunt 5000 (2200), loyer dû au bailleur 300 (6112 / 2400).
-- Avril : triple vente / annulation / remboursement de 200 sur une commande.
-- 31 décembre : clôture annuelle (solde 4/5/6 contre 3200 : 650).
ALTER TABLE refunds DISABLE TRIGGER USER;
INSERT INTO orders (id, order_number, order_type, status, session_id, subtotal, tax_amount, total, created_via,
  loyalty_points_earned, loyalty_points_redeemed, loyalty_redemption_amount, discount_amount,
  promotion_total, is_held, is_historical_import)
VALUES ('b0930001-0000-0000-0000-00000000000a','LB93-O1','take_out','draft','f5430000-0000-4000-a000-000000000001',200,0,200,'pos',0,0,0,0,0,false,false);
INSERT INTO refunds (id, refund_number, order_id, session_id, total, tax_refunded, reason, refunded_by, authorized_by, is_full_void) VALUES
 ('b0930009-0000-0000-0000-00000000000f','LB93-RF1','b0930001-0000-0000-0000-00000000000a','f5430000-0000-4000-a000-000000000001',200,0,'pgtap',
  (SELECT id FROM user_profiles WHERE employee_code='EMP000'),(SELECT id FROM user_profiles WHERE employee_code='EMP000'),false);

INSERT INTO journal_entries (id, entry_number, entry_date, status, total_debit, total_credit, reference_type, reference_id, created_by) VALUES
 ('b0930001-0000-0000-0000-000000000001','LB93-JE1','2093-03-01','posted',1000,1000,'manual',NULL,(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930002-0000-0000-0000-000000000002','LB93-JE2','2093-03-02','posted', 100, 100,'manual',NULL,(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930003-0000-0000-0000-000000000003','LB93-JE3','2093-03-03','posted',  50,  50,'manual',NULL,(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930004-0000-0000-0000-000000000004','LB93-JE4','2093-03-04','posted',5000,5000,'manual',NULL,(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930005-0000-0000-0000-000000000005','LB93-JE5','2093-03-05','posted', 300, 300,'manual',NULL,(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930006-0000-0000-0000-000000000006','LB93-JE6','2093-04-01','posted', 200, 200,'sale','b0930001-0000-0000-0000-00000000000a',(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930007-0000-0000-0000-000000000007','LB93-JE7','2093-04-02','posted', 200, 200,'sale_void','b0930001-0000-0000-0000-00000000000a',(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930008-0000-0000-0000-000000000008','LB93-JE8','2093-04-03','posted', 200, 200,'sale_refund','b0930009-0000-0000-0000-00000000000f',(SELECT id FROM user_profiles WHERE employee_code='EMP000')),
 ('b0930010-0000-0000-0000-000000000010','LB93-JE9','2093-12-31','posted',1050,1050,'year_close',NULL,(SELECT id FROM user_profiles WHERE employee_code='EMP000'));
INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
 ('b0930001-0000-0000-0000-000000000001',(SELECT id FROM accounts WHERE code='1110'),1000,0,'x'),
 ('b0930001-0000-0000-0000-000000000001',(SELECT id FROM accounts WHERE code='4100'),0,1000,'x'),
 ('b0930002-0000-0000-0000-000000000002',(SELECT id FROM accounts WHERE code='4190'),100,0,'x'),
 ('b0930002-0000-0000-0000-000000000002',(SELECT id FROM accounts WHERE code='1110'),0,100,'x'),
 ('b0930003-0000-0000-0000-000000000003',(SELECT id FROM accounts WHERE code='1110'),50,0,'x'),
 ('b0930003-0000-0000-0000-000000000003',(SELECT id FROM accounts WHERE code='7100'),0,50,'x'),
 ('b0930004-0000-0000-0000-000000000004',(SELECT id FROM accounts WHERE code='1110'),5000,0,'x'),
 ('b0930004-0000-0000-0000-000000000004',(SELECT id FROM accounts WHERE code='2200'),0,5000,'x'),
 ('b0930005-0000-0000-0000-000000000005',(SELECT id FROM accounts WHERE code='6112'),300,0,'x'),
 ('b0930005-0000-0000-0000-000000000005',(SELECT id FROM accounts WHERE code='2400'),0,300,'x'),
 ('b0930006-0000-0000-0000-000000000006',(SELECT id FROM accounts WHERE code='1110'),200,0,'x'),
 ('b0930006-0000-0000-0000-000000000006',(SELECT id FROM accounts WHERE code='4100'),0,200,'x'),
 ('b0930007-0000-0000-0000-000000000007',(SELECT id FROM accounts WHERE code='4100'),200,0,'x'),
 ('b0930007-0000-0000-0000-000000000007',(SELECT id FROM accounts WHERE code='1110'),0,200,'x'),
 ('b0930008-0000-0000-0000-000000000008',(SELECT id FROM accounts WHERE code='4100'),200,0,'x'),
 ('b0930008-0000-0000-0000-000000000008',(SELECT id FROM accounts WHERE code='1110'),0,200,'x'),
 ('b0930010-0000-0000-0000-000000000010',(SELECT id FROM accounts WHERE code='4100'),1000,0,'x'),
 ('b0930010-0000-0000-0000-000000000010',(SELECT id FROM accounts WHERE code='7100'),50,0,'x'),
 ('b0930010-0000-0000-0000-000000000010',(SELECT id FROM accounts WHERE code='4190'),0,100,'x'),
 ('b0930010-0000-0000-0000-000000000010',(SELECT id FROM accounts WHERE code='6112'),0,300,'x'),
 ('b0930010-0000-0000-0000-000000000010',(SELECT id FROM accounts WHERE code='3200'),0,650,'x');

-- ==== T1-T2 : P&L mars 2093 ====
CREATE TEMP TABLE _lb_pl ON COMMIT DROP AS
SELECT get_profit_loss_v6('2093-03-01', '2093-03-31') AS j;

SELECT ok((SELECT (j->'revenue'->>'sales')::numeric = 1000
              AND (j->'revenue'->>'discounts')::numeric = -100
              AND (j->'revenue'->>'adjustments')::numeric = 50 FROM _lb_pl),
  'T1: 4190 counts in discounts only, 7100 lands in adjustments');
SELECT ok((SELECT (j->'revenue'->>'sales')::numeric + (j->'revenue'->>'discounts')::numeric
              + (j->'revenue'->>'adjustments')::numeric = (j->'revenue'->>'total')::numeric
              AND (j->'revenue'->>'total')::numeric = 950 FROM _lb_pl),
  'T2: sales + discounts + adjustments = revenue total (950)');

-- ==== T3-T5 : bilan au 30 juin 2093 contre le 1er janvier 2093 ====
CREATE TEMP TABLE _lb_bs2 ON COMMIT DROP AS
SELECT before_bs, get_balance_sheet_v7('2093-06-30') AS after_bs FROM _lb_bs;

SELECT is((SELECT (after_bs->'liabilities'->'long_term'->>'total')::numeric
                - (before_bs->'liabilities'->'long_term'->>'total')::numeric FROM _lb_bs2),
  5300::numeric,
  'T3: long-term liabilities carry the 2200 loan and the 2400 lease balance');
SELECT ok((SELECT (after_bs->'liabilities'->'current'->>'other')::numeric
                = (before_bs->'liabilities'->'current'->>'other')::numeric
              AND (after_bs->'liabilities'->'current'->>'total')::numeric
                + (after_bs->'liabilities'->'long_term'->>'total')::numeric
                = (after_bs->'liabilities'->>'total')::numeric FROM _lb_bs2),
  'T4: loans leave « other current »; current + long-term = total liabilities');
SELECT is((SELECT (after_bs->>'delta')::numeric - (before_bs->>'delta')::numeric FROM _lb_bs2),
  0::numeric,
  'T5: the fixture leaves the balance-sheet check unchanged');

-- ==== T6-T8 : flux de trésorerie 2093 ====
CREATE TEMP TABLE _lb_cf ON COMMIT DROP AS
SELECT get_cash_flow_v6('2093-01-01', '2093-12-31') AS cf,
       get_profit_loss_v6('2093-01-01', '2093-12-31') AS pl;

SELECT ok((SELECT (cf->'operating'->>'net_profit')::numeric = (pl->>'net_profit')::numeric
              AND (pl->>'net_profit')::numeric = 650 FROM _lb_cf),
  'T6: cash-flow net profit equals the P&L (650), the year-end close is left out');
SELECT ok((SELECT (cf->>'cash_end')::numeric - (cf->>'cash_start')::numeric = 5950
              AND (b.after_bs->'assets'->'current'->>'cash')::numeric
                - (b.before_bs->'assets'->'current'->>'cash')::numeric = 5950
             FROM _lb_cf, _lb_bs2 b),
  'T7: cash change (5950) matches the balance sheet; the duplicate sale_void is left out');
SELECT ok((SELECT (cf->'operating'->>'total')::numeric + (cf->'investing'->>'total')::numeric
              + (cf->'financing'->>'total')::numeric
              = (cf->>'cash_end')::numeric - (cf->>'cash_start')::numeric FROM _lb_cf),
  'T8: operating + investing + financing = cash end − cash start');

-- ==== T9-T10 : payables, bons partiellement reçus ====
CREATE TEMP TABLE _lb_po ON COMMIT DROP AS
SELECT gen_random_uuid() AS sup, gen_random_uuid() AS po_a, gen_random_uuid() AS po_b,
       (SELECT id FROM user_profiles WHERE employee_code='EMP000') AS uid;

ALTER TABLE goods_receipt_notes DISABLE TRIGGER USER;
DO $$
DECLARE f RECORD;
BEGIN
  SELECT * INTO f FROM _lb_po;
  INSERT INTO suppliers (id, code, name) VALUES (f.sup, 'PGTAP-LB', 'PGTAP Lot B Supplier');
  INSERT INTO purchase_orders (id, po_number, supplier_id, status, subtotal, vat_amount,
                               total_amount, order_date, received_date, is_historical_import)
  VALUES (f.po_a, 'PO-PGTAP-LB-A', f.sup, 'partial', 1000000, 0, 1000000, '2026-11-10', NULL, false),
         (f.po_b, 'PO-PGTAP-LB-B', f.sup, 'partial',  500000, 0,  500000, '2026-11-10', NULL, false);
  INSERT INTO goods_receipt_notes (grn_number, po_id, received_date, subtotal, vat_amount, total, cancelled_at)
  VALUES ('GRN-PGTAP-LB-1', f.po_a, '2026-11-20', 400000, 0, 400000, NULL),
         ('GRN-PGTAP-LB-2', f.po_a, '2026-11-22', 250000, 0, 250000, '2026-11-23T10:00:00+08'),
         ('GRN-PGTAP-LB-3', f.po_b, '2026-11-21', 300000, 0, 300000, '2026-11-24T10:00:00+08');
  INSERT INTO purchase_payments (purchase_order_id, amount, method, paid_at, paid_by, idempotency_key)
  VALUES (f.po_a, 100000, 'transfer', '2026-11-25T10:00:00+08', f.uid, gen_random_uuid());
END $$;

CREATE TEMP TABLE _lb_sp ON COMMIT DROP AS
SELECT get_supplier_payments_v2('2026-11-01', '2026-11-30') AS j;

SELECT ok((SELECT e->>'status' = 'partial'
              AND (e->>'total')::numeric = 400000
              AND (e->>'settled')::numeric = 100000
              AND (e->>'outstanding')::numeric = 300000
              AND e->>'received_on' = '2026-11-20'
             FROM _lb_sp, jsonb_array_elements(j->'open_pos') e, _lb_po f
            WHERE e->>'po_id' = f.po_a::text),
  'T9: a partially received PO owes its non-cancelled receipts, minus payments');
SELECT ok((SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j->'open_pos') e, _lb_po f
                               WHERE e->>'po_id' = f.po_b::text) FROM _lb_sp),
  'T10: a partial PO whose only receipt is cancelled owes nothing');

-- ==== T11-T12 : dépenses, équipement immobilisé ====
ALTER TABLE expenses DISABLE TRIGGER USER;
INSERT INTO expenses (expense_number, category_id, amount, payment_method, description,
                      expense_date, status, asset_type, asset_tax_group, asset_name, asset_quantity)
VALUES
  ('EXP-PGTAP-LB-1', (SELECT id FROM expense_categories ORDER BY code LIMIT 1), 100000, 'cash',
   'pgtap ordinary expense', '2093-05-10', 'approved', NULL, NULL, NULL, NULL),
  ('EXP-PGTAP-LB-2', (SELECT id FROM expense_categories ORDER BY code LIMIT 1), 2000000, 'cash',
   'pgtap capitalised oven', '2093-05-11', 'approved', 'equipment', 'group_1', 'PGTAP oven', 1);

CREATE TEMP TABLE _lb_ex ON COMMIT DROP AS
SELECT get_expenses_by_category_v2('2093-05-01', '2093-05-31') AS j;

SELECT ok((SELECT (j->'summary'->>'total')::numeric = 100000
              AND (j->'summary'->>'count')::int = 1
              AND (j->'summary'->>'capitalized_total')::numeric = 2000000
              AND (j->'summary'->>'capitalized_count')::int = 1 FROM _lb_ex),
  'T11: capitalised equipment leaves the expense total and is reported apart');
SELECT ok((SELECT (SELECT COALESCE(SUM((c->>'total')::numeric), 0) FROM jsonb_array_elements(j->'by_category') c) = 100000
              AND (SELECT COALESCE(SUM((d->>'total')::numeric), 0) FROM jsonb_array_elements(j->'by_day') d) = 100000
             FROM _lb_ex),
  'T12: by-category and by-day add up to the total without the equipment');

-- ==== T13 : droits et search_path ====
SELECT ok(
  (SELECT bool_and(
       NOT has_function_privilege('anon', fn, 'EXECUTE')
   AND has_function_privilege('authenticated', fn, 'EXECUTE')
   AND NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                    WHERE p.oid = fn::regprocedure AND a.grantee = 0)
   AND EXISTS (SELECT 1 FROM pg_proc p, unnest(p.proconfig) c
                WHERE p.oid = fn::regprocedure AND c LIKE 'search_path=%'))
     FROM unnest(ARRAY['public.get_profit_loss_v6(date,date,uuid)',
                       'public.get_cash_flow_v6(date,date)',
                       'public.get_balance_sheet_v7(date)',
                       'public.get_supplier_payments_v2(date,date)',
                       'public.get_expenses_by_category_v2(text,text,uuid,text)']) fn),
  'T13: neither PUBLIC nor anon may execute, authenticated may, search_path is pinned');

-- ==== T14 : CASHIER refusé partout ====
DO $$
DECLARE v_denied INT := 0;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  BEGIN PERFORM get_profit_loss_v6('2093-03-01', '2093-03-31');
  EXCEPTION WHEN insufficient_privilege THEN v_denied := v_denied + 1; END;
  BEGIN PERFORM get_cash_flow_v6('2093-03-01', '2093-03-31');
  EXCEPTION WHEN insufficient_privilege THEN v_denied := v_denied + 1; END;
  BEGIN PERFORM get_balance_sheet_v7('2093-03-31');
  EXCEPTION WHEN insufficient_privilege THEN v_denied := v_denied + 1; END;
  BEGIN PERFORM get_supplier_payments_v2('2026-11-01', '2026-11-30');
  EXCEPTION WHEN insufficient_privilege THEN v_denied := v_denied + 1; END;
  BEGIN PERFORM get_expenses_by_category_v2('2093-05-01', '2093-05-31');
  EXCEPTION WHEN insufficient_privilege THEN v_denied := v_denied + 1; END;
  PERFORM set_config('breakery.lb_t14', (v_denied = 5)::text, true);
END $$;
SELECT ok(current_setting('breakery.lb_t14')::boolean,
  'T14: a CASHIER is refused (42501) by all five reports');

SELECT * FROM finish();
ROLLBACK;
