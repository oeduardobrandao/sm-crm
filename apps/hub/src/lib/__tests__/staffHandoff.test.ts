import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHubAccountSession, clearHubAccountSession, resolveSentSession } from '../hubSession';
import { consumeStaffHandoff } from '../staffHandoff';

const TOKEN = 'abcDEF123_-abcDEF123_-xyz';

beforeEach(() => {
  clearHubAccountSession();
  window.history.replaceState(null, '', '/aurora/hub/tok');
});
afterEach(() => {
  vi.unstubAllEnvs();
  clearHubAccountSession();
  window.history.replaceState(null, '', '/');
});

describe('consumeStaffHandoff', () => {
  it('dev: #staff=<token> is stored as a crm account session and removed from the URL', () => {
    vi.stubEnv('DEV', true);
    window.history.replaceState(null, '', `/aurora/hub/tok?x=1#staff=${TOKEN}`);
    consumeStaffHandoff();
    expect(getHubAccountSession()).toEqual({ token: TOKEN, source: 'crm' });
    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/aurora/hub/tok?x=1');
  });

  it('production build: the fragment is ignored (left untouched), nothing is stored or sent', () => {
    vi.stubEnv('DEV', false);
    window.history.replaceState(null, '', `/aurora/hub/tok#staff=${TOKEN}`);
    consumeStaffHandoff();
    expect(getHubAccountSession()).toBeNull();
    expect(resolveSentSession()).toBeNull();
    expect(window.location.hash).toBe(`#staff=${TOKEN}`);
  });

  it('a fragment that does not match is ignored', () => {
    vi.stubEnv('DEV', true);
    for (const hash of [
      '#staff=short',
      '#staff=' + 'a'.repeat(201),
      `#staff=${TOKEN}&x=1`,
      '#other=1',
    ]) {
      window.history.replaceState(null, '', `/aurora/hub/tok${hash}`);
      consumeStaffHandoff();
      expect(getHubAccountSession()).toBeNull();
      expect(window.location.hash).toBe(hash);
    }
  });
});
