// apps/pos/src/features/payment/PaymentTerminal.tsx
// Session 10 — sequential multi-tender flow. Cashier picks method, types amount,
// clicks "Add Tender" to push it to the running list. When remaining = 0, "Process
// Payment" finalizes all tenders atomically via RPC v8.
//
// Single-tender fast-path: if no tenders accumulated AND a cash draft covers the
// total, the cashier can hit "Process Payment" directly — equivalent to v7 behaviour
// (the store will ship a single-element tenders array).
//
// Refactored 2026-06-01: flow logic extracted to usePaymentFlowLogic; JSX sub-blocks
// extracted to presentation components. Iso-behaviour.

import { ArrowLeft, CheckCircle2, X } from 'lucide-react';
import {
  BrandMark, Button, Currency, FullScreenModal,
  SectionLabel, TenderListBuilder, cn,
} from '@breakery/ui';
import {
  calculateChange,
} from '@breakery/domain';
import { usePaymentStore } from '@/stores/paymentStore';
import { SuccessModal } from './SuccessModal';
import { SplitPaymentFlow } from './split/SplitPaymentFlow';
import { useOrgDisplaySettings } from '@/features/settings/hooks/useOrgDisplaySettings';
import { usePaymentFlowLogic } from './hooks/usePaymentFlowLogic';
import { RetryBanner } from './components/RetryBanner';
import { PaymentRecoveryPanel } from './components/PaymentRecoveryPanel';
import { PaymentMethodGrid } from './components/PaymentMethodGrid';
import { TenderDraftPanel } from './components/TenderDraftPanel';
import { QuickPayRow } from './components/QuickPayRow';
import { OrderSummaryPanel } from './components/OrderSummaryPanel';
import { useLoyaltyPreview } from '@/features/loyalty/hooks/useLoyaltyPreview';

export interface PaymentTerminalProps {
  /** Critique run 4 lot 2 — hand-off to the shift flow when a checkout dies
   * on `no_open_shift` : the terminal closes and the OpenShiftModal opens. */
  onOpenShift?: () => void;
}

export function PaymentTerminal({ onOpenShift }: PaymentTerminalProps = {}) {
  // warm org config so SuccessModal's fire-once effect sees resolved values
  useOrgDisplaySettings();
  const {
    isOpen, close,
    user, cart, attachedCustomer, appliedPromotions, totals, tenderedSum, taxInclusive,
    selectedMethod, selectMethod, cashReceivedStr, setCashReceivedStr,
    quickAmounts, draftAmount, isCashDraft, draftTenderAmount, cashChange, draftValid,
    tenders, removeTender,
    total, remaining, fastPathReady, canProcess, checkoutPending, offlineGate, attemptLocked,
    success, lastError, splitOpen, setSplitOpen,
    handleAddTender, handleProcess, handleRetry, handleOutstanding,
    handleDismissAlreadyPaid, handleNewOrder, handleSplitComplete,
  } = usePaymentFlowLogic();
  // ADR-064 — prévision sur le panier montré au paiement ; le serveur fait foi.
  const loyaltyPreview = useLoyaltyPreview({ cart, attachedCustomer, appliedPromotions });

  const paymentId = usePaymentStore((s) => s.idempotencyKey);
  const recoveryError = usePaymentStore((s) => s.recoveryError);
  const offlineAttempt = usePaymentStore((s) => s.attempt?.offline === true);
  if (recoveryError) return (
    <FullScreenModal open={isOpen} onOpenChange={close} accessibleTitle="Payment recovery required">
      <div className="m-auto max-w-lg p-6 space-y-4" role="alert">
        <h2 className="text-xl font-semibold">Payment recovery required</h2>
        <p>{recoveryError}</p>
        <p className="text-text-secondary">Keep this browser's saved data. Reload to retry reading the saved payment.</p>
        <Button variant="gold" onClick={() => window.location.reload()}>Reload terminal</Button>
        <PaymentRecoveryPanel readable={false} />
      </div>
    </FullScreenModal>
  );

  if (success) {
    return (
      <SuccessModal
        open
        orderNumber={success.orderNumber}
        receiptId={success.orderId ?? paymentId}
        {...(success.orderId ? { orderId: success.orderId } : {})}
        paymentAttemptId={paymentId}
        total={success.total}
        taxAmount={success.taxAmount}
        changeGiven={success.changeGiven}
        pointsEarned={success.pointsEarned}
        cart={cart}
        paymentMethod={success.paymentMethod}
        tenders={tenders}
        // Critique 2026-08-29 (P3) — on a split whose first tender is cash the
        // draft string is stale/empty : the success state now carries the cash
        // actually received, summed from the shipped tenders.
        cashReceived={success.cashReceived ?? Number(cashReceivedStr || '0')}
        cashierName={user?.full_name ?? 'Cashier'}
        onNewOrder={handleNewOrder}
        {...(success.subtotal !== undefined ? { subtotal: success.subtotal } : {})}
        {...(success.lines ? { lines: success.lines } : {})}
        {...(success.customerName ? { customerName: success.customerName } : {})}
        {...(success.loyaltyBalanceAfter !== undefined ? { loyaltyBalanceAfter: success.loyaltyBalanceAfter } : {})}
        {...(success.appliedPromotions ? { appliedPromotions: success.appliedPromotions } : {})}
        {...(success.offline ? { offline: true } : {})}
        {...(success.outstandingDue !== undefined ? { outstandingDue: success.outstandingDue, amountReceived: success.amountReceived ?? 0, amountPaid: success.amountPaid ?? 0 } : {})}
      />
    );
  }

  if (splitOpen) {
    return (
      <FullScreenModal open={isOpen} onOpenChange={close} accessibleTitle="Payment terminal">
        <SplitPaymentFlow
          cartItems={cart.items}
          grandTotal={total}
          onCancel={() => setSplitOpen(false)}
          onComplete={(t) => { void handleSplitComplete(t); }}
        />
      </FullScreenModal>
    );
  }

  return (
    <FullScreenModal open={isOpen} onOpenChange={close} accessibleTitle="Payment terminal">
      {/* Critique run 4 lot 1 (adapt) — sous md le groupe droit (cashier +
          Back to Cart + X) déborde des 390 px : le header passe en wrap et
          libère sa hauteur au lieu de pousser un scroll horizontal. */}
      <header className="min-h-14 flex max-md:flex-wrap items-center justify-between gap-x-3 max-md:gap-y-1 max-md:py-2 px-6 border-b border-border-subtle bg-bg-elevated">
        <div className="flex items-center gap-3">
          <BrandMark size="sm" />
          <span className="text-text-secondary text-xs uppercase tracking-widest">Terminal</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-text-secondary text-sm">Cashier: <span className="text-text-primary font-semibold">{user?.full_name}</span></span>
          <Button variant="ghost" size="sm" onClick={close}>
            <ArrowLeft className="h-4 w-4 mr-2" aria-hidden /> Back to Cart
          </Button>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={close}>
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>
      </header>

      {/* Critique run 4 lot 1 (adapt) — grid-cols-2 sans breakpoint : à 390 px
          chaque colonne tombait à ~195 px et le pavé imbriqué à ~22 px par
          touche (spec 80 px, WCAG 1.4.10). Sous md : une colonne, le corps
          entier défile, les contrôles de paiement passent devant le
          récapitulatif (le pouce atteint l'argent sans scroller le ticket).
          Arbitrage 2026-08-29 (propriétaire) — le récap se compacte à 2fr/3fr :
          la moitié pleine répétait le panier et le /display, la place revient
          aux contrôles d'argent. */}
      <div className="flex-1 min-h-0 flex flex-col min-[1100px]:grid min-[1100px]:grid-cols-[2fr_3fr] gap-px bg-border-subtle overflow-y-auto min-[1100px]:overflow-hidden">
        {/* LEFT — order summary */}
        <OrderSummaryPanel
          cart={cart}
          attachedCustomer={attachedCustomer}
          appliedPromotions={appliedPromotions}
          totals={totals}
          taxInclusive={taxInclusive}
          loyaltyPreview={loyaltyPreview}
        />

        {/* RIGHT — payment controls */}
        <section className="bg-bg-base p-4 min-h-0 overflow-y-auto max-[1099px]:shrink-0 max-[1099px]:overflow-visible max-[1099px]:order-first">
          {/* ADR-015 — état hors-ligne : tous moyens sauf l'avoir, ou blocage. */}
          {offlineGate.offlineMode && (
            <div
              data-testid="offline-cash-banner"
              className={cn(
                'mb-4 rounded-md border px-4 py-3 text-sm',
                offlineGate.paymentsAllowed
                  ? 'border-gold bg-gold-soft text-gold'
                  : 'border-red-as-text bg-danger-soft text-red-as-text',
              )}
            >
              {/* Critique 2026-08-29 (P2) — the snake_case config key leaked
                  into cashier copy for a Back-Office-only switch : name the
                  human action instead. */}
              {offlineGate.paymentsAllowed
                ? 'Offline mode — payments accepted (store credit excluded), will resync once the cloud is back'
                : 'Offline payments are disabled — ask a manager to enable them in the Back Office (Network settings)'}
            </div>
          )}
          {/* Critique run 3 (polish) — le même état était narré trois fois
              (« Total Amount » ×2, Remaining, progression) avant tout tender.
              Le panneau droit dit « Amount Due » (ce qu'on encaisse, distinct
              du total récapitulatif de gauche) ; la progression et le restant
              n'apparaissent qu'une fois un tender posé, quand ils divergent
              réellement du total. */}
          {/* Critique 2026-08-29 (P2) — dès qu'un tender est posé, le nombre
              que le caissier lit à voix haute est le RESTANT, pas le total :
              c'est lui qui prend le text-4xl or, le total se rétrograde en
              ligne secondaire (Règle « Data = la valeur qu'on lit à voix
              haute »). */}
          <div className="space-y-1 mb-4">
            <SectionLabel as="div">{tenders.length > 0 ? 'Remaining Due' : 'Amount Due'}</SectionLabel>
            <Currency
              amount={tenders.length > 0 ? remaining : totals.total}
              emphasis="gold"
              className="text-4xl block"
            />
            {tenders.length > 0 && (
              <>
                <div
                  aria-hidden
                  className="h-0.5 w-full rounded-full bg-border-subtle overflow-hidden mt-2"
                >
                  <div
                    className="h-full bg-gold transition-all duration-300"
                    style={{ width: `${total > 0 ? Math.min(100, (tenderedSum / total) * 100) : 0}%` }}
                  />
                </div>
                <div className="text-xs text-text-secondary text-right pt-1">
                  Total: <span className="text-text-primary font-mono"><Currency amount={totals.total} /></span>
                </div>
              </>
            )}
          </div>

          {/* Accumulated tenders list (session 10) */}
          {tenders.length > 0 && (
            <div className="mb-4">
              <TenderListBuilder
                tenders={tenders.map((t) => ({
                  method: t.method,
                  amount: t.amount,
                  ...(t.cash_received !== undefined ? { cash_received: t.cash_received } : {}),
                  ...(t.change_given !== undefined ? { change_given: t.change_given } : {}),
                }))}
                remaining={remaining}
                onRemoveTender={removeTender}
              />
            </div>
          )}

          <RetryBanner
            lastError={lastError}
            checkoutPending={checkoutPending}
            onRetry={handleRetry}
            onDismissAlreadyPaid={handleDismissAlreadyPaid}
            {...(onOpenShift ? { onOpenShift: () => { close(); onOpenShift(); } } : {})}
          />
          {attemptLocked && lastError && lastError.kind !== 'already_paid' && !offlineAttempt && (
            <PaymentRecoveryPanel disabled={checkoutPending} />
          )}

          {/* Quick-pay row : prominent CASH EXACT (when fast-path-ready) + SPLIT BY ITEM */}
          {remaining > 0 && !attemptLocked && (
            <QuickPayRow
              fastPathReady={fastPathReady}
              isCashDraft={isCashDraft}
              selectedMethod={selectedMethod}
              total={total}
              draftAmount={draftAmount}
              checkoutPending={checkoutPending}
              cartEmpty={cart.items.length === 0}
              onProcess={() => { void handleProcess(); }}
              // ADR-015 — le split est désormais disponible hors-ligne :
              // l'outbox porte un tableau de règlements et pay_existing_order
              // les rejoue via p_payments (1..5).
              onSplitOpen={() => { setSplitOpen(true); }}
            />
          )}

          {remaining > 0 && !attemptLocked && (
            <>
              <PaymentMethodGrid selectedMethod={selectedMethod} onSelect={selectMethod}
                onOutstanding={() => { void handleOutstanding(); }}
                outstandingDisabled={remaining <= 0 || checkoutPending || cart.items.length === 0} />

              {selectedMethod && (
                <TenderDraftPanel
                  cashReceivedStr={cashReceivedStr}
                  setCashReceivedStr={setCashReceivedStr}
                  isCashDraft={isCashDraft}
                  cashChange={cashChange}
                  draftTenderAmount={draftTenderAmount}
                  draftAmount={draftAmount}
                  remaining={remaining}
                  quickAmounts={quickAmounts}
                  draftValid={draftValid}
                  onAddTender={handleAddTender}
                />
              )}
            </>
          )}
        </section>
      </div>

      <footer className="min-h-20 shrink-0 flex items-center justify-between gap-3 px-4 border-t border-border-subtle bg-bg-elevated">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        {/* GREEN (primary), not gold — intentional. Gold = "go to pay" (the
            Checkout button in BottomActionBar); green = "commit the money"
            here, the irreversible final action. See BottomActionBar checkout.
            Audit esthétique 2026-07-08 (batch 3) — when the fast-path "Exact"
            shortcut is showing (QuickPayRow, also green + also calls
            handleProcess), TWO green commit CTAs competed on one screen. In that
            state this footer button demotes to secondary so a single green
            focal point remains; it stays enabled as the fallback commit. */}
        <Button
          variant={fastPathReady ? 'secondary' : 'primary'}
          size="md"
          disabled={!canProcess || checkoutPending || attemptLocked}
          onClick={() => { void handleProcess(); }}
        >
          {checkoutPending ? (
            'Processing…'
          ) : (
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              Process Payment
            </span>
          )}
        </Button>
      </footer>
    </FullScreenModal>
  );
}

// calculateChange import retained for potential SuccessModal interplay; helpers kept in domain.
void calculateChange;
