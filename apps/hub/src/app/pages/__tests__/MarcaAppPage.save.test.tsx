import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchBrand: vi.fn() };
});
import { toast } from 'sonner';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { fetchBrand } from '../../../api';
import { HubContext } from '../../../HubContext';
import type { HubBootstrap } from '../../../types';
import { AppChromeProvider } from '../../ui/AppChromeContext';
import { installHubShell, removeHubShell } from '../../__tests__/nativeTestShell';
import { MarcaAppPage } from '../MarcaAppPage';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';
const FAILED = 'Não foi possível baixar agora. Tente de novo.';
const mBrand = vi.mocked(fetchBrand);
const file = { id: 'f1', cliente_id: 1, name: 'Manual', file_url: 'https://cdn.example.com/m.pdf' };

function show() {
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
          <MemoryRouter initialEntries={[`${BASE}/marca`]}>
            <Routes>
              <Route path="/:workspace/hub/:token/marca" element={<MarcaAppPage />} />
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

async function tapFile() {
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Manual/ }));
}

describe('MarcaAppPage file save', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mBrand.mockResolvedValue({ brand: null, files: [file] } as never);
  });
  afterEach(() => {
    removeHubShell();
    vi.restoreAllMocks();
  });

  it('in the shell shares the file under its name plus the URL extension', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    let finish!: (v: { completed: boolean }) => void;
    const shareFiles = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    installHubShell({ shareFiles });
    await tapFile();
    expect(shareFiles).toHaveBeenCalledWith({
      files: [{ url: 'https://cdn.example.com/m.pdf', filename: 'Manual.pdf' }],
    });
    // Indeterminate state while the native download and the sheet run; a second tap is ignored.
    expect(await screen.findByText('Preparando…')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Manual/ }));
    expect(shareFiles).toHaveBeenCalledTimes(1);
    finish({ completed: true });
    await waitFor(() => expect(screen.queryByText('Preparando…')).toBeNull());
    expect(click).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a dismissed sheet shows no toast', async () => {
    const shareFiles = vi.fn().mockResolvedValue({ completed: false });
    installHubShell({ shareFiles });
    await tapFile();
    await waitFor(() => expect(shareFiles).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Preparando…')).toBeNull());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('a failed native download toasts', async () => {
    installHubShell({ shareFiles: vi.fn().mockRejectedValue(new Error('HTTP 403')) });
    await tapFile();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FAILED));
  });

  it('a hostile URL never reaches the bridge', async () => {
    mBrand.mockResolvedValue({
      brand: null,
      files: [{ ...file, file_url: 'javascript:alert(1)' }],
    } as never);
    const shareFiles = vi.fn().mockResolvedValue({ completed: true });
    installHubShell({ shareFiles });
    await tapFile();
    await new Promise((r) => setTimeout(r, 0));
    expect(shareFiles).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('outside the shell downloads through an anchor named like the file', async () => {
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(`${this.href} ${this.download}`);
    });
    await tapFile();
    await waitFor(() => expect(names).toEqual(['https://cdn.example.com/m.pdf Manual.pdf']));
  });

  it('two taps in the same tick start one share', async () => {
    const shareFiles = vi.fn(() => new Promise(() => {}));
    installHubShell({ shareFiles });
    show();
    const button = await screen.findByRole('button', { name: /Manual/ });
    // One batch, no render between the taps: the guard cannot rely on the render closure.
    act(() => {
      button.click();
      button.click();
    });
    expect(shareFiles).toHaveBeenCalledTimes(1);
  });
});
