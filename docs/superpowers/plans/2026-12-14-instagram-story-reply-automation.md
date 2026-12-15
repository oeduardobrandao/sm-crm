# Automação de resposta a story → DM — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status (PR 1, feature flag `feature_instagram_story_automation`):** o dono dispensou o spike em staging; o PR sai para produção atrás da flag e o piloto no workspace dele faz o papel do spike.
> - **Entregues:** Tasks 1, 2, 4, 5, 6, 7, 8 (só o callback OAuth), 9, 10, 11 e a parte de documentação da 13.
> - **Adicionadas durante a execução:** 6b (username de quem responde, `GET /{IGSID}?fields=username`), 14A (flag no backend: migration `20261221000003`, gates no webhook, cron e OAuth, CHECK do R8) e 14B (flag no CRM, `storyUiOn`).
> - **Movidas para o PR seguinte:** Task 0 (spike), Task 3 (vínculo de story agendado; a migration `20261221000003` que ela usaria virou a da flag, a dela ganha outro número), Task 12 (drawer do post), a rota `live-stories` da Task 8, `getLiveStories` e o seletor de story específico (Tasks 9 e 10), "Story expirou" (Task 11).
> - Os Steps de staging da Task 13 foram substituídos pela ordem de deploy de produção (CLAUDE.md, spec "As built (PR 1)"). Onde o texto das tasks diz "todo POST manda `comments,messages`", vale: só com as duas flags.

**Goal:** Novo gatilho "Resposta a story" nas automações do Instagram: quem responde a um story (todos ou um específico) recebe a DM configurada.

**Architecture:** Estende o pipeline de comentário (opção 1 da spec): `instagram_comment_automations` ganha `trigger_kind`; envios, eventos e contatos ganham o `mid` da DM como segunda chave. O webhook passa a ler `entry[].messaging[]`, guarda só respostas a story e reaproveita candidatos, desempate, teto, claim e `executeSend`, que ramifica no destinatário e na janela (24 h). O cron re-assina contas para `comments,messages`.

**Tech Stack:** Postgres (migrations + psql entitlement suites), Deno edge functions (`deno test`), React 19 + TanStack Query + Vitest no CRM.

**Spec:** `docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md` (aprovada). Leia antes de cada task.

**Mockups:** https://claude.ai/artifact/KmZkaTZj9zcQ2ibns61eKk (telas 1 a 9; a tela 1 é interativa)

## Global Constraints

- Branch `feat/instagram-story-reply-automation`; migrations numeradas acima do tail de `main` na hora do PR (hoje `20261220000001`; este plano usa `20261221000001..03`, renumere se `main` avançar).
- Todo teste atual de comentário (`instagram-webhook*_test.ts`, `instagram-automation-cron_test.ts`, `instagram-comment-matching_test.ts`, `65_instagram_automations.sql`, `66_…`, `99_instagram_automation_contacts.sql`, Vitest de `pages/automacoes`) passa **sem alteração**. Se um precisar mudar, pare e reporte.
- Nada de DM comum no banco: só `message` com `reply_to.story.id`, `mid` e `is_echo !== true` vira linha.
- Todo POST de `subscribed_apps` manda `subscribed_fields=comments,messages` (o POST substitui o conjunto).
- Janela de story: 24 h (`24 * 60 * 60 * 1000` ms; SQL `interval '24 hours'`). Comentário segue 7 dias.
- Story com resultado incerto segue o retry de hoje (decisão do dono; duplicata rara aceita). Sem `dm_status = 'unknown'`.
- Código de janela vencida: o existente `reply_window_expired`.
- RPC nova ou com assinatura mudada: `REVOKE ALL … FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE … TO service_role` (exceto as `SECURITY INVOKER` lidas pelo CRM, que mantêm o grant atual).
- Copy de interface em pt e en (`packages/i18n/locales/{pt,en}/automations.json`), sem travessão; ícones `lucide-react`; toasts `sonner`.
- Deploy de functions com `--no-verify-jwt` (`instagram-webhook`, `instagram-automation-cron`, `instagram-integration`).
- Antes de push: `npm run lint`, `npm run format:check`, os cinco `tsc`, `npm run test`, `npm run check:functions`, `npm run test:functions`.

## Review Focus

1. **Entrega mista** (uma POST com `changes[]` de comentário e `messaging[]` com DM comum + resposta a story): comentários processados como hoje, DM comum nunca gravada, resposta a story gravada uma vez. Teste em Task 5.
2. **Rajada da mesma pessoa** (três respostas em segundos a "Todos os stories" com palavras-chave vazias): uma DM, as outras `skipped/cooldown`. Teste SQL em Task 2 (`claim_story_automation_send` em sequência) e Deno em Task 6.
3. **Eco e auto-resposta** (`is_echo: true`, ou `sender.id = entry.id`): nunca dispara. Testes em Task 5 (eco) e Task 6 (sender = conta).
4. **Retry depois de 24 h**: send de story em `retry` com mensagem de 25 h atrás fecha `failed/reply_window_expired`, sem chamada à Graph. Testes em Task 2 (`fail_ineligible`) e Task 6 (`executeSend`).
5. **Trocar o gatilho de uma automação existente** (UPDATE de `trigger_kind`): recusado pelo banco; o formulário de edição não oferece a troca. Testes em Task 1 (SQL) e Task 10 (Vitest).

---

### Task 0: Spike em staging (descartável)

Responde aos três "verificar em staging" da spec antes de qualquer código de produto. Nada daqui é mergeado, exceto a seção de resultados na spec.

**Files:**
- Create (não commitar): `scripts/spike/ig-subscribe-messages.ts`
- Modify: `docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md` (seção nova "Resultados do spike")

- [ ] **Step 1:** No painel do app Meta de **staging**, assinar o campo `messages` do produto Instagram (Webhooks). Anotar a data.
- [ ] **Step 2:** Escrever `scripts/spike/ig-subscribe-messages.ts` (Deno) que lê `IG_SPIKE_TOKEN` de `--env-file` (arquivo temporário `chmod 600`, apagado depois; **nunca** o token na linha de comando) e faz `POST ${GRAPH_BASE}/me/subscribed_apps?subscribed_fields=comments,messages` (importe `GRAPH_BASE` de `supabase/functions/_shared/instagram-graph.ts`) seguido de `GET /me/subscribed_apps`, imprimindo só os campos assinados. Token: o da conta de teste com papel no app (decifrar com o `TOKEN_ENCRYPTION_KEY` de staging num script local, ou gerar pelo painel).
- [ ] **Step 3:** Deploy em staging de uma build temporária do `instagram-webhook` que, em `handler.ts`, faz `console.log` de cada item de `entry[].messaging[]` (sem `url`, sem texto além de 40 caracteres) e não persiste nada novo. `npx supabase functions deploy instagram-webhook --no-verify-jwt --project-ref <staging>`.
- [ ] **Step 4:** Com a conta de teste: publicar pelo Mesaas (staging) um story de **3 frames** e postar um story pelo app. De uma conta que **segue** e de uma que **não segue**, responder a cada frame com texto, com a reação rápida de emoji e com uma foto; curtir um frame.
- [ ] **Step 5:** Ler os logs (Management API, `source='function_logs'`) e comparar `reply_to.story.id` com `workflow_posts.story_segments[].media_id` do post e com o `id` de `GET /me/stories`. Registrar: (a) bate ou não; (b) resposta de não-seguidor chegou ou não; (c) `sender.id` igual ao `from.id` de um comentário da mesma pessoa; formas de payload da reação rápida, da foto e da curtida.
- [ ] **Step 6:** Redeploy do `instagram-webhook` de `main` em staging. Apagar o script e o env file.
- [ ] **Step 7:** Escrever "Resultados do spike" na spec com os achados e a consequência pela regra da spec ("Spike em staging primeiro"). **Se (a) falhou: pular Task 3 e Task 12, e as partes marcadas `[se (a)]` das Tasks 1, 8, 9, 10 e 11 (story específico, `live-stories`, `getLiveStories`, selo de expirado).** O matching da Task 4 não muda: sem as colunas, o processador passa `story_media_ids: null`. Se (b) falhou: Task 10 inclui o aviso "Só respostas de quem segue a conta disparam esta automação."
- [ ] **Step 8:** Commit só da spec.

```bash
git add docs/superpowers/specs/2026-12-14-instagram-story-reply-automation-design.md
git commit -m "docs(spec): resultados do spike de story reply em staging"
```

---

### Task 1: Schema (migration `20261221000001_instagram_story_reply_schema.sql`)

**Files:**
- Create: `supabase/migrations/20261221000001_instagram_story_reply_schema.sql`
- Create: `supabase/tests/entitlements/67_instagram_story_reply_automations.sql`

**Interfaces:**
- Produces (colunas): `instagram_comment_automations.trigger_kind text NOT NULL DEFAULT 'comment'`, `.story_media_ids text[]` `[se (a)]`, `.story_expires_at timestamptz` `[se (a)]`; `instagram_accounts.messages_subscribed_at timestamptz`; `instagram_webhook_events.kind text NOT NULL DEFAULT 'comment'`, `.message_mid text`; `instagram_automation_sends.comment_id` nullable, `.message_mid text UNIQUE`, `.trigger_kind text NOT NULL DEFAULT 'comment'`; `instagram_automation_contact_automations.trigger_kind text NOT NULL DEFAULT 'comment'`.
- Constraint names: `ica_trigger_kind_chk`, `ica_story_shape_chk`, `ica_comment_shape_chk`, `iwe_kind_chk`, `iwe_kind_key_chk`, `ias_trigger_kind_chk`, `ias_kind_key_chk`; trigger `ica_trigger_kind_immutable`.

- [ ] **Step 1: Write the failing SQL suite** `67_instagram_story_reply_automations.sql`, no estilo de `65_instagram_automations.sql` (mesmo setup de workspace, cliente e plano com `feature_instagram_automation`). Casos:
  - `story_reply` com `keywords = '{}'`, `ig_media_id NULL`, sem resposta pública: INSERT passa.
  - `story_reply` com `public_reply = 'oi'`: falha com `ica_story_shape_chk`.
  - `story_reply` com `ig_media_id = '123'`: falha com `ica_story_shape_chk`.
  - `comment` com `story_media_ids = '{1}'`: falha com `ica_comment_shape_chk` `[se (a)]`.
  - UPDATE de `trigger_kind` de `comment` para `story_reply`: falha (mensagem `trigger_kind is immutable`).
  - Send com `trigger_kind='story_reply'`, `comment_id NULL`, `message_mid 'm1'`: passa; segundo com o mesmo `message_mid`: falha unique; com os dois nulos: falha `ias_kind_key_chk`; `comment` com `comment_id NULL`: falha.
  - Evento `kind='story_reply'` sem `message_mid`: falha `iwe_kind_key_chk`.
  - Linha `comment` antiga (insert sem `trigger_kind`) continua válida e lê `trigger_kind = 'comment'`.
- [ ] **Step 2: Run** `bash scripts/test-entitlements.sh` (precisa de Docker/colima; ver memória de Supabase local). Expected: a suíte 67 falha (colunas inexistentes); as outras passam.
- [ ] **Step 3: Write the migration.** Regras que o teste não fixa sozinho:
  - `ica_story_shape_chk`: `trigger_kind <> 'story_reply' OR (ig_media_id IS NULL AND public_reply IS NULL AND public_replies = '[]'::jsonb)`.
  - `ica_comment_shape_chk`: `trigger_kind <> 'comment' OR (story_media_ids IS NULL AND story_expires_at IS NULL)`.
  - O CHECK de `keywords` **não muda** (spec).
  - `ias_kind_key_chk`: `(trigger_kind = 'comment' AND comment_id IS NOT NULL AND message_mid IS NULL) OR (trigger_kind = 'story_reply' AND message_mid IS NOT NULL AND comment_id IS NULL)`. Mesmo formato para `iwe_kind_key_chk`.
  - `ica_trigger_kind_immutable`: `BEFORE UPDATE OF trigger_kind`, `RAISE EXCEPTION 'trigger_kind is immutable'` quando `NEW.trigger_kind IS DISTINCT FROM OLD.trigger_kind`.
  - `COMMENT ON TABLE instagram_comment_automations` (guarda os dois gatilhos) e `COMMENT ON COLUMN` nas colunas de send reaproveitadas (`commenter_id`, `comment_text`, `comment_created_at`, `media_id`), textos da spec.
  - `ALTER TABLE … ALTER COLUMN comment_id DROP NOT NULL` em sends; a `UNIQUE (comment_id)` existente continua (NULLs não colidem).
  - Índice parcial `idx_ica_story_ativo ON instagram_comment_automations (client_id) WHERE ativo AND trigger_kind = 'story_reply'`.
- [ ] **Step 4: Run** `bash scripts/test-entitlements.sh`. Expected: todas passam, inclusive 65, 66 e 99_contacts sem alteração.
- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261221000001_instagram_story_reply_schema.sql supabase/tests/entitlements/67_instagram_story_reply_automations.sql
git commit -m "feat(automacoes): schema do gatilho de resposta a story"
```

---

### Task 2: RPCs (migration `20261221000002_instagram_story_reply_rpcs.sql`)

**Files:**
- Create: `supabase/migrations/20261221000002_instagram_story_reply_rpcs.sql`
- Modify: `supabase/tests/entitlements/67_instagram_story_reply_automations.sql`

**Interfaces:**
- Consumes: colunas da Task 1.
- Produces:
  - `claim_story_automation_send(p_message_mid text, p_automation_id uuid, p_conta_id uuid, p_story_media_id text, p_sender_id text, p_sender_username text, p_text text, p_message_at timestamptz, p_cooldown_hours int DEFAULT 24) RETURNS TABLE(send_id uuid, outcome text)`; `outcome ∈ ('claimed','cooldown','duplicate')`. Grava `trigger_kind='story_reply'`, `message_mid`, `media_id = p_story_media_id`, `commenter_id = p_sender_id`, `comment_text = p_text` (sem truncar, como o claim de comentário), `comment_created_at = p_message_at`.
  - `claim_retryable_automation_sends(p_limit int DEFAULT 25)`: RETURNS TABLE atual + `message_mid text, trigger_kind text` **no fim**.
  - `fail_ineligible_automation_sends()`: janela por gatilho.
  - `list_instagram_automation_contacts(...)`: parâmetros atuais + `p_origin text DEFAULT NULL` no fim; RETURNS TABLE atual + `origins text[]` antes de `total_count`.

- [ ] **Step 1: Write failing SQL cases** (mesmo arquivo 67):
  - claim de story: primeiro `claimed`; mesmo `mid` de novo `duplicate`; outro `mid`, mesma pessoa e automação em < 24 h: `cooldown` e a linha nasce `skipped/cooldown`; outra pessoa: `claimed`.
  - Cooldown não cruza gatilho por acaso: um send de comentário da mesma pessoa noutra automação não bloqueia.
  - `claim_retryable_automation_sends`: send de story `retry` vencido com conta `messages_subscribed_at` preenchido e `comments_subscribed_at` nulo é devolvido, com `message_mid` e `trigger_kind`; com `messages_subscribed_at` nulo não é; send de comentário segue exigindo `comments_subscribed_at`.
  - `fail_ineligible_automation_sends()`: story em `retry` com `comment_created_at = now() - interval '25 hours'` vira `failed/reply_window_expired`; comentário com 25 h fica intocado.
  - Contatos: insert de send de story `sent` gera contato com `origins = '{story_reply}'`; a mesma pessoa num send de comentário depois: `origins` com os dois (ordem `comment, story_reply`); `p_origin = 'story_reply'` filtra.
- [ ] **Step 2: Run** `bash scripts/test-entitlements.sh`. Expected: os casos novos falham.
- [ ] **Step 3: Write the migration.**
  - `claim_story_automation_send`: espelho de `claim_automation_send` (`20260815000004_instagram_automation_rpcs.sql:9`), mesmo `pg_advisory_xact_lock(hashtext('instagram_automation_sends'), hashtext(p_automation_id::text || ':' || coalesce(p_sender_id,'')))`, cooldown excluindo a própria linha por `coalesce(s.message_mid,'') <> p_message_mid`, `ON CONFLICT (message_mid) DO NOTHING`.
  - `claim_retryable_automation_sends`: copy-forward do corpo vigente (`20260901101000_ig_public_reply_variations.sql`; confira que `20260925000001` só mexe em grants). Mudança de RETURNS TABLE = `DROP FUNCTION` + `CREATE` + grants, na mesma migration. Elegibilidade: `(s.trigger_kind = 'comment' AND a.comments_subscribed_at IS NOT NULL) OR (s.trigger_kind = 'story_reply' AND a.messages_subscribed_at IS NOT NULL)`; story só se `s.comment_created_at > now() - interval '24 hours'`.
  - `fail_ineligible_automation_sends`: copy-forward de `20260815000007_automation_requires_manage_messages.sql`; o `WHEN … '7 days' THEN 'reply_window_expired'` vira por gatilho (`CASE s.trigger_kind WHEN 'story_reply' THEN interval '24 hours' ELSE interval '7 days' END`); conta inapta por gatilho com o mesmo critério acima.
  - `sync_instagram_automation_contact()` (trigger `ias_z1_…`, `20261009000001`): copy-forward gravando `trigger_kind = NEW.trigger_kind` em `instagram_automation_contact_automations` (no INSERT; o ON CONFLICT não sobrescreve).
  - `list_instagram_automation_contacts`: `DROP` + `CREATE` (assinatura muda), `origins` = `array_agg(DISTINCT l.trigger_kind ORDER BY l.trigger_kind)` das ligações do contato; `p_origin` filtra por `p_origin = ANY(origins)`. Mantém `SECURITY INVOKER` e o grant atual para `authenticated`.
- [ ] **Step 4: Run** `bash scripts/test-entitlements.sh`. Expected: tudo passa.
- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261221000002_instagram_story_reply_rpcs.sql supabase/tests/entitlements/67_instagram_story_reply_automations.sql
git commit -m "feat(automacoes): RPCs de claim, retry, janela e contatos para story"
```

---

### Task 3 `[se (a)]`: Vínculo de story agendado (migration `20261221000003_instagram_story_reply_links.sql`)

**Files:**
- Create: `supabase/migrations/20261221000003_instagram_story_reply_links.sql`
- Modify: `supabase/tests/entitlements/66_instagram_automation_post_targets.sql` **não**; crie os casos em `67_…`.

**Interfaces:**
- Consumes: `story_media_ids`, `story_expires_at`, `trigger_kind`.
- Produces: automação `story_reply` com `workflow_post_id` de post `stories` recebe `story_media_ids` = todos os `story_segments[].media_id` não nulos (ordem dos segmentos) e `story_expires_at = coalesce(published_at, now()) + interval '24 hours'` quando o post grava `instagram_media_id`.

- [ ] **Step 1: Write failing SQL cases:** (1) `story_reply` mirando post `stories` não publicado: INSERT passa (hoje `resolve_ica_workflow_post_target` recusa com `'instagram automation target cannot be a stories post'`); (2) `comment` mirando post `stories`: continua recusado com a mesma mensagem; (3) `story_reply` mirando post não-stories: recusado (`'story automation target must be a stories post'`); (4) UPDATE do post com `story_segments` de 3 frames com media id e `instagram_media_id` preenchido: a automação fica com os 3 ids e `story_expires_at`; (5) post `stories` marcado `postado` sem media: `reconcile_unlinked_automation_targets()` carimba `target_unlinked_at` só na automação `story_reply`; (6) tombstone ao apagar o post não publicado vale para `story_reply` igual ao comentário; (7) sweep liga um `story_reply` pendente cujo post já publicou.
- [ ] **Step 2: Run** `bash scripts/test-entitlements.sh`. Expected: falham.
- [ ] **Step 3: Write the migration.** Copy-forward verbatim, mudando só o ramo de gatilho, de: `resolve_ica_workflow_post_target`, `link_pending_instagram_automations`, `sweep_pending_instagram_automation_links`, `reconcile_unlinked_automation_targets` (todos em `20261010100003_ica_platform_predicates.sql`) e `tombstone_pending_instagram_automations` (`20260830000002_avulso_claim_reorder_ica.sql`). No `link_pending…`, a guarda `IF NEW.tipo = 'stories' … RETURN NULL` vira: stories liga só `trigger_kind = 'story_reply'` (preenchendo `story_media_ids` via `jsonb_array_elements(NEW.story_segments)`), não-stories liga só `trigger_kind = 'comment'` (corpo atual). Os triggers existentes (`workflow_posts_z3_link_ig_automations`, `ica_a1_resolve_workflow_post_target`, `workflow_posts_z4_tombstone_ig_automations`) não mudam: `CREATE OR REPLACE` preserva.
- [ ] **Step 4: Run** `bash scripts/test-entitlements.sh`. Expected: tudo passa, inclusive 66.
- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261221000003_instagram_story_reply_links.sql supabase/tests/entitlements/67_instagram_story_reply_automations.sql
git commit -m "feat(automacoes): story agendado no Mesaas como alvo de automação"
```

---

### Task 4: Graph e matching compartilhados

**Files:**
- Modify: `supabase/functions/_shared/instagram-messaging.ts`
- Modify: `supabase/functions/_shared/instagram-comment-matching.ts`
- Test: `supabase/functions/__tests__/instagram-messaging_test.ts`, `supabase/functions/__tests__/instagram-comment-matching_test.ts`

**Interfaces:**
- Produces:
  - `export const AUTOMATION_WEBHOOK_FIELDS = ["comments", "messages"] as const;`
  - `subscribeToAutomationFields(deps: IgMessagingDeps, token: string): Promise<void>` → `POST /me/subscribed_apps?subscribed_fields=comments,messages`. Substitui `subscribeToComments` (remova e troque o único caller, `instagram-integration/index.ts`).
  - `sendDirectMessage(deps: IgMessagingDeps, args: { igUserId: string; token: string; recipientId: string; message: PrivateReplyMessage }): Promise<void>` → `POST /{igUserId}/messages` com `{ recipient: { id }, message }`.
  - `matchesStoryKeywords(text: string | undefined, keywords: string[]): boolean`: `keywords` vazio → `true`; senão `text !== undefined && matchesKeywords(text, keywords)`.
  - `interface StoryAutomationTarget { story_media_ids: string[] | null; workflow_post_id: number | null }`
  - `storyTargetMatches(a: StoryAutomationTarget, storyId: string): boolean`: `story_media_ids` preenchido → `includes(storyId)`; senão só casa se `workflow_post_id === null` (todos os stories); pendente nunca casa.
  - `pickStoryWinner<T extends AutomationCandidate & StoryAutomationTarget>(matched: T[]): T | null`: específico (`story_media_ids` não nulo) > todos; depois `created_at`, `id` (mesmo desempate de `pickWinner`).

- [ ] **Step 1: Write failing tests.** Messaging: `subscribeToAutomationFields` chama a URL com `subscribed_fields=comments,messages` e `Authorization: Bearer`; `sendDirectMessage` manda `recipient: { id: "igsid-1" }` (e nunca `comment_id`). Matching: `matchesStoryKeywords(undefined, [])` true; `matchesStoryKeywords(undefined, ["quero"])` false; `matchesStoryKeywords("Eu QUERO!", ["quero"])` true; `storyTargetMatches({story_media_ids:null, workflow_post_id:null}, "s1")` true; `({story_media_ids:["s1","s2"]...}, "s2")` true; `(… ["s1"], "s9")` false; `({story_media_ids:null, workflow_post_id: 7}, "s1")` false; `pickStoryWinner` prefere específico mais novo a "todos" mais antigo.
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/instagram-messaging_test.ts supabase/functions/__tests__/instagram-comment-matching_test.ts`. Expected: FAIL (exports inexistentes).
- [ ] **Step 3: Implement** as assinaturas acima.
- [ ] **Step 4: Run** o mesmo comando + `npm run check:functions`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/instagram-messaging.ts supabase/functions/_shared/instagram-comment-matching.ts supabase/functions/__tests__/instagram-messaging_test.ts supabase/functions/__tests__/instagram-comment-matching_test.ts supabase/functions/instagram-integration/index.ts
git commit -m "feat(automacoes): DM por IGSID, assinatura comments+messages e matching de story"
```

---

### Task 5: Parser e ingestão do webhook

**Files:**
- Modify: `supabase/functions/instagram-webhook/parse.ts`, `supabase/functions/instagram-webhook/handler.ts`
- Test: `supabase/functions/__tests__/instagram-webhook-parse_test.ts`, `supabase/functions/__tests__/instagram-webhook_test.ts`

**Interfaces:**
- Produces (`parse.ts`):
  - `export interface StoryReplyRaw { kind: "story_reply"; mid: string; sender_id: string; story_id: string; text: string | null; timestamp: string | null }` (ISO).
  - `export interface NormalizedStoryReplyEvent { igUserId: string; messageMid: string; senderId: string; storyId: string; text?: string; timestamp?: string; raw: StoryReplyRaw }`
  - `parseStoryReplyDelivery(body: unknown): NormalizedStoryReplyEvent[]` (nunca lança; `timestamp` da Meta vem em **ms**).
  - `storyEventFromRaw(igUserId: string, raw: unknown): NormalizedStoryReplyEvent | null` (re-parse do `raw` guardado).
  - `parseWebhookDelivery` **inalterado**.
- Produces (`handler.ts`): `EventRow` vira `{ id; delivery_id; ig_user_id; kind: "comment" | "story_reply"; comment_id: string | null; message_mid: string | null; raw: unknown }`.

- [ ] **Step 1: Write failing tests.** Parse: fixture de story reply com texto → 1 evento com `raw` exatamente `{kind,mid,sender_id,story_id,text,timestamp}` (sem `url`); reação rápida (mensagem de texto emoji com `reply_to.story`) → 1 evento; foto (só `attachments`, sem `text`) → 1 evento com `text: null`; DM comum sem `reply_to` → 0; `is_echo: true` → 0; `message_reactions`/`reaction` e `read` → 0; `reply_to.story` sem `id` → 0; `entry.messaging` não-array → 0; `storyEventFromRaw` devolve o mesmo evento e `null` para lixo. Handler (**Review Focus 1**): POST assinado com um `changes[]` de comentário + um `messaging[]` com DM comum + um com story reply grava exatamente 2 linhas (`kind` `comment` e `story_reply`), nenhuma com o texto da DM comum (procure a string no array inserido); delivery só com DMs comuns → 200 sem insert.
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/instagram-webhook-parse_test.ts supabase/functions/__tests__/instagram-webhook_test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `handler.ts` chama os dois parsers, monta as linhas com `kind` e chave certa, insere num único `insert` e passa todas ao `processDelivery`.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS, testes antigos intocados.
- [ ] **Step 5: Commit**

```bash
git add supabase/functions/instagram-webhook/parse.ts supabase/functions/instagram-webhook/handler.ts supabase/functions/__tests__/instagram-webhook-parse_test.ts supabase/functions/__tests__/instagram-webhook_test.ts
git commit -m "feat(instagram-webhook): ingere respostas a story e descarta outras DMs"
```

---

### Task 6: Processamento e envio

**Files:**
- Modify: `supabase/functions/instagram-webhook/process.ts`
- Test: `supabase/functions/__tests__/instagram-webhook-process_test.ts`

**Interfaces:**
- Consumes: Task 4 (`sendDirectMessage`, `matchesStoryKeywords`, `storyTargetMatches`, `pickStoryWinner`), Task 5 (`EventRow`, `storyEventFromRaw`), Task 2 (`claim_story_automation_send`).
- Produces:
  - `ClaimedSend` ganha `message_mid: string | null; trigger_kind: "comment" | "story_reply"`; `comment_id: string | null`.
  - `export const STORY_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;`
  - `selectEligibleAccounts(svc, filter: { instagramUserId?: string; clientId?: number; subscription: "comments" | "messages" })` (o `.not(<coluna>_subscribed_at, "is", null)` segue o campo); `getEligibleAccount` recebe o mesmo `subscription`, derivado de `send.trigger_kind`.
  - `processStoryRow(svc, row: EventRow, ctx: RowCtx): Promise<void>`; `createProcessDelivery` despacha por `row.kind`.

- [ ] **Step 1: Write failing tests** (usar os fakes de DB/fetch já existentes no arquivo):
  - "todos os stories" + keywords vazias + foto sem texto → claim + `sendDirectMessage` com `recipient.id = sender`, `igUserId = professional_account_id`.
  - automação específica `story_media_ids: ["s2"]` vence "todos" mais antiga quando `story_id = "s2"`; com `story_id = "s9"` vence "todos".
  - pendente (`workflow_post_id` com `story_media_ids` nulo) nunca casa.
  - **Review Focus 3:** `sender_id === row.ig_user_id` → nenhum claim, evento carimbado.
  - automação de comentário ativa do mesmo cliente nunca casa resposta a story, e vice-versa: o SELECT de automações filtra por `trigger_kind` nos dois caminhos. Caso explícito: automação `story_reply` de "todos os stories" com palavra-chave `quero` + **comentário** "quero" → nenhum claim (sem o filtro ela passaria por "todos os posts", porque também tem `ig_media_id` e `workflow_post_id` nulos).
  - conflito entre dois workspaces → nenhum claim, `notifyAutomationFailure` nos dois.
  - **Review Focus 2:** três eventos da mesma pessoa processados em sequência → o fake do RPC devolve `claimed`, `cooldown`, `cooldown`; só uma chamada à Graph.
  - teto por hora conta sends de comentário + story do cliente.
  - `executeSend` de story: erro `transient` → `retry` com `BACKOFF_SECONDS[attempts]`; timeout → `retry`; erro que `classifyIgError` classifica como `already_replied` é tratado como `permanent` em story (`failed/dm_permanent`), nunca como enviado; **Review Focus 4:** `comment_created_at` 25 h atrás + transient → `failed/retry_exhausted` sem retry, e na entrada o send já fora da janela não chama a Graph.
  - nenhum send de story chama `replyToComment`/`fetchReplies`.
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/instagram-webhook-process_test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `processStoryRow` segue os passos da spec ("Webhook", passo 3) reaproveitando conflito entre workspaces, teto (consulta atual) e `executeSend`. Em `executeSend`: janela = `trigger_kind === "story_reply" ? STORY_RETRY_WINDOW_MS : RETRY_WINDOW_MS`; envio por `sendDirectMessage` quando story; ramo `already_replied` só para comentário; seção de resposta pública pulada para story (o pool é vazio pelo CHECK, mas não dependa disso: guarde por `trigger_kind`). O SELECT de revalidação da automação inclui `trigger_kind, story_media_ids`.
- [ ] **Step 4: Run** `deno test --no-check supabase/functions/__tests__/instagram-webhook-process_test.ts supabase/functions/__tests__/instagram-webhook_test.ts && npm run check:functions`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add supabase/functions/instagram-webhook/process.ts supabase/functions/__tests__/instagram-webhook-process_test.ts
git commit -m "feat(instagram-webhook): processa resposta a story e envia DM por IGSID"
```

---

### Task 7: Cron

**Files:**
- Modify: `supabase/functions/instagram-automation-cron/handler.ts`
- Test: `supabase/functions/__tests__/instagram-automation-cron_test.ts`

**Interfaces:**
- Consumes: `claim_retryable_automation_sends` com `message_mid`, `trigger_kind` (Task 2); `ClaimedSend` (Task 6); `subscribeToAutomationFields`, `fetchSubscribedFields` (Task 4).
- Produces: fase 5 seleciona `kind, comment_id, message_mid` de `instagram_webhook_events`; fase 7 checa `comments` e `messages` de forma independente; fase nova 7b `upgradeStorySubscriptions` com `const STORY_SUBSCRIBE_LIMIT = 10`.

- [ ] **Step 1: Write failing tests:** (1) evento órfão `kind='story_reply'` é reprocessado (chega ao `processDelivery` com `kind` e `message_mid`, não é carimbado em silêncio); (2) linha de retry de story vira `ClaimedSend` com `trigger_kind` e `message_mid`; (3) re-check: conta com `messages_subscribed_at` > 24 h e `GET` sem `messages` → limpa só `messages_subscribed_at` e notifica `subscription_lost`; `comments` intacto; (4) 7b: conta apta com automação `story_reply` ativa e `messages_subscribed_at` nulo → um POST `comments,messages`, GET, carimbo; conta sem automação de story não é tocada; no máximo 10 por tick; falha de uma conta não para as outras.
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/instagram-automation-cron_test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; atualizar o comentário de cabeçalho com a fase 7b.
- [ ] **Step 4: Run** o mesmo comando + `npm run check:functions`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add supabase/functions/instagram-automation-cron/handler.ts supabase/functions/__tests__/instagram-automation-cron_test.ts
git commit -m "feat(instagram-automation-cron): retry, re-check e assinatura de messages para story"
```

---

### Task 8: Callback OAuth e rota `live-stories`

**Files:**
- Modify: `supabase/functions/instagram-integration/index.ts` (callback ~l.440-465; roteamento ~l.1035)
- Create `[se (a)]`: `supabase/functions/instagram-integration/live-stories.ts`
- Test: `supabase/functions/__tests__/instagram-integration-live-stories_test.ts` `[se (a)]`; caso do callback onde já houver teste de callback, senão extrair `stampSubscriptions(fields: string[]): { comments_subscribed_at: string | null; messages_subscribed_at: string | null }` puro em `instagram-integration/subscriptions.ts` e testá-lo.

**Interfaces:**
- Produces:
  - Callback: `subscribeToAutomationFields` + `fetchSubscribedFields`; grava cada carimbo independentemente.
  - `[se (a)]` `POST /live-stories/:clientId` → `handleLiveStories(...)` com o mesmo gate de posse/permissão de `published-media.ts`, `GET /{professional_account_id}/stories?fields=id,media_type,media_url,thumbnail_url,permalink,timestamp`. Resposta: `{ items: Array<{ id: string; media_type: "IMAGE" | "VIDEO"; thumbnail_url: string | null; media_url: string | null; permalink: string | null; timestamp: string }> }`. Erros com mensagem genérica (regra da casa).

- [ ] **Step 1: Write failing tests:** `stampSubscriptions(["comments"])` → só comments; `(["comments","messages"])` → os dois; `[se (a)]` live-stories: cliente de outro workspace → 404 genérico; Graph devolve 2 stories → `items` com 2, `VIDEO` usa `thumbnail_url`; Graph erro → 502 genérico sem detalhe.
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/instagram-integration-*_test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** o mesmo + `npm run check:functions`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add supabase/functions/instagram-integration supabase/functions/__tests__/instagram-integration-*_test.ts
git commit -m "feat(instagram-integration): assina messages no OAuth e lista stories ao vivo"
```

---

### Task 9: Serviço e store do CRM

Se (a) falhou, sobram só as mudanças de tipo (`trigger_kind` e os campos de send); `liveStories.ts`, `story_media_ids` e `story_expires_at` saem.

**Files:**
- Modify: `apps/crm/src/store/instagramAutomations.ts`
- Create: `apps/crm/src/services/liveStories.ts`
- Test: `apps/crm/src/services/__tests__/liveStories.test.ts`

**Interfaces:**
- Produces: `InstagramCommentAutomation` + `trigger_kind: 'comment' | 'story_reply'; story_media_ids: string[] | null; story_expires_at: string | null`; `InstagramAutomationSend.comment_id: string | null` + `message_mid: string | null; trigger_kind: 'comment' | 'story_reply'`; `export interface LiveStory { id: string; mediaType: 'IMAGE' | 'VIDEO'; thumbnailUrl: string | null; permalink: string | null; timestamp: string }`; `getLiveStories(clientId: number): Promise<LiveStory[]>` (mesmo padrão de `getPublishedMedia`). `createInstagramAutomation`/`updateInstagramAutomation` aceitam os campos novos; update nunca manda `trigger_kind`.

- [ ] **Step 1: Write failing test:** `getLiveStories` mapeia a resposta e lança `Error` com mensagem genérica em não-2xx.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/services/__tests__/liveStories.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** o mesmo + `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(automacoes): tipos e serviço de stories ao vivo`.

---

### Task 10: Formulário (desktop e phone)

**Files:**
- Modify: `apps/crm/src/pages/automacoes/AutomationFormDialog.tsx`, `apps/crm/src/pages/automacoes/phone/AutomationFormPhone.tsx`, `apps/crm/src/pages/automacoes/DmPreview.tsx`
- Create: `apps/crm/src/pages/automacoes/TriggerKindPicker.tsx`, `apps/crm/src/pages/automacoes/StoryTargetPicker.tsx` `[se (a)]`
- Modify: `packages/i18n/locales/pt/automations.json`, `packages/i18n/locales/en/automations.json`
- Test: `apps/crm/src/pages/automacoes/__tests__/AutomationFormDialog.test.tsx`, `…/AutomationFormDialog.phone.test.tsx` (casos novos em `describe('story reply')`; casos existentes intocados)

**Interfaces:**
- Consumes: Task 9.
- Produces: `TriggerKindPicker({ value, onChange, disabled }: { value: 'comment' | 'story_reply'; onChange(v): void; disabled?: boolean })`; `StoryTargetPicker({ clientId, value, onChange })` com `value: { mode: 'all' } | { mode: 'live'; storyMediaIds: string[] } | { mode: 'scheduled'; workflowPostId: number; titulo: string }`.
- Copy pt (chaves em `form.trigger.*` e `form.storyTarget.*`; en equivalente):
  - `Quando alguém…` / `Comentar num post` / `Responder a um story`
  - aviso sempre visível com o gatilho de story: título `Permita o acesso às mensagens no Instagram`, texto `No app do cliente: Configurações > Mensagens e respostas a stories > Ferramentas conectadas > Permitir acesso às mensagens. Se outra ferramenta já responde stories nesta conta, desligue lá para a pessoa não receber duas DMs.`
  - `Todos os stories` / `Um story específico` / `Ao vivo agora` / `Agendados no Mesaas`
  - `Nenhum story no ar agora.` / `Nenhum story agendado para este cliente.`
  - ajuda de palavras-chave: `Deixe vazio para responder a qualquer resposta ao story.`
  - `[se (b) falhou]` `Só respostas de quem segue a conta disparam esta automação.`

- [ ] **Step 1: Write failing tests:** novo formulário mostra `TriggerKindPicker` com "Comentar num post" selecionado; ao escolher "Responder a um story": aparece o aviso de acesso às mensagens (some ao voltar para comentário), some a seção de resposta pública, palavras-chave vazias permitem salvar, o payload de criação tem `trigger_kind: 'story_reply'`, `public_reply: null`, `public_replies: []`, `ig_media_id: null`; `[se (a)]` "Ao vivo agora" lista stories do `getLiveStories` mockado, selecionar dois frames manda `story_media_ids: [a,b]`; "Agendados no Mesaas" lista só posts `tipo === 'stories'` não `postado` que vão ao Instagram e manda `workflow_post_id`; **Review Focus 5:** editar uma automação existente mostra o gatilho desabilitado e o payload de update não tem `trigger_kind`; comentário continua exigindo ao menos uma palavra-chave. Mesmos casos essenciais no phone (gatilho, sem resposta pública, payload).
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/automacoes/__tests__/AutomationFormDialog.test.tsx apps/crm/src/pages/automacoes/__tests__/AutomationFormDialog.phone.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** O seletor de alvo de comentário (`isEligibleProductionPost`) não muda; "Agendados no Mesaas" usa o critério inverso de `tipo`. `DmPreview` recebe `context: 'comment' | 'story_reply'` e, em story, mostra acima da DM uma bolha "Respondeu ao seu story" (pt) / "Replied to your story" (en) no lugar do comentário. Siga os mockups do artifact.
- [ ] **Step 4: Run** o mesmo + `npx vitest run apps/crm/src/pages/automacoes` + `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(automacoes): gatilho de resposta a story no formulário`.

---

### Task 11: Lista, detalhe e contatos

**Files:**
- Modify: `apps/crm/src/pages/automacoes/AutomacoesPage.tsx`, `AutomationTargetCell.tsx`, `phone/AutomacoesPhone.tsx`, `phone/AutomationDetailSheet.tsx`, `contacts/ContactsList.tsx`, `contacts/useContactsFilters.ts`, `contacts/contactsCsv.ts`, `phone/ContactsPhone.tsx`, store de contatos (onde `list_instagram_automation_contacts` é chamado), i18n pt/en
- Test: `__tests__/AutomacoesPage.test.tsx`, `__tests__/AutomacoesPage.phone.test.tsx`, `contacts/__tests__/ContactsTab.test.tsx`, `contacts/__tests__/contactsCsv.test.ts`, `contacts/__tests__/useContactsFilters.test.tsx`

**Interfaces:**
- Consumes: tipos da Task 9; RPC de contatos da Task 2 (`p_origin`, `origins`).
- Copy pt: rótulos `Comentário` / `Story`; selo `Story expirou`; alvo `Todos os stories`; coluna/filtro `Origem` com `Comentário` / `Story`; CSV coluna `origem` com `comentario`, `story`, `comentario+story`.

- [ ] **Step 1: Write failing tests:** linha de automação `story_reply` mostra ícone e rótulo "Story" (desktop e phone) e `AutomationTargetCell` mostra "Todos os stories" para alvo vazio; `[se (a)]` `story_expires_at` no passado mostra "Story expirou", futuro não; contatos: coluna "Origem" com os rótulos, filtro manda `p_origin`, CSV com a coluna `origem`.
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/automacoes`. Expected: FAIL nos casos novos.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** o mesmo + `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(automacoes): gatilho na lista e origem nos contatos`.

---

### Task 12 `[se (a)]`: Drawer do post de story

**Files:**
- Modify: `apps/crm/src/pages/entregas/components/PostAutomationSection.tsx` (guarda na l.~72)
- Test: o teste existente da seção (procure `PostAutomationSection` em `apps/crm/src/pages/entregas/**/__tests__`); casos novos.

- [ ] **Step 1: Write failing tests:** post `tipo: 'stories'` que vai ao Instagram mostra a seção; "Criar automação" abre o formulário com `trigger_kind` `story_reply` fixo e alvo "Agendados no Mesaas" = este post; post `stories` só-TikTok continua sem seção; post de feed continua como hoje (gatilho comentário).
- [ ] **Step 2: Run** `npx vitest run apps/crm/src/pages/entregas`. Expected: FAIL.
- [ ] **Step 3: Implement.** `getAutomationsForPost` já filtra por `workflow_post_id`; a seção só passa `initialTriggerKind` ao formulário.
- [ ] **Step 4: Run** o mesmo. Expected: PASS.
- [ ] **Step 5: Commit** `feat(entregas): automação de resposta a story no drawer do post`.

---

### Task 13: Documentação, verificação e staging

**Files:**
- Modify: `CLAUDE.md` (entrada em Gotchas: "Automação de resposta a story", com a spec, a regra "nunca guardar DM que não seja resposta a story", "todo POST de subscribed_apps manda comments,messages" e a ordem de deploy da spec)

- [ ] **Step 1:** Adicionar a entrada no `CLAUDE.md` (curta, no padrão das vizinhas).
- [ ] **Step 2: Run** o conjunto completo: `npm run lint`, `npm run format:check`, `npx tsc -p apps/crm/tsconfig.json --noEmit`, `npx tsc -p apps/hub/tsconfig.json --noEmit`, `npx tsc -p apps/admin/tsconfig.json --noEmit`, `npx tsc -p apps/mcp-widgets/tsconfig.json --noEmit`, `npx tsc -p tsconfig.scripts.json`, `npm run test`, `npm run check:functions`, `npm run test:functions`, `bash scripts/test-entitlements.sh`. Expected: tudo verde.
- [ ] **Step 3: Staging.** Migrations com `npx supabase db push --linked` (staging) de um checkout com só estas três migrations pendentes; deploy das três functions (`--no-verify-jwt`); `npm run dev:staging` e, no navegador, criar automação "Todos os stories" sem palavras-chave e uma "Um story específico" `[se (a)]`; responder de conta que segue e de conta que não segue; conferir DM recebida, linha em `instagram_automation_sends` com `trigger_kind = 'story_reply'`, contato com origem Story, e que uma DM comum enviada à conta não gerou linha em `instagram_webhook_events`. Conferir que um comentário com palavra-chave segue disparando como antes.
- [ ] **Step 4: Commit** `docs: automação de resposta a story no CLAUDE.md`.

Ordem de deploy em produção (fora deste plano, no PR): painel Meta prod assina `messages` → migrations → `instagram-webhook`, `instagram-automation-cron`, `instagram-integration` → merge.

Rollback: **primeiro** `update instagram_comment_automations set ativo = false where trigger_kind = 'story_reply';`, depois o frontend, depois as functions. A function antiga não conhece `trigger_kind` e trataria uma automação de "todos os stories" com palavras-chave como "todos os posts", mandando DM a quem comenta.
