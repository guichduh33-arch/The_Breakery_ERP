import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { usePOSReceiveStock, POSReceiveStockError } from './usePOSReceiveStock';
import { DisplayGestureError } from './displayGestureError';
import { useWasteDisplay } from './useWasteDisplay';
import { useAdjustDisplay } from './useAdjustDisplay';
import type { POSStockProductRow } from './usePOSStockProducts';
import { isDisplayQuantity } from '../quantity';
import { isValidWasteNote, type WasteReason } from '../wasteReasons';

// ADR-058, décision 4 : pas de retour en cuisine depuis la caisse. Le système
// décide au comptage du soir où part chaque produit.
type Kind = 'receive' | 'waste' | 'adjust';
interface Attempt {
  kind: Kind;
  product: POSStockProductRow;
  quantity: number;
  /** Raison libre (réception, ajustement) ou note facultative d'une perte. */
  reason: string;
  /** S1-18 — motif de la liste fermée, exigé pour une perte. */
  wasteReason?: WasteReason;
  idempotencyKey: string;
  uncertain?: boolean;
}
function description(a: Attempt): string {
  return `${a.product.name}: ${a.kind === 'adjust' ? 'set display to' : a.kind} ${a.quantity} ${a.product.unit}`;
}

function requireWasteReason(a: Attempt): WasteReason {
  // `submit` garantit le motif ; aucun défaut n'est inventé s'il manque.
  if (a.wasteReason === undefined) throw new DisplayGestureError('waste_reason_required');
  return a.wasteReason;
}

/** Une réponse perdue conserve le geste complet, jamais sa seule clé. */
export function useDisplayStockGestures(canManage: boolean) {
  const receive = usePOSReceiveStock();
  const waste = useWasteDisplay();
  const adjust = useAdjustDisplay();
  const attempts = useRef(new Map<string, Attempt>());
  const busy = useRef(new Set<string>());
  const [pending, setPending] = useState<Attempt[]>([]);
  const [running, setRunning] = useState<string[]>([]);
  const [completed, setCompleted] = useState<Record<string, number>>({});
  const refresh = (): void => {
    setPending([...attempts.current.values()]);
    setRunning([...busy.current]);
  };
  async function execute(a: Attempt): Promise<boolean> {
    if (!canManage || busy.current.has(a.product.id)) return false;
    busy.current.add(a.product.id);
    attempts.current.set(a.product.id, a);
    refresh();
    try {
      const args = { productId: a.product.id, quantity: a.quantity, reason: a.reason, idempotencyKey: a.idempotencyKey };
      const result = a.kind === 'adjust'
        ? await adjust.mutateAsync({ productId: a.product.id, newQty: a.quantity, reason: a.reason, idempotencyKey: a.idempotencyKey })
        : a.kind === 'waste'
          ? await waste.mutateAsync({ productId: a.product.id, quantity: a.quantity, idempotencyKey: a.idempotencyKey,
            wasteReason: requireWasteReason(a), note: a.reason })
          : await receive.mutateAsync(args);
      const declaration = a.kind === 'adjust' || a.kind === 'waste';
      if (typeof result !== 'object' || result === null || Array.isArray(result)) throw new Error('Unconfirmed response');
      if (declaration) {
        if (typeof result.declaration_id !== 'string' || typeof result.status !== 'string' ||
          !['pending','approved','rejected'].includes(result.status)) throw new Error('Unconfirmed declaration');
      } else if (result.product_id !== a.product.id ||
        (result.new_display_stock !== null && (typeof result.new_display_stock !== 'number' || !Number.isFinite(result.new_display_stock)))) {
        throw new Error('Unconfirmed response');
      }
      attempts.current.delete(a.product.id);
      setCompleted((previous) => ({ ...previous, [a.product.id]: (previous[a.product.id] ?? 0) + 1 }));
      const replay = typeof result === 'object' && result !== null && !Array.isArray(result) && result.idempotent_replay === true;
      const confirmation = declaration ? `${a.product.name}: declaration submitted for owner approval.` : `${a.product.name}: operation recorded.`;
      if (replay) toast.info(`Already recorded — ${confirmation}`);
      else toast.success(`Recorded — ${confirmation}`);
      return true;
    } catch (error) {
      const refused = (error instanceof POSReceiveStockError || error instanceof DisplayGestureError) && error.code !== 'unknown';
      if (refused && !a.uncertain) {
        attempts.current.delete(a.product.id);
        // ADR-058 — un produit alimenté par la production refuse la mise en vitrine.
        toast.error(error.code === 'display_fed_by_production' ? 'This product is filled from production. Record the production instead.'
          : error.code === 'insufficient_display_stock' ? 'Not enough display stock. Check the quantity.'
          : error.code === 'forbidden' ? 'You do not have permission to manage display stock.'
            : error.code === 'reason_required' || error.code === 'waste_reason_required'
              ? 'Choose a waste reason. "Other" needs a note of at least 3 characters.'
              : 'Operation refused. Check the product, quantity and reason.');
      } else {
        a.uncertain = true;
        toast.error(`Could not confirm ${description(a)}. Retry this same operation.`);
      }
      return false;
    } finally {
      busy.current.delete(a.product.id);
      refresh();
    }
  }
  async function submit(kind: Kind, product: POSStockProductRow, quantity: number, reason: string,
    wasteReason?: WasteReason): Promise<boolean> {
    if (!canManage || !isDisplayQuantity(quantity) || (kind !== 'adjust' && quantity === 0)) return false;
    // Une perte sans motif de la liste ne part jamais : le serveur la refuserait.
    if (kind === 'waste' && (wasteReason === undefined || !isValidWasteNote(wasteReason, reason))) return false;
    const existing = attempts.current.get(product.id);
    if (existing && (existing.kind !== kind || existing.quantity !== quantity || existing.reason !== reason
      || existing.wasteReason !== wasteReason)) return false;
    const attempt: Attempt = { kind, product, quantity, reason, idempotencyKey: crypto.randomUUID() };
    if (wasteReason !== undefined) attempt.wasteReason = wasteReason;
    return execute(existing ?? attempt);
  }
  return { pending, running, completed, submit, retry: execute, description };
}
