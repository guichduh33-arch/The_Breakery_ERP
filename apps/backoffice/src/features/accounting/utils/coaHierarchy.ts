// apps/backoffice/src/features/accounting/utils/coaHierarchy.ts
//
// Lot F6-07 (audit Finance 2026-11-30) — hiérarchie du plan comptable.
//
// Le schéma n'a PAS de colonne parent (`accounts` : code, name, classe,
// `is_postable`… — cf. `types.generated.ts`). La hiérarchie est donc dérivée
// du CODE : un compte est l'enfant du plus long AUTRE code qui en est un
// préfixe strict ET qui est un compte de REGROUPEMENT (`is_postable = false`).
// Deux comptes postables ne se nichent jamais l'un sous l'autre : 11101
// « Safe » et 1110 « Cash to deposit » sont deux caisses sœurs, pas un parent
// et son enfant (revue F6, 2026-11-30). Sans regroupement préfixe, le compte
// est une racine : rien n'est inventé.

export interface CoaNodeInput {
  id:          string;
  code:        string;
  is_postable: boolean;
}

export interface CoaNode<T extends CoaNodeInput> {
  row:        T;
  depth:      number;
  parentCode: string | null;
}

/** Ordonne parents puis enfants (ordre des codes) et calcule la profondeur. */
export function coaHierarchy<T extends CoaNodeInput>(rows: readonly T[]): CoaNode<T>[] {
  const codes = rows.map((r) => r.code);
  const groups = rows.filter((r) => !r.is_postable).map((r) => r.code);
  const parentOf = new Map<string, string | null>();
  for (const code of codes) {
    let best: string | null = null;
    for (const other of groups) {
      if (other !== code && code.startsWith(other) && (best === null || other.length > best.length)) {
        best = other;
      }
    }
    parentOf.set(code, best);
  }
  const depthOf = (code: string, seen = new Set<string>()): number => {
    const p = parentOf.get(code) ?? null;
    if (p === null || seen.has(p)) return 0;
    seen.add(p);
    return 1 + depthOf(p, seen);
  };
  return [...rows]
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .map((row) => ({ row, depth: depthOf(row.code), parentCode: parentOf.get(row.code) ?? null }));
}
