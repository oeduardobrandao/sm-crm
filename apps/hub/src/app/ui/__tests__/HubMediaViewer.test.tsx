import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const unsaved = vi.fn();
vi.mock('@mesaas/app-lifecycle', () => ({ useUnsavedWork: (v: boolean) => unsaved(v) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

/** The last fake <video>: tests drive its clock. */
let fakeVideo: HTMLVideoElement | null = null;
vi.mock('@mesaas/ui/VideoPlayer', () => ({
  VideoPlayer: (p: { onVideoElement?: (el: HTMLVideoElement | null) => void }) => (
    <video
      data-testid="fake-video"
      ref={(el) => {
        if (el && el !== fakeVideo) {
          let t = 0;
          Object.defineProperty(el, 'currentTime', {
            configurable: true,
            get: () => t,
            set: (v: number) => {
              t = v;
            },
          });
          Object.defineProperty(el, 'duration', { configurable: true, value: 60 });
          Object.defineProperty(el, 'readyState', { configurable: true, value: 1 });
          el.pause = vi.fn();
          fakeVideo = el;
        }
        p.onVideoElement?.(el);
      }}
    />
  ),
}));
vi.mock('../../../components/posts/mediaNotes/MediaPinLayer', () => ({
  MediaPinLayer: (p: {
    placing: boolean;
    linkId: number;
    onPlace: (pt: { x: number; y: number }) => void;
  }) =>
    p.placing ? (
      <button
        type="button"
        data-testid={`place-${p.linkId}`}
        onClick={() => p.onPlace({ x: 0.25, y: 0.75 })}
      >
        place
      </button>
    ) : (
      <span data-testid={`pins-${p.linkId}`} />
    ),
}));

import { i18n } from '@mesaas/i18n';
import ptHubApp from '../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../packages/i18n/locales/pt/hubPosts.json';
import { HubContext } from '../../../HubContext';
import type { HubMediaNote } from '../../../types';
import { HubMediaViewer } from '../HubMediaViewer';
import type { ViewerItem } from '../viewer/viewerItems';

beforeAll(async () => {
  i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
  i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
  await i18n.changeLanguage('pt');
});
beforeEach(() => {
  unsaved.mockClear();
  fakeVideo = null;
});
afterEach(() => vi.restoreAllMocks());

const IMG = (id: number, i: number): ViewerItem => ({
  id,
  kind: 'image',
  url: `https://x.test/${id}.jpg`,
  hls: null,
  poster: null,
  width: 1080,
  height: 1350,
  lost: false,
  alt: `Mídia ${i + 1}`,
});
const VID: ViewerItem = {
  id: 300,
  kind: 'video',
  url: 'https://x.test/v.mp4',
  hls: null,
  poster: null,
  width: 1080,
  height: 1920,
  lost: false,
  alt: 'Mídia 3',
};
const ITEMS = [IMG(100, 0), IMG(200, 1), VID];

function note(over: Partial<HubMediaNote>): HubMediaNote {
  return {
    id: 1,
    post_id: 9,
    media_kind: 'image',
    link_id: 200,
    slide_index: 1,
    is_previous_version: false,
    t_seconds: null,
    x: 0.5,
    y: 0.5,
    author: 'client',
    author_name: null,
    body: 'Trocar a cor',
    status: 'open',
    resolved_at: null,
    created_at: '2026-11-01T12:00:00Z',
    replies: [],
    ...over,
  };
}
const NOTES = [
  note({ id: 1 }),
  note({
    id: 2,
    media_kind: 'video',
    link_id: 300,
    slide_index: 2,
    t_seconds: 30,
    x: null,
    y: null,
    body: 'Cortar aqui',
  }),
];

function Harness({
  initialIndex = 0,
  list = NOTES,
  writable = true,
  withNotes = true,
  readOnly = false,
  write = vi.fn().mockResolvedValue(undefined),
  reply = vi.fn().mockResolvedValue(undefined),
  onOpenChange,
}: {
  initialIndex?: number;
  list?: HubMediaNote[];
  writable?: boolean;
  withNotes?: boolean;
  readOnly?: boolean;
  write?: ReturnType<typeof vi.fn>;
  reply?: ReturnType<typeof vi.fn>;
  onOpenChange?: (o: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  const tree: ReactNode = (
    <MemoryRouter>
      <span data-testid="viewer-state">{open ? 'open' : 'closed'}</span>
      <HubMediaViewer
        open={open}
        onOpenChange={(o) => {
          onOpenChange?.(o);
          setOpen(o);
        }}
        items={ITEMS}
        initialIndex={initialIndex}
        notes={withNotes ? { list, writable, write, reply } : undefined}
      />
    </MemoryRouter>
  );
  return readOnly ? (
    <HubContext.Provider value={{ readOnly: true } as never}>{tree}</HubContext.Provider>
  ) : (
    tree
  );
}

function viewer() {
  return screen.getByRole('dialog', { name: /Mídia/ });
}

describe('HubMediaViewer', () => {
  it('moves between items by swipe and by the arrows', () => {
    render(<Harness />);
    expect(within(viewer()).getByText('1 / 3')).toBeInTheDocument();
    const stage = document.querySelector('.hub-app-viewer__stage')!;
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 200 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 150, clientY: 210 }] });
    expect(within(viewer()).getByText('2 / 3')).toBeInTheDocument();
    // A vertical drag does not move.
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 240, clientY: 400 }] });
    expect(within(viewer()).getByText('2 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(within(viewer()).getByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
  });

  it('a tap on an image opens the composer at that spot and sends x and y', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    render(<Harness write={write} />);
    fireEvent.click(screen.getByTestId('place-100'));
    expect(
      await screen.findByRole('dialog', { name: 'Comentário no ponto marcado do slide 1' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Mais luz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith({ link_id: 100, x: 0.25, y: 0.75, body: 'Mais luz' }),
    );
  });

  it('"Comentar o slide inteiro" sends no spot', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    render(<Harness write={write} initialIndex={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comentar o slide inteiro' }));
    expect(
      await screen.findByRole('dialog', { name: 'Comentário sobre o slide 2 inteiro' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Outra foto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith({ link_id: 200, body: 'Outra foto' }));
  });

  it('video: "Comentar em 0:42" pauses and sends t_seconds rounded to 0.01 s', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    render(<Harness write={write} initialIndex={2} />);
    act(() => {
      fakeVideo!.currentTime = 42.004;
      fakeVideo!.dispatchEvent(new Event('timeupdate'));
    });
    // An image tap would place; on a video the player owns the tap.
    expect(screen.queryByTestId('place-300')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Comentar em 0:42' }));
    expect(fakeVideo!.pause).toHaveBeenCalled();
    expect(await screen.findByRole('dialog', { name: 'Comentário em 0:42' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Corta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith({ link_id: 300, t_seconds: 42, body: 'Corta' }),
    );
  });

  it('video: "Marcar um ponto" then a tap sends the moment and the spot (Review Focus 1)', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    render(<Harness write={write} initialIndex={2} />);
    act(() => {
      fakeVideo!.currentTime = 12.345;
    });
    const mark = screen.getByRole('button', { name: 'Marcar um ponto' });
    fireEvent.click(mark);
    expect(mark).toHaveAttribute('aria-pressed', 'true');
    expect(fakeVideo!.pause).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('place-300'));
    expect(
      await screen.findByRole('dialog', { name: 'Comentário em 0:12, no ponto marcado' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Aqui' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith({
        link_id: 300,
        t_seconds: 12.35,
        x: 0.25,
        y: 0.75,
        body: 'Aqui',
      }),
    );
  });

  it('the spot mode resets when the item changes', () => {
    render(<Harness initialIndex={2} />);
    fireEvent.click(screen.getByRole('button', { name: 'Marcar um ponto' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(screen.getByRole('button', { name: 'Marcar um ponto' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('shows video notes as markers that seek on tap', () => {
    render(<Harness initialIndex={2} />);
    act(() => {
      fakeVideo!.dispatchEvent(new Event('loadedmetadata'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Comentário em 0:30' }));
    expect(fakeVideo!.currentTime).toBe(30);
  });

  it('"Comentários (n)" opens the list; a jump changes the slide or seeks the video', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (2)' }));
    fireEvent.click(await screen.findByRole('button', { name: /Trocar a cor/ }));
    await waitFor(() => expect(within(viewer()).getByText('2 / 3')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Comentários (2)' }));
    fireEvent.click(await screen.findByRole('button', { name: /Cortar aqui/ }));
    await waitFor(() => expect(within(viewer()).getByText('3 / 3')).toBeInTheDocument());
    await waitFor(() => expect(fakeVideo!.currentTime).toBe(30));
  });

  it('a reply from the list goes through reply', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    render(<Harness reply={reply} list={[NOTES[0]]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (1)' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Responder' }), {
      target: { value: 'Obrigado' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
    await waitFor(() => expect(reply).toHaveBeenCalledWith(1, 'Obrigado'));
  });

  it('without notes there is no toolbar and no pins', () => {
    render(<Harness withNotes={false} />);
    expect(document.querySelector('.hub-app-viewer__toolbar')).toBeNull();
    expect(screen.queryByTestId('place-100')).toBeNull();
    expect(screen.queryByTestId('pins-100')).toBeNull();
  });

  it('staff can read the notes but has no composer and no reply', async () => {
    render(<Harness readOnly />);
    expect(screen.queryByTestId('place-100')).toBeNull();
    expect(screen.getByTestId('pins-100')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comentar o slide inteiro' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (2)' }));
    expect(await screen.findByRole('button', { name: /Trocar a cor/ })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Review Focus 2: an unsent note asks; cancel keeps sheet and viewer, confirm keeps the viewer', async () => {
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByTestId('place-100'));
    const box = await screen.findByRole('textbox');
    fireEvent.change(box, { target: { value: 'meio texto' } });
    expect(unsaved).toHaveBeenLastCalledWith(true);

    fireEvent.keyDown(box, { key: 'Escape' });
    expect(await screen.findByText('Descartar as alterações não enviadas?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.queryByText('Descartar as alterações não enviadas?')).toBeNull(),
    );
    expect(screen.getByRole('textbox')).toHaveValue('meio texto');
    expect(screen.getByTestId('viewer-state')).toHaveTextContent('open');

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(screen.getByTestId('viewer-state')).toHaveTextContent('open');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(unsaved).toHaveBeenLastCalledWith(false);

    // The next close does close the viewer.
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps the slide when initialIndex changes while open, and uses it on reopen', () => {
    function Moving() {
      const [open, setOpen] = useState(true);
      const [start, setStart] = useState(0);
      return (
        <MemoryRouter>
          <button type="button" onClick={() => setStart(1)}>
            move
          </button>
          <button type="button" onClick={() => setOpen((o) => !o)}>
            toggle
          </button>
          <HubMediaViewer open={open} onOpenChange={setOpen} items={ITEMS} initialIndex={start} />
        </MemoryRouter>
      );
    }
    render(<Moving />);
    expect(within(viewer()).getByText('1 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByText('move'));
    expect(within(viewer()).getByText('1 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByText('toggle'));
    fireEvent.click(screen.getByText('toggle'));
    expect(within(viewer()).getByText('2 / 3')).toBeInTheDocument();
  });

  it('a refetch that drops media while open keeps the slide on the last item left', () => {
    function Shrinking() {
      const [items, setItems] = useState(ITEMS);
      return (
        <MemoryRouter>
          <button type="button" onClick={() => setItems(ITEMS.slice(0, 2))}>
            shrink
          </button>
          <HubMediaViewer open onOpenChange={() => undefined} items={items} initialIndex={2} />
        </MemoryRouter>
      );
    }
    render(<Shrinking />);
    expect(within(viewer()).getByText('3 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByText('shrink'));
    expect(within(viewer()).getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByTestId('viewer-item')).toHaveAttribute('data-kind', 'image');
  });

  it('a failed image asks for fresh URLs once, then shows the item as unavailable', () => {
    const onStaleUrl = vi.fn();
    render(
      <MemoryRouter>
        <HubMediaViewer
          open
          onOpenChange={() => undefined}
          items={ITEMS}
          initialIndex={0}
          onStaleUrl={onStaleUrl}
        />
      </MemoryRouter>,
    );
    fireEvent.error(document.querySelector('.hub-app-viewer__img')!);
    expect(onStaleUrl).toHaveBeenCalledTimes(1);
    // The refetched URL fails too: no second refetch, the item reads as unavailable.
    fireEvent.error(document.querySelector('.hub-app-viewer__img')!);
    expect(onStaleUrl).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.hub-app-viewer__img')).toBeNull();
    expect(screen.getByTestId('viewer-item')).not.toHaveAttribute('data-kind');
  });

  it('a jump with an unsent reply asks first, and jumps after the discard', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (2)' }));
    const replies = await screen.findAllByRole('textbox', { name: 'Responder' });
    fireEvent.change(replies[0], { target: { value: 'meia resposta' } });
    fireEvent.click(screen.getByRole('button', { name: /Trocar a cor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(within(viewer()).getByText('2 / 3')).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('the close button is refused while a sheet is open', async () => {
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comentários (2)' }));
    await screen.findByRole('button', { name: /Trocar a cor/ });
    // The sheet is modal; the frame's own close is the parent's last line of defence.
    const close = document.querySelector<HTMLButtonElement>('.hub-app-viewer__close')!;
    fireEvent.click(close);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
