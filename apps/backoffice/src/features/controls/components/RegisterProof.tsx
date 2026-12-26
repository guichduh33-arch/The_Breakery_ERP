import { useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatCurrency, formatDateTimeShortWita } from '@breakery/utils';
import { Button } from '@/components/BackofficeUi.js';
import { supabase } from '@/lib/supabase.js';
import { useOwnerScope } from '../hooks/useOwnerScope.js';
import { CONTROLS_KEY } from '../hooks/useControls.js';

interface Props { day: string; eventKey: string }

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function field(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : 'Unavailable';
}

function date(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? formatDateTimeShortWita(value) : 'Unavailable';
}

function money(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? formatCurrency(value) : 'Unavailable';
}

// Liste positive. Ni payload d'audit, ni références de paiement libres dans le rendu.
const reasons: Record<string, string> = {
  'REV-01': 'One full void with a linked mirror',
  'REV-02': 'Void or mirror missing',
  'REV-03': 'Multiple mirrors for one void',
  'REV-04': 'Full void after a partial refund',
  'REV-05': 'Cumulative partial refunds exceed the order total',
  'REV-06': 'Complete refund breakdown differs from recorded amount',
  'REV-07': 'Expected posted journal evidence incomplete',
  'REV-08': 'Multiple posted reversals with matching ledger lines',
  'REV-09': 'Same operator and approver. Check the permissions at the time. Current roles do not establish past rights.',
  'REV-10': 'At least IDR 200,000 or within 30 minutes of payment',
  'REV-11': 'Audit link or actor evidence missing, ambiguous or inconsistent',
  'REV-12': 'Cancellation before payment. No refund expected',
};

function evidence(value: unknown, { day, eventKey }: Props) {
  if (!record(value) || value.day !== day || value.key !== eventKey ||
      !['Review required','Missing evidence','Confirmed discrepancy','Operational cancellation','Evidence matched'].includes(field(value.status)) ||
      eventKey !== (eventKey.startsWith('Q3:void:') ? 'Q3:void:' + field(value.order)
        : eventKey.startsWith('Q3:refund:') ? 'Q3:refund:' + field(value.refund)
        : 'Q3:' + field(value.auditAction) + ':' + field(value.audit))) {
    throw new Error('Unavailable');
  }
  const rows = (items: unknown, render: (item: Record<string, unknown>) => string) =>
    Array.isArray(items) && items.length && items.every(record) ? items.map(render).join(' · ') : 'Unavailable';
  return {
    'Evidence': field(value.status),
    'Why this appeared': Array.isArray(value.rules) && value.rules.length
      ? value.rules.map(k => typeof k === 'string' && Object.hasOwn(reasons,k) ? k + ' · ' + reasons[k] : 'Unavailable').join(' / ')
      : field(value.event),
    ...(value.journalAmountConflict === true ? { 'Journal amount': 'Posted reversal differs from the expected amount including tax rounding and loyalty' } : {}),
    ...(value.tenderCountConflict === true ? { 'Refund records': 'Recorded refund count differs from the audit' } : {}),
    ...(value.voidBeforeRecognition === true ? { 'Void timing': 'Void precedes sale recognition' } : {}),
    ...(value.mirrorBeforeRecognition === true ? { 'Mirror timing': 'Refund mirror precedes sale recognition' } : {}),
    'Order status': field(value.orderStatus),
    'Order total': money(value.orderTotal),
    'Cumulative partial refunds': money(value.partialTotal),
    'Recorded refund': money(value.refundTotal),
    'Payment to refund': typeof value.seconds === 'number'
      ? (value.seconds < 0 ? 'Refund precedes paid status' : String(value.seconds) + ' s') : 'Unavailable',
    'Original payment (WITA)': rows(value.original, t =>
      [date(t.at), field(t.method), money(t.amount), field(t.session)].join(' · ')),
    'Shift windows (WITA)': rows(value.shifts, s => [field(s.id),date(s.opened),date(s.closed)].join(' · ')),
    'Refund lines before adjustments': rows(value.lines, l =>
      [field(l.item), typeof l.quantity === 'number' ? String(l.quantity) : 'Unavailable',money(l.amount)].join(' · ')),
    'Server': field(value.server),
    'Event (WITA)': field(value.event) + ' · ' + date(value.at),
    'Order': field(value.number) + ' · ' + field(value.order),
    'Order session': field(value.session),
    'Paid status (WITA)': date(value.paidAt),
    'Outstanding (WITA)': date(value.outstandingAt),
    'Operator': field(value.operatorName) === 'Unavailable' ? field(value.operator) : field(value.operatorName) + ' · ' + field(value.operator),
    'Approver': field(value.approverName) === 'Unavailable' ? field(value.approver) : field(value.approverName) + ' · ' + field(value.approver),
    'Audit action': field(value.auditAction),
    'Audit (WITA)': field(value.audit) + ' · ' + date(value.auditAt),
    'Refund (WITA)': field(value.refundNumber) + ' · ' + field(value.refund) + ' · ' + date(value.refundAt),
    'Refund session': field(value.refundSession),
    'Payment session': field(value.paymentSession),
    'Refund allocation': rows(value.tenders, t => field(t.method) + ' ' + money(t.amount)),
    'Journal entries': rows(value.journals, j =>
      [field(j.type), field(j.id), field(j.date), date(j.at), field(j.status), 'Debit ' + money(j.debit),
        'Credit ' + money(j.credit), 'Lines DR ' + money(j.linesDebit), 'Lines CR ' + money(j.linesCredit)].join(' · ')),
  };
}

function Proof(props: Props): JSX.Element {
  const scope = useOwnerScope();
  const { day, eventKey } = props;
  const q = useQuery({
    queryKey: [...CONTROLS_KEY, 'register', scope, day, eventKey],
    enabled: scope !== null, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('controls_register_v1', {
        p_day: day, p_key: eventKey,
      }).abortSignal(signal);
      if (error) throw new Error('Unavailable');
      return evidence(data, props);
    },
  });
  if (!scope || q.isError) return <p role="alert">Evidence unavailable</p>;
  if (q.isFetching || !q.isSuccess) return <p role="status">Loading evidence…</p>;
  return (
    <dl className="mt-2 space-y-1 break-words text-sm">
      {Object.entries(q.data).map(([label, value]) => (
        <div key={label}><dt className="font-medium">{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export function RegisterProof(props: Props): JSX.Element {
  const session = useOwnerScope()?.join('/') ?? '';
  const [selected, setSelected] = useState('');
  const open = Boolean(session) && selected === session;
  return (
    <div className="mt-2">
      <Button type="button" size="sm" variant="secondary" aria-expanded={open} onClick={() => setSelected(open ? '' : session)}>
        {open ? 'Hide evidence' : 'View evidence'}
      </Button>
      {!session && <p role="alert">Evidence unavailable</p>}
      {open && <Proof {...props} />}
    </div>
  );
}
