import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchLinhasMock, submitMock, unsaved } = vi.hoisted(() => ({
  fetchLinhasMock: vi.fn(),
  submitMock: vi.fn(),
  unsaved: vi.fn(),
}));

vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return { ...actual, fetchLinhas: fetchLinhasMock, submitLinhaAcao: submitMock };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));

import { i18n } from '@mesaas/i18n';
import { toast } from 'sonner';
import ptHubLinha from '../../../../../../../packages/i18n/locales/pt/hubLinha.json';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { HubApiError } from '../../../../api';
import { HubContext } from '../../../../HubContext';
import { HUB_LINHAS_KEY } from '../../../../queries';
import type { HubLinha, HubLinhaItem } from '../../../../types';
import { LinhaSegment } from '../LinhaSegment';

let lastQc: QueryClient;

function item(id: string, over: Partial<HubLinhaItem> = {}): HubLinhaItem {
  return {
    id,
    data: '2026-11-03',
    tipo: 'feed',
    titulo: `Post ${id}`,
    direcao: `Direção ${id}\nsegunda linha`,
    valores: {},
    aprovacao: null,
    ...over,
  };
}

function linha(id: string, over: Partial<HubLinha> = {}): HubLinha {
  return {
    id,
    periodo: '2026-11-01',
    status: 'enviada',
    enviada_at: '2026-10-28T13:00:00.000Z',
    decidida_at: null,
    rodada: 1,
    titulo: null,
    itens: [item(`${id}-a`), item(`${id}-b`, { data: '2026-11-12', tipo: 'reels' })],
    colunas: [],
    respostas: [],
    ...over,
  };
}

function renderSegment(opts: { readOnly?: boolean } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastQc = qc;
  const value = {
    token: 'tok',
    workspace: 'ws',
    bootstrap: { workspace: { name: 'Agência Azul' } },
    readOnly: opts.readOnly === true,
  } as never;
  return render(
    <QueryClientProvider client={qc}>
      <HubContext.Provider value={value}>
        <MemoryRouter>
          <LinhaSegment />
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

const APPROVE = 'Aprovar linha editorial';

describe('LinhaSegment', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    // splitLinhas reads the clock: pin it inside the fixtures' month (November 2026).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));
    vi.clearAllMocks();
    submitMock.mockResolvedValue({ ok: true });
    fetchLinhasMock.mockResolvedValue({ linhas: [linha('l1')] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the header, one group per week and one row per item', async () => {
    renderSegment();
    expect(await screen.findByText('Linha editorial de novembro')).toBeInTheDocument();
    expect(screen.getByText(/2 posts planejados por Agência Azul/)).toBeInTheDocument();
    expect(screen.getByText(/Este é o plano do mês/)).toBeInTheDocument();
    const weeks = screen.getAllByRole('heading', { level: 3 });
    expect(weeks).toHaveLength(2);
    const first = screen.getByRole('list', { name: weeks[0].textContent ?? '' });
    expect(
      within(first).getByRole('button', { name: /^Abrir Post l1-a, Feed$/ }),
    ).toHaveTextContent('Feed · Direção l1-a');
    expect(
      screen.getByRole('button', { name: /^Abrir Post l1-b, Vídeo vertical$/ }),
    ).toHaveTextContent('Vídeo vertical');
  });

  it('opens the item sheet from its row', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: /^Abrir Post l1-a, Feed$/ }));
    expect(await screen.findByRole('dialog', { name: 'Post l1-a' })).toBeInTheDocument();
  });

  it('shows a decided linha of a past month only after tapping Anteriores', async () => {
    fetchLinhasMock.mockResolvedValue({
      linhas: [
        linha('l1'),
        linha('old', {
          periodo: '2020-01-01',
          status: 'aprovada',
          titulo: 'Linha antiga',
          decidida_at: '2020-01-05T12:00:00.000Z',
        }),
      ],
    });
    renderSegment();
    const toggle = await screen.findByRole('button', { name: /Anteriores/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('1');
    expect(screen.queryByText('Linha antiga')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText('Linha antiga')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('pins the decision bar when exactly one linha is enviada', async () => {
    renderSegment();
    await screen.findByRole('button', { name: APPROVE });
    expect(document.querySelector('.phone-bottom-bar')).not.toBeNull();
    expect(screen.getByText('0 de 2 aprovados')).toBeInTheDocument();
  });

  it('keeps two bars in flow with two enviada linhas', async () => {
    fetchLinhasMock.mockResolvedValue({
      linhas: [linha('l1'), linha('l2', { periodo: '2026-12-01' })],
    });
    renderSegment();
    await waitFor(() => expect(screen.getAllByRole('button', { name: APPROVE })).toHaveLength(2));
    expect(document.querySelector('.phone-bottom-bar')).toBeNull();
  });

  it('asks before approving with pending items and sends only after confirming', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: APPROVE }));
    expect(await screen.findByText('Aprovar a linha editorial?')).toBeInTheDocument();
    expect(submitMock).not.toHaveBeenCalled();
    const confirm = screen
      .getAllByRole('button', { name: APPROVE })
      .find((b) => b.closest('[role="dialog"]'));
    fireEvent.click(confirm!);
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', { linha_id: 'l1', acao: 'aprovado' }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Linha editorial aprovada.'));
  });

  it('approves straight away with nothing pending', async () => {
    fetchLinhasMock.mockResolvedValue({
      linhas: [
        linha('l1', {
          itens: [item('a', { aprovacao: 'aprovado' }), item('b', { aprovacao: 'aprovado' })],
        }),
      ],
    });
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: APPROVE }));
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', { linha_id: 'l1', acao: 'aprovado' }),
    );
  });

  it('shows only Enviar ajustes with an item in ajustes', async () => {
    fetchLinhasMock.mockResolvedValue({
      linhas: [linha('l1', { itens: [item('a', { aprovacao: 'ajustes' }), item('b')] })],
    });
    renderSegment();
    const send = await screen.findByRole('button', { name: 'Enviar ajustes' });
    expect(screen.queryByRole('button', { name: APPROVE })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir ajustes' })).not.toBeInTheDocument();
    expect(screen.getByText('0 de 2 aprovados · 1 com ajuste')).toBeInTheDocument();
    fireEvent.click(send);
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', { linha_id: 'l1', acao: 'ajustes' }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Ajustes enviados.'));
  });

  it('shows the itens_com_ajustes message on a 409 from a stale tab', async () => {
    fetchLinhasMock.mockResolvedValue({
      linhas: [
        linha('l1', {
          itens: [item('a', { aprovacao: 'aprovado' }), item('b', { aprovacao: 'aprovado' })],
        }),
      ],
    });
    submitMock.mockRejectedValue(new HubApiError('conflict', 409, 'itens_com_ajustes'));
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: APPROVE }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Um post tem pedido de ajuste. Atualize a página.',
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('Um post tem pedido de ajuste. Atualize a página.');
  });

  it('asks for a text before sending ajustes on the whole linha', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajustes' }));
    const box = await screen.findByRole('textbox', { name: 'O que precisa mudar' });
    unsaved.mockClear();
    fireEvent.change(box, { target: { value: ' mudar a ordem ' } });
    expect(unsaved).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido de ajustes' }));
    await waitFor(() =>
      expect(submitMock).toHaveBeenCalledWith('tok', {
        linha_id: 'l1',
        acao: 'ajustes',
        comentario: 'mudar a ordem',
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Ajustes enviados.'));
  });

  it('shows no bar and no actions for staff', async () => {
    renderSegment({ readOnly: true });
    expect(await screen.findByText('Linha editorial de novembro')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pedir ajustes' })).not.toBeInTheDocument();
    expect(document.querySelector('.phone-bottom-bar')).toBeNull();
    expect(document.querySelector('.hub-app-linha-bar-spacer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Abrir Post l1-a, Feed$/ }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comentar' })).not.toBeInTheDocument();
  });

  it('keeps an open sheet and its draft when a refetch drops the linha', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: /^Abrir Post l1-a, Feed$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Comentar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: 'rascunho' },
    });
    fetchLinhasMock.mockResolvedValue({ linhas: [] });
    unsaved.mockClear();
    await act(() => lastQc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, 'tok'] }));
    await waitFor(() => expect(fetchLinhasMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('textbox', { name: 'Seu comentário' })).toHaveValue('rascunho');
    expect(screen.queryByRole('button', { name: 'Salvar comentário' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: APPROVE })).not.toBeInTheDocument();
    expect(unsaved).toHaveBeenCalledWith(true);
  });

  it('lets a stale section go when its read-only sheet closes', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: /^Abrir Post l1-a, Feed$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Comentar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: 'rascunho' },
    });
    fetchLinhasMock.mockResolvedValue({ linhas: [] });
    await act(() => lastQc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, 'tok'] }));
    await waitFor(() => expect(fetchLinhasMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('textbox', { name: 'Seu comentário' })).toHaveValue('rascunho');
    unsaved.mockClear();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Abrir Post l1-a/ })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(unsaved).toHaveBeenLastCalledWith(false);
    expect(unsaved).not.toHaveBeenCalledWith(true);
  });

  it('keeps the ajustes sheet and its text, without send, when a refetch decides the linha', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajustes' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'O que precisa mudar' }), {
      target: { value: 'mudar a ordem' },
    });
    fetchLinhasMock.mockResolvedValue({
      linhas: [linha('l1', { status: 'aprovada', decidida_at: '2026-11-02T10:00:00.000Z' })],
    });
    await act(() => lastQc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, 'tok'] }));
    await waitFor(() => expect(screen.getByText(/Aprovada em/)).toBeInTheDocument());
    expect(screen.getByRole('textbox', { name: 'O que precisa mudar' })).toHaveValue(
      'mudar a ordem',
    );
    expect(
      screen.queryByRole('button', { name: 'Enviar pedido de ajustes' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the ajustes sheet and its text when a refetch drops the linha', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajustes' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'O que precisa mudar' }), {
      target: { value: 'mudar a ordem' },
    });
    fetchLinhasMock.mockResolvedValue({ linhas: [] });
    unsaved.mockClear();
    await act(() => lastQc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, 'tok'] }));
    await waitFor(() => expect(fetchLinhasMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('textbox', { name: 'O que precisa mudar' })).toHaveValue(
      'mudar a ordem',
    );
    expect(
      screen.queryByRole('button', { name: 'Enviar pedido de ajustes' }),
    ).not.toBeInTheDocument();
    expect(unsaved).toHaveBeenCalledWith(true);
  });

  it('closes the ajustes sheet when a row goes into ajuste', async () => {
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir ajustes' }));
    await screen.findByRole('textbox', { name: 'O que precisa mudar' });
    fetchLinhasMock.mockResolvedValue({
      linhas: [linha('l1', { itens: [item('a', { aprovacao: 'ajustes' }), item('b')] })],
    });
    await act(() => lastQc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, 'tok'] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Enviar ajustes' })).toBeInTheDocument();
  });

  it('puts the bar spacer at the end of the segment only when the bar is pinned', async () => {
    const { container, unmount } = renderSegment();
    await screen.findByRole('button', { name: APPROVE });
    const list = container.querySelector('.hub-app-approvals__list')!;
    expect(list.lastElementChild).toHaveClass('hub-app-linha-bar-spacer');
    expect(container.querySelectorAll('.hub-app-linha-bar-spacer')).toHaveLength(1);
    unmount();
    fetchLinhasMock.mockResolvedValue({
      linhas: [linha('l1'), linha('l2', { periodo: '2026-12-01' })],
    });
    const second = renderSegment();
    await waitFor(() => expect(screen.getAllByRole('button', { name: APPROVE })).toHaveLength(2));
    expect(second.container.querySelector('.hub-app-linha-bar-spacer')).toBeNull();
  });

  it('keeps the section and its draft when a decision moves the linha under a collapsed Anteriores', async () => {
    fetchLinhasMock.mockResolvedValue({ linhas: [linha('l1', { periodo: '2020-01-01' })] });
    renderSegment();
    fireEvent.click(await screen.findByRole('button', { name: /^Abrir Post l1-a, Feed$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Comentar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Seu comentário' }), {
      target: { value: 'rascunho' },
    });
    fetchLinhasMock.mockResolvedValue({
      linhas: [
        linha('l1', {
          periodo: '2020-01-01',
          status: 'aprovada',
          decidida_at: '2020-01-05T12:00:00.000Z',
        }),
      ],
    });
    await act(() => lastQc.invalidateQueries({ queryKey: [HUB_LINHAS_KEY, 'tok'] }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Anteriores/, hidden: true })).toHaveAttribute(
        'aria-expanded',
        'false',
      ),
    );
    expect(screen.getByRole('textbox', { name: 'Seu comentário' })).toHaveValue('rascunho');
    expect(screen.queryByRole('button', { name: 'Salvar comentário' })).not.toBeInTheDocument();
  });

  it('shows the load error and the empty text', async () => {
    fetchLinhasMock.mockRejectedValue(new Error('down'));
    const { unmount } = renderSegment();
    expect(
      await screen.findByText('Não foi possível carregar a linha editorial. Atualize a página.'),
    ).toBeInTheDocument();
    unmount();
    fetchLinhasMock.mockResolvedValue({ linhas: [] });
    renderSegment();
    expect(await screen.findByText('Nenhuma linha editorial para aprovar.')).toBeInTheDocument();
  });
});
