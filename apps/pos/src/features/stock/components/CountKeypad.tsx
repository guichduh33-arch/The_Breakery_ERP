// apps/pos/src/features/stock/components/CountKeypad.tsx
//
// Clavier de comptage de la vitrine, posé À CÔTÉ de la liste (demande de Mamat
// du 2026-12-08). Le clavier virtuel commun s'ouvrait en bas de l'écran et en
// prenait la moitié : la liste rétrécissait, et il fallait défiler à l'aveugle
// pour trouver le produit suivant.
//
// - Les cases de la liste ne portent plus `data-vkp` : ce clavier les remplace.
//   `inputMode="none"` évite le clavier natif d'une tablette ; un clavier
//   physique (caisse) écrit toujours dans la case.
// - Une case touchée devient la case active. La première touche remplace sa
//   valeur (le « 0 » d'une perte ne devient pas « 05 »).
// - « Next » passe à la case suivante de l'ordre donné (sauf les cases `skip`)
//   et la garde visible.
import { useCallback, useRef, useState, type JSX } from 'react';
import { Button, Numpad } from '@breakery/ui';

/** Case de comptage : grands chiffres, sans les flèches du champ nombre. */
export const COUNT_BOX = 'h-11 w-24 shrink-0 text-center text-xl font-semibold tabular-nums [appearance:textfield]'
  + ' [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

export interface CountField {
  /** Identifiant stable de la case (produit et champ). */
  key: string;
  /** Libellé lu au-dessus du clavier : produit et champ. */
  label: string;
  /** Case que « Next » saute (la perte, presque toujours 0) ; elle reste touchable. */
  skip?: boolean;
}

/** Curseur de saisie : case active, saut à la suivante, case gardée visible. */
export function useCountCursor(order: CountField[]) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  const register = useCallback((key: string) => (el: HTMLInputElement | null) => {
    if (el) inputs.current.set(key, el);
    else inputs.current.delete(key);
  }, []);

  const activate = useCallback((key: string) => {
    setActiveKey(key);
    setFresh(true);
    const el = inputs.current.get(key);
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
    // `?.` : jsdom n'implémente pas scrollIntoView.
    el?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
  }, []);

  const index = activeKey === null ? -1 : order.findIndex((field) => field.key === activeKey);
  const next = index >= 0 ? order.slice(index + 1).find((field) => field.skip !== true) : undefined;
  const active = index >= 0 ? order[index] : undefined;

  /** La première touche après l'activation remplace la valeur. */
  const typed = useCallback((current: string, proposed: string): string => {
    if (!fresh) return proposed;
    setFresh(false);
    return proposed.startsWith(current) ? proposed.slice(current.length) : proposed;
  }, [fresh]);

  return { activeKey, active, next, register, activate, typed, onFocus: (key: string) => { if (key !== activeKey) { setActiveKey(key); setFresh(true); } } };
}

interface CountKeypadProps {
  /** Case active : `undefined` tant que rien n'est touché. */
  label: string | undefined;
  value: string;
  onChange: (next: string) => void;
  /** Case suivante : `undefined` en fin de liste. */
  nextLabel: string | undefined;
  onNext: () => void;
  disabled?: boolean;
}

export function CountKeypad({ label, value, onChange, nextLabel, onNext, disabled = false }: CountKeypadProps): JSX.Element {
  return (
    <aside aria-label="Count keypad" className="flex w-full flex-col gap-3 md:w-80">
      <div className="rounded-md border border-border-subtle bg-bg-elevated px-3 py-2" aria-live="polite">
        <p className="truncate text-sm text-text-secondary">{label ?? 'Tap a product to count it.'}</p>
        <p className="h-9 text-3xl font-semibold tabular-nums">{label === undefined ? '' : value === '' ? '–' : value}</p>
      </div>
      <fieldset disabled={disabled || label === undefined} className="contents">
        {/* Touches au cran confort (56 px) : au cran pavé (80 px), le clavier
            dépassait la fenêtre d'une tablette 1024×768. */}
        <Numpad value={value} onChange={onChange} className="gap-2 [&>button]:h-touch-comfy" />
        <Button type="button" variant="primary" size="md" onClick={onNext} disabled={disabled || label === undefined || nextLabel === undefined}
          className="w-full text-base">
          {nextLabel === undefined ? 'Last product' : 'Next'}
        </Button>
      </fieldset>
      {nextLabel !== undefined && label !== undefined && <p className="truncate text-xs text-text-secondary">Next: {nextLabel}</p>}
    </aside>
  );
}
