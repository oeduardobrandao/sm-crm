import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ImersaoContent from '../ImersaoContent';
import { CHECKOUT_URL, PRICE, REGISTRATION_UNTIL, countdownTo } from '../imersaoData';

const at = (iso: string) => Date.parse(`${iso}-03:00`);

describe('dados da Imersão IA', () => {
  it('preço único de R$ 47 e inscrições até 18/12 às 23h59', () => {
    expect(PRICE).toBe(47);
    expect(REGISTRATION_UNTIL).toBe(at('2026-12-18T23:59:59'));
  });

  it('contagem regressiva em partes de dois dígitos', () => {
    expect(countdownTo(at('2026-12-11T23:59:59'), at('2026-12-10T22:58:49'))).toEqual({
      days: '01',
      hours: '01',
      minutes: '01',
      seconds: '10',
    });
    expect(countdownTo(0, 1)).toBeNull();
  });
});

describe('ImersaoContent', () => {
  it('mostra o mesmo preço em qualquer data das inscrições', () => {
    for (const day of ['2026-12-08T12:00:00', '2026-12-13T12:00:00', '2026-12-18T23:00:00']) {
      const html = renderToStaticMarkup(<ImersaoContent now={at(day)} />);
      expect(html).toContain('Quero entrar por R$ 47');
      expect(html).toContain(`href="${CHECKOUT_URL}"`);
      expect(html).not.toMatch(/R\$ (67|97)/);
      expect(html).not.toMatch(/lote/i);
    }
  });

  it('todo CTA de compra leva ao checkout, nunca a uma âncora da página', () => {
    const html = renderToStaticMarkup(<ImersaoContent now={at('2026-12-08T12:00:00')} />);
    // Topo, hero, cartão de preço e chamada final.
    expect(html.split(`href="${CHECKOUT_URL}"`).length - 1).toBe(4);
    expect(html).not.toContain('href="#inscricao"');
  });

  it('fecha a inscrição depois de 18/12', () => {
    const html = renderToStaticMarkup(<ImersaoContent now={at('2026-12-19T00:00:00')} />);
    expect(html).toContain('Inscrições encerradas');
    expect(html).not.toContain(`href="${CHECKOUT_URL}"`);
  });
});
