// apps/backoffice/src/features/accounting/components/GlossaryTerm.tsx
//
// Lot F3 (audit Finance du 2026-11-30) — info-bulle de glossaire. Le terme
// garde sa place (en-tête de colonne, libellé de ligne) ; un petit bouton « ? »
// à côté ouvre une phrase et un exemple tirés de `utils/glossary.ts`.
//
// `@breakery/ui` n'exporte ni Tooltip ni Popover, et le back-office n'a pas de
// dépendance Radix directe : le composant est écrit à la main, sur le contrat
// WCAG 1.4.13 (contenu au survol ou au focus) :
//   - atteignable au clavier : c'est un vrai `<button>`, ouvert au focus ;
//   - congédiable : Échap le ferme, quel que soit l'élément qui a le focus ;
//   - persistant : le pointeur peut passer du terme à la bulle sans la fermer
//     (fermeture différée, annulée quand le pointeur entre dans la bulle) ;
//   - lu par le lecteur d'écran : la bulle est reliée au bouton par
//     `aria-describedby` QUAND elle est ouverte.
// La bulle n'est montée qu'ouverte : posée dans un `<th>`, une bulle toujours
// présente (même `sr-only`) entrerait dans le nom de l'en-tête de colonne et
// polluerait la lecture par colonne (revue indépendante du lot F3).
// Elle est en `position: fixed`, calculée depuis le bouton : les tables vivent
// dans des conteneurs `overflow-x-auto` qui rogneraient une bulle absolue.
// Elle se ferme au défilement plutôt que de flotter hors de sa place.

import { useEffect, useId, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { FOCUS_RING } from '@/components/focusRing.js';
import { GLOSSARY, type GlossaryKey } from '../utils/glossary.js';

const BUBBLE_WIDTH = 256;
const GUTTER = 8;
/** Délai laissé au pointeur pour franchir l'espace entre le bouton et la bulle. */
const CLOSE_DELAY_MS = 150;

export interface GlossaryTermProps {
  term: GlossaryKey;
  /** Ce qui s'affiche à la place du terme du glossaire (ex. un `SectionLabel`). */
  children?: ReactNode;
  'data-testid'?: string;
}

export function GlossaryTerm({ term, children, 'data-testid': testId }: GlossaryTermProps): JSX.Element {
  const entry = GLOSSARY[term];
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);

  function cancelClose(): void {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function close(): void {
    cancelClose();
    setOpen(false);
  }

  function closeSoon(): void {
    cancelClose();
    closeTimer.current = setTimeout(close, CLOSE_DELAY_MS);
  }

  function show(): void {
    cancelClose();
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect !== undefined) {
      const maxLeft = Math.max(GUTTER, window.innerWidth - BUBBLE_WIDTH - GUTTER);
      const left = Math.min(Math.max(GUTTER, rect.left + rect.width / 2 - BUBBLE_WIDTH / 2), maxLeft);
      setStyle({ top: rect.bottom + 6, left, width: BUBBLE_WIDTH });
    }
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    // Capture : Échap ferme la bulle avant qu'un dialogue parent ne se ferme.
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('keydown', onKey, true);
    };
    // `close` ne lit que des refs et un setter stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => cancelClose, []);

  return (
    <span
      className="inline-flex items-center gap-1"
      onMouseEnter={show}
      onMouseLeave={closeSoon}
      data-testid={testId}
    >
      {children ?? entry.term}
      <button
        ref={buttonRef}
        type="button"
        aria-label={`What is “${entry.term}”?`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onFocus={show}
        onBlur={close}
        // Un clic n'ouvre que : le focus qui le précède a déjà ouvert la bulle,
        // une bascule la refermerait aussitôt (souris et tactile).
        onClick={show}
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-text-primary ${FOCUS_RING}`}
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open && (
        <span
          role="tooltip"
          id={id}
          style={style}
          onMouseEnter={cancelClose}
          onMouseLeave={closeSoon}
          className="fixed z-50 rounded-md border border-border-strong bg-bg-elevated p-3 text-left font-sans text-xs font-normal normal-case leading-snug tracking-normal text-text-primary shadow-float"
        >
          <span className="block">{entry.definition}</span>
          <span className="mt-1 block text-text-secondary">Example: {entry.example}</span>
        </span>
      )}
    </span>
  );
}
