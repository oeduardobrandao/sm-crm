// Part 4 (Linha editorial) seed, on top of ch0..ch2 (Camila, Studio Lumen, Aurora Café).
// Turns the flag on for the Pro catalog, brings Lucas in, adds two more clients (Clínica Vitta
// already has a draft linha, so the rail shows a status), gives Aurora Café its logo and a
// portal link, and wipes the month's linhas. The film plans MES, the month after the capture.
// Idempotent: deletes its own rows first.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { sql, one, rows, lit, accounts, service } from './db.mjs';

export const MES = '2026-11';
export const PERIODO = `${MES}-01`;
const d = (dia) => `${MES}-${String(dia).padStart(2, '0')}`;

const CLIENTES = [
  { nome: 'Clínica Vitta', sigla: 'CV', cor: '#0ea5e9', email: 'contato@clinicavitta.com.br' },
  { nome: 'Loja Ninho', sigla: 'LN', cor: '#f97316', email: 'oi@lojaninho.com.br' },
];

// The custom column the film creates in "Colunas" (p4ch1).
export const PILAR = { nome: 'Pilar', opcoes: ['Bastidores', 'Educativo', 'Produto', 'Comunidade'] };

// Aurora Café's month. The first row is typed on screen (p4ch1); the rest are seeded in a
// shuffled order so "Ordenar por data" visibly reorders them.
export const PRIMEIRA = {
  data: d(3),
  tipo: 'reels',
  titulo: 'Bastidores da torra',
  direcao: 'Abrir com o som do grão estalando. A torra do início ao fim em 20 segundos.',
  pilar: 'Bastidores',
};
export const RESTO = [
  { data: d(18), tipo: 'carrossel', titulo: 'Do grão à xícara', direcao: 'A fazenda parceira e o produtor. Uma foto por etapa.', pilar: 'Bastidores' },
  { data: d(5), tipo: 'carrossel', titulo: '5 jeitos de passar café em casa', direcao: 'Um método por lâmina, com a moagem certa. Fechar com convite para a loja.', pilar: 'Educativo' },
  { data: d(26), tipo: 'reels', titulo: 'Um dia na Aurora', direcao: 'Timelapse da abertura ao fechamento, trilha leve.', pilar: 'Bastidores' },
  { data: d(8), tipo: 'feed', titulo: 'Café da manhã de domingo', direcao: 'Mesa posta com luz da manhã. Legenda curta com o horário de domingo.', pilar: 'Produto' },
  { data: d(14), tipo: 'stories', titulo: 'Enquete: qual é o seu café?', direcao: 'Enquete com duas opções e caixinha de perguntas.', pilar: 'Comunidade' },
  { data: d(11), tipo: 'reels', titulo: 'Latte art passo a passo', direcao: 'Barista em close, câmera fixa. Cada etapa escrita na tela.', pilar: 'Educativo' },
  { data: d(22), tipo: 'feed', titulo: 'Bolo de laranja novo', direcao: 'Produto em destaque, fundo neutro. Preço na legenda.', pilar: 'Produto' },
];

const VITTA = [
  { data: d(4), tipo: 'carrossel', titulo: 'Novembro Azul: quando fazer o check-up' },
  { data: d(10), tipo: 'reels', titulo: 'Conheça a equipe' },
  { data: d(17), tipo: 'feed', titulo: 'Depoimento de paciente' },
  { data: d(24), tipo: 'carrossel', titulo: 'Mitos sobre exames de rotina' },
];

export async function seedLinha(state) {
  const A = accounts();
  const conta = state.conta_id;
  const svc = service();

  sql(`update plans set feature_linha_editorial = true where id in ('pro', 'max')`);

  // ---- Lucas accepts his pending invite (ch1), so the team has two people.
  const lucas = one(`select id from auth.users where email = ${lit(A.member.email)}`);
  if (lucas) {
    sql(`select 1 from accept_workspace_invite('${lucas.id}');
         update profiles set nome = ${lit(A.member.nome)} where id = '${lucas.id}';
         update membros set crm_user_id = '${lucas.id}' where nome = ${lit(A.member.nome)} and conta_id = '${conta}';`);
    await svc.auth.admin.updateUserById(lucas.id, { password: A.member.password, email_confirm: true });
  }

  // ---- clients
  sql(`update clientes set especialidade = 'Gastronomia' where id = ${state.cliente_id}`);
  for (const c of CLIENTES)
    sql(`insert into clientes (user_id, conta_id, nome, sigla, cor, email, status)
         select '${state.user_id}', '${conta}', ${lit(c.nome)}, ${lit(c.sigla)}, ${lit(c.cor)}, ${lit(c.email)}, 'ativo'
         where not exists (select 1 from clientes where conta_id = '${conta}' and nome = ${lit(c.nome)})`);
  const cli = Object.fromEntries(
    rows(`select id, nome from clientes where conta_id = '${conta}'`).map((r) => [r.nome, r.id]),
  );
  state.linha_clientes = cli;

  // Aurora Café's logo (what ch2's avatar upload writes).
  const logo = `clientes/${state.cliente_id}/${randomUUID()}.png`;
  const { error } = await svc.storage
    .from('avatars')
    .upload(logo, readFileSync(path.join(ROOT, '.work', 'assets', 'cafe-aurora-logo.png')), {
      contentType: 'image/png',
      upsert: true,
    });
  if (error) throw error;
  const { data: pub } = svc.storage.from('avatars').getPublicUrl(logo);
  sql(`update clientes set foto_url = ${lit(pub.publicUrl)} where id = ${state.cliente_id}`);

  // ---- portal link for Aurora Café
  sql(`update client_hub_tokens set is_active = false where cliente_id = ${state.cliente_id}`);
  state.hub_token = sql(`insert into client_hub_tokens (cliente_id, conta_id) values (${state.cliente_id}, '${conta}')
                         returning token`);
  state.hub_slug = one(`select slug from workspaces where id = '${conta}'`).slug;

  // ---- a clean month: no linhas, no custom columns, no notifications, no converted posts
  sql(`delete from workflow_posts where conta_id = '${conta}' and created_via = 'linha_editorial';
       delete from workflows where conta_id = '${conta}' and titulo ilike '%linha editorial%';
       delete from linha_editorial_respostas where conta_id = '${conta}';
       delete from linha_editorial_itens where conta_id = '${conta}';
       delete from linhas_editoriais where conta_id = '${conta}';
       delete from linha_editorial_colunas where conta_id = '${conta}';
       delete from notifications where conta_id = '${conta}';
       truncate rate_limit_log;`);

  // Clínica Vitta: a draft linha, so the rail shows one with a status next to the others.
  const vitta = sql(`insert into linhas_editoriais (conta_id, cliente_id, periodo, created_by)
                     values ('${conta}', ${cli['Clínica Vitta']}, '${PERIODO}', '${state.user_id}') returning id`);
  VITTA.forEach((r, i) =>
    sql(`insert into linha_editorial_itens (conta_id, linha_id, data, tipo, titulo, ordem)
         values ('${conta}', '${vitta}', '${r.data}', '${r.tipo}', ${lit(r.titulo)}, ${i})`),
  );
  console.log('  linha seed ok', JSON.stringify(cli));
}

// After p4ch1 created Aurora's linha, its first row and the Pilar column on screen.
export function seedLinhaRows(state) {
  const conta = state.conta_id;
  const linha = one(`select id from linhas_editoriais where conta_id = '${conta}'
                     and cliente_id = ${state.cliente_id} and periodo = '${PERIODO}'`);
  const col = one(`select id, config from linha_editorial_colunas where conta_id = '${conta}' and nome = ${lit(PILAR.nome)}`);
  const opt = (label) => col?.config?.options?.find((o) => o.label === label)?.id;
  sql(`delete from linha_editorial_itens where linha_id = '${linha.id}' and titulo in (${RESTO.map((r) => lit(r.titulo)).join(', ')})`);
  const base = Number(sql(`select coalesce(max(ordem), -1) + 1 from linha_editorial_itens where linha_id = '${linha.id}'`));
  RESTO.forEach((r, i) => {
    const valores = col && opt(r.pilar) ? JSON.stringify({ [col.id]: opt(r.pilar) }) : '{}';
    sql(`insert into linha_editorial_itens (conta_id, linha_id, data, tipo, titulo, direcao, valores, ordem)
         values ('${conta}', '${linha.id}', '${r.data}', '${r.tipo}', ${lit(r.titulo)}, ${lit(r.direcao)}, ${lit(valores)}::jsonb, ${base + i})`);
  });
  // The typed first row gets its Pilar too.
  if (col && opt(PRIMEIRA.pilar))
    sql(`update linha_editorial_itens set valores = jsonb_build_object('${col.id}', '${opt(PRIMEIRA.pilar)}')
         where linha_id = '${linha.id}' and titulo = ${lit(PRIMEIRA.titulo)}`);
  state.linha_id = linha.id;
  return linha.id;
}
