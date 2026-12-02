import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Guard: in app mode Ideias is native (PR 8): the list, the `?ideia=` screen and the
// Nova ideia / Editar sheet. Every web-only component those screens could fall back to is
// replaced by a `web:*` marker; none may appear, and the native content must.
const marker = vi.hoisted(() => (name: string) => () => <div data-testid={`web:${name}`} />);

vi.mock('../../components/PageHeader', () => ({ PageHeader: marker('PageHeader') }));
vi.mock('../../components/Skeleton', async (orig) => {
  const actual = await orig<typeof import('../../components/Skeleton')>();
  return Object.fromEntries(Object.keys(actual).map((k) => [k, marker(k)]));
});
vi.mock('../../pages/IdeiasPage', () => ({ IdeiasPage: marker('IdeiasPage') }));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: vi.fn() }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../api', () => ({
  fetchIdeias: vi.fn(),
  createIdeia: vi.fn(),
  updateIdeia: vi.fn(),
  deleteIdeia: vi.fn(),
  deleteIdeiaImage: vi.fn(),
  deleteIdeiaAudio: vi.fn(),
  retryIdeiaTranscription: vi.fn(),
}));
vi.mock('../../services/ideiaAudio', () => ({ uploadIdeiaAudio: vi.fn() }));
vi.mock('../../services/ideiaMedia', () => ({ uploadIdeiaImage: vi.fn() }));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: () => <div data-testid="audio-player" />,
}));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => true,
  formatDuration: () => '0:00',
  AudioRecorder: () => <div data-testid="recorder" />,
}));
vi.mock('../ui/scroller', () => ({ getScrollY: vi.fn(() => 0), scrollToY: vi.fn() }));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubIdeas from '../../../../../packages/i18n/locales/pt/hubIdeas.json';
import ptCommon from '../../../../../packages/i18n/locales/pt/common.json';
import { fetchIdeias } from '../../api';
import { HubContext } from '../../HubContext';
import { PageHeader } from '../../components/PageHeader';
import { ListSkeleton } from '../../components/Skeleton';
import { IdeiasPage } from '../../pages/IdeiasPage';
import type { HubBootstrap, HubIdeia } from '../../types';
import { IdeiasRoute } from '../pages/IdeiasRoute';
import { IdeiaFormSheet } from '../pages/ideias/IdeiaFormSheet';
import { AppChromeProvider } from '../ui/AppChromeContext';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function ideia(over: Partial<HubIdeia> = {}): HubIdeia {
  return {
    id: 'i1',
    titulo: 'Bastidores',
    descricao: 'Mostrar a equipe trabalhando',
    links: ['https://example.com/ref'],
    tipo: 'ideia',
    status: 'nova',
    comentario_agencia: null,
    comentario_autor_id: null,
    comentario_at: null,
    comentario_autor: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ideia_reactions: [],
    images: [
      {
        id: 1,
        file_id: 101,
        url: 'https://cdn.test/full-1.jpg',
        thumbnail_url: 'https://cdn.test/thumb-1.jpg',
        blur_data_url: null,
        width: 800,
        height: 600,
        sort_order: 0,
      },
    ],
    origem: 'cliente',
    audio: null,
    ...over,
  };
}

function renderAt(path: string, element: React.ReactNode, readOnly = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      language: 'pt',
      feature_briefing_audio: true,
    } as unknown as HubBootstrap,
    token: TOKEN,
    workspace: 'aurora',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: null,
    signOut: () => undefined,
    viewer: readOnly ? { kind: 'staff' as const, nome: 'Eq' } : { kind: 'client' as const },
    readOnly,
  } as never;
  return render(
    <QueryClientProvider client={client}>
      <HubContext.Provider value={value}>
        <AppChromeProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/:workspace/hub/:token/ideias" element={element} />
            </Routes>
          </MemoryRouter>
        </AppChromeProvider>
      </HubContext.Provider>
    </QueryClientProvider>,
  );
}

function expectNoWebMarker() {
  expect(document.querySelector('[data-testid^="web:"]')).toBeNull();
}

describe('Ideias in app mode is native', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubIdeas', ptHubIdeas, true, true);
    i18n.addResourceBundle('pt', 'common', ptCommon, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.mocked(fetchIdeias).mockResolvedValue({
      ideias: [ideia(), ideia({ id: 'i2', titulo: 'Só áudio', descricao: null, images: [] })],
    });
  });

  it('the markers are live (each mocked web component renders its marker)', () => {
    const web = [PageHeader, ListSkeleton, IdeiasPage] as unknown as React.ComponentType[];
    const { container } = render(
      <>
        {web.map((C, i) => (
          <C key={i} />
        ))}
      </>,
    );
    expect(container.querySelectorAll('[data-testid^="web:"]')).toHaveLength(3);
  });

  it.each([false, true])('renders the native list (readOnly=%s)', async (readOnly) => {
    renderAt(`${BASE}/ideias`, <IdeiasRoute />, readOnly);
    expectNoWebMarker();
    const list = await screen.findByRole('list', { name: 'Ideias' });
    expect(within(list).getByRole('link', { name: /Bastidores/ })).toHaveAttribute(
      'href',
      `${BASE}/ideias?ideia=i1`,
    );
    expect(within(list).getByRole('link', { name: /Só áudio/ })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it.each([false, true])('renders the native Ideia screen (readOnly=%s)', async (readOnly) => {
    renderAt(`${BASE}/ideias?ideia=i1`, <IdeiasRoute />, readOnly);
    expectNoWebMarker();
    expect(await screen.findByRole('heading', { name: 'Bastidores' })).toBeInTheDocument();
    expect(screen.getByText('Mostrar a equipe trabalhando')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir imagem 1' })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('renders the native Editar sheet with the idea', () => {
    renderAt(
      `${BASE}/ideias?ideia=i1`,
      <IdeiaFormSheet open onOpenChange={() => undefined} editing={ideia()} />,
    );
    expectNoWebMarker();
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByDisplayValue('Bastidores')).toBeInTheDocument();
    expect(within(sheet).getByDisplayValue('Mostrar a equipe trabalhando')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Salvar' })).toBeInTheDocument();
    expectNoWebMarker();
  });
});
