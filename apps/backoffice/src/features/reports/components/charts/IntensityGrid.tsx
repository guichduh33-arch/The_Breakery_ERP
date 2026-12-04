// apps/backoffice/src/features/reports/components/charts/IntensityGrid.tsx
//
// Audit des rapports, lot A (2026-12-04) — la matrice d'INTENSITÉ : plus la
// cellule est foncée, plus il s'est passé de choses. À ne pas confondre avec
// `HeatmapGrid`, dont le barème `varianceScale` dit bon/mauvais (vert/rouge) :
// une heure chargée n'est ni bonne ni mauvaise, et la peindre en rouge
// mentirait. Ici, la rampe séquentielle bleue du thème (chart-4 → chart-1).
//
// La rampe et ses seuils de contraste sont repris À L'IDENTIQUE de la carte
// table × jour de `SalesByTablePage` (relevés de contraste en commentaire
// là-bas) ; cette page et la carte des cohortes pourront migrer ici.
//
// Un vrai `<table>` : la sémantique lignes/colonnes EST l'accessibilité de la
// matrice. Le texte de la cellule porte la valeur, le `title` le détail.

import type { JSX, ReactNode } from 'react';
import { cn } from '@breakery/ui';

/** Rampe séquentielle du thème — l'intensité EST la mesure, jamais un état. */
const INTENSITY_VARS = ['var(--chart-4)', 'var(--chart-3)', 'var(--chart-2)', 'var(--chart-1)'];

export interface IntensityCell {
  value: number;
  /** Infobulle : le détail que la cellule ne peut pas écrire. */
  title?: string;
}

export interface IntensityRow {
  key:   string;
  label: ReactNode;
  cells: IntensityCell[];
}

export interface IntensityGridProps {
  /** En-têtes de colonnes (« Mon » … « Sun »). */
  columns:   string[];
  rows:      IntensityRow[];
  /** Libellé de la colonne de lignes (« Hour »). */
  rowHeader: string;
  /** Rendu d'une valeur non nulle. */
  format:    (v: number) => string;
  /** Nom accessible, rendu en `<caption class="sr-only">`. */
  caption:   ReactNode;
  className?: string;
}

/** Cran 0..3 de la rampe, ou `null` pour une cellule vide. */
export function intensityStep(value: number, max: number): number | null {
  if (value <= 0 || max <= 0) return null;
  return Math.min(3, Math.floor((value / max) * 4));
}

export function IntensityGrid({
  columns, rows, rowHeader, format, caption, className,
}: IntensityGridProps): JSX.Element {
  const max = rows.reduce(
    (m, r) => r.cells.reduce((mm, c) => (c.value > mm ? c.value : mm), m),
    0,
  );
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border-subtle text-text-secondary">
            <th scope="col" className="py-2 text-left font-normal">{rowHeader}</th>
            {columns.map((c) => (
              <th scope="col" key={c} className="py-2 text-right font-data text-xs font-semibold uppercase tracking-widest">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-border-muted">
              <th scope="row" className="py-1.5 pr-2 text-left font-data font-normal tabular-nums">{row.label}</th>
              {row.cells.map((c, i) => {
                const step = intensityStep(c.value, max);
                return (
                  <td key={i} className="p-0.5 text-right">
                    <span
                      className={cn(
                        'block rounded-sm px-2 py-1.5 font-data text-xs tabular-nums',
                        step === null && 'text-text-subtle',
                        // Mêmes seuils que SalesByTablePage : le cran le plus
                        // foncé prend l'encre claire, le suivant l'encre du corps.
                        step === 3 && 'text-ink-fg',
                        step === 2 && 'text-text-primary',
                      )}
                      style={step !== null ? { background: INTENSITY_VARS[step] } : undefined}
                      {...(c.title !== undefined ? { title: c.title } : {})}
                      data-step={step ?? 'empty'}
                    >
                      {step !== null ? format(c.value) : '—'}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
