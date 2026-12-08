-- display_oversell_contract.test.sql — S61 F-2, révisé par ADR-058 (décision 3).
-- Contrat d'insuffisance de la famille `_record_sale_stock` :
--   T1 : display, flag OFF, vitrine insuffisante → la vente passe, vitrine négative
--        (ADR-058 : la vitrine ne refuse plus une vente ; avant, P0002)
--   T2 : display, flag ON,  vitrine insuffisante → la vente passe aussi
--   T3 : tracked non-display, flag OFF, stock 0 → P0002 (inchangé)
--   T4 : vitrine après T1 et T2 : 5 - 6 - 6 = -7
-- Lancer via MCP execute_sql (BEGIN…ROLLBACK porté par ce fichier).
BEGIN;
SELECT plan(4);

CREATE TEMP TABLE _ids AS
SELECT gen_random_uuid() AS disp, gen_random_uuid() AS trk,
       (SELECT id FROM categories LIMIT 1) AS cat,
       (SELECT id FROM user_profiles LIMIT 1) AS prof,
       gen_random_uuid() AS ord;
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, is_display_item)
SELECT disp, 'S61F2-DISP', 's61 disp', cat, 1000, 100, 'pcs', true FROM _ids;
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, track_inventory, is_display_item)
SELECT trk, 'S61F2-TRK', 's61 trk', cat, 1000, 0, 'pcs', true, false FROM _ids;
-- le trigger display crée la ligne display_stock ; forcer quantity=5
UPDATE display_stock SET quantity = 5 WHERE product_id = (SELECT disp FROM _ids);

SELECT lives_ok(
  format($q$SELECT _record_sale_stock_v2(%L::uuid, 6, %L::uuid, %L::uuid, 't1', p_allow_negative := false)$q$,
         (SELECT disp FROM _ids), (SELECT ord FROM _ids), (SELECT prof FROM _ids)),
  'T1: display oversell flag OFF -> la vente passe (ADR-058)');

SELECT lives_ok(
  format($q$SELECT _record_sale_stock_v2(%L::uuid, 6, %L::uuid, %L::uuid, 't2', p_allow_negative := true)$q$,
         (SELECT disp FROM _ids), (SELECT ord FROM _ids), (SELECT prof FROM _ids)),
  'T2: display oversell flag ON -> la vente passe (ADR-058)');

SELECT throws_ok(
  format($q$SELECT _record_sale_stock_v2(%L::uuid, 1, %L::uuid, %L::uuid, 't3', p_allow_negative := false)$q$,
         (SELECT trk FROM _ids), (SELECT ord FROM _ids), (SELECT prof FROM _ids)),
  'P0002', NULL, 'T3: tracked non-display insuffisant flag OFF -> P0002');

SELECT is((SELECT quantity FROM display_stock WHERE product_id = (SELECT disp FROM _ids)),
  -7::numeric, 'T4: la vitrine devient négative (5 - 6 - 6)');
SELECT * FROM finish();
ROLLBACK;
