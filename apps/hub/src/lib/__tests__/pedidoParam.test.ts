import { describe, expect, it } from 'vitest';
import { parsePedido } from '../pedidoParam';

describe('parsePedido', () => {
  it('reads the post id, with or without the leading ?', () => {
    expect(parsePedido('?pedido=12')).toBe(12);
    expect(parsePedido('aba=material&pedido=7')).toBe(7);
  });

  it('is null without the param or with a non-number', () => {
    expect(parsePedido('')).toBeNull();
    expect(parsePedido('?aba=material')).toBeNull();
    expect(parsePedido('?pedido=')).toBeNull();
    expect(parsePedido('?pedido=abc')).toBeNull();
  });

  it('keeps parseInt semantics (a leading number counts)', () => {
    expect(parsePedido('?pedido=12abc')).toBe(12);
  });
});
