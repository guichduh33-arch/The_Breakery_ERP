// ADR-071 — le panneau d'aide : ouverture depuis la barre du haut, envoi avec le
// contexte de l'écran, réponse en texte brut, refus, échec et nouvel essai,
// nouvelle conversation, conversation gardée à la fermeture.

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: vi.fn(), functions: { invoke } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

import { TopBar } from '@/layouts/TopBar.js';
import { syncAssistantOwner } from '../assistantStore.js';
import { AssistantButton } from '../components/AssistantButton.js';

const PO = '00000000-0000-4000-8000-000000000042';
const answer = (outcome: string, text: string) => ({ data: { message_id: 'm-1', answer: text, outcome, replay: false }, error: null });
interface Call { body: Record<string, unknown>; headers: Record<string, string> }
const call = (i: number): Call => (invoke.mock.calls[i] as [string, Call])[1];

function renderPanel() {
  return render(
    <MemoryRouter initialEntries={[`/backoffice/purchasing/purchase-orders/${PO}`]}>
      <AssistantButton />
      <main id="main-content">
        <h1>PO-0042</h1>
        <div role="alert">Receiving is blocked until the invoice is verified.</div>
      </main>
    </MemoryRouter>,
  );
}

function openPanel() {
  fireEvent.click(screen.getByRole('button', { name: 'Help — ask the assistant' }));
  return screen.getByRole('dialog', { name: 'Help assistant' });
}

function type(text: string) {
  fireEvent.change(screen.getByLabelText('Your question'), { target: { value: text } });
}

async function askAndWait(text: string) {
  type(text);
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await waitFor(() => { expect(screen.queryByText('Thinking…')).toBeNull(); });
}

beforeEach(() => {
  invoke.mockReset();
  resetFinancialSession();
  syncAssistantOwner('reset');
  syncAssistantOwner(null);
});

describe('panneau d\'aide', () => {
  it('s\'ouvre avec son titre et son avertissement', () => {
    renderPanel();
    const dialog = openPanel();
    expect(within(dialog).getByText('Answers are in Indonesian. The assistant cannot change anything.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toHaveFocus();
    // L'avertissement est lu avec la zone de saisie : les questions sont conservées.
    expect(screen.getByLabelText('Your question')).toHaveAccessibleDescription(/^Never type a PIN or password here\. 0\/1000$/);
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
  });

  it('envoie la question avec la fiche, le titre et l\'alerte de la page', async () => {
    invoke.mockResolvedValue(answer('answered', 'Unggah faktur dulu.'));
    renderPanel();
    openPanel();
    await askAndWait('Why can I not receive?');
    expect(call(0).body).toEqual({
      conversation_id: expect.any(String) as unknown,
      question: 'Why can I not receive?',
      route: `/backoffice/purchasing/purchase-orders/${PO}`,
      page_title: 'PO-0042',
      errors: ['Receiving is blocked until the invoice is verified.'],
      entity: { type: 'purchase_order', id: PO },
    });
    expect(screen.getByText('Unggah faktur dulu.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toHaveValue('');
  });

  it('affiche la réponse en texte brut, jamais en HTML', async () => {
    invoke.mockResolvedValue(answer('answered', 'Klik <b>x</b>\n**bukan markdown**'));
    renderPanel();
    openPanel();
    await askAndWait('Show markup');
    const bubble = screen.getByTestId('assistant-answer');
    expect(bubble).toHaveTextContent('Klik <b>x</b> **bukan markdown**');
    expect(bubble.querySelector('b, strong')).toBeNull();
    expect(bubble.querySelector('p[lang="id"]')).toHaveClass('whitespace-pre-wrap');
  });

  it('affiche un refus normalement, ton atténué', async () => {
    invoke.mockResolvedValue(answer('refused', 'Maaf, saya hanya membantu soal back-office.'));
    renderPanel();
    openPanel();
    await askAndWait('What is the weather?');
    const bubble = screen.getByTestId('assistant-answer');
    expect(bubble).toHaveAttribute('data-outcome', 'refused');
    expect(bubble).toHaveTextContent('Maaf, saya hanya membantu soal back-office.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('un échec propose « Try again », qui renvoie la question avec une nouvelle clé', async () => {
    invoke.mockResolvedValueOnce(answer('failed', 'Asisten tidak tersedia.'));
    renderPanel();
    openPanel();
    await askAndWait('Where is the PO?');
    expect(screen.getByTestId('assistant-answer')).toHaveAttribute('data-outcome', 'failed');

    invoke.mockResolvedValueOnce(answer('answered', 'Di menu Purchase.'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => { expect(screen.getByText('Di menu Purchase.')).toBeInTheDocument(); });
    expect(call(1).body.question).toBe('Where is the PO?');
    expect(call(1).headers['x-idempotency-key']).not.toBe(call(0).headers['x-idempotency-key']);
    expect(screen.queryByText('Asisten tidak tersedia.')).toBeNull();
  });

  it('pendant l\'appel : « Thinking… », un seul envoi', async () => {
    const gate = deferred<unknown>();
    invoke.mockReturnValueOnce(gate.promise);
    renderPanel();
    openPanel();
    type('First');
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…');
    type('Second');
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'New conversation' })).toBeDisabled();
    fireEvent.keyDown(screen.getByLabelText('Your question'), { key: 'Enter', ctrlKey: true });
    expect(invoke).toHaveBeenCalledOnce();
    await act(async () => { gate.resolve(answer('answered', 'Oke.')); await gate.promise; });
    expect(await screen.findByText('Oke.')).toBeInTheDocument();
  });

  it('Ctrl+Entrée envoie, le compteur suit la saisie', async () => {
    invoke.mockResolvedValue(answer('answered', 'Ya.'));
    renderPanel();
    openPanel();
    type('Hello');
    expect(screen.getByText('5/1000')).toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toHaveAttribute('maxLength', '1000');
    fireEvent.keyDown(screen.getByLabelText('Your question'), { key: 'Enter', metaKey: true });
    expect(await screen.findByText('Ya.')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledOnce();
  });

  it('dit pourquoi une question est refusée et la rend à la saisie', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: Response.json({ error: 'daily_limit_reached' }, { status: 429 }) } });
    renderPanel();
    openPanel();
    await askAndWait('One more?');
    expect(screen.getByTestId('assistant-error')).toHaveTextContent('Daily question limit reached. Try again tomorrow.');
    expect(screen.getByLabelText('Your question')).toHaveValue('One more?');
  });

  it('« New conversation » vide le fil ; la conversation survit à la fermeture', async () => {
    invoke.mockResolvedValue(answer('answered', 'Jawaban pertama.'));
    renderPanel();
    openPanel();
    await askAndWait('First');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    openPanel();
    expect(screen.getByText('Jawaban pertama.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(screen.queryByText('Jawaban pertama.')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Conversation' })).toBeNull();
  });
});

describe('barre du haut', () => {
  it('monte le bouton d\'aide à côté de Search', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/backoffice']}><TopBar onOpenSearch={vi.fn()} /></MemoryRouter>
      </QueryClientProvider>,
    );
    const search = screen.getByRole('button', { name: 'Search — open the command palette' });
    const help = screen.getByRole('button', { name: 'Help — ask the assistant' });
    expect(search.parentElement).toBe(help.parentElement);
    expect(within(help).getByText('Help')).toBeInTheDocument();
  });
});
