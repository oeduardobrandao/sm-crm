import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../PostAppPage', () => ({
  PostAppPage: ({ parent }: { parent: string }) => <div>Post screen under {parent}</div>,
}));
vi.mock('../AprovacoesAppPage', () => ({ AprovacoesAppPage: () => <div>Aprovações list</div> }));
vi.mock('../../../pages/PostagensPage', () => ({ PostagensPage: () => <div>Web Postagens</div> }));

import { AprovacoesRoute } from '../AprovacoesRoute';
import { PostagensRoute } from '../PostagensRoute';

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/:workspace/hub/:token">
          <Route path="aprovacoes/:postId?" element={<AprovacoesRoute />} />
          <Route path="postagens/:postId?" element={<PostagensRoute />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('post routes in app mode', () => {
  it('aprovacoes with an id is the Post screen', () => {
    at('/w/hub/t/aprovacoes/5');
    expect(screen.getByText('Post screen under aprovacoes')).toBeInTheDocument();
  });
  it('aprovacoes without an id is the native list', () => {
    at('/w/hub/t/aprovacoes');
    expect(screen.getByText('Aprovações list')).toBeInTheDocument();
  });
  it('postagens with an id (even a bad one) is the Post screen', () => {
    at('/w/hub/t/postagens/abc');
    expect(screen.getByText('Post screen under postagens')).toBeInTheDocument();
  });
  it('postagens without an id is the web page', async () => {
    at('/w/hub/t/postagens');
    expect(await screen.findByText('Web Postagens')).toBeInTheDocument();
  });
});
