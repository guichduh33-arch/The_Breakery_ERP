// Lot F1 (audit Finance du 2026-11-30) — une tranche invalide partait au
// serveur, et un chevauchement avec une tranche de même portée ne se voyait
// nulle part. La borne haute est exclusive : [min, max).

import { describe, it, expect } from 'vitest';
import { thresholdRangeCheck, thresholdSaveErrorMessage } from '../ThresholdFormDialog.js';

const GENERAL = { id: 't1', category_id: null, amount_min: 0, amount_max: 1_000_000 };
const CAT = { id: 't2', category_id: 'cat-1', amount_min: 0, amount_max: 500_000 };

describe('thresholdRangeCheck', () => {
  it('refuses a maximum that is not above the minimum', () => {
    expect(thresholdRangeCheck(500, 500, null, null, []).error).toMatch(/above the minimum/);
    expect(thresholdRangeCheck(900, 100, null, null, []).error).toMatch(/above the minimum/);
  });

  it('refuses a negative minimum', () => {
    expect(thresholdRangeCheck(-1, 100, null, null, []).error).toMatch(/zero or more/);
  });

  it('translates the server refusal', () => {
    expect(thresholdSaveErrorMessage('set_expense_threshold_v4: threshold_overlap — another row covers part of [0, 5) for this category'))
      .toMatch(/already covers part of this range/);
    expect(thresholdSaveErrorMessage('set_expense_threshold_v4: threshold_steps_required — only SUPER_ADMIN can save a bracket without approval steps'))
      .toMatch(/at least one approval step/);
    expect(thresholdSaveErrorMessage('other')).toBe('other');
  });

  // Le serveur refuse le chevauchement (`threshold_overlap`) : l'écran le dit avant.
  it('flags an overlap within the same rule only', () => {
    expect(thresholdRangeCheck(900_000, 2_000_000, null, null, [GENERAL, CAT]).overlap).toMatch(/cannot overlap/);
    expect(thresholdRangeCheck(900_000, 2_000_000, 'cat-2', null, [GENERAL, CAT]).overlap).toBeNull();
  });

  it('treats the upper bound as exclusive and ignores the bracket being edited', () => {
    expect(thresholdRangeCheck(1_000_000, 2_000_000, null, null, [GENERAL]).overlap).toBeNull();
    expect(thresholdRangeCheck(0, 800_000, null, 't1', [GENERAL]).overlap).toBeNull();
  });
});
