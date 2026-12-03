import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('../../saveFile', async () => {
  const actual = await vi.importActual<typeof import('../../saveFile')>('../../saveFile');
  return { ...actual, saveFiles: vi.fn().mockResolvedValue('saved') };
});
vi.mock('../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../api')>('../../../api');
  return { ...actual, fetchBrand: vi.fn() };
});
import { toast } from 'sonner';
import { fetchBrand } from '../../../api';
import { saveFiles } from '../../saveFile';
import { MarcaAppPage } from '../MarcaAppPage';
import { HubContext } from '../../../HubContext';
import { AppChromeProvider, useAppChromeState } from '../../ui/AppChromeContext';
import type { HubBootstrap } from '../../../types';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function ChromeTitle() {
  return <div data-testid="title">{useAppChromeState().title ?? ''}</div>;
}

function renderAt(path: string, route: string, el: React.ReactNode) {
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
          <ChromeTitle />
          <MemoryRouter initialEntries={[`${BASE}/${path}`]}>
            <Routes>
              <Route path={`/:workspace/hub/:token/${route}`} element={el} />
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  await i18n.changeLanguage('pt');
});

const mBrand = vi.mocked(fetchBrand);
const brand = {
  id: 'b1',
  cliente_id: 1,
  logo_url: 'https://cdn.example.com/logo.png',
  primary_color: '#1f6f5c',
  secondary_color: null,
  font_primary: 'Fraunces',
  font_secondary: null,
};
const file = { id: 'f1', cliente_id: 1, name: 'Manual', file_url: 'https://cdn.example.com/m.pdf' };
const show = () => renderAt('marca', 'marca', <MarcaAppPage />);

describe('MarcaAppPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(saveFiles).mockResolvedValue('saved');
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  });

  it('shows only the sections that have data and sets the nav title', async () => {
    mBrand.mockResolvedValue({
      brand: { ...brand, logo_url: null, font_primary: null },
      files: [],
    } as never);
    show();
    expect(await screen.findByText('Cor primária')).toBeInTheDocument();
    expect(screen.queryByText('Logo')).toBeNull();
    expect(screen.queryByText('Tipografia')).toBeNull();
    expect(screen.queryByText('Arquivos')).toBeNull();
    expect(screen.getByTestId('title')).toHaveTextContent('Marca');
  });

  it('opens the logo viewer from the logo cell', async () => {
    mBrand.mockResolvedValue({ brand, files: [] } as never);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Ampliar logo' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('copies a colour hex and toasts', async () => {
    mBrand.mockResolvedValue({ brand, files: [] } as never);
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Cor primária/ }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('#1f6f5c');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Copiado.'));
  });

  it('toasts when the copy is rejected', async () => {
    mBrand.mockResolvedValue({ brand, files: [] } as never);
    (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('no'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Cor primária/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não foi possível copiar.'));
  });

  it('downloads a file with the sanitized url', async () => {
    mBrand.mockResolvedValue({ brand: null, files: [file] } as never);
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Manual/ }));
    expect(saveFiles).toHaveBeenCalledWith([
      { url: 'https://cdn.example.com/m.pdf', filename: 'Manual.pdf' },
    ]);
  });

  it('never passes a javascript: url on to the download or an img', async () => {
    mBrand.mockResolvedValue({
      brand: { ...brand, logo_url: 'javascript:alert(1)' },
      files: [{ ...file, file_url: 'javascript:alert(2)' }],
    } as never);
    const { container } = show();
    fireEvent.click(await screen.findByRole('button', { name: /Manual/ }));
    for (const call of vi.mocked(saveFiles).mock.calls) {
      expect(JSON.stringify(call[0])).not.toContain('javascript:');
    }
    for (const img of Array.from(container.querySelectorAll('img'))) {
      expect(img.getAttribute('src') ?? '').not.toContain('javascript:');
    }
  });

  it('shows the empty text', async () => {
    mBrand.mockResolvedValue({ brand: null, files: [] } as never);
    show();
    expect(await screen.findByText(/Nenhum material de marca/)).toBeInTheDocument();
  });

  it('shows the error cell and retries', async () => {
    mBrand.mockRejectedValueOnce(new Error('boom'));
    show();
    expect(await screen.findByText('Não foi possível carregar a marca.')).toBeInTheDocument();
    mBrand.mockResolvedValue({ brand, files: [] } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Cor primária')).toBeInTheDocument();
    expect(mBrand).toHaveBeenCalledTimes(2);
  });
});
