// apps/backoffice/src/features/accounting/components/AccountLedgerLink.tsx
//
// Lot F2 (audit Finance) — un code de compte qui ouvre son grand livre.
//
// Le plan comptable et les mappings rendaient le code en texte inerte, alors
// que le helper de drill-down savait déjà construire l'URL du grand livre.
// Le lien n'apparaît que si le compte a un grand livre lisible :
//   · le lecteur a le droit de la route (`accounting.gl.read`) ;
//   · le compte est imputable (un compte de regroupement ne porte aucune ligne) ;
//   · son id est connu (un mapping ne porte que le code).
// Sinon le code reste du texte, tel qu'avant.

import type { JSX } from 'react';
import { useAuthStore } from '@/stores/authStore.js';
import { DrilldownLink } from '@/features/reports/components/DrilldownLink.js';

export interface AccountLedgerLinkProps {
  code: string;
  accountId: string | null | undefined;
  /** Faux pour un compte de regroupement : il n'a pas de grand livre. */
  postable?: boolean;
  'data-testid'?: string;
}

export function AccountLedgerLink({
  code,
  accountId,
  postable = true,
  'data-testid': testId,
}: AccountLedgerLinkProps): JSX.Element {
  const canRead = useAuthStore((s) => s.hasPermission('accounting.gl.read'));
  if (!canRead || !postable || accountId === null || accountId === undefined || accountId === '') {
    return <span className="font-mono" data-testid={testId}>{code}</span>;
  }
  return (
    <span data-testid={testId}>
      <DrilldownLink
        entity="account"
        id={accountId}
        icon={false}
        className="font-mono"
        label={code}
      />
    </span>
  );
}
