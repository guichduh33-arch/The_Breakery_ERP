// ADR-072 — code du portail Wi-Fi clients : bloc commun (ticket payé,
// addition) et petit ticket « Wi-Fi code » donné avant paiement.
import type { StationTicketPayload, WifiCode } from '@breakery/domain';
import type { PrinterLike } from './printerLike.js';

/** Bloc centré « Free Wi-Fi » + code en gras, précédé d'un trait. */
export function printWifiBlock(p: PrinterLike, wifi: WifiCode | undefined): void {
  if (!wifi?.code) return;
  p.drawLine();
  p.alignCenter();
  p.println(`Free Wi-Fi: ${wifi.ssid}`);
  p.bold(true);
  p.println(`Code: ${wifi.code}`);
  p.bold(false);
  p.alignLeft();
}

/** Ticket `kind: 'wifi'` : le réseau et le code, sans article ni montant. */
export function renderWifiSlip(p: PrinterLike, t: StationTicketPayload): void {
  p.alignCenter();
  p.bold(true);
  p.println('FREE WI-FI');
  p.bold(false);
  p.println(t.order_number);
  if (t.table_number !== undefined && t.order_number !== `Table ${t.table_number}`) {
    p.println(`Table ${t.table_number}`);
  }
  p.drawLine();
  p.println(`Network: ${t.wifi?.ssid ?? ''}`);
  p.bold(true);
  p.setTextSize(1, 1);
  p.println(t.wifi?.code ?? '');
  p.setTextNormal();
  p.bold(false);
  p.println('One code, up to 2 devices');
  p.alignLeft();
  p.newLine();
  p.cut();
}
