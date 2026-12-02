import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return {
    ...actual,
    fetchReportList: vi.fn(),
    fetchReportHtml: vi.fn(),
    fetchReportPdfUrl: vi.fn(),
  };
});

import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchReportHtml, fetchReportList, fetchReportPdfUrl } from '../../../api';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap } from '../../../types';
import { installHubShell, removeHubShell } from '../../__tests__/nativeTestShell';
import { RelatoriosAppPage } from '../RelatoriosAppPage';
import { RelatorioLegacyAppPage } from '../RelatorioLegacyAppPage';

const mList = vi.mocked(fetchReportList);
const mHtml = vi.mocked(fetchReportHtml);
const mPdf = vi.mocked(fetchReportPdfUrl);
const mToast = vi.mocked(toast);

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';
const PDF = 'https://cdn.example/r.pdf';
const FAILED = 'Não foi possível baixar o PDF. Tente de novo.';

function ChromeTrailing() {
  return <div data-testid="chrome">{useAppChromeState().trailing}</div>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: { cliente_nome: 'Clínica Vida' } as unknown as HubBootstrap,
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
          <ChromeTrailing />
          <MemoryRouter initialEntries={[`${BASE}/${path}`]}>
            <Routes>
              <Route path="/:workspace/hub/:token">
                <Route path="relatorios" element={<RelatoriosAppPage />} />
                <Route path="relatorios/:month" element={<RelatorioLegacyAppPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

async function tapListPdf() {
  renderAt('relatorios');
  fireEvent.click(await screen.findByRole('button', { name: /Setembro de 2026/ }));
}

async function tapLegacyPdf() {
  renderAt('relatorios/2026-09');
  fireEvent.click(await screen.findByRole('button', { name: 'Baixar PDF' }));
}

describe.each([
  ['RelatoriosAppPage', tapListPdf],
  ['RelatorioLegacyAppPage', tapLegacyPdf],
])('%s PDF in the Mesaas Hub shell', (_name, tap) => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mList.mockReset().mockResolvedValue({
      items: [
        {
          kind: 'legacy',
          month: '2026-09',
          status: 'ready',
          generated_at: null,
          has_pdf: true,
          has_html: false,
        },
      ],
    });
    mHtml.mockReset().mockResolvedValue('<html><body>x</body></html>');
    mPdf.mockReset().mockResolvedValue({ url: PDF });
    mToast.error.mockReset();
  });
  afterEach(() => {
    removeHubShell();
    vi.restoreAllMocks();
  });

  it('shares the PDF through shareFiles, never an anchor', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const shareFiles = vi.fn().mockResolvedValue({ completed: true });
    installHubShell({ shareFiles });
    await tap();
    await waitFor(() =>
      expect(shareFiles).toHaveBeenCalledWith({
        files: [{ url: PDF, filename: 'relatorio-2026-09.pdf' }],
      }),
    );
    expect(click).not.toHaveBeenCalled();
    expect(mToast.error).not.toHaveBeenCalled();
  });

  it('a dismissed sheet shows no toast', async () => {
    const shareFiles = vi.fn().mockResolvedValue({ completed: false });
    installHubShell({ shareFiles });
    await tap();
    await waitFor(() => expect(shareFiles).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(mToast.error).not.toHaveBeenCalled();
  });

  it('a failed native download toasts', async () => {
    installHubShell({ shareFiles: vi.fn().mockRejectedValue(new Error('HTTP 403')) });
    await tap();
    await waitFor(() => expect(mToast.error).toHaveBeenCalledWith(FAILED));
  });

  it('outside the shell keeps the anchor download', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await tap();
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  });
});
