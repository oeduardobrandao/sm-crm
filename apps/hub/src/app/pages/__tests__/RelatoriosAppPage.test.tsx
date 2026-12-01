import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchReportList: vi.fn(), fetchReportPdfUrl: vi.fn() };
});

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchReportList, fetchReportPdfUrl, type HubReportListItem } from '../../../api';
import { HubContext } from '../../../HubContext';
import type { HubBootstrap } from '../../../types';
import { RelatoriosAppPage } from '../RelatoriosAppPage';

const mList = vi.mocked(fetchReportList);
const mPdf = vi.mocked(fetchReportPdfUrl);
const mToast = vi.mocked(toast);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const ITEMS: HubReportListItem[] = [
  {
    kind: 'doc',
    id: 'd1',
    title: 'Relatório de novembro',
    month: '2026-11',
    generated_at: '2026-11-20T12:00:00',
  },
  {
    kind: 'legacy',
    month: '2026-10',
    status: 'ready',
    generated_at: '2026-11-03T12:00:00',
    has_pdf: true,
    has_html: true,
  },
  {
    kind: 'legacy',
    month: '2026-09',
    status: 'ready',
    generated_at: null,
    has_pdf: true,
    has_html: false,
  },
  {
    kind: 'legacy',
    month: '2026-08',
    status: 'generating',
    generated_at: null,
    has_pdf: false,
    has_html: false,
  },
  {
    kind: 'doc',
    id: 'd0',
    title: 'Fechamento 2025',
    month: '2025-12',
    generated_at: '2026-01-05T12:00:00',
  },
];

function Probe({ name }: { name: string }) {
  const loc = useLocation();
  return (
    <div data-testid={`probe-${name}`} data-state={JSON.stringify(loc.state ?? null)}>
      {loc.pathname}
    </div>
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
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
  return render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <MemoryRouter initialEntries={[`${BASE}/relatorios`]}>
          <Routes>
            <Route path="/:workspace/hub/:token">
              <Route path="relatorios" element={<RelatoriosAppPage />} />
              <Route path="relatorios/doc/:docId" element={<Probe name="doc" />} />
              <Route path="relatorios/:month" element={<Probe name="legacy" />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('RelatoriosAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mList.mockReset().mockResolvedValue({ items: ITEMS });
    mPdf.mockReset();
    mToast.error.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it('groups the reports by year in the order the server sent them', async () => {
    renderPage();
    const groups = await screen.findAllByRole('heading', { level: 2 });
    expect(groups.map((g) => g.textContent)).toEqual(['2026', '2025']);
    const first = screen.getByRole('list', { name: '2026' });
    const labels = within(first)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.phone-cell__label')?.textContent);
    expect(labels).toEqual([
      'Relatório de novembro',
      'Outubro de 2026',
      'Setembro de 2026',
      'Agosto de 2026',
    ]);
    expect(
      within(screen.getByRole('list', { name: '2025' })).getByText('Fechamento 2025'),
    ).toBeInTheDocument();
  });

  it('opens a block report from its cell, with the month as subtitle', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: /Relatório de novembro/ });
    expect(link).toHaveTextContent('Novembro de 2026');
    fireEvent.click(link);
    expect(screen.getByTestId('probe-doc')).toHaveTextContent(`${BASE}/relatorios/doc/d1`);
  });

  it('opens a ready legacy report with HTML in the viewer', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: /Outubro de 2026/ });
    expect(link).toHaveTextContent('Gerado em 03/11/2026');
    expect(link).toHaveTextContent('Pronto');
    fireEvent.click(link);
    expect(screen.getByTestId('probe-legacy')).toHaveTextContent(`${BASE}/relatorios/2026-10`);
    // The viewer learns from the list whether there is a PDF.
    expect(screen.getByTestId('probe-legacy')).toHaveAttribute('data-state', '{"has_pdf":true}');
  });

  it('downloads the PDF of a PDF-only report on tap', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mPdf.mockResolvedValue({ url: 'https://cdn.example/r.pdf' });
    renderPage();
    const btn = await screen.findByRole('button', { name: /Setembro de 2026/ });
    expect(btn).toHaveTextContent('Pronto');
    expect(btn.querySelector('.phone-cell__chevron')).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(mPdf).toHaveBeenCalledWith(TOKEN, '2026-09'));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(mToast.error).not.toHaveBeenCalled();
  });

  it('toasts when the PDF download fails', async () => {
    mPdf.mockRejectedValue(new Error('boom'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Setembro de 2026/ }));
    await waitFor(() =>
      expect(mToast.error).toHaveBeenCalledWith('Não foi possível baixar o PDF. Tente de novo.'),
    );
  });

  it('shows a report still being prepared as a plain row', async () => {
    renderPage();
    const label = await screen.findByText('Agosto de 2026');
    const row = label.closest('.phone-cell__main') as HTMLElement;
    expect(row.tagName).toBe('DIV');
    expect(row).toHaveTextContent('Em preparação');
    expect(screen.queryByRole('link', { name: /Agosto/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Agosto/ })).toBeNull();
  });

  it('says so when there are no reports', async () => {
    mList.mockResolvedValue({ items: [] });
    renderPage();
    expect(await screen.findByText('Nenhum relatório disponível ainda.')).toBeInTheDocument();
  });

  it('shows the error as a cell that retries', async () => {
    mList.mockRejectedValueOnce(new Error('down'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Erro ao carregar relatórios/ });
    expect(retry).toHaveTextContent('Tentar novamente');
    fireEvent.click(retry);
    expect(await screen.findByText('Relatório de novembro')).toBeInTheDocument();
    expect(mList).toHaveBeenCalledTimes(2);
  });
});
