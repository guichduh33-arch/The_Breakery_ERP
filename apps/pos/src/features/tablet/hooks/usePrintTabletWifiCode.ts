// ADR-072 — ticket « Wi-Fi code » d'une commande sur place encore ouverte,
// pour le client attablé qui paie en partant. Le code est réservé pour la
// commande : l'addition puis le ticket payé rendent le même code.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { wifiCodeSlipPayload, type BillPrinterRole } from '@breakery/domain';
import { useAuthStore } from '@/stores/authStore';
import { runPrintJob } from '@/services/print/printJobs';
import { getStationPrinters } from '@/features/cart/hooks/useStationPrinters';
import { claimWifiVoucher } from '@/features/payment/wifiVoucher';
import { fetchTabletBillOrder } from './usePrintTabletBill';

export interface PrintTabletWifiCodeInput {
  orderId: string;
  role: BillPrinterRole;
}

export function usePrintTabletWifiCode() {
  const qc = useQueryClient();
  const serverName = useAuthStore((s) => s.user?.full_name ?? 'Staff');

  return useMutation<void, Error, PrintTabletWifiCodeInput>({
    mutationFn: async ({ orderId, role }) => {
      const printers = await getStationPrinters(qc);
      const printer = printers.get(role);
      if (!printer) throw new Error(`no_${role}_printer`);
      // Relit la commande : elle doit être encore ouverte.
      const order = await fetchTabletBillOrder(orderId);
      const wifi = await claimWifiVoucher(orderId);
      if (!wifi) throw new Error('no_wifi_code');
      const payload = wifiCodeSlipPayload(order, wifi, {
        role, created_at: new Date().toISOString(), server_name: serverName,
      });
      const result = await runPrintJob(payload, printer);
      if (!result.success) throw new Error(result.error ?? 'print_failed');
    },
  });
}
