import { describe, expect, it } from 'vitest';
import type { HubIdeia, IdeiaReaction } from '../../types';
import {
  canManageIdeiaMedia,
  groupIdeiaReactions,
  ideiaRecorderLabels,
  isIdeiaMutable,
  parseIdeiaParam,
} from '../ideiaView';

function reaction(emoji: string, nome: string, id = `${emoji}-${nome}`): IdeiaReaction {
  return { id, membro_id: 1, emoji, membros: { nome } } as IdeiaReaction;
}

function ideia(over: Partial<HubIdeia> = {}): HubIdeia {
  return {
    id: 'i1',
    titulo: 'T',
    descricao: 'D',
    links: [],
    tipo: 'ideia',
    status: 'nova',
    comentario_agencia: null,
    comentario_autor_id: null,
    comentario_at: null,
    comentario_autor: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ideia_reactions: [],
    images: [],
    origem: 'cliente',
    audio: null,
    ...over,
  };
}

describe('isIdeiaMutable', () => {
  it('is true for a new, untouched client idea', () => {
    expect(isIdeiaMutable(ideia())).toBe(true);
  });
  it('is false for an agency idea', () => {
    expect(isIdeiaMutable(ideia({ origem: 'agencia' }))).toBe(false);
  });
  it('is false once the status left nova', () => {
    expect(isIdeiaMutable(ideia({ status: 'em_analise' }))).toBe(false);
  });
  it('is false with an agency comment', () => {
    expect(isIdeiaMutable(ideia({ comentario_agencia: 'Boa' }))).toBe(false);
  });
  it('is false with a reaction', () => {
    expect(isIdeiaMutable(ideia({ ideia_reactions: [reaction('👍', 'Ana')] }))).toBe(false);
  });
});

describe('canManageIdeiaMedia', () => {
  it('is true for a locked client idea', () => {
    expect(canManageIdeiaMedia(ideia({ status: 'aprovada', comentario_agencia: 'x' }), false)).toBe(
      true,
    );
  });
  it('is false for an agency idea', () => {
    expect(canManageIdeiaMedia(ideia({ origem: 'agencia' }), false)).toBe(false);
  });
  it('is false for staff (read only)', () => {
    expect(canManageIdeiaMedia(ideia(), true)).toBe(false);
  });
});

describe('groupIdeiaReactions', () => {
  it('groups by emoji in first-seen order with names', () => {
    expect(
      groupIdeiaReactions([reaction('🔥', 'Ana'), reaction('👍', 'Bia'), reaction('🔥', 'Caio')]),
    ).toEqual([
      { emoji: '🔥', names: ['Ana', 'Caio'] },
      { emoji: '👍', names: ['Bia'] },
    ]);
  });
  it('returns an empty list without reactions', () => {
    expect(groupIdeiaReactions([])).toEqual([]);
  });
});

describe('parseIdeiaParam', () => {
  it('returns null for null, empty and spaces', () => {
    expect(parseIdeiaParam(null)).toBeNull();
    expect(parseIdeiaParam('')).toBeNull();
    expect(parseIdeiaParam('   ')).toBeNull();
  });
  it('returns the trimmed id', () => {
    expect(parseIdeiaParam(' 3f2b8c1e-1d2a-4c5b-9e8f-0a1b2c3d4e5f ')).toBe(
      '3f2b8c1e-1d2a-4c5b-9e8f-0a1b2c3d4e5f',
    );
  });
});

describe('ideiaRecorderLabels', () => {
  it('passes keys and fallbacks through t', () => {
    const t = (_key: string, fallback: string, opts?: Record<string, unknown>) =>
      opts?.remaining ? fallback.replace('{{remaining}}', String(opts.remaining)) : fallback;
    const out = ideiaRecorderLabels(t);
    expect(out.sendLabel).toBe('Enviar');
    expect(out.labels.record).toBe('Gravar áudio');
    expect(out.labels.remainingWarning?.('0:10')).toBe(
      'Restam 0:10. A gravação para sozinha no limite.',
    );
  });
});
