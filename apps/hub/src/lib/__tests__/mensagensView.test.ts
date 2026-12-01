import { describe, expect, it } from 'vitest';
import {
  MENSAGENS_PAGE_SIZE,
  dayLabelKind,
  eventKind,
  groupByDay,
  isEventRow,
  itemKey,
  mediaNoteKind,
  otherPersonName,
  postSuffixKind,
} from '../mensagensView';
import type { MensagemFeedItem } from '../../types';

function row(over: Partial<MensagemFeedItem> = {}): MensagemFeedItem {
  return {
    source: 'mensagem',
    item_id: 1,
    cliente_id: 1,
    cliente_nome: 'C',
    post_id: null,
    workflow_id: null,
    post_titulo: null,
    action: null,
    content: 'oi',
    is_workspace_user: false,
    author_user_id: null,
    author_name: null,
    author_avatar_url: null,
    created_at: '2026-11-30T12:00:00Z',
    ...over,
  };
}

describe('mensagensView', () => {
  it('exposes the page size and item key', () => {
    expect(MENSAGENS_PAGE_SIZE).toBe(50);
    expect(itemKey(row({ source: 'media_note', item_id: 9 }))).toBe('media_note-9');
  });

  it('isEventRow', () => {
    expect(isEventRow(row({ source: 'edit_suggestion', content: 'x' }))).toBe(true);
    expect(isEventRow(row({ source: 'post_feedback', action: 'aprovado', content: ' ' }))).toBe(
      true,
    );
    expect(isEventRow(row({ source: 'post_feedback', action: 'aprovado', content: null }))).toBe(
      true,
    );
    expect(isEventRow(row({ source: 'post_feedback', action: 'aprovado', content: 'ok' }))).toBe(
      false,
    );
    expect(isEventRow(row({ source: 'post_feedback', action: 'mensagem', content: '' }))).toBe(
      false,
    );
    expect(isEventRow(row({ source: 'media_note', content: '' }))).toBe(false);
    expect(isEventRow(row({ source: 'media_note_reply', content: '' }))).toBe(false);
    expect(isEventRow(row())).toBe(false);
  });

  it('eventKind', () => {
    expect(eventKind(row({ source: 'edit_suggestion' }))).toBe('editSuggestion');
    expect(eventKind(row({ source: 'post_feedback', action: 'aprovado' }))).toBe('approved');
    expect(eventKind(row({ source: 'post_feedback', action: 'correcao' }))).toBe(
      'correctionRequested',
    );
  });

  it('mediaNoteKind', () => {
    expect(mediaNoteKind(row({ source: 'media_note' }))).toBe('mediaNote');
    expect(mediaNoteKind(row({ source: 'media_note_reply' }))).toBe('mediaNoteReply');
    expect(mediaNoteKind(row())).toBeNull();
  });

  it('postSuffixKind', () => {
    expect(postSuffixKind(row({ action: 'correcao' }))).toBe('correction');
    expect(postSuffixKind(row({ action: 'aprovado' }))).toBe('approved');
    expect(postSuffixKind(row({ action: 'mensagem' }))).toBeNull();
    expect(postSuffixKind(row())).toBeNull();
  });

  it('otherPersonName only for another client person', () => {
    expect(otherPersonName(row({ client_person_name: 'Ana' }))).toBe('Ana');
    expect(otherPersonName(row({ client_person_name: 'Ana', is_mine: false }))).toBe('Ana');
    expect(otherPersonName(row({ client_person_name: 'Ana', is_mine: true }))).toBeNull();
    expect(otherPersonName(row({ client_person_name: null }))).toBeNull();
    expect(otherPersonName(row())).toBeNull();
    expect(otherPersonName(row({ client_person_name: 'Ana', is_workspace_user: true }))).toBeNull();
  });

  it('groupByDay splits at midnight with an injected dayKey and keeps order', () => {
    const dayKey = (iso: string) => iso.slice(0, 10);
    const a = row({ item_id: 1, created_at: '2026-11-29T23:59:59Z' });
    const b = row({ item_id: 2, created_at: '2026-11-30T00:00:00Z' });
    const c = row({ item_id: 3, created_at: '2026-11-30T09:00:00Z' });
    const groups = groupByDay([a, b, c], dayKey);
    expect(groups.map((g) => g.key)).toEqual(['2026-11-29', '2026-11-30']);
    expect(groups[0].items).toEqual([a]);
    expect(groups[1].items).toEqual([b, c]);
    expect(groupByDay([], dayKey)).toEqual([]);
  });

  it('groupByDay default key is YYYY-MM-DD', () => {
    const [g] = groupByDay([row({ created_at: '2026-11-30T12:00:00Z' })]);
    expect(g.key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('dayLabelKind with an injected now', () => {
    const now = new Date(2026, 10, 30, 0, 5);
    expect(dayLabelKind('2026-11-30', now)).toBe('today');
    expect(dayLabelKind('2026-11-29', now)).toBe('yesterday');
    expect(dayLabelKind('2026-11-28', now)).toBe('date');
    expect(dayLabelKind('2026-12-01', now)).toBe('date');
    const newYear = new Date(2027, 0, 1, 10, 0);
    expect(dayLabelKind('2026-12-31', newYear)).toBe('yesterday');
  });
});
