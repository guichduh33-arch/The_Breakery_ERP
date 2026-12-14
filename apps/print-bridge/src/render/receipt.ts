// Template reçu — ferme l'action S60 : rend promotions[] + totals.promotion_total.
import type { ReceiptPayload } from '@breakery/domain';
import type { PrinterLike } from './printerLike.js';

/** IDR : entier, séparateur de milliers '.', pas de décimales. */
export function money(n: number): string {
  return Math.round(n).toLocaleString('de-DE'); // de-DE = '.' milliers, format id-ID identique
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash', card: 'Card', qris: 'QRIS', edc: 'EDC', transfer: 'Transfer', store_credit: 'Store credit',
};

export function renderReceipt(p: PrinterLike, r: ReceiptPayload): void {
  p.alignCenter();
  p.bold(true);
  p.setTextSize(1, 1);
  p.println(r.business.name);
  p.setTextNormal();
  p.bold(false);
  p.println(r.business.address);
  if (r.business.phone) p.println(r.business.phone);
  if (r.business.tax_id) p.println(`NPWP ${r.business.tax_id}`);
  // Settings §6.A — template header: extra centered lines under the identity
  // block (receipt_templates.header, multi-line via '\n').
  if (r.template?.header) {
    for (const line of r.template.header.split('\n')) p.println(line);
  }
  p.drawLine();

  p.alignLeft();
  p.leftRight(`#${r.order.order_number}`, r.order.order_type === 'dine_in' ? 'Dine in' : 'Take out');
  p.leftRight(new Date(r.order.created_at).toLocaleString('en-GB'), r.order.cashier_name);
  // ADR-064 — plus de palier de fidélité : le ticket ne nomme que le client.
  if (r.customer) p.println(`Customer: ${r.customer.name}`);
  p.drawLine();

  for (const item of r.items) {
    p.leftRight(`${item.quantity}x ${item.name}`, money(item.line_total));
    for (const mod of item.modifiers ?? []) {
      p.leftRight(`  + ${mod.label}`, money(mod.price_adjustment));
    }
  }
  p.drawLine();

  p.leftRight('Subtotal', money(r.totals.items_total));
  if (r.promotions && r.promotions.length > 0) {
    for (const promo of r.promotions) p.leftRight(promo.name, `-${money(promo.amount)}`);
    p.leftRight('Promotions', `-${money(r.totals.promotion_total ?? r.promotions.reduce((s, x) => s + x.amount, 0))}`);
  }
  if (r.totals.redemption_amount > 0) p.leftRight('Points redeemed', `-${money(r.totals.redemption_amount)}`);
  p.leftRight('Tax', money(r.totals.tax_amount));
  p.bold(true);
  p.leftRight('TOTAL', money(r.totals.total));
  p.bold(false);
  p.drawLine();

  const hasPayment = r.outstanding_due === undefined || r.outstanding_due < r.totals.total;
  if (hasPayment) {
    if (r.payments?.length) {
      for (const tender of r.payments) p.leftRight(METHOD_LABELS[tender.method] ?? tender.method, money(tender.amount));
    } else {
      p.leftRight(METHOD_LABELS[r.payment.method] ?? r.payment.method, money(r.payment.amount));
    }
    const cashTenders = r.payments?.filter((tender) => tender.method === 'cash');
    const cashReceived = cashTenders?.length
      ? cashTenders.reduce((sum, tender) => sum + (tender.cash_received ?? tender.amount), 0)
      : r.payment.cash_received;
    const change = cashTenders?.length
      ? cashTenders.reduce((sum, tender) => sum + (tender.change_given ?? 0), 0)
      : r.payment.change_given;
    if (cashReceived !== undefined) p.leftRight('Cash received', money(cashReceived));
    if (change !== undefined) p.leftRight('Change', money(change));
  }
  if (r.outstanding_due !== undefined) {
    p.bold(true);
    p.leftRight(hasPayment ? 'OUTSTANDING BALANCE' : 'OUTSTANDING — NOT PAID', money(r.outstanding_due));
    p.bold(false);
  }

  if (r.loyalty) {
    p.drawLine();
    p.println(`Points earned: ${r.loyalty.points_earned}`);
    if (r.loyalty.balance_after !== undefined) p.println(`Points balance: ${r.loyalty.balance_after}`);
  }

  // ADR-072 — code du portail Wi-Fi clients, réservé pour cette vente.
  if (r.wifi?.code) {
    p.drawLine();
    p.alignCenter();
    p.println(`Free Wi-Fi: ${r.wifi.ssid}`);
    p.bold(true);
    p.println(`Code: ${r.wifi.code}`);
    p.bold(false);
    p.alignLeft();
  }

  if (r.footer) {
    p.newLine();
    p.alignCenter();
    for (const line of r.footer.split('\n')) p.println(line);
  }
  // Settings §6.A — QR of the order number (receipt_templates.show_qr).
  // printQR is optional on PrinterLike; skip silently when unsupported.
  if (r.template?.show_qr && typeof p.printQR === 'function') {
    p.newLine();
    p.alignCenter();
    p.printQR(r.order.order_number);
  }
  p.newLine();
  p.cut();
}
