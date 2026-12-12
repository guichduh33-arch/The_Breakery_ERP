// apps/pos/src/features/display/components/DisplayJoinInvite.tsx
//
// Écran client LOCAL, pendant la saisie d'une commande sans client rattaché :
// invitation à devenir membre du programme de fidélité (ADR-064). Elle porte
// les deux règles que le client retient (un point par tranche, un bon au bout
// de la carte), une carte à points dessinée, et la grande cible qui ouvre le
// pavé du téléphone. Un numéro inconnu passe par la création rapide côté
// caisse : la même cible sert donc à s'inscrire et à se faire reconnaître.
//
// Les règles viennent des réglages diffusés par la caisse ; à défaut, celles
// de l'ADR. L'écran n'interroge rien. Seul le montant du bon porte l'or
// (Règle de l'Encre Rare : l'or appartient au montant).

import type { JSX } from 'react';
import { Gift } from 'lucide-react';
import { Currency, SectionLabel, cn } from '@breakery/ui';
import type { LoyaltyConfig } from '@breakery/domain';

/** Au-delà, la carte dessinée deviendrait illisible : on ne garde que le texte. */
export const MAX_DRAWN_STAMPS = 12;

export interface DisplayJoinInviteProps {
  program: LoyaltyConfig;
  /** Ouvre le pavé du téléphone. */
  onJoin: () => void;
  /** Classes du bouton, partagées avec le pavé (cible tactile, aplat or). */
  buttonClassName: string;
}

function StampCard({ count }: { count: number }): JSX.Element {
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-hidden="true" data-testid="display-join-stamps">
      {Array.from({ length: count }, (_, idx) => {
        const last = idx === count - 1;
        return (
          <li
            key={idx}
            className={cn(
              'h-9 w-9 rounded-full grid place-items-center border-2',
              last ? 'border-gold bg-gold text-gold-fg' : 'border-gold-soft bg-bg-base',
            )}
          >
            {last && <Gift className="h-5 w-5" strokeWidth={2.25} />}
          </li>
        );
      })}
    </ol>
  );
}

export function DisplayJoinInvite({ program, onJoin, buttonClassName }: DisplayJoinInviteProps): JSX.Element {
  const { trancheAmount, pointsPerVoucher, voucherValue } = program;
  return (
    <section
      className="mt-4 rounded-3xl border border-gold-soft bg-bg-elevated px-8 py-6 flex flex-col gap-4"
      aria-labelledby="display-join-title"
      data-testid="display-join-invite"
    >
      <div className="space-y-1">
        <SectionLabel size="sm">Loyalty card · Free</SectionLabel>
        <h2 id="display-join-title" className="font-display text-3xl text-text-primary">
          Not a member yet? Join for free
        </h2>
        <p className="text-xl text-text-secondary" data-testid="display-join-rules">
          1 point every <Currency amount={trancheAmount} className="text-text-primary" />.{' '}
          {pointsPerVoucher} points = a <Currency amount={voucherValue} emphasis="gold" /> voucher.
        </p>
      </div>
      {pointsPerVoucher <= MAX_DRAWN_STAMPS && <StampCard count={pointsPerVoucher} />}
      <button type="button" onClick={onJoin} data-testid="display-phone-cta" className={cn(buttonClassName, 'w-full')}>
        Join now — enter your phone number
      </button>
      <p className="text-center text-base text-text-muted">
        Already a member? Enter your number to earn points.
      </p>
    </section>
  );
}
