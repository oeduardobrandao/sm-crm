import { describe, expect, it } from 'vitest';
import {
  availableExpressDestinations,
  defaultExpressDestinations,
  destinationsForFormat,
  expressBlocker,
  expressPlatform,
  toggleExpressDestination,
  type ExpressDestination,
} from '../expressDestinations';

describe('availableExpressDestinations', () => {
  it('lists TikTok only with the feature and an active account', () => {
    expect(
      availableExpressDestinations({
        hasInstagram: true,
        hasActiveTikTok: true,
        tiktokFeature: false,
      }),
    ).toEqual(['instagram']);
    expect(
      availableExpressDestinations({
        hasInstagram: true,
        hasActiveTikTok: true,
        tiktokFeature: true,
      }),
    ).toEqual(['instagram', 'tiktok']);
    expect(
      availableExpressDestinations({
        hasInstagram: false,
        hasActiveTikTok: true,
        tiktokFeature: true,
      }),
    ).toEqual(['tiktok']);
  });
});

it('defaults to Instagram, else TikTok', () => {
  expect(defaultExpressDestinations(['instagram', 'tiktok'])).toEqual(['instagram']);
  expect(defaultExpressDestinations(['tiktok'])).toEqual(['tiktok']);
  expect(defaultExpressDestinations([])).toEqual([]);
});

it('never turns off the last destination', () => {
  expect(toggleExpressDestination(['tiktok'], 'tiktok', false)).toEqual(['tiktok']);
  expect(toggleExpressDestination(['tiktok'], 'instagram', true)).toEqual(['instagram', 'tiktok']);
  expect(toggleExpressDestination(['instagram', 'tiktok'], 'instagram', false)).toEqual(['tiktok']);
});

it('Stories forces Instagram only, even from TikTok only', () => {
  expect(destinationsForFormat(['tiktok'], true)).toEqual(['instagram']);
  expect(destinationsForFormat(['instagram', 'tiktok'], false)).toEqual(['instagram', 'tiktok']);
});

it('maps to platform', () => {
  expect(expressPlatform(['instagram', 'tiktok'])).toBe('both');
  expect(expressPlatform(['tiktok'])).toBe('tiktok');
  expect(expressPlatform(['instagram'])).toBe('instagram');
});

describe('expressBlocker', () => {
  const base = {
    hasDraft: true,
    destinations: ['instagram'] as ExpressDestination[],
    mediaCount: 1,
    isStory: false,
    caption: 'oi',
    igAccountWarning: false,
    tiktokReady: false,
    mode: 'now' as const,
    hubTokenUsable: false,
    loading: false,
  };
  it('ready Instagram-only ignores TikTok readiness', () =>
    expect(expressBlocker(base)).toBeNull());
  it('TikTok chosen needs readiness', () =>
    expect(expressBlocker({ ...base, destinations: ['tiktok'] })).toBe('tiktokSettings'));
  it('IG account warning only blocks when Instagram is chosen', () => {
    expect(expressBlocker({ ...base, igAccountWarning: true })).toBe('accountWarning');
    expect(
      expressBlocker({
        ...base,
        igAccountWarning: true,
        destinations: ['tiktok'],
        tiktokReady: true,
      }),
    ).toBeNull();
  });
  it('stories need no caption', () =>
    expect(expressBlocker({ ...base, isStory: true, caption: '' })).toBeNull());
  it('approval needs a usable hub link', () =>
    expect(expressBlocker({ ...base, mode: 'approval' })).toBe('hubLink'));
  it('checks in order', () => {
    expect(expressBlocker({ ...base, loading: true, hasDraft: false })).toBe('busy');
    expect(expressBlocker({ ...base, hasDraft: false })).toBe('needClient');
    expect(expressBlocker({ ...base, destinations: [] })).toBe('needDestination');
    expect(expressBlocker({ ...base, mediaCount: 0 })).toBe('needMedia');
    expect(expressBlocker({ ...base, caption: '  ' })).toBe('needCaption');
  });
});
