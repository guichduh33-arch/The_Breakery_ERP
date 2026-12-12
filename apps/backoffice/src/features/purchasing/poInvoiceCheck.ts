// ADR-070 — contrôle automatique de la facture fournisseur d'un bon.
//
// Module pur : types, lecture stricte des réponses (RPC d'état, EF de lecture),
// messages lisibles des refus et mise en forme des écarts. Les appels vivent
// dans `hooks/usePoInvoiceCheck.ts`.
//
// Rappel du contrat serveur : `verified` (état courant) conditionne la
// réception ; `decisive` est le dernier contrôle concluant de la facture
// courante (un échec technique ne le remplace jamais) ; `latest` est le tout
// dernier contrôle ; `stale` dit que le bon a changé depuis `decisive`.

import { formatCurrency, formatPercent, formatQuantity } from '@breakery/utils';
import { INVOICE_PAYMENT_MESSAGE } from '@/lib/invoiceFiles.js';

export const PO_INVOICE_VERIFICATION_KEY = ['po-invoice-verification'] as const;

export const INVOICE_VERIFICATION_MESSAGE = 'Verify the supplier invoice before receiving goods.';
export const INVOICE_VERIFYING_MESSAGE = 'Verifying invoice… this can take a minute.';
export const INVOICE_ILLEGIBLE_MESSAGE = 'The invoice could not be read. Upload a sharper photo or the original PDF.';

export type InvoiceCheckStatus =
  | 'verified' | 'corrected' | 'needs_review' | 'illegible' | 'failed' | 'overridden';
const STATUSES: readonly InvoiceCheckStatus[] =
  ['verified', 'corrected', 'needs_review', 'illegible', 'failed', 'overridden'];

export interface InvoiceFinding {
  kind:          string;
  label:         string;
  item_id:       string | null;
  order_value:   number | null;
  invoice_value: number | null;
}

export interface InvoiceCheckSummary {
  id:         string;
  status:     InvoiceCheckStatus;
  reasons:    string[];
  message:    string | null;
  created_at: string;
}

export interface DecisiveInvoiceCheck extends InvoiceCheckSummary {
  findings:        InvoiceFinding[];
  override_reason: string | null;
  actor_name:      string | null;
}

export interface PoInvoiceVerification {
  po_id:       string;
  exempt:      boolean;
  verified:    boolean;
  has_invoice: boolean;
  stale:       boolean;
  latest:      InvoiceCheckSummary | null;
  decisive:    DecisiveInvoiceCheck | null;
}

export interface PoInvoiceCheckResult {
  check_id:          string;
  po_id:             string;
  status:            InvoiceCheckStatus;
  reasons:           string[];
  message:           string | null;
  findings:          InvoiceFinding[];
  verification:      PoInvoiceVerification;
  /** Absent d'un rejeu servi par le début du contrôle : lu comme `false`. */
  idempotent_replay: boolean;
}

type Obj = Record<string, unknown>;
function isObj(v: unknown): v is Obj { return typeof v === 'object' && v !== null && !Array.isArray(v); }
function text(v: unknown): string | null { return typeof v === 'string' ? v : null; }
function numeric(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}
function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
function checkStatus(v: unknown): InvoiceCheckStatus | null {
  return typeof v === 'string' && (STATUSES as readonly string[]).includes(v) ? (v as InvoiceCheckStatus) : null;
}

export function parseFindings(v: unknown): InvoiceFinding[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((f) => (isObj(f) && typeof f.kind === 'string' ? [{
    kind: f.kind, label: text(f.label) ?? '', item_id: text(f.item_id),
    order_value: numeric(f.order_value), invoice_value: numeric(f.invoice_value),
  }] : []));
}

/** `undefined` = forme invalide ; `null` = aucun contrôle. */
function parseSummary(v: unknown): InvoiceCheckSummary | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isObj(v)) return undefined;
  const status = checkStatus(v.status);
  if (typeof v.id !== 'string' || status === null || typeof v.created_at !== 'string') return undefined;
  return { id: v.id, status, reasons: strings(v.reasons), message: text(v.message), created_at: v.created_at };
}

export class InvoiceCheckShapeError extends Error {
  constructor() {
    super('The invoice verification status could not be read. Reload the page.');
    this.name = 'InvoiceCheckShapeError';
  }
}

/** État d'un bon tel que renvoyé par la RPC (ou intégré au résultat de l'EF). */
export function parseVerification(v: unknown, poId: string): PoInvoiceVerification {
  if (!isObj(v) || v.po_id !== poId || typeof v.exempt !== 'boolean' || typeof v.verified !== 'boolean'
    || typeof v.has_invoice !== 'boolean' || typeof v.stale !== 'boolean') throw new InvoiceCheckShapeError();
  const latest = parseSummary(v.latest);
  const decisive = parseSummary(v.decisive);
  if (latest === undefined || decisive === undefined) throw new InvoiceCheckShapeError();
  const d = isObj(v.decisive) ? v.decisive : {};
  return {
    po_id: poId, exempt: v.exempt, verified: v.verified, has_invoice: v.has_invoice, stale: v.stale, latest,
    decisive: decisive === null ? null : {
      ...decisive, findings: parseFindings(d.findings),
      override_reason: text(d.override_reason), actor_name: text(d.actor_name),
    },
  };
}

/** Réponse 200 de l'EF `verify-po-invoice`. */
export function parseCheckResult(v: unknown, poId: string): PoInvoiceCheckResult {
  if (!isObj(v) || typeof v.check_id !== 'string' || v.po_id !== poId) throw new InvoiceCheckShapeError();
  const status = checkStatus(v.status);
  if (status === null || status === 'overridden') throw new InvoiceCheckShapeError();
  return {
    check_id: v.check_id, po_id: poId, status, reasons: strings(v.reasons), message: text(v.message),
    findings: parseFindings(v.findings), verification: parseVerification(v.verification, poId),
    idempotent_replay: v.idempotent_replay === true,
  };
}

// ─── Réception ──────────────────────────────────────────────────────────────

interface ReceiptGateOrder {
  invoice_exempt?:       boolean | null;
  is_historical_import?: boolean | null;
  payment_terms:         string | null;
}

/**
 * Raison du refus de réception, ou `null`. Le serveur refuse lui aussi
 * (`invoice_verification_required`) ; un import historique ou un bon exempté
 * est réceptionnable sans contrôle. Une facture en cours de changement
 * (`invoiceBlocked`) bloque aussi : l'état lu peut porter sur l'ancienne.
 */
export function receiptBlockReason(
  po: ReceiptGateOrder, verification: PoInvoiceVerification | undefined, invoiceBlocked: boolean,
): string | null {
  const exempt = po.invoice_exempt === true || po.is_historical_import === true || verification?.exempt === true;
  if (!exempt && (verification?.verified !== true || invoiceBlocked)) return INVOICE_VERIFICATION_MESSAGE;
  if (po.payment_terms === 'cash' && invoiceBlocked) {
    return `${INVOICE_PAYMENT_MESSAGE} Cash reception records payment automatically.`;
  }
  return null;
}

// ─── Libellés ───────────────────────────────────────────────────────────────

export const INVOICE_CHECK_STATUS_LABEL: Record<InvoiceCheckStatus, string> = {
  verified:     'Verified',
  corrected:    'Order corrected from the invoice',
  needs_review: 'Review needed',
  illegible:    'Invoice unreadable',
  failed:       'Check failed',
  overridden:   'Receipt unlocked by the super admin',
};

export const INVOICE_REASON_LABEL: Record<string, string> = {
  not_an_invoice:           'Not an invoice',
  illegible:                'Unreadable',
  tax_unreadable:           'Tax unreadable',
  document_rejected:        'File could not be processed',
  line_not_on_order:        'Invoice line not on the order',
  line_missing_on_invoice:  'Order line missing on the invoice',
  unit_unresolved:          'Unit not matched',
  duplicate_line_match:     'Line matched twice',
  totals_inconsistent:      'Invoice totals do not add up',
  total_missing:            'No invoice total',
  order_locked:             'Order locked (received or paid)',
  edit_permission_required: 'Edit permission required',
  service_unavailable:      'Checker unavailable',
  analysis_failed:          'Analysis failed',
};

/** Code inconnu → mots lisibles, jamais le code brut. */
export function invoiceReasonLabel(code: string): string {
  const known = INVOICE_REASON_LABEL[code];
  if (known !== undefined) return known;
  const words = code.replace(/_/g, ' ').trim();
  return words === '' ? code : words.charAt(0).toUpperCase() + words.slice(1);
}

/** Écarts corrigés sur le bon quand le contrôle est `corrected`. */
export const INVOICE_CHANGE_KINDS: readonly string[] =
  ['quantity', 'unit_cost', 'line_discount', 'discount', 'delivery_fee', 'vat_rate'];
const ORDER_LEVEL_KINDS = new Set(['discount', 'delivery_fee', 'vat_rate']);
const QUANTITY_KINDS = new Set(['quantity', 'unit_unresolved', 'line_missing_on_invoice', 'duplicate_line_match']);

const FINDING_KIND_LABEL: Record<string, string> = {
  quantity:                'Quantity',
  unit_cost:               'Unit price',
  line_discount:           'Line discount',
  discount:                'Order discount',
  delivery_fee:            'Delivery fee',
  vat_rate:                'VAT rate',
  line_not_on_order:       'Not on the order',
  line_missing_on_invoice: 'Missing on the invoice',
  unit_unresolved:         'Unit not matched',
  duplicate_line_match:    'Matched twice',
  line_arithmetic:         'Line does not add up',
  invoice_total:           'Invoice total',
  order_total:             'Order total',
};

export function findingKindLabel(kind: string): string {
  return FINDING_KIND_LABEL[kind] ?? invoiceReasonLabel(kind);
}

/** Un taux de PPN est une fraction (0.11) : il s'affiche « 11% ». */
function vatPercent(rate: number): string {
  const pct = Math.round(rate * 10000) / 100;
  const digits = Number.isInteger(pct) ? 0 : Number.isInteger(pct * 10) ? 1 : 2;
  return formatPercent(pct, { digits });
}

export function findingValue(kind: string, value: number | null): string {
  if (value === null) return '—';
  if (kind === 'vat_rate') return vatPercent(value);
  if (QUANTITY_KINDS.has(kind)) return formatQuantity(value, null);
  return formatCurrency(value);
}

/** « Flour — Quantity 10 → 12 » ; « VAT rate 0% → 11% » pour le niveau commande. */
export function describeInvoiceChange(f: InvoiceFinding): string {
  const change = `${findingKindLabel(f.kind)} ${findingValue(f.kind, f.order_value)} → ${findingValue(f.kind, f.invoice_value)}`;
  return ORDER_LEVEL_KINDS.has(f.kind) || f.label.trim() === '' ? change : `${f.label} — ${change}`;
}

// ─── Refus de l'EF de lecture ───────────────────────────────────────────────

const VERIFY_REJECTED = 'The verification request was rejected. Reload the page and try again.';
const VERIFY_FORBIDDEN = 'You are not allowed to verify this invoice.';
const VERIFY_RATE_LIMITED = 'Too many verifications in a minute. Wait a moment and try again.';
const VERIFY_UNAVAILABLE = 'The invoice checker is unavailable right now. Try again in a moment.';

const VERIFY_ERROR_TEXT: Record<string, string> = {
  invalid_idempotency_key:      VERIFY_REJECTED,
  invalid_body:                 VERIFY_REJECTED,
  invalid_json:                 VERIFY_REJECTED,
  permission_denied:            VERIFY_FORBIDDEN,
  po_not_found:                 'This purchase order no longer exists. Reload the page.',
  invoice_not_found:            'No valid invoice is attached to this order. Upload it first.',
  po_cancelled:                 'This purchase order is cancelled: its invoice is not checked.',
  invoice_check_not_applicable: 'Invoice verification does not apply to this purchase order.',
  invoice_check_key_conflict:   'This verification conflicts with an earlier request. Try again.',
  po_changed:                   'The order changed while the invoice was being checked. Verify it again.',
  invoice_changed:              'The invoice changed while it was being checked. Verify it again.',
  // Refusé au début du contrôle, ou perdu dans une course entre deux lectures.
  invoice_already_verified:     'The invoice is already verified.',
  rate_limited:                 VERIFY_RATE_LIMITED,
  verification_unavailable:     VERIFY_UNAVAILABLE,
  invoice_unavailable:          'The invoice file could not be read from storage. Try again in a moment.',
};

/** `status` = statut HTTP de la réponse, `null` si aucune réponse n'est arrivée. */
export function verifyErrorMessage(code: string, status: number | null): string {
  const known = VERIFY_ERROR_TEXT[code];
  if (known !== undefined) return known;
  if (status === 401 || code.startsWith('session_')) return 'Your session expired. Sign in again to verify the invoice.';
  if (status === 403) return VERIFY_FORBIDDEN;
  if (status === 429) return VERIFY_RATE_LIMITED;
  if (status !== null && status >= 500) return VERIFY_UNAVAILABLE;
  if (status === null) return 'The verification response was lost. Try again to get its result.';
  return 'The invoice could not be verified. Try again.';
}

// ─── Refus du déblocage (super admin) ───────────────────────────────────────

const OVERRIDE_CODES = [
  'invalid_pin', 'pin_required', 'account_locked', 'reason_required', 'super_admin_only', 'po_not_found',
  'invoice_check_not_applicable', 'po_cancelled', 'invoice_required', 'invoice_already_verified',
  'invoice_illegible_reupload_required', 'invoice_check_key_conflict',
] as const;
export type OverrideErrorCode = (typeof OVERRIDE_CODES)[number] | 'unknown';

/** Le code est le premier mot du message serveur. */
export function overrideCodeOf(message: string): OverrideErrorCode {
  const head = message.split(':')[0]?.trim() ?? '';
  return (OVERRIDE_CODES as readonly string[]).includes(head) ? (head as OverrideErrorCode) : 'unknown';
}

export function overrideErrorMessage(code: OverrideErrorCode): string {
  switch (code) {
    case 'invalid_pin':
    case 'pin_required':
      return 'Wrong PIN. Try again.';
    case 'account_locked':
      return 'Too many wrong PINs. Your account is locked. Try again later.';
    case 'reason_required':
      return 'Write a reason (3 to 500 characters).';
    case 'super_admin_only':
      return 'Only the super admin can unlock receipt without a verified invoice.';
    case 'po_not_found':
      return 'This purchase order no longer exists. Reload the page.';
    case 'invoice_check_not_applicable':
      return 'Invoice verification does not apply to this purchase order. Nothing to unlock.';
    case 'po_cancelled':
      return 'This purchase order is cancelled. Nothing to unlock.';
    case 'invoice_required':
      return 'Upload the supplier invoice first.';
    case 'invoice_already_verified':
      return 'The invoice is already verified. Nothing to unlock.';
    case 'invoice_illegible_reupload_required':
      return INVOICE_ILLEGIBLE_MESSAGE;
    case 'invoice_check_key_conflict':
      return 'This unlock conflicts with an earlier request. Close this window and try again.';
    default:
      // La réponse a pu se perdre après l'écriture : on ne dit pas « rien n'a changé ».
      return 'The unlock could not be confirmed. Reload the page and check the order before trying again.';
  }
}
