import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { formatCurrency, formatDateTimeShortWita } from '@breakery/utils';
import { supabase } from '@/lib/supabase.js';
import { useOwnerScope } from '../hooks/useOwnerScope.js';
import { CONTROLS_KEY } from '../hooks/useControls.js';
import { parseExceptions, type ExceptionRow } from '../exceptions.js';
export interface Period {
  day: string;
  week: boolean;
}
export const stamp = (s: string) => formatDateTimeShortWita(s);
export const money = (n: number | null) => (n === null ? '—' : formatCurrency(n));
export const panel = 'rounded-lg border bg-white p-4 space-y-3 min-w-0';
export function useEvents({ day, week }: Period, key?: string) {
  const scope = useOwnerScope();
  return useQuery({
    queryKey: [...CONTROLS_KEY, 'exceptions', scope, day, week, key],
    enabled: !!scope,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .rpc('controls_exceptions_v2', { p_day: day, p_week: week, ...(key ? { p_key: key } : {}) })
        .abortSignal(signal);
      if (error) {
        if (['PGRST202', '42883', 'P0003', '42501'].includes(error.code)) return null;
        throw new Error('Could not load this report');
      }
      try {
        return parseExceptions(data, day, week, key);
      } catch {
        return null;
      }
    },
  });
}
export function Status({ value }: { value: ExceptionRow['status'] }) {
  const Icon =
    value === 'Explained' ? CheckCircle2 : value === 'Missing evidence' ? AlertTriangle : Clock;
  return (
    <span className="inline-flex gap-1 items-center text-xs text-text-primary">
      <Icon
        size={14}
        aria-hidden
        className={
          value === 'Explained'
            ? 'text-success'
            : value === 'Missing evidence'
              ? 'text-text-secondary'
              : 'text-warning'
        }
      />
      {value}
    </span>
  );
}
export function Proof({ period, row }: { period: Period; row: ExceptionRow }) {
  const q = useEvents(period, row.key);
  const r = q.data?.rows[0],
    d = r?.detail;
  if (q.isFetching) return <p role="status">Loading evidence…</p>;
  if (
    !r ||
    !d ||
    r.at !== row.at ||
    r.kind !== row.kind ||
    r.status !== row.status ||
    r.amount !== row.amount ||
    r.ref !== row.ref ||
    r.terminal !== row.terminal ||
    JSON.stringify(r.snapshot) !== JSON.stringify(row.snapshot)
  )
    return <p role="alert">Evidence unavailable or changed. Refresh the report.</p>;
  const timeline: [string | null, string][] = [
    [d.original, 'Original payment'],
    [
      r.at,
      {
        open: 'Order created',
        remove: 'Item removed before sending',
        edit: 'Payment method corrected',
      }[r.kind],
    ],
    [r.kitchen, 'Sent to kitchen'],
    [r.closed, 'Shift closed'],
    [d.received, 'Received by server'],
    [r.kind === 'open' ? (q.data?.asOf ?? null) : null, 'Still open at last check'],
  ];
  return (
    <div className="space-y-5 p-4 text-sm break-words">
      <div className="flex flex-wrap justify-between">
        <Status value={r.status} />
        <strong className="font-data">{money(r.amount)}</strong>
      </div>
      <h3 className="font-semibold">What happened</h3>
      <p>
        {
          {
            open: 'This takeaway is still open at the latest check. Its status at a past close is unknown.',
            remove:
              'The terminal recorded a removal before sending. A gesture alone does not establish a sale or a loss.',
            edit: 'The payment method changed on a later WITA day. See Register reconciliation for the frozen Z.',
          }[r.kind]
        }
      </p>
      {r.snapshot && (
        <div className={panel}>
          <h3 className="font-semibold">POS event snapshot</h3>
          <p>
            {r.snapshot.scope === 'extra'
              ? 'Supplement removed from a sent line'
              : r.snapshot.scope === 'line'
                ? 'Line removed'
                : 'Removal scope unavailable'}
          </p>
          <p>
            {r.snapshot.name ?? 'Product name unavailable'} · Quantity{' '}
            {r.snapshot.quantity ?? 'unavailable'}
          </p>
          <p>Restoration is not logged. This removal may have been undone.</p>
          {!d.received && <p>Server receipt time unavailable</p>}
          {r.snapshot.product && (
            <p className="break-all">Recorded product ID · {r.snapshot.product}</p>
          )}
        </div>
      )}
      {r.kind === 'edit' && (
        <div className="grid grid-cols-2 gap-2">
          {[
            ['Before', d.before],
            ['After', d.after],
          ].map(([label, v]) => (
            <div className={panel} key={label}>
              {label}
              <strong className="block">{v}</strong>
            </div>
          ))}
        </div>
      )}
      <h3 className="font-semibold">Timeline · WITA</h3>
      <ol className="space-y-3 border-l pl-4">
        {timeline
          .filter((t) => t[0])
          .sort((a, b) => Date.parse(a[0] ?? '') - Date.parse(b[0] ?? ''))
          .map(([t, l]) => (
            <li key={l}>
              <time className="block font-data text-text-secondary">{t && stamp(t)}</time>
              {l}
            </li>
          ))}
      </ol>
      <h3 className="font-semibold">Evidence</h3>
      <dl className="space-y-2">
        {Object.entries({
          Source:
            r.kind === 'edit'
              ? 'Payment method correction'
              : r.kind === 'open'
                ? 'Open order'
                : 'POS event',
          Reference: r.ref,
          Terminal: r.terminal,
          Station: r.stations.length ? r.stations.join(', ') : null,
          'Source ID': d.source,
          'Order ID': d.order,
          'Recorded line ID': d.line,

          Shift: d.shift,
          'Actor ID': d.actor,
          'Synced by ID': d.syncedBy,
          'Audit reference': d.audit,
        }).map(([k, v]) => (
          <div key={k} className="border-b pb-1">
            <dt className="text-text-secondary">{k}</dt>
            <dd className="font-data break-all">{v ?? 'Unavailable'}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
