import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/report-blocks/BlockRenderer', () => ({
  BlockRenderer: (props: { mode: string; lang: string }) => (
    <div data-testid="block-renderer" data-mode={props.mode} data-lang={props.lang} />
  ),
}));
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchReportDoc: vi.fn() };
});

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchReportDoc, type HubReportDoc } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap } from '../../../types';
import { RelatorioDocAppPage } from '../RelatorioDocAppPage';

const mDoc = vi.mocked(fetchReportDoc);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

const DOC: HubReportDoc = {
  id: 'd1',
  title: 'Relatório de novembro',
  layout: { version: 1, blocks: [] },
  data_snapshot: { meta: {} },
  period_start: '2026-11-01',
};

function ChromeProbe() {
  const chrome = useAppChromeState();
  return (
    <div
      data-testid="chrome"
      data-title={chrome.title ?? ''}
      data-hide-tabs={String(!!chrome.hideTabBar)}
    />
  );
}

function renderPage(language: string | null = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      language,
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
          <ChromeProbe />
          <MemoryRouter initialEntries={[`${BASE}/relatorios/doc/d1`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="relatorios/doc/:docId" element={<RelatorioDocAppPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

describe('RelatorioDocAppPage', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mDoc.mockReset().mockResolvedValue({ doc: DOC });
  });

  it('titles the nav bar with the document title and hides the tab bar', async () => {
    renderPage();
    await screen.findByTestId('block-renderer');
    const chrome = screen.getByTestId('chrome');
    expect(chrome).toHaveAttribute('data-title', 'Relatório de novembro');
    expect(chrome).toHaveAttribute('data-hide-tabs', 'true');
    expect(mDoc).toHaveBeenCalledWith(TOKEN, 'd1');
  });

  it('renders the blocks read-only in the workspace language, on the white sheet', async () => {
    renderPage('en');
    const renderer = await screen.findByTestId('block-renderer');
    expect(renderer).toHaveAttribute('data-mode', 'view');
    expect(renderer).toHaveAttribute('data-lang', 'en');
    expect(renderer.closest('.hub-app-report-sheet')).not.toBeNull();
  });

  it('falls back to Portuguese when the workspace has no language', async () => {
    renderPage(null);
    expect(await screen.findByTestId('block-renderer')).toHaveAttribute('data-lang', 'pt');
  });

  it('shows a document without data as unavailable, with a way back', async () => {
    mDoc.mockResolvedValue({ doc: { ...DOC, data_snapshot: null } });
    renderPage();
    expect(await screen.findByText('Relatório indisponível.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver os relatórios' })).toHaveAttribute(
      'href',
      `${BASE}/relatorios`,
    );
    expect(screen.queryByTestId('block-renderer')).toBeNull();
  });

  it('shows a failed load as a cell that retries', async () => {
    mDoc.mockRejectedValueOnce(new Error('down'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Erro ao carregar o relatório/ });
    expect(retry).toHaveTextContent('Tentar novamente');
    expect(screen.getByRole('link', { name: 'Ver os relatórios' })).toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByTestId('block-renderer')).toBeInTheDocument();
    expect(mDoc).toHaveBeenCalledTimes(2);
  });
});
