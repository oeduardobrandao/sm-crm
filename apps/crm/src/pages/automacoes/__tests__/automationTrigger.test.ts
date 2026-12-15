import { describe, expect, it } from 'vitest';
import { hasStoryAutomation, showsTrigger, storyUiOn } from '../automationTrigger';

describe('storyUiOn', () => {
  it('só liga com a flag exatamente true (falha fechada)', () => {
    expect(storyUiOn({ feature_instagram_story_automation: true })).toBe(true);
    expect(storyUiOn({ feature_instagram_story_automation: false })).toBe(false);
    expect(storyUiOn({})).toBe(false);
    expect(storyUiOn(null)).toBe(false);
    expect(storyUiOn(undefined)).toBe(false);
  });
});

describe('hasStoryAutomation', () => {
  it('procura uma automação de story na lista já carregada', () => {
    expect(hasStoryAutomation(undefined)).toBe(false);
    expect(hasStoryAutomation([])).toBe(false);
    expect(hasStoryAutomation([{ trigger_kind: 'comment' }])).toBe(false);
    expect(hasStoryAutomation([{ trigger_kind: 'comment' }, { trigger_kind: 'story_reply' }])).toBe(
      true,
    );
  });
});

describe('showsTrigger', () => {
  it('com a flag, toda linha; sem ela, só a linha de story', () => {
    expect(showsTrigger({ trigger_kind: 'comment' }, true)).toBe(true);
    expect(showsTrigger({ trigger_kind: 'comment' }, false)).toBe(false);
    expect(showsTrigger({ trigger_kind: 'story_reply' }, false)).toBe(true);
  });
});
