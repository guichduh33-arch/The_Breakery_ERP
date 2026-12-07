// apps/pos/src/features/stock/components/DisplayCountModal.tsx
//
// ADR-058 (spécification 058x, sections 6.1, 6.2 et 8) — choisit l'écran de
// comptage selon l'interrupteur `display_count_blocks_close` :
// - allumé : le comptage aveugle neuf, pour le jour métier du shift ouvert
//   (date d'ouverture, fuseau métier ; aujourd'hui sans shift sur ce poste) ;
// - éteint : l'ancien écran (reste et perte saisis), servi tel quel.
// Tant que l'interrupteur n'est pas lu, aucun écran n'est ouvert : chacun des
// deux serait refusé dans le mauvais état.
import { type JSX } from 'react';
import { Button, FullScreenModal } from '@breakery/ui';
import { businessDateIso, todayIsoDate } from '@breakery/utils';
import { useShiftStore } from '@/stores/shiftStore';
import { useDisplayCountActive } from '../hooks/useDisplayCountActive';
import { BlindDisplayCountModal } from './BlindDisplayCountModal';
import { DisplayDayClosingModal } from './DisplayDayClosingModal';

/** Jour métier du comptage (6.1) : date d'ouverture du shift ouvert. */
export function useCountBusinessDay(): string {
  const openedAt = useShiftStore((state) => state.current?.opened_at);
  return openedAt ? businessDateIso(openedAt) : todayIsoDate();
}

export function DisplayCountModal({ onClose }: { onClose: () => void }): JSX.Element {
  const active = useDisplayCountActive();
  const businessDay = useCountBusinessDay();
  if (active.data === true) return <BlindDisplayCountModal businessDay={businessDay} onClose={onClose} />;
  if (active.data === false) return <DisplayDayClosingModal onClose={onClose} />;
  return (
    <FullScreenModal open onOpenChange={(open) => { if (!open) onClose(); }} accessibleTitle="End-of-day display count">
      <div className="m-auto w-full max-w-md space-y-4 rounded-xl bg-bg-overlay p-6 shadow-modal">
        <h2 className="text-xl font-semibold">End-of-day display count</h2>
        {active.isError
          ? <p role="alert" className="text-sm text-danger">The display count setting could not be read. Check the connection and try again.</p>
          : <p role="status">Loading…</p>}
        <div className="flex justify-end gap-3">
          {active.isError && <Button variant="primary" onClick={() => { void active.refetch(); }}>Retry</Button>}
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      </div>
    </FullScreenModal>
  );
}
