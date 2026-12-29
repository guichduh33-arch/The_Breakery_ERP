import type { CsvColumn } from '@breakery/domain';
import { isIsoDay, shiftIsoDay } from './controlsContract.js';

export const names = {
  open: 'Open takeaway',
  remove: 'Pre-send removals',
  edit: 'Prior-day payment changes',
};
export const states = ['Needs review', 'Missing evidence', 'Explained'] as const;
export const kinds = ['open', 'remove', 'edit'] as const;
export type Kind = (typeof kinds)[number];
const fail = (): never => {
  throw new Error('Data unavailable');
};
const obj = (v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : fail();
const str = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 512 ? v : fail());
const num = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fail();
const nullable = (v: unknown) => (v === null ? null : str(v));
function pick<T extends string>(v: unknown, options: readonly T[]): T {
  return options.find((x) => x === v) ?? fail();
}
const keyOf = (v: unknown) => (/^EX-[a-f0-9]{32}$/.test(str(v)) ? str(v) : fail());
const terminal = (v: unknown) => (/^POS-[a-f0-9]{10}$/.test(str(v)) ? str(v) : fail());
const id = (v: unknown) =>
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(str(v)) ? str(v) : fail();
const optId = (v: unknown) => (v === null ? null : id(v));
function time(v: unknown) {
  const s = str(v);
  if (
    !isIsoDay(s.slice(0, 10)) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?\+08:00$/.test(s) ||
    !Number.isFinite(Date.parse(s))
  )
    fail();
  return s;
}
const optionalTime = (v: unknown) => (v === null ? null : time(v));
function proof(value: unknown, kind: Kind) {
  const d = obj(value);
  const result = {
    source: id(d.source),
    order: optId(d.order),
    line: optId(d.line),
    shift: optId(d.shift),
    actor: optId(d.actor),
    syncedBy: optId(d.syncedBy),
    received: optionalTime(d.received),
    original: optionalTime(d.original),
    before: nullable(d.before),
    after: nullable(d.after),
    audit: nullable(d.audit),
    noteId: optId(d.noteId),
    note: nullable(d.note),
    history: Array.isArray(d.removedNotes)
      ? d.removedNotes.map((v: unknown) => {
          const item = obj(v);
          return { id: id(item.id), note: str(item.note), removedAt: time(item.removedAt) };
        })
      : fail(),
  };
  if (
    (kind === 'open' && result.source !== result.order) ||
    (kind === 'edit' && (!result.order || !result.original || !result.before || !result.after)) ||
    !!result.note !== !!result.noteId
  )
    fail();
  return result;
}
export function parseExceptions(input: unknown, day: string, week: boolean, key?: string) {
  const o = obj(input);
  if (
    !isIsoDay(day) ||
    o.day !== day ||
    o.week !== week ||
    !Array.isArray(o.rows) ||
    o.rows.length > 1000 ||
    (key && o.rows.length !== 1)
  )
    return fail();
  const asOf = time(o.asOf),
    start = week ? shiftIsoDay(day, -7) : day,
    end = week ? shiftIsoDay(day, -1) : day;
  const activity = Object.fromEntries(
    Object.entries(obj(o.activity)).map(([k, v]) => [terminal(k), num(v)] as const),
  );
  if (
    Object.keys(activity).length !== num(o.terminals) ||
    Object.values(activity).reduce((a, b) => a + b, 0) !== num(o.adds)
  )
    fail();
  const seen = new Set<string>();
  const rows = o.rows.map((raw: unknown) => {
    const r = obj(raw),
      k = keyOf(r.key),
      at = time(r.at),
      kind = pick(r.kind, kinds),
      status = pick(r.status, states);
    if (
      seen.has(k) ||
      (kind !== 'open' && at.slice(0, 10) < start) ||
      at.slice(0, 10) > end ||
      Date.parse(at) > Date.parse(asOf) ||
      !Array.isArray(r.stations) ||
      (key ? k !== key : r.detail !== null)
    )
      return fail();
    seen.add(k);
    const detail = key ? proof(r.detail, kind) : null;
    const snap = r.snapshot === null ? null : obj(r.snapshot);
    const snapshot = snap
      ? {
          scope: pick(snap.scope, ['line', 'extra', 'unknown'] as const),
          name: nullable(snap.name),
          product: optId(snap.product),
          quantity:
            snap.quantity === null
              ? null
              : typeof snap.quantity === 'number' &&
                  Number.isFinite(snap.quantity) &&
                  snap.quantity > 0 &&
                  snap.scope === 'line'
                ? snap.quantity
                : fail(),
        }
      : null;
    if (
      (kind === 'remove') !== !!snapshot ||
      (snapshot &&
        status !== 'Missing evidence' &&
        (snapshot.scope === 'unknown' ||
          (!snapshot.name && !snapshot.product) ||
          (detail && (!detail.received || Date.parse(detail.received) < Date.parse(at)))))
    )
      fail();
    const device = r.terminal === null ? null : terminal(r.terminal);
    if (kind === 'remove' && (!device || !(device in activity) || r.amount !== null)) fail();
    if (
      detail &&
      ((status === 'Explained' && !detail.noteId) ||
        (status !== 'Missing evidence' &&
          ((kind === 'edit' && !detail.audit) ||
            (kind === 'remove' && (!detail.line || !detail.actor)))))
    )
      fail();
    return {
      key: k,
      kind,
      at,
      status,
      snapshot,
      terminal: device,
      ref: nullable(r.ref),
      stations: r.stations.map(str),
      amount:
        r.amount === null
          ? null
          : typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount >= 0
            ? r.amount
            : fail(),
      closed: optionalTime(r.closed),
      kitchen: optionalTime(r.kitchen),
      detail,
    };
  });
  return {
    rows,
    asOf,
    activity,
    adds: num(o.adds),
    late: num(o.late),
    terminals: num(o.terminals),
    start,
    end,
  };
}
export type Summary = ReturnType<typeof parseExceptions>;
export type ExceptionRow = Summary['rows'][number];
export function exceptionExport(rows: ExceptionRow[]) {
  return rows.map((r) => ({
    time: time(r.at).slice(0, 16).replace('T', ' '),
    ref: keyOf(r.key).slice(0, 15),
    category: names[pick(r.kind, kinds)],
    amount:
      r.amount === null
        ? 'Unavailable'
        : Number.isFinite(r.amount) && r.amount >= 0
          ? r.amount
          : fail(),
    status: pick(r.status, states),
  }));
}
export const columns: CsvColumn<ReturnType<typeof exceptionExport>[number]>[] = [
  { header: 'Time WITA', accessor: (r) => r.time },
  { header: 'Reference', accessor: (r) => r.ref },
  { header: 'Category', accessor: (r) => r.category },
  { header: 'Amount IDR', accessor: (r) => r.amount },
  { header: 'Status', accessor: (r) => r.status },
];

export function reference(row: ExceptionRow) {
  return row.ref ?? (row.snapshot?.name ?? row.terminal ?? 'Event') + ' · ' + row.key.slice(0, 12);
}
