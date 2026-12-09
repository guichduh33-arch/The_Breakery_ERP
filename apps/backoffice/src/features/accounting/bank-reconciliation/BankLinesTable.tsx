import { Select } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { BANK_LABEL, BANK_TH } from './bankUi.js';
import { bankMoney, decimalCents } from './money.js';
import { cleanLabel, LINE_SORTS, sortLines, type LineSort } from './lineSort.js';
/** `outsidePeriod` (ADR-053) : écriture datée hors du relevé, signalée sous sa date. */
/** `reserved` (ADR-057) : ligne de relevé tenue par une écriture non contre-passée, sans liaison active.
 * `locked` (ADR-057) : liaison nulle d'une contre-passation, qu'aucun retrait ne défait.
 * `party` : client, fournisseur ou bénéficiaire de l'écriture, affiché avant son libellé. */
export interface BankDisplayLine { id: string; date: string; label: string; reference: string; amount: string; matchId: string | null; outsidePeriod?: boolean; reserved?: boolean; locked?: boolean;
  party?: string | null; partyKind?: string | null }
const PARTY_KIND: Record<string, string> = { customer: 'Customer', supplier: 'Supplier', payee: 'Payee' };
export function BankLinesTable({ title, lines, selected, editable, sort, onSort, onToggle, onUnmatch }: {
  title: string; lines: BankDisplayLine[]; selected: string[]; editable: boolean; sort: LineSort; onSort: (sort: LineSort) => void;
  onToggle: (id: string, checked: boolean) => void; onUnmatch: (matchId: string) => void;
}) {
  const sorted = sortLines(lines, sort);
  return <section aria-label={title} className="flex min-w-0 flex-col overflow-hidden rounded-md border border-border-subtle bg-bg-elevated">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2"><h3 className="text-sm font-semibold">{title}</h3>
      <div className="flex items-center gap-2"><span className="font-data text-xs text-text-muted">{lines.length} shown</span>
        <Select className="h-8 w-48 text-xs" aria-label={`Sort ${title}`} value={sort} onChange={(e) => onSort(e.target.value as LineSort)}>
          {LINE_SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select></div></div>
    <div className="max-h-[34rem] overflow-auto"><table className="w-full min-w-[30rem] table-fixed text-sm"><colgroup><col className="w-10" /><col className="w-[6.5rem]" /><col /><col className="w-[9.5rem]" /></colgroup>
      <thead className="sticky top-0 z-[1]"><tr><th scope="col" className={BANK_TH}><span className="sr-only">Select</span></th><th scope="col" className={BANK_TH}>Date</th>
        <th scope="col" className={BANK_TH}>Description</th><th scope="col" className={`${BANK_TH} text-right`}>Amount</th></tr></thead>
      <tbody>{sorted.map((line) => {
        const checked = selected.includes(line.id);
        const negative = decimalCents(line.amount) < 0n;
        return <tr key={line.id} className={`border-t border-border-row ${checked ? 'bg-surface-4' : line.matchId ? 'text-text-muted' : 'hover:bg-surface-inert'}`}>
          <td className="px-3.5 py-2.5 align-top"><input className={FOCUS_RING} type="checkbox" aria-label={`Select ${title} ${line.date} ${line.id.slice(0,8)}`} checked={checked}
            disabled={!editable || Boolean(line.matchId) || line.reserved === true} onChange={(e) => onToggle(line.id,e.target.checked)} /></td>
          <td className="whitespace-nowrap px-1 py-2.5 align-top font-data text-xs tabular-nums">{line.date}
            {line.outsidePeriod && <p className="font-sans text-xs text-warning">Outside period</p>}</td>
          <td className="break-words px-3.5 py-2.5 align-top">
            {line.party && <p className={`font-medium ${line.matchId ? '' : 'text-text-primary'}`}>{line.party}
              {line.partyKind && PARTY_KIND[line.partyKind] && <span className="ml-1.5 text-xs font-normal text-text-muted">{PARTY_KIND[line.partyKind]}</span>}</p>}
            <p className={line.matchId || line.party ? (line.party ? 'text-xs text-text-secondary' : '') : 'text-text-primary'}>{cleanLabel(line.label) || 'No description'}</p>
            {line.reference && <p className="font-data text-xs text-text-muted">{line.reference}</p>}
            {line.reserved && <p className="text-xs text-warning">Held by a posted bank entry. Reverse that entry to free this line.</p>}</td>
          <td className="px-3.5 py-2.5 text-right align-top"><span className={`whitespace-nowrap font-data tabular-nums ${line.matchId ? '' : negative ? 'text-text-primary' : 'text-success'}`}>{bankMoney(line.amount)}</span>
            {line.matchId && <p className={BANK_LABEL}>Matched</p>}
            {line.locked && <p className="text-xs text-text-muted">Reversed entry</p>}
            {line.matchId && editable && !line.locked && <Button variant="ghost" size="sm" className="-mr-2 h-7 px-2 text-xs" onClick={() => onUnmatch(line.matchId!)}>Remove match</Button>}</td>
        </tr>;
      })}</tbody>
    </table>
    {lines.length === 0 && <p className="p-5 text-sm text-text-secondary">No lines in this selection.</p>}</div>
  </section>;
}
