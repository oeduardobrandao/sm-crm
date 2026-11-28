# Staff access to the Hub, S1: backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A workspace member's Hub session is recognised as staff on every client they can access, can read everything the client reads, and is refused every write, on the server.

**Architecture:** One new migration on top of PR 1's (`20261214000001_hub_app_login.sql`): a `staff_only` flag on `hub_sessions`, staff lookups, a wider `hub_access_context`, and staff-aware login, Hubs list, claim and cleanup. `resolveHubAccess` gains `staff`, a refusal for members without access, and a single read-only rule by HTTP method. `hub-bootstrap` reports the viewer. No UI in this PR.

**Tech Stack:** Postgres (plpgsql, psql entitlement suites), Deno edge functions (`deno test`).

**Spec:** `docs/superpowers/specs/2026-11-28-hub-staff-access-design.md`, sections 1 to 3 and "Delivery order" item 1. Plan 1 of 2 (S2, web and CRM, is written when it starts). **Prerequisite:** PR 1 (app login backend) is committed and this branch is stacked on it.

## Global Constraints

- New migration `supabase/migrations/20261215000001_hub_staff_access.sql`; PR 1's file is not edited. Re-check the prefix against `origin/main` before `gh pr create`. It must be re-runnable with `psql -f` (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`; `DROP FUNCTION IF EXISTS` before a signature change).
- Every new or recreated function: `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE ... TO service_role`. Exceptions: `hub_staff_session_start` is granted to `authenticated`; recreated functions keep the grants they had.
- Emails are compared as `lower(btrim(email))`. Staff means an `auth.users` row with that `lower(email)`, `email_confirmed_at IS NOT NULL`, and a `workspace_members` row.
- Staff status and client scope are computed on every request, never stored on the session. Scope rule: `can_access_cliente(p_user uuid, p_conta uuid, p_cliente_id bigint)`.
- Staff never writes: no authorship, no notifications, no token touch. `person` stays null for staff, so every `is_mine` stays false.
- Enumeration safety of `app_request_code` is unchanged: same bytes for every case.
- Logs never carry a code, a session token or its hash. CORS only through `buildCorsHeaders(req)`. Edge errors to the client are generic.
- The client's behaviour does not change: every existing Hub, hub-auth and entitlement test passes unmodified, except assertions this plan names.
- Local database only (`SUPABASE_DB_URL` of this worktree's stack; never the default port). No `--linked` command, no deploy, no commit unless the owner asks.
- Run frontend gates before Deno gates, then `npm ci` (Deno pollutes `node_modules`).

## Review Focus

1. **The same email is a listed person on client A and a member of A's workspace:** with an email-and-code session it is the person on A and staff on the workspace's other clients; with a `staff_only` session it is staff on A too, never the person. Pinned in Tasks 1 and 2.
2. **A restricted member (`client_scope = 'atribuidos'`) opening an unassigned client's link with "Exigir login" off:** `login_required`, never the client view. Pinned in Tasks 1 and 3.
3. **A staff session sending any non-GET request to any `hub-*` function:** 403 `staff_read_only` before the handler runs; the same request from a client session still works. Pinned in Task 3.
4. **A member removed from the workspace between two requests:** the second has no `staff`; a `staff_only` session is then refused everywhere. Pinned in Task 1.
5. **A team member's address in `clientes.email` of a client with an empty list:** not claimed, at verify or in `hub_app_hubs`. Pinned in Task 2.

---

### Task 1: Staff identity and `hub_access_context`

**Files:**
- Create: `supabase/migrations/20261215000001_hub_staff_access.sql`
- Create: `supabase/tests/entitlements/99_hub_staff_access.sql`

**Interfaces:**
- Produces:
  - `hub_sessions.staff_only boolean NOT NULL DEFAULT false`
  - index `client_hub_tokens_cliente_created_idx ON client_hub_tokens (cliente_id, created_at DESC) WHERE is_active`
  - `public._hub_staff_user(p_email text) RETURNS uuid` (null when not staff)
  - `public._hub_staff_is_member(p_email text, p_conta uuid) RETURNS boolean` (staff and a member of that workspace)
  - `public._hub_staff_can_view(p_email text, p_cliente_id bigint) RETURNS jsonb`: null, or `{"user_id": uuid, "nome": text}`; `nome` = `membros.nome` where `crm_user_id = user` and `conta_id` = the client's workspace, else `profiles.nome`, else `'Equipe'`
  - `public.hub_access_context(p_cliente_id bigint, p_session_hash text) RETURNS jsonb` now `{"require_login": bool, "person": {...}|null, "staff": {"user_id","nome"}|null, "staff_denied": bool}`

Rules for `hub_access_context`, for a valid session (`expires_at > now()`):
- `staff_only = false`: `person` as today. If `person` is null: `staff` = `_hub_staff_can_view`; if that is null and `_hub_staff_is_member(email, client's conta)` is true, `staff_denied = true`.
- `staff_only = true`: `person` is always null; `staff` = `_hub_staff_can_view`; when null, `staff_denied = true` (member or not).
- No session or an expired one: `person` null, `staff` null, `staff_denied` false.

- [ ] **Step 1: Write the failing suite** in the style of `99_hub_app_login.sql` (two workspaces; an owner, a `todos` member, an `atribuidos` member with one assigned client, an unconfirmed user; clients with and without people):

```sql
ASSERT _hub_staff_user('owner@ag.com') IS NOT NULL;
ASSERT _hub_staff_user('  OWNER@AG.com ') IS NOT NULL;          -- normalised
ASSERT _hub_staff_user('unconfirmed@ag.com') IS NULL;
ASSERT _hub_staff_user('nobody@x.com') IS NULL;
-- can_view: owner and 'todos' member on every client of their workspace; 'atribuidos' member only on the assigned one;
--   nobody on a client of another workspace; nome comes from membros.nome, then profiles.nome, then 'Equipe'
-- access context, staff_only = false:
--   listed person on A + member of A's workspace -> person set, staff null, staff_denied false
--   same session on client B (same workspace, not listed) -> person null, staff set
--   'atribuidos' member on an unassigned client -> staff null, staff_denied true
--   a client's person (not a member) on another client -> all null/false (unchanged behaviour)
-- access context, staff_only = true:
--   on A where the email is a listed person -> person null, staff set
--   on a client of another workspace -> staff null, staff_denied true
-- membership deleted between two calls -> second call: staff null; staff_only session: staff_denied true
-- expired session -> person null, staff null, staff_denied false
-- require_login key unchanged in every case
-- anon and authenticated cannot execute the three helpers
```

- [ ] **Step 2: Run it, see it fail** on the missing function. Run: `psql "$SUPABASE_DB_URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/entitlements/99_hub_staff_access.sql`.
- [ ] **Step 3: Write the migration's first part.** Recreate `hub_access_context` from its latest definition (`20261129000001_hub_client_login.sql`), same signature, volatility and grants.
- [ ] **Step 4: Apply twice and run** `99_hub_staff_access.sql`, `99_hub_client_login.sql`, `99_hub_app_login.sql`, `99_acesso_por_cliente_drift.sql`. Expected: all pass.
- [ ] **Step 5: Stage** the two files (commit only if the owner allowed it): `feat(hub): identidade de equipe no acesso ao Hub`.

---

### Task 2: Login, Hubs list, claim, cleanup, CRM session

**Files:**
- Modify: `supabase/migrations/20261215000001_hub_staff_access.sql` (append)
- Modify: `supabase/tests/entitlements/99_hub_staff_access.sql`

**Interfaces:**
- Consumes: Task 1's helpers; PR 1's functions in `20261214000001_hub_app_login.sql` (recreate each from that file's final body).
- Produces:
  - `_hub_app_email_eligible(p_email)`: also true when `_hub_staff_user(p_email) IS NOT NULL`
  - `hub_app_login_verify`: the final check after the claim becomes `_hub_app_email_listed(v_email) OR _hub_staff_user(v_email) IS NOT NULL`
  - `_hub_app_claimable(p_email)`: skips a client when `_hub_staff_is_member(p_email, clientes.conta_id)`
  - `hub_app_email_lang(p_email)`: the workspace set also includes the workspaces the staff user is a member of
  - `hub_login_cleanup()`: the orphan delete keeps a session whose email is staff; all other statements unchanged
  - `hub_session_touch(p_session_hash)`: does nothing for a `staff_only` session
  - `public.hub_staff_session_start(p_session_hash text) RETURNS void`, granted to `authenticated` only: requires `auth.uid()` confirmed and in `workspace_members`, and `p_session_hash ~ '^[0-9a-f]{64}$'`; inserts `hub_sessions (token_hash, email, expires_at, staff_only)` = `(hash, lower(email), now() + interval '12 hours', true)`; inserts `audit_log` (`action 'hub_staff.session_start'`, actor = the user, `conta_id` = the user's active workspace or their oldest membership); raises `forbidden` otherwise
  - `DROP FUNCTION IF EXISTS public.hub_app_hubs(text)`, then `public.hub_app_hubs(p_session_hash text, p_staff_entries_only boolean DEFAULT false) RETURNS jsonb`:
    - NULL for an unknown or expired session; also NULL when staff entries only are asked (parameter true or a `staff_only` session) and the email is not staff
    - `{"person_email", "staff": bool, "hubs": [...]}`; each entry gains `"role": "client" | "staff"`
    - client entries exactly as today (skipped when staff entries only); then one staff entry per client with `status = 'ativo'` in each workspace the user is a member of where `can_access_cliente` is true and the client is not already a client entry; same `state` and `token` rules; order: client entries by today's order, then staff entries by `workspace_name, client_name, cliente_id`
    - the claim runs only when client entries are produced

- [ ] **Step 1: Add failing assertions**

```sql
-- a staff-only email (on no people list): issue = true, verify with the right code = ok true, session row has staff_only = false
-- hub_app_hubs for that session: staff = true, one entry per accessible ativo client, role 'staff', none for an unassigned client of an 'atribuidos' member
-- an email that is a listed person on A and staff of A's workspace: A appears once with role 'client'; the other clients with role 'staff'
-- staff entry states: open / paused / unavailable (no valid link) with the token key absent when unavailable
-- p_staff_entries_only = true: only role 'staff' entries; NULL for a client-only email; no hub_client_people row added (claim did not run)
-- a client with an empty list whose clientes.email is a member's address: issue through the claim path is not what makes it eligible; after verify and after hub_app_hubs there is still no people row for that client
-- the same address on a client of ANOTHER workspace (not a member there) is still claimed
-- hub_app_email_lang: staff of an 'en' workspace only -> 'en'; staff of 'en' + listed on 'pt' -> 'pt'
-- hub_login_cleanup keeps a staff session with no people rows; removes a session whose email is neither listed nor staff; removes an expired staff_only session
-- hub_session_touch leaves a staff_only session's expires_at alone
-- hub_staff_session_start as an authenticated member: row with staff_only true, expires within 12h, audit row; as an unconfirmed user or a non-member: raises; malformed hash: raises; anon cannot execute
-- hub_app_hubs with a staff_only session: staff entries only, even when the email is a listed person somewhere
-- every PR 1 assertion in 99_hub_app_login.sql still passes unchanged
```

- [ ] **Step 2: Run, expect failure** on `hub_staff_session_start`.
- [ ] **Step 3: Implement.** Keep `hub_app_hubs`'s grants (service role only) on the new signature.
- [ ] **Step 4: Apply twice and run** the four suites of Task 1 Step 4. Expected: all pass.
- [ ] **Step 5: Stage**: `feat(hub): login, lista de Hubs e sessão de equipe`.

---

### Task 3: `resolveHubAccess`: staff, refusal, read only

**Files:**
- Modify: `supabase/functions/_shared/hub-token.ts`
- Modify: `supabase/functions/__tests__/hub-access-mock.ts` (the mock gains `staff` and `staff_denied`)
- Test: `supabase/functions/__tests__/hub-access_test.ts`, `supabase/functions/__tests__/hub-access-structural_test.ts`

**Interfaces:**
- Consumes: `hub_access_context` keys `staff`, `staff_denied`.
- Produces:
  - success shape gains `staff: { userId: string; nome: string } | null`; `person` unchanged
  - new failure reason `"staff_read_only"`; `hubAccessDenied` answers it with 403 `{ error, code: "staff_read_only" }`, no `hub-badsession` debit
  - order inside `resolveHubAccess`, after the existing token and paused checks: `staff_denied` → `login_required`; `staff` set and method not in `GET`, `HEAD`, `OPTIONS` → `staff_read_only`; `(require_login || appMode) && !person && !staff` → `login_required`; else ok
  - `export const STAFF_READ_ONLY = "staff_read_only"`

- [ ] **Step 1: Write failing tests**

```ts
Deno.test("staff session, GET, switch off: ok, person null, staff set", ...)
Deno.test("staff session satisfies require_login and x-hub-app: 1", ...)
Deno.test("staff session, POST / PATCH / PUT / DELETE: staff_read_only", ...)
Deno.test("client person session, POST: ok (unchanged)", ...)
Deno.test("staff_denied, switch off, no app header: login_required", ...)
Deno.test("no session, switch off: ok, person null, staff null (unchanged)", ...)
Deno.test("paused workspace with a staff session: still paused", ...)
Deno.test("hubAccessDenied('staff_read_only'): 403 with code staff_read_only and no rate-limit debit", ...)
Deno.test("an RPC answer without staff keys (old database) behaves as before", ...)
```

and in `hub-access-structural_test.ts`: every `hub-*` handler that calls a write (`.insert(`, `.update(`, `.upsert(`, `.delete(`, or an RPC from an explicit list of write RPCs kept in the test) does so only in a branch whose method is not GET; allowlist exactly `hub-bootstrap` (`hub_token_touch`, `hub_session_touch`). If a robust static check is not practical for a handler, list that handler's GET routes in the test with a comment saying they were read by hand, and say so in the report.

- [ ] **Step 2: Run** `deno test -A --no-check supabase/functions/__tests__/hub-access_test.ts supabase/functions/__tests__/hub-access-structural_test.ts`. Expected: new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run test:functions` and `npm run check:functions`. Expected: pass; no `hub-*` handler test needed a change other than fixtures that build an access object by hand (add `staff: null`).
- [ ] **Step 5: Stage**: `feat(hub): equipe só lê no Hub`.

---

### Task 4: `hub-bootstrap` viewer and `hub-auth` list with the switch off

**Files:**
- Modify: `supabase/functions/hub-bootstrap/handler.ts`
- Modify: `supabase/functions/hub-auth/app-actions.ts`, `supabase/functions/hub-auth/handler.ts` or `index.ts` only if the RPC call lives there
- Test: the existing `hub-bootstrap` test file in `supabase/functions/__tests__/`, `supabase/functions/__tests__/hub-auth_test.ts`

**Interfaces:**
- Consumes: `access.staff`; `hub_app_hubs(p_session_hash, p_staff_entries_only)`.
- Produces:
  - `hub-bootstrap` 200 body gains `viewer: { kind: "staff", nome: string } | { kind: "client" }`; `person` key unchanged
  - with `access.staff` set: `touchToken` is not called; `touchSession` is called (the SQL ignores `staff_only` sessions)
  - `app_hubs` with `HUB_APP_LOGIN` on: calls the RPC with `p_staff_entries_only: false`, as today
  - `app_hubs` with the switch off: if there is a session header of valid length, calls the RPC with `p_staff_entries_only: true`; a non-null answer is returned as 200; null or no header → the same 401 as today with no `hub-badsession` debit
  - `app_request_code` and `app_verify_code` with the switch off: unchanged

- [ ] **Step 1: Write failing tests**

```ts
Deno.test("bootstrap as staff: viewer staff with the name, person null, touchToken not called, touchSession called", ...)
Deno.test("bootstrap as a client person and as no session: viewer client, touchToken called as before", ...)
Deno.test("app_hubs, switch off, staff session: 200 with the RPC object; the RPC got p_staff_entries_only true", ...)
Deno.test("app_hubs, switch off, client session (RPC null) or no header: the 401 bytes of a missing session, no rate-limit debit", ...)
Deno.test("app_hubs, switch on: RPC called with p_staff_entries_only false", ...)
Deno.test("app_request_code and app_verify_code with the switch off: unchanged answers, no RPC", ...)
```

- [ ] **Step 2: Run** the two test files. Expected: new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run test:functions` and `npm run check:functions`. Expected: pass.
- [ ] **Step 5: Stage**: `feat(hub): viewer no bootstrap e lista de equipe com a chave desligada`.

---

### Task 5: Docs and full gates

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Add one bullet** after the app login bullet, in Portuguese, no em dashes: who is staff; `hub_sessions.staff_only` and the two kinds of session; "pessoa listada vence" for email-and-code sessions; a member without access is refused; staff is read only by HTTP method in `resolveHubAccess`, so **every write route of a `hub-*` function must be non-GET** (the structural test enforces it); `hub-bootstrap` does not extend the link for staff; a team member's address is not auto-added; `app_hubs` with `HUB_APP_LOGIN` off still serves staff; staff mode is not an access boundary on a Hub with "Exigir login" off. Deploy order: migration `20261215000001` → `hub-auth` + the 18 `hub-*` (`--no-verify-jwt`) → merge; S2 (web and CRM) only after all of them are deployed. Rollback: functions first is safe (old functions ignore the new keys); the migration can stay.
- [ ] **Step 2: Run every gate** in this order: `npm run lint`, `npm run format:check`, the five `tsc` commands, `npm run test`, `SUPABASE_DB_URL=... bash scripts/test-entitlements.sh` on a database rebuilt from scratch, `npm run check:functions`, `npm run test:functions`, then `npm ci`. Expected: green, except the six local-only `99_acesso_por_cliente_*` `track_functions` failures.
- [ ] **Step 3: Stage**: `docs: acesso da equipe ao Hub (S1)`.
- [ ] **Step 4: Staging and the PR** only when the owner asks. Staging check with `curl`: a staff session reads `hub-bootstrap` (viewer staff) and gets 403 on a `hub-mensagens` POST; a restricted member is refused on an unassigned client; a client session is unchanged.
