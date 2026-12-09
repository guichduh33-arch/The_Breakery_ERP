// packages/domain/src/loyalty/config.ts
//
// ADR-064 — les trois réglages du programme de fidélité. Ils vivent sur
// `business_config` (loyalty_tranche_amount, loyalty_points_per_voucher,
// loyalty_voucher_value), écrits par la seule RPC `set_loyalty_settings_v1`.
// Le domaine reste sans IO : chaque fonction reçoit la configuration lue par
// l'application, avec repli sur les valeurs de l'ADR.

export interface LoyaltyConfig {
  /** Montant éligible (IDR) d'une tranche complète qui donne 1 point. */
  trancheAmount: number;
  /** Nombre de points d'un bon d'achat. */
  pointsPerVoucher: number;
  /** Valeur (IDR) d'un bon d'achat. */
  voucherValue: number;
}

/** Valeurs de l'ADR-064 : 1 point par 50 000 IDR, 10 points = un bon de 30 000 IDR. */
export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfig = Object.freeze({
  trancheAmount: 50_000,
  pointsPerVoucher: 10,
  voucherValue: 30_000,
});

function positive(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Normalise une ligne lue en base (numeric peut arriver en chaîne). Une valeur
 * absente ou invalide retombe sur la valeur de l'ADR, champ par champ : une
 * lecture de configuration ne doit jamais bloquer un encaissement.
 */
export function normalizeLoyaltyConfig(raw: {
  loyalty_tranche_amount?: unknown;
  loyalty_points_per_voucher?: unknown;
  loyalty_voucher_value?: unknown;
} | null | undefined): LoyaltyConfig {
  const ppv = positive(raw?.loyalty_points_per_voucher);
  return {
    trancheAmount: positive(raw?.loyalty_tranche_amount) ?? DEFAULT_LOYALTY_CONFIG.trancheAmount,
    pointsPerVoucher: ppv !== null && Number.isInteger(ppv) ? ppv : DEFAULT_LOYALTY_CONFIG.pointsPerVoucher,
    voucherValue: positive(raw?.loyalty_voucher_value) ?? DEFAULT_LOYALTY_CONFIG.voucherValue,
  };
}
