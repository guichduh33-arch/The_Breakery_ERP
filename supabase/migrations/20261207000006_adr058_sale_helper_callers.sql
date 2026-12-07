-- ADR-058, lot L1a, spécification 058x section 5 — tous les appelants du
-- helper de vente passent à `_record_sale_stock_v2` ; `_record_sale_stock_v1`
-- est supprimé dans cette même migration (aucun chemin ne garde le refus de
-- vitrine, décision 3).
--
-- Appelants relevés dans les corps live (`pg_proc.prosrc`) du dev V3 le
-- 2026-12-07 :
--   * `stock_private.complete_order_with_payment_v33` — façade money-path
--     courante (ventes directes, cadeaux) ;
--   * `stock_private.pay_existing_order_v24` — encaissement d'une commande
--     existante, rejeu hors ligne compris ;
--   * `pos_deferred_private.finalize_order_v4` — finalisation différée
--     (appelée par `defer_pos_order_v6`) ;
--   * `pos_deferred_private.finalize_order_v1` — aucun appelant live, mais
--     corps live qui appelle le helper : basculé pour ne laisser aucun appel
--     vers une fonction supprimée ;
--   * `update_b2b_pickup_v4` — enlèvement B2B ;
--   * `apply_historical_import_v5` — import historique.
-- L'édition B2B et les commandes B2B ne déstockent plus au moment de
-- l'édition (aucun appel live) ; leur déstockage passe par l'enlèvement.
--
-- Méthode (précédents 20261114000004 et 20261118000006) : corps live lus,
-- normalisés (retours chariot, espaces de fin de ligne), empreinte vérifiée,
-- substitutions comptées, empreinte du résultat vérifiée, puis
-- `CREATE OR REPLACE` du même nom et de la même signature. Les quatre
-- fonctions internes (`stock_private`, `pos_deferred_private`) n'ont aucun
-- grant applicatif. `update_b2b_pickup_v4` et `apply_historical_import_v5`
-- sont publiées : leur contrat (arguments, retour, droits) ne change pas,
-- seule la cible interne de l'appel est renommée, avec les mêmes arguments.
--
-- Substitutions :
--   1. partout : `_record_sale_stock_v1(` → `_record_sale_stock_v2(` ;
--   2. composant de combo (façade, encaissement, finalisation) : la source de
--      vitrine est passée au helper par `_delight_sale_source_v1(combo,
--      composant)` ; à l'encaissement et à la finalisation, le drapeau de
--      rejeu hors ligne aussi (spécification, section 5, « Rejeu hors ligne ») ;
--   3. façade seulement : les trois pré-contrôles de vitrine (composant de
--      combo, produit, ingrédient de modificateur) ne refusent plus. Pour
--      l'ingrédient de modificateur en vitrine, plus aucune garde de quantité
--      (le helper ne contrôle pas non plus le stock général d'un produit de
--      vitrine, comme avant).
-- Les commentaires insérés sont des `/* */` : les corps live portent
-- plusieurs instructions par ligne.

CREATE FUNCTION pg_temp.adr058_rewrite(p_src text, p_kind text)
 RETURNS text
 LANGUAGE plpgsql
AS $fn$
DECLARE
  v_new text := p_src;
  v_n   int;
  v_pat text;
  v_exp int := CASE p_kind WHEN 'single' THEN 1 ELSE 5 END;
BEGIN
  v_n := (SELECT count(*) FROM regexp_matches(v_new, '_record_sale_stock_v1\(', 'g'));
  IF v_n <> v_exp THEN
    RAISE EXCEPTION 'adr058: % helper calls expected, found %', p_kind, v_n;
  END IF;
  v_new := replace(v_new, '_record_sale_stock_v1(', '_record_sale_stock_v2(');

  IF p_kind = 'facade' THEN
    v_n := (SELECT count(*) FROM regexp_matches(v_new, '''POS combo sale'',', 'g'));
    IF v_n <> 1 THEN RAISE EXCEPTION 'adr058: facade combo anchor expects 1, found %', v_n; END IF;
    v_new := replace(v_new, '''POS combo sale'',',
      '''POS combo sale'', p_display_source := public._delight_sale_source_v1(v_product_id, v_cmp.id),');

    v_pat := 'IF NOT v_allow_negative\s+AND COALESCE\(\(SELECT quantity FROM display_stock WHERE product_id = v_comp_product\.id\), 0\) < v_comp_qty THEN\s+RAISE EXCEPTION ''Insufficient display stock for combo component % \(need %\)'',\s+v_comp_product\.name, v_comp_qty USING ERRCODE = ''P0002'';\s+END IF;';
    v_n := (SELECT count(*) FROM regexp_matches(v_new, v_pat, 'g'));
    IF v_n <> 1 THEN RAISE EXCEPTION 'adr058: combo display precheck expects 1, found %', v_n; END IF;
    v_new := regexp_replace(v_new, v_pat, 'NULL; /* ADR-058 : la vitrine ne bloque plus la vente. */');

    v_pat := 'IF NOT v_allow_negative\s+AND COALESCE\(\(SELECT quantity FROM display_stock WHERE product_id = v_product\.id\), 0\) < v_quantity THEN\s+RAISE EXCEPTION ''Insufficient display stock for product % \(need %\)'',\s+v_product\.name, v_quantity USING ERRCODE = ''P0002'';\s+END IF;';
    v_n := (SELECT count(*) FROM regexp_matches(v_new, v_pat, 'g'));
    IF v_n <> 1 THEN RAISE EXCEPTION 'adr058: product display precheck expects 1, found %', v_n; END IF;
    v_new := regexp_replace(v_new, v_pat, 'NULL; /* ADR-058 : la vitrine ne bloque plus la vente. */');

    v_pat := 'IF v_ing_is_display THEN\s+SELECT quantity INTO v_ing_stock FROM display_stock WHERE product_id = v_ing\.product_id;\s+END IF;';
    v_n := (SELECT count(*) FROM regexp_matches(v_new, v_pat, 'g'));
    IF v_n <> 1 THEN RAISE EXCEPTION 'adr058: modifier display precheck expects 1, found %', v_n; END IF;
    v_new := regexp_replace(v_new, v_pat,
      'IF v_ing_is_display THEN v_ing_track := false; /* ADR-058 : la vitrine ne bloque plus la vente. */ END IF;');
  ELSIF p_kind = 'pay' THEN
    v_n := (SELECT count(*) FROM regexp_matches(v_new, '''POS combo sale \(pay existing\)'',', 'g'));
    IF v_n <> 1 THEN RAISE EXCEPTION 'adr058: pay combo anchor expects 1, found %', v_n; END IF;
    v_new := replace(v_new, '''POS combo sale (pay existing)'',',
      '''POS combo sale (pay existing)'', p_display_source := public._delight_sale_source_v1(v_item.product_id, v_cmp.id), p_offline_replay := p_offline_replay,');
  END IF;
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
       'facade', 'd96b57d73339e0fd5e5a926e2f558f99', 'f71275eda44957ff5b82ee219a654a0f'),
      ('stock_private.pay_existing_order_v24(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean,boolean)',
       'pay', '1f7f75b0f743411a64724b4e9eece2a9', '9165be009f64bce00f1345c8127971c7'),
      ('pos_deferred_private.finalize_order_v4(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean)',
       'pay', '844bcb67d12583617477012e6d19a57a', '629688d4d1bf8059b2826e712be69561'),
      ('pos_deferred_private.finalize_order_v1(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean)',
       'pay', 'f8f64c0e928c403925ed8884295a5a6d', '5d424261dea4537987e9f54f04a573d4'),
      ('public.update_b2b_pickup_v4(uuid,date,boolean)',
       'single', 'eee5fd115f558b3205efcb2352708046', '6aad28d5c7dcc6237c16c6b9f383ea26'),
      ('public.apply_historical_import_v5(jsonb,text,uuid)',
       'single', '911ddcd7ba5755f89574b45a51f5bd51', '3632b338f36ecbc4f91727a2655ef39b')
    ) AS t(sig, kind, src_md5, new_md5)
  LOOP
    v_src := regexp_replace(replace(pg_get_functiondef(r.sig::regprocedure), E'\r', ''),
                            '[ \t]+\n', E'\n', 'g');
    IF md5(v_src) <> r.src_md5 THEN
      RAISE EXCEPTION 'adr058: % live body drifted (md5 %, expected %)', r.sig, md5(v_src), r.src_md5;
    END IF;
    v_new := pg_temp.adr058_rewrite(v_src, r.kind);
    IF md5(v_new) <> r.new_md5 THEN
      RAISE EXCEPTION 'adr058: % result md5 %, expected %', r.sig, md5(v_new), r.new_md5;
    END IF;
    EXECUTE v_new;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_proc
              WHERE prosrc ILIKE '%\_record\_sale\_stock\_v1%'
                AND proname <> '_record_sale_stock_v1'
                AND pronamespace <> pg_my_temp_schema()) THEN
    RAISE EXCEPTION 'adr058: a caller of _record_sale_stock_v1 remains';
  END IF;
END
$mig$;

DROP FUNCTION public._record_sale_stock_v1(uuid, numeric, uuid, uuid, text, movement_type, text, text, boolean);
DROP FUNCTION pg_temp.adr058_rewrite(text, text);
