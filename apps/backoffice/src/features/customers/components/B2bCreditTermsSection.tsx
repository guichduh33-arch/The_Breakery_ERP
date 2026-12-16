// apps/backoffice/src/features/customers/components/B2bCreditTermsSection.tsx
//
// Lot D (2026-12-16) — plafond de crédit B2B et délai de paiement, modifiables
// depuis la fiche client pour qui détient `customers.b2b.update` (la RPC le
// revérifie). Sans la permission, les deux valeurs se lisent et ne s'éditent
// pas. Même contrat que RetailCreditLimitSection : brouillon local, Save.

import { useEffect, useState, type JSX } from 'react';
import { Input } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import { formatCurrency } from '@breakery/utils';
import type { B2bCreditTermsPatch } from '../hooks/useUpdateB2bCreditTerms.js';

/** Plafond de délai accepté à l'écran (le serveur exige seulement ≥ 0). */
export const B2B_MAX_TERMS_DAYS = 365;

export interface B2bCreditTermsDraft { limit: string; terms: string }

export interface B2bCreditTermsValidation {
  patch: B2bCreditTermsPatch;
  limitError: string | null;
  termsError: string | null;
}

/**
 * Brouillon → patch. Seules les valeurs CHANGÉES entrent dans le patch (la
 * présence d'une clé vaut intention côté RPC). Vide = `null`.
 */
export function validateB2bCreditTerms(
  draft: B2bCreditTermsDraft,
  current: { limit: number | null; terms: number | null },
): B2bCreditTermsValidation {
  const patch: B2bCreditTermsPatch = {};
  let limitError: string | null = null;
  let termsError: string | null = null;

  const limitText = draft.limit.trim();
  const limit = limitText === '' ? null : Number(limitText);
  if (limit !== null && (!Number.isFinite(limit) || limit < 0)) {
    limitError = 'Enter an amount of zero or more, or leave empty for no limit.';
  } else if (limit !== current.limit) {
    patch.b2b_credit_limit = limit;
  }

  const termsText = draft.terms.trim();
  const terms = termsText === '' ? null : Number(termsText);
  if (terms !== null && (!Number.isInteger(terms) || terms < 0 || terms > B2B_MAX_TERMS_DAYS)) {
    termsError = `Enter a whole number of days between 0 and ${B2B_MAX_TERMS_DAYS}, or leave empty.`;
  } else if (terms !== current.terms) {
    patch.b2b_payment_terms_days = terms;
  }

  return { patch, limitError, termsError };
}

export interface B2bCreditTermsSectionProps {
  creditLimit: number | null;
  termsDays: number | null;
  canEdit: boolean;
  saving: boolean;
  error: string | null;
  onSave: (patch: B2bCreditTermsPatch) => void;
}

const LABEL = 'font-data font-semibold text-xs uppercase tracking-widest text-text-secondary';

export function B2bCreditTermsSection({
  creditLimit, termsDays, canEdit, saving, error, onSave,
}: B2bCreditTermsSectionProps): JSX.Element {
  const toDraft = (): B2bCreditTermsDraft => ({
    limit: creditLimit === null ? '' : String(creditLimit),
    terms: termsDays === null ? '' : String(termsDays),
  });
  const [draft, setDraft] = useState<B2bCreditTermsDraft>(toDraft);
  // Valeurs persistées changées (après un Save, ou un rechargement) : le brouillon suit.
  useEffect(() => {
    setDraft({
      limit: creditLimit === null ? '' : String(creditLimit),
      terms: termsDays === null ? '' : String(termsDays),
    });
  }, [creditLimit, termsDays]);

  if (!canEdit) {
    return (
      <div className="space-y-1 text-sm text-text-primary" data-testid="b2b-credit-terms-readonly">
        <div>Credit limit: <strong className="font-data tabular-nums">{creditLimit === null ? 'No limit' : formatCurrency(creditLimit)}</strong></div>
        <div className="text-xs text-text-muted">
          Payment terms: {termsDays === null ? 'not set (overdue after 30 days)' : `${termsDays} days net`}
        </div>
      </div>
    );
  }

  const v = validateB2bCreditTerms(draft, { limit: creditLimit, terms: termsDays });
  const dirty = Object.keys(v.patch).length > 0;
  const valid = v.limitError === null && v.termsError === null;

  return (
    <form
      className="space-y-3"
      data-testid="b2b-credit-terms-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || !dirty || saving) return;
        onSave(v.patch);
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="b2b_credit_limit" className={LABEL}>Credit limit (IDR)</label>
          <Input
            id="b2b_credit_limit"
            value={draft.limit}
            inputMode="numeric"
            placeholder="No limit"
            aria-invalid={v.limitError !== null}
            aria-describedby="b2b_credit_limit_help"
            onChange={(e) => { setDraft((d) => ({ ...d, limit: e.target.value })); }}
          />
          <p id="b2b_credit_limit_help" className="text-xs text-text-muted">Empty = no credit limit.</p>
          {v.limitError !== null && <p className="text-xs text-danger-as-text">{v.limitError}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor="b2b_payment_terms_days" className={LABEL}>Payment terms (days)</label>
          <Input
            id="b2b_payment_terms_days"
            value={draft.terms}
            inputMode="numeric"
            placeholder="Not set"
            aria-invalid={v.termsError !== null}
            aria-describedby="b2b_payment_terms_help"
            onChange={(e) => { setDraft((d) => ({ ...d, terms: e.target.value })); }}
          />
          <p id="b2b_payment_terms_help" className="text-xs text-text-muted">Empty = not set; invoices are then overdue after 30 days.</p>
          {v.termsError !== null && <p className="text-xs text-danger-as-text">{v.termsError}</p>}
        </div>
      </div>
      {error !== null && <p role="alert" className="text-sm text-danger-as-text">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" size="sm" disabled={!valid || !dirty || saving}>
          {saving ? 'Saving…' : 'Save credit terms'}
        </Button>
      </div>
    </form>
  );
}
