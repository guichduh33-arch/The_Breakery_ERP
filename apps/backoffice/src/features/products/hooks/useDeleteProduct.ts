// apps/backoffice/src/features/products/hooks/useDeleteProduct.ts
//
// Session 45 — Wave B — Wraps `delete_product_v2` (soft-delete).
//
// RPC success shape: { product_id, deleted: true, idempotent_replay: false|true }
// RPC errors:
//   42501 — permission denied (caught by PermissionGate before we get here, but handle anyway)
//   P0001 message 'parent_has_active_variants' — user-friendly message surfaced to the UI
//   P0002 message 'product_not_found'
//
// Idempotency: useRef(crypto.randomUUID()) — key is held across re-renders and survives
// errors intentionally (rotates only on success). This way a retry of the same failed
// delete sends the same UUID, letting the RPC deduplicate server-side.
// Pattern: supabase.rpc bound (critical S27 lesson: unbound RPC throws at runtime).

import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export interface DeleteProductArgs {
  productId: string;
}

export interface DeleteProductResult {
  product_id:        string;
  deleted:           boolean;
  idempotent_replay: boolean;
}

/** Map a raw Postgres/RPC error message to a user-friendly string. */
function mapDeleteError(message: string): string {
  if (message.includes('parent_has_active_variants')) {
    return 'This product is a parent with active variants — dissolve it or deactivate its variants first.';
  }
  if (message.includes('product_not_found')) {
    return 'Product not found.';
  }
  return message;
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  // Stable idempotency key across re-renders; reset on success.
  const idempotencyKeyRef = useRef(crypto.randomUUID());

  const mutation = useMutation<DeleteProductResult, Error, DeleteProductArgs>({
    mutationFn: async ({ productId }) => {
      // Appel direct sur le client : pas de méthode détachée (un appel non lié
      // lève à l'exécution), et pas de `bind` générique (TS2589 sous `tsc -b`).
      const { data, error } = await supabase.rpc('delete_product_v2', {
        p_product_id:       productId,
        p_idempotency_key: idempotencyKeyRef.current,
      });
      if (error !== null) throw new Error(mapDeleteError(error.message));
      const result = data as unknown as DeleteProductResult;
      // Defensive guard: the RPC normally RAISEs on any failure path, but if it
      // somehow returned without deleted=true, surface a failure rather than a
      // false success.
      if (result.deleted !== true) {
        throw new Error('The product could not be deactivated. Please try again.');
      }
      return result;
    },
    onSuccess: async () => {
      // Rotate the idempotency key only on success — see file-level comment.
      idempotencyKeyRef.current = crypto.randomUUID();
      // Invalidate the products catalog list — exact key from useProducts.
      await qc.invalidateQueries({ queryKey: ['products', 'catalog'] });
    },
  });

  return mutation;
}
