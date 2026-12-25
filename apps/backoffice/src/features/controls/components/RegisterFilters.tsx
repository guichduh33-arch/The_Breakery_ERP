import { type JSX } from 'react';
import { Select } from '@breakery/ui';
import type { CsvColumn } from '@breakery/domain';
import { ExportMenu } from '@/features/reports/components/ExportMenu.js';
import type { Finding } from '../controlsContract.js';

export interface Limits { event: string; status: string; explained: string }
export const initial: Limits = { event: '', status: '', explained: '' };

export function matches(f: Finding, l: Limits) {
  if (!f.registerDay) return !(l.event || l.status || l.explained);
  return (!l.event || l.event === f.event) && (!l.status || l.status === f.status)
    && (!l.explained || l.explained === (f.explanation ? 'Already explained' : 'Open'));
}

// Le téléchargement ne reçoit que la projection expurgée, aucune note ou identité.
export function exportRows(rows: readonly Finding[]) {
  return rows.flatMap(f => f.registerDay && f.event && f.alias && f.status ? [{
    day: f.registerDay, event: f.event, reference: f.alias, amount: f.amount,
    status: f.status, explained: f.explanation ? 'Already explained' : 'Open',
  }] : []);
}
export const columns: CsvColumn<ReturnType<typeof exportRows>[number]>[] = [
  { header: 'Day WITA', accessor: x => x.day },
  { header: 'Event', accessor: x => x.event },
  { header: 'Reference', accessor: x => x.reference },
  { header: 'Amount IDR', accessor: x => x.amount, format: 'idr' },
  { header: 'Evidence', accessor: x => x.status },
  { header: 'Explanation', accessor: x => x.explained },
];

interface Props {
  all: readonly Finding[];
  visible: readonly Finding[];
  limits: Limits;
  change: (l: Limits) => void;
}

export function RegisterFilters({ all, visible, limits, change }: Props): JSX.Element {
  const rows = exportRows(visible);
  const options = (key: 'event' | 'status') =>
    [...new Set(all.flatMap(f => f[key] ? [f[key]] : []))].sort();
  return <fieldset className="flex flex-wrap items-end gap-3">
    <legend className="text-sm font-medium">Register transactions · Reversals</legend>
    {(['event', 'status', 'explained'] as const).map(k => (
      <label key={k} className="grid gap-1 text-sm">
        {{ event: 'Event type', status: 'Evidence status', explained: 'Explanation' }[k]}
        <Select value={limits[k]} onChange={e => change({ ...limits, [k]: e.target.value })}>
          <option value="">All</option>
          {(k === 'explained' ? ['Open', 'Already explained'] : options(k)).map(v =>
            <option key={v}>{v}</option>)}
        </Select>
      </label>
    ))}
    <ExportMenu csv={{ rows, columns, filename: 'register-reversals' }} disabled={!rows.length} />
  </fieldset>;
}
