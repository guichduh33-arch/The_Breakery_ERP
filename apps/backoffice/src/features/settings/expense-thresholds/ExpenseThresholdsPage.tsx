// apps/backoffice/src/features/settings/expense-thresholds/ExpenseThresholdsPage.tsx
// S28 — wave 5.F — Settings page for expense approval thresholds.
// Route: /settings/expense-thresholds
// Native HTML element pattern: @breakery/ui has no Table/Select/Input exports for forms.

import { useState, type JSX } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { formatCurrency } from '@breakery/utils';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/BackofficeUi.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { errorDetailText } from '@/components/errorDetailText.js';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { useExpenseThresholds, type ExpenseThresholdRow } from './hooks/useExpenseThresholds.js';
import { useDeleteExpenseThreshold } from './hooks/useDeleteExpenseThreshold.js';
import { useExpenseCategories } from '@/features/expenses/hooks/useExpensesList.js';
import { ThresholdFormDialog } from './ThresholdFormDialog.js';
import { useAuthStore } from '@/stores/authStore.js';
import { PageHeader } from '@/components/PageHeader.js';

// Lot F8-01 (audit Finance 2026-11-30) : le helper commun `formatCurrency`
// remplace le formateur local (`Rp 100.000`, espace simple).
function formatRange(min: number, max: number): string {
  return `${formatCurrency(min)} – ${formatCurrency(max)}`;
}

export default function ExpenseThresholdsPage(): JSX.Element {
  const thresholds    = useExpenseThresholds();
  const categories    = useExpenseCategories();
  const deleteMut     = useDeleteExpenseThreshold();
  const canWrite      = useAuthStore((s) => s.hasPermission('expenses.thresholds.write'));

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing]       = useState<ExpenseThresholdRow | null>(null);
  // Lot F8-08 : la suppression se confirme dans un dialogue de l'application,
  // et non par `window.confirm` — boîte du navigateur, hors thème, sans
  // focus géré ni libellé de l'action.
  const [pendingDelete, setPendingDelete] = useState<ExpenseThresholdRow | null>(null);

  function openCreate(): void {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(row: ExpenseThresholdRow): void {
    setEditing(row);
    setDialogOpen(true);
  }

  async function confirmDelete(): Promise<void> {
    if (pendingDelete === null) return;
    try {
      await deleteMut.mutateAsync(pendingDelete.id);
      setPendingDelete(null);
    } catch {
      // errors surface via deleteMut.error
    }
  }

  const rows = thresholds.data ?? [];
  const cats = (categories.data ?? []).map((c) => ({ id: c.id, name: c.name }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Expense Thresholds"
        subtitle={
          <span className="italic">
            Configure approval chains by amount bracket and category. Changes apply to new expenses
            only — in-flight expenses keep their original approval chain.
          </span>
        }
        actions={canWrite ? (
          <Button
            variant="ink"
            onClick={openCreate}
            className="inline-flex items-center gap-2"
            data-testid="new-threshold-btn"
          >
            <Plus className="h-4 w-4" aria-hidden />
            New threshold
          </Button>
        ) : undefined}
      />

      {/* Loading */}
      {thresholds.isLoading && (
        <p className="text-sm text-text-secondary">Loading…</p>
      )}

      {/* Lot F8-04 : un échec de lecture n'est jamais rendu comme une liste
          vide — « No thresholds configured » sur une erreur laissait croire
          que toute dépense s'approuvait seule. */}
      {thresholds.isError && (
        <QueryErrorBanner
          detail={errorDetailText(thresholds.error)}
          onRetry={() => { void thresholds.refetch(); }}
          data-testid="threshold-list-error"
        >
          Approval thresholds could not be loaded — the approval chains in force are unknown.
        </QueryErrorBanner>
      )}

      {/* Delete error — sur la page seulement une fois le dialogue fermé, pour
          ne pas annoncer deux alertes à la fois. */}
      {deleteMut.isError && pendingDelete === null && (
        <p role="alert" className="text-sm text-danger-as-text" data-testid="delete-threshold-error">
          {(deleteMut.error).message}
        </p>
      )}

      {/* Empty state — vrai seulement si le serveur a répondu. */}
      {!thresholds.isLoading && !thresholds.isError && rows.length === 0 && (
        <p className="text-sm text-text-secondary" data-testid="threshold-empty">
          No thresholds configured yet. Add one to start enforcing approval chains.
        </p>
      )}

      {/* Table */}
      {rows.length > 0 && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated overflow-x-auto">
          <table className="w-full text-sm" data-testid="threshold-table">
            <caption className="sr-only">Category, amount range, approval steps and required roles per threshold</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-widest text-text-secondary">
                <th scope="col" className="px-3 py-2">Category</th>
                <th scope="col" className="px-3 py-2">Amount range (IDR)</th>
                <th scope="col" className="px-3 py-2">Steps</th>
                <th scope="col" className="px-3 py-2">Roles required</th>
                {canWrite && <th scope="col" className="px-3 py-2 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`threshold-row-${row.id}`}
                  className="border-t border-border-subtle"
                >
                  <td className="px-3 py-2">
                    {row.category_name ?? (
                      <span className="italic text-text-secondary">All categories</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-data tabular-nums">
                    {formatRange(row.amount_min, row.amount_max)}
                  </td>
                  <td className="px-3 py-2">
                    {row.steps.length === 0 ? (
                      <span className="text-text-secondary italic">Auto-approve (Super Admin only)</span>
                    ) : (
                      <span>{row.steps.length}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {row.steps.length === 0 ? (
                      <span className="text-text-secondary italic">—</span>
                    ) : (
                      <span className="text-xs">
                        {[...new Set(row.steps.flatMap((s) => s.role_codes))].join(', ')}
                      </span>
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(row)}
                          data-testid={`edit-threshold-${row.id}`}
                          className="inline-flex items-center gap-1"
                        >
                          <Pencil className="h-3 w-3" aria-hidden />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPendingDelete(row)}
                          disabled={deleteMut.isPending}
                          data-testid={`delete-threshold-${row.id}`}
                          className="inline-flex items-center gap-1 text-red hover:text-red"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden />
                          Delete
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={pendingDelete !== null} onOpenChange={(o) => { if (!o) setPendingDelete(null); }}>
        <DialogContent data-testid="delete-threshold-dialog">
          <DialogHeader>
            <DialogTitle>Delete threshold</DialogTitle>
            <DialogDescription>
              {pendingDelete !== null && (
                <>
                  Delete the threshold for {pendingDelete.category_name ?? 'all categories'} (
                  <span className="font-data tabular-nums">{formatRange(pendingDelete.amount_min, pendingDelete.amount_max)}</span>
                  )? New expenses in this bracket will no longer follow its approval chain. This cannot be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {/* Revue F8 : l'échec se lit DANS le dialogue — le message de la page
              est caché derrière la surcouche modale tant qu'il est ouvert. */}
          {deleteMut.isError && (
            <p role="alert" className="text-sm text-danger-as-text" data-testid="delete-threshold-dialog-error">
              {deleteMut.error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingDelete(null)}>Cancel</Button>
            <Button
              type="button"
              variant="ink"
              onClick={() => { void confirmDelete(); }}
              disabled={deleteMut.isPending}
              data-testid="delete-threshold-confirm"
            >
              {deleteMut.isPending ? 'Deleting…' : 'Delete threshold'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit dialog */}
      <ThresholdFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initial={editing}
        categories={cats}
        existing={thresholds.data ?? []}
      />
    </div>
  );
}
