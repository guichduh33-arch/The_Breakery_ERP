// Lot F6-03 (audit Finance 2026-11-30) — « Cash on hand » a une seule
// définition : 1110 + 11101 + 1111 + 1117, comme `_dashboard_cash_on_hand_v3`.
// « Cash & safe » reçoit aussi 1118 (réserve bancaire) et 1119 (tiroir) : ils
// restent visibles comme caisses, mais n'entrent pas dans le total.

import { describe, expect, it } from 'vitest';
import {
  CASH_ON_HAND_CODES, cashOnHandParts, cashOnHandTotal,
} from '@/features/accounting/utils/cashOnHand.js';

const TREASURY = [
  { code: '1110',  balance: 4_000_000 },
  { code: '11101', balance: 10_000_000 },
  { code: '1111',  balance: 1_500_000 },
  { code: '1117',  balance: 5_000_000 },
  { code: '1118',  balance: 50_000_000 },
  { code: '1119',  balance: 750_000 },
];

describe('cash on hand', () => {
  it('sums the four cash wallets the dashboard sums, nothing else', () => {
    expect(CASH_ON_HAND_CODES).toEqual(['1110', '11101', '1111', '1117']);
    expect(cashOnHandTotal(TREASURY)).toBe(20_500_000);
  });

  it('gives the same total from the dashboard wallets payload', () => {
    const dashboard = TREASURY.filter((w) => (CASH_ON_HAND_CODES as readonly string[]).includes(w.code));
    expect(cashOnHandTotal(dashboard)).toBe(cashOnHandTotal(TREASURY));
  });

  it('breaks the total down per wallet with its shared label, missing ones at zero', () => {
    const parts = cashOnHandParts([{ code: '11101', balance: 10_000_000 }]);
    expect(parts.map((p) => [p.code, p.label, p.balance])).toEqual([
      ['1110', 'Cash to deposit', 0],
      ['11101', 'Safe', 10_000_000],
      ['1111', 'Petty Cash', 0],
      ['1117', 'Small Money', 0],
    ]);
  });
});
