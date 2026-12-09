// Tri des lignes chargées du relevé et du grand livre. Présentation seule : le
// serveur pagine toujours dans son ordre, le tri ne porte que sur ce qui est chargé.
import { decimalCents } from './money.js';

export type LineSort = 'date' | 'amount_desc' | 'amount_asc' | 'name';
export const LINE_SORTS: { value: LineSort; label: string }[] = [
  { value: 'date', label: 'Date' },
  { value: 'amount_desc', label: 'Amount, largest first' },
  { value: 'amount_asc', label: 'Amount, smallest first' },
  { value: 'name', label: 'Name, A to Z' },
];
export interface SortableLine { date: string; label: string; amount: string; party?: string | null | undefined }

/** Un relevé exporte souvent ses libellés entre guillemets : on les retire à l'affichage, jamais à la donnée. */
export const cleanLabel = (text: string) => text.replace(/^"+|"+$/g, '').trim();
/** Le nom trié est le tiers s'il est connu, sinon le libellé. */
export const sortName = (line: SortableLine) => cleanLabel(line.party ?? line.label).toLocaleLowerCase('en');

/** Copie triée ; l'ordre d'origine départage les égalités (tri stable). */
export function sortLines<T extends SortableLine>(lines: T[], sort: LineSort): T[] {
  const copy = [...lines];
  if (sort === 'date') return copy.sort((a, b) => a.date.localeCompare(b.date));
  if (sort === 'name') return copy.sort((a, b) => sortName(a).localeCompare(sortName(b), 'en'));
  // Taille du mouvement, sans son sens : une sortie de 2 M se range à côté de
  // l'écriture de 2 M, des deux côtés de l'écran.
  const sign = sort === 'amount_desc' ? -1 : 1;
  const size = (value: string) => { const cents = decimalCents(value); return cents < 0n ? -cents : cents; };
  return copy.sort((a, b) => {
    const x = size(a.amount), y = size(b.amount);
    return x === y ? 0 : (x < y ? -1 : 1) * sign;
  });
}
