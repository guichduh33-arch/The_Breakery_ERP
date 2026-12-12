// ADR-070 — état du contrôle automatique de la facture, sous le dépôt.
//
// Ce que la carte dit, dans l'ordre de priorité : facture illisible (alerte :
// la redéposer), bon modifié depuis le contrôle (à revérifier), puis le
// dernier contrôle concluant — vérifié, corrigé (liste des changements
// appliqués au bon), débloqué par le super admin, à revoir (tableau des
// écarts). Un échec technique ne remplace jamais un contrôle concluant.
//
// « Verify » : permission de déposer (création ou paiement) ou de modifier un
// bon, facture jointe, bon ni annulé ni exempté, et facture pas encore
// vérifiée. Une facture vérifiée ne se relit pas d'ici : un nouveau contrôle
// moins favorable rebloquerait la réception d'un bon déjà accepté.
// « Unlock receipt » : super admin seulement, jamais pour une facture illisible.
// « Upload a new invoice » : dans l'alerte illisible, dès que
// `can_upload_po_invoice` autorise le dépôt, bon payé ou non.

import { useId, useState, type JSX } from 'react';
import { Button } from '@/components/BackofficeUi.js';
import { useAuthStore } from '@/stores/authStore.js';
import type { PurchaseOrderDetail } from '../hooks/usePurchaseOrderDetail.js';
import { usePoInvoiceVerification, type PoInvoiceVerifier } from '../hooks/usePoInvoiceCheck.js';
import {
  INVOICE_CHANGE_KINDS,
  INVOICE_VERIFYING_MESSAGE,
  describeInvoiceChange,
  findingKindLabel,
  findingValue,
  type DecisiveInvoiceCheck,
  type PoInvoiceVerification,
} from '../poInvoiceCheck.js';
import { formatPoInstant } from '../poVocabulary.js';
import { UnlockReceiptDialog } from './UnlockReceiptDialog.js';

const BOX = 'space-y-1 rounded-md border p-3 text-sm text-text-primary';

function CheckedLine({ check }: { check: DecisiveInvoiceCheck }): JSX.Element {
  return <p className="text-xs text-text-muted">
    Checked {formatPoInstant(check.created_at)}{check.actor_name ? ` by ${check.actor_name}` : ''}
  </p>;
}

function FindingsTable({ check }: { check: DecisiveInvoiceCheck }): JSX.Element | null {
  if (check.findings.length === 0) return null;
  return <div className="overflow-x-auto">
    <table className="w-full text-sm" data-testid="po-invoice-findings">
      <caption className="sr-only">Differences between the invoice and the order</caption>
      <thead>
        <tr className="border-b border-border-subtle text-left text-xs text-text-muted">
          <th scope="col" className="py-1 pr-3 font-medium">Item</th>
          <th scope="col" className="py-1 pr-3 font-medium">Issue</th>
          <th scope="col" className="py-1 pr-3 text-right font-medium">Order</th>
          <th scope="col" className="py-1 text-right font-medium">Invoice</th>
        </tr>
      </thead>
      <tbody>
        {check.findings.map((f, i) => (
          <tr key={`${f.kind}-${f.item_id ?? ''}-${String(i)}`} className="border-b border-border-subtle last:border-b-0">
            <td className="py-1 pr-3">{f.label || '—'}</td>
            <td className="py-1 pr-3 text-text-secondary">{findingKindLabel(f.kind)}</td>
            <td className="py-1 pr-3 text-right font-data tabular-nums">{findingValue(f.kind, f.order_value)}</td>
            <td className="py-1 text-right font-data tabular-nums">{findingValue(f.kind, f.invoice_value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>;
}

function DecisiveState({ check }: { check: DecisiveInvoiceCheck }): JSX.Element {
  switch (check.status) {
    case 'verified':
      return <div className={`${BOX} border-success bg-success-soft`} data-testid="po-invoice-check-verified">
        <p className="font-medium">Invoice verified</p>
        <p>{check.message ?? 'The invoice matches the order.'}</p>
        <CheckedLine check={check} />
      </div>;
    case 'corrected': {
      const changes = check.findings.filter((f) => INVOICE_CHANGE_KINDS.includes(f.kind));
      return <div className={`${BOX} border-success bg-success-soft`} data-testid="po-invoice-check-corrected">
        <p className="font-medium">Invoice verified — the order was corrected from the invoice</p>
        {changes.length > 0 && <ul className="list-disc space-y-0.5 pl-5">
          {changes.map((f, i) => <li key={`${f.kind}-${f.item_id ?? ''}-${String(i)}`} className="font-data tabular-nums">{describeInvoiceChange(f)}</li>)}
        </ul>}
        <CheckedLine check={check} />
      </div>;
    }
    case 'overridden':
      return <div className={`${BOX} border-border-gold bg-surface-inert`} data-testid="po-invoice-check-overridden">
        <p className="font-medium">Receipt unlocked by {check.actor_name ?? 'the super admin'} without a verified invoice</p>
        {check.override_reason && <p>Reason: {check.override_reason}</p>}
        <p className="text-xs text-text-muted">{formatPoInstant(check.created_at)}</p>
      </div>;
    default:
      return <div className={`${BOX} border-warning bg-warning-soft`} data-testid="po-invoice-check-review">
        <p className="font-medium">Review needed</p>
        {check.message && <p>{check.message}</p>}
        <FindingsTable check={check} />
        <CheckedLine check={check} />
      </div>;
  }
}

function CheckState({ v, illegibleMessage, onUpload }: {
  v: PoInvoiceVerification; illegibleMessage: string | null | undefined; onUpload: (() => void) | null;
}): JSX.Element {
  if (illegibleMessage !== undefined) {
    return <div role="alert" className={`${BOX} border-danger bg-danger-soft`} data-testid="po-invoice-check-illegible">
      <p className="font-medium">The invoice could not be read. Upload a sharper photo or the original PDF.</p>
      {illegibleMessage !== null && <p>{illegibleMessage}</p>}
      {onUpload && <Button size="sm" variant="secondary" onClick={onUpload} data-testid="po-invoice-check-reupload">
        Upload a new invoice
      </Button>}
    </div>;
  }
  const latestFailed = v.latest !== null && v.latest.status === 'failed' && v.latest.id !== v.decisive?.id && !v.verified;
  return <>
    {v.stale && <p role="status" className={`${BOX} border-warning bg-warning-soft`} data-testid="po-invoice-check-stale">
      The order changed after the invoice was checked. Verify it again.
    </p>}
    {!v.stale && v.decisive !== null && <DecisiveState check={v.decisive} />}
    {latestFailed && <p role="alert" className="text-sm text-danger-as-text" data-testid="po-invoice-check-failed">
      {v.latest?.message ?? 'The invoice check failed. Try again.'}
    </p>}
    {v.decisive === null && v.latest === null && <p className="text-sm text-text-secondary">The invoice has not been checked yet.</p>}
  </>;
}

export function PoInvoiceCheckCard({ po, check, uploading, uploadInputId = null }: {
  po: PurchaseOrderDetail; check: PoInvoiceVerifier; uploading: boolean;
  /** Champ fichier du dépôt, fourni seulement quand `can_upload_po_invoice` l'autorise. */
  uploadInputId?: string | null;
}): JSX.Element | null {
  const headingId = useId();
  const verification = usePoInvoiceVerification(po.id);
  const canVerify = useAuthStore((s) => s.hasPermission('purchasing.po.create')
    || s.hasPermission('purchasing.po.pay') || s.hasPermission('purchasing.po.edit'));
  const isOwner = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN');
  const [showUnlock, setShowUnlock] = useState(false);

  // Requête désactivée (session ou droit absents) : rien à dire ici.
  if (verification.isPending && verification.fetchStatus === 'idle') return null;
  const v = verification.data;
  const cancelled = po.status === 'cancelled';
  // Le contrôle concluant ou le tout dernier résultat : la mutation ne se
  // termine qu'après la relecture de l'état, qui porte donc déjà son résultat.
  const illegibleCheck = v?.decisive?.status === 'illegible' ? v.decisive
    : v?.latest?.status === 'illegible' ? v.latest : null;
  // `undefined` : facture lisible ; sinon le message serveur, s'il y en a un.
  const illegibleMessage = illegibleCheck === null ? undefined : illegibleCheck.message;
  const open = v !== undefined && !v.exempt && v.has_invoice && !cancelled;
  const showVerify = canVerify && open && !v.verified;
  const showUnlockButton = isOwner && open && !v.verified && illegibleCheck === null;
  const checkedBefore = Boolean(v?.decisive) || Boolean(v?.latest);
  // Facture illisible : le dépôt reste ouvert même sur un bon payé, si le
  // serveur l'autorise. Le bouton ouvre le sélecteur du dépôt existant.
  const onUpload = uploadInputId !== null && !uploading && !check.isPending
    ? () => { document.getElementById(uploadInputId)?.click(); } : null;

  return <section aria-labelledby={headingId} className="space-y-2 border-t border-border-subtle pt-3" data-testid="po-invoice-check">
    <h3 id={headingId} className="text-sm font-medium text-text-primary">Invoice check</h3>
    {verification.isPending && <p role="status" className="text-sm text-text-secondary">Loading invoice check…</p>}
    {verification.isError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger-as-text">
      {verification.error.message}
      <Button size="sm" variant="secondary" disabled={verification.isFetching} onClick={() => { void verification.refetch(); }}>Try again</Button>
    </div>}
    {v !== undefined && (v.exempt
      ? <p className="text-sm text-text-secondary">Invoice verification does not apply to this order.</p>
      : !v.has_invoice
        ? <p className="text-sm text-text-secondary">Upload the supplier invoice to verify it.</p>
        : check.isPending
          ? <p role="status" className="text-sm text-text-secondary">{INVOICE_VERIFYING_MESSAGE}</p>
          : <CheckState v={v} illegibleMessage={illegibleMessage} onUpload={onUpload} />)}
    {/* Un contrôle concurrent déjà concluant n'est pas une panne : simple information. */}
    {check.error && !check.isPending && (check.error.code === 'invoice_already_verified'
      ? <p role="status" className="text-sm text-text-secondary" data-testid="po-invoice-check-error">{check.error.message}</p>
      : <p role="alert" className="text-sm text-danger-as-text" data-testid="po-invoice-check-error">{check.error.message}</p>)}
    {(showVerify || showUnlockButton) && <div className="flex flex-wrap gap-2">
      {showVerify && <Button size="sm" variant="secondary" disabled={check.isPending || uploading}
        onClick={() => { void check.verify(); }}>
        {checkedBefore ? 'Verify again' : 'Verify invoice'}
      </Button>}
      {showUnlockButton && <Button size="sm" variant="ghost" disabled={check.isPending || uploading}
        onClick={() => setShowUnlock(true)} data-testid="po-invoice-unlock">
        Unlock receipt
      </Button>}
    </div>}
    {showUnlock && <UnlockReceiptDialog poId={po.id} poNumber={po.po_number} onClose={() => setShowUnlock(false)} />}
  </section>;
}
