-- ADR-053 — Une vente B2B entre dans les rapports de ventes à sa date de livraison.
--
-- Avant (ADR-049) : une commande B2B comptait à sa date de commande
-- (`created_at`), livrée ou non. Désormais :
-- - une commande B2B livrée compte au jour de sa livraison (`b2b_delivered_at`),
--   impayée ou soldée ; le règlement ne déplace pas la vente ;
-- - une commande B2B créée dans l'ERP et pas encore livrée n'entre dans aucun
--   rapport de ventes ; si sa livraison est retirée, elle en ressort ;
-- - une commande B2B importée (`created_via = 'import'`) n'a pas de suivi de
--   livraison : elle garde sa date de commande ;
-- - une commande B2B annulée reste hors des rapports.
-- La règle des ventes de caisse ne change pas. Le rapport PB1 lit toujours
-- `reporting_private.pb1_recognized_sales_v1` et n'est pas touché. L'écriture
-- comptable de la vente B2B garde sa date de commande (décision de Mamat du
-- 2026-12-02 : rapports seulement).
--
-- La projection partagée est remplacée en place, avec la même liste de
-- colonnes, pour la même raison qu'à l'ADR-049 : tous les rapports qui la
-- lisent suivent ensemble. Corps de départ : définition live, identique en dev
-- et en production au relevé du 2026-12-02.

CREATE OR REPLACE VIEW reporting_private.recognized_sales_v2 AS
 SELECT id,
    order_number,
    session_id,
    served_by,
    order_type,
    status,
    subtotal,
    tax_amount,
    total,
    idempotency_key,
    created_at,
    updated_at,
    paid_at,
    customer_id,
    loyalty_points_earned,
    loyalty_points_redeemed,
    loyalty_redemption_amount,
    table_number,
    created_via,
    waiter_id,
    sent_to_kitchen_at,
    discount_amount,
    discount_type,
    discount_value,
    discount_reason,
    discount_authorized_by,
    promotion_total,
    voided_at,
    voided_by,
    void_reason,
    is_held,
    notes,
    is_historical_import,
    import_reference,
    invoice_number,
    pickup_date,
    b2b_delivered_at,
    recipe_consumption_revision,
    financial_import_document_id,
    outstanding_at,
        CASE
            WHEN order_type = 'b2b'::order_type THEN COALESCE(b2b_delivered_at, created_at)
            WHEN outstanding_at IS NOT NULL THEN outstanding_at
            ELSE COALESCE(paid_at, created_at)
        END AS recognized_at
   FROM reporting_private.closed_pos_orders_v1 o
  WHERE status <> 'voided'::order_status AND voided_at IS NULL
    AND (
      (order_type = 'b2b'::order_type
        AND (b2b_delivered_at IS NOT NULL OR created_via = 'import')
        AND (outstanding_at IS NOT NULL
          OR (status = ANY (ARRAY['paid'::order_status, 'completed'::order_status, 'b2b_pending'::order_status]))))
      OR (order_type <> 'b2b'::order_type
        AND (outstanding_at IS NOT NULL
          OR (status = ANY (ARRAY['paid'::order_status, 'completed'::order_status]))))
    );
REVOKE ALL ON reporting_private.recognized_sales_v2 FROM PUBLIC, anon, authenticated;
