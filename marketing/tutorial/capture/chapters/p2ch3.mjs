// Part 2, chapter 3: Instagram comment-to-DM automations (/automacoes). One automation is
// created on camera for the scheduled post from part 1; the others and their sends are
// seeded by SQL afterwards (only the service role writes sends and counters). Saving is a
// plain insert: nothing here reaches Instagram. Never clicks "Atualizar", "Escolher post
// publicado" or "Reconectar Instagram", nor the preview's button bubble (a real link).
// Needs p2ch1's seed (the account is automation-ready).
import { CRM, chapter, navLink } from '../lib.mjs';
import { sql, lit } from '../db.mjs';
import { toTop, union } from './p2ch1.mjs';

export const NOME = 'Lançamento latte doce de leite';
const DM = 'Oi! O latte de doce de leite chegou ☕ Garanta o seu com 10% de desconto na primeira semana:';
const BOTAO = 'Quero o desconto';
const URL = 'https://auroracafe.exemplo/latte';
const RESPOSTAS = ['Te mandei no direct! ☕', 'Corre no direct, tem desconto te esperando 💛'];

export default async function ({ state, ownerPage, OWNER_STATE }) {
  const conta = state.conta_id;
  const cli = state.cliente_id;
  sql(`delete from instagram_comment_automations where conta_id = '${conta}'`);

  const C = chapter('p2ch3');
  const { ctx, page } = await ownerPage();
  const away = () => page.mouse.move(700, 800);
  await page.goto(CRM + '/dashboard');
  const nav = navLink(page, 'Automações');
  await nav.waitFor();
  await C.shot(page, 'nav', { settleMs: 800, rects: { automacoes: nav } });

  // ---- empty page + checklist
  await nav.click();
  await page.getByRole('heading', { level: 1, name: 'Automações' }).waitFor();
  const checklist = page.getByTestId('automacoes-checklist');
  await checklist.waitFor();
  await page.getByRole('cell', { name: 'Nenhuma automação ainda.' }).waitFor();
  await away();
  const nova = page.getByRole('button', { name: 'Nova automação' });
  await C.shot(page, 'vazio', {
    settleMs: 700,
    rects: {
      nova,
      checklist,
      passo1: page.getByTestId('checklist-step-1'),
      passo2: page.getByTestId('checklist-step-2'),
      passo3: page.getByTestId('checklist-step-3'),
      tabela: page.locator('table').first(),
    },
  });

  // ---- the form
  await nova.click();
  const dlg = page.getByRole('dialog', { name: 'Nova automação' });
  await dlg.waitFor();
  const scroller = dlg.locator('[data-dialog-scroll]');
  const preview = dlg.locator('[class~="md:sticky"]').first();
  const toField = async (loc, off = 12) => {
    await loc.first().evaluate((el, off) => {
      el.scrollIntoView({ block: 'start' });
      el.closest('[data-dialog-scroll]')?.scrollBy(0, -off);
    }, off);
    await page.waitForTimeout(350);
  };
  const nome = dlg.locator('#automacao-nome');
  await C.shot(page, 'form', {
    settleMs: 600,
    rects: { dialog: dlg, nome, preview, cliente: dlg.getByRole('combobox', { name: 'Cliente' }) },
  });
  await C.typeShots(page, nome, NOME, 'type-nome');

  const cliente = dlg.getByRole('combobox', { name: 'Cliente' });
  await cliente.click();
  const opt = page.getByRole('option', { name: 'Aurora Café' });
  await opt.waitFor();
  await C.shot(page, 'cliente-lista', { settleMs: 300, rects: { cliente, opcao: opt } });
  await opt.click();
  await away();
  await C.shot(page, 'cliente-ok', {
    settleMs: 400,
    rects: { cliente, preview, dm: preview.locator('> *').first() },
  });

  // Target: a post that is still in production.
  const alvo = dlg.locator('[data-tour=campo-alvo]');
  await toField(alvo);
  await dlg.getByRole('radio', { name: 'Post específico' }).click();
  const card = dlg.getByRole('button', { name: 'Latte de doce de leite' });
  await card.waitFor();
  await card.locator('img').first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  await away();
  const hint = dlg.getByText('A automação começa a valer quando o post for publicado.');
  await C.shot(page, 'alvo', {
    rects: {
      alvo,
      todos: dlg.getByRole('radio', { name: 'Todos os posts' }).locator('xpath=..'),
      especifico: dlg.getByRole('radio', { name: 'Post específico' }).locator('xpath=..'),
      origem: dlg.getByRole('group', { name: 'Origem do post' }),
      card,
      hint,
    },
  });
  await card.click();
  await away();
  await C.shot(page, 'alvo-ok', { settleMs: 300, rects: { card, hint } });

  // Keywords: typed, Enter turns each into a badge.
  const palavras = dlg.locator('[data-tour=campo-palavras]');
  await toField(palavras, 60);
  const kw = dlg.getByPlaceholder('Digite e pressione Enter');
  await C.shot(page, 'palavras', { rects: { palavras, kw } });
  await C.typeShots(page, kw, 'eu quero', 'type-kw1');
  await kw.press('Enter');
  await C.shot(page, 'kw1', { settleMs: 200, rects: { palavras, kw } });
  await C.typeShots(page, kw, 'latte', 'type-kw2');
  await kw.press('Enter');
  await away();
  await C.shot(page, 'kw2', { settleMs: 200, rects: { palavras, kw } });

  // The DM, with the live preview beside it (one crop covers both).
  const dmField = dlg.locator('[data-tour=campo-dm]');
  await toField(dmField, 12);
  const dm = dlg.locator('#automacao-dm');
  await C.shot(page, 'dm', { rects: { campo: dmField, dm, preview } });
  await dm.click();
  const dmBox = await union(dm, preview.locator('> *').first());
  await C.typeShots(page, dm, DM, 'type-dm', { region: dmBox, every: 2 });
  await away();
  await C.shot(page, 'dm-ok', {
    settleMs: 300,
    rects: {
      campo: dmField,
      bolha: dlg.getByTestId('dm-preview-bubble'),
      preview,
      contador: dmField.getByText(/\/1000/),
    },
  });

  // A link button.
  const botoes = dlg.locator('[data-tour=campo-botoes]');
  await toField(botoes, 12);
  const add = dlg.getByRole('button', { name: 'Adicionar botão' });
  await C.shot(page, 'botoes', { rects: { botoes, add, preview } });
  await add.click();
  const titulo = dlg.getByLabel('Título do botão').first();
  await titulo.waitFor();
  await C.shot(page, 'botao-novo', { settleMs: 300, rects: { botoes, titulo, preview } });
  const tBox = await union(titulo, preview.locator('> *').first());
  await C.typeShots(page, titulo, BOTAO, 'type-botao', { region: tBox });
  const url = dlg.getByLabel('URL do botão').first();
  await C.typeShots(page, url, URL, 'type-url', { every: 2 });
  await away();
  await C.shot(page, 'botao-ok', {
    settleMs: 300,
    rects: {
      botoes,
      titulo,
      url,
      preview,
      bolha: dlg.getByTestId('dm-preview-bubble'),
      contador: dmField.getByText(/\/640/),
    },
  });

  // Public replies (optional): two variations, one is drawn per comment.
  const resp = dlg.locator('[data-tour=campo-resposta]');
  await toField(resp, 12);
  const v1 = dlg.getByLabel('Variação 1');
  const replyPrev = dlg.getByText('Prévia da resposta', { exact: true }).locator('xpath=..');
  await C.shot(page, 'respostas', { rects: { resp, v1, replyPrev } });
  await C.typeShots(page, v1, RESPOSTAS[0], 'type-v1', { region: await union(v1, replyPrev) });
  await dlg.getByRole('button', { name: 'Adicionar variação' }).click();
  const v2 = dlg.getByLabel('Variação 2');
  await v2.waitFor();
  await v2.fill(RESPOSTAS[1]);
  await away();
  await C.shot(page, 'respostas-ok', {
    settleMs: 300,
    rects: {
      resp,
      v1,
      v2,
      replyPrev,
      pontos: dlg.getByRole('button', { name: 'Ver variação 2' }),
      salvar: dlg.getByRole('button', { name: 'Salvar' }),
    },
  });

  await dlg.getByRole('button', { name: 'Salvar' }).click();
  const tCriada = page.getByText('Automação criada');
  await tCriada.waitFor();
  await dlg.waitFor({ state: 'hidden' });
  const row = page.locator('tbody tr', { hasText: NOME }).first();
  await row.waitFor();
  await away();
  await C.shot(page, 'criada', {
    settleMs: 700,
    rects: {
      toast: tCriada,
      row,
      aguardando: row.getByText('Aguardando publicação'),
      checklist,
      passo3: page.getByTestId('checklist-step-3'),
    },
  });

  // ---- a few weeks later: history seeded, then reload
  seedHistory(conta, cli);
  await page.reload();
  await page.getByRole('heading', { level: 1, name: 'Automações' }).waitFor();
  const cardapio = page.locator('tbody tr', { hasText: 'Cardápio completo' }).first();
  await cardapio.waitFor();
  await page.getByText('128').first().waitFor();
  await away();
  const encomenda = page.locator('tbody tr', { hasText: 'Encomenda de pão de queijo' }).first();
  const header = page.locator('thead').first();
  const col = async (name) => {
    const th = header.getByRole('columnheader', { name });
    const b = await th.boundingBox();
    const t = await page.locator('table').first().boundingBox();
    return { x: b.x, y: b.y, width: b.width, height: t.y + t.height - b.y };
  };
  await C.shot(page, 'lista', {
    settleMs: 800,
    rects: {
      tabela: page.locator('table').first(),
      cardapio,
      encomenda,
      nova: row,
      dms: await col('DMs enviados'),
      ultimo: await col('Último disparo'),
      ativa: await col('Ativa'),
      pausada: encomenda.getByRole('switch'),
      filtro: page.getByRole('combobox', { name: 'Filtrar por cliente' }),
    },
  });

  await cardapio.getByRole('cell', { name: 'Cardápio completo', exact: true }).click();
  const log = cardapio.locator('xpath=following-sibling::tr[1]');
  await log.getByText('@joaopedro.alves').first().waitFor();
  await toTop(page, cardapio, 20);
  await away();
  await C.shot(page, 'log', {
    settleMs: 600,
    rects: {
      row: cardapio,
      log,
      enviado: log.getByText('Enviado', { exact: true }).first(),
      linha1: log.locator('li, [role=listitem], div', { hasText: '@joaopedro.alves' }).last(),
      ignorado: log.getByText('Ignorado', { exact: true }).first(),
      parcial: log.getByText('Parcial', { exact: true }).first(),
    },
  });

  // Pause: the Ativa switch on the new automation.
  await cardapio.getByRole('cell', { name: 'Cardápio completo', exact: true }).click();
  await log.waitFor({ state: 'detached' }).catch(() => {});
  await page.locator('main.main-content').evaluate((m) => m.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const sw = page.locator('tbody tr', { hasText: NOME }).first().getByRole('switch');
  await C.shot(page, 'pausa-antes', { settleMs: 300, rects: { sw, row: page.locator('tbody tr', { hasText: NOME }).first() } });
  await sw.click();
  await page.waitForTimeout(700);
  await away();
  await C.shot(page, 'pausa', { settleMs: 300, rects: { sw, row: page.locator('tbody tr', { hasText: NOME }).first() } });
  await sw.click(); // back on
  await page.waitForTimeout(700);

  await ctx.storageState({ path: OWNER_STATE });
  await ctx.close();
}

// Three older automations with their counters and recent sends. Only the service role
// writes sends and counters in the product, so both tables are set here, consistently.
function seedHistory(conta, cli) {
  const auto = (n) => `a1000000-0000-4000-8000-00000000000${n}`;
  const btn = (title, path) => JSON.stringify([{ title, url: `https://auroracafe.exemplo/${path}` }]);
  const A = [
    [1, 'Cardápio completo', null, null, '{cardápio,menu}',
      'Oi! Que bom que você quer conhecer a Aurora ☕ Aqui está o nosso cardápio completo, com os preços atualizados:',
      btn('Ver cardápio', 'cardapio'), ['Te mandei o cardápio no direct! ☕', 'Olha o seu direct 💛', 'Cardápio enviado no direct!'],
      true, 128, "35 minutes", "26 days"],
    [2, 'Cartão fidelidade', 'mock_auroracafe_007',
      'Cartão fidelidade de volta! A cada 10 cafés, o próximo é presente. Arrasta para ver como funciona.',
      '{fidelidade,quero participar}',
      'Oba! Aqui está o regulamento do cartão fidelidade. É só pedir o seu no caixa na próxima visita 💛',
      btn('Ver regulamento', 'fidelidade'), ['Enviamos tudo no seu direct! 💛', 'Confere o direct ☕'],
      true, 47, "3 hours", "18 days"],
    [3, 'Encomenda de pão de queijo', 'mock_auroracafe_004',
      'Novidade no balcão: pão de queijo recheado com requeijão da serra. Sai do forno a cada 30 minutos!',
      '{encomenda,encomendar}',
      'Para encomendar o pão de queijo recheado, é só escolher o horário de retirada no link abaixo:',
      btn('Fazer encomenda', 'encomendas'), ['Te chamei no direct! 🧀'],
      false, 23, "6 days", "9 days"],
  ];
  const values = A.map(([n, name, media, caption, kws, msg, buttons, replies, ativo, count, last, created]) =>
    `('${auto(n)}','${conta}',${cli},${lit(name)},${lit(media)},null,${lit(caption)},null,${lit(kws)}::text[],
      ${lit(msg)},${lit(buttons)}::jsonb,${lit(JSON.stringify(replies))}::jsonb,${lit(replies[0])},${ativo},${count},
      now()-interval '${last}',now()-interval '${created}')`,
  ).join(',\n');

  // Sends: 20 for "Cardápio completo" (the log shows the last 20), a few for the others.
  const people = [
    ['joaopedro.alves', 'Qual o cardápio? Quero ir sábado!'],
    ['marina.lopes', 'manda o menu por favor 🙏'],
    ['marina.lopes', 'Cardápio!!'],
    ['bia.andrade', 'tem cardápio vegano?'],
    ['rafa_moraes', 'Me passa o cardápio do café da manhã?'],
    ['carol.tavares', 'cardapio'],
    ['gui.santana', 'qual o preço do mocha? manda o menu'],
    ['luiza.fernandes', 'Cardápio por favor ☕'],
    ['nanda.oliveira', 'menu 🙋‍♀️'],
    ['vini.castro', 'Quero ver o cardápio de lanches'],
    ['paula.rezende', 'cardápio!'],
    ['du.ferraz', 'tem opção sem lactose? manda o cardápio'],
    ['leticia.moura', 'Cardápio pfv'],
    ['matheus.lima', 'menu por favor'],
    ['clara.souto', 'quero o cardápio 💛'],
    ['igor.batista', 'Cardápio do brunch?'],
    ['julia.prates', 'cardápio'],
    ['renato.alves', 'Manda o menu'],
    ['sofia.menezes', 'cardápio completo por favor'],
    ['davi.coelho', 'Qual o cardápio de bebidas?'],
  ];
  const agoMin = [35, 100, 120, 300, 1560, 1800, 3120, 4320, 4700, 5300, 6100, 7000, 7900, 8600,
    9800, 11000, 12500, 14100, 15800, 17600];
  const replies1 = ['Te mandei o cardápio no direct! ☕', 'Olha o seu direct 💛', 'Cardápio enviado no direct!'];
  const sends = people.map(([u, txt], i) => {
    let st = 'sent', skip = null, dmS = 'sent', kind = 'buttons', pr = 'sent', prt = replies1[i % 3];
    if (i === 1) { st = 'skipped'; skip = 'cooldown'; dmS = null; kind = null; pr = null; prt = null; }
    if (i === 3) pr = 'failed', st = 'sent_partial';
    if (i === 7) kind = 'buttons_fallback_text';
    const media = `mock_auroracafe_00${(i % 6) + 1}`;
    return [`mock_c_01${String(i).padStart(2, '0')}`, auto(1), media, `900001${String(i).padStart(2, '0')}`, u, txt,
      `${agoMin[i]} minutes`, st, skip, dmS, kind, pr, prt];
  });
  const others = [
    ['mock_c_0201', auto(2), 'mock_auroracafe_007', '90000201', 'ana.clara.r', 'Quero participar! 🙋‍♀️', '3 hours', 'Enviamos tudo no seu direct! 💛'],
    ['mock_c_0202', auto(2), 'mock_auroracafe_007', '90000202', 'pedrohenrique', 'como funciona a fidelidade?', '9 hours', 'Confere o direct ☕'],
    ['mock_c_0203', auto(2), 'mock_auroracafe_007', '90000203', 'isa.monteiro', 'quero participar', '1 day 5 hours', 'Enviamos tudo no seu direct! 💛'],
    ['mock_c_0301', auto(3), 'mock_auroracafe_004', '90000301', 'fernanda.lima', 'Aceita encomenda pra sexta?', '6 days', 'Te chamei no direct! 🧀'],
    ['mock_c_0302', auto(3), 'mock_auroracafe_004', '90000302', 'lucas.prado', 'quero encomendar 20 unidades', '7 days', 'Te chamei no direct! 🧀'],
  ].map(([cid, aid, media, uid, u, txt, ago, prt]) => [cid, aid, media, uid, u, txt, ago, 'sent', null, 'sent', 'buttons', 'sent', prt]);
  const sv = [...sends, ...others]
    .map((r) => `(${r.map((v, j) => (j === 6 ? `interval '${v}'` : lit(v))).join(',')})`)
    .join(',\n');

  sql(`delete from instagram_comment_automations where id::text like 'a1000000-%';
    insert into instagram_comment_automations (id, conta_id, client_id, name, ig_media_id, media_permalink,
      media_caption, workflow_post_id, keywords, dm_message, dm_buttons, public_replies, public_reply, ativo,
      dms_sent_count, last_triggered_at, created_at)
    values ${values};
    insert into instagram_automation_sends (comment_id, automation_id, conta_id, media_id, commenter_id,
      commenter_username, comment_text, comment_created_at, status, skip_reason, dm_status, dm_kind,
      public_reply_status, public_reply_text, attempts, created_at)
    select v.cid, v.aid::uuid, '${conta}', v.media, v.uid, v.uname, v.txt, now()-v.ago, v.st, v.skip, v.dm, v.kind,
      v.pr, v.prt, 0, now()-v.ago+interval '4 seconds'
    from (values ${sv}) as v(cid, aid, media, uid, uname, txt, ago, st, skip, dm, kind, pr, prt)`);
}
