/**
 * Commande tablette pas encore prise en charge par une caisse. Une commande
 * reprise reste `pending_payment` (ADR-022, décision du 2026-12-03) : c'est
 * l'absence de session qui distingue l'attente de la prise en charge.
 */
export function isAwaitingPickup(row: {
  status: string;
  created_via?: string;
  session_id?: string | null;
}): boolean {
  return row.created_via === 'tablet' && row.status === 'pending_payment' && row.session_id == null;
}
