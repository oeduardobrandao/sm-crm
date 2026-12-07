import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ImersaoContent from '../ImersaoContent';
import { CHECKOUT_URL, countdownTo, currentLot, nextLot } from '../imersaoData';

const at = (iso: string) => Date.parse(`${iso}-03:00`);

describe('lotes da Imersão IA', () => {
  it('troca de lote no último segundo de cada data', () => {
    expect(currentLot(at('2026-12-07T10:00:00'))?.price).toBe(47);
    expect(currentLot(at('2026-12-11T23:59:59'))?.price).toBe(47);
    expect(currentLot(at('2026-12-12T00:00:00'))?.price).toBe(67);
    expect(currentLot(at('2026-12-17T08:00:00'))?.price).toBe(97);
    expect(currentLot(at('2026-12-19T00:00:00'))).toBeNull();
  });

  it('o último lote não tem próximo', () => {
    const last = currentLot(at('2026-12-18T12:00:00'))!;
    expect(nextLot(last)).toBeNull();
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
  it('mostra o preço do lote vigente e o link de pagamento', () => {
    const html = renderToStaticMarkup(<ImersaoContent now={at('2026-12-13T12:00:00')} />);
    expect(html).toContain('Quero entrar por R$ 67');
    expect(html).toContain(`href="${CHECKOUT_URL}"`);
    expect(html).toContain('Depois, R$ 97.');
  });

  it('todo CTA de compra leva ao checkout, nunca a uma âncora da página', () => {
    const html = renderToStaticMarkup(<ImersaoContent now={at('2026-12-08T12:00:00')} />);
    // Topo, hero, cartão de preço e chamada final.
    expect(html.split(`href="${CHECKOUT_URL}"`).length - 1).toBe(4);
    expect(html).not.toContain('href="#inscricao"');
  });

  it('fecha a inscrição depois do último lote', () => {
    const html = renderToStaticMarkup(<ImersaoContent now={at('2026-12-19T10:00:00')} />);
    expect(html).toContain('Inscrições encerradas');
    expect(html).not.toContain(`href="${CHECKOUT_URL}"`);
  });
});
