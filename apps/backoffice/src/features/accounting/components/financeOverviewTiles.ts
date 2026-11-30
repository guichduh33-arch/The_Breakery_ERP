// apps/backoffice/src/features/accounting/components/financeOverviewTiles.ts
//
// Lot F5 (audit Finance du 2026-11-30) — les tuiles du hub Finance, rangées
// comme le menu à cinq colonnes (décision D1) : Money, Results, Tax & closing,
// Ledger. Données seules, sans rendu : la page les affiche, les tests les lisent.
//
// Chaque tuile nomme la page qu'elle ouvre (libellé du menu), la règle d'accès
// de cette page (`financeAccess.ts`, jamais une copie) et le lien qui porte le
// contexte de la valeur : la période du mois (`?start=&end=`) ou la file
// filtrée (`?status=`).

import type { ComponentType } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, BookOpen, ClipboardList, FileCheck, Landmark, LineChart,
  Lock, Percent, Receipt, Scale, TrendingUp, Wallet,
} from 'lucide-react';
import type { PermissionCode } from '@breakery/supabase';
import { FINANCE_ACCESS, FINANCE_ROUTES, canAccess, type AccessRule } from '@/layouts/financeAccess.js';
import { withQuery } from '../utils/financeOverview.js';
import {
  BankValue, CashOnHandValue, CoaValue, ExpensesToApproveValue, ExpensesToPayValue,
  GeneralLedgerHint, GrossMarginValue, JournalValue, NetProfitValue, PayablesValue,
  PeriodCloseValue, Pb1Value, ReceivablesValue, TrialBalanceValue, ZReportsValue,
} from './FinanceOverviewValues.js';

export interface OverviewPeriod { start: string; end: string }

export interface OverviewTile {
  id:      string;
  to:      string;
  label:   string;
  /** Ce que mesure la valeur — une ligne, lue sous le titre. */
  caption: string;
  icon:    typeof BookOpen;
  /** La règle de la page cible, jamais une copie. */
  rule:    AccessRule;
  /**
   * Droit SUPPLÉMENTAIRE propre à la tuile, quand la page est ouverte à tous
   * mais que la valeur exige une lecture que tous n'ont pas. Un seul suffit.
   */
  anyOf?:  readonly PermissionCode[];
  /** Composant STABLE (même référence à chaque rendu) : pas de remontage. */
  Value:   ComponentType<{ period: OverviewPeriod }>;
}

export interface OverviewSection { id: string; title: string; tiles: OverviewTile[] }

/**
 * Les files de dépenses comptent TOUTES les dépenses : la RLS de `expenses`
 * (`expenses_select_auth`) ne l'ouvre qu'à `expenses.read` ou
 * `expenses.manage`. Un profil qui approuve ou paie sans ce droit ne lit que
 * ses propres lignes : la tuile lui afficherait « Nothing to approve » sur une
 * file pleine — un zéro faux. Elle lui reste donc cachée.
 */
const EXPENSE_QUEUE_READERS: readonly PermissionCode[] = ['expenses.read', 'expenses.manage'];

export function overviewSections(period: OverviewPeriod): OverviewSection[] {
  const onPeriod = (path: string): string => withQuery(path, { start: period.start, end: period.end });
  return [
    {
      id: 'money', title: 'Money', tiles: [
        { id: 'cash', to: FINANCE_ROUTES.cash, label: 'Cash & safe', caption: 'Cash on hand, closed shifts',
          icon: Wallet, rule: FINANCE_ACCESS.cash, Value: CashOnHandValue },
        { id: 'bank', to: FINANCE_ROUTES.bank, label: 'Bank reconciliation', caption: 'Latest bank statement',
          icon: Landmark, rule: FINANCE_ACCESS.bank, Value: BankValue },
        { id: 'receivables', to: FINANCE_ROUTES.receivables, label: 'Receivables (B2B)', caption: 'Owed to us by B2B customers',
          icon: ArrowDownLeft, rule: FINANCE_ACCESS.receivables, Value: ReceivablesValue },
        { id: 'payables', to: onPeriod(FINANCE_ROUTES.payables), label: 'Payables', caption: 'Owed to suppliers on received POs',
          icon: ArrowUpRight, rule: FINANCE_ACCESS.payables, Value: PayablesValue },
        { id: 'expenses-to-approve', to: withQuery(FINANCE_ROUTES.expenses, { status: 'submitted' }),
          label: 'Expenses to approve', caption: 'Submitted, waiting for a decision',
          icon: Receipt, rule: FINANCE_ACCESS.expenses, anyOf: EXPENSE_QUEUE_READERS,
          Value: ExpensesToApproveValue },
        { id: 'expenses-to-pay', to: withQuery(FINANCE_ROUTES.expenses, { status: 'approved' }),
          label: 'Expenses to pay', caption: 'Approved, not paid yet',
          icon: Receipt, rule: FINANCE_ACCESS.expenses, anyOf: EXPENSE_QUEUE_READERS,
          Value: ExpensesToPayValue },
      ],
    },
    {
      id: 'results', title: 'Results', tiles: [
        { id: 'net-profit', to: onPeriod(FINANCE_ROUTES.profitLoss), label: 'Net profit', caption: 'This month, from the journal',
          icon: TrendingUp, rule: FINANCE_ACCESS.profitLoss, Value: NetProfitValue },
        { id: 'gross-margin', to: onPeriod(FINANCE_ROUTES.profitLoss), label: 'Gross margin', caption: 'This month, gross profit ÷ revenue',
          icon: Percent, rule: FINANCE_ACCESS.profitLoss, Value: GrossMarginValue },
      ],
    },
    {
      id: 'tax-closing', title: 'Tax & closing', tiles: [
        { id: 'pb1', to: onPeriod(FINANCE_ROUTES.pb1), label: 'PB1 return', caption: 'PB1 payable for this month',
          icon: FileCheck, rule: FINANCE_ACCESS.pb1, Value: Pb1Value },
        { id: 'z-reports', to: withQuery(FINANCE_ROUTES.zReports, { status: 'draft' }), label: 'Z-reports',
          caption: 'Shift reports waiting for a signature',
          icon: ClipboardList, rule: FINANCE_ACCESS.zReports, Value: ZReportsValue },
        { id: 'period-close', to: FINANCE_ROUTES.periodClose, label: 'Period close', caption: 'Last closed period',
          icon: Lock, rule: FINANCE_ACCESS.periodClose, Value: PeriodCloseValue },
        { id: 'trial-balance', to: onPeriod(FINANCE_ROUTES.trialBalance), label: 'Trial balance', caption: 'This month, debits against credits',
          icon: Scale, rule: FINANCE_ACCESS.trialBalance, Value: TrialBalanceValue },
      ],
    },
    {
      id: 'ledger', title: 'Ledger', tiles: [
        { id: 'journal', to: onPeriod(FINANCE_ROUTES.journal), label: 'Journal entries', caption: 'Entries posted this month',
          icon: ClipboardList, rule: FINANCE_ACCESS.journal, Value: JournalValue },
        { id: 'chart-of-accounts', to: FINANCE_ROUTES.chartOfAccounts, label: 'Chart of accounts', caption: 'Accounts in use',
          icon: BookOpen, rule: FINANCE_ACCESS.chartOfAccounts, Value: CoaValue },
        { id: 'general-ledger', to: FINANCE_ROUTES.generalLedger, label: 'General ledger', caption: 'Per-account history',
          icon: LineChart, rule: FINANCE_ACCESS.generalLedger, Value: GeneralLedgerHint },
      ],
    },
  ];
}

/** Vrai si le profil voit la tuile — règle de la page, plus son droit propre. */
export function tileVisible(
  tile: OverviewTile,
  hasPermission: (code: PermissionCode) => boolean,
  roleCode: string | null | undefined,
): boolean {
  if (!canAccess(tile.rule, hasPermission, roleCode)) return false;
  return tile.anyOf === undefined || tile.anyOf.some((code) => hasPermission(code));
}

/** Les sections visibles pour un profil ; une section vide disparaît. */
export function visibleSections(
  period: OverviewPeriod,
  hasPermission: (code: PermissionCode) => boolean,
  roleCode: string | null | undefined,
): OverviewSection[] {
  return overviewSections(period)
    .map((s) => ({ ...s, tiles: s.tiles.filter((t) => tileVisible(t, hasPermission, roleCode)) }))
    .filter((s) => s.tiles.length > 0);
}
