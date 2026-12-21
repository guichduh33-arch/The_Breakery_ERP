// apps/backoffice/src/features/btob/b2bStatementLedger.ts
//
// Relevé B2B — le compte courant de la période (lot D, 2026-12-16) : un solde
// d'ouverture, puis chaque mouvement dans l'ordre des dates avec le solde après
// lui. Trois sortes de mouvements :
//   · une commande (facture) AUGMENTE ce que doit le client ;
//   · un règlement le DIMINUE (record_b2b_payment_v8 impute tout le montant) ;
//   · un ajustement de créance (`b2b_balance_adjustments.delta`) l'augmente
//     s'il est positif, le diminue s'il est négatif — même signe qu'en base.
//
//   · l'annulation d'un règlement (revue 2026-12-16 I7) l'AUGMENTE de nouveau,
//     à la date de l'annulation (`voided_at`). Le règlement, lui, reste à sa
//     date d'origine : un relevé déjà remis au client ne change pas après coup.
//
// Solde d'ouverture = Σ factures − Σ règlements + Σ annulations de règlement
// + Σ ajustements AVANT le premier instant de la période. Les commandes
// annulées n'y entrent pas. `null` quand une des lectures a dépassé le
// plafond : un solde partiel ne s'imprime jamais comme un solde.

export interface StatementMovementOrder {
  invoice_id: string;
  order_number: string;
  invoice_number: string | null;
  invoice_date: string;
  invoice_total: number;
}

export interface StatementMovementPayment {
  id: string;
  payment_number: string;
  paid_at: string;
  amount: number;
  /** Annulé depuis : la ligne reste à sa date, l'annulation a sa propre ligne. */
  voided_at?: string | null;
}

/** Annulation d'un règlement, datée par `voided_at`. */
export interface StatementMovementVoid {
  id: string;
  payment_number: string;
  voided_at: string;
  amount: number;
  void_reason: string | null;
}

export interface B2bStatementAdjustment {
  id: string;
  created_at: string;
  delta: number;
  reason: string | null;
}

export type StatementLineKind = 'order' | 'payment' | 'adjustment' | 'payment_void';

export interface B2bStatementLedgerLine {
  key: string;
  date: string;
  kind: StatementLineKind;
  /** Numéro lisible : facture (ou commande), règlement, ou « — » pour un ajustement. */
  reference: string;
  description: string;
  /** Ce qui augmente le dû (facture, ajustement positif, annulation de règlement). */
  charge: number;
  /** Ce qui diminue le dû (règlement, ajustement négatif). */
  credit: number;
  /** Solde après ce mouvement, `null` si le solde d'ouverture est inconnu. */
  balance: number | null;
}

/** Solde d'ouverture à partir des montants lus avant la période. */
export function openingBalance(
  invoiceTotals: readonly number[],
  paymentAmounts: readonly number[],
  adjustmentDeltas: readonly number[],
  voidedPaymentAmounts: readonly number[] = [],
): number {
  const sum = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0);
  return sum(invoiceTotals) - sum(paymentAmounts) + sum(voidedPaymentAmounts) + sum(adjustmentDeltas);
}

// À instant égal : la facture d'abord, puis l'ajustement, puis le règlement —
// le relevé ne doit jamais montrer un règlement avant ce qu'il règle, ni son
// annulation avant lui.
const KIND_ORDER: Record<StatementLineKind, number> = { order: 0, adjustment: 1, payment: 2, payment_void: 3 };

/** Les mouvements de la période, datés et triés, avec le solde courant. */
export function buildStatementLedger(
  opening: number | null,
  orders: readonly StatementMovementOrder[],
  payments: readonly StatementMovementPayment[],
  adjustments: readonly B2bStatementAdjustment[],
  voids: readonly StatementMovementVoid[] = [],
): B2bStatementLedgerLine[] {
  const lines: Omit<B2bStatementLedgerLine, 'balance'>[] = [
    ...orders.map((o) => ({
      key: `o:${o.invoice_id}`,
      date: o.invoice_date,
      kind: 'order' as const,
      reference: o.invoice_number ?? o.order_number,
      description: `Order ${o.order_number}`,
      charge: o.invoice_total,
      credit: 0,
    })),
    ...payments.map((p) => ({
      key: `p:${p.id}`,
      date: p.paid_at,
      kind: 'payment' as const,
      reference: p.payment_number,
      description: p.voided_at !== null && p.voided_at !== undefined
        ? 'Payment received (voided later)'
        : 'Payment received',
      charge: 0,
      credit: p.amount,
    })),
    ...voids.map((v) => ({
      key: `v:${v.id}`,
      date: v.voided_at,
      kind: 'payment_void' as const,
      reference: v.payment_number,
      description: v.void_reason !== null && v.void_reason.trim() !== ''
        ? `Payment voided: ${v.void_reason.trim()}`
        : 'Payment voided',
      charge: v.amount,
      credit: 0,
    })),
    ...adjustments.map((a) => ({
      key: `a:${a.id}`,
      date: a.created_at,
      kind: 'adjustment' as const,
      reference: '—',
      description: a.reason !== null && a.reason.trim() !== ''
        ? `Balance adjustment: ${a.reason.trim()}`
        : 'Balance adjustment',
      charge: a.delta > 0 ? a.delta : 0,
      credit: a.delta < 0 ? -a.delta : 0,
    })),
  ];
  lines.sort((a, b) => {
    const t = Date.parse(a.date) - Date.parse(b.date);
    if (t !== 0) return t;
    const k = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (k !== 0) return k;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });

  let running = opening;
  return lines.map((l) => {
    running = running === null ? null : running + l.charge - l.credit;
    return { ...l, balance: running };
  });
}

/** Solde de clôture : le dernier solde courant, ou l'ouverture sans mouvement. */
export function closingBalance(opening: number | null, ledger: readonly B2bStatementLedgerLine[]): number | null {
  if (opening === null) return null;
  return ledger.length === 0 ? opening : (ledger[ledger.length - 1]?.balance ?? null);
}
