// Browser-side routes for the part-2 chapters.
// - Safety: calls that would leave the local stack (Instagram sync, Gemini analyses) are
//   aborted in the browser, so a misclick can never reach Meta or Google.
// - Two Instagram insight routes decrypt the account token before they read any cache, and
//   the seeded account has no real token. Their answers are built here from the same local
//   rows the rest of the page shows (posts, stories, follower history), in the shape the
//   edge function returns.
// - The https avatar the analytics header requires is served from the local asset.
import path from 'node:path';
import { CRM, ROOT } from './lib.mjs';
import { one } from './db.mjs';
import { DEMOGRAPHICS } from './seed-p2-data.mjs';

export const CORS = {
  'Access-Control-Allow-Origin': CRM,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};
export const json = (r, body, status = 200) =>
  r.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const preflight = (r) => r.request().method() === 'OPTIONS' && r.fulfill({ status: 204, headers: CORS });

const NEVER = [
  /\/functions\/v1\/instagram-analytics\/(ai-analysis|ai-analysis-portfolio|generate-report|send-report-email|report-download)/,
  /\/functions\/v1\/instagram-integration\/(sync|published-media)/,
  /\/functions\/v1\/automation-media\//,
  /^https?:\/\/([a-z0-9-]+\.)*(instagram\.com|claude\.ai|chatgpt\.com|openai\.com)\//,
];

export async function routeP2(ctx, { accId }) {
  for (const re of NEVER) await ctx.route(re, (r) => preflight(r) || r.abort());
  await ctx.route('https://media.auroracafe.test/**', (r) =>
    r.fulfill({ path: path.join(ROOT, '.work', 'assets', 'cafe-aurora-logo.png'), contentType: 'image/png' }),
  );
  await ctx.route(/\/functions\/v1\/instagram-analytics\/demographics\/\d+/, (r) =>
    preflight(r) || json(r, { data: DEMOGRAPHICS, fromCache: true, fetchedAt: new Date().toISOString() }),
  );
  await ctx.route(/\/functions\/v1\/instagram-analytics\/account-metrics\/\d+/, (r) => {
    if (preflight(r)) return;
    const u = new URL(r.request().url());
    const start = u.searchParams.get('start');
    const end = u.searchParams.get('end');
    const len = Math.round((Date.parse(end) - Date.parse(start)) / 86400e3) + 1;
    const prevEnd = new Date(Date.parse(start) - 86400e3).toISOString().slice(0, 10);
    const prevStart = new Date(Date.parse(prevEnd) - (len - 1) * 86400e3).toISOString().slice(0, 10);
    return json(r, {
      period: { start, end, effectiveEnd: end },
      current: windowMetrics(accId, start, end),
      previous: windowMetrics(accId, prevStart, prevEnd),
      source: Object.fromEntries(
        ['reach', 'views', 'saves', 'accounts_engaged', 'profile_views', 'website_clicks', 'follows_and_unfollows'].map((k) => [k, 'live']),
      ),
    });
  });
}

// Account-level numbers for one window, derived from that window's local rows: the account
// reaches fewer people than the sum of its posts (overlap) and is viewed more (stories,
// profile, reels from non-followers).
function windowMetrics(acc, start, end) {
  const from = `'${start}T00:00:00-03:00'`;
  const to = `'${end}T23:59:59-03:00'`;
  const p = one(`select coalesce(sum(impressions),0)::int v, coalesce(sum(reach),0)::int r, coalesce(sum(saved),0)::int s
    from instagram_posts where instagram_account_id = '${acc}' and posted_at between ${from} and ${to}`);
  const st = one(`select coalesce(sum(impressions),0)::int v from instagram_story_insights
    where instagram_account_id = '${acc}' and posted_at between ${from} and ${to}`);
  const f = one(`select (select follower_count from instagram_follower_history where instagram_account_id = '${acc}'
      and date >= '${start}' and date <= '${end}' order by date limit 1) a,
    (select follower_count from instagram_follower_history where instagram_account_id = '${acc}'
      and date >= '${start}' and date <= '${end}' order by date desc limit 1) b`);
  const views = Math.round((p.v + st.v) * 1.16);
  const reach = Math.round(p.r * 0.64);
  const net = f.a != null && f.b != null ? f.b - f.a : 0;
  const unfollows = Math.round(Math.max(net, 0) * 0.3) + 12;
  return {
    reach,
    views,
    saves: Math.round(p.s * 1.08),
    accounts_engaged: Math.round(reach * 0.107),
    profile_views: Math.round(views * 0.033),
    website_clicks: Math.round(views * 0.0017),
    follows_and_unfollows: { follows: net + unfollows, unfollows, net },
    followers: f.a != null && f.b != null ? { start: f.a, end: f.b, delta: net } : null,
  };
}
