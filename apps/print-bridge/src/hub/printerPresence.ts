import type { PrinterTarget } from '@breakery/domain';
import { probeTcp } from '../scan.js';

export type RegisteredPrinter = PrinterTarget & { code?: string };

/** Sonde le port sans envoyer le moindre octet d'impression. */
export async function reachablePrinterCodes(
  printers: readonly RegisteredPrinter[],
  probe: typeof probeTcp = probeTcp,
  timeoutMs = 1_500,
  isBusy: (printer: PrinterTarget) => boolean = () => false,
): Promise<string[]> {
  const results = await Promise.all(printers.map(async (printer) => ({
    code: printer.code,
    // En pleine impression, l'imprimante est présente et la sonde la gênerait.
    latency: printer.code && isBusy(printer) ? 0 : printer.code ? await probe(printer.ip_address, printer.port, timeoutMs) : null,
  })));
  return results.flatMap(({ code, latency }) => code && latency !== null ? [code] : []);
}
