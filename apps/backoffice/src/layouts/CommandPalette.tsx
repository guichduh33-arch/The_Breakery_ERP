// apps/backoffice/src/layouts/CommandPalette.tsx
//
// Refonte shell 2026-08-05 — la palette de commandes (⌘K / Ctrl-K).
//
// Contrepartie indispensable du passage de 85 entrées visibles à 7 onglets :
// ce qui n'est plus à l'écran doit rester atteignable en trois frappes. La
// palette indexe TOUTES les destinations du modèle `nav.ts` — donc exactement
// celles que l'utilisateur a le droit de voir, le filtrage étant fait en amont
// par `visibleDomains` — plus une courte liste d'ACTIONS de création.
//
// Chaque résultat de PAGE porte son fil d'Ariane (Reports puis Inventory) :
// sans lui un titre comme « Sales by hour » ne dit pas d'où il vient, et la
// palette remplacerait mal la carte mentale que donnait l'arborescence du
// sidebar. Un résultat d'ENTITÉ porte à la place une métadonnée (SKU,
// téléphone, statut + montant) : ce n'est pas un chemin, et les deux ne se
// rendent donc pas pareil.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, CornerDownLeft, Search } from 'lucide-react';
import { CenterModal, cn, useDebouncedValue } from '@breakery/ui';
import type { PermissionCode } from '@breakery/supabase';
import { useAuthStore } from '@/stores/authStore.js';
import { useBeginExpenseDraft } from '@/features/expenses/hooks/useBeginExpenseDraft.js';
import { NAV_DOMAINS, flattenDestinations, visibleDomains } from './nav.js';
import { MIN_ENTITY_QUERY, usePaletteSearch } from './usePaletteSearch.js';
import { FOCUS_RING } from '@/components/focusRing.js';

/** Délai avant que la frappe ne parte en requête serveur (audit lot 4). */
const SEARCH_DEBOUNCE_MS = 250;
/** Plafond par section — pages et actions suivent la même règle que les entités. */
const SECTION_LIMIT = 5;

/** Identifiant d'une option, indexé comme `highlight` — cible d'`aria-activedescendant`. */
const optionId = (index: number): string => `command-palette-option-${String(index)}`;

interface PaletteEntry {
  to: string;
  label: string;
  /**
   * Fil d'Ariane d'une PAGE — un segment par niveau (« Reports », « Financial »),
   * vide pour les entrées de premier niveau. La palette construisait et affichait
   * ici la chaîne `Reports › Financial`, séparateur en GLYPHE : c'était le
   * dernier fil d'Ariane du back-office à ne pas suivre l'idiome unique du dépôt
   * (chevron ICÔNE `text-text-inert`, cf. `ReportShell`). Les segments arrivent
   * donc séparés, et c'est le rendu qui pose le chevron (2026-08-18).
   */
  crumbs: readonly string[];
  /** Métadonnée d'une ENTITÉ (SKU, téléphone, « paid · Rp 25.000 »). */
  meta?: string;
  /** Lot F4-04 — synonymes d'une PAGE (`NavLinkDef.keywords`), cherchés, jamais affichés. */
  keywords?: readonly string[];
  group: string;
}

/**
 * Score d'une entrée : le libellé et son fil d'abord, puis chaque mot-clé. Un
 * mot-clé passe DERRIÈRE toute correspondance du libellé (+2000) : « cash »
 * doit d'abord remonter « Cash flow », puis seulement « Cash & safe » via son
 * synonyme — sauf quand le libellé lui-même ne dit rien.
 */
export function entryScore(query: string, entry: Pick<PaletteEntry, 'label' | 'crumbs' | 'keywords'>): number | null {
  const direct = fuzzyScore(query, `${entry.label} ${entry.crumbs.join(' ')}`);
  if (direct !== null) return direct;
  let best: number | null = null;
  for (const kw of entry.keywords ?? []) {
    const q = query.trim().toLowerCase();
    // Les mots-clés n'acceptent que la sous-chaîne : leurs initiales seraient
    // du bruit (« ar » ne doit pas trouver « account rules »).
    const at = q === '' ? null : kw.toLowerCase().indexOf(q);
    if (at !== null && at !== -1 && (best === null || at + 2000 < best)) best = at + 2000;
  }
  return best;
}

/** Raccourcis de création — leurs droits sont ceux des `PermissionGate` des routes. */
const ACTIONS: { to: string; label: string; permission: PermissionCode }[] = [
  { to: '/backoffice/expenses/new', label: 'New expense', permission: 'expenses.create' },
  { to: '/backoffice/purchasing/purchase-orders/new', label: 'New purchase order', permission: 'purchasing.po.create' },
  { to: '/backoffice/products/combos/new', label: 'New combo', permission: 'combos.create' },
  { to: '/backoffice/users/new', label: 'New user', permission: 'users.create' },
];

/**
 * Correspondance resserrée (audit UX/UI 2026-08-13, lot 4). L'ancienne
 * subséquence libre acceptait n'importe quels caractères dispersés — « crois »
 * remontait « Customer categories ». Deux formes seulement désormais :
 *   · sous-chaîne littérale (« sales by » dans « Sales by hour ») —
 *     score = position, plus tôt = meilleur ;
 *   · acronyme d'INITIALES de mots, dans l'ordre (« sbh » → Sales By Hour) —
 *     pénalisé à +1000 pour passer derrière toute sous-chaîne.
 * Renvoie null si la requête ne correspond à aucune des deux.
 */
export function fuzzyScore(query: string, target: string): number | null {
  const q = query.trim().toLowerCase();
  if (q === '') return 0;
  const t = target.toLowerCase();

  const exact = t.indexOf(q);
  if (exact !== -1) return exact; // sous-chaîne littérale : toujours devant

  const initials = t.split(/[^a-z0-9]+/).filter((w) => w !== '').map((w) => w.charAt(0));
  let wordCursor = 0;
  let firstHit = -1;
  for (const ch of q) {
    let found = -1;
    for (let i = wordCursor; i < initials.length; i += 1) {
      if (initials[i] === ch) { found = i; break; }
    }
    if (found === -1) return null;
    if (firstHit === -1) firstHit = found;
    wordCursor = found + 1;
  }
  return firstHit + 1000;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const beginDraft = useBeginExpenseDraft();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const roleCode = useAuthStore((s) => s.user?.role_code);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // La frappe filtre pages/actions immédiatement ; les requêtes serveur
  // (entités) ne partent qu'après 250 ms de silence et ≥ 2 caractères.
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const { sections: entitySections, isSearching, entityQueryActive } =
    usePaletteSearch(debouncedQuery, open);

  const entries = useMemo<PaletteEntry[]>(() => {
    const pages: PaletteEntry[] = flattenDestinations(
      visibleDomains(NAV_DOMAINS, hasPermission, roleCode),
    ).map((d) => ({
      to: d.to,
      label: d.label,
      crumbs: d.columnLabel === '' ? [d.domainLabel] : [d.domainLabel, d.columnLabel],
      ...(d.keywords !== undefined ? { keywords: d.keywords } : {}),
      group: 'Pages',
    }));
    const actions: PaletteEntry[] = ACTIONS.filter((a) => hasPermission(a.permission) || (a.permission === 'expenses.create' && hasPermission('expenses.manage'))).map((a) => ({
      to: a.to,
      label: a.label,
      crumbs: [],
      group: 'Actions',
    }));
    return [...pages, ...actions];
  }, [hasPermission, roleCode]);

  // `results` est la liste plate rendue ; `truncated` dit, par section coupée
  // au plafond, combien de correspondances existaient AVANT la coupe. Sans ce
  // compte, « sales » rendait cinq pages et rien d'autre — l'utilisateur ne
  // pouvait pas savoir que six autres existaient, ni qu'il suffisait de taper
  // un mot de plus (critique BO du 2026-09-04, P2). Les sections d'entités
  // sont classées et plafonnées côté serveur : leur total n'est pas connu ici,
  // et on ne l'invente pas.
  const { results, truncated } = useMemo(() => {
    const scored = entries
      .map((e) => ({ entry: e, score: entryScore(query, e) }))
      .filter((r): r is { entry: PaletteEntry; score: number } => r.score !== null)
      .sort((a, b) => a.score - b.score)
      .map((r) => r.entry);
    const pages = scored.filter((e) => e.group === 'Pages');
    const actions = scored.filter((e) => e.group === 'Actions');
    const truncatedByGroup = new Map<string, number>();
    if (pages.length > SECTION_LIMIT) truncatedByGroup.set('Pages', pages.length);
    if (actions.length > SECTION_LIMIT) truncatedByGroup.set('Actions', actions.length);
    // Actions d'abord quand la requête est vide : à froid, la palette propose
    // de FAIRE, pas de relire la liste des pages dans l'ordre du menu.
    if (query.trim() === '') {
      return {
        results: [
          ...actions.slice(0, SECTION_LIMIT),
          ...pages.slice(0, SECTION_LIMIT),
        ],
        truncated: truncatedByGroup,
      };
    }
    // Requête active : entités d'abord (Orders/Products/Customers/Suppliers,
    // classement serveur), puis Pages, puis Actions — 5 par section.
    const entityEntries: PaletteEntry[] = entitySections.flatMap((s) =>
      s.hits.map((h) => ({ ...h, crumbs: [], group: s.group })),
    );
    return {
      results: [
        ...entityEntries,
        ...pages.slice(0, SECTION_LIMIT),
        ...actions.slice(0, SECTION_LIMIT),
      ],
      truncated: truncatedByGroup,
    };
  }, [entries, query, entitySections]);

  useEffect(() => { setHighlight(0); }, [query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setHighlight(0);
    // Le champ est monté dans le même commit — focus au frame suivant.
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => { cancelAnimationFrame(id); };
  }, [open]);

  // La ligne surlignée reste dans la zone visible quand on descend au clavier.
  // `scrollIntoView` est absent de jsdom : on garde l'appel, sinon toute la
  // palette casse sous test pour une commodité de défilement.
  useEffect(() => {
    const row = listRef.current?.querySelector('[data-highlighted="true"]');
    if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    }
  }, [highlight]);

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    if (to === '/backoffice/expenses/new') void beginDraft.begin();
    else void navigate(to);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Échap est déjà géré par Radix via `onOpenChange` — pas de doublon ici.
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => (results.length === 0 ? 0 : (h + 1) % results.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => (results.length === 0 ? 0 : (h - 1 + results.length) % results.length));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[highlight];
      if (target !== undefined) go(target.to);
    }
  };

  let lastGroup: string | null = null;

  // Le focus ne quitte JAMAIS le champ — les flèches ne déplacent qu'un
  // surlignage visuel. Sans `aria-activedescendant`, un lecteur d'écran
  // n'annonce donc rien : l'utilisateur descend dans une liste dont il
  // n'entend aucune ligne (WCAG 4.1.2). L'identifiant suit `highlight`.
  const activeOptionId =
    results[highlight] === undefined ? undefined : optionId(highlight);

  return (
    // CenterModal (Radix) plutôt qu'un overlay maison : piège à focus, Échap et
    // aria-modal viennent avec, et la règle lint `no-raw-modal-overlay` du repo
    // interdit précisément de les réécrire à la main. On la remonte de la
    // verticale centrée vers 14vh — une palette se lit en haut de l'écran.
    <CenterModal
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Command palette"
      data-testid="command-palette"
      // `shadow-float` : le cran du système pour un panneau flottant. L'ombre
      // était écrite en dur, donc invisible au thème et impossible à accorder
      // aux autres panneaux.
      className="top-[14vh] w-[560px] max-w-[calc(100vw-32px)] translate-y-0 overflow-hidden rounded-xl border-border-strong bg-surface-3 shadow-float"
    >
      <div onKeyDown={onKeyDown} className="flex min-h-0 flex-col">
        <div className="flex items-center gap-3 border-b border-border-muted px-4 py-3.5">
          <Search className="h-[18px] w-[18px] shrink-0 text-text-subtle" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); }}
            placeholder="Search orders, products, customers… or jump to a page"
            aria-label="Search orders, products, customers, suppliers, pages and actions"
            // Le champ portait `aria-controls` + `aria-activedescendant` sans
            // jamais dire ce qu'il EST : un lecteur d'écran annonçait une zone
            // de saisie ordinaire pilotant un descendant actif venu de nulle
            // part. Le trio du patron combobox complète l'annonce — et
            // `aria-expanded` suit l'existence RÉELLE de la liste, qui n'est
            // montée que lorsqu'elle a des options (modèle : ProductTypeahead).
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={results.length > 0}
            aria-controls={results.length > 0 ? 'command-palette-results' : undefined}
            aria-activedescendant={activeOptionId}
            className={`min-w-0 flex-1 bg-transparent text-base text-text-primary outline-none placeholder:text-text-muted ${FOCUS_RING}`}
          />
          <kbd className="shrink-0 rounded-sm border border-border-strong px-1.5 py-0.5 font-data text-xs text-text-muted">
            Esc
          </kbd>
        </div>

        {/* Les messages d'état sortent du `listbox` : « Searching… » et
            « No page matches » n'y étaient enfants d'aucun rôle admis, et la
            liste restait montée vide — donc `aria-expanded` n'aurait jamais pu
            dire faux. Ils vivent maintenant dans le conteneur de défilement,
            à côté de la liste. */}
        <div className="max-h-[46vh] overflow-y-auto py-1.5">
          {isSearching && (
            <p
              className="flex items-center gap-2 px-4 py-2 text-xs text-text-muted"
              role="status"
              aria-live="polite"
            >
              <span
                className="h-3 w-3 animate-spin rounded-full border-2 border-border-subtle border-t-gold motion-reduce:animate-none"
                aria-hidden
              />
              Searching…
            </p>
          )}
          {results.length === 0 && !isSearching && (
            <p className="px-4 py-6 text-center text-sm text-text-muted">
              {entityQueryActive
                ? <>No order, product, customer, supplier, page or action matches “{query}”.</>
                : query.trim().length > 0 && query.trim().length < MIN_ENTITY_QUERY
                  ? <>Type at least {MIN_ENTITY_QUERY} characters to search orders, products and customers.</>
                  : <>No page or action matches “{query}”.</>}
            </p>
          )}
          {results.length > 0 && (
        <ul
          ref={listRef}
          id="command-palette-results"
          aria-label="Results"
          role="listbox"
        >
          {results.map((entry, i) => {
            const groupHeader = entry.group !== lastGroup ? entry.group : null;
            lastGroup = entry.group;
            const highlighted = i === highlight;
            // La dernière ligne d'une section coupée porte le compte restant.
            const lastOfGroup = results[i + 1]?.group !== entry.group;
            const groupTotal = lastOfGroup ? truncated.get(entry.group) : undefined;
            return (
              // Le `<li>` n'est qu'un support de mise en page : il porte le
              // titre de section et le bouton. C'est le bouton qui est
              // l'option ; laisser le `<li>` compter comme enfant du `listbox`
              // y insérerait un élément sans rôle attendu.
              <li key={`${entry.group}:${entry.to}`} role="presentation">
                {groupHeader !== null && (
                  <p className="px-4 pb-1 pt-2 font-data text-xs uppercase tracking-widest text-text-muted">
                    {groupHeader}
                  </p>
                )}
                <button
                  type="button"
                  id={optionId(i)}
                  role="option"
                  aria-selected={highlighted}
                  data-highlighted={highlighted}
                  onMouseEnter={() => { setHighlight(i); }}
                  onClick={() => { go(entry.to); }}
                  className={cn(
                    'flex w-full items-center gap-3 px-4 py-2 text-left transition-colors',
                    // Audit /impeccable 2026-08-13 (P3-2) — la surbrillance
                    // était `rgba(138,104,32,0.10)`, soit l'ANCIEN --gold-base
                    // (#8a6820) recopié à la main. Ce token a été assombri en
                    // #7a5c1c le même jour (lot 8, AA sur les quatre fonds) :
                    // le littéral pointait déjà une couleur qui n'existe plus.
                    // Le correctif d'alors posait `bg-gold-soft`, un aplat d'or
                    // que The Ink-Not-Gold Rule interdit. La surbrillance est
                    // pourtant le SEUL porteur visible de l'option courante :
                    // un retrait sec la ferait disparaître. Elle prend donc un
                    // aplat NEUTRE (`surface-4`) doublé du liseré or interne de
                    // 2 px — le geste que la règle autorise, celui de
                    // ListCounterStrip.
                    highlighted && 'bg-surface-4 shadow-[inset_2px_0_0_var(--gold-base)]',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-text-primary">
                    {entry.label}
                  </span>
                  {/* Le fil d'Ariane d'une page prend l'idiome unique du dépôt :
                      chevron ICÔNE en `text-text-inert`, jamais le glyphe `›`.
                      DESIGN.md § Colors nomme ce rôle (« le gris des séparateurs
                      de fil d'Ariane »), et le glyphe se posait 1 px trop haut
                      entre deux segments de 12 px. */}
                  {entry.crumbs.length > 0 && (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-text-muted">
                      {entry.crumbs.map((crumb, k) => (
                        <Fragment key={crumb}>
                          {k > 0 && <ChevronRight className="h-3 w-3 text-text-inert" aria-hidden />}
                          <span>{crumb}</span>
                        </Fragment>
                      ))}
                    </span>
                  )}
                  {entry.meta !== undefined && entry.meta !== '' && (
                    <span className="shrink-0 text-xs text-text-muted">{entry.meta}</span>
                  )}
                  {highlighted && (
                    <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden />
                  )}
                </button>
                {/* Hors du `listbox` au sens ARIA : le `<li>` est présentation,
                    et cette ligne n'est pas une option — elle dit combien la
                    coupe en a laissé, et comment les atteindre. */}
                {groupTotal !== undefined && (
                  <p
                    className="px-4 pb-1.5 pt-1 font-data text-xs tabular-nums text-text-muted"
                    data-testid={`palette-truncated-${entry.group.toLowerCase()}`}
                  >
                    Showing {SECTION_LIMIT} of {groupTotal} {entry.group.toLowerCase()} — keep typing to narrow.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
          )}
        </div>
      </div>
    </CenterModal>
  );
}
