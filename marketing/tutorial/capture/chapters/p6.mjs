// Stories episode ("Resposta a story vira DM"): the whole capture, on capture/mock-api.mjs.
//   VITE_SUPABASE_URL=http://mock.mesaas.test VITE_SUPABASE_ANON_KEY=mock npx vite --config apps/crm/vite.config.ts --port 5193
//   CRM_URL=http://localhost:5193 node capture/chapters/p6.mjs
import { CRM, chapter, launch, newPage, settle } from '../lib.mjs';
import { createMock, OLD } from '../mock-api.mjs';

export const NOME = 'Cupom do latte';
export const DM = 'Oi! Que bom que você quer provar ☕ Aqui está o seu cupom de 10% no latte de doce de leite:';
export const BOTAO = 'Pegar meu cupom';
const URL_ = 'https://auroracafe.exemplo/cupom';

const b = await launch();
const { ctx, page } = await newPage(b);
const m = createMock();
m.db.automations.push({ ...OLD });
await m.install(ctx);
const C = chapter('p6');
const away = () => page.mouse.move(700, 805);
const union = async (...locs) => {
  const bs = await Promise.all(locs.map((l) => l.first().boundingBox()));
  const x = Math.min(...bs.map((r) => r.x)), y = Math.min(...bs.map((r) => r.y));
  return { x, y, width: Math.max(...bs.map((r) => r.x + r.width)) - x, height: Math.max(...bs.map((r) => r.y + r.height)) - y };
};

await page.goto(CRM + '/automacoes');
const nova = page.getByRole('button', { name: 'Nova automação' }).first();
await nova.waitFor();
await page.locator('tbody tr', { hasText: 'Cardápio completo' }).waitFor();
await away();
await C.shot(page, 'pagina', {
  settleMs: 900,
  rects: { nova, menu: page.locator('nav a, aside a').filter({ hasText: 'Automações' }), tabela: page.locator('table') },
});

await nova.click();
const dlg = page.getByRole('dialog', { name: 'Nova automação' });
await dlg.waitFor();
const preview = dlg.locator('[class~="md:sticky"]').first();
const toField = async (loc, off = 12) => {
  await loc.first().evaluate((el, o) => {
    el.scrollIntoView({ block: 'start' });
    el.closest('[data-dialog-scroll]')?.scrollBy(0, -o);
  }, off);
  await page.waitForTimeout(300);
};
const nome = dlg.locator('#automacao-nome');
const cliente = dlg.getByRole('combobox', { name: 'Cliente' });
await away();
await C.shot(page, 'form', { settleMs: 500, rects: { dialog: dlg, nome, cliente, preview } });
await C.typeShots(page, nome, NOME, 'type-nome');
await cliente.click();
const opt = page.getByRole('option', { name: 'Aurora Café' });
await opt.waitFor();
await C.shot(page, 'cliente-lista', { settleMs: 200, rects: { cliente, opcao: opt } });
await opt.click();
await page.locator('body').evaluate(() => document.activeElement?.blur());
await away();
const story = dlg.getByText('Responder a um story', { exact: true }).locator('xpath=ancestor::*[self::label or self::button][1]');
const coment = dlg.getByText('Comentar num post', { exact: true }).locator('xpath=ancestor::*[self::label or self::button][1]');
await C.shot(page, 'gatilho', { settleMs: 300, rects: { cliente: cliente.or(dlg.locator('[data-tour=campo-cliente]')), story, coment, gatilho: await union(coment, story), preview } });
await story.click();
await away();
const aviso = dlg.getByText('Permita o acesso às mensagens no Instagram').locator('xpath=ancestor::div[2]');
const alvo = dlg.locator('[data-tour=campo-alvo]');
await C.shot(page, 'story', { settleMs: 300, rects: { story, aviso, alvo, preview } });

const palavras = dlg.locator('[data-tour=campo-palavras]');
await toField(alvo, 14);
const kw = dlg.getByPlaceholder('Digite e pressione Enter');
const ajuda = dlg.locator('#automacao-palavras-ajuda');
await C.shot(page, 'alvo', { rects: { alvo, todos: dlg.getByText('Todos os stories').first(), palavras, kw, ajuda, preview } });
await C.typeShots(page, kw, 'quero', 'type-kw');
await kw.press('Enter');
await page.locator('body').evaluate(() => document.activeElement?.blur());
await away();
await C.shot(page, 'kw-ok', { settleMs: 200, rects: { palavras, kw, ajuda, preview, tag: palavras.getByText('quero', { exact: true }) } });

const dmField = dlg.locator('[data-tour=campo-dm]');
await toField(dmField, 12);
const dm = dlg.locator('#automacao-dm');
await C.shot(page, 'dm', { rects: { campo: dmField, dm, preview } });
await dm.click();
await C.typeShots(page, dm, DM, 'type-dm', { region: await union(dm, preview.locator('> *').first()), every: 2 });
await page.locator('body').evaluate(() => document.activeElement?.blur());
await away();
await C.shot(page, 'dm-ok', { settleMs: 200, rects: { campo: dmField, preview, bolha: dlg.getByTestId('dm-preview-bubble') } });

const botoes = dlg.locator('[data-tour=campo-botoes]');
await toField(botoes, 12);
const add = dlg.getByRole('button', { name: 'Adicionar botão' });
await C.shot(page, 'botoes', { rects: { botoes, add, preview } });
await add.click();
const titulo = dlg.getByLabel('Título do botão').first();
await titulo.waitFor();
await C.shot(page, 'botao-novo', { settleMs: 200, rects: { botoes, titulo, preview } });
await C.typeShots(page, titulo, BOTAO, 'type-botao', { region: await union(titulo, preview.locator('> *').first()) });
const url = dlg.getByLabel('URL do botão').first();
await C.typeShots(page, url, URL_, 'type-url', { every: 2 });
await page.locator('body').evaluate(() => document.activeElement?.blur());
await away();
const salvar = dlg.getByRole('button', { name: 'Salvar' });
await C.shot(page, 'pronto', { settleMs: 200, rects: { dialog: dlg, botoes, titulo, url, preview, salvar, bolha: dlg.getByTestId('dm-preview-bubble') } });

await salvar.click();
const toast = page.getByText('Automação criada');
await toast.waitFor();
await dlg.waitFor({ state: 'hidden' });
const row = page.locator('tbody tr', { hasText: NOME }).first();
await row.waitFor();
await away();
await C.shot(page, 'criada', { settleMs: 500, rects: { toast, row, badge: row.getByText('Story', { exact: true }), ativa: row.getByRole('switch') } });

// ---- a few hours later: sends and contacts
const novo = m.db.automations.find((a) => a.name === NOME);
const people = [
  ['bia.andrade.exemplo', 'Quero! 😍', 4, 'sent'],
  ['joaopedro.exemplo', 'quero muito', 11, 'sent'],
  ['marina.lopes.exemplo', 'quero', 26, 'skipped'],
  ['marina.lopes.exemplo', 'QUERO o cupom', 31, 'sent'],
  ['rafa.moraes.exemplo', 'eu quero ☕', 48, 'sent'],
  ['carol.tavares.exemplo', 'Quero sim!', 72, 'sent'],
];
Object.assign(novo, { dms_sent_count: 36, last_triggered_at: m.ago(4) });
m.db.sends = people.map(([u, t, min, st], i) => ({
  id: `s${i}`, comment_id: null, message_mid: `mid${i}`, trigger_kind: 'story_reply', automation_id: novo.id, conta_id: novo.conta_id,
  media_id: 'story1', commenter_id: `c${i}`, commenter_username: u, comment_text: t, comment_created_at: m.ago(min), status: st,
  skip_reason: st === 'skipped' ? 'cooldown' : null, error_code: null, dm_status: st === 'sent' ? 'sent' : null,
  dm_kind: st === 'sent' ? 'buttons' : null, public_reply_status: null, public_reply_text: null, attempts: 1, created_at: m.ago(min),
}));
const contact = (id, u, text, min, origins, a, n = 1) => ({
  id: `k${id}`, client_id: 1, commenter_username: u, first_interaction_at: m.ago(min + (n - 1) * 5), last_interaction_at: m.ago(min),
  interactions_count: n, reached: true, last_comment_text: text, automation_id: a.id, automation_name: a.name, automation_deleted: false,
  created_at: m.ago(min + 60), origins,
});
m.db.contacts = [
  contact(1, people[0][0], people[0][1], 4, ['story_reply'], novo),
  contact(2, people[1][0], people[1][1], 11, ['story_reply'], novo),
  contact(3, people[2][0], people[2][1], 26, ['story_reply'], novo, 2),
  contact(4, 'gui.santana.exemplo', 'manda o cardápio', 35, ['comment'], OLD),
  contact(5, people[4][0], people[4][1], 48, ['story_reply'], novo),
  contact(6, people[5][0], people[5][1], 72, ['comment', 'story_reply'], novo, 3),
  contact(7, 'luiza.fernandes.exemplo', 'Cardápio por favor ☕', 130, ['comment'], OLD),
];
m.db.counts = [
  { automation_id: novo.id, automation_name: NOME, client_id: 1, automation_deleted: false, reached_count: 36, total_count: 36 },
  { automation_id: OLD.id, automation_name: OLD.name, client_id: 1, automation_deleted: false, reached_count: 128, total_count: 128 },
];
await page.reload();
const row2 = page.locator('tbody tr', { hasText: NOME }).first();
await row2.waitFor();
await away();
await C.shot(page, 'lista', { settleMs: 900, rects: { row: row2, dms: row2.getByRole('cell', { name: '36', exact: true }), ativa: row2.getByRole('switch'), nome: row2.getByText(NOME) } });
await row2.getByText(NOME).click();
await page.getByText('@bia.andrade.exemplo').first().waitFor();
await away();
await C.shot(page, 'historico', {
  settleMs: 400,
  rects: {
    row: row2,
    log: row2.locator('xpath=following-sibling::tr[1]'),
    enviado: page.getByText('Enviado', { exact: true }),
    ignorado: page.getByText('Ignorado', { exact: true }),
  },
});
const aba = page.getByRole('tab', { name: 'Contatos' });
await C.rectsOf(page, { aba });
C.manifest.shots.historico.rects.aba = (await C.rectsOf(page, { aba })).aba;
C.manifest.shots.lista.rects.aba = C.manifest.shots.historico.rects.aba;
C.save();
await aba.click();
await page.getByText('@bia.andrade.exemplo').first().waitFor();
await away();
const origem = page.getByRole('combobox', { name: 'Origem' });
await C.shot(page, 'contatos', { settleMs: 500, rects: { tabela: page.locator('table'), origem, exportar: page.getByRole('button', { name: 'Exportar CSV' }), aba } });
console.log('unmocked:', [...m.db.unknown].join(' '));
await b.close();
