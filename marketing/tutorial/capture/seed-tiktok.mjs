// Part 5 (TikTok) seed, with fictional data. Two layers:
//   seedP5Base(state)      Aurora's Instagram (part 1's connection + part 2's history) and the two
//                          extra clients, so the platform pickers and reports have Instagram too.
//                          Padaria Trigo Dourado also gets a TikTok account (the portfolio ranking).
//   seedAuroraTikTok(state) what tiktok-integration's OAuth callback + a few months of the daily
//                          sync would have left for Aurora: the account, 90 days of followers,
//                          16 videos with covers. Episode 1 runs it right after the connect card.
// Tokens stay null: nothing here ever reaches TikTok (the browser mocks creator-info).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { sql, one, lit, service } from './db.mjs';
import { seedInstagram } from './seed-ig.mjs';
import { seedPart2 } from './seed-p2.mjs';

export const TT = {
  aurora: {
    username: 'auroracafe',
    display: 'Aurora Café',
    open_id: 'tt_open_auroracafe',
    followers: 12480,
    following: 86,
    likes: 318400,
    // follower curve: today's count minus this per day, going back
    perDay: 21,
  },
  trigo: {
    username: 'trigodourado',
    display: 'Padaria Trigo Dourado',
    open_id: 'tt_open_trigodourado',
    followers: 4310,
    following: 120,
    likes: 61200,
    perDay: 9,
  },
};

// [cover, title/description, days ago, hour (SP), duration s, views, likes, comments, shares]
const AURORA_VIDEOS = [
  ['tt-01.jpg', 'Cold brew de laranja em 3 passos. Salva pra fazer no fim de semana!', 2, 18, 27, 48200, 3910, 142, 611],
  ['tt-04.jpg', 'Latte art em 30 segundos: a Ju ensina o coração.', 5, 12, 31, 31800, 2840, 96, 388],
  ['tt-03.jpg', 'POV: você pediu o último pão de queijo da fornada.', 8, 19, 14, 92400, 8120, 410, 1530],
  ['tt-06.jpg', 'Teste cego: coado ou espresso? Comenta o seu palpite.', 11, 18, 42, 26700, 1980, 233, 142],
  ['tt-02.jpg', 'Um dia inteiro na nossa torrefação.', 14, 11, 58, 18900, 1420, 61, 97],
  ['tt-09.jpg', 'ASMR: moendo os grãos da semana.', 17, 21, 22, 21300, 1760, 48, 120],
  ['tt-05.jpg', 'Mocha de avelã: só no inverno.', 20, 17, 19, 15600, 1230, 39, 64],
  ['tt-10.jpg', 'Os 3 mais pedidos da casa. O primeiro não surpreende ninguém.', 24, 19, 33, 38900, 3300, 187, 402],
  ['tt-07.jpg', 'Conheça a Ju, nossa barista há 4 anos.', 28, 12, 45, 12800, 1460, 121, 38],
  ['tt-08.jpg', 'Como guardar café em casa sem perder o aroma.', 33, 18, 39, 24100, 2010, 77, 512],
  ['tt-11.jpg', 'A fornada das 6h, sem cortes.', 39, 7, 26, 11200, 860, 22, 31],
  ['tt-12.jpg', 'Responda rápido: doce ou salgado?', 45, 19, 12, 17400, 1390, 344, 55],
  ['tt-13.jpg', 'Café gelado de casa, sem máquina.', 52, 16, 36, 22800, 1880, 64, 470],
  ['tt-14.jpg', 'Pedindo café em 3 sotaques.', 60, 20, 24, 67300, 6020, 512, 1210],
  ['tt-15.jpg', 'De onde vem o nosso grão: Sul de Minas.', 71, 11, 51, 9800, 720, 30, 44],
  ['tt-16.jpg', 'Cartão fidelidade: o 11º café é presente.', 83, 18, 17, 8900, 640, 41, 26],
];
const TRIGO_VIDEOS = [
  ['td-01.jpg', 'A fornada das 5h.', 3, 6, 21, 14800, 1310, 58, 140],
  ['td-03.jpg', 'Sonho de creme: só às sextas.', 9, 17, 15, 22600, 2120, 131, 260],
  ['td-02.jpg', 'Broa de milho da vó, passo a passo.', 16, 15, 48, 8700, 690, 27, 180],
  ['td-04.jpg', 'Pão crocante no dia seguinte: o truque do forno.', 27, 18, 29, 12900, 1040, 44, 520],
  ['td-05.jpg', 'O cheiro da padaria às 6h.', 41, 6, 11, 6400, 540, 12, 18],
  ['td-06.jpg', 'Monte sua cesta de café da manhã.', 55, 10, 25, 5100, 380, 19, 22],
];

async function upload(sb, key, file, type) {
  const body = readFileSync(path.join(ROOT, '.work', 'assets', file));
  const { error } = await sb.storage.from('avatars').upload(key, body, { contentType: type, upsert: true });
  if (error) throw new Error(`upload ${key}: ${error.message}`);
  return sb.storage.from('avatars').getPublicUrl(key).data.publicUrl;
}

async function seedTikTokAccount(sb, clienteId, a, videos, avatarFile) {
  sql(`delete from tiktok_accounts where client_id = ${clienteId}`);
  const avatar = await upload(sb, `tiktok/${a.username}.png`, avatarFile, 'image/png');
  const acc = one(`insert into tiktok_accounts (client_id, tiktok_open_id, username, display_name, avatar_url,
      profile_deep_link, follower_count, following_count, likes_count, video_count,
      encrypted_access_token, encrypted_refresh_token, access_token_expires_at, refresh_token_expires_at,
      scopes, authorization_status, auto_sync_enabled, last_synced_at, created_at)
    values (${clienteId}, '${a.open_id}', '${a.username}', ${lit(a.display)}, ${lit(avatar)},
      'https://www.tiktok.com/@${a.username}', ${a.followers}, ${a.following}, ${a.likes}, ${videos.length},
      null, null, now() + interval '20 hours', now() + interval '340 days',
      '{user.info.basic,user.info.profile,user.info.stats,video.list,video.publish}', 'active', true, now(),
      now() - interval '100 days')
    returning id`).id;

  const hist = [];
  const daily = [];
  for (let n = 95; n >= 0; n--) {
    const f = a.followers - n * a.perDay + (n ? Math.round(Math.sin(n * 1.3) * 6) : 0);
    hist.push(`('${acc}', current_date - ${n}, ${f}, 'api')`);
    daily.push(`('${acc}', current_date - ${n}, ${f}, ${a.following}, ${a.likes - n * 900}, ${videos.length})`);
  }
  sql(`insert into tiktok_follower_history (tiktok_account_id, date, follower_count, source) values ${hist.join(',')}`);
  sql(`insert into tiktok_account_metrics_daily (tiktok_account_id, snapshot_date, follower_count, following_count, likes_count, video_count)
    values ${daily.join(',')}`);

  const vals = [];
  for (const [i, [cover, desc, ago, hour, dur, views, likes, comments, shares]] of videos.entries()) {
    const url = await upload(sb, `tiktok/${a.username}-${cover}`, cover, 'image/jpeg');
    const vid = `7${String(4210000000000000000n + BigInt(i * 7919 + ago)).slice(0, 18)}`;
    vals.push(`('${acc}', '${vid}', ${lit(desc.split(/[.:!?]/)[0])}, ${lit(desc)}, ${dur}, 1920, 1080,
      'https://www.tiktok.com/@${a.username}/video/${vid}', null, ${lit(url)},
      date_trunc('day', now() at time zone 'America/Sao_Paulo') - interval '${ago} days' + interval '${hour + 3} hours',
      ${views}, ${likes}, ${comments}, ${shares}, now())`);
  }
  sql(`insert into tiktok_posts (tiktok_account_id, tiktok_video_id, title, video_description, duration, height, width,
      share_url, embed_link, cover_image_url, posted_at, views, likes, comments, shares, synced_at)
    values ${vals.join(',')}`);
  return acc;
}

export async function seedP5Base(state) {
  const { conta_id: contaId, cliente_id: clienteId, user_id: userId } = state;
  if (!one(`select id from instagram_accounts where client_id = ${clienteId}`)) {
    await seedInstagram({ clienteId, contaId });
    await seedPart2({ contaId, clienteId, userId });
  }
  const trigo = one(`select id from clientes where conta_id = '${contaId}' and nome = 'Padaria Trigo Dourado'`).id;
  const pilates = one(`select id from clientes where conta_id = '${contaId}' and nome = 'Studio Pilates Equilíbrio'`).id;
  state.p5_trigo = trigo;
  state.p5_pilates = pilates;
  const sb = service();
  await seedTikTokAccount(sb, trigo, TT.trigo, TRIGO_VIDEOS, 'cafe-aurora-logo.png');
  // Aurora has no TikTok yet: episode 1 connects it.
  sql(`delete from tiktok_accounts where client_id = ${clienteId}`);
}

export async function seedAuroraTikTok(state) {
  const sb = service();
  state.p5_tt_acc = await seedTikTokAccount(sb, state.cliente_id, TT.aurora, AURORA_VIDEOS, 'cafe-aurora-logo.png');
  return state.p5_tt_acc;
}
