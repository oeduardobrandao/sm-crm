/**
 * Workers Builds build command for the site Worker (mesaas-site).
 *
 * Runs vercel.json's buildCommand, so the build steps live in one place for both hosts, with:
 * - DEPLOY_ENV set (blog-sync fails closed in production through resolveDeployEnv);
 * - production-only variables removed on every non-production build, so pixels and the
 *   analytics token never reach a preview.
 * Then checks the Cloudflare asset limits and writes dist/_headers (hashed assets the Worker never
 * sees) and dist/.assetsignore.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderAssetHeadersFile, type VercelConfig } from '../../workers/site/src/routing';
import { findAssetLimitViolations, MAX_ASSET_BYTES } from './asset-limits';
import { resolveDeployEnv } from './deploy-env';

export const PRODUCTION_ONLY_VARS = [
  'VITE_GOOGLE_ADS_ID',
  'VITE_META_PIXEL_ID',
  'VITE_OPENAI_PIXEL_ID',
  'VITE_CF_BEACON_TOKEN',
] as const;

type Env = Record<string, string | undefined>;

export function buildEnvFor(env: Env): Env {
  const deployEnv = resolveDeployEnv(env);
  const out: Env = { ...env, DEPLOY_ENV: deployEnv };
  if (deployEnv !== 'production') for (const name of PRODUCTION_ONLY_VARS) delete out[name];
  return out;
}

function main(): void {
  const env = buildEnvFor(process.env);
  console.log(`deploy env: ${env.DEPLOY_ENV}, branch: ${env.WORKERS_CI_BRANCH ?? '(none)'}`);

  const cfg = JSON.parse(readFileSync('vercel.json', 'utf8')) as VercelConfig & {
    buildCommand: string;
  };
  const build = spawnSync('sh', ['-c', cfg.buildCommand], {
    env: env as NodeJS.ProcessEnv,
    stdio: 'inherit',
  });
  if (build.status !== 0) process.exit(build.status ?? 1);

  const violations = findAssetLimitViolations('dist');
  for (const v of violations) {
    console.error(
      v.reason === 'too_large'
        ? `asset-limits: dist/${v.path} is ${v.bytes} bytes (limit ${MAX_ASSET_BYTES})`
        : 'asset-limits: dist has too many files',
    );
  }
  if (violations.length) process.exit(1);

  writeFileSync('dist/_headers', renderAssetHeadersFile(cfg));
  writeFileSync('dist/.assetsignore', '**/.gitkeep\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
