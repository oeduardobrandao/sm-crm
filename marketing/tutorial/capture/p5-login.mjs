// Part 5: refreshes the owner's session inside .work/owner-state.json with a password sign-in,
// so the chapters do not depend on a refresh token that may have rotated since ch0.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { ROOT } from './lib.mjs';
import { API_URL, accounts } from './db.mjs';

export async function refreshOwnerSession() {
  const file = path.join(ROOT, '.work', 'owner-state.json');
  const env = Object.fromEntries(
    readFileSync(process.env.TUTORIAL_LOCAL_ENV, 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
  );
  const sb = createClient(API_URL, env.ANON_KEY, { auth: { persistSession: false } });
  const A = accounts().owner;
  const { data, error } = await sb.auth.signInWithPassword({ email: A.email, password: A.password });
  if (error) throw error;
  const st = JSON.parse(readFileSync(file, 'utf8'));
  for (const o of st.origins) {
    const item = o.localStorage.find((x) => x.name === 'sb-127-auth-token');
    if (item) item.value = JSON.stringify(data.session);
  }
  writeFileSync(file, JSON.stringify(st));
}
