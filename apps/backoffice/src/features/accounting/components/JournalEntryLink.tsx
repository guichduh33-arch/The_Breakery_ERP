// apps/backoffice/src/features/accounting/components/JournalEntryLink.tsx
//
// Lot F2 (audit Finance) — LE lien vers une écriture, partout où une pièce en
// porte une : fiche dépense, rapprochement bancaire, immobilisations, clôture
// annuelle, grand livre.
//
// Ces écrans rendaient l'écriture en identifiant brut (« JE: 3f2a… ») ou en
// numéro inerte. La chaîne Balance → Grand livre → Écriture → Pièce cassait à
// chaque fois. Le lien ouvre le journal avec le tiroir de l'écriture
// (`?entry=`), et l'URL se colle dans une conversation.
//
// Trois règles :
//   · Le libellé est TOUJOURS le numéro lisible. Un appelant qui n'a que l'id
//     le fait traduire (une requête, en cache) ; tant que le numéro manque,
//     le lien dit « journal entry », jamais l'UUID.
//   · Sans le droit de lire le journal (`accounting.gl.read`, le gate de la
//     route), le numéro reste du texte : un lien vers une page refusée est un
//     piège.
//   · Une écriture introuvable se dit, elle ne se maquille pas en lien.

import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { buildDrilldownUrl } from '@/features/reports/utils/buildDrilldownUrl.js';
import { useJournalEntryNumbers } from '../hooks/useJournalEntry.js';

export interface JournalEntryLinkProps {
  /** Numéro lisible (`JE-…`) quand l'écran l'a déjà. */
  entryNumber?: string | null | undefined;
  /** Identifiant de l'écriture, quand l'écran n'a que lui. */
  entryId?: string | null | undefined;
  /**
   * Faux quand l'appelant traduit déjà ses ids EN LOT (`useJournalEntryNumbers`)
   * et passe le numéro : une liste ne doit pas tirer une requête par lien.
   */
  resolveNumber?: boolean;
  className?: string;
  'data-testid'?: string;
}

const LINK_CLS = `rounded-sm font-mono text-xs text-gold underline-offset-2 hover:underline ${FOCUS_RING}`;

export function JournalEntryLink({
  entryNumber,
  entryId,
  resolveNumber = true,
  className,
  'data-testid': testId,
}: JournalEntryLinkProps): JSX.Element {
  const canRead = useAuthStore((s) => s.hasPermission('accounting.gl.read'));
  const known = entryNumber !== null && entryNumber !== undefined && entryNumber !== '';
  const id = entryId ?? null;
  const lookup = useJournalEntryNumbers(!known && id !== null && resolveNumber ? [id] : []);
  const number = known ? entryNumber : (id !== null ? lookup.data?.get(id) : undefined);

  if (!known && id === null) {
    return <span className="text-text-muted" data-testid={testId}>—</span>;
  }
  // Lecture finie, et l'écriture n'y est pas : on le dit.
  if (number === undefined && lookup.isSuccess) {
    return (
      <span className="text-xs text-text-muted" data-testid={testId}>
        Journal entry not found
      </span>
    );
  }

  const label = number ?? 'journal entry';
  if (!canRead) {
    return (
      <span className="font-mono text-xs text-text-secondary" data-testid={testId}>{label}</span>
    );
  }

  const href = buildDrilldownUrl('journal_entry', number ?? id ?? '');
  if (href === null) {
    return <span className="font-mono text-xs" data-testid={testId}>{label}</span>;
  }
  return (
    <Link
      to={href}
      className={className ? `${LINK_CLS} ${className}` : LINK_CLS}
      aria-label={number === undefined ? 'Open journal entry' : `Open journal entry ${number}`}
      data-testid={testId}
    >
      {label}
    </Link>
  );
}
