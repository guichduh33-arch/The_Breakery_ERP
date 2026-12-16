import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, financialTestAuth, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';
import { validBankPayload, type BankPostSnapshot } from '@/lib/bankAttemptSchema.js';
const mockRpc = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { code: string; message: string } | null }>>());
vi.mock('@/lib/supabase.js',() => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
vi.mock('@/stores/authStore.js',async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));
import { readBankCatalog, readBankClearing, readBankDetail, sendBankManage, sendBankPost } from '../api.js';
import { parseDetail } from '../contracts.js';
const rec = '11111111-1111-4111-8111-111111111111';
const line = '22222222-2222-4222-8222-222222222222';
const match = '33333333-3333-4333-8333-333333333333';
const post: BankPostSnapshot = { reconciliationId: rec,kind: 'net_fee',bankIds: [line],bankGlIds: [match],clearingIds: [],counterAccountId: match,fee: '2000.29',date: '2026-10-27',description: 'Actual fees on receipt' };
describe('bank RPC boundary',() => {
  beforeEach(() => { mockRpc.mockReset(); resetFinancialSession(); });
  it('reads historical clearing through the updated endpoint and preserves pagination',async () => {
    mockRpc.mockResolvedValue({ data: { items: [],next_after: line },error: null });
    await expect(readBankClearing(rec,match)).resolves.toEqual({ items: [],next: line });
    expect(mockRpc).toHaveBeenCalledWith('bank_reconciliation_clearing_v3',{
      p_reconciliation_id: rec,p_after: match,p_limit: 100,
    });
  });
  it('reads ledger lines with the outside-period window and keeps the outside flag (ADR-053)',async () => {
    mockRpc.mockResolvedValue({ data: { reconciliation: { id: rec,account_id: line,period_start: '2026-10-01',period_end: '2026-10-31',status: 'draft',opening_balance: null,closing_balance: null },
      bank_lines: [],gl_lines: [{ id: match,entry_date: '2026-11-04',entry_number: 'JE-2',amount: -2980000,match_id: null,outside_period: true }],
      matches: [],imports: [],entries: [],balances: { bank_opening: null,bank_closing: null,gl_opening: 0,gl_closing: 0,bank_total: 0 },
      next_bank_after: null,next_gl_after: null,match_history_truncated: false },error: null });
    const detail = await readBankDetail(rec,0,null,31);
    expect(mockRpc).toHaveBeenCalledWith('bank_reconciliation_detail_v4',{ p_reconciliation_id: rec,p_bank_after: 0,p_limit: 100,p_outside_days: 31 });
    expect(detail.gl_lines[0]).toMatchObject({ entry_date: '2026-11-04',outside_period: true });
  });
  it('posts only the requested fees and passes PIN as an RPC argument, outside the durable payload',async () => {
    mockRpc.mockResolvedValue({ data: { ok: true,entry_id: line,je_id: rec,bank_gl_line_id: match,match_id: match },error: null });
    await sendBankPost(post,rec,'654321',() => true);
    expect(mockRpc).toHaveBeenCalledWith('bank_reconciliation_post_v9',expect.objectContaining({ p_kind: 'net_fee',p_bank_gl_line_ids: [match],p_clearing_line_ids: [],p_fee_amount: 2000.29,p_manager_pin: '654321',p_idempotency_key: rec,p_unrecorded_sale: 0 }));
    expect(post).not.toHaveProperty('pin');
  });
  it('sends a sale missed at the till only on a settlement and requires the server to confirm it (ADR-075)',async () => {
    const settle: BankPostSnapshot = { ...post,kind: 'settlement',bankGlIds: [],clearingIds: [match],fee: '16632.00',unrecordedSale: '30000.00' };
    expect(validBankPayload('bank_post',rec,settle)).toBe(true);
    expect(validBankPayload('bank_post',rec,post)).toBe(true);
    expect(validBankPayload('bank_post',rec,{ ...post,unrecordedSale: '30000.00' })).toBe(false);
    expect(validBankPayload('bank_post',rec,{ ...settle,unrecordedSale: '0.00' })).toBe(false);
    expect(validBankPayload('bank_post',rec,{ ...settle,unrecordedSale: '-30000.00' })).toBe(false);
    mockRpc.mockResolvedValueOnce({ data: { ok: true,entry_id: line,je_id: rec,bank_gl_line_id: match,match_id: match,unrecorded_sale: 30000 },error: null });
    await sendBankPost(settle,rec,'654321',() => true);
    expect(mockRpc).toHaveBeenCalledWith('bank_reconciliation_post_v9',expect.objectContaining({ p_kind: 'settlement',p_fee_amount: 16632,p_unrecorded_sale: 30000 }));
    mockRpc.mockResolvedValueOnce({ data: { ok: true,entry_id: line,je_id: rec,bank_gl_line_id: match,match_id: match,unrecorded_sale: 0 },error: null });
    await expect(sendBankPost(settle,rec,'654321',() => true)).rejects.toMatchObject({ definitive: false });
    mockRpc.mockResolvedValueOnce({ data: null,error: { code: '22023',message: 'unrecorded_sale_amount_invalid' } });
    await expect(sendBankPost(settle,rec,'654321',() => true)).rejects.toMatchObject({ definitive: true });
  });
  it('reverses a bank entry through its own endpoint, PIN as an argument and never in the saved payload (ADR-057)',async () => {
    const reverse = { kind: 'reverse' as const,reconciliationId: rec,entryId: line,entryLabel: 'net_fee · JE-1',reason: 'Fee posted by mistake' };
    mockRpc.mockResolvedValue({ data: { ok: true,entry_id: line,je_id: rec,match_id: match },error: null });
    await sendBankPost(reverse,rec,'654321',() => true);
    expect(mockRpc).toHaveBeenCalledWith('bank_reconciliation_reverse_entry_v1',{ p_entry_id: line,p_reason: 'Fee posted by mistake',p_manager_pin: '654321',p_idempotency_key: rec });
    expect(validBankPayload('bank_post',rec,reverse)).toBe(true);
    expect(validBankPayload('bank_post',rec,{ ...reverse,pin: '654321' })).toBe(false);
    expect(validBankPayload('bank_post',rec,{ ...reverse,reason: 'no' })).toBe(false);
    mockRpc.mockResolvedValueOnce({ data: { ok: true,entry_id: match,je_id: rec,match_id: match },error: null });
    await expect(sendBankPost(reverse,rec,'654321',() => true)).rejects.toMatchObject({ definitive: false });
    mockRpc.mockResolvedValueOnce({ data: null,error: { code: '22023',message: 'bank_entry_already_reversed' } });
    await expect(sendBankPost(reverse,rec,'654321',() => true)).rejects.toMatchObject({ definitive: true });
  });
  it('treats committed invalid PIN refusals as failures, and never invents success from a malformed response',async () => {
    mockRpc.mockResolvedValueOnce({ data: { ok: false,error: 'invalid_pin' },error: null });
    await expect(sendBankPost(post,rec,'wrong',() => true)).rejects.toMatchObject({ definitive: true,message: 'Incorrect PIN. Please try again.' });
    mockRpc.mockResolvedValueOnce({ data: { ok: true,je_id: rec },error: null });
    await expect(sendBankPost(post,rec,'654321',() => true)).rejects.toMatchObject({ definitive: false });
  });
  it('does not send after a session change and refuses late read responses',async () => {
    await expect(sendBankManage({ kind: 'match',reconciliationId: rec,bankIds: [line],glIds: [match] },rec,() => false)).rejects.toThrow('session changed');
    expect(mockRpc).not.toHaveBeenCalled();
    const pending = deferred<{ data: unknown; error: null }>(); mockRpc.mockReturnValueOnce(pending.promise);
    const request = readBankCatalog(); financialTestAuth.setState({ sessionToken: 'new-session' });
    pending.resolve({ data: { bank_accounts: [],counter_accounts: [],clearing_accounts: [] },error: null });
    await expect(request).rejects.toThrow('session changed');
  });
  it('normalizes finalized snapshot associations and signed debit/credit amounts',() => {
    const value = parseDetail({ reconciliation: { id: rec,account_id: line,period_start: '2026-10-01',period_end: '2026-10-31',status: 'finalized',opening_balance: 0,closing_balance: 100.29 },
      bank_lines: [{ id: line,ordinal: 1,transaction_date: '2026-10-27',amount: 100.29,description: 'Receipt' }],
      gl_lines: [{ id: rec,entry_date: '2026-10-27',entry_number: 'JE-1',debit: 100.29,credit: 0 }],
      matches: [{ id: match,bank_line_ids: [line],gl_line_ids: [rec],amount: 100.29,removed_at: null }],imports: [],entries: [],
      balances: { bank_opening: 0,bank_closing: 100.29,gl_opening: 0,gl_closing: 100.29,bank_total: 100.29 },next_bank_after: null,next_gl_after: null,match_history_truncated: false });
    expect(value.gl_lines[0]).toMatchObject({ amount: '100.29',match_id: match });
    expect(value.bank_lines[0]?.match_id).toBe(match);
    expect(() => parseDetail({ ...value,gl_lines: [{}] })).toThrow('identifier');
  });
});
