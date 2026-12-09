// apps/pos/src/pages/Pos.tsx
//
// Session 14 — Phase 2.A — POS shell.
//
// Refactor highlights (vs. Session 13 baseline) :
//   - Top-left now renders the canonical <BrandMark size="md" />
//     replacing the prior "The Breakery" text wordmark (per D7.1).
//   - A hamburger icon (Menu) at the LEFT of the top bar opens the new
//     <SideMenuDrawer> with master nav links (history, reports, debts,
//     customers, live sessions, settings, lock terminal, sign out).
//   - The right-side header still surfaces the cashier name + a quick
//     History shortcut, but the legacy Settings / Logout icons moved into
//     the drawer to match ref 87 (single hamburger entry point).
//   - The middle column now consumes the new <CategoryNav> (vertical
//     uppercase labels, gold accent for the active row) and ProductGrid
//     renders its own title + search bar (cf. ref 01).
//
// Cart panel / payment terminal / shift / customer-search modal are
// unchanged — pos-cart / pos-flow own those surfaces in Phase 2.B/C.

import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Menu, History } from 'lucide-react';
import {
  BrandMark,
  Button,
  FullScreenModal,
} from '@breakery/ui';
import { usePickedUpOrderSync } from '@/features/inbox/hooks/usePickedUpOrderSync';
import { DeviceSyncButton } from '@/features/sync/DeviceSyncButton';
import { CategoryNav } from '@/features/products/CategoryNav';
import { ProductTapHandler } from '@/features/products/ProductTapHandler';
import { SideMenuDrawer } from '@/features/nav/SideMenuDrawer';
import { CartEffects } from '@/features/cart/CartEffects';
import { DisplayPhoneAttach } from '@/features/cart/DisplayPhoneAttach';
import { ResponsiveOrderPanel } from '@/features/cart/ResponsiveOrderPanel';
import { useProducts } from '@/features/products/hooks/useProducts';
import { BottomActionBar } from '@/features/cart/BottomActionBar';
const CustomerAttachModal = lazy(() => import('@/features/cart/CustomerAttachModal').then((module) => ({ default: module.CustomerAttachModal })));
import { HeldOrdersModal } from '@/features/cart/HeldOrdersModal';
import { OpenShiftModal } from '@/features/shift/OpenShiftModal';
const CloseShiftModal = lazy(() => import('@/features/shift/components/CloseShiftModal').then((module) => ({ default: module.CloseShiftModal })));
import { useShiftCloseSummary } from '@/features/shift/hooks/useShiftCloseSummary';
import { ShiftClosedState } from '@/features/shift/ShiftClosedState';
import { PaymentTerminal } from '@/features/payment/PaymentTerminal';
const OrderHistoryPanel = lazy(() => import('@/features/order-history/OrderHistoryPanel').then((module) => ({ default: module.OrderHistoryPanel })));
const LiveSessionsModal = lazy(() => import('@/features/shift/LiveSessionsModal').then((module) => ({ default: module.LiveSessionsModal })));
const OtherShiftCloseFlow = lazy(() => import('@/features/shift/components/OtherShiftCloseFlow').then((module) => ({ default: module.OtherShiftCloseFlow })));
const ChangePinModal = lazy(() => import('@/features/auth/ChangePinModal').then((module) => ({ default: module.ChangePinModal })));
import { TerminalLockedOverlay } from '@/features/auth/TerminalLockedOverlay';
import { useAuthStore } from '@/stores/authStore';
import { useCurrentShift } from '@/features/shift/hooks/useShift';
import { useCustomerCartPricing } from '@/features/customerCategories/hooks/useCustomerCartPricing';
import { useCloudPing } from '@/features/lan/hooks/useCloudPing';
import { useOfflineReplay } from '@/features/lan/hooks/useOfflineReplay';
import { useOfflinePaymentGate } from '@/features/lan/hooks/useOfflinePaymentGate';
import { useOfflinePendingCount } from '@/features/lan/hooks/useOfflinePendingCount';
import { QuarantineAlertBanner } from '@/features/lan/QuarantineAlertBanner';
import { supabase, supabaseUrl } from '@/lib/supabase';
import { loginWithPin } from '@breakery/supabase';
import type { Customer } from '@breakery/domain';
import type { CustomerWithCategory } from '@/stores/cartStore';

export default function PosPage() {
  const navigate = useNavigate();
  // Une serveuse peut ajouter une tournée à la commande de salle que ce panier
  // tient déjà : sans cette resynchronisation, le caissier encaisserait un
  // total périmé et `pay_existing_order` le refuserait sans qu'il comprenne.
  usePickedUpOrderSync();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const isLocked = useAuthStore((s) => s.isLocked);
  const lock = useAuthStore((s) => s.lock);
  const [selectedSlug, setSelectedSlug] = useState<string | null>('favorites');
  const catalog = useProducts();
  useEffect(() => {
    if (catalog.data && selectedSlug === 'favorites' && !catalog.data.some((p) => p.is_favorite)) setSelectedSlug(null);
  }, [catalog.data, selectedSlug]);
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  // ADR-064 — numéro tapé sur l'écran client, à préremplir dans la création rapide.
  const [customerPrefillPhone, setCustomerPrefillPhone] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [liveSessionsOpen, setLiveSessionsOpen] = useState(false);
  // S3-01 — session d'un autre caissier qu'un manager clôture.
  const [otherShiftToClose, setOtherShiftToClose] = useState<{ id: string; cashier: string } | null>(null);
  // Critique run 3 (polish) — les entrées « Held Orders » et « Customer List »
  // du tiroir étaient disabled en permanence : Pos ne passait jamais leurs
  // handlers. Le tiroir ouvre désormais la même modale d'ardoises que la barre
  // (instance dédiée, une seule ouverte à la fois) et la recherche client.
  const [heldFromMenuOpen, setHeldFromMenuOpen] = useState(false);
  // Session 19 / Phase 3.C — self-change PIN modal (greenfield).
  const [changePinOpen, setChangePinOpen] = useState(false);
  const currentUserId = user?.id ?? null;

  const { data: currentShift, isLoading: shiftLoading } = useCurrentShift();
  const needsShift = !shiftLoading && !currentShift;
  // Two-stage shift gate (Session 14 / Phase 2.C) :
  //   1. ShiftClosedState alert (ref 10) — shown when needsShift is true.
  //   2. OpenShiftModal (refs 11-13) — opens when cashier clicks "Open a Shift".
  // The alert can be dismissed (Cancel) without opening a shift ; the user
  // then re-triggers it via any cart action requiring a shift.
  const [openShiftOpen, setOpenShiftOpen] = useState(false);
  const [shiftAlertDismissed, setShiftAlertDismissed] = useState(false);
  const shiftAlertOpen = needsShift && !openShiftOpen && !shiftAlertDismissed;

  // POS audit 2026-06-12 lot 3 — close-shift flow. The summary query only
  // runs while the modal is requested so the preview is fresh at open time;
  // close_shift_v16 recomputes server-side regardless.
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const closeSummaryQuery = useShiftCloseSummary(
    closeShiftOpen ? (currentShift?.id ?? null) : null,
  );

  const closeSummary = closeSummaryQuery.data;

  const customerPricing = useCustomerCartPricing();

  // Heartbeat LAN + présence bus : montés au shell (HubPresenceMount,
  // App.tsx) depuis le 2026-08-25 — la présence survit à la navigation
  // vers les satellites (/pos/settings en tête).
  // Spec 006x lot 3 — détection internet down (le fire bascule sur le bus LAN).
  useCloudPing();
  // Spec 006x lot 4 — replay de l'outbox offline au retour du cloud. ADR-015 :
  // le gate ne bloque plus que sur le réglage, jamais sur la durée de coupure.
  useOfflineReplay();
  const offlineGate = useOfflinePaymentGate();
  // Backlog d'intents offline — alimente la pastille de régime du header.
  const pendingIntents = useOfflinePendingCount();

  async function handleLogout() {
    await logout();
    // react-router v7 : navigate() renvoie une Promise (lint ratchet).
    void navigate('/login', { replace: true });
  }

  // S37 C5 (SEC-03) — search/create go through the SECURITY DEFINER customer
  // RPCs v3 so they survive the customers.read SELECT gate (PII cutover).
  // S50 W1.4 — bumped v2 → v3 (dual gate: customers.read OR pos.sale.create).
  // ADR-013 Lot 4 — v3 → v4 (+ store_credit_balance).
  async function searchCustomers(query: string): Promise<CustomerWithCategory[]> {
    if (query.trim().length < 2) return [];
    const { data, error } = await supabase.rpc('search_customers_v4', {
      p_query: query,
      p_limit: 10,
    });
    if (error) throw new Error('Customer search unavailable — try again');
    return (data ?? []).map((row) => ({
      ...row,
      category: row.category ?? null,
    })) as unknown as CustomerWithCategory[];
  }

  // ADR-064 décision 6 — numéro exact tapé sur l'écran client (même forme de ligne que v4).
  async function findCustomersByPhone(phone: string): Promise<CustomerWithCategory[]> {
    const { data, error } = await supabase.rpc('find_customers_by_phone_v2', { p_phone: phone });
    if (error) throw new Error('Customer lookup unavailable — try again');
    return (data ?? []).map((row) => ({
      ...row,
      category: row.category ?? null,
    })) as unknown as CustomerWithCategory[];
  }

  async function createCustomer(input: { name: string; phone: string; email?: string }): Promise<Customer> {
    // Default category is assigned server-side by create_customer_v3 (_019).
    const { data, error } = await supabase.rpc('create_customer_v3', {
      p_name: input.name,
      p_phone: input.phone,
      ...(input.email ? { p_email: input.email } : {}),
    });
    if (error) throw error;
    const row = (data ?? [])[0];
    if (!row) throw new Error('create_customer_v3 returned no row');
    return row as unknown as Customer;
  }

  async function handleSelectCustomer(customer: CustomerWithCategory | null): Promise<boolean> {
    const outcome = await customerPricing.change(customer);
    if (outcome.status === 'error') toast.error(outcome.message);
    return outcome.status === 'applied';
  }

  function handleDetachCustomer() { void handleSelectCustomer(null); }

  return (
    <div className="h-dvh flex flex-col bg-bg-base text-text-primary">
      {/* ADR-015 — la fenêtre de durée est supprimée. Il ne reste qu'un cas de
          blocage : le hors-ligne n'a jamais été activé en réglages. */}
      {offlineGate.offlineMode && offlineGate.blockedReason === 'payments_disabled' && (
        <div
          data-testid="offline-payments-disabled-banner"
          className="px-4 py-2 text-sm font-semibold text-center bg-danger-soft text-red-as-text border-b border-danger"
        >
          Offline mode — checkout disabled in settings, no sale possible until the cloud connection returns
        </div>
      )}
      {/* S3-17 — ADR-018 D5 : règlement hors ligne refusé au rejeu, alerte
          persistante sans bouton de fermeture. */}
      <QuarantineAlertBanner />
      <header className="h-14 shrink-0 px-4 flex items-center justify-between border-b border-border-subtle bg-bg-elevated">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => setMenuOpen(true)}
            data-testid="pos-menu-trigger"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <BrandMark size="md" />
          <span className="font-display text-sm text-text-muted uppercase tracking-widest">
            POS
          </span>
        </div>
        {/* Audit 2026-08-24 (responsive P1) — min-w-0 sur le groupe et truncate
            sur le nom : un caissier au nom long + pastille offline poussait un
            défilement horizontal sur l'écran principal. Le nom est la seule
            chose compressible du header. */}
        <div className="flex items-center gap-2 min-w-0">
          <DeviceSyncButton />
          {/* Critique run 4 lot 2 — vérité du poste : l'alerte « No shift »
              se balaye, et sans rappel le caissier compose une commande
              entière avant d'échouer au process. La pastille reste tant
              qu'aucune session n'est ouverte, et elle EST le chemin de
              récupération (tapable-et-explique, comme Hold). */}
          {needsShift && (
            <button
              type="button"
              data-testid="no-shift-pill"
              // Review de pile — ne pas ré-armer l'alerte balayée : annuler la
              // modale ne doit pas faire resurgir le plein-écran ShiftClosedState.
              onClick={() => setOpenShiftOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-warning bg-warning-soft px-3 py-1 text-xs font-bold uppercase tracking-widest text-warning hover:border-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
            >
              No shift · Open
            </button>
          )}
          {/* Régime offline ambiant (principe produit n°3) — le caissier ne doit
              pas découvrir la coupure en ouvrant le terminal de paiement, et une
              vente en file n'est pas une vente aboutie tant qu'elle n'est pas
              rejouée. La pastille reste visible en ligne tant que la file draine. */}
          {(offlineGate.offlineMode || pendingIntents > 0) && (
            <span
              role="status"
              data-testid="offline-status-pill"
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-widest tabular-nums ${
                offlineGate.offlineMode
                  ? 'bg-warning-soft text-warning border-warning'
                  : 'bg-info-soft text-blue-info border-blue-info'
              }`}
            >
              {offlineGate.offlineMode
                ? pendingIntents > 0 ? `Offline · ${pendingIntents} queued` : 'Offline'
                : `Syncing · ${pendingIntents} queued`}
            </span>
          )}
          <span className="text-text-secondary text-sm min-w-0 truncate" title={user?.full_name}>
            Cashier:{' '}
            <span className="text-text-primary font-semibold">{user?.full_name}</span>
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Order history"
            onClick={() => setHistoryOpen(true)}
          >
            <History className="h-5 w-5" />
          </Button>
        </div>
      </header>

      {/* Below md (waiter phone, one-hand) the 3-column desktop layout stacks:
          category strip on top, grid, then the order panel — no horizontal
          scroll at 390px (pos-design-craft P0, 2026-07-06). */}
      <div className="flex-1 min-h-0 flex overflow-hidden max-[899px]:flex-col">
        <CategoryNav
          selectedSlug={selectedSlug}
          onSelect={(slug) => setSelectedSlug(slug === 'all' ? null : slug)}
          onOpenSettings={() => { void navigate('/pos/settings'); }}
        />
        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <ProductTapHandler selectedSlug={selectedSlug} />
        </main>
        <CartEffects />
        <DisplayPhoneAttach
          findFn={findCustomersByPhone}
          attachFn={handleSelectCustomer}
          onCreateWithPhone={(phone) => { setCustomerPrefillPhone(phone); setCustomerSearchOpen(true); }}
        />
        <ResponsiveOrderPanel onDetachCustomer={handleDetachCustomer} />
      </div>

      {/* Global action bar — all order actions live here (full width).
          Critique run 4 lot 8 — shift-gate (décision C du 2026-08-15) : la barre
          reçoit le même chemin de récupération que le terminal de paiement,
          pour ses deux gestes qui engagent (encaisser, envoyer en cuisine). */}
      <BottomActionBar
        onOpenCustomerSearch={() => setCustomerSearchOpen(true)}
        onOpenShift={() => setOpenShiftOpen(true)}
      />

      <SideMenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        userName={user?.full_name ?? null}
        userRole={user?.role_code?.toUpperCase() ?? null}
        userInitial={user?.full_name?.charAt(0) ?? null}
        onOpenHeldOrders={() => { setMenuOpen(false); setHeldFromMenuOpen(true); }}
        onOpenCustomers={() => { setMenuOpen(false); setCustomerSearchOpen(true); }}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenLiveSessions={() => setLiveSessionsOpen(true)}
        {...(currentShift ? { onCloseShift: () => setCloseShiftOpen(true) } : {})}
        sessionId={currentShift?.id ?? null}
        onLockTerminal={() => { setMenuOpen(false); lock(); }}
        {...(currentUserId ? { onChangePin: () => setChangePinOpen(true) } : {})}
        onLogout={() => { void handleLogout(); }}
      />
      <Suspense fallback={<FullScreenModal open onOpenChange={() => { setLiveSessionsOpen(false); setHistoryOpen(false); setCustomerSearchOpen(false); setChangePinOpen(false); setCloseShiftOpen(false); }} accessibleTitle="Loading"><p role="status" className="p-6">Loading…</p></FullScreenModal>}>
      {liveSessionsOpen && <LiveSessionsModal
        open={liveSessionsOpen}
        onClose={() => setLiveSessionsOpen(false)}
        onCloseOtherShift={(s) => { setLiveSessionsOpen(false); setOtherShiftToClose({ id: s.id, cashier: s.cashier_name }); }}
      />}
      {otherShiftToClose && <OtherShiftCloseFlow
        sessionId={otherShiftToClose.id}
        cashierName={otherShiftToClose.cashier}
        onClose={() => setOtherShiftToClose(null)}
      />}
      {currentUserId && changePinOpen && (
        <ChangePinModal
          open={changePinOpen}
          onClose={() => setChangePinOpen(false)}
          userId={currentUserId}
        />
      )}

      <ShiftClosedState
        open={shiftAlertOpen}
        onCancel={() => setShiftAlertDismissed(true)}
        // onRecover omitted: shift recovery is not implemented — reinstate the prop when it ships
        onOpenShift={() => { setShiftAlertDismissed(false); setOpenShiftOpen(true); }}
      />
      <OpenShiftModal
        open={needsShift && openShiftOpen}
        onClose={() => setOpenShiftOpen(false)}
        // Arbitrage 2026-08-29 (propriétaire) — le gate PIN acceptait
        // n'importe quels 6 chiffres (aucun verifyPin injecté) : on vérifie le
        // PIN du caissier CONNECTÉ via auth-verify-pin, le même arbitre que le
        // login (lockout + rate-limit compris). Le jeton rendu est jeté : l'EF
        // insère une session sans jamais révoquer l'existante, la session en
        // cours reste intacte.
        verifyPin={async (pin) => {
          if (!user) return { ok: false, error: 'not_signed_in' };
          try {
            await loginWithPin(supabaseUrl, { user_id: user.id, pin, device_type: 'pos' });
            return { ok: true };
          } catch (err) {
            const e = err as { status?: number; details?: { error?: string }; message?: string };
            const raw = e.details?.error ?? e.message ?? '';
            if (e.status === 429 || raw === 'rate_limited') return { ok: false, error: 'rate_limited' };
            if (raw === 'account_locked') return { ok: false, error: 'account_locked' };
            if (raw === 'invalid_pin') return { ok: false, error: 'wrong_pin' };
            return { ok: false, error: 'unknown' };
          }
        }}
      />
      {closeShiftOpen && !closeSummary && <FullScreenModal open onOpenChange={() => setCloseShiftOpen(false)} accessibleTitle="Close shift">
        <div className="m-auto p-6 space-y-4"><p role={closeSummaryQuery.isError ? 'alert' : 'status'}>{closeSummaryQuery.isError ? 'Shift summary could not be loaded' : 'Loading shift summary…'}</p>
          {closeSummaryQuery.isError && <Button onClick={() => { void closeSummaryQuery.refetch(); }}>Try again</Button>}
          <Button variant="secondary" onClick={() => setCloseShiftOpen(false)}>Back</Button></div>
      </FullScreenModal>}
      {currentShift && closeShiftOpen && closeSummary && (
        <CloseShiftModal
          open
          sessionId={currentShift.id}
          expectedCash={closeSummary.expectedCash}
          thresholdAbs={closeSummary.thresholdAbs}
          thresholdPct={closeSummary.thresholdPct}
          pinThresholdAbs={closeSummary.pinThresholdAbs}
          pinThresholdPct={closeSummary.pinThresholdPct}
          onClose={() => setCloseShiftOpen(false)}
        />
      )}
      <PaymentTerminal
        onOpenShift={() => setOpenShiftOpen(true)}
      />
      {/* La tentative d'annulation survit à la fermeture ; le realtime suit l'ouverture. */}
      <HeldOrdersModal open={heldFromMenuOpen} onClose={() => setHeldFromMenuOpen(false)} />
      {historyOpen && <OrderHistoryPanel open onClose={() => setHistoryOpen(false)} />}
      {customerSearchOpen && <CustomerAttachModal
        open={customerSearchOpen}
        onClose={() => { customerPricing.cancel(); setCustomerSearchOpen(false); setCustomerPrefillPhone(null); }}
        onSelect={handleSelectCustomer}
        selecting={customerPricing.busy}
        searchFn={searchCustomers}
        createFn={createCustomer}
        {...(customerPrefillPhone ? { initialPhone: customerPrefillPhone } : {})}
      />}
      </Suspense>

      {isLocked && <TerminalLockedOverlay />}
    </div>
  );
}
