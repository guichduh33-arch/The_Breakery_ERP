import { DEFAULT_LOYALTY_CONFIG, type LoyaltyConfig } from './config.js';
import { pointsToValue } from './redeemValue.js';

export interface ValidationError {
  code: string;
  message: string;
}

/**
 * ADR-064 — miroir client des contrôles serveur du rachat : points positifs,
 * multiples du bon (« Points must be a multiple of N »), dans le solde, et
 * valeur du bon au plus égale au total des articles.
 */
export function validateRedeem(
  points: number,
  balance: number,
  items_total: number,
  customer_attached: boolean,
  config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG,
): ValidationError[] {
  if (points === 0) return [];

  const errors: ValidationError[] = [];

  if (!customer_attached) {
    errors.push({ code: 'customer_required', message: 'A customer must be attached to redeem points.' });
    return errors;
  }

  const step = config.pointsPerVoucher;
  if (!Number.isInteger(points) || points < 0 || points % step !== 0) {
    errors.push({ code: 'not_multiple_of_voucher', message: `Points must be a multiple of ${step}.` });
  }

  if (points > balance) {
    errors.push({ code: 'insufficient_balance', message: `Insufficient points balance (have ${balance}, need ${points}).` });
  }

  if (pointsToValue(points, config) > items_total) {
    errors.push({ code: 'exceeds_order_total', message: 'Voucher value exceeds order total.' });
  }

  return errors;
}
