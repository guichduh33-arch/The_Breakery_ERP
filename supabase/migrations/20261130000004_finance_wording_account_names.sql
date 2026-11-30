-- Lot F3 de l'audit Finance du back-office (2026-11-30) : langage du gérant.
--
-- Migration de DONNÉES seulement : aucun DDL, aucune RPC, aucun type touché.
--
-- 1. Décision de Mamat du 2026-11-30 (D2 de l'audit) : les deux caisses
--    d'espèces hors tiroir portent des noms métier.
--      1110  « Cash on Hand »             → « Cash to deposit »
--      11101 « Undeposited Funds – Safe » → « Safe »
--    Les codes ne changent pas : toute écriture, tout mapping et toute RPC
--    désignent le compte par son code. Aucun corps de fonction ne cite ces
--    noms (pg_proc relu sur dev le 2026-11-30).
--
-- 2. Les descriptions de mappings écrites en français passent en anglais
--    (l'interface parle anglais, AGENTS.md), et celle de 1110 suit le
--    nouveau nom.
--
-- Garde : chaque UPDATE ne touche que la valeur d'origine attendue. Une base
-- où le nom a déjà été changé à la main n'est pas réécrite.

UPDATE accounts
   SET name = 'Cash to deposit'
 WHERE code = '1110'
   AND name = 'Cash on Hand';

UPDATE accounts
   SET name = 'Safe'
 WHERE code = '11101'
   AND name = 'Undeposited Funds – Safe';

UPDATE accounting_mappings
   SET description = 'Cash wallet: cash to deposit (till cash not yet banked)'
 WHERE mapping_key = 'CASH_WALLET_UNDEPOSITED'
   AND description = 'Cash wallet: Undeposited Funds (main safe)';

UPDATE accounting_mappings
   SET description = 'Receivable from POS sales paid later'
 WHERE mapping_key = 'POS_RECEIVABLE'
   AND description = 'Créances des ventes POS à paiement différé';

UPDATE accounting_mappings
   SET description = 'Store credit tender: debit clears the credit owed (sale), credit issues it (refund or void). ADR-013 D4.'
 WHERE mapping_key = 'SALE_PAYMENT_STORE_CREDIT'
   AND description = 'Tender store_credit : DR = extinction de la dette d''avoir (vente), CR = émission (refund/void). ADR-013 D4.';

UPDATE accounting_mappings
   SET description = 'Expense side of a store credit granted by a manager. ADR-013 D6.'
 WHERE mapping_key = 'STORE_CREDIT_GRANT_EXPENSE'
   AND description = 'Contrepartie charge du grant manager d''avoir client. ADR-013 D6.';

UPDATE accounting_mappings
   SET description = 'Income from expired store credit. ADR-013 D7.'
 WHERE mapping_key = 'STORE_CREDIT_EXPIRY_INCOME'
   AND description = 'Produit de reprise des avoirs périmés. ADR-013 D7.';
