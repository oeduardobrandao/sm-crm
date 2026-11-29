# Staff access to the client Hub: design

Date: 2026-11-28. Builds on the Hub client login (`2026-11-23-hub-client-login-design.md`) and on
PR 1 of the Mesaas Hub app (`2026-11-27-hub-client-app-design.md`, plan
`docs/superpowers/plans/2026-11-28-hub-app-pr1-login-backend.md`), which must be merged first.

## Intent and why

An agency's team member wants to open a client's Hub and see what the client sees: to check
something before sending it, to troubleshoot ("the client says the post is not there"), or to
show the Hub to someone. Today the only way is to open the client's own link, which makes the
team member indistinguishable from the client: every button works, an approval there can publish
a post, and opening Mensagens marks the client's messages as read.

The owner wants team members to enter with their own identity, see every client of the
workspace, and switch between clients inside the Hub.

## What the owner decided (2026-11-28)

- **Approach A:** a team member logs in with the same email and code as a client. The server
  recognises the email as a workspace member and lists the clients they can access.
- **View only.** A team member in a client's Hub sees exactly what the client sees and cannot act.
  Acting on a client's behalf stays in the CRM, where it is already recorded under their name.
- **Web entry: both.** A "Ver como cliente" button in the CRM, and a login page on the web Hub
  (email and code, no link).
- The app also requires the emailed code (already true in PR 1). Email and password in the Hub
  was offered and not chosen.

## Goals

1. A team member opens any client's Hub they can access in the CRM, on the web and in the app,
   under their own identity.
2. They switch between clients without logging in again.
3. Nothing they do in that mode changes client data, notifies the agency as "the client did
   this", publishes a post, or marks anything as read.
4. Losing workspace membership or access to a client takes effect on the next request.
5. The client's experience does not change.

## Non-goals

- Acting in the Hub as staff (approve, comment, message, answer). Not in this spec.
- Email and password login in the Hub.
- A staff view that differs from the client's (internal notes, extra data).
- Auditing which pages a team member looked at.
- Creating a Hub link for a client that has none.

## Anti-goals

- A team member acting and being recorded as the client.
- A team member reaching a client outside their "Acesso por cliente" scope.
- A staff session that survives removal from the workspace.
- A client seeing any trace that staff looked at their Hub.

## Constraints found in the code

- All 19 `hub-*` functions run with the service role and resolve access through
  `resolveHubAccess` (`supabase/functions/_shared/hub-token.ts`). It knows one kind of person: a
  `hub_client_people` row matched by the session's email (`hub_access_context`).
- A Hub session (`hub_sessions`) is keyed by email, lasts 90 days sliding, and is not tied to a
  client. PR 1's `hub_app_hubs` lists Hubs by email from `hub_client_people` only.
- `hub_login_cleanup()` deletes every session whose email is on no people list. PR 1's
  eligibility (`_hub_app_email_eligible`), the re-check in `hub_app_login_verify` and
  `hub_app_email_lang` have the same blind spot: a staff email is nobody.
- Team members are `auth.users` rows joined to `workspace_members` (`role`, `client_scope`).
  `profiles` and `membros` have no email column. The display name is `membros.nome` where
  `membros.crm_user_id = auth.users.id` in that workspace, else `profiles.nome`.
- `can_access_cliente(p_user uuid, p_conta uuid, p_cliente_id bigint)` (service role only) is
  the client-scope rule: owner or `client_scope = 'todos'` sees all, otherwise only assigned
  clients.
- RLS on `client_hub_tokens` already lets any member with access to the client read the Hub
  link. `configuracoes:editar` only hides the Acesso page in the UI. So "can open the Hub as
  staff" = member of the workspace + client scope; no new permission.
- Writes in the Hub: 12 functions write. Only `post_approvals` and `mensagens` record who in the
  client did it. An approval can move a post to `agendado` and publish within a minute. Reads
  with side effects: `hub-bootstrap` GET extends the link's expiry (`hub_token_touch`);
  `hub-mensagens` POST `/seen` marks the client's messages as read.
- Every write route in `hub-*` is a non-GET request. Seven functions are GET only.
- The web Hub stores the session per link (`mesaas:hub-session:<token>`,
  `apps/hub/src/lib/hubSession.ts`) because one shared entry made links wipe each other's
  session. The web has no route without a link. The CRM and the Hub are the same origin in
  production (Vercel rewrites) and different origins in dev (5173, 5175).
- The link-less login actions (`app_request_code`, `app_verify_code`, `app_hubs`) sit behind the
  `HUB_APP_LOGIN` switch.

## Approaches

- **A. Same email and code, recognised as staff (chosen).** Reuses PR 1's codes, sessions and
  Hubs list. One list holds both roles, so a person who is staff at one agency and a client of
  another sees both. Costs: every place that asks "is this email anyone?" must learn about
  staff, and the web needs an entry without a link.
- **B. CRM email and password inside the Hub.** Every `hub-*` function would accept two kinds
  of credential, and the Hub would need password, reset and confirmation screens. Rejected: more
  surface on the product clients use, for no gain over A.
- **C. CRM button only.** Simplest for desktop, does nothing for the app. Kept as the second
  web entry on top of A, as the owner asked.

For "what staff can do": view only was chosen over "view plus approvals and messages named as
staff" (needs rules for publishing, notifications and analytics) and over "everything named"
(an author column on nine more tables).

## Design

### 1. Who is staff

`_hub_staff_user(p_email text) RETURNS uuid`: the `auth.users.id` whose `lower(email)` equals
the normalised email and whose `email_confirmed_at` is not null, when that user has at least one
`workspace_members` row; else null. Service role only.

`_hub_staff_can_view(p_email text, p_cliente_id bigint) RETURNS jsonb`: null unless the email is
staff and `can_access_cliente(user, clientes.conta_id, cliente)` is true; otherwise
`{ "user_id": uuid, "nome": text }` (name rule from Constraints). Computed on every call, never
stored on the session, so removal and scope changes apply at once.

**Two kinds of session.** `hub_sessions` gains `staff_only boolean NOT NULL DEFAULT false`.

- A session from the email and code login (`staff_only = false`) can be both: where its email is
  on a client's people list it is that client person, as today (**a listed person wins**);
  elsewhere it is staff if the rules above allow.
- A session from the CRM button (`staff_only = true`) is never a client person, even where the
  email is listed, and is never an anonymous visitor: for a client it cannot view as staff,
  `resolveHubAccess` answers `login_required`. "Ver como cliente" is therefore always read only.

**A team member's email is not auto-added as a client person** (my call; changes PR 1's claim):
`_hub_app_claimable` skips a client when the email is a confirmed member of that client's
workspace. Agencies often put their own address on a test client; without this, the first
login would make the team member that client's person, with full write access as the client.
The agency can still add that address by hand.

**A member without access is refused, never treated as an anonymous visitor.** If the session's
email is a confirmed member of the client's workspace but `can_access_cliente` is false for that
client (restricted scope), `hub_access_context` answers `"staff_denied": true` and
`resolveHubAccess` answers `login_required`, whatever "Exigir login" says. Without this, a
restricted member opening another client's link on a Hub with the switch off would get the
plain client view with working buttons and no banner.

**What staff mode is not.** On a Hub with "Exigir login" off, the link alone already lets its
holder act as the client, and every member with access to the client can read that link in the
CRM. Staff mode does not change that: a person who is no longer a member of the workspace, or a
member who opens the link with no session, is a link holder like any other. Staff mode
guarantees that a team member who entered as themselves cannot act by accident; it is not an
access boundary on open-link Hubs. "Exigir login" remains the control for that.

### 2. Server: access and the read-only rule

- `hub_access_context(p_cliente_id, p_session_hash)` gains a key `staff`: the result of
  `_hub_staff_can_view` when `person` is null and the session is valid; else null.
- `resolveHubAccess` returns `staff: { userId, nome } | null` next to `person`. A request with
  `staff` set satisfies both "Exigir login" and the `x-hub-app` gate. `person` stays null, so
  every `is_mine` stays false and no authorship is written.
- **Read only, enforced in one place:** when `staff` is set and the request method is not `GET`,
  `HEAD` or `OPTIONS`, `resolveHubAccess` answers `{ ok: false, reason: "staff_read_only" }` and
  `hubAccessDenied` turns it into 403 `{ error, code: "staff_read_only" }`. No handler needs its
  own check. A structural test asserts that no `hub-*` function performs a write on a GET route,
  with the two known exceptions below.
- **Reads with side effects:** `hub-bootstrap` skips `hub_token_touch` when `staff` is set (it
  still renews the session). `hub-mensagens` POST `/seen` is already blocked by the method rule.
- Session renewal: `hub-bootstrap` renews a `staff_only = false` session for staff as it does
  for a person (today it renews only when there is a person). A `staff_only` session is never
  renewed.
- `hub-bootstrap` answers a new key `viewer`: `{ kind: "staff", nome }` or
  `{ kind: "client" }`. Its existing `person` key is unchanged.
- Rate limits: staff reads debit the client's `hub-read` budget (300 per 5 minutes), as any
  second viewer would. Accepted: one more reader does not approach it.
- The Hub paused page, an inactive link and a workspace without the Hub behave for staff as
  they do for the client.

### 3. Server: login, Hubs list, cleanup

- **Eligibility:** `_hub_app_email_eligible(email)` is also true when `_hub_staff_user(email)`
  is not null. `hub_app_login_verify` has two checks that must both accept staff: the
  eligibility re-check, and the final check after the claim (today `_hub_app_email_listed`),
  which becomes "listed or staff". The answer bytes of `app_request_code` do not change.
- `hub_app_login_verify` keeps setting `last_login_at` on the people rows of that email. Those
  rows exist only where the email is a listed person, and the session is a client-person session
  there, so the field stays true to its meaning.
- **Language of the code email:** `hub_app_email_lang` also counts the workspaces the email is
  a member of.
- **Cleanup:** `hub_login_cleanup()` keeps a session whose email is staff.
- **`hub_app_hubs`:** each entry gains `"role": "client" | "staff"`. After the client entries
  (unchanged), it adds one entry per client the email can view as staff and that is not already
  listed: clients with `status = 'ativo'` in each workspace the user is a member of, filtered by
  `can_access_cliente`. Same `state` rules and same token rule as today (a client with no valid
  link is `unavailable`; no link is created). Order: client entries first, then staff entries by
  `workspace_name, client_name, cliente_id`. The top level gains `"staff": true | false`.
- **Scale:** a staff list is every client of the workspace. Add the index
  `client_hub_tokens (cliente_id, created_at DESC) WHERE is_active`. The claim
  (`hub_app_claim_client_email`) keeps running once per call and is unaffected.
- **CRM button session:** `hub_staff_session_start(p_session_hash text) RETURNS void`, granted
  to `authenticated`: inserts a `hub_sessions` row with `staff_only = true` for
  `lower(auth.users.email)` of `auth.uid()`, valid 12 hours and not renewed, when that user is
  confirmed and a member of some workspace; raises otherwise. For a `staff_only` session
  `hub_app_hubs` lists only staff entries and does not run the claim. It writes one `audit_log` row (`hub_staff.session_start`, actor = the user). It is
  not behind `HUB_APP_LOGIN`: the caller is already authenticated in the CRM.
- **`HUB_APP_LOGIN` off:** `app_request_code` and `app_verify_code` stay off for everyone, so
  nobody new logs in without a link. `app_hubs` still serves an existing session whose email is
  staff, returning staff entries only (the switcher needs it); for any other session it answers
  the same 401 as today. The CRM button keeps working.

### 4. Web Hub

- **Account session.** A second storage key, `mesaas:hub-account-session`, holds a session that
  is not tied to a link (from the login page or the CRM button). A staff-bound account session (from the CRM button) is sent
  in preference to a per-link entry, so a leftover client login on that link never turns "Ver
  como cliente" into the client. Otherwise the per-link entry is used when there is one, else
  the account session. A `login_required` on a link clears only that link's entry. The account
  session is cleared by logout or when `app_hubs` answers 401. Requirement for the builder: a
  dead account session must not lock anyone out of a link they could otherwise open, and must
  not keep being sent forever.
- **Login page:** route `/hub/entrar` (add the rewrite in `vercel.json` before the catch-all and
  confirm `hub` cannot be a workspace slug; if it can, the builder picks another path and says
  so). Email, then code, using `app_request_code` and `app_verify_code`; then the list from
  `app_hubs`, grouped by agency, staff entries marked "Equipe"; picking one opens its link. It
  works for clients too. In the web Hub's own look. With `HUB_APP_LOGIN` off the page behaves
  the same and no code arrives (the answers are identical on purpose, so the page cannot tell).
- **Staff mode in the shell,** when `viewer.kind === "staff"`:
  - a fixed banner: "Você está vendo este Hub como equipe. Somente leitura." with the team
    member's name;
  - a client switcher in the shell (sidebar on desktop, account menu on mobile): the staff
    entries of `app_hubs`, searchable, grouped by agency when there is more than one; choosing
    one navigates to that client's link and keeps the current section when it exists there;
  - every control that writes is disabled or hidden. Two layers: every path that sends a
    non-GET request to a `hub-*` function refuses it in staff mode before it leaves the browser
    (the shared helper in `apps/hub/src/api.ts`, the direct `fetch` calls in
    `apps/hub/src/services/postReferences.ts`, and uploads to presigned URLs); `hub-auth` is
    the only exemption (the switcher and logout use it). And each page hides or
    disables its primary actions (approve, ask for changes, comment, send message, answer
    briefing, new idea and its uploads, agenda reply and reschedule, edit suggestion, media
    notes, references, linha editorial decisions, reorder);
  - the Mensagens page does not call `/seen`;
  - "Sair do modo equipe" in the account menu clears the account session.
- A link opened with no session behaves as today.

### 5. CRM

A "Ver como cliente" button on the client's Hub area (the Acesso page and the Hub tab header;
the builder places it where the existing "open Hub" affordance is). It is enabled when the
client has an active link. On every click: create a random token, call `hub_staff_session_start` with
its hash, store the token as the account session (replacing any previous one), and open the
client's Hub link in a new tab. The stored record carries the CRM user's id; the CRM removes it
on logout and when the signed-in user changes. A session from the Hub's own login page is never
reused by the CRM button. In production the CRM writes the Hub's
storage key directly (same origin). In dev, where the origins differ, the builder chooses the
handoff (for example a one-time URL fragment the Hub reads and removes) and keeps a session
token out of query strings and logs. Visible to every member who can open that client.

### 6. App (changes to the approved app spec)

These land in the app's own PRs, not here:

- The Hubs list ("Meus Hubs") groups staff entries under the agency with an "Equipe" tag, and is
  searchable when it has more than eight entries.
- In staff mode the app shell shows the read-only banner, and the switcher is the Hubs list.
- Native screens take the same read-only flag: actions hidden or disabled.
- Push (PR 2): a staff session never registers a device for a client's notifications.

### 7. Things the app spec must also record (from PR 1 as built)

`hub_app_hubs` checks the pause before the plan feature; a person on a paused workspace can log
in; the `HUB_APP_LOGIN` switch; `hub_people_remove` sets the auto-add marker for the client's
own email. And from this spec: a team member's address is not auto-added (section 1).

## Delivery order

1. **S1, backend** (after PR 1 merges; new migration, PR 1's is not reopened): sections 1 to 3,
   `viewer` in `hub-bootstrap`. Deploy: migration, then `hub-auth` and the 18 `hub-*`. Between
   the migration and the functions, a staff session sent to an old function is treated as no
   person: on an open-link Hub that is the plain client view the link already gives, and with
   the switch on or in app mode it is `login_required`. Nothing claims read-only until S2 ships
   the staff UI, and S2 requires every S1 function to be deployed first.
2. **S2, web and CRM:** section 4 and 5. Needs S1 deployed.
3. App: section 6 inside the app PRs (PR 3 onward), which now depend on S1.

## Test focus

- An email that is a listed person on client A and staff of A's workspace: person on A, staff on
  the workspace's other clients, one entry per client in `app_hubs`.
- A restricted member (`client_scope = 'atribuidos'`): only assigned clients listed; a direct
  request to another client's Hub with their session is `login_required` (switch on or app
  mode) or plain client view with no `staff` (switch off).
- Removal from the workspace or from a client between two requests: the second request has no
  `staff`.
- Every non-GET `hub-*` route answers 403 `staff_read_only` for a staff session, and writes
  nothing; the same route still works for a client session.
- `hub-bootstrap` as staff does not move `client_hub_tokens.expires_at`.
- An unconfirmed `auth.users` email is not staff.
- A `staff_only` session on a client where its email is a listed person: staff, read only,
  never the person. On a client it cannot view: `login_required` with the switch off.
- A client with an empty list whose `clientes.email` is a team member's address: not claimed.
- `HUB_APP_LOGIN` off: `app_hubs` serves a staff session (staff entries only) and refuses a
  client session; the two login actions answer as off.
- In staff mode on the web, `app_hubs` and logout still work; a reference upload does not start.
- A staff-only email (on no people list) gets a session from `hub_app_login_verify`.
- A restricted member opening another client's link with their session, switch off:
  `login_required`, not the client view.
- CRM user B on a browser that holds user A's staff session: the button creates a new session
  for B; A's token is not used. CRM logout removes the record.
- `hub_login_cleanup` keeps a staff session and still removes a true orphan.
- Enumeration: `app_request_code` answers the same bytes for a staff email.
- Web: a `login_required` on one link does not clear the account session; logout clears it.
- Client regression: every existing Hub and hub-auth test passes unchanged.

## Open questions for the owner

None.

## Left to the builder

- Function and file names beyond those given; where exactly the CRM button and the switcher sit.
- The dev-only session handoff between origins.
- Banner and switcher styling in the web Hub's look (mockups show the intent).
- English copy.

## As built

Where the shipped code differs from the text above.

**S1 (backend, PR #904)**

- An expired `staff_only` session stays 7 days in `hub_sessions` and is answered `staff_denied`, so it becomes `login_required`, never an anonymous visit through the link.
- `hub_staff_session_start` refuses (42501, generic message) an email that already has 20 live `staff_only` sessions, and first deletes its own sessions expired for more than 7 days.
- The claim (`_hub_app_claimable`) skips any `workspace_members` row, confirmed or not, banned or not; the strict filters live only in `_hub_staff_user`.
- `app_hubs` with `HUB_APP_LOGIN` off never lists a client where the email is a listed person, and reads an RPC error as the 401 of a missing session.
- `staff_only` rows are never deleted early, neither by `hub_login_cleanup` nor by `hub_people_remove`; `hub_people_remove` also spares the email + code sessions of staff.

**S2 (Hub web and CRM)**

- The "encerrada" screen (with a way to continue) replaces the portal when: a CRM session is refused (401); a login session, or the link's own entry, is refused on a link whose cached bootstrap said staff (an e-mail that is also staff); a bootstrap sent with the CRM session answers 200 without a staff `viewer` (the server forgot the `staff_only` row 7 days after it expired, and an unknown session on an open Hub reads as anonymous); or, in staff mode, another tab removes the account session. Nothing is retried without the session until the person clicks, and nothing is cleared except by the switcher's `app_hubs` 401, which clears the refused `login` session right away (see below). The screen says to reopen from the CRM only for a CRM session; otherwise it says to sign in again. Continue clears the refused session (the account session, or the link's entry) only while it is still the refused one; when the refused token is unknown it skips the stored one on that link instead, so it never sends the refused session there again. Another tab replacing the account session re-derives the viewer.
- "Visualizar" stays beside the new "Ver como cliente" button and still opens the link as an anonymous visitor.
- The button lives only on the Acesso page, which is behind `HubRoleGate`: members without `configuracoes:editar` do not see it. Spec section 5 asks for every member who can open the client (open owner decision below).
- Dev only (`import.meta.env.DEV`, read directly on both sides): the CRM rewrites the Hub origin to port 5175 (or `VITE_HUB_DEV_ORIGIN`), writes the `#staff=` fragment, and the Hub reads it. A production CRM given a Hub URL on another origin refuses before creating the session (generic error toast, tab closed) and never puts the token in a URL; a production Hub leaves a `#staff=` fragment untouched and never stores or sends it.
- The client's "Sair" signs the person out of the link: it ends and clears the session sent and, when a `login` account session is stored, that one too (it would be sent next); a `crm` record is cleared only when it was the session sent. `/hub/entrar` drops every cached query whenever it sets or clears the account session, so a link opened afterwards never reuses a bootstrap loaded under another session. An `app_hubs` 401 clears a `login` account session only while it is still the token that was sent, never a `crm` record; when that session was backing the current staff view, the view ends on the "encerrada" screen.
- `InstagramGrid` in `packages/ui` gained an optional `readOnly` prop.
- The CRM clears the `crm` account record when the user changes, on sign-out and on a cold start whose `getSession()` returns no session and no error (auth-js returns `session: null` with an error, and keeps the stored session, when a refresh fails on the network).
- `fetchAllowlist.test.ts` is a textual scan of `apps/hub/src`, not a guarantee: it flags the usual spellings of `fetch` (direct, `window.`/`globalThis.`, `?.(`, `.call`/`.apply`/`.bind`, aliases), `XMLHttpRequest` and `sendBeacon` outside an allowlist, and pins the number of call sites in each allowlisted file. Pages read `useReadOnly()`.

**Open owner decisions**

- "Visualizar" still opens an anonymous view, which on a Hub without "Exigir login" is the client view with working buttons. Making it open the staff view is a product change.
- `/hub/entrar` does nothing in production until `HUB_APP_LOGIN=on`, and that switch also opens the client app login.
- Agents (no `configuracoes:editar`) do not see the button, against section 5.
- Copy in staff mode: nothing replaces the Mensagens composer, and the empty state still says "Envie a primeira!".
