// apps/backoffice/src/features/btob/b2bOverdue.ts
//
// LA définition de « en retard » (overdue) pour tout le module B2B (lot D,
// 2026-12-16). Avant ce fichier, trois écrans disaient « Overdue » pour trois
// choses : la tuile de la page Payments comptait les factures de plus de 30 j
// d'ÂGE, le dashboard appelait « Overdue » la tranche 31-60 j d'âge, et la page
// Finance > AR Aging (get_ar_aging_v2) mesurait le RETARD après les conditions
// de paiement du client.
//
// La règle retenue est celle de Finance, pour que deux écrans ne puissent pas
// se contredire sur la même facture :
//
//   échéance   = jour métier (Asia/Makassar) de la facture + délai du client
//                (`customers.b2b_payment_terms_days`), 30 j quand il est vide ;
//   en retard  = il reste un montant dû ET aujourd'hui > échéance.
//
// Le jour d'échéance lui-même n'est donc pas en retard (même borne que
// `v_today <= issued_on + terms_days → 'current'` côté SQL).
//
// Population (revue 2026-12-16 M13) : comme get_ar_aging_v2, seules les
// factures au statut `b2b_pending` comptent. Une commande annulée ou close
// (ex. `completed`) n'est jamais en retard, même avec un reste dû affiché.
//
// Affichage : sans délai renseigné, l'échéance s'affiche « — » (demande du
// propriétaire) ; le retard, lui, applique quand même la règle des 30 j, comme
// Finance. Les deux fonctions sont séparées pour que ce choix reste visible.

import { toLocalDayStartUTC } from '@breakery/domain';
import { businessDateIso, todayIsoDate } from '@breakery/utils';

/** Seul statut que get_ar_aging_v2 retient comme créance ouverte. */
export const B2B_OVERDUE_ORDER_STATUS = 'b2b_pending';

/** Délai appliqué au calcul du retard quand le client n'en a aucun. */
export const B2B_DEFAULT_TERMS_DAYS = 30;

/** Ajoute `days` jours calendaires à une date `YYYY-MM-DD` (arithmétique UTC, sans fuseau). */
export function addIsoDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Délai effectif pour le calcul du retard : le délai du client, sinon 30 j. */
export function effectiveTermsDays(termsDays: number | null | undefined): number {
  return typeof termsDays === 'number' && Number.isFinite(termsDays) && termsDays >= 0
    ? Math.trunc(termsDays)
    : B2B_DEFAULT_TERMS_DAYS;
}

/**
 * Échéance À AFFICHER : jour de facture + délai du client. `null` (affiché
 * « — ») quand le client n'a pas de délai ou que la date manque.
 */
export function b2bDisplayDueDate(
  invoiceDate: string | null | undefined,
  termsDays: number | null | undefined,
): string | null {
  if (invoiceDate === null || invoiceDate === undefined || invoiceDate === '') return null;
  if (typeof termsDays !== 'number' || !Number.isFinite(termsDays) || termsDays < 0) return null;
  return addIsoDays(businessDateIso(invoiceDate), Math.trunc(termsDays));
}

/** Échéance utilisée pour le RETARD : délai du client, ou 30 j par défaut. */
export function b2bOverdueDueDate(invoiceDate: string, termsDays: number | null | undefined): string {
  return addIsoDays(businessDateIso(invoiceDate), effectiveTermsDays(termsDays));
}

/**
 * La facture est-elle en retard ? Il faut un reste dû strictement positif et
 * que le jour métier courant soit APRÈS l'échéance.
 */
export interface B2bOverdueInvoice {
  invoice_date: string | null | undefined;
  outstanding: number | string | null | undefined;
  /** Statut de la commande ; absent = non vérifié par l'appelant. */
  order_status?: string | null | undefined;
}

export function isB2bInvoiceOverdue(
  invoice: B2bOverdueInvoice,
  termsDays: number | null | undefined,
  today: string = todayIsoDate(),
): boolean {
  if (invoice.invoice_date === null || invoice.invoice_date === undefined || invoice.invoice_date === '') return false;
  if (invoice.order_status !== undefined && invoice.order_status !== B2B_OVERDUE_ORDER_STATUS) return false;
  if (!(Number(invoice.outstanding) > 0)) return false;
  return today > b2bOverdueDueDate(invoice.invoice_date, termsDays);
}

/** Nombre de jours de retard (0 si la facture n'est pas en retard). */
export function b2bDaysLate(
  invoice: B2bOverdueInvoice,
  termsDays: number | null | undefined,
  today: string = todayIsoDate(),
): number {
  if (!isB2bInvoiceOverdue(invoice, termsDays, today)) return 0;
  const due = b2bOverdueDueDate(invoice.invoice_date ?? '', termsDays);
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000);
}

export interface B2bCustomerTerms {
  id: string;
  b2b_payment_terms_days?: number | null;
}

/**
 * Le MÊME prédicat traduit en filtre PostgREST pour `view_b2b_invoices`, afin
 * que le filtre et le compteur « Overdue » soient comptés par le serveur.
 *
 * Les clients sont groupés par délai effectif. Pour un délai `t`, une facture
 * est en retard si son jour métier < aujourd'hui − t, c'est-à-dire si son
 * instant `invoice_date` précède minuit (heure métier) de ce jour-là. Le reste
 * dû > 0 et le statut `b2b_pending` sont posés à part par l'appelant
 * (`.gt('outstanding', 0).eq('order_status', B2B_OVERDUE_ORDER_STATUS)`).
 *
 * Rend `null` quand aucun client n'est connu : aucun filtre ne doit alors
 * laisser croire qu'il n'existe aucun retard.
 */
export function b2bOverdueOrFilter(
  customers: readonly B2bCustomerTerms[],
  today: string = todayIsoDate(),
): string | null {
  const groups = new Map<number, string[]>();
  for (const c of customers) {
    // Un identifiant mal formé casserait la chaîne de filtre : on ne garde que des UUID.
    if (!/^[0-9a-f-]{36}$/i.test(c.id)) continue;
    const t = effectiveTermsDays(c.b2b_payment_terms_days);
    const list = groups.get(t) ?? [];
    list.push(c.id);
    groups.set(t, list);
  }
  if (groups.size === 0) return null;
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([t, ids]) => {
      const cutoff = toLocalDayStartUTC(addIsoDays(today, -t)).toISOString();
      return `and(customer_id.in.(${ids.join(',')}),invoice_date.lt."${cutoff}")`;
    })
    .join(',');
}
