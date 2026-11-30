// apps/backoffice/src/routes/LegacyRedirect.tsx
//
// Lot F4-01 (audit Finance 2026-11-30) — une page qui déménage ne casse aucun
// lien. L'ancienne adresse rend cette redirection, qui REPORTE la requête et
// l'ancre : `/backoffice/reports/pb1?month=10&year=2026` mène au même mois sur
// `/backoffice/finance/pb1`. `replace` : l'ancienne adresse ne reste pas dans
// l'historique, sinon le bouton Retour y renverrait — et donc ici — en boucle.

import type { JSX } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

export function LegacyRedirect({ to }: { to: string }): JSX.Element {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
}
