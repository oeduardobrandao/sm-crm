import i18n from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import ptHubLinha from '../../../../../packages/i18n/locales/pt/hubLinha.json';
import type { HubLinha, HubLinhaItem, HubLinhaResposta } from '../../types';
import {
  LINHA_FORMATOS,
  isClientComment,
  isItensComAjustes,
  itemHasClientComment,
  itemNotes,
  linhaSummary,
  linhaWeeks,
  splitLinhas,
} from '../linhaView';

function item(id: string, over: Partial<HubLinhaItem> = {}): HubLinhaItem {
  return {
    id,
    data: '2026-11-03',
    tipo: 'feed',
    titulo: `Post ${id}`,
    direcao: '',
    valores: {},
    aprovacao: null,
    ...over,
  };
}

function resposta(over: Partial<HubLinhaResposta> = {}): HubLinhaResposta {
  return {
    id: 'r1',
    item_id: 'i1',
    acao: 'comentario',
    comentario: 'Trocar o tema',
    is_workspace_user: false,
    created_at: '2026-10-29T12:00:00.000Z',
    ...over,
  };
}

function linha(over: Partial<HubLinha> = {}): HubLinha {
  return {
    id: 'linha-1',
    periodo: '2026-11-01',
    status: 'enviada',
    enviada_at: '2026-10-28T13:00:00.000Z',
    decidida_at: null,
    rodada: 1,
    titulo: null,
    itens: [item('i1'), item('i2'), item('i3')],
    colunas: [],
    respostas: [],
    ...over,
  };
}

beforeAll(() => {
  i18n.addResourceBundle('pt', 'hubLinha', ptHubLinha, true, true);
});

describe('linhaSummary', () => {
  it('counts approved, ajuste and pending rows', () => {
    const s = linhaSummary(
      linha({
        itens: [
          item('i1', { aprovacao: 'aprovado' }),
          item('i2', { aprovacao: 'ajustes' }),
          item('i3'),
        ],
      }),
    );
    expect(s).toMatchObject({
      total: 3,
      aprovados: 1,
      comAjuste: 1,
      pendentes: 1,
      hasAjuste: true,
    });
  });

  it('has no ajuste when no row is in ajuste', () => {
    expect(linhaSummary(linha()).hasAjuste).toBe(false);
  });

  it('counts client comments only: team replies and blank text are ignored', () => {
    const s = linhaSummary(
      linha({
        respostas: [
          resposta({ id: 'a' }),
          resposta({ id: 'b', item_id: null }),
          resposta({ id: 'c', is_workspace_user: true }),
          resposta({ id: 'd', comentario: '   ' }),
          resposta({ id: 'e', comentario: null }),
        ],
      }),
    );
    expect(s.clientComments).toBe(2);
  });

  it('lists only the formats present, in the fixed order', () => {
    const s = linhaSummary(
      linha({
        itens: [item('i1', { tipo: 'reels' }), item('i2'), item('i3', { tipo: 'reels' })],
      }),
    );
    expect(s.formatos).toEqual([
      { f: 'feed', n: 1 },
      { f: 'reels', n: 2 },
    ]);
    expect(LINHA_FORMATOS).toEqual(['feed', 'carrossel', 'reels', 'video_horizontal', 'stories']);
  });

  it('counts the two video formats apart, an item without the field as vertical', () => {
    const s = linhaSummary(
      linha({
        itens: [
          item('i1', { tipo: 'reels', video_orientacao: 'horizontal' }),
          item('i2', { tipo: 'reels' }),
          item('i3', { tipo: 'reels', video_orientacao: 'vertical' }),
          item('i4', { tipo: 'stories' }),
          item('i5', { tipo: 'feed', video_orientacao: 'horizontal' }),
        ],
      }),
    );
    expect(s.formatos).toEqual([
      { f: 'feed', n: 1 },
      { f: 'reels', n: 2 },
      { f: 'video_horizontal', n: 1 },
      { f: 'stories', n: 1 },
    ]);
  });

  it('keeps the general notes with text, team replies included', () => {
    const s = linhaSummary(
      linha({
        respostas: [
          resposta({ id: 'a', item_id: null }),
          resposta({ id: 'b', item_id: null, is_workspace_user: true }),
          resposta({ id: 'c', item_id: null, comentario: ' ' }),
          resposta({ id: 'd' }),
        ],
      }),
    );
    expect(s.generalNotes.map((r) => r.id)).toEqual(['a', 'b']);
  });
});

describe('item helpers', () => {
  const l = linha({
    respostas: [
      resposta({ id: 'a', item_id: 'i1', is_workspace_user: true }),
      resposta({ id: 'b', item_id: 'i2' }),
      resposta({ id: 'c', item_id: 'i2', comentario: '' }),
    ],
  });

  it('itemNotes keeps the notes with text of that row', () => {
    expect(itemNotes(l, 'i1').map((r) => r.id)).toEqual(['a']);
    expect(itemNotes(l, 'i2').map((r) => r.id)).toEqual(['b']);
    expect(itemNotes(l, 'i3')).toEqual([]);
  });

  it('itemHasClientComment ignores team replies', () => {
    expect(itemHasClientComment(l, 'i1')).toBe(false);
    expect(itemHasClientComment(l, 'i2')).toBe(true);
    expect(itemHasClientComment(l, 'i3')).toBe(false);
  });

  it('isClientComment and isItensComAjustes', () => {
    expect(isClientComment(resposta())).toBe(true);
    expect(isClientComment(resposta({ is_workspace_user: true }))).toBe(false);
    expect(isItensComAjustes({ code: 'itens_com_ajustes' })).toBe(true);
    expect(isItensComAjustes({ code: 'outro' })).toBe(false);
    expect(isItensComAjustes(null)).toBe(false);
  });
});

describe('linhaWeeks', () => {
  it('labels the weeks through the hubLinha copy', () => {
    const t = i18n.getFixedT('pt', 'hubLinha');
    const weeks = linhaWeeks(
      linha({ itens: [item('i1', { data: '2026-11-03' }), item('i2', { data: null })] }),
      'pt',
      t,
    );
    expect(weeks.map((w) => w.label)).toEqual([
      t('semana', { inicio: 1, fim: 7, mes: 'novembro' }),
      t('semData'),
    ]);
    expect(weeks[0].itens.map((i) => i.id)).toEqual(['i1']);
  });
});

describe('splitLinhas', () => {
  const now = new Date('2026-11-15T12:00:00.000Z');

  it('puts the enviada linhas first, then the decided ones of this month or later', () => {
    const { main, previous } = splitLinhas(
      [
        linha({ id: 'dez-aprovada', periodo: '2026-12-01', status: 'aprovada' }),
        linha({ id: 'nov-ajustes', periodo: '2026-11-01', status: 'ajustes' }),
        linha({ id: 'dez-enviada', periodo: '2026-12-01', status: 'enviada' }),
        linha({ id: 'out-enviada', periodo: '2026-10-01', status: 'enviada' }),
      ],
      now,
    );
    expect(main.map((l) => l.id)).toEqual([
      'out-enviada',
      'dez-enviada',
      'nov-ajustes',
      'dez-aprovada',
    ]);
    expect(previous).toEqual([]);
  });

  it('moves decided linhas of a past month under previous, newest first', () => {
    const { main, previous } = splitLinhas(
      [
        linha({ id: 'ago', periodo: '2026-08-01', status: 'aprovada' }),
        linha({ id: 'out', periodo: '2026-10-01', status: 'ajustes' }),
        linha({ id: 'nov', periodo: '2026-11-01', status: 'aprovada' }),
      ],
      now,
    );
    expect(main.map((l) => l.id)).toEqual(['nov']);
    expect(previous.map((l) => l.id)).toEqual(['out', 'ago']);
  });
});
