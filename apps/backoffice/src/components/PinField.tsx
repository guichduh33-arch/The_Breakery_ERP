// apps/backoffice/src/components/PinField.tsx
//
// Le champ PIN commun des dialogues Finance (audit Finance du 2026-11-30, lot F8-07).
//
// POURQUOI UNE LONGUEUR UNIQUE. Les dialogues acceptaient 6, 8 ou 12 caractères
// selon l'écran, alors que le serveur n'en connaît qu'une : `create_user_v2` et
// `change_user_pin_v1` exigent exactement six chiffres (fait constaté sur la
// production V3 le 2026-11-30). Un champ qui laisse taper huit chiffres promet
// un PIN que la base ne peut pas contenir.
//
// Aucun PIN d'une autre longueur n'existe en usage : depuis la migration
// `pin_length_6` (2026-07-10), la création et le changement de PIN exigent six
// chiffres, et l'EF `auth-verify-pin` refuse au login tout PIN hors `^\d{6}$`.
//
// CE QUE LE CHAMP NE FAIT PAS. Il ne pose pas de `minLength` : la vérification
// appartient au serveur. Il ne transporte rien non plus — l'appelant garde
// son véhicule actuel (argument de RPC ou en-tête d'Edge Function).
//
// La coupe à six se fait APRÈS le filtre aux chiffres, pas par l'attribut
// `maxLength` du navigateur : un collage « 123 456 » donne « 123456 », pas
// « 12345 » (revue indépendante du lot F8).

import { forwardRef, type InputHTMLAttributes } from 'react';
import { Input, cn } from '@breakery/ui';

/** Longueur du PIN exigée par le serveur. */
export const PIN_LENGTH = 6;

export interface PinFieldProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'inputMode' | 'autoComplete' | 'maxLength' | 'minLength' | 'value' | 'onChange'
  > {
  value: string;
  /** Reçoit la saisie déjà filtrée aux chiffres. */
  onValueChange: (value: string) => void;
}

export const PinField = forwardRef<HTMLInputElement, PinFieldProps>(
  ({ value, onValueChange, className, ...props }, ref) => (
    <Input
      ref={ref}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onChange={(e) => onValueChange(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
      className={cn('font-data tracking-widest', className)}
      {...props}
    />
  ),
);
PinField.displayName = 'PinField';
