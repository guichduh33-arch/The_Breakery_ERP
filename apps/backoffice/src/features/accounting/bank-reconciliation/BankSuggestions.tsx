// Suggestions du relevé, selon les règles d'ADR-061 : montant exact, candidat
// unique des deux côtés, même jour, date décalée de 5 jours au plus, ou
// virement qui règle plusieurs paiements d'un même fournisseur.
// « Match all » relie les suggestions chargées une par une, par la même
// opération que l'écran (bank_reconciliation_match), sur un clic de
// l'utilisateur : le système ne relie rien seul (ADR-061). Une liaison se
// retire comme toute autre ; un échec arrête la série et laisse le reste.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/BackofficeUi.js';
import type { BankManageSnapshot } from '@/lib/bankAttemptSchema.js';
import { captureFinancialSession } from '@/lib/useFinancialAttempt.js';
import { sendBankManage } from './api.js';
import { explainBankError } from './BankAttemptDialog.js';
import type { BankSuggestion, SuggestionRule } from './contracts.js';
import { BANK_LABEL, BANK_TD } from './bankUi.js';
import { bankMoney } from './money.js';
import { cleanLabel } from './lineSort.js';
import { useBankSuggestions } from './useBankQueries.js';

const RULE: Record<SuggestionRule, string> = { exact: 'Same day', date_shift: 'Date shifted', grouped: 'Grouped payments' };
type Run = { state: 'idle' } | { state: 'confirm' } | { state: 'running'; done: number; total: number } | { state: 'finished'; done: number; total: number; error?: string };

/** Relie les suggestions dans l'ordre ; s'arrête au premier refus. */
export async function matchSuggestions(reconciliationId: string, items: BankSuggestion[], onProgress: (done: number) => void): Promise<{ done: number; error?: string }> {
  const session = captureFinancialSession();
  let done = 0;
  for (const s of items) {
    try {
      await sendBankManage({ kind: 'match', reconciliationId, bankIds: [s.bank_line_id], glIds: [...s.gl_line_ids].sort() }, crypto.randomUUID(), session.current);
    } catch (error) {
      return { done, error: error instanceof Error ? explainBankError(error.message) : 'The match was refused.' };
    }
    done += 1; onProgress(done);
  }
  return { done };
}

export function BankSuggestions({ reconciliationId, editable, onReview }: { reconciliationId: string; editable: boolean; onReview: (payload: BankManageSnapshot) => void }) {
  const query = useBankSuggestions(reconciliationId,true);
  const qc = useQueryClient();
  const [run,setRun] = useState<Run>({ state: 'idle' });
  const suggestions = query.data?.pages.flatMap((page) => page.items) ?? [];
  const busy = run.state === 'running';
  const matchAll = async () => {
    const items = suggestions; setRun({ state: 'running',done: 0,total: items.length });
    const result = await matchSuggestions(reconciliationId,items,(done) => setRun({ state: 'running',done,total: items.length }));
    setRun({ state: 'finished',done: result.done,total: items.length,...(result.error ? { error: result.error } : {}) });
    await qc.invalidateQueries({ queryKey: ['bank-reconciliation'] });
  };
  return <section aria-label="Match suggestions" className="overflow-hidden rounded-md border border-border-subtle bg-bg-elevated">
    <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3.5">
      <div><h2 className="text-lg font-medium tracking-tight">Suggested matches</h2>
        <p className="text-xs text-text-muted">Same amount and a single candidate on each side: same day, up to 5 days apart, or one transfer paying several invoices of a supplier.</p></div>
      {suggestions.length > 0 && run.state !== 'confirm' && <Button variant="secondary" disabled={!editable || busy || query.isFetching} onClick={() => setRun({ state: 'confirm' })}>Match all {suggestions.length}</Button>}</div>
    {run.state === 'confirm' && <div role="group" aria-label="Confirm matching" className="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-md border border-border-strong px-3 py-2.5 text-sm">
      <p className="min-w-0 flex-1">{suggestions.length === 1 ? 'Link 1 bank line to its ledger entry?' : `Link ${suggestions.length} bank lines to their ledger entries?`} Each match can be removed later.</p>
      <Button variant="ghost" onClick={() => setRun({ state: 'idle' })}>Cancel</Button>
      <Button variant="secondary" disabled={!editable} onClick={() => { void matchAll(); }}>{suggestions.length === 1 ? 'Confirm 1 match' : `Confirm ${suggestions.length} matches`}</Button></div>}
    {run.state === 'running' && <p role="status" className="px-4 pt-3 text-sm">Matching {run.done} of {run.total}…</p>}
    {run.state === 'finished' && <p role={run.error ? 'alert' : 'status'} className={`px-4 pt-3 text-sm ${run.error ? 'text-danger' : 'text-success'}`}>
      {run.done} of {run.total} matched.{run.error && ` Stopped: ${run.error} Refresh and review the rest.`}</p>}
    {query.isLoading && <p role="status" className="px-4 py-3 text-sm">Checking suggestions…</p>}
    {query.error && <p role="alert" className="px-4 py-3 text-sm text-danger">{query.error.message} <Button variant="secondary" onClick={() => { void query.refetch(); }}>Retry</Button></p>}
    {!query.isLoading && !query.error && suggestions.length === 0 && <p className="px-4 py-3 text-sm text-text-secondary">No unambiguous match left. Ambiguous lines stay for manual matching.</p>}
    {suggestions.length > 0 && <div className="mt-2 max-h-72 overflow-auto"><table className="w-full min-w-[36rem] text-sm"><tbody>{suggestions.map((s) => <tr key={s.bank_line_id} className="border-t border-border-row">
      <td className={`${BANK_TD} whitespace-nowrap font-data text-xs`}>{s.bank_date}<p className={`${BANK_LABEL} mt-1`}>{RULE[s.rule]}</p></td>
      <td className={`${BANK_TD} break-words`}><p>{cleanLabel(s.bank_description)}</p><p className="text-xs text-text-muted">{s.label}</p></td>
      <td className={`${BANK_TD} whitespace-nowrap text-right font-data tabular-nums`}>{bankMoney(s.bank_amount)}</td>
      <td className={`${BANK_TD} text-right`}><Button variant="secondary" disabled={!editable || busy} onClick={() => onReview({ kind: 'match',reconciliationId,bankIds: [s.bank_line_id],glIds: [...s.gl_line_ids].sort() })}>Review match</Button></td>
    </tr>)}</tbody></table></div>}
    {query.hasNextPage && <div className="border-t border-border-subtle px-4 py-2.5"><Button variant="secondary" disabled={query.isFetchingNextPage} onClick={() => { void query.fetchNextPage(); }}>Load more suggestions</Button></div>}
    <div className="h-3" />
  </section>;
}
