import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

vi.mock('sonner', async () => {
  const actual = await vi.importActual<typeof import('sonner')>('sonner');
  return { ...actual, toast: vi.fn() };
});
vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return {
    ...actual,
    fetchBootstrap: vi.fn(),
    fetchAccountHubs: vi.fn(),
    logoutHub: vi.fn(),
    fetchPosts: vi.fn().mockResolvedValue({ posts: [], postApprovals: [], instagramProfile: null }),
    fetchMensagensUnread: vi.fn().mockResolvedValue({ unread: 0 }),
  };
});
vi.mock('../../lib/appStoreBanner', async (orig) => ({
  ...(await orig<typeof import('../../lib/appStoreBanner')>()),
  HUB_APP_STORE_URL: 'https://apps.apple.com/app/id6700000000',
}));
vi.mock('../../services/materialRequests', () => ({ fetchMaterialRequests: vi.fn() }));

import { toast } from 'sonner';
import { fetchAccountHubs, fetchBootstrap, HubApiError, logoutHub } from '../../api';
import {
  getHubAccountSession,
  getHubSession,
  resetSkippedLinksForTests,
  resolveSentSession,
  setHubAccountSession,
  setHubSession,
  skipAccountSessionForLink,
} from '../../lib/hubSession';
import { resetStaffSessionEnded } from '../../lib/staffSessionEnded';
import { isStaffMode, setStaffMode } from '../../lib/staffMode';
import { createHubQueryClient } from '../../queries';
import type { HubAccountHub, HubBootstrap } from '../../types';
import { HubShell } from '../HubShell';

const mockedBootstrap = vi.mocked(fetchBootstrap);
const mockedHubs = vi.mocked(fetchAccountHubs);
const mockedLogout = vi.mocked(logoutHub);

function bootstrap(over: Partial<HubBootstrap> = {}): HubBootstrap {
  return {
    workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
    cliente_nome: 'Clínica Vida',
    cliente_foto_url: null,
    is_active: true,
    cliente_id: 14,
    feature_mensagens: false,
    ...over,
  };
}
const STAFF = bootstrap({ viewer: { kind: 'staff', nome: 'Marina Costa' } });

function hub(over: Partial<HubAccountHub> = {}): HubAccountHub {
  return {
    cliente_id: 99,
    client_name: 'Padaria Sol',
    workspace_name: 'Studio Aurora',
    workspace_slug: 'aurora',
    brand_color: null,
    logo_url: null,
    state: 'open',
    role: 'staff',
    token: '99999999-2222-4333-8444-555555555555',
    ...over,
  };
}

// Records isStaffMode() on every render: what a child page's first request would see.
const seen: Array<{ token: string | undefined; staff: boolean }> = [];
function Probe() {
  const { token } = useParams();
  seen.push({ token, staff: isStaffMode() });
  return (
    <div>
      PORTAL
      <Link to="/aurora/hub/tokB">go-b</Link>
      <Link to="/aurora/hub/tokA">go-a</Link>
    </div>
  );
}

function mount(path = '/aurora/hub/tokA') {
  window.history.replaceState(null, '', path);
  const qc = createHubQueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<Probe />} />
            <Route path="mensagens" element={<div>MENSAGENS</div>} />
            <Route path="agenda" element={<div>AGENDA</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

// Records isStaffMode() in a child's MOUNT effect: what a page's first effect-time request sees.
const mountSeen: Array<{ token: string | undefined; staff: boolean }> = [];
function MountProbeInner({ token }: { token: string | undefined }) {
  useEffect(() => {
    mountSeen.push({ token, staff: isStaffMode() });
  }, [token]);
  return (
    <div>
      PORTAL
      <Link to="/aurora/hub/tokB">go-b</Link>
    </div>
  );
}
function MountProbe() {
  const { token } = useParams();
  return <MountProbeInner key={token} token={token} />;
}
function mountWithEffectProbe(path = '/aurora/hub/tokA') {
  window.history.replaceState(null, '', path);
  const qc = createHubQueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<MountProbe />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSkippedLinksForTests();
  resetStaffSessionEnded();
  setStaffMode(false);
  seen.length = 0;
  mountSeen.length = 0;
  mockedBootstrap.mockReset();
  mockedHubs.mockReset().mockResolvedValue({
    person_email: 'marina@agencia.com',
    staff: true,
    hubs: [hub()],
  });
  mockedLogout.mockReset().mockResolvedValue({ ok: true });
  vi.mocked(toast).mockReset();
});
afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('HubShell staff mode', () => {
  it('viewer staff: banner with the name, switcher rendered, isStaffMode() true while the portal is mounted', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF);
    mount();
    expect(await screen.findByText('PORTAL')).toBeTruthy();
    const banner = screen.getByRole('status');
    expect(banner.textContent).toContain('Você está vendo este Hub como equipe. Somente leitura.');
    expect(banner.textContent).toContain('Marina Costa');
    expect(isStaffMode()).toBe(true);
    expect(
      (await screen.findAllByRole('button', { name: 'Trocar de cliente' })).length,
    ).toBeGreaterThan(0);
  });

  it('the banner is fixed and --hub-staff-h exists on .hub-root only in staff mode', async () => {
    mockedBootstrap.mockImplementation(async (_ws, token) =>
      token === 'tokA' ? STAFF : bootstrap({ viewer: { kind: 'client' } }),
    );
    mount('/aurora/hub/tokA');
    await screen.findByText('PORTAL');
    const root = document.querySelector('.hub-root') as HTMLElement;
    expect(screen.getByRole('status').className).toMatch(/\bfixed\b/);
    expect(root.style.getPropertyValue('--hub-staff-h')).toMatch(/^\d+px$/);
    fireEvent.click(screen.getByText('go-b'));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    await screen.findByText('PORTAL');
    expect(
      (document.querySelector('.hub-root') as HTMLElement).style.getPropertyValue('--hub-staff-h'),
    ).toBe('');
  });

  it('A (staff) to B (client) and back to A served from cache: true at A, false at B', async () => {
    mockedBootstrap.mockImplementation(async (_ws, token) =>
      token === 'tokA' ? STAFF : bootstrap({ viewer: { kind: 'client' } }),
    );
    mount('/aurora/hub/tokA');
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getByText('go-b'));
    await waitFor(() => expect(seen.some((s) => s.token === 'tokB')).toBe(true));
    seen.length = 0;
    fireEvent.click(await screen.findByText('go-a'));
    await waitFor(() => expect(seen.some((s) => s.token === 'tokA')).toBe(true));
    expect(seen.filter((s) => s.token === 'tokA').every((s) => s.staff)).toBe(true);
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  });

  it('staff mode on a gated section the Hub does not have lands on the Hub home', async () => {
    mockedBootstrap.mockResolvedValue(STAFF);
    mount('/aurora/hub/tokA/mensagens');
    expect(await screen.findByText('PORTAL')).toBeTruthy();
    expect(screen.queryByText('MENSAGENS')).toBeNull();
  });

  it('staff mode on a gated section the Hub has stays on it', async () => {
    mockedBootstrap.mockResolvedValue({ ...STAFF, feature_mensagens: true, feature_agenda: true });
    mount('/aurora/hub/tokA/agenda');
    expect(await screen.findByText('AGENDA')).toBeTruthy();
  });

  it('exit when the session sent was the link entry: clears it, keeps the account session', async () => {
    mockedBootstrap.mockResolvedValue(STAFF);
    window.history.replaceState(null, '', '/aurora/hub/tokA');
    setHubSession('link-tok');
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mount();
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Marina Costa' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair do modo equipe' }));
    await waitFor(() => expect(mockedLogout).toHaveBeenCalledWith('link-tok'));
    await waitFor(() => expect(getHubSession()).toBeNull());
    expect(getHubAccountSession()?.token).toBe('login-tok');
  });

  it('exit when another tab stored a different account session meanwhile: that one is kept', async () => {
    setHubAccountSession({ token: 'crm-old', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF);
    mockedLogout.mockImplementation(async () => {
      window.localStorage.setItem(
        'mesaas:hub-account-session',
        JSON.stringify({ token: 'crm-new', source: 'crm' }),
      );
      return { ok: true };
    });
    mount();
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Marina Costa' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair do modo equipe' }));
    await waitFor(() => expect(mockedLogout).toHaveBeenCalledWith('crm-old'));
    await new Promise((r) => setTimeout(r, 30));
    expect(getHubAccountSession()?.token).toBe('crm-new');
  });

  it('phone menu: picking a client closes the account menu even when the target is cached', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF);
    const qc = mount();
    qc.setQueryData(['hub-bootstrap', 'aurora', '99999999-2222-4333-8444-555555555555'], STAFF);
    await screen.findByText('PORTAL');
    const phoneMenu = screen.getAllByRole('button', { name: 'Conta de Marina Costa' })[1];
    fireEvent.click(phoneMenu);
    const panel = document.getElementById(phoneMenu.getAttribute('aria-controls') as string)!;
    fireEvent.click(await within(panel).findByRole('button', { name: 'Trocar de cliente' }));
    fireEvent.click(within(panel).getByText('Padaria Sol'));
    await waitFor(() => expect(document.getElementById(panel.id)).toBeNull());
  });

  it('unmounting the shell turns staff mode off', async () => {
    mockedBootstrap.mockResolvedValue(STAFF);
    const { unmount } = (() => {
      window.history.replaceState(null, '', '/aurora/hub/tokA');
      const qc = createHubQueryClient();
      return render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/aurora/hub/tokA']}>
            <Routes>
              <Route path="/:workspace/hub/:token" element={<HubShell />}>
                <Route index element={<Probe />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    })();
    await screen.findByText('PORTAL');
    expect(isStaffMode()).toBe(true);
    unmount();
    expect(isStaffMode()).toBe(false);
  });

  it('viewer client or missing: no banner, no switcher, isStaffMode() false, no app_hubs request', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValue(bootstrap({ viewer: { kind: 'client' } }));
    mount();
    expect(await screen.findByText('PORTAL')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trocar de cliente' })).toBeNull();
    expect(isStaffMode()).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedHubs).not.toHaveBeenCalled();
  });

  it('switching from a staff link to a link where the bootstrap says client: isStaffMode() is false before the first child request', async () => {
    mockedBootstrap.mockImplementation(async (_ws, token) =>
      token === 'tokA' ? STAFF : bootstrap({ viewer: { kind: 'client' } }),
    );
    mount('/aurora/hub/tokA');
    await screen.findByText('PORTAL');
    expect(isStaffMode()).toBe(true);
    seen.length = 0;
    fireEvent.click(screen.getByText('go-b'));
    await waitFor(() => expect(seen.some((s) => s.token === 'tokB')).toBe(true));
    expect(seen.filter((s) => s.token === 'tokB').every((s) => s.staff === false)).toBe(true);
    expect(isStaffMode()).toBe(false);
  });

  it('switching the other way: true before the first child request', async () => {
    mockedBootstrap.mockImplementation(async (_ws, token) =>
      token === 'tokB' ? STAFF : bootstrap({ viewer: { kind: 'client' } }),
    );
    mount('/aurora/hub/tokA');
    await screen.findByText('PORTAL');
    expect(isStaffMode()).toBe(false);
    seen.length = 0;
    fireEvent.click(screen.getByText('go-b'));
    await waitFor(() => expect(seen.some((s) => s.token === 'tokB')).toBe(true));
    expect(seen.filter((s) => s.token === 'tokB').every((s) => s.staff === true)).toBe(true);
  });

  it('account menu in staff mode: Sair do modo equipe clears the account session and calls logout', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF);
    mount();
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Marina Costa' })[0]);
    expect(screen.queryByRole('button', { name: 'Sair' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Sair do modo equipe' }));
    await waitFor(() => expect(mockedLogout).toHaveBeenCalledWith('crm-tok'));
    await waitFor(() => expect(getHubAccountSession()).toBeNull());
  });

  it('client signed in at /hub/entrar (account session, no per-link entry): Sair ends that token and forgets it', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValue(
      bootstrap({
        viewer: { kind: 'client' },
        person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
      }),
    );
    mount();
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Ana Lima' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(mockedLogout).toHaveBeenCalledWith('login-tok'));
    await waitFor(() => expect(getHubAccountSession()).toBeNull());
    expect(getHubSession()).toBeNull();
  });

  it('client with a per-link entry AND a login account session: Sair ends both, neither is sent on the next bootstrap', async () => {
    window.history.replaceState(null, '', '/aurora/hub/tokA');
    setHubSession('link-tok');
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    const sentAt: unknown[] = [];
    mockedBootstrap.mockImplementation(async () => {
      sentAt.push(resolveSentSession());
      return bootstrap({
        viewer: { kind: 'client' },
        person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
      });
    });
    mount();
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Ana Lima' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(mockedLogout.mock.calls).toEqual([['link-tok'], ['login-tok']]);
    expect(getHubSession()).toBeNull();
    expect(getHubAccountSession()).toBeNull();
    expect(sentAt[1]).toBeNull();
  });

  it('client Sair never clears a crm record that was not the session sent', async () => {
    window.history.replaceState(null, '', '/aurora/hub/tokA');
    // A crm record wins precedence, so to have one stored but not sent the link must skip it.
    setHubSession('link-tok');
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    skipAccountSessionForLink('tokA', 'crm-tok');
    mockedBootstrap.mockResolvedValue(
      bootstrap({
        viewer: { kind: 'client' },
        person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
      }),
    );
    mount();
    await screen.findByText('PORTAL');
    fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Ana Lima' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(getHubSession()).toBeNull());
    expect(mockedLogout.mock.calls).toEqual([['link-tok']]);
    expect(getHubAccountSession()?.token).toBe('crm-tok');
  });

  it('cold staff load (no StrictMode): a child mount effect on the first staff render sees the guard on', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF);
    mountWithEffectProbe();
    await screen.findByText('PORTAL');
    await waitFor(() => expect(mountSeen.length).toBeGreaterThan(0));
    expect(mountSeen[0]).toEqual({ token: 'tokA', staff: true });
  });

  it('staff link to a client link: the client link child mount effect sees the guard off', async () => {
    mockedBootstrap.mockImplementation(async (_ws, token) =>
      token === 'tokA' ? STAFF : bootstrap({ viewer: { kind: 'client' } }),
    );
    mountWithEffectProbe('/aurora/hub/tokA');
    await screen.findByText('PORTAL');
    await waitFor(() => expect(mountSeen.some((m) => m.token === 'tokA')).toBe(true));
    fireEvent.click(screen.getByText('go-b'));
    await waitFor(() => expect(mountSeen.some((m) => m.token === 'tokB')).toBe(true));
    expect(mountSeen.filter((m) => m.token === 'tokB').every((m) => m.staff === false)).toBe(true);
    expect(mountSeen.filter((m) => m.token === 'tokA').every((m) => m.staff === true)).toBe(true);
  });

  describe('local sign-out never waits on the server', () => {
    function clientBoot() {
      return bootstrap({
        viewer: { kind: 'client' },
        person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
      });
    }
    function recordSent(boot: () => HubBootstrap) {
      const sentAt: unknown[] = [];
      mockedBootstrap.mockImplementation(async () => {
        sentAt.push(resolveSentSession());
        return boot();
      });
      return sentAt;
    }

    for (const [label, logout] of [
      ['logoutHub never resolves', () => new Promise<never>(() => undefined)],
      ['logoutHub rejects', () => Promise.reject(new Error('offline'))],
    ] as const) {
      it(`staff on the account session, ${label}: cleared at once, the next bootstrap carries no session`, async () => {
        setHubAccountSession({ token: 'crm-tok', source: 'crm' });
        const sentAt = recordSent(() => STAFF);
        mockedLogout.mockImplementation(logout);
        mount();
        await screen.findByText('PORTAL');
        fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Marina Costa' })[0]);
        fireEvent.click(await screen.findByRole('button', { name: 'Sair do modo equipe' }));
        expect(getHubAccountSession()).toBeNull();
        expect(mockedLogout.mock.calls).toEqual([['crm-tok']]);
        await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
        expect(sentAt[1]).toBeNull();
      });

      it(`client on a per-link entry, ${label}: cleared at once, the logout carries the entry token`, async () => {
        window.history.replaceState(null, '', '/aurora/hub/tokA');
        setHubSession('link-tok');
        const sentAt = recordSent(clientBoot);
        mockedLogout.mockImplementation(logout);
        mount();
        await screen.findByText('PORTAL');
        fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Ana Lima' })[0]);
        fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
        expect(getHubSession()).toBeNull();
        expect(mockedLogout.mock.calls).toEqual([['link-tok']]);
        await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
        expect(sentAt[1]).toBeNull();
      });

      it(`client with both an entry and a login session, ${label}: both cleared at once, both tokens ended`, async () => {
        window.history.replaceState(null, '', '/aurora/hub/tokA');
        setHubSession('link-tok');
        setHubAccountSession({ token: 'login-tok', source: 'login' });
        const sentAt = recordSent(clientBoot);
        mockedLogout.mockImplementation(logout);
        mount();
        await screen.findByText('PORTAL');
        fireEvent.click(screen.getAllByRole('button', { name: 'Conta de Ana Lima' })[0]);
        fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
        expect(getHubSession()).toBeNull();
        expect(getHubAccountSession()).toBeNull();
        expect(mockedLogout.mock.calls).toEqual([['link-tok'], ['login-tok']]);
        await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
        expect(sentAt[1]).toBeNull();
      });
    }
  });

  it('StrictMode with a cached staff bootstrap: isStaffMode() is true after mount', async () => {
    // No ResizeObserver: the banner then never reports a height, so no later re-render of the
    // shell re-applies the flag and hides a StrictMode cleanup that turned it off.
    vi.stubGlobal('ResizeObserver', undefined);
    onTestFinished(() => vi.unstubAllGlobals());
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF);
    window.history.replaceState(null, '', '/aurora/hub/tokA');
    const qc = createHubQueryClient();
    qc.setQueryData(['hub-bootstrap', 'aurora', 'tokA'], STAFF);
    render(
      <StrictMode>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/aurora/hub/tokA']}>
            <Routes>
              <Route path="/:workspace/hub/:token" element={<HubShell />}>
                <Route index element={<div>PORTAL</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>,
    );
    expect(screen.getByText('PORTAL')).toBeTruthy();
    expect(isStaffMode()).toBe(true);
  });

  it('a mutation rejected with staff_read_only shows the read-only toast once', async () => {
    const qc = createHubQueryClient();
    const run = () =>
      qc
        .getMutationCache()
        .build(qc, {
          mutationFn: () => Promise.reject(new HubApiError('x', 403, 'staff_read_only')),
        })
        .execute(undefined)
        .catch(() => undefined);
    await run();
    await run();
    const calls = vi.mocked(toast).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c[0]).toBe('Modo equipe: somente leitura.');
      expect(c[1]).toMatchObject({ id: 'hub-staff-read-only' });
    }
    // A different error shows no read-only toast.
    vi.mocked(toast).mockReset();
    await qc
      .getMutationCache()
      .build(qc, { mutationFn: () => Promise.reject(new HubApiError('boom', 500)) })
      .execute(undefined)
      .catch(() => undefined);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('HubShell staff mode app store banner', () => {
  afterEach(() => vi.restoreAllMocks());

  it('staff viewer on an iPhone: no app banner, even with a person', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
    );
    mockedBootstrap.mockResolvedValue(
      bootstrap({
        viewer: { kind: 'staff', nome: 'Marina Costa' },
        person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
      }),
    );
    mount();
    await screen.findByText('PORTAL');
    expect(screen.queryByRole('region', { name: 'Baixe o app Mesaas Hub' })).toBeNull();
  });

  it('client viewer on an iPhone: the app banner shows (positive control for the staff case)', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
    );
    mockedBootstrap.mockResolvedValue(
      bootstrap({
        viewer: { kind: 'client' },
        person: { nome: 'Ana Lima', email: 'ana@clinica.com' },
      }),
    );
    mount();
    await screen.findByText('PORTAL');
    expect(await screen.findByRole('region', { name: 'Baixe o app Mesaas Hub' })).toBeTruthy();
  });
});
