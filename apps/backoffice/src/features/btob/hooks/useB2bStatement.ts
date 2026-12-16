// apps/backoffice/src/features/btob/hooks/useB2bStatement.ts
//
// Relevé de compte d'UN client B2B sur une période (demande de Mamat du
// 2026-12-02) : commandes de la période, règlements de la période et solde dû
// à date. Page en lecture seule : aucune écriture, aucune RPC.
//
// Sources :
//   - `customers`          : l'en-tête du document (raison sociale, NPWP, délai) ;
//   - `view_b2b_invoices`  : une ligne par commande B2B non annulée. La date
//     d'une commande est `invoice_date` (= `orders.created_at`), la même date
//     que le grand livre (ADR-053, décision 4) ;
//   - `b2b_payments`       : le registre des règlements, daté par `paid_at`.
//     Un règlement annulé reste au compte courant à sa date, et son annulation
//     y entre à `voided_at` (revue 2026-12-16 I7). La section « Payments » et
//     son total ne gardent que les règlements en vigueur ;
//   - `b2b_balance_adjustments` : les ajustements de créance (lot D,
//     2026-12-16), lignes du compte courant au même titre que les règlements.
//
// Compte courant (lot D) : solde d'ouverture de la période et solde après
// chaque mouvement — voir `b2bStatementLedger.ts`.
//
// Les bornes de période sont des JOURS MÉTIER (Asia/Makassar) convertis en
// instants par les helpers du domaine : `to` inclut toute sa journée.
// Aucun plafond silencieux : chaque lecture demande CAP + 1 lignes, la ligne de
// trop prouve la troncature et le document le dit.

import { useQuery } from '@tanstack/react-query';
import { toLocalDayEndUTC, toLocalDayStartUTC } from '@breakery/domain';
import { monthStartIsoDate, todayIsoDate } from '@breakery/utils';
import type { Database } from '@breakery/supabase';
import { supabase } from '@/lib/supabase.js';
import {
  buildStatementLedger,
  closingBalance,
  openingBalance,
  type B2bStatementAdjustment,
  type B2bStatementLedgerLine,
  type StatementMovementVoid,
} from '../b2bStatementLedger.js';

// Valeurs d'enum Postgres typées par les types générés (source unique).
const B2B_CUSTOMER_TYPE = 'b2b' satisfies Database['public']['Enums']['customer_type'];
const VOIDED_STATUS = 'voided' satisfies Database['public']['Enums']['order_status'];

/** Lignes lues au plus, par section. Un client sur un mois en est très loin. */
export const B2B_STATEMENT_CAP = 1000;

export interface B2bStatementCustomer {
  id:                     string;
  name:                   string;
  b2b_company_name:       string | null;
  b2b_tax_id:             string | null;
  b2b_payment_terms_days: number | null;
  phone:                  string | null;
  email:                  string | null;
}

export interface B2bStatementOrder {
  invoice_id:       string;
  order_number:     string;
  invoice_number:   string | null;
  invoice_date:     string;
  b2b_delivered_at: string | null;
  order_status:     string;
  invoice_total:    number;
  amount_paid:      number;
  outstanding:      number;
}

export interface B2bStatementPayment {
  id:             string;
  payment_number: string;
  paid_at:        string;
  method:         string;
  reference:      string | null;
  amount:         number;
}

export interface B2bStatementTotals {
  total:       number;
  paid:        number;
  outstanding: number;
}

export interface B2bStatement {
  customer:   B2bStatementCustomer | null;
  orders:     B2bStatementOrder[];
  payments:   B2bStatementPayment[];
  adjustments: B2bStatementAdjustment[];
  /** Solde dû au premier instant de la période ; `null` si incomplet. */
  openingBalance: number | null;
  /** Mouvements de la période dans l'ordre des dates, solde après chacun. */
  ledger:     B2bStatementLedgerLine[];
  /** Solde après le dernier mouvement de la période ; `null` si incomplet. */
  closingBalance: number | null;
  orderTotals:   B2bStatementTotals;
  paymentsTotal: number;
  /**
   * Σ des restes dus > 0 sur TOUTES les commandes non annulées du client.
   * `null` quand la lecture a dépassé le plafond : un chiffre partiel ne doit
   * jamais s'imprimer comme un solde définitif.
   */
  balanceDue:    number | null;
  /** Une section a dépassé le plafond : ses totaux sont incomplets. */
  capped: { orders: boolean; payments: boolean; balance: boolean; adjustments: boolean; opening: boolean; voids: boolean };
}

export interface StatementPeriod { from: string; to: string }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Vrai pour une date `YYYY-MM-DD` réellement calendaire (pas 2026-02-31). */
export function isIsoDay(value: string | null | undefined): value is string {
  if (value === null || value === undefined || !ISO_DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Période lue dans l'URL. Défaut : le mois métier en cours, du 1er à
 * aujourd'hui (fuseau métier, jamais celui du navigateur). Une borne invalide
 * retombe sur son défaut ; une période inversée est remise dans l'ordre.
 */
export function resolveStatementPeriod(
  from: string | null | undefined,
  to: string | null | undefined,
  defaults: StatementPeriod = { from: monthStartIsoDate(), to: todayIsoDate() },
): StatementPeriod {
  const f = isIsoDay(from) ? from : defaults.from;
  const t = isIsoDay(to) ? to : defaults.to;
  return f <= t ? { from: f, to: t } : { from: t, to: f };
}

/** Instants UTC [début du jour `from`, fin du jour `to`] en heure métier. */
export function statementBounds(period: StatementPeriod): { startTs: string; endTs: string } {
  return {
    startTs: toLocalDayStartUTC(period.from).toISOString(),
    endTs:   toLocalDayEndUTC(period.to).toISOString(),
  };
}

/**
 * Une commande annulée n'appartient pas au relevé. L'annulation B2B passe la
 * commande en `voided` (famille `cancel_b2b_order`) et la vue l'exclut déjà :
 * ce filtre client est une seconde barrière, pas la seule.
 */
export function isStatementOrder(row: Pick<B2bStatementOrder, 'order_status'>): boolean {
  return row.order_status !== VOIDED_STATUS;
}

/** Tri du document : date croissante, puis identifiant pour départager. */
export function sortStatementOrders(rows: readonly B2bStatementOrder[]): B2bStatementOrder[] {
  return [...rows].sort((a, b) =>
    a.invoice_date < b.invoice_date ? -1
      : a.invoice_date > b.invoice_date ? 1
        : a.invoice_id < b.invoice_id ? -1 : a.invoice_id > b.invoice_id ? 1 : 0);
}

export function sortStatementPayments(rows: readonly B2bStatementPayment[]): B2bStatementPayment[] {
  return [...rows].sort((a, b) =>
    a.paid_at < b.paid_at ? -1
      : a.paid_at > b.paid_at ? 1
        : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function orderTotals(rows: readonly B2bStatementOrder[]): B2bStatementTotals {
  return rows.reduce<B2bStatementTotals>((acc, r) => ({
    total:       acc.total + r.invoice_total,
    paid:        acc.paid + r.amount_paid,
    outstanding: acc.outstanding + r.outstanding,
  }), { total: 0, paid: 0, outstanding: 0 });
}

export function paymentsTotal(rows: readonly B2bStatementPayment[]): number {
  return rows.reduce((acc, r) => acc + r.amount, 0);
}

/** Solde dû à date : seules les commandes non annulées qui doivent encore. */
export function balanceDue(rows: readonly Pick<B2bStatementOrder, 'order_status' | 'outstanding'>[]): number {
  return rows
    .filter((r) => isStatementOrder(r) && r.outstanding > 0)
    .reduce((acc, r) => acc + r.outstanding, 0);
}

interface RawOrder {
  invoice_id: string | null; order_number: string | null; invoice_number: string | null;
  invoice_date: string | null; b2b_delivered_at: string | null; order_status: string | null;
  invoice_total: number | string | null; amount_paid: number | string | null; outstanding: number | string | null;
}

function toOrder(r: RawOrder): B2bStatementOrder {
  return {
    invoice_id:       r.invoice_id ?? '',
    order_number:     r.order_number ?? '',
    invoice_number:   r.invoice_number,
    invoice_date:     r.invoice_date ?? '',
    b2b_delivered_at: r.b2b_delivered_at,
    order_status:     r.order_status ?? '',
    invoice_total:    Number(r.invoice_total ?? 0),
    amount_paid:      Number(r.amount_paid ?? 0),
    outstanding:      Number(r.outstanding ?? 0),
  };
}

export const B2B_STATEMENT_QUERY_KEY = ['b2b-statement'] as const;

/** Lecture complète du relevé — exportée pour tester les requêtes elles-mêmes. */
export async function fetchB2bStatement(customerId: string, period: StatementPeriod): Promise<B2bStatement> {
  const id = customerId;
  const { startTs, endTs } = statementBounds(period);

  const [cust, ord, pay, bal, adj, openInv, openPay, openAdj, voids, openVoids] = await Promise.all([
    supabase
      .from('customers')
      .select('id, name, b2b_company_name, b2b_tax_id, b2b_payment_terms_days, phone, email')
      .eq('id', id)
      // Un identifiant de client non-B2B dans l'URL rend « introuvable »,
      // jamais l'en-tête d'un client de caisse.
      .eq('customer_type', B2B_CUSTOMER_TYPE)
      .maybeSingle(),
    supabase
      .from('view_b2b_invoices')
      .select('invoice_id, order_number, invoice_number, invoice_date, b2b_delivered_at, order_status, invoice_total, amount_paid, outstanding')
      .eq('customer_id', id)
      .neq('order_status', VOIDED_STATUS)
      .gte('invoice_date', startTs)
      .lte('invoice_date', endTs)
      .order('invoice_date', { ascending: true })
      .order('invoice_id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    supabase
      .from('b2b_payments')
      .select('id, payment_number, paid_at, method, reference, amount, voided_at')
      .eq('customer_id', id)
      // Règlements annulés compris : le compte courant les garde à leur date et
      // les contre-passe à `voided_at` (revue 2026-12-16 I7).
      .gte('paid_at', startTs)
      .lte('paid_at', endTs)
      .order('paid_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    // Solde à date : toutes dates confondues, seulement ce qui reste dû.
    supabase
      .from('view_b2b_invoices')
      .select('order_status, outstanding')
      .eq('customer_id', id)
      .neq('order_status', VOIDED_STATUS)
      .gt('outstanding', 0)
      // Ordre déterministe : la troncature, si elle arrive, est toujours la même.
      .order('invoice_date', { ascending: true })
      .order('invoice_id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    // Ajustements de créance de la période (lecture b2b.read + session PIN).
    supabase
      .from('b2b_balance_adjustments')
      .select('id, created_at, delta, reason')
      .eq('customer_id', id)
      .gte('created_at', startTs)
      .lte('created_at', endTs)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    // Solde d'ouverture : tout ce qui précède le premier instant de la période.
    supabase
      .from('view_b2b_invoices')
      .select('invoice_total')
      .eq('customer_id', id)
      .neq('order_status', VOIDED_STATUS)
      .lt('invoice_date', startTs)
      .order('invoice_date', { ascending: true })
      .order('invoice_id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    // Tous les règlements antérieurs, annulés compris : chaque annulation
    // antérieure est rajoutée à part (lecture suivante), à sa propre date.
    supabase
      .from('b2b_payments')
      .select('amount')
      .eq('customer_id', id)
      .lt('paid_at', startTs)
      .order('paid_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    supabase
      .from('b2b_balance_adjustments')
      .select('delta')
      .eq('customer_id', id)
      .lt('created_at', startTs)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    // Annulations de règlement de la période, datées par `voided_at`.
    supabase
      .from('b2b_payments')
      .select('id, payment_number, voided_at, amount, void_reason')
      .eq('customer_id', id)
      .gte('voided_at', startTs)
      .lte('voided_at', endTs)
      .order('voided_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
    // Annulations antérieures à la période : elles rendent le dû à l'ouverture.
    supabase
      .from('b2b_payments')
      .select('amount, voided_at')
      .eq('customer_id', id)
      .lt('voided_at', startTs)
      .order('voided_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(B2B_STATEMENT_CAP + 1),
  ]);
  if (cust.error) throw cust.error;
  if (ord.error) throw ord.error;
  if (pay.error) throw pay.error;
  if (bal.error) throw bal.error;
  if (adj.error) throw adj.error;
  if (openInv.error) throw openInv.error;
  if (openPay.error) throw openPay.error;
  if (openAdj.error) throw openAdj.error;
  if (voids.error) throw voids.error;
  if (openVoids.error) throw openVoids.error;

  const ordRaw = (ord.data ?? []) as unknown as RawOrder[];
  const payRaw = (pay.data ?? []) as unknown as {
    id: string; payment_number: string; paid_at: string; method: string;
    reference: string | null; amount: number | string; voided_at: string | null;
  }[];
  const balRaw = (bal.data ?? []) as unknown as RawOrder[];

  const orders = sortStatementOrders(
    ordRaw.slice(0, B2B_STATEMENT_CAP).map(toOrder).filter(isStatementOrder),
  );
  const payRows = payRaw.slice(0, B2B_STATEMENT_CAP);
  // Section « Payments » : règlements en vigueur seulement.
  const payments = sortStatementPayments(payRows.filter((r) => r.voided_at === null).map((r) => ({
    id:             r.id,
    payment_number: r.payment_number,
    paid_at:        r.paid_at,
    method:         r.method,
    reference:      r.reference,
    amount:         Number(r.amount),
  })));
  // Compte courant : tous les règlements de la période, à leur date.
  const ledgerPayments = payRows.map((r) => ({
    id: r.id, payment_number: r.payment_number, paid_at: r.paid_at,
    amount: Number(r.amount), voided_at: r.voided_at,
  }));
  const voidRaw = (voids.data ?? []) as unknown as {
    id: string; payment_number: string; voided_at: string | null; amount: number | string; void_reason: string | null;
  }[];
  const voidLines: StatementMovementVoid[] = voidRaw.slice(0, B2B_STATEMENT_CAP).flatMap((r) => (
    r.voided_at === null ? [] : [{
      id: r.id, payment_number: r.payment_number, voided_at: r.voided_at,
      amount: Number(r.amount), void_reason: r.void_reason,
    }]));
  const voidsCapped = voidRaw.length > B2B_STATEMENT_CAP;

  const adjRaw = (adj.data ?? []) as unknown as {
    id: string; created_at: string; delta: number | string; reason: string | null;
  }[];
  const adjustments: B2bStatementAdjustment[] = adjRaw.slice(0, B2B_STATEMENT_CAP).map((r) => ({
    id: r.id, created_at: r.created_at, delta: Number(r.delta), reason: r.reason,
  }));
  const openInvRaw = (openInv.data ?? []) as unknown as { invoice_total: number | string | null }[];
  const openPayRaw = (openPay.data ?? []) as unknown as { amount: number | string | null }[];
  const openAdjRaw = (openAdj.data ?? []) as unknown as { delta: number | string | null }[];
  const openVoidRaw = (openVoids.data ?? []) as unknown as { amount: number | string | null }[];
  const openingCapped = openInvRaw.length > B2B_STATEMENT_CAP
    || openPayRaw.length > B2B_STATEMENT_CAP
    || openAdjRaw.length > B2B_STATEMENT_CAP
    || openVoidRaw.length > B2B_STATEMENT_CAP;
  const adjustmentsCapped = adjRaw.length > B2B_STATEMENT_CAP;
  const opening = openingCapped ? null : openingBalance(
    openInvRaw.map((r) => Number(r.invoice_total ?? 0)),
    openPayRaw.map((r) => Number(r.amount ?? 0)),
    openAdjRaw.map((r) => Number(r.delta ?? 0)),
    openVoidRaw.map((r) => Number(r.amount ?? 0)),
  );
  // Une section de la période tronquée rend aussi le solde courant faux.
  const ledgerOpening = ordRaw.length > B2B_STATEMENT_CAP || payRaw.length > B2B_STATEMENT_CAP
    || adjustmentsCapped || voidsCapped
    ? null : opening;
  const ledger = buildStatementLedger(ledgerOpening, orders, ledgerPayments, adjustments, voidLines);

  const balanceCapped = balRaw.length > B2B_STATEMENT_CAP;
  return {
    customer:      cust.data ?? null,
    orders,
    payments,
    adjustments,
    openingBalance: opening,
    ledger,
    closingBalance: closingBalance(ledgerOpening, ledger),
    orderTotals:   orderTotals(orders),
    paymentsTotal: paymentsTotal(payments),
    balanceDue:    balanceCapped ? null : balanceDue(balRaw.map(toOrder)),
    capped: {
      orders:   ordRaw.length > B2B_STATEMENT_CAP,
      payments: payRaw.length > B2B_STATEMENT_CAP,
      balance:  balanceCapped,
      adjustments: adjustmentsCapped,
      opening:  openingCapped,
      voids:    voidsCapped,
    },
  };
}

export function useB2bStatement(customerId: string | null, period: StatementPeriod) {
  return useQuery<B2bStatement>({
    queryKey: [...B2B_STATEMENT_QUERY_KEY, customerId, period.from, period.to],
    enabled: customerId !== null && customerId !== '',
    staleTime: 30_000,
    queryFn: () => fetchB2bStatement(customerId ?? '', period),
  });
}
