// Part 3 (Agenda) seed, on top of ch0..ch2 (Camila, Studio Lumen, Aurora Café).
// Team of four, two more clients, posts + deadlines + client dates for the layers, the
// portal link, and the month's events. Events go through the real RPC, signed in as each
// organizer (agenda_evento_criar needs auth.uid() and the active workspace).
// Idempotent: deletes its own rows first. The film's week starts on WEEK (a Monday) and must
// be in the future when captured, so the Hub lists it under "Próximos".
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { ROOT } from './lib.mjs';
import { sql, one, rows, lit, accounts, service, API_URL } from './db.mjs';

export const WEEK = '2026-10-12';
// Local wall clock `offset` days after WEEK.
export const day = (offset, hm = '00:00') => {
  const t = new Date(`${WEEK}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + offset);
  return `${t.toISOString().slice(0, 10)}T${hm}:00`;
};

const TEAM = [
  { key: 'bianca', nome: 'Bianca Alves', email: 'bianca@studiolumen.com.br', cargo: 'Social media' },
  { key: 'rafael', nome: 'Rafael Nunes', email: 'rafael@studiolumen.com.br', cargo: 'Videomaker' },
];
const CLIENTES = [
  { nome: 'Clínica Vitta', sigla: 'CV', cor: '#0ea5e9', email: 'contato@clinicavitta.com.br' },
  { nome: 'Loja Ninho', sigla: 'LN', cor: '#f97316', email: 'oi@lojaninho.com.br' },
];
const WORKFLOWS = ['Posts de Outubro', 'Campanha Outubro Rosa', 'Coleção de verão'];

function anonKey() {
  const env = readFileSync(process.env.TUTORIAL_LOCAL_ENV, 'utf8');
  return env.match(/^ANON_KEY="?([^"\n]+)/m)[1];
}

export async function signIn(email, password) {
  const c = createClient(API_URL, anonKey(), { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign in ${email}: ${error.message}`);
  return c;
}

async function criar(client, evento, participantes = []) {
  const { data, error } = await client.rpc('agenda_evento_criar', {
    p_evento: { tz: 'America/Sao_Paulo', lembretes: [10], ...evento },
    p_participantes: participantes,
  });
  if (error) throw new Error(`criar ${evento.titulo}: ${error.message}`);
  return Array.isArray(data) ? data[0] : data;
}

export const agendaAccounts = () =>
  JSON.parse(readFileSync(path.join(ROOT, '.work', 'agenda-accounts.json'), 'utf8'));

export async function seedAgenda(state) {
  const A = accounts();
  const conta = state.conta_id;
  const svc = service();
  const accFile = path.join(ROOT, '.work', 'agenda-accounts.json');
  const acc = existsSync(accFile) ? JSON.parse(readFileSync(accFile, 'utf8')) : {};

  // ---- team: Lucas accepts his pending invite; Bianca and Rafael are created and join.
  const lucas = one(`select id from auth.users where email = ${lit(A.member.email)}`);
  sql(`select 1 from accept_workspace_invite('${lucas.id}');
       update profiles set nome = ${lit(A.member.nome)} where id = '${lucas.id}';
       update membros set crm_user_id = '${lucas.id}' where nome = ${lit(A.member.nome)} and conta_id = '${conta}';`);
  // The invite e-mail's set-password step never runs locally.
  await svc.auth.admin.updateUserById(lucas.id, { password: A.member.password, email_confirm: true });
  const users = { camila: state.user_id, lucas: lucas.id };
  for (const m of TEAM) {
    acc[m.key] ??= { email: m.email, password: 'Demo-' + randomBytes(9).toString('base64url') };
    let u = one(`select id from auth.users where email = ${lit(m.email)}`);
    if (!u) {
      const { data, error } = await svc.auth.admin.createUser({
        email: m.email,
        password: acc[m.key].password,
        email_confirm: true,
        user_metadata: { nome: m.nome },
      });
      if (error) throw error;
      u = { id: data.user.id };
    } else {
      await svc.auth.admin.updateUserById(u.id, { password: acc[m.key].password });
    }
    users[m.key] = u.id;
    sql(`insert into membros (user_id, conta_id, nome, cargo, tipo, crm_user_id)
         select '${state.user_id}', '${conta}', ${lit(m.nome)}, ${lit(m.cargo)}, 'clt', '${u.id}'
         where not exists (select 1 from membros where conta_id = '${conta}' and nome = ${lit(m.nome)});
         update profiles set nome = ${lit(m.nome)}, onboarding_complete = true, conta_id = '${conta}'
           where id = '${u.id}';
         insert into invites (conta_id, email, role, invited_by, status, expires_at, membro_id)
         select '${conta}', ${lit(m.email)}, 'agent', '${state.user_id}', 'pending', now() + interval '7 days',
                (select id from membros where conta_id = '${conta}' and nome = ${lit(m.nome)})
         where not exists (select 1 from workspace_members where user_id = '${u.id}' and workspace_id = '${conta}');`);
    sql(`select 1 from accept_workspace_invite('${u.id}')`);
  }
  acc.camila = { email: A.owner.email, password: A.owner.password };
  acc.lucas = { email: A.member.email, password: A.member.password };
  writeFileSync(accFile, JSON.stringify(acc, null, 1));
  state.agenda_users = users;

  // ---- clients
  sql(`update clientes set especialidade = 'Gastronomia' where id = ${state.cliente_id}`);
  for (const c of CLIENTES)
    sql(`insert into clientes (user_id, conta_id, nome, sigla, cor, email, status)
         select '${state.user_id}', '${conta}', ${lit(c.nome)}, ${lit(c.sigla)}, ${lit(c.cor)}, ${lit(c.email)}, 'ativo'
         where not exists (select 1 from clientes where conta_id = '${conta}' and nome = ${lit(c.nome)})`);
  const cli = Object.fromEntries(
    rows(`select id, nome from clientes where conta_id = '${conta}'`).map((r) => [r.nome, r.id]),
  );
  const aurora = state.cliente_id;
  state.agenda_clientes = cli;

  // ---- layers: posts agendados, prazos de entrega, datas dos clientes
  sql(`delete from workflows where conta_id = '${conta}' and titulo in (${WORKFLOWS.map(lit).join(', ')});
       delete from cliente_datas where conta_id = '${conta}';`);
  const wf = (cliente, titulo, etapa, prazo) =>
    one(`with w as (insert into workflows (user_id, conta_id, cliente_id, titulo, status)
           values ('${state.user_id}', '${conta}', ${cliente}, ${lit(titulo)}, 'ativo') returning id),
         e as (insert into workflow_etapas (workflow_id, ordem, nome, prazo_dias, tipo_prazo, status, iniciado_em)
           select id, 0, ${lit(etapa)}, ${prazo}, 'corridos', 'ativo', '${day(0, '09:00')}-03:00'::timestamptz from w)
         select id from w`).id;
  const w1 = wf(aurora, WORKFLOWS[0], 'Design', 2);
  const w2 = wf(cli['Clínica Vitta'], WORKFLOWS[1], 'Revisão', 3);
  wf(cli['Loja Ninho'], WORKFLOWS[2], 'Fotos', 4);
  const post = (wfId, cliente, titulo, tipo, at) =>
    sql(`insert into workflow_posts (workflow_id, conta_id, cliente_id, titulo, tipo, status, scheduled_at, ordem)
         values (${wfId}, '${conta}', ${cliente}, ${lit(titulo)}, '${tipo}', 'agendado', '${at}-03:00', 0)`);
  post(w1, aurora, 'Café da manhã de domingo', 'feed', day(1, '18:00'));
  post(w1, aurora, 'Bastidores da torra', 'reels', day(3, '12:00'));
  post(w1, aurora, 'Dia Mundial da Alimentação', 'carrossel', day(4, '11:00'));
  post(w2, cli['Clínica Vitta'], 'Outubro Rosa: prevenção', 'carrossel', day(2, '10:00'));
  sql(`insert into cliente_datas (cliente_id, conta_id, titulo, data) values
       (${aurora}, '${conta}', 'Aniversário da Aurora Café', '${day(5).slice(0, 10)}'),
       (${cli['Loja Ninho']}, '${conta}', 'Inauguração da loja nova', '${day(22).slice(0, 10)}')`);

  // ---- portal link for Aurora Café
  sql(`update client_hub_tokens set is_active = false where cliente_id = ${aurora}`);
  state.hub_token = one(`insert into client_hub_tokens (cliente_id, conta_id) values (${aurora}, '${conta}')
                         returning token`).token;
  state.hub_slug = one(`select slug from workspaces where id = '${conta}'`).slug;

  // ---- events (the workspace's whole agenda is rebuilt)
  sql(`delete from agenda_eventos where conta_id = '${conta}'; truncate rate_limit_log;`);
  const camila = await signIn(acc.camila.email, acc.camila.password);
  const lucasC = await signIn(acc.lucas.email, acc.lucas.password);
  const bianca = await signIn(acc.bianca.email, acc.bianca.password);
  const rafael = await signIn(acc.rafael.email, acc.rafael.password);
  const U = users;

  await criar(
    camila,
    {
      titulo: 'Planejamento semanal',
      tipo: 'interno',
      inicio_local: day(-13, '09:30'),
      fim_local: day(-13, '10:30'),
      regra: { freq: 'weekly', intervalo: 1, dias_semana: [2] },
      link_reuniao: 'https://meet.google.com/lum-plan-sem',
    },
    [U.lucas, U.bianca, U.rafael],
  );
  state.ev_pauta = (
    await criar(
      camila,
      {
        titulo: 'Reunião de pauta: Aurora Café',
        tipo: 'reuniao',
        cliente_id: aurora,
        compartilhado_cliente: true,
        inicio_local: day(1, '14:00'),
        fim_local: day(1, '15:00'),
        link_reuniao: 'https://meet.google.com/aur-pauta-out',
        descricao: 'Pauta de novembro e datas especiais do mês.',
      },
      [U.bianca],
    )
  ).ocorrencia_id;
  state.ev_relatorio = (
    await criar(
      camila,
      {
        titulo: 'Apresentação do relatório: Clínica Vitta',
        tipo: 'apresentacao',
        cliente_id: cli['Clínica Vitta'],
        inicio_local: day(2, '15:00'),
        fim_local: day(2, '16:00'),
        local: 'Clínica Vitta, Av. Paulista, 1500',
      },
      [U.bianca],
    )
  ).ocorrencia_id;
  state.ev_alinhamento = (
    await criar(
      lucasC,
      {
        titulo: 'Alinhamento de campanha',
        tipo: 'reuniao',
        inicio_local: day(3, '10:00'),
        fim_local: day(3, '11:00'),
        link_reuniao: 'https://meet.google.com/cmp-alin-out',
      },
      [U.camila, U.bianca],
    )
  ).ocorrencia_id;
  await criar(
    rafael,
    {
      titulo: 'Captação de fotos: Loja Ninho',
      tipo: 'captacao',
      cliente_id: cli['Loja Ninho'],
      inicio_local: day(3, '14:00'),
      fim_local: day(3, '17:00'),
      local: 'Loja Ninho, Rua Oscar Freire, 820',
    },
    [U.lucas],
  );
  await criar(bianca, {
    titulo: 'Consulta médica',
    tipo: 'outro',
    privado: true,
    inicio_local: day(4, '16:00'),
    fim_local: day(4, '17:00'),
  });
  await criar(camila, {
    titulo: 'Entrega do planejamento de novembro',
    tipo: 'interno',
    dia_inteiro: true,
    lembretes: [],
    inicio_local: day(4),
    fim_local: day(5),
  });
  // The rest of the month, so the month view is not empty.
  const resto = [
    ['Reunião de pauta: Clínica Vitta', 'reuniao', -6, '11:00', '12:00'],
    ['Gravação de depoimentos: Clínica Vitta', 'gravacao', -4, '14:00', '17:00'],
    ['Apresentação de proposta: Loja Ninho', 'apresentacao', 8, '10:00', '11:00'],
    ['Gravação de reels: Loja Ninho', 'gravacao', 10, '09:00', '12:00'],
    ['Reunião de resultados: Aurora Café', 'reuniao', 16, '15:00', '16:00'],
    ['Captação de fotos: Aurora Café', 'captacao', 17, '08:00', '11:00'],
  ];
  for (const [titulo, tipo, off, h0, h1] of resto)
    await criar(camila, { titulo, tipo, inicio_local: day(off, h0), fim_local: day(off, h1) }, [U.rafael]);

  for (const c of [camila, lucasC, bianca, rafael]) await c.auth.signOut({ scope: 'local' });
  console.log('  agenda seed ok', JSON.stringify({ users: Object.keys(users), clientes: cli }));
}
