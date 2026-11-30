// packages/domain/src/reports/period.ts
//
// S29 Wave 2.2 — previousPeriod : calcule la fenêtre symétrique précédente
// pour le comparison toggle sur reports. Calendar-aware pour mois pleins,
// n-day shift sinon.

function parseDate(s: string): Date {
  return new Date(s + 'T00:00:00Z');
}

function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function isFirstOfMonth(d: Date): boolean {
  return d.getUTCDate() === 1;
}

function isLastOfMonth(d: Date): boolean {
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  return next.getUTCMonth() !== d.getUTCMonth();
}

export function previousPeriod(start: string, end: string): { start: string; end: string } {
  const startDate = parseDate(start);
  const endDate   = parseDate(end);

  if (isFirstOfMonth(startDate) && isLastOfMonth(endDate)
      && startDate.getUTCFullYear() === endDate.getUTCFullYear()
      && startDate.getUTCMonth() === endDate.getUTCMonth()) {
    const prevMonthStart = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() - 1, 1));
    const prevMonthEnd   = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 0));
    return { start: toIso(prevMonthStart), end: toIso(prevMonthEnd) };
  }

  const dayMs = 86_400_000;
  const lengthDays = Math.round((endDate.getTime() - startDate.getTime()) / dayMs) + 1;
  const prevEnd   = new Date(startDate.getTime() - dayMs);
  const prevStart = new Date(prevEnd.getTime() - (lengthDays - 1) * dayMs);
  return { start: toIso(prevStart), end: toIso(prevEnd) };
}

/**
 * Lot F6-08 (audit Finance 2026-11-30) — même période, un an plus tôt.
 * Un 29 février sans équivalent tombe au 28 ; un mois plein reste un mois
 * plein (mars 2026 → mars 2025, fin de mois recalculée).
 */
export function samePeriodLastYear(start: string, end: string): { start: string; end: string } {
  const shift = (iso: string): string => {
    const d = parseDate(iso);
    const y = d.getUTCFullYear() - 1;
    const m = d.getUTCMonth();
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return toIso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay))));
  };
  const s = parseDate(start);
  const e = parseDate(end);
  if (isFirstOfMonth(s) && isLastOfMonth(e)) {
    const ey = e.getUTCFullYear() - 1;
    return { start: shift(start), end: toIso(new Date(Date.UTC(ey, e.getUTCMonth() + 1, 0))) };
  }
  return { start: shift(start), end: shift(end) };
}

export interface Delta { abs: number; pct: number | null; sign: 1 | -1 | 0 }

/**
 * Écart absolu, écart relatif et sens du mouvement.
 *
 * Lot F (campagne Reports 2026-08-15) — la garde du ratio passe de
 * `previous === 0` à `previous <= 0`. Un pourcentage de variation contre une
 * base NÉGATIVE est un non-sens signé : de −100 à −50, `abs / previous` rend
 * `-0.5`, soit « −50 % » affiché en rouge, alors que la grandeur s'est
 * AMÉLIORÉE ; le signe du dénominateur inverse silencieusement la lecture. Base
 * nulle ou négative → `pct: null`, que les consommateurs rendent en tiret.
 *
 * `abs` et `sign` restent définis dans tous les cas : la variation en VALEUR a
 * un sens sur toute la droite réelle, c'est le RATIO qui n'en a pas.
 */
export function formatDelta(current: number, previous: number): Delta {
  const abs = current - previous;
  const sign: 1 | -1 | 0 = abs > 0 ? 1 : abs < 0 ? -1 : 0;
  const pct = previous <= 0 ? null : abs / previous;
  return { abs, pct, sign };
}
