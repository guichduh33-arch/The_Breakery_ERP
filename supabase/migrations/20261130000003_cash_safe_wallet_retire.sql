-- 20261130000003_cash_safe_wallet_retire.sql
--
-- Retrait des versions remplacées par 20261130000001_cash_safe_wallet.sql.
-- En production, à appliquer APRÈS la publication du back-office qui appelle
-- les nouvelles versions : l'ancien bundle appelle encore celles-ci.
-- Signatures exactes : un DROP à signature fausse ne retire rien.

DROP FUNCTION IF EXISTS public.get_dashboard_overview_v8();
DROP FUNCTION IF EXISTS public._dashboard_cash_on_hand_v2();
DROP FUNCTION IF EXISTS public.get_cash_wallet_balances_v4();
DROP FUNCTION IF EXISTS public.record_cash_wallet_movement_v2(text, numeric, date, text, uuid, text);
