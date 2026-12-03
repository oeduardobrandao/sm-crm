import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: () => undefined }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../components/posts/mediaNotes/MediaPinLayer', () => ({
  MediaPinLayer: (p: { placing: boolean; onPlace: (pt: { x: number; y: number }) => void }) =>
    p.placing ? (
      <button type="button" data-testid="place" onClick={() => p.onPlace({ x: 0.5, y: 0.5 })}>
        place
      </button>
    ) : null,
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { HubMediaViewer } from '../HubMediaViewer';
import type { ViewerItem } from '../viewer/viewerItems';

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
  await i18n.changeLanguage('pt');
});
beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

const ITEMS: ViewerItem[] = [
  {
    id: 100,
    kind: 'image',
    url: 'https://x.test/a.jpg',
    hls: null,
    poster: null,
    width: 1080,
    height: 1350,
    lost: false,
    alt: 'Mídia 1',
  },
];

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        abrir
      </button>
      <HubMediaViewer
        open={open}
        onOpenChange={setOpen}
        items={ITEMS}
        initialIndex={0}
        notes={{ list: [], writable: true, write: vi.fn(), reply: vi.fn() }}
      />
    </>
  );
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));
// Radix hides the layers under a modal sheet from the accessibility tree: query the DOM.
const viewerEl = () => document.querySelector('.hub-app-viewer');
const confirmText = 'Descartar as alterações não enviadas?';

describe('HubMediaViewer history on a browser router (Review Focus 2)', () => {
  it('Back with an unsent note asks; Back cancels; discard keeps the viewer; Back then closes it', async () => {
    window.history.replaceState(null, '', '/ws/hub/tok/postagens/9');
    const router = createBrowserRouter([{ path: '*', element: <Page /> }]);
    render(<RouterProvider router={router} />);

    fireEvent.click(screen.getByText('abrir'));
    await settle(); // the frame's push is deferred to a microtask
    fireEvent.click(screen.getByTestId('place'));
    const box = await screen.findByRole('textbox');
    fireEvent.change(box, { target: { value: 'meio texto' } });

    // Back: the sheet refuses (text), the confirm asks, the viewer stays.
    act(() => window.history.back());
    await settle();
    expect(await screen.findByText(confirmText)).toBeInTheDocument();
    expect(viewerEl()).not.toBeNull();

    // Back again: the confirm closes, the sheet and its text remain, the viewer too.
    act(() => window.history.back());
    await settle();
    await waitFor(() => expect(screen.queryByText(confirmText)).toBeNull());
    expect(screen.getByRole('textbox')).toHaveValue('meio texto');
    expect(viewerEl()).not.toBeNull();

    // Back, then discard: the sheet closes, the viewer stays.
    act(() => window.history.back());
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await settle();
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(viewerEl()).not.toBeNull();

    // The next Back closes the viewer, and the page is still the post.
    act(() => window.history.back());
    await settle();
    await waitFor(() => expect(viewerEl()).toBeNull());
    expect(window.location.pathname).toBe('/ws/hub/tok/postagens/9');
  });
});
