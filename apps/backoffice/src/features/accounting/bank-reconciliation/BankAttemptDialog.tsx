import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { PinField } from '@/components/PinField.js';
import { useFinancialAttempt } from '@/lib/useFinancialAttempt.js';
import { PENDING_MESSAGE, type FinancialPayloads } from '@/lib/pendingFinancialAttempts.js';
import type { BankManageSnapshot, BankPostSnapshot, BankReverseSnapshot, BankFinalizeSnapshot } from '@/lib/bankAttemptSchema.js';
import { useAuthStore } from '@/stores/authStore.js';
import { sendBankFinalize, sendBankManage, sendBankPost } from './api.js';
import { bankMoney } from './money.js';
import { useChartOfAccounts } from '../hooks/useChartOfAccounts.js';

export type BankOperation = 'bank_manage' | 'bank_post' | 'bank_finalize';
export function BankAttemptDialog<K extends BankOperation>({ operation, target, payload, onClose, onSuccess }: {
  operation: K; target: string; payload: FinancialPayloads[K] | null; onClose: () => void;
  onSuccess?: (result: unknown) => void;
}) {
  const attempt = useFinancialAttempt(operation,target,true);
  const effective = attempt.pending?.payload ?? payload;
  const qc = useQueryClient();
  const [pin,setPin] = useState('');
  const [error,setError] = useState('');
  const sessionToken = useAuthStore((s) => s.sessionToken);
  useEffect(() => { setPin(''); setError(''); },[sessionToken]);
  const canPost = useAuthStore((s) => s.hasPermission('accounting.bank.manage') && s.hasPermission('accounting.je.create_manual'));
  const allowed = attempt.allowed && (operation !== 'bank_post' || canPost);
  const reversing = operation === 'bank_post' && (effective as { kind?: string } | null)?.kind === 'reverse';
  const title = reversing ? 'Reverse bank entry' : operation === 'bank_post' ? 'Post bank entry' : operation === 'bank_finalize' ? 'Finalize reconciliation' : 'Confirm bank operation';
  async function confirm() {
    if (!effective || !allowed || attempt.busy) return;
    setError('');
    const outcome = await attempt.submit(effective,async (snapshot,key,current) => {
      if (operation === 'bank_post') return sendBankPost(snapshot as BankPostSnapshot | BankReverseSnapshot,key,pin,current);
      if (operation === 'bank_finalize') return sendBankFinalize(snapshot as BankFinalizeSnapshot,key,current);
      return sendBankManage(snapshot as BankManageSnapshot,key,current);
    });
    if (!outcome.current) return;
    setPin('');
    if ('error' in outcome) setError(outcome.error instanceof Error ? explainBankError(outcome.error.message) : 'Unable to confirm this operation.');
    else {
      void qc.invalidateQueries({ queryKey: ['bank-reconciliation'] });
      void qc.invalidateQueries({ queryKey: ['accounting','journal-entries'] });
      void qc.invalidateQueries({ queryKey: ['accounting','general-ledger'] });
      onSuccess?.(outcome.result); onClose();
    }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
    <DialogTitle>{title}</DialogTitle><DialogDescription>Review the saved operation before confirming.</DialogDescription>
    {attempt.pending && <p role="status" className="text-sm text-warning">{PENDING_MESSAGE}</p>}
    {effective ? <AttemptSummary operation={operation} payload={effective} /> : <p>No pending operation was found.</p>}
    {/* Lot F8-07 : champ PIN commun, six chiffres (douze acceptés jusqu'ici). */}
    {operation === 'bank_post' && <label className="space-y-1 text-sm">Manager PIN<PinField value={pin} onValueChange={setPin} /></label>}
    {!allowed && <p role="alert" className="text-sm text-danger">You do not have all permissions required for this operation. Sign in again if new permissions were granted.</p>}
    {attempt.storageError && <p role="alert" className="text-sm text-danger">{attempt.storageError}</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Close</Button><Button
      disabled={!effective || !allowed || attempt.busy || Boolean(attempt.storageError) || (operation === 'bank_post' && !pin.trim())}
      onClick={() => { void confirm(); }}>{attempt.busy ? 'Checking…' : attempt.pending ? 'Check pending operation' : 'Confirm'}</Button></div>
  </DialogContent></Dialog>;
}

/**
 * Lot F1 (audit Finance du 2026-11-30) : le récapitulatif avant écriture
 * comptait les lignes mais ne nommait pas le compte de contrepartie choisi.
 * Le plan comptable le nomme quand le profil peut le lire ; sinon on le dit.
 */
function CounterAccountLine({ accountId }: { accountId: string }) {
  const accounts = useChartOfAccounts();
  const account = accounts.data?.find((a) => a.id === accountId);
  return <p data-testid="bank-post-counter">Counter account: {account === undefined
    ? <span className="text-text-muted">the account chosen in the posting form</span>
    : <span className="font-medium">{account.name} · {account.code}</span>}</p>;
}

/** ADR-057 : les refus qui ont un geste de sortie le nomment ; les autres restent le code serveur. */
const BANK_ERROR_HELP: Record<string, string> = {
  bank_line_unavailable_for_posting: 'A selected bank line is still held by a posted bank entry. Reverse that entry under "Sources, journal entries and match history", then try again.',
  net_fee_gl_source_unavailable: 'A selected ledger line is still used by a posted bank entry. Reverse that entry under "Sources, journal entries and match history", then try again.',
  match_reversal_locked: 'This association links a bank entry to its reversal. It cannot be removed.',
  bank_entry_already_reversed: 'This bank entry is already reversed.',
  bank_entry_journal_already_reversed: 'The journal entry of this bank entry is already reversed.',
  bank_entry_match_finalized: 'This bank entry is matched in a finalized statement. A finalized statement cannot change.',
};
export function explainBankError(message: string): string { return BANK_ERROR_HELP[message] ?? message; }

function AttemptSummary({ operation, payload }: { operation: BankOperation; payload: FinancialPayloads[BankOperation] }) {
  if (operation === 'bank_manage') {
    const v = payload as BankManageSnapshot;
    if (v.kind === 'import') return <div className="space-y-2 text-sm"><p>Import {v.statement.rows.length} bank movements from <strong>{v.statement.file_name}</strong> / {v.statement.sheet_name}.</p>
      <p>{v.statement.period_start} → {v.statement.period_end}</p><p>Opening {bankMoney(v.statement.opening_balance)} · closing {bankMoney(v.statement.closing_balance)}</p>
      <p className="break-all text-xs text-text-muted">Source SHA-256: {v.statement.source_sha256}</p></div>;
    if (v.kind === 'balances') return <p className="text-sm">Save opening {bankMoney(v.opening)} and closing {bankMoney(v.closing)}. Missing balances remain unavailable.</p>;
    if (v.kind === 'unmatch') return <div className="text-sm space-y-2"><p>Remove the selected association. Existing journal entries and settlement reservations remain recorded.</p><p>Reason: {v.reason}</p></div>;
    return <p className="text-sm">Match {v.bankIds.length} bank movements with {v.glIds.length} ledger lines. The server requires exactly equal totals and unallocated source lines.</p>;
  }
  if (operation === 'bank_post' && (payload as { kind?: string }).kind === 'reverse') {
    const v = payload as BankReverseSnapshot;
    return <div className="text-sm space-y-2"><p><strong>Reverse bank entry</strong> · {v.entryLabel}</p><p>Reason: {v.reason}</p>
      <p>This posts the opposite journal entry, dated today, and frees the bank lines and ledger lines of this entry. The original entry and its reversal stay linked. It cannot be undone.</p></div>;
  }
  if (operation === 'bank_post') {
    const v = payload as BankPostSnapshot;
    return <div className="text-sm space-y-2"><p><strong>{v.kind === 'net_fee' ? 'Bank fee on an existing receipt or transfer' : v.kind === 'rounding' ? 'Rounding difference up to Rp 2,000 (account 4960)' :v.kind === 'settlement' ? 'Card / QRIS settlement' : v.kind === 'fee' ? 'Bank fees' : 'Bank interest'}</strong> · {v.date}</p>
      <p>{v.description}</p><p>{v.bankIds.length} bank movements · {v.clearingIds.length} clearing lines · {v.bankGlIds.length} existing bank ledger lines.</p>
      {v.counterAccountId !== null && <CounterAccountLine accountId={v.counterAccountId} />}
      <p>Actual fee: {bankMoney(v.fee)}</p>
      {v.unrecordedSale !== undefined && <p data-testid="bank-post-unrecorded">Sale not recorded at the till: <strong>{bankMoney(v.unrecordedSale)}</strong>, posted as a sale with PB1 included (accounts 4100 and 2110). No order and no stock movement are created.</p>}
      <p>This creates a balanced journal entry and an audited association. Removing the association later does not reverse the journal entry.</p></div>;
  }
  const v = payload as BankFinalizeSnapshot;
  return <div className="space-y-2 text-sm"><p>Freeze this reconciliation and its source snapshot. Further changes to this reconciliation will be refused.</p>
    <p>{v.transit.length} ledger lines will be carried forward with the following reasons:</p>
    <ul className="max-h-60 space-y-2 overflow-auto">{v.transit.map((line) => <li key={line.gl_line_id}><span className="font-data text-xs">{line.gl_line_id}</span> · {line.reason}</li>)}</ul>
    <p>Unknown bank lines or an unexplained balance difference block finalization.</p></div>;
}
