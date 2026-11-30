// Lot F6-07 (audit Finance 2026-11-30) — hiérarchie du plan comptable dérivée
// des codes : le schéma n'a pas de colonne parent. Seul un compte de
// REGROUPEMENT (non postable) porte des enfants (revue F6).

import { describe, expect, it } from 'vitest';
import { coaHierarchy } from '@/features/accounting/utils/coaHierarchy.js';

const GROUPS = new Set(['111', '21', '2100']);
const ROWS = ['1111', '1110', '11101', '111', '21', '2100', '21001', '210011', '1100']
  .map((code) => ({ id: code, code, is_postable: !GROUPS.has(code) }));

describe('coaHierarchy', () => {
  it('places an account under the longest group account that prefixes it', () => {
    const byCode = new Map(coaHierarchy(ROWS).map((n) => [n.row.code, n]));
    expect(byCode.get('1110')?.parentCode).toBe('111');
    expect(byCode.get('2100')?.parentCode).toBe('21');
    expect(byCode.get('21001')?.parentCode).toBe('2100');
    expect(byCode.get('21001')?.depth).toBe(2);
  });

  it('never nests a postable account under another postable account', () => {
    const byCode = new Map(coaHierarchy(ROWS).map((n) => [n.row.code, n]));
    // 11101 « Safe » et 1110 « Cash to deposit » sont deux caisses sœurs.
    expect(byCode.get('11101')?.parentCode).toBe('111');
    expect(byCode.get('11101')?.depth).toBe(1);
    // 210011 a pour préfixe postable 21001 : il remonte au regroupement 2100.
    expect(byCode.get('210011')?.parentCode).toBe('2100');
    // « 1100 » n'a aucun regroupement préfixe : racine.
    expect(byCode.get('1100')?.parentCode).toBeNull();
  });

  it('orders a group right before its children', () => {
    expect(coaHierarchy(ROWS).map((n) => n.row.code))
      .toEqual(['1100', '111', '1110', '11101', '1111', '21', '2100', '21001', '210011']);
  });
});
