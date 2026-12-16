// Helper côté client : vérifie une permission contre la liste retournée
// par auth-verify-pin (cachée dans authStore). Pas de roundtrip serveur.

/**
 * Closed set of permission identifiers granted by roles in the `permissions`
 * table. Mirrors the server-side seed (`supabase/migrations/*_init_auth.sql`).
 *
 * Permission semantics:
 * - `pos.session.*`    - Open/close shifts, view other cashiers' sessions.
 * - `pos.sale.*`       - Create/void/update orders at the POS.
 * - `products.*`       - Read or mutate the catalog.
 * - `users.*`          - Manage user_profiles and audit log access.
 */
export type PermissionCode =
  | 'reports.product_sales.read'
  | 'kiosk.issue'
  | 'pos.session.open'
  | 'pos.session.close_own'
  | 'pos.session.close_other'
  | 'pos.session.view_all'
  | 'pos.sale.create'
  | 'payments.process'
  | 'pos.sale.void'
  | 'pos.sale.update'
  | 'products.read'
  | 'products.create'
  | 'products.update'
  | 'products.delete'
  // Session 27 — granular product edit permissions
  | 'products.units.update'
  | 'products.sections.update'
  | 'products.modifiers.update'
  // Session 27c — product variants (parent/child)
  | 'products.variants.read'
  | 'products.variants.write'
  // ADR-007 déc. 6 — test-data flag (ADMIN+)
  | 'products.test_flag.update'
  // Session 41 — catalog import/export
  | 'catalog.import'
  | 'catalog.export'
  | 'categories.read'
  | 'categories.create'
  | 'categories.update'
  | 'categories.delete'
  | 'customers.read'
  | 'customers.create'
  | 'customers.update'
  | 'customers.delete'
  // ADR-013 Lot 4 — avoir client (seeds _235 : SUPER_ADMIN/ADMIN/MANAGER)
  | 'customers.store_credit.grant'
  | 'customers.store_credit.convert'
  | 'customer_categories.read'
  | 'customer_categories.create'
  | 'customer_categories.update'
  | 'customer_categories.delete'
  // S69 Volet B — per-customer negotiated product prices
  | 'customer_prices.manage'
  | 'tables.read'
  | 'tables.create'
  | 'tables.update'
  | 'tables.delete'
  | 'combos.read'
  | 'combos.create'
  | 'combos.update'
  | 'combos.delete'
  | 'discount_templates.read'
  | 'discount_templates.create'
  | 'discount_templates.update'
  | 'discount_templates.delete'
  | 'suppliers.read'
  | 'suppliers.create'
  | 'suppliers.update'
  | 'suppliers.delete'
  | 'pos.sale.refund'
  | 'pos.sale.cancel_item'
  | 'users.create'
  | 'users.read'
  | 'users.update'
  | 'rbac.read'
  | 'rbac.manage'
  | 'promotions.read'
  | 'promotions.create'
  | 'promotions.update'
  | 'promotions.delete'
  | 'loyalty.read'
  | 'loyalty.adjust'
  | 'inventory.read'
  | 'inventory.adjust'
  | 'inventory.receive'
  | 'inventory.waste'
  | 'inventory.opname.create'
  | 'inventory.opname.finalize'
  | 'inventory.sections.update'
  | 'inventory.recipes.update'
  // POS display-stock isolation — vitrine counter management
  | 'display.read'
  | 'display.count'
  | 'display.manage'
  // Session 15 / Phase 4.A — Batch production
  | 'inventory.production.create'
  | 'inventory.production.kitchen'
  | 'inventory.production.delete'
  // ADR-008 D4 — forcer une production malgré un stock insuffisant (ADMIN+)
  | 'inventory.production.force_negative'
  // Session 15 / Phase 4.B — Production scheduling
  | 'inventory.production.schedule'
  | 'reports.read'
  | 'reports.export'
  | 'reports.sales.read'
  | 'reports.inventory.read'
  | 'reports.audit.read'
  | 'reports.financial.read'
  | 'reports.statements.read'
  | 'expenses.read'
  | 'expenses.create'
  | 'expenses.update'
  | 'expenses.delete'
  | 'expenses.approve'
  | 'expenses.pay'
  | 'expenses.manage'
  | 'expenses.categories.manage'
  // Session 28 / Wave 3.A — Expense threshold governance
  | 'expenses.thresholds.read'
  | 'expenses.thresholds.write'
  // Session 13 / Phase 3.C
  | 'shift.open'
  | 'shift.close'
  | 'shift.cash_movement'
  | 'customers.b2b.update'
  | 'inventory.reservation.create'
  | 'inventory.reservation.release'
  // Session 13 / Phase 5.A — LAN port
  | 'lan.devices.read'
  | 'lan.devices.manage'
  // Session 13 / Phase 5.B — Notifications pipeline
  | 'notifications.send'
  // Session 13 / Phase 5.C — Settings UI + holidays/templates
  | 'settings.read'
  | 'settings.update'
  | 'settings.holidays.manage'
  // Session 13 / Phase 6.C — Accounting mappings admin (module 10-012)
  | 'accounting.read'
  | 'accounting.bank.read'
  | 'accounting.bank.manage'
  | 'accounting.bank.validate'
  | 'accounting.bank.settle'
  | 'accounting.mapping.update'
  // Session 26 / Wave 1.I — Comptable cockpit (S26 _026 seed)
  | 'accounting.coa.read'
  | 'accounting.coa.write'
  | 'accounting.gl.read'
  | 'accounting.tb.read'
  | 'accounting.je.create_manual'
  | 'accounting.period.close'
  // Session 54 — Annual close (seeded by 20260710000079)
  | 'accounting.year.close'
  // ADR-047 — registre des équipements : inscription et sortie (20261125000001)
  | 'accounting.fixed_assets.manage'
  // Session 29 / Wave 1.D — Z-Reports
  | 'zreports.read'
  | 'zreports.sign'
  | 'zreports.void'
  // Session 31 / Wave 1.C — Orders read (drill-down BO)
  | 'orders.read'
  // Session 33 / Wave 1.8 — Orders BO control (edit open + void)
  | 'orders.edit_open'
  | 'orders.void'
  // Lot 6b money-path — cross-shift refund + reprint from BO (seeded by 20260813000004)
  | 'orders.refund'
  | 'orders.reprint_receipt'
  // Session 22 — Cost price correction (seeded by 20260526000012)
  | 'inventory.cost_correction'
  // Session 46 — Purchasing: traceable payments + editable PO (seeded by 20260701000017)
  | 'purchasing.po.pay'
  | 'purchasing.po.edit'
  // Purchasing PO lifecycle (seeded by 20260517000110_init_purchase_orders)
  | 'purchasing.po.read'
  | 'purchasing.po.create'
  | 'purchasing.po.receive'
  | 'purchasing.po.cancel'
  // 2026-06-23 — Cash Wallets / Trésorerie (seeded by 20260706000017_cash_wallets_coa_mappings_perms)
  | 'accounting.cash.read'
  | 'accounting.cash.write'
  // 2026-06-23 — stricter gate for adjustments + boss withdrawal (20260706000022)
  | 'accounting.cash.adjust'
  // Session 50 / Vague 1 — dedicated B2B read gate + security-settings management
  // (seeded by 20260710000053_seed_b2b_settings_security_perms)
  | 'b2b.read'
  | 'b2b.order.create'
  | 'settings.security.manage'
  // Session 50 / Vague 2a-i — dedicated B2B AR balance adjust gate (20260710000058)
  | 'b2b.balance.adjust'
  // Session 52 / P1.2 — dedicated B2B payment-record + invoice-cancel gates
  // (seeded by 20260710000066_seed_b2b_payment_record_cancel_perms)
  | 'b2b.payment.record'
  | 'b2b.order.cancel'
  // 2026-12-16 — annulation d'un règlement B2B, SUPER_ADMIN seul
  // (seeded by 20261216000002_b2b_payment_proof_void)
  | 'b2b.payment.void';

/**
 * Check whether a user has a single permission. Pure client-side lookup —
 * the source list is what the server returned at login time.
 *
 * @param userPermissions - The `permissions` array from {@link LoginResponse}.
 * @param required        - The permission to check.
 * @returns `true` if `required` is present in `userPermissions`.
 */
export function hasPermission(userPermissions: readonly string[], required: PermissionCode): boolean {
  return userPermissions.includes(required);
}

/**
 * OR-logic equivalent of {@link hasPermission}: returns `true` if the user
 * has *any* of the listed permissions. Use for UI gates that are unlocked by
 * multiple roles (e.g. void requires `pos.sale.void` OR `users.update`).
 *
 * @param userPermissions - The `permissions` array from {@link LoginResponse}.
 * @param required        - Permissions to check; any match returns `true`.
 */
export function hasAnyPermission(userPermissions: readonly string[], required: readonly PermissionCode[]): boolean {
  return required.some((r) => userPermissions.includes(r));
}
