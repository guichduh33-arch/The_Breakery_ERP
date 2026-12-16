// Clé d'idempotence de création B2B (lot D) : même panier → même clé,
// panier modifié après une erreur → clé neuve.
import { describe, expect, it, vi } from 'vitest';
import { b2bOrderFingerprint, resolveB2bOrderKey } from '../b2bOrderIdempotency';

const base = {
  customerId: 'c1',
  items: [{ product_id: 'p1', quantity: 2 }],
  notes: 'Back door',
  deliveryDate: '2026-12-20',
};

describe('b2bOrderIdempotency', () => {
  it('donne la même empreinte pour le même envoi', () => {
    expect(b2bOrderFingerprint(base)).toBe(b2bOrderFingerprint({ ...base, items: [...base.items] }));
  });

  it('change d’empreinte si le client, une quantité, la note ou la date change', () => {
    const fp = b2bOrderFingerprint(base);
    expect(b2bOrderFingerprint({ ...base, customerId: 'c2' })).not.toBe(fp);
    expect(b2bOrderFingerprint({ ...base, items: [{ product_id: 'p1', quantity: 3 }] })).not.toBe(fp);
    expect(b2bOrderFingerprint({ ...base, notes: '' })).not.toBe(fp);
    expect(b2bOrderFingerprint({ ...base, deliveryDate: undefined })).not.toBe(fp);
  });

  it('garde la clé au premier envoi et quand le panier n’a pas changé', () => {
    const mint = vi.fn(() => 'new');
    const fp = b2bOrderFingerprint(base);
    expect(resolveB2bOrderKey('k1', null, fp, mint)).toBe('k1');
    expect(resolveB2bOrderKey('k1', fp, fp, mint)).toBe('k1');
    expect(mint).not.toHaveBeenCalled();
  });

  it('frappe une clé neuve quand le panier a changé depuis l’envoi', () => {
    const mint = vi.fn(() => 'new');
    const sent = b2bOrderFingerprint(base);
    const now = b2bOrderFingerprint({ ...base, items: [{ product_id: 'p1', quantity: 5 }] });
    expect(resolveB2bOrderKey('k1', sent, now, mint)).toBe('new');
    expect(mint).toHaveBeenCalledTimes(1);
  });
});
