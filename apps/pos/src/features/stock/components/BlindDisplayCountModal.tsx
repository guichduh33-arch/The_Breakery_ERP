// apps/pos/src/features/stock/components/BlindDisplayCountModal.tsx
//
// ADR-058 (spécification 058x, sections 6.1 à 6.6) — comptage de vitrine
// aveugle, servi interrupteur allumé.
//
// - Jour métier : date d'ouverture du shift qui ferme la journée (6.1), passée
//   par l'appelant.
// - Produits : vitrine active en `required` ou `optional` ; un `optional` est
//   marqué facultatif, peut rester vide (il n'est alors pas envoyé) et porte un
//   rappel sans quantité de déclarer en perte les pièces trop anciennes. Les
//   `excluded` sont absents. Un produit `freeze` dit « Put in the freezer ».
// - Aucune quantité attendue, aucune saisie de perte (décision 2, 6.3).
// - Après l'envoi : écarts (pièces manquantes, pertes de règle) et remarques
//   dues ; un comptage déjà enregistré se relit pour finir les remarques.
import { useMemo, useState, type FormEvent, type JSX } from 'react';
import { Button, FullScreenModal, Input } from '@breakery/ui';
import { usePOSStockProducts, type POSStockProductRow } from '../hooks/usePOSStockProducts';
import {
  useBlindDisplayCount,
  type BlindCountItem,
  type CountRemark,
  type CountSubmitResult,
} from '../hooks/useBlindDisplayCount';
import { isDisplayQuantity } from '../quantity';
import { CountVariances, RemarksForm } from './DisplayCountRemarks';

/** Produits présentés au comptage : `excluded` absents, ordre du catalogue. */
export function countableProducts(rows: POSStockProductRow[]): POSStockProductRow[] {
  return rows.filter((row) => row.display_count_mode !== 'excluded');
}

/** Lignes envoyées : un `required` exige une quantité, un `optional` vide n'est pas envoyé. */
export function blindCountItems(rows: POSStockProductRow[], values: Record<string, string>): BlindCountItem[] | null {
  const items: BlindCountItem[] = [];
  for (const row of rows) {
    const raw = (values[row.id] ?? '').trim();
    if (raw === '') {
      if (row.display_count_mode === 'required') return null;
      continue;
    }
    const quantity = Number(raw);
    if (!isDisplayQuantity(quantity)) return null;
    items.push({ product_id: row.id, remaining_qty: quantity });
  }
  return items.length > 0 ? items : null;
}

export function BlindDisplayCountModal({ businessDay, onClose }: { businessDay: string; onClose: () => void }): JSX.Element {
  const products = usePOSStockProducts();
  const count = useBlindDisplayCount(businessDay);
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CountSubmitResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rows = useMemo(() => countableProducts(products.data ?? []), [products.data]);
  const items = useMemo(() => blindCountItems(rows, values), [rows, values]);
  const recorded = count.query.data ?? null;
  const busy = count.submit.isPending || count.remarks.isPending;
  const loading = products.isPending || count.query.isPending;
  // Remarques dues : celles de la réponse d'envoi, sinon celles relues du jour.
  const due = result
    ? result.items.filter((item) => item.remark_required && !item.remark_recorded)
      .map(({ product_id, product_name, missing_qty }) => ({ product_id, product_name, missing_qty }))
    : recorded?.remarks_due ?? [];
  const counted = result !== null || recorded !== null;
  const complete = result ? result.complete : recorded?.complete === true;

  async function submitCount(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (items === null || busy) return;
    try { setResult(await count.submit.mutateAsync(items)); }
    catch { /* Le message reste affiché ; un nouvel essai de la même saisie reprend la même clé. */ }
  }
  async function submitRemarks(remarks: CountRemark[]): Promise<void> {
    try {
      const outcome = await count.remarks.mutateAsync(remarks);
      // La lecture du jour, rechargée avant la fin de la mutation, porte les
      // remarques encore dues : l'écran repart d'elle.
      setResult(null);
      setNotice(outcome.complete ? 'Remarks recorded. The display count is complete.' : 'Remarks recorded.');
    } catch { /* Message affiché ; la lecture du jour est rechargée. */ }
  }
  const error = count.submit.error?.message ?? count.remarks.error?.message ?? count.query.error?.message ?? products.error?.message;

  return (
    <FullScreenModal open onOpenChange={(open) => { if (!open && !busy) onClose(); }} accessibleTitle="End-of-day display count">
      <div className="m-auto flex max-h-[94dvh] w-full max-w-4xl flex-col rounded-xl bg-bg-overlay shadow-modal">
        <header className="space-y-3 border-b border-border-subtle p-5">
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-xl font-semibold">End-of-day display count</h2>
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Close</Button>
          </div>
          <p className="text-sm text-text-secondary">Business day {businessDay}. Count the pieces still on display. Waste is not entered here: missing pieces are explained after the count.</p>
          {notice && <p role="status">{notice}</p>}
          {!notice && counted && complete && <p role="status">The display count for this day is complete.</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {loading && <p role="status">Loading display products…</p>}
          {!loading && result !== null && <CountVariances items={result.items.filter((item) => item.missing_qty > 0 || item.rule_waste_qty > 0)} />}
          {!loading && counted && due.length > 0 && (
            <RemarksForm key={due.map((row) => row.product_id).join(',')} due={due} pending={count.remarks.isPending}
              onSubmit={submitRemarks} />
          )}
          {!loading && result === null && recorded === null && (
            // Une ligne par produit : nom à gauche, case à droite, la suivante juste dessous.
            <form id="blind-display-count" onSubmit={(event) => { void submitCount(event); }}
              className="divide-y divide-border-subtle rounded-md border border-border-subtle">
              {rows.map((row) => {
                const optional = row.display_count_mode === 'optional';
                return (
                  <label key={row.id} className="flex items-center gap-4 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold">{row.name} <span className="text-sm font-normal text-text-secondary">({row.unit})</span></span>
                      {optional && <span className="block text-xs text-text-secondary">Optional — leave empty if not counted tonight. Declare pieces older than 72 h as waste with the Waste action.</span>}
                      {row.display_day_end_rule === 'freeze' && <span className="block text-xs text-text-secondary">Put in the freezer: every piece counted here goes to the freezer.</span>}
                    </span>
                    <Input aria-label={`${optional ? 'Pieces present (optional)' : 'Pieces present'} — ${row.name}`} type="number" inputMode="decimal" data-vkp="numeric" min="0" step="0.001" required={!optional}
                      placeholder={optional ? 'Optional' : undefined}
                      className="h-touch-comfy w-28 shrink-0 text-center text-xl font-semibold tabular-nums"
                      value={values[row.id] ?? ''} disabled={busy}
                      onChange={(event) => setValues((previous) => ({ ...previous, [row.id]: event.target.value }))} />
                  </label>
                );
              })}
              {rows.length === 0 && !products.isError && <p role="status">No display product to count.</p>}
            </form>
          )}
        </div>
        {!loading && result === null && recorded === null && (
          <footer className="flex justify-end gap-3 border-t border-border-subtle p-5">
            <Button type="submit" form="blind-display-count" variant="primary" disabled={busy || items === null || !count.canCount}>
              {count.submit.isPending ? 'Recording…' : 'Record end-of-day count'}
            </Button>
          </footer>
        )}
      </div>
    </FullScreenModal>
  );
}
