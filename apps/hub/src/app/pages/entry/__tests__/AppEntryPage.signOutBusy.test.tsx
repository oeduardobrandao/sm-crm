import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The shell's sign-out answers up to 4 s after the tap: meanwhile the removed screen's "Sair"
// reads "Saindo…" and ignores repeat taps, as Ajustes does. signOutApp is held here so the
// in-flight window can be observed; the browser path is covered by AppEntryPage.test.tsx.

const { held } = vi.hoisted(() => ({ held: { afters: [] as (() => void)[] } }));

vi.mock('../../../signOut', () => ({
  signOutApp: vi.fn((_session: string | null, after: () => void) => {
    held.afters.push(after);
  }),
}));
vi.mock('../../../../api', async () => {
  const actual = await vi.importActual<typeof import('../../../../api')>('../../../../api');
  return { ...actual, fetchAccountHubs: vi.fn(), logoutHub: vi.fn() };
});

import { fetchAccountHubs } from '../../../../api';
import { resetAppSessionForTests, setAppSession } from '../../../appSession';
import { signOutApp } from '../../../signOut';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import { AppEntryPage, resetEntryAutoSkipForTests } from '../AppEntryPage';

describe('AppEntryPage sign-out in flight', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    resetAppSessionForTests();
    resetEntryAutoSkipForTests();
    held.afters = [];
    vi.mocked(signOutApp).mockClear();
    vi.mocked(fetchAccountHubs).mockResolvedValue({
      person_email: 'marina@clinicavida.com.br',
      staff: false,
      hubs: [],
    });
  });
  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    resetAppSessionForTests();
  });

  it('"Sair" shows "Saindo…", ignores repeat taps, and the e-mail step follows the callback', async () => {
    setAppSession('sess');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/hub/app']}>
          <Routes>
            <Route path="/hub/app" element={<AppEntryPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    const busy = screen.getByRole('button', { name: 'Saindo…' });
    expect(busy).toBeDisabled();
    fireEvent.click(busy);
    expect(signOutApp).toHaveBeenCalledTimes(1);

    act(() => held.afters[0]());
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
  });
});
