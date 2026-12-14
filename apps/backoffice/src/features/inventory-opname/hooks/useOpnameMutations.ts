// apps/backoffice/src/features/inventory-opname/hooks/useOpnameMutations.ts
// Session 13 / Phase 2.D — Mutations for the opname lifecycle.
//
// RPC return shapes are loose JSONB; we use `unknown` + a thin client-side type
// for the happy-path payload.
//
// ADR-027 — l'opname est GLOBAL : plus de section à la création, l'attendu se
// lit sur `products.current_stock` et la finalisation corrige le stock qui fait
// autorité. La famille create / add_item / finalize passe donc en v2 ; set_count,
// validate et cancel n'ont jamais porté de section et restent en v1.

import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { OPNAME_LIST_QUERY_KEY } from './useOpnameList.js';
import { opnameDetailKey } from './useOpnameDetail.js';
import { invalidateStockQueries } from '@/features/inventory/invalidateStockQueries.js';

type RpcFn = (
  fn: string,
  args?: Record<string, unknown>
) => Promise<{ data: unknown; error: { message: string } | null }>;

function rpc(): RpcFn {
  return (supabase as unknown as { rpc: RpcFn }).rpc.bind(supabase);
}

// ─────────────────────────────────────────────────────────────────────────────
// create_opname_v3
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateOpnameArgs {
  notes?: string | undefined;
  businessDay?: string;
}

export interface CreateOpnameResult {
  count_id:      string;
  count_number:  string;
  status:        string;
}

export function useCreateOpname() {
  const qc = useQueryClient();
  // Idempotency key held across retries; rotated on success so the next opname
  // gets a fresh key while a network retry of THIS create replays server-side.
  const idemKey = useRef<string>(crypto.randomUUID());
  return useMutation<CreateOpnameResult, Error, CreateOpnameArgs>({
    mutationFn: async (args) => {
      const { data, error } = await rpc()('create_opname_v3', {
        p_idempotency_key: idemKey.current,
        ...(args.businessDay !== undefined ? { p_business_day: args.businessDay } : {}),
        ...(args.notes !== undefined && args.notes.trim() !== '' ? { p_notes: args.notes.trim() } : {}),
      });
      if (error !== null) throw new Error(error.message);
      return data as CreateOpnameResult;
    },
    onSuccess: async () => {
      idemKey.current = crypto.randomUUID();
      await qc.invalidateQueries({ queryKey: OPNAME_LIST_QUERY_KEY });
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// add_opname_item
// ─────────────────────────────────────────────────────────────────────────────

export interface AddOpnameItemArgs {
  countId:     string;
  productId:   string;
  notes?:      string | undefined;
}

export function useAddOpnameItem() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, AddOpnameItemArgs>({
    mutationFn: async (args) => {
      const { data, error } = await rpc()('add_opname_item_v4', {
        p_count_id: args.countId,
        p_product_id: args.productId,
        ...(args.notes !== undefined && args.notes.trim() !== '' ? { p_notes: args.notes.trim() } : {}),
      });
      if (error !== null) throw new Error(error.message);
      return data;
    },
    onSuccess: async (_data, args) => {
      await qc.invalidateQueries({ queryKey: opnameDetailKey(args.countId) });
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// set_opname_count_v3
// ─────────────────────────────────────────────────────────────────────────────

export interface SetOpnameCountArgs {
  countId:     string;
  countItemId: string;
  countedQty:  number;
  notes?:      string | undefined;
}

export function useSetOpnameCount() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, SetOpnameCountArgs>({
    mutationFn: async (args) => {
      const { data, error } = await rpc()('set_opname_count_v3', {
        p_count_item_id: args.countItemId,
        p_counted_qty: args.countedQty,
        ...(args.notes !== undefined ? { p_notes: args.notes.trim() } : {}),
      });
      if (error !== null) throw new Error(error.message);
      return data;
    },
    onSuccess: async (_d, args) => {
      await qc.invalidateQueries({ queryKey: opnameDetailKey(args.countId) });
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// validate_opname_v2 (counting → review)
// ─────────────────────────────────────────────────────────────────────────────

export function useValidateOpname() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, { countId: string }>({
    mutationFn: async ({ countId }) => {
      const { data, error } = await rpc()('validate_opname_v2', { p_count_id: countId });
      if (error !== null) throw new Error(error.message);
      return data;
    },
    onSuccess: async (_d, args) => {
      await qc.invalidateQueries({ queryKey: opnameDetailKey(args.countId) });
      await qc.invalidateQueries({ queryKey: OPNAME_LIST_QUERY_KEY });
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// finalize_opname
// ─────────────────────────────────────────────────────────────────────────────

export interface FinalizeOpnameResult {
  count_id:           string;
  count_number:       string;
  status:             string;
  movements_emitted:  number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- shape lives in JSONB
  movements:          any[];
  idempotent_replay:  boolean;
}

export function useFinalizeOpname() {
  const qc = useQueryClient();
  // Idempotency key held across retries; rotated on success. finalize_opname
  // n'accepte QUE le statut `review` — la révélation par validate_opname_v2 est
  // le seul chemin depuis le comptage — mais une clé stable rend le rejeu explicite.
  const idemKey = useRef<string>(crypto.randomUUID());
  return useMutation<FinalizeOpnameResult, Error, { countId: string }>({
    mutationFn: async ({ countId }) => {
      // ADR-073 : la finalisation pose le compté contre le stock du moment de la
      // création de l'inventaire ; les mouvements postérieurs restent appliqués.
      // ADR-038 : le propriétaire peut finaliser son propre comptage.
      const { data, error } = await rpc()('finalize_opname_v8', {
        p_count_id: countId,
        p_idempotency_key: idemKey.current,
      });
      if (error !== null) throw new Error(error.message);
      return data as FinalizeOpnameResult;
    },
    onSuccess: async (_d, args) => {
      idemKey.current = crypto.randomUUID();
      await qc.invalidateQueries({ queryKey: opnameDetailKey(args.countId) });
      await qc.invalidateQueries({ queryKey: OPNAME_LIST_QUERY_KEY });
      await invalidateStockQueries(qc);
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// cancel_opname_v1
// ─────────────────────────────────────────────────────────────────────────────

export interface CancelOpnameArgs {
  countId: string;
  reason:  string;
}

export function useCancelOpname() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, CancelOpnameArgs>({
    mutationFn: async (args) => {
      const { data, error } = await rpc()('cancel_opname_v1', {
        p_count_id: args.countId,
        p_reason: args.reason,
      });
      if (error !== null) throw new Error(error.message);
      return data;
    },
    onSuccess: async (_d, args) => {
      await qc.invalidateQueries({ queryKey: opnameDetailKey(args.countId) });
      await qc.invalidateQueries({ queryKey: OPNAME_LIST_QUERY_KEY });
    },
  });
}
