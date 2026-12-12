// ADR-070 — Comparaison pure de la facture lue et du bon de commande.
// Aucun accès réseau ni base : ce module se teste sous vitest comme sous Deno.
// La lecture (reader.ts) rapporte ce qui est imprimé ; ici seulement se décide
// le verdict : vérifiée, corrigée, à revoir ou illisible.

export interface OrderItem {
  item_id: string;
  product_name: string;
  sku: string | null;
  unit: string;
  quantity: number;
  unit_cost: number;
  discount_amount: number;
}

export interface OrderSnapshot {
  po_id: string;
  po_number: string;
  invoice_path: string;
  fingerprint: string;
  editable: boolean;
  can_edit: boolean;
  discount_amount: number;
  vat_rate: number;
  delivery_fee: number;
  total_amount: number;
  items: OrderItem[];
}

export type TaxMode = 'added' | 'included' | 'none' | 'unreadable';

export interface InvoiceLine {
  description: string;
  order_item_id: string | null;
  unit_on_invoice: string | null;
  unit_resolved: boolean;
  quantity: number | null;
  unit_price: number | null;
  line_discount: number | null;
  line_total: number | null;
  readable: boolean;
}

export interface InvoiceExtraction {
  document_kind: 'invoice' | 'not_invoice';
  legibility: 'clear' | 'partly_unreadable' | 'unreadable';
  unreadable_details: string | null;
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  currency: string | null;
  lines: InvoiceLine[];
  subtotal: number | null;
  invoice_discount: number | null;
  delivery_fee: number | null;
  tax_mode: TaxMode;
  tax_amount: number | null;
  tax_rate_percent: number | null;
  total: number | null;
  total_status: 'read' | 'absent' | 'unreadable';
}

// `failed` (lecture impossible) n'est produit que par handler.ts, jamais par evaluateInvoice.
export type CheckStatus = 'verified' | 'corrected' | 'needs_review' | 'illegible' | 'failed';

export interface Finding {
  kind: string;
  label: string;
  item_id: string | null;
  order_value: number | null;
  invoice_value: number | null;
}

export interface CorrectionLine {
  item_id: string;
  quantity: number;
  unit_cost: number;
  discount_amount: number;
}

export interface Corrections {
  lines: CorrectionLine[];
  discount_amount?: number;
  delivery_fee?: number;
  vat_rate?: number;
}

export interface Evaluation {
  status: CheckStatus;
  reasons: string[];
  message: string;
  findings: Finding[];
  corrections: Corrections | null;
}

// Écart toléré entre deux totaux : les arrondis par ligne d'une facture
// indonésienne restent bien en deçà ; un écart plus grand trahit une lecture fausse.
export const TOTAL_TOLERANCE = 1000;

const MAX_LINES = 200;

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Math.sign(value) * Number.EPSILON) * factor) / factor;
}

// ─── Validation aux frontières ─────────────────────────────────────────────
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
function numberOrNull(value: unknown): value is number | null {
  return value === null || finite(value);
}
function stringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

export function parseSnapshot(value: unknown): OrderSnapshot | null {
  if (!record(value) || !Array.isArray(value.items)) return null;
  const items: OrderItem[] = [];
  for (const raw of value.items) {
    if (!record(raw) || typeof raw.item_id !== 'string' || typeof raw.product_name !== 'string'
      || !stringOrNull(raw.sku) || typeof raw.unit !== 'string' || !finite(raw.quantity)
      || !finite(raw.unit_cost) || !finite(raw.discount_amount)) return null;
    items.push({ item_id: raw.item_id, product_name: raw.product_name, sku: raw.sku, unit: raw.unit,
      quantity: raw.quantity, unit_cost: raw.unit_cost, discount_amount: raw.discount_amount });
  }
  if (typeof value.po_id !== 'string' || typeof value.po_number !== 'string'
    || typeof value.invoice_path !== 'string' || typeof value.fingerprint !== 'string'
    || typeof value.editable !== 'boolean' || typeof value.can_edit !== 'boolean'
    || !finite(value.discount_amount) || !finite(value.vat_rate) || !finite(value.delivery_fee)
    || !finite(value.total_amount)) return null;
  return { po_id: value.po_id, po_number: value.po_number, invoice_path: value.invoice_path,
    fingerprint: value.fingerprint, editable: value.editable, can_edit: value.can_edit,
    discount_amount: value.discount_amount, vat_rate: value.vat_rate, delivery_fee: value.delivery_fee,
    total_amount: value.total_amount, items };
}

function parseLine(raw: unknown): InvoiceLine | null {
  if (!record(raw) || typeof raw.description !== 'string' || !stringOrNull(raw.order_item_id)
    || !stringOrNull(raw.unit_on_invoice) || typeof raw.unit_resolved !== 'boolean'
    || !numberOrNull(raw.quantity) || !numberOrNull(raw.unit_price) || !numberOrNull(raw.line_discount)
    || !numberOrNull(raw.line_total) || typeof raw.readable !== 'boolean') return null;
  return { description: raw.description.slice(0, 300), order_item_id: raw.order_item_id,
    unit_on_invoice: raw.unit_on_invoice, unit_resolved: raw.unit_resolved, quantity: raw.quantity,
    unit_price: raw.unit_price, line_discount: raw.line_discount, line_total: raw.line_total,
    readable: raw.readable };
}

export function parseExtraction(value: unknown): InvoiceExtraction | null {
  if (!record(value) || !Array.isArray(value.lines) || value.lines.length > MAX_LINES) return null;
  const lines: InvoiceLine[] = [];
  for (const raw of value.lines) {
    const line = parseLine(raw);
    if (!line) return null;
    lines.push(line);
  }
  if (!oneOf(value.document_kind, ['invoice', 'not_invoice'] as const)
    || !oneOf(value.legibility, ['clear', 'partly_unreadable', 'unreadable'] as const)
    || !stringOrNull(value.unreadable_details) || !stringOrNull(value.supplier_name)
    || !stringOrNull(value.invoice_number) || !stringOrNull(value.invoice_date)
    || !stringOrNull(value.currency) || !numberOrNull(value.subtotal)
    || !numberOrNull(value.invoice_discount) || !numberOrNull(value.delivery_fee)
    || !oneOf(value.tax_mode, ['added', 'included', 'none', 'unreadable'] as const)
    || !numberOrNull(value.tax_amount) || !numberOrNull(value.tax_rate_percent)
    || !numberOrNull(value.total) || !oneOf(value.total_status, ['read', 'absent', 'unreadable'] as const)) {
    return null;
  }
  return { document_kind: value.document_kind, legibility: value.legibility,
    unreadable_details: value.unreadable_details?.slice(0, 300) ?? null,
    supplier_name: value.supplier_name, invoice_number: value.invoice_number,
    invoice_date: value.invoice_date, currency: value.currency, lines, subtotal: value.subtotal,
    invoice_discount: value.invoice_discount, delivery_fee: value.delivery_fee,
    tax_mode: value.tax_mode, tax_amount: value.tax_amount, tax_rate_percent: value.tax_rate_percent,
    total: value.total, total_status: value.total_status };
}

// ─── Messages affichés (anglais : l'interface parle anglais) ────────────────
const REVIEW_TEXT: Record<string, string> = {
  line_not_on_order: 'Some invoice lines are not on the order.',
  line_missing_on_invoice: 'Some order lines are not on the invoice.',
  unit_unresolved: "Some quantities could not be matched to the order's units.",
  duplicate_line_match: 'Several invoice lines match the same order line.',
  totals_inconsistent: 'The invoice amounts do not add up to its total.',
  total_missing: 'The invoice shows no total.',
  order_locked: 'The invoice differs from the order, which can no longer be edited (goods received or payment recorded).',
  edit_permission_required: 'The invoice differs from the order. Someone allowed to edit purchase orders must check it.',
};

function illegible(reasons: string[], details: string | null): Evaluation {
  const message = reasons.includes('not_an_invoice')
    ? 'This file does not look like a supplier invoice. Upload the invoice for this order.'
    : `The invoice could not be read clearly${details ? ` (${details})` : ''}. Upload a sharper photo or the original PDF.`;
  return { status: 'illegible', reasons, message: message.slice(0, 1000), findings: [], corrections: null };
}

function review(reasons: string[], findings: Finding[]): Evaluation {
  const message = ['Review needed.', ...reasons.map((r) => REVIEW_TEXT[r]).filter(Boolean)].join(' ');
  return { status: 'needs_review', reasons, message: message.slice(0, 1000), findings, corrections: null };
}

function finding(kind: string, label: string, item_id: string | null,
  order_value: number | null, invoice_value: number | null): Finding {
  return { kind, label: label.slice(0, 300), item_id, order_value, invoice_value };
}

// Montant net imprimé d'une ligne : son total, sinon quantité × prix − remise.
function lineNet(line: InvoiceLine): number | null {
  if (line.line_total !== null) return line.line_total;
  if (line.quantity === null || line.unit_price === null) return null;
  return line.quantity * line.unit_price - (line.line_discount ?? 0);
}

// Prix unitaire imprimé : lu, sinon déduit du total de ligne.
function linePrice(line: InvoiceLine): number | null {
  if (line.unit_price !== null) return line.unit_price;
  if (line.line_total === null || line.quantity === null || line.quantity <= 0) return null;
  return (line.line_total + (line.line_discount ?? 0)) / line.quantity;
}

function addReason(reasons: string[], reason: string): void {
  if (!reasons.includes(reason)) reasons.push(reason);
}

// Taux de PPN de la facture, en fraction. Un taux imprimé proche du taux déduit
// l'emporte : 1 056 / 9 600 donne exactement 0,11. Sinon, le taux déduit du
// montant de taxe ne vaut que s'il tombe sur un pourcentage entier (PPN 12 %
// sur une base de 11/12 donne 11 %) ; un taux irrégulier trahit une taxe
// calculée sur une autre base que le bon (port taxé, taxe avant remise) et
// renvoie le bon en revue au lieu de le corriger.
interface VatRate { rate: number | null; irregular: boolean }

function invoiceVatRate(inv: InvoiceExtraction, net: number, orderRate: number): VatRate {
  const printed = inv.tax_rate_percent !== null ? inv.tax_rate_percent / 100 : null;
  let derived: number | null = null;
  if (inv.tax_mode === 'none') return { rate: 0, irregular: false };
  if (inv.tax_mode === 'added' && inv.tax_amount !== null && net > 0) derived = inv.tax_amount / net;
  if (inv.tax_mode === 'included' && inv.tax_amount !== null && net - inv.tax_amount > 0) {
    derived = inv.tax_amount / (net - inv.tax_amount);
  }
  if (printed !== null && (derived === null || Math.abs(printed - derived) <= 0.0005)) {
    return { rate: round(printed, 4), irregular: false };
  }
  if (derived !== null) {
    const whole = Math.round(derived * 100) / 100;
    return Math.abs(derived - whole) <= 0.0005
      ? { rate: whole, irregular: false }
      : { rate: round(derived, 4), irregular: true };
  }
  // Prix TTC sans taux ni montant de taxe lisible : le taux du bon reste.
  return { rate: inv.tax_mode === 'included' ? orderRate : null, irregular: false };
}

export function evaluateInvoice(order: OrderSnapshot, inv: InvoiceExtraction): Evaluation {
  if (inv.document_kind !== 'invoice') return illegible(['not_an_invoice'], null);

  // 1. Lisibilité : aucun chiffre nécessaire ne se devine.
  const unreadable: string[] = [];
  if (inv.legibility === 'unreadable' || inv.lines.length === 0) addReason(unreadable, 'illegible');
  if (inv.lines.some((l) => !l.readable || lineNet(l) === null)) addReason(unreadable, 'illegible');
  if (inv.lines.some((l) => l.order_item_id !== null && (l.quantity === null || linePrice(l) === null))) {
    addReason(unreadable, 'illegible');
  }
  if (inv.total_status === 'unreadable') addReason(unreadable, 'illegible');
  const net = inv.lines.reduce((sum, l) => sum + (lineNet(l) ?? 0), 0) - (inv.invoice_discount ?? 0);
  const vat = inv.tax_mode === 'unreadable' ? { rate: null, irregular: false } : invoiceVatRate(inv, net, order.vat_rate);
  const rate = vat.rate;
  if (rate === null || rate < 0 || rate > 1) addReason(unreadable, 'tax_unreadable');
  if (unreadable.length > 0 || rate === null) return illegible(unreadable, inv.unreadable_details);

  const reasons: string[] = [];
  const findings: Finding[] = [];
  // L'écart de taux, s'il y en a un, figure plus bas parmi les écarts.
  if (vat.irregular) addReason(reasons, 'totals_inconsistent');

  // 2. Cohérence interne de la facture : ses lignes doivent faire son total.
  for (const line of inv.lines) {
    if (line.quantity === null || line.unit_price === null || line.line_total === null) continue;
    const computed = line.quantity * line.unit_price - (line.line_discount ?? 0);
    if (Math.abs(computed - line.line_total) > Math.max(1, Math.abs(line.line_total) * 0.001)) {
      addReason(reasons, 'totals_inconsistent');
      findings.push(finding('line_arithmetic', line.description, null, round(computed, 2), line.line_total));
    }
  }
  const tax = inv.tax_mode === 'added' ? (inv.tax_amount ?? net * rate) : 0;
  const invoiceTotal = net + tax + (inv.delivery_fee ?? 0);
  if (inv.total_status === 'absent' || inv.total === null) {
    addReason(reasons, 'total_missing');
  } else if (Math.abs(invoiceTotal - inv.total) > TOTAL_TOLERANCE) {
    addReason(reasons, 'totals_inconsistent');
    findings.push(finding('invoice_total', 'Invoice total', null, round(invoiceTotal, 2), inv.total));
  }

  // 3. Rapprochement ligne à ligne.
  const items = new Map(order.items.map((item) => [item.item_id, item]));
  const referenced = new Set<string>();
  const matched = new Map<string, InvoiceLine>();
  for (const line of inv.lines) {
    const id = line.order_item_id;
    if (id === null || !items.has(id)) {
      addReason(reasons, 'line_not_on_order');
      findings.push(finding('line_not_on_order', line.description, null, null, lineNet(line)));
      continue;
    }
    if (referenced.has(id)) {
      addReason(reasons, 'duplicate_line_match');
      findings.push(finding('duplicate_line_match', items.get(id)!.product_name, id, null, null));
      matched.delete(id);
      continue;
    }
    referenced.add(id);
    if (!line.unit_resolved) {
      addReason(reasons, 'unit_unresolved');
      findings.push(finding('unit_unresolved', items.get(id)!.product_name, id, null, line.quantity));
      continue;
    }
    matched.set(id, line);
  }
  for (const item of order.items) {
    if (!referenced.has(item.item_id)) {
      addReason(reasons, 'line_missing_on_invoice');
      findings.push(finding('line_missing_on_invoice', item.product_name, item.item_id, item.quantity, null));
    }
  }

  // 4. Écarts, en unités du bon et hors taxe.
  const exTax = inv.tax_mode === 'included' ? 1 / (1 + rate) : 1;
  const lines: CorrectionLine[] = [];
  for (const item of order.items) {
    const line = matched.get(item.item_id);
    if (!line) continue;
    const quantity = round(line.quantity!, 3);
    const cost = round(linePrice(line)! * exTax, 4);
    const discount = round((line.line_discount ?? 0) * exTax, 2);
    // Un rapport de 10 trahit une confusion d'unités, pas une erreur de saisie.
    const ratio = (a: number, b: number) => b > 0 && (a / b > 10 || a / b < 0.1);
    if (ratio(quantity, item.quantity) || ratio(cost, item.unit_cost)) {
      addReason(reasons, 'unit_unresolved');
      findings.push(finding('unit_unresolved', item.product_name, item.item_id, item.quantity, quantity));
      continue;
    }
    const next = { item_id: item.item_id, quantity: item.quantity, unit_cost: item.unit_cost,
      discount_amount: item.discount_amount };
    if (Math.abs(quantity - item.quantity) > 0.0005) {
      findings.push(finding('quantity', item.product_name, item.item_id, item.quantity, quantity));
      next.quantity = quantity;
    }
    const costGap = Math.abs(cost - item.unit_cost);
    if (costGap >= 0.01 && costGap * quantity > 1) {
      findings.push(finding('unit_cost', item.product_name, item.item_id, item.unit_cost, cost));
      next.unit_cost = cost;
    }
    if (Math.abs(discount - item.discount_amount) > 1) {
      findings.push(finding('line_discount', item.product_name, item.item_id, item.discount_amount, discount));
      next.discount_amount = discount;
    }
    if (next.quantity !== item.quantity || next.unit_cost !== item.unit_cost
      || next.discount_amount !== item.discount_amount) lines.push(next);
  }

  const corrections: Corrections = { lines };
  const discount = round((inv.invoice_discount ?? 0) * exTax, 2);
  if (Math.abs(discount - order.discount_amount) > 1) {
    findings.push(finding('discount', 'Order discount', null, order.discount_amount, discount));
    corrections.discount_amount = discount;
  }
  const fee = round(inv.delivery_fee ?? 0, 2);
  if (Math.abs(fee - order.delivery_fee) > 1) {
    findings.push(finding('delivery_fee', 'Delivery fee', null, order.delivery_fee, fee));
    corrections.delivery_fee = fee;
  }
  if (Math.abs(rate - order.vat_rate) > 0.0005) {
    findings.push(finding('vat_rate', 'VAT rate', null, order.vat_rate, rate));
    corrections.vat_rate = rate;
  }
  const changes = findings.filter((f) => CHANGE_KINDS.has(f.kind)).length;

  // 5. Garde finale : le bon, corrigé ou non, doit retomber sur le total facturé.
  if (reasons.length === 0 && inv.total !== null) {
    const expected = changes > 0 ? simulateTotal(order, corrections) : order.total_amount;
    if (Math.abs(expected - inv.total) > TOTAL_TOLERANCE) {
      addReason(reasons, 'totals_inconsistent');
      findings.push(finding('order_total', 'Order total', null, round(expected, 2), inv.total));
    }
  }

  if (reasons.length > 0) return review(reasons, findings);
  if (changes === 0) {
    return { status: 'verified', reasons: [], message: 'The invoice matches the order.', findings, corrections: null };
  }
  if (!order.editable) return review(['order_locked'], findings);
  if (!order.can_edit) return review(['edit_permission_required'], findings);
  return { status: 'corrected', reasons: [], findings, corrections,
    message: `Order updated from the invoice: ${changes} ${changes === 1 ? 'change' : 'changes'}.` };
}

const CHANGE_KINDS = new Set(['quantity', 'unit_cost', 'line_discount', 'discount', 'delivery_fee', 'vat_rate']);

// Total du bon après correction, calculé comme `_apply_po_patch_v1` :
// lignes arrondies au centime, PPN sur (sous-total − remise), port ajouté.
export function simulateTotal(order: OrderSnapshot, corrections: Corrections): number {
  const byId = new Map(corrections.lines.map((line) => [line.item_id, line]));
  const subtotal = order.items.reduce((sum, item) => {
    const line = byId.get(item.item_id) ?? item;
    return sum + round(line.quantity * line.unit_cost, 2) - round(line.discount_amount, 2);
  }, 0);
  const taxable = subtotal - (corrections.discount_amount ?? order.discount_amount);
  const vat = round(taxable * (corrections.vat_rate ?? order.vat_rate), 2);
  return taxable + vat + (corrections.delivery_fee ?? order.delivery_fee);
}
