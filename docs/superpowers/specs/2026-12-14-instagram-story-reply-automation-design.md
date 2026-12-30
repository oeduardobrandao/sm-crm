# Automação de resposta a story → DM no Instagram

Data: 2026-12-14 · Status: aprovado pelo dono

Base: `2026-08-14-instagram-comment-dm-automation-design.md` (núcleo comentário → DM)
e as extensões posteriores (botões, cartão de mídia, variações de resposta pública,
alvo órfão, contatos). Tudo o que este documento não muda continua como lá.

## Problema e por quê

As automações de hoje só disparam em comentário de post. Story é o outro grande
canal de captação no Instagram ("responde EU QUERO no story que eu te mando o
link"), e as agências que usam ManyChat para isso continuam pagando ManyChat à
parte. Paridade com o ManyChat em stories é o objetivo.

Story não tem comentário: a resposta a um story chega como DM, pelo campo
`messages` do webhook, e não pelo `comments` que o pipeline atual escuta
(`instagram-webhook/parse.ts:69` descarta todo o resto).

## Escopo do v1

- Gatilho novo **"Resposta a story"**, ao lado do "Comentário em post".
- Alvo: **todos os stories** da conta **ou um story específico**, escolhido entre
  os stories ao vivo agora ou os stories agendados no Mesaas (decisão do dono, B).
- Palavras-chave **opcionais** neste gatilho: vazio = qualquer resposta dispara
  (padrão do ManyChat). Com palavras-chave, o matching é o mesmo dos comentários
  (`_shared/instagram-comment-matching.ts`).
- Ação: a mesma DM de hoje (texto, botões de link, cartão de mídia), com o
  mesmo editor e a mesma prévia.
- Mesmo cooldown (24 h por automação e pessoa), mesmo teto por hora por cliente
  (contado junto com as de comentário), mesma lista de contatos.

### Fora do v1

- **Menções em story** (decisão do dono: depois, só após teste real em staging;
  a página dedicada da Meta responde 404 e o payload só aparece de passagem).
- Resposta pública (story não tem onde responder em público).
- Fluxos de várias etapas, quick replies, follow-up depois da DM.
- Superfície no Hub do cliente, ferramentas do MCP.

### Anti-objetivos

- **Nunca guardar DM que não seja resposta a story.** Assinar `messages` faz a
  Meta mandar ao nosso webhook toda DM que o cliente recebe; o que não for
  resposta a story é descartado antes de qualquer escrita no banco.
  *(Corrigido no piloto, 2026-12-28: a Meta manda as DMs de **toda** conta
  conectada ao app, porque os campos ligados no painel valem para todas; ver
  "Adesão antes de gravar".)*
- Não quebrar nada do fluxo de comentário: todo comportamento atual é coberto
  pelos testes existentes, que passam sem alteração.

## Abordagens consideradas

1. **Estender o que existe (escolhida pelo dono).** A tabela de automações ganha
   um tipo de gatilho; envios, eventos e contatos ganham um segundo tipo de
   chave (o `mid` da DM ao lado do `comment_id`). Reaproveita claim, cooldown,
   teto, contadores, contatos, editor e lista. Custo: migrations em tabelas
   quentes e copy-forward das RPCs que citam `comment_id`.
2. **Tabelas próprias para story.** Zero risco ao fluxo de comentário, mas
   duplica claim, contadores, contatos e teto (que teria de somar duas tabelas),
   e a UI teria de juntar duas listas. Os dois fluxos derivariam com o tempo.
3. **Mesma tabela de automações, envios separados.** Meio-termo que paga a maior
   parte das migrations da 1 e parte da duplicação da 2.

A 1 venceu porque a maquinaria de "exatamente uma vez" do pipeline de comentário
é a que queremos para stories; o que muda (janela, destinatário, gatilho) é
parâmetro, não sistema.

## Fatos da API (Instagram API com Instagram Login)

Lidos na documentação oficial em 2026-12-14 (webhooks, webhooks/examples,
webhooks/fields, messaging-api). O que a doc não confirma está marcado
**verificar em staging**.

- Resposta a story chega em `entry[].messaging[]`, não em `entry[].changes[]`:
  `{ sender: {id}, recipient: {id}, timestamp, message: { mid, text,
  reply_to: { story: { id, url } } } }`. A doc chama `id` de "story ID";
  **verificar em staging** que é o media id do frame (o mesmo que a publicação
  grava em `story_segments[].media_id`).
- Campo `messages` exige `instagram_business_basic` +
  `instagram_business_manage_messages`, os mesmos escopos que a automação de
  comentário já exige. Sem App Review novo.
- Assinatura por conta: `POST /me/subscribed_apps?subscribed_fields=...`. O POST
  **substitui** o conjunto: quando mandar `messages`, mandar `comments,messages` juntos.
  *(Alterado no PR 1: nem todo POST manda os dois. Sem as duas flags do plano o POST
  manda só `comments`; ver "As built (PR 1)".)*
- Mensagens enviadas pela própria conta voltam com `is_echo: true`.
- Envio: `POST /{ig_user_id}/messages` com `recipient: {id: <IGSID do remetente>}`,
  dentro da janela padrão de 24 h. Texto, mídia e templates são aceitos.
- Quem não segue a conta cai na pasta de Solicitações; a doc não diz que o
  webhook deixa de chegar nesse caso. **Verificar em staging** com uma conta que
  não segue.
- A conta precisa de "Permitir acesso às mensagens" ligado no app do Instagram
  (Configurações > Mensagens > Ferramentas conectadas); sem isso, nenhum webhook
  de `messages` chega. A API não expõe esse estado.
- **Verificar em staging** que o IGSID de quem responde story é o mesmo `from.id`
  de quem comenta (decide se o contato é deduplicado entre os dois gatilhos).

## Spike em staging primeiro (decisão do dono)

*(Alterado no PR 1: o dono dispensou o spike; ver "As built (PR 1)".)*

O plano começa por um spike descartável em staging, antes de qualquer migration
ou UI: assinar `messages` numa conta de teste com papel no app, responder a
stories (um publicado pelo Mesaas com vários frames e um postado no app) a
partir de uma conta que segue e de uma que não segue, e registrar os payloads.
Ele responde aos itens "verificar em staging" acima. O resultado decide o
escopo:

- **(a) `reply_to.story.id` não bate** com `story_segments[].media_id` nem com
  o id de `GET /me/stories`: o v1 sai só com **"Todos os stories"**. Saem do
  plano o seletor "Ao vivo agora", "Agendados no Mesaas", `story_media_ids`,
  `story_expires_at`, o ramo de story das funções de vínculo e o drawer do post.
- **(b) resposta de quem não segue não chega** ao webhook: sai assim mesmo, com
  um aviso no formulário de que só respostas de seguidores disparam.
- IGSID diferente entre comentário e story: os contatos não são deduplicados
  entre os dois gatilhos (aceito; a coluna "Origem" deixa claro).

## Dados

Numeração a partir do tail de `main` no momento do PR (hoje `20261220000001`).

### `instagram_comment_automations`

Não renomeia (preserva RLS, grants, FKs, gate e os 20+ consumidores); o nome
fica impreciso e um `COMMENT ON TABLE` registra isso.

- `trigger_kind text NOT NULL DEFAULT 'comment' CHECK (trigger_kind IN
  ('comment','story_reply'))`. Imutável depois de criada (trigger
  `BEFORE UPDATE` recusa a troca), porque envios e contatos antigos dependem dele.
- `story_media_ids text[] NULL`: os media ids dos frames do story alvo. Story
  ao vivo escolhido no seletor: o(s) frame(s) escolhido(s). Story agendado no
  Mesaas: preenchido quando o post publica, a partir de
  `workflow_posts.story_segments[].media_id`.
- `story_expires_at timestamptz NULL`: publicação do story + 24 h. Só exibição
  ("Story expirou"); o processador não lê.
- CHECKs novos (linhas existentes são `comment` e já satisfazem):
  - `keywords`: o CHECK atual `array_length(keywords,1) >= 1` **não muda**. Ele já
    aceita `'{}'` (`array_length` de array vazio é NULL e CHECK com NULL passa),
    então story com palavras-chave vazias já cabe. "Comentário exige ao menos uma"
    continua sendo regra do formulário (`AutomationFormDialog.tsx:1024`), não do
    banco: endurecer com `coalesce(...,0) >= 1` poderia recusar linhas antigas.
    *Decisão do redator.*
  - `story_reply` ⇒ `ig_media_id IS NULL`, `public_reply IS NULL`,
    `public_replies = '[]'`.
  - `comment` ⇒ `story_media_ids IS NULL`, `story_expires_at IS NULL`.
- Alvo de story = uma de três formas, como no comentário:
  - todos os stories: `workflow_post_id IS NULL AND story_media_ids IS NULL`;
  - story específico ao vivo: `story_media_ids` preenchido;
  - story agendado no Mesaas: `workflow_post_id` apontando para post
    `tipo = 'stories'` ainda não publicado; `story_media_ids` nulo até publicar
    (pendente nunca casa, como hoje).
- Vínculo do story agendado: as funções de vínculo (`resolve_ica_workflow_post_target`,
  `link_pending_instagram_automations`, `sweep_pending_instagram_automation_links`,
  `reconcile_unlinked_automation_targets`, `tombstone_pending_instagram_automations`)
  hoje excluem `tipo = 'stories'` de propósito. Elas ganham um ramo para
  `trigger_kind = 'story_reply'`: alvo válido só se o post é `stories`; ao
  publicar, grava `story_media_ids` (todos os frames com media id) e
  `story_expires_at`; story marcado `postado` sem media id vira alvo órfão pelo
  mesmo `target_unlinked_at`. O ramo de comentário continua excluindo stories.
  Copy-forward verbatim, só as linhas do ramo novo mudam.
- **Quando o vínculo acontece** (*decisão do redator*): na conclusão, como hoje.
  O `instagram-publish-cron` publica os frames em vários ticks e só grava
  `instagram_media_id` (que dispara o vínculo) quando todos terminam; o vínculo
  lê então todos os `story_segments[].media_id`. Respostas a um frame publicado
  antes da conclusão (minutos) se perdem: custo aceito para não copiar adiante o
  `set_story_segment_field`. Story que termina em `falha_publicacao` com parte
  dos frames no ar nunca vincula e aparece como alvo órfão (mesmo
  `target_unlinked_at`), e o dono re-mira pelo seletor "Ao vivo agora".

### `instagram_accounts`

- `messages_subscribed_at timestamptz NULL`, mesma semântica de
  `comments_subscribed_at` (gravada só pelo callback OAuth e pelo cron).

### `instagram_webhook_events`

- `kind text NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment','story_reply'))`,
  `message_mid text NULL`. CHECK: `comment` ⇒ `comment_id` não nulo;
  `story_reply` ⇒ `message_mid` não nulo.
- Para story, `raw` guarda só o mínimo normalizado (`sender_id`, `mid`, `text`,
  `story_id`, `timestamp`), nunca a entrega inteira nem a URL do CDN.

### `instagram_automation_sends`

- `comment_id` passa a nulo; `message_mid text UNIQUE` (novo);
  `trigger_kind text NOT NULL DEFAULT 'comment'`; CHECK de exatamente um entre
  `comment_id` e `message_mid`, coerente com `trigger_kind`.
- Colunas reaproveitadas com sentido estendido (documentar em `COMMENT ON
  COLUMN`): `commenter_id` = IGSID de quem respondeu, `comment_text` = trecho da
  resposta, `comment_created_at` = timestamp da mensagem, `media_id` = id do
  story respondido. Colunas de resposta pública ficam nulas em story.

### RPCs

- **`claim_story_automation_send(p_message_mid, p_automation_id, p_conta_id,
  p_story_media_id, p_sender_id, p_sender_username, p_text, p_message_at,
  p_cooldown_hours)`**: espelho de `claim_automation_send`, mesmo
  `pg_advisory_xact_lock` (namespace e chave `automation_id:commenter_id`),
  mesmo cooldown (exclusão da própria linha por `message_mid`, não por
  `comment_id`), `ON CONFLICT (message_mid) DO NOTHING`. Só `service_role`.
- **`claim_retryable_automation_sends`**: o `RETURNS TABLE` ganha `message_mid` e
  `trigger_kind` (muda a assinatura: `DROP` + `CREATE` + re-grant só
  `service_role`, na mesma migration). Elegibilidade por gatilho: comentário
  exige `comments_subscribed_at`; story exige `messages_subscribed_at`.
  Story fora da janela de 24 h não é claimado; `fail_ineligible_automation_sends`
  o encerra como `failed` com o código que já existe, `reply_window_expired`
  (a janela passa a depender de `trigger_kind`: 7 dias ou 24 h).
- **`mark_automation_dm_sent`** e as RPCs de contatos
  (`sync_instagram_automation_contact`, `rebuild_…`, `snapshot_…`,
  `instagram_automation_contact_source`): conferir cada uma e ajustar onde
  `comment_id` aparece; o contato continua chaveado por (`client_id`,
  `commenter_id`). `instagram_automation_contacts.last_comment_text` recebe o
  texto da resposta. O CSV de contatos ganha a coluna "Origem" (comentário/story).

## Fluxo

### Assinatura

- Callback OAuth (`instagram-integration`): o POST passa a mandar
  `subscribed_fields=comments,messages` (troca em `_shared/instagram-messaging.ts`;
  todo POST que inclui `messages` manda os dois, porque o POST substitui o
  conjunto). *(Alterado no PR 1: só com `feature_instagram_automation` e
  `feature_instagram_story_automation`; sem elas o POST manda só `comments`.)* Confirmação por `GET subscribed_apps`, gravando cada carimbo de forma
  independente (`comments` confirmado não depende de `messages`, e vice-versa).
- Re-verificação diária do cron: hoje é só GET (limpa `comments_subscribed_at`
  quando o campo sumiu) e só olha contas com `comments_subscribed_at` velho. Ela
  ganha a mesma checagem, independente, para `messages_subscribed_at` (seleção
  própria pela idade desse carimbo). Continua sem POST.
- Contas já conectadas (e contas cuja re-verificação limpou `messages`): o cron,
  a cada tick, faz o POST `comments,messages` nas contas aptas que têm automação
  de story ativa e `messages_subscribed_at` nulo (token já está no banco; sem
  reconexão), e confirma por GET. Lote pequeno por tick.
- Painel do app Meta: assinar o campo `messages` no nível do app (passo manual do
  deploy, prod e staging).

### Webhook (`instagram-webhook`)

1. `parse.ts` passa a ler também `entry[].messaging[]`. Normaliza em evento de
   story **só** quando é um `message` com `message.reply_to.story.id`,
   `message.mid` e `is_echo` diferente de `true`, **seja qual for o conteúdo**:
   texto, emoji da barra de reações rápidas (chega como mensagem de texto),
   foto, áudio, figurinha ou GIF. Todo o resto de `messaging[]` é descartado sem
   escrita: DM comum (sem `reply_to.story`), curtida de story e reações a
   mensagens (`message_reactions`/`reaction`), lida, postback, eco. Payload que
   não parseia continua virando `[]`. *Decisão do redator*: "qualquer resposta"
   é qualquer mensagem que responde ao story; quem quiser menos põe
   palavras-chave.
2. Persistência e `waitUntil` iguais aos de hoje, com `kind = 'story_reply'`.
   **Re-parse:** o `processRow` e a varredura de eventos órfãos do cron hoje
   re-parseiam `raw` embrulhando-o como `changes[]`; com `raw` mínimo de story
   isso não acharia nada e carimbaria o evento como processado em silêncio. As
   duas leituras ramificam por `kind`: story lê o `raw` normalizado direto.
3. Processamento (`process.ts`, função irmã de `processRow`, compartilhando
   candidatos, conflito entre workspaces, desempate, teto e `executeSend`):
   - candidatos = contas aptas para `entry.id` com `messages_subscribed_at`;
   - automações ativas `trigger_kind = 'story_reply'` dos clientes candidatos;
   - alvo: todos os stories casa qualquer `story_id`; específico casa se
     `story_id = ANY(story_media_ids)`; pendente nunca casa;
   - descarta se `sender.id = entry.id` (anti-loop, além do `is_echo`);
   - palavras-chave: vazio casa qualquer resposta normalizada no passo 1
     (inclusive sem texto, como foto ou figurinha); com palavras, só texto que
     casa;
   - desempate: story específico > todos os stories; depois `created_at`, `id`
     (mesma regra de hoje). Comentário e story nunca concorrem;
   - mais de um workspace casando → fail-closed e notificação, como hoje;
   - claim por `claim_story_automation_send`, teto por hora (mesma consulta,
     que já conta por automações do cliente), envio.

### Envio

- `executeSend` ramifica no destinatário: comentário → `recipient.comment_id`
  (private reply); story → `recipient.id` = IGSID. A montagem da mensagem
  (texto, botões, cartão e a lista de fallbacks de forma) é a mesma.
- Janela: 24 h a partir do timestamp da mensagem (comentário segue com 7 dias).
- **Resultado incerto em story segue a política de retry de hoje** (decisão do
  dono): timeout, erro de rede, erro `transient`, linha `processing` órfã
  reclamada depois de 10 min e falha do `mark_automation_dm_sent` depois de a
  Meta aceitar voltam a tentar, com o mesmo backoff e o mesmo teto de tentativas,
  dentro da janela de 24 h. **Duplicata rara é aceita**: no comentário a Meta
  recusa a segunda private reply (`already_replied` corrige o estado); numa DM
  comum não há essa trava, então um crash ou timeout depois da entrega pode
  mandar a mesma DM duas vezes. Preferimos isso a perder a DM.
- Por isso `dm_status` **não** ganha `'unknown'` (a seção de dados não muda esse
  CHECK). "Já respondido" (`already_replied`) não existe para story; esse
  mapeamento fica só no ramo de comentário.
- Erros permanentes (usuário bloqueou, fora da janela) → `failed`, sem
  notificação, como hoje. Código 190 → conta `expired` + notificação, como hoje.

### Cron (`instagram-automation-cron`)

Além do que já faz: re-assinatura de `messages` (acima), retry de envios de
story pela RPC estendida e encerramento de story fora da janela.

## UI (CRM)

Mockups: https://claude.ai/artifact/KmZkaTZj9zcQ2ibns61eKk

- **Formulário** (`AutomationFormDialog` e `AutomationFormPhone`): primeiro passo
  "Quando alguém…": **Comentar num post** | **Responder a um story**. Com story:
  - alvo: **Todos os stories** | **Um story específico**, com duas abas: "Ao vivo
    agora" (stories atuais da conta, cada frame selecionável; rota nova
    `live-stories` ao lado de `published-media`, que lê `GET /me/stories`) e
    "Agendados no Mesaas" (posts `tipo = 'stories'` do cliente ainda não
    publicados, mesmo cartão `ProductionCard`);
  - palavras-chave com o texto de ajuda "Deixe vazio para responder a qualquer
    resposta";
  - sem a seção de resposta pública;
  - prévia da DM (`DmPreview`) igual, com a bolha da resposta ao story como
    contexto.
- **Lista** (`AutomacoesPage`, `AutomacoesPhone`, `AutomationDetailSheet`): ícone
  e rótulo do gatilho em cada linha; selo "Story expirou" quando
  `story_expires_at` passou (a automação continua ativa e inofensiva; o dono
  pausa ou exclui).
- **Drawer do post** (`PostAutomationSection`): em post `tipo = 'stories'` que
  vai para o Instagram, a seção aparece e cria automação de resposta a story já
  mirada nele (hoje a seção se esconde em stories, linha 72).
- **Aviso de acesso às mensagens**: fica no formulário, sempre visível com o
  gatilho de story, com o caminho no app do Instagram e o alerta sobre outra
  ferramenta de automação (em story a Meta não impede a segunda DM). Não vai no
  `AutomacoesChecklist`: ele some quando os 3 passos terminam, então quem já usa
  automações nunca veria. *Decisão do redator, revista no plano.*
- **Contatos**: coluna/filtro "Origem" (comentário, story).
- Textos novos em pt e en; sem travessão em texto de interface.
- Tour existente não muda.

## Plano e permissões

- Mesma flag `feature_instagram_automation` e o mesmo gate INSERT-only. Nenhuma
  coluna nova em `plans`, então nenhum redeploy dos importadores de
  `_shared/entitlements.ts`. *(Alterado no PR 1: o gatilho ganhou flag própria,
  `plans.feature_instagram_story_automation`, então a coluna nova existe e os nove
  importadores precisam de redeploy; ver "As built (PR 1)".)*
- Mesmos papéis: mutação só owner/admin, agent lê. Acesso por cliente:
  a tabela já tem o predicado; os campos novos não mudam isso.

## Testes

- Deno: parser (story reply, eco, DM comum descartada, reação, payload
  quebrado), processamento (alvo todos/específico/pendente, keywords vazias,
  anti-loop, desempate, conflito entre workspaces, teto compartilhado), envio
  (destinatário por gatilho, timeout → retry, janela de 24 h),
  assinatura com os dois campos, cron (re-assinatura, retry, janela).
- SQL (`supabase/tests/entitlements/`): CHECKs novos, `trigger_kind` imutável,
  claim de story (cooldown, duplicata), vínculo de story agendado ao publicar.
- Vitest: formulário (desktop e phone), lista, drawer do post, contatos.
- Todos os testes atuais de comentário passam sem alteração.
- Staging: o spike no início (acima) e, antes do merge, o fluxo inteiro de novo
  com conta que segue e conta que não segue. *(Alterado no PR 1: o dono dispensou
  o spike e esta verificação; o piloto em produção, atrás da flag, faz o papel dos
  dois.)*

## Ordem de deploy

*(Substituída no PR 1 pela ordem de "As built (PR 1)"; esta é a original.)*

1. Painel do app Meta (staging e prod): assinar o campo `messages`.
2. Migration (aditiva para o fluxo de comentário).
3. `instagram-webhook`, `instagram-automation-cron` e `instagram-integration`
   (todas `--no-verify-jwt`). Antes da migration o webhook novo falha ao gravar
   `kind`; por isso a migration vem antes.
4. Merge (frontend).

Rollback: primeiro pause as automações de story (`update
instagram_comment_automations set ativo = false where trigger_kind =
'story_reply'`), depois o frontend, depois as functions; a migration pode ficar.
A pausa é obrigatória: a function antiga não conhece `trigger_kind` e trataria
"todos os stories" com palavras-chave como "todos os posts" (os dois têm alvo
nulo), mandando DM a quem comenta. A assinatura de `messages` pode ficar: o
parser antigo descarta tudo de `messaging[]`. *(Alterado no PR 1: pausar não
basta, porque o frontend antigo pode reativar a automação; o rollback durável, com
a contagem conferida logo antes de voltar as functions, está em "As built (PR 1)".)*

## O que fica para quem constrói

Nomes de componentes e arquivos novos, a forma exata da rota `live-stories`,
o layout do seletor de frames, o tamanho do lote de re-assinatura por tick e
a organização interna de `process.ts` (função irmã ou ramificação), desde que
os testes de comentário não mudem.

## As built (PR 1)

Este PR entrega a resposta a story para **todos os stories** do cliente, atrás de
flag, e nada além disso. Onde esta seção e o corpo da spec divergem, vale esta
seção; as frases do corpo que ficaram falsas estão marcadas "Alterado no PR 1".

### O que saiu

- Schema (`20261221000001`): `trigger_kind` em automações, envios e contatos,
  `kind` e `message_mid` em eventos e envios, `story_media_ids` e
  `story_expires_at` (criadas, sem uso até o PR seguinte). RPCs (`20261221000002`):
  `claim_story_automation_send` (espelho de `claim_automation_send`: mudou uma,
  mude a outra), retry, janela, contatos com origem.
- Webhook: lê `messaging[]`, grava só resposta a story (nenhuma outra DM vai ao
  banco nem a log), e só de conta com automação de story ativa (ver "Adesão antes
  de gravar"), e
  envia a DM por IGSID. Janela de 24 h (`reply_window_expired`); comentário segue
  7 dias. O cron faz retry, re-check diário de `messages`, assinatura de contas
  aptas (7b) e apaga resposta a story com mais de 30 dias, processada ou não.
- OAuth e 7b assinam `messages` só para workspace com as duas flags.
- CRM: gatilho no formulário (desktop e phone) com "Todos os stories" fixo,
  gatilho e origem na lista, nos detalhes e nos contatos (filtro e CSV).

### Adesão antes de gravar

Descoberta do piloto (2026-12-28): os campos do webhook não podem ser escolhidos por
conta (doc da Meta, Instagram webhooks, "Limitations"). Com `messages` ligado no painel
do app, chegam as DMs de toda conta conectada, inclusive as que só pediram `comments`.
Decisão do dono: manter `messages` ligado, gravar só a resposta a story de quem aderiu
e explicar isso na política de privacidade (pt e en).

- `selectStoryOptIns` (`process.ts`), chamada pelo handler antes do INSERT: conta apta
  com `messages_subscribed_at` **e** automação de story ativa. As outras respostas são
  descartadas em memória; o log leva só a contagem.
- Erro nessa leitura: 500, sem gravar nada, e a Meta reentrega.
- O processador ainda apaga a linha se a automação for pausada entre a gravação e o
  processamento.

### A flag

`plans.feature_instagram_story_automation` (migration `20261221000003`), `false`
em todo plano, ligada por workspace em `workspace_plan_overrides.feature_overrides`,
e só vale junto com `feature_instagram_automation`. Gates: trigger de INSERT de
automação de story, `executeSend` (sem a flag o envio fecha `skipped` com
`skip_reason = 'plan_feature_off'` e a resposta continua guardada, como comentário
depois de um downgrade), 7b, assinatura OAuth e o CRM (`storyUiOn`, que lê
`features?.feature_instagram_story_automation === true`). Desligada, produção se
comporta como antes, inclusive o OAuth, que manda só `comments`. Desligar a flag
não cancela a assinatura de `messages` na Meta: para parar por completo, pause as
automações de story.

### A trava do R8

A mesma migration cria `ica_story_no_workflow_post_chk`
(`trigger_kind <> 'story_reply' OR workflow_post_id IS NULL`). Sem o vínculo com
story agendado, uma automação de story apontada para post de feed faria a
publicação gravar `ig_media_id` nela e abortar o UPDATE do post. O PR que ligar
story agendado a post derruba este CHECK.

### Username de quem respondeu

O contato precisa de nome na lista reaproveitada. O webhook consulta
`GET /{IGSID}?fields=username` (API de perfil de usuário da Meta, as mesmas
permissões), best effort: falha ou timeout vira nulo e a DM sai do mesmo jeito.
**Não verificado** se isso funciona para quem só respondeu a um story; sem
resposta, o contato aparece como "Usuário desconhecido".

### O que ficou para o PR seguinte

Story específico (seletor "Ao vivo agora" e "Agendados no Mesaas",
`story_media_ids`, `story_expires_at`), vínculo de story agendado (o Task 3 do
plano, o ramo de story das funções de vínculo e o drawer do post, Task 12), rota
`live-stories`, "Story expirou" e menções.

### Spike em staging: dispensado

O dono decidiu dispensar o spike e a verificação final em staging (as migrations
`20261221000001` e `02` e as três functions chegaram a ir para staging, sem a conta
de teste completar o fluxo). O piloto em produção, no workspace do dono e atrás da
flag, é o spike. Perguntas que ele precisa responder, lendo as linhas guardadas em
`instagram_webhook_events` e `instagram_automation_sends`:

1. `reply_to.story.id` é estável e bate com o media id do story?
2. O webhook de `messages` chega quando quem responde não segue a conta?
3. O username de quem só respondeu ao story vem do `GET /{IGSID}?fields=username`?

Também a confirmar: o IGSID de quem responde é o mesmo `from.id` de quem comenta
(decide se o contato é deduplicado entre os gatilhos).

### Ordem de deploy (produção)

1. Pré-checagens, as duas no banco de produção:
   - `select count(*) from instagram_webhook_events where comment_id is null`
     tem que dar 0 (o CHECK novo de eventos recusaria a migration).
   - `select count(*) from instagram_webhook_events where processed_at is null
     and received_at < now() - interval '10 minutes'` tem que dar bem menos de 50.
     O sweep do cron pega 50 por tick; um acúmulo maior é sweep travado, e o purge
     das respostas a story (fase 8) só roda com o sweep vazio.
2. Migrations `20261221000001`, `20261221000002` e `20261221000003`, **uma de cada
   vez**. Com várias pendentes, o `db push` pode gravar uma anterior como aplicada
   com o DDL desfeito quando a seguinte falha (histórico diz aplicada, schema
   discorda, e o push seguinte a pula para sempre), e a `01` e a `02` não rodam de
   novo. Suba cada uma de um checkout descartável que ainda não tem as seguintes,
   ou, se subir junto, rode a sonda abaixo depois do push.
3. Antes de **qualquer** deploy de function, a sonda de schema tem que dar `true`
   nas cinco colunas:

   ```sql
   select
     exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'instagram_webhook_events' and column_name = 'kind') as events_kind,
     exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'instagram_comment_automations' and column_name = 'trigger_kind') as automations_trigger_kind,
     exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'instagram_accounts' and column_name = 'messages_subscribed_at') as accounts_messages_subscribed_at,
     exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'plans' and column_name = 'feature_instagram_story_automation') as plans_story_flag,
     exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'claim_story_automation_send') as claim_story_fn;
   ```

   Um `false` aponta a migration (`events_kind`, `automations_trigger_kind` e
   `accounts_messages_subscribed_at` são da `01`, `claim_story_fn` da `02`,
   `plans_story_flag` da `03`). Confira `npx supabase migration list --linked`:
   - consta como aplicada: foi gravada sem efeito. Aplique o arquivo direto,
     `npx supabase db query --linked --file supabase/migrations/<arquivo>.sql`
     (mostra o erro real do Postgres, que o push engole);
   - não consta: suba só esse arquivo de novo. Nunca por `db query`: sem a linha no
     histórico, o push seguinte rodaria de novo a `01` ou a `02`, que não são
     idempotentes.

   Depois, a sonda de novo. `lock_timeout` de 5 s nas migrations: estourou,
   é só rodar de novo.
4. `instagram-automation-cron` -> `instagram-webhook` -> `instagram-integration`,
   as três com `--no-verify-jwt` (o `config.toml` já tem `verify_jwt = false` para
   elas). Nunca o webhook sem o cron e as migrations: o cron antigo mandaria um
   retry de story com `comment_id` nulo, e sem a migration o webhook falha ao
   gravar `kind`.
5. Os nove importadores de `_shared/entitlements.ts` (`automation-media`,
   `data-import`, `equipe-chat-media`, `mcp-keys`, `mcp-oauth-consent`,
   `paywall-report`, `platform-admin`, `workspace-limits`, `mcp-admin`), cada um
   com o mesmo flag de deploy que já usa.
6. Merge (o save de plano no Admin manda toda flag: sem a coluna antes, todo save
   responde 400) -> flag por workspace -> assinar `messages` no app da Meta de
   produção -> na conta de teste, "Permitir acesso às mensagens".

Diagnóstico do piloto (só contagens e o id da nossa linha, nunca texto, remetente,
mid ou ids da Meta): o webhook loga, por entrega que traz `messaging[]`,
`messaging: N item(s) recebido(s), M resposta(s) a story reconhecida(s)` (entrega
só de comentário segue sem log), e cada resposta a story apagada sai com o motivo
(`resposta a story <id> apagada: no_account` ou `no_story_automation`); a de conta
que não aderiu nem é gravada e sai só como contagem (`descartada(s) sem gravar`). Sem a
primeira linha, a Meta não entregou; com `M = 0`, chegou e não reconhecemos;
apagada, faltou conta apta ou automação de story ativa. Limite: uma DM que chegue
na forma `changes[]` com `field: "messages"` não tem `messaging[]` e não aparece.

**Rollback.** Com a flag desligada e as automações de story pausadas, as functions
novas já se comportam como main, então voltá-las raramente é preciso. Para parar as
DMs na Meta, tire `messages` no painel do app da Meta (reconectar a conta não basta: o
campo vale para todas). Se for
voltar as functions: primeiro o frontend; depois, **imediatamente antes** do
deploy das functions antigas, `select count(*) from instagram_comment_automations
where trigger_kind = 'story_reply' and ativo` tem que dar 0 (senão pause de novo
ou apague as automações de story do piloto). Conferir na hora, e não só antes do
frontend, porque o frontend antigo não conhece `trigger_kind` e pode reativar uma
linha, e o webhook antigo trata uma automação "Todos os stories" ativa como
automação de comentário de todos os posts, mandando DM a quem comenta. As
migrations podem ficar.
