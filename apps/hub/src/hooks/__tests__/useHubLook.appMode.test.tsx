import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { HubContext } from '../../HubContext';
import { HUB_APP_FLAG_KEY, resetAppModeForTests } from '../../app/mode';
import { useHubLook } from '../useHubLook';

const wrapper = ({ children }: { children: ReactNode }) => (
  <HubContext.Provider value={{ bootstrap: { feature_hub_pauta: true } } as never}>
    {children}
  </HubContext.Provider>
);

afterEach(() => {
  window.sessionStorage.removeItem(HUB_APP_FLAG_KEY);
  resetAppModeForTests();
});

describe('useHubLook in app mode', () => {
  it('is pauta outside app mode', () => {
    expect(renderHook(() => useHubLook(), { wrapper }).result.current).toBe('pauta');
  });
  it('is classic in app mode even with feature_hub_pauta', () => {
    window.sessionStorage.setItem(HUB_APP_FLAG_KEY, '1');
    expect(renderHook(() => useHubLook(), { wrapper }).result.current).toBe('classic');
  });
});
