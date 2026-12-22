// apps/backoffice/src/features/orders/hooks/useBackofficeOrderOptions.ts
//
// ADR-077 — listes du formulaire de commande back-office : produits vendables
// (combos exclus, la RPC les refuse), clients non B2B, et prix de ligne lus au
// même résolveur que la création (famille `get_pos_product_price`). La RPC de
// création reste l'autorité au moment de l'écriture.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export interface BackofficeOrderProduct {
  id:   string;
  sku:  string;
  name: string;
}

export interface BackofficeOrderCustomer {
  id:    string;
  name:  string;
  phone: string | null;
}

export function useBackofficeOrderProducts(enabled: boolean) {
  return useQuery<BackofficeOrderProduct[]>({
    queryKey: ['orders', 'backoffice-order-products'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('products')
        .select('id,sku,name')
        .is('deleted_at', null).eq('is_active', true).neq('product_type', 'combo')
        .order('name').limit(1000);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useBackofficeOrderCustomers(enabled: boolean) {
  return useQuery<BackofficeOrderCustomer[]>({
    queryKey: ['orders', 'backoffice-order-customers'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      // Un client B2B se facture par le circuit B2B : la RPC le refuse ici.
      const { data, error } = await supabase.from('customers')
        .select('id,name,phone')
        .is('deleted_at', null).neq('customer_type', 'b2b')
        .order('name').limit(2000);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Prix unitaire par produit, pour le client choisi (ou le prix public sans client). */
export function useBackofficeLinePrices(customerId: string | null, productIds: readonly string[]) {
  const ids = [...new Set(productIds.filter((id) => id !== ''))].sort();
  return useQuery<ReadonlyMap<string, number>>({
    queryKey: ['orders', 'backoffice-line-prices', customerId, ids],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const entries = await Promise.all(ids.map(async (id) => {
        const { data, error } = await supabase.rpc('get_pos_product_price_v1', {
          p_product_id: id,
          ...(customerId !== null ? { p_customer_id: customerId } : {}),
        });
        if (error) throw error;
        // `Number(null)` vaut 0 : un NULL doit échouer, pas devenir un prix nul.
        const raw: unknown = data;
        const price = raw === null || raw === undefined || raw === '' ? Number.NaN : Number(raw);
        if (!Number.isFinite(price) || price < 0) throw new Error('Invalid product price returned by the server');
        return [id, price] as const;
      }));
      return new Map(entries);
    },
  });
}
