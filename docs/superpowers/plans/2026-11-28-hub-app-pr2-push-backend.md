# Mesaas Hub app, PR 2: push backend - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything the server needs to push to the Mesaas Hub client app: devices, per-person switches, an outbox of client events written by database triggers, a claim RPC, the `hub-push-cron` sender and four `hub-auth` actions. No frontend.

**Architecture:** Triggers (and one RPC) write rows to the outbox `hub_client_events`; they never fail the business write. Every minute `hub-push-cron` inserts due agenda reminders, claims settled events with their recipients resolved at that moment (`hub_client_people` → active devices → minus opt-outs → gates), collapses bursts per device/client/type and sends through the existing `_shared/apns.ts` with the Hub bundle id. Devices hang off `hub_sessions` by FK cascade, so every way a session ends also ends its pushes.

**Tech Stack:** Postgres (plpgsql, pg_cron, pg_net), Deno edge functions, `_shared/apns.ts`, `_shared/i18n`, psql entitlement suites, `deno test`.

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` sections 5 to 8 and "Test focus"; staff amendment in `docs/superpowers/specs/2026-11-28-hub-staff-access-design.md` section 6 ("a staff session never registers a device for a client's notifications").

**Modelled on:** the staff pipeline. Read before starting: `supabase/migrations/20261015000001_push_notifications.sql`, `20261015000002_schedule_notification_push_cron.sql`, `20261120000001_push_acesso_por_cliente.sql`, `supabase/functions/notification-push-cron/{index,handler}.ts`, `supabase/functions/__tests__/notification-push-cron_test.ts`, `supabase/functions/hub-auth/app-actions.ts`, `supabase/tests/entitlements/99_hub_staff_access.sql` (suite boilerplate).

## Global Constraints

- Migrations: `20261217000001_hub_push.sql` (everything) and `20261217000002_schedule_hub_push_cron.sql` (schedule only). Re-check `origin/main`'s tail before opening the PR and renumber above it.
- The three new tables are service-role only: RLS on, one `FOR ALL TO service_role` policy, `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT ALL ... TO service_role`. Name every role in every REVOKE/GRANT (REVOKE FROM PUBLIC alone is not enough on hosted).
- Every new function: `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE ... TO service_role`. Trigger functions get the REVOKE and no grant.
- Every event writer wraps its whole body in `begin ... exception when others then raise warning '<fn> failed: % %', sqlerrm, sqlstate; end; return new;` (the `record_post_status_event` stance). A failed event insert never fails the business write. Writers run as `authenticated` (CRM PostgREST), which is why they are SECURITY DEFINER.
- Every outbox insert is `ON CONFLICT (dedupe_key) DO NOTHING`.
- Inserts never push for posts: the post trigger is `AFTER UPDATE OF status` only.
- The push payload carries `{ cliente_id, path, event_id }` and never a Hub token, workspace slug or session. Message text is never in a payload or a push body.
- Staff: a `hub_sessions.staff_only` session cannot register a device or set a pref, and the claim never returns a device whose session is `staff_only`.
- Real names (the spec is loose on these): the correction status is `correcao_cliente`; `analytics_reports` uses `client_id` (nullable: no client, no event); `linhas_editoriais.periodo`; `workflow_posts.titulo`; `clientes.nome`.
- Edge: no raw error detail to the client; logs carry the error code only; CORS through `buildCorsHeaders(req)`.
- User-facing copy (push bodies): pt-BR and en through `_shared/i18n`, no em dashes, en without accents.
- Do not run `--linked` Supabase commands, deploys or dev servers from an implementer subagent. Do not commit unless the controller says so.

## Rulings (spec vs. code, decided here)

1. **Structural test.** The spec says `hub-access-structural_test.ts` "still passes"; a `hub-push-cron/` directory fails two of its tests. It is a cron, not a Hub endpoint: add `"hub-push-cron"` to `NO_ACCESS_CALL` (line 8) and extend the line-159 exclusion to skip it. It does not go in `SHAPES`.
2. **Workspace delete.** The "unscoped-tables list" the spec names does not exist: `admin_delete_workspace` reads loose tables from the catalog, and the hand list in `admin_delete_workspace_login_deletable` is only for tables with an FK to `auth.users`. Nothing to add. `hub_client_events` has a uuid `conta_id` without FK to `workspaces`, so the catalog picks it up (and the cliente cascade also removes it). Devices and prefs are keyed by e-mail, not workspace: devices leave with the session, and `hub_login_cleanup` gains a statement deleting `hub_push_prefs` rows whose e-mail is on no `hub_client_people` list.
3. **`report_ready`.** Both senders (`report-worker/index.ts:259`, `instagram-analytics/index.ts:1441`) update through a client built from the service-role key alone (`report-worker/index.ts:67`, `instagram-analytics/index.ts:200`, no forwarded user `Authorization`), so `auth.uid() is null` holds on both. No code change in either function.
4. **`material_request`.** `post_material_request_save` sets `opened_at = now()` on both reopen paths (from `cancelado` and from `concluido`), so the spec's "update of `opened_at`" trigger is correct as written.
5. **Hub availability gate.** Besides the spec's gates the claim also requires `workspaces.hub_enabled` and an active `client_hub_tokens` row, the same conditions that make `hub_app_hubs` answer `unavailable`: a push the app cannot open is noise.
6. **Staff refusal bytes.** `register_device` and `set_push_pref` on a `staff_only` session answer through `hubAccessDenied("staff_read_only", ...)` (403), with a no-op rate limiter. `get_push_prefs` and `unregister_device` are allowed.
7. **A message that points at a post opens the post** (`postagens/<postId>`); otherwise `mensagens`.
8. **Gate-failed and recipient-less events are stamped and never requeued**, as the staff claim does.
9. **Android devices can register but are never claimed** (`platform = 'ios'` in the claim) until an FCM sender exists.
10. **Stale events are dropped at claim** (not in the spec). A post sent and recalled inside the settle window must not push "Novo post para aprovar". So the claim also requires: `post_approval` → the post is still `enviado_cliente`; `material_request` → the request is still `aberto`; `linha_sent` → the linha is still `enviada`. A deleted source row fails the gate.
11. **All-day reminders.** An all-day occurrence starts at local midnight, so "24 hours before" would push at midnight. For `dia_inteiro` events the reminder window is computed on `inicio + interval '9 hours'` (about 09:00 local the day before). The dedupe key still uses `inicio`.
12. **Agenda e-mail switches.** `send_event_email`, an empty `clientes.email` and unsubscribe are applied where the e-mail queue is read (`20261008000002_agenda_convidados.sql:1394-1395`), not at enqueue, so writing the event inside `agenda_cliente_enfileirar` keeps push independent of them, as the spec requires.
13. **Data import.** `data-import` writes none of the trigger tables except `workflow_posts`, and by INSERT, so imports produce no events.

## Review Focus

1. The same post flips `enviado_cliente → correcao_cliente → enviado_cliente` inside one run: two events, one post. Expected: one specific push, not "2 posts". Collapse counts distinct `ref_id`. (Task 6 test.)
2. One person, one phone, two clients, one event each in the same run. Expected: two pushes, each titled with its client. (Task 6 test.)
3. A phone changes hands: B logs in on the device A used. Expected: the token row moves to B's session and e-mail; A gets nothing more on it. (Task 5 test.)
4. An event writer throws (forced by a CHECK violation in the test). Expected: the post update commits and a WARNING is raised. (Task 2 test.)
5. A post is sent to the client and pulled back to `rascunho` twenty seconds later. Expected: no push. (Task 4 test, ruling 10.)
6. The cron was down for an hour. Expected: events older than 15 minutes are never sent; no flood on recovery. (Task 4 test.)
7. An all-day meeting tomorrow. Expected: the reminder arrives in the morning, not at midnight. (Task 3 test, ruling 11.)

---

### Task 1: Schema, cleanup and cross-cutting lists

**Files:**
- Create: `supabase/migrations/20261217000001_hub_push.sql` (this task writes its first part; Tasks 2 to 5 append)
- Create: `supabase/tests/entitlements/106_hub_push_schema.sql`
- Modify: `supabase/functions/data-import/handler.ts` (`CLIENTE_CASCADE_CHILDREN` and its doc table, ~513-591)
- Modify: `supabase/functions/__tests__/data-import_test.ts` (mirror list, ~1917-1935)
- Modify: `supabase/tests/entitlements/99_acesso_por_cliente_drift.sql` (`v_exempt_no_policy`, ~95-96)

**Interfaces - Produces:**
- `hub_push_devices(id uuid pk, session_hash text not null references hub_sessions(token_hash) on delete cascade, email text not null, token text not null unique check (length(token) between 1 and 512), platform text check in ('ios','android'), environment text check in ('sandbox','production'), app_version text check (null or length <= 32), created_at, last_seen_at, disabled_at)`; indexes on `(email) where disabled_at is null` and `(session_hash)`.
- `hub_push_prefs(email text, type text, enabled boolean not null, updated_at, primary key (email, type))` with a CHECK on `type`: the nine event types plus `'__all__'`.
- `hub_client_events(id bigint identity pk, conta_id uuid not null, cliente_id bigint not null references clientes(id) on delete cascade, type text not null check (nine types), ref_id text not null, dedupe_key text not null unique, payload jsonb not null default '{}', created_at timestamptz not null default now(), pushed_at timestamptz)`; index `(created_at) where pushed_at is null`.
- Event types, exact: `post_approval`, `post_published`, `linha_sent`, `message`, `material_request`, `briefing_question`, `agenda_event`, `agenda_reminder`, `report_ready`.
- `_hub_client_event(p_conta uuid, p_cliente bigint, p_type text, p_ref text, p_dedupe text, p_payload jsonb) returns void`: the single insert helper every writer calls (not wrapped; callers wrap).
- `hub_login_cleanup()` recreated from its latest body (`20261215000001_hub_staff_access.sql:249-268`, copy it verbatim) plus two statements: `DELETE FROM hub_client_events WHERE created_at < now() - interval '7 days'` and the prefs delete of ruling 2.

- [ ] **Step 1: Write the failing suite** `106_hub_push_schema.sql` (boilerplate from `99_hub_staff_access.sql`; `et_grant_hosted_parity(array['hub_push_devices','hub_push_prefs','hub_client_events', ...the hub login tables])`). Assertions:
  - `anon` and `authenticated` get `denied` on select/insert for the three tables; `service_role` can write.
  - Deleting a `hub_sessions` row deletes its `hub_push_devices` rows (covers logout via `hub_session_delete`, and the cleanup).
  - `hub_people_remove` of a person's last client deletes the device; removal from one client of two keeps session and device.
  - Deleting a `clientes` row deletes its events.
  - `hub_login_cleanup()` deletes an event 8 days old, keeps one 6 days old, deletes a pref whose e-mail is on no list, keeps one that is, and still applies every staff rule (re-run two assertions copied from `99_hub_staff_access.sql`: expired `staff_only` kept under 7 days; orphan rule spares `staff_only`).
  - A second `_hub_client_event` call with the same `dedupe_key` is a no-op.
- [ ] **Step 2: Run** `bash scripts/test-entitlements.sh` (needs local Supabase) → the new file FAILS on missing relations.
- [ ] **Step 3: Write the migration part** (tables, policies, grants, helper, `hub_login_cleanup`). Header comment states the deploy order from Task 7.
- [ ] **Step 4: Add the lists.** `{ table: "hub_client_events", column: "cliente_id", scopeCol: "conta_id" }` in `CLIENTE_CASCADE_CHILDREN` with its doc-table line, the mirror entry (key `scope`) in `data-import_test.ts`, and `'hub_client_events'` in the drift suite's `v_exempt_no_policy` hub group with the comment "eventos de push do app do cliente: só service role, escritos por gatilhos".
- [ ] **Step 5: Run** `supabase db reset` then `bash scripts/test-entitlements.sh` → `106_hub_push_schema`, `99_acesso_por_cliente_drift`, `99_hub_staff_access`, `99_hub_app_login`, `99_hub_client_login` PASS; `deno test supabase/functions/__tests__/data-import_test.ts` PASS (one more generated test).

### Task 2: Event triggers on tables

**Files:**
- Modify: `supabase/migrations/20261217000001_hub_push.sql` (append)
- Create: `supabase/tests/entitlements/107_hub_push_events.sql`

**Interfaces - Consumes:** `_hub_client_event` (Task 1). **Produces** outbox rows with these shapes (Tasks 4 and 6 rely on the payload keys):

| Trigger (name, on, when) | type | ref_id | dedupe_key | payload |
| --- | --- | --- | --- | --- |
| `workflow_posts_zz9_hub_event`, `AFTER UPDATE OF status`, `new.status is distinct from old.status and new.status = 'enviado_cliente'` | `post_approval` | post id | `post_approval:<id>:<now()>` | `{post_id, title}` |
| same trigger, `new.status = 'postado'` and (`new.published_at is null or new.published_at > now() - interval '24 hours'`) | `post_published` | post id | `post_published:<id>:<now()>` | `{post_id, title}` |
| `linhas_editoriais_hub_event`, `AFTER UPDATE OF rodada`, `new.rodada > old.rodada and new.status = 'enviada'` | `linha_sent` | linha id | `linha:<id>:<rodada>` | `{periodo, titulo}` |
| `mensagens_hub_event`, `AFTER INSERT`, `new.is_workspace_user` | `message` | row id | `msg:mensagens:<id>` | `{source:"mensagens"}` |
| `post_approvals_hub_event`, `AFTER INSERT`, `new.is_workspace_user` | `message` | row id | `msg:post_approvals:<id>` | `{source:"post_approvals", post_id}` |
| `post_media_note_replies_hub_event`, `AFTER INSERT`, `new.author_kind = 'team'`, and the note has `visibility = 'client'` (checked in the body) | `message` | row id | `msg:post_media_note_replies:<id>` | `{source:"post_media_note_replies", post_id}` |
| `post_material_requests_hub_event`, `AFTER INSERT OR UPDATE OF opened_at`, `new.status = 'aberto'` and (insert or `new.opened_at is distinct from old.opened_at`) | `material_request` | post id | `material:<post_id>:<opened_at>` | `{post_id, title}` |
| `hub_briefing_questions_hub_event`, `AFTER INSERT` | `briefing_question` | row id | `briefing:<id>` | `{}` |
| `analytics_reports_hub_event`, `AFTER UPDATE OF last_emailed_at`, `new.last_emailed_at is not null and new.last_emailed_at is distinct from old.last_emailed_at and new.client_id is not null`, and `auth.uid() is null` (checked in the body) | `report_ready` | report id | `report:<id>:<last_emailed_at>` | `{month: report_month}` |

Client and workspace: direct columns where the table has them (`workflow_posts.cliente_id/conta_id`, `linhas_editoriais`, `mensagens`, `hub_briefing_questions`, `analytics_reports.client_id`); through `workflow_posts` for `post_approvals` and `post_material_requests`; reply → `post_media_notes` → `workflow_posts` for replies. Timestamps in dedupe keys: `<now()>` in the two post rows means `clock_timestamp()` (a re-send in the same transaction is still a new request); the others are the column value named. All cast to text.

- [ ] **Step 1: Write the failing suite** `107_hub_push_events.sql`. One assertion block per row of the table, each checking type, `cliente_id`, `ref_id`, `dedupe_key` pattern and payload keys, plus:
  - A post INSERTED with status `enviado_cliente` or `postado` writes no event.
  - `enviado_cliente → correcao_cliente → enviado_cliente` writes two `post_approval` events, even inside one transaction (the suite runs in one; this is why the post keys use `clock_timestamp()`).
  - `postado` with `published_at` 3 days old writes nothing.
  - A client-authored `mensagens` row, a client `post_approvals` row, a reply with `author_kind = 'client'`, and a team reply on an `internal` note write nothing.
  - `linha_editorial_recolher` then `linha_editorial_enviar` writes a second `linha_sent` with the new `rodada`.
  - A material request reopened from `cancelado` and one reopened from `concluido` each write a new event; an items-only save writes none.
  - `report_ready`: an update as `service_role` writes the event; a second stamp writes another; the same update as an `authenticated` owner (jwt claims with `sub`) writes none; a report with `client_id` null writes none.
  - **Best effort (Review Focus 4):** make the helper fail (insert a post whose event would violate a constraint, e.g. `alter table hub_client_events add constraint t check (type <> 'post_approval') not valid` inside the test transaction; `NOT VALID` because earlier blocks may have left such rows) and assert the post's status update still succeeds.
- [ ] **Step 2: Run the suite** → FAIL (no events).
- [ ] **Step 3: Write the nine trigger functions and triggers.** One function per table. Do not touch `record_post_status_event` or any existing trigger.
- [ ] **Step 4: Run** `supabase db reset && bash scripts/test-entitlements.sh` → all PASS, including `99_post_material_requests`, `99_linha_editorial_rpcs`, `99_post_media_notes`, `60`-`62` post-status suites.

### Task 3: Agenda events and the reminder insert

**Files:**
- Modify: `supabase/migrations/20261217000001_hub_push.sql` (append)
- Create: `supabase/tests/entitlements/108_hub_push_agenda.sql`

**Interfaces - Produces:**
- `agenda_cliente_enfileirar(uuid, bigint, bigint, text, jsonb, jsonb, bigint)` recreated with `CREATE OR REPLACE` from its latest body (`20261008000002_agenda_convidados.sql:362-473`, **copy verbatim**, same signature and grants) plus one wrapped block for the **client branch only** (`p_convidado is null`), placed **immediately after the `agenda.remarcacao` GUC block that computes `v_tipo` (source ~402-408) and before the first read of `agenda_emails_cliente`**. Not at the end: the merge path below may leave the function early, and the only return above this point is the empty-input guard (no occurrences, no event). The block: event `agenda_event`, `ref_id` = `p_evento`, `dedupe_key` = `agenda:<p_evento>:<clock_timestamp()>`, payload `{tipo, ocorrencia_id, titulo, inicio}` where `tipo` is the effective type after the function's own `alteracao → remarcacao_aceita` rewrite, and `ocorrencia_id`/`titulo`/`inicio` come from the earliest entry (by `inicio`) of `p_ocorrencias`. The block runs whether the e-mail queue row was inserted or merged. The guest branch writes nothing.
- `hub_push_enqueue_agenda_reminders(p_now timestamptz default now()) returns integer` (rows inserted): candidates are `agenda_ocorrencias o join agenda_eventos e` with `e.cliente_id is not null and e.compartilhado_cliente and not e.privado and not o.cancelada and t > p_now + interval '23 hours' and t <= p_now + interval '24 hours'`, where `t` is `o.inicio`, or `o.inicio + interval '9 hours'` when `e.dia_inteiro` (ruling 11). Event `agenda_reminder`, `ref_id` = occurrence id, `dedupe_key` = `agenda_reminder:<ocorrencia_id>:<inicio>`, payload `{ocorrencia_id, titulo, inicio, tz, dia_inteiro}` with `titulo` = `coalesce(o.titulo, e.titulo)`. It never reads or writes `agenda_respostas_cliente.lembrado_inicio`.

- [ ] **Step 1: Write the failing suite** `108_hub_push_agenda.sql` (event setup copied from `99_agenda_hub.sql`):
  - Sharing an event with a client writes one `agenda_event` with `tipo = 'convite'` and the earliest occurrence id; an edit writes `alteracao`; a cancel writes `cancelamento`; an accepted reschedule writes `remarcacao_aceita`.
  - A guest-only enqueue (`p_convidado`) writes nothing.
  - Two edits inside the e-mail queue's 60-second merge still write two events (collapse is the cron's job).
  - The e-mail queue behaves as before: re-run the merge assertion from `99_agenda_hub.sql` unchanged.
  - Reminders with `p_now` fixed: an occurrence at +23h30 is inserted once and a second call returns 0; +22h59 and +24h01 are not; cancelled, `privado`, not shared and client-less are not; moving the occurrence's `inicio` to another +23h30 instant and calling again inserts a second row; an answered occurrence is still inserted; `lembrado_inicio` is unchanged afterwards; an all-day occurrence whose `inicio` is +14h30 (so `inicio + 9h` is +23h30) is inserted, and an all-day one whose `inicio` is +23h30 is not (**Review Focus 7**).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement both functions.** Diff the recreated `agenda_cliente_enfileirar` against the source body and confirm the only change is the appended block.
- [ ] **Step 4: Run** `supabase db reset && bash scripts/test-entitlements.sh` → PASS, including every `99_agenda_*` suite.

### Task 4: The claim RPC

**Files:**
- Modify: `supabase/migrations/20261217000001_hub_push.sql` (append)
- Create: `supabase/tests/entitlements/109_hub_push_claim.sql`

**Interfaces - Consumes:** Tasks 1 to 3 tables and payload keys. **Produces:**

`claim_hub_client_pushes(p_after timestamptz, p_limit int) returns table (event_id bigint, conta_id uuid, cliente_id bigint, client_name text, type text, ref_id text, payload jsonb, created_at timestamptz, device_token text, environment text)` - one row per (event, device).

Rules, in this order:
1. **Claim set:** `pushed_at is null and created_at >= p_after and created_at <= now() - interval '30 seconds'` (`'90 seconds'` when `type = 'agenda_event'`), oldest first, `limit p_limit`, `FOR UPDATE SKIP LOCKED`; stamp `pushed_at = now()` on all of them.
2. **Gates** (a failing event stays stamped and returns no row): `clientes.status = 'ativo'`; `workspaces.hub_enabled`; an active `client_hub_tokens` row for the client; `not hub_workspace_paused(conta_id)`; `effective_plan_feature(conta_id, 'feature_hub_portal')`; and the per-type flag: `message` → `feature_mensagens`; `agenda_event`, `agenda_reminder` → `feature_agenda`; `linha_sent` → `feature_linha_editorial`; `report_ready` → `feature_analytics_reports`. "Active token" means a `client_hub_tokens` row with `is_active` and `expires_at > now()` (or null), as `hub_app_hubs` reads it (`20261215000001_hub_staff_access.sql:324-415`). The other types have no extra flag.
3. **Post visibility for `message`:** when `payload ? 'post_id'`, the post must have a status in `('enviado_cliente','aprovado_cliente','correcao_cliente','agendado','postado','falha_publicacao')` or a `post_status_events` row with `to_status = 'enviado_cliente'` (the rule in `hub-posts/em-producao.ts`). A deleted post fails the gate.
4. **Still current (ruling 10):** `post_approval` → post status is `enviado_cliente`; `material_request` → `post_material_requests.status = 'aberto'` for that post; `linha_sent` → `linhas_editoriais.status = 'enviada'`.
5. **Recipients:** `hub_client_people p` of the event's client → `hub_push_devices d` with `d.email = p.email and d.disabled_at is null and d.platform = 'ios'` → joined to `hub_sessions s` on `d.session_hash` with `not s.staff_only and s.expires_at > now()` → minus any `hub_push_prefs` row with `enabled = false and type in (event type, '__all__')` for that e-mail.

- [ ] **Step 1: Write the failing suite** `109_hub_push_claim.sql`. Fixtures: two clients in one workspace, a person on both, a second person on A only, devices and sessions inserted directly; events inserted with a back-dated `created_at`. Assertions:
  - Settle: an event 10 s old is not claimed; 31 s is; an `agenda_event` 60 s old is not; 91 s is.
  - Window: with `p_after = now() - interval '15 minutes'` an event 16 minutes old is never claimed and stays unstamped (**Review Focus 6**).
  - A claimed event is stamped; a second call returns nothing.
  - Recipients: the person on A and B gets A's and B's events; the A-only person gets only A's. After `hub_people_remove` from A (still on B) that person gets B's events and none of A's, and the device row still exists.
  - Opt-outs: a `false` row for the type drops that person; `__all__` drops everything for them; `enabled = true` rows change nothing.
  - Disabled device, android device, expired session and `staff_only` session return no row.
  - Each gate, one at a time, returns no row and leaves the event stamped: client `pausado`; `hub_enabled = false`; no active token; paused workspace (`hub_workspace_paused`, set up as `99_hub_app_login.sql` does); `feature_hub_portal` off; `feature_mensagens` off for `message` (and a `post_approval` in the same call still returns); `feature_agenda` off; `feature_linha_editorial` off; reports flag off.
  - Visibility: a `message` with `post_id` of a `rascunho` post never sent returns nothing; the same after an `enviado_cliente` row exists in `post_status_events` returns; a `message` without `post_id` returns.
  - Still current: a `post_approval` whose post is back in `rascunho` returns nothing (**Review Focus 5**); a `material_request` whose request is `cancelado` returns nothing; a `linha_sent` whose linha was recolhida returns nothing; a deleted post returns nothing.
  - An event with no recipient is stamped and returns no row.
  - `authenticated` and `anon` cannot execute the function.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** as a CTE (`claimed` update-returning, then the gated recipient join), following `20261120000001_push_acesso_por_cliente.sql`.
- [ ] **Step 4: Run** `bash scripts/test-entitlements.sh` → PASS.

### Task 5: Device and preference RPCs and the `hub-auth` actions

**Files:**
- Modify: `supabase/migrations/20261217000001_hub_push.sql` (append)
- Create: `supabase/tests/entitlements/110_hub_push_devices.sql`
- Create: `supabase/functions/hub-auth/push-actions.ts`
- Modify: `supabase/functions/hub-auth/app-actions.ts` (`APP_ACTIONS`, dispatch)
- Modify: `supabase/functions/__tests__/hub-auth_test.ts`

**Interfaces - Produces (SQL, all take the session hash; session = `hub_sessions` row with `expires_at > now()`):**
- `hub_push_register_device(p_session_hash text, p_token text, p_platform text, p_environment text, p_app_version text) returns text` → `'ok' | 'no_session' | 'staff'`. Upsert `ON CONFLICT (token)`: sets `session_hash`, `email` (from the session), platform, environment, app_version, `last_seen_at = now()`, `disabled_at = null`.
- `hub_push_unregister_device(p_session_hash text, p_token text) returns void`: deletes the row only when it belongs to that session.
- `hub_push_prefs_get(p_session_hash text) returns jsonb`: `null` without a session; otherwise `{"prefs": {"<type>": <bool>, ...}}` with override rows only.
- `hub_push_pref_set(p_session_hash text, p_type text, p_enabled boolean) returns text` → `'ok' | 'no_session' | 'staff' | 'bad_type'`. Upsert on `(email, type)`.

**Produces (HTTP, `POST hub-auth`, header `x-hub-session`):**

| action | body | 200 | other |
| --- | --- | --- | --- |
| `register_device` | `token` (1..512), `platform` (`ios`\|`android`), `environment` (`sandbox`\|`production`), `app_version` (optional, ≤ 32) | `{ok:true}` | 400 bad input; `no_session` → `hubAccessDenied("login_required")`; `staff` → `hubAccessDenied("staff_read_only")` |
| `unregister_device` | `token` | `{ok:true}` (also when the token is not that session's) | 400 bad input; missing header → `login_required` |
| `get_push_prefs` | none | `{ok:true, prefs:{...}}` | `login_required` |
| `set_push_pref` | `type`, `enabled` (boolean) | `{ok:true}` | 400 for `bad_type` or non-boolean; `login_required`; `staff_read_only` |

Rate limits (`deps.rateLimit`, 429 when hit): `hub-app-device:ip:<ip>` 30 per 600 s for the two device actions; `hub-app-prefs:ip:<ip>` 60 per 600 s for the two prefs actions. Missing or over-long (`MAX_SESSION_LENGTH`) session header → `denied()` exactly as `hubs()` does. With `HUB_APP_LOGIN` off the four actions fall into the existing "anything else" branch: `login_required`, no RPC, no debit. RPC error → 500 `{error: text.internal}`, log the code only.

- [ ] **Step 1: Write the failing psql suite** `110_hub_push_devices.sql`: register inserts with the session's e-mail; registering the same token from another person's session moves `session_hash` and `email` and the first person's e-mail no longer matches the row (**Review Focus 3**); re-register clears `disabled_at`; `staff_only` session → `'staff'` and no row; expired or unknown session → `'no_session'`; unregister from another session leaves the row; prefs set/get round trip, `'bad_type'` for an unknown type, `'__all__'` accepted, `'staff'` for a staff session; none executable by `authenticated`.
- [ ] **Step 2: Write the failing Deno tests** in `hub-auth_test.ts` (add `pushRegister`, `pushUnregister`, `prefsGet`, `prefSet` overrides to `makeDb`): each action calls its RPC with `sha256Hex(SESSION)` and the validated fields; the response table above, row by row; bad `platform`, empty token, 513-char token, 33-char `app_version`, non-boolean `enabled` → 400 with no RPC call; the two rate keys and their numbers appear in `limits[]`; switch off → 401 `login_required` with no RPC and no `hub-badsession` debit for all four; `staff` → 403 with `code: "staff_read_only"`; no response body ever contains the token or the session.
- [ ] **Step 3: Run both** → FAIL.
- [ ] **Step 4: Implement** the four RPCs, then `push-actions.ts` exporting `handlePushAction(action, ctx: AppCtx): Promise<Response>`; add the four names to `APP_ACTIONS` and route them from `handleAppAction` after the switch check.
- [ ] **Step 5: Run** `bash scripts/test-entitlements.sh`; `deno test supabase/functions/__tests__/hub-auth_test.ts supabase/functions/__tests__/hub-access-structural_test.ts`; `npm run check:functions` → PASS.

### Task 6: `hub-push-cron`

**Files:**
- Create: `supabase/functions/hub-push-cron/index.ts`, `supabase/functions/hub-push-cron/handler.ts`
- Create: `supabase/functions/_shared/i18n/catalogs/hub-push.ts` (export `hubPushText`)
- Create: `supabase/functions/__tests__/hub-push-cron_test.ts`
- Modify: `supabase/functions/__tests__/edge-i18n-catalogs_test.ts` (`CATALOGS` entry `{ name: "hub-push", get: hubPushText }`)
- Modify: `supabase/functions/__tests__/hub-access-structural_test.ts` (ruling 1)
- Modify: `supabase/config.toml` (`[functions.hub-push-cron]` / `verify_jwt = false`)

**Interfaces - Consumes:** `claim_hub_client_pushes`, `hub_push_enqueue_agenda_reminders`, `createApnsClient`, `workspaceLang`, `reportCronFailure`. **Produces:**
- `runHubPushCron(deps: HubPushCronDeps): Promise<{ reminders, claimed, devices, sent, failed, disabled, released, skipped }>` and `createHubPushCronHandler({ cronSecret, run, timingSafeEqual })`, same shapes and constants as the staff handler (`WINDOW_MS` 15 min, `CLAIM_BATCH_SIZE` 200, `SEND_DEADLINE_MS` 40 000, `BODY_MAX` 180).
- `buildHubPushes(rows: ClaimedRow[], lang: (contaId) => Lang): HubPush[]` (pure, exported, tested directly), where `HubPush = { token, environment, eventIds: number[], message: ApnsMessage }`.
- `index.ts`: `CRON_SECRET` required; APNs config from `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` and **`APNS_HUB_BUNDLE_ID`**; without all four `send` is `null`.

One run: (1) no `send` → return `skipped: true` having called nothing; (2) `hub_push_enqueue_agenda_reminders` (an error is logged and reported, the run continues); (3) claim; (4) `buildHubPushes`; (5) send per device with the deadline; past it, release the events no device was reached for (`update hub_client_events set pushed_at = null where id in (...)`); (6) `unregistered` results set `disabled_at` on those tokens; other failures count, are reported through `report`, and are not retried.

`buildHubPushes` rules:
- Group by `(device_token, cliente_id, type)`. Within a group, events with the same `ref_id` count once (keep the latest) - **Review Focus 1**.
- `agenda_event` first reduces per `ref_id`: keep the latest by `created_at`; drop the event entirely when the group for that `ref_id` contains a `convite` and its latest is `cancelamento`.
- One item → specific body and path; two or more → count body and list path. No badge. `alert.title` = `client_name`; `threadId` = `"cliente-<cliente_id>"`; `data` = `{ cliente_id, path, event_id }` with `event_id` of the latest item.
- A missing or blank title uses the type's generic body.

Bodies (pt, verbatim; en left to the builder, same keys) and paths:

| type | one | many | path one / many |
| --- | --- | --- | --- |
| `post_approval` | `Novo post para aprovar: <título>` (generic: `Novo post para aprovar`) | `<n> posts aguardando sua aprovação` | `aprovacoes/<post_id>` / `aprovacoes` |
| `post_published` | `Post publicado: <título>` (`Post publicado`) | `<n> posts publicados` | `postagens/<post_id>` / `postagens` |
| `linha_sent` | `Sua linha editorial está pronta para revisão` | same | `aprovacoes?aba=linha` |
| `message` | `Nova mensagem da sua agência` | `<n> novas mensagens da sua agência` | `postagens/<post_id>` when the payload has one, else `mensagens` / `mensagens` |
| `material_request` | `Precisamos de material para o post: <título>` (`Precisamos de material para um post`) | `<n> posts aguardando material` | `aprovacoes?aba=material&pedido=<post_id>` / `aprovacoes?aba=material` |
| `briefing_question` | `Novas perguntas no seu briefing` | same | `briefing` |
| `agenda_event` | by `tipo`: `Novo compromisso: <t>`, `Compromisso alterado: <t>`, `Compromisso cancelado: <t>`, `Remarcação aceita: <t>`, `Remarcação recusada: <t>` | `<n> atualizações na sua agenda` | `agenda?ocorrencia=<ocorrencia_id>` / `agenda` |
| `agenda_reminder` | `Amanhã: <título>` | `<n> compromissos amanhã` | `agenda?ocorrencia=<ocorrencia_id>` / `agenda` |
| `report_ready` | `Seu relatório está disponível` | `<n> relatórios disponíveis` | `relatorios/<month>` / `relatorios` |

- [ ] **Step 1: Write the failing tests** `hub-push-cron_test.ts` (fake db and deps as in `notification-push-cron_test.ts`):
  - No APNs → `skipped`, zero rpc calls.
  - The claim is called with `p_after = now - 15 min`, `p_limit = 200`, after the reminders RPC; a reminders error does not stop the claim.
  - One `post_approval` → body `Novo post para aprovar: Reels de terça`, path `aprovacoes/42`, title = client name.
  - Twelve `post_approval` rows for one device and client → exactly one send, body `12 posts aguardando sua aprovação`, path `aprovacoes` (spec: "a burst of N status changes produces one push per device").
  - Two events with the same `ref_id` → one send with the specific body (**Review Focus 1**).
  - One device, two clients, one event each → two sends with two titles (**Review Focus 2**).
  - Two devices of one person → each gets the push.
  - `agenda_event`: three `alteracao` of one event → one send `Compromisso alterado: ...`; `convite` then `cancelamento` of one event → no send; `alteracao` then `cancelamento` (no convite in the run) → `Compromisso cancelado: ...`.
  - `message` with and without `post_id` → the two paths.
  - Language: a workspace resolving `en` gets the en body.
  - **Payload:** for every type, `JSON.stringify(buildApnsPayload(message))` contains none of: the fixture's Hub token, workspace slug, session, device token, e-mail; and `data` has exactly the keys `cliente_id`, `path`, `event_id`.
  - Every `path` matches `/^[a-z]+(\/[A-Za-z0-9_-]+)?(\?[a-z]+=[A-Za-z0-9_-]+(&[a-z]+=[A-Za-z0-9_-]+)*)?$/` (relative, no scheme, no leading slash).
  - Body longer than 180 is clamped.
  - `unregistered` → token disabled, not counted as failed; other failures → `report` called, not retried.
  - Soft deadline (injected `nowMs`) → unreached events released.
  - Auth wrapper: wrong or missing `x-cron-secret` → 401.
- [ ] **Step 2: Run** `deno test supabase/functions/__tests__/hub-push-cron_test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** the catalog, `handler.ts`, `index.ts` (copy the staff `index.ts` wiring: bounded fetch, `reportCronFailure`, generic 500).
- [ ] **Step 4: Update the structural test and `config.toml`** per ruling 1.
- [ ] **Step 5: Run** `npm run check:functions && npm run test:functions` → PASS (structural, config-audit, i18n parity included).

### Task 7: Schedule, docs and gates

**Files:**
- Create: `supabase/migrations/20261217000002_schedule_hub_push_cron.sql`
- Modify: `CLAUDE.md` (env var `APNS_HUB_BUNDLE_ID`; `hub-push-cron` in the `--no-verify-jwt` gotcha list; one new gotcha bullet after the staff S2 bullet)
- Modify: `docs/superpowers/specs/2026-11-27-hub-client-app-design.md` (append "## As built: PR 2" with the thirteen rulings)

- [ ] **Step 1: Write the schedule migration**: a copy of `20261015000002_schedule_notification_push_cron.sql` with job name and URL path `hub-push-cron`, `* * * * *`, the idempotent unschedule block, and the header "apply only after the function is deployed; rollback: `select cron.unschedule('hub-push-cron');`".
- [ ] **Step 2: Write the `CLAUDE.md` entries.** The bullet states, in Portuguese and without em dashes: tables service-role only; events only by trigger or `agenda_cliente_enfileirar`, always best effort; a new event type needs the CHECKs on `hub_client_events.type` and `hub_push_prefs.type`, a gate line in the claim and a catalog entry; recipients resolved at claim time; staff sessions never register nor receive; payload never carries token, slug or session; recreating `hub_login_cleanup` or `agenda_cliente_enfileirar` later must keep this PR's additions; without the four APNs secrets the cron answers `skipped`. **Deploy order:** migration `20261217000001` → `hub-push-cron` and `hub-auth` (both `--no-verify-jwt`) and `data-import` → migration `20261217000002` → merge. `APNS_HUB_BUNDLE_ID` can wait for the app. Functions before the migration: the four new actions answer 500, everything else is unchanged. The migration creates triggers on nine busy tables, so `db push` can hit the 5 s `lock_timeout` under a concurrent write: run it again. **Rollback:** `select cron.unschedule('hub-push-cron');`, then the functions; the migration can stay (triggers are best effort and the outbox empties itself in 7 days).
- [ ] **Step 3: Run the full gates:** `npm run lint`, `npm run format:check`, the five `tsc` commands, `npm run test`, `npm run check:functions`, `npm run test:functions`, `bash scripts/test-entitlements.sh` (local Supabase), and the migration-version check (`ls supabase/migrations | cut -d_ -f1 | sort | uniq -d` prints nothing). Expected: all green.

---

## Not in this PR

The app's permission sheet, re-sync on start, tap handling and logout order (spec section 8) are PR 3 and PR 10. FCM/Android sending, a badge, pushes for agency comments on a linha editorial and for block reports are out of v1 by the spec.

## After the plan runs (owner steps, not for implementers)

Staging: apply `20261217000001` through the disposable linked checkout, deploy the three functions, apply `…02`, then check with SQL: flip a post to `enviado_cliente`, wait 30 s, confirm the event is stamped and the cron answers `skipped` (no APNs secrets on staging). Prod deploys need the owner.

## As built

The final review changed a few things after this plan was written: the claim returns one row per event with a `devices` array (not one row per device), the post trigger also listens to `custom_status_id`, and `message` events collapse on `source:ref_id`. The full list is in the spec, section "As built: PR 2 (push backend)".

Owner decision after the build (2026-11-30): `post_published` fires only for a real publication. The trigger also requires `app.event_source` (set by `record_post_status_change`), so the table row above and the "postado" test notes are superseded: a manual mark writes no event.
