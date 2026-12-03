import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { push, mode, deps } = vi.hoisted(() => {
  const push = {
    isHubPushAvailable: vi.fn(() => true),
    getPushPermission: vi.fn(async (): Promise<'granted' | 'denied' | 'prompt'> => 'prompt'),
    enablePush: vi.fn(async (): Promise<'granted' | 'denied'> => 'granted'),
    readPrePromptSnooze: vi.fn((): number | null => null),
    snoozePrePrompt: vi.fn(),
    shouldShowPrePrompt: vi.fn(
      (p: string, until: number | null, now: number) =>
        p === 'prompt' && (until === null || until <= now),
    ),
  };
  const mode = { native: true };
  const deps = {
    getSession: vi.fn((): string | null => 'sess'),
    canReceive: vi.fn(async () => true),
  };
  return { push, mode, deps };
});

vi.mock('../../native/push', () => push);
vi.mock('../../native/pushDeps', () => ({ pushDepsFor: () => deps }));
vi.mock('../../mode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../mode')>()),
  isHubAppNative: () => mode.native,
}));
vi.mock('../../appSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../appSession')>()),
  getAppSession: () => deps.getSession(),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import type { HubViewer } from '../../../types';
import { PushPrePrompt } from '../PushPrePrompt';

function renderPrompt(viewer: HubViewer = { kind: 'client' }) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PushPrePrompt viewer={viewer} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const title = () => screen.queryByText('Receber avisos no celular?');

async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

describe('PushPrePrompt', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    await i18n.changeLanguage('pt');
  });
  beforeEach(() => {
    mode.native = true;
    for (const fn of Object.values(push)) fn.mockClear();
    push.isHubPushAvailable.mockReturnValue(true);
    push.getPushPermission.mockResolvedValue('prompt');
    push.enablePush.mockResolvedValue('granted');
    push.readPrePromptSnooze.mockReturnValue(null);
    deps.getSession.mockReturnValue('sess');
    deps.canReceive.mockResolvedValue(true);
  });

  it('opens in the shell for a client session with permission undecided', async () => {
    renderPrompt();
    expect(await screen.findByText('Receber avisos no celular?')).toBeTruthy();
  });

  it.each([
    ['outside the shell', () => (mode.native = false)],
    ['without the plugin', () => push.isHubPushAvailable.mockReturnValue(false)],
    ['without a session', () => deps.getSession.mockReturnValue(null)],
    ['without a client entry', () => deps.canReceive.mockResolvedValue(false)],
    ['when permission is granted', () => push.getPushPermission.mockResolvedValue('granted')],
    ['when permission is denied', () => push.getPushPermission.mockResolvedValue('denied')],
    ['while snoozed', () => push.readPrePromptSnooze.mockReturnValue(Date.now() + 60_000)],
  ])('stays closed %s', async (_label, flip) => {
    flip();
    renderPrompt();
    await settle();
    expect(title()).toBeNull();
  });

  it('stays closed for a staff viewer and never asks', async () => {
    renderPrompt({ kind: 'staff', nome: 'Ana' });
    await settle();
    expect(title()).toBeNull();
    expect(push.getPushPermission).not.toHaveBeenCalled();
  });

  it('"Ativar avisos" calls enablePush with the shared deps and does not snooze', async () => {
    renderPrompt();
    fireEvent.click(await screen.findByRole('button', { name: 'Ativar avisos' }));
    await waitFor(() => expect(push.enablePush).toHaveBeenCalledWith(deps));
    await waitFor(() => expect(title()).toBeNull());
    expect(push.snoozePrePrompt).not.toHaveBeenCalled();
  });

  it('"Agora não" snoozes and closes', async () => {
    renderPrompt();
    fireEvent.click(await screen.findByRole('button', { name: 'Agora não' }));
    expect(push.snoozePrePrompt).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(title()).toBeNull());
    expect(push.enablePush).not.toHaveBeenCalled();
  });

  it('a dismissal (Escape, as a swipe down) snoozes', async () => {
    renderPrompt();
    await screen.findByText('Receber avisos no celular?');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(push.snoozePrePrompt).toHaveBeenCalledTimes(1));
    expect(push.enablePush).not.toHaveBeenCalled();
  });
});
