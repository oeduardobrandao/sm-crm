// Drives the real CRM/Hub through every tutorial chapter, in order, saving stills.
//   node capture/run.mjs                 all chapters (expects a fresh `seed/reset.sh` DB)
//   node capture/run.mjs ch3 ch4         only these (state from earlier chapters must exist)
// State shared between chapters (ids, tokens) lives in .work/state.json.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { launch, newPage, ROOT, CRM } from './lib.mjs';

const STATE = path.join(ROOT, '.work', 'state.json');
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const saveState = () => writeFileSync(STATE, JSON.stringify(state, null, 1));

const ORDER = ['ch0', 'ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8'];
const want = process.argv.slice(2).length ? process.argv.slice(2) : ORDER;

// Network the capture must never reach (third parties, prod).
const BLOCK =
  /(stripe\.com|posthog\.com|crisp\.chat|sentry\.io|ui-avatars\.com|api\.resend\.com|graph\.facebook\.com|facebook\.com|fbcdn\.net|cdninstagram\.com|graph\.instagram\.com|api\.instagram\.com|skjzpekeqefvlojenfsw\.supabase\.co|wlyzhyfondykzpsiqsce\.supabase\.co|va\.vercel-scripts\.com)/;

const browser = await launch();
const OWNER_STATE = path.join(ROOT, '.work', 'owner-state.json');

async function ownerPage() {
  const { ctx, page } = await newPage(browser, existsSync(OWNER_STATE) ? { storage: OWNER_STATE } : {});
  await ctx.route(BLOCK, (r) => r.abort());
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: CRM });
  // Per-workspace overlays off once the conta is known (guide, tours, nudges).
  await ctx.addInitScript((conta) => {
    if (!conta) return;
    try {
      const set = (k, v) => localStorage.getItem(k) === null && localStorage.setItem(k, v);
      set(`entregas_explainer_dismissed_${conta}`, 'true');
      set(`entregas_tour_done_${conta}`, 'true');
      set(`trial_nudge_dismissed_${conta}`, new Date().toISOString());
      set(`whatsapp_support_dismissed_${conta}`, new Date().toISOString());
      set(`automacoes_tour_seen:${conta}`, '1');
      set('workflow-drawer-fullscreen', '0');
      set('theme', 'light');
    } catch {}
  }, state.conta_id || null);
  return { ctx, page };
}

async function clientPage() {
  const { ctx, page } = await newPage(browser);
  await ctx.route(BLOCK, (r) => r.abort());
  return { ctx, page };
}

const env = { browser, state, saveState, ownerPage, clientPage, OWNER_STATE };
try {
  for (const ch of ORDER) {
    if (!want.includes(ch)) continue;
    const file = path.join(ROOT, 'capture', 'chapters', `${ch}.mjs`);
    if (!existsSync(file)) {
      console.log(`-- ${ch}: no script yet`);
      continue;
    }
    console.log(`== ${ch}`);
    const mod = await import(file);
    await mod.default(env);
    saveState();
  }
} finally {
  saveState();
  await browser.close();
}
