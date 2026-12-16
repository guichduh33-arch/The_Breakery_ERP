// apps/backoffice/src/features/btob/b2bOrderIdempotency.ts
//
// Clé d'idempotence de la création de commande B2B (lot D, 2026-12-16).
//
// create_b2b_order_v12 refuse une clé rejouée avec un autre client ou un autre
// panier (`idempotency_key_reused`). Après une erreur, deux cas :
//   · le formulaire n'a pas changé : on RENVOIE la même clé. Si la première
//     tentative avait en fait abouti (réponse perdue), le serveur rend la même
//     commande au lieu d'en créer une seconde ;
//   · le formulaire a changé : c'est une autre demande, elle prend une clé
//     neuve. Garder l'ancienne ferait refuser toute correction du panier.

export interface B2bOrderFingerprintInput {
  customerId: string;
  items: readonly { product_id: string; quantity: number }[];
  notes?: string | undefined;
  deliveryDate?: string | undefined;
}

/** Empreinte stable de ce qui est envoyé (le prix est résolu par le serveur, il n'y entre pas). */
export function b2bOrderFingerprint(input: B2bOrderFingerprintInput): string {
  return JSON.stringify([
    input.customerId,
    input.items.map((i) => [i.product_id, i.quantity]),
    input.notes ?? '',
    input.deliveryDate ?? '',
  ]);
}

/**
 * Clé à utiliser pour cet envoi. `sentFingerprint` est l'empreinte du dernier
 * envoi fait avec `currentKey` (`null` si la clé n'a jamais servi).
 */
export function resolveB2bOrderKey(
  currentKey: string,
  sentFingerprint: string | null,
  fingerprint: string,
  mint: () => string = () => crypto.randomUUID(),
): string {
  if (sentFingerprint === null || sentFingerprint === fingerprint) return currentKey;
  return mint();
}
