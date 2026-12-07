// apps/backoffice/src/features/inventory/components/DisplayDayReviewPanel.tsx
//
// ADR-058, lot L3 — revue d'un jour de comptage de vitrine au back-office
// (spécification 058x, 6.4 à 6.8, 7 et 8), sur `get_display_day_review_v1`.
//
// Lecture : propriétaire, ou détenteur de `reports.inventory.read` (famille
// `can_view_stock`, même droit que le serveur). Gestes — correction du
// comptage et activation du comptage bloquant — propriétaire seul ; le
// serveur revérifie (`owner_required`). La caisse ne voit jamais ces
// quantités (décision 3) : elles ne se lisent qu'ici.

import { useState, type JSX } from 'react';
import { formatDateTimeShortWita, todayIsoDate } from '@breakery/utils';
import { Input } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import { useAuthStore } from '@/stores/authStore.js';
import { displayErrorText } from '../displayErrors.js';
import { nextIsoDate, type ReviewClosing } from '../displayDayReview.js';
import { useDisplayDayReview } from '../hooks/useDisplayDayReview.js';
import { DisplayDayCountTable } from './DisplayDayCountTable.js';
import { DisplayCountCorrectionForm } from './DisplayCountCorrectionForm.js';
import { DisplayCountActivation } from './DisplayCountActivation.js';
import { DelightReserveSection } from './DelightReserveSection.js';

function CountHeader({ closing }: { closing: ReviewClosing }): JSX.Element {
  return (
    <div className="space-y-1 text-sm" data-testid="display-count-header">
      <p>
        Counted by <span className="font-medium">{closing.recorded_by_name ?? 'Unknown'}</span>{' '}
        on {formatDateTimeShortWita(closing.recorded_at)} · Revision {closing.revision}
        {closing.corrected_at !== null && ` (corrected ${formatDateTimeShortWita(closing.corrected_at)})`}
      </p>
      <p>
        {closing.complete
          ? <span className="font-semibold text-success">Count complete</span>
          : <span className="font-semibold text-danger-as-text">Count incomplete: remarks on missing pieces are still due</span>}
      </p>
      {closing.history.length > 1 && (
        <details>
          <summary className="cursor-pointer text-text-secondary">Count history</summary>
          <ul className="mt-2 space-y-1">
            {closing.history.map((h) => (
              <li key={h.closing_id}>
                Revision {h.revision} · {h.recorded_by_name ?? 'Unknown'} · {formatDateTimeShortWita(h.recorded_at)}
                {h.correction_reason !== null && ` · ${h.correction_reason}`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function DisplayDayReviewPanel(): JSX.Element | null {
  const owner = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN');
  const canRead = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN' || s.hasPermission('reports.inventory.read'));
  const [day, setDay] = useState(todayIsoDate);
  const [correcting, setCorrecting] = useState(false);
  const review = useDisplayDayReview(day, canRead);

  if (!canRead) return null;
  const data = review.data;

  return (
    <section className="space-y-4 rounded-md border border-border-subtle p-4" aria-label="Display count review">
      <h2 className="font-semibold">Display count review</h2>
      <p className="text-sm text-text-secondary">
        Evening display count per business day. Losses stay in Stock declarations for approval.
      </p>
      <label className="block max-w-xs text-sm">Business day
        <Input type="date" max={todayIsoDate()} value={day}
          onChange={(event) => { setDay(event.target.value); setCorrecting(false); }} />
      </label>

      {review.isLoading && <p role="status">Loading the display count…</p>}
      {review.error !== null && <p role="alert" className="text-sm text-danger-as-text">{displayErrorText(review.error)}</p>}

      {data !== undefined && (
        <>
          <DisplayCountActivation active={data.count_active} owner={owner} day={data.business_day} hasCount={data.closing !== null} />

          {data.closing === null
            ? <p className="text-sm">No display count recorded for this day.</p>
            : (
              <div className="space-y-3">
                <CountHeader closing={data.closing} />
                <DisplayDayCountTable items={data.items} />
                {owner && data.items.length > 0 && (correcting
                  ? <DisplayCountCorrectionForm key={data.closing.latest_closing_id} closing={data.closing} items={data.items}
                      onDone={() => { setCorrecting(false); }} />
                  : <Button variant="secondary" size="sm" onClick={() => { setCorrecting(true); }}>Correct this count</Button>)}
              </div>
            )}

          <DelightReserveSection day={data.business_day} nextDay={nextIsoDate(data.business_day)}
            created={data.delight_reserve_created} ofDay={data.delight_reserve_of_day} shortfalls={data.replay_shortfalls} />
        </>
      )}
    </section>
  );
}
