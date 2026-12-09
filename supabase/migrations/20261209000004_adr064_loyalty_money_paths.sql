-- ADR-064 (décisions 1, 3 et 4) — gain et rachat des points dans les trois
-- fonctions de paiement, et conversion des points en avoir.
--
-- Fonctions réécrites en place (internes, aucun grant applicatif ; méthode des
-- précédents 20261207000006 et 20261114000004) : corps live lus, normalisés
-- (retours chariot, espaces de fin de ligne), empreinte vérifiée, chaque
-- substitution comptée (exactement 1), empreinte du résultat vérifiée, puis
-- `CREATE OR REPLACE` du même nom et de la même signature :
--   * stock_private.complete_order_with_payment_v33 — vente directe
--     (façade public.complete_order_with_payment_v33, inchangée) ;
--   * stock_private.pay_existing_order_v24 — encaissement d'une commande
--     existante (façade public.pay_existing_order_v27, inchangée) ;
--   * pos_deferred_private.finalize_order_v4 — finalisation différée
--     (façade public.defer_pos_order_v6, inchangée).
-- Les façades publiques, leurs noms et leurs signatures ne changent pas :
-- l'EF process-payment et la caisse continuent de les appeler.
-- `_receive_pos_outstanding_v1` ne crédite aucun point (le gain a lieu à la
-- finalisation différée) : non modifiée. `pos_deferred_private.finalize_order_v1`
-- n'a aucun appelant live (relevé 20261207000006) : non modifiée.
--
-- Substitutions, identiques dans les trois corps :
--   1. rachat : `p_loyalty_points_redeemed % 100 <> 0` →
--      `% public._loyalty_points_per_voucher_v1() <> 0` (paquets de 10) ;
--   2. message : 'Points must be a multiple of 100' →
--      'Points must be a multiple of %' avec la taille du paquet ;
--   3. valeur du rachat : `p_loyalty_points_redeemed * 10` →
--      `public._loyalty_redemption_value_v1(p_loyalty_points_redeemed)`
--      (paquets × 30 000) ;
--   4. gain, porte : le multiplicateur palier × catégorie devient 1.0. La
--      requête garde sa clause (client retail, catégorie loyalty_enabled) :
--      aucune ligne → multiplicateur 0 → aucun point (ADR-020 déc. 5) ;
--   5. gain, calcul : `FLOOR(v_total * v_loyalty_multiplier / 1000)` →
--      `FLOOR(public._loyalty_points_for_order_v1(<commande>) * v_loyalty_multiplier)`.
-- La comptabilité ne change pas : aucune écriture au gain ; au rachat,
-- DR 2210 / CR SALE_DISCOUNT pour v_redemption_amount, désormais la valeur du bon.
--
-- convert_loyalty_to_store_credit : publiée, donc bump v2 → v3 (corps live ;
-- substitutions comptées : nom, garde du paquet, message, commentaire, valeur,
-- rpc_version d'audit) et DROP de la v2 dans la même migration. Appelant :
-- apps/backoffice useConvertLoyaltyToStoreCredit.

CREATE FUNCTION pg_temp.adr064_rewrite(p_src text, p_order_var text)
 RETURNS text
 LANGUAGE plpgsql
AS $fn$
DECLARE
  v_new text := p_src;
  v_pat text;
  v_rep text;
  v_n   int;
BEGIN
  FOR v_pat, v_rep IN
    SELECT * FROM (VALUES
      ('p_loyalty_points_redeemed % 100 <> 0',
       'p_loyalty_points_redeemed % public._loyalty_points_per_voucher_v1() <> 0'),
      ('''Points must be a multiple of 100''',
       '''Points must be a multiple of %'', public._loyalty_points_per_voucher_v1()'),
      ('v_redemption_amount := p_loyalty_points_redeemed * 10;',
       'v_redemption_amount := public._loyalty_redemption_value_v1(p_loyalty_points_redeemed); /* ADR-064 : paquets x valeur du bon */'),
      ('SELECT get_loyalty_multiplier(c.lifetime_points) * COALESCE(cc.points_multiplier, 1.0)',
       'SELECT 1.0::numeric /* ADR-064 : ni palier ni multiplicateur de categorie ; reste la porte retail + loyalty_enabled */'),
      ('v_points_earned := FLOOR(v_total * v_loyalty_multiplier / 1000);',
       'v_points_earned := FLOOR(public._loyalty_points_for_order_v1(' || p_order_var || ') * v_loyalty_multiplier); /* ADR-064 : 1 point par tranche de montant eligible */')
    ) AS t(pat, rep)
  LOOP
    v_n := (length(v_new) - length(replace(v_new, v_pat, ''))) / length(v_pat);
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'adr064: pattern % expected once, found %', v_pat, v_n;
    END IF;
    v_new := replace(v_new, v_pat, v_rep);
  END LOOP;
  RETURN v_new;
END
$fn$;

DO $mig$
DECLARE
  r     record;
  v_src text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('stock_private.complete_order_with_payment_v33(uuid,order_type,jsonb,jsonb,uuid,uuid,integer,text,numeric,text,numeric,text,uuid,jsonb,jsonb,uuid,text)',
       'v_order_id', 'f71275eda44957ff5b82ee219a654a0f', '4e1f5d715f8082cb3deaacce6e73a2fa'),
      ('stock_private.pay_existing_order_v24(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean,boolean)',
       'p_order_id', '9165be009f64bce00f1345c8127971c7', '17cbdf8df9765eeecb062341e7f3a440'),
      ('pos_deferred_private.finalize_order_v4(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean)',
       'p_order_id', '629688d4d1bf8059b2826e712be69561', '1af50a58931ba862008b32e54cc83719')
    ) AS t(sig, order_var, src_md5, new_md5)
  LOOP
    v_src := regexp_replace(replace(pg_get_functiondef(r.sig::regprocedure), E'\r', ''),
                            '[ \t]+\n', E'\n', 'g');
    IF md5(v_src) <> r.src_md5 THEN
      RAISE EXCEPTION 'adr064: % live body drifted (md5 %, expected %)', r.sig, md5(v_src), r.src_md5;
    END IF;
    v_new := pg_temp.adr064_rewrite(v_src, r.order_var);
    IF md5(v_new) <> r.new_md5 THEN
      RAISE EXCEPTION 'adr064: % result md5 %, expected %', r.sig, md5(v_new), r.new_md5;
    END IF;
    EXECUTE v_new;
  END LOOP;

  -- Plus aucun corps vivant ne porte l'ancienne règle de gain.
  IF EXISTS (SELECT 1 FROM pg_proc
              WHERE prosrc LIKE '%v_total * v_loyalty_multiplier / 1000%'
                AND proname <> 'finalize_order_v1'
                AND pronamespace <> pg_my_temp_schema()) THEN
    RAISE EXCEPTION 'adr064: a live money path still uses the 1-point-per-1000 rule';
  END IF;
END
$mig$;

DROP FUNCTION pg_temp.adr064_rewrite(text, text);

-- convert_loyalty_to_store_credit_v2 → v3, depuis le corps live.
DO $mig$
DECLARE
  v_src text;
  v_new text;
  v_pat text;
  v_rep text;
  v_n   int;
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(
             'public.convert_loyalty_to_store_credit_v2(uuid,integer,uuid)'::regprocedure), E'\r', ''),
           '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> '0638bbd02da9e9415df199d6f10e153e' THEN
    RAISE EXCEPTION 'adr064: convert_loyalty_to_store_credit_v2 live body drifted (md5 %)', md5(v_src);
  END IF;
  v_new := v_src;
  FOR v_pat, v_rep IN
    SELECT * FROM (VALUES
      ('public.convert_loyalty_to_store_credit_v2(',
       'public.convert_loyalty_to_store_credit_v3('),
      ('p_points % 100 <> 0 THEN',
       'p_points % public._loyalty_points_per_voucher_v1() <> 0 THEN'),
      ('''Points to convert must be a positive multiple of 100''',
       '''Points to convert must be a positive multiple of %'', public._loyalty_points_per_voucher_v1()'),
      ('-- REDEMPTION_RATE : même constante que complete_order (x10, cf. domain constants.ts).',
       '-- ADR-064 : même valeur qu''un bon à la caisse (paquets × valeur du bon).'),
      ('v_amount := p_points::numeric * 10;',
       'v_amount := public._loyalty_redemption_value_v1(p_points);'),
      ('''rpc_version'', ''v2''',
       '''rpc_version'', ''v3''')
    ) AS t(pat, rep)
  LOOP
    v_n := (length(v_new) - length(replace(v_new, v_pat, ''))) / length(v_pat);
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'adr064: convert pattern % expected once, found %', v_pat, v_n;
    END IF;
    v_new := replace(v_new, v_pat, v_rep);
  END LOOP;
  IF md5(v_new) <> '19f2169fbd44aa482a459040b9d6e3a3' THEN
    RAISE EXCEPTION 'adr064: convert v3 result md5 %', md5(v_new);
  END IF;
  EXECUTE v_new;
END
$mig$;

DROP FUNCTION public.convert_loyalty_to_store_credit_v2(uuid, integer, uuid);

COMMENT ON FUNCTION public.convert_loyalty_to_store_credit_v3(uuid, integer, uuid) IS
  'ADR-064 : conversion de points en avoir par paquets de loyalty_points_per_voucher, à la valeur d''un bon. Remplace la v2 (1 pt = 10 IDR, multiples de 100).';

REVOKE EXECUTE ON FUNCTION public.convert_loyalty_to_store_credit_v3(uuid, integer, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.convert_loyalty_to_store_credit_v3(uuid, integer, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.convert_loyalty_to_store_credit_v3(uuid, integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.convert_loyalty_to_store_credit_v3(uuid, integer, uuid) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
