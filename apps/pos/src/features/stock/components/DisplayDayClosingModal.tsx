import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button, FullScreenModal, Input, Select } from '@breakery/ui';
import { todayIsoDate } from '@breakery/utils';
import { useAuthStore } from '@/stores/authStore';
import { usePOSStockProducts } from '../hooks/usePOSStockProducts';
import { useDisplayDayClosing, type DisplayDayItem } from '../hooks/useDisplayDayClosing';
import { isDisplayQuantity } from '../quantity';
import {
  isValidWasteNote,
  isWasteReason,
  MAX_WASTE_NOTE,
  MIN_WASTE_NOTE,
  NOTE_REQUIRED_REASON,
  WASTE_REASON_LABELS,
  WASTE_REASON_OPTIONS,
  recordedWasteReasonLabel,
  type WasteReason,
} from '../wasteReasons';
import { COUNT_BOX, CountKeypad, useCountCursor } from './CountKeypad';

type CountField = 'remaining' | 'waste';
const fieldKey = (id: string, field: CountField): string => `${id}:${field}`;

interface CountRow {
  id: string;
  name: string;
  unit: string;
  remaining: string;
  waste: string;
  /** S1-18 — motif de la liste fermée et note facultative, saisis pour une perte. */
  reason: WasteReason | '';
  note: string;
  /** Motif d'un comptage déjà enregistré : texte serveur, affiché en lecture seule. */
  recordedReason: string | null;
  wasteStatus: string | null;
}

export function DisplayDayClosingModal({ onClose }: { onClose: () => void }) {
  const [day, setDay] = useState(todayIsoDate);
  const [rows, setRows] = useState<CountRow[]>([]);
  const [correcting, setCorrecting] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const products = usePOSStockProducts();
  const closing = useDisplayDayClosing(day);
  const user = useAuthStore((state) => state.user);
  const initialized = useRef('');
  const saved = closing.query.data;
  const pending = closing.pending;
  const locked = closing.mutation.isPending || pending !== null;
  const readOnly = saved !== null && saved !== undefined && !correcting && pending === null;

  useEffect(() => {
    if (closing.query.isPending || products.isPending) return;
    const identity = `${day}:${saved?.closing_id ?? 'new'}:${pending === null ? 'ready' : 'pending'}`;
    if (initialized.current === identity) return;
    initialized.current = identity;
    const catalogue = products.data ?? [];
    const fresh = { reason: '' as const, note: '', recordedReason: null };
    const recordedOf = (id: string) => saved?.items.find((candidate) => candidate.product_id === id);
    const recordedLabel = (item?: { waste_reason: string | null; waste_reason_code?: WasteReason | null }) =>
      item ? recordedWasteReasonLabel(item.waste_reason_code, item.waste_reason) : null;
    const row = (item: { product_id: string; remaining_qty: number; waste_qty: number }) => {
      const product = catalogue.find((candidate) => candidate.id === item.product_id);
      const recorded = recordedOf(item.product_id);
      return { id: item.product_id, name: recorded?.product_name ?? product?.name ?? 'Display product',
        unit: recorded?.unit ?? product?.unit ?? 'pcs', remaining: String(item.remaining_qty),
        waste: String(item.waste_qty), wasteStatus: recorded?.waste_status ?? null };
    };
    // Une tentative de comptage neuf garde son motif et sa note ; une correction
    // et un comptage enregistré montrent le motif tel que le serveur l'a gardé.
    setRows(pending?.closingId === null
      ? pending.items.map((item) => ({ ...row(item), reason: item.waste_reason ?? '', note: item.waste_note ?? '',
        recordedReason: null }))
      : pending
        ? pending.items.map((item) => ({ ...row(item), ...fresh,
          recordedReason: recordedLabel(recordedOf(item.product_id)) }))
        : saved
          ? saved.items.map((item) => ({ ...row(item), ...fresh, recordedReason: recordedLabel(item) }))
          : catalogue.map((product) => ({ id: product.id, name: product.name, unit: product.unit,
            remaining: '', waste: '0', wasteStatus: null, ...fresh })));
    setCorrecting(pending?.closingId !== null && pending?.closingId !== undefined);
    setCorrectionReason(pending?.correctionReason ?? '');
    setConfirmation(null);
  }, [day, saved, pending, products.data, products.isPending, closing.query.isPending]);

  function update(id: string, patch: Partial<Pick<CountRow, 'remaining' | 'waste' | 'reason' | 'note'>>) {
    setRows((previous) => previous.map((row) => row.id === id ? { ...row, ...patch } : row));
  }
  // Une correction ne renvoie que les restes : les motifs déjà enregistrés ne se ressaisissent pas.
  const validRows = rows.length > 0 && rows.every((row) => row.remaining !== ''
    && isDisplayQuantity(Number(row.remaining)) && row.waste !== '' && isDisplayQuantity(Number(row.waste))
    && (correcting || Number(row.waste) === 0 || (row.reason !== '' && isValidWasteNote(row.reason, row.note))));
  const canSubmit = closing.canCount && validRows && !closing.storageError
    && !closing.query.isError && !products.isError && !closing.query.isPending && !products.isPending
    && (!correcting || correctionReason.trim().length >= 3);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit && pending === null) return;
    const items: DisplayDayItem[] = rows.map((row) => {
      const reason = correcting || Number(row.waste) <= 0 || row.reason === '' ? null : row.reason;
      return { product_id: row.id, remaining_qty: Number(row.remaining), waste_qty: Number(row.waste),
        waste_reason: reason, waste_note: reason === null ? null : row.note.trim() || null };
    });
    try {
      await closing.mutation.mutateAsync(pending ?? { businessDay: day, items,
        closingId: correcting ? saved?.closing_id ?? null : null, correctionReason });
      setCorrecting(false);
      setConfirmation(correcting ? 'Count correction recorded.' : 'End-of-day count recorded. Waste awaits owner approval.');
    } catch {
      // La tentative durable garde les mêmes quantités et la même clé en cas de résultat incertain.
    }
  }
  // ADR-058 décision 4 : seul le propriétaire corrige un comptage envoyé.
  const canCorrect = saved && user?.role_code === 'SUPER_ADMIN';
  const errorMessage = closing.storageError ?? closing.mutation.error?.message ?? closing.query.error?.message ?? products.error?.message;

  // Clavier à côté de la liste : « Next » va au reste du produit suivant ; la
  // perte (presque toujours 0) se touche à la main. En correction, seuls les
  // restes changent.
  const order = useMemo(() => rows.flatMap((row) => [
    { key: fieldKey(row.id, 'remaining'), label: `${row.name} — remaining` },
    ...(correcting ? [] : [{ key: fieldKey(row.id, 'waste'), label: `${row.name} — waste`, skip: true }]),
  ]), [rows, correcting]);
  const cursor = useCountCursor(order);
  const editable = !locked && !readOnly;
  const activeValue = (() => {
    if (cursor.activeKey === null) return '';
    const [id, field] = cursor.activeKey.split(':') as [string, CountField];
    const row = rows.find((candidate) => candidate.id === id);
    return row ? row[field] : '';
  })();
  function typeIntoActive(next: string): void {
    if (cursor.activeKey === null) return;
    const [id, field] = cursor.activeKey.split(':') as [string, CountField];
    update(id, { [field]: cursor.typed(activeValue, next) });
  }
  const numberBox = (row: CountRow, field: CountField, disabled: boolean) => (
    <Input ref={cursor.register(fieldKey(row.id, field))} type="number" inputMode="none" min="0" step="0.001" required
      aria-label={`${field === 'remaining' ? 'Remaining' : 'Waste'} — ${row.name}`}
      className={COUNT_BOX}
      value={row[field]} disabled={disabled}
      onFocus={() => cursor.onFocus(fieldKey(row.id, field))}
      onChange={(event) => update(row.id, { [field]: event.target.value })} />
  );

  return (
    <FullScreenModal open onOpenChange={(open) => { if (!open && !closing.mutation.isPending) onClose(); }}
      accessibleTitle="End-of-day display count">
      <form onSubmit={(event) => { void submit(event); }} className="m-auto flex h-[94dvh] w-full max-w-6xl flex-col rounded-xl bg-bg-overlay shadow-modal">
        <header className="space-y-2 border-b border-border-subtle px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 className="text-xl font-semibold">End-of-day display count</h2>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-sm">Business day
                <Input type="date" value={day} max={todayIsoDate()} disabled={locked} className="w-44"
                  onChange={(event) => { setDay(event.target.value); setCorrecting(false); closing.mutation.reset(); }} />
              </label>
              <Button type="button" variant="secondary" onClick={onClose} disabled={closing.mutation.isPending}>Close</Button>
            </div>
          </div>
          <p className="text-sm text-text-secondary">Count the products still present after removing waste. Remaining quantities are recorded for review. Global stock changes for waste require owner approval.</p>
          {pending && <p role="status" className="text-sm text-text-secondary">The previous result is unconfirmed. Retry the same count to check it.</p>}
          {saved && !pending && <p role="status" className="text-sm text-text-secondary">Recorded · revision {saved.revision}</p>}
          {confirmation && <p role="status">{confirmation}</p>}
          {errorMessage && <p role="alert" className="text-sm text-danger">{errorMessage}</p>}
        </header>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {(closing.query.isPending || products.isPending) && <p role="status">Loading display products…</p>}
          {rows.length > 0 && (
            // Une ligne fine par produit : nom, reste, perte. Le motif d'une perte
            // s'ouvre sous la ligne, seulement si la perte n'est pas nulle.
            <div className="divide-y divide-border-subtle rounded-md border border-border-subtle">
              <div aria-hidden className="flex items-center gap-3 px-3 py-1.5 text-xs uppercase tracking-widest text-text-muted">
                <span className="flex-1">Product</span><span className="w-24 text-center">Remaining</span><span className="w-24 text-center">Waste</span>
              </div>
              {rows.map((row) => {
                const active = cursor.activeKey?.startsWith(`${row.id}:`) === true;
                return (
                  <section key={row.id} aria-label={row.name} className={`space-y-2 px-3 py-1.5 ${active ? 'bg-surface-4' : ''}`}>
                    <div className="flex items-center gap-3">
                      <h3 className="min-w-0 flex-1 truncate text-base font-semibold">{row.name} <span className="text-sm font-normal text-text-secondary">({row.unit})</span></h3>
                      {numberBox(row, 'remaining', locked || readOnly)}
                      {numberBox(row, 'waste', locked || readOnly || correcting)}
                    </div>
                    {Number(row.waste) > 0 && row.recordedReason !== null
                      && <p className="text-sm">Waste reason — <span className="text-text-secondary">{row.recordedReason}</span></p>}
                    {Number(row.waste) > 0 && row.recordedReason === null && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="space-y-1 text-sm">Waste reason — {row.name}
                          <Select value={row.reason} required disabled={locked || readOnly || correcting}
                            onChange={(event) => update(row.id, { reason: isWasteReason(event.target.value) ? event.target.value : '' })}>
                            <option value="">Select a reason</option>
                            {WASTE_REASON_OPTIONS.map((code) => <option key={code} value={code}>{WASTE_REASON_LABELS[code]}</option>)}
                          </Select>
                        </label>
                        <label className="space-y-1 text-sm">{row.reason === NOTE_REQUIRED_REASON ? 'Note (required)' : 'Note (optional)'} — {row.name}
                          <Input value={row.note} maxLength={MAX_WASTE_NOTE} required={row.reason === NOTE_REQUIRED_REASON}
                            minLength={MIN_WASTE_NOTE} disabled={locked || readOnly || correcting}
                            aria-invalid={row.reason !== '' && !isValidWasteNote(row.reason, row.note)}
                            onChange={(event) => update(row.id, { note: event.target.value })} />
                        </label>
                      </div>
                    )}
                    {row.wasteStatus && <p className="text-sm text-text-secondary">Waste approval · {row.wasteStatus}</p>}
                  </section>
                );
              })}
            </div>
          )}
          {correcting && <label className="block space-y-1 text-sm">Correction reason
            <Input value={correctionReason} minLength={3} maxLength={500} required disabled={locked}
              onChange={(event) => setCorrectionReason(event.target.value)} />
          </label>}
        </div>
        {editable && rows.length > 0 && (
          <div className="shrink-0 border-t border-border-subtle p-4 md:border-l md:border-t-0">
            <CountKeypad label={cursor.active?.label} value={activeValue} onChange={typeIntoActive}
              nextLabel={cursor.next?.label} onNext={() => { if (cursor.next) cursor.activate(cursor.next.key); }} />
          </div>
        )}
        </div>
        <footer className="flex justify-end gap-3 border-t border-border-subtle px-5 py-3">
          {readOnly && canCorrect && <Button type="button" variant="secondary" onClick={() => setCorrecting(true)}>Correct remaining counts</Button>}
          {!readOnly && <Button type="submit" variant="primary" disabled={closing.mutation.isPending || (!canSubmit && pending === null)}>
            {closing.mutation.isPending ? 'Recording…' : pending ? 'Retry same count' : correcting ? 'Record correction' : 'Record end-of-day count'}
          </Button>}
        </footer>
      </form>
    </FullScreenModal>
  );
}
