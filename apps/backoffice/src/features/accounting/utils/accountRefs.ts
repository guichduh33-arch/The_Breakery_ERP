// apps/backoffice/src/features/accounting/utils/accountRefs.ts
//
// Lot F1 (audit Finance du 2026-11-30) — nommer les comptes qu'un geste
// d'argent va toucher, AVANT qu'il ne les touche.
//
// Les RPC n'écrivent jamais un code de compte en dur : elles résolvent une CLÉ
// de mapping (`resolve_mapping_account`). L'écran fait de même : la clé est la
// source, `accounting_mappings` (lue par `useMappings`, RLS `auth_read` : tout
// compte connecté) donne le compte réel. Le repli ci-dessous ne sert que
// pendant le chargement ou si la lecture échoue. Il ne donne un CODE que pour
// les caisses, dont le code est câblé dans la RPC elle-même (`p_wallet_code`) ;
// pour les autres comptes il ne donne qu'un nom générique, sans code : un
// mapping peut être changé depuis Account mappings, et un code recopié
// deviendrait une affirmation fausse. Le serveur reste l'autorité.

/** Clés de mapping qu'un geste d'argent du back-office peut toucher. */
export type MoneyMappingKey =
  | 'CASH_WALLET_UNDEPOSITED'
  | 'CASH_WALLET_SAFE'
  | 'CASH_WALLET_PETTY'
  | 'CASH_WALLET_SMALL_MONEY'
  | 'CASH_BANK_OPERATING'
  | 'OWNER_DRAWING'
  | 'SHIFT_CASH_VARIANCE_INCOME'
  | 'SHIFT_CASH_VARIANCE_EXPENSE'
  | 'EXPENSE_AP'
  | 'EXPENSE_CASH_OUT'
  | 'EXPENSE_BANK_OUT'
  | 'EXPENSE_CARD_OUT';

export interface AccountRef {
  /** Code du compte, ou null quand on ne le connaît pas. */
  code: string | null;
  name: string;
}

/**
 * Libellés des caisses, source UNIQUE pour les tuiles de la trésorerie et les
 * dialogues qui déplacent de l'argent. Décision D2 de Mamat (2026-11-30) : le
 * 1110 (espèces encaissées pas encore déposées en banque) s'appelle « Cash to
 * deposit », le 11101 (coffre physique) « Safe ». Seuls les libellés changent :
 * les codes de compte et les valeurs d'enum restent.
 */
export const WALLET_LABELS: Readonly<Record<string, string>> = {
  '1110': 'Cash to deposit',
  '11101': 'Safe',
  '1111': 'Petty Cash',
  '1117': 'Small Money',
  '1118': 'Bank — Professional Expense Reserve',
  '1119': 'Cash Drawer',
};

const MAPPING_FALLBACK: Readonly<Record<MoneyMappingKey, AccountRef>> = {
  CASH_WALLET_UNDEPOSITED: { code: '1110', name: 'Cash to deposit' },
  CASH_WALLET_SAFE: { code: '11101', name: 'Safe' },
  CASH_WALLET_PETTY: { code: '1111', name: 'Petty Cash' },
  CASH_WALLET_SMALL_MONEY: { code: '1117', name: 'Small Money' },
  CASH_BANK_OPERATING: { code: null, name: 'Bank account' },
  OWNER_DRAWING: { code: null, name: 'Owner drawings' },
  SHIFT_CASH_VARIANCE_INCOME: { code: null, name: 'Cash variance gain' },
  SHIFT_CASH_VARIANCE_EXPENSE: { code: null, name: 'Cash variance loss' },
  EXPENSE_AP: { code: null, name: 'Expenses to pay (accounts payable)' },
  EXPENSE_CASH_OUT: { code: null, name: 'Cash account for cash payments' },
  EXPENSE_BANK_OUT: { code: null, name: 'Bank account for transfers' },
  EXPENSE_CARD_OUT: { code: null, name: 'Bank account for card payments' },
};

/** Ligne minimale d'`accounting_mappings` dont on a besoin ici. */
export interface MappingLike {
  mapping_key: string;
  account_code: string;
  account_name: string | null;
}

/**
 * Résout une clé de mapping en compte lisible. Le nom d'une caisse vient de
 * `WALLET_LABELS` pour rester identique à sa tuile ; sinon du plan comptable ;
 * sinon du repli.
 */
export function resolveMoneyAccount(
  key: MoneyMappingKey,
  mappings: readonly MappingLike[] | undefined,
): AccountRef {
  const row = mappings?.find((m) => m.mapping_key === key);
  const code = row?.account_code ?? MAPPING_FALLBACK[key].code;
  const walletName = code === null ? undefined : WALLET_LABELS[code];
  const name = walletName ?? row?.account_name ?? MAPPING_FALLBACK[key].name;
  return { code, name };
}

/** « Petty Cash · 1111 », ou le nom seul quand le code manque. */
export function accountRefLabel(ref: AccountRef): string {
  return ref.code === null ? ref.name : `${ref.name} · ${ref.code}`;
}

/** Clé de mapping du compte qui paie une dépense, selon son moyen de règlement (miroir de `_expense_settlement_mapping_key`). */
export function expenseSettlementKey(method: string): MoneyMappingKey | null {
  switch (method) {
    case 'cash': return 'EXPENSE_CASH_OUT';
    case 'transfer': return 'EXPENSE_BANK_OUT';
    case 'card': return 'EXPENSE_CARD_OUT';
    case 'credit': return 'EXPENSE_AP';
    default: return null;
  }
}
