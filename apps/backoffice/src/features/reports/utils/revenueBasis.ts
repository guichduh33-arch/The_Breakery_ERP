// apps/backoffice/src/features/reports/utils/revenueBasis.ts
//
// Lot A (audit des rapports, 2026-12-04) — la base du chiffre d'affaires, dite
// sur chaque rapport de vente.
//
// Les rapports de vente ne calculent pas tous le même « Revenue », et c'est
// voulu : un rapport par article ne peut lire que des LIGNES, un rapport par
// vendeur ou par client lit des COMMANDES. Les deux ne se recoupent pas — la
// remise de commande, la promotion et les points ne descendent pas sur les
// lignes. Ce qui n'était pas voulu, c'est de le taire : un gérant qui compare
// deux rapports voisins y voyait une erreur.
//
// Deux bases, relevées sur les corps live du 2026-12-04 :
//  · COMMANDE — `SUM(o.total)` sur `reporting_private.recognized_sales_v2` :
//    sales_by_customer, sales_by_origin, sales_by_staff, sales_by_table,
//    staff_performance, sales_by_hour_range, daily_sales. Le total d'une
//    commande porte la PB1 dans les deux régimes de taxe (incluse : extraite du
//    prix ; exclusive : ajoutée). Aucune de ces fonctions ne déduit les
//    remboursements partiels, sauf `get_daily_sales` pour son « Net ».
//  · LIGNE — `SUM(oi.line_total)` hors lignes annulées et cadeaux promo :
//    sales_by_category, sales_by_product, combo_sales. La ligne est au prix
//    du menu, remise de ligne déduite : la PB1 n'y est que si les prix sont
//    saisis taxe incluse (`business_config.tax_inclusive`).
//
// Commun aux deux : commandes annulées exclues, vente B2B comptée le jour de
// sa livraison (ADR-053).
//
// Le texte est de l'interface : en anglais.

export const REVENUE_BASIS = {
  order:
    'Revenue basis: order totals after every discount, PB1 included. '
    + 'Voided orders excluded, refunds not deducted. B2B counts on its delivery day.',
  line:
    'Revenue basis: item lines after line discounts, before order discounts, promotions and points. '
    + 'PB1 inside only when menu prices include tax. Voided orders, cancelled items and free promo items excluded. '
    + 'B2B counts on its delivery day.',
  dailyNet:
    'Revenue basis: order totals after every discount, PB1 included; net revenue also deducts partial refunds. '
    + 'Category and product cards read item lines, before order discounts. B2B counts on its delivery day.',
} as const;

export type RevenueBasis = keyof typeof REVENUE_BASIS;
