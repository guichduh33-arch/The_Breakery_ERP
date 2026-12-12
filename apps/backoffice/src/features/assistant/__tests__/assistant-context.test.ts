// ADR-071 — le contexte transmis avec une question : la fiche ouverte, le titre,
// et les derniers messages d'erreur (bornés, dédoublonnés, les plus récents).

import { afterEach, describe, expect, it } from 'vitest';
import {
  buildScreenContext,
  clip,
  entityFromPath,
  readScreenSnapshot,
  recentErrors,
  toastErrorTexts,
  type ScreenSnapshot,
} from '../assistantContext.js';

const ID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const snapshot = (over: Partial<ScreenSnapshot> = {}): ScreenSnapshot => ({
  pathname: '/backoffice', heading: null, documentTitle: 'The Breakery', toastErrors: [], alerts: [], ...over,
});

afterEach(() => { document.body.innerHTML = ''; document.title = ''; });

describe('fiche ouverte', () => {
  it.each([
    [`/backoffice/purchasing/purchase-orders/${ID}`, { type: 'purchase_order', id: ID }],
    [`/backoffice/purchasing/purchase-orders/${ID}/`, { type: 'purchase_order', id: ID }],
    [`/backoffice/expenses/${ID.toUpperCase()}`, { type: 'expense', id: ID }],
  ])('%s', (path, entity) => {
    expect(entityFromPath(path)).toEqual(entity);
  });

  it.each([
    '/backoffice/expenses/new',
    '/backoffice/purchasing/purchase-orders/new',
    `/backoffice/purchasing/purchase-orders/${ID}/edit`,
    `/backoffice/expenses/${ID}x`,
    `/backoffice/orders/${ID}`,
    `/backoffice/suppliers/${ID}`,
    '/backoffice',
  ])('aucune fiche pour %s', (path) => {
    expect(entityFromPath(path)).toBeNull();
  });
});

describe('erreurs transmises', () => {
  it('garde les six plus récentes, sans doublon, dans l\'ordre chronologique', () => {
    expect(recentErrors(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])).toEqual(['c', 'd', 'e', 'f', 'g', 'h']);
    // Le doublon le plus récent compte ; l'ancien ne prend pas de place.
    expect(recentErrors(['x', 'a', 'b', 'x', 'c'])).toEqual(['a', 'b', 'x', 'c']);
    expect(recentErrors(['  spaced \n  out ', 'spaced out', '', '   '])).toEqual(['spaced out']);
  });

  it('tronque chaque message à 240 caractères', () => {
    const [long] = recentErrors(['é'.repeat(500)]);
    expect(long).toHaveLength(240);
    expect(long?.endsWith('…')).toBe(true);
  });

  it('ne coupe pas une paire de substitution', () => {
    const text = clip(`${'a'.repeat(8)}😀tail`, 10);
    expect(text).toBe(`${'a'.repeat(8)}…`);
    expect(clip('short', 10)).toBe('short');
  });

  it('place les alertes affichées après les toasts (plus récentes)', () => {
    const ctx = buildScreenContext(snapshot({
      toastErrors: ['t1', 't2', 't3', 't4', 't5'],
      alerts: ['a1', 'a2'],
    }));
    expect(ctx.errors).toEqual(['t2', 't3', 't4', 't5', 'a1', 'a2']);
  });
});

describe('titre et adresse', () => {
  it('prend le h1 de la page, sinon le titre du document, sinon rien', () => {
    expect(buildScreenContext(snapshot({ heading: '  Purchase  order ' })).pageTitle).toBe('Purchase order');
    expect(buildScreenContext(snapshot({ heading: '   ' })).pageTitle).toBe('The Breakery');
    expect(buildScreenContext(snapshot({ heading: null, documentTitle: '' })).pageTitle).toBeNull();
    expect(buildScreenContext(snapshot({ heading: 'T'.repeat(300) })).pageTitle).toHaveLength(200);
  });

  it('tronque l\'adresse à 200 caractères et en déduit la fiche', () => {
    expect(buildScreenContext(snapshot({ pathname: '/' + 'p'.repeat(300) })).route).toHaveLength(200);
    expect(buildScreenContext(snapshot({ pathname: `/backoffice/expenses/${ID}` })).entity).toEqual({ type: 'expense', id: ID });
  });
});

describe('toasts sonner', () => {
  it('ne lit que les erreurs en texte, hors toasts antérieurs à l\'employé', () => {
    const history = [
      { id: 1, type: 'error', title: 'Old error of the previous user' },
      { id: 2, type: 'success', title: 'Saved' },
      { id: 3, type: 'error', title: 'Could not save', description: 'Amount is required' },
      { id: 4, type: 'error', title: { jsx: true } },
      { id: 5, dismiss: true },
      { id: 6, type: 'error', title: 404 },
      null,
    ];
    expect(toastErrorTexts(history, new Set([1]))).toEqual(['Could not save — Amount is required', '404']);
  });
});

describe('relevé de l\'écran', () => {
  it('lit le h1 et les alertes de la zone principale, jamais un champ de saisie', () => {
    document.title = 'Doc title';
    document.body.innerHTML = `
      <div role="alert">Outside main: ignored</div>
      <main id="main-content">
        <h1>Expense <span aria-hidden="true">★</span>EXP-7</h1>
        <div role="alert">Approval is required <input value="secret-pin-1234"> before payment
          <textarea>typed note</textarea><select><option>Option label</option></select></div>
        <p role="alert" hidden>Hidden alert</p>
      </main>`;
    const snap = readScreenSnapshot('/backoffice/expenses', new Set(), document, []);
    expect(snap.heading?.replace(/\s+/g, ' ').trim()).toBe('Expense EXP-7');
    expect(snap.alerts.map((a) => a.replace(/\s+/g, ' ').trim())).toEqual(['Approval is required before payment', '']);
    const ctx = buildScreenContext(snap);
    expect(ctx.errors).toEqual(['Approval is required before payment']);
    expect(JSON.stringify(ctx)).not.toContain('secret-pin-1234');
    expect(JSON.stringify(ctx)).not.toContain('typed note');
    expect(JSON.stringify(ctx)).not.toContain('Option label');
  });

  it('lit encore la page quand le panneau modal la masque (aria-hidden sur la zone)', () => {
    document.body.innerHTML = '<main id="main-content" aria-hidden="true"><h1>Stock</h1><div role="alert">Not enough stock</div></main>';
    const ctx = buildScreenContext(readScreenSnapshot('/backoffice/inventory', new Set(), document, []));
    expect(ctx.pageTitle).toBe('Stock');
    expect(ctx.errors).toEqual(['Not enough stock']);
  });

  it('sans zone principale : titre du document, aucune alerte', () => {
    document.title = 'Fallback';
    const ctx = buildScreenContext(readScreenSnapshot('/backoffice', new Set(), document, []));
    expect(ctx).toEqual({ route: '/backoffice', pageTitle: 'Fallback', errors: [], entity: null });
  });
});
