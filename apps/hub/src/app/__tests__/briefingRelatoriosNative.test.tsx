import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Guard: in app mode Briefing and Relatórios are native (PR 7). Every web-only component their
// pages could fall back to is replaced by a `web:*` marker; none may appear, and the native
// content must. BlockRenderer is shared (not web-only), so it gets a neutral marker instead.
const marker = vi.hoisted(() => (name: string) => () => <div data-testid={`web:${name}`} />);

vi.mock('../../components/PageHeader', () => ({ PageHeader: marker('PageHeader') }));
vi.mock('../../components/ScrollableTabs', () => ({ ScrollableTabs: marker('ScrollableTabs') }));
vi.mock('../../components/Skeleton', async (orig) => {
  const actual = await orig<typeof import('../../components/Skeleton')>();
  return Object.fromEntries(Object.keys(actual).map((k) => [k, marker(k)]));
});
vi.mock('@mesaas/report-blocks/BlockRenderer', () => ({
  BlockRenderer: () => <div data-testid="block-renderer" />,
}));
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: vi.fn() }));
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});
vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return {
    ...actual,
    fetchBriefing: vi.fn(),
    submitBriefingAnswer: vi.fn(),
    presignBriefingAudio: vi.fn(),
    finalizeBriefingAudio: vi.fn(),
    retryBriefingTranscription: vi.fn(),
    deleteBriefingAudio: vi.fn(),
    fetchReportList: vi.fn(),
    fetchReportHtml: vi.fn(),
    fetchReportPdfUrl: vi.fn(),
    fetchReportDoc: vi.fn(),
  };
});
vi.mock('../../services/briefingAudio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/briefingAudio')>()),
  uploadBriefingAudio: vi.fn(),
}));
vi.mock('@mesaas/ui/AudioPlayer', () => ({
  AudioPlayer: () => <div data-testid="audio-player" />,
}));
vi.mock('@mesaas/ui/AudioRecorder', () => ({
  isRecordingSupported: () => false,
  formatDuration: () => '0:00',
  AudioRecorder: () => null,
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../packages/i18n/locales/pt/hubApp.json';
import {
  fetchBriefing,
  fetchReportDoc,
  fetchReportHtml,
  fetchReportList,
  type HubReportDoc,
} from '../../api';
import { HubContext } from '../../HubContext';
import { Skeleton } from '../../components/Skeleton';
import { PageHeader } from '../../components/PageHeader';
import { ScrollableTabs } from '../../components/ScrollableTabs';
import type { Briefing, HubBootstrap } from '../../types';
import { BriefingAppPage } from '../pages/BriefingAppPage';
import { RelatorioDocAppPage } from '../pages/RelatorioDocAppPage';
import { RelatorioLegacyAppPage } from '../pages/RelatorioLegacyAppPage';
import { RelatoriosAppPage } from '../pages/RelatoriosAppPage';
import { AppChromeProvider } from '../ui/AppChromeContext';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function q(id: string, question: string, section: string | null) {
  return { id, question, answer: null, section, display_order: 0, audio: null };
}
function briefing(id: string, title: string, questions: ReturnType<typeof q>[]): Briefing {
  return { id, title, display_order: 0, questions };
}

const DOC: HubReportDoc = {
  id: 'd1',
  title: 'Relatório de novembro',
  layout: { version: 1, blocks: [] },
  data_snapshot: { meta: {} },
  period_start: '2026-11-01',
};

function renderAt(path: string, routePath: string, element: React.ReactNode, readOnly = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = {
    bootstrap: {
      cliente_nome: 'Clínica Vida',
      workspace: { name: 'Studio Aurora' },
      language: 'pt',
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
              <Route path={routePath} element={element} />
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

describe('Briefing and Relatórios in app mode are native', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    vi.mocked(fetchBriefing).mockResolvedValue({
      briefings: [
        briefing('b1', 'Inicial', [q('q1', 'Marca?', 'Marca'), q('q2', 'Tom?', 'Voz')]),
        briefing('b2', 'Campanha', [q('q3', 'Objetivo?', 'Meta')]),
      ],
    });
    vi.mocked(fetchReportList).mockResolvedValue({
      items: [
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
      ],
    });
    vi.mocked(fetchReportHtml).mockResolvedValue('<html><body><h1>Outubro</h1></body></html>');
    vi.mocked(fetchReportDoc).mockResolvedValue({ doc: DOC });
  });

  it('the markers are live (each mocked web component renders its marker)', () => {
    const web = [PageHeader, ScrollableTabs, Skeleton] as unknown as React.ComponentType[];
    const { container } = render(
      <>
        {web.map((C, i) => (
          <C key={i} />
        ))}
      </>,
    );
    expect(container.querySelectorAll('[data-testid^="web:"]')).toHaveLength(3);
  });

  it.each([false, true])('renders the native Briefing (readOnly=%s)', async (readOnly) => {
    renderAt(`${BASE}/briefing`, '/:workspace/hub/:token/briefing', <BriefingAppPage />, readOnly);
    expectNoWebMarker();
    expect(await screen.findByText('Marca?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Briefing/ })).toHaveTextContent('Inicial');
    const row = screen.getByRole('tablist', { name: 'Seções' });
    expect(within(row).getAllByRole('tab')).toHaveLength(2);
    expectNoWebMarker();
  });

  it('renders the native Relatórios list with a block report and a legacy report', async () => {
    renderAt(`${BASE}/relatorios`, '/:workspace/hub/:token/relatorios', <RelatoriosAppPage />);
    expectNoWebMarker();
    expect(await screen.findByRole('link', { name: /Relatório de novembro/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Outubro de 2026/ })).toBeInTheDocument();
    expectNoWebMarker();
  });

  it('renders the native legacy report in a sandboxed iframe', async () => {
    renderAt(
      `${BASE}/relatorios/2026-10`,
      '/:workspace/hub/:token/relatorios/:month',
      <RelatorioLegacyAppPage />,
    );
    expectNoWebMarker();
    const frame = await screen.findByTitle('Relatório Outubro de 2026');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('sandbox', '');
    expectNoWebMarker();
  });

  it('renders the block report through the shared BlockRenderer', async () => {
    renderAt(
      `${BASE}/relatorios/doc/d1`,
      '/:workspace/hub/:token/relatorios/doc/:docId',
      <RelatorioDocAppPage />,
    );
    expectNoWebMarker();
    expect(await screen.findByTestId('block-renderer')).toBeInTheDocument();
    expectNoWebMarker();
  });
});
