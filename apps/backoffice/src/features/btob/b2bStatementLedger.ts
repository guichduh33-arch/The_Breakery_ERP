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
// Solde d'ouverture = Σ factures − Σ règlements + Σ ajustements AVANT le
// premier instant de la période. Commandes et règlements annulés n'y entrent
// pas (l'annulation renverse l'écriture). `null` quand une des lectures a
// dépassé le plafond : un solde partiel ne s'imprime jamais comme un solde.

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
}

export interface B2bStatementAdjustment {
  id: string;
  created_at: string;
  delta: number;
  reason: string | null;
}

export type StatementLineKind = 'order' | 'payment' | 'adjustment';

export interface B2bStatementLedgerLine {
  key: string;
  date: string;
  kind: StatementLineKind;
  /** Numéro lisible : facture (ou commande), règlement, ou « — » pour un ajustement. */
  reference: string;
  description: string;
  /** Ce qui augmente le dû (facture, ajustement positif). */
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
): number {
  const sum = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0);
  return sum(invoiceTotals) - sum(paymentAmounts) + sum(adjustmentDeltas);
}

// À instant égal : la facture d'abord, puis l'ajustement, puis le règlement —
// le relevé ne doit jamais montrer un règlement avant ce qu'il règle.
const KIND_ORDER: Record<StatementLineKind, number> = { order: 0, adjustment: 1, payment: 2 };

/** Les mouvements de la période, datés et triés, avec le solde courant. */
export function buildStatementLedger(
  opening: number | null,
  orders: readonly StatementMovementOrder[],
  payments: readonly StatementMovementPayment[],
  adjustments: readonly B2bStatementAdjustment[],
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
      description: 'Payment received',
      charge: 0,
      credit: p.amount,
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
