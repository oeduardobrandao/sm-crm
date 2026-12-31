// Local Supabase access for seeding between capture steps (never points at a hosted project).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { ROOT } from './lib.mjs';

export const DB_URL = process.env.TUTORIAL_DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54622/postgres';
export const API_URL = 'http://127.0.0.1:54621';
if (!/127\.0\.0\.1|localhost/.test(DB_URL)) throw new Error('refusing to seed a non-local database');

export function sql(q) {
  return execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-q', '-At', '-c', q], { encoding: 'utf8' }).trim();
}
// Rows of a SELECT as objects.
export function rows(q) {
  const out = sql(`select coalesce(json_agg(t), '[]'::json) from (${q}) t`);
  return JSON.parse(out || '[]');
}
export const one = (q) => rows(q)[0];
export function sqlFile(file) {
  return execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', file], { encoding: 'utf8' });
}
export const lit = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

// Service-role client for storage uploads (local stack keys from `supabase status -o env`).
export function service() {
  const envFile = process.env.TUTORIAL_LOCAL_ENV;
  if (!envFile) throw new Error('set TUTORIAL_LOCAL_ENV to the `supabase status -o env` dump');
  const env = Object.fromEntries(
    readFileSync(envFile, 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => {
        const i = l.indexOf('=');
        return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')];
      }),
  );
  return createClient(API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
}

export const accounts = () => JSON.parse(readFileSync(path.join(ROOT, '.work', 'demo-accounts.json'), 'utf8'));
export const owner = () => one(`select p.id as user_id, p.conta_id from profiles p where p.nome = 'Camila Rocha'`);
