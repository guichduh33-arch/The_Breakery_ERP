// Sélecteur client : recherche/création injectées, fermeture après confirmation des prix.
import { Heart, QrCode, Search, UserPlus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { Customer } from '@breakery/domain';
import {
  Button,
  CustomerCategoryBadge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  cn,
} from '@breakery/ui';
import { avatarTint } from '@/features/customers/avatarTint';
import type { CustomerWithCategory } from '@/stores/cartStore';

interface CustomerAttachModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (customer: Customer) => void | boolean | Promise<boolean>;
  selecting?: boolean;
  searchFn: (query: string) => Promise<CustomerWithCategory[]>;
  createFn?: (input: { name: string; phone: string; email?: string }) => Promise<Customer>;
  /** ADR-064 — numéro tapé sur l'écran client : ouvre la création rapide préremplie. */
  initialPhone?: string;
}

type TabKey = 'search' | 'favorites' | 'qr' | 'new';

const SR_ONLY = 'absolute -m-px h-px w-px overflow-hidden whitespace-nowrap border-0 p-0';

function firstInitial(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) return '?';
  return trimmed.charAt(0).toUpperCase();
}

function CustomerRow({
  customer,
  onSelect,
}: {
  customer: CustomerWithCategory;
  onSelect: () => void;
}): JSX.Element {
  const initial = firstInitial(customer.name);
  const tint = avatarTint(customer.id);
  // Use phone as sub-line; fall back to email or company name if available.
  const subline = customer.phone ?? customer.email ?? null;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'w-full text-left rounded-xl border border-border-subtle bg-bg-elevated px-4 py-3',
        'flex items-center gap-3',
        'hover:bg-surface-4 active:scale-[0.99]',
        'transition-colors duration-fast motion-reduce:transition-none',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
      )}
      data-customer-id={customer.id}
    >
      <span
        className={cn(
          'h-11 w-11 rounded-full inline-flex items-center justify-center shrink-0',
          'font-semibold text-sm',
          tint,
        )}
        aria-hidden
      >
        {initial}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-text-primary truncate">
          {customer.name}
        </p>
        {subline && (
          <p className="text-xs text-text-secondary truncate font-mono">
            {subline}
          </p>
        )}
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        {customer.category !== undefined && (
          <CustomerCategoryBadge category={customer.category ?? null} />
        )}
        {/* ADR-064 — plus de palier : seul le solde de points s'affiche. */}
        <span className="inline-flex items-center rounded-full border border-gold bg-gold-soft px-2 py-0.5 text-xs font-mono text-gold">
          {customer.loyalty_points.toLocaleString('id-ID')} pts
        </span>
      </div>
    </button>
  );
}

interface QuickCreateState {
  name: string;
  phone: string;
  email: string;
}

function QuickCreateForm({
  onSubmit,
  isSubmitting,
  initialPhone = '',
}: {
  onSubmit: (data: QuickCreateState) => void;
  isSubmitting: boolean;
  initialPhone?: string;
}): JSX.Element {
  const [form, setForm] = useState<QuickCreateState>({ name: '', phone: initialPhone, email: '' });

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault();
    if (!form.name.trim() || !form.phone.trim()) return;
    onSubmit(form);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 px-1">
      <Input
        placeholder="Full name"
        value={form.name}
        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
        required
        autoFocus
        aria-label="Full name"
      />
      <Input
        placeholder="Phone (e.g. +6281234567890)"
        value={form.phone}
        onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
        required
        aria-label="Phone"
      />
      <Input
        placeholder="Email (optional)"
        type="email"
        value={form.email}
        onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
        aria-label="Email"
      />
      <button
        type="submit"
        disabled={!form.name.trim() || !form.phone.trim() || isSubmitting}
        className={cn(
          'h-12 mt-1 inline-flex items-center justify-center gap-2 rounded-md',
          'bg-gold hover:bg-gold-hover text-gold-fg font-bold uppercase tracking-widest text-sm',
          'transition-colors duration-fast motion-reduce:transition-none',
          'disabled:opacity-50 disabled:pointer-events-none',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
        )}
      >
        <UserPlus className="h-4 w-4" aria-hidden />
        {isSubmitting ? 'Creating…' : 'Create Customer'}
      </button>
    </form>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
  variant = 'default',
  disabled = false,
  title,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNodeIcon;
  label: string;
  variant?: 'default' | 'primary';
  disabled?: boolean;
  title?: string;
}): JSX.Element {
  const isPrimary = variant === 'primary';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      disabled={disabled}
      title={title}
      className={cn(
        'h-11 px-3 inline-flex items-center justify-center gap-2 rounded-md text-xs font-bold uppercase tracking-widest',
        'transition-colors duration-fast motion-reduce:transition-none',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
        'disabled:opacity-40 disabled:pointer-events-none',
        isPrimary
          ? active
            ? 'bg-success text-green-fg'
            : 'bg-success-soft text-success hover:bg-success hover:text-green-fg'
          : active
            ? 'bg-gold-soft text-gold border border-gold'
            : 'bg-bg-overlay text-text-secondary border border-border-subtle hover:text-text-primary',
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

type ReactNodeIcon = JSX.Element;

export function CustomerAttachModal({
  open,
  onClose,
  onSelect,
  searchFn,
  createFn,
  selecting,
  initialPhone,
}: CustomerAttachModalProps): JSX.Element {
  const [tab, setTab] = useState<TabKey>(initialPhone && createFn ? 'new' : 'search');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomerWithCategory[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [createFailed, setCreateFailed] = useState(false);
  // Dernière saisie dont la recherche a réellement abouti : seule elle permet
  // de conclure « aucun client » et de proposer une création.
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const searchFnRef = useRef(searchFn);
  searchFnRef.current = searchFn;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset state whenever the dialog closes.
  useEffect(() => {
    if (!open) {
      setTab('search');
      setQuery('');
      setResults([]);
      setSearchFailed(false);
      setSearchedQuery(null);
      setCreateFailed(false);
    }
  }, [open]);

  // Debounced search.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearchFailed(false);
    setSearchedQuery(null);
    if (tab !== 'search' || query.trim().length < 2) {
      setResults([]);
      return;
    }
    // Une réponse en retard ne doit pas écraser celle de la saisie en cours.
    let active = true;
    const run = async (): Promise<void> => {
      setIsSearching(true);
      try {
        const res = await searchFnRef.current(query);
        if (active) { setResults(res); setSearchedQuery(query); }
      } catch {
        // Un échec n'est pas « aucun client » : proposer la création ici
        // fabriquait des doublons.
        if (active) { setResults([]); setSearchFailed(true); }
      } finally {
        if (active) setIsSearching(false);
      }
    };
    debounceRef.current = setTimeout(() => {
      void run();
    }, 300);
    return () => {
      active = false;
      setIsSearching(false);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [tab, query, searchAttempt]);

  function selectCustomer(customer: Customer): void {
    const outcome = onSelect(customer);
    if (outcome && typeof outcome === 'object') {
      void outcome.then((accepted) => { if (accepted) onClose(); }).catch(() => undefined);
    } else if (outcome !== false) onClose();
  }

  async function handleCreate(data: QuickCreateState): Promise<void> {
    if (!createFn) return;
    setIsCreating(true);
    setCreateFailed(false);
    try {
      const input: { name: string; phone: string; email?: string } = {
        name: data.name,
        phone: data.phone,
      };
      if (data.email) input.email = data.email;
      const created = await createFn(input);
      selectCustomer(created);
    } catch {
      setCreateFailed(true);
    } finally {
      setIsCreating(false);
    }
  }

  const showNewCta = useMemo(
    () =>
      tab === 'search' &&
      query.trim().length >= 2 &&
      results.length === 0 &&
      !isSearching &&
      searchedQuery === query &&
      Boolean(createFn),
    [tab, query, results.length, isSearching, searchedQuery, createFn],
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl p-0 gap-0 bg-bg-elevated" aria-busy={selecting === true}>
        <DialogTitle asChild>
          <span className={SR_ONLY}>Select a customer</span>
        </DialogTitle>
        <DialogDescription asChild>
          <span className={SR_ONLY}>
            Search by name or phone, pick from your favorites, scan a QR code,
            or create a new customer.
          </span>
        </DialogDescription>
        {selecting && <p role="status" className="px-4 text-xs text-text-secondary">Checking customer prices…</p>}

        <header className="flex items-center justify-between gap-3 px-6 py-4 border-b border-border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <UserPlus className="h-5 w-5 text-text-secondary" aria-hidden />
            <h2 className="font-bold text-lg text-text-primary">
              Select a Customer
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={cn(
              'h-11 w-11 inline-flex items-center justify-center rounded-md',
              'text-text-secondary hover:text-text-primary hover:bg-bg-overlay',
              'transition-colors duration-fast motion-reduce:transition-none',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
            )}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>

        {/* Audit 2026-08-24 (responsive P2) — 2 colonnes sous sm : à 390 px,
            « FAVORITES » + icône (~99 px) débordait de sa cellule de ~78 px. */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-6 pt-4">
          <TabButton
            active={tab === 'search'}
            onClick={() => setTab('search')}
            icon={<Search className="h-4 w-4" aria-hidden />}
            label="Search"
          />
          <TabButton
            active={tab === 'favorites'}
            onClick={() => setTab('favorites')}
            icon={<Heart className="h-4 w-4" aria-hidden />}
            label="Favorites"
            disabled
            title="Coming soon"
          />
          <TabButton
            active={tab === 'qr'}
            onClick={() => setTab('qr')}
            icon={<QrCode className="h-4 w-4" aria-hidden />}
            label="QR"
          />
          <TabButton
            active={tab === 'new'}
            onClick={() => setTab('new')}
            icon={<UserPlus className="h-4 w-4" aria-hidden />}
            label="New"
            variant="primary"
          />
        </div>

        <div className="px-6 py-4 max-h-[60vh] overflow-y-auto space-y-3">
          {tab === 'search' && (
            <>
              <Input
                autoFocus
                placeholder="Search by name, phone, email…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search customer"
                data-vkp="qwerty"
              />
              {isSearching && (
                <p className="text-xs text-text-secondary px-1">Searching…</p>
              )}
              {query.trim().length < 2 && !isSearching && (
                <p className="text-xs text-text-muted italic px-1">
                  Type at least 2 characters to search by name or phone.
                </p>
              )}
              {searchFailed && (
                <div role="alert" className="flex items-center justify-between gap-3 px-1">
                  <p className="text-sm text-danger-as-text">Customer search failed. Check the connection and retry.</p>
                  <Button variant="secondary" className="min-h-11" onClick={() => setSearchAttempt((n) => n + 1)}>Retry</Button>
                </div>
              )}
              {results.map((c) => (
                <CustomerRow
                  key={c.id}
                  customer={c}
                  onSelect={() => selectCustomer(c)}
                />
              ))}
              {showNewCta && (
                <button
                  type="button"
                  onClick={() => setTab('new')}
                  className={cn(
                    'w-full h-12 rounded-md border border-dashed border-gold text-gold',
                    'inline-flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest',
                    'hover:bg-gold-soft transition-colors duration-fast motion-reduce:transition-none',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
                  )}
                >
                  <UserPlus className="h-4 w-4" aria-hidden />
                  Create “{query}” as new customer
                </button>
              )}
            </>
          )}

          {tab === 'favorites' && (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <Heart className="h-10 w-10 text-text-muted opacity-40" aria-hidden />
              <p className="font-semibold text-base text-text-primary">
                Favorites coming soon
              </p>
              <p className="text-xs text-text-muted max-w-sm">
                One-tap recall of your regulars isn’t available yet. Use Search
                to find a customer in the meantime.
              </p>
            </div>
          )}

          {tab === 'qr' && (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <QrCode className="h-10 w-10 text-text-muted opacity-40" aria-hidden />
              <p className="font-semibold text-base text-text-primary">
                QR scan coming soon
              </p>
              <p className="text-xs text-text-muted max-w-sm">
                Customers will be able to flash their loyalty QR for instant
                attach.
              </p>
            </div>
          )}

          {tab === 'new' && createFailed && (
            <p role="alert" className="px-1 text-sm text-danger-as-text">
              Customer not confirmed. Search by phone before trying again — the customer may already exist.
            </p>
          )}
          {tab === 'new' && (
            <QuickCreateForm
              {...(initialPhone ? { initialPhone } : {})}
              onSubmit={(d) => {
                void handleCreate(d);
              }}
              isSubmitting={isCreating}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
