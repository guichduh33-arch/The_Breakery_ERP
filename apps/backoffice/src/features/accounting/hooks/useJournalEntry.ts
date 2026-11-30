// apps/backoffice/src/features/accounting/hooks/useJournalEntry.ts
//
// Lot F2 (audit Finance) — lire UNE écriture par sa référence d'URL, et
// traduire des identifiants d'écriture en numéros lisibles.
//
// Pourquoi une lecture unitaire : le journal ouvre une écriture depuis
// `?entry=`. Cette écriture n'est pas forcément dans la page chargée — elle
// peut sortir de la période affichée ou des 100 premières lignes. Le tiroir ne
// doit pas dépendre de la liste pour s'ouvrir.
//
// La référence est le NUMÉRO (`JE-YYYYMMDD-NNNN`, UNIQUE NOT NULL) quand on
// l'a ; certains écrans ne portent que l'`id` (fiche dépense, rapprochement
// bancaire). Les deux formes sont admises, et la forme se reconnaît sans
// ambiguïté : un numéro ne ressemble jamais à un UUID.
//
// SELECT direct sous la policy `auth_read`, comme la liste.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { JOURNAL_ENTRY_COLUMNS, type JournalEntryRow } from './useJournalEntries.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Même alphabet que le curseur de la liste : une valeur hors forme ne part
// jamais au serveur.
const ENTRY_NUMBER_RE = /^[A-Za-z0-9-]{1,64}$/;

export function isJournalEntryUuid(ref: string): boolean {
  return UUID_RE.test(ref);
}

/** Une référence d'URL exploitable : un UUID ou un numéro d'écriture. */
export function isJournalEntryRef(ref: string): boolean {
  return UUID_RE.test(ref) || ENTRY_NUMBER_RE.test(ref);
}

export const JOURNAL_ENTRY_KEY = ['accounting', 'journal-entry'] as const;

export function useJournalEntry(ref: string | null, enabled = true) {
  const valid = ref !== null && isJournalEntryRef(ref);
  return useQuery<JournalEntryRow | null>({
    queryKey: [...JOURNAL_ENTRY_KEY, ref],
    enabled: enabled && valid,
    // Une écriture postée ne change pas sous les yeux du lecteur.
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (ref === null) return null;
      const column = isJournalEntryUuid(ref) ? 'id' : 'entry_number';
      const { data, error } = await supabase
        .from('journal_entries')
        .select(JOURNAL_ENTRY_COLUMNS)
        .eq(column, ref)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export const JOURNAL_ENTRY_NUMBERS_KEY = ['accounting', 'journal-entry-numbers'] as const;

/**
 * Numéro lisible de chaque identifiant d'écriture, en UN aller-retour.
 * Un identifiant absent de la carte n'a pas été lu (droit, ligne supprimée) :
 * l'appelant ne doit jamais inventer un numéro à sa place.
 */
export function useJournalEntryNumbers(ids: readonly string[]) {
  const clean = [...new Set(ids.filter((id) => UUID_RE.test(id)))].sort();
  return useQuery<ReadonlyMap<string, string>>({
    queryKey: [...JOURNAL_ENTRY_NUMBERS_KEY, clean],
    enabled: clean.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('journal_entries')
        .select('id, entry_number')
        .in('id', clean);
      if (error) throw error;
      const rows = (data ?? []) as { id: string; entry_number: string }[];
      return new Map(rows.map((r) => [r.id, r.entry_number]));
    },
  });
}
