// Part 2 seed, run once before the part-2 chapters (on top of part 1's end state).
// Everything here is what months of real use would have left behind, with fictional data:
// older Instagram posts (the report month and the one before it), 6 months of followers,
// stories, post tags, monthly account metrics, the audience cache the report reads, two
// more clients for the portfolio, and Aurora's Instagram as a current connection (the
// comment and message permissions automations need). Re-runnable: it clears its own rows.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { sql, one, rows, lit, service } from './db.mjs';
import { P2_POSTS, P2_TAGS, DEMOGRAPHICS, EXTRA_CLIENTS } from './seed-p2-data.mjs';

export const AVATAR_HTTPS = 'https://media.auroracafe.test/avatar.png';
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

// Previous calendar month (UTC), which is what "Novo relatório" defaults to.
export function reportMonths(now = new Date()) {
  const P = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const P1 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  const end = (m) => new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0));
  return { P, P1, Pend: end(P), P1end: end(P1) };
}

// São Paulo wall-clock time -> ISO with offset.
function whenOf(w, { P }) {
  if (w.month === 'P')
    return `${P.getUTCFullYear()}-${pad(P.getUTCMonth() + 1)}-${pad(w.day)}T${pad(w.hour)}:00:00-03:00`;
  const spToday = new Date(Date.now() - 3 * 3600e3);
  const base = new Date(spToday.getTime() - (61 + 7 * w.weeksBack) * 86400e3);
  const back = ((base.getUTCDay() + 6) % 7 - w.weekday + 7) % 7;
  const d = new Date(base.getTime() - back * 86400e3);
  return `${ymd(d)}T${pad(w.hour)}:00:00-03:00`;
}

// Followers n days ago, continuing part 1's 30-day curve (seed-ig.mjs) further back.
function followersAt(n) {
  const noise = Math.round(Math.sin(n * 1.7) * 9);
  if (n < 30) return null;
  if (n < 60) return 8606 - 10 * (n - 29) + noise;
  if (n < 90) return 8306 - 7 * (n - 59) + noise;
  return 8096 - 6 * (n - 89) + noise;
}

async function upload(sb, key, file, type) {
  const body = readFileSync(path.join(ROOT, '.work', 'assets', file));
  const { error } = await sb.storage.from('avatars').upload(key, body, { contentType: type, upsert: true });
  if (error) throw new Error(`upload ${key}: ${error.message}`);
  return sb.storage.from('avatars').getPublicUrl(key).data.publicUrl;
}

export async function seedPart2({ contaId, clienteId, userId }) {
  const sb = service();
  const acc = one(`select id from instagram_accounts where client_id = ${clienteId}`).id;
  const months = reportMonths();

  // ---- clean what a previous run left
  sql(`delete from instagram_posts where instagram_account_id = '${acc}' and instagram_post_id like 'mock_auroracafe_p2_%'`);
  sql(`delete from instagram_story_insights where instagram_account_id = '${acc}'`);
  sql(`delete from instagram_post_tag_assignments where tag_id in (select id from instagram_post_tags where conta_id = '${contaId}')`);
  sql(`delete from instagram_post_tags where conta_id = '${contaId}'`);
  sql(`delete from instagram_account_metrics_monthly where instagram_account_id = '${acc}'`);
  sql(`delete from instagram_account_metrics_daily where instagram_account_id = '${acc}'`);
  sql(`delete from instagram_analytics_cache where instagram_account_id = '${acc}'`);
  sql(`delete from instagram_follower_history where instagram_account_id = '${acc}' and date < to_char(current_date - 29, 'YYYY-MM-DD')`);
  sql(`delete from clientes where conta_id = '${contaId}' and nome in (${EXTRA_CLIENTS.map((c) => lit(c.nome)).join(',')})`);

  // ---- Aurora: a current connection, with the https avatar the analytics header needs
  sql(`update clientes set especialidade = 'Cafeteria' where id = ${clienteId}`);
  sql(`update instagram_accounts set
      permissions = '{instagram_business_basic,instagram_business_manage_insights,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_messages}',
      comments_subscribed_at = now() - interval '20 days',
      token_expires_at = now() + interval '59 days',
      last_synced_at = now(),
      profile_picture_url = ${lit(AVATAR_HTTPS)}
    where id = '${acc}'`);

  // ---- older posts
  const values = [];
  for (const p of P2_POSTS) {
    const url = await upload(sb, `mock-posts/${clienteId}-p2-${p.key}.jpg`, `p2-${p.key}.jpg`, 'image/jpeg');
    const [likes, comments, reach, views, saved, shares] = p.m;
    values.push(`('${acc}', 'mock_auroracafe_p2_${p.key}', ${lit(p.caption)}, '${p.type}', null,
      '${whenOf(p.when, months)}', ${likes}, ${comments}, ${reach}, ${views}, ${saved}, ${shares},
      now(), ${lit(url)}, '{}')`);
  }
  sql(`insert into instagram_posts (instagram_account_id, instagram_post_id, caption, media_type, permalink,
      posted_at, likes, comments, reach, impressions, saved, shares, synced_at, thumbnail_url, unavailable_metrics)
    values ${values.join(',')}`);

  // ---- followers, 30..179 days back
  const hist = [];
  for (let n = 30; n < 180; n++)
    hist.push(`('${acc}', to_char(current_date - ${n}, 'YYYY-MM-DD'), ${followersAt(n)}, 'api')`);
  sql(`insert into instagram_follower_history (instagram_account_id, date, follower_count, source)
    values ${hist.join(',')} on conflict (instagram_account_id, date) do nothing`);

  // ---- stories: last 30 days, and the 30 before (lower, so every story KPI compares up)
  const cur = [1, 2, 3, 5, 6, 8, 10, 12, 14, 16, 19, 22, 25, 27];
  const curReach = [1240, 1180, 1310, 1090, 1420, 980, 1160, 1275, 1050, 1390, 1120, 1010, 1230, 1150];
  const curReplies = [9, 4, 12, 3, 15, 2, 6, 8, 5, 11, 3, 4, 7, 6];
  const curShares = [4, 2, 6, 1, 7, 1, 3, 5, 2, 6, 2, 1, 4, 3];
  const prev = [31, 33, 36, 38, 41, 44, 46, 49, 52, 55, 58];
  const prevReach = [980, 1040, 910, 1110, 870, 1020, 950, 1150, 890, 1060, 930];
  const story = (id, ago, reach, replies, shares, exitRate) => {
    const impr = Math.round(reach * 1.14);
    return `('${acc}', '${id}', 'STORY', null, date_trunc('day', now() at time zone 'utc') - interval '${ago} days' + interval '13 hours',
      date_trunc('day', now() at time zone 'utc') - interval '${ago} days' + interval '37 hours',
      ${reach}, ${impr}, ${replies}, ${Math.round(impr * 0.17)}, ${Math.round(impr * 0.035)}, ${Math.round(impr * exitRate)}, ${shares})`;
  };
  const st = [
    ...cur.map((ago, i) => story(`mock_story_aurora_${pad(i + 1)}`, ago, curReach[i], curReplies[i], curShares[i], i === 3 || i === 10 ? 0.2 : 0.08)),
    ...prev.map((ago, i) => story(`mock_story_aurora_p${pad(i + 1)}`, ago, prevReach[i], 3 + (i % 5), 1 + (i % 3), 0.14)),
  ];
  sql(`insert into instagram_story_insights (instagram_account_id, instagram_media_id, media_type, thumbnail_url,
      posted_at, expired_at, reach, impressions, replies, taps_forward, taps_back, exits, shares) values ${st.join(',')}`);

  // ---- tags on part 1's posts
  const tagId = {};
  for (const [name, color] of P2_TAGS.tags)
    tagId[name] = one(`insert into instagram_post_tags (conta_id, tag_name, color) values ('${contaId}', ${lit(name)}, '${color}') returning id`).id;
  for (const [suffix, tag] of Object.entries(P2_TAGS.assign))
    sql(`insert into instagram_post_tag_assignments (post_id, tag_id)
      select id, ${tagId[tag]} from instagram_posts where instagram_account_id = '${acc}' and instagram_post_id = 'mock_auroracafe_${suffix}'`);

  // ---- monthly account metrics (the report's KPI cards) and month-end follower closes
  const close = (d) => {
    const r = one(`select follower_count from instagram_follower_history where instagram_account_id = '${acc}' and date = '${ymd(d)}'`);
    return r ? r.follower_count : null;
  };
  const dayBefore = (d) => new Date(d.getTime() - 86400e3);
  const netP = close(months.Pend) - close(dayBefore(months.P));
  const netP1 = close(months.P1end) - close(dayBefore(months.P1));
  sql(`insert into instagram_account_metrics_monthly (instagram_account_id, month, reach_month, views_month, saves_month,
      accounts_engaged_month, profile_views_month, website_clicks_month, follows_month, unfollows_month) values
    ('${acc}', '${ymd(months.P)}', 24650, 78420, 894, 2215, 3380, 187, ${netP + 86}, 86),
    ('${acc}', '${ymd(months.P1)}', 21470, 66310, 742, 1840, 2960, 158, ${netP1 + 94}, 94)`);
  sql(`insert into instagram_account_metrics_daily (instagram_account_id, snapshot_date, followers_count) values
    ('${acc}', '${ymd(months.Pend)}', ${close(months.Pend)}), ('${acc}', '${ymd(months.P1end)}', ${close(months.P1end)})`);

  // ---- audience: the report reads this cache row (the metrics page gets a browser mock)
  sql(`insert into instagram_analytics_cache (instagram_account_id, cache_key, data, fetched_at)
    values ('${acc}', 'demographics', ${lit(JSON.stringify(DEMOGRAPHICS))}::jsonb, now())`);

  // ---- two more clients with Instagram
  for (const c of EXTRA_CLIENTS) {
    const cid = one(`insert into clientes (user_id, conta_id, nome, sigla, cor, status, especialidade)
      values ('${userId}', '${contaId}', ${lit(c.nome)}, '${c.sigla}', '${c.cor}', 'ativo', ${lit(c.especialidade)}) returning id`).id;
    const g = c.ig;
    const a = one(`insert into instagram_accounts (client_id, instagram_user_id, username, profile_picture_url,
        follower_count, following_count, media_count, encrypted_access_token, token_expires_at,
        reach_28d, impressions_28d, profile_views_28d, website_clicks_28d, accounts_engaged_28d,
        last_synced_at, authorization_status, permissions, auto_sync_enabled)
      values (${cid}, '${g.user_id}', '${g.username}', '', ${g.followers}, ${g.following}, ${g.media}, null,
        now() + interval '50 days', ${g.reach}, ${g.views}, ${Math.round(g.views * 0.04)}, ${g.clicks}, ${g.engaged},
        now(), 'active', '{instagram_business_basic,instagram_business_manage_insights,instagram_business_content_publish}', true)
      returning id`).id;
    const h = [];
    for (let n = 45; n >= 0; n--)
      h.push(`('${a}', to_char(current_date - ${n}, 'YYYY-MM-DD'), ${g.followers - Math.round((n * g.growth) / 28) + (n ? Math.round(Math.sin(n * 2.3) * 4) : 0)}, 'api')`);
    sql(`insert into instagram_follower_history (instagram_account_id, date, follower_count, source) values ${h.join(',')}`);
    const caps = CAPTIONS[c.sigla];
    const ps = c.posts.map(([ago, hour, type, likes, comments, reach, views, saved, shares], i) =>
      `('${a}', 'mock_${g.username}_${pad(i + 1)}', ${lit(caps[i])}, '${type}', null,
        date_trunc('day', now() at time zone 'America/Sao_Paulo') - interval '${ago} days' + interval '${hour} hours' + interval '3 hours',
        ${likes}, ${comments}, ${reach}, ${views}, ${saved}, ${shares}, now(), null, '{}')`);
    sql(`insert into instagram_posts (instagram_account_id, instagram_post_id, caption, media_type, permalink,
        posted_at, likes, comments, reach, impressions, saved, shares, synced_at, thumbnail_url, unavailable_metrics)
      values ${ps.join(',')}`);
  }

  // The heatmap and "Sugerir horário" share a 12 h cache: drop it so it is rebuilt from all posts.
  sql(`delete from instagram_analytics_cache where instagram_account_id = '${acc}' and cache_key = 'best_times'`);
  return { acc, month: ymd(months.P).slice(0, 7), posts: rows(`select count(*) from instagram_posts where instagram_account_id = '${acc}'`)[0].count };
}

const CAPTIONS = {
  TD: [
    'Pão de fermentação natural saindo agora.',
    'Bastidores da fornada das 5h.',
    'Sonho de creme: só às sextas.',
    'Monte sua cesta de café da manhã.',
    'Broa de milho quentinha.',
  ],
  PE: [
    'Três exercícios para a postura no trabalho.',
    'Aula experimental grátis esta semana.',
    'Respiração: o primeiro passo do pilates.',
    'Alongamento de 5 minutos para depois do expediente.',
    'Conheça nossas instrutoras.',
    'Pilates para iniciantes: o que esperar da primeira aula.',
  ],
};
