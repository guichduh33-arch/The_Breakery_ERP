// apps/backoffice/src/features/accounting/__tests__/resolveJeSourceEntity.test.ts
//
// Session 59 / Task 6a, étendu au lot F2 (audit Finance, 2026-11-30) — de
// l'écriture à sa pièce. Le test d'exhaustivité est le filet du lot : chaque
// valeur de `journal_entries_reference_type_check` a une règle, et une règle
// sans cible porte sa raison.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  JE_REFERENCE_TYPES,
  JE_SOURCE_RULES,
  jeSourceRule,
  resolveJeSourceEntity,
} from '../utils/resolveJeSourceEntity.js';
import { buildDrilldownUrl } from '@/features/reports/utils/buildDrilldownUrl.js';

const REPO = join(__dirname, '..', '..', '..', '..', '..', '..');

/** Valeurs de la DERNIÈRE migration qui (re)pose la contrainte — la source de vérité. */
function checkValuesFromMigrations(): string[] {
  const dir = join(REPO, 'supabase', 'migrations');
  const files = readdirSync(dir).filter((n) => n.endsWith('.sql')).sort();
  // Le corps va jusqu'à la fin de l'ARRAY[...] de la contrainte.
  const ADD = /ADD CONSTRAINT journal_entries_reference_type_check CHECK \(([\s\S]*?)\]/;
  for (const name of files.reverse()) {
    const m = ADD.exec(readFileSync(join(dir, name), 'utf8'));
    if (m) return [...m[1]!.matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]!);
  }
  return [];
}

describe('resolveJeSourceEntity', () => {
  // Le filet réel : une migration qui ajoute une valeur à la contrainte fait
  // tomber ce test tant que la table des règles ne la couvre pas.
  it('JE_REFERENCE_TYPES equals the CHECK values of the latest migration', () => {
    const fromDb = checkValuesFromMigrations();
    expect(fromDb.length).toBeGreaterThan(0);
    expect([...JE_REFERENCE_TYPES].sort()).toEqual([...new Set(fromDb)].sort());
  });

  it('every reference_type of the CHECK constraint has a rule, and every refusal says why', () => {
    // Liste figée de la contrainte relue le 2026-11-30 — 33 valeurs ;
    // `payroll_deduction` ajoutée le 2026-12-09 (ADR-066) — 34 ;
    // `b2b_payment_void` le 2026-12-16 (void_b2b_payment_v1) — 35.
    expect(JE_REFERENCE_TYPES).toHaveLength(35);
    for (const rt of JE_REFERENCE_TYPES) {
      const rule = JE_SOURCE_RULES[rt];
      expect(rule, rt).toBeDefined();
      if (rule.kind === 'none') expect(rule.reason.length, rt).toBeGreaterThan(10);
      else expect(buildDrilldownUrl(rule.entity, 'x-1'), rt).not.toBeNull();
    }
  });

  it('payroll_deduction reads its customer through payroll_deductions (ADR-066)', () => {
    expect(jeSourceRule('payroll_deduction')).toEqual({
      kind: 'lookup', entity: 'customer', via: { table: 'payroll_deductions', column: 'customer_id' },
    });
    // Une règle lookup n'a pas de cible synchrone : la liste rend le libellé en texte.
    expect(resolveJeSourceEntity('payroll_deduction', 'd-1')).toBeNull();
  });

  it('sale / sale_void / void / pos_outstanding → order detail URL', () => {
    for (const rt of ['sale', 'sale_void', 'void', 'pos_outstanding']) {
      const target = resolveJeSourceEntity(rt, 'o-1');
      expect(target).toEqual({ entity: 'order', id: 'o-1' });
      expect(buildDrilldownUrl(target!.entity, target!.id)).toBe('/backoffice/orders/o-1');
    }
  });

  it('expense / expense_payment → expense detail URL', () => {
    for (const rt of ['expense', 'expense_payment']) {
      const target = resolveJeSourceEntity(rt, 'e-1');
      expect(buildDrilldownUrl(target!.entity, target!.id)).toBe('/backoffice/expenses/e-1');
    }
  });

  it('b2b_order / b2b_order_cancel → the B2B order page (reference_id = orders.id)', () => {
    for (const rt of ['b2b_order', 'b2b_order_cancel']) {
      const target = resolveJeSourceEntity(rt, 'b-1');
      expect(buildDrilldownUrl(target!.entity, target!.id)).toBe('/backoffice/b2b/orders/b-1');
    }
  });

  it('b2b_payment / b2b_adjustment carry no reference → the invoices tab', () => {
    for (const rt of ['b2b_payment', 'b2b_adjustment']) {
      const target = resolveJeSourceEntity(rt, null);
      expect(buildDrilldownUrl(target!.entity, target!.id)).toBe('/backoffice/b2b/payments?tab=invoices');
    }
  });

  it('fixed asset entries → the asset page', () => {
    for (const rt of ['fixed_asset_depreciation', 'fixed_asset_disposal']) {
      const target = resolveJeSourceEntity(rt, 'fa-1');
      expect(buildDrilldownUrl(target!.entity, target!.id)).toBe('/backoffice/accounting/fixed-assets/fa-1');
    }
  });

  it('cash_movement → Treasury URL', () => {
    const target = resolveJeSourceEntity('cash_movement', 'cm-1');
    expect(buildDrilldownUrl(target!.entity, target!.id)).toBe('/backoffice/accounting/cash');
  });

  it('lookup rules give no synchronous target — the id is NOT the document id', () => {
    // sale_refund : reference_id = refunds.id. Le mapper vers /orders/<id>
    // donnerait une 404 (revue I-1, session 59).
    expect(jeSourceRule('sale_refund')).toEqual({
      kind: 'lookup', entity: 'order', via: { table: 'refunds', column: 'order_id' },
    });
    for (const rt of ['sale_refund', 'purchase', 'purchase_return', 'purchase_payment', 'store_credit_grant']) {
      expect(resolveJeSourceEntity(rt, 'x'), rt).toBeNull();
    }
  });

  it('refused types and unknown or null types → null', () => {
    for (const rt of ['manual', 'year_close', 'shift_close', 'stock_movement', 'production', 'refund', 'not_a_type']) {
      expect(resolveJeSourceEntity(rt, 'x'), rt).toBeNull();
    }
    expect(resolveJeSourceEntity(null, null)).toBeNull();
  });

  it('missing reference_id on an id-based entity yields an empty id, buildDrilldownUrl returns null', () => {
    const target = resolveJeSourceEntity('sale', null);
    expect(target).toEqual({ entity: 'order', id: '' });
    expect(buildDrilldownUrl(target!.entity, target!.id)).toBeNull();
  });
});
