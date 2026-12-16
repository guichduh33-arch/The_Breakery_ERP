// apps/backoffice/src/features/btob/b2bPaymentProof.ts
//
// Justificatif d'un règlement B2B (record_b2b_payment_v8, migration
// 20261216000002) : bucket privé `b2b-payment-proofs`, 5 Mo, JPEG, PNG ou PDF
// uniquement (allowed_mime_types du bucket ; PNG ajouté par la revue du
// 2026-12-16, les captures d'écran de virement étant souvent en PNG). Le chemin
// est imposé par la policy d'insertion et revérifié par la RPC :
//   payments/<client>/<uuid>.(jpg|jpeg|png|pdf)
// L'uuid est la clé d'idempotence de la tentative, comme pour les factures
// fournisseurs (usePoInvoice) : un rejeu vise le même objet, jamais un doublon.
//
// Le fichier n'est téléversé qu'après un premier appel de la RPC sans fichier
// présent : la RPC contrôle l'existence du justificatif en dernier, donc un
// règlement refusé (période, trop-perçu, imputation…) ne laisse aucun objet.
// Un objet peut encore rester orphelin si le rejeu échoue après le
// téléversement (règle changée entre-temps, abandon) : la policy interdit la
// suppression, la purge est donc une tâche d'exploitation (service_role).

export const B2B_PAYMENT_PROOF_BUCKET = 'b2b-payment-proofs';
export const B2B_PAYMENT_PROOF_ACCEPT = 'image/jpeg,image/png,application/pdf';
export const B2B_PAYMENT_PROOF_MAX_SIZE = 5 * 1024 * 1024;

export type B2bPaymentProofMime = 'image/jpeg' | 'image/png' | 'application/pdf';

const PROOF_EXTENSION: Readonly<Record<B2bPaymentProofMime, string>> = {
  'image/jpeg':      '.jpg',
  'image/png':       '.png',
  'application/pdf': '.pdf',
};

export interface B2bPaymentProofMeta {
  mime:   B2bPaymentProofMime;
  size:   number;
  sha256: string;
}

function isProofMime(type: string): type is B2bPaymentProofMime {
  return Object.prototype.hasOwnProperty.call(PROOF_EXTENSION, type);
}

/** Message d'erreur affichable, ou null quand le fichier est acceptable. */
export function b2bPaymentProofError(file: File): string | null {
  if (!isProofMime(file.type)) return 'Choose a JPEG or PNG image, or a PDF file.';
  if (file.size === 0) return 'The proof file is empty.';
  if (file.size > B2B_PAYMENT_PROOF_MAX_SIZE) return 'The proof file is too large (max 5 MB).';
  return null;
}

/** Empreinte SHA-256 : un rejeu exige le même fichier que la tentative figée. */
export async function b2bPaymentProofMeta(file: File): Promise<B2bPaymentProofMeta> {
  const problem = b2bPaymentProofError(file);
  if (problem !== null) throw new Error(problem);
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { mime: file.type as B2bPaymentProofMime, size: file.size, sha256 };
}

/** Chemin de l'objet : la clé d'idempotence nomme le fichier. */
export function b2bPaymentProofPath(customerId: string, idempotencyKey: string, mime: B2bPaymentProofMime): string {
  return `payments/${customerId}/${idempotencyKey}${PROOF_EXTENSION[mime]}`;
}
