-- ADR-061 — éléments conformes : lecture seule, SUPER_ADMIN seulement, et règles de la perte conforme.
--
-- Fixture : un produit et trois déclarations de perte en attente, faites par un compte non propriétaire.
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001). Transaction annulée.
BEGIN;
SELECT plan(7);

CREATE TEMP TABLE _c AS
SELECT gen_random_uuid() AS prod, gen_random_uuid() AS d_ok, gen_random_uuid() AS d_noreason, gen_random_uuid() AS d_big,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM user_profiles WHERE role_code <> 'SUPER_ADMIN' AND deleted_at IS NULL LIMIT 1) AS staff,
       (SELECT auth_user_id FROM user_profiles WHERE role_code <> 'SUPER_ADMIN' AND deleted_at IS NULL
         AND auth_user_id IS NOT NULL LIMIT 1) AS other_uid;

INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type, is_active)
SELECT prod, 'A61-'||left(prod::text, 8), 'adr061 pastry', cat, 30000, 50, 'pcs', 10000, 'finished', true FROM _c;
-- conforme : motif, quantité ≤ stock, valeur 20 000
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_ok, 'waste', prod, 2, 50, 'end of day', 'expired', staff, 'pending', now() - interval '2 days', gen_random_uuid() FROM _c;
-- non conforme : sans motif (autre jour, pour ne pas créer de doublon)
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_noreason, 'waste', prod, 1, 50, 'no category given', NULL, staff, 'pending', now() - interval '4 days', gen_random_uuid() FROM _c;
-- non conforme : valeur 200 000 > 100 000 (autre jour)
INSERT INTO stock_declarations (id, operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT d_big, 'waste', prod, 20, 50, 'big', 'expired', staff, 'pending', now() - interval '6 days', gen_random_uuid() FROM _c;

SELECT ok(NOT has_function_privilege('anon', 'public.controls_conforming_v1()', 'EXECUTE'), 'anon cannot list conforming items');

SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT other_uid FROM _c), 'role', 'authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub', (SELECT other_uid FROM _c)::text, true);
SELECT throws_ok($$ SELECT public.controls_conforming_v1() $$, 'P0003', 'super_admin_only', 'a non-owner cannot list conforming items');

SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);

CREATE TEMP TABLE _w AS SELECT x->>'declaration_id' AS id FROM jsonb_array_elements(public.controls_conforming_v1()->'waste') x;
SELECT ok(EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_ok::text FROM _c)), 'a usual waste declaration is conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_noreason::text FROM _c)), 'a waste without a reason is not conforming');
SELECT ok(NOT EXISTS (SELECT 1 FROM _w WHERE id = (SELECT d_big::text FROM _c)), 'a waste worth more than 100,000 is not conforming');

-- doublon : une seconde perte du même produit le même jour retire les deux
INSERT INTO stock_declarations (operation, product_id, quantity, baseline_quantity, reason, waste_reason, declared_by, status, declared_at, idempotency_key)
SELECT 'waste', prod, 1, 50, 'again', 'expired', staff, 'pending', now() - interval '2 days', gen_random_uuid() FROM _c;
SELECT ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.controls_conforming_v1()->'waste') x
                       WHERE x->>'declaration_id' = (SELECT d_ok::text FROM _c)),
          'a second waste of the same product on the same day makes it not conforming');

SELECT ok(jsonb_typeof(public.controls_conforming_v1()->'bank') = 'array' AND jsonb_typeof(public.controls_conforming_v1()->'expenses') = 'array',
          'bank and expenses lists are returned');

SELECT * FROM finish();
ROLLBACK;
