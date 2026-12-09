// Écritures du compte bancaire passées au grand livre (payées ou encaissées)
// sans ligne correspondante sur le relevé. Lecture seule : elle repère, elle
// ne corrige rien. Au-delà de la fenêtre de date des suggestions (5 jours après
// l'écriture, ADR-061), l'absence de mouvement bancaire devient suspecte.
import { useState } from 'react';
import { BANK_LABEL, BANK_TD, BANK_TH, sourceLabel } from './bankUi.js';
import type { GlLine } from './contracts.js';
import { bankMoney, decimalCents, decimalText } from './money.js';
import { cleanLabel, LINE_SORTS, sortLines, type LineSort } from './lineSort.js';
import { Select } from '@breakery/ui';

export const CLEARING_GRACE_DAYS = 5;
const day = (iso: string) => Date.UTC(Number(iso.slice(0,4)), Number(iso.slice(5,7)) - 1, Number(iso.slice(8,10))) / 86400000;

/** `suggested` : une suggestion attend sa validation pour cette écriture ; elle n'est pas « à vérifier ». */
export interface LedgerGap { line: GlLine; age: number; overdue: boolean; suggested: boolean }
/** Écritures libres de la période, âgées par rapport à la dernière date du relevé. */
export function ledgerGaps(gl: GlLine[], statementEnd: string, suggested: ReadonlySet<string> = new Set()): LedgerGap[] {
  return gl.filter((line) => !line.match_id && !line.outside_period).map((line) => {
    const age = Math.max(0, day(statementEnd) - day(line.entry_date));
    const pending = suggested.has(line.id);
    return { line, age, overdue: !pending && age > CLEARING_GRACE_DAYS, suggested: pending };
  });
}

export function BankLedgerGaps({ gl, statementEnd, allLoaded, suggested }: { gl: GlLine[]; statementEnd: string; allLoaded: boolean; suggested?: ReadonlySet<string> }) {
  const [sort, setSort] = useState<LineSort>('date');
  const gaps = ledgerGaps(gl, statementEnd, suggested);
  const overdue = gaps.filter((g) => g.overdue);
  const pending = gaps.filter((g) => g.suggested).length;
  // Sorties et entrées à part : une somme signée mêlée ne dit rien.
  const paidOut = overdue.reduce((sum, g) => { const v = decimalCents(g.line.amount); return v < 0n ? sum + v : sum; }, 0n);
  const received = overdue.reduce((sum, g) => { const v = decimalCents(g.line.amount); return v > 0n ? sum + v : sum; }, 0n);
  const byLine = new Map(gaps.map((g) => [g.line.id, g]));
  const rows = sortLines(gaps.map((g) => ({ id: g.line.id, date: g.line.entry_date, label: g.line.description, amount: g.line.amount, party: g.line.counterparty })), sort)
    .map((r) => byLine.get(r.id)!);
  return <section aria-label="Ledger entries with no bank line" className="overflow-hidden rounded-md border border-border-subtle bg-bg-elevated">
    <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3.5">
      <div><h2 className="text-lg font-medium tracking-tight">Ledger entries with no bank line</h2>
        <p className="text-xs text-text-muted">Recorded as paid or received in the bank ledger, but not on this statement. Older than {CLEARING_GRACE_DAYS} days before the statement's last date: check them.</p></div>
      {gaps.length > 0 && <Select className="h-8 w-48 text-xs" aria-label="Sort ledger entries with no bank line" value={sort} onChange={(e) => setSort(e.target.value as LineSort)}>
        {LINE_SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select>}</div>
    <p className="px-4 pt-2 text-sm" role="status">
      {gaps.length === 0 ? 'Every ledger entry of the period has a bank line.'
        : <><span className="font-data tabular-nums">{overdue.length}</span> to check (paid out <span className="font-data tabular-nums">{bankMoney(decimalText(paidOut))}</span>, received <span className="font-data tabular-nums">{bankMoney(decimalText(received))}</span>)
          {pending > 0 && <> · {pending} with a suggested match</>} · {gaps.length - overdue.length - pending} recent, may still clear.</>}
      {!allLoaded && <span className="text-text-muted"> Load all lines for a complete list.</span>}</p>
    {gaps.length > 0 && <div className="mt-2 max-h-80 overflow-auto"><table className="w-full min-w-[40rem] text-sm">
      <thead className="sticky top-0 z-[1]"><tr><th scope="col" className={BANK_TH}>Date</th><th scope="col" className={BANK_TH}>Who</th><th scope="col" className={BANK_TH}>Entry</th>
        <th scope="col" className={`${BANK_TH} text-right`}>Amount</th><th scope="col" className={BANK_TH}>Status</th></tr></thead>
      <tbody>{rows.map(({ line, age, overdue: late, suggested: proposed }) => <tr key={line.id} className="border-t border-border-row">
        <td className={`${BANK_TD} whitespace-nowrap font-data text-xs tabular-nums`}>{line.entry_date}</td>
        <td className={`${BANK_TD} break-words`}><p className="font-medium">{line.counterparty ?? (cleanLabel(line.description) !== '' ? cleanLabel(line.description) : 'No description')}</p>
          {line.counterparty && line.description && <p className="text-xs text-text-secondary">{cleanLabel(line.description)}</p>}</td>
        <td className={`${BANK_TD} whitespace-nowrap`}><p className="font-data text-xs">{line.entry_number}</p><p className="text-xs text-text-muted">{sourceLabel(line.reference_type)}</p></td>
        <td className={`${BANK_TD} whitespace-nowrap text-right font-data tabular-nums`}>{bankMoney(line.amount)}</td>
        <td className={BANK_TD}>{proposed ? <span className="text-xs text-success">Match suggested</span>
          : late ? <span className="text-xs text-warning">No bank line after {age} days</span> : <span className={BANK_LABEL}>Recent</span>}</td>
      </tr>)}</tbody></table></div>}
    <div className="h-3" />
  </section>;
}
