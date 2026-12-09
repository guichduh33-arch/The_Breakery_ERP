// packages/domain/src/loyalty/earnPoints.ts
//
// ADR-064 décision 1 — 1 point par tranche COMPLÈTE de montant éligible.
// Plus de multiplicateur de palier ni de catégorie (décision 4) : la catégorie
// client ne fait qu'ouvrir ou fermer le programme (loyalty_enabled).
// Le serveur (_loyalty_points_for_order_v1) fait foi ; ces fonctions servent
// la prévision affichée en caisse.

import { DEFAULT_LOYALTY_CONFIG, type LoyaltyConfig } from './config.js';

/** Points gagnés pour un montant éligible : FLOOR(eligible / tranche). */
export function pointsFor(eligible: number, config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG): number {
  if (!Number.isFinite(eligible) || eligible <= 0) return 0;
  if (!Number.isFinite(config.trancheAmount) || config.trancheAmount <= 0) return 0;
  return Math.floor(eligible / config.trancheAmount);
}

/**
 * Montant éligible qu'il manque pour gagner le point suivant. Toujours entre
 * 1 et la tranche : un montant pile sur une tranche demande une tranche entière.
 */
export function amountToNextPoint(eligible: number, config: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG): number {
  const tranche = config.trancheAmount;
  if (!Number.isFinite(tranche) || tranche <= 0) return 0;
  if (!Number.isFinite(eligible) || eligible <= 0) return tranche;
  return tranche - (eligible % tranche);
}
