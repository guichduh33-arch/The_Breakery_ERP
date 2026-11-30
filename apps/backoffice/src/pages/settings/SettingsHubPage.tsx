// apps/backoffice/src/pages/settings/SettingsHubPage.tsx
//
// Session 14 / Phase 6.A — root /settings page. Categorized hub matching
// `setting page.jpg`. Tiles link to the implemented sub-routes.
//
// ADR-006 décision 8 — hub reorganized by FEATURE (7 groups mirrored by the
// sidebar Settings submenus). Off-module links (Loyalty, Product Categories,
// Product Types, Audit Log, inventory Sections) were removed: those surfaces
// live in their own modules' navigation, the hub only carries settings pages.
//
// Zero dead-end tiles (S73 Lot 3): every tile links to a real route, or is
// explicitly `planned: true` (a surface actively deferred to a dedicated
// future session). Tiles pointing at a permission-gated route carry a
// `permission` so operators who can't open the route don't see the tile.
//
// Route-level permission gating still applies too — clicking a visible tile
// routes through the matching <PermissionGate> in src/routes/index.tsx.

import { Link } from 'react-router-dom';
import {
  Building2, Clock, Receipt, Coffee, CreditCard, Boxes,
  Monitor, Briefcase, Printer, Bell, ShieldCheck, FileText, Mail, Wifi,
  History, Map, Calculator, CalendarClock, type LucideIcon,
} from 'lucide-react';
import { Skeleton } from '@breakery/ui';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/BackofficeUi.js';
import { SectionLabel } from '@/components/SectionLabel.js';
import type { PermissionCode } from '@breakery/supabase';
import { FOCUS_RING } from '@/components/focusRing.js';
import { PageHeader } from '@/components/PageHeader.js';
import { useAuthStore } from '@/stores/authStore.js';
import { useSettingsHubSummary, summaryLineFor } from '@/features/settings/hooks/useSettingsHubSummary.js';

interface SettingTile {
  to?:         string;         // omitted + planned=false → should no longer exist
  planned?:    boolean;        // true = surface actively deferred to a dedicated session
  permission?: PermissionCode; // hides the tile if the user lacks the route's permission
  adminOnly?:  boolean;        // hides the tile for non-ADMIN/SUPER_ADMIN (role, not permission)
  title:  string;
  blurb:  string;
  icon:   LucideIcon;
}

interface SettingSection {
  id:     string;
  title:  string;
  tiles:  SettingTile[];
}

const SECTIONS: SettingSection[] = [
  {
    id: 'business',
    title: 'Business',
    tiles: [
      { to: '/backoffice/settings/general',  title: 'Company',  blurb: 'Business identity, currency, tax, address.', icon: Building2 },
      { to: '/backoffice/settings/business-hours', title: 'Business Hours', blurb: 'Opening window per weekday (off-hours sales flag).', icon: CalendarClock },
      { to: '/backoffice/settings/holidays', title: 'Holidays', blurb: 'Holidays + recurring closures.',             icon: Clock },
    ],
  },
  {
    id: 'pos-sales',
    title: 'POS & Sales',
    tiles: [
      { to: '/backoffice/settings/pos', title: 'POS Configuration', blurb: 'Quick payment amounts, opening cash, discount presets.', icon: Coffee },
      { to: '/backoffice/settings/payment-methods', title: 'Payment Methods', blurb: 'Enable or disable POS payment methods.', icon: CreditCard },
      { to: '/backoffice/settings/printing', title: 'Printing', blurb: 'Auto-print + drawer automation (org-wide).', icon: Printer },
      { to: '/backoffice/settings/floor-plan', permission: 'tables.update', title: 'Floor Plan', blurb: 'Tables + room sections (POS floor plan).', icon: Map },
      { to: '/backoffice/settings/kds', title: 'KDS Configuration', blurb: 'Warning/urgent thresholds + ready auto-archive.', icon: Monitor },
      { to: '/backoffice/settings/customer-display', title: 'Customer Display', blurb: 'Idle footer + brand slogan (all displays).', icon: Monitor },
    ],
  },
  {
    id: 'inventory',
    title: 'Inventory',
    tiles: [
      { to: '/backoffice/settings/inventory', title: 'Inventory Config', blurb: 'Default thresholds, opname cadence.', icon: Boxes },
    ],
  },
  {
    id: 'notifications-templates',
    title: 'Notifications & Templates',
    tiles: [
      { to: '/backoffice/settings/notifications', title: 'Notifications', blurb: 'System notification templates.', icon: Bell },
      { to: '/backoffice/settings/templates/email',   title: 'Email Templates',   blurb: 'Templates only; email delivery is not active.', icon: Mail },
      { to: '/backoffice/settings/templates/receipt', title: 'Receipt Templates', blurb: 'Header, footer, logo.',                       icon: Receipt },
      { to: '/backoffice/settings/templates/invoice', title: 'Invoice Template', blurb: 'B2B layout, paper dimensions and print alignment.', icon: FileText },
    ],
  },
  {
    id: 'finance',
    title: 'Finance',
    tiles: [
      // Lot F4 (D1, D4) : la clôture vit dans Finance ; la tuile reste ici comme raccourci,
      // avec le chemin et le droit de lecture de la règle commune.
      { to: '/backoffice/finance/period-close', title: 'Period close', blurb: 'Close or lock fiscal periods, year-end close.', icon: Calculator, permission: 'accounting.read' },
      { to: '/backoffice/settings/expense-thresholds', title: 'Expense Thresholds', blurb: 'Approval thresholds + SOD.', icon: FileText, permission: 'expenses.thresholds.read' },
      { to: '/backoffice/b2b/settings', title: 'B2B Settings', blurb: 'Wholesale pricing, payment terms, credit limits.', icon: Briefcase, permission: 'settings.read' },
    ],
  },
  {
    id: 'security-access',
    title: 'Security & Access',
    tiles: [
      { to: '/backoffice/settings/security', title: 'Security', blurb: 'Per-role session timeout + PIN lockout policy.', icon: ShieldCheck, permission: 'settings.security.manage' },
      // ADR-031 — la tuile mène désormais à l'ÉDITEUR. Sa permission est
      // `rbac.manage`, seedée au seul SUPER_ADMIN : les profils qui ne peuvent
      // pas ouvrir la route ne voient pas la tuile.
      { to: '/backoffice/settings/roles', title: 'Roles & Permissions', blurb: 'Edit role permissions, session timeouts, and per-user overrides.', icon: ShieldCheck, permission: 'rbac.manage' },
      // Admin-only strict (role, not permission): audit_logs' admin_read RLS
      // only serves ADMIN/SUPER_ADMIN — don't show the tile to anyone else.
      { to: '/backoffice/settings/history', adminOnly: true, title: 'Settings History', blurb: 'Audit trail of every setting change.', icon: History },
    ],
  },
  {
    id: 'network',
    title: 'Network',
    tiles: [
      { to: '/backoffice/lan-devices', title: 'Network Devices (LAN)', blurb: 'Devices participating in the on-site mesh.', icon: Wifi, permission: 'lan.devices.read' },
    ],
  },
];

export default function SettingsHubPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const roleCode = useAuthStore((s) => s.user?.role_code);
  const isAdmin = roleCode === 'ADMIN' || roleCode === 'SUPER_ADMIN';
  // Lot 5 chantier 1 — « chaque tuile porte sa valeur courante » (archétype 5).
  const summary = useSettingsHubSummary();

  return (
    <div className="space-y-8">
      <PageHeader
        title="Settings"
        subtitle="Configure your business, POS, and system preferences."
      />

      {SECTIONS.map((section) => (
        <section key={section.id} className="space-y-3">
          <SectionLabel as="h2" size="sm">{section.title}</SectionLabel>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {section.tiles.map((t) => {
              if (t.permission !== undefined && !hasPermission(t.permission)) return null;
              if (t.adminOnly === true && !isAdmin) return null;
              const Icon = t.icon;
              // Valeur courante : undefined = tuile sans valeur (blurb) ;
              // null = section absente/vide (tiret honnête, lien intact).
              const line = summaryLineFor(t.to, summary.data);
              const cardInner = (
                // `hover:bg-surface-4` et non `bg-bg-overlay` : le primitif
                // `Card` porte déjà `bg-bg-elevated`, et dans le thème clair
                // `--bg-elevated` et `--bg-overlay` valent TOUS DEUX #ffffff.
                // La tuile se repeignait donc de sa propre couleur au survol.
                // On corrige l'ÉTAT ; le primitif n'est pas touché (il est
                // partagé avec la caisse).
                <Card className={`h-full ${t.to !== undefined ? 'hover:bg-surface-4 transition-colors' : 'opacity-60'}`}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Icon className="h-4 w-4 text-gold" aria-hidden />
                      {t.title}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {line === undefined ? (
                      <p className="text-sm text-text-secondary">{t.blurb}</p>
                    ) : summary.isLoading ? (
                      <Skeleton width="9rem" />
                    ) : (
                      <p className="font-data text-sm tabular-nums text-text-primary">
                        {line ?? '—'}
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
              return t.to !== undefined ? (
                <Link
                  key={`${section.id}-${t.title}`}
                  to={t.to}
                  // `focus:ring-2` était keyé sur `:focus` et non
                  // `:focus-visible` : l'anneau s'allumait aussi au CLIC souris.
                  // La doctrine maison est un `outline` (FOCUS_RING), pas un
                  // `ring` (box-shadow).
                  className={`block rounded-lg ${FOCUS_RING}`}
                >
                  {cardInner}
                </Link>
              ) : (
                <div
                  key={`${section.id}-${t.title}`}
                  className="block rounded-lg cursor-not-allowed"
                  aria-disabled="true"
                >
                  {cardInner}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
