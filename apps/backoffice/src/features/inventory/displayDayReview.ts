// apps/backoffice/src/features/inventory/displayDayReview.ts
//
// ADR-058, lot L3 — contrat de la revue d'un jour de comptage de vitrine
// (`get_display_day_review_v1`, migration 20261207000022) et des deux gestes
// du propriétaire : correction (`correct_display_day_count_v3`) et activation
// du comptage bloquant (`activate_display_count_v1`).
//
// La forme est relue ici champ par champ : un `numeric` Postgres arrive en
// nombre JSON, mais une ligne ancienne peut porter NULL. Rien n'est inventé :
// une valeur absente reste `null` et s'affiche « — ».

import { supabase } from '@/lib/supabase.js';
import type { WasteReason } from '@/features/inventory-production/hooks/useRecordProduction.js';
import {
  isCountMode, isDayEndRule, type DisplayCountMode, type DisplayDayEndRule,
} from '@/features/products/displaySettings.js';
import { toDisplayRpcError } from './displayErrors.js';

export interface ReviewRuleLoss {
  quantity: number;
  reason_code: WasteReason | null;
  reason: string | null;
  declaration_id: string | null;
  declaration_status: string | null;
}

export interface ReviewRemark {
  waste_reason: WasteReason | null;
  note: string | null;
  missing_qty: number | null;
  recorded_by_name: string | null;
  recorded_at: string | null;
  declaration_id: string | null;
  declaration_status: string | null;
}

export interface ReviewItem {
  product_id: string;
  product_name: string;
  unit: string | null;
  reference_basis: string | null;
  /** Règle saisie au comptage ; NULL pour un comptage ancien. */
  day_end_rule: DisplayDayEndRule | null;
  count_mode: DisplayCountMode | null;
  expected_qty: number | null;
  /** Reste compté R (révision 1). */
  counted_qty: number | null;
  /** Reste corrigé R' (dernière révision), seulement après une correction. */
  corrected_qty: number | null;
  variance: number | null;
  /** Écart positif sur la base `display` ; NULL sur une base ancienne. */
  missing_qty: number | null;
  transfer_qty: number | null;
  rule_loss: ReviewRuleLoss | null;
  remark: ReviewRemark | null;
}

export interface ReviewRevision {
  closing_id: string;
  revision: number;
  recorded_by_name: string | null;
  recorded_at: string;
  correction_reason: string | null;
}

export interface ReviewClosing {
  closing_id: string;
  /** Dernière révision : c'est elle que corrige la correction suivante. */
  latest_closing_id: string;
  revision: number;
  recorded_by_name: string | null;
  recorded_at: string;
  corrected_at: string | null;
  complete: boolean;
  history: ReviewRevision[];
}

export interface ReserveRow {
  business_day: string;
  product_id: string;
  product_name: string;
  quantity_in: number;
  quantity_sold: number;
  quantity_expired: number;
  quantity_left: number;
}

export interface ReplayShortfall {
  audit_id: string;
  product_name: string | null;
  requested: number | null;
  taken_from_reserve: number | null;
  shortfall: number | null;
  order_number: string | null;
  recorded_at: string;
}

export interface DisplayDayReview {
  business_day: string;
  count_active: boolean;
  closing: ReviewClosing | null;
  items: ReviewItem[];
  delight_reserve_created: ReserveRow[];
  delight_reserve_of_day: ReserveRow[];
  replay_shortfalls: ReplayShortfall[];
}

type Obj = Record<string, unknown>;
const INVALID = 'The display count review could not be read.';

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}
function reqStr(v: unknown): string {
  if (typeof v !== 'string') throw new Error(INVALID);
  return v;
}
function arr(v: unknown): Obj[] {
  if (!Array.isArray(v)) throw new Error(INVALID);
  return v.filter(isObj);
}

function parseLoss(v: unknown): ReviewRuleLoss | null {
  if (!isObj(v)) return null;
  return {
    quantity: num(v.quantity) ?? 0,
    reason_code: str(v.reason_code) as WasteReason | null,
    reason: str(v.reason),
    declaration_id: str(v.declaration_id),
    declaration_status: str(v.declaration_status),
  };
}

function parseRemark(v: unknown): ReviewRemark | null {
  if (!isObj(v)) return null;
  return {
    waste_reason: str(v.waste_reason) as WasteReason | null,
    note: str(v.note),
    missing_qty: num(v.missing_qty),
    recorded_by_name: str(v.recorded_by_name),
    recorded_at: str(v.recorded_at),
    declaration_id: str(v.declaration_id),
    declaration_status: str(v.declaration_status),
  };
}

function parseReserve(r: Obj): ReserveRow {
  return {
    business_day: reqStr(r.business_day),
    product_id: reqStr(r.product_id),
    product_name: str(r.product_name) ?? '—',
    quantity_in: num(r.quantity_in) ?? 0,
    quantity_sold: num(r.quantity_sold) ?? 0,
    quantity_expired: num(r.quantity_expired) ?? 0,
    quantity_left: num(r.quantity_left) ?? 0,
  };
}

export function parseDisplayDayReview(data: unknown): DisplayDayReview {
  if (!isObj(data) || typeof data.count_active !== 'boolean') throw new Error(INVALID);
  let closing: ReviewClosing | null = null;
  if (isObj(data.closing)) {
    const c = data.closing;
    closing = {
      closing_id: reqStr(c.closing_id),
      latest_closing_id: reqStr(c.latest_closing_id),
      revision: num(c.revision) ?? 1,
      recorded_by_name: str(c.recorded_by_name),
      recorded_at: reqStr(c.recorded_at),
      corrected_at: str(c.corrected_at),
      complete: c.complete === true,
      history: arr(c.history ?? []).map((h) => ({
        closing_id: reqStr(h.closing_id),
        revision: num(h.revision) ?? 1,
        recorded_by_name: str(h.recorded_by_name),
        recorded_at: reqStr(h.recorded_at),
        correction_reason: str(h.correction_reason),
      })),
    };
  }
  return {
    business_day: reqStr(data.business_day),
    count_active: data.count_active,
    closing,
    items: arr(data.items).map((i) => ({
      product_id: reqStr(i.product_id),
      product_name: str(i.product_name) ?? '—',
      unit: str(i.unit),
      reference_basis: str(i.reference_basis),
      day_end_rule: isDayEndRule(i.day_end_rule) ? i.day_end_rule : null,
      count_mode: isCountMode(i.count_mode) ? i.count_mode : null,
      expected_qty: num(i.expected_qty),
      counted_qty: num(i.counted_qty),
      corrected_qty: num(i.corrected_qty),
      variance: num(i.variance),
      missing_qty: num(i.missing_qty),
      transfer_qty: num(i.transfer_qty),
      rule_loss: parseLoss(i.rule_loss),
      remark: parseRemark(i.remark),
    })),
    delight_reserve_created: arr(data.delight_reserve_created).map(parseReserve),
    delight_reserve_of_day: arr(data.delight_reserve_of_day).map(parseReserve),
    replay_shortfalls: arr(data.replay_shortfalls).map((s) => ({
      audit_id: reqStr(s.audit_id),
      product_name: str(s.product_name),
      requested: num(s.requested),
      taken_from_reserve: num(s.taken_from_reserve),
      shortfall: num(s.shortfall),
      order_number: typeof s.order_number === 'number' ? String(s.order_number) : str(s.order_number),
      recorded_at: reqStr(s.recorded_at),
    })),
  };
}

export async function fetchDisplayDayReview(day: string): Promise<DisplayDayReview> {
  const { data, error } = await supabase.rpc('get_display_day_review_v1', { p_business_day: day });
  if (error !== null) throw toDisplayRpcError(error);
  return parseDisplayDayReview(data);
}

export interface DisplayCountCorrection {
  closingId: string;
  counts: { product_id: string; remaining_qty: number }[];
  reason: string;
  idempotencyKey: string;
}

export async function correctDisplayDayCount(input: DisplayCountCorrection): Promise<{ revision: number | null }> {
  const { data, error } = await supabase.rpc('correct_display_day_count_v3', {
    p_closing_id: input.closingId,
    p_counts: input.counts,
    p_reason: input.reason,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error !== null) throw toDisplayRpcError(error);
  return { revision: isObj(data) ? num(data.revision) : null };
}

export async function activateDisplayCount(day: string): Promise<{ adjusted: number | null }> {
  const { data, error } = await supabase.rpc('activate_display_count_v1', { p_business_day: day });
  if (error !== null) throw toDisplayRpcError(error);
  if (!isObj(data) || data.active !== true) throw new Error('The server did not confirm the activation.');
  return { adjusted: num(data.adjusted) };
}

// Décalage d'une date ISO `yyyy-MM-dd`, calculé sans fuseau (date pure, UTC) :
// le jour métier est déjà une date, aucun fuseau de navigateur n'y entre.
function shiftIsoDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const previousIsoDate = (iso: string): string => shiftIsoDate(iso, -1);
export const nextIsoDate = (iso: string): string => shiftIsoDate(iso, 1);
