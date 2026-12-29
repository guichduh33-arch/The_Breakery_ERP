import { FOCUS_RING } from '@/components/focusRing.js';
import { useState, useRef } from 'react';
import { Proof, Status, useEvents, stamp, money, panel, type Period } from './ExceptionProof.js';
import { BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts';
import { AlertTriangle, RefreshCw, ShoppingBag, Undo2, History } from 'lucide-react';
import { Sheet, SheetDescription } from '@breakery/ui';
import { todayIsoDate } from '@breakery/utils';
import { Button, SheetContent, SheetHeader, SheetTitle } from '@/components/BackofficeUi.js';
import { ReportTable } from '@/features/reports/components/ReportTable.js';
import { ExportMenu } from '@/features/reports/components/ExportMenu.js';
import { COGS_BASE } from '@/features/reports/utils/chartColors.js';

import { useOwnerScope } from '../hooks/useOwnerScope.js';

import { shiftIsoDay } from '../controlsContract.js';
import {
  columns,
  exceptionExport,
  reference,
  names,
  kinds,
  states,
  type Summary,
  type ExceptionRow,
  type Kind,
} from '../exceptions.js';

const inputClasses =
  `rounded-md border border-border-strong bg-white px-2 py-2 text-sm min-w-0 placeholder:text-text-muted ${FOCUS_RING}`;
const icons = { open: ShoppingBag, remove: Undo2, edit: History };
function Filter({
  label,
  value,
  options,
  set,
}: {
  label: string;
  value: string;
  options: string[];
  set: (s: string) => void;
}) {
  return (
    <select
      aria-label={label}
      className={inputClasses}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">All {label}</option>
      {options.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  );
}
function Results({ data, period }: { data: Summary; period: Period }) {
  const [kind, setKind] = useState<Kind | ''>(''),
    [device, setDevice] = useState(''),
    [station, setStation] = useState(''),
    [status, setStatus] = useState(''),
    [sort, setSort] = useState('Newest first'),
    [search, setSearch] = useState(''),
    [group, setGroup] = useState('time'),
    [bucket, setBucket] = useState(''),
    [selected, select] = useState<ExceptionRow | null>(null);
  const current = data.rows.find((r) => r.key === selected?.key);
  const opener = useRef<HTMLButtonElement | null>(null);
  const change = (fn: (s: string) => void) => (v: string) => {
    setBucket('');
    fn(v);
  };
  const choose = (v: Kind | '') => {
    setKind(v);
    setBucket('');
    setGroup('time');
  };
  const base = data.rows.filter(
    (r) =>
      (!device || device === r.terminal) &&
      (!station || r.stations.includes(station)) &&
      (!status || status === r.status) &&
      [r.ref, r.key, r.snapshot?.name, r.terminal].some((v) =>
        v?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  const graph = kind || 'remove';
  const x = (r: ExceptionRow) =>
    group === 'terminal'
      ? (r.terminal ?? 'Unavailable')
      : period.week
        ? r.at.slice(5, 10)
        : r.at.slice(11, 13);
  const series = base.filter((r) => r.kind === graph);
  const labels =
    group === 'terminal'
      ? Object.keys(data.activity)
          .filter((d) => !device || d === device)
          .sort()
      : Array.from({ length: period.week ? 7 : 24 }, (_, i) =>
          period.week ? shiftIsoDay(data.start, i).slice(5) : String(i).padStart(2, '0'),
        );
  const bars = labels.map((label) => ({
    label,
    count: series.filter((r) => x(r) === label).length,
  }));
  const visible = base
    .filter((r) => (!kind || kind === r.kind) && (!bucket || x(r) === bucket))
    .sort((a, b) => {
      const delta = Date.parse(b.at) - Date.parse(a.at);
      if (sort === 'Oldest first') return -delta;
      if (sort === 'Highest amount') return (b.amount ?? -1) - (a.amount ?? -1) || delta;
      return delta;
    });
  const filterBar = (label: string) => {
    setKind(graph);
    setBucket(bucket === label ? '' : label);
  };
  const unavailable = graph === 'remove' && !data.terminals;
  const horizontal = group === 'terminal';
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {kinds.map((k) => {
          const rows = data.rows.filter((r) => r.kind === k),
            Icon = icons[k];
          const unknown = k === 'remove' && !data.terminals;
          const oldest = rows.at(-1);
          return (
            <button
              key={k}
              className={
                panel +
                ' text-left flex flex-col focus-visible:ring-2 aria-pressed:ring-2 aria-pressed:ring-info'
              }
              aria-pressed={kind === k}
              onClick={() => choose(kind === k ? '' : k)}
            >
              <span className="flex justify-between gap-2 font-semibold">
                {names[k]}
                <Icon className="text-info" size={18} aria-hidden />
              </span>
              <span className="font-data tabular-nums text-3xl">{unknown ? '—' : rows.length}</span>
              <span className="text-xs text-text-secondary">
                {unknown
                  ? 'Data unavailable'
                  : k === 'open'
                    ? rows.filter((r) => r.closed).length +
                      ' with closed shifts' +
                      (oldest ? ' · Oldest ' + stamp(oldest.at) : '')
                    : k === 'remove'
                      ? data.adds +
                        ' observed adds · ' +
                        (data.adds
                          ? ((100 * rows.length) / data.adds).toFixed(1) + ' per 100'
                          : 'Rate unavailable')
                      : rows.filter((r) => r.status !== 'Explained').length +
                        ' to check · Prior-day payments'}
              </span>
              <span className="text-sm text-info">
                {['View orders', 'View activity', 'View changes'][kinds.indexOf(k)]} →
              </span>
            </button>
          );
        })}
      </div>
      <p className="rounded-md bg-white p-3 text-sm text-text-secondary">
        <AlertTriangle className="inline mr-1" size={16} />
        Partial coverage · {data.terminals} terminals with activity · {data.late} events received
        after their WITA day. Offline events may be missing. Takeaways show orders created through
        the selected period and still open now. Only prior-day payment method changes are monitored.
        Other back-office edits are not covered.
      </p>
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Activity breakdown · WITA</h3>
          <div className="flex flex-wrap gap-2">
            <select
              className={inputClasses}
              aria-label="Chart category"
              value={graph}
              onChange={(e) => choose(e.target.value as Kind)}
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
            <select
              className={inputClasses}
              value={group}
              aria-label="Group by"
              onChange={(e) => change(setGroup)(e.target.value)}
            >
              <option value="time">{period.week ? 'By day' : 'By hour'}</option>
              {graph === 'remove' && <option value="terminal">By terminal</option>}
            </select>
          </div>
        </div>
        {graph === 'open' ? (
          <p>Historical comparison unavailable. No closing snapshots.</p>
        ) : unavailable ? (
          <p>Data unavailable</p>
        ) : (
          <>
            <div className="min-w-0 overflow-y-auto max-h-72">
              <ResponsiveContainer
                width="100%"
                height={horizontal ? Math.max(155, 36 * bars.length) : 155}
              >
                <BarChart data={bars} layout={horizontal ? 'vertical' : 'horizontal'}>
                  <XAxis
                    type={horizontal ? 'number' : 'category'}
                    {...(horizontal ? {} : { dataKey: 'label' })}
                    tick={{ fontSize: 11 }}
                    allowDecimals={false}
                  />
                  <YAxis
                    type={horizontal ? 'category' : 'number'}
                    {...(horizontal ? { dataKey: 'label' } : {})}
                    width={horizontal ? 124 : 32}
                    tick={{ fontSize: 11 }}
                    allowDecimals={false}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="count"
                    name={names[graph]}
                    fill={COGS_BASE}
                    maxBarSize={32}
                    isAnimationActive={false}
                    onClick={(_, i) => {
                      const bar = bars[i];
                      if (bar) filterBar(bar.label);
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <details>
              <summary className="cursor-pointer text-sm">View chart as table and filter</summary>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th>Period / terminal</th>
                    <th>Observed</th>
                    {horizontal && <th>All observed adds</th>}
                  </tr>
                </thead>
                <tbody>
                  {bars.map((b) => (
                    <tr className="text-center" key={b.label}>
                      <td>
                        <button
                          className="underline"
                          aria-pressed={bucket === b.label}
                          onClick={() => filterBar(b.label)}
                        >
                          {b.label}
                        </button>
                      </td>
                      <td>{b.count}</td>
                      {horizontal && <td>{data.activity[b.label]}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </div>
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between">
          <h3 className="font-semibold">Exceptions ({visible.length})</h3>
          {visible.length > 0 && (
            <ExportMenu csv={{ rows: exceptionExport(visible), columns, filename: 'exceptions' }} />
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
          <select
            aria-label="Sort exceptions"
            className={inputClasses}
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {['Newest first', 'Oldest first', 'Highest amount'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <select
            aria-label="Category"
            className={inputClasses}
            value={kind}
            onChange={(e) => choose(e.target.value as Kind | '')}
          >
            <option value="">All categories</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
          <Filter
            label="terminals"
            options={Object.keys(data.activity)}
            value={device}
            set={change(setDevice)}
          />
          <Filter
            label="stations"
            options={[...new Set(data.rows.flatMap((r) => r.stations))]}
            value={station}
            set={change(setStation)}
          />
          <Filter label="statuses" options={[...states]} value={status} set={change(setStatus)} />
          <input
            className={inputClasses}
            aria-label="Search reference"
            placeholder="Search reference…"
            value={search}
            onChange={(e) => change(setSearch)(e.target.value)}
          />
        </div>
        {bucket && (
          <button className="underline" onClick={() => setBucket('')}>
            Clear filter · {bucket}
          </button>
        )}
        <ReportTable<ExceptionRow, never>
          caption="Exceptions · WITA"
          rows={visible}
          rowKey={(r) => r.key}
          sortSpecs={{}}
          emptyText={
            kind === 'remove' && unavailable
              ? 'Data unavailable'
              : data.rows.length
                ? 'No matching events'
                : data.terminals
                  ? 'No exceptions observed'
                  : 'No linked records. Terminal data unavailable.'
          }
          columns={[
            {
              id: 'event',
              header: 'Reference / event',
              cell: (r) => (
                <button
                  className="text-left py-2 max-w-[13rem] whitespace-normal break-words focus-visible:ring-2"
                  aria-label={'View evidence ' + reference(r)}
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    select(r);
                  }}
                >
                  <strong className="text-info">{reference(r)} ›</strong>
                  <span className="block text-xs">
                    {names[r.kind]} · {r.at.slice(period.week ? 5 : 11, 16).replace('T', ' ')}
                  </span>
                  <span className="block text-xs">{r.terminal}</span>
                  {r.snapshot && (
                    <span className="block text-xs whitespace-normal break-words">
                      {r.snapshot.scope === 'extra'
                        ? 'Supplement'
                        : r.snapshot.scope === 'line'
                          ? 'Line'
                          : 'Scope unavailable'}{' '}
                      · {r.ref && r.snapshot.name}{' '}
                      {r.snapshot.quantity !== null
                        ? '× ' + r.snapshot.quantity
                        : 'Quantity unavailable'}
                    </span>
                  )}
                </button>
              ),
            },
            {
              id: 'amount',
              header: 'Amount',
              align: 'right',
              className: 'font-data tabular-nums',
              cell: (r) => money(r.amount),
            },
            { id: 'status', header: 'Status', cell: (r) => <Status value={r.status} /> },
          ]}
        />
      </div>
      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) select(null);
        }}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-lg"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
        >
          <SheetHeader>
            <SheetTitle>{selected ? names[selected.kind] : 'Evidence'}</SheetTitle>
            <SheetDescription>{selected ? reference(selected) : ''} · WITA</SheetDescription>
          </SheetHeader>
          {current ? (
            <Proof row={current} period={period} />
          ) : (
            selected && <p role="alert">Evidence unavailable. Refresh the report.</p>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
function Dashboard(period: Period) {
  const q = useEvents(period);
  return (
    <section aria-label="Exception summary" className="space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {period.week
            ? 'Weekly exceptions'
            : period.day === shiftIsoDay(todayIsoDate(), -1)
              ? 'Yesterday exceptions'
              : 'Daily exceptions'}
        </h2>
        <div className="flex flex-wrap gap-2 text-xs items-center">
          {q.isSuccess && q.data && !q.isFetching && (
            <span>Last refresh {stamp(q.data.asOf)} WITA</span>
          )}
          <Button variant="secondary" disabled={q.isFetching} onClick={() => void q.refetch()}>
            <RefreshCw size={14} /> {q.isError ? 'Retry' : 'Refresh'}
          </Button>
        </div>
      </div>
      {q.isFetching ? (
        <div role="status" className="grid grid-cols-3 gap-3">
          <span className="sr-only">Loading exceptions…</span>
          {kinds.map((k) => (
            <div key={k} className="h-24 rounded bg-white animate-pulse" />
          ))}
        </div>
      ) : q.isError ? (
        <p role="alert">Could not load this report</p>
      ) : q.data ? (
        <Results data={q.data} period={period} />
      ) : (
        <p>Data unavailable</p>
      )}
    </section>
  );
}
export function ExceptionDashboard(period: Period) {
  const scope = useOwnerScope();
  return scope ? (
    <Dashboard key={scope.join('/') + period.day + String(period.week)} {...period} />
  ) : (
    <p>Sign in again to view exceptions.</p>
  );
}
