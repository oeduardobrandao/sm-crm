import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { push, mode, deps, native } = vi.hoisted(() => {
  const push = {
    isHubPushAvailable: vi.fn(() => true),
    getPushPermission: vi.fn(async (): Promise<'granted' | 'denied' | 'prompt'> => 'prompt'),
    enablePush: vi.fn(async (): Promise<'granted' | 'denied'> => 'granted'),
  };
  const mode = { native: true };
  const deps = {
    getSession: vi.fn((): string | null => 'sess'),
    canReceive: vi.fn(async () => true),
  };
  const native = { openSettings: vi.fn(async () => {}) };
  return { push, mode, deps, native };
});

vi.mock('../../native/push', () => push);
vi.mock('../../native/pushDeps', () => ({ pushDepsFor: () => deps }));
vi.mock('../../mode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../mode')>()),
  isHubAppNative: () => mode.native,
}));
vi.mock('../../hubNative', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hubNative')>()),
  getHubNative: () => (mode.native ? native : null),
}));

import { GroupedList } from '@mesaas/ios-kit';
import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import { PushPermissionCell } from '../PushPermissionCell';

function renderCell() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GroupedList>
          <PushPermissionCell />
        </GroupedList>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const cellTitle = () => screen.queryByText('Avisos desligados neste aparelho');

async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

describe('PushPermissionCell', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mode.native = true;
    for (const fn of Object.values(push)) fn.mockClear();
    native.openSettings.mockClear();
    push.isHubPushAvailable.mockReturnValue(true);
    push.getPushPermission.mockResolvedValue('prompt');
    push.enablePush.mockResolvedValue('granted');
    deps.canReceive.mockResolvedValue(true);
  });

  it('undecided: "Ativar" asks iOS through enablePush, then rechecks', async () => {
    renderCell();
    expect(await screen.findByText('Ativar')).toBeTruthy();
    push.getPushPermission.mockResolvedValue('granted');
    fireEvent.click(screen.getByText('Avisos desligados neste aparelho'));
    await waitFor(() => expect(push.enablePush).toHaveBeenCalledWith(deps));
    await waitFor(() => expect(cellTitle()).toBeNull());
  });

  it('denied: "Abrir Ajustes" opens the iOS settings', async () => {
    push.getPushPermission.mockResolvedValue('denied');
    renderCell();
    expect(await screen.findByText('Abrir Ajustes')).toBeTruthy();
    fireEvent.click(screen.getByText('Avisos desligados neste aparelho'));
    await waitFor(() => expect(native.openSettings).toHaveBeenCalledTimes(1));
    expect(push.enablePush).not.toHaveBeenCalled();
  });

  it.each([
    ['when granted', () => push.getPushPermission.mockResolvedValue('granted')],
    ['outside the shell', () => (mode.native = false)],
    ['without the plugin', () => push.isHubPushAvailable.mockReturnValue(false)],
    ['for a staff-only account', () => deps.canReceive.mockResolvedValue(false)],
  ])('is hidden %s', async (_label, flip) => {
    flip();
    renderCell();
    await settle();
    expect(cellTitle()).toBeNull();
  });

  it('rechecks when the app comes back to the foreground', async () => {
    push.getPushPermission.mockResolvedValue('denied');
    renderCell();
    await screen.findByText('Abrir Ajustes');
    push.getPushPermission.mockResolvedValue('granted');
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(cellTitle()).toBeNull());
  });
});
