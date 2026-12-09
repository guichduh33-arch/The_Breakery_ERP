// ADR-064 décision 6 — contrat des messages écran client ↔ caisse.
import { describe, expect, it } from 'vitest';
import { firstNameOf, isValidPhoneInput, maskPhone, parsePhoneStatus, parsePhoneSubmit } from '../phoneEntry';

describe('parsePhoneSubmit', () => {
  it('accepts digits only within 8..15', () => {
    expect(parsePhoneSubmit({ type: 'customer_phone_submit', requestId: 'r1', phone: '081234567890' }))
      .toEqual({ type: 'customer_phone_submit', requestId: 'r1', phone: '081234567890' });
    expect(parsePhoneSubmit({ type: 'customer_phone_submit', requestId: 'r1', phone: '12345678' })).not.toBeNull();
    expect(parsePhoneSubmit({ type: 'customer_phone_submit', requestId: 'r1', phone: '123456789012345' })).not.toBeNull();
  });

  it('rejects short, long, non-digit, malformed and foreign messages', () => {
    const base = { type: 'customer_phone_submit', requestId: 'r1' };
    expect(parsePhoneSubmit({ ...base, phone: '1234567' })).toBeNull();
    expect(parsePhoneSubmit({ ...base, phone: '1234567890123456' })).toBeNull();
    expect(parsePhoneSubmit({ ...base, phone: '+6281234567' })).toBeNull();
    expect(parsePhoneSubmit({ ...base, phone: '0812 3456 789' })).toBeNull();
    expect(parsePhoneSubmit({ ...base, phone: 81234567890 })).toBeNull();
    expect(parsePhoneSubmit({ type: 'customer_phone_submit', requestId: '', phone: '081234567890' })).toBeNull();
    expect(parsePhoneSubmit({ type: 'customer_phone_submit', requestId: 'x'.repeat(65), phone: '081234567890' })).toBeNull();
    expect(parsePhoneSubmit({ type: 'request_state' })).toBeNull();
    expect(parsePhoneSubmit(null)).toBeNull();
    expect(parsePhoneSubmit('customer_phone_submit')).toBeNull();
  });

  it('isValidPhoneInput mirrors the bounds', () => {
    expect(isValidPhoneInput('0812345')).toBe(false);
    expect(isValidPhoneInput('08123456')).toBe(true);
    expect(isValidPhoneInput('08a23456')).toBe(false);
  });
});

describe('parsePhoneStatus', () => {
  it('keeps the known statuses and the first name', () => {
    expect(parsePhoneStatus({ type: 'customer_phone_status', requestId: 'r', status: 'attached', firstName: 'Dewi' }))
      .toEqual({ type: 'customer_phone_status', requestId: 'r', status: 'attached', firstName: 'Dewi' });
    expect(parsePhoneStatus({ type: 'customer_phone_status', requestId: 'r', status: 'looking_up' }))
      .toEqual({ type: 'customer_phone_status', requestId: 'r', status: 'looking_up' });
  });
  it('rejects unknown statuses and other messages', () => {
    expect(parsePhoneStatus({ type: 'customer_phone_status', requestId: 'r', status: 'found_many' })).toBeNull();
    expect(parsePhoneStatus({ type: 'cart_update' })).toBeNull();
    expect(parsePhoneStatus(undefined)).toBeNull();
  });
});

describe('firstNameOf / maskPhone', () => {
  it('keeps only the first token of the name', () => {
    expect(firstNameOf('  Dewi Ayu Lestari ')).toBe('Dewi');
    expect(firstNameOf('Budi')).toBe('Budi');
    expect(firstNameOf('   ')).toBeNull();
    expect(firstNameOf(null)).toBeNull();
  });
  it('masks all but the last four digits', () => {
    expect(maskPhone('+62 812-3456-7890')).toBe('•••• 7890');
    expect(maskPhone('123')).toBe('123');
    expect(maskPhone(null)).toBe('—');
  });
});
