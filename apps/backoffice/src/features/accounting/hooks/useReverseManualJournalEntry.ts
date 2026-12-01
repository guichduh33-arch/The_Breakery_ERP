// apps/backoffice/src/features/accounting/hooks/useReverseManualJournalEntry.ts
//
// ADR-052, décisions 1 à 3 — contre-passation d'une écriture manuelle (famille
// `reverse_manual_je`). Le serveur décide de tout : type manuel, statut, lien
// déjà posé, période du jour ouverte, droit `accounting.je.create_manual`, PIN.
//
// Trois règles côté écran :
//   · la clé d'idempotence vit dans un `useRef` : un nouvel essai du MÊME geste
//     (réseau coupé après l'écriture) rejoue la première réponse au lieu de
//     buter sur « déjà contre-passée » ; elle se renouvelle après un succès ;
//   · `supabase.rpc` est typé `Json` : la réponse est vérifiée champ par champ
//     avant usage, jamais castée ;
//   · un PIN faux est RETOURNÉ (`{ok:false, error:'invalid_pin'}`) pour que le
//     compteur de verrouillage survive : il devient une erreur comme les autres.

import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { JOURNAL_ENTRIES_KEY } from './useJournalEntries.js';
import { JOURNAL_ENTRY_KEY, JOURNAL_ENTRY_NUMBERS_KEY } from './useJournalEntry.js';
import { JE_LINES_KEY } from './useJournalEntryLines.js';
import { GENERAL_LEDGER_KEY } from './useGeneralLedger.js';
import { TRIAL_BALANCE_KEY } from './useTrialBalance.js';
import { CASH_WALLETS_KEY } from './useCashWallets.js';
import { CASH_WALLET_LEDGER_KEY } from './useCashWalletLedger.js';

export interface ReverseManualJeArgs {
  entryId:    string;
  reason:     string;
  managerPin: string;
}

export interface ReverseManualJeResult {
  je_id:        string;
  entry_number: string;
  entry_date:   string;
  reverses:     string;
  replayed:     boolean;
}

/** Motif admis par le serveur : 3 à 500 caractères après `trim`. */
export function isReversalReasonValid(reason: string): boolean {
  const n = reason.trim().length;
  return n >= 3 && n <= 500;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Vérifie la réponse de la RPC. Renvoie le résultat typé, ou `null` si la forme
 * n'est pas celle du contrat (l'appelant lève alors `invalid_response`).
 */
export function parseReverseResult(data: unknown, entryId: string): ReverseManualJeResult | null {
  if (!isRecord(data) || data.ok !== true) return null;
  const { je_id, entry_number, entry_date, reverses, replayed } = data;
  if (typeof je_id !== 'string' || je_id === '') return null;
  if (typeof entry_number !== 'string' || entry_number === '') return null;
  if (typeof entry_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry_date)) return null;
  // Le serveur renvoie l'id de l'originale : une autre valeur trahit une
  // réponse qui ne concerne pas cette écriture.
  if (reverses !== entryId) return null;
  return { je_id, entry_number, entry_date, reverses, replayed: replayed === true };
}

export function useReverseManualJournalEntry() {
  const qc = useQueryClient();
  const idemKey = useRef<string>(crypto.randomUUID());

  return useMutation<ReverseManualJeResult, Error, ReverseManualJeArgs>({
    mutationFn: async ({ entryId, reason, managerPin }) => {
      const { data, error } = await supabase.rpc('reverse_manual_je_v1', {
        p_je_id:           entryId,
        p_reason:          reason.trim(),
        p_manager_pin:     managerPin,
        p_idempotency_key: idemKey.current,
      });
      // Un refus retourné permet au serveur de commiter le compteur PIN.
      if (isRecord(data) && data.ok === false) {
        throw new Error(typeof data.error === 'string' ? data.error : 'invalid_pin');
      }
      if (error !== null) throw new Error(error.message);
      const result = parseReverseResult(data, entryId);
      if (result === null) throw new Error('invalid_response');
      return result;
    },
    onSuccess: async () => {
      // Clé neuve pour le PROCHAIN geste distinct.
      idemKey.current = crypto.randomUUID();
      // Invalidation ciblée : tout ce qui lit des écritures ou des soldes.
      await Promise.all([
        JOURNAL_ENTRIES_KEY, JOURNAL_ENTRY_KEY, JOURNAL_ENTRY_NUMBERS_KEY, JE_LINES_KEY,
        GENERAL_LEDGER_KEY, TRIAL_BALANCE_KEY, CASH_WALLETS_KEY, CASH_WALLET_LEDGER_KEY,
      ].map((queryKey) => qc.invalidateQueries({ queryKey })));
    },
  });
}
