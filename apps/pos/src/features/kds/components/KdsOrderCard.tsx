// apps/pos/src/features/kds/components/KdsOrderCard.tsx
//
// Session 14 / Phase 3.A — Live order tile (KDS station view).
//
// Refs (docs/Design/backoffice):
//   - `kds configue.jpg`  — Warning Threshold = 300s (amber), Urgent Threshold
//     = 600s (red). Sourced from the BO "KDS Configuration" panel; mirrored
//     here as the on-screen ageing bands so the card colours match what
//     operators configure in BO.
//   - `live order.jpg`    — Order number rendered in gold tabular mono with a
//     `#` prefix; ticket chrome is bg-bg-elevated with a 2px coloured border
//     that escalates with age.
//   - `live order2.jpg`   — Modifier sub-lines in text-text-secondary, item
//     rows separated by a hairline; cancelled rows shown struck-through with
//     a "Cancelled" badge and reason in red.
//
// Timers use JetBrains Mono via `font-mono` (token --font-mono, D3) and
// `tabular-nums` so MM:SS digits don't jitter as they tick.
//
// CTA wiring (Start / Bump Ready / Mark Served / Cancelled badge) preserved
// from session 13 — the page-level rewrite (KdsBoard) only changes layout
// chrome, not the bump/serve flow.
//
// Session 59 (04 D1.1 / D1.3) — Start now calls the server RPC
// `kds_start_prep_timer_v1` (sets `prep_started_at`) instead of the raw
// table PATCH, and "Bump Ready" is replaced by `BumpButton`, which wraps
// `kds_bump_item_v2` and surfaces a 60s `UndoBumpToast`. The PrepTimer shows
// once an item has actually been started (`prep_started_at` set).
//
// Constraints:
//   - Zero hardcoded hex (D-color). All colours flow through tokens via
//     Tailwind preset (`bg-bg-elevated`, `text-text-primary`, `border-red`,
//     `border-amber-warn`, `text-amber-warn`, `text-red-as-text`, `text-gold`, …).
//   - No raw `style={{}}` — Tailwind classes only.
//   - StrictMode-safe — no module-scoped mutable state ; the only timer is
//     the shared `useAgeTimer` hook.

import { memo } from 'react';
import { Button, Badge } from '@breakery/ui';
import { formatOrderNumberShort, orderTypeLabel, groupModifierOptions } from '@breakery/domain';
import { toast } from 'sonner';

import { useAgeDerived, useAgeTimer } from '../hooks/useAgeTimer';
import { useKdsConfig, type KdsConfig } from '../hooks/useKdsConfig';
import { useKdsStartPrepTimer } from '../hooks/useKdsStartPrepTimer';
import { useMarkItemServed } from '../hooks/useMarkItemServed';
import { useKdsBumpOrder } from '../hooks/useKdsBumpOrder';
import type { KdsItemRow } from '../hooks/useKdsOrders';
import { BumpButton } from './BumpButton';
import { PrepTimer } from './PrepTimer';

interface KdsOrderCardProps {
  items: KdsItemRow[];
}

// S75 (task 6) — thresholds now flow from `useKdsConfig()` (business_config
// kds_warning_threshold_minutes / kds_urgent_threshold_minutes), configurable
// from the BO `KDS Configuration` panel. Defaults (5min / 10min) mirror the
// old hardcoded 300s/600s constants.

interface AgeStyle {
  border: string;
  timer: string;
  bandLabel: 'fresh' | 'warning' | 'urgent';
}

function formatAge(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  // Critique run 4 lot 5 (résiduel run 3) — un ticket oublié affichait
  // « 3371:51 » : au-delà d'une heure trente le décompte exact n'apprend
  // plus rien, le plafond dit juste « très en retard ».
  if (minutes > 99) return '99:59+';
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// Audit 2026-08-24 (perf P1) — la bande d'âge est la seule chose que le tick
// 1 s change sur la carte, et elle ne change que deux fois dans la vie d'un
// ticket. La carte s'abonne à la BANDE (useAgeDerived) ; le MM:SS vit dans la
// feuille OrderAgeClock, seule à re-render chaque seconde.
function bandOf(ageMs: number, cfg: KdsConfig): AgeStyle['bandLabel'] {
  if (ageMs >= cfg.urgentMs) return 'urgent';
  if (ageMs >= cfg.warningMs) return 'warning';
  return 'fresh';
}

function ageStyle(band: AgeStyle['bandLabel']): AgeStyle {
  if (band === 'urgent') {
    return {
      // Critique run 4 lot 5 — animate-pulse sur l'article entier faisait
      // passer « Late » et le minuteur à ~2,8:1 au creux : la pulsation vit
      // désormais sur un overlay qui ne porte QUE la bordure (voir le rendu).
      border: 'border-red',
      timer: 'text-red-as-text font-bold',
      bandLabel: 'urgent',
    };
  }
  if (band === 'warning') {
    return {
      border: 'border-amber-warn',
      timer: 'text-amber-warn font-semibold',
      bandLabel: 'warning',
    };
  }
  return {
    border: 'border-border-subtle',
    timer: 'text-text-secondary',
    bandLabel: 'fresh',
  };
}

/** Feuille MM:SS — le seul abonné au tick 1 s brut dans la carte. */
function OrderAgeClock({
  earliestSent,
  className,
}: {
  earliestSent: number;
  className: string;
}) {
  const now = useAgeTimer();
  const ageMs = Number.isFinite(earliestSent) ? now - earliestSent : 0;
  return (
    <span className={className} aria-label="Order age">
      {formatAge(ageMs)}
    </span>
  );
}

function ItemCta({ item }: { item: KdsItemRow }) {
  const startTimer = useKdsStartPrepTimer();
  const serve = useMarkItemServed();

  // Session 10: cancelled items have no actionable CTA — only the badge.
  if (item.is_cancelled) {
    return (
      <Badge variant="default" className="bg-red text-red-on-fill border-transparent">
        Cancelled
      </Badge>
    );
  }

  if (item.kitchen_status === 'pending') {
    return (
      <Button
        variant="primary"
        size="md"
        onClick={() => {
          startTimer.mutate(item.id);
        }}
        disabled={startTimer.isPending}
      >
        Start
      </Button>
    );
  }

  if (item.kitchen_status === 'preparing') {
    return <BumpButton orderItemId={item.id} />;
  }

  if (item.kitchen_status === 'ready') {
    return (
      <Button
        variant="secondary"
        size="md"
        // `green` is a bare `var()` token (not the `rgb(var()/<alpha-value>)`
        // form the `cat-*` family uses) — `hover:bg-green/10` is a dead
        // Tailwind class (silently dropped, S25-style token trap). Swap for
        // the `success-soft` semantic alias, which IS a standalone colour
        // token and matches the intent (soft positive-action highlight).
        className="border-green text-green hover:bg-success-soft"
        onClick={() => serve.mutate(item.id)}
        disabled={serve.isPending}
      >
        Mark Served
      </Button>
    );
  }

  return (
    <Badge variant="default" className="bg-green text-green-fg border-transparent">
      Ready
    </Badge>
  );
}

// Session 60 (04 D1.2) — order-scope "All ready" mass bump, wrapping
// `kds_bump_order_v2`. Only rendered when at least one live (non-cancelled)
// item is still pending/preparing. No grouped undo toast — the per-item undo
// (`kds_undo_bump_v2`, 60s via BumpButton/UndoBumpToast) stays available since
// mass-bumped items get `bumped_at` set exactly like a single bump.
function AllReadyButton({ orderId, items }: { orderId: string; items: KdsItemRow[] }) {
  const bumpOrder = useKdsBumpOrder();

  const hasActionableItems = items.some(
    (i) => !i.is_cancelled && (i.kitchen_status === 'pending' || i.kitchen_status === 'preparing'),
  );
  if (!hasActionableItems) return null;

  const handleClick = () => {
    bumpOrder.mutate(
      { orderId, itemIds: items.filter((item) => !item.is_cancelled &&
        (item.kitchen_status === 'pending' || item.kitchen_status === 'preparing')).map((item) => item.id) },
      {
        onSuccess: ({ bumpedCount }) => {
          toast.success(`${bumpedCount} item${bumpedCount === 1 ? '' : 's'} ready`, {
            style: { pointerEvents: 'none' },
          });
        },
        onError: (err: Error & { code?: string }) => {
          toast.error(err.message || 'Could not bump order');
        },
      },
    );
  };

  return (
    <Button
      variant="gold"
      size="md"
      onClick={handleClick}
      disabled={bumpOrder.isPending}
      aria-label="Bump all items to ready"
    >
      All ready
    </Button>
  );
}

function KdsOrderCardImpl({ items }: KdsOrderCardProps) {
  const cfg = useKdsConfig();

  // The card age is driven by the *oldest* item in the order (FIFO fairness).
  const earliestSent = items.reduce<number>((min, it) => {
    const t = new Date(it.sent_to_kitchen_at).getTime();
    return Number.isFinite(t) && t < min ? t : min;
  }, Number.POSITIVE_INFINITY);

  // Re-render de la carte seulement quand la bande change (2× par ticket),
  // pas à chaque seconde. Les hooks restent AVANT le early-return.
  const band = useAgeDerived((now) =>
    bandOf(Number.isFinite(earliestSent) ? now - earliestSent : 0, cfg),
  );

  const head = items[0];
  if (!head) return null;

  const style = ageStyle(band);

  return (
    <article
      data-age-band={style.bandLabel}
      // Règle du Filet (critique run 3) : l'élévation du ticket = surface +
      // bordure d'âge, pas d'ombre portée sous le cran `lg`.
      className={`relative rounded-lg border-2 bg-bg-elevated p-4 flex flex-col gap-3 ${style.border}`}
    >
      {/* motion-safe: the "Late" text badge is the non-colour signal that
          stays fully legible under reduced-motion; the pulse is a bonus —
          confined to this border-only overlay so the card CONTENT never
          dips below contrast (critique run 4 lot 5). */}
      {style.bandLabel === 'urgent' && (
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-0.5 rounded-lg border-2 border-red motion-safe:animate-pulse"
        />
      )}
      {/* flex-wrap (critique run 3, occlusion détectée en page) : sur carte
          étroite, le groupe gauche `min-w-0` se comprimait et ses chips
          `shrink-0` débordaient SOUS le groupe droit — « Takeaway » sous le
          bouton All ready, « PAID » sous « Late ». Le wrap fait descendre le
          groupe droit d'une ligne au lieu de superposer. */}
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0 w-full">
          {/* S43 P2-5a — never re-prefix `#` (was rendering `##B-123`).
              Numérotation par origine — forme courte P-001 en cuisine, le
              numéro complet P16082026001 reste sur reçus/historique/BO ;
              les formats legacy passent inchangés. */}
          <span className="font-mono text-2xl font-extrabold tabular-nums text-gold break-all">
            {formatOrderNumberShort(head.order_number)}
          </span>
          {/* Critique run 2 (2026-08-14 P1) — WHERE the plate goes, at the same
              2-3 m glance distance as the timer: `T12 · Dine-in` for table
              service, the service label alone otherwise. */}
          {head.order_type !== '' && (
            <span
              data-testid="kds-service-chip"
              className="shrink-0 text-sm font-bold uppercase tracking-widest text-text-primary border border-border-strong rounded-md px-2 py-0.5"
            >
              {head.order_type === 'dine_in' && head.table_number
                ? `T${head.table_number} · ${orderTypeLabel(head.order_type)}`
                : orderTypeLabel(head.order_type)}
            </span>
          )}
          {/* S43 P2-5b — surfaced so the kitchen knows the ticket is already paid. */}
          {(head.order_status === 'paid' || head.order_status === 'completed') && (
            <Badge variant="default" className="bg-green text-green-fg border-transparent shrink-0">
              PAID
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <AllReadyButton orderId={head.group_order_id ?? head.order_id} items={items} />
          {/* Non-colour urgency signal (colour-blind + 2-3 m glance): the age
              band is spelled out once past the warning threshold. */}
          {style.bandLabel !== 'fresh' && (
            <span
              className={`text-sm font-bold uppercase tracking-widest border rounded-md px-2 py-0.5 ${
                style.bandLabel === 'urgent'
                  ? 'border-red text-red-as-text'
                  : 'border-amber-warn text-amber-warn'
              }`}
            >
              {style.bandLabel === 'urgent' ? 'Late' : 'Waiting'}
            </span>
          )}
          <OrderAgeClock
            earliestSent={earliestSent}
            className={`font-mono text-2xl tabular-nums ${style.timer}`}
          />
        </div>
      </header>

      {/* Session 59 (17 D1.1) — order-level note (tablet), e.g. allergy / "no gluten". */}
      {head.order_notes && (
        <div
          className="rounded-md border border-warning bg-warning-soft px-3 py-2 text-sm text-amber-warn"
          data-testid="kds-order-note"
        >
          {head.order_notes}
        </div>
      )}

      <ul className="flex flex-col gap-3">
        {items.map((item) => {
          const cancelled = item.is_cancelled;
          return (
            <li
              key={item.id}
              data-cancelled={cancelled ? 'true' : undefined}
              className={`flex items-start justify-between gap-3 border-t border-border-subtle pt-3 first:border-t-0 first:pt-0 ${cancelled ? 'opacity-60' : ''}`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-mono text-2xl font-bold tabular-nums ${cancelled ? 'text-text-muted line-through' : 'text-text-primary'}`}
                  >
                    {item.quantity}×
                  </span>
                  {/* line-clamp-2 (critique run 3) : à 2-3 m, « Sandwiches
                      Baguette P… » et « …T… » tronqués sur une ligne sont
                      indistinguables ; la tuile POS s'offre déjà deux lignes. */}
                  <span
                    className={`text-2xl font-bold break-words ${cancelled ? 'text-text-muted line-through' : 'text-text-primary'}`}
                  >
                    {item.product_name}
                  </span>
                </div>
                {item.modifiers.length > 0 ? (
                  <ul className="mt-1 space-y-0.5">
                    {groupModifierOptions(item.modifiers).map((mod, idx) => (
                      <li
                        key={`${item.id}-mod-${idx}`}
                        className={`text-base ${cancelled ? 'text-text-muted line-through' : 'text-text-secondary'}`}
                      >
                        {mod.group_name}: {mod.count > 1 ? `${mod.count}× ` : ''}{mod.option_label}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {/* ADR-017 (conséquence 5) — modifiers answered on the combo's
                    components, attributed to the component so the kitchen knows
                    which drink is iced / which one takes oat milk. Indented one
                    level under the combo options above. */}
                {item.component_modifiers.length > 0 ? (
                  <ul className="mt-0.5 space-y-0.5" data-testid="kds-component-modifiers">
                    {item.component_modifiers.map((cm, idx) => (
                      <li
                        key={`${item.id}-cmod-${idx}`}
                        className={`pl-3 text-base ${cancelled ? 'text-text-muted line-through' : 'text-text-secondary'}`}
                      >
                        {cm.component_name} — {cm.group_name}: {cm.option_label}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {cancelled && item.cancelled_reason && (
                  <div className="mt-1 text-sm uppercase tracking-widest text-red-as-text">
                    Reason: {item.cancelled_reason}
                  </div>
                )}
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {!cancelled && item.prep_started_at && (
                  <PrepTimer prepStartedAt={item.prep_started_at} />
                )}
                <ItemCta item={item} />
              </div>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/**
 * Audit 2026-08-24 (perf P1) — memo avec comparateur par contenu : KdsBoard
 * reconstruit ses groupes (tableaux neufs) à chaque tick d'archivage de 15 s,
 * mais les lignes elles-mêmes (TanStack) gardent leur identité tant que les
 * données n'ont pas changé. Comparer les références des items suffit donc à
 * absorber les regroupements sans masquer une vraie mise à jour.
 */
export const KdsOrderCard = memo(
  KdsOrderCardImpl,
  (prev, next) =>
    prev.items.length === next.items.length &&
    prev.items.every((it, i) => it === next.items[i]),
);
