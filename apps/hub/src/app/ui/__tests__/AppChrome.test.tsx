import { act, render, screen } from '@testing-library/react';
import { Profiler, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/usePendingApprovalsCount', () => ({
  usePendingApprovalsCount: vi.fn(() => 0),
}));
vi.mock('../../../hooks/useMensagensUnreadCount', () => ({
  useMensagensUnreadCount: vi.fn(() => 0),
}));

import { HubContext } from '../../../HubContext';
import { useAppChrome } from '../AppChromeContext';
import HubAppShell from '../HubAppShell';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';

const TOKEN = '11111111-2222-4333-8444-555555555555';
const BASE = '/aurora/hub/11111111222243338444555555555555';

function Provide({ children }: { children: ReactNode }) {
  return (
    <HubContext.Provider
      value={
        {
          bootstrap: {
            workspace: { name: 'Studio', logo_url: null, brand_color: null },
            cliente_nome: 'Clínica',
          },
          token: TOKEN,
          workspace: 'aurora',
          theme: 'light',
          toggleTheme: () => {},
          person: null,
          signOut: () => {},
          viewer: { kind: 'client' },
          readOnly: false,
        } as never
      }
    >
      {children}
    </HubContext.Provider>
  );
}

function Page({ withChrome }: { withChrome: boolean }) {
  useAppChrome(
    withChrome ? { title: 'Custom title', trailing: <button>Trail</button>, hideTabBar: true } : {},
  );
  return <p>page body</p>;
}

function Toggler() {
  const [on, setOn] = useState(true);
  return (
    <>
      <button onClick={() => setOn((v) => !v)}>toggle</button>
      {on && <Page withChrome />}
    </>
  );
}

function mount(path: string, el: ReactNode) {
  return render(
    <Provide>
      <MemoryRouter initialEntries={[`${BASE}/${path}`]}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubAppShell />}>
            <Route path="aprovacoes/:id" element={el} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provide>,
  );
}

beforeEach(() => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  void i18n.changeLanguage('pt');
});

describe('app chrome', () => {
  it('a page sets title, trailing and hides the tab bar; unmounting restores', () => {
    mount('aprovacoes/5', <Toggler />);
    expect(screen.getByText('Custom title')).toBeInTheDocument();
    expect(screen.getByText('Trail')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: ptHubApp.tabs.label })).toBeNull();
    act(() => screen.getByText('toggle').click());
    expect(screen.queryByText('Custom title')).toBeNull();
    expect(screen.queryByText('Trail')).toBeNull();
    expect(screen.getByRole('navigation', { name: ptHubApp.tabs.label })).toBeInTheDocument();
  });

  it('without a caller the shell keeps its tab bar and default title', () => {
    mount('aprovacoes/5', <Page withChrome={false} />);
    expect(screen.getByRole('navigation', { name: ptHubApp.tabs.label })).toBeInTheDocument();
    expect(screen.queryByText('Custom title')).toBeNull();
  });

  it('is a no-op outside the shell', () => {
    render(<Page withChrome />);
    expect(screen.getByText('page body')).toBeInTheDocument();
  });

  it('a page re-rendering with a fresh trailing element renders the shell a bounded number of times', () => {
    let renders = 0;
    function Rerender() {
      const [n, setN] = useState(0);
      useAppChrome({ title: 'T', trailing: <i>{n}</i> });
      return <button onClick={() => setN((v) => v + 1)}>bump</button>;
    }
    mount(
      'aprovacoes/5',
      <Profiler id="p" onRender={() => renders++}>
        <Rerender />
      </Profiler>,
    );
    const before = renders;
    for (let i = 0; i < 5; i++) act(() => screen.getByText('bump').click());
    // One page render per click (Profiler wraps the page only); the shell updates once per
    // click at most and never feeds back into the page.
    expect(renders - before).toBe(5);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('navigating from a page with chrome to one without leaves the second page chrome', () => {
    function Link() {
      const [n, setN] = useState(0);
      return (
        <>
          <button onClick={() => setN(1)}>go</button>
          {n === 0 ? <Page withChrome /> : <Page withChrome={false} />}
        </>
      );
    }
    mount('aprovacoes/5', <Link />);
    expect(screen.queryByRole('navigation', { name: ptHubApp.tabs.label })).toBeNull();
    act(() => screen.getByText('go').click());
    expect(screen.queryByText('Custom title')).toBeNull();
    expect(screen.getByRole('navigation', { name: ptHubApp.tabs.label })).toBeInTheDocument();
  });

  it('backTo overrides the nav bar link; unset falls back to the route model', () => {
    function WithBack({ to }: { to?: string }) {
      useAppChrome({ title: 'T', backTo: to });
      return <p>body</p>;
    }
    const { unmount } = mount('aprovacoes/5', <WithBack to={`${BASE}/agenda`} />);
    expect(screen.getByRole('link', { name: /voltar|back/i })).toHaveAttribute(
      'href',
      `${BASE}/agenda`,
    );
    unmount();
    mount('aprovacoes/5', <WithBack />);
    expect(screen.getByRole('link', { name: /voltar|back/i })).toHaveAttribute(
      'href',
      `${BASE}/aprovacoes`,
    );
  });
  it('onBack turns the nav bar back into a button that gets the back target; unset keeps the link', () => {
    const onBack = vi.fn();
    function WithOnBack({ handler }: { handler?: (to: string) => void }) {
      useAppChrome({ title: 'T', onBack: handler });
      return <p>body</p>;
    }
    const { unmount } = mount('aprovacoes/5', <WithOnBack handler={onBack} />);
    expect(screen.queryByRole('link', { name: /voltar|back/i })).toBeNull();
    act(() => screen.getByRole('button', { name: /voltar|back/i }).click());
    expect(onBack).toHaveBeenCalledWith(`${BASE}/aprovacoes`);
    unmount();
    mount('aprovacoes/5', <WithOnBack />);
    expect(screen.getByRole('link', { name: /voltar|back/i })).toHaveAttribute(
      'href',
      `${BASE}/aprovacoes`,
    );
  });
});
