// apps/backoffice/src/features/controls/__tests__/controls-contract.test.ts
//
// ADR-060 — le rétrécissement du `Json` des RPC de contrôle et le rangement
// des alertes en sections. Une alerte mal formée est écartée et comptée, sans
// éteindre la page.
import { describe, expect, it } from 'vitest';
import {
  buildSections,
  controlsErrorText,
  isIsoDay,
  parseDailyPayload,
  parseFinding,
  parseWeeklyPayload,
  shiftIsoDay,
  type Finding,
} from '../controlsContract.js';

const base = { kind: 'k', subject: 's', detail: 'd', amount: null, explanation: null };

function f(over: Partial<Finding> & Pick<Finding, 'ctl' | 'sev' | 'key'>): Finding {
  return { ...base, ...over };
}

describe('parseFinding', () => {
  it('accepts a well-formed finding and coerces a numeric string amount', () => {
    expect(parseFinding({ ctl: 'Q3', sev: 'red', kind: 'void', subject: 'A', detail: 'B', amount: '125000', key: 'Q3:void:A', explanation: null }))
      .toEqual({ ctl: 'Q3', sev: 'red', kind: 'void', subject: 'A', detail: 'B', amount: 125000, key: 'Q3:void:A', explanation: null });
  });

  it('keeps a well-formed explanation', () => {
    const ex = { id: 'e1', note: 'ok', permanent: true, by: null, at: '2026-12-07T10:00:00+08:00' };
    expect(parseFinding({ ctl: 'H2', sev: 'info', key: 'H2:x:y', explanation: ex })?.explanation).toEqual(ex);
  });

  it.each([
    ['unknown control', { ctl: 'Q1', sev: 'red', key: 'k' }],
    ['unknown severity', { ctl: 'Q2', sev: 'yellow', key: 'k' }],
    ['missing key', { ctl: 'Q2', sev: 'red' }],
    ['non-numeric amount', { ctl: 'Q2', sev: 'red', key: 'k', amount: 'abc' }],
    ['broken explanation', { ctl: 'Q2', sev: 'red', key: 'k', explanation: { id: 'x' } }],
    ['not an object', 'Q2'],
  ])('rejects %s', (_label, raw) => {
    expect(parseFinding(raw)).toBeNull();
  });
});

describe('payload parsing', () => {
  it('parses the daily envelope and counts rejected rows', () => {
    const r = parseDailyPayload({ day: '2026-12-07', findings: [{ ctl: 'Q2', sev: 'red', key: 'a' }, { bad: true }] });
    expect(r.day).toBe('2026-12-07');
    expect(r.findings).toHaveLength(1);
    expect(r.rejected).toBe(1);
  });

  it('uses period_end as the explanation day of the weekly view', () => {
    const r = parseWeeklyPayload({ period_start: '2026-12-01', period_end: '2026-12-07', findings: [] });
    expect(r).toMatchObject({ day: '2026-12-07', periodStart: '2026-12-01', periodEnd: '2026-12-07', rejected: 0 });
  });

  it('throws on a malformed envelope', () => {
    expect(() => parseDailyPayload(null)).toThrow();
    expect(() => parseDailyPayload({ day: 'yesterday' })).toThrow();
    expect(() => parseWeeklyPayload({ period_start: '2026-12-01' })).toThrow();
  });
});

describe('buildSections', () => {
  it('orders sections, hides empty ones, and groups by control in arrival order', () => {
    const sections = buildSections([
      f({ ctl: 'Q3', sev: 'red', key: '1' }),
      f({ ctl: 'Q8', sev: 'red', key: '2' }),
      f({ ctl: 'Q3', sev: 'red', key: '3' }),
      f({ ctl: 'Q2', sev: 'info', key: '4' }),
      f({ ctl: 'Q5', sev: 'red', key: '5', explanation: { id: 'e', note: 'n', permanent: false, by: 'Mamat', at: '2026-12-07T00:00:00Z' } }),
    ]);
    expect(sections.map((s) => [s.id, s.title, s.count])).toEqual([
      ['review', 'Review today', 3],
      ['owner', 'Owner actions', 1],
      ['explained', 'Already explained', 1],
    ]);
    expect(sections[0]!.groups.map((g) => [g.ctl, g.label, g.findings.map((x) => x.key)])).toEqual([
      ['Q3', 'Register transactions', ['1', '3']],
      ['Q8', 'Cash and safe', ['2']],
    ]);
  });

  it('returns nothing for no findings', () => {
    expect(buildSections([])).toEqual([]);
  });
});

describe('dates and errors', () => {
  it('shifts calendar days across month and year boundaries', () => {
    expect(shiftIsoDay('2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftIsoDay('2027-01-01', -1)).toBe('2026-12-31');
    expect(isIsoDay('2026-12-07')).toBe(true);
    expect(isIsoDay('2026-13-45')).toBe(false);
    expect(isIsoDay(null)).toBe(false);
  });

  it('maps server error tokens to English sentences, never to a raw token', () => {
    expect(controlsErrorText({ code: 'P0003', message: 'super_admin_only' })).toBe('Only the owner can use the controls page.');
    expect(controlsErrorText({ code: 'P0001', message: 'note_too_long' })).toBe('The note is limited to 500 characters.');
    expect(controlsErrorText({ code: 'P0001', message: 'note_required' })).toBe('Write a note before saving.');
    expect(controlsErrorText(new Error('boom'), 'Fallback.')).toBe('Fallback.');
  });
});
