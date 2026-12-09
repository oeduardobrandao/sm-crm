import { describe, expect, it } from 'vitest';
import {
  availableExpressDestinations,
  defaultExpressDestinations,
  destinationsForFormat,
  expressBlocker,
  expressDestinationOptions,
  expressPlatform,
  hasUnavailableDestination,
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
    available: ['instagram', 'tiktok'] as ExpressDestination[],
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
  it('a chosen destination the client no longer has blocks as needDestination', () => {
    // A failed init write for a TikTok-only client reconciles to the seeded Instagram row.
    expect(expressBlocker({ ...base, available: ['tiktok'], destinations: ['instagram'] })).toBe(
      'needDestination',
    );
    expect(
      expressBlocker({
        ...base,
        available: ['tiktok'],
        destinations: ['instagram', 'tiktok'],
        tiktokReady: true,
      }),
    ).toBe('needDestination');
    expect(
      expressBlocker({
        ...base,
        available: ['tiktok'],
        destinations: ['tiktok'],
        tiktokReady: true,
      }),
    ).toBeNull();
  });
  it('checks in order', () => {
    expect(expressBlocker({ ...base, loading: true, hasDraft: false })).toBe('busy');
    expect(expressBlocker({ ...base, hasDraft: false })).toBe('needClient');
    expect(expressBlocker({ ...base, destinations: [] })).toBe('needDestination');
    expect(expressBlocker({ ...base, mediaCount: 0 })).toBe('needMedia');
    expect(expressBlocker({ ...base, caption: '  ' })).toBe('needCaption');
  });
});

describe('destination options', () => {
  it('offers the available destinations plus any chosen one that is not, in order', () => {
    expect(expressDestinationOptions(['instagram', 'tiktok'], ['instagram'])).toEqual([
      'instagram',
      'tiktok',
    ]);
    expect(expressDestinationOptions(['tiktok'], ['instagram'])).toEqual(['instagram', 'tiktok']);
    expect(expressDestinationOptions(['tiktok'], ['tiktok'])).toEqual(['tiktok']);
  });
  it('flags a chosen destination outside the available ones', () => {
    expect(hasUnavailableDestination(['tiktok'], ['instagram'])).toBe(true);
    expect(hasUnavailableDestination(['instagram', 'tiktok'], ['tiktok'])).toBe(false);
    expect(hasUnavailableDestination([], [])).toBe(false);
  });
});
