// apps/backoffice/src/features/products/displaySettings.ts
//
// ADR-058, lot L3 — réglages de vitrine d'un produit (spécification 058x,
// section 2) : règle de fin de journée, durée maximale, alimentation et place
// au comptage du soir.
//
// Les VALEURS viennent des enums Postgres via les types générés : aucun
// littéral n'est inventé ici. Chaque `Record<Enum, string>` casse le typecheck
// si une valeur est ajoutée ou retirée côté base (même garde que
// `wasteReasons.ts`), et les options des menus en dérivent.

import type { Database } from '@breakery/supabase';

type Enums = Database['public']['Enums'];
export type DisplayDayEndRule = Enums['display_day_end_rule'];
export type DisplayFeed = Enums['display_feed'];
export type DisplayCountMode = Enums['display_count_mode'];

export interface ProductDisplaySettings {
  day_end_rule: DisplayDayEndRule;
  /** NULL = aucune durée maximale. */
  max_age_hours: number | null;
  feed: DisplayFeed;
  count_mode: DisplayCountMode;
}

export const DAY_END_RULE_LABELS: Record<DisplayDayEndRule, string> = {
  keep:            'Keep on display',
  discard:         'Discard at day end',
  freeze:          'Put in the freezer',
  delight_reserve: 'Morning Delight reserve',
};

/**
 * Ce que la règle fait au reste compté le soir (spécification 058x, 6.4).
 * Depuis l'ADR-068, `discard` ne déclare plus de perte automatique : l'équipe
 * déclare ce qu'elle jette. Seule la réserve Delight expire automatiquement.
 */
export const DAY_END_RULE_HINTS: Record<DisplayDayEndRule, string> = {
  keep:            'The remainder stays on display for the next day.',
  discard:         'The remainder is thrown away at day end. Staff declare it as a loss.',
  freeze:          'The whole remainder goes to the freezer. It is not a loss.',
  delight_reserve: 'The whole remainder moves to the next day’s Morning Delight reserve. What is not sold the next day is declared as a loss automatically.',
};

export const DISPLAY_FEED_LABELS: Record<DisplayFeed, string> = {
  production: 'Recorded production',
  manual:     'Manual restock at the POS',
};

export const COUNT_MODE_LABELS: Record<DisplayCountMode, string> = {
  required: 'Required',
  optional: 'Optional (can be skipped)',
  excluded: 'Not counted',
};

export const DAY_END_RULE_OPTIONS = Object.keys(DAY_END_RULE_LABELS) as DisplayDayEndRule[];
export const DISPLAY_FEED_OPTIONS = Object.keys(DISPLAY_FEED_LABELS) as DisplayFeed[];
export const COUNT_MODE_OPTIONS = Object.keys(COUNT_MODE_LABELS) as DisplayCountMode[];

export function isDayEndRule(value: unknown): value is DisplayDayEndRule {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DAY_END_RULE_LABELS, value);
}
export function isDisplayFeed(value: unknown): value is DisplayFeed {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DISPLAY_FEED_LABELS, value);
}
export function isCountMode(value: unknown): value is DisplayCountMode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COUNT_MODE_LABELS, value);
}

/** Libellé d'une règle saisie au comptage ; NULL = comptage ancien, sans règle. */
export function dayEndRuleLabel(rule: string | null | undefined): string {
  if (rule === null || rule === undefined) return 'No rule (legacy count)';
  return isDayEndRule(rule) ? DAY_END_RULE_LABELS[rule] : rule;
}

/**
 * Durée maximale saisie : vide = aucune ; sinon un entier strictement positif.
 * `undefined` signale une saisie invalide (le serveur la refuserait aussi,
 * `invalid_display_max_age`).
 */
export function parseMaxAgeHours(input: string): number | null | undefined {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  // Borne haute = `integer` Postgres ; le serveur n'en impose pas d'autre.
  if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) return undefined;
  return n;
}
