import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubContext } from '../../HubContext';
import { resetAppModeForTests } from '../../app/mode';
import { APP_BANNER_DISMISSED_KEY } from '../../lib/appStoreBanner';
import type { HubBootstrap } from '../../types';
import { AppStoreBanner } from '../AppStoreBanner';

const URL_OK = 'https://apps.apple.com/br/app/mesaas-hub/id6700000000';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';

function ctx(over: Record<string, unknown> = {}) {
  return {
    bootstrap: {} as HubBootstrap,
    token: 't',
    workspace: 'w',
    theme: 'light' as const,
    toggleTheme: () => undefined,
    person: { nome: 'Ana', email: 'ana@x.com' },
    signOut: () => undefined,
    viewer: { kind: 'client' } as never,
    readOnly: false,
    ...over,
  };
}

function renderBanner(
  over: Record<string, unknown> = {},
  url: string | undefined = URL_OK,
): ReactNode {
  return render(
    <HubContext.Provider value={ctx(over)}>
      <AppStoreBanner url={url} />
    </HubContext.Provider>,
  );
}

function setUa(ua: string) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua);
}

beforeEach(() => {
  setUa(IPHONE);
  window.localStorage.removeItem(APP_BANNER_DISMISSED_KEY);
  window.sessionStorage.clear();
  resetAppModeForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  window.localStorage.removeItem(APP_BANNER_DISMISSED_KEY);
  window.sessionStorage.clear();
  resetAppModeForTests();
});

describe('AppStoreBanner', () => {
  it('shows copy and a safe link', () => {
    renderBanner();
    expect(screen.getByText('Baixe o app Mesaas Hub')).toBeTruthy();
    expect(
      screen.getByText('Aprove posts e receba um aviso quando houver algo para você.'),
    ).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Abrir na App Store' });
    expect(link.getAttribute('href')).toBe(URL_OK);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('dismiss hides it and stores the key', () => {
    renderBanner();
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar aviso' }));
    expect(screen.queryByText('Baixe o app Mesaas Hub')).toBeNull();
    expect(window.localStorage.getItem(APP_BANNER_DISMISSED_KEY)).toBe('1');
  });

  it('hides for this page load when storage write throws', () => {
    renderBanner();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar aviso' }));
    expect(screen.queryByText('Baixe o app Mesaas Hub')).toBeNull();
  });

  it('renders nothing after a stored dismissal', () => {
    window.localStorage.setItem(APP_BANNER_DISMISSED_KEY, '1');
    renderBanner();
    expect(screen.queryByText('Baixe o app Mesaas Hub')).toBeNull();
  });

  it('renders nothing for anonymous, staff, app mode, native, bad url, Android', () => {
    const none = () => expect(screen.queryByText('Baixe o app Mesaas Hub')).toBeNull();
    const { unmount: u1 } = renderBanner({ person: null });
    none();
    u1();
    const { unmount: u2 } = renderBanner({ readOnly: true });
    none();
    u2();
    window.sessionStorage.setItem('mesaas:hub-app-mode', '1');
    const { unmount: u3 } = renderBanner();
    none();
    u3();
    window.sessionStorage.clear();
    resetAppModeForTests();
    (window as unknown as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    const { unmount: u4 } = renderBanner();
    none();
    u4();
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    const { unmount: u5 } = renderBanner({}, '');
    none();
    u5();
    const { unmount: u6 } = renderBanner({}, 'https://evil.com/app/id1234567');
    none();
    u6();
    setUa('Mozilla/5.0 (Linux; Android 14; Pixel 8)');
    renderBanner();
    none();
  });
});
