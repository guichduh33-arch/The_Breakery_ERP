import type { CsvColumn } from '@breakery/domain';
import { isIsoDay, parseFinding, type Finding } from './controlsContract.js';

export const rules = ['R03-A', 'R03-B', 'R03-C', 'R03-D', 'R03-E', 'R03-F'];
export const statuses = ['Confirmed discrepancy', 'Missing evidence', 'Review required', 'Explained settlement'];
export const events = ['Recognition', 'Paid status', 'Payroll deduction'];

export interface Settlement extends Finding {
  day: string;
  classification: string;
  event: string;
  alias: string;
  proof: Record<string, unknown>;
}

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseSettlements(data: unknown): Settlement[] {
  if (!record(data) || !Array.isArray(data.findings)) throw new Error('Unavailable');
  return data.findings.map((raw: unknown) => {
    const f = parseFinding(raw);
    if (!record(raw) || f?.ctl !== 'R03' || !rules.includes(f.kind)
      || typeof raw.day !== 'string' || !isIsoDay(raw.day)
      || typeof raw.classification !== 'string' || !statuses.includes(raw.classification)
      || typeof raw.event !== 'string' || !events.includes(raw.event)
      || typeof raw.alias !== 'string' || !/^Order-[a-f0-9]{16}$/.test(raw.alias)
      || !record(raw.proof)) throw new Error('Unavailable');
    return { ...f, day: raw.day, classification: raw.classification, event: raw.event,
      alias: raw.alias, proof: raw.proof };
  });
}

// Liste blanche stricte. Ne jamais passer les pièces, notes ou références brutes au téléchargement.
export const settlementColumns: CsvColumn<Settlement>[] = [
  { header: 'Date WITA', accessor: r => r.day },
  { header: 'Rule v1', accessor: r => r.kind },
  { header: 'Status', accessor: r => r.classification },
  { header: 'Order amount IDR', accessor: r => typeof r.proof.total === 'number' ? r.proof.total : null, format: 'idr' },
  { header: 'Reference', accessor: r => r.alias },
];

export function shifts(row: Settlement): string[] {
  const { session, payments } = row.proof;
  return [session, ...(Array.isArray(payments) ? payments.filter(record).map(p => p.session) : [])]
    .filter((v): v is string => typeof v === 'string');
}
