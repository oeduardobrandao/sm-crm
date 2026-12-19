import { describe, expect, test } from 'vitest';
import { resolveDeployEnv } from '../deploy-env';

describe('resolveDeployEnv', () => {
  test.each([
    [{ DEPLOY_ENV: 'preview', VERCEL_ENV: 'production' }, 'preview'],
    [{ DEPLOY_ENV: 'production' }, 'production'],
    [{ VERCEL_ENV: 'production' }, 'production'],
    [{ VERCEL_ENV: 'preview' }, 'preview'],
    [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }, 'production'],
    [{ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'staging' }, 'preview'],
    [{ WORKERS_CI: '1' }, 'preview'],
    [{ DEPLOY_ENV: 'bogus' }, 'development'],
    [{}, 'development'],
  ])('resolveDeployEnv(%o) = %s', (env, expected) => {
    expect(resolveDeployEnv(env)).toBe(expected);
  });
});
