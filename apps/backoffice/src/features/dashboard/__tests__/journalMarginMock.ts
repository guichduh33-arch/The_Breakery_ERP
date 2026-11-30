// Lot F6-02 (D3) — la tuile « Gross margin » lit la marge du P&L par
// `useJournalGrossMargin`. Les tests de la bande et de la page remplacent ce
// hook par cet état mutable : aucune requête réseau, et une valeur choisie par
// le test. Le hook lui-même est éprouvé dans `journal-gross-margin.test.tsx`.
//
// Usage :
//   vi.mock('@/features/dashboard/hooks/useJournalGrossMargin.js',
//     async () => (await import('@/features/dashboard/__tests__/journalMarginMock.js')).journalMarginModule());

import { vi } from 'vitest';
import type { JournalGrossMargin } from '../hooks/useJournalGrossMargin.js';

export const DEFAULT_JOURNAL_MARGIN: JournalGrossMargin = {
  // Volontairement DIFFÉRENT de la fixture RPC (61,8 %) : un test qui lit
  // 57,0 % prouve que la tuile affiche le P&L, pas l'estimation.
  value: 57, vs_yesterday_pt: 1, vs_d7_pt: -2, isLoading: false, isError: false, hasJournal: true,
};

export const journalMarginState: { current: JournalGrossMargin } = {
  current: { ...DEFAULT_JOURNAL_MARGIN },
};

export function resetJournalMargin(over: Partial<JournalGrossMargin> = {}): void {
  journalMarginState.current = { ...DEFAULT_JOURNAL_MARGIN, ...over };
}

export async function journalMarginModule(): Promise<Record<string, unknown>> {
  const actual = await vi.importActual<Record<string, unknown>>(
    '@/features/dashboard/hooks/useJournalGrossMargin.js',
  );
  return {
    ...actual,
    useJournalGrossMargin: () => journalMarginState.current,
  };
}
