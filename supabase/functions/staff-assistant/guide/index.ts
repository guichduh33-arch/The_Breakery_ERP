// ADR-071 — guide opérationnel de l'assistant : assemblage des sections, généralités en tête.
import { GENERAL_GUIDE } from './general.ts';
import { PRODUCTS_GUIDE } from './products.ts';
import { INVENTORY_GUIDE } from './inventory.ts';
import { PURCHASING_GUIDE } from './purchasing.ts';
import { EXPENSES_GUIDE } from './expenses.ts';
import { ORDERS_GUIDE } from './orders.ts';
import { B2B_GUIDE } from './b2b.ts';
import { REPORTS_GUIDE } from './reports.ts';
import { SETTINGS_GUIDE } from './settings.ts';

export const STAFF_GUIDE: string = [
  GENERAL_GUIDE,
  PRODUCTS_GUIDE,
  INVENTORY_GUIDE,
  PURCHASING_GUIDE,
  EXPENSES_GUIDE,
  ORDERS_GUIDE,
  B2B_GUIDE,
  REPORTS_GUIDE,
  SETTINGS_GUIDE,
].join('\n\n');
