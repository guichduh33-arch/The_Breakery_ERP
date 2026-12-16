// apps/backoffice/src/features/btob/components/B2bPaymentProofField.tsx
//
// Champ « justificatif » de la modale de règlement B2B : JPEG, PNG ou PDF, 5 Mo
// (bucket b2b-payment-proofs). L'empreinte est calculée à la sélection pour
// être figée dans la tentative ; le fichier lui-même n'est jamais persisté.

import { useId, useState, type JSX } from 'react';
import { Button } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import {
  B2B_PAYMENT_PROOF_ACCEPT,
  b2bPaymentProofError,
  b2bPaymentProofMeta,
  type B2bPaymentProofMeta,
} from '../b2bPaymentProof.js';

export interface SelectedB2bPaymentProof {
  file: File;
  meta: B2bPaymentProofMeta;
}

export interface B2bPaymentProofFieldProps {
  value:      SelectedB2bPaymentProof | null;
  onChange:   (next: SelectedB2bPaymentProof | null) => void;
  /** Vrai pendant le calcul de l'empreinte : l'envoi attend. */
  onBusyChange: (busy: boolean) => void;
  disabled:   boolean;
  /** Tentative figée avec justificatif : il faut re-sélectionner le même fichier. */
  pendingProof?: B2bPaymentProofMeta | undefined;
}

export function B2bPaymentProofField({ value, onChange, onBusyChange, disabled, pendingProof }: B2bPaymentProofFieldProps): JSX.Element {
  const inputId = `${useId()}-proof`;
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined): Promise<void> {
    setError(null);
    if (file === undefined) { onChange(null); return; }
    const problem = b2bPaymentProofError(file);
    if (problem !== null) { setError(problem); onChange(null); return; }
    onBusyChange(true);
    try {
      const meta = await b2bPaymentProofMeta(file);
      if (pendingProof !== undefined && meta.sha256 !== pendingProof.sha256) {
        setError('This is not the file saved with the pending payment. Select the same proof file.');
        onChange(null);
        return;
      }
      onChange({ file, meta });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The proof file could not be read.');
      onChange(null);
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
        Payment proof (optional)
      </label>
      <input
        id={inputId}
        type="file"
        accept={B2B_PAYMENT_PROOF_ACCEPT}
        disabled={disabled}
        onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ''; }}
        className={`block w-full text-xs text-text-secondary ${FOCUS_RING}`}
        data-testid="rp-proof-input"
      />
      {pendingProof !== undefined && value === null && (
        <p className="text-xs text-warning">
          This pending payment has a proof file. Select the same file if it has to be uploaded again.
        </p>
      )}
      {value !== null && (
        <p className="flex items-center gap-2 text-xs text-text-secondary" data-testid="rp-proof-selected">
          {value.file.name} · {(value.file.size / 1024).toFixed(0)} KB
          {!disabled && (
            <Button type="button" variant="ghost" size="sm" onClick={() => { setError(null); onChange(null); }}>
              Remove
            </Button>
          )}
        </p>
      )}
      {value === null && pendingProof === undefined && (
        <p className="text-xs text-text-muted">JPEG, PNG or PDF, up to 5 MB.</p>
      )}
      {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
