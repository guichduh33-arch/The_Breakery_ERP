-- ADR-061 — éléments conformes : lecture seule, SUPER_ADMIN seulement, et règles de conformité
-- des trois files (pertes, rapprochements, dépenses), un cas accepté et des cas refusés par règle.
--
-- Fixture : un produit et ses déclarations de perte, un rapprochement brouillon en 2096 sur le compte
-- 1113 avec ses lignes de relevé et écritures, deux catégories de dépense avec leur historique.
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001). Transaction annulée.
-- Non couverts ici : le groupe de paiements fournisseur (exige des paiements d'achat complets)
-- et le plafond de 5 000 000 (masqué par le 80ᵉ centile dans un historique de test).
BEGIN;
SELECT plan(21);

CREATE TEMP TABLE _c AS
SELECT gen_random_uuid() AS prod, gen_random_uuid() AS d_ok, gen_random_uuid() AS d_noreason, gen_random_uuid() AS d_big,
       gen_random_uuid() AS d_over, gen_random_uuid() AS d_own,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM user_profiles WHERE role_code <> 'SUPER_ADMIN' AND deleted_at IS NULL LIMIT 1) AS staff,
       (SELECT id FROM user_profiles WHERE auth_user_id = '00000000-0000-0000-0000-000000000001') AS owner,
       (SELECT auth_user_id FROM user_profiles WHERE role_code <> 'SUPER_ADMIN' AND deleted_at IS NULL
         AND auth_user_id IS NOT NULL LIMIT 1) AS other_uid,
       (SELECT id FROM accounts WHERE code = '1113') AS bank_acc,
       (SELECT id FROM accounts WHERE account_class = 6 AND is_active AND is_postable AND deleted_at IS NULL
         ORDER BY code LIMIT 1) AS exp_acc,
       gen_random_uuid() AS rec, gen_random_uuid() AS imp,
       gen_random_uuid() AS ecat, gen_random_uuid() AS ecat_few, gen_random_uuid() AS eterm, gen_random_uuid() AS eterm_few;

---------------- Pertes ----------------
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type, is_active)
SELECT prod, 'A61-'||left(prod::text, 8), 'adr061 pastry', cat, 30000, 50, 'pcs', 10000, 'finished', true FROM _c;
-- conforme : motif, quantité ≤ stock, valeur 20 000
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_ok, 'waste', prod, 2, 50, 'end of day', 'expired', staff, 'pending', now() - interval '2 days', gen_random_uuid() FROM _c;
-- non conformes, chacune un autre jour pour ne pas créer de doublon
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_noreason, 'waste', prod, 1, 50, 'no category given', NULL, staff, 'pending', now() - interval '4 days', gen_random_uuid() FROM _c;
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_big, 'waste', prod, 20, 50, 'big', 'expired', staff, 'pending', now() - interval '6 days', gen_random_uuid() FROM _c;
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_over, 'waste', prod, 5, 3, 'more than stock', 'expired', staff, 'pending', now() - interval '8 days', gen_random_uuid() FROM _c;
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_own, 'waste', prod, 1, 50, 'by the owner', 'expired', owner, 'pending', now() - interval '10 days', gen_random_uuid() FROM _c;

---------------- Rapprochement ----------------
INSERT INTO bank_reconciliations (id, account_id, period_start, period_end, currency, created_by)
SELECT rec, bank_acc, '2096-03-01', '2096-03-31', 'IDR', owner FROM _c;
INSERT INTO bank_statement_imports (id, reconciliation_id, account_id, source_sha256, sheet_name, file_name, payload_sha256, first_date, last_date)
SELECT imp, rec, bank_acc, repeat('a',64), 's', 'adr061.csv', repeat('b',64), '2096-03-05', '2096-03-27' FROM _c;
CREATE TEMP TABLE _bk (tag text, bank_date date, amount numeric, line uuid DEFAULT gen_random_uuid());
INSERT INTO _bk (tag, bank_date, amount) VALUES
  ('exact', '2096-03-05', -123457), ('shift', '2096-03-10', -222222), ('far', '2096-03-20', -333333),
  ('amb', '2096-03-25', -444444), ('round', '2096-03-27', -555555);
INSERT INTO bank_statement_lines (id, reconciliation_id, import_id, source_row, transaction_date, amount, description, fingerprint)
SELECT k.line, c.rec, c.imp, row_number() OVER (), k.bank_date, k.amount, 'adr061 ' || k.tag, 'fp-adr061-' || k.tag FROM _bk k, _c c;
-- écritures : même jour ; 3 jours avant ; 10 jours avant ; deux candidates ; montant arrondi
CREATE TEMP TABLE _je (tag text, d date, amt numeric, id uuid DEFAULT gen_random_uuid());
INSERT INTO _je (tag, d, amt) VALUES
  ('exact', '2096-03-05', 123457), ('shift', '2096-03-07', 222222), ('far', '2096-03-10', 333333),
  ('amb', '2096-03-25', 444444), ('amb', '2096-03-24', 444444), ('round', '2096-03-27', 555000);
INSERT INTO journal_entries (id, entry_number, entry_date, status, description)
SELECT id, 'JE-A61-' || left(id::text, 8), d, 'posted', 'adr061 ' || tag FROM _je;
INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit)
SELECT j.id, c.bank_acc, 0, j.amt FROM _je j, _c c;

---------------- Dépenses ----------------
INSERT INTO expense_categories (id, code, name, account_id)
SELECT ecat, 'A61-' || left(ecat::text, 6), 'adr061 usual', exp_acc FROM _c
UNION ALL SELECT ecat_few, 'A61-' || left(ecat_few::text, 6), 'adr061 rare', exp_acc FROM _c;
INSERT INTO expense_terms (id, code, name, category_id)
SELECT eterm, 'A61-T-' || left(eterm::text, 6), 'adr061 usual', ecat FROM _c
UNION ALL SELECT eterm_few, 'A61-T-' || left(eterm_few::text, 6), 'adr061 rare', ecat_few FROM _c;
-- Les gardes de dépense (justificatif, exemption immuable, circuit) interdisent d'écrire une dépense
-- approuvée ou exemptée hors de ses RPC : la fixture les suspend le temps de ses insertions.
SET LOCAL session_replication_role = replica;
-- historique : 5 dépenses approuvées (80ᵉ centile = 420 000) ; 4 seulement pour la catégorie rare
INSERT INTO expenses (expense_number, category_id, expense_term_id, amount, payment_method, description, status, created_by, created_at, invoice_exempt)
SELECT 'A61-H' || g || '-' || left(c.ecat::text, 4), c.ecat, c.eterm, g * 100000, 'cash', 'adr061 history', 'approved', c.staff, now() - (g || ' days')::interval, true
  FROM _c c, generate_series(1, 5) g
UNION ALL
SELECT 'A61-F' || g || '-' || left(c.ecat::text, 4), c.ecat_few, c.eterm_few, g * 100000, 'cash', 'adr061 history', 'approved', c.staff, now() - (g || ' days')::interval, true
  FROM _c c, generate_series(1, 4) g;
CREATE TEMP TABLE _ex (tag text, cat_few boolean, amount numeric, exempt boolean, by_owner boolean, snapshot jsonb, step smallint,
                       id uuid DEFAULT gen_random_uuid());
INSERT INTO _ex (tag, cat_few, amount, exempt, by_owner, snapshot, step) VALUES
  ('ok',      false, 300000, true,  false, NULL, 0),
  ('high',    false, 450000, true,  false, NULL, 0),
  ('norec',   false, 300000, false, false, NULL, 0),
  ('owner',   false, 300000, true,  true,  NULL, 0),
  ('stepped', false, 300000, true,  false, '[{"role_codes":["SUPER_ADMIN"],"label":"A"},{"role_codes":["SUPER_ADMIN"],"label":"B"}]', 1),
  ('role',    false, 300000, true,  false, '[{"role_codes":["ADMIN"],"label":"A"}]', 0),
  ('few',     true,  300000, true,  false, NULL, 0);
INSERT INTO expenses (id, expense_number, category_id, expense_term_id, amount, payment_method, description, status, created_by, invoice_exempt,
                      required_approval_steps_snapshot, current_approval_step)
SELECT x.id, 'A61-S-' || x.tag || '-' || left(c.ecat::text, 4), CASE WHEN x.cat_few THEN c.ecat_few ELSE c.ecat END,
       CASE WHEN x.cat_few THEN c.eterm_few ELSE c.eterm END, x.amount, 'cash',
       'adr061 ' || x.tag, 'submitted', CASE WHEN x.by_owner THEN c.owner ELSE c.staff END, x.exempt, x.snapshot, x.step
  FROM _ex x, _c c;
-- l'étape 1 du circuit « stepped » est déjà validée par le propriétaire
INSERT INTO expense_approvals (expense_id, approver_user_id, step)
SELECT x.id, c.owner, 1 FROM _ex x, _c c WHERE x.tag = 'stepped';
SET LOCAL session_replication_role = origin;

---------------- Accès ----------------
SELECT ok(NOT has_function_privilege('anon', 'public.controls_conforming_v1()', 'EXECUTE'), 'anon cannot list conforming items');

SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT other_uid FROM _c), 'role', 'authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub', (SELECT other_uid FROM _c)::text, true);
SELECT throws_ok($$ SELECT public.controls_conforming_v1() $$, 'P0003', 'super_admin_only', 'a non-owner cannot list conforming items');

SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);

CREATE TEMP TABLE _out AS SELECT public.controls_conforming_v1() AS r;
CREATE TEMP TABLE _w AS SELECT x->>'declaration_id' AS id FROM _out, jsonb_array_elements(r->'waste') x;
CREATE TEMP TABLE _b AS SELECT (x->'bank_line_ids'->>0)::uuid AS line, x->>'rule' AS rule FROM _out, jsonb_array_elements(r->'bank') x;
CREATE TEMP TABLE _e AS SELECT (x->>'expense_id')::uuid AS id FROM _out, jsonb_array_elements(r->'expenses') x;

---------------- Pertes ----------------
SELECT ok(EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_ok::text FROM _c)), 'a usual waste declaration is conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_noreason::text FROM _c)), 'a waste without a reason is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_big::text FROM _c)), 'a waste worth more than 100,000 is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_over::text FROM _c)), 'a waste above the stock at declaration is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_own::text FROM _c)), 'a waste declared by the owner is not conforming');

---------------- Rapprochement ----------------
SELECT is((SELECT b.rule FROM _b b JOIN _bk k ON k.line = b.line WHERE k.tag = 'exact'), 'exact', 'same amount on the same day is an exact match');
SELECT is((SELECT b.rule FROM _b b JOIN _bk k ON k.line = b.line WHERE k.tag = 'shift'), 'date_shift', 'same amount 3 days apart is a date-shifted match');
SELECT ok(NOT EXISTS (SELECT 1 FROM _b b JOIN _bk k ON k.line = b.line WHERE k.tag = 'far'), 'same amount 10 days apart is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _b b JOIN _bk k ON k.line = b.line WHERE k.tag = 'amb'), 'two candidate entries make the match ambiguous');
SELECT ok(NOT EXISTS (SELECT 1 FROM _b b JOIN _bk k ON k.line = b.line WHERE k.tag = 'round'), 'a rounding gap stays manual');

---------------- Dépenses ----------------
SELECT ok(EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'ok'), 'a usual expense with a receipt exemption is conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'high'), 'an expense above the usual 80th percentile is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'norec'), 'an expense without receipt or exemption is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'owner'), 'an expense created by the owner is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'stepped'), 'an expense whose earlier step the owner approved is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'role'), 'an expense whose next step needs another role is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _e JOIN _ex x USING (id) WHERE x.tag = 'few'), 'a category used fewer than 5 times is not conforming');

-- doublon : une seconde perte du même produit le même jour retire les deux
INSERT INTO stock_declarations (operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT 'waste', prod, 1, 50, 'again', 'expired', staff, 'pending', now() - interval '2 days', gen_random_uuid() FROM _c;
SELECT ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.controls_conforming_v1()->'waste') x
                       WHERE x->>'declaration_id' = (SELECT d_ok::text FROM _c)),
          'a second waste of the same product on the same day makes it not conforming');

SELECT ok(jsonb_typeof((SELECT r FROM _out)->'bank') = 'array' AND jsonb_typeof((SELECT r FROM _out)->'expenses') = 'array',
          'bank and expenses lists are returned');

SELECT * FROM finish();
ROLLBACK;
