import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../ui/scroller', () => ({
  getScrollY: vi.fn(() => 0),
  scrollToY: vi.fn(),
  scrollToBottom: vi.fn(),
  scrollHeight: vi.fn(() => 1000),
  viewportHeight: vi.fn(() => 768),
}));
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchMensagens: vi.fn(),
    sendHubMensagem: vi.fn(),
    markMensagensSeen: vi.fn(),
    submitApproval: vi.fn(),
    fetchMensagensUnread: vi.fn(),
  };
});

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import {
  fetchMensagens,
  fetchMensagensUnread,
  markMensagensSeen,
  sendHubMensagem,
  submitApproval,
} from '../../../api';
import { getScrollY, scrollHeight, scrollToBottom, scrollToY } from '../../ui/scroller';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap, MensagemFeedItem } from '../../../types';
import { MensagensAppPage } from '../MensagensAppPage';

const mFetch = vi.mocked(fetchMensagens);
const mUnread = vi.mocked(fetchMensagensUnread);
const mSeen = vi.mocked(markMensagensSeen);
const mSend = vi.mocked(sendHubMensagem);
const mSubmit = vi.mocked(submitApproval);
const mToast = vi.mocked(toast);
const mScrollY = vi.mocked(getScrollY);
const mScrollH = vi.mocked(scrollHeight);
const mToBottom = vi.mocked(scrollToBottom);
const mToY = vi.mocked(scrollToY);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

/** Local-time instants (never `Z` strings), so day grouping holds in any TZ. */
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 10, day, hour, minute).toISOString();
const NOW = new Date(2026, 10, 30, 15);

function row(id: number, over: Partial<MensagemFeedItem> = {}): MensagemFeedItem {
  return {
    source: 'mensagem',
    item_id: id,
    cliente_id: 1,
    cliente_nome: 'Clínica Vida',
    post_id: null,
    workflow_id: null,
    post_titulo: null,
    action: null,
    content: `m${id}`,
    is_workspace_user: false,
    author_user_id: null,
    author_name: null,
    author_avatar_url: null,
    created_at: at(30, 8, id % 60),
    ...over,
  };
}

const ITEMS: MensagemFeedItem[] = [
  row(1, {
    is_workspace_user: true,
    author_name: 'Ana',
    content: 'Olá da equipe',
    created_at: at(20, 10),
  }),
  row(2, { is_workspace_user: true, content: 'Sem nome', created_at: at(29, 9) }),
  row(3, { content: 'Minha mensagem', is_mine: true, created_at: at(30, 9) }),
  row(4, {
    content: 'Da Carla',
    client_person_name: 'Carla',
    is_mine: false,
    created_at: at(30, 10),
  }),
  row(5, {
    source: 'post_feedback',
    action: 'aprovado',
    content: null,
    post_id: 7,
    post_titulo: 'Post de julho',
    created_at: at(30, 11),
  }),
  row(6, {
    source: 'post_feedback',
    action: 'correcao',
    content: 'Ajustar o CTA',
    post_id: 7,
    post_titulo: 'Post de julho',
    is_workspace_user: true,
    author_name: 'Ana',
    created_at: at(30, 12),
  }),
];

function ChromeProbe() {
  const chrome = useAppChromeState();
  return <div data-testid="chrome" data-hide-tabs={String(!!chrome.hideTabBar)} />;
}

function Probe({ name }: { name: string }) {
  const loc = useLocation();
  return (
    <div data-testid={`probe-${name}`}>
      {name} {loc.pathname}
    </div>
  );
}

function renderPage(opts: { featureMensagens?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      feature_mensagens: opts.featureMensagens ?? true,
    } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: { kind: 'client' as const },
    readOnly: false,
  };
  const view = render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <ChromeProbe />
          <MemoryRouter initialEntries={[`${BASE}/mensagens`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route index element={<Probe name="home" />} />
                <Route path="mensagens" element={<MensagensAppPage />} />
                <Route path="postagens/:postId" element={<Probe name="post" />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

const field = () => screen.getByRole('textbox', { name: 'Mensagem' });
const sendBtn = () => screen.getByRole('button', { name: 'Enviar' });
const rowOf = (text: string) => screen.getByText(text).closest('.hub-app-chat__row') as HTMLElement;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('MensagensAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    unsaved.mockReset();
    mFetch.mockReset().mockResolvedValue({ items: ITEMS, unread: 0 });
    mUnread.mockReset().mockResolvedValue({ unread: 0 });
    mSeen.mockReset().mockResolvedValue({ ok: true });
    mSend.mockReset().mockResolvedValue({ ok: true });
    mSubmit.mockReset().mockResolvedValue({} as never);
    mToast.mockReset();
    mToast.success.mockReset();
    mToast.error.mockReset();
    mScrollY.mockReset().mockReturnValue(0);
    mScrollH.mockReset().mockReturnValue(1000);
    mToBottom.mockReset();
    mToY.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('goes to the Hub home without calling any API when Mensagens is off', async () => {
    renderPage({ featureMensagens: false });
    expect(await screen.findByTestId('probe-home')).toHaveTextContent(BASE);
    expect(mFetch).not.toHaveBeenCalled();
    expect(mUnread).not.toHaveBeenCalled();
    expect(mSeen).not.toHaveBeenCalled();
  });

  it('hides the tab bar', async () => {
    renderPage();
    await screen.findByText('Olá da equipe');
    expect(screen.getByTestId('chrome')).toHaveAttribute('data-hide-tabs', 'true');
  });

  it('names agency authors and other people, never the viewer', async () => {
    renderPage();
    await screen.findByText('Olá da equipe');
    expect(within(rowOf('Olá da equipe')).getByText('Ana')).toBeInTheDocument();
    expect(within(rowOf('Sem nome')).getByText('Equipe')).toBeInTheDocument();
    expect(within(rowOf('Da Carla')).getByText('Carla')).toBeInTheDocument();
    const mine = rowOf('Minha mensagem');
    expect(mine.querySelector('.hub-app-chat__author')).toBeNull();
    expect(mine).toHaveClass('hub-app-chat__row--mine');
    expect(rowOf('Da Carla')).toHaveClass('hub-app-chat__row--mine');
    expect(rowOf('Olá da equipe')).not.toHaveClass('hub-app-chat__row--mine');
  });

  it('separates days as Hoje, Ontem and the date, from the device clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    renderPage();
    await screen.findByText('Olá da equipe');
    const days = Array.from(document.querySelectorAll('.hub-app-chat__day')).map(
      (el) => el.textContent,
    );
    expect(days).toEqual(['20 de novembro', 'Ontem', 'Hoje']);
  });

  it('renders an event row with its label and a chip to the post', async () => {
    renderPage();
    const label = await screen.findByText('Você aprovou o post');
    const event = label.closest('.hub-app-chat__event') as HTMLElement;
    const chip = within(event).getByRole('link', { name: /Post de julho/ });
    expect(chip).toHaveAttribute('href', `${BASE}/postagens/7`);
    fireEvent.click(chip);
    expect(await screen.findByTestId('probe-post')).toHaveTextContent(`${BASE}/postagens/7`);
  });

  it('renders the post chip with its suffix and a reply action on a bubble with a post', async () => {
    renderPage();
    await screen.findByText('Ajustar o CTA');
    const bubbleRow = rowOf('Ajustar o CTA');
    const chip = within(bubbleRow).getByRole('link', { name: 'Post de julho · correção' });
    expect(chip).toHaveAttribute('href', `${BASE}/postagens/7`);
    expect(within(bubbleRow).getByRole('button', { name: 'Responder' })).toBeInTheDocument();
    // A bubble without a post has no reply.
    expect(within(rowOf('Olá da equipe')).queryByRole('button', { name: 'Responder' })).toBeNull();
  });

  it('replies about a post through submitApproval and clears the field and the target', async () => {
    renderPage();
    await screen.findByText('Ajustar o CTA');
    fireEvent.click(within(rowOf('Ajustar o CTA')).getByRole('button', { name: 'Responder' }));
    const composer = document.querySelector('.hub-app-composer') as HTMLElement;
    expect(within(composer).getByText(/Respondendo sobre:/)).toBeInTheDocument();
    expect(within(composer).getByText('Post de julho')).toBeInTheDocument();

    fireEvent.change(field(), { target: { value: '  Pode sim  ' } });
    fireEvent.click(sendBtn());
    await waitFor(() => expect(mSubmit).toHaveBeenCalledWith(TOKEN, 7, 'mensagem', 'Pode sim'));
    expect(mSend).not.toHaveBeenCalled();
    await waitFor(() => expect(field()).toHaveValue(''));
    expect(within(composer).queryByText(/Respondendo sobre:/)).toBeNull();
  });

  it('cancels the reply target', async () => {
    renderPage();
    await screen.findByText('Ajustar o CTA');
    fireEvent.click(within(rowOf('Ajustar o CTA')).getByRole('button', { name: 'Responder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar resposta' }));
    expect(screen.queryByText(/Respondendo sobre:/)).toBeNull();
  });

  it('sends a plain message without a reply target and scrolls to the bottom', async () => {
    renderPage();
    await screen.findByText('Olá da equipe');
    mToBottom.mockClear();
    fireEvent.change(field(), { target: { value: 'Oi' } });
    fireEvent.click(sendBtn());
    await waitFor(() => expect(mSend).toHaveBeenCalledWith(TOKEN, 'Oi'));
    expect(mSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(field()).toHaveValue(''));
    expect(mToBottom).toHaveBeenCalled();
  });

  it('keeps the draft and the reply target on a failed send, with a toast and an inline alert', async () => {
    mSubmit.mockRejectedValue(new Error('429'));
    renderPage();
    await screen.findByText('Ajustar o CTA');
    fireEvent.click(within(rowOf('Ajustar o CTA')).getByRole('button', { name: 'Responder' }));
    fireEvent.change(field(), { target: { value: 'Pode sim' } });
    fireEvent.click(sendBtn());

    const msg = 'Não foi possível enviar a mensagem. Tente de novo.';
    await waitFor(() => expect(mToast.error).toHaveBeenCalledWith(msg));
    const composer = document.querySelector('.hub-app-composer') as HTMLElement;
    expect(within(composer).getByRole('alert')).toHaveTextContent(msg);
    expect(field()).toHaveValue('Pode sim');
    expect(within(composer).getByText(/Respondendo sobre:/)).toBeInTheDocument();
    await waitFor(() => expect(sendBtn()).toBeEnabled());
    expect(unsaved).toHaveBeenLastCalledWith(true);
  });

  it('sends once on a double submit', async () => {
    const pending = deferred<{ ok: boolean }>();
    mSend.mockReturnValue(pending.promise);
    renderPage();
    await screen.findByText('Olá da equipe');
    fireEvent.change(field(), { target: { value: 'Oi' } });
    const form = document.querySelector('.hub-app-composer') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => pending.resolve({ ok: true }));
    expect(mSend).toHaveBeenCalledTimes(1);
  });

  it('keeps a reply target picked while the send was in flight', async () => {
    const pending = deferred<unknown>();
    mSubmit.mockReturnValue(pending.promise as never);
    renderPage();
    await screen.findByText('Ajustar o CTA');
    const reply = () =>
      fireEvent.click(within(rowOf('Ajustar o CTA')).getByRole('button', { name: 'Responder' }));
    reply();
    fireEvent.change(field(), { target: { value: 'Pode sim' } });
    fireEvent.click(sendBtn());
    await waitFor(() => expect(mSubmit).toHaveBeenCalledTimes(1));
    reply();
    await act(async () => pending.resolve({}));
    await waitFor(() => expect(field()).toHaveValue(''));
    expect(screen.getByText(/Respondendo sobre:/)).toBeInTheDocument();
  });

  it('does not force a later scroll after a send whose refetch failed', async () => {
    mFetch.mockReset();
    mFetch.mockResolvedValueOnce({ items: ITEMS, unread: 0 });
    mFetch.mockRejectedValueOnce(new Error('refetch'));
    const { client } = renderPage();
    await screen.findByText('Olá da equipe');
    fireEvent.change(field(), { target: { value: 'Oi' } });
    fireEvent.click(sendBtn());
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(field()).toHaveValue(''));
    // The failed refetch keeps the conversation on screen.
    expect(screen.getByText('Olá da equipe')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível carregar as mensagens.')).toBeNull();
    mToBottom.mockClear();

    // Later, a new message while reading far above: not pulled down.
    mScrollY.mockReturnValue(0);
    mFetch.mockResolvedValueOnce({
      items: [...ITEMS, row(9, { content: 'Depois', created_at: at(30, 14) })],
      unread: 0,
    });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['hub-mensagens', TOKEN] });
    });
    await screen.findByText('Depois');
    expect(mToBottom).not.toHaveBeenCalled();
  });

  it('disables send for blank text and while sending, and Enter does not send', async () => {
    const pending = deferred<{ ok: boolean }>();
    mSend.mockReturnValue(pending.promise);
    renderPage();
    await screen.findByText('Olá da equipe');
    expect(sendBtn()).toBeDisabled();
    fireEvent.change(field(), { target: { value: '   ' } });
    expect(sendBtn()).toBeDisabled();

    fireEvent.change(field(), { target: { value: 'Linha 1' } });
    expect(sendBtn()).toBeEnabled();
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(mSend).not.toHaveBeenCalled();

    fireEvent.click(sendBtn());
    await waitFor(() => expect(sendBtn()).toBeDisabled());
    expect(unsaved).toHaveBeenLastCalledWith(true);
    await act(async () => pending.resolve({ ok: true }));
    await waitFor(() => expect(field()).toHaveValue(''));
  });

  it('holds unsaved work while there is text and lets go when empty', async () => {
    renderPage();
    await screen.findByText('Olá da equipe');
    expect(unsaved).toHaveBeenLastCalledWith(false);
    fireEvent.change(field(), { target: { value: 'rascunho' } });
    expect(unsaved).toHaveBeenLastCalledWith(true);
    fireEvent.change(field(), { target: { value: '' } });
    expect(unsaved).toHaveBeenLastCalledWith(false);
  });

  it('offers older messages only with a next page, and keeps the reading position', async () => {
    const page1 = Array.from({ length: 50 }, (_, i) =>
      row(100 + i, { content: `nova ${i}`, created_at: at(30, 12, i) }),
    );
    const older = deferred<{ items: MensagemFeedItem[]; unread: number }>();
    mFetch.mockReset();
    mFetch.mockResolvedValueOnce({ items: page1, unread: 0 });
    mFetch.mockReturnValueOnce(older.promise);
    renderPage();
    await screen.findByText('nova 0');
    const btn = screen.getByRole('button', { name: 'Carregar mensagens anteriores' });

    mScrollY.mockReturnValue(40);
    mScrollH.mockReturnValue(1000);
    fireEvent.click(btn);
    await waitFor(() => expect(mFetch).toHaveBeenCalledTimes(2));
    expect(mFetch.mock.calls[1][1]).toEqual(
      expect.objectContaining({ beforeSource: 'mensagem', beforeItemId: expect.any(Number) }),
    );
    mScrollH.mockReturnValue(1600);
    mToBottom.mockClear();
    await act(async () =>
      older.resolve({
        items: [row(1, { content: 'antiga', created_at: at(29, 8) })],
        unread: 0,
      }),
    );
    await screen.findByText('antiga');
    expect(mToY).toHaveBeenLastCalledWith(640);
    expect(mToBottom).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Carregar mensagens anteriores' })).toBeNull();
  });

  it('has no older-messages button with a short page', async () => {
    renderPage();
    await screen.findByText('Olá da equipe');
    expect(screen.queryByRole('button', { name: 'Carregar mensagens anteriores' })).toBeNull();
  });

  it('lands at the bottom on first load', async () => {
    renderPage();
    await screen.findByText('Olá da equipe');
    expect(mToBottom).toHaveBeenCalledTimes(1);
  });

  it('follows a new message on a full page when near the bottom, not when reading above', async () => {
    const full = (from: number) =>
      Array.from({ length: 50 }, (_, i) =>
        row(from + i, { content: `n${from + i}`, created_at: at(30, 10, from + i - 100) }),
      );
    mFetch.mockReset().mockResolvedValueOnce({ items: full(100), unread: 0 });
    const { client } = renderPage();
    await screen.findByText('n100');
    mToBottom.mockClear();

    // Reading far above: 1000 - (0 + 768) > 120.
    mScrollY.mockReturnValue(0);
    mFetch.mockResolvedValueOnce({ items: full(101), unread: 0 });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['hub-mensagens', TOKEN] });
    });
    await screen.findByText('n150');
    expect(mToBottom).not.toHaveBeenCalled();

    // Near the bottom: 1000 - (200 + 768) <= 120. Same count, shifted window.
    mScrollY.mockReturnValue(200);
    mFetch.mockResolvedValueOnce({ items: full(102), unread: 0 });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['hub-mensagens', TOKEN] });
    });
    await screen.findByText('n151');
    expect(mToBottom).toHaveBeenCalledTimes(1);
  });

  it('shows the loading state', async () => {
    mFetch.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findByText('Carregando…')).toBeInTheDocument();
  });

  it('shows the error state with a retry', async () => {
    mFetch.mockReset().mockRejectedValueOnce(new Error('x'));
    mFetch.mockResolvedValueOnce({ items: ITEMS, unread: 0 });
    renderPage();
    expect(await screen.findByText('Não foi possível carregar as mensagens.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Olá da equipe')).toBeInTheDocument();
    expect(mFetch).toHaveBeenCalledTimes(2);
  });

  it('shows the empty state, with the composer', async () => {
    mFetch.mockResolvedValue({ items: [], unread: 0 });
    renderPage();
    expect(
      await screen.findByText('Nenhuma mensagem ainda. Envie a primeira!'),
    ).toBeInTheDocument();
    expect(field()).toBeInTheDocument();
  });

  it('marks seen once on open and again when the unread count rises while open', async () => {
    mUnread.mockResolvedValue({ unread: 3 });
    const { client } = renderPage();
    await screen.findByText('Olá da equipe');
    await waitFor(() => expect(mSeen).toHaveBeenCalledTimes(1));
    // The first loaded count (3) is the baseline: no rise, no second mark.
    await waitFor(() =>
      expect(client.getQueryData(['hub-mensagens-count', TOKEN])).toEqual({ unread: 3 }),
    );
    await act(async () => {
      await client.refetchQueries({ queryKey: ['hub-mensagens-count', TOKEN] });
    });
    expect(mSeen).toHaveBeenCalledTimes(1);

    const spy = vi.spyOn(client, 'invalidateQueries');
    act(() => {
      client.setQueryData(['hub-mensagens-count', TOKEN], { unread: 4 });
    });
    await waitFor(() => expect(mSeen).toHaveBeenCalledTimes(2));
    expect(spy).toHaveBeenCalledWith({ queryKey: ['hub-mensagens', TOKEN] });
  });

  it('focuses the composer inside the Responder tap, so iOS opens the keyboard', async () => {
    renderPage();
    await screen.findByText('Ajustar o CTA');
    const reply = within(rowOf('Ajustar o CTA')).getByRole('button', { name: 'Responder' });
    let focusedInTap = false;
    // On document, so it runs after React's root listener for the same click: the focus
    // happened inside the tap, not in a later effect.
    const probe = () => {
      focusedInTap = document.activeElement === field();
    };
    document.addEventListener('click', probe);
    fireEvent.click(reply);
    document.removeEventListener('click', probe);
    expect(focusedInTap).toBe(true);
    expect(field()).toHaveFocus();
  });

  describe('when the composer changes height', () => {
    let barHeight = 0;
    let observers: Array<() => void> = [];
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    beforeEach(() => {
      barHeight = 0;
      observers = [];
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
        configurable: true,
        get(this: HTMLElement) {
          return this.classList.contains('hub-app-composer') ? barHeight : 0;
        },
      });
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: () => void) {
            observers.push(cb);
          }
          observe() {}
          disconnect() {}
        },
      );
    });
    afterEach(() => {
      if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
      vi.unstubAllGlobals();
    });
    const resize = (h: number) =>
      act(() => {
        barHeight = h;
        observers.forEach((cb) => cb());
      });

    it('keeps a reader at the end at the end, and leaves one reading above alone', async () => {
      renderPage();
      await screen.findByText('Olá da equipe');
      mToBottom.mockClear();

      // At the end before the growth: (1000 - 24) - (200 + 768) <= 120.
      mScrollY.mockReturnValue(200);
      resize(80);
      expect(mToBottom).toHaveBeenCalledTimes(1);

      // Reading above: (1000 - 20) - (0 + 768) > 120.
      mScrollY.mockReturnValue(0);
      resize(100);
      expect(mToBottom).toHaveBeenCalledTimes(1);
    });

    it('a first measure after the landing pulls the view to the real end', async () => {
      renderPage();
      await screen.findByText('Olá da equipe');
      expect(mToBottom).toHaveBeenCalledTimes(1);
      mScrollY.mockReturnValue(232);
      resize(64);
      expect(mToBottom).toHaveBeenCalledTimes(2);
    });
  });
});
