// apps/backoffice/src/layouts/financeRecent.ts
//
// Lot F4-07 (audit Finance 2026-11-30) — « Recently viewed » du panneau Finance.
//
// Les cinq dernières pages Finance ouvertes, et les écritures ouvertes dans le
// journal (`?entry=`), par poste. Même parti que les récents du hub Reports
// (`recentReports.ts`) : `localStorage` sous try/catch, toute anomalie rend
// une liste vide et le panneau reste entier — c'est un confort, jamais une
// donnée. On ne garde que l'adresse : le libellé se recalcule depuis le menu à
// l'affichage, si bien qu'une page renommée se lit sous son nouveau nom et
// qu'une adresse disparue s'efface d'elle-même.

import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { NAV_DOMAINS, navTrail, type NavDomain } from './nav.js';

export const FINANCE_RECENT_KEY = 'bo:finance:recent';
export const MAX_FINANCE_RECENT = 5;

export interface FinanceRecentEntry {
  to: string;
  label: string;
}

function readRaw(): string[] {
  try {
    const raw = localStorage.getItem(FINANCE_RECENT_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string' && v.startsWith('/backoffice/')).slice(0, MAX_FINANCE_RECENT);
  } catch {
    return [];
  }
}

/**
 * Ce qui mérite d'être retenu d'une adresse Finance : la page d'une entrée de
 * menu (sans ses filtres), ou une écriture ouverte dans le journal. Les fiches
 * (`/expenses/:id`…) ne sont pas retenues : leur adresse ne porte qu'un
 * identifiant opaque, et on n'irait pas chercher leur nom pour un raccourci.
 */
export function financeRecentTarget(domains: NavDomain[], pathname: string, search: string): string | null {
  const trail = navTrail(domains, pathname);
  if (trail?.domain.id !== 'finance' || trail.link.to !== pathname) return null;
  const entry = new URLSearchParams(search).get('entry');
  if (entry !== null && entry !== '') return `${pathname}?entry=${encodeURIComponent(entry)}`;
  return pathname;
}

/** Libellé d'une adresse retenue, relu dans le menu ; null si elle n'y est plus. */
export function financeRecentLabel(domains: NavDomain[], to: string): string | null {
  const [pathname = '', search = ''] = to.split('?');
  const trail = navTrail(domains, pathname);
  if (trail?.domain.id !== 'finance' || trail.link.to !== pathname) return null;
  const entry = new URLSearchParams(search).get('entry');
  return entry !== null && entry !== '' ? `Entry ${entry}` : trail.link.label;
}

export function pushFinanceRecent(to: string): string[] {
  const next = [to, ...readRaw().filter((v) => v !== to)].slice(0, MAX_FINANCE_RECENT);
  try {
    localStorage.setItem(FINANCE_RECENT_KEY, JSON.stringify(next));
  } catch {
    /* mode privé / quota — l'historique est un confort */
  }
  return next;
}

/** Les récents à afficher, filtrés par le modèle VISIBLE (droits du profil). */
export function readFinanceRecent(domains: NavDomain[]): FinanceRecentEntry[] {
  return readRaw().flatMap((to) => {
    const label = financeRecentLabel(domains, to);
    return label === null ? [] : [{ to, label }];
  });
}

/** Retient la page Finance courante. Monté une fois, dans la barre du haut. */
export function useRecordFinanceVisit(): void {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const target = financeRecentTarget(NAV_DOMAINS, pathname, search);
    if (target !== null) pushFinanceRecent(target);
  }, [pathname, search]);
}
