// apps/pos/src/features/cart/DisplayPhoneAttach.tsx
//
// ADR-064 décision 6 — panneau CAISSE, non bloquant, qui apparaît quand le
// client a tapé son téléphone sur l'écran client. Le caissier voit le nom
// complet et le téléphone masqué, confirme le nom avec le client, puis touche
// « Attach » ; « Not them » annule. Aucun rattachement sans ce geste.
// Le panneau flotte au-dessus de la caisse sans la recouvrir : la vente continue.

import { Phone, UserPlus, X } from 'lucide-react';
import type { JSX } from 'react';
import { cn } from '@breakery/ui';
import { maskPhone } from '@/features/display/phoneEntry';
import type { CustomerWithCategory } from '@/stores/cartTypes';
import { useDisplayPhoneRequests } from './hooks/useDisplayPhoneRequests';

export interface DisplayPhoneAttachProps {
  findFn: (phone: string) => Promise<CustomerWithCategory[]>;
  attachFn: (customer: CustomerWithCategory) => Promise<boolean>;
  /** Ouvre la création rapide existante, téléphone prérempli. */
  onCreateWithPhone: (phone: string) => void;
}

const ACTION = cn(
  'h-touch-comfy px-5 inline-flex items-center justify-center gap-2 rounded-md text-sm font-bold uppercase tracking-widest',
  'transition-colors duration-fast motion-reduce:transition-none disabled:opacity-50 disabled:pointer-events-none',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
);
const SECONDARY = cn(ACTION, 'bg-bg-overlay border border-border-subtle text-text-primary hover:bg-surface-4');

export function DisplayPhoneAttach({ findFn, attachFn, onCreateWithPhone }: DisplayPhoneAttachProps): JSX.Element | null {
  const { request, attach, dismiss, handOffToCreate } = useDisplayPhoneRequests({ findFn, attachFn });
  if (!request) return null;

  const titleId = `display-phone-title-${request.requestId}`;
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-testid="display-phone-attach"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-gold bg-bg-elevated shadow-lg p-5 space-y-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Phone className="h-5 w-5 text-gold shrink-0" aria-hidden />
          <h2 id={titleId} className="font-bold text-lg text-text-primary">
            Customer display · {maskPhone(request.phone)}
          </h2>
        </div>
        <button type="button" onClick={dismiss} aria-label="Close"
          className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-overlay focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      {request.state === 'looking_up' && (
        <p role="status" className="text-text-secondary">Looking up the number…</p>
      )}

      {request.state === 'error' && (
        <div className="space-y-3">
          <p role="alert" className="text-danger-as-text">Customer lookup failed — check the connection.</p>
          <button type="button" className={SECONDARY} onClick={dismiss}>Dismiss</button>
        </div>
      )}

      {request.state === 'not_found' && (
        <div className="space-y-3">
          <p role="status" className="text-text-primary font-semibold">No customer with this number</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={cn(ACTION, 'bg-gold text-gold-fg hover:bg-gold-hover')}
              onClick={() => { const phone = handOffToCreate(); if (phone) onCreateWithPhone(phone); }}>
              <UserPlus className="h-4 w-4" aria-hidden />
              Create customer
            </button>
            <button type="button" className={SECONDARY} onClick={dismiss}>Dismiss</button>
          </div>
        </div>
      )}

      {request.state === 'matches' && (
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            Confirm the name with the customer before attaching.
          </p>
          <ul className="space-y-3" aria-label="Matching customers">
            {request.matches.map((customer) => (
              <li key={customer.id} className="rounded-xl border border-border-subtle bg-bg-base p-4 space-y-3"
                data-customer-id={customer.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold text-lg text-text-primary truncate">{customer.name}</p>
                  <p className="font-mono text-sm text-text-secondary shrink-0">{maskPhone(customer.phone)}</p>
                </div>
                <div className="flex gap-3">
                  <button type="button" disabled={request.attaching}
                    className={cn(ACTION, 'flex-1 bg-gold text-gold-fg hover:bg-gold-hover')}
                    onClick={() => { void attach(customer); }}
                    aria-label={`Attach ${customer.name}`}>
                    {request.attaching ? 'Attaching…' : 'Attach'}
                  </button>
                  {request.matches.length === 1 && (
                    <button type="button" className={cn(SECONDARY, 'flex-1')} onClick={dismiss}
                      disabled={request.attaching}>
                      Not them
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {request.matches.length > 1 && (
            <button type="button" className={cn(SECONDARY, 'w-full')} onClick={dismiss} disabled={request.attaching}>
              None of them
            </button>
          )}
        </div>
      )}
    </section>
  );
}
