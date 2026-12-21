// Fiche client B2B (lot D) : limite de crédit et délai de paiement éditables
// via update_customer_credit_terms_v1 — seules les valeurs changées partent.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { B2bCreditTermsSection, validateB2bCreditTerms } from '../components/B2bCreditTermsSection.js';
import { b2bCreditTermsErrorMessage } from '../hooks/useUpdateB2bCreditTerms.js';

describe('validateB2bCreditTerms', () => {
  const current = { limit: 1_000_000, terms: 30 };

  it('ne met dans le patch que ce qui a changé', () => {
    expect(validateB2bCreditTerms({ limit: '1000000', terms: '30' }, current).patch).toEqual({});
    expect(validateB2bCreditTerms({ limit: '2000000', terms: '30' }, current).patch).toEqual({ b2b_credit_limit: 2_000_000 });
    expect(validateB2bCreditTerms({ limit: '1000000', terms: '14' }, current).patch).toEqual({ b2b_payment_terms_days: 14 });
  });

  it('un champ vidé envoie null (aucune limite / délai non renseigné)', () => {
    expect(validateB2bCreditTerms({ limit: ' ', terms: '' }, current).patch)
      .toEqual({ b2b_credit_limit: null, b2b_payment_terms_days: null });
  });

  it('refuse un montant négatif et un délai non entier ou au-delà de 365 j', () => {
    const v = validateB2bCreditTerms({ limit: '-1', terms: '2.5' }, current);
    expect(v.limitError).not.toBeNull();
    expect(v.termsError).not.toBeNull();
    expect(v.patch).toEqual({});
    expect(validateB2bCreditTerms({ limit: '0', terms: '366' }, current).termsError).not.toBeNull();
    expect(validateB2bCreditTerms({ limit: '0', terms: '365' }, current).termsError).toBeNull();
  });
});

describe('B2bCreditTermsSection', () => {
  it('lecture seule sans la permission : aucun champ, valeurs lisibles', () => {
    render(<B2bCreditTermsSection creditLimit={null} termsDays={null} canEdit={false} saving={false} error={null} onSave={vi.fn()} />);
    expect(screen.getByTestId('b2b-credit-terms-readonly')).toHaveTextContent('No limit');
    expect(screen.getByTestId('b2b-credit-terms-readonly')).toHaveTextContent('not set (overdue after 30 days)');
    expect(screen.queryByRole('button', { name: /save credit terms/i })).not.toBeInTheDocument();
  });

  it('envoie le patch des seules valeurs modifiées', () => {
    const onSave = vi.fn();
    render(<B2bCreditTermsSection creditLimit={500_000} termsDays={30} canEdit saving={false} error={null} onSave={onSave} />);
    const save = screen.getByRole('button', { name: /save credit terms/i });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/payment terms/i), { target: { value: '7' } });
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith({ b2b_payment_terms_days: 7 });
  });

  it('montre l’erreur serveur traduite', () => {
    render(
      <B2bCreditTermsSection
        creditLimit={0} termsDays={0} canEdit saving={false} onSave={vi.fn()}
        error={b2bCreditTermsErrorMessage('Permission denied: customers.b2b.update')}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have permission to change B2B credit terms.');
  });
});
