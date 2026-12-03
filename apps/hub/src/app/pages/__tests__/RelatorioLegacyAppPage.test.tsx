import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchReportHtml: vi.fn(), fetchReportPdfUrl: vi.fn() };
});

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchReportHtml, fetchReportPdfUrl } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap } from '../../../types';
import { RelatorioLegacyAppPage } from '../RelatorioLegacyAppPage';

const mHtml = vi.mocked(fetchReportHtml);
const mPdf = vi.mocked(fetchReportPdfUrl);
const mToast = vi.mocked(toast);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';
const HTML = '<html><body><h1>Outubro</h1></body></html>';

function ChromeProbe() {
  const chrome = useAppChromeState();
  return (
    <div
      data-testid="chrome"
      data-title={chrome.title ?? ''}
      data-hide-tabs={String(!!chrome.hideTabBar)}
    >
      {chrome.trailing}
    </div>
  );
}

function Probe() {
  const loc = useLocation();
  return <div data-testid="probe-list">{loc.pathname}</div>;
}

function renderPage(month = '2026-10', state?: unknown) {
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
        <AppChromeProvider>
          <MemoryRouter initialEntries={[{ pathname: `${BASE}/relatorios/${month}`, state }]}>
            <ChromeProbe />
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="relatorios" element={<Probe />} />
                <Route path="relatorios/:month" element={<RelatorioLegacyAppPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('RelatorioLegacyAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mHtml.mockReset().mockResolvedValue(HTML);
    mPdf.mockReset();
    mToast.error.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it('titles the nav bar with the month and hides the tab bar', async () => {
    renderPage();
    await screen.findByTitle('Relatório Outubro de 2026');
    const chrome = screen.getByTestId('chrome');
    expect(chrome).toHaveAttribute('data-title', 'Outubro de 2026');
    expect(chrome).toHaveAttribute('data-hide-tabs', 'true');
  });

  it('renders the report HTML in a sandboxed iframe', async () => {
    renderPage();
    const frame = await screen.findByTitle('Relatório Outubro de 2026');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('srcdoc', HTML);
    expect(frame).toHaveClass('hub-app-report-frame');
    expect(frame.closest('.hub-app-report-sheet')).not.toBeNull();
    expect(mHtml).toHaveBeenCalledWith(TOKEN, '2026-10');
  });

  it('downloads the PDF from the nav bar button', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mPdf.mockResolvedValue({ url: 'https://cdn.example/r.pdf' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Baixar PDF' }));
    await waitFor(() => expect(mPdf).toHaveBeenCalledWith(TOKEN, '2026-10'));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(mToast.error).not.toHaveBeenCalled();
  });

  it('hides "Baixar PDF" when the list said the report has no PDF', async () => {
    renderPage('2026-10', { has_pdf: false });
    await screen.findByTitle('Relatório Outubro de 2026');
    expect(screen.queryByRole('button', { name: 'Baixar PDF' })).toBeNull();
  });

  it('keeps "Baixar PDF" when the list said there is a PDF, and on a deep link', async () => {
    const { unmount } = renderPage('2026-10', { has_pdf: true });
    expect(await screen.findByRole('button', { name: 'Baixar PDF' })).toBeInTheDocument();
    unmount();
    renderPage('2026-10');
    expect(await screen.findByRole('button', { name: 'Baixar PDF' })).toBeInTheDocument();
  });

  it('toasts when the PDF download fails', async () => {
    mPdf.mockRejectedValue(new Error('boom'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Baixar PDF' }));
    await waitFor(() =>
      expect(mToast.error).toHaveBeenCalledWith('Não foi possível baixar o PDF. Tente de novo.'),
    );
  });

  it('shows a failed load as a cell with retry and a way back, never blank', async () => {
    mHtml.mockRejectedValueOnce(new Error('down'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Erro ao carregar o relatório/ });
    expect(retry).toHaveTextContent('Tentar novamente');
    const back = screen.getByRole('link', { name: 'Ver os relatórios' });
    expect(back).toHaveAttribute('href', `${BASE}/relatorios`);
    fireEvent.click(retry);
    expect(await screen.findByTitle('Relatório Outubro de 2026')).toBeInTheDocument();
    expect(mHtml).toHaveBeenCalledTimes(2);
  });

  it('shows an empty report as unavailable', async () => {
    mHtml.mockResolvedValue('');
    renderPage();
    expect(await screen.findByText('Relatório indisponível.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver os relatórios' })).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('does not fetch a malformed month and shows it as unavailable', async () => {
    renderPage('abc');
    expect(await screen.findByText('Relatório indisponível.')).toBeInTheDocument();
    expect(mHtml).not.toHaveBeenCalled();
  });
});
