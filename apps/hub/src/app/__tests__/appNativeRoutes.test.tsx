import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Every page module a Hub child route can mount is replaced by a marker, so the test proves
// which module a route really renders in each mode (not just which file the router names).
const m = vi.hoisted(() => ({
  web: (name: string) => () => <div data-testid={`web:${name}`} />,
  app: (name: string) => () => <div data-testid={`app:${name}`} />,
}));

vi.mock('../../pages/HomePage', () => ({ HomePage: m.web('HomePage') }));
vi.mock('../../pages/AprovacoesPage', () => ({ AprovacoesPage: m.web('AprovacoesPage') }));
vi.mock('../../pages/PostagensPage', () => ({ PostagensPage: m.web('PostagensPage') }));
vi.mock('../../pages/AgendaPage', () => ({ AgendaPage: m.web('AgendaPage') }));
vi.mock('../../pages/MarcaPage', () => ({ MarcaPage: m.web('MarcaPage') }));
vi.mock('../../pages/PaginasPage', () => ({ PaginasPage: m.web('PaginasPage') }));
vi.mock('../../pages/PaginaPage', () => ({ PaginaPage: m.web('PaginaPage') }));
vi.mock('../../pages/BriefingPage', () => ({ BriefingPage: m.web('BriefingPage') }));
vi.mock('../../pages/IdeiasPage', () => ({ IdeiasPage: m.web('IdeiasPage') }));
vi.mock('../../pages/Relatorios', () => ({ RelatoriosPage: m.web('RelatoriosPage') }));
vi.mock('../../pages/RelatorioDocPage', () => ({ RelatorioDocPage: m.web('RelatorioDocPage') }));
vi.mock('../../pages/RelatorioView', () => ({ RelatorioViewPage: m.web('RelatorioViewPage') }));
vi.mock('../../pages/MensagensPage', () => ({ MensagensPage: m.web('MensagensPage') }));

vi.mock('../pages/InicioPage', () => ({ InicioPage: m.app('InicioPage') }));
vi.mock('../pages/AprovacoesAppPage', () => ({ AprovacoesAppPage: m.app('AprovacoesAppPage') }));
vi.mock('../pages/PostAppPage', () => ({ PostAppPage: m.app('PostAppPage') }));
vi.mock('../pages/MaisPage', () => ({ MaisPage: m.app('MaisPage') }));
vi.mock('../pages/DesempenhoAppPage', () => ({ DesempenhoAppPage: m.app('DesempenhoAppPage') }));
vi.mock('../pages/PostagensAppPage', () => ({ PostagensAppPage: m.app('PostagensAppPage') }));
vi.mock('../pages/MensagensAppPage', () => ({ MensagensAppPage: m.app('MensagensAppPage') }));
vi.mock('../pages/AgendaRoute', () => ({ AgendaRoute: m.app('AgendaRoute') }));
vi.mock('../pages/MarcaAppPage', () => ({ MarcaAppPage: m.app('MarcaAppPage') }));
vi.mock('../pages/PaginasAppPage', () => ({ PaginasAppPage: m.app('PaginasAppPage') }));
vi.mock('../pages/PaginaAppPage', () => ({ PaginaAppPage: m.app('PaginaAppPage') }));
vi.mock('../pages/IdeiasRoute', () => ({ IdeiasRoute: m.app('IdeiasRoute') }));
vi.mock('../pages/BriefingAppPage', () => ({ BriefingAppPage: m.app('BriefingAppPage') }));
vi.mock('../pages/RelatoriosAppPage', () => ({ RelatoriosAppPage: m.app('RelatoriosAppPage') }));
vi.mock('../pages/RelatorioDocAppPage', () => ({
  RelatorioDocAppPage: m.app('RelatorioDocAppPage'),
}));
vi.mock('../pages/RelatorioLegacyAppPage', () => ({
  RelatorioLegacyAppPage: m.app('RelatorioLegacyAppPage'),
}));

import { router } from '../../router';
import { HUB_APP_FLAG_KEY, resetAppModeForTests } from '../mode';

type RouteLike = {
  path?: string;
  index?: boolean;
  lazy?: () => Promise<{ Component: React.ComponentType }>;
  children?: RouteLike[];
};
const hubRoute = (router.routes as RouteLike[]).find((r) => r.path === '/:workspace/hub/:token');
const CHILDREN = hubRoute?.children ?? [];
const BASE = '/aurora/hub/11111111222243338444555555555555';

// One case per distinct behaviour: the optional-postId routes are exercised with and without an id.
type Case = { label: string; path: string; url: string };
const CASES: Case[] = CHILDREN.flatMap((c): Case[] => {
  const path = c.index ? '' : (c.path ?? '');
  if (path.endsWith(':postId?')) {
    const stem = path.replace('/:postId?', '');
    return [
      { label: `${path} (list)`, path, url: `${BASE}/${stem}` },
      { label: `${path} (post)`, path, url: `${BASE}/${stem}/42` },
    ];
  }
  const url = path
    .split('/')
    .map((s) => (s.startsWith(':') ? '7' : s))
    .join('/');
  return [{ label: path || '(index)', path, url: `${BASE}/${url}`.replace(/\/$/, '') }];
});

// Routes that still mount a web page in app mode. A later PR may only REMOVE entries.
// The Linha editorial and Material segments of Aprovações are native since PR 4b; they are not
// routes, so aprovacoesNativeSegments.test.tsx guards them instead. Postagens (list) and Mensagens
// are native since PR 5; postagensMensagensNative.test.tsx guards their content. Agenda, Marca and
// Páginas are native since PR 6; agendaMarcaPaginasNative.test.tsx guards their content. Briefing
// and Relatórios are native since PR 7; briefingRelatoriosNative.test.tsx guards their content.
// Ideias (list and the `?ideia=` screen) is native since PR 8; ideiasNative.test.tsx guards it.
const STILL_WEB: string[] = [];
// Only exists in app mode (outside it the page redirects to the Hub home).
const APP_ONLY = ['mais', 'desempenho'];

async function mountedMarker(c: Case): Promise<string> {
  const route = CHILDREN.find(
    (r) => (r.index ? '' : r.path) === c.path || (c.path === '' && r.index),
  );
  const { Component } = await route!.lazy!();
  const pattern = `/:workspace/hub/:token${c.path ? `/${c.path}` : ''}`;
  const { container } = render(
    <MemoryRouter initialEntries={[c.url]}>
      <Routes>
        <Route path={pattern} element={<Component />} />
      </Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(container.querySelector('[data-testid]')).not.toBeNull());
  return container.querySelector('[data-testid]')!.getAttribute('data-testid')!;
}

describe('which module each Hub route mounts', () => {
  beforeEach(() => {
    resetAppModeForTests();
    window.sessionStorage.clear();
  });
  afterEach(() => {
    window.sessionStorage.clear();
    resetAppModeForTests();
  });

  it('STILL_WEB names only routes that exist', () => {
    const labels = CASES.map((c) => c.label);
    for (const s of STILL_WEB) expect(labels).toContain(s);
  });

  it.each(CASES)('app mode: $label', async (c) => {
    window.sessionStorage.setItem(HUB_APP_FLAG_KEY, '1');
    const marker = await mountedMarker(c);
    const stillWeb = STILL_WEB.includes(c.label);
    // Listed as still-web must mount a web page; anything not listed must mount an app page.
    expect(marker.startsWith(stillWeb ? 'web:' : 'app:'), `${c.label} mounted ${marker}`).toBe(
      true,
    );
  });

  it.each(CASES)('outside app mode: $label', async (c) => {
    const marker = await mountedMarker(c);
    const expected = APP_ONLY.includes(c.path) ? 'app:' : 'web:';
    expect(marker.startsWith(expected), `${c.label} mounted ${marker}`).toBe(true);
  });

  it.each([
    ['(index)', 'app:InicioPage'],
    ['aprovacoes/:postId? (list)', 'app:AprovacoesAppPage'],
    ['aprovacoes/:postId? (post)', 'app:PostAppPage'],
    ['postagens/:postId? (list)', 'app:PostagensAppPage'],
    ['postagens/:postId? (post)', 'app:PostAppPage'],
    ['mensagens', 'app:MensagensAppPage'],
    ['agenda', 'app:AgendaRoute'],
    ['marca', 'app:MarcaAppPage'],
    ['paginas', 'app:PaginasAppPage'],
    ['paginas/:pageId', 'app:PaginaAppPage'],
    ['briefing', 'app:BriefingAppPage'],
    ['ideias', 'app:IdeiasRoute'],
    ['relatorios', 'app:RelatoriosAppPage'],
    ['relatorios/doc/:docId', 'app:RelatorioDocAppPage'],
    ['relatorios/:month', 'app:RelatorioLegacyAppPage'],
    ['desempenho', 'app:DesempenhoAppPage'],
  ])('app mode: %s mounts %s', async (label, expected) => {
    window.sessionStorage.setItem(HUB_APP_FLAG_KEY, '1');
    expect(await mountedMarker(CASES.find((c) => c.label === label)!)).toBe(expected);
  });
});
