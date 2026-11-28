# Mesaas Hub app, PR 1: login backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a Hub client log in with only an email and a code (no link), list the Hubs that email can open, and have the server require a person on every request the app makes.

**Architecture:** Three new actions on the existing `hub-auth` edge function, backed by new service-role SQL (a codes table with no client, issue/verify/list RPCs, and the lazy "client's own email" claim). `resolveHubAccess` gains an `x-hub-app: 1` gate. The CRM "Quem pode entrar" section shows auto-added people. No app UI in this PR.

**Tech Stack:** Postgres (Supabase migrations, plpgsql, psql entitlement suites), Deno edge functions (`deno test`), React + Vitest (CRM).

**Spec:** `docs/superpowers/specs/2026-11-27-hub-client-app-design.md`, section 1 ("Login without a link", "The client's own email"), the `x-hub-app` bullet of section 3, and "Delivery order" item 1. This is plan 1 of 11 (one per PR in "Delivery order"); the others are written when their PR starts.

## Global Constraints

- Tables are service role only: `ENABLE ROW LEVEL SECURITY`, one `FOR ALL TO service_role` policy, `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (name the roles; `FROM PUBLIC` alone is not enough).
- Every new function: `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE ... TO service_role`. Only `hub_people_list` stays granted to `authenticated`.
- Emails are compared as `lower(btrim(email))`; valid means `char_length <= 254` and `~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'` (the regex `hub_people_add` uses).
- Codes: 10 minutes, 5 attempts per code, hash = `sha256(salt || ':' || code)` hex with a 16-byte salt, a new code retires the old one. Daily cap: 20 attempts per email per 24 hours, counted in `hub_app_login_codes`, answered exactly like a wrong code.
- Session: a normal `hub_sessions` row, `now() + interval '90 days'`.
- Enumeration safety: `app_request_code` answers the same bytes (`{"ok":true}`, 200) for listed, unlisted, capped, malformed and failed cases; issue and send run inside `deps.defer`.
- Logs never carry a code, a session token or its hash; log a fixed message plus the Postgres error code (`errorCode()` in `handler.ts`).
- CORS only through `buildCorsHeaders(req)`. Edge errors to the client are generic.
- User-facing copy: pt-BR and en, no em dashes. The email says "Mesaas Hub", never an agency name.
- Migration version prefix must be unique and above main's tail at PR-open time (today `20261213000001`); this plan uses `20261214000001`. Re-check before `gh pr create`.
- Deploy before merge: migration, then `hub-auth` plus all 18 `hub-*` functions (`--no-verify-jwt`), then `resend-webhook` and `platform-admin`. Before any `--linked` command, confirm `supabase/.temp/project-ref`. Prod deploys are run by the owner.
- Commit only when the owner asks; steps that say "Commit" stage the listed files and wait if that has not been granted.
- The migration must be re-runnable with `psql -f` on a database that already ran an earlier version of it (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS` before `CREATE POLICY`): Tasks 2 to 4 append to it.

## Review Focus

1. **A client's email field holding two addresses or free text** (`"a@x.com; b@x.com"`, `"ligar antes"`): must never be claimed or receive a code. Pinned in Task 2.
2. **The same email on clients of two different agencies, one of them paused or with the Hub off**: login works, the paused one lists as `paused` with a token, the dead one as `unavailable` with no token, and neither blocks the other. Pinned in Task 3.
3. **An agency removes the auto-added person while that person holds a session**: next `app_hubs` must not add them back and must answer `{ hubs: [] }` (not 401) until cleanup drops the session. Pinned in Tasks 2 and 3.
4. **A web Hub tab with "Exigir login" off sending no `x-hub-app`**: unchanged behaviour, `person: null`, no 401. A request with `x-hub-app: 0`, `true` or empty is not app mode. Pinned in Task 5.
5. **A capped email requesting a new code**: no row written, no email sent, same answer; and a verify with the right code while capped answers `{ ok: false }`. Pinned in Tasks 1 and 4.

---

### Task 1: Codes table and code RPCs

**Files:**
- Create: `supabase/migrations/20261214000001_hub_app_login.sql` (this task writes its first part; Tasks 2 and 3 append)
- Create: `supabase/tests/entitlements/99_hub_app_login.sql`

**Interfaces:**
- Produces:
  - table `public.hub_app_login_codes (id uuid pk, email text not null, code_hash text not null, salt text not null, expires_at timestamptz not null, attempts int not null default 0, used_at timestamptz, created_at timestamptz not null default now())`, index `(email, created_at DESC)`
  - `public._hub_app_email_listed(p_email text) RETURNS boolean` — true when a `hub_client_people` row with that email exists whose client has `clientes.status = 'ativo'` and whose workspace has `hub_enabled` and `effective_plan_feature(conta_id, 'feature_hub_portal')`
  - `public._hub_app_login_capped(p_email text) RETURNS boolean`
  - `public.hub_app_login_issue(p_email text, p_code text) RETURNS boolean`
  - `public.hub_app_login_verify(p_email text, p_code text, p_session_hash text) RETURNS jsonb` — `{"ok": true}` or `{"ok": false}`, never raises for a wrong code
  - `hub_login_cleanup()` also deletes `hub_app_login_codes` rows with `expires_at < now() - interval '1 day'`

In this task eligibility is `_hub_app_email_listed` only. Task 2 widens it.

- [ ] **Step 1: Write the failing suite** in `99_hub_app_login.sql`, following the setup style of `99_hub_client_login.sql` (two workspaces, clients, people). Assertions, each a `DO` block that raises on failure:

```sql
-- listed email gets a code; unlisted does not; no row for unlisted
ASSERT hub_app_login_issue('ana@x.com', '111111') = true;
ASSERT hub_app_login_issue('nobody@x.com', '111111') = false;
ASSERT (SELECT count(*) FROM hub_app_login_codes WHERE email = 'nobody@x.com') = 0;
-- normalisation
ASSERT hub_app_login_issue('  ANA@X.com ', '222222') = true;
-- a new code retires the old one
ASSERT (SELECT count(*) FROM hub_app_login_codes WHERE email = 'ana@x.com' AND used_at IS NULL) = 1;
-- wrong code: ok false and attempts + 1; right code: ok true, session row, last_login_at set on every people row of that email
ASSERT (hub_app_login_verify('ana@x.com', '000000', repeat('a', 64)) ->> 'ok') = 'false';
ASSERT (hub_app_login_verify('ana@x.com', '222222', repeat('a', 64)) ->> 'ok') = 'true';
ASSERT EXISTS (SELECT 1 FROM hub_sessions WHERE token_hash = repeat('a', 64) AND email = 'ana@x.com'
               AND expires_at > now() + interval '89 days');
-- a used code cannot be reused
ASSERT (hub_app_login_verify('ana@x.com', '222222', repeat('b', 64)) ->> 'ok') = 'false';
-- 5 wrong attempts on one code lock that code even for the right value
-- daily cap: after 20 attempts in 24h, issue returns false, writes nothing, and verify with the right code is false
-- inactive client / hub_enabled false / feature off: not listed
-- anon and authenticated cannot execute or select (has_function_privilege / has_table_privilege = false)
-- hub_login_cleanup() removes an app code expired 2 days ago and keeps a fresh one
```

Write the commented lines as real assertions in the same style.

- [ ] **Step 2: Run it and see it fail**

Run: `bash scripts/test-entitlements.sh` (needs the local Supabase; see memory note on colima). Expected: failure on `function hub_app_login_issue(...) does not exist`.

- [ ] **Step 3: Write the migration's first part.** Mirror `hub_login_issue` / `hub_login_verify` / `_hub_login_capped` from `20261211000001_hub_login_hardening.sql` with the client removed: the row lock in verify is on the newest unused, unexpired code for the email; the cap is read under that lock; after a hash match, re-check `_hub_app_email_listed` before inserting the session; then `UPDATE hub_client_people SET last_login_at = now() WHERE email = v_email`. Recreate `hub_login_cleanup()` with the extra delete, keeping its three existing statements.

- [ ] **Step 4: Run the suite.** Expected: `99_hub_app_login.sql` passes; `99_hub_client_login.sql` still passes.

- [ ] **Step 5: Commit** `supabase/migrations/20261214000001_hub_app_login.sql supabase/tests/entitlements/99_hub_app_login.sql` — `feat(hub): códigos de login do app sem link`.

---

### Task 2: The client's own email (claim)

**Files:**
- Modify: `supabase/migrations/20261214000001_hub_app_login.sql` (append)
- Modify: `supabase/tests/entitlements/99_hub_app_login.sql`

**Interfaces:**
- Consumes: Task 1's functions.
- Produces:
  - `hub_client_people.auto_added boolean NOT NULL DEFAULT false`
  - `hub_client_settings.auto_added_email text`
  - index `clientes_email_norm_idx ON clientes (lower(btrim(email))) WHERE email IS NOT NULL`
  - `public._hub_app_claimable(p_email text) RETURNS TABLE (cliente_id bigint, conta_id uuid)` — clients where: `status = 'ativo'`; workspace `hub_enabled` and `feature_hub_portal`; no `hub_client_people` row; `lower(btrim(clientes.email)) = p_email` and it is valid by the Global Constraints rule; and `hub_client_settings.auto_added_email IS DISTINCT FROM p_email`
  - `public._hub_app_email_eligible(p_email text) RETURNS boolean` = `_hub_app_email_listed(p_email) OR EXISTS (SELECT 1 FROM _hub_app_claimable(p_email))`
  - `public.hub_app_claim_client_email(p_email text) RETURNS integer` — rows added
  - `hub_app_login_issue` and the re-check inside `hub_app_login_verify` now use `_hub_app_email_eligible`; `hub_app_login_verify` calls `hub_app_claim_client_email` after the hash matches and **before** inserting the session
  - `hub_people_list` returns, per person, `'auto_added'`, and at the top level `'claimable_email'` (the client's normalised email when this client would qualify for that address today, else `null`)

- [ ] **Step 1: Add failing assertions**

```sql
-- empty list + client email: eligible before any row exists
ASSERT hub_app_login_issue('clinica@c.com', '333333') = true;
ASSERT (SELECT count(*) FROM hub_client_people WHERE email = 'clinica@c.com') = 0;  -- issue adds nothing
ASSERT (hub_app_login_verify('clinica@c.com', '333333', repeat('c', 64)) ->> 'ok') = 'true';
-- one person, auto_added, nome = clientes.nome cut to 80, created_by null
ASSERT (SELECT count(*) FROM hub_client_people WHERE email = 'clinica@c.com' AND auto_added AND created_by IS NULL) = 1;
ASSERT (SELECT auto_added_email FROM hub_client_settings WHERE cliente_id = :c) = 'clinica@c.com';
ASSERT (SELECT require_login FROM hub_client_settings WHERE cliente_id = :c) = false;
ASSERT EXISTS (SELECT 1 FROM audit_log WHERE action = 'hub_people.auto_add' AND actor_user_id IS NULL
               AND metadata ->> 'email' = 'clinica@c.com');
-- calling the claim again adds nothing
ASSERT hub_app_claim_client_email('clinica@c.com') = 0;
-- removal sticks: delete the person, claim again -> 0, and the address is no longer eligible
-- changed clientes.email qualifies once for the new address
-- a client with any person on its list is never touched
-- a settings row that already has require_login = true and no people cannot exist (no_people guard), but an
--   existing settings row with require_login = false keeps its updated_by and updated_at semantics: the marker
--   upsert sets only auto_added_email
-- "a@x.com; b@x.com", "ligar antes", '' and NULL never qualify
-- a 120-character clientes.nome is stored cut to 80
-- hub_people_list (as an authenticated member with configuracoes:editar) returns auto_added per person and
--   claimable_email = the address before the claim, null after it, null when the field is invalid
```

- [ ] **Step 2: Run, expect failure** on `column "auto_added" does not exist`.

- [ ] **Step 3: Implement.** `hub_app_claim_client_email` loops over `_hub_app_claimable(v_email)` ordered by `cliente_id` (a stable lock order); per client: `pg_advisory_xact_lock(hashtextextended('hub_people:' || cliente_id::text, 0))`, re-run the qualifying check for that one client under the lock, insert the person, upsert the marker with `INSERT ... ON CONFLICT (cliente_id) DO UPDATE SET auto_added_email = EXCLUDED.auto_added_email`, insert `audit_log` (`action 'hub_people.auto_add'`, `resource_type 'hub_client_people'`, `metadata {cliente_id, email}`). `hub_people_list` is recreated with the same guard and grants.

- [ ] **Step 4: Run the suite; add the concurrency check.** In a second psql session hold `pg_advisory_xact_lock` for the client, start the claim in the first, release, and assert one row. If the harness cannot run two sessions, assert instead that a second call inside the same transaction after the first returns 0 and note the limitation in the PR body. Expected: pass.

- [ ] **Step 5: Run the acesso-por-cliente drift suite** (`99_acesso_por_cliente_drift.sql`, part of the same script). Expected: pass; the new table has no `cliente_id`.

- [ ] **Step 6: Commit** — `feat(hub): e-mail do cliente entra no app quando a lista está vazia`.

---

### Task 3: `hub_app_hubs`

**Files:**
- Modify: `supabase/migrations/20261214000001_hub_app_login.sql` (append)
- Modify: `supabase/tests/entitlements/99_hub_app_login.sql`

**Interfaces:**
- Produces: `public.hub_app_hubs(p_session_hash text) RETURNS jsonb`
  - `NULL` when no `hub_sessions` row matches with `expires_at > now()`
  - otherwise `{"person_email": text, "hubs": [ {"cliente_id": bigint, "client_name": text, "workspace_name": text, "workspace_slug": text, "token": text | absent, "brand_color": text | null, "logo_url": text | null, "state": "open" | "paused" | "unavailable"} ]}` ordered by `workspace_name, client_name, cliente_id`
  - side effects, in order: `hub_app_claim_client_email(email)`, then `hub_session_touch(p_session_hash)`
  - `state`: `unavailable` when the client is not `ativo`, or the workspace has `hub_enabled = false` or no `feature_hub_portal`, or no `client_hub_tokens` row with `is_active` and `expires_at > now()`; else `paused` when `hub_workspace_paused(conta_id)` is true; else `open`. `token` only for `open` and `paused`: the newest valid token (`ORDER BY created_at DESC`; confirm the column name in `client_hub_tokens`, fall back to `expires_at DESC`).

- [ ] **Step 1: Add failing assertions**

```sql
ASSERT hub_app_hubs(repeat('f', 64)) IS NULL;                       -- unknown session
-- expired session -> NULL
-- ana on client A (open) and client B in another workspace: 2 entries, each with its own workspace_slug and token
-- client B's workspace paused -> state 'paused', token present
-- client B token deactivated -> state 'unavailable', key "token" absent (NOT (entry ? 'token'))
-- client B status not 'ativo' -> 'unavailable'
-- two valid tokens on client A -> the newer one
-- person removed from A but kept on B -> only B listed
-- auto-added person removed, session still alive -> {"hubs": []}, not NULL, and no person re-added
-- a client created after login whose list is empty and whose email matches -> appears after one call (claim ran)
-- last_used_at / expires_at move forward at most once a day (hub_session_touch rule)
-- the returned JSON never contains another person's email or any id from hub_client_people
```

- [ ] **Step 2: Run, expect failure** on the missing function.
- [ ] **Step 3: Implement** `hub_app_hubs` with the rules above.
- [ ] **Step 4: Run the suite.** Expected: pass.
- [ ] **Step 5: Commit** — `feat(hub): lista de Hubs por sessão para o app`.

---

### Task 4: `hub-auth` actions and the app code email

**Files:**
- Modify: `supabase/functions/hub-auth/handler.ts`
- Modify: `supabase/functions/hub-auth/email.ts`
- Modify: `supabase/functions/hub-auth/index.ts` (wire the new dep)
- Modify: `supabase/functions/_shared/i18n/catalogs/hub-login.ts`
- Modify: `supabase/functions/_shared/email-classify.ts`
- Modify: `supabase/migrations/20261214000001_hub_app_login.sql` (append `hub_app_email_lang`)
- Modify: `supabase/tests/entitlements/99_hub_app_login.sql` (assert: `pt` by default and for an unknown email; `en` only when every workspace of the email is `en`; mixed is `pt`; never raises; anon and authenticated cannot execute)
- Test: `supabase/functions/__tests__/hub-auth_test.ts`, `supabase/functions/__tests__/email-classify_test.ts`

**Interfaces:**
- Consumes: `hub_app_login_issue(p_email, p_code)`, `hub_app_login_verify(p_email, p_code, p_session_hash)`, `hub_app_hubs(p_session_hash)`; a new SQL helper appended to the migration in this task: `public.hub_app_email_lang(p_email text) RETURNS text` — `'en'` only when the email has at least one people row and every workspace it belongs to has `language = 'en'`, else `'pt'`.
- Produces (HTTP, `POST hub-auth`, JSON body):
  - `{action:"app_request_code", email}` → 200 `{ok:true}` always past the limits; 429 `{error}` when a limit trips
  - `{action:"app_verify_code", email, code}` → 200 `{ok:true, session}` or 200 `{ok:false}`; 429 on the IP limit; 500 `{error}` on RPC failure
  - `{action:"app_hubs"}` with header `x-hub-session` → 200 `{person_email, hubs}`; 401 `{error, code:"login_required"}` through `hubAccessDenied("login_required", ...)` when the header is missing, longer than 200 or `hub_app_hubs` returns null
  - `HubAuthDeps.sendAppCodeEmail: (input: { to: string; code: string; lang: Lang }) => Promise<void>`
  - `buildAppLoginCodeEmail(input: { code: string; lang: Lang }): { subject: string; html: string }`
  - `EMAIL_TYPES.hub_app_login_code = "notificacoes"`; Resend tag `{ type: "hub_app_login_code" }`; from `Mesaas Hub <notificacoes@mesaas.com.br>`
- Rate-limit keys and budgets (ruling: the spec says "as the web does", so the web's numbers): `hub-app-req:ip:<ip>` 20 / 3600 s, debited first; `hub-app-req:email:<email>` 5 / 3600 s; `hub-app-verify:ip:<ip>` 10 / 600 s.

- [ ] **Step 1: Write failing tests** in `hub-auth_test.ts`, using the file's existing `makeDeps` helper:

```ts
Deno.test("app_request_code, eligible email: { ok: true }, issue called with normalized email, app email sent through defer", ...)
Deno.test("app_request_code, ineligible email: byte-identical status and body, no email", ...)  // compare await res.text()
Deno.test("app_request_code, malformed email: same bytes, no RPC call", ...)
Deno.test("app_request_code, issue RPC error and send failure: same bytes, nothing thrown", ...)
Deno.test("app_request_code needs no workspace or token and never calls resolveHubToken", ...)
Deno.test("app_request_code: IP limit then email limit answer 429; the IP limit is debited before the email is read", ...)
Deno.test("app_verify_code, right code: 200 { ok: true, session } and the RPC got sha256Hex(session)", ...)
Deno.test("app_verify_code, wrong code, bad shape (5 digits, letters) and capped: 200 { ok: false }, no session key", ...)
Deno.test("app_verify_code, RPC error: 500 generic, nothing about the code in the log arguments", ...)
Deno.test("app_hubs, valid session: returns the RPC's object unchanged", ...)
Deno.test("app_hubs, no header / header over 200 chars / RPC null: 401 login_required; with a header the hub-badsession limit is debited", ...)
Deno.test("the three web actions still require workspace and token", ...)
Deno.test("buildAppLoginCodeEmail: subject and body say Mesaas Hub, contain the code, name no agency, pt and en", ...)
```

and in `email-classify_test.ts`: `hub_app_login_code` classifies as `notificacoes`.

- [ ] **Step 2: Run** `deno test supabase/functions/__tests__/hub-auth_test.ts supabase/functions/__tests__/email-classify_test.ts`. Expected: the new tests fail.

- [ ] **Step 3: Implement.** In `handler.ts`, accept the three new action names and branch on them right after `logout`, before the `workspace`/`token` check. The language for limits and errors on these paths is `pt` (no workspace is known); the email language comes from `hub_app_email_lang` inside the deferred work. Add catalog keys `appSubject`, `appHeading`, `appIntro`, `appPreheader`, `appSentBy` in both languages to `hub-login.ts` (pt subject: "Seu código do Mesaas Hub"; en: "Your Mesaas Hub code"). `buildAppLoginCodeEmail` uses `brandedEmail` with `workspaceName: "Mesaas Hub"`, `brandColor: null`, `logoUrl: null`.

- [ ] **Step 4: Run** the two test files plus `deno test supabase/functions/__tests__/edge-i18n-catalogs_test.ts supabase/functions/__tests__/hub-access-structural_test.ts`. Expected: all pass.

- [ ] **Step 5: Run** `npm run check:functions`. Expected: no type errors.

- [ ] **Step 6: Commit** — `feat(hub-auth): login do app por e-mail e lista de Hubs`.

---

### Task 5: The `x-hub-app` gate

**Files:**
- Modify: `supabase/functions/_shared/hub-token.ts` (`resolveHubAccess`)
- Modify: `supabase/functions/_shared/cors.ts`
- Test: `supabase/functions/__tests__/hub-access_test.ts`, and the existing CORS test file (find with `grep -l "Access-Control-Allow-Headers" supabase/functions/__tests__`)

**Interfaces:**
- Produces: `export const HUB_APP_HEADER = "x-hub-app"`; `resolveHubAccess` answers `{ ok: false, reason: "login_required" }` when `req.headers.get(HUB_APP_HEADER) === "1"` and there is no person, whatever `require_login` says. The success shape is unchanged (`requireLogin` still reports the stored switch). `Access-Control-Allow-Headers` ends with `, x-hub-session, x-hub-app`.

- [ ] **Step 1: Write failing tests**

```ts
Deno.test("x-hub-app: 1, switch off, no session: login_required", ...)
Deno.test("x-hub-app: 1, switch off, valid session of a listed person: ok with that person, requireLogin false", ...)
Deno.test("x-hub-app: 1, valid session of someone not on this client: login_required", ...)
Deno.test("no x-hub-app header, switch off, no session: ok, person null (web unchanged)", ...)
Deno.test("x-hub-app values '0', 'true', '' and ' 1': not app mode", ...)
Deno.test("x-hub-app: 1 on a paused workspace: still paused, not login_required", ...)
Deno.test("CORS allows x-hub-app", ...)
```

- [ ] **Step 2: Run** `deno test supabase/functions/__tests__/hub-access_test.ts`. Expected: the first three and the CORS test fail.
- [ ] **Step 3: Implement** the one-line condition and the header constant; add the header to `cors.ts`.
- [ ] **Step 4: Run** `npm run test:functions` and `npm run check:functions`. Expected: pass, including `hub-access-structural_test.ts` and every `hub-*` handler test.
- [ ] **Step 5: Commit** — `feat(hub): header x-hub-app exige pessoa em toda requisição do app`.

---

### Task 6: CRM "Quem pode entrar"

**Files:**
- Modify: `apps/crm/src/store/hubPeople.ts`
- Modify: `apps/crm/src/pages/cliente-detalhe/hub/HubPeopleSection.tsx`
- Modify: the pt and en locale files that hold `acesso.people.*` (find with `grep -rl '"requireLabel"' packages/i18n/locales`)
- Test: `apps/crm/src/store/__tests__/hubPeople.test.ts`, `apps/crm/src/pages/cliente-detalhe/hub/__tests__/AcessoPage.test.tsx`

**Interfaces:**
- Consumes: `hub_people_list` now returning `auto_added` per person and `claimable_email`.
- Produces: `HubPerson.auto_added: boolean`; `HubPeopleData.claimable_email: string | null`. Both tolerate an older RPC answer (`auto_added` missing → `false`, `claimable_email` missing → `null`), because the frontend can be served before or after the migration during the deploy window.

Copy (pt, exact; en is the builder's translation):
- person row detail: `Adicionado automaticamente (e-mail do cliente)`
- empty list, address qualifies: `O e-mail do cliente ({{email}}) pode entrar no app Mesaas Hub. Adicione outras pessoas abaixo.`
- empty list, otherwise: `Ninguém pode entrar no app ainda.`

- [ ] **Step 1: Write failing tests**

```ts
it('shows the auto-added label only on a person with auto_added', ...)
it('empty list with claimable_email shows the client-email notice with the address', ...)
it('empty list without claimable_email shows "Ninguém pode entrar no app ainda."', ...)
it('an answer without auto_added or claimable_email renders as before (no label, the second notice)', ...)
it('getHubPeople normalises missing fields to false and null', ...)
```

- [ ] **Step 2: Run** `npx vitest run apps/crm/src/store/__tests__/hubPeople.test.ts apps/crm/src/pages/cliente-detalhe/hub/__tests__/AcessoPage.test.tsx`. Expected: new tests fail.
- [ ] **Step 3: Implement.** The label goes in the `Cell`'s secondary text next to the email; the notices replace the current `acesso.people.empty` footer.
- [ ] **Step 4: Run** the two test files, then `npx vitest run apps/crm/src/__tests__/noHardcodedPortuguese.test.ts`. Expected: pass.
- [ ] **Step 5: Run** `npx tsc -p apps/crm/tsconfig.json --noEmit`. Expected: clean.
- [ ] **Step 6: Check it in the browser.** `npm run dev:env`, open a client's Hub access section with an empty list and a client email, and with an auto-added person (set `auto_added` on a staging row). Confirm both notices and the label, light and dark.
- [ ] **Step 7: Commit** — `feat(crm): pessoa adicionada automaticamente em "Quem pode entrar"`.

---

### Task 7: Docs, full gates, deploy order

**Files:**
- Modify: `CLAUDE.md` (the "Login do cliente no Hub" gotcha gains the app login facts and this PR's deploy order)
- Modify: `supabase/functions/data-import/handler.ts` only if Step 2 says so

- [ ] **Step 1: Add the `CLAUDE.md` entry**: `hub_app_login_codes` is service role only and has no client; `app_*` actions take no link; `x-hub-app: 1` makes `resolveHubAccess` require a person; the claim rule and the marker ("never clear `hub_client_settings.auto_added_email`: it is what keeps a removed person removed"); deploy order: migration `20261214000001` → `hub-auth` + the 18 `hub-*` (all `--no-verify-jwt`) → `resend-webhook` + `platform-admin` → merge. Rollback: frontend, then functions; the migration can stay.
- [ ] **Step 2: Confirm `CLIENTE_CASCADE_CHILDREN` needs no change** (the new table has no `cliente_id`; the two new columns sit on tables already listed). Run `deno test supabase/functions/__tests__/data-import*`. Expected: pass with no edit.
- [ ] **Step 3: Run every gate**: `npm run lint`, `npm run format:check`, the five `tsc` commands from `CLAUDE.md`, `npm run test`, `npm run check:functions`, `npm run test:functions`, `bash scripts/test-entitlements.sh`. Expected: all green.
- [ ] **Step 4: Staging end to end** (after the owner allows the staging deploy): push the migration, deploy `hub-auth` and the `hub-*` functions, then with `curl`: `app_request_code` for a listed email; read nothing from the response; issue a known code with `select hub_app_login_issue('<email>', '123456')` (staging has no Resend key); `app_verify_code`; `app_hubs` with the session; one `hub-bootstrap` call with `x-hub-app: 1` and no session on a client whose switch is off (expect 401 `login_required`) and the same call without the header (expect 200).
- [ ] **Step 5: Commit** — `docs: login do app do Hub (PR 1)`.
- [ ] **Step 6: Open the PR** only when the owner asks; re-check the migration prefix against `origin/main` first; request the Codex review.
