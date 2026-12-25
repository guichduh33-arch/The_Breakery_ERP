// apps/backoffice/src/features/controls/components/ControlsFindings.tsx
//
// ADR-060 décision 3 et 4 — rendu des alertes : quatre sections dans un ordre
// fixe (à examiner, à surveiller, actions du propriétaire, déjà expliquées),
// puis un regroupement par contrôle. Une section vide disparaît ; les quatre
// compteurs restent en tête, zéro compris, pour qu'un « 0 » se lise comme un
// résultat et non comme un oubli.

import { useState, type JSX } from 'react';
import { toast } from 'sonner';
import { cn } from '@breakery/ui';
import { formatCurrency, formatDateTimeShortWita } from '@breakery/utils';
import { Button, EmptyState } from '@/components/BackofficeUi.js';
import {
  SECTION_ORDER,
  SECTION_TITLES,
  buildSections,
  controlsErrorText,
  type Finding,
  type FindingSection,
  type SectionId,
} from '../controlsContract.js';
import { useRemoveExplanation } from '../hooks/useControls.js';
import { ExplainFindingDialog } from './ExplainFindingDialog.js';

const SECTION_TONE: Readonly<Record<SectionId, string>> = {
  review: 'text-danger-as-text',
  watch: 'text-warning',
  owner: 'text-info',
  explained: 'text-text-muted',
};

const SECTION_HINT: Readonly<Record<SectionId, string>> = {
  review: 'Check these before anything else.',
  watch: 'Not urgent, but worth a look if they repeat.',
  owner: 'Things only the owner can settle.',
  explained: 'Matched settlements and alerts explained by the owner stay visible here.',
};

interface Props {
  findings: readonly Finding[];
  /** Jour de rattachement d'une note non permanente (jour affiché ou fin de période). */
  businessDay: string;
  emptyLabel: string;
}

export function ControlsFindings({ findings, businessDay, emptyLabel }: Props): JSX.Element {
  const [explaining, setExplaining] = useState<Finding | null>(null);
  const sections = buildSections(findings);
  const counts = Object.fromEntries(SECTION_ORDER.map((id) => [id, 0])) as Record<SectionId, number>;
  for (const s of sections) counts[s.id] = s.count;

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="controls-counts">
        {SECTION_ORDER.map((id) => (
          <div key={id} className="rounded-md border border-border-subtle bg-bg-elevated px-3 py-2">
            <dt className="text-xs text-text-secondary">{SECTION_TITLES[id]}</dt>
            <dd
              className={cn('font-data text-xl font-semibold tabular-nums', counts[id] > 0 ? SECTION_TONE[id] : 'text-text-muted')}
              data-testid={`controls-count-${id}`}
            >
              {counts[id]}
            </dd>
          </div>
        ))}
      </dl>

      {sections.length === 0 ? (
        <EmptyState title={emptyLabel} description="Every control ran and found nothing to report." />
      ) : (
        sections.map((s) => <Section key={s.id} section={s} onExplain={setExplaining} />)
      )}

      <ExplainFindingDialog finding={explaining} businessDay={explaining?.day ?? businessDay} onClose={() => setExplaining(null)} />
    </div>
  );
}

function Section({ section, onExplain }: { section: FindingSection; onExplain: (f: Finding) => void }): JSX.Element {
  const headingId = `controls-section-${section.id}`;
  return (
    <section aria-labelledby={headingId} className="bo-card rounded-md p-4" data-testid={headingId}>
      <header className="mb-3">
        <h2 id={headingId} className={cn('text-base font-semibold', SECTION_TONE[section.id])}>
          {section.title} <span className="font-data tabular-nums">({section.count})</span>
        </h2>
        <p className="text-xs text-text-muted">{SECTION_HINT[section.id]}</p>
      </header>
      <div className="flex flex-col gap-4">
        {section.groups.map((g) => (
          <div key={g.ctl} data-testid={`controls-group-${section.id}-${g.ctl}`}>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-text-secondary">
              <span className="font-data">{g.ctl}</span> · {g.label}
            </h3>
            <ul className="divide-y divide-border-subtle">
              {g.findings.map((f) => <FindingRow key={f.key} finding={f} onExplain={onExplain} />)}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function FindingRow({ finding, onExplain }: { finding: Finding; onExplain: (f: Finding) => void }): JSX.Element {
  const remove = useRemoveExplanation();
  const ex = finding.explanation;

  const onRemove = async (): Promise<void> => {
    if (ex === null) return;
    try {
      await remove.mutateAsync(ex.id);
      toast.success('Note removed. The alert is back in its section.');
    } catch (e) {
      toast.error(controlsErrorText(e));
    }
  };

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2" data-testid="controls-finding">
      <div className="min-w-0 basis-full sm:flex-1">
        <p className="text-sm font-medium text-text-primary">{finding.subject}</p>
        <p className="text-sm text-text-secondary">{finding.detail}</p>
        {finding.proofView}
        {ex !== null && (
          <div className="mt-1 rounded border border-border-subtle bg-surface-inert px-2 py-1 text-sm" data-testid="controls-explanation">
            <p className="text-text-primary">{ex.note}</p>
            <p className="text-xs text-text-muted">
              {ex.by ?? 'Unknown user'} · {formatDateTimeShortWita(ex.at)} · {ex.permanent ? 'Permanent' : 'This day only'}
            </p>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {finding.amount !== null && (
          <span className="font-data text-sm tabular-nums text-text-primary" data-testid="controls-amount">
            {formatCurrency(finding.amount)}
          </span>
        )}
        {ex === null ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => onExplain(finding)}>
            Mark as explained
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" onClick={() => { void onRemove(); }} disabled={remove.isPending}>
            {remove.isPending ? 'Removing…' : 'Remove note'}
          </Button>
        )}
      </div>
    </li>
  );
}
