// apps/backoffice/src/features/accounting/utils/financeOverview.ts
//
// Lot F5 (audit Finance du 2026-11-30) — le hub Finance devient un tableau de
// bord : « combien j'ai, combien on me doit, combien je dois, combien je
// gagne, ce que je déclare ». Fonctions PURES, testées seules.
//
// Règle du lot : une tuile affiche le chiffre de SA page, pas un chiffre
// voisin. Elle lit donc le même hook avec les mêmes arguments, et son lien
// ouvre la page sur la même période (`?start=&end=`) ou le même filtre
// (`?status=`). Le chiffre lu sur la tuile est celui qu'on retrouve en cliquant.

import { monthStartIsoDate, todayIsoDate } from '@breakery/utils';
import type { FiscalPeriodRow } from '../hooks/useFiscalPeriods.js';

/** Période des tuiles de résultat : le mois en cours, jour métier inclus. */
export function overviewPeriod(): { start: string; end: string } {
  return { start: monthStartIsoDate(), end: todayIsoDate() };
}

/** Mois et année d'une date ISO — même lecture que la page PB1. */
export function monthOf(iso: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (m === null) throw new Error(`Not an ISO date: ${iso}`);
  return { year: Number(m[1]), month: Number(m[2]) };
}

/** Chemin + paramètres d'URL, sans paramètre vide. */
export function withQuery(path: string, params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, v);
  const s = q.toString();
  return s === '' ? path : `${path}?${s}`;
}

/** Dernière période close ou verrouillée (la plus récente par début). */
export function lastClosedPeriod(rows: readonly FiscalPeriodRow[]): FiscalPeriodRow | null {
  let best: FiscalPeriodRow | null = null;
  for (const r of rows) {
    if (r.status !== 'closed' && r.status !== 'locked') continue;
    if (best === null || r.period_start > best.period_start) best = r;
  }
  return best;
}

/** « Oct 2026 » pour une période mensuelle. */
export function periodMonthLabel(iso: string): string {
  const { year, month } = monthOf(iso);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[month - 1] ?? String(month)} ${String(year)}`;
}

/**
 * Les compteurs de la liste des dépenses, SANS filtre : mêmes arguments que la
 * page ouverte sans filtre (catégorie et moyen « all »), donc même cache.
 */
export const EXPENSE_COUNTERS_UNFILTERED = { categoryId: 'all', paymentMethod: 'all' } as const;

/** Z-reports encore en brouillon, sur les rapports lus par la page. */
export function draftZReports(rows: readonly { status: string }[]): number {
  return rows.filter((r) => r.status === 'draft').length;
}

/**
 * Phrase de la file des Z-reports. Sur une lecture plafonnée (`loaded` <
 * `total`), on ne peut ni dire « tout est signé » ni donner un compte exact.
 */
export function zReportsQueueText(drafts: number, loaded: number, total: number): string {
  const capped = total > loaded;
  if (drafts === 0) return capped ? `None to sign in the ${String(loaded)} most recent` : 'All reports signed';
  return capped ? `At least ${String(drafts)} to sign` : `${String(drafts)} to sign`;
}

/**
 * Relevé bancaire le plus récent par fin de période. La liste de la page est
 * triée par identifiant (uuid), donc sans ordre chronologique.
 */
export function latestStatement<T extends { period_end: string }>(items: readonly T[]): T | null {
  let best: T | null = null;
  for (const it of items) if (best === null || it.period_end > best.period_end) best = it;
  return best;
}
