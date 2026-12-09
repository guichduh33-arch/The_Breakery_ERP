// packages/domain/src/loyalty/redeemValue.ts
//
// ADR-064 décision 3 — les points s'utilisent par bons entiers :
// `pointsPerVoucher` points donnent un bon de `voucherValue` IDR.

import { DEFAULT_LOYALTY_CONFIG, type LoyaltyConfig } from './config.js';

/** Nombre de bons entiers que représentent des points. */
export function vouchersFromPoints(points: number, config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG): number {
  if (!Number.isFinite(points) || points <= 0 || config.pointsPerVoucher <= 0) return 0;
  return Math.floor(points / config.pointsPerVoucher);
}

/** Points consommés par un nombre de bons. */
export function vouchersToPoints(vouchers: number, config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG): number {
  if (!Number.isFinite(vouchers) || vouchers <= 0) return 0;
  return Math.floor(vouchers) * config.pointsPerVoucher;
}

/**
 * Valeur IDR d'un rachat de points. Seuls les bons entiers comptent : le
 * serveur refuse un nombre de points qui n'est pas un multiple du bon.
 */
export function pointsToValue(points: number, config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG): number {
  return vouchersFromPoints(points, config) * config.voucherValue;
}

/**
 * Bons utilisables sur un ticket : bornés par le solde du client et par le
 * montant restant à payer (un bon ne dépasse pas le total des articles).
 */
export function maxRedeemableVouchers(
  balance: number,
  itemsTotal: number,
  config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG,
): number {
  const byBalance = vouchersFromPoints(balance, config);
  if (!Number.isFinite(itemsTotal) || itemsTotal <= 0 || config.voucherValue <= 0) return 0;
  return Math.max(0, Math.min(byBalance, Math.floor(itemsTotal / config.voucherValue)));
}
