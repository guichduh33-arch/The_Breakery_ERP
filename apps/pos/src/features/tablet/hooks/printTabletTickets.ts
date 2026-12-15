import type { QueryClient } from '@tanstack/react-query';
import { groupItemsByStation, type TabletCart, type PrepStation, formatModifierLabels } from '@breakery/domain';
import { getStationMap, STATION_MAP_KEY } from '@/features/cart/hooks/useStationMap';
import { getStationPrinters, STATION_PRINTERS_KEY, type StationPrintersMap, type StationPrinterInfo } from '@/features/cart/hooks/useStationPrinters';
import { getKotCopies, KOT_COPIES_KEY, type KotCopies } from '@/features/settings/hooks/useKotCopies';
import type { DispatchStation, PrinterRole } from '@breakery/domain';
import { runPrintJob } from '@/services/print/printJobs';

/** La commande est déjà durable. Un échec papier ne demande jamais sa ressaisie. */
export async function printTabletTickets(qc: QueryClient, cart: TabletCart, clientUuid: string,
  orderNumber: string, serverName: string, additional: boolean, offline = false,
  onFailure?: (reason: string) => void): Promise<boolean> {
  let stage = 'Kitchen routing unavailable';
  const failed = (reason: string) => { onFailure?.(reason); return false; };
  try {
    const stations = offline ? qc.getQueryData<Record<string, DispatchStation[]>>(STATION_MAP_KEY) : await getStationMap(qc, true);
    if (!stations) return failed(stage);
    const grouped = groupItemsByStation(cart.items, stations);
    const entries = Object.entries(grouped) as [PrepStation, typeof cart.items][];
    // Pas de fausse confirmation quand le routage est absent.
    if (!entries.length || cart.items.some((item) => !item.is_cancelled &&
      !entries.some(([, items]) => items.some((candidate) => candidate.id === item.id)))) return failed('Kitchen routing missing for saved order items');
    stage = 'Kitchen print configuration unavailable';
    const printers: StationPrintersMap = offline ? qc.getQueryData<StationPrintersMap>(STATION_PRINTERS_KEY) ?? new Map<PrinterRole, StationPrinterInfo>()
      : await getStationPrinters(qc).catch(() => new Map<PrinterRole, StationPrinterInfo>());
    const copies = offline ? qc.getQueryData<KotCopies>(KOT_COPIES_KEY) : await getKotCopies(qc);
    if (!copies) return failed(stage);
    stage = 'Kitchen ticket preparation failed';
    async function print(role: PrepStation | 'waiter', items: typeof cart.items, count: number) {
      if (count === 0) return true;
      const result = await runPrintJob({ kind: role === 'waiter' ? 'waiter' : 'prep', role, order_number: orderNumber,
        ...(cart.tableNumber ? { table_number: cart.tableNumber } : {}),
        created_at: new Date().toISOString(), server_name: serverName,
        ...(additional ? { additional: true } : {}),
        items: items.map((item) => ({ name: item.name, quantity: item.quantity,
          ...(cart.notes ? { note: cart.notes } : {}),
          modifiers: [...formatModifierLabels(item.modifiers),
            ...(item.combo_components ?? []).flatMap((component) => [component.name ?? 'Component',
              ...(component.modifiers ?? []).map((m) => `${component.name ?? 'Component'}: ${m.option_label}`)])] })),
      }, printers.get(role), count, undefined, `tablet:${clientUuid}:${role}`);
      return result.success;
    }
    const results = await Promise.all(entries.map(([role, items]) => print(role, items, copies[role])));
    // Un récapitulatif par envoi, indépendant des copies de préparation.
    const waiterItems = cart.items.filter((item) => !item.is_cancelled);
    if (printers.has('waiter') && waiterItems.length > 0) {
      results.push(await print('waiter', waiterItems, copies.waiter ?? 1));
    }
    return results.every(Boolean) || failed('Check the saved print job in Printing');
  } catch { return failed(stage); }
}
