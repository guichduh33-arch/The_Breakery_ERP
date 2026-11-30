// apps/backoffice/src/pages/accounting/MappingsPage.tsx
//
// Session 13 / Phase 6.C / module 10-012 — Accounting mappings admin.
// Table of all rows in `accounting_mappings`. ADMIN+ can edit each row;
// MANAGER+ can read. Audit log row written per change via the
// `update_accounting_mapping` RPC family.

import { useMemo, useState } from 'react';
import { useAuthStore } from '@/stores/authStore.js';
import { useMappings, type MappingRow } from '@/features/accounting-mappings/hooks/useMappings.js';
import { MappingEditDialog } from '@/features/accounting-mappings/components/MappingEditDialog.js';
import { PageHeader } from '@/components/PageHeader.js';
import { Button } from '@/components/BackofficeUi.js';
import { ChevronRight } from 'lucide-react';
import { useChartOfAccounts } from '@/features/accounting/hooks/useChartOfAccounts.js';
import { AccountLedgerLink } from '@/features/accounting/components/AccountLedgerLink.js';

export default function MappingsPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRead   = hasPermission('accounting.read');
  const canUpdate = hasPermission('accounting.mapping.update');

  const list = useMappings();
  // Lot F2 — un mapping ne porte que le CODE ; le grand livre veut l'id.
  const accounts = useChartOfAccounts();
  const accountByCode = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.code, a])),
    [accounts.data],
  );

  const [editing, setEditing] = useState<MappingRow | undefined>(undefined);

  if (!canRead) {
    return <div className="text-text-secondary">You do not have permission to view accounting mappings.</div>;
  }

  return (
    <div className="space-y-6">
      {/* Critique 2026-08-31 — comptabilité et inventaire étaient les seuls
          domaines sans fil d'Ariane. Motif recopié d'OrdersListPage, en ligne :
          en extraire un composant partagé serait une décision d'architecture. */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-text-muted">
        <span>Finance</span>
        <ChevronRight className="h-3 w-3 text-text-inert" aria-hidden />
        <span className="text-text-secondary">Account mappings</span>
      </nav>

      <PageHeader
        // Lot F3 : titre = libellé du menu, et un sous-titre qui dit ce que
        // la page règle, sans « JE », « triggers » ni nom de table.
        title="Account mappings"
        subtitle={
          <span className="block max-w-2xl">
            Choose which account receives each kind of operation: a counter sale,
            a supplier payment, a cash deposit… Every automatic entry follows these
            rows. Each change asks for a reason and is kept in the audit log.
          </span>
        }
      />

      {list.isLoading && <div className="text-text-secondary">Loading mappings…</div>}
      {list.error && (
        <div className="text-red">Failed to load mappings: {list.error.message}</div>
      )}

      {!list.isLoading && !list.error && (
        <div className="bg-bg-elevated rounded-lg border border-border-subtle overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Account code, account name, description and status per journal-entry mapping key</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-widest text-text-secondary border-b border-border-subtle">
                <th scope="col" className="px-4 py-3">Mapping key</th>
                <th scope="col" className="px-4 py-3">Account code</th>
                <th scope="col" className="px-4 py-3">Account name</th>
                <th scope="col" className="px-4 py-3">Description</th>
                <th scope="col" className="px-4 py-3">Status</th>
                {canUpdate && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {list.data?.map((row) => (
                <tr key={row.mapping_key} className="border-t border-border-subtle hover:bg-surface-4">
                  <td className="px-4 py-3 font-mono text-text-primary">{row.mapping_key}</td>
                  <td className="px-4 py-3">
                    <AccountLedgerLink
                      code={row.account_code}
                      accountId={accountByCode.get(row.account_code)?.id}
                      postable={accountByCode.get(row.account_code)?.is_postable ?? false}
                      data-testid={`mapping-code-${row.mapping_key}`}
                    />
                  </td>
                  <td className="px-4 py-3">{row.account_name ?? '—'}</td>
                  <td className="px-4 py-3 text-text-secondary text-xs max-w-md">
                    {row.description ?? '—'}
                  </td>
                  <td className="px-4 py-3">
                    {row.is_active ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-success-soft text-success border border-success text-xs">
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-bg-overlay text-text-secondary border border-border-subtle text-xs">
                        Inactive
                      </span>
                    )}
                    {row.account_is_postable === false && (
                      <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-sm bg-warning-soft text-warning border border-warning text-xs">
                        Not postable!
                      </span>
                    )}
                  </td>
                  {canUpdate && (
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(row)}
                      >
                        Edit
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
              {list.data?.length === 0 && (
                <tr>
                  <td colSpan={canUpdate ? 6 : 5} className="px-4 py-8 text-center text-text-secondary">
                    No mappings configured yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <MappingEditDialog
        open={Boolean(editing)}
        initial={editing}
        onClose={() => setEditing(undefined)}
      />
    </div>
  );
}
