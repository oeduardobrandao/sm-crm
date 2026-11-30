import { describe, expect, it } from 'vitest';
import { PUSH_GROUPS, allPaused, groupEnabled } from '../pushGroups';

const NINE_TYPES = [
  'post_approval',
  'post_published',
  'linha_sent',
  'message',
  'material_request',
  'briefing_question',
  'agenda_event',
  'agenda_reminder',
  'report_ready',
];

describe('pushGroups', () => {
  it('the six groups cover exactly the nine push types, once each', () => {
    expect(PUSH_GROUPS).toHaveLength(6);
    const all = PUSH_GROUPS.flatMap((g) => g.types);
    expect([...all].sort()).toEqual([...NINE_TYPES].sort());
    expect(new Set(all).size).toBe(all.length);
  });

  it('a group is on when no override exists', () => {
    for (const g of PUSH_GROUPS) expect(groupEnabled({}, g.types)).toBe(true);
  });

  it('one false type turns its group off and leaves the others on', () => {
    const prefs = { agenda_reminder: false };
    expect(groupEnabled(prefs, ['agenda_event', 'agenda_reminder'])).toBe(false);
    expect(groupEnabled(prefs, ['message'])).toBe(true);
  });

  it('allPaused is true only for __all__ === false', () => {
    expect(allPaused({})).toBe(false);
    expect(allPaused({ __all__: true })).toBe(false);
    expect(allPaused({ __all__: false })).toBe(true);
  });
});
