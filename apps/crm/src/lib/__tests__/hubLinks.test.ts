import { describe, expect, it } from 'vitest';
import { buildHubBaseUrl, buildHubPostLink, compactHubToken } from '@/lib/hubLinks';

describe('buildHubPostLink (crm)', () => {
  it('appends the postagens path', () => {
    expect(buildHubPostLink('https://app.mesaas.com.br/acme/hub/tok', 12)).toBe(
      'https://app.mesaas.com.br/acme/hub/tok/postagens/12',
    );
  });
  it('trims a trailing slash', () => {
    expect(buildHubPostLink('https://x/acme/hub/tok/', 3)).toBe(
      'https://x/acme/hub/tok/postagens/3',
    );
  });
});

describe('compactHubToken (crm)', () => {
  it('drops the hyphens from a UUID', () => {
    expect(compactHubToken('b6a359fb-af56-470a-8f0a-7e215a67b9b9')).toBe(
      'b6a359fbaf56470a8f0a7e215a67b9b9',
    );
  });
  it('leaves a non-UUID token alone', () => {
    expect(compactHubToken('tok-1')).toBe('tok-1');
  });
});

describe('buildHubBaseUrl (crm)', () => {
  const TOKEN = 'b6a359fb-af56-470a-8f0a-7e215a67b9b9';

  it('builds the compact Hub address', () => {
    expect(buildHubBaseUrl('https://www.mesaas.com.br', 'acme', TOKEN)).toBe(
      'https://www.mesaas.com.br/acme/hub/b6a359fbaf56470a8f0a7e215a67b9b9',
    );
  });

  it('returns undefined without a slug or a token', () => {
    expect(buildHubBaseUrl('https://x', null, TOKEN)).toBeUndefined();
    expect(buildHubBaseUrl('https://x', 'acme', null)).toBeUndefined();
    expect(buildHubBaseUrl('https://x', 'acme', '')).toBeUndefined();
  });

  // A cache entry once handed the whole token row to a link builder that expected the string,
  // and clients received /hub/[object Object]/postagens/<id>.
  it('never puts a non-string token in the link', () => {
    const row = { id: 't1', token: TOKEN, is_active: true, expires_at: '2999-01-01' };
    expect(buildHubBaseUrl('https://x', 'acme', row as unknown as string)).toBeUndefined();
  });
});
