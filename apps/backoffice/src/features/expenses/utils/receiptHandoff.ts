// apps/backoffice/src/features/expenses/utils/receiptHandoff.ts
//
// Lot F7-03 (audit Finance 2026-11-30) — le justificatif choisi À LA CRÉATION.
//
// Le formulaire de nouvelle dépense disait « enregistrez d'abord le brouillon,
// joignez la facture ensuite ». Un manager interrompu entre les deux laissait
// un brouillon sans facture. Le fichier se choisit désormais dans le
// formulaire ; il ne part pas plus tôt pour autant : l'envoi passe toujours par
// le circuit idempotent de la fiche (`useExpenseReceipt`), qui exige
// l'identifiant de la dépense. Ce module est le relais entre les deux pages.
//
// Le relais vit EN MÉMOIRE de l'onglet, jamais dans l'historique ni dans le
// stockage : un `File` n'a rien à faire dans `history.state`, et une facture ne
// doit pas survivre à la fermeture de l'onglet. Il est à usage unique, attaché
// au profil qui l'a déposé : une session changée ne récupère pas le fichier
// d'une autre. Un relais perdu (rechargement) ne perd que le fichier — le
// brouillon est enregistré, la fiche dit « No receipt attached » et propose
// d'en choisir un.

interface Handoff { file: File; profile: string | undefined }

const handoffs = new Map<string, Handoff>();

export function offerReceiptHandoff(expenseId: string, file: File, profile: string | undefined): void {
  handoffs.set(expenseId, { file, profile });
}

/** Rend le fichier une seule fois, et seulement au profil qui l'a déposé. */
export function takeReceiptHandoff(expenseId: string, profile: string | undefined): File | undefined {
  const entry = handoffs.get(expenseId);
  if (entry === undefined) return undefined;
  handoffs.delete(expenseId);
  return entry.profile === profile ? entry.file : undefined;
}
