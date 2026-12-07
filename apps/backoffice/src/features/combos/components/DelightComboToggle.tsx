// apps/backoffice/src/features/combos/components/DelightComboToggle.tsx
//
// ADR-058, lot L3 — désigne le combo qui vend sur la réserve Delight
// (spécification 058x, section 2 et 5). Propriétaire seul ; les autres rôles
// voient l'état sans pouvoir le changer. Le geste s'enregistre tout de suite,
// par `set_delight_combo_v1`, sans attendre « Update Combo ».

import { useEffect, useId, useState, type JSX } from 'react';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/authStore.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { displayErrorText } from '@/features/inventory/displayErrors.js';
import { useSetDelightCombo } from '../hooks/useSetDelightCombo.js';

interface Props {
  comboId: string;
  isDelight: boolean;
}

export function DelightComboToggle({ comboId, isDelight }: Props): JSX.Element {
  const owner = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN');
  const mutation = useSetDelightCombo();
  const id = useId();
  const [value, setValue] = useState(isDelight);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setValue(isDelight); }, [isDelight]);

  function toggle(): void {
    if (!owner || mutation.isPending) return;
    const next = !value;
    setError(null);
    mutation.mutate({ comboId, isDelight: next }, {
      onSuccess: ({ isDelight: saved }) => {
        setValue(saved);
        toast.success(saved ? 'This combo now sells from the Morning Delight reserve.' : 'This combo no longer uses the Morning Delight reserve.');
      },
      onError: (e) => { setError(displayErrorText(e)); },
    });
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-bg-elevated p-6" data-testid="delight-combo-section">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id={`${id}-label`} className="font-data text-sm font-semibold uppercase tracking-widest text-text-secondary">
            Morning Delight combo
          </h2>
          <p id={`${id}-hint`} className="mt-1 text-xs text-text-secondary">
            Its display-case pastries come from the Morning Delight reserve: the previous evening&rsquo;s leftovers.
          </p>
          <p className="mt-1 text-xs text-text-muted">
            {owner ? 'Saved immediately, separately from Update Combo.' : 'Only the owner can change this setting.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          disabled={!owner || mutation.isPending}
          onClick={toggle}
          className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING} ${
            value ? 'border-gold bg-gold' : 'border-text-subtle bg-surface-4'
          }`}
        >
          <span
            aria-hidden
            className={`inline-block h-4 w-4 transform rounded-full border border-border-strong bg-bg-elevated transition-transform ${
              value ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
      {error !== null && (
        <p role="alert" className="mt-3 rounded-md border border-danger bg-danger-soft px-3 py-2 text-sm text-danger-as-text">{error}</p>
      )}
    </div>
  );
}
