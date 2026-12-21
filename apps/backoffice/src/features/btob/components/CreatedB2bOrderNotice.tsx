// apps/backoffice/src/features/btob/components/CreatedB2bOrderNotice.tsx
//
// Après la création d'une commande B2B (lot D, 2026-12-16) : le dialogue se
// ferme, et la page dit ce qui vient d'être créé — numéro de commande, numéro
// de facture — avec un lien vers la fiche. Avant, rien ne restait à l'écran :
// il fallait retrouver la commande dans la liste pour connaître sa facture.

import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { FOCUS_RING } from '@/components/focusRing.js';
import type { CreateB2bOrderResult } from '../hooks/useCreateB2bOrder.js';

export interface CreatedB2bOrderNoticeProps {
  created: Pick<CreateB2bOrderResult, 'order_id' | 'order_number' | 'invoice_number'>;
  onDismiss: () => void;
}

export function CreatedB2bOrderNotice({ created, onDismiss }: CreatedB2bOrderNoticeProps): JSX.Element {
  return (
    <div
      role="status"
      data-testid="b2b-order-created"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-success bg-success-soft px-4 py-3 text-sm text-text-primary"
    >
      <span>
        B2B order <span className="font-data font-semibold tabular-nums">{created.order_number}</span> created
        {created.invoice_number ? (
          <> — invoice <span className="font-data font-semibold tabular-nums">{created.invoice_number}</span></>
        ) : null}
        .
      </span>
      <span className="flex items-center gap-3">
        <Link
          to={`/backoffice/b2b/orders/${created.order_id}`}
          className={`rounded-sm font-medium text-text-primary underline underline-offset-4 ${FOCUS_RING}`}
        >
          Open order
        </Link>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className={`rounded-sm p-1 text-text-secondary hover:bg-surface-4 ${FOCUS_RING}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </span>
    </div>
  );
}
