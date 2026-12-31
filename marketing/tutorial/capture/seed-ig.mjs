// What instagram-integration's OAuth callback writes after a successful connection,
// with fictional data: the account, 30 days of follower history, recent posts and
// (link flow) the "Instagram conectado pelo cliente" notification. Images go to the
// local public 'avatars' bucket so nothing loads from Meta.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { sql, one, lit, service } from './db.mjs';

export const IG = {
  username: 'cafeaurora',
  user_id: '17841400000000042',
  followers: 8940,
  following: 412,
  media: 318,
  reach: 21380,
  views: 58940,
  engaged: 2310,
  clicks: 164,
};

// [image, media_type, caption, days ago, likes, comments, reach, views, saved, shares]
const POSTS = [
  ['ig-01.jpg', 'CAROUSEL_ALBUM', 'Sexta é dia de café da manhã em dobro. Traga alguém especial e o segundo café é por nossa conta. ☕☕', 2, 412, 38, 3120, 4870, 64, 41],
  ['ig-02.jpg', 'VIDEO', 'Do grão à xícara: um dia inteiro na nossa torrefação, em 30 segundos.', 4, 688, 52, 6940, 11200, 97, 120],
  ['ig-03.jpg', 'IMAGE', 'O clássico da casa: cappuccino de canela. Quentinho, cremoso e sem pressa.', 7, 356, 21, 2480, 3590, 41, 18],
  ['ig-04.jpg', 'IMAGE', 'Novidade no balcão: pão de queijo recheado com requeijão da serra. Sai do forno a cada 30 minutos!', 9, 521, 64, 3870, 5230, 88, 37],
  ['ig-05.jpg', 'VIDEO', 'Torrado aqui mesmo, toda semana. Vem sentir o cheiro de perto.', 12, 734, 45, 7310, 12480, 102, 95],
  ['ig-06.jpg', 'IMAGE', 'Para o fim de tarde: mocha de avelã com chantilly da casa.', 15, 298, 17, 2110, 3020, 36, 12],
  ['ig-07.jpg', 'CAROUSEL_ALBUM', 'Cartão fidelidade de volta! A cada 10 cafés, o próximo é presente. Arrasta para ver como funciona.', 18, 463, 71, 3540, 5010, 120, 58],
  ['ig-08.jpg', 'IMAGE', 'Conheça quem faz o seu café todos os dias. Hoje é a vez da nossa barista Ju. 💛', 21, 587, 93, 4020, 5480, 29, 22],
  ['ig-09.jpg', 'VIDEO', 'Cold brew de laranja: o gelado mais pedido do verão voltou.', 24, 642, 48, 6120, 9870, 84, 76],
  ['post-bastidores.jpg', 'IMAGE', 'Bastidores da sessão de fotos do novo cardápio. Spoiler: vem coisa boa por aí.', 26, 315, 26, 2260, 3140, 22, 9],
  ['post-cafe-da-manha.jpg', 'IMAGE', 'Bom dia com cheirinho de café coado na hora. Abrimos às 7h!', 28, 402, 31, 2790, 3960, 33, 15],
];

async function upload(sb, key, file, type) {
  const body = readFileSync(path.join(ROOT, '.work', 'assets', file));
  const { error } = await sb.storage.from('avatars').upload(key, body, { contentType: type, upsert: true });
  if (error) throw new Error(`upload ${key}: ${error.message}`);
  return sb.storage.from('avatars').getPublicUrl(key).data.publicUrl;
}

// Connects `clienteId`'s Instagram. linkToken: the connect link the client used (marks it used
// and notifies its creator, as the callback does).
export async function seedInstagram({ clienteId, contaId, linkToken }) {
  const sb = service();
  const avatar = await upload(sb, `instagram/cafe-aurora-${clienteId}.png`, 'cafe-aurora-logo.png', 'image/png');
  const thumbs = [];
  for (const [file] of POSTS) thumbs.push(await upload(sb, `mock-posts/${clienteId}-${file}`, file, 'image/jpeg'));

  sql(`delete from instagram_accounts where client_id = ${clienteId}`);
  const acc = one(`insert into instagram_accounts (client_id, instagram_user_id, username, profile_picture_url,
      follower_count, following_count, media_count, encrypted_access_token, token_expires_at,
      reach_28d, impressions_28d, profile_views_28d, website_clicks_28d, accounts_engaged_28d,
      last_synced_at, authorization_status, permissions, auto_sync_enabled)
    values (${clienteId}, '${IG.user_id}', '${IG.username}', ${lit(avatar)},
      ${IG.followers}, ${IG.following}, ${IG.media}, null, now() + interval '59 days',
      ${IG.reach}, ${IG.views}, ${IG.engaged}, ${IG.clicks}, ${IG.engaged},
      now(), 'active', '{instagram_business_basic,instagram_business_manage_insights,instagram_business_content_publish}', true)
    returning id`);

  // 30 days of followers, rising to today's count with a little day-to-day noise.
  const hist = [];
  for (let n = 29; n >= 0; n--) {
    const base = IG.followers - Math.round(n * 11.5);
    const noise = n === 0 ? 0 : Math.round(Math.sin(n * 1.7) * 9);
    hist.push(`('${acc.id}', to_char(current_date - ${n}, 'YYYY-MM-DD'), ${base + noise}, 'api')`);
  }
  sql(`insert into instagram_follower_history (instagram_account_id, date, follower_count, source) values ${hist.join(',')}`);

  // Posted around 15:00 UTC so the UTC date on the card matches the São Paulo date.
  const posts = POSTS.map(
    ([, type, cap, days, likes, comments, reach, views, saved, shares], i) =>
      `('${acc.id}', 'mock_cafeaurora_${String(i + 1).padStart(3, '0')}', ${lit(cap)}, '${type}', null,
        date_trunc('day', now() at time zone 'utc') - interval '${days} days' + interval '15 hours',
        ${likes}, ${comments}, ${reach}, ${views}, ${saved}, ${shares}, now(), ${lit(thumbs[i])}, '{}')`,
  );
  sql(`insert into instagram_posts (instagram_account_id, instagram_post_id, caption, media_type, permalink,
      posted_at, likes, comments, reach, impressions, saved, shares, synced_at, thumbnail_url, unavailable_metrics)
    values ${posts.join(',')}`);

  if (linkToken) {
    const link = one(`update instagram_connect_links set used_at = now() where token = '${linkToken}' returning created_by`);
    const nome = one(`select nome from clientes where id = ${clienteId}`).nome;
    sql(`insert into notifications (workspace_id, user_id, type, metadata, link)
      values ('${contaId}', '${link.created_by}', 'instagram_connected_by_client',
        ${lit(JSON.stringify({ client_name: nome, ig_username: IG.username }))}::jsonb, '/clientes/${clienteId}')`);
  }
  return acc.id;
}
