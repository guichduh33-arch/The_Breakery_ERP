// apps/backoffice/src/features/reports/utils/pnlBuckets.ts
//
// Lot F2 (audit Finance) — de quel(s) compte(s) un poste du P&L est-il fait ?
//
// MIROIR des prédicats de `get_profit_loss_v5` (corps live relu le
// 2026-11-30). Le serveur reste l'autorité du MONTANT : ce miroir ne calcule
// rien, il dit seulement quels comptes de `lines` ouvrir pour prouver le
// poste. Si la RPC change ses bornes, ce fichier doit suivre — le test
// `pnl-buckets.test.ts` fige les prédicats relus.
//
// Note : 4190 entre à la fois dans « sales » (41%) et dans « discounts »
// (4190, 4900). C'est ainsi que le serveur l'écrit ; le miroir le reproduit.

import type { PnlLine } from '../hooks/useProfitLoss.js';

export type PnlBucket =
  | 'revenue.sales' | 'revenue.discounts' | 'revenue.adjustments'
  | 'cogs.production' | 'cogs.waste' | 'cogs.other'
  | 'opex.salary' | 'opex.rent' | 'opex.utilities' | 'opex.supplies'
  | 'opex.marketing' | 'opex.maintenance' | 'opex.other';

const OPEX_CODES: Readonly<Record<string, PnlBucket>> = {
  '6111': 'opex.salary',
  '6112': 'opex.rent',
  '6113': 'opex.utilities',
  '6114': 'opex.supplies',
  '6115': 'opex.marketing',
  '6116': 'opex.maintenance',
};

export function inPnlBucket(bucket: PnlBucket, line: Pick<PnlLine, 'code' | 'account_class'>): boolean {
  const { code, account_class: cls } = line;
  switch (bucket) {
    case 'revenue.sales':       return cls === 4 && code.startsWith('41');
    case 'revenue.discounts':   return cls === 4 && (code === '4190' || code === '4900');
    case 'revenue.adjustments': return cls === 4 && (code.startsWith('45')
      || (code.startsWith('49') && code !== '4900' && code !== '4190'));
    case 'cogs.production':     return cls === 5 && code.startsWith('51');
    case 'cogs.waste':          return cls === 5 && code.startsWith('52');
    case 'cogs.other':          return cls === 5 && !code.startsWith('51') && !code.startsWith('52');
    case 'opex.other':          return cls === 6 && OPEX_CODES[code] === undefined;
    default:                    return cls === 6 && OPEX_CODES[code] === bucket;
  }
}

/** Comptes de la période qui composent le poste, dans l'ordre des codes. */
export function pnlBucketLines(bucket: PnlBucket, lines: readonly PnlLine[]): PnlLine[] {
  return lines.filter((l) => inPnlBucket(bucket, l)).sort((a, b) => a.code.localeCompare(b.code));
}
