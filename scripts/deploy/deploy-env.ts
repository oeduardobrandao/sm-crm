/**
 * Which kind of deploy this build is, on either host.
 *
 * An explicit DEPLOY_ENV wins (cf-build.ts sets it for every child step). Otherwise Vercel's
 * VERCEL_ENV, then Cloudflare Workers Builds (WORKERS_CI + WORKERS_CI_BRANCH, production = main).
 * Anything else is a local or CI build.
 */
export type DeployEnv = 'production' | 'preview' | 'development';

type Env = Record<string, string | undefined>;

const KNOWN: readonly DeployEnv[] = ['production', 'preview', 'development'];
export const PRODUCTION_BRANCH = 'main';

export function resolveDeployEnv(env: Env): DeployEnv {
  if (env.DEPLOY_ENV !== undefined) {
    return (KNOWN as readonly string[]).includes(env.DEPLOY_ENV)
      ? (env.DEPLOY_ENV as DeployEnv)
      : 'development';
  }
  if (env.VERCEL_ENV === 'production') return 'production';
  if (env.VERCEL_ENV) return 'preview';
  if (env.WORKERS_CI) {
    return env.WORKERS_CI_BRANCH === PRODUCTION_BRANCH ? 'production' : 'preview';
  }
  return 'development';
}
