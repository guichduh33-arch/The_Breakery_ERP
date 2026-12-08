-- ADR-058, lot L3 (back-office), spécification 058x sections 6.4 à 6.8, 7 et
-- 12 — revue d'un jour de comptage de vitrine au back-office.
--
-- `get_display_day_review_v1(p_business_day)` (neuve), lecture seule. Droit :
-- propriétaire seul (famille `is_business_owner`), doctrine du comptage à
-- l'aveugle : l'attendu, l'écart et les manques de rejeu (commande, auteur)
-- ne se montrent qu'au propriétaire, comme `get_display_day_closing_v3`. Un
-- détenteur du droit de voir le stock n'y accède pas. Refus
-- `permission_denied` / P0003. Aucune session PIN exigée (écran du
-- back-office).
--
-- Écrite depuis le corps LIVE de `get_display_day_closing_v3` (dev V3,
-- 2026-12-07) et le schéma réel. Elle rend, pour le jour métier D :
--   * `count_active` : l'interrupteur `business_config.display_count_blocks_close` ;
--   * `closing` : le comptage (révision 1 = auteur et date de l'envoi,
--     dernière révision = numéro et date de la correction), sa complétude
--     (`stock_private.display_day_count_complete_v1`) et l'historique des
--     révisions ; NULL si aucun comptage ;
--   * `items` : par produit de la dernière révision — référence, reste compté
--     R (révision 1), reste corrigé R' (dernière révision, seulement s'il y a
--     une révision > 1), pièces manquantes (écart positif sur la dernière
--     révision, base `display` seulement), perte de règle (quantité, motif,
--     déclaration et statut), règle saisie au comptage et règle actuelle du
--     produit, remarque (motif, note, auteur) et sa déclaration avec son
--     statut (file ADR-041, table `stock_declarations`) ;
--   * `delight_reserve_created` : la réserve du jour D+1, créée par ce
--     comptage (entrée, vendu, expiré, reste) ;
--   * `delight_reserve_of_day` : la réserve du jour D (vendue le jour D,
--     expirée par ce comptage) ;
--   * `replay_shortfalls` : les manques de rejeu hors ligne du jour D, lignes
--     `audit_logs` `delight_reserve.shortfall` (jour lu dans
--     `metadata.business_day`), avec la commande quand la référence en est une.
-- Les déclarations d'expiration de la réserve n'ont pas de lien direct avec
-- la ligne de réserve (seule la clé d'idempotence les dérive) : la revue rend
-- la quantité expirée portée par la réserve, pas ces déclarations.

CREATE FUNCTION public.get_display_day_review_v1(p_business_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_first public.display_day_closings%ROWTYPE; v_header public.display_day_closings%ROWTYPE;
 v_active boolean; v_closing jsonb; v_items jsonb; v_history jsonb; v_next jsonb; v_today jsonb; v_short jsonb;
BEGIN
 IF public.get_current_profile_id() IS NULL
  OR NOT public.is_business_owner_v1() THEN
  RAISE EXCEPTION 'permission_denied' USING ERRCODE='P0003'; END IF;
 IF p_business_day IS NULL THEN RAISE EXCEPTION 'business_day_required' USING ERRCODE='22023'; END IF;
 SELECT display_count_blocks_close INTO v_active FROM public.business_config ORDER BY id LIMIT 1;

 SELECT * INTO v_first FROM public.display_day_closings WHERE business_day=p_business_day AND revision=1;
 IF FOUND THEN
  SELECT * INTO v_header FROM public.display_day_closings WHERE business_day=p_business_day
   ORDER BY revision DESC LIMIT 1;
  SELECT jsonb_agg(jsonb_build_object('closing_id',h.id,'revision',h.revision,'recorded_by',h.recorded_by,
    'recorded_by_name',u.full_name,'recorded_at',h.recorded_at,'correction_reason',h.correction_reason)
    ORDER BY h.revision)
  INTO v_history FROM public.display_day_closings h LEFT JOIN public.user_profiles u ON u.id=h.recorded_by
  WHERE h.business_day=p_business_day;
  v_closing:=jsonb_build_object('closing_id',v_first.id,'latest_closing_id',v_header.id,'revision',v_header.revision,
   'recorded_by',v_first.recorded_by,
   'recorded_by_name',(SELECT full_name FROM public.user_profiles WHERE id=v_first.recorded_by),
   'recorded_at',v_first.recorded_at,
   'corrected_at',CASE WHEN v_header.revision>1 THEN v_header.recorded_at END,
   'complete',stock_private.display_day_count_complete_v1(p_business_day),
   'history',COALESCE(v_history,'[]'::jsonb));
  -- Lignes de la dernière révision ; R lu sur la révision 1, remarques
  -- rattachées à la révision 1 (comme la v3 de la lecture du comptage).
  SELECT jsonb_agg(jsonb_build_object('product_id',i.product_id,'product_name',p.name,'unit',p.unit,
    'reference_basis',i.reference_basis,'day_end_rule',i.day_end_rule,'count_mode',i.count_mode,
    'product_day_end_rule',p.display_day_end_rule,'product_count_mode',p.display_count_mode,
    'expected_qty',i.expected_qty,
    'counted_qty',f.remaining_qty,
    'corrected_qty',CASE WHEN v_header.revision>1 THEN i.remaining_qty END,
    'variance',i.remaining_qty-i.expected_qty,
    'missing_qty',CASE WHEN i.reference_basis='display' THEN GREATEST(i.expected_qty-i.remaining_qty,0) END,
    'transfer_qty',i.transfer_qty,
    'rule_loss',CASE WHEN i.waste_qty>0 THEN jsonb_build_object('quantity',i.waste_qty,
       'reason_code',i.waste_reason_code,'reason',i.waste_reason,'declaration_id',i.waste_declaration_id,
       'declaration_status',d.status,'reviewed_at',d.reviewed_at,'rejection_reason',d.rejection_reason) END,
    'remark',(SELECT jsonb_build_object('waste_reason',r.waste_reason,'note',r.note,'missing_qty',r.missing_qty,
       'recorded_by',r.recorded_by,'recorded_by_name',ru.full_name,'recorded_at',r.recorded_at,
       'declaration_id',r.declaration_id,'declaration_status',rd.status,'declaration_quantity',rd.quantity,
       'reviewed_at',rd.reviewed_at,'rejection_reason',rd.rejection_reason)
      FROM public.display_day_count_remarks r
      JOIN public.stock_declarations rd ON rd.id=r.declaration_id
      LEFT JOIN public.user_profiles ru ON ru.id=r.recorded_by
      WHERE r.closing_id=v_first.id AND r.product_id=i.product_id))
    ORDER BY p.name,p.id)
  INTO v_items FROM public.display_day_closing_items i
  JOIN public.products p ON p.id=i.product_id
  LEFT JOIN public.display_day_closing_items f ON f.closing_id=v_first.id AND f.product_id=i.product_id
  LEFT JOIN public.stock_declarations d ON d.id=i.waste_declaration_id
  WHERE i.closing_id=v_header.id;
 END IF;

 SELECT jsonb_agg(jsonb_build_object('business_day',r.business_day,'product_id',r.product_id,'product_name',p.name,
   'quantity_in',r.quantity_in,'quantity_sold',r.quantity_sold,'quantity_expired',r.quantity_expired,
   'quantity_left',r.quantity_in-r.quantity_sold-r.quantity_expired,'source_closing_id',r.source_closing_id)
   ORDER BY p.name,p.id)
 INTO v_next FROM public.display_delight_reserve r JOIN public.products p ON p.id=r.product_id
 WHERE r.business_day=p_business_day+1;
 SELECT jsonb_agg(jsonb_build_object('business_day',r.business_day,'product_id',r.product_id,'product_name',p.name,
   'quantity_in',r.quantity_in,'quantity_sold',r.quantity_sold,'quantity_expired',r.quantity_expired,
   'quantity_left',r.quantity_in-r.quantity_sold-r.quantity_expired,'source_closing_id',r.source_closing_id)
   ORDER BY p.name,p.id)
 INTO v_today FROM public.display_delight_reserve r JOIN public.products p ON p.id=r.product_id
 WHERE r.business_day=p_business_day;

 -- Manques de rejeu : trace écrite par le helper de vente (famille
 -- `_record_sale_stock`), jour métier dans `metadata`, quantités dans `payload`.
 SELECT jsonb_agg(jsonb_build_object('audit_id',a.id,'product_id',(a.metadata->>'product_id')::uuid,
   'product_name',p.name,'requested',(a.payload->>'requested')::numeric,
   'taken_from_reserve',(a.payload->>'taken_from_reserve')::numeric,'shortfall',(a.payload->>'shortfall')::numeric,
   'reference_type',a.entity_type,'reference_id',a.entity_id,'order_number',o.order_number,
   'actor_id',a.actor_id,'recorded_at',a.created_at)
   ORDER BY a.created_at,a.id)
 INTO v_short FROM public.audit_logs a
 LEFT JOIN public.products p ON p.id=(a.metadata->>'product_id')::uuid
 LEFT JOIN public.orders o ON a.entity_type='order' AND o.id=a.entity_id
 -- Comparaison en date ; le CASE garantit que le cast ne touche que les
 -- lignes de manque (l'ordre d'évaluation d'un AND n'est pas garanti).
 WHERE a.action='delight_reserve.shortfall'
   AND CASE WHEN a.action='delight_reserve.shortfall' THEN (a.metadata->>'business_day')::date END=p_business_day;

 RETURN jsonb_build_object('business_day',p_business_day,'count_active',COALESCE(v_active,false),
  'closing',v_closing,'items',COALESCE(v_items,'[]'::jsonb),
  'delight_reserve_created',COALESCE(v_next,'[]'::jsonb),'delight_reserve_of_day',COALESCE(v_today,'[]'::jsonb),
  'replay_shortfalls',COALESCE(v_short,'[]'::jsonb));
END $function$;

REVOKE ALL ON FUNCTION public.get_display_day_review_v1(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_display_day_review_v1(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_display_day_review_v1(date) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
