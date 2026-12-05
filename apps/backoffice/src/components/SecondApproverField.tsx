// apps/backoffice/src/components/SecondApproverField.tsx
//
// ADR-055 règle 6 : le champ « second profil » commun aux trois dialogues
// (écriture manuelle, mouvement de caisse, ajustement B2B). La personne qui
// approuve se choisit dans la liste puis tape elle-même son PIN. La liste vient
// du serveur (famille `list_second_approvers`) : profils actifs, autres que
// l'appelant, porteurs de la même permission. Le serveur revérifie tout.

import { useId, type JSX } from 'react';
import { PinField } from './PinField.js';
import { FOCUS_RING } from './focusRing.js';
import { useSecondApprovers, type SecondApproverPermission } from '@/hooks/useSecondApprovers.js';

const selectCls =
  `h-touch-min w-full rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`;

export interface SecondApproverFieldProps {
  permission:          SecondApproverPermission;
  approverId:          string;
  onApproverIdChange:  (id: string) => void;
  pin:                 string;
  onPinChange:         (pin: string) => void;
}

export function SecondApproverField({
  permission, approverId, onApproverIdChange, pin, onPinChange,
}: SecondApproverFieldProps): JSX.Element {
  const reactId = useId();
  const selectId = `${reactId}-approver`;
  const pinId = `${reactId}-pin`;
  const hintId = `${reactId}-hint`;
  const approvers = useSecondApprovers(permission, true);
  const list = approvers.data ?? [];

  return (
    <fieldset
      className="space-y-2 rounded-md border border-border-strong p-3"
      aria-describedby={hintId}
      data-testid="second-approver-field"
    >
      <legend className="px-1 text-sm font-semibold text-text-primary">Second approval</legend>
      <p id={hintId} className="text-xs text-text-secondary">
        Above IDR 1,000,000, a second person must approve. They pick their name and type their own PIN.
      </p>

      <label htmlFor={selectId} className="block text-sm">
        Approved by
      </label>
      <select
        id={selectId}
        className={selectCls}
        value={approverId}
        onChange={(e) => onApproverIdChange(e.target.value)}
        disabled={approvers.isLoading}
        data-testid="second-approver-select"
      >
        <option value="">{approvers.isLoading ? 'Loading…' : 'Choose a person'}</option>
        {list.map((a) => (
          <option key={a.id} value={a.id}>{a.full_name} ({a.employee_code})</option>
        ))}
      </select>
      {approvers.isError && (
        <p role="alert" className="text-xs text-danger-as-text">The list of approvers could not be loaded. Close and retry.</p>
      )}
      {!approvers.isLoading && !approvers.isError && list.length === 0 && (
        <p className="text-xs text-text-secondary">No other person can approve this action. Ask the owner.</p>
      )}

      <label htmlFor={pinId} className="block text-sm">
        Their PIN
      </label>
      <PinField id={pinId} value={pin} onValueChange={onPinChange} data-testid="second-approver-pin" />
    </fieldset>
  );
}
