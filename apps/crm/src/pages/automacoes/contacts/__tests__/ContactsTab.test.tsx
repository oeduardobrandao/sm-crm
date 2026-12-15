import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { mockList, mockCounts, mockClientes, mockExport } = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockCounts: vi.fn(),
  mockClientes: vi.fn(),
  mockExport: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
    i18n: { language: 'pt' },
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('../contactsCsv', () => ({ exportContactsCsv: mockExport }));
vi.mock('../../../../store', async () => {
  const actual = await vi.importActual<typeof import('../../../../store')>('../../../../store');
  return {
    ...actual,
    listInstagramContacts: mockList,
    getContactCounts: mockCounts,
    getClientes: mockClientes,
  };
});

import { ContactsTab } from '../ContactsTab';

const ROW = {
  id: 'c1',
  client_id: 14,
  commenter_username: 'ana',
  first_interaction_at: '2026-10-01T10:00:00Z',
  last_interaction_at: '2026-10-02T10:00:00Z',
  interactions_count: 2,
  reached: true,
  last_comment_text: 'quero',
  automation_id: 'a1',
  automation_name: 'Promo',
  automation_deleted: true,
  created_at: '2026-10-01T10:00:00Z',
};

function renderTab(url = '/automacoes?aba=contatos', showOrigin?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <ContactsTab showOrigin={showOrigin} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ContactsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientes.mockResolvedValue([{ id: 14, nome: 'ACME' }]);
    mockCounts.mockResolvedValue([
      {
        automation_id: 'a1',
        automation_name: 'Promo',
        client_id: 14,
        automation_deleted: true,
        reached_count: 1,
        total_count: 1,
      },
    ]);
  });

  it('lists contacts with link, client, removed automation and paging text', async () => {
    mockList.mockResolvedValue({ rows: [ROW], total: 1 });
    renderTab();
    const link = await screen.findByRole('link', { name: '@ana' });
    expect(link).toHaveAttribute('href', 'https://instagram.com/ana');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('ACME', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('contacts.removed:{"name":"Promo"}')).toBeInTheDocument();
    expect(screen.getByText('contacts.showing:{"from":1,"to":1,"total":1}')).toBeInTheDocument();
  });

  it('passes URL filters to the store (deep link)', async () => {
    mockList.mockResolvedValue({ rows: [], total: 0 });
    renderTab('/automacoes?aba=contatos&cliente=14&automacao=a1&todos=1');
    await waitFor(() =>
      expect(mockList).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: 14, automationId: 'a1', reachedOnly: false }),
        1,
      ),
    );
  });

  it('shows the none-yet empty state with no contacts at all, filtered state otherwise', async () => {
    mockCounts.mockResolvedValue([]);
    mockList.mockResolvedValue({ rows: [], total: 0 });
    renderTab();
    expect(await screen.findByText('contacts.emptyNone')).toBeInTheDocument();
  });

  it('shows the error state with retry', async () => {
    mockList.mockRejectedValue(new Error('boom'));
    renderTab();
    expect(await screen.findByText('contacts.loadError')).toBeInTheDocument();
  });

  it('exports with the active filters', async () => {
    mockList.mockResolvedValue({ rows: [ROW], total: 1 });
    mockExport.mockResolvedValue(1);
    renderTab('/automacoes?aba=contatos&cliente=14');
    await screen.findByRole('link', { name: '@ana' });
    fireEvent.click(screen.getByRole('button', { name: 'contacts.export' }));
    await waitFor(() =>
      expect(mockExport).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: 14 }),
        expect.any(Map),
        'ACME',
      ),
    );
  });

  describe('sem o gatilho de story visível (flag desligada)', () => {
    it('não tem coluna, filtro nem selo de origem, e o texto é o de comentário', async () => {
      mockList.mockResolvedValue({
        rows: [{ ...ROW, origins: ['comment', 'story_reply'] }],
        total: 1,
      });
      renderTab();
      await screen.findByRole('link', { name: '@ana' });
      expect(screen.queryByRole('columnheader', { name: 'contacts.col.origin' })).toBeNull();
      expect(screen.queryByRole('combobox', { name: 'contacts.filterOrigin' })).toBeNull();
      expect(screen.queryByText(/^trigger\./)).toBeNull();
      expect(
        screen.getByRole('columnheader', { name: 'contacts.col.comment' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: 'contacts.col.message' })).toBeNull();
      expect(screen.getByText('contacts.intro')).toBeInTheDocument();
      expect(screen.queryByText('contacts.introStory')).toBeNull();
    });

    it('ignora ?origem= da URL: a lista e o vazio são os de sem filtro', async () => {
      mockCounts.mockResolvedValue([]);
      mockList.mockResolvedValue({ rows: [], total: 0 });
      renderTab('/automacoes?aba=contatos&origem=story_reply');
      expect(await screen.findByText('contacts.emptyNone')).toBeInTheDocument();
      expect(mockList).toHaveBeenCalled();
      for (const [filters] of mockList.mock.calls) expect(filters).not.toHaveProperty('origin');
    });

    it('exporta com os três argumentos de antes', async () => {
      mockList.mockResolvedValue({ rows: [ROW], total: 1 });
      mockExport.mockResolvedValue(1);
      renderTab();
      await screen.findByRole('link', { name: '@ana' });
      fireEvent.click(screen.getByRole('button', { name: 'contacts.export' }));
      await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1));
      expect(mockExport.mock.calls[0]).toHaveLength(3);
    });
  });

  describe('com o gatilho de story visível (showOrigin)', () => {
    it('mostra a origem de cada contato; linha sem origins conta como comentário', async () => {
      mockList.mockResolvedValue({
        rows: [
          ROW,
          { ...ROW, id: 'c2', commenter_username: 'bia', origins: ['story_reply'] },
          { ...ROW, id: 'c3', commenter_username: 'caio', origins: ['comment', 'story_reply'] },
        ],
        total: 3,
      });
      renderTab(undefined, true);
      const origins = async (user: string) => {
        const row = (await screen.findByRole('link', { name: user })).closest('tr') as HTMLElement;
        return within(row)
          .queryAllByText(/^trigger\./)
          .map((el) => el.textContent);
      };
      expect(await origins('@ana')).toEqual(['trigger.comment']);
      expect(await origins('@bia')).toEqual(['trigger.storyReply']);
      expect(await origins('@caio')).toEqual(['trigger.comment', 'trigger.storyReply']);
      expect(screen.getByRole('columnheader', { name: 'contacts.col.origin' })).toBeInTheDocument();
    });

    it('filtra por origem a partir da URL, e o vazio é o de filtro', async () => {
      mockList.mockResolvedValue({ rows: [], total: 0 });
      renderTab('/automacoes?aba=contatos&origem=story_reply', true);
      await waitFor(() =>
        expect(mockList).toHaveBeenCalledWith(
          expect.objectContaining({ origin: 'story_reply' }),
          1,
        ),
      );
      expect(screen.getByRole('combobox', { name: 'contacts.filterOrigin' })).toHaveTextContent(
        'trigger.storyReply',
      );
      expect(await screen.findByText('contacts.emptyFiltered')).toBeInTheDocument();
    });

    it('troca os textos pelos de comentário ou story', async () => {
      mockList.mockResolvedValue({ rows: [ROW], total: 1 });
      renderTab(undefined, true);
      await screen.findByRole('link', { name: '@ana' });
      expect(screen.getByText('contacts.introStory')).toBeInTheDocument();
      expect(
        screen.getByRole('columnheader', { name: 'contacts.col.message' }),
      ).toBeInTheDocument();
    });

    it('o vazio sem nenhum contato fala de automação, não de palavra-chave', async () => {
      mockCounts.mockResolvedValue([]);
      mockList.mockResolvedValue({ rows: [], total: 0 });
      renderTab(undefined, true);
      expect(await screen.findByText('contacts.emptyNoneStory')).toBeInTheDocument();
    });

    it('exporta com a coluna de origem', async () => {
      mockList.mockResolvedValue({ rows: [ROW], total: 1 });
      mockExport.mockResolvedValue(1);
      renderTab(undefined, true);
      await screen.findByRole('link', { name: '@ana' });
      fireEvent.click(screen.getByRole('button', { name: 'contacts.export' }));
      await waitFor(() =>
        expect(mockExport).toHaveBeenCalledWith(expect.any(Object), expect.any(Map), null, {
          withOrigin: true,
        }),
      );
    });
  });
});
