import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PoliticaPage from '../PoliticaPage';

const launch = vi.hoisted(() => ({ live: true }));
vi.mock('../../../lib/googleLegalLaunch', () => ({
  get GOOGLE_LEGAL_TEXT_LIVE() {
    return launch.live;
  },
  legalNetworkList: () =>
    launch.live ? 'Instagram, TikTok, YouTube e Google Meu Negócio' : 'Instagram e TikTok',
}));

function renderPage() {
  return render(
    <MemoryRouter>
      <PoliticaPage />
    </MemoryRouter>,
  );
}

function section3(
  name = '3. Contas de redes sociais conectadas (Instagram, TikTok, YouTube e Google Meu Negócio)',
) {
  const heading = screen.getByRole('heading', { level: 2, name });
  return heading.parentElement as HTMLElement;
}

describe('PoliticaPage, Google text live', () => {
  beforeEach(() => {
    launch.live = true;
  });

  it('retitles section 3 to include YouTube and Google Meu Negócio', () => {
    renderPage();
    expect(section3()).toBeTruthy();
  });

  it('links the YouTube Terms, Google Privacy Policy and Google permissions page', () => {
    renderPage();
    const section = within(section3());
    for (const href of [
      'https://www.youtube.com/t/terms',
      'https://policies.google.com/privacy',
      'https://myaccount.google.com/permissions',
      'https://developers.google.com/terms/api-services-user-data-policy',
    ]) {
      const link = section.getAllByRole('link').find((a) => a.getAttribute('href') === href);
      expect(link, href).toBeDefined();
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link?.getAttribute('target')).toBe('_blank');
    }
    expect(section.getByText(/O Mesaas usa os Serviços de API do YouTube/)).toBeTruthy();
  });

  it('states the Limited Use disclosure Google verification asks for', () => {
    renderPage();
    expect(section3().textContent).toMatch(
      /O uso e a transferência, pelo Mesaas, de informações recebidas das APIs do Google seguem a Política de Dados do Usuário dos Serviços de API do Google \(Google API Services User Data Policy\), incluindo os requisitos de Uso Limitado \(Limited Use\)\./,
    );
  });

  it('states the retention windows', () => {
    renderPage();
    const text = section3().textContent ?? '';
    expect(text).toMatch(
      /Ao desconectar \(no Mesaas ou no Google\), os dados do YouTube, inclusive os que estão em relatórios já gerados, são apagados em até 7 dias/,
    );
    expect(text).toMatch(
      /histórico do Google Meu Negócio é apagado 30 dias após a desconexão, mas os números e as avaliações em destaque que já estão em relatórios gerados permanecem nesses relatórios/,
    );
    expect(text).toMatch(/nome de exibição de quem avaliou/);
  });

  it('has no em dashes in the section copy', () => {
    renderPage();
    expect(section3().textContent).not.toContain('—');
  });
});

describe('PoliticaPage, Instagram benchmark paragraph', () => {
  it('describes the aggregated, anonymous peer benchmark use of Instagram metrics', () => {
    const { container } = renderPage();
    const expected =
      'Usamos esses dados para mostrar o desempenho da conta ao seu workspace e para publicar na conta conectada o conteúdo que você ou o seu cliente aprovou e agendou no Mesaas. As métricas de contas do Instagram conectadas também entram, de forma agregada e anônima, no cálculo de referências de comparação por tamanho de conta (por exemplo, a taxa de engajamento típica de contas de 5 mil a 20 mil seguidores). Uma referência só aparece quando reúne pelo menos 30 contas e nunca identifica uma conta, um cliente ou uma agência. Não vendemos esses dados nem os usamos para publicidade.';
    const paragraphs = Array.from(container.querySelectorAll('p')).map((p) =>
      (p.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(paragraphs).toContain(expected);
    const oldSentence = ['somente', 'para mostrar o desempenho da conta'].join(' ');
    expect(container.textContent).not.toContain(oldSentence);
  });
});

describe('PoliticaPage, Instagram messages', () => {
  // Matches what instagram-webhook does (selectStoryOptIns + 30-day purge): change both together.
  it('says which messages are received, stored and discarded', () => {
    renderPage();
    const text = (section3().textContent ?? '').replace(/\s+/g, ' ');
    expect(text).toContain('Guardamos essas respostas por até 30 dias');
    expect(text).toContain(
      'nossos servidores também recebem as mensagens diretas das outras contas do Instagram conectadas ao Mesaas',
    );
    expect(text).toContain(
      'são descartadas automaticamente assim que chegam: não gravamos o conteúdo nem quem enviou',
    );
  });
});

describe('PoliticaPage, Google text not launched', () => {
  beforeEach(() => {
    launch.live = false;
  });

  it('names only Instagram and TikTok and says nothing about Google', () => {
    const { container } = renderPage();
    const section = section3('3. Contas de redes sociais conectadas (Instagram e TikTok)');
    expect(section.textContent).not.toMatch(/YouTube|Google/);
    expect(container.textContent).not.toMatch(/YouTube|Google Meu Negócio|7 dias/);
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs.some((h) => h?.includes('google.com') || h?.includes('youtube.com'))).toBe(false);
  });
});
