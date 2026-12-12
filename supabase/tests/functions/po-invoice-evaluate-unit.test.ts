// ADR-070 — verdict pur de la comparaison facture / bon (sans réseau).
import { describe, expect, it } from 'vitest';
import { evaluateInvoice, parseExtraction, parseSnapshot, simulateTotal,
  type InvoiceExtraction, type InvoiceLine, type OrderSnapshot } from '../../functions/verify-po-invoice/evaluate';

const FLOUR = '00000000-0000-4000-8000-0000000000f1';
const BUTTER = '00000000-0000-4000-8000-0000000000b1';

// Bon : 10 kg de farine à 12 000 + 5 kg de beurre à 150 000, PPN 11 %.
// Sous-total 870 000, PPN 95 700, total 965 700.
function order(patch: Partial<OrderSnapshot> = {}): OrderSnapshot {
  return { po_id: 'po', po_number: 'PO-1', invoice_path: 'purchase-orders/po/a.pdf', fingerprint: 'fp',
    editable: true, can_edit: true, discount_amount: 0, vat_rate: 0.11, delivery_fee: 0, total_amount: 965700,
    items: [
      { item_id: FLOUR, product_name: 'Flour', sku: 'FL', unit: 'kg', quantity: 10, unit_cost: 12000, discount_amount: 0 },
      { item_id: BUTTER, product_name: 'Butter', sku: 'BU', unit: 'kg', quantity: 5, unit_cost: 150000, discount_amount: 0 },
    ], ...patch };
}
function line(id: string | null, quantity: number | null, price: number | null, patch: Partial<InvoiceLine> = {}): InvoiceLine {
  return { description: id === FLOUR ? 'Tepung terigu' : id === BUTTER ? 'Mentega' : 'Gula pasir',
    order_item_id: id, unit_on_invoice: 'kg', unit_resolved: true, quantity, unit_price: price,
    line_discount: 0, line_total: quantity !== null && price !== null ? quantity * price : null,
    readable: true, ...patch };
}
function invoice(patch: Partial<InvoiceExtraction> = {}): InvoiceExtraction {
  return { document_kind: 'invoice', legibility: 'clear', unreadable_details: null, supplier_name: 'Toko',
    invoice_number: 'INV-1', invoice_date: '2026-12-10', currency: 'IDR',
    lines: [line(FLOUR, 10, 12000), line(BUTTER, 5, 150000)], subtotal: 870000, invoice_discount: 0,
    delivery_fee: 0, tax_mode: 'added', tax_amount: 95700, tax_rate_percent: 11, total: 965700,
    total_status: 'read', ...patch };
}

describe('verdict — facture conforme', () => {
  it('vérifie une facture identique au bon, sans correction', () => {
    const result = evaluateInvoice(order(), invoice());
    expect(result).toMatchObject({ status: 'verified', reasons: [], corrections: null, findings: [] });
    expect(result.message).toBe('The invoice matches the order.');
  });
  it('ramène des prix TTC au hors taxe avant de comparer', () => {
    const result = evaluateInvoice(order(), invoice({ tax_mode: 'included', tax_amount: null,
      lines: [line(FLOUR, 10, 13320), line(BUTTER, 5, 166500)], subtotal: 965700 }));
    expect(result.status).toBe('verified');
  });
  it('ignore un écart de prix sous le centime ou sous un rupiah sur la ligne', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10, 12000.004), line(BUTTER, 5, 150000)] }));
    expect(result.status).toBe('verified');
  });
});

describe('verdict — corrections', () => {
  it('corrige une quantité et garde les autres valeurs de la ligne', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 12, 12000), line(BUTTER, 5, 150000)],
      subtotal: 894000, tax_amount: 98340, total: 992340 }));
    expect(result.status).toBe('corrected');
    expect(result.corrections).toEqual({ lines: [{ item_id: FLOUR, quantity: 12, unit_cost: 12000, discount_amount: 0 }] });
    expect(result.findings).toEqual([{ kind: 'quantity', label: 'Flour', item_id: FLOUR, order_value: 10, invoice_value: 12 }]);
    expect(result.message).toBe('Order updated from the invoice: 1 change.');
  });
  it('corrige un prix unitaire', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10, 12500), line(BUTTER, 5, 150000)],
      subtotal: 875000, tax_amount: 96250, total: 971250 }));
    expect(result.status).toBe('corrected');
    expect(result.corrections?.lines).toEqual([{ item_id: FLOUR, quantity: 10, unit_cost: 12500, discount_amount: 0 }]);
  });
  it('rattrape une PPN oubliée à la commande', () => {
    const result = evaluateInvoice(order({ vat_rate: 0, total_amount: 870000 }), invoice());
    expect(result.status).toBe('corrected');
    expect(result.corrections).toEqual({ lines: [], vat_rate: 0.11 });
    expect(result.findings).toEqual([{ kind: 'vat_rate', label: 'VAT rate', item_id: null, order_value: 0, invoice_value: 0.11 }]);
  });
  it('retire une PPN que la facture ne facture pas', () => {
    const result = evaluateInvoice(order(), invoice({ tax_mode: 'none', tax_amount: null, tax_rate_percent: null, total: 870000 }));
    expect(result.status).toBe('corrected');
    expect(result.corrections).toEqual({ lines: [], vat_rate: 0 });
  });
  it('corrige remise globale et port', () => {
    const result = evaluateInvoice(order(), invoice({ invoice_discount: 20000, delivery_fee: 15000,
      tax_amount: 93500, total: 958500 }));
    expect(result.status).toBe('corrected');
    expect(result.corrections).toEqual({ lines: [], discount_amount: 20000, delivery_fee: 15000 });
  });
  it('déduit le prix d’une ligne qui ne porte que son total', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10, null, { line_total: 125000 }),
      line(BUTTER, 5, 150000)], subtotal: 875000, tax_amount: 96250, total: 971250 }));
    expect(result.corrections?.lines).toEqual([{ item_id: FLOUR, quantity: 10, unit_cost: 12500, discount_amount: 0 }]);
  });
});

describe('verdict — revue sans correction', () => {
  it('signale une ligne facturée absente du bon et une ligne du bon absente de la facture', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10, 12000), line(null, 2, 375000)] }));
    expect(result.status).toBe('needs_review');
    expect(result.reasons).toEqual(['line_not_on_order', 'line_missing_on_invoice']);
    expect(result.corrections).toBeNull();
  });
  it('refuse deux lignes de facture sur la même ligne du bon', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 5, 12000), line(FLOUR, 5, 12000),
      line(BUTTER, 5, 150000)] }));
    expect(result.reasons).toContain('duplicate_line_match');
  });
  it('refuse une unité non résolue et un rapport d’unités suspect', () => {
    expect(evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10, 12000, { unit_resolved: false }),
      line(BUTTER, 5, 150000)] })).reasons).toEqual(['unit_unresolved']);
    const grams = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10000, 12), line(BUTTER, 5, 150000)] }));
    expect(grams.status).toBe('needs_review');
    expect(grams.reasons).toEqual(['unit_unresolved']);
  });
  it('refuse une facture dont les montants ne font pas le total', () => {
    const result = evaluateInvoice(order(), invoice({ total: 999999 }));
    expect(result).toMatchObject({ status: 'needs_review', reasons: ['totals_inconsistent'] });
  });
  it('refuse une ligne dont quantité × prix ne fait pas le total imprimé', () => {
    const result = evaluateInvoice(order(), invoice({ lines: [line(FLOUR, 10, 12000, { line_total: 150000 }),
      line(BUTTER, 5, 150000)], total: 995700, tax_amount: 99000 }));
    expect(result.reasons).toContain('totals_inconsistent');
    expect(result.findings[0]).toMatchObject({ kind: 'line_arithmetic' });
  });
  it('exige un total imprimé', () => {
    expect(evaluateInvoice(order(), invoice({ total: null, total_status: 'absent' })).reasons).toEqual(['total_missing']);
  });
  it('ne corrige pas un bon verrouillé ou sans droit de modification', () => {
    const changed = invoice({ lines: [line(FLOUR, 12, 12000), line(BUTTER, 5, 150000)], tax_amount: 98340, total: 992340 });
    const locked = evaluateInvoice(order({ editable: false }), changed);
    expect(locked).toMatchObject({ status: 'needs_review', reasons: ['order_locked'], corrections: null });
    expect(locked.findings).toHaveLength(1);
    expect(evaluateInvoice(order({ can_edit: false }), changed).reasons).toEqual(['edit_permission_required']);
  });
  it('préfère la PPN facturée au taux imprimé quand ils divergent', () => {
    const result = evaluateInvoice(order({ vat_rate: 0, total_amount: 870000 }),
      invoice({ tax_amount: 95700, tax_rate_percent: 12, total: 965700 }));
    expect(result).toMatchObject({ status: 'corrected', corrections: { lines: [], vat_rate: 0.11 } });
  });
  it('renvoie en revue une PPN qui ne tombe sur aucun pourcentage entier', () => {
    // 98 658 / 870 000 = 11,34 % : taxe calculée sur une autre base que le bon.
    const result = evaluateInvoice(order(), invoice({ tax_amount: 98658, tax_rate_percent: 11, total: 968658 }));
    expect(result).toMatchObject({ status: 'needs_review', corrections: null });
    expect(result.reasons).toEqual(['totals_inconsistent']);
    expect(result.findings).toContainEqual({ kind: 'vat_rate', label: 'VAT rate', item_id: null,
      order_value: 0.11, invoice_value: 0.1134 });
  });
  it('refuse un bon dont le total ne retombe pas sur le total facturé', () => {
    // Lignes et taux identiques, mais une PPN saisie à la main gonfle le total du bon.
    const result = evaluateInvoice(order({ total_amount: 970000 }), invoice());
    expect(result).toMatchObject({ status: 'needs_review', reasons: ['totals_inconsistent'] });
    expect(result.findings).toEqual([{ kind: 'order_total', label: 'Order total', item_id: null,
      order_value: 970000, invoice_value: 965700 }]);
  });
});

describe('verdict — illisible', () => {
  it('demande une photo plus nette quand un chiffre manque', () => {
    const result = evaluateInvoice(order(), { ...invoice({ lines: [line(FLOUR, 10, 12000, { readable: false }),
      line(BUTTER, 5, 150000)] }), unreadable_details: 'flour quantity is blurred' });
    expect(result).toMatchObject({ status: 'illegible', reasons: ['illegible'], corrections: null });
    expect(result.message).toBe('The invoice could not be read clearly (flour quantity is blurred). Upload a sharper photo or the original PDF.');
  });
  it('classe illisibles un document illisible, un total illisible ou une ligne sans quantité', () => {
    expect(evaluateInvoice(order(), invoice({ legibility: 'unreadable' })).status).toBe('illegible');
    expect(evaluateInvoice(order(), invoice({ total_status: 'unreadable', total: null })).status).toBe('illegible');
    expect(evaluateInvoice(order(), invoice({ lines: [line(FLOUR, null, 12000, { line_total: 120000 }),
      line(BUTTER, 5, 150000)] })).status).toBe('illegible');
    expect(evaluateInvoice(order(), invoice({ lines: [] })).status).toBe('illegible');
  });
  it('classe illisible une taxe indéterminable', () => {
    expect(evaluateInvoice(order(), invoice({ tax_mode: 'unreadable' })).reasons).toEqual(['tax_unreadable']);
    expect(evaluateInvoice(order(), invoice({ tax_amount: null, tax_rate_percent: null })).reasons).toEqual(['tax_unreadable']);
  });
  it('refuse un fichier qui n’est pas une facture', () => {
    const result = evaluateInvoice(order(), invoice({ document_kind: 'not_invoice' }));
    expect(result).toMatchObject({ status: 'illegible', reasons: ['not_an_invoice'] });
    expect(result.message).toBe('This file does not look like a supplier invoice. Upload the invoice for this order.');
  });
});

describe('frontières', () => {
  it('valide la lecture du modèle champ par champ', () => {
    expect(parseExtraction(invoice())).toEqual(invoice());
    expect(parseExtraction({ ...invoice(), tax_mode: 'maybe' })).toBeNull();
    expect(parseExtraction({ ...invoice(), lines: [{ ...line(FLOUR, 10, 12000), quantity: '10' }] })).toBeNull();
    expect(parseExtraction({ ...invoice(), lines: Array.from({ length: 201 }, () => line(FLOUR, 1, 1)) })).toBeNull();
    expect(parseExtraction(null)).toBeNull();
  });
  it('valide l’instantané du bon', () => {
    expect(parseSnapshot(order())).toEqual(order());
    expect(parseSnapshot({ ...order(), items: [{ item_id: FLOUR }] })).toBeNull();
    expect(parseSnapshot({ ...order(), editable: 'yes' })).toBeNull();
  });
  it('recalcule le total comme la base : lignes au centime, PPN sur la base nette, port ajouté', () => {
    expect(simulateTotal(order(), { lines: [] })).toBe(965700);
    expect(simulateTotal(order(), { lines: [{ item_id: FLOUR, quantity: 9.6, unit_cost: 1000, discount_amount: 0 }],
      discount_amount: 0, delivery_fee: 5000, vat_rate: 0.11 })).toBe(759600 + 83556 + 5000);
  });
});
