// apps/pos/src/features/shift/components/DisplayCountRequiredNotice.tsx
//
// ADR-058 (spécification 058x, section 8) — la clôture du dernier shift est
// refusée sans comptage de vitrine complet (`display_count_required`). Le
// message dit quoi faire et ouvre directement le comptage, sans quitter la
// clôture : une fois le comptage et ses remarques enregistrés, le caissier
// relance « Close Shift ».
import { useState, type JSX } from 'react';
import { Button } from '@breakery/ui';
import { useAuthStore } from '@/stores/authStore';
import { DisplayCountModal } from '@/features/stock/components/DisplayCountModal';

export function DisplayCountRequiredNotice({ message }: { message: string }): JSX.Element {
  const [open, setOpen] = useState(false);
  const canCount = useAuthStore((state) => state.hasPermission('display.count'));
  return (
    <div role="alert" className="space-y-2 rounded-md border border-border-subtle p-3">
      <p className="text-xs text-danger-as-text">{message}</p>
      {canCount
        ? <Button variant="primary" size="md" onClick={() => setOpen(true)}>Open display count</Button>
        : <p className="text-xs text-text-secondary">Ask a team member allowed to count the display.</p>}
      {open && <DisplayCountModal onClose={() => setOpen(false)} />}
    </div>
  );
}
