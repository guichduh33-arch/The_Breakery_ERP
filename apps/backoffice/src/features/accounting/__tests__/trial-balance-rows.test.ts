// Lot F6-01 (audit Finance 2026-11-30) — identité de la balance à quatre
// colonnes : sur chaque ligne, au sens normal du compte,
//   compte débiteur  : Opening + Debit − Credit = Closing
//   compte créditeur : Opening − Debit + Credit = Closing
// Convention lue dans `get_trial_balance_v6` (voir trialBalanceRows.ts).

import { describe, expect, it } from 'vitest';
import type { TrialBalanceLine } from '@/features/accounting/hooks/useTrialBalance.js';
import { groupTrialBalance, trialBalanceRow, trialBalanceRows } from '@/features/accounting/utils/trialBalanceRows.js';

function line(p: Partial<TrialBalanceLine> & Pick<TrialBalanceLine, 'code' | 'account_class' | 'balance_type'>): TrialBalanceLine {
  return {
    account_id: `id-${p.code}`, name: p.code, total_debit: 0, total_credit: 0,
    balance: 0, opening_balance: 0, ...p,
  };
}

const LINES: TrialBalanceLine[] = [
  // Caisse : 1.000.000 à l'ouverture, +500.000 −200.000 → 1.300.000 (cumul RPC).
  line({ code: '1110', account_class: 1, balance_type: 'debit', opening_balance: 1_000_000,
    total_debit: 500_000, total_credit: 200_000, balance: 1_300_000 }),
  // Amortissement cumulé : compte « contre » créditeur dans la classe 1.
  line({ code: '1590', account_class: 1, balance_type: 'credit', opening_balance: 100_000,
    total_debit: 0, total_credit: 50_000, balance: 150_000 }),
  // Fournisseurs : passif créditeur, payé au-delà de la dette → solde négatif.
  line({ code: '2110', account_class: 2, balance_type: 'credit', opening_balance: 300_000,
    total_debit: 400_000, total_credit: 0, balance: -100_000 }),
  // Ventes : la RPC rend le NET de période ; la clôture cumule l'ouverture.
  line({ code: '4100', account_class: 4, balance_type: 'credit', opening_balance: 2_000_000,
    total_debit: 0, total_credit: 700_000, balance: 700_000 }),
  // COGS : compte de charge débiteur.
  line({ code: '5100', account_class: 5, balance_type: 'debit', opening_balance: 800_000,
    total_debit: 250_000, total_credit: 0, balance: 250_000 }),
];

describe('trialBalanceRow — Opening ± movements = Closing', () => {
  it.each(LINES)('holds on the normal side of $code', (l) => {
    const r = trialBalanceRow(l);
    const signed = l.balance_type === 'debit' ? r.debit - r.credit : r.credit - r.debit;
    expect(r.closing ?? Number.NaN).toBeCloseTo(r.opening + signed, 2);
    expect(r.includesYearClose).toBe(false);
  });

  it('matches the RPC cumulative balance for permanent accounts', () => {
    for (const l of LINES.filter((x) => x.account_class <= 3)) {
      expect(trialBalanceRow(l).closing).toBe(l.balance);
    }
  });

  it('shows a negative closing when the account crossed to its other side', () => {
    expect(trialBalanceRow(LINES[2]!).closing).toBe(-100_000);
  });

  it('keeps the RPC balance and flags it when a year-end close lies in the period', () => {
    // 3200 : ouverture 0, aucun mouvement hors clôture, mais la clôture
    // annuelle de la période y a porté 900.000 (cumul RPC).
    const re = line({ code: '3200', account_class: 3, balance_type: 'credit', balance: 900_000 });
    const r = trialBalanceRow(re);
    expect(r.closing).toBe(900_000);
    expect(r.includesYearClose).toBe(true);
  });
});

// Revue F6 (M2) — une clôture annuelle DANS la période : un compte de résultat
// mélangerait deux exercices. La ligne est signalée, sa clôture laissée vide.
describe('year-end close inside the period', () => {
  const retained = line({ code: '3200', account_class: 3, balance_type: 'credit', balance: 900_000 });
  const sales = LINES[3]!;

  it('flags result accounts and leaves their closing unknown', () => {
    const rows = trialBalanceRows([retained, sales]);
    expect(rows[1]).toMatchObject({ includesYearClose: true, closing: null });
  });

  it('leaves result accounts untouched without a close in the period', () => {
    const rows = trialBalanceRows([sales]);
    expect(rows[0]).toMatchObject({ includesYearClose: false, closing: 2_700_000 });
  });

  it('blanks the class subtotal rather than adding two fiscal years', () => {
    const revenue = groupTrialBalance([retained, sales]).find((g) => g.accountClass === 4);
    expect(revenue?.closing).toBeNull();
  });
});

describe('groupTrialBalance — class subtotals on the class normal side', () => {
  it('nets a contra account against its class', () => {
    const groups = groupTrialBalance(LINES);
    expect(groups.map((g) => g.accountClass)).toEqual([1, 2, 4, 5]);
    const assets = groups[0]!;
    // 1.000.000 − 100.000 à l'ouverture ; 1.300.000 − 150.000 à la clôture.
    expect(assets.opening).toBe(900_000);
    expect(assets.closing).toBe(1_150_000);
    expect(assets.debit).toBe(500_000);
    expect(assets.credit).toBe(250_000);
    expect(assets.normalSide).toBe('debit');
  });
});
