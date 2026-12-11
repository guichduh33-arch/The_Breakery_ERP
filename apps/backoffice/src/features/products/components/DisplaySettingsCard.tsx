// apps/backoffice/src/features/products/components/DisplaySettingsCard.tsx
//
// ADR-058, lot L3 — réglages de vitrine d'un produit (spécification 058x,
// section 2) : règle de fin de journée, durée maximale, alimentation et place
// au comptage du soir. Monté par la fiche produit, sous le panneau General,
// pour un produit enregistré comme produit de vitrine.
//
// Enregistrement à part du formulaire général (« Save changes » du bandeau) :
// `set_product_display_settings_v1`, réservée au propriétaire. Les autres
// rôles voient les réglages en lecture seule. Le serveur revérifie le droit.

import { useEffect, useId, useState, type FormEvent, type JSX } from 'react';
import { toast } from 'sonner';
import { Input, Select } from '@breakery/ui';
import { Button, Card } from '@/components/BackofficeUi.js';
import { SectionLabel } from '@/components/SectionLabel.js';
import { useAuthStore } from '@/stores/authStore.js';
import { displayErrorText } from '@/features/inventory/displayErrors.js';
import { useSetProductDisplaySettings } from '../hooks/useSetProductDisplaySettings.js';
import {
  COUNT_MODE_LABELS, COUNT_MODE_OPTIONS, DAY_END_RULE_HINTS, DAY_END_RULE_LABELS, DAY_END_RULE_OPTIONS,
  DISPLAY_FEED_LABELS, DISPLAY_FEED_OPTIONS, isCountMode, isDayEndRule, isDisplayFeed, parseMaxAgeHours,
  type ProductDisplaySettings,
} from '../displaySettings.js';

interface Props {
  productId: string;
  /** Réglages lus ; `undefined` = non lus (serveur plus ancien). */
  settings: ProductDisplaySettings | undefined;
}

interface Draft {
  day_end_rule: ProductDisplaySettings['day_end_rule'];
  max_age: string;
  feed: ProductDisplaySettings['feed'];
  count_mode: ProductDisplaySettings['count_mode'];
}

function toDraft(s: ProductDisplaySettings): Draft {
  return {
    day_end_rule: s.day_end_rule,
    max_age: s.max_age_hours === null ? '' : String(s.max_age_hours),
    feed: s.feed,
    count_mode: s.count_mode,
  };
}

export function DisplaySettingsCard({ productId, settings }: Props): JSX.Element {
  const owner = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN');
  const mutation = useSetProductDisplaySettings();
  const id = useId();
  const [draft, setDraft] = useState<Draft | null>(settings ? toDraft(settings) : null);
  const [error, setError] = useState<string | null>(null);

  // Resynchronise après un rechargement de la fiche (après enregistrement).
  useEffect(() => { setDraft(settings ? toDraft(settings) : null); setError(null); }, [settings]);

  if (settings === undefined || draft === null) {
    return (
      <Card padding="md" data-testid="display-settings-card">
        <SectionLabel as="h2" size="xs">Display settings</SectionLabel>
        <p className="mt-2 text-sm text-text-secondary">Display settings could not be read for this product.</p>
      </Card>
    );
  }

  const readOnly = !owner || mutation.isPending;
  const maxAge = parseMaxAgeHours(draft.max_age);
  const ageInvalid = maxAge === undefined;
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(settings));

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!owner || draft === null || !dirty || mutation.isPending) return;
    if (maxAge === undefined) { setError('Enter a whole number of hours greater than zero, or leave it blank for none.'); return; }
    setError(null);
    mutation.mutate(
      { productId, settings: { day_end_rule: draft.day_end_rule, max_age_hours: maxAge, feed: draft.feed, count_mode: draft.count_mode } },
      {
        onSuccess: () => { toast.success('Display settings saved.'); },
        onError: (e) => { setError(displayErrorText(e)); },
      },
    );
  }

  return (
    <Card padding="md" data-testid="display-settings-card">
      <form onSubmit={handleSubmit} aria-labelledby={`${id}-title`} noValidate>
        <h2 id={`${id}-title`} className="font-data text-sm font-bold uppercase tracking-widest text-text-muted">
          Display settings
        </h2>
        <p className="mt-1 text-xs text-text-secondary">
          How the end-of-day display count treats this product.
          {owner ? ' Saved separately from the product form.' : ' Only the owner can change these settings.'}
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor={`${id}-rule`} className="block"><SectionLabel as="span" size="xs">Day-end rule</SectionLabel></label>
            <Select id={`${id}-rule`} className="mt-1.5" value={draft.day_end_rule} disabled={readOnly}
              aria-describedby={`${id}-rule-hint`}
              onChange={(e) => { if (isDayEndRule(e.target.value)) setDraft({ ...draft, day_end_rule: e.target.value }); }}>
              {DAY_END_RULE_OPTIONS.map((v) => <option key={v} value={v}>{DAY_END_RULE_LABELS[v]}</option>)}
            </Select>
            <p id={`${id}-rule-hint`} className="mt-1.5 text-xs text-text-muted">{DAY_END_RULE_HINTS[draft.day_end_rule]}</p>
          </div>
          <div>
            <label htmlFor={`${id}-age`} className="block"><SectionLabel as="span" size="xs">Maximum age on display (hours)</SectionLabel></label>
            <Input id={`${id}-age`} className="mt-1.5 font-mono tabular-nums" type="number" inputMode="numeric" min={1} step={1}
              value={draft.max_age} disabled={readOnly} placeholder="None"
              aria-invalid={ageInvalid} aria-describedby={`${id}-age-hint`}
              onChange={(e) => { setDraft({ ...draft, max_age: e.target.value }); }} />
            <p id={`${id}-age-hint`} className="mt-1.5 text-xs text-text-muted">
              For information only. The evening count no longer declares older pieces as a loss: staff declare what they throw away.
            </p>
          </div>
          <div>
            <label htmlFor={`${id}-feed`} className="block"><SectionLabel as="span" size="xs">Display feed</SectionLabel></label>
            <Select id={`${id}-feed`} className="mt-1.5" value={draft.feed} disabled={readOnly}
              onChange={(e) => { if (isDisplayFeed(e.target.value)) setDraft({ ...draft, feed: e.target.value }); }}>
              {DISPLAY_FEED_OPTIONS.map((v) => <option key={v} value={v}>{DISPLAY_FEED_LABELS[v]}</option>)}
            </Select>
          </div>
          <div>
            <label htmlFor={`${id}-count`} className="block"><SectionLabel as="span" size="xs">Evening count</SectionLabel></label>
            <Select id={`${id}-count`} className="mt-1.5" value={draft.count_mode} disabled={readOnly}
              onChange={(e) => { if (isCountMode(e.target.value)) setDraft({ ...draft, count_mode: e.target.value }); }}>
              {COUNT_MODE_OPTIONS.map((v) => <option key={v} value={v}>{COUNT_MODE_LABELS[v]}</option>)}
            </Select>
          </div>
        </div>

        {error !== null && (
          <p role="alert" className="mt-4 rounded-md border border-danger bg-danger-soft px-3 py-2 text-sm text-danger-as-text">{error}</p>
        )}

        {owner && (
          <div className="mt-4 flex justify-end">
            <Button type="submit" variant="ink" size="sm" disabled={!dirty || ageInvalid || mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Save display settings'}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
