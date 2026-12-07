// apps/backoffice/src/features/inventory/components/DisplayCountCorrectionForm.tsx
//
// ADR-058, lot L3 — correction d'un comptage par le propriétaire
// (spécification 058x, 6.7) : un nouveau reste par produit et un motif, par
// `correct_display_day_count_v3`. La correction porte sur la DERNIÈRE révision
// et doit couvrir tous ses produits (`correction_products_must_match`).
//
// Elle ne crée, ne modifie ni ne rejette aucune déclaration de perte : les
// déclarations du comptage sont montrées à côté, et se traitent dans la file
// « Stock declarations » (ADR-041).
//
// Clé d'idempotence en `useRef` : la même clé couvre les nouvelles tentatives
// d'un même envoi ; elle change après un succès ou un nouveau comptage.

import { useId, useRef, useState, type FormEvent, type JSX } from 'react';
import { toast } from 'sonner';
import { Input } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { parseStockQuantity } from '../stockQuantity.js';
import { displayErrorText } from '../displayErrors.js';
import type { ReviewClosing, ReviewItem } from '../displayDayReview.js';
import { useCorrectDisplayDayCount } from '../hooks/useDisplayDayReview.js';
import { NUM_CELL, NUM_HEAD, TEXT_HEAD, declarationStatusLabel, qty } from './displayReviewFormat.js';

const MIN_REASON = 3;
const MAX_REASON = 2000;

/** Reste de la dernière révision : celui que la correction remplace. */
function currentRemaining(item: ReviewItem): number | null {
  return item.corrected_qty ?? item.counted_qty;
}

function initialValues(items: ReviewItem[]): Record<string, string> {
  return Object.fromEntries(items.map((i) => {
    const v = currentRemaining(i);
    return [i.product_id, v === null ? '' : String(v)];
  }));
}

function declaredLosses(item: ReviewItem): string {
  const parts: string[] = [];
  if (item.rule_loss !== null) {
    parts.push(`Rule loss ${qty(item.rule_loss.quantity, item.unit)} (${declarationStatusLabel(item.rule_loss.declaration_status).toLowerCase()})`);
  }
  if (item.remark !== null) {
    parts.push(`Missing ${qty(item.remark.missing_qty, item.unit)} (${declarationStatusLabel(item.remark.declaration_status).toLowerCase()})`);
  }
  return parts.length === 0 ? 'None' : parts.join(' · ');
}

interface Props {
  closing: ReviewClosing;
  items: ReviewItem[];
  onDone: () => void;
}

export function DisplayCountCorrectionForm({ closing, items, onDone }: Props): JSX.Element {
  const id = useId();
  const mutation = useCorrectDisplayDayCount();
  const keyRef = useRef<string>(crypto.randomUUID());
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(items));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Une nouvelle révision remonte ce formulaire (le parent le clé sur
  // `latest_closing_id`) : valeurs et clé repartent de zéro. Un simple
  // rechargement de la revue n'efface pas la saisie en cours.

  const parsed = items.map((i) => ({ item: i, value: parseStockQuantity(values[i.product_id] ?? '') }));
  const invalid = parsed.some((p) => p.value === null);
  const changed = parsed.some((p) => p.value !== null && p.value !== currentRemaining(p.item));
  const reasonOk = reason.trim().length >= MIN_REASON;

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (mutation.isPending) return;
    if (invalid) { setError('Enter a remaining quantity of zero or more for every product, with at most three decimals.'); return; }
    if (!changed) { setError('Change at least one remaining quantity.'); return; }
    if (!reasonOk) { setError(`Enter a correction reason of at least ${MIN_REASON} characters.`); return; }
    setError(null);
    mutation.mutate({
      closingId: closing.latest_closing_id,
      // `invalid` est faux ici : chaque produit a une valeur, aucun n'est omis.
      counts: parsed.flatMap((p) => (p.value === null ? [] : [{ product_id: p.item.product_id, remaining_qty: p.value }])),
      reason: reason.trim(),
      idempotencyKey: keyRef.current,
    }, {
      onSuccess: ({ revision }) => {
        keyRef.current = crypto.randomUUID();
        setReason('');
        toast.success(revision === null ? 'Count corrected.' : `Count corrected (revision ${revision}).`);
        onDone();
      },
      onError: (e) => { setError(displayErrorText(e)); },
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-labelledby={`${id}-title`}
      className="space-y-3 rounded-md border border-border-strong p-4" data-testid="display-count-correction">
      <h3 id={`${id}-title`} className="font-medium">Correct the count</h3>
      <p className="text-sm text-text-secondary">
        Enter the true remaining quantity for each product. The display moves by the difference, according to the rule recorded at the count.
        Declared losses are not changed: approve or reject them in Stock declarations.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">New remaining quantity per product, with the losses already declared</caption>
          <thead>
            <tr className="text-text-secondary">
              <th scope="col" className={TEXT_HEAD}>Product</th>
              <th scope="col" className={NUM_HEAD}>Current remaining</th>
              <th scope="col" className={NUM_HEAD}>New remaining</th>
              <th scope="col" className={TEXT_HEAD}>Declared losses</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const inputId = `${id}-qty-${item.product_id}`;
              return (
                <tr key={item.product_id} className="border-t border-border-subtle">
                  <th scope="row" className="p-2 text-left font-medium">
                    <label htmlFor={inputId}>{item.product_name}</label>
                  </th>
                  <td className={NUM_CELL}>{qty(currentRemaining(item), item.unit)}</td>
                  <td className="p-2 text-right">
                    <Input id={inputId} type="number" inputMode="decimal" min={0} step="any"
                      className="ml-auto w-28 text-right font-mono tabular-nums"
                      value={values[item.product_id] ?? ''} disabled={mutation.isPending}
                      aria-invalid={parseStockQuantity(values[item.product_id] ?? '') === null}
                      onChange={(e) => { setValues((v) => ({ ...v, [item.product_id]: e.target.value })); }} />
                  </td>
                  <td className="p-2 text-text-secondary">{declaredLosses(item)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <label htmlFor={`${id}-reason`} className="block text-sm font-medium">Correction reason</label>
        <textarea id={`${id}-reason`} rows={2} maxLength={MAX_REASON} value={reason} disabled={mutation.isPending}
          onChange={(e) => { setReason(e.target.value); }}
          className={`mt-1 block w-full rounded-md border border-border-strong bg-bg-input px-3 py-2 text-sm text-text-primary ${FOCUS_RING}`} />
        <p className="mt-1 text-xs text-text-muted">At least {MIN_REASON} characters. Kept in the count history.</p>
      </div>
      {error !== null && (
        <p role="alert" className="rounded-md border border-danger bg-danger-soft px-3 py-2 text-sm text-danger-as-text">{error}</p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={mutation.isPending}>Cancel</Button>
        <Button type="submit" variant="ink" size="sm" disabled={mutation.isPending}>
          {mutation.isPending ? 'Saving…' : 'Save correction'}
        </Button>
      </div>
    </form>
  );
}
