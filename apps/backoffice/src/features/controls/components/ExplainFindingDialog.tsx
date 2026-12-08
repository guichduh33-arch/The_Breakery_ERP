// apps/backoffice/src/features/controls/components/ExplainFindingDialog.tsx
//
// ADR-060 décision 4 — marquer une alerte « déjà expliquée », pour le jour
// contrôlé seulement ou de façon permanente. Le jour transmis est celui que la
// page affiche (Daily) ou le dernier jour de la période (Weekly) : c'est le
// jour auquel la base rattache la note quand elle recalcule les alertes.

import { useState, type JSX } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { CONTROL_LABELS, controlsErrorText, type Finding } from '../controlsContract.js';
import { useExplainFinding } from '../hooks/useControls.js';

export const NOTE_MAX = 500;

interface Props {
  finding: Finding | null;
  /** Jour de rattachement d'une note non permanente. */
  businessDay: string;
  onClose: () => void;
}

export function ExplainFindingDialog({ finding, businessDay, onClose }: Props): JSX.Element {
  const [note, setNote] = useState('');
  const [permanent, setPermanent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = useExplainFinding();

  const close = (): void => {
    setNote(''); setPermanent(false); setError(null); m.reset();
    onClose();
  };

  const submit = async (): Promise<void> => {
    if (finding === null) return;
    const trimmed = note.trim();
    if (trimmed === '') { setError('Write a note before saving.'); return; }
    if (trimmed.length > NOTE_MAX) { setError(`The note is limited to ${NOTE_MAX} characters.`); return; }
    setError(null);
    try {
      await m.mutateAsync({ controlKey: finding.key, note: trimmed, businessDay: permanent ? null : businessDay });
      toast.success(permanent ? 'Alert marked as explained for every day.' : 'Alert marked as explained.');
      close();
    } catch (e) {
      setError(controlsErrorText(e));
    }
  };

  return (
    <Dialog open={finding !== null} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-w-lg" data-testid="controls-explain-dialog">
        <DialogTitle>Mark as explained</DialogTitle>
        <DialogDescription>
          {finding === null ? '' : `${CONTROL_LABELS[finding.ctl]} — ${finding.subject}`}
        </DialogDescription>

        <div className="space-y-3">
          <div>
            <label htmlFor="controls-explain-note" className="block text-sm font-medium">Note</label>
            <textarea
              id="controls-explain-note"
              value={note}
              maxLength={NOTE_MAX}
              rows={3}
              required
              aria-describedby="controls-explain-note-hint"
              onChange={(e) => { setNote(e.target.value); setError(null); }}
              className={`mt-1 w-full rounded border border-border-strong p-2 text-sm placeholder:text-text-muted ${FOCUS_RING}`}
              placeholder="Why is this alert expected?"
              data-testid="controls-explain-note"
            />
            <p id="controls-explain-note-hint" className="mt-1 text-xs text-text-muted">
              {note.length}/{NOTE_MAX}
            </p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className={FOCUS_RING}
              checked={permanent}
              onChange={(e) => setPermanent(e.target.checked)}
              data-testid="controls-explain-permanent"
            />
            <span>
              Applies to every day (permanent)
              <span className="block text-xs text-text-muted">
                {permanent ? 'The note will cover this alert on every day.' : `The note covers ${businessDay} only.`}
              </span>
            </span>
          </label>
        </div>

        {error !== null && (
          <p role="alert" className="text-sm text-danger-as-text" data-testid="controls-explain-error">{error}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={close}>Cancel</Button>
          <Button
            type="button"
            variant="ink"
            size="sm"
            onClick={() => { void submit(); }}
            disabled={m.isPending}
            data-testid="controls-explain-submit"
          >
            {m.isPending ? 'Saving…' : 'Save note'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
