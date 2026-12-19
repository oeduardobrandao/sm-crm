import { describe, expect, test } from 'vitest';
import { buildEnvFor, PRODUCTION_ONLY_VARS } from '../cf-build';

describe('buildEnvFor', () => {
  test('preview build drops every production-only var', () => {
    const env: Record<string, string> = {
      WORKERS_CI: '1',
      WORKERS_CI_BRANCH: 'feat/x',
      VITE_SUPABASE_URL: 'u',
    };
    for (const name of PRODUCTION_ONLY_VARS) env[name] = 'secret-ish';
    const out = buildEnvFor(env);
    for (const name of PRODUCTION_ONLY_VARS) expect(out[name], name).toBeUndefined();
    expect(out.VITE_SUPABASE_URL).toBe('u');
    expect(out.DEPLOY_ENV).toBe('preview');
  });

  test('production build keeps them', () => {
    const out = buildEnvFor({
      WORKERS_CI: '1',
      WORKERS_CI_BRANCH: 'main',
      VITE_META_PIXEL_ID: '1',
    });
    expect(out.VITE_META_PIXEL_ID).toBe('1');
    expect(out.DEPLOY_ENV).toBe('production');
  });

  test('does not mutate its input', () => {
    const env = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feat/x', VITE_META_PIXEL_ID: '1' };
    buildEnvFor(env);
    expect(env.VITE_META_PIXEL_ID).toBe('1');
  });

  test('PRODUCTION_ONLY_VARS covers the pixels and the analytics token', () => {
    expect(PRODUCTION_ONLY_VARS).toEqual(
      expect.arrayContaining([
        'VITE_GOOGLE_ADS_ID',
        'VITE_META_PIXEL_ID',
        'VITE_OPENAI_PIXEL_ID',
        'VITE_CF_BEACON_TOKEN',
      ]),
    );
  });
});
