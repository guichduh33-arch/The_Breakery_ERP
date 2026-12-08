// apps/backoffice/src/features/controls/conformingContract.ts
//
// ADR-061 — contrat des éléments « conformes » de la page Contrôles.
//
// `controls_conforming_v1()` rend du `Json` : on rétrécit chaque élément champ
// par champ. Un élément mal formé est écarté (et compté) : on ne propose jamais
// de valider en un clic une ligne dont on n'a pas su lire les identifiants.
//
// Le serveur ne valide rien. Le BO appelle ensuite, élément par élément, les
// RPC de validation déjà en service (droits, PIN, audit inchangés).

import { mutationErrorText } from '@/lib/mutationErrorText.js';

export type BankRule = 'exact' | 'date_shift' | 'grouped';

export const BANK_RULE_LABELS: Readonly<Record<BankRule, string>> = {
  exact: 'Same day',
  date_shift: 'Date shifted',
  grouped: 'Grouped payments',
};

export interface ConformingBank {
  reconciliationId: string;
  bankLineIds: string[];
  glLineIds: string[];
  date: string;
  amount: number;
  bankText: string;
  label: string;
  rule: BankRule;
}

export interface ConformingWaste {
  declarationId: string;
  product: string;
  quantity: number;
  wasteReason: string;
  value: number;
  declaredBy: string | null;
  declaredAt: string;
}

export interface ConformingExpense {
  expenseId: string;
  expenseNumber: string;
  category: string;
  vendor: string | null;
  amount: number;
  usualMax: number | null;
  categoryCount90d: number;
  createdBy: string | null;
  expenseDate: string;
}

export interface ConformingResult {
  bank: ConformingBank[];
  waste: ConformingWaste[];
  expenses: ConformingExpense[];
  /** Éléments écartés parce que leur forme ne correspond pas au contrat. */
  rejected: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}
function uuid(v: unknown): string | null {
  return typeof v === 'string' && UUID.test(v) ? v : null;
}
function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function uuids(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out = v.map(uuid);
  return out.every((x): x is string => x !== null) ? out : null;
}

export function parseBank(v: unknown): ConformingBank | null {
  if (!isRecord(v)) return null;
  const reconciliationId = uuid(v.reconciliation_id);
  const bankLineIds = uuids(v.bank_line_ids);
  const glLineIds = uuids(v.gl_line_ids);
  const amount = num(v.amount);
  const date = str(v.date);
  const rule = str(v.rule);
  if (reconciliationId === null || bankLineIds === null || glLineIds === null || amount === null || date === null) return null;
  if (rule !== 'exact' && rule !== 'date_shift' && rule !== 'grouped') return null;
  return { reconciliationId, bankLineIds, glLineIds, date, amount, bankText: str(v.bank_text) ?? '', label: str(v.label) ?? '', rule };
}

export function parseWaste(v: unknown): ConformingWaste | null {
  if (!isRecord(v)) return null;
  const declarationId = uuid(v.declaration_id);
  const quantity = num(v.quantity);
  const value = num(v.value);
  const declaredAt = str(v.declared_at);
  if (declarationId === null || quantity === null || value === null || declaredAt === null) return null;
  return {
    declarationId, quantity, value, declaredAt,
    product: str(v.product) ?? '', wasteReason: str(v.waste_reason) ?? '', declaredBy: str(v.declared_by),
  };
}

export function parseExpense(v: unknown): ConformingExpense | null {
  if (!isRecord(v)) return null;
  const expenseId = uuid(v.expense_id);
  const amount = num(v.amount);
  const count = num(v.category_count_90d);
  if (expenseId === null || amount === null || count === null) return null;
  return {
    expenseId, amount, categoryCount90d: count,
    expenseNumber: str(v.expense_number) ?? '', category: str(v.category) ?? '', vendor: str(v.vendor),
    usualMax: num(v.usual_max), createdBy: str(v.created_by), expenseDate: str(v.expense_date) ?? '',
  };
}

function list<T>(v: unknown, parse: (x: unknown) => T | null): { items: T[]; rejected: number } {
  if (!Array.isArray(v)) return { items: [], rejected: 0 };
  const items: T[] = [];
  let rejected = 0;
  for (const raw of v) {
    const p = parse(raw);
    if (p === null) rejected += 1; else items.push(p);
  }
  return { items, rejected };
}

/** Payload de `controls_conforming_v1`. Lève si l'enveloppe est invalide. */
export function parseConformingPayload(v: unknown): ConformingResult {
  if (!isRecord(v)) throw new Error('Unexpected response from the approval list.');
  const bank = list(v.bank, parseBank);
  const waste = list(v.waste, parseWaste);
  const expenses = list(v.expenses, parseExpense);
  return {
    bank: bank.items, waste: waste.items, expenses: expenses.items,
    rejected: bank.rejected + waste.rejected + expenses.rejected,
  };
}

// ── Lots ────────────────────────────────────────────────────────────────────

export type ConformingKind = 'bank' | 'waste' | 'expenses';

export const GROUP_TITLES: Readonly<Record<ConformingKind, string>> = {
  bank: 'Bank matches',
  waste: 'Waste declarations',
  expenses: 'Expenses',
};

/** Identifiant stable d'un élément (sert à la sélection et à la clé d'idempotence). */
export function bankItemId(b: ConformingBank): string {
  return `${b.reconciliationId}:${b.bankLineIds.join(',')}:${b.glLineIds.join(',')}`;
}

/** Un refus qui ARRÊTE le lot : retenter les suivants avec ce PIN compterait vers le verrouillage. */
export function isStopError(message: string): boolean {
  // « locked » seul arrêterait aussi un lot bancaire sur un rapprochement verrouillé : on vise le PIN.
  return /invalid_pin|pin_required|pin[ _]locked|account[ _]locked|lockout|super_admin_only|unauthenticated|session changed/i.test(message);
}

export interface BatchOutcome {
  id: string;
  label: string;
  ok: boolean;
  /** Raison anglaise lisible, si échec. */
  reason?: string;
}

/**
 * Exécute le lot SÉQUENTIELLEMENT, une RPC à la fois. S'arrête au premier refus
 * bloquant (PIN faux, verrouillage, droits) : les éléments suivants restent
 * non traités et ne sont pas comptés comme échoués.
 */
export async function runSequential<T>(
  items: readonly T[],
  describe: (item: T) => { id: string; label: string },
  approve: (item: T) => Promise<void>,
  onProgress: (done: number) => void,
): Promise<{ outcomes: BatchOutcome[]; stopped: string | null }> {
  const outcomes: BatchOutcome[] = [];
  for (const item of items) {
    const { id, label } = describe(item);
    try {
      await approve(item);
      outcomes.push({ id, label, ok: true });
    } catch (e) {
      const raw = rawMessage(e);
      const reason = conformingErrorText(e);
      outcomes.push({ id, label, ok: false, reason });
      if (isStopError(raw)) {
        onProgress(outcomes.length);
        return { outcomes, stopped: reason };
      }
    }
    onProgress(outcomes.length);
  }
  return { outcomes, stopped: null };
}

function rawMessage(e: unknown): string {
  if (typeof e === 'string') return e;
  if (typeof e === 'object' && e !== null) {
    const o = e as { message?: unknown; code?: unknown };
    return `${typeof o.message === 'string' ? o.message : ''} ${typeof o.code === 'string' ? o.code : ''}`;
  }
  return '';
}

/** Traduit le refus d'une validation en phrase anglaise. Jamais de jeton brut. */
export function conformingErrorText(e: unknown): string {
  const raw = rawMessage(e);
  if (raw.includes('super_admin_only')) return 'Only the owner can approve from the controls page.';
  if (/invalid_pin|Incorrect PIN/i.test(raw)) return 'Wrong PIN. The remaining items were not processed.';
  if (raw.includes('pin_required')) return 'Enter your PIN.';
  if (/pin[ _]locked|account[ _]locked|lockout/i.test(raw)) return 'Account locked after too many wrong PINs. Try again later.';
  if (/session changed|unauthenticated/i.test(raw)) return 'Your session changed. Sign in again, then retry.';
  if (raw.includes('sod_creator_block')) return 'The creator of this expense cannot approve it.';
  if (raw.includes('sod_already_approved')) return 'You already approved a step of this expense. Another person must approve the next step.';
  if (raw.includes('missing_role')) return 'The next approval step of this expense needs another role.';
  if (/not submitted|already approved|steps already/i.test(raw)) return 'This expense is no longer waiting for approval.';
  if (/not pending|already (reviewed|approved|rejected)/i.test(raw)) return 'This declaration was already reviewed.';
  if (/(gl|bank)_line_|already_(matched|claimed)|unique_|match_/i.test(raw)) {
    return 'This bank line or entry is already matched or changed. Reconcile it manually.';
  }
  if (raw.includes('insufficient_stock')) return 'Not enough stock for this quantity. Review it in its usual screen.';
  if (/not found/i.test(raw)) return 'This item no longer exists. Refresh the list.';
  // Une phrase serveur préfixée par une fonction (« approve_x_v5: … ») n'apprend rien au propriétaire.
  if (/_v\d+:/.test(raw)) return 'The server refused this approval. Open it in its usual screen.';
  return mutationErrorText(e);
}
