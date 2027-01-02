import { expect, it, vi } from 'vitest';
import { PrinterQueue } from '../printerQueue.js';

const cashier = { ip_address: '192.168.1.8', port: 9100 };
const barista = { ip_address: '192.168.1.32', port: 9100 };
function job() {
  let finish!: () => void, fail!: (e: Error) => void;
  const done = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
  return { start: vi.fn(() => done), finish, fail };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

it('one printer handles one job at a time, two printers work in parallel', async () => {
  const queue = new PrinterQueue();
  const [first, second, other] = [job(), job(), job()];
  const a = queue.run(cashier, first.start), b = queue.run(cashier, second.start), c = queue.run(barista, other.start);
  await settle();
  expect(first.start).toHaveBeenCalled();
  expect(other.start).toHaveBeenCalled();
  expect(second.start).not.toHaveBeenCalled();
  first.finish(); await a; await settle();
  expect(second.start).toHaveBeenCalled();
  second.finish(); other.finish(); await Promise.all([b, c]); await settle();
  expect(queue.isBusy(cashier)).toBe(false);
});

it('a failed job does not block the next one', async () => {
  const queue = new PrinterQueue();
  const first = job();
  const failed = queue.run(cashier, first.start);
  const next = queue.run(cashier, () => Promise.resolve('printed'));
  expect(queue.isBusy(cashier)).toBe(true);
  first.fail(new Error('offline'));
  await expect(failed).rejects.toThrow('offline');
  await expect(next).resolves.toBe('printed');
});

it('a job whose caller gave up while waiting is never printed', async () => {
  const queue = new PrinterQueue();
  const first = job(), late = job();
  let gone = false;
  const a = queue.run(cashier, first.start), b = queue.run(cashier, late.start, () => gone);
  gone = true; first.finish(); await a;
  await expect(b).rejects.toThrow('request_abandoned');
  expect(late.start).not.toHaveBeenCalled();
});
