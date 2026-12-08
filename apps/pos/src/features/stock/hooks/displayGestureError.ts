// apps/pos/src/features/stock/hooks/displayGestureError.ts
//
// Erreur commune des gestes de vitrine de la caisse (perte, ajustement).
// Le retour en cuisine a quitté la caisse (ADR-058, décision 4 : le caissier
// fait la mise en vitrine et déclare des pertes, rien d'autre).

/** Shared error type for all POS display gestures. */
export class DisplayGestureError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
    this.name = 'DisplayGestureError';
  }
}
