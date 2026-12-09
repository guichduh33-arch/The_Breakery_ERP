// apps/pos/src/features/cart/CustomerBadge.tsx
//
// Session 14 / Phase 2.B — visual rebuild of the customer pill that sits inside
// the Active Order panel after a customer has been attached.
//
// Ref: docs/Design/caissapp/31-cart-takeout-customer-bronze.jpg
//
// Anatomy:
//   - Gold-outlined pill container (matches the OUTLINE-GOLD button family for
//     the empty "ADD CLIENT" CTA so attached / unattached states feel like the
//     same control swapping content).
//   - Colored avatar circle on the left, first initial inside (Inter bold).
//     Avatar color is derived from a stable hash of the customer id so each
//     customer keeps a recognizable hue across sessions (matches the green
//     "B" / blue "T" / blue "W" pattern in ref 50).
//   - Customer name (Inter semibold, primary text).
//   - Points sub-line (ADR-064 : plus de palier Bronze → Platinum, seul le
//     solde de points s'affiche, en mono, même à 0).
//   - Detach (X) on the far right, ghost icon button.
//
// Tokens only — no hardcoded hex values.

import { X } from 'lucide-react';
import type { JSX } from 'react';
import { cn } from '@breakery/ui';
import { formatIdr } from '@breakery/utils';
import { avatarTint } from '@/features/customers/avatarTint';
import type { CustomerWithCategory } from '@/stores/cartStore';

interface CustomerBadgeProps {
  customer: CustomerWithCategory;
  onDetach: () => void;
}

function firstInitial(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) return '?';
  return trimmed.charAt(0).toUpperCase();
}

export function CustomerBadge({ customer, onDetach }: CustomerBadgeProps): JSX.Element {
  const tint = avatarTint(customer.id);
  const initial = firstInitial(customer.name);

  return (
    <div
      className={cn(
        'flex items-center gap-3 px-3 py-2.5 rounded-md',
        'border border-gold bg-transparent',
      )}
      data-testid="customer-badge"
    >
      <span
        className={cn(
          'flex items-center justify-center h-9 w-9 rounded-full shrink-0',
          'text-sm font-semibold',
          tint,
        )}
        aria-hidden="true"
      >
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-text-primary truncate">
          {customer.name}
        </p>
        <p className="text-xs font-bold uppercase tracking-widest text-gold">
          Points
          <span className="ml-2 font-mono text-text-muted normal-case tracking-normal">
            {customer.loyalty_points.toLocaleString('id-ID')} pts
          </span>
        </p>
        {/* ADR-013 Lot 4 — solde d'avoir (snapshot search_customers_v4 ;
            optionnel : absent des snapshots persistés pré-v4). */}
        {(customer.store_credit_balance ?? 0) > 0 && (
          <p
            className="text-xs font-bold uppercase tracking-widest text-gold"
            data-testid="customer-store-credit"
          >
            Store Credit
            <span className="ml-2 font-mono text-text-muted normal-case tracking-normal">
              {formatIdr(customer.store_credit_balance ?? 0)}
            </span>
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onDetach}
        aria-label="Detach customer"
        className={cn(
          'shrink-0 inline-flex items-center justify-center h-11 w-11 rounded-md',
          'text-text-secondary hover:text-text-primary hover:bg-bg-overlay',
          'transition-colors duration-fast motion-reduce:transition-none',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
        )}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
