import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', async () => {
  const actual = await vi.importActual<typeof import('../../api')>('../../api');
  return {
    ...actual,
    fetchBootstrap: vi.fn(),
    fetchPosts: vi.fn().mockResolvedValue({ posts: [], postApprovals: [], instagramProfile: null }),
    fetchMensagensUnread: vi.fn().mockResolvedValue({ unread: 0 }),
  };
});
vi.mock('../../services/materialRequests', () => ({ fetchMaterialRequests: vi.fn() }));

import { fetchBootstrap, HubApiError } from '../../api';
import {
  getHubAccountSession,
  getHubSession,
  resetSkippedLinksForTests,
  resolveSentSession,
  setHubAccountSession,
  tokenFingerprint,
  setHubSession,
} from '../../lib/hubSession';
import { resetStaffSessionEnded } from '../../lib/staffSessionEnded';
import { createHubQueryClient, handleLoginRequired } from '../../queries';
import type { HubBootstrap, HubLoginPayload } from '../../types';
import { HubShell } from '../HubShell';

const mockedBootstrap = vi.mocked(fetchBootstrap);

const LOGIN: HubLoginPayload = {
  workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#123abc' },
  hub_theme: null,
};
const BOOTSTRAP: HubBootstrap = {
  workspace: { name: 'Studio Aurora', logo_url: null, brand_color: '#0f766e' },
  cliente_nome: 'Clínica Vida',
  is_active: true,
  cliente_id: 14,
  feature_mensagens: false,
};

const ACCOUNT_KEY = 'mesaas:hub-account-session';
const STAFF_BOOT: HubBootstrap = { ...BOOTSTRAP, viewer: { kind: 'staff', nome: 'Marina Costa' } };

function refused(from: string, withLogin = true, token = '', link = 'tok') {
  const e = new HubApiError(
    'Login necessário.',
    401,
    'login_required',
    withLogin ? { login: LOGIN } : {},
  );
  Object.defineProperty(e, 'sentFrom', { value: from });
  Object.defineProperty(e, 'sentLink', { value: link });
  Object.defineProperty(e, 'sentFingerprint', { value: token ? tokenFingerprint(token) : null });
  return e;
}

function mount() {
  const qc = createHubQueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/aurora/hub/tok']}>
        <Routes>
          <Route path="/:workspace/hub/:token" element={<HubShell />}>
            <Route index element={<div>PORTAL</div>} />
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
  window.history.replaceState(null, '', '/aurora/hub/tok');
  mockedBootstrap.mockReset();
});
afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('HubShell staff session', () => {
  it('crm account session refused by bootstrap: shows the ended screen, the portal is not rendered, the account session is still stored', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockRejectedValue(refused('account-crm', true, 'crm-tok'));
    mount();
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    expect(screen.queryByText('PORTAL')).toBeNull();
    expect(getHubAccountSession()).not.toBeNull();
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
  });

  it('ended screen: clicking continue clears the account session and loads the link again without a session', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockRejectedValueOnce(refused('account-crm', true, 'crm-tok'));
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar pelo link do cliente' }));
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(getHubAccountSession()).toBeNull();
    await waitFor(() => expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull());
  });

  it('login account session refused on a link: retried once without it, the account session is kept, the client view renders', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockRejectedValueOnce(refused('account-login', true, 'login-tok'));
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    mount();
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(getHubAccountSession()).toEqual({ token: 'login-tok', source: 'login' });
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull();
    await new Promise((r) => setTimeout(r, 100));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  });

  it('the retry is refused too: link login shown, no further request', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockRejectedValueOnce(refused('account-login', true, 'login-tok'));
    mockedBootstrap.mockRejectedValue(refused('link'));
    mount();
    expect(await screen.findByLabelText('E-mail')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 100));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
    expect(getHubAccountSession()).not.toBeNull();
  });

  it('per-link session refused: link entry cleared and the link login shown, as today', async () => {
    setHubSession('link-tok');
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockRejectedValue(refused('link'));
    const qc = mount();
    expect(await screen.findByLabelText('E-mail')).toBeTruthy();
    // The listener path (a later request refused) clears only the link's entry.
    setHubSession('link-tok');
    handleLoginRequired(qc, refused('link'));
    expect(getHubSession()).toBeNull();
    expect(getHubAccountSession()).not.toBeNull();
  });

  it('a crm session refused on a later request (not bootstrap): the ended screen replaces the portal', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Login necessário.', code: 'login_required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const real = await vi.importActual<typeof import('../../api')>('../../api');
      await act(async () => {
        await real.fetchPosts('tok').catch(() => undefined);
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    expect(screen.queryByText('PORTAL')).toBeNull();
    expect(getHubAccountSession()).not.toBeNull();
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
  });

  it('continue with a different stored session keeps it (only the refused one is cleared)', async () => {
    setHubAccountSession({ token: 'crm-old', source: 'crm' });
    mockedBootstrap.mockRejectedValueOnce(refused('account-crm', true, 'crm-old'));
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    mount();
    const btn = await screen.findByRole('button', { name: 'Continuar pelo link do cliente' });
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ token: 'crm-new', source: 'crm' }));
    fireEvent.click(btn);
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(getHubAccountSession()?.token).toBe('crm-new');
  });

  it('a storage change to a new session leaves the ended screen and reloads the link', async () => {
    setHubAccountSession({ token: 'crm-old', source: 'crm' });
    mockedBootstrap.mockRejectedValueOnce(refused('account-crm', true, 'crm-old'));
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    mount();
    await screen.findByText('Sua sessão de equipe terminou');
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ token: 'crm-new', source: 'crm' }));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNT_KEY }));
    });
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    expect(getHubAccountSession()?.token).toBe('crm-new');
  });

  it('the ended state does not carry to another link', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-crm', false, 'crm-tok', 'other-link')));
    // The refusal was for another link than the one shown: this link keeps its portal.
    expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull();
    expect(screen.queryByText('PORTAL')).not.toBeNull();
  });

  it('a new account session written in this tab resets the ended state', async () => {
    setHubAccountSession({ token: 'crm-old', source: 'crm' });
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-crm', false, 'crm-old')));
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    act(() => setHubAccountSession({ token: 'crm-new', source: 'crm' }));
    await waitFor(() => expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull());
  });

  it('a login session showing a staff view, refused on a later request: the ended screen, no anonymous retry, the session kept', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-login', false, 'login-tok')));
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    expect(screen.queryByText('PORTAL')).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
    expect(getHubAccountSession()?.token).toBe('login-tok');
    // The session is not skipped behind the person's back either: nothing changes until they click.
    expect(resolveSentSession()).toEqual({ token: 'login-tok', from: 'account-login' });
  });

  it('the same, refused by a bootstrap refetch (cached viewer staff): the ended screen, not the client view', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValueOnce(STAFF_BOOT);
    mockedBootstrap.mockRejectedValueOnce(refused('account-login', true, 'login-tok'));
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['hub-bootstrap'] });
    });
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('PORTAL')).toBeNull();
  });

  it('continue after a refused login staff session clears it (still the refused one) and loads the link without it', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValueOnce(STAFF_BOOT);
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-login', false, 'login-tok')));
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar pelo link do cliente' }));
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(getHubAccountSession()).toBeNull();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
  });

  it('a login session whose cached viewer is the client keeps the skip-and-retry behaviour', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValue({ ...BOOTSTRAP, viewer: { kind: 'client' } });
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-login', false, 'login-tok')));
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull();
    expect(resolveSentSession()).toBeNull();
    expect(getHubAccountSession()?.token).toBe('login-tok');
  });

  it('continue with an unknown refused token: leaves the ended screen, skips the stored session on this link, keeps it stored', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValueOnce(STAFF_BOOT);
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-crm', false, '')));
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar pelo link do cliente' }));
    await waitFor(() => expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull());
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(resolveSentSession()).toBeNull();
    expect(getHubAccountSession()?.token).toBe('crm-tok');
  });

  it('staff mode: the account session removed in another tab ends the view (no anonymous reads under the banner)', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    window.localStorage.removeItem(ACCOUNT_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNT_KEY }));
    });
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    expect(screen.queryByText('PORTAL')).toBeNull();
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
  });

  it('staff mode: storage cleared in another tab (key null) ends the view too', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    window.localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
  });

  it('staff mode: the account session replaced in another tab re-derives the viewer', async () => {
    setHubAccountSession({ token: 'crm-old', source: 'crm' });
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ token: 'crm-new', source: 'crm' }));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNT_KEY }));
    });
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull();
    // An unrelated key never triggers anything.
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  });

  it('staff mode on a per-link entry: an account session change elsewhere does not end it', async () => {
    setHubSession('link-tok');
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    window.localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ token: 'login-x', source: 'login' }));
    window.localStorage.removeItem(ACCOUNT_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNT_KEY }));
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull();
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
  });

  it('copy: a refused CRM session tells the person to reopen from the CRM', async () => {
    setHubAccountSession({ token: 'crm-tok', source: 'crm' });
    mockedBootstrap.mockRejectedValue(refused('account-crm', true, 'crm-tok'));
    mount();
    expect(
      await screen.findByText('Abra este Hub de novo pelo CRM para continuar vendo como equipe.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Entre de novo para ver este Hub como equipe/)).toBeNull();
  });

  it('copy: a refused login staff session tells the person to sign in again, not to use the CRM', async () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('account-login', false, 'login-tok')));
    expect(
      await screen.findByText(
        'Sua sessão de equipe terminou. Entre de novo para ver este Hub como equipe.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/pelo CRM/)).toBeNull();
  });

  it('staff view on a per-link entry, refused on a later request: the ended screen (login copy), the entry kept, no anonymous bootstrap', async () => {
    setHubSession('link-tok');
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('link', true, 'link-tok')));
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    expect(screen.getByText(/Entre de novo para ver este Hub como equipe/)).toBeTruthy();
    expect(screen.queryByText('PORTAL')).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedBootstrap).toHaveBeenCalledTimes(1);
    expect(getHubSession()).toBe('link-tok');
  });

  it('staff view on a per-link entry, refused by a bootstrap refetch: the ended screen, not the link login or the client view', async () => {
    setHubSession('link-tok');
    mockedBootstrap.mockResolvedValueOnce(STAFF_BOOT);
    mockedBootstrap.mockRejectedValueOnce(refused('link', true, 'link-tok'));
    mockedBootstrap.mockResolvedValue(BOOTSTRAP);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['hub-bootstrap'] });
    });
    expect(await screen.findByText('Sua sessão de equipe terminou')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText('E-mail')).toBeNull();
    expect(getHubSession()).toBe('link-tok');
  });

  it('continue after a refused per-link staff entry: the entry is cleared and the link loads once without a session', async () => {
    setHubSession('link-tok');
    mockedBootstrap.mockResolvedValueOnce(STAFF_BOOT);
    let sentAtRetry: unknown = 'unset';
    mockedBootstrap.mockImplementation(async () => {
      sentAtRetry = resolveSentSession();
      return BOOTSTRAP;
    });
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('link', true, 'link-tok')));
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar pelo link do cliente' }));
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(getHubSession()).toBeNull();
    expect(sentAtRetry).toBeNull();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
  });

  it('continue after a refused per-link entry keeps a newer entry stored meanwhile', async () => {
    setHubSession('link-old');
    mockedBootstrap.mockResolvedValueOnce(STAFF_BOOT);
    mockedBootstrap.mockResolvedValue(STAFF_BOOT);
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('link', true, 'link-old')));
    const btn = await screen.findByRole('button', { name: 'Continuar pelo link do cliente' });
    setHubSession('link-new');
    fireEvent.click(btn);
    await waitFor(() => expect(mockedBootstrap).toHaveBeenCalledTimes(2));
    expect(getHubSession()).toBe('link-new');
    await waitFor(() => expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull());
  });

  it('client view on a per-link entry, refused: unchanged (entry cleared, bootstrap refetched, no ended screen)', async () => {
    setHubSession('link-tok');
    mockedBootstrap.mockResolvedValueOnce({ ...BOOTSTRAP, viewer: { kind: 'client' } });
    mockedBootstrap.mockRejectedValue(refused('link'));
    const qc = mount();
    await waitFor(() => expect(screen.queryByText('PORTAL')).not.toBeNull());
    act(() => handleLoginRequired(qc, refused('link', true, 'link-tok')));
    expect(getHubSession()).toBeNull();
    expect(await screen.findByLabelText('E-mail')).toBeTruthy();
    expect(mockedBootstrap).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Sua sessão de equipe terminou')).toBeNull();
  });

  it('an account-login answer arriving after navigation skips the original link only', () => {
    setHubAccountSession({ token: 'login-tok', source: 'login' });
    const qc = createHubQueryClient();
    window.history.replaceState(null, '', '/aurora/hub/other');
    handleLoginRequired(qc, refused('account-login', true, 'login-tok', 'tok'));
    expect(resolveSentSession()).toEqual({ token: 'login-tok', from: 'account-login' });
    window.history.replaceState(null, '', '/aurora/hub/tok');
    expect(resolveSentSession()).toBeNull();
  });
});
