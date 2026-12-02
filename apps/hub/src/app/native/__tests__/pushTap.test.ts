import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  PUSH_TAP_KEY,
  PUSH_TAP_TTL_MS,
  clearParkedTap,
  createTapRouter,
  hubTapTarget,
  parkPushTap,
  parsePushTap,
  readParkedTap,
  routePushTap,
} from '../pushTap';
import type { HubAccountHub, HubAccountHubs } from '../../../types';
import {
  PUSH_TAP_HOLD_MS,
  isPushTapInProgress,
  pushTapBlocksAutoSkip,
  resetPushTapForTests,
} from '../../mode';

const NOW = 1_800_000_000_000;
const TOKEN = '0123456789abcdef0123456789abcdef';

function hub(over: Partial<HubAccountHub> = {}): HubAccountHub {
  return {
    cliente_id: 7,
    client_name: 'Cliente',
    workspace_name: 'Agência',
    workspace_slug: 'agencia',
    brand_color: null,
    logo_url: null,
    state: 'open',
    role: 'client',
    token: TOKEN,
    ...over,
  };
}

const answer = (hubs: HubAccountHub[]): HubAccountHubs => ({
  person_email: 'a@b.c',
  staff: false,
  hubs,
});

afterEach(() => {
  window.sessionStorage.clear();
});

// Every path hub-push-cron/handler.ts emits (oneMessage and manyMessage).
const CRON_PATHS = [
  'aprovacoes/12',
  'postagens/12',
  'aprovacoes?aba=linha',
  'mensagens',
  'aprovacoes?aba=material&pedido=5',
  'aprovacoes?aba=material',
  'briefing',
  'agenda?ocorrencia=9',
  'relatorios/2026-11',
  'aprovacoes',
  'postagens',
  'agenda',
  'relatorios',
  '',
];

const REFUSED_PATHS = [
  '/x',
  '//evil.com',
  '../x',
  'a/../../b',
  'https://evil.com',
  'javascript:alert(1)',
  'a\\b',
  '%2e%2e/x',
  ' x',
  'x#y',
];

describe('parsePushTap', () => {
  it.each(CRON_PATHS)('accepts the cron path %j', (path) => {
    expect(parsePushTap({ cliente_id: 7, path, event_id: 'e' }, NOW)).toEqual({
      clienteId: 7,
      path,
      at: NOW,
    });
  });

  it.each(REFUSED_PATHS)('refuses %j', (path) => {
    expect(parsePushTap({ cliente_id: 7, path }, NOW)).toBeNull();
  });

  it('accepts a digit-string cliente_id and refuses anything else', () => {
    expect(parsePushTap({ cliente_id: '42', path: 'agenda' }, NOW)?.clienteId).toBe(42);
    for (const bad of [0, -1, 1.5, '4a', '', null, undefined, {}, Number.MAX_SAFE_INTEGER + 1]) {
      expect(parsePushTap({ cliente_id: bad, path: 'agenda' }, NOW)).toBeNull();
    }
  });

  it('refuses non-object data and a non-string path', () => {
    expect(parsePushTap(null, NOW)).toBeNull();
    expect(parsePushTap('x', NOW)).toBeNull();
    expect(parsePushTap({ cliente_id: 7, path: 3 }, NOW)).toBeNull();
  });
});

describe('hubTapTarget', () => {
  const base = `/agencia/hub/${TOKEN}`;
  it.each(CRON_PATHS)('keeps %j under the Hub base', (path) => {
    const target = hubTapTarget(base, path);
    expect(target).toBe(path === '' ? base : `${base}/${path}`);
  });
  it.each(REFUSED_PATHS)('refuses %j', (path) => {
    expect(hubTapTarget(base, path)).toBeNull();
  });
});

describe('parked tap', () => {
  it('survives a reload, is read once and an expired one is ignored', () => {
    parkPushTap({ clienteId: 7, path: 'agenda', at: NOW });
    expect(window.sessionStorage.getItem(PUSH_TAP_KEY)).not.toBeNull();
    expect(readParkedTap(NOW + 1000)).toEqual({ clienteId: 7, path: 'agenda', at: NOW });
    clearParkedTap();
    expect(readParkedTap(NOW + 1000)).toBeNull();

    parkPushTap({ clienteId: 7, path: 'agenda', at: NOW });
    expect(readParkedTap(NOW + PUSH_TAP_TTL_MS + 1)).toBeNull();
    expect(window.sessionStorage.getItem(PUSH_TAP_KEY)).toBeNull();
  });

  it('ignores garbage in storage', () => {
    window.sessionStorage.setItem(PUSH_TAP_KEY, '{nope');
    expect(readParkedTap(NOW)).toBeNull();
    window.sessionStorage.setItem(
      PUSH_TAP_KEY,
      JSON.stringify({ clienteId: 7, path: '//x', at: NOW }),
    );
    expect(readParkedTap(NOW)).toBeNull();
  });
});

describe('routePushTap', () => {
  function deps(cached: HubAccountHub[] | null, fresh: HubAccountHub[] | Error = []) {
    return {
      getSession: vi.fn((): string | null => 'sess'),
      hubs: vi.fn(async (isFresh: boolean) => {
        if (!isFresh) {
          if (cached === null) throw new Error('not cached');
          return answer(cached);
        }
        if (fresh instanceof Error) throw fresh;
        return answer(fresh);
      }),
      navigate: vi.fn((_to: string, _state?: unknown): void => undefined),
    };
  }

  const tap = { clienteId: 7, path: 'aprovacoes/12', at: NOW };

  it('routes a cached Hub without a fetch', async () => {
    const d = deps([hub()]);
    parkPushTap(tap);
    await routePushTap(tap, d);
    expect(d.hubs).toHaveBeenCalledTimes(1);
    expect(d.hubs).toHaveBeenCalledWith(false);
    expect(d.navigate).toHaveBeenCalledWith(`/agencia/hub/${TOKEN}/aprovacoes/12`);
    expect(readParkedTap(NOW)).toBeNull();
  });

  it('a missing Hub triggers exactly one fresh fetch, then routes', async () => {
    const d = deps([], [hub()]);
    await routePushTap(tap, d);
    expect(d.hubs.mock.calls).toEqual([[false], [true]]);
    expect(d.navigate).toHaveBeenCalledWith(`/agencia/hub/${TOKEN}/aprovacoes/12`);
  });

  it('no cache at all also fetches fresh once', async () => {
    const d = deps(null, [hub()]);
    await routePushTap(tap, d);
    expect(d.hubs.mock.calls).toEqual([[false], [true]]);
    expect(d.navigate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['missing', [hub({ cliente_id: 8 })]],
    ['paused', [hub({ state: 'paused', token: undefined })]],
    ['unavailable', [hub({ state: 'unavailable', token: undefined })]],
  ] as const)('a %s Hub lands on Seus Hubs with fromHub', async (_label, hubs) => {
    const d = deps([...hubs], [...hubs]);
    parkPushTap(tap);
    await routePushTap(tap, d);
    expect(d.hubs).toHaveBeenCalledTimes(2);
    expect(d.navigate).toHaveBeenCalledWith('/hub/app', { fromHub: true });
    expect(readParkedTap(NOW)).toBeNull();
  });

  it('a failing fresh fetch lands on Seus Hubs', async () => {
    const d = deps(null, new Error('offline'));
    await routePushTap(tap, d);
    expect(d.navigate).toHaveBeenCalledWith('/hub/app', { fromHub: true });
  });

  it('no session drops the tap and clears it', async () => {
    const d = deps([hub()]);
    d.getSession.mockReturnValue(null);
    parkPushTap(tap);
    await routePushTap(tap, d);
    expect(d.navigate).not.toHaveBeenCalled();
    expect(d.hubs).not.toHaveBeenCalled();
    expect(readParkedTap(NOW)).toBeNull();
  });

  it('after a simulated reload the parked tap routes once; a second boot does not', async () => {
    parkPushTap(tap);
    // Reload: memory is gone, sessionStorage is not.
    const first = readParkedTap(NOW + 1000);
    expect(first).not.toBeNull();
    const d = deps([hub()]);
    await routePushTap(first!, d);
    expect(d.navigate).toHaveBeenCalledTimes(1);
    expect(readParkedTap(NOW + 2000)).toBeNull();
  });

  it('clears synchronously right after issuing a navigate that never settles', async () => {
    const d = deps([hub()]);
    let parkedAtCall: string | null = 'unset';
    d.navigate.mockImplementation(() => {
      parkedAtCall = window.sessionStorage.getItem(PUSH_TAP_KEY);
      // The silent update's location.assign: control never comes back to the router.
      return new Promise(() => {}) as unknown as void;
    });
    parkPushTap(tap);
    await routePushTap(tap, d);
    expect(parkedAtCall).not.toBeNull();
    expect(window.sessionStorage.getItem(PUSH_TAP_KEY)).toBeNull();
  });

  it('a second tap parked while the first route awaits the Hubs list survives', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const d = deps([hub()]);
    d.hubs.mockImplementation(async () => {
      await gate;
      return answer([hub()]);
    });
    const second = { clienteId: 8, path: 'agenda', at: NOW + 5 };
    parkPushTap(tap);
    const first = routePushTap(tap, d);
    parkPushTap(second);
    release();
    await first;
    expect(readParkedTap(NOW + 10)).toEqual(second);
  });

  it('clears an equal tap parked again (same at, cliente and path)', async () => {
    const d = deps([hub()]);
    parkPushTap({ ...tap });
    await routePushTap(tap, d);
    expect(window.sessionStorage.getItem(PUSH_TAP_KEY)).toBeNull();
  });

  it('a navigate that throws still clears and never rejects', async () => {
    const d = deps([hub()]);
    d.navigate.mockImplementation(() => {
      throw new Error('boom');
    });
    parkPushTap(tap);
    await expect(routePushTap(tap, d)).resolves.toBeUndefined();
    expect(window.sessionStorage.getItem(PUSH_TAP_KEY)).toBeNull();
  });
});

describe('createTapRouter', () => {
  afterEach(() => resetPushTapForTests());

  it('a newer tap supersedes an older one still looking up its Hub', async () => {
    let resolveFresh!: (a: HubAccountHubs) => void;
    const navigate = vi.fn();
    const route = createTapRouter({
      getSession: () => 'sess',
      async hubs(fresh) {
        if (fresh) return new Promise<HubAccountHubs>((r) => (resolveFresh = r));
        return answer([hub()]);
      },
      navigate,
    });
    // Older: cliente 8 is not cached, so it waits on the fresh fetch.
    const older = route({ clienteId: 8, path: '', at: NOW });
    const newer = route({ clienteId: 7, path: 'agenda', at: NOW + 1 });
    await newer;
    resolveFresh(answer([hub({ cliente_id: 8, token: 'f'.repeat(32) })]));
    await older;
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(`/agencia/hub/${TOKEN}/agenda`);
    expect(isPushTapInProgress()).toBe(false);
  });

  it('a lookup that never settles (offline) releases the hold after PUSH_TAP_HOLD_MS', async () => {
    vi.useFakeTimers();
    try {
      const navigate = vi.fn();
      const route = createTapRouter({
        getSession: () => 'sess',
        hubs: () => new Promise<HubAccountHubs>(() => {}),
        navigate,
      });
      void route({ clienteId: 7, path: '', at: NOW });
      expect(isPushTapInProgress()).toBe(true);
      await vi.advanceTimersByTimeAsync(PUSH_TAP_HOLD_MS - 1);
      expect(isPushTapInProgress()).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(isPushTapInProgress()).toBe(false);
      // Never navigated, so Seus Hubs may auto-skip again.
      expect(pushTapBlocksAutoSkip()).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a navigate issued after the bound still navigates', async () => {
    vi.useFakeTimers();
    try {
      let resolveCached!: (a: HubAccountHubs) => void;
      const navigate = vi.fn(() => new Promise(() => {}));
      const route = createTapRouter({
        getSession: () => 'sess',
        hubs: () => new Promise<HubAccountHubs>((r) => (resolveCached = r)),
        navigate,
      });
      void route({ clienteId: 7, path: 'agenda', at: NOW });
      await vi.advanceTimersByTimeAsync(PUSH_TAP_HOLD_MS);
      expect(isPushTapInProgress()).toBe(false);
      resolveCached(answer([hub()]));
      await vi.advanceTimersByTimeAsync(0);
      expect(navigate).toHaveBeenCalledWith(`/agencia/hub/${TOKEN}/agenda`);
      expect(isPushTapInProgress()).toBe(false);
      expect(pushTapBlocksAutoSkip()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('issuing the navigate restarts the bound from the navigate', async () => {
    vi.useFakeTimers();
    try {
      let resolveCached!: (a: HubAccountHubs) => void;
      const route = createTapRouter({
        getSession: () => 'sess',
        hubs: () => new Promise<HubAccountHubs>((r) => (resolveCached = r)),
        navigate: () => new Promise(() => {}),
      });
      void route({ clienteId: 7, path: '', at: NOW });
      await vi.advanceTimersByTimeAsync(PUSH_TAP_HOLD_MS - 1000);
      resolveCached(answer([hub()]));
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(PUSH_TAP_HOLD_MS - 1);
      expect(isPushTapInProgress()).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(isPushTapInProgress()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
