import { useState, type JSX } from 'react';
import { Input, Select } from '@breakery/ui';
import { formatDateTimeShortWita, todayIsoDate } from '@breakery/utils';
import { ExportMenu } from '@/features/reports/components/ExportMenu.js';
import { events, rules, settlementColumns, shifts, statuses } from '../settlements.js';
import { useSettlements } from '../hooks/useSettlements.js';
import { ControlsFindings } from './ControlsFindings.js';

function Filter({ label, values, value, change }: {
  label: string; values: string[]; value: string; change: (v: string) => void;
}): JSX.Element {
  return <label className="grid gap-1">{label}
    <Select className="max-w-64"
      value={value} onChange={e => change(e.target.value)}>
      <option value="">All</option>
      {values.map(v => <option key={v}>{v}</option>)}
    </Select>
  </label>;
}

const labels: Record<string, string> = {
  order: 'Order', recognized: 'Recognized', outstanding: 'Outstanding since', total: 'Order total',
  statusChanged: 'Paid status', session: 'Shift', closed: 'Shift closed', received: 'Payments received',
  beforeDeduction: 'Received before deduction', afterDeduction: 'Received after deduction',
  simultaneous: 'Received at the same timestamp', balanceAtDeduction: 'Due immediately before deduction',
  auditCheck: 'Audit evidence', payment: 'Payment', amount: 'Payment amount', paid: 'Payment received', deduction: 'Deduction',
  entryDate: 'Accounting date', recorded: 'Recorded', allocation: 'Order allocation', batch: 'Group total',
  allocated: 'Group allocations', journal: 'Journal', posting: 'Posting', lines: 'Journal lines',
  debit: 'Debit', credit: 'Credit', audit: 'Audit', approval: 'Second approval audit',
};

function evidence(proof: Record<string, unknown>): JSX.Element {
  const rows = Object.entries(proof).filter(([k,v]) => labels[k] && v != null);
  return <dl className="grid gap-1 border-l border-border-subtle pl-3 text-xs">
    {rows.map(([k,v]) => <div className="flex flex-wrap gap-x-2" key={k}>
      <dt className="text-text-secondary">{labels[k]}</dt>
      <dd className="break-all font-data">{typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)
        ? formatDateTimeShortWita(v) : String(v)}</dd>
    </div>)}
    {Array.isArray(proof.payments) && proof.payments.map((p: unknown, i) =>
      typeof p === 'object' && p && !Array.isArray(p)
        ? <div key={i}>{evidence(Object.fromEntries(Object.entries(p)))}</div> : null)}
  </dl>;
}

export function SettlementsPanel({ day }: { day: string }): JSX.Element | null {
  const [start, setStart] = useState(day);
  const [end, setEnd] = useState(day);
  const [rule, setRule] = useState('');
  const [status, setStatus] = useState('');
  const [event, setEvent] = useState('');
  const [shift, setShift] = useState('');
  const [ref, setRef] = useState('');
  const { result, loading, valid, owner } = useSettlements(start, end, false);
  if (!owner) return null;
  const rows = result?.rows ?? [];
  const filtered = rows.filter(r => (!rule || rule === r.kind) && (!status || status === r.classification)
    && (!event || event === r.event) && (!shift || shifts(r).includes(shift))
    && [r.subject, r.alias, r.proof.order, r.proof.journal, r.proof.deduction, r.proof.audit, ...(Array.isArray(r.proof.payments) ? r.proof.payments.map((payment: unknown) =>
        payment && typeof payment === 'object' && 'payment' in payment ? payment.payment : null) : [])]
      .some(x => typeof x === 'string' && x.toLowerCase().includes(ref.trim().toLowerCase())));
  return <section className="grid gap-4 text-sm">
    <h2 className="text-base font-semibold">Sales &amp; Settlement Exceptions</h2>
    <p>WITA · R03 v1 · Recognition follows the sale. Settlement exceptions follow the recorded time. Daily Sales uses the accounting date for deductions.
      A paid status alone is not a receipt. Statistical signals require review. These checks do not determine intent.</p>
    <div className="flex flex-wrap items-end gap-3">
      <label>From<Input type="date" value={start} max={todayIsoDate()} onChange={e => setStart(e.target.value)} /></label>
      <label>Through<Input type="date" value={end} max={todayIsoDate()} onChange={e => setEnd(e.target.value)} /></label>
      <Filter label="Rule" values={rules} value={rule} change={setRule} />
      <Filter label="Status" values={statuses} value={status} change={setStatus} />
      <Filter label="Event" values={events} value={event} change={setEvent} />
      <Filter label="Shift" values={[...new Set(rows.flatMap(shifts))]} value={shift} change={setShift} />
      <label>Reference<Input type="search" value={ref} onChange={e => setRef(e.target.value)} /></label>
      {result && <ExportMenu csv={{ rows: filtered, columns: settlementColumns, filename: `exceptions-${start}_${end}` }}
        disabled={!filtered.length} />}
    </div>
    {!valid ? <p role="alert">Choose a valid date range.</p> : loading ? <p role="status">Checking evidence…</p>
      : !result ? <p role="alert">Unavailable</p>
      : <ControlsFindings key={start + end} findings={filtered.map(row => ({
        ...row, subject: `${row.day} · ${row.kind} · ${row.classification} · ${row.subject}`,
        proofView: <details className="my-2"><summary className="cursor-pointer">Evidence · {row.event} · WITA</summary>
          {evidence(row.proof)}</details>,
      }))} businessDay={start} emptyLabel="No matching exceptions" />}
  </section>;
}
