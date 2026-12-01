// apps/backoffice/src/features/accounting/components/ConsequencePanel.tsx
//
// Lot F1 (audit Finance du 2026-11-30) — « la conséquence avant l'engagement »
// (DESIGN.md, archétype Form) pour tout geste qui écrit en comptabilité.
// Gabarit repris de l'aperçu de DisposeFixedAssetDialog, le dialogue que
// l'audit désigne comme modèle : un bloc inerte, des valeurs en mono, et une
// phrase qui dit ce qui se passe après le clic.
//
// Le panneau PRÉVOIT : il nomme les comptes que la RPC va toucher et le solde
// que l'écran connaît. Le serveur reste l'autorité (PRODUCT.md, principe 1).

import type { JSX, ReactNode } from 'react';
import { formatCurrency } from '@breakery/utils';
import { accountRefLabel, type AccountRef } from '../utils/accountRefs.js';

export interface ConsequenceRow {
  /**
   * Clé de rendu quand rôle et compte ne suffisent pas à distinguer deux lignes
   * (ADR-052 : une écriture manuelle peut porter deux lignes du même compte).
   */
  id?: string;
  /** Rôle du compte dans le geste : « From », « To », « Charged to », « Paid from »… */
  role: string;
  account: AccountRef;
  /** Montant positif. */
  amount: number;
  /** Sens pour le solde affiché : l'argent sort (`out`) ou entre (`in`). */
  direction: 'out' | 'in';
  /** Solde courant connu de l'écran ; omis quand il n'a pas de sens (charge, capitaux). */
  balanceBefore?: number | null;
}

export interface ConsequencePanelProps {
  rows: readonly ConsequenceRow[];
  /** Phrase finale : ce que le clic produit. Par défaut, l'écriture et son irréversibilité. */
  footnote?: ReactNode;
  testId?: string;
}

const DEFAULT_FOOTNOTE =
  'Posts one balanced journal entry. It cannot be edited afterwards: a mistake is corrected with a new entry.';

export function ConsequencePanel({ rows, footnote = DEFAULT_FOOTNOTE, testId = 'consequence-panel' }: ConsequencePanelProps): JSX.Element {
  return (
    <div className="space-y-2 rounded border border-border-subtle bg-surface-inert p-3 text-sm" data-testid={testId}>
      <dl className="space-y-2">
        {rows.map((row) => {
          const signed = row.direction === 'out' ? -row.amount : row.amount;
          const after = row.balanceBefore === undefined || row.balanceBefore === null
            ? null
            : row.balanceBefore + signed;
          return (
            <div key={row.id ?? `${row.role}-${row.account.code ?? row.account.name}`} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3">
              <dt className="font-data text-xs font-semibold uppercase tracking-widest text-text-secondary">{row.role}</dt>
              <dd className="min-w-0 text-text-primary">{accountRefLabel(row.account)}</dd>
              <dd className="text-right font-data tabular-nums text-text-primary">
                {row.direction === 'out' ? '−' : '+'}{formatCurrency(row.amount)}
              </dd>
              {after !== null && row.balanceBefore !== undefined && row.balanceBefore !== null && (
                <dd className="col-span-2 col-start-2 text-xs text-text-muted">
                  Balance <span className="font-data tabular-nums">{formatCurrency(row.balanceBefore)}</span>
                  {' → '}
                  <span className={`font-data tabular-nums ${after < 0 ? 'text-danger-as-text' : ''}`}>{formatCurrency(after)}</span>
                  {after < 0 && <span className="text-danger-as-text"> — goes below zero</span>}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      <p className="border-t border-border-subtle pt-2 text-xs text-text-muted">{footnote}</p>
    </div>
  );
}
