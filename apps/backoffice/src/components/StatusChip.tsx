// apps/backoffice/src/components/StatusChip.tsx
//
// La pastille d'état du back-office Finance (audit Finance du 2026-11-30, lot F8-03).
//
// POURQUOI UN COMPOSANT BO ET NON UNE VARIANTE DU `Badge` PARTAGÉ. Le `Badge` de
// `@breakery/ui` sert aussi la caisse : changer une de ses variantes changerait
// le POS. Ce composant vit donc ici, et le `Badge` reste intact.
//
// CE QU'IL CORRIGE. Les dépenses « approved » et « paid » portaient la même
// variante `default`, soit un APLAT D'OR identique pour deux états distincts —
// ce que The Ink-Not-Gold Rule interdit (DESIGN.md : un badge porte son état
// « par le liseré et par le texte »). Ici chaque ton a son texte et son liseré,
// sur un fond OPAQUE : la feuille blanche (`bg-bg-elevated`).
//
// WORST-GROUND (DESIGN.md). Le chip tonal du `Badge` compose une teinte à 12 %
// avec son support ; mesurée depuis les tokens le 2026-11-30, elle tombe à
// 4,00:1 (succès, avertissement) et 4,15:1 (info) sur un point de grille
// `#dfddd6`. Un fond opaque rend le ratio indépendant du support. Texte sur la
// feuille blanche `#ffffff`, calculé depuis `packages/ui/src/tokens/colors.css` :
//   neutral  --text-secondary #55524c   7,78:1
//   info     --blue-info      #26618d   6,61:1
//   success  --green-base     #156d49   6,33:1
//   warning  --amber-warn     #845611   6,32:1
//   danger   --red-base       #b03029   6,36:1
// Le liseré `border-border-strong` du ton neutre vaut 3,83:1 sur la feuille.

import type { HTMLAttributes } from 'react';
import { cn } from '@breakery/ui';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONE: Record<StatusTone, string> = {
  neutral: 'border-border-strong text-text-secondary',
  info:    'border-info text-info',
  success: 'border-success text-success',
  warning: 'border-warning text-warning',
  danger:  'border-danger text-danger-as-text',
};

export interface StatusChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone: StatusTone;
}

export function StatusChip({ tone, className, ...props }: StatusChipProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-sm border bg-bg-elevated px-2 py-0.5 text-xs font-semibold',
        TONE[tone],
        className,
      )}
      {...props}
    />
  );
}
