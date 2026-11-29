import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearHubAccountSession, getHubAccountSession } from '../hubSession';

afterEach(() => {
  clearHubAccountSession();
  window.history.replaceState(null, '', '/');
  vi.resetModules();
});

// The import order in main.tsx (boot module before './router') cannot be unit-tested honestly;
// this checks that importing the boot module consumes the fragment and leaves history.state alone.
describe('staffHandoffBoot', () => {
  it('importing it strips the fragment, stores the session and keeps history.state', async () => {
    const T = 'abcDEF123_-abcDEF123_-xyz';
    window.history.replaceState({ k: 1 }, '', `/aurora/hub/tok#staff=${T}`);
    await import('../staffHandoffBoot');
    expect(window.location.hash).toBe('');
    expect(window.history.state).toEqual({ k: 1 });
    expect(getHubAccountSession()).toEqual({ token: T, source: 'crm' });
  });
});
