import { describe, expect, it } from 'vitest';
import { previousPeriod, formatDelta, samePeriodLastYear } from '../period.js';

describe('previousPeriod', () => {
  it('shifts a calendar month back', () => {
    expect(previousPeriod('2026-05-01', '2026-05-31'))
      .toEqual({ start: '2026-04-01', end: '2026-04-30' });
  });

  it('shifts a 7-day window back by 7 days', () => {
    expect(previousPeriod('2026-05-15', '2026-05-21'))
      .toEqual({ start: '2026-05-08', end: '2026-05-14' });
  });

  it('handles year crossing', () => {
    expect(previousPeriod('2026-01-01', '2026-01-31'))
      .toEqual({ start: '2025-12-01', end: '2025-12-31' });
  });

  it('handles same-day range (1-day period)', () => {
    expect(previousPeriod('2026-05-24', '2026-05-24'))
      .toEqual({ start: '2026-05-23', end: '2026-05-23' });
  });

  it('falls back to n-day shift when calendar-month not aligned', () => {
    expect(previousPeriod('2026-05-10', '2026-05-21'))
      .toEqual({ start: '2026-04-28', end: '2026-05-09' });
  });
});

describe('formatDelta', () => {
  it('returns abs + pct + sign for normal case', () => {
    expect(formatDelta(120, 100)).toEqual({ abs: 20, pct: 0.20, sign: 1 });
  });

  it('returns negative sign when current < previous', () => {
    expect(formatDelta(80, 100)).toEqual({ abs: -20, pct: -0.20, sign: -1 });
  });

  it('returns null pct when previous is zero', () => {
    expect(formatDelta(50, 0)).toEqual({ abs: 50, pct: null, sign: 1 });
  });

  it('returns sign=0 when both zero', () => {
    expect(formatDelta(0, 0)).toEqual({ abs: 0, pct: null, sign: 0 });
  });

  // Lot F — un ratio contre une base NÉGATIVE est un non-sens signé : le signe
  // du dénominateur inverse la lecture. Une perte qui se réduit de moitié
  // sortait « −50 % » (rouge, « ça empire ») ; un passage de la perte au profit
  // sortait un pourcentage qu'aucune phrase ne décrit.
  it('returns null pct when previous is negative — a signed ratio has no meaning there', () => {
    expect(formatDelta(-50, -100)).toEqual({ abs: 50, pct: null, sign: 1 });
    expect(formatDelta(50, -100)).toEqual({ abs: 150, pct: null, sign: 1 });
    expect(formatDelta(-150, -100)).toEqual({ abs: -50, pct: null, sign: -1 });
  });

  // …mais l'écart en VALEUR reste servi : c'est lui qui porte la comparaison
  // quand le ratio se tait.
  it('keeps abs and sign meaningful on a negative base', () => {
    expect(formatDelta(-50, -100).abs).toBe(50);
    expect(formatDelta(-50, -100).sign).toBe(1);
  });
});

// Lot F6-08 (audit Finance 2026-11-30) — comparaison « même période N-1 ».
describe('samePeriodLastYear', () => {
  it('shifts a window back one year, day for day', () => {
    expect(samePeriodLastYear('2026-11-03', '2026-11-30'))
      .toEqual({ start: '2025-11-03', end: '2025-11-30' });
  });

  it('keeps a full month a full month, February included', () => {
    expect(samePeriodLastYear('2025-02-01', '2025-02-28'))
      .toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(samePeriodLastYear('2024-02-01', '2024-02-29'))
      .toEqual({ start: '2023-02-01', end: '2023-02-28' });
  });

  it('lands a 29 February on the 28th', () => {
    expect(samePeriodLastYear('2024-02-29', '2024-02-29'))
      .toEqual({ start: '2023-02-28', end: '2023-02-28' });
  });
});
