// apps/backoffice/src/features/accounting/components/CreateManualJEModal.tsx
// Session 26b / Wave 2.C — saisie d'une écriture manuelle (OD), en deux étapes.
//   Step 1 : en-tête (description + date)
//   Step 2 : lignes (compte + débit/crédit + équilibre + PIN)
// Lot F3 : l'écran ne dit plus « OD », « JE » ni `entry_date`, et les refus
// de la RPC passent par `rpcErrorCopy` au lieu de s'afficher en code brut.
// ADR-055 règle 6 : au-delà de 1 000 000 IDR de débits, un second profil
// approuve (champ commun `SecondApproverField`, vérifié par le serveur).

import { useMemo, useState, type JSX } from 'react';
import { Input, Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/BackofficeUi.js';
import { formatCurrency, todayIsoDate } from '@breakery/utils';
import { Plus, Trash2 } from 'lucide-react';
import { usePostableAccounts } from '../hooks/usePostableAccounts.js';
import { useCreateManualJournalEntry, type ManualJELine } from '../hooks/useCreateManualJournalEntry.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { SectionLabel } from '@/components/SectionLabel.js';
import { PIN_LENGTH, PinField } from '@/components/PinField.js';
import { SecondApproverField } from '@/components/SecondApproverField.js';
import { needsSecondApprover } from '@/lib/secondApprover.js';
import { formatAccountLabel } from '../utils/financeLabels.js';
import { MANUAL_ENTRY_ERRORS, rpcErrorCopy } from '../utils/rpcErrorCopy.js';

interface DraftLine {
  key:         string;
  account_id:  string;
  debit:       string; // string for input control
  credit:      string;
  description: string;
}

function newDraftLine(): DraftLine {
  return {
    key:         `l${Math.random().toString(36).slice(2)}`,
    account_id:  '',
    debit:       '',
    credit:      '',
    description: '',
  };
}

const fmt = formatCurrency;

export interface CreateManualJEModalProps {
  onClose: () => void;
}

export function CreateManualJEModal({ onClose }: CreateManualJEModalProps): JSX.Element {
  const accounts = usePostableAccounts();
  const createJe = useCreateManualJournalEntry();

  const [step, setStep]                 = useState<1 | 2>(1);
  const [description, setDescription]   = useState('');
  const [entryDate, setEntryDate]       = useState(todayIsoDate);
  const [lines, setLines]               = useState<DraftLine[]>([newDraftLine(), newDraftLine()]);
  const [pin, setPin]                   = useState('');
  const [error, setError]               = useState<string | null>(null);
  const [approverId, setApproverId]     = useState('');
  const [approverPin, setApproverPin]   = useState('');

  const totals = useMemo(() => {
    let debit = 0, credit = 0;
    for (const l of lines) {
      debit  += Number(l.debit  || 0);
      credit += Number(l.credit || 0);
    }
    return { debit, credit, balanced: Math.abs(debit - credit) < 0.01 && debit > 0 };
  }, [lines]);

  // Lot F1 (audit Finance du 2026-11-30) : « Post entry » restait cliquable
  // sur une écriture déséquilibrée — l'erreur n'arrivait qu'après le clic.
  // Le bouton est verrouillé tant qu'il reste une raison de refus, et la
  // raison s'affiche sous lui (archétype Bulk entry : « verrouillée, et dit
  // pourquoi »). `handleSubmit` garde ses propres contrôles en défense.
  const blockReason = useMemo<string | null>(() => {
    if (lines.some((l) => l.account_id === '')) return 'Choose an account on every line.';
    if (lines.some((l) => Number(l.debit || 0) < 0 || Number(l.credit || 0) < 0)) return 'Amounts cannot be negative.';
    if (lines.some((l) => (Number(l.debit || 0) > 0) === (Number(l.credit || 0) > 0))) {
      return 'Each line takes one amount: a debit or a credit.';
    }
    if (!totals.balanced) return `Debits and credits differ by ${fmt(Math.abs(totals.debit - totals.credit))}.`;
    if (!/^\d{6}$/.test(pin)) return 'Enter your 6-digit manager PIN.';
    if (needsSecondApprover(totals.debit)) {
      if (approverId === '') return 'Above IDR 1,000,000, choose the second person who approves.';
      if (approverPin.length !== PIN_LENGTH) return 'The second person must enter their 6-digit PIN.';
    }
    return null;
  }, [lines, totals, pin, approverId, approverPin]);

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function addLine()   { setLines((prev) => [...prev, newDraftLine()]); }
  function removeLine(key: string) {
    setLines((prev) => (prev.length <= 2 ? prev : prev.filter((l) => l.key !== key)));
  }

  function handleNext() {
    setError(null);
    if (description.trim().length < 3) {
      setError('Description requires at least 3 characters.');
      return;
    }
    if (!entryDate) {
      setError('Pick the date of the entry.');
      return;
    }
    setStep(2);
  }

  function handleSubmit() {
    setError(null);

    // Une seule source de vérité avec le verrou du bouton (lot F1).
    if (blockReason !== null) {
      setError(blockReason);
      return;
    }

    const rpcLines: ManualJELine[] = lines.map((l) => ({
      account_id: l.account_id,
      ...(Number(l.debit  || 0) > 0 ? { debit:  Number(l.debit) }  : {}),
      ...(Number(l.credit || 0) > 0 ? { credit: Number(l.credit) } : {}),
      ...(l.description.trim() !== '' ? { description: l.description.trim() } : {}),
    }));

    createJe.mutate(
      {
        description: description.trim(), entry_date: entryDate, lines: rpcLines, manager_pin: pin,
        ...(needsSecondApprover(totals.debit) ? { approver_id: approverId, approver_pin: approverPin } : {}),
      },
      {
        onSuccess: () => onClose(),
        onError:   (e) => {
          setApproverPin('');
          setError(rpcErrorCopy(e.message, MANUAL_ENTRY_ERRORS));
        },
      },
    );
  }

  return (
    <Dialog open={true} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>New manual journal entry</DialogTitle>
          <DialogDescription>
            Step {step} of 2 — {step === 1 ? 'what and when' : 'accounts, amounts and PIN'}
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4">
            <label className="flex flex-col text-sm">
              Description
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. April rent payment"
                data-testid="je-modal-description"
              />
            </label>
            <label className="flex flex-col text-sm max-w-xs">
              Entry date
              <Input
                type="date" lang="id-ID"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                data-testid="je-modal-entry-date"
              />
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="je-modal-lines-table">
                {/* Lot F8-06 (audit Finance 2026-11-30) : en-tête au canon des
                    tables Finance (papier inerte, label mono). */}
                <thead>
                  <tr className="border-b border-border-subtle bg-surface-inert text-left">
                    <th scope="col" className="px-2 py-2.5 font-data"><SectionLabel as="span" size="xs">Account</SectionLabel></th>
                    <th scope="col" className="px-2 py-2.5 font-data text-right"><SectionLabel as="span" size="xs">Debit</SectionLabel></th>
                    <th scope="col" className="px-2 py-2.5 font-data text-right"><SectionLabel as="span" size="xs">Credit</SectionLabel></th>
                    <th scope="col" className="px-2 py-2.5 font-data"><SectionLabel as="span" size="xs">Description</SectionLabel></th>
                    <th scope="col" className="px-2 py-2.5 w-8"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {/* Les en-têtes de colonne d'un tableau ne nomment PAS les
                      contrôles qu'il contient : chaque champ porte donc son
                      propre nom accessible, indexé par la ligne (WCAG 1.3.1 /
                      4.1.2). Un libellé visible se dupliquerait à chaque
                      ligne — c'est le patron aria-label indexé du dépôt
                      (cf. POFormDraft, « Unit for line N »). */}
                  {lines.map((line, idx) => (
                    <tr key={line.key} className="border-t border-border-subtle">
                      <td className="px-2 py-2">
                        <select
                          value={line.account_id}
                          onChange={(e) => updateLine(line.key, { account_id: e.target.value })}
                          aria-label={`Account for line ${idx + 1}`}
                          className={`w-full rounded border border-border-strong bg-bg-elevated px-2 py-1 text-sm ${FOCUS_RING}`}
                          data-testid={`je-modal-line-account-${line.key}`}
                        >
                          <option value="">— select —</option>
                          {(accounts.data ?? []).map((a) => (
                            <option key={a.id} value={a.id}>
                              {formatAccountLabel(a.code, a.name)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2 text-right">
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          inputMode="numeric"
                          value={line.debit}
                          onChange={(e) => updateLine(line.key, { debit: e.target.value })}
                          aria-label={`Debit for line ${idx + 1}`}
                          className="w-28 text-right font-mono"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          inputMode="numeric"
                          value={line.credit}
                          onChange={(e) => updateLine(line.key, { credit: e.target.value })}
                          aria-label={`Credit for line ${idx + 1}`}
                          className="w-28 text-right font-mono"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          value={line.description}
                          onChange={(e) => updateLine(line.key, { description: e.target.value })}
                          placeholder="(optional)"
                          aria-label={`Description for line ${idx + 1}`}
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeLine(line.key)}
                          disabled={lines.length <= 2}
                          aria-label={`Remove line ${idx + 1}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                {/* Lot F8-06 : les totaux sont un PIED de tableau (`<tfoot>` +
                    `<th scope="row">`), pas une ligne de plus dans le corps. */}
                <tfoot>
                  <tr className="border-t-2 border-border-strong font-semibold">
                    <th scope="row" className="px-2 py-2 text-right font-semibold">Totals</th>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">{fmt(totals.debit)}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">{fmt(totals.credit)}</td>
                    <td className="px-2 py-2 text-xs" data-testid="je-modal-balance-state">
                      {totals.balanced ? (
                        <span className="text-success"><span aria-hidden>✓ </span>Balanced</span>
                      ) : (
                        <span className="text-danger-as-text">
                          <span aria-hidden>✗ </span>Off by {fmt(Math.abs(totals.debit - totals.credit))}
                        </span>
                      )}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={addLine}
              className="inline-flex items-center gap-1"
              data-testid="je-modal-add-line"
            >
              <Plus className="h-3 w-3" aria-hidden /> Add line
            </Button>

            <label className="flex flex-col text-sm max-w-xs">
              Manager PIN (6 digits)
              <PinField
                value={pin}
                onValueChange={setPin}
                data-testid="je-modal-pin"
              />
            </label>

            {needsSecondApprover(totals.debit) && (
              <SecondApproverField
                permission="accounting.je.create_manual"
                approverId={approverId}
                onApproverIdChange={setApproverId}
                pin={approverPin}
                onPinChange={setApproverPin}
              />
            )}

            <p className="rounded border border-border-subtle bg-surface-inert p-3 text-xs text-text-muted" data-testid="je-modal-irreversible">
              Posting is final: the entry goes straight to the ledger and cannot be edited or deleted.
              A mistake is corrected with a new entry that reverses it.
            </p>
          </div>
        )}

        {error !== null && (
          <div
            role="alert"
            className="rounded border border-red bg-red-soft px-3 py-2 text-sm text-red"
            data-testid="je-modal-error"
          >
            {error}
          </div>
        )}

        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={createJe.isPending}>
            Cancel
          </Button>
          {step === 1 && (
            <Button variant="ink" onClick={handleNext} data-testid="je-modal-next">Next →</Button>
          )}
          {step === 2 && (
            <>
              <Button variant="ghost" onClick={() => setStep(1)} disabled={createJe.isPending}>
                ← Back
              </Button>
              <Button
                variant="ink"
                onClick={handleSubmit}
                disabled={createJe.isPending || blockReason !== null}
                aria-describedby={blockReason !== null ? 'je-modal-block-reason' : undefined}
                data-testid="je-modal-submit"
              >
                {createJe.isPending ? 'Posting…' : 'Post entry'}
              </Button>
            </>
          )}
        </DialogFooter>
        {step === 2 && blockReason !== null && (
          <p id="je-modal-block-reason" className="text-right text-xs text-text-muted" data-testid="je-modal-block-reason">
            {blockReason}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
