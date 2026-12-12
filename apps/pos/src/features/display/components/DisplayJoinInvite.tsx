// apps/pos/src/features/display/components/DisplayJoinInvite.tsx
//
// Écran client LOCAL, pendant la saisie d'une commande sans client rattaché :
// invitation à devenir membre du programme de fidélité (ADR-064). Un seul
// message, court et commercial (choisi par Mamat le 2026-12-12) : pas de règle
// des points ni de carte à points sur l'écran. La grande cible ouvre le pavé
// du téléphone ; un numéro inconnu passe par la création rapide côté caisse,
// la même cible sert donc à s'inscrire et à se faire reconnaître.

import type { JSX } from 'react';
import { cn } from '@breakery/ui';

export const JOIN_INVITE_TEXT = 'Not a member yet? Join now and enjoy your favourite pastries for free';

export interface DisplayJoinInviteProps {
  /** Ouvre le pavé du téléphone. */
  onJoin: () => void;
  /** Classes du bouton, partagées avec le pavé (cible tactile, aplat or). */
  buttonClassName: string;
}

export function DisplayJoinInvite({ onJoin, buttonClassName }: DisplayJoinInviteProps): JSX.Element {
  return (
    <section
      className="mt-4 rounded-3xl border border-gold-soft bg-bg-elevated px-8 py-6 flex flex-col gap-5"
      aria-labelledby="display-join-title"
      data-testid="display-join-invite"
    >
      <h2 id="display-join-title" className="font-display text-3xl text-text-primary text-center">
        {JOIN_INVITE_TEXT}
      </h2>
      <button type="button" onClick={onJoin} data-testid="display-phone-cta" className={cn(buttonClassName, 'w-full')}>
        Enter your phone number
      </button>
    </section>
  );
}
