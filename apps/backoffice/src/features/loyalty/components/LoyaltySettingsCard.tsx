// apps/backoffice/src/features/loyalty/components/LoyaltySettingsCard.tsx
//
// ADR-064 — réglages du programme de fidélité, posés sur la page Loyalty : le
// propriétaire règle le programme là où il en voit les membres et les soldes.
// Trois nombres (montant par point, points par bon, valeur du bon), écrits par
// set_loyalty_settings_v1. Lecture seule sans settings.update ; la RPC refuse
// de toute façon (42501).

import { useEffect, useState, type JSX } from 'react';
import { toast } from 'sonner';
import { Input } from '@breakery/ui';
import { formatCurrency } from '@breakery/utils';
import type { LoyaltyConfig } from '@breakery/domain';
import { Button, Card } from '@/components/BackofficeUi.js';
import { useAuthStore } from '@/stores/authStore.js';
import {
  loyaltySettingsFieldError,
  useLoyaltySettings,
  useSetLoyaltySettings,
} from '../hooks/useLoyaltySettings.js';

type Draft = Record<keyof LoyaltyConfig, string>;

const FIELDS: readonly { key: keyof LoyaltyConfig; label: string; unit: string }[] = [
  { key: 'trancheAmount',    label: 'Points threshold', unit: 'IDR per point' },
  { key: 'pointsPerVoucher', label: 'Points per voucher', unit: 'points' },
  { key: 'voucherValue',     label: 'Voucher value', unit: 'IDR' },
];

const toDraft = (c: LoyaltyConfig): Draft => ({
  trancheAmount: String(c.trancheAmount),
  pointsPerVoucher: String(c.pointsPerVoucher),
  voucherValue: String(c.voucherValue),
});

export function LoyaltySettingsCard(): JSX.Element {
  const canUpdate = useAuthStore((s) => s.hasPermission('settings.update'));
  const settings = useLoyaltySettings();
  const save = useSetLoyaltySettings();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Resynchronise le brouillon à chaque nouvelle lecture serveur.
  useEffect(() => {
    if (settings.data) setDraft(toDraft(settings.data));
  }, [settings.data]);

  const values = draft
    ? { trancheAmount: Number(draft.trancheAmount), pointsPerVoucher: Number(draft.pointsPerVoucher), voucherValue: Number(draft.voucherValue) }
    : null;
  const errors = values
    ? Object.fromEntries(FIELDS.map((f) => [f.key, loyaltySettingsFieldError(f.key, values[f.key])])) as Record<keyof LoyaltyConfig, string | null>
    : null;
  const valid = errors !== null && FIELDS.every((f) => errors[f.key] === null);
  const dirty = values !== null && settings.data !== undefined
    && FIELDS.some((f) => values[f.key] !== settings.data[f.key]);

  async function handleSave(): Promise<void> {
    if (!values || !valid || !dirty) return;
    setSaveError(null);
    try {
      await save.mutateAsync(values);
      toast.success('Loyalty settings saved.');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'The loyalty settings could not be saved. Please retry.');
    }
  }

  return (
    <Card variant="default" padding="sm" data-testid="loyalty-settings">
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-medium text-text-primary">Programme settings</h2>
          {values && valid ? (
            <p className="text-xs text-text-secondary" data-testid="loyalty-settings-summary">
              1 point per {formatCurrency(values.trancheAmount)} spent · {values.pointsPerVoucher} points
              = a {formatCurrency(values.voucherValue)} voucher.
            </p>
          ) : (
            <p className="text-xs text-text-secondary">Points earned per order and the voucher they buy.</p>
          )}
        </div>
        {settings.isError && (
          <p role="alert" className="text-sm text-danger">Loyalty settings could not be loaded.</p>
        )}
        <div className="flex flex-wrap items-start gap-4">
          {FIELDS.map((f) => {
            const error = errors?.[f.key] ?? null;
            const id = `loyalty-${f.key}`;
            return (
              <div key={f.key} className="space-y-1">
                <label htmlFor={id} className="block text-sm font-medium">{f.label}</label>
                <div className="flex items-center gap-2">
                  <Input
                    id={id}
                    type="number"
                    min={1}
                    step={1}
                    className="w-36 tabular-nums"
                    disabled={!canUpdate || draft === null || save.isPending}
                    value={draft?.[f.key] ?? ''}
                    aria-invalid={error !== null}
                    {...(error !== null ? { 'aria-describedby': `${id}-error` } : {})}
                    onChange={(e) => setDraft((d) => (d ? { ...d, [f.key]: e.target.value } : d))}
                  />
                  <span className="text-xs text-text-muted">{f.unit}</span>
                </div>
                {error !== null && (
                  <p id={`${id}-error`} className="text-xs text-danger">{error}</p>
                )}
              </div>
            );
          })}
        </div>
        {saveError !== null && (
          <p role="alert" className="text-sm text-danger" data-testid="loyalty-settings-error">{saveError}</p>
        )}
        {canUpdate ? (
          <div className="flex justify-end">
            <Button
              variant="ink"
              size="sm"
              onClick={() => { void handleSave(); }}
              disabled={!valid || !dirty || save.isPending}
              data-testid="loyalty-settings-save"
            >
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-text-muted">Changing these settings requires the settings permission.</p>
        )}
      </div>
    </Card>
  );
}
