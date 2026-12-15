// ADR-074 — articles déjà envoyés de la commande complétée, avec « + Extra ».
//
// Le serveur ajoute les extras choisis à la ligne existante (prix et stock
// suivent la ligne) et la cuisine reçoit un ticket « + EXTRA ». Seules les
// options des groupes à choix multiple sont proposées : un choix unique (taille,
// cuisson) ne se change pas après l'envoi, c'est le flux manager.
import { useMemo, useState, type JSX } from 'react';
import { Plus } from 'lucide-react';
import { ModifierModal } from '@breakery/ui';
import { formatModifierLabels, type ModifierGroup } from '@breakery/domain';
import { useTabletCartStore } from '@/stores/tabletCartStore';
import { useProductModifiers } from '@/features/products/hooks/useProductModifiers';
import { useSentOrderItems, type SentOrderItem } from '../hooks/useSentOrderItems';

/** Groupes proposables après envoi : choix multiples, sans obligation ni défaut. */
export function extraGroupsOf(groups: readonly ModifierGroup[]): ModifierGroup[] {
  return groups
    .filter((group) => group.group_type === 'multi_select')
    .map((group) => ({
      ...group,
      group_required: false,
      options: group.options.map((option) => ({ ...option, is_default: false })),
    }));
}

function ExtraPicker({ item, onClose }: { item: SentOrderItem; onClose: () => void }): JSX.Element {
  const pending = useTabletCartStore((s) => s.extras.find((e) => e.order_item_id === item.id));
  const setExtra = useTabletCartStore((s) => s.setExtra);
  const query = useProductModifiers({ productId: item.product_id, categoryId: item.category_id });
  const groups = useMemo(() => extraGroupsOf(query.data ?? []), [query.data]);

  if (query.isPending) return <></>;
  return (
    <ModifierModal
      open
      product={{ id: item.product_id, name: `${item.name} ×${item.quantity}`, retail_price: 0 }}
      groups={groups}
      subtitle="Already sent — the kitchen gets a new ticket"
      confirmLabel="Add extras"
      requireSelection={pending === undefined}
      {...(pending ? { initialSelections: pending.modifiers } : {})}
      onClose={onClose}
      onConfirm={(modifiers) => {
        setExtra({ order_item_id: item.id, product_id: item.product_id, name: item.name,
          quantity: item.quantity, modifiers });
        onClose();
      }}
    />
  );
}

export function TabletSentItems({ orderId }: { orderId: string }): JSX.Element | null {
  const query = useSentOrderItems(orderId);
  const extras = useTabletCartStore((s) => s.extras);
  const pendingSend = useTabletCartStore((s) => s.pendingSend);
  const removeExtra = useTabletCartStore((s) => s.removeExtra);
  const [picking, setPicking] = useState<SentOrderItem | null>(null);

  if (query.isError) {
    return <p className="px-3 pt-3 text-xs text-text-muted">Sent items could not be loaded.</p>;
  }
  const rows = query.data ?? [];
  if (rows.length === 0) return null;

  return (
    <section className="p-3 pb-0" aria-labelledby="tablet-sent-items-title" data-testid="tablet-sent-items">
      <h3 id="tablet-sent-items-title" className="mb-2 text-xs uppercase tracking-widest text-text-muted">
        Already sent
      </h3>
      <ul className="space-y-2">
        {rows.map((row) => {
          const extra = extras.find((e) => e.order_item_id === row.id);
          return (
            <li key={row.id} className="flex items-center gap-2 rounded-md border border-border-subtle p-2.5 text-sm">
              <div className="flex-1 min-w-0">
                <div className="truncate text-text-secondary">
                  {row.quantity}× {row.name}
                </div>
                {row.modifiers.length > 0 && (
                  <div className="text-xs text-text-muted">{formatModifierLabels(row.modifiers).join(' · ')}</div>
                )}
                {extra && (
                  <div className="text-xs font-semibold text-gold" data-testid={`sent-item-extras-${row.id}`}>
                    + {formatModifierLabels(extra.modifiers).join(' · ')}
                  </div>
                )}
              </div>
              {extra && (
                <button
                  type="button"
                  className="h-12 w-12 shrink-0 grid place-items-center rounded-md bg-bg-input text-text-secondary hover:text-red-as-text text-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                  onClick={() => removeExtra(row.id)}
                  disabled={pendingSend !== null}
                  aria-label={`Remove extras on ${row.name}`}
                >
                  ×
                </button>
              )}
              {row.extendable && (
                <button
                  type="button"
                  className="h-12 shrink-0 inline-flex items-center gap-1 rounded-md bg-bg-input border border-border-subtle px-3 text-xs font-semibold uppercase tracking-wide text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                  onClick={() => setPicking(row)}
                  disabled={pendingSend !== null}
                  aria-label={`Add extra to ${row.name}`}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Extra
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {picking && <ExtraPicker item={picking} onClose={() => setPicking(null)} />}
    </section>
  );
}
