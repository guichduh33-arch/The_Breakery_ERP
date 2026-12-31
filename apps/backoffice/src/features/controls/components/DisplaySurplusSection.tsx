// apps/backoffice/src/features/controls/components/DisplaySurplusSection.tsx
//
// ADR-079 — pièces comptées en trop en vitrine : souvent une production jamais
// saisie. Montré au propriétaire seulement ; la caisse n'en sait rien.

import type { JSX } from 'react';
import { formatDateShortWita, formatQuantity } from '@breakery/utils';
import { controlsErrorText } from '../controlsContract.js';
import { useDisplaySurplus } from '../hooks/useDisplaySurplus.js';

const NUM = 'whitespace-nowrap p-2 text-right font-data tabular-nums';
const HEAD = 'whitespace-nowrap p-2 font-semibold';

export function DisplaySurplusSection({ day, week }: { day: string; week: boolean }): JSX.Element {
  const q = useDisplaySurplus(day, week);
  return (
    <section aria-labelledby="display-surplus-title" className="space-y-2">
      <h2 id="display-surplus-title" className="text-lg font-semibold">Extra pieces on display</h2>
      <p className="text-sm text-text-secondary">
        More pieces were counted than expected. The usual cause is a production that was never recorded.
        The POS does not show this.
      </p>
      {week && q.data !== undefined && q.data.countedDays > 0 && (
        <p className="text-sm">{q.data.countedDays} of 7 days counted.</p>
      )}
      {q.isLoading ? (
        <p role="status" className="text-sm text-text-muted">Loading extra pieces…</p>
      ) : q.error !== null ? (
        <p role="alert" className="text-sm text-danger-as-text">
          {controlsErrorText(q.error, 'The extra pieces could not be loaded. Try again.')}
        </p>
      ) : q.data === undefined ? (
        <p className="text-sm">Sign in again to view extra pieces.</p>
      ) : q.data.countedDays === 0 ? (
        <p className="text-sm">No display count was recorded for this {week ? 'week' : 'day'}.</p>
      ) : q.data.rows.length === 0 ? (
        <p className="text-sm">No extra pieces.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Products with more pieces counted than expected</caption>
            <thead>
              <tr className="text-text-secondary">
                {week && <th scope="col" className={`${HEAD} text-left`}>Day</th>}
                <th scope="col" className={`${HEAD} text-left`}>Product</th>
                <th scope="col" className={`${HEAD} text-right`}>Expected</th>
                <th scope="col" className={`${HEAD} text-right`}>Counted</th>
                <th scope="col" className={`${HEAD} text-right`}>Extra</th>
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((r) => (
                <tr key={`${r.business_day}/${r.product_id}`} className="border-t border-border-subtle">
                  {week && <td className="whitespace-nowrap p-2">{formatDateShortWita(r.business_day)}</td>}
                  <th scope="row" className="p-2 text-left font-medium">{r.product_name}</th>
                  <td className={NUM}>{formatQuantity(r.expected_qty, r.unit)}</td>
                  <td className={NUM}>{formatQuantity(r.counted_qty, r.unit)}</td>
                  <td className={`${NUM} font-semibold`}>{formatQuantity(r.surplus_qty, r.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
