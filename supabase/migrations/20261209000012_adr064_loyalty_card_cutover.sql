-- ADR-064 (choix de méthode « Une commande payée avant la mise en service ne
-- touche plus aux points ») — instant de mise en service de la carte à dix
-- points, et remboursement / annulation des commandes antérieures.
--
-- Problème corrigé : la remise à zéro (20261209000005) a mis chaque solde à 0.
-- Pour une commande payée AVANT :
--   * la reprise des points gagnés n'avait plus de solde à reprendre : la garde
--     P0020 'loyalty_points_unavailable' bloquait le remboursement et l'annulation ;
--   * la restitution d'un rachat rendait des points de l'ancienne règle
--     (paquets de 100 à 10 IDR) qui valent désormais 3 000 IDR chacun.
--
-- 1. business_config.loyalty_card_since : instant de la remise à zéro. Posé une
--    seule fois (si NULL). Sur une base qui vient de passer 20261209000005, c'est
--    l'horodatage des mouvements 'ADR-064 reset' (même transaction, même now()) ;
--    sans aucun mouvement (aucun client n'avait de points, cas de la base dev),
--    l'instant d'application de cette migration.
-- 2. public._loyalty_before_card_v1(timestamptz) : helper interne. L'instant où
--    une commande a gagné ou racheté des points est COALESCE(outstanding_at,
--    paid_at) : la vente différée crédite et rachète à la mise en compte
--    (finalize_order), avant son règlement qui pose paid_at.
-- 3. refund_order_rpc_v15 → v16 et void_order_rpc_v14 → v15 (publiques, donc
--    nouveau numéro + DROP de l'ancienne, corps live, substitutions comptées,
--    empreintes avant/après) : commande antérieure → aucun mouvement de points
--    (ni reprise, ni restitution, loyalty_points_restored = 0,
--    loyalty_redemption_restored_amount = 0, aucune ligne 'refund' au journal des
--    points). Tout calcul d'argent est inchangé.
-- 4. create_sale_journal_entry (fonction de trigger, interne) modifiée sur place
--    comme les fonctions privées de 20261209000004 : l'écriture d'annulation ne
--    recrédite plus la dette de fidélité d'une commande antérieure.
--
-- Comptabilité (vérifiée sur les corps live) :
--   * vente avec rachat : DR LOYALTY_LIABILITY / CR SALE_DISCOUNT au paiement
--     (montant du rachat) ; la JE de vente porte le reste payé.
--   * remboursement : fn_create_je_for_refund contre-passe le chiffre d'affaires
--     et la taxe contre les moyens de remboursement (refunds.total, inchangé), puis
--     ajoute DR SALE_DISCOUNT / CR LOYALTY_LIABILITY pour
--     loyalty_redemption_restored_amount. Avec 0 pour une commande antérieure, ces
--     deux lignes ne sont pas écrites : la JE reste équilibrée (CA + taxe = argent
--     rendu) et le rachat reste consommé, comme les points qui ne reviennent pas.
--     fn_create_je_for_refund n'a donc pas à changer.
--   * annulation : le trigger create_sale_journal_entry contre-passait TOUJOURS le
--     rachat (DR SALE_DISCOUNT / CR LOYALTY_LIABILITY) — il aurait recréé une dette
--     pour des points qui ne sont pas rendus. Pour une commande antérieure, ces deux
--     lignes (équilibrées entre elles) sont omises ; le reste de la JE d'annulation
--     (CA + taxe contre paiements) est inchangé et équilibré.
--   * l'argent rendu au client ne dépend pas des points : refund_order calcule
--     refunds.total sur le prix payé (rachat déjà déduit), void rend order.total.
--
-- Appelants repointés : EF refund-order (refund_order_rpc_v16) et void-order
-- (void_order_rpc_v15) — redéploiement des deux EF requis. Le hors-ligne ne
-- rejoue ni remboursement ni annulation (aucun kind d'outbox concerné).
-- refund_order_rpc_v14 et void_order_rpc_v13, versions antérieures restées en
-- base (aucun appelant applicatif, service_role seul), ne sont pas modifiées.

ALTER TABLE public.business_config
  ADD COLUMN IF NOT EXISTS loyalty_card_since timestamptz;

COMMENT ON COLUMN public.business_config.loyalty_card_since IS
  'ADR-064 — instant de la remise à zéro des points (carte à dix points). Une commande payée avant ne touche plus aux points au remboursement ni à l''annulation. Posé une fois par migration ; ne pas modifier.';

UPDATE public.business_config
   SET loyalty_card_since = COALESCE(
         (SELECT min(lt.created_at) FROM public.loyalty_transactions lt
           WHERE lt.transaction_type = 'adjust' AND lt.description = 'ADR-064 reset'),
         now())
 WHERE id = 1
   AND loyalty_card_since IS NULL;

DO $mig$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.business_config WHERE id = 1 AND loyalty_card_since IS NOT NULL) THEN
    RAISE EXCEPTION 'adr064: business_config.loyalty_card_since not set';
  END IF;
END
$mig$;

CREATE OR REPLACE FUNCTION public._loyalty_before_card_v1(p_at timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(p_at < (SELECT bc.loyalty_card_since FROM public.business_config bc WHERE bc.id = 1), false);
$$;

COMMENT ON FUNCTION public._loyalty_before_card_v1(timestamptz) IS
  'ADR-064 — vrai si l''instant (COALESCE(outstanding_at, paid_at) d''une commande) précède la mise en service de la carte à dix points. Helper interne des reversals.';

REVOKE EXECUTE ON FUNCTION public._loyalty_before_card_v1(timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._loyalty_before_card_v1(timestamptz) FROM anon;
REVOKE EXECUTE ON FUNCTION public._loyalty_before_card_v1(timestamptz) FROM authenticated;

CREATE FUNCTION pg_temp.adr064_apply(p_sig text, p_src_md5 text, p_new_md5 text, p_subs text[][])
 RETURNS void
 LANGUAGE plpgsql
AS $fn$
DECLARE
  v_src text;
  v_new text;
  v_pat text;
  v_n   int;
  i     int;
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(p_sig::regprocedure), E'\r', ''),
                          '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> p_src_md5 THEN
    RAISE EXCEPTION 'adr064: % live body drifted (md5 %, expected %)', p_sig, md5(v_src), p_src_md5;
  END IF;
  v_new := v_src;
  FOR i IN 1 .. array_length(p_subs, 1) LOOP
    -- Un checkout Windows (autocrlf) met des CR dans les motifs multi-lignes.
    v_pat := replace(p_subs[i][1], E'\r', '');
    v_n := (length(v_new) - length(replace(v_new, v_pat, ''))) / length(v_pat);
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'adr064: % pattern % expected once, found %', p_sig, v_pat, v_n;
    END IF;
    v_new := replace(v_new, v_pat, replace(p_subs[i][2], E'\r', ''));
  END LOOP;
  IF md5(v_new) <> p_new_md5 THEN
    RAISE EXCEPTION 'adr064: % result md5 %, expected %', p_sig, md5(v_new), p_new_md5;
  END IF;
  EXECUTE v_new;
END
$fn$;

-- refund_order_rpc_v15 → v16.
SELECT pg_temp.adr064_apply(
  'public.refund_order_rpc_v15(uuid,jsonb,jsonb,text,uuid,uuid,uuid,text,uuid)',
  '1e149ab9426ddf48b05f2f83eaafb76f',
  '67c144a3aa0b6ef66686cf89acc197d5',
  ARRAY[
    ARRAY[$p$public.refund_order_rpc_v15($p$, $p$public.refund_order_rpc_v16($p$],
    ARRAY[$p$  IF v_prior_refunds + v_refund_total > v_order.total THEN$p$,
          $p$  -- ADR-064 : commande payée avant la carte à dix points → aucun mouvement de
  -- points (ni reprise du gain, ni restitution du rachat). L'argent rendu ne change pas.
  IF public._loyalty_before_card_v1(COALESCE(v_order.outstanding_at, v_order.paid_at)) THEN
    v_pts_to_restore := 0; v_redemption_restored := 0; v_pts_to_deduct := 0;
  END IF;
  IF v_prior_refunds + v_refund_total > v_order.total THEN$p$],
    ARRAY[$p$'rpc_version', 'v14-redemption-refund'$p$, $p$'rpc_version', 'v16-loyalty-card-cutover'$p$]
  ]);

DROP FUNCTION public.refund_order_rpc_v15(uuid, jsonb, jsonb, text, uuid, uuid, uuid, text, uuid);

-- void_order_rpc_v14 → v15.
SELECT pg_temp.adr064_apply(
  'public.void_order_rpc_v14(uuid,text,uuid,uuid,uuid,text,uuid)',
  'd8c5984bb4f2be59d6792a91d3693159',
  '8e228afe77a3f80a00eb10324cd2a187',
  ARRAY[
    ARRAY[$p$public.void_order_rpc_v14($p$, $p$public.void_order_rpc_v15($p$],
    ARRAY[$p$  v_cons RECORD;
$p$, $p$  v_cons RECORD;
  v_points_move BOOLEAN;
$p$],
    ARRAY[$p$  IF v_order.customer_id IS NOT NULL THEN
    SELECT loyalty_points INTO v_loyalty_now FROM customers WHERE id=v_order.customer_id FOR UPDATE;$p$,
          $p$  -- ADR-064 : commande payée avant la carte à dix points → aucun mouvement de
  -- points (ni reprise du gain, ni restitution du rachat). L'argent rendu ne change pas.
  v_points_move := NOT public._loyalty_before_card_v1(COALESCE(v_order.outstanding_at, v_order.paid_at));
  IF v_order.customer_id IS NOT NULL AND v_points_move THEN
    SELECT loyalty_points INTO v_loyalty_now FROM customers WHERE id=v_order.customer_id FOR UPDATE;$p$],
    ARRAY[$p$  IF v_order.customer_id IS NOT NULL AND v_order.loyalty_points_redeemed>0 THEN$p$,
          $p$  IF v_order.customer_id IS NOT NULL AND v_order.loyalty_points_redeemed>0 AND v_points_move THEN$p$],
    ARRAY[$p$  IF v_order.customer_id IS NOT NULL AND v_order.loyalty_points_earned>0 THEN$p$,
          $p$  IF v_order.customer_id IS NOT NULL AND v_order.loyalty_points_earned>0 AND v_points_move THEN$p$],
    ARRAY[$p$'rpc_version', 'v13-loyalty-refund'$p$, $p$'rpc_version', 'v15-loyalty-card-cutover'$p$]
  ]);

DROP FUNCTION public.void_order_rpc_v14(uuid, text, uuid, uuid, uuid, text, uuid);

-- Trigger d'écriture de vente / d'annulation, modifié sur place (même nom).
SELECT pg_temp.adr064_apply(
  'public.create_sale_journal_entry()',
  '76cd456dc30897a824e006b92444c017',
  'c5bc3a7fadbc515cea0eb179f5e73c7c',
  ARRAY[
    ARRAY[$p$    IF COALESCE(NEW.loyalty_redemption_amount,0)>0 THEN$p$,
          $p$    -- ADR-064 : une commande payée avant la carte à dix points ne rend pas ses
    -- points à l'annulation : la dette de fidélité n'est pas recréée.
    IF COALESCE(NEW.loyalty_redemption_amount,0)>0
       AND NOT public._loyalty_before_card_v1(COALESCE(NEW.outstanding_at, NEW.paid_at)) THEN$p$]
  ]);

DROP FUNCTION pg_temp.adr064_apply(text, text, text, text[][]);

COMMENT ON FUNCTION public.refund_order_rpc_v16(uuid, jsonb, jsonb, text, uuid, uuid, uuid, text, uuid) IS
  'ADR-064 — v15 + commande payée avant business_config.loyalty_card_since : aucun mouvement de points, argent inchangé. Appelant : EF refund-order (service_role).';
COMMENT ON FUNCTION public.void_order_rpc_v15(uuid, text, uuid, uuid, uuid, text, uuid) IS
  'ADR-064 — v14 + commande payée avant business_config.loyalty_card_since : aucun mouvement de points, argent inchangé. Appelant : EF void-order (service_role).';

-- Droits identiques aux versions remplacées : service_role seul.
REVOKE EXECUTE ON FUNCTION public.refund_order_rpc_v16(uuid, jsonb, jsonb, text, uuid, uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.refund_order_rpc_v16(uuid, jsonb, jsonb, text, uuid, uuid, uuid, text, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.refund_order_rpc_v16(uuid, jsonb, jsonb, text, uuid, uuid, uuid, text, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.refund_order_rpc_v16(uuid, jsonb, jsonb, text, uuid, uuid, uuid, text, uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.void_order_rpc_v15(uuid, text, uuid, uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.void_order_rpc_v15(uuid, text, uuid, uuid, uuid, text, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.void_order_rpc_v15(uuid, text, uuid, uuid, uuid, text, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.void_order_rpc_v15(uuid, text, uuid, uuid, uuid, text, uuid) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
