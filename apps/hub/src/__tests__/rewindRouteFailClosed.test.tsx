// The Hub `rewind` route opens only when `hub-rewind` answers with a published rewind for this
// workspace. Switched off (404 rewind_disabled, read as null), nothing published, or a failed
// fetch: a direct visit goes back to the Hub home, in both shells, with no empty state.
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state: { query: { isPending: boolean; data: unknown } } = {
  query: { isPending: false, data: null },
};
vi.mock('../hooks/useHubRewind', () => ({
  useHubRewind: () => ({ query: state.query, lang: 'pt' }),
}));

import { RewindPage } from '../pages/RewindPage';
import { RewindAppPage } from '../app/pages/RewindAppPage';

const BASE = '/ws/hub/tok';

function renderAt(page: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[`${BASE}/rewind`]}>
      <Routes>
        <Route path={`${BASE}/rewind`} element={page} />
        <Route path={BASE} element={<p>hub home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe.each([
  ['web', <RewindPage key="web" />],
  ['app', <RewindAppPage key="app" />],
])('Hub rewind route (%s)', (_name, page) => {
  beforeEach(() => {
    state.query = { isPending: false, data: null };
  });

  it('no rewind for this workspace goes back to the home', () => {
    renderAt(page);
    expect(screen.getByText('hub home')).toBeInTheDocument();
  });

  it('a failed fetch goes back too', () => {
    state.query = { isPending: false, data: undefined };
    renderAt(page);
    expect(screen.getByText('hub home')).toBeInTheDocument();
  });

  it('stays while loading', () => {
    state.query = { isPending: true, data: undefined };
    renderAt(page);
    expect(screen.queryByText('hub home')).not.toBeInTheDocument();
  });
});
