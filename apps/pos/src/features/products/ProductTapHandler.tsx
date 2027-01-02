// apps/pos/src/features/products/ProductTapHandler.tsx
//
// Glue between `<ProductGrid>` and `cartStore.add`. When the cashier taps a
// product:
//   1. Session 27c — if the product is a parent (`has_variants === true`),
//      open the VariantSelectModal. When the cashier picks a variant, we
//      synthesise a `Product` shape from (parent + variant) and feed it into
//      the existing modifier-then-add pipeline. Variants are always
//      `product_type='finished'` per the Wave 1 CHECK ; modifiers attach to
//      the parent's category, so we keep the parent's `category_id` in the
//      synthesised product so `useProductModifiers` resolves correctly.
//   2. Session 47 — Combo products open `ComboConfigModal` directly (bypasses
//      the modifier pipeline entirely). On confirm, `addCombo` is called with
//      the chosen components + modifiers snapshot. Combos never route through
//      `setPending` or `useProductModifiers`.
//   3. Finished products: existing flow (open ModifierModal if groups, else direct).
//
// Le prix client passe par le résolveur serveur canonique avant ajout. Combos use
// `combo_base_price` (emitted by ComboConfigModal as `unitPrice`) and do NOT
// go through the fetchPrice path.
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ModifierModal, type ModifierModalProduct } from '@breakery/ui';
import type { Product, SelectedModifiers } from '@breakery/domain';
import { useShiftStore } from '@/stores/shiftStore';
import { useAuthStore } from '@/stores/authStore';
import { isCartPaymentLocked } from '@/stores/cartPaymentGuard';
import { useCartStore } from '@/stores/cartStore';
import { useCustomerProductPrice } from '@/features/customerCategories/hooks/useCustomerProductPrice';
import { VariantSelectModal } from '@/features/cart/VariantSelectModal';
import type { POSVariantRow } from '@/features/products/hooks/useProductVariants';
import { ComboConfigModal } from '@/features/combos/components/ComboConfigModal';
import { ProductGrid } from './ProductGrid';
import { ProductOptionsFallback } from './ProductOptionsFallback';
import { useProductModifiers } from './hooks/useProductModifiers';

export interface ProductTapHandlerProps {
  selectedSlug: string | null;
}

export function ProductTapHandler({ selectedSlug }: ProductTapHandlerProps) {
  const add = useCartStore((s) => s.add);
  const addCombo = useCartStore((s) => s.addCombo);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [pending, setPending] = useState<Product | null>(null);
  // Session 27c — variant picker state. The parent product is preserved so
  // we can synthesise the chosen variant into a Product-shaped object that
  // inherits the parent's category_id (for modifier resolution), image_url, etc.
  const [variantParent, setVariantParent] = useState<Product | null>(null);
  // Session 47 — combo picker state. Combos bypass the modifier pipeline.
  const [comboPending, setComboPending] = useState<Product | null>(null);
  const fetchPrice = useCustomerProductPrice();

  const modifiersQuery = useProductModifiers({
    productId: pending?.id ?? '',
    categoryId: pending?.category_id ?? null,
    enabled: pending !== null,
  });

  // ADR-022 déc. 3.2 — dernier filet AVANT l'entrée au panier, et donc avant
  // tout enfilement hors-ligne (ADR-018 D7). Mêmes critères que la RPC, sur ce
  // que le catalogue local sait : un produit désactivé ou parent d'un groupe de
  // variantes ne descend pas dans le panier. La grille filtre déjà à la requête
  // (is_active + visible_on_pos + deleted_at) ; cette assertion couvre la
  // variante synthétisée par handleVariantPick et toute voie d'appel future.
  // La fenêtre entre le chargement du catalogue et une désactivation au
  // back-office reste découverte : c'est l'arbitrage assumé, et il recoupe la
  // fenêtre que la décision 2 assume déjà entre saisie et paiement.
  function assertSellable(product: Product): boolean {
    if (!product.is_active) {
      toast.error(`${product.name} is disabled — it cannot be sold`);
      return false;
    }
    if (product.has_variants) {
      toast.error(`${product.name} is a variant group — pick a variant`);
      return false;
    }
    return true;
  }

  async function addWithPrice(product: Product, modifiers: SelectedModifiers) {
    if (!mounted.current || isCartPaymentLocked() || !assertSellable(product)) return;
    const origin = useCartStore.getState();
    const customerId = origin.cart.customerId ?? null;
    if (!customerId) { add(product, modifiers, product.retail_price); return; }
    const auth = useAuthStore.getState(), shift = useShiftStore.getState().current?.id;
    const current = () => {
      const now = useCartStore.getState(), account = useAuthStore.getState();
      return mounted.current && !isCartPaymentLocked() && account.isAuthenticated && !account.isLocked && !account.isLoading
        && account.user?.id === auth.user?.id && account.sessionToken === auth.sessionToken
        && useShiftStore.getState().current?.id === shift
        && Boolean(auth.user?.id && auth.sessionToken) && (account.hasPermission('customers.read') || account.hasPermission('pos.sale.create'))
        && now.cart.customerId === origin.cart.customerId && now.attachedCustomer === origin.attachedCustomer
        && now.cart.order_type === origin.cart.order_type && now.cart.tableNumber === origin.cart.tableNumber
        && now.pickedUpOrderId === origin.pickedUpOrderId && now.offlineOrder === origin.offlineOrder
        && now.orderSnapshotVersion === origin.orderSnapshotVersion && now.lockedItemIds === origin.lockedItemIds
        && now.printedItemIds === origin.printedItemIds;
    };
    if (!current()) return;
    try {
      const price = await fetchPrice(product.id, customerId);
      if (current()) add(product, modifiers, price);
    } catch {
      if (current()) toast.error('Price could not be confirmed. The item was not added. Please try again.');
    }
  }

  // useCallback : ce handler descend jusqu'à chaque <ProductCard> mémoïsée —
  // une identité neuve à chaque render de ce composant (2× par tap, via le
  // setPending/setPending(null) de l'auto-add) repassait toute la grille.
  const handleSelect = useCallback((product: Product) => {
    // Session 27c — parent products open the variant picker first.
    if (product.has_variants) {
      setVariantParent(product);
      return;
    }
    // Session 47 — combos open ComboConfigModal directly; never enter the
    // modifier pipeline.
    if (product.product_type === 'combo') {
      setComboPending(product);
      return;
    }
    setPending(product);
  }, []);

  function handleVariantPick(variant: POSVariantRow) {
    if (!variantParent) return;
    // Synthesise a `Product` from the chosen variant + parent fallbacks.
    // Modifier resolution uses `category_id`, which variants inherit from
    // the parent. Variants are constrained to `product_type='finished'` per
    // the Wave 1 CHECK ; we hard-code it here rather than reading from the
    // variant row (which doesn't carry the column).
    const synth: Product = {
      id: variant.id,
      sku: variantParent.sku,
      name: variant.name,
      category_id: variantParent.category_id,
      retail_price: variant.retail_price,
      wholesale_price: variantParent.wholesale_price,
      product_type: 'finished',
      image_url: variantParent.image_url,
      current_stock: variant.current_stock,
      track_inventory: variant.track_inventory ?? variant.deduct_stock,
      ...(variant.is_sellable === undefined ? {} : { is_sellable: variant.is_sellable }),
      ...(variant.is_display_item === undefined ? {} : { is_display_item: variant.is_display_item }),
      is_active: variant.is_active,
      is_favorite: false,
      parent_product_id: variantParent.id,
      has_variants: false,
    };
    setVariantParent(null);
    setPending(synth);
  }

  function handleConfirm(selections: SelectedModifiers) {
    if (pending) void addWithPrice(pending, selections);
    setPending(null);
  }

  function handleClose() {
    setPending(null);
  }

  // Bug 2 (Session 36) — auto-add for products that need no modifier choice
  // (finished products with no groups). This MUST live in an effect, not in
  // the render body: running `add()` during render made StrictMode's dev
  // double-render fire it TWICE for a single tap, doubling the line quantity.
  // The ref guards against a re-fire for the same `pending` product before
  // `setPending(null)` commits.
  //
  // Session 47: combos never set `pending` — they go through `comboPending` +
  // `ComboConfigModal` instead. The combo branch is therefore removed here.
  const autoAddedRef = useRef<Product | null>(null);
  useEffect(() => {
    if (!pending || !modifiersQuery.isSuccess) {
      autoAddedRef.current = null;
      return;
    }
    if (autoAddedRef.current === pending) return;
    const groups = modifiersQuery.data ?? [];
    if (groups.length === 0) {
      autoAddedRef.current = pending;
      void addWithPrice(pending, []);
      setPending(null);
    }
    // groups.length > 0 → the ModifierModal opens; nothing to add here.
    // addWithPrice is a stable closure recreated each render; depending on it
    // would re-run the effect on every render. The (pending, query-success,
    // data) tuple fully captures when an auto-add should fire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, modifiersQuery.isSuccess, modifiersQuery.data]);

  const groups = modifiersQuery.data ?? [];
  const modalOpen = Boolean(pending) && modifiersQuery.isSuccess && groups.length > 0;

  const product: ModifierModalProduct | null = pending
    ? {
        id: pending.id,
        name: pending.name,
        retail_price: pending.retail_price,
        image_url: pending.image_url ?? null,
      }
    : null;

  return (
    <>
      <ProductGrid selectedSlug={selectedSlug} onSelect={handleSelect} />
      <VariantSelectModal
        open={variantParent !== null}
        onOpenChange={(o) => {
          if (!o) setVariantParent(null);
        }}
        parent={variantParent ? { id: variantParent.id, name: variantParent.name } : null}
        onPick={handleVariantPick}
      />
      {product && (
        <ModifierModal
          open={modalOpen}
          product={product}
          groups={groups}
          onClose={handleClose}
          onConfirm={handleConfirm}
        />
      )}
      {product && modifiersQuery.isError && (
        <ProductOptionsFallback
          productName={product.name}
          isError
          onRetry={() => { void modifiersQuery.refetch(); }}
          onClose={handleClose}
        />
      )}
      {/* Session 47 — combo configuration modal */}
      <ComboConfigModal
        open={comboPending !== null}
        product={comboPending ? { id: comboPending.id, name: comboPending.name } : null}
        onConfirm={({ components, modifiers, unitPrice }) => {
          // ADR-022 déc. 3.2 — le combo lui-même passe la garde ; ses composants
          // sont écartés en amont par useComboConfig, qui n'offre plus une
          // option non vendable.
          if (comboPending && assertSellable(comboPending)) {
            addCombo(comboPending, modifiers, components, unitPrice);
          }
          setComboPending(null);
        }}
        onClose={() => setComboPending(null)}
      />
    </>
  );
}
