import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Briefing, BriefingQuestion } from '../../types';
import { groupBySection, useBriefingGroups } from '../useBriefingGroups';

function q(id: string, section: string | null): BriefingQuestion {
  return { id, question: id, answer: null, section, display_order: 0, audio: null };
}

function b(id: string, questions: BriefingQuestion[]): Briefing {
  return { id, title: id, display_order: 0, questions };
}

describe('groupBySection', () => {
  it('keeps question order and first-seen section order', () => {
    const groups = groupBySection([q('1', 'A'), q('2', 'B'), q('3', 'A'), q('4', 'B')], 'Geral');
    expect(groups.map((g) => g.name)).toEqual(['A', 'B']);
    expect(groups[0].questions.map((x) => x.id)).toEqual(['1', '3']);
    expect(groups[1].questions.map((x) => x.id)).toEqual(['2', '4']);
  });

  it('uses the general label for a null section', () => {
    const groups = groupBySection([q('1', null), q('2', 'A'), q('3', null)], 'Geral');
    expect(groups.map((g) => g.name)).toEqual(['Geral', 'A']);
    expect(groups[0].questions.map((x) => x.id)).toEqual(['1', '3']);
  });

  it('returns no sections for no questions', () => {
    expect(groupBySection([], 'Geral')).toEqual([]);
  });
});

describe('useBriefingGroups', () => {
  const two = [b('b1', [q('1', 'A'), q('2', 'B'), q('3', 'C')]), b('b2', [q('4', null)])];

  it('starts on the first briefing and section, with tabs flags', () => {
    const { result } = renderHook(() => useBriefingGroups(two, 'Geral'));
    expect(result.current.briefingIndex).toBe(0);
    expect(result.current.sectionIndex).toBe(0);
    expect(result.current.activeBriefing?.id).toBe('b1');
    expect(result.current.hasBriefingTabs).toBe(true);
    expect(result.current.hasSectionTabs).toBe(true);
    expect(result.current.visibleQuestions.map((x) => x.id)).toEqual(['1']);
  });

  it('shows every question when there is a single section', () => {
    const { result } = renderHook(() => useBriefingGroups([two[1]], 'Geral'));
    expect(result.current.hasBriefingTabs).toBe(false);
    expect(result.current.hasSectionTabs).toBe(false);
    expect(result.current.sections.map((s) => s.name)).toEqual(['Geral']);
    expect(result.current.visibleQuestions.map((x) => x.id)).toEqual(['4']);
  });

  it('changing the briefing resets the section to 0', () => {
    const { result } = renderHook(() => useBriefingGroups(two, 'Geral'));
    act(() => result.current.setSectionIndex(2));
    expect(result.current.visibleQuestions.map((x) => x.id)).toEqual(['3']);
    act(() => result.current.setBriefingIndex(1));
    expect(result.current.sectionIndex).toBe(0);
    expect(result.current.activeBriefing?.id).toBe('b2');
  });

  it('clamps to the last briefing and section when a refetch shortens the lists', () => {
    const { result, rerender } = renderHook(({ list }) => useBriefingGroups(list, 'Geral'), {
      initialProps: { list: two },
    });
    act(() => result.current.setSectionIndex(2));
    rerender({ list: [b('b1', [q('1', 'A'), q('2', 'B')])] });
    expect(result.current.visibleQuestions.map((x) => x.id)).toEqual(['2']);

    act(() => result.current.setBriefingIndex(1));
    rerender({ list: [two[0]] });
    expect(result.current.activeBriefing?.id).toBe('b1');
  });

  it('has no active briefing for an empty list', () => {
    const { result } = renderHook(() => useBriefingGroups([], 'Geral'));
    expect(result.current.activeBriefing).toBeUndefined();
    expect(result.current.sections).toEqual([]);
    expect(result.current.visibleQuestions).toEqual([]);
  });
});
