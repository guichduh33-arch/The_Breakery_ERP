// apps/backoffice/src/features/controls/components/ReadyToApprove.tsx
//
// ADR-061 — section « Ready to approve » de la page Contrôles : les éléments
// conformes des trois files (rapprochements, pertes, dépenses), cochés par
// défaut, validés par lot. Placée AU-DESSUS des onglets : elle ne dépend ni du
// jour ni de la semaine choisis, et c'est le travail que le propriétaire
// solde en ouvrant la page.

import { useRef, useState, type JSX, type ReactNode } from 'react';
import { formatCurrency, formatDateTimeShortWita } from '@breakery/utils';
import { Button } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { formatWasteReason, isWasteReason } from '@/features/inventory-production/wasteReasons.js';
import {
  BANK_RULE_LABELS,
  GROUP_TITLES,
  bankItemId,
  conformingErrorText,
  type ConformingKind,
} from '../conformingContract.js';
import { useConforming, useConformingApprovers } from '../hooks/useConforming.js';
import { ApproveBatchDialog, type BatchItem, type BatchRequest } from './ApproveBatchDialog.js';

interface Row {
  id: string;
  label: string;
  amount: number;
  body: ReactNode;
  run: (pin: string) => Promise<void>;
}

export function ReadyToApprove(): JSX.Element {
  const q = useConforming();
  const { approveBank, approveWaste, approveExpense, refresh } = useConformingApprovers();
  // Éléments DÉCOCHÉS : un élément nouveau arrive coché par défaut.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [request, setRequest] = useState<BatchRequest | null>(null);
  // Une clé d'idempotence par rapprochement, stable tant que la page vit :
  // relancer le même lot rejoue les mêmes clés.
  const bankKeys = useRef(new Map<string, string>());
  const keyFor = (id: string): string => {
    let k = bankKeys.current.get(id);
    if (k === undefined) { k = crypto.randomUUID(); bankKeys.current.set(id, k); }
    return k;
  };

  const toggle = (id: string): void => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const data = q.data;
  const groups: { kind: ConformingKind; rows: Row[] }[] = data === undefined ? [] : [
    { kind: 'bank', rows: data.bank.map((b): Row => {
      const id = bankItemId(b);
      return {
        id, label: `${b.date} · ${b.label}`, amount: b.amount,
        run: () => approveBank(b, keyFor(id)),
        body: (
          <>
            <p className="text-sm font-medium text-text-primary">{b.label}</p>
            <p className="text-sm text-text-secondary">Bank: {b.bankText}</p>
            <p className="text-xs text-text-muted"><span className="font-data">{b.date}</span> · {BANK_RULE_LABELS[b.rule]}</p>
          </>
        ),
      };
    }) },
    { kind: 'waste', rows: data.waste.map((w): Row => ({
      id: w.declarationId, label: `${w.product} × ${w.quantity}`, amount: w.value,
      run: () => approveWaste(w),
      body: (
        <>
          <p className="text-sm font-medium text-text-primary">{w.product} <span className="font-data">× {w.quantity}</span></p>
          <p className="text-sm text-text-secondary">{isWasteReason(w.wasteReason) ? formatWasteReason(w.wasteReason, null) : formatWasteReason(null, w.wasteReason)}</p>
          <p className="text-xs text-text-muted">{w.declaredBy ?? 'Unknown user'} · {formatDateTimeShortWita(w.declaredAt)}</p>
        </>
      ),
    })) },
    { kind: 'expenses', rows: data.expenses.map((e): Row => ({
      id: e.expenseId, label: `${e.expenseNumber} · ${e.category}`, amount: e.amount,
      run: (pin) => approveExpense(e, pin),
      body: (
        <>
          <p className="text-sm font-medium text-text-primary">
            <span className="font-data">{e.expenseNumber}</span> · {e.category}{e.vendor !== null && e.vendor !== '' ? ` · ${e.vendor}` : ''}
          </p>
          <p className="text-sm text-text-secondary">
            Usual max {e.usualMax === null ? '—' : formatCurrency(e.usualMax)} · used {e.categoryCount90d} times in 90 days
          </p>
          <p className="text-xs text-text-muted">{e.createdBy ?? 'Unknown user'} · <span className="font-data">{e.expenseDate}</span></p>
        </>
      ),
    })) },
  ];
  const visible = groups.filter((g) => g.rows.length > 0);

  const open = (kind: ConformingKind, rows: Row[]): void => {
    const items: BatchItem[] = rows.filter((r) => !excluded.has(r.id))
      .map(({ id, label, amount, run }) => ({ id, label, amount, run }));
    if (items.length > 0) setRequest({ kind, items });
  };

  return (
    <section aria-labelledby="controls-ready-title" className="bo-card rounded-md p-4" data-testid="controls-ready">
      <header className="mb-3">
        <h2 id="controls-ready-title" className="text-base font-semibold text-text-primary">Ready to approve</h2>
        <p className="text-xs text-text-muted">
          Items that match what you usually approve. Uncheck anything you want to review in its usual screen.
        </p>
      </header>

      {q.isLoading ? (
        <p role="status" className="text-sm text-text-muted">Looking for items to approve…</p>
      ) : q.error !== null ? (
        <p role="alert" className="text-sm text-danger-as-text" data-testid="controls-ready-error">
          {conformingErrorText(q.error)}
        </p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-text-secondary" data-testid="controls-ready-empty">Nothing to approve</p>
      ) : (
        <div className="flex flex-col gap-4">
          {data !== undefined && data.rejected > 0 && (
            <p role="status" className="text-sm text-warning">
              {data.rejected} item{data.rejected > 1 ? 's' : ''} could not be read and {data.rejected > 1 ? 'are' : 'is'} left in {data.rejected > 1 ? 'their' : 'its'} usual screen.
            </p>
          )}
          {visible.map((g) => {
            const selected = g.rows.filter((r) => !excluded.has(r.id)).length;
            return (
              <div key={g.kind} data-testid={`controls-ready-${g.kind}`}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                    {GROUP_TITLES[g.kind]} <span className="font-data">({g.rows.length})</span>
                  </h3>
                  <Button
                    type="button" variant="secondary" size="sm" disabled={selected === 0}
                    onClick={() => open(g.kind, g.rows)}
                    data-testid={`controls-ready-approve-${g.kind}`}
                  >
                    Approve {selected} selected
                  </Button>
                </div>
                <ul className="divide-y divide-border-subtle">
                  {g.rows.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 py-2" data-testid="controls-ready-item">
                      <input
                        type="checkbox"
                        className={`mt-1 ${FOCUS_RING}`}
                        checked={!excluded.has(r.id)}
                        onChange={() => toggle(r.id)}
                        aria-label={`Select ${r.label}`}
                      />
                      <div className="min-w-0 flex-1">{r.body}</div>
                      <span className="shrink-0 font-data text-sm tabular-nums text-text-primary">{formatCurrency(r.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      <ApproveBatchDialog request={request} onClose={() => setRequest(null)} onFinished={refresh} />
    </section>
  );
}
