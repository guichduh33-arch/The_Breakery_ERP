// Justificatif d'un règlement B2B : JPEG, PNG ou PDF (revue 2026-12-16 I4),
// même liste que les allowed_mime_types du bucket et que la regex de la RPC.
import { describe, it, expect } from 'vitest';
import {
  B2B_PAYMENT_PROOF_ACCEPT,
  b2bPaymentProofError,
  b2bPaymentProofPath,
} from '../b2bPaymentProof.js';

function file(type: string, size = 10): File {
  return new File(['x'.repeat(size)], 'proof', { type });
}

describe('b2bPaymentProof', () => {
  it('offers JPEG, PNG and PDF in the file picker', () => {
    expect(B2B_PAYMENT_PROOF_ACCEPT.split(',')).toEqual(['image/jpeg', 'image/png', 'application/pdf']);
  });

  it('accepts a PNG screenshot and refuses other image types', () => {
    expect(b2bPaymentProofError(file('image/png'))).toBeNull();
    expect(b2bPaymentProofError(file('image/jpeg'))).toBeNull();
    expect(b2bPaymentProofError(file('application/pdf'))).toBeNull();
    expect(b2bPaymentProofError(file('image/gif'))).toBe('Choose a JPEG or PNG image, or a PDF file.');
  });

  it('names the object after the attempt key with the extension of its type', () => {
    expect(b2bPaymentProofPath('c1', 'k1', 'image/png')).toBe('payments/c1/k1.png');
    expect(b2bPaymentProofPath('c1', 'k1', 'image/jpeg')).toBe('payments/c1/k1.jpg');
    expect(b2bPaymentProofPath('c1', 'k1', 'application/pdf')).toBe('payments/c1/k1.pdf');
  });

  it('refuses an empty file', () => {
    expect(b2bPaymentProofError(file('image/png', 0))).toBe('The proof file is empty.');
  });
});
