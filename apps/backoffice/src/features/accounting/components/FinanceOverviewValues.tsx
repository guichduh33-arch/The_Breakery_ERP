// apps/backoffice/src/features/accounting/components/FinanceOverviewValues.tsx
//
// Lot F5 (audit Finance du 2026-11-30) — la VALEUR de chaque tuile du hub
// Finance. Un composant par tuile : il n'est monté que sous une tuile visible,
// donc aucune requête ne part pour une page que le profil ne peut pas ouvrir.
//
// Chaque composant lit le hook de SA page avec les MÊMES arguments : la clé de
// requête est partagée, le clic suivant lit le cache, et la tuile ne peut pas
// afficher un autre chiffre que la page. Un échec rend un tiret, jamais un
// zéro : « rien à payer » et « je n'ai pas pu compter » ne se ressemblent pas.

import type { JSX } from 'react';
import { Skeleton } from '@breakery/ui';
import { formatCurrency, formatDate, formatNumber } from '@breakery/utils';
import { useCashWallets } from '../hooks/useCashWallets.js';
import { useChartOfAccounts } from '../hooks/useChartOfAccounts.js';
import { useFiscalPeriods } from '../hooks/useFiscalPeriods.js';
import { useJournalEntries } from '../hooks/useJournalEntries.js';
import { useTrialBalance } from '../hooks/useTrialBalance.js';
import { cashOnHandTotal } from '../utils/cashOnHand.js';
import {
  draftZReports, EXPENSE_COUNTERS_UNFILTERED, lastClosedPeriod, latestStatement, monthOf,
  periodMonthLabel, zReportsQueueText,
} from '../utils/financeOverview.js';
import { useBankList } from '../bank-reconciliation/useBankQueries.js';
import { useArAging } from '@/features/reports/hooks/useArAging.js';
import { useSupplierPayments } from '@/features/reports/hooks/useSupplierPayments.js';
import { useProfitLoss } from '@/features/reports/hooks/useProfitLoss.js';
import { usePb1Report } from '@/features/reports/hooks/usePb1Report.js';
import { formatPct1, sharePct } from '@/features/reports/utils/reportFigures.js';
import { useExpenseCounters, type ExpenseCounterKey } from '@/features/expenses/hooks/useExpenseCounters.js';
import { useZReports } from '@/features/cash-register/hooks/useZReports.js';

const num = (n: number): string => formatNumber(n);

/** Coquille commune : squelette au chargement, tiret quand la donnée manque. */
export function TileValue({
  isLoading, text, tone,
}: { isLoading: boolean; text: string | null; tone?: 'danger' }): JSX.Element {
  if (isLoading) return <Skeleton width="9rem" />;
  return (
    <p className={`font-data text-sm tabular-nums ${tone === 'danger' ? 'text-danger' : 'text-text-primary'}`}>
      {text ?? '—'}
    </p>
  );
}

interface Period { start: string; end: string }

// ── Money ──────────────────────────────────────────────────────────────────

/** Même total que « Cash on hand » de Cash & safe (`cashOnHandTotal`). */
export function CashOnHandValue(): JSX.Element {
  const q = useCashWallets();
  const text = q.data === undefined ? null : formatCurrency(cashOnHandTotal(
    q.data.map((w) => ({ code: w.account_code, name: w.account_name, balance: w.balance })),
  ));
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

/**
 * Le relevé le plus récent, et s'il est fini. Même liste que la page — mais la
 * RPC la trie par identifiant (uuid), pas par date : le premier élément n'est
 * pas le dernier relevé. On prend donc la fin de période la plus tardive des
 * relevés lus, et on dit quand la lecture n'a porté que sur une page.
 */
export function BankValue(): JSX.Element {
  const q = useBankList('');
  const first = q.data?.pages[0];
  const latest = first === undefined ? undefined : latestStatement(first.items);
  const partial = first !== undefined && first.next !== null;
  const text = first === undefined
    ? null
    : latest === null || latest === undefined
      ? 'No statement imported yet'
      : `Latest statement to ${formatDate(latest.period_end)} · ${latest.status === 'draft' ? 'in progress' : 'finalized'}`
        + (partial ? ' (first 50 checked)' : '');
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

/** Encours B2B et sa part en retard, comme la bande de Receivables. */
export function ReceivablesValue(): JSX.Element {
  const q = useArAging();
  const s = q.data?.summary;
  const text = s === undefined
    ? null
    : s.total_outstanding === 0
      ? 'Nothing owed'
      : `${formatCurrency(s.total_outstanding)} · ${formatCurrency(s.overdue_total)} overdue`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

/** Restant dû sur les bons de commande reçus — la tuile de Payables. */
export function PayablesValue({ period }: { period: Period }): JSX.Element {
  const q = useSupplierPayments(period);
  const s = q.data?.summary;
  const text = s === undefined
    ? null
    : s.outstanding_total === 0
      ? 'Every received PO is settled'
      : `${formatCurrency(s.outstanding_total)} on ${num(s.open_po_count)} ${s.open_po_count === 1 ? 'PO' : 'POs'}`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

function ExpenseQueueValue({ status, empty }: { status: ExpenseCounterKey; empty: string }): JSX.Element {
  const q = useExpenseCounters(EXPENSE_COUNTERS_UNFILTERED);
  const b = q.data?.[status];
  const text = b === undefined
    ? null
    : b.count === 0
      ? empty
      : b.amount === null
        ? `${num(b.count)} ${b.count === 1 ? 'expense' : 'expenses'}`
        : `${num(b.count)} · ${formatCurrency(b.amount)}`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

export function ExpensesToApproveValue(): JSX.Element {
  return <ExpenseQueueValue status="submitted" empty="Nothing to approve" />;
}

export function ExpensesToPayValue(): JSX.Element {
  return <ExpenseQueueValue status="approved" empty="Nothing to pay" />;
}

// ── Results ────────────────────────────────────────────────────────────────

/** Résultat net du mois — la tuile héro du compte de résultat. */
export function NetProfitValue({ period }: { period: Period }): JSX.Element {
  const q = useProfitLoss(period.start, period.end);
  const d = q.data;
  const text = d === undefined
    ? null
    : d.net_profit < 0 ? `${formatCurrency(d.net_profit)} · loss` : formatCurrency(d.net_profit);
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} {...(d !== undefined && d.net_profit < 0 ? { tone: 'danger' as const } : {})} />;
}

/** Marge brute du mois : bénéfice brut ÷ chiffre d'affaires, comme le P&L. */
export function GrossMarginValue({ period }: { period: Period }): JSX.Element {
  const q = useProfitLoss(period.start, period.end);
  const d = q.data;
  const text = d === undefined
    ? null
    : d.revenue.total > 0
      ? `${formatPct1(sharePct(d.gross_profit, d.revenue.total))} · ${formatCurrency(d.gross_profit)} gross profit`
      : 'No revenue this month yet';
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

// ── Tax & closing ──────────────────────────────────────────────────────────

/** PB1 dû pour le mois — la tuile héro de la page PB1. */
export function Pb1Value({ period }: { period: Period }): JSX.Element {
  const q = usePb1Report(monthOf(period.start));
  const text = q.data === undefined ? null : formatCurrency(q.data.pb1_payable);
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

/**
 * Brouillons à signer, sur les rapports que la page lit sans filtre. La
 * lecture est plafonnée : au-delà, la tuile ne dit pas « tout est signé ».
 */
export function ZReportsValue(): JSX.Element {
  const q = useZReports({});
  const d = q.data;
  const text = d === undefined ? null : zReportsQueueText(draftZReports(d.rows), d.rows.length, d.total);
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

/** La dernière période close, et si elle est verrouillée. */
export function PeriodCloseValue(): JSX.Element {
  const q = useFiscalPeriods();
  const last = q.data === undefined ? undefined : lastClosedPeriod(q.data);
  const text = last === undefined
    ? null
    : last === null
      ? 'No period closed yet'
      : `${periodMonthLabel(last.period_start)} ${last.status === 'locked' ? 'locked' : 'closed'}`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

/**
 * Balance sur la période du hub — la même que son lien (`?start=&end=`). Une
 * seule source de période : un hub resté ouvert après minuit ne montre pas un
 * chiffre du jour sous un lien de la veille.
 */
export function TrialBalanceValue({ period }: { period: Period }): JSX.Element {
  const q = useTrialBalance(period.start, period.end);
  const d = q.data;
  const text = d === undefined
    ? null
    : d.balanced
      ? `Balanced · ${num(d.lines.length)} ${d.lines.length === 1 ? 'account' : 'accounts'}`
      : `Out of balance by ${formatCurrency(Math.abs(d.delta))}`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} {...(d !== undefined && !d.balanced ? { tone: 'danger' as const } : {})} />;
}

// ── Ledger ─────────────────────────────────────────────────────────────────

/**
 * Le grand livre se lit PAR COMPTE : aucune requête existante n'en résume
 * l'état sans compte choisi. La tuile dit ce qu'on y trouve, sans chiffre.
 */
export function GeneralLedgerHint(): JSX.Element {
  return <p className="text-sm text-text-secondary">Pick an account to see its running balance.</p>;
}

export function CoaValue(): JSX.Element {
  const q = useChartOfAccounts();
  const rows = q.data;
  const text = rows === undefined
    ? null
    : `${num(rows.filter((a) => a.is_active).length)} active of ${num(rows.length)} ${rows.length === 1 ? 'account' : 'accounts'}`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}

export function JournalValue({ period }: { period: Period }): JSX.Element {
  const q = useJournalEntries({ startDate: period.start, endDate: period.end });
  const first = q.data?.pages[0];
  const latest = first?.rows[0];
  // `total` n'est demandé que sur la première page — c'est le compte EXACT des
  // écritures du mois, pas le nombre de lignes chargées.
  const text = first === undefined
    ? null
    : first.total === 0 || latest === undefined
      ? 'No entry this month'
      : `${num(first.total ?? first.rows.length)} this month · last ${latest.entry_number}`;
  return <TileValue isLoading={q.isLoading} text={q.isError ? null : text} />;
}
