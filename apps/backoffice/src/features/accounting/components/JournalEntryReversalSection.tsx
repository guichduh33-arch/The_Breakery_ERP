// apps/backoffice/src/features/accounting/components/JournalEntryReversalSection.tsx
//
// ADR-052 — dans le tiroir d'une écriture : le lien de contre-passation dans
// les deux sens (« Reverses JE-… », « Reversed by JE-… »), et l'action
// « Reverse entry » quand elle est permise (`canReverseEntry`).
//
// Les liens réutilisent `JournalEntryLink` (lot F2) : le numéro se lit par id,
// et un lecteur sans droit sur le journal voit du texte, pas un piège.
//
// Après un succès, le lien « Reversed by » paraît tout de suite avec le numéro
// rendu par le serveur, sans attendre le rafraîchissement de la liste — et le
// bouton disparaît, pour qu'un second clic ne bute pas sur un refus.

import { useState, type JSX } from 'react';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/BackofficeUi.js';
import { useAuthStore } from '@/stores/authStore.js';
import type { JournalEntryRow } from '../hooks/useJournalEntries.js';
import type { JournalEntryLineRow } from '../hooks/useJournalEntryLines.js';
import type { ReverseManualJeResult } from '../hooks/useReverseManualJournalEntry.js';
import { canReverseEntry } from '../utils/journalReversal.js';
import { JournalEntryLink } from './JournalEntryLink.js';
import { ReverseJournalEntryDialog } from './ReverseJournalEntryDialog.js';

export interface JournalEntryReversalSectionProps {
  entry: JournalEntryRow;
  /** Lignes chargées de l'écriture ; `undefined` tant qu'elles ne le sont pas. */
  lines: readonly JournalEntryLineRow[] | undefined;
}

export function JournalEntryReversalSection({
  entry, lines,
}: JournalEntryReversalSectionProps): JSX.Element | null {
  // Même source de droits que le bouton « New entry » de la page.
  const canCreateManual = useAuthStore((s) => s.hasPermission('accounting.je.create_manual'));
  const [open, setOpen] = useState(false);
  // Contre-passation posée depuis CE tiroir, pour CETTE écriture.
  const [done, setDone] = useState<ReverseManualJeResult | null>(null);
  const justReversed = done !== null && done.reverses === entry.id ? done : null;

  const reverses = entry.reverses ?? null;
  const reversedById = entry.reversed_by ?? justReversed?.je_id ?? null;
  const canReverse = justReversed === null
    && canReverseEntry(entry, canCreateManual)
    && lines !== undefined && lines.length > 0;

  if (reverses === null && reversedById === null && !canReverse) return null;

  return (
    <div className="mt-3 space-y-2 text-xs text-text-secondary" data-testid="je-reversal-section">
      {reverses !== null && (
        <p data-testid="je-drawer-reverses">
          Reverses <JournalEntryLink entryId={reverses} />
        </p>
      )}
      {reversedById !== null && (
        <p data-testid="je-drawer-reversed-by">
          Reversed by{' '}
          <JournalEntryLink
            entryId={reversedById}
            entryNumber={justReversed !== null && justReversed.je_id === reversedById ? justReversed.entry_number : null}
          />
        </p>
      )}
      {canReverse && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1"
          data-testid="je-reverse-open"
        >
          <Undo2 className="h-3.5 w-3.5" aria-hidden />
          Reverse entry
        </Button>
      )}
      {open && lines !== undefined && (
        <ReverseJournalEntryDialog
          entry={entry}
          lines={lines}
          onClose={() => setOpen(false)}
          onReversed={(result) => { setDone(result); setOpen(false); }}
        />
      )}
    </div>
  );
}
