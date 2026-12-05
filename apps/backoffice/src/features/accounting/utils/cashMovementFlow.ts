// apps/backoffice/src/features/accounting/utils/cashMovementFlow.ts
//
// Lot F1 (audit Finance du 2026-11-30) — ce qu'un mouvement de caisse écrit,
// dit AVANT l'enregistrement. Miroir de la table VALUES de
// la famille `record_cash_wallet_movement` (table posée par la migration
// 20261130000001_cash_safe_wallet, relue sur la base dev le 2026-11-30, reprise
// telle quelle au bump du 2026-12-05) : `to` est le compte DÉBITÉ,
// `from` le compte CRÉDITÉ. Un ajustement de comptage vise la caisse choisie
// (`'WALLET'`).
//
// Si la RPC change de table, ce miroir doit changer avec elle : le test
// `cash-movement-flow.test.tsx` fige les douze lignes.

import type { AdjustableWalletCode, CashMovementType } from '../hooks/useRecordCashMovement.js';
import type { MoneyMappingKey } from './accountRefs.js';

type Side = MoneyMappingKey | 'WALLET';

export interface CashMovementFlow {
  /** Compte crédité : l'argent en sort. */
  from: Side;
  /** Compte débité : l'argent y entre. */
  to: Side;
}

export const CASH_MOVEMENT_FLOW: Readonly<Record<CashMovementType, CashMovementFlow>> = {
  undepo_to_petty:   { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_WALLET_PETTY' },
  petty_to_undepo:   { from: 'CASH_WALLET_PETTY', to: 'CASH_WALLET_UNDEPOSITED' },
  bank_deposit:      { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_BANK_OPERATING' },
  boss_withdrawal:   { from: 'CASH_WALLET_UNDEPOSITED', to: 'OWNER_DRAWING' },
  small_money_lend:  { from: 'CASH_WALLET_SMALL_MONEY', to: 'CASH_WALLET_UNDEPOSITED' },
  small_money_repay: { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_WALLET_SMALL_MONEY' },
  undepo_to_safe:    { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_WALLET_SAFE' },
  safe_to_undepo:    { from: 'CASH_WALLET_SAFE', to: 'CASH_WALLET_UNDEPOSITED' },
  safe_to_petty:     { from: 'CASH_WALLET_SAFE', to: 'CASH_WALLET_PETTY' },
  safe_bank_deposit: { from: 'CASH_WALLET_SAFE', to: 'CASH_BANK_OPERATING' },
  adjustment_gain:   { from: 'SHIFT_CASH_VARIANCE_INCOME', to: 'WALLET' },
  adjustment_loss:   { from: 'WALLET', to: 'SHIFT_CASH_VARIANCE_EXPENSE' },
};

export const WALLET_MAPPING_KEY: Readonly<Record<AdjustableWalletCode, MoneyMappingKey>> = {
  '1110': 'CASH_WALLET_UNDEPOSITED',
  '11101': 'CASH_WALLET_SAFE',
  '1111': 'CASH_WALLET_PETTY',
  '1117': 'CASH_WALLET_SMALL_MONEY',
};

/** Résout les deux côtés d'un mouvement en clés de mapping. */
export function cashMovementKeys(
  type: CashMovementType,
  wallet: AdjustableWalletCode,
): { from: MoneyMappingKey; to: MoneyMappingKey } {
  const flow = CASH_MOVEMENT_FLOW[type];
  const resolve = (side: Side): MoneyMappingKey => (side === 'WALLET' ? WALLET_MAPPING_KEY[wallet] : side);
  return { from: resolve(flow.from), to: resolve(flow.to) };
}

/**
 * Les douze types, rangés en familles pour le choix. L'ordre et les libellés
 * des options restent ceux d'avant le lot : leur reformulation relève du lot
 * F3 (langage) et de la décision D2 (nom des caisses).
 */
export const CASH_MOVEMENT_GROUPS: readonly { label: string; types: readonly CashMovementType[] }[] = [
  { label: 'Move cash between boxes', types: ['undepo_to_petty', 'petty_to_undepo', 'undepo_to_safe', 'safe_to_undepo', 'safe_to_petty'] },
  { label: 'Deposit to the bank', types: ['bank_deposit', 'safe_bank_deposit'] },
  { label: 'Owner and change float', types: ['boss_withdrawal', 'small_money_lend', 'small_money_repay'] },
  { label: 'Correct a count', types: ['adjustment_gain', 'adjustment_loss'] },
];
