// Lots F6-05 et F6-06 (audit Finance 2026-11-30) — lisibilité du journal et
// du grand livre : résumé « Dr · Cr », solde de clôture, sens du signe, CSV.

import { describe, expect, it } from 'vitest';
import { summarizeJournalLines, type JournalEntryRow } from '@/features/accounting/hooks/useJournalEntries.js';
import { accountSummaryLabel } from '@/features/accounting/components/JournalEntriesTable.js';
import { buildGeneralLedgerCsv, buildJournalCsv } from '@/features/accounting/components/exportLedgerCsv.js';
import { ledgerClosingBalance, ledgerSignNote } from '@/features/accounting/utils/ledgerSign.js';

describe('journal account summary (F6-05)', () => {
  it('reads « Dr 1110 · Cr 4100 » from the embedded lines, without duplicates', () => {
    const s = summarizeJournalLines([
      { debit: 100_000, credit: 0, accounts: { code: '1110' } },
      { debit: 0, credit: 90_909, accounts: { code: '4100' } },
      { debit: 0, credit: 9_091, accounts: [{ code: '2141' }] },
      { debit: 50, credit: 0, accounts: { code: '1110' } },
      { debit: 0, credit: 0, accounts: null },
    ]);
    expect(s).toEqual({ debit: ['1110'], credit: ['2141', '4100'] });
    expect(accountSummaryLabel(s)).toBe('Dr 1110 · Cr 2141, 4100');
  });

  it('stays empty when the lines are unknown', () => {
    expect(accountSummaryLabel(undefined)).toBe('');
  });
});

describe('general ledger closing and sign (F6-06)', () => {
  it('closes a debit account as opening + debits − credits', () => {
    expect(ledgerClosingBalance(1_000, 500, 200, 'debit')).toBe(1_300);
  });

  it('closes a credit account as opening + credits − debits', () => {
    expect(ledgerClosingBalance(300, 400, 0, 'credit')).toBe(-100);
  });

  it('says what a negative balance means for the account type', () => {
    expect(ledgerSignNote(1, 'debit')).toMatch(/debit side.*overdrawn/);
    expect(ledgerSignNote(2, 'credit')).toMatch(/credit side.*paid than is owed/);
    // Compte « contre » (amortissement cumulé, créditeur en classe 1).
    expect(ledgerSignNote(1, 'credit')).toMatch(/crossed to its other side/);
  });
});

describe('CSV exports (F6-06)', () => {
  const row: JournalEntryRow = {
    id: 'je1', entry_number: 'JE-20261130-0001', entry_date: '2026-11-30',
    description: '=SUM(A1)', reference_type: null, reference_id: null, status: 'posted',
    total_debit: 1_500_000, total_credit: 1_500_000, created_at: '2026-11-30T01:00:00Z',
    accounts: { debit: ['1110'], credit: ['4100'] },
  };

  it('exports the journal with its debit and credit totals and the account summary', () => {
    const lines = buildJournalCsv([{ ...row, total_credit: 1_400_000 }]).replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,Entry #,Description,Debit accounts,Credit accounts,Debit,Credit,Source,Status');
    // Formule neutralisée, montants en locale id-ID — un écart se voit au tableur.
    expect(lines[1]).toBe("2026-11-30,JE-20261130-0001,'=SUM(A1),1110,4100,1.500.000,1.400.000,,posted");
  });

  it('exports the ledger with an opening row, its running balance and a closing row', () => {
    const lines = buildGeneralLedgerCsv([{
      entry_date: '2026-11-30', entry_number: 'JE-1', description: 'Sale',
      debit: 1_500_000, credit: 0, running_balance: 2_500_000,
    }], { start: '2026-11-01', end: '2026-11-30', opening: 1_000_000, closing: 2_500_000 })
      .replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,Entry #,Description,Debit,Credit,Balance');
    expect(lines[1]).toBe('2026-11-01,,Opening balance,0,0,1.000.000');
    expect(lines[2]).toBe('2026-11-30,JE-1,Sale,1.500.000,0,2.500.000');
    expect(lines[3]).toBe('2026-11-30,,Closing balance,0,0,2.500.000');
  });
});
