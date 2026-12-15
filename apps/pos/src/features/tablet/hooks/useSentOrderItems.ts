// ADR-074 — articles déjà envoyés de la commande que la tablette complète.
//
// Lus seulement en mode ajout, pour proposer « + Extra » sur une ligne déjà
// partie en cuisine. La garde d'éligibilité est le miroir de celle de
// `add_order_item_extras_v1` : le serveur refuse de toute façon le reste, mais
// le bouton n'a pas à être offert sur une ligne qu'il refusera.
import { useQuery } from '@tanstack/react-query';
import type { SelectedModifiers } from '@breakery/domain';
import { supabase } from '@/lib/supabase';

export interface SentOrderItem {
  id: string;
  product_id: string;
  name: string;
  quantity: number;
  modifiers: SelectedModifiers;
  category_id: string | null;
  /** Faux : annulée, offerte, remisée ou combo — pas d'extra possible. */
  extendable: boolean;
}

export const sentOrderItemsKey = (orderId: string) => ['tablet-sent-items', orderId] as const;

function asModifiers(value: unknown): SelectedModifiers {
  return Array.isArray(value) ? (value as SelectedModifiers) : [];
}

export function useSentOrderItems(orderId: string | null) {
  return useQuery({
    queryKey: sentOrderItemsKey(orderId ?? ''),
    enabled: orderId !== null,
    staleTime: 10_000,
    queryFn: async (): Promise<SentOrderItem[]> => {
      const { data, error } = await supabase
        .from('order_items')
        .select('id, product_id, name_snapshot, quantity, modifiers, is_cancelled, is_promo_gift, discount_amount, products(category_id, product_type)')
        .eq('order_id', orderId ?? '')
        .eq('is_cancelled', false)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => {
        const product = row.products as { category_id: string | null; product_type: string | null } | null;
        return {
          id: row.id,
          product_id: row.product_id,
          name: row.name_snapshot,
          quantity: Number(row.quantity),
          modifiers: asModifiers(row.modifiers),
          category_id: product?.category_id ?? null,
          extendable: !row.is_promo_gift && Number(row.discount_amount) === 0
            && product?.product_type !== 'combo',
        };
      });
    },
  });
}
