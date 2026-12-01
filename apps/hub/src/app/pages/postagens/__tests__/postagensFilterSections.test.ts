import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FilterChipsSection, FilterListsSection } from '@mesaas/ios-kit';
import { i18n } from '@mesaas/i18n';
import { DEFAULT_POST_FILTERS, type PostFilters } from '../../../../lib/postFilters';
import { buildSections } from '../postagensFilterSections';
import ptHubApp from '../../../../../../../packages/i18n/locales/pt/hubApp.json';
import ptHubPosts from '../../../../../../../packages/i18n/locales/pt/hubPosts.json';

const t = i18n.t.bind(i18n);
const monthLabel = (key: string) => (key === 'none' ? 'Sem data' : `M ${key}`);

function build(
  filters: PostFilters,
  months = [
    { key: '2026-11', count: 2 },
    { key: '2026-10', count: 1 },
  ],
) {
  const setFilters = vi.fn();
  const sections = buildSections({
    filters,
    setFilters,
    statusCounts: { all: 3, enviado_cliente: 1, aprovado_cliente: 1, correcao_cliente: 1 },
    mediaCounts: { with: 2, without: 1 },
    monthOptions: months,
    t,
    monthLabel,
  });
  return { sections, setFilters };
}

const chips = (sections: ReturnType<typeof build>['sections'], key: string) =>
  (sections.find((s) => s.key === key) as FilterChipsSection).chips;
const monthList = (sections: ReturnType<typeof build>['sections']) =>
  (sections.find((s) => s.type === 'lists') as FilterListsSection | undefined)?.lists[0];

describe('buildSections', () => {
  beforeAll(async () => {
    i18n.addResourceBundle('pt', 'hubApp', ptHubApp, true, true);
    i18n.addResourceBundle('pt', 'hubPosts', ptHubPosts, true, true);
    await i18n.changeLanguage('pt');
  });

  it('has status chips, media chips and a month list, in that order', () => {
    const { sections } = build(DEFAULT_POST_FILTERS);
    expect(sections.map((s) => s.type)).toEqual(['chips', 'chips', 'lists']);
    expect(chips(sections, 'status').map((c) => c.key)).toEqual([
      'enviado_cliente',
      'aprovado_cliente',
      'correcao_cliente',
    ]);
    expect(chips(sections, 'media').map((c) => c.key)).toEqual(['with', 'without']);
  });

  it('picks a status, and tapping the picked one clears it', () => {
    const first = build(DEFAULT_POST_FILTERS);
    chips(first.sections, 'status')[1].onToggle();
    expect(first.setFilters).toHaveBeenCalledWith({
      ...DEFAULT_POST_FILTERS,
      status: 'aprovado_cliente',
    });

    const picked = build({ ...DEFAULT_POST_FILTERS, status: 'aprovado_cliente' });
    const chip = chips(picked.sections, 'status')[1];
    expect(chip.selected).toBe(true);
    chip.onToggle();
    expect(picked.setFilters).toHaveBeenCalledWith(DEFAULT_POST_FILTERS);
  });

  it('media is single pick too and clears on a second tap', () => {
    const picked = build({ ...DEFAULT_POST_FILTERS, media: 'with' });
    const [withChip, withoutChip] = chips(picked.sections, 'media');
    expect(withChip.selected).toBe(true);
    withoutChip.onToggle();
    expect(picked.setFilters).toHaveBeenLastCalledWith({
      ...DEFAULT_POST_FILTERS,
      media: 'without',
    });
    withChip.onToggle();
    expect(picked.setFilters).toHaveBeenLastCalledWith(DEFAULT_POST_FILTERS);
  });

  it('labels carry the cross-faceted counts', () => {
    const { sections } = build(DEFAULT_POST_FILTERS);
    expect(chips(sections, 'status').map((c) => c.label)).toEqual([
      'Aguardando aprovação (1)',
      'Aprovado (1)',
      'Correção solicitada (1)',
    ]);
    expect(chips(sections, 'media').map((c) => c.label)).toEqual([
      'Com mídia (2)',
      'Sem mídia (1)',
    ]);
    expect(monthList(sections)?.options).toEqual([
      { value: '2026-11', label: 'M 2026-11 (2)' },
      { value: '2026-10', label: 'M 2026-10 (1)' },
    ]);
  });

  it('hides the month list with one month or fewer', () => {
    expect(monthList(build(DEFAULT_POST_FILTERS, [{ key: '2026-11', count: 2 }]).sections)).toBe(
      undefined,
    );
    expect(monthList(build(DEFAULT_POST_FILTERS, []).sections)).toBe(undefined);
  });

  it('month: [] is every month, and onChange keeps only the newly picked value', () => {
    const all = build(DEFAULT_POST_FILTERS);
    const list = monthList(all.sections)!;
    expect(list.selected).toEqual([]);
    list.onChange(['2026-10']);
    expect(all.setFilters).toHaveBeenLastCalledWith({ ...DEFAULT_POST_FILTERS, month: '2026-10' });

    const picked = build({ ...DEFAULT_POST_FILTERS, month: '2026-10' });
    const pickedList = monthList(picked.sections)!;
    expect(pickedList.selected).toEqual(['2026-10']);
    // CheckList (multiple) appends the new value: keep only it.
    pickedList.onChange(['2026-10', '2026-11']);
    expect(picked.setFilters).toHaveBeenLastCalledWith({
      ...DEFAULT_POST_FILTERS,
      month: '2026-11',
    });
    // Unticking the picked month, or "Todos os meses", clears it.
    pickedList.onChange([]);
    expect(picked.setFilters).toHaveBeenLastCalledWith(DEFAULT_POST_FILTERS);
  });
});
