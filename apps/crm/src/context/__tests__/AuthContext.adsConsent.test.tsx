import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockMaybeSingle, mockMembershipGetUser, mockGetContaId, syncSpy } = vi.hoisted(() => ({
  mockMaybeSingle: vi.fn(),
  mockMembershipGetUser: vi.fn(),
  mockGetContaId: vi.fn(),
  syncSpy: vi.fn(async () => {}),
}));

vi.mock('../../lib/supabase');
vi.mock('../../store/core', () => ({
  supabase: {
    auth: { getUser: mockMembershipGetUser },
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }) }),
    }),
  },
  getContaId: mockGetContaId,
}));
vi.mock('../../lib/analytics', () => ({
  identifyWorkspaceUser: vi.fn(),
  resetAnalytics: vi.fn(),
}));
vi.mock('../../lib/adsConsentSync', () => ({ syncAdsConsent: syncSpy }));

import * as supabaseModule from '../../lib/supabase';
import { AuthProvider, useAuth } from '../AuthContext';
import { seedConsent } from '../../test/consent';

type Mocked = typeof supabaseModule & {
  __resetSupabaseMock: () => void;
  __setCurrentUser: (user: { id: string } | null) => void;
  __setCurrentProfile: (profile: Record<string, unknown> | null) => void;
};
const mocked = supabaseModule as Mocked;

function Probe() {
  const auth = useAuth();
  return <span data-testid="user">{auth.user?.id ?? 'anon'}</span>;
}

describe('AuthProvider ads consent sync', () => {
  beforeEach(() => {
    syncSpy.mockClear();
    localStorage.clear();
    mocked.__resetSupabaseMock();
  });

  it('never runs before the session resolves, so a signed-in visitor is not read as signed out', async () => {
    seedConsent({ marketing: false });
    mocked.__setCurrentUser({ id: 'user-1' });
    mocked.__setCurrentProfile({ id: 'user-1', nome: 'Ana', role: 'owner', conta_id: 'c1' });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(syncSpy).toHaveBeenCalled());
    expect(screen.getByTestId('user')).toHaveTextContent('user-1');
    for (const [args] of syncSpy.mock.calls as unknown as Array<[{ userId: string | null }]>) {
      expect(args.userId).toBe('user-1');
    }
  });
});
