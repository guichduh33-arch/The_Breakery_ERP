// apps/backoffice/src/pages/controls/ControlsPage.tsx
//
// ADR-060 — la page Contrôles du propriétaire (SUPER_ADMIN seulement, garde de
// rôle dans `routes/index.tsx`). Les alertes sont calculées en direct par la
// base à l'ouverture : Daily pour un jour (la veille par défaut), Weekly pour
// les 7 jours qui finissent la veille de la date choisie (aujourd'hui par
// défaut). Rien n'est photographié.
//
// La vue et la date vivent dans l'URL (`?view=weekly&date=…`) : le retour
// arrière et un lien partagé rouvrent exactement le même calcul.

import { useCallback, type JSX } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Input, Tabs, TabsContent } from '@breakery/ui';
import { todayIsoDate } from '@breakery/utils';
import { TabsList, TabsTrigger } from '@/components/BackofficeUi.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { PageHeader } from '@/components/PageHeader.js';
import { ExceptionDashboard } from '@/features/controls/components/ExceptionDashboard.js';
import { DisplaySurplusSection } from '@/features/controls/components/DisplaySurplusSection.js';
import { ControlsFindings } from '@/features/controls/components/ControlsFindings.js';
import { SettlementsPanel } from '@/features/controls/components/SettlementsPanel.js';
import { ReadyToApprove } from '@/features/controls/components/ReadyToApprove.js';
import { controlsErrorText, isIsoDay, shiftIsoDay } from '@/features/controls/controlsContract.js';
import { useControls, type ControlsView } from '@/features/controls/hooks/useControls.js';

/** Date par défaut d'une vue, en jour MÉTIER (Asia/Makassar), jamais en UTC. */
export function defaultControlsDate(view: ControlsView): string {
  const today = todayIsoDate();
  return view === 'daily' ? shiftIsoDay(today, -1) : today;
}

export default function ControlsPage(): JSX.Element {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'settlements' ? 'settlements' : params.get('view') === 'weekly' ? 'weekly' : 'daily';
  const rawDate = params.get('date');
  const date = isIsoDay(rawDate) ? rawDate : defaultControlsDate(view === 'settlements' ? 'daily' : view);
  const today = todayIsoDate();

  const setView = useCallback((next: string) => {
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      if (next === 'weekly' || next === 'settlements') p.set('view', next); else p.delete('view');
      // Chaque vue a sa date par défaut : on ne transporte pas l'autre.
      p.delete('date');
      return p;
    });
  }, [setParams]);

  const setDate = useCallback((next: string) => {
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      if (isIsoDay(next)) p.set('date', next); else p.delete('date');
      return p;
    }, { replace: true });
  }, [setParams]);

  return (
    <div className="flex flex-col gap-[13px]">
      <NavBreadcrumb />
      <PageHeader
        title="Risk &amp; Exceptions"
        subtitle="Signals for review. A signal alone does not establish fraud."
      />

      {/* ADR-061 — au-dessus des onglets : indépendant du jour choisi. */}
      <ReadyToApprove />

      <Tabs value={view} onValueChange={setView}>
        <TabsList>
          <TabsTrigger value="daily" data-testid="controls-tab-daily">Daily</TabsTrigger>
          <TabsTrigger value="weekly" data-testid="controls-tab-weekly">Weekly</TabsTrigger>
          <TabsTrigger value="settlements">Sales &amp; Settlements</TabsTrigger>
        </TabsList>
        <TabsContent value="settlements" className="mt-3">
          {view === 'settlements' && <SettlementsPanel day={date} />}
        </TabsContent>
        <TabsContent value="daily" className="mt-3">
          {view === 'daily' && <ControlsView view="daily" date={date} max={today} onDate={setDate} />}
        </TabsContent>
        <TabsContent value="weekly" className="mt-3">
          {view === 'weekly' && <ControlsView view="weekly" date={date} max={today} onDate={setDate} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

interface ViewProps {
  view: ControlsView;
  date: string;
  max: string;
  onDate: (d: string) => void;
}

function ControlsView({ view, date, max, onDate }: ViewProps): JSX.Element {
  const q = useControls(view, date);
  const result = q.data;
  const inputId = `controls-date-${view}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <label htmlFor={inputId} className="block space-y-1 text-sm font-medium">
          {view === 'daily' ? 'Day' : 'Week ending before'}
          <Input
            id={inputId}
            type="date"
            lang="id-ID"
            value={date}
            max={max}
            onChange={(e) => onDate(e.target.value)}
            className="w-44"
            data-testid={inputId}
          />
        </label>
        {view === 'weekly' && result?.periodStart != null && result.periodEnd != null && (
          <p className="pb-2 text-sm text-text-secondary" data-testid="controls-period">
            Period covered: <span className="font-data tabular-nums">{result.periodStart}</span> to{' '}
            <span className="font-data tabular-nums">{result.periodEnd}</span>
          </p>
        )}
      </div>

      <ExceptionDashboard key={view + date} day={date} week={view === 'weekly'} />
      <DisplaySurplusSection day={date} week={view === 'weekly'} />
      {q.isLoading ? (
        <p className="text-sm text-text-muted" role="status">Running the controls…</p>
      ) : q.error !== null ? (
        <p role="alert" className="text-sm text-danger-as-text" data-testid="controls-error">
          {controlsErrorText(q.error, 'The controls could not be loaded. Try again.')}
        </p>
      ) : result !== undefined ? (
        <>
          {result.rejected > 0 && (
            <p role="status" className="text-sm text-warning" data-testid="controls-rejected">
              {result.rejected} alert{result.rejected > 1 ? 's' : ''} could not be displayed (unexpected format).
            </p>
          )}
          <ControlsFindings key={date}
            findings={result.findings}
            businessDay={result.day}
            emptyLabel={view === 'daily' ? 'No findings for this day' : 'No findings for this week'}
          />
        </>
      ) : null}
    </div>
  );
}
