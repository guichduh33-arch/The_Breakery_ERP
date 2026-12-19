// apps/pos/src/features/cart/CounterExtraPicker.tsx
//
// ADR-076 — sélecteur « + Extra » d'une ligne de caisse déjà envoyée.
//
// Mêmes groupes que la tablette (ADR-074) : choix multiples seulement, sans
// obligation ni défaut. La catégorie du produit vient de la ligne serveur
// (les options de catégorie en dépendent). La clé d'idempotence vaut pour
// cette ouverture : un nouvel essai après un échec réseau ne double rien.
import { useEffect, useMemo, useRef, type JSX } from 'react';
import { toast } from 'sonner';
import { ModifierModal } from '@breakery/ui';
import { extraGroupsOf, type CartItem } from '@breakery/domain';
import { useProductModifiers } from '@/features/products/hooks/useProductModifiers';
import { useSentOrderItems } from '@/features/tablet/hooks/useSentOrderItems';
import { isSqlRefusal } from '@/features/tablet/hooks/sendTabletExtras';
import { useAddCounterExtras } from './hooks/useAddCounterExtras';

export interface CounterExtraPickerProps {
  item: CartItem;
  orderId: string;
  onClose: () => void;
}

export function CounterExtraPicker({ item, orderId, onClose }: CounterExtraPickerProps): JSX.Element | null {
  const idempotencyKey = useRef(crypto.randomUUID());
  const sent = useSentOrderItems(orderId);
  const row = sent.data?.find((r) => r.id === item.server_id);
  const modifiers = useProductModifiers({
    productId: item.product_id,
    categoryId: row?.category_id ?? null,
    enabled: row !== undefined,
  });
  const groups = useMemo(() => extraGroupsOf(modifiers.data ?? []), [modifiers.data]);
  const addExtras = useAddCounterExtras();

  // Sortie sans sélecteur : la ligne n'accepte pas d'extra ou n'en a aucun.
  const exit: { level: 'error' | 'info'; message: string } | null =
    sent.isError || (sent.isSuccess && row?.extendable !== true)
      ? { level: 'error', message: `Extras cannot be added to ${item.name}` }
      : modifiers.isError
        ? { level: 'error', message: 'Extras could not be loaded — try again' }
        : modifiers.isSuccess && groups.length === 0
          ? { level: 'info', message: `No extras are set up for ${item.name}` }
          : null;
  const exitMessage = exit?.message ?? null;
  const exitLevel = exit?.level ?? null;
  useEffect(() => {
    if (exitMessage === null) return;
    if (exitLevel === 'info') toast.info(exitMessage);
    else toast.error(exitMessage);
    onClose();
  }, [exitMessage, exitLevel, onClose]);

  if (exit !== null || !modifiers.isSuccess) return null;

  return (
    <ModifierModal
      open
      product={{ id: item.product_id, name: `${item.name} ×${item.quantity}`, retail_price: 0 }}
      groups={groups}
      subtitle="Already sent — the kitchen gets a new ticket"
      confirmLabel={addExtras.isPending ? 'Adding…' : 'Add extras'}
      requireSelection
      onClose={() => {
        if (!addExtras.isPending) onClose();
      }}
      onConfirm={(selected) => {
        if (addExtras.isPending) return;
        addExtras.mutate(
          { item, modifiers: selected, idempotencyKey: idempotencyKey.current },
          {
            onSuccess: ({ printed }) => {
              if (printed) {
                toast.success(`Extras added to ${item.name}`);
              } else {
                toast.warning(`Extras added to ${item.name}, but the kitchen ticket did not print — check Printing`);
              }
              onClose();
            },
            onError: (err) => {
              // Refus explicite : rien n'a été ajouté, une nouvelle clé repart à neuf.
              if (isSqlRefusal(err)) idempotencyKey.current = crypto.randomUUID();
              toast.error(isSqlRefusal(err)
                ? `Extras refused for ${item.name} — the order may be paid or changed`
                : 'Extras not confirmed — try again');
            },
          },
        );
      }}
    />
  );
}
