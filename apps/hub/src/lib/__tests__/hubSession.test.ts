import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HUB_ACCOUNT_SESSION_KEY,
  HUB_SESSION_STORAGE_KEY,
  clearHubAccountSession,
  clearHubSession,
  getHubAccountSession,
  getHubSession,
  resetSkippedLinksForTests,
  resolveSentSession,
  setHubAccountSession,
  setHubSession,
  skipAccountSessionForLink,
} from '../hubSession';

describe('hubSession', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('round-trips the token under the documented key', () => {
    expect(getHubSession()).toBeNull();
    setHubSession('sess-1');
    expect(getHubSession()).toBe('sess-1');
    expect(window.localStorage.getItem(HUB_SESSION_STORAGE_KEY)).toBe('sess-1');
    clearHubSession();
    expect(getHubSession()).toBeNull();
    expect(window.localStorage.getItem(HUB_SESSION_STORAGE_KEY)).toBeNull();
  });

  describe('on a Hub link', () => {
    const A = '/agencia/hub/0123456789abcdef0123456789abcdef';
    const A_HYPHENATED = '/agencia/hub/01234567-89ab-cdef-0123-456789abcdef/postagens';
    const B = '/outra/hub/ffffffffffffffffffffffffffffffff';
    const KEY_A = `${HUB_SESSION_STORAGE_KEY}:01234567-89ab-cdef-0123-456789abcdef`;

    afterEach(() => window.history.replaceState(null, '', '/'));

    it('keeps one entry per link, so a second Hub never reads or clears the first one', () => {
      window.history.replaceState(null, '', A);
      setHubSession('sess-a');
      expect(window.localStorage.getItem(KEY_A)).toBe('sess-a');

      window.history.replaceState(null, '', B);
      expect(getHubSession()).toBeNull();
      clearHubSession();

      window.history.replaceState(null, '', A);
      expect(getHubSession()).toBe('sess-a');
    });

    it('shares the entry between the compact link and the old hyphenated one', () => {
      window.history.replaceState(null, '', A);
      setHubSession('sess-a');
      window.history.replaceState(null, '', A_HYPHENATED);
      expect(getHubSession()).toBe('sess-a');
    });

    it('moves a session stored under the old shared key to the first Hub opened', () => {
      window.localStorage.setItem(HUB_SESSION_STORAGE_KEY, 'legacy');
      window.history.replaceState(null, '', A);
      expect(getHubSession()).toBe('legacy');
      expect(window.localStorage.getItem(KEY_A)).toBe('legacy');
      expect(window.localStorage.getItem(HUB_SESSION_STORAGE_KEY)).toBeNull();

      window.history.replaceState(null, '', B);
      expect(getHubSession()).toBeNull();
    });
  });

  it('reads as null and never throws when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getHubSession()).toBeNull();
    expect(() => setHubSession('x')).not.toThrow();
    expect(() => clearHubSession()).not.toThrow();
  });

  describe('account session', () => {
    const A = '/agencia/hub/0123456789abcdef0123456789abcdef';
    const B = '/outra/hub/ffffffffffffffffffffffffffffffff';
    afterEach(() => {
      window.history.replaceState(null, '', '/');
      window.sessionStorage.clear();
      resetSkippedLinksForTests();
    });

    it('account session: round trip, malformed JSON reads as null, storage that throws reads as null', () => {
      expect(getHubAccountSession()).toBeNull();
      setHubAccountSession({ token: 't1', source: 'crm', crmUserId: 'u1' });
      expect(getHubAccountSession()).toEqual({ token: 't1', source: 'crm', crmUserId: 'u1' });
      clearHubAccountSession();
      expect(getHubAccountSession()).toBeNull();

      window.localStorage.setItem(HUB_ACCOUNT_SESSION_KEY, '{nope');
      expect(getHubAccountSession()).toBeNull();
      window.localStorage.setItem(
        HUB_ACCOUNT_SESSION_KEY,
        JSON.stringify({ token: '', source: 'crm' }),
      );
      expect(getHubAccountSession()).toBeNull();
      window.localStorage.setItem(
        HUB_ACCOUNT_SESSION_KEY,
        JSON.stringify({ token: 'x', source: 'other' }),
      );
      expect(getHubAccountSession()).toBeNull();

      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      expect(getHubAccountSession()).toBeNull();
      expect(() => setHubAccountSession({ token: 'x', source: 'login' })).not.toThrow();
      expect(() => clearHubAccountSession()).not.toThrow();
      expect(resolveSentSession()).toBeNull();
    });

    it('resolveSentSession: crm account session beats a per-link entry', () => {
      window.history.replaceState(null, '', A);
      setHubSession('link-s');
      setHubAccountSession({ token: 'acc', source: 'crm' });
      expect(resolveSentSession()).toEqual({ token: 'acc', from: 'account-crm' });
    });

    it('resolveSentSession: per-link entry beats a login account session', () => {
      window.history.replaceState(null, '', A);
      setHubSession('link-s');
      setHubAccountSession({ token: 'acc', source: 'login' });
      expect(resolveSentSession()).toEqual({ token: 'link-s', from: 'link' });
    });

    it('resolveSentSession: login account session is used when the link has no entry', () => {
      window.history.replaceState(null, '', A);
      setHubAccountSession({ token: 'acc', source: 'login' });
      expect(resolveSentSession()).toEqual({ token: 'acc', from: 'account-login' });
      window.history.replaceState(null, '', '/');
      expect(resolveSentSession()).toEqual({ token: 'acc', from: 'account-login' });
    });

    it('resolveSentSession: skipAccountSessionForLink removes the account session for that link only', () => {
      setHubAccountSession({ token: 'acc', source: 'crm' });
      window.history.replaceState(null, '', A);
      skipAccountSessionForLink('01234567-89ab-cdef-0123-456789abcdef', 'acc');
      expect(resolveSentSession()).toBeNull();
      // compact form of the same link is the same link
      window.history.replaceState(null, '', B);
      expect(resolveSentSession()).toEqual({ token: 'acc', from: 'account-crm' });
      window.history.replaceState(null, '', A);
      expect(resolveSentSession()).toBeNull();
    });

    it('the skip holds only for the refused token: a crm session, then a new login, on that link are sent', () => {
      window.history.replaceState(null, '', A);
      setHubAccountSession({ token: 'tokX', source: 'login' });
      skipAccountSessionForLink('01234567-89ab-cdef-0123-456789abcdef', 'tokX');
      expect(resolveSentSession()).toBeNull();
      setHubAccountSession({ token: 'crmT', source: 'crm' });
      expect(resolveSentSession()).toEqual({ token: 'crmT', from: 'account-crm' });
      setHubAccountSession({ token: 'tokY', source: 'login' });
      expect(resolveSentSession()).toEqual({ token: 'tokY', from: 'account-login' });
    });

    it('a skip written to sessionStorage is honoured after the module is re-imported', async () => {
      setHubAccountSession({ token: 'acc', source: 'crm' });
      skipAccountSessionForLink('01234567-89ab-cdef-0123-456789abcdef', 'acc');
      expect(window.sessionStorage.getItem('mesaas:hub-skip-account')).not.toContain('acc"');
      vi.resetModules();
      const fresh = await import('../hubSession');
      window.history.replaceState(null, '', A);
      expect(fresh.resolveSentSession()).toBeNull();
    });
  });
});
