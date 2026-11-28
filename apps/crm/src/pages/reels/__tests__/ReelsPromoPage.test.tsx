import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

async function renderPage() {
  vi.resetModules();
  const { default: ReelsPromoPage } = await import('../ReelsPromoPage');
  render(
    <MemoryRouter>
      <ReelsPromoPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('ReelsPromoPage', () => {
  it('pede o reembolso pelo WhatsApp quando o número de suporte existe', async () => {
    vi.stubEnv('VITE_WHATSAPP_SUPPORT_NUMBER', '5511999999999');
    await renderPage();
    const cta = screen.getByRole('link', { name: 'Pedir reembolso pelo WhatsApp' });
    expect(cta.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/5511999999999\?text=/);
    expect(screen.getByText('Peça o seu reembolso pelo WhatsApp')).toBeTruthy();
  });

  it('cai no e-mail quando o número de suporte não está no build', async () => {
    vi.stubEnv('VITE_WHATSAPP_SUPPORT_NUMBER', '');
    await renderPage();
    const cta = screen.getByRole('link', { name: 'Pedir meu reembolso' });
    expect(cta.getAttribute('href')).toMatch(/^mailto:contato@mesaas\.com\.br/);
    expect(screen.getByText('Peça o seu reembolso por e-mail')).toBeTruthy();
  });
});
