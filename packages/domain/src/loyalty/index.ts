export * from './types.js';
export { DEFAULT_LOYALTY_CONFIG, normalizeLoyaltyConfig, type LoyaltyConfig } from './config.js';
export { pointsFor, amountToNextPoint } from './earnPoints.js';
export { pointsToValue, vouchersFromPoints, vouchersToPoints, maxRedeemableVouchers } from './redeemValue.js';
export { validateRedeem, type ValidationError as LoyaltyValidationError } from './validateRedeem.js';
export {
  previewLoyaltyEligibleAmount,
  type LoyaltyEligibleInput,
  type LoyaltyEligibleProduct,
  type LoyaltyPromotionScope,
} from './eligibleAmount.js';
