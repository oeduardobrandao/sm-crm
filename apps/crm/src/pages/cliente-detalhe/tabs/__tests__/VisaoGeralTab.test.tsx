import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, Outlet } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Desktop layout; the phone layout has its own tests (jsdom's matchMedia is false).
const { desktop } = vi.hoisted(() => ({ desktop: { value: true } }));
vi.mock('@/hooks/useIsDesktop', () => ({ useIsDesktop: () => desktop.value }));

vi.mock('@/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/store')>()),
  getClienteLinks: vi.fn(),
  getClienteDatas: vi.fn(),
  getClienteEnderecos: vi.fn(),
}));

// The Rewind card's list call (fails closed: no card), so the tab never reaches the network.
vi.mock('@/store/rewind', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/store/rewind')>()),
  listRewinds: vi.fn().mockRejectedValue(new Error('rewind_disabled')),
}));

import { getClienteLinks, getClienteDatas, getClienteEnderecos, type Cliente } from '@/store';
import type { ClienteDetalheOutletContext } from '../../clienteTabs.model';
import VisaoGeralTab from '../VisaoGeralTab';

const mockedGetLinks = vi.mocked(getClienteLinks);
const mockedGetDatas = vi.mocked(getClienteDatas);
const mockedGetEnderecos = vi.mocked(getClienteEnderecos);

const CLIENTE: Cliente = {
  id: 42,
  nome: 'Aurora Estética',
  sigla: 'AE',
  cor: '#ffbf30',
  plano: 'Plano Ouro',
  email: 'contato@aurora.com.br',
  telefone: '(85) 99999-0000',
  status: 'ativo',
  valor_mensal: 1500,
  data_pagamento: 10,
  dia_entrega: 5,
  especialidade: 'Dermatologia',
  data_aniversario: '03-15',
  notion_page_url: 'https://notion.so/aurora',
};

function OutletContextProvider({ cliente }: { cliente: Cliente }) {
  return (
    <Outlet context={{ clienteId: cliente.id!, cliente } satisfies ClienteDetalheOutletContext} />
  );
}

function renderTab(cliente: Cliente = CLIENTE) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<OutletContextProvider cliente={cliente} />}>
            <Route path="/" element={<VisaoGeralTab />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...utils, queryClient };
}

describe('VisaoGeralTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetLinks.mockResolvedValue([]);
    mockedGetDatas.mockResolvedValue([]);
    mockedGetEnderecos.mockResolvedValue([]);
  });

  it('renders the cadastral info fields from the outlet-context cliente', async () => {
    renderTab();
    expect(await screen.findByText('contato@aurora.com.br')).toBeInTheDocument();
    expect(screen.getByText('(85) 99999-0000')).toBeInTheDocument();
    expect(screen.getByText('Dia 10')).toBeInTheDocument();
    expect(screen.getByText('Dia 5')).toBeInTheDocument();
    expect(screen.getByText('Dermatologia')).toBeInTheDocument();
    expect(screen.getByText('15 de Março')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir no Notion' })).toHaveAttribute(
      'href',
      'https://notion.so/aurora',
    );
  });

  it('renders em-dash placeholders when optional cadastral fields are unset', async () => {
    renderTab({
      ...CLIENTE,
      data_pagamento: undefined,
      dia_entrega: undefined,
      especialidade: undefined,
      data_aniversario: undefined,
      notion_page_url: undefined,
      email: '',
      telefone: '',
    });
    await waitFor(() => expect(screen.getAllByText('—').length).toBeGreaterThan(0));
    expect(screen.queryByRole('link', { name: 'Abrir no Notion' })).not.toBeInTheDocument();
  });

  it('renders the links, important-dates and addresses empty states', async () => {
    renderTab();
    expect(await screen.findByText('Nenhum link cadastrado')).toBeInTheDocument();
    expect(await screen.findByText('Nenhuma data importante cadastrada')).toBeInTheDocument();
    expect(screen.getByText('Nenhum endereço cadastrado')).toBeInTheDocument();
  });

  it('renders Links úteis after the info card and before Datas Importantes', async () => {
    const { container } = renderTab();
    await screen.findByText('Nenhum link cadastrado');
    await screen.findByText('Nenhuma data importante cadastrada');

    const [info, links, datas] = ['sec-info', 'sec-links', 'sec-datas'].map((id) => {
      const el = container.querySelector(`#${id}`);
      expect(el, `#${id} missing`).not.toBeNull();
      return el as Element;
    });
    expect(info.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(links.compareDocumentPosition(datas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('queries only clienteLinks, clienteDatas, clienteEnderecos and the Rewind list — nothing from Entregas, Instagram, Hub or Financeiro', async () => {
    const { queryClient } = renderTab();
    await screen.findByText('Nenhuma data importante cadastrada');
    await screen.findByText('Nenhum endereço cadastrado');

    await waitFor(() => {
      const keys = queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey[0]);
      // `rewind` is the Rewind card's list (one cached call shared by the whole app).
      expect(new Set(keys)).toEqual(
        new Set(['clienteLinks', 'clienteDatas', 'clienteEnderecos', 'rewind']),
      );
    });
  });
});

describe('VisaoGeralTab no celular', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    desktop.value = false;
    mockedGetLinks.mockResolvedValue([]);
    mockedGetDatas.mockResolvedValue([
      { id: 7, cliente_id: 42, titulo: 'Aniversário da clínica', data: '2026-11-20' },
    ] as never);
    mockedGetEnderecos.mockResolvedValue([]);
  });
  afterEach(() => {
    desktop.value = true;
  });

  it('shows the info as value rows (Não informado when empty) and the three sections', async () => {
    renderTab({ ...CLIENTE, telefone: '' });
    expect(await screen.findByText('contato@aurora.com.br')).toBeInTheDocument();
    expect(screen.getByText('Não informado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Notion/ })).toHaveAttribute(
      'href',
      'https://notion.so/aurora',
    );
    for (const label of ['Adicionar link', 'Nova Data Importante', 'Novo Endereço']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(await screen.findByText('Aniversário da clínica')).toBeInTheDocument();
  });
});
