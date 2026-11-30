// apps/backoffice/src/components/NavBreadcrumb.tsx
//
// Lot F4-02 (audit Finance 2026-11-30) — le fil d'Ariane DÉRIVÉ du menu.
//
// Chaque page Finance écrivait son fil à la main (« Finance › General
// ledger », « Admin › Period close », « Reports › Financial »…) : des chaînes
// recopiées qui ont divergé du menu dès le premier déménagement. Celui-ci se
// lit dans `nav.ts` — « Domaine › Colonne › Titre » — avec la même règle de
// préfixe que l'onglet allumé : il ne peut plus contredire le menu.
//
// Les segments mènent quelque part : le domaine à sa première page visible
// (pour Finance, l'aperçu), la colonne à sa première page visible. Le titre
// est la page courante (`aria-current="page"`), sauf sur une fiche, où il
// redevient le lien de retour vers la liste et où `leaf` nomme la fiche.
// Le modèle est filtré par les droits du profil : un segment ne pointe jamais
// vers une page que la garde refuserait.

import type { JSX } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore.js';
import { NAV_DOMAINS, navTrail, visibleDomains, type PermissionPredicate } from '@/layouts/nav.js';
import { Breadcrumb, type BreadcrumbItem } from './Breadcrumb.js';

export interface NavBreadcrumbProps {
  /** Nom de la fiche ouverte (numéro de dépense, d'immobilisation…). */
  leaf?: string;
  /** La feuille est un identifiant : mono tabulaire. */
  leafMono?: boolean;
}

/** Les segments du fil pour la route courante, avec l'id de leur domaine. */
export interface NavBreadcrumbTrail {
  domainId: string;
  items: BreadcrumbItem[];
}

/** Les segments du fil pour `pathname`, ou null hors du modèle de navigation. */
export function useNavBreadcrumbTrail(leaf?: string, leafMono?: boolean): NavBreadcrumbTrail | null {
  const { pathname } = useLocation();
  const hasPermission = useAuthStore((s) => s.hasPermission) as PermissionPredicate | undefined;
  const roleCode = useAuthStore((s) => s.user?.role_code);
  // Un magasin partiel (rendu isolé d'un rapport) ne doit pas casser la page :
  // sans prédicat, aucun lien n'est réputé ouvert et le fil retombe sur rien.
  const can: PermissionPredicate = typeof hasPermission === 'function' ? hasPermission : () => false;
  const trail = navTrail(visibleDomains(NAV_DOMAINS, can, roleCode), pathname);
  if (trail === null) return null;

  const { domain, column, link } = trail;
  const onPage = pathname === link.to;
  // Un segment qui mènerait à la page où l'on est déjà ne serait pas un lien.
  const target = (to: string | undefined): { to?: string } =>
    to === undefined || to === pathname ? {} : { to };

  const items: BreadcrumbItem[] = [
    { label: domain.label, ...target(domain.columns?.[0]?.links[0]?.to) },
    { label: column.label, ...target(column.links[0]?.to) },
  ];
  if (leaf === undefined) {
    items.push({ label: link.label, ...(onPage ? {} : { to: link.to }) });
  } else {
    items.push({ label: link.label, to: link.to });
    items.push({ label: leaf, ...(leafMono === true ? { mono: true } : {}) });
  }
  return { domainId: domain.id, items };
}

export function NavBreadcrumb({ leaf, leafMono }: NavBreadcrumbProps): JSX.Element | null {
  const trail = useNavBreadcrumbTrail(leaf, leafMono);
  return trail === null ? null : <Breadcrumb items={trail.items} />;
}
