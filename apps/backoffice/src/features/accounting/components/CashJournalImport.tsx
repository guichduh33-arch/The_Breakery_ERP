import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Input } from '@breakery/ui';
import { formatCurrency, formatDateMediumWita } from '@breakery/utils';
import { Button, Card } from '@/components/BackofficeUi.js';
import { PinField } from '@/components/PinField.js';
import type { Json } from '@breakery/supabase';
import { supabase } from '@/lib/supabase.js';
import { useAuthStore } from '@/stores/authStore.js';
import { JournalEntryLink } from './JournalEntryLink.js';
import { parseCashImportFile, parseCashImportPreview, parseCashImportResult, type CashImportPreview } from './cashJournalImportContract.js';
// Lot F8-01 : montants au format commun (`Rp 12.000`), plus de formateur local.

export function CashJournalImport() {
  const allowed = useAuthStore((s) => s.hasPermission('accounting.je.create_manual') && s.hasPermission('accounting.cash.write'));
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [payload, setPayload] = useState<Json | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [preview, setPreview] = useState<CashImportPreview | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  const load = async (file?: File) => {
    const attempt = ++generation.current;
    setPayload(null); setPreview(null); setPin(''); setError(''); setMessage('');
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 1_000_000) throw new Error('The import file must be smaller than 1 MB.');
      const parsed = parseCashImportFile(await file.text());
      const result = await supabase.rpc('preview_cash_journal_import_v3', { p_payload: parsed.payload });
      if (result.error) throw new Error(result.error.message);
      const report = parseCashImportPreview(result.data);
      if (attempt === generation.current) { setPayload(parsed.payload); setSourceName(parsed.sourceName); setPreview(report); }
    } catch (cause) {
      if (attempt === generation.current) setError(cause instanceof Error ? cause.message : 'Could not preview the import.');
    } finally {
      if (attempt === generation.current) setBusy(false);
    }
  };

  const apply = async () => {
    if (!payload || !preview || busy || !/^\d{6}$/.test(pin) || preview.ready === 0) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await supabase.rpc('apply_cash_journal_import_v4', {
        p_payload: payload as Json, p_preview_hash: preview.preview_hash, p_manager_pin: pin,
      });
      if (result.error) throw new Error(result.error.message);
      const created = parseCashImportResult(result.data);
      setMessage(`${created} journal entries posted. Existing purchases and sales were preserved.`);
      setPreview(null); setPayload(null);
      await qc.invalidateQueries({ queryKey: ['accounting'] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import result unknown. Preview the same file again before retrying.');
      // Une réponse perdue peut suivre un commit : seul un nouvel aperçu confirme les lignes restantes.
      setPreview(null);
    } finally { setPin(''); setBusy(false); }
  };

  if (!allowed) return null;
  return (
    <Card className="p-4 space-y-4">
      <Button variant="secondary" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} disabled={busy}>
        Import reconciled cash journals
      </Button>
      {expanded && <>
        <p className="text-sm text-text-secondary">Upload a reviewed JSON package. Review every account and date before posting. Sales receipts must be reconciled, never imported twice.</p>
        <label className="block text-sm">Reconciled journal package
          <Input type="file" accept=".json,application/json" disabled={busy} onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {busy && <p role="status">Processing…</p>}
        {error && <p role="alert" className="text-sm text-danger-as-text">{error}</p>}
        {message && <p role="status">{message}</p>}
        {preview && <>
          <p>{sourceName} · {preview.ready} ready · {preview.already_imported} already imported</p>
          <p>Balanced totals: <span className="font-data tabular-nums">{formatCurrency(preview.total_debit)}</span> debit / <span className="font-data tabular-nums">{formatCurrency(preview.total_credit)}</span> credit</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" aria-label="Import account impacts">
              <thead><tr><th scope="col" className="text-left">Account</th><th scope="col" className="text-right">Debit</th><th scope="col" className="text-right">Credit</th><th scope="col" className="text-right">Balance change</th></tr></thead>
              <tbody>{preview.account_impacts.map((a) => <tr key={a.account_code}>
                <td>{a.account_code} — {a.account_name}</td><td className="text-right font-data tabular-nums">{formatCurrency(a.debit)}</td>
                <td className="text-right font-data tabular-nums">{formatCurrency(a.credit)}</td><td className="text-right font-data tabular-nums">{formatCurrency(a.change)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className="max-h-96 overflow-auto">
            {preview.rows.map((r) => <details key={r.source_key} className="border-b border-border-subtle py-2">
              <summary>{formatDateMediumWita(r.date)} · {r.description} · {r.state}{r.total !== undefined ? ` · ${formatCurrency(r.total)}` : ''}</summary>
              <p className="text-xs text-text-muted">Source: {r.source_key}{r.corrects_je_id ? <> · Corrects journal: <JournalEntryLink entryId={r.corrects_je_id} /></> : null}</p>
              {r.lines?.map((l, i) => <p key={i} className="text-sm font-data tabular-nums">{l.account_code} — {l.account_name}: debit {formatCurrency(l.debit)}, credit {formatCurrency(l.credit)}</p>)}
            </details>)}
          </div>
          {preview.ready > 0 && <>
            <label className="block text-sm">Your manager PIN
              <PinField value={pin} disabled={busy} onValueChange={setPin} />
            </label>
            {/* Lot F8-05 : action de panneau, pas un second aplat. L'encre de
                l'écran est le bouton « New movement » du bandeau. */}
            <Button variant="secondary" disabled={busy || !/^\d{6}$/.test(pin)} onClick={() => { void apply(); }}>Post {preview.ready} journal entries</Button>
          </>}
        </>}
      </>}
    </Card>
  );
}
