// apps/pos/src/features/stock/hooks/useBlindDisplayCount.ts
//
// ADR-058 (spécification 058x, sections 6.3 à 6.6) — comptage de vitrine
// aveugle, servi quand l'interrupteur `display_count_blocks_close` est allumé.
//
// - Lecture : `get_display_day_closing_v3` rend NULL avant l'envoi ; après, à un
//   détenteur de `display.count`, seulement les produits qui attendent une
//   remarque et leurs pièces manquantes (`remarks_due`). Un autre caissier peut
//   donc reprendre les remarques.
// - Envoi : `submit_display_day_closing_v4` (reste compté par produit, aucune
//   perte saisie). La réponse rend, APRÈS l'envoi seulement, les pièces
//   manquantes. Depuis l'ADR-068, le comptage ne crée plus de perte de règle :
//   seule la réserve Delight expire automatiquement.
// - Remarques : `submit_display_count_remarks_v1` (motif de la liste fermée et
//   note d'au moins 3 caractères, une fois par produit dû).
//
// Idempotence métier (clé `p_idempotency_key`) : une clé par charge utile, gardée
// tant que la caisse reste ouverte. Un nouvel essai de la MÊME saisie reprend la
// même clé et le serveur rend le premier résultat ; une saisie modifiée prend une
// clé neuve. Après un rechargement, la lecture du jour remplace la tentative
// perdue : un comptage enregistré se relit, ses remarques restent dues.
import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Json } from '@breakery/supabase';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/stores/authStore';
import { DISPLAY_COUNT_ACTIVE_KEY } from './useDisplayCountActive';
import { isWasteReason, type WasteReason } from '../wasteReasons';

export interface BlindCountItem { product_id: string; remaining_qty: number }
export interface RemarkDue { product_id: string; product_name: string; missing_qty: number }
export interface CountResultItem {
  product_id: string;
  product_name: string;
  missing_qty: number;
  rule_waste_qty: number;
  rule_waste_reason: WasteReason | null;
  remark_required: boolean;
  remark_recorded: boolean;
}
export interface CountSubmitResult { closing_id: string; complete: boolean; items: CountResultItem[] }
export interface DayCountState { closing_id: string; complete: boolean; remarks_due: RemarkDue[] }
export interface CountRemark { product_id: string; waste_reason: WasteReason; note: string }

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function blindCountError(message: string): string {
  if (message.includes('display_count_not_active')) return 'The new display count is not active yet. Close this screen and reopen it.';
  if (message.includes('display_count_incomplete')) return 'Count every required product before submitting.';
  if (message.includes('display_count_excluded') || message.includes('not_a_display_item')) return 'The product list changed. Close this screen and reopen it.';
  if (message.includes('display_day_already_submitted')) return 'A count has already been recorded for this day. Its remarks are shown below.';
  if (message.includes('invalid_business_day')) return 'Only today or the previous business day can be counted. Ask the owner.';
  if (message.includes('invalid_display_remark')) return 'Each remark needs a reason and a note of at least 3 characters.';
  if (message.includes('remark_not_due') || message.includes('remark_already_recorded')) return 'These remarks changed meanwhile. The list has been reloaded.';
  if (message.includes('display_count_not_found')) return 'No count is recorded for this day yet.';
  if (message.includes('idempotency_conflict')) return 'This was already sent with different details. The count has been reloaded.';
  if (message.includes('invalid_display_count') || message.includes('invalid_display_item')) return 'Check the counted quantities.';
  if (message.includes('permission_denied')) return 'You do not have permission to record this count.';
  return 'The count could not be confirmed. Check the connection and retry the same count.';
}

function parseDue(value: unknown): RemarkDue[] | null {
  if (!Array.isArray(value)) return null;
  const out: RemarkDue[] = [];
  for (const row of value) {
    if (!record(row) || typeof row.product_id !== 'string' || typeof row.product_name !== 'string' || !num(row.missing_qty)) return null;
    out.push({ product_id: row.product_id, product_name: row.product_name, missing_qty: row.missing_qty });
  }
  return out;
}

export function parseDayCount(data: unknown): DayCountState | null {
  if (data === null) return null;
  const due = record(data) ? parseDue(data.remarks_due) : null;
  if (!record(data) || typeof data.closing_id !== 'string' || typeof data.complete !== 'boolean' || due === null) {
    throw new Error('The recorded count response was invalid.');
  }
  return { closing_id: data.closing_id, complete: data.complete, remarks_due: due };
}

export function parseSubmitResult(data: unknown): CountSubmitResult {
  if (!record(data) || typeof data.closing_id !== 'string' || typeof data.complete !== 'boolean' || !Array.isArray(data.items)) {
    throw new Error('unconfirmed');
  }
  const items = data.items.map((row: unknown): CountResultItem => {
    if (!record(row) || typeof row.product_id !== 'string' || typeof row.product_name !== 'string'
      || !num(row.missing_qty) || !num(row.rule_waste_qty)) throw new Error('unconfirmed');
    return { product_id: row.product_id, product_name: row.product_name, missing_qty: row.missing_qty,
      rule_waste_qty: row.rule_waste_qty, rule_waste_reason: isWasteReason(row.rule_waste_reason) ? row.rule_waste_reason : null,
      remark_required: row.remark_required === true, remark_recorded: row.remark_recorded === true };
  });
  return { closing_id: data.closing_id, complete: data.complete, items };
}

export function useBlindDisplayCount(businessDay: string) {
  const qc = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canCount = useAuthStore((state) => state.hasPermission('display.count'));
  const keys = useRef(new Map<string, string>());
  const keyFor = (payload: unknown): string => {
    const id = JSON.stringify(payload);
    const known = keys.current.get(id);
    if (known) return known;
    const fresh = crypto.randomUUID();
    keys.current.set(id, fresh);
    return fresh;
  };
  const queryKey = ['display-day-count-v3', user?.id, businessDay];
  const query = useQuery({
    queryKey,
    enabled: !!user && canCount && /^\d{4}-\d{2}-\d{2}$/.test(businessDay),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_display_day_closing_v3', { p_business_day: businessDay });
      if (error) throw new Error(blindCountError(error.message));
      return parseDayCount(data);
    },
  });
  const refresh = async (): Promise<void> => {
    await qc.invalidateQueries({ queryKey });
    await qc.invalidateQueries({ queryKey: ['pos-stock-products'] });
    await qc.invalidateQueries({ queryKey: ['products'] });
  };
  const submit = useMutation({
    retry: false,
    mutationFn: async (items: BlindCountItem[]): Promise<CountSubmitResult> => {
      const payload = { day: businessDay, items };
      const { data, error } = await supabase.rpc('submit_display_day_closing_v4', { p_business_day: businessDay,
        p_items: items as unknown as Json, p_idempotency_key: keyFor(payload) });
      if (error) {
        if (/display_day_already_submitted|idempotency_conflict|display_count_not_active/.test(error.message)) {
          await qc.invalidateQueries({ queryKey: DISPLAY_COUNT_ACTIVE_KEY });
        }
        throw new Error(blindCountError(error.message));
      }
      try { return parseSubmitResult(data); }
      catch { throw new Error(blindCountError('unconfirmed')); }
    },
    onSettled: refresh,
  });
  const remarks = useMutation({
    retry: false,
    mutationFn: async (rows: CountRemark[]): Promise<{ complete: boolean }> => {
      const clean = rows.map((row) => ({ ...row, note: row.note.trim() }));
      const { data, error } = await supabase.rpc('submit_display_count_remarks_v1', { p_business_day: businessDay,
        p_remarks: clean as unknown as Json, p_idempotency_key: keyFor({ day: businessDay, remarks: clean }) });
      if (error) throw new Error(blindCountError(error.message));
      if (!record(data) || typeof data.complete !== 'boolean') throw new Error(blindCountError('unconfirmed'));
      return { complete: data.complete };
    },
    onSettled: refresh,
  });
  return { query, submit, remarks, canCount };
}
