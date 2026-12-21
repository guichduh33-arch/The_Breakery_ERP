import { describe, expect, it } from 'vitest';
import { buildCsv, csvIdr, type CsvColumn } from '../csv.js';

interface Row { name: string; amount: number; date: string }

describe('buildCsv', () => {
  it('builds header + rows with comma delimiter and BOM by default', () => {
    const cols: CsvColumn<Row>[] = [
      { header: 'Name',   accessor: (r) => r.name },
      { header: 'Amount', accessor: (r) => r.amount, format: 'number' },
    ];
    const csv = buildCsv([{ name: 'A', amount: 10, date: '' }], cols);
    expect(csv.charCodeAt(0)).toBe(0xFEFF); // BOM
    expect(csv).toContain('Name,Amount\r\n');
    expect(csv).toContain('A,10\r\n');
  });

  it('escapes cells containing comma/quote/newline per RFC 4180', () => {
    const cols: CsvColumn<{ v: string }>[] = [{ header: 'V', accessor: (r) => r.v }];
    const csv = buildCsv(
      [{ v: 'has,comma' }, { v: 'has"quote' }, { v: 'has\nnewline' }],
      cols, { bom: false }
    );
    expect(csv).toContain('"has,comma"');
    expect(csv).toContain('"has""quote"');
    expect(csv).toContain('"has\nnewline"');
  });

  it('formats idr-round100 as a raw integer rounded to 100', () => {
    const cols: CsvColumn<{ v: number }>[] = [
      { header: 'V', accessor: (r) => r.v, format: 'idr-round100' },
    ];
    const csv = buildCsv([{ v: 1500099 }], cols, { bom: false });
    // 1500099 / 100 = 15000.99 → round = 15001 → *100 = 1500100
    expect(csv).toBe('V\r\n1500100\r\n');
  });

  it('formats idr as a raw integer: no thousands separator, no symbol', () => {
    const cols: CsvColumn<{ v: number }>[] = [
      { header: 'V', accessor: (r) => r.v, format: 'idr' },
    ];
    const csv = buildCsv([{ v: 1500099 }, { v: 12500 }, { v: -25000 }, { v: 999 }], cols, { bom: false });
    expect(csv).toBe('V\r\n1500099\r\n12500\r\n-25000\r\n999\r\n');
  });

  // Régression : en id-ID, « 12.500 » se lisait 12,5 dans un tableur réglé en
  // anglais ou en français (montant divisé par 1 000) et « 1.500.099 » restait
  // du texte. Le même fichier mêlait les deux selon la taille du montant.
  it('never lets a locale thousands separator into an idr cell, whatever the locale option', () => {
    const cols: CsvColumn<{ v: number }>[] = [
      { header: 'V', accessor: (r) => r.v, format: 'idr' },
    ];
    for (const locale of ['id-ID', 'en-US', 'fr-FR', 'de-DE']) {
      const csv = buildCsv([{ v: 12500 }, { v: 1500099 }], cols, { bom: false, locale });
      expect(csv).toBe('V\r\n12500\r\n1500099\r\n');
    }
  });

  it('rounds fractional idr to the nearest rupiah, accepts numeric strings, keeps blanks blank', () => {
    const cols: CsvColumn<{ v: number | string | null }>[] = [
      { header: 'V', accessor: (r) => r.v, format: 'idr' },
    ];
    const csv = buildCsv([{ v: 45454.55 }, { v: '27272.7272' }, { v: null }, { v: -0.4 }, { v: 'abc' }], cols, { bom: false });
    expect(csv).toBe('V\r\n45455\r\n27273\r\n\r\n0\r\n\r\n');
  });

  it('csvIdr is the same rule for hand-built CSV rows', () => {
    expect(csvIdr(1500099)).toBe('1500099');
    expect(csvIdr(12500.5)).toBe('12501');
    expect(csvIdr('8000')).toBe('8000');
    expect(csvIdr(null)).toBe('');
    expect(csvIdr(undefined)).toBe('');
    expect(csvIdr(Number.NaN)).toBe('');
    expect(csvIdr(-0.2)).toBe('0');
  });

  it('uses semicolon delimiter when configured', () => {
    const cols: CsvColumn<{ a: string; b: string }>[] = [
      { header: 'A', accessor: (r) => r.a },
      { header: 'B', accessor: (r) => r.b },
    ];
    const csv = buildCsv([{ a: '1', b: '2' }], cols, { bom: false, delimiter: ';' });
    expect(csv).toContain('A;B');
    expect(csv).toContain('1;2');
  });

  it('handles null/undefined cells as empty string', () => {
    const cols: CsvColumn<{ v: number | null }>[] = [
      { header: 'V', accessor: (r) => r.v },
    ];
    const csv = buildCsv([{ v: null }, { v: 5 }], cols, { bom: false });
    expect(csv).toContain('V\r\n\r\n5\r\n');
  });

  it('formats percent (2 decimals + %)', () => {
    const cols: CsvColumn<{ p: number }>[] = [
      { header: 'P', accessor: (r) => r.p, format: 'percent' },
    ];
    const csv = buildCsv([{ p: 0.123 }], cols, { bom: false });
    expect(csv).toContain('12.30%');
  });

  it('formats date (yyyy-MM-dd from ISO)', () => {
    const cols: CsvColumn<{ d: string }>[] = [
      { header: 'D', accessor: (r) => r.d, format: 'date' },
    ];
    const csv = buildCsv([{ d: '2026-05-24T15:30:00Z' }], cols, { bom: false });
    expect(csv).toContain('2026-05-24');
  });

  it('returns header-only when rows array is empty', () => {
    const cols: CsvColumn<Row>[] = [{ header: 'Name', accessor: (r) => r.name }];
    const csv = buildCsv([], cols, { bom: false });
    expect(csv).toBe('Name\r\n');
  });
});
