// apps/pos/src/features/stock/components/DisplayCountRemarks.tsx
//
// ADR-058 (spécification 058x, sections 6.4 et 6.6) — écarts du comptage
// aveugle, montrés APRÈS l'envoi seulement : pièces manquantes et pertes de
// règle par produit. Pour chaque produit dont des pièces manquent, une remarque
// est due : un motif de la liste fermée et une note d'au moins 3 caractères.
// Aucune autre quantité (ni attendue, ni comptée) n'est affichée.
import { useState, type FormEvent, type JSX } from 'react';
import { Button, Input, Select } from '@breakery/ui';
import type { CountRemark, CountResultItem, RemarkDue } from '../hooks/useBlindDisplayCount';
import {
  isWasteReason,
  MAX_WASTE_NOTE,
  MIN_WASTE_NOTE,
  WASTE_REASON_LABELS,
  WASTE_REASON_OPTIONS,
  type WasteReason,
} from '../wasteReasons';

interface Draft { reason: WasteReason | ''; note: string }

export function remarkComplete(draft: Draft | undefined): boolean {
  return draft !== undefined && draft.reason !== '' && draft.note.trim().length >= MIN_WASTE_NOTE
    && draft.note.trim().length <= MAX_WASTE_NOTE;
}

/** Écarts de l'envoi : pièces manquantes et pertes de règle, par produit. */
export function CountVariances({ items }: { items: CountResultItem[] }): JSX.Element {
  if (items.length === 0) return <p role="status" className="text-sm text-text-secondary">No missing pieces and no rule waste.</p>;
  return (
    <ul className="space-y-2" aria-label="Count variances">
      {items.map((item) => (
        <li key={item.product_id} className="rounded-md border border-border-subtle p-3 text-sm">
          <span className="font-semibold">{item.product_name}</span>
          {item.missing_qty > 0 && <span className="block text-text-secondary">Missing pieces: {item.missing_qty}</span>}
          {item.rule_waste_qty > 0 && (
            <span className="block text-text-secondary">
              Rule waste: {item.rule_waste_qty}
              {item.rule_waste_reason ? ` (${WASTE_REASON_LABELS[item.rule_waste_reason]})` : ''}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function RemarksForm({ due, pending, onSubmit }: {
  due: RemarkDue[];
  pending: boolean;
  onSubmit: (remarks: CountRemark[]) => Promise<void>;
}): JSX.Element {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const update = (id: string, patch: Partial<Draft>): void =>
    setDrafts((previous) => ({ ...previous, [id]: { reason: '', note: '', ...previous[id], ...patch } }));
  const ready = due.length > 0 && due.every((row) => remarkComplete(drafts[row.product_id]));
  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!ready || pending) return;
    await onSubmit(due.map((row) => {
      const draft = drafts[row.product_id]!;
      return { product_id: row.product_id, waste_reason: draft.reason as WasteReason, note: draft.note.trim() };
    }));
  }
  return (
    <form onSubmit={(event) => { void submit(event); }} className="space-y-3" aria-label="Missing piece remarks">
      <p className="text-sm text-text-secondary">Explain each missing piece: choose a reason and write a short note. Every remark becomes a waste declaration for owner approval.</p>
      {due.map((row) => {
        const draft = drafts[row.product_id];
        return (
          <section key={row.product_id} className="grid gap-3 rounded-md border border-border-subtle p-4 sm:grid-cols-2">
            <h3 className="font-semibold sm:col-span-2">{row.product_name} <span className="text-sm font-normal text-text-secondary">· {row.missing_qty} missing</span></h3>
            <label className="space-y-1 text-sm">Reason — {row.product_name}
              <Select value={draft?.reason ?? ''} required disabled={pending}
                onChange={(event) => update(row.product_id, { reason: isWasteReason(event.target.value) ? event.target.value : '' })}>
                <option value="">Select a reason</option>
                {WASTE_REASON_OPTIONS.map((code) => <option key={code} value={code}>{WASTE_REASON_LABELS[code]}</option>)}
              </Select>
            </label>
            <label className="space-y-1 text-sm">Note (required) — {row.product_name}
              <Input value={draft?.note ?? ''} required minLength={MIN_WASTE_NOTE} maxLength={MAX_WASTE_NOTE} disabled={pending}
                aria-invalid={draft !== undefined && draft.note !== '' && !remarkComplete({ reason: 'other', note: draft.note })}
                onChange={(event) => update(row.product_id, { note: event.target.value })} />
            </label>
          </section>
        );
      })}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={!ready || pending}>
          {pending ? 'Recording…' : 'Record remarks'}
        </Button>
      </div>
    </form>
  );
}
