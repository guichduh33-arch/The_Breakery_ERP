// apps/backoffice/src/features/accounting/utils/glossary.ts
//
// Lot F3 (audit Finance du 2026-11-30) — le glossaire du gérant. Une phrase et
// un exemple par terme, rien de plus : l'info-bulle doit se lire d'un regard,
// pas remplacer un cours de comptabilité. Les exemples restent sans montant
// pour ne pas figer un format de nombre hors de `@breakery/utils`.

export type GlossaryKey =
  | 'debit'
  | 'credit'
  | 'opening_balance'
  | 'closing_balance'
  | 'cogs'
  | 'retained_earnings'
  | 'profit_ytd';

export interface GlossaryEntry {
  /** Le terme tel qu'il s'affiche. */
  term: string;
  /** Une phrase qui dit ce que c'est. */
  definition: string;
  /** Un cas de la boulangerie. */
  example: string;
}

export const GLOSSARY: Readonly<Record<GlossaryKey, GlossaryEntry>> = {
  debit: {
    term: 'Debit',
    definition: 'The left side of an entry: money arriving in a cash or bank account, or a cost growing.',
    example: 'A cash sale debits the cash drawer.',
  },
  credit: {
    term: 'Credit',
    definition: 'The right side of an entry: money leaving a cash or bank account, or revenue or a debt growing.',
    example: 'The same cash sale credits sales revenue.',
  },
  opening_balance: {
    term: 'Opening balance',
    definition: 'What the account held at the start of the period, before any movement in it.',
    example: 'The cash held on the 1st of the month, before that day’s sales.',
  },
  closing_balance: {
    term: 'Closing balance',
    definition: 'What the account holds at the end of the period: the opening balance plus every movement in it.',
    example: 'The cash held on the last day of the month, after the last deposit.',
  },
  cogs: {
    term: 'COGS',
    definition: 'Cost of goods sold: what the ingredients and products you sold cost you.',
    example: 'The flour, butter and eggs inside the croissants sold this month.',
  },
  retained_earnings: {
    term: 'Retained earnings',
    definition: 'The profit of past years that stayed in the business instead of being paid out.',
    example: 'Last year’s profit, moved here by the annual close.',
  },
  profit_ytd: {
    term: 'Profit so far this year',
    definition: 'This year’s revenue minus this year’s costs, computed live. It is not posted until the annual close.',
    example: 'At the annual close, it moves into retained earnings.',
  },
};
