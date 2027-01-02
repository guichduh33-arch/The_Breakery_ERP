// packages/domain/src/payment/splitShares.ts
// Partage d'une addition par articles. Les prix des lignes ne font pas le total :
// remise, promotion, bon et taxe s'y ajoutent. Chaque payeur prend donc une part
// du total réel, proportionnelle à ce qu'il a choisi.

import type { PaymentMethod, Tender } from '../types/index.js';

/** Parts entières dont la somme vaut exactement `total` ; un poids nul ne paie rien. */
export function splitByWeight(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!(total > 0) || !(sum > 0)) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  const last = weights.reduce((found, w, i) => (w > 0 ? i : found), 0);
  parts[last] = parts[last]! + total - parts.reduce((s, p) => s + p, 0);
  return parts;
}

export interface SplitPayment { method: PaymentMethod; amount: number; received?: number }

/**
 * Règlements d'un partage. Le serveur n'accepte un rendu de monnaie que sur le
 * DERNIER règlement : le dernier payeur en espèces qui en reçoit un passe en fin
 * de liste. Les autres sont enregistrés au montant dû — leur monnaie a déjà été
 * rendue devant eux, le tiroir contient le même montant.
 */
export function buildSplitTenders(payments: readonly SplitPayment[]): Tender[] {
  const due = payments.filter((p) => p.amount > 0);
  const givesChange = (p: SplitPayment): boolean => p.method === 'cash' && (p.received ?? p.amount) > p.amount;
  const last = due.filter(givesChange).at(-1);
  const ordered = last ? [...due.filter((p) => p !== last), last] : due;
  return ordered.map((p) => {
    if (p.method !== 'cash') return { method: p.method, amount: p.amount };
    if (p !== last) return { method: 'cash', amount: p.amount, cash_received: p.amount };
    return { method: 'cash', amount: p.amount, cash_received: p.received!, change_given: p.received! - p.amount };
  });
}
