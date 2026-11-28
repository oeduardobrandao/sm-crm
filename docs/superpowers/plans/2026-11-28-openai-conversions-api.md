# ChatGPT ads Conversions API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send `registration_completed`, `trial_started` and `subscription_created` to OpenAI's Conversions API from the server, consent-gated and deduplicated with the browser pixel.

**Architecture:** Database triggers enqueue one row per conversion into `openai_ads_events` in the same transaction as the conversion. A cron edge function (`openai-capi-cron`) claims rows with an atomic lease, re-checks consent and POSTs one event per request. The browser records consent server-side (`ads_consent`) at signup and on consent changes, and sends the same hashed event ids from the pixel.

**Tech Stack:** Postgres (plpgsql triggers, SECURITY DEFINER RPCs, pg_cron), Deno edge functions, React 19 + Vitest, psql entitlement suites.

**Spec:** `docs/superpowers/specs/2026-11-28-openai-conversions-api-design.md` (read it first; this plan does not repeat its reasoning).

## Global Constraints

- Branch `claude/openai-capi`. Migrations `20261216000001_openai_ads_capi.sql` and `20261216000002_schedule_openai_capi_cron.sql` (above main's tail `20261214000001`; renumber if main moves).
- New tables `ads_consent`, `ads_consent_pending`, `openai_ads_events`: RLS on, `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (name roles explicitly), service_role only.
- Event keys exactly `registration:<user_id>`, `trial:<workspace_id>`, `subscription:<workspace_id>`. Wire id = lowercase SHA-256 hex of the key, on both channels.
- Endpoint `https://bzr.openai.com/v1/events?pid=<OPENAI_PIXEL_ID>`, header `Authorization: Bearer <OPENAI_CAPI_KEY>`, body `{ "integration_source": "mesaas", "events": [event] }`, `action_source: "web"`, `source_url: "https://www.mesaas.com.br/"`, `AbortSignal.timeout(10_000)`.
- Expiry 6 days 20 hours after `occurred_at`; stale lease 10 minutes; max 20 network attempts; purge terminal rows 90 days after `occurred_at`.
- Kill switch `OPENAI_CAPI_SEND`: only the exact string `on` sends.
- Cron auth `timingSafeEqual(req.headers.get("x-cron-secret") ?? "", CRON_SECRET)` before any DB work; deploy `--no-verify-jwt`.
- Never log contact data, hashes, the API key or response bodies; generic errors.
- No em-dashes in user-facing copy. Portuguese UI copy.

## Review Focus

1. A Stripe-to-Pagar.me 12x switch (`switched_from_stripe_subscription_id` set, provider id changes) must NOT enqueue `subscription_created`. Test in Task 2.
2. A workspace with history (`ever_subscribed_at` set, or a provider id already present in OLD) that binds again must not enqueue. Test in Task 2.
3. A browser with no stored consent (`getConsent()` null) signing in must not call `set_ads_consent`. Test in Task 6.
4. A revoke between claim and POST: the sender's pre-POST re-read must stop the send. Test in Task 4.
5. Hostile `ads` metadata (huge strings, objects, non-boolean `granted`) is sanitized and never blocks signup. Test in Task 1.

---

### Task 1: Consent storage, signup stash and registration enqueue

**Files:**
- Create: `supabase/migrations/20261216000001_openai_ads_capi.sql` (this task writes the consent and outbox sections; Tasks 2-3 append to the same file)
- Create: `supabase/tests/entitlements/99_openai_ads.sql`

**Interfaces:**
- Produces tables:
  - `ads_consent(user_id uuid PK references auth.users on delete cascade, granted boolean not null, oppref text, obref text, updated_at timestamptz not null default now())`
  - `ads_consent_pending(user_id uuid PK, ads jsonb not null, created_at timestamptz default now())`
  - `openai_ads_events(id bigserial PK, event_key text not null constraint openai_ads_events_event_key_key unique, event_type text not null check (event_type in ('registration_completed','trial_started','subscription_created')), user_id uuid not null references auth.users on delete cascade, workspace_id uuid, amount_cents int, currency text, occurred_at timestamptz not null default now(), status text not null default 'pending' check (status in ('pending','processing','sent','skipped','failed')), claimed_at timestamptz, attempts int not null default 0, next_attempt_at timestamptz not null default now(), last_error text, sent_at timestamptz, created_at timestamptz not null default now())` + index on `(status, next_attempt_at)`.
- Produces functions:
  - `ads_sanitize(p jsonb) returns jsonb`: `{granted: boolean, oppref: text|null, obref: text|null}`; `granted` true only for JSON `true`; ids kept only if string, ≤ 200 chars, `^[A-Za-z0-9._~-]+$`; ids dropped when not granted. Non-object → `{granted:false}`.
  - `_openai_ads_enqueue(p_key text, p_type text, p_user uuid, p_workspace uuid, p_amount int, p_currency text) returns void`: reads `ads_consent.granted` for `p_user`; inserts `status = 'pending'` when true, else `status = 'skipped', last_error = 'no_consent'` (consent at the moment of the conversion; a later grant never releases it). `ON CONFLICT ON CONSTRAINT openai_ads_events_event_key_key DO NOTHING`, all inside `BEGIN ... EXCEPTION WHEN OTHERS THEN RAISE WARNING`. Used by Tasks 2-3.
  - `set_ads_consent(p_granted boolean, p_oppref text, p_obref text) returns void`: SECURITY DEFINER, `GRANT EXECUTE TO authenticated` only, acts on `auth.uid()` (null → raise). Upserts through `ads_sanitize`; on false nulls ids and sets the user's `pending`/`processing` rows to `skipped` with `last_error = 'consent_revoked'`.
- Triggers on `auth.users` (names chosen for alphabetical order; acquisition's are `aaa_acquisition_stash` / `zzz_acquisition`):
  - `on_auth_user_created_aab_ads_stash` BEFORE INSERT OR UPDATE OF raw_user_meta_data: removes `ads`; on INSERT stores `ads_sanitize(ads)` in `ads_consent_pending`. Wrapped so errors only WARN.
  - `on_auth_user_created_zzzz_ads` AFTER INSERT: moves pending → `ads_consent`; if `raw_user_meta_data->>'conta_id'` is null (not an invite) enqueues `registration:<id>` with `user_id = NEW.id`. Errors only WARN.
  - On `auth.identities` BEFORE INSERT OR UPDATE: remove `ads` from `identity_data` (mirror `strip_identity_acquisition`).

- [ ] **Step 1: Write the failing entitlement suite `99_openai_ads.sql`** (header comment in Portuguese listing what it proves, `\i _helpers.sql`, `et_grant_hosted_parity()` before raw selects as authenticated). Cases for this task:
  1. Owner signup with `ads: {granted: true, oppref: "opp_1", obref: "ob-1"}` → one `ads_consent` row (granted, both ids), one `registration:<uid>` pending event, `ads` absent from `raw_user_meta_data`, no `ads_consent_pending` row left.
  2. Signup with `ads: {granted: false, oppref: "x"}` → consent granted=false, oppref null; event written as `skipped`/`no_consent`; a later `set_ads_consent(true, ...)` does not make it `pending`.
  3. Invited signup (`conta_id` in metadata) → no event.
  4. Hostile metadata (`granted: "true"`, 500-char oppref, oppref `"a b<script>"`, `ads: "str"`) → signup succeeds; granted=false; ids null.
  5. `UPDATE raw_user_meta_data` with `ads` → key removed, no pending row.
  6. `set_ads_consent(false, null, null)` as the user → granted=false, ids null, their pending events become `skipped`/`consent_revoked`; another user's events untouched.
  7. anon and authenticated cannot select the three tables nor execute `_openai_ads_enqueue`; authenticated can execute `set_ads_consent`; anon cannot.
- [ ] **Step 2: Run it and see it fail**: `bash scripts/test-entitlements.sh 99_openai_ads` (needs local Supabase on colima). Expected: FAIL (relation `ads_consent` does not exist).
- [ ] **Step 3: Write the migration sections above.**
- [ ] **Step 4: Run the suite and the acquisition suite**: `bash scripts/test-entitlements.sh 99_openai_ads 99_workspace_acquisition`. Expected: PASS both.
- [ ] **Step 5: Commit** `feat(db): consentimento de anúncios no servidor e fila de eventos da OpenAI`.

### Task 2: Subscription enqueue (first subscription only)

**Files:**
- Modify: `supabase/migrations/20261216000001_openai_ads_capi.sql` (append)
- Modify: `supabase/functions/billing-checkout/index.ts:292` (Checkout Session create)
- Modify: `supabase/functions/stripe-webhook/index.ts:239-257` (`columns` in `syncSubscription`)
- Modify: `supabase/functions/pagarme-checkout/handler.ts:41-45` (`CheckoutContext`) and the bind columns (~595), `supabase/functions/pagarme-checkout/index.ts:74`, `supabase/functions/pagarme-checkout/logic.ts` (`buildPagarmeSubscriptionColumns` input)
- Test: `supabase/tests/entitlements/99_openai_ads.sql`, existing Deno tests for the three functions

**Interfaces:**
- Consumes: `_openai_ads_enqueue` (Task 1).
- Produces: column `workspace_subscriptions.bound_by_user_id uuid references auth.users on delete set null`; trigger `trg_workspace_subscriptions_openai_ads` AFTER INSERT OR UPDATE.
- Trigger rule: fires when `NEW.stripe_subscription_id` or `NEW.pagarme_subscription_id` is non-null, `NEW.bound_by_user_id` is non-null, `NEW.switched_from_stripe_subscription_id` is null, and either `TG_OP = 'INSERT'` or (`OLD.stripe_subscription_id IS NULL AND OLD.pagarme_subscription_id IS NULL AND OLD.ever_subscribed_at IS NULL`). Enqueues `subscription:<workspace_id>`, actor `NEW.bound_by_user_id`, `NEW.amount_cents`, `upper(NEW.currency)`.
- `billing-checkout`: add `mesaas_user_id: user.id` to the session's `metadata` (keep existing keys).
- `stripe-webhook`: `bound_by_user_id: session?.metadata?.mesaas_user_id ?? undefined` in `columns`, only when `session` is non-null (never overwrite with null on later events).
- Pagar.me: `CheckoutContext.userId: string` (from `user.id` in index.ts); bind columns include `bound_by_user_id: ctx.userId`.

- [ ] **Step 1: Add failing cases to `99_openai_ads.sql`:** (a) insert of a row with `stripe_subscription_id` + `bound_by_user_id` → one `subscription:` event with amount/currency; (b) update null→id on a row with `ever_subscribed_at` set → none; (c) update where OLD already had `stripe_subscription_id` and NEW changes it → none; (d) update setting `pagarme_subscription_id` with `switched_from_stripe_subscription_id` set → none; (e) bind without `bound_by_user_id` → none; (f) second bind same workspace → still one row.
- [ ] **Step 2: Add failing Deno assertions** in the existing tests: billing-checkout passes `metadata.mesaas_user_id`; stripe-webhook writes `bound_by_user_id` from session metadata on `checkout.session.completed` and omits it on `customer.subscription.updated`; pagarme-checkout bind columns carry `bound_by_user_id`. Find the tests with `grep -l "billing-checkout\|stripe-webhook\|pagarme-checkout" supabase/functions/__tests__/*`.
- [ ] **Step 3: Run both and see them fail**: `bash scripts/test-entitlements.sh 99_openai_ads` and `npm run test:functions`.
- [ ] **Step 4: Implement** the column, trigger and the three function changes.
- [ ] **Step 5: Run** the suite, `npm run check:functions`, `npm run test:functions`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(billing): fila do subscription_created na mesma transação do bind`.

### Task 3: Trial enqueue, claim RPC and purge

**Files:**
- Modify: `supabase/migrations/20261216000001_openai_ads_capi.sql` (append)
- Test: `supabase/tests/entitlements/99_openai_ads.sql`

**Interfaces:**
- Trigger `trg_workspaces_openai_ads_trial` AFTER UPDATE OF `reverse_trial_started_at` ON `workspaces`: when OLD is null, NEW non-null and `auth.uid()` non-null → `_openai_ads_enqueue('trial:'||NEW.id, 'trial_started', auth.uid(), NEW.id, null, null)`.
- `openai_ads_claim(p_limit int) returns table(id bigint, event_key text, event_type text, user_id uuid, amount_cents int, currency text, occurred_at timestamptz, attempts int, oppref text, obref text, email text, nome text, telefone text)`, SECURITY DEFINER, EXECUTE to service_role only. In order: delete terminal rows with `occurred_at < now() - interval '90 days'`; set non-terminal rows older than `6 days 20 hours` to `skipped`/`expired`; then claim up to `p_limit` rows (`pending` and due, or `processing` with `claimed_at < now() - interval '10 minutes'`) joined to `ads_consent` (granted) locked `FOR UPDATE OF e SKIP LOCKED` with the consent row `FOR SHARE`, set `processing`, `claimed_at = now()`, return them with `auth.users.email`, `profiles.nome`, `profiles.telefone`.

- [ ] **Step 1: Add failing cases:** trial start via `start_reverse_trial` as an eligible owner → one `trial:` event with that user; a second call → still one; a direct UPDATE as service role (no `auth.uid()`) → none. Claim: returns only granted users' due rows with identity columns; marks them `processing`; a second claim in the same test returns none; a 15-minute-old `processing` row is reclaimed; an 8-day-old pending row becomes `skipped`; a 100-day-old `sent` row is deleted; a trial or subscription enqueued while the actor has no granted consent is `skipped`/`no_consent`.
- [ ] **Step 2: Run and see it fail**, **Step 3: implement**, **Step 4: run** `bash scripts/test-entitlements.sh 99_openai_ads 99_reverse_trial` (or the reverse-trial suite's actual name) → PASS.
- [ ] **Step 5: Commit** `feat(db): fila do trial_started e claim com lease`.

### Task 4: Shared payload module and the sender function

**Files:**
- Create: `supabase/functions/_shared/openai-ads.ts`
- Create: `supabase/functions/_shared/openai-ads-fixtures.json`
- Create: `supabase/functions/openai-capi-cron/handler.ts`, `supabase/functions/openai-capi-cron/index.ts`
- Test: `supabase/functions/__tests__/openai-ads_test.ts`, `supabase/functions/__tests__/openai-capi-cron_test.ts`

**Interfaces:**
- `_shared/openai-ads.ts`:
  - `normalizeAdsEmail(raw: string | null | undefined): string | null`, `normalizeAdsPhone(...)`, `normalizeAdsName(...)`: same rules as `apps/crm/src/lib/openaiAdsLoader.ts` (copy the semantics; the fixtures enforce parity).
  - `sha256Hex(value: string): Promise<string>`.
  - `buildCapiEvent(row: ClaimedRow): Promise<CapiEvent>` where `ClaimedRow` mirrors the claim RPC's columns. Output: `{ id: sha256Hex(event_key), type, timestamp_ms, action_source: "web", source_url: "https://www.mesaas.com.br/", oppref?, user: { obref?, emails_sha256?, phone_numbers_sha256?, external_ids_sha256: [sha256(user_id)], first_names_sha256?, last_names_sha256? }, data }`; `data` = `{type:"customer_action"}` / `{type:"plan_enrollment"}` / `{type:"plan_enrollment", amount, currency}` (amount only when both present). Omit empty fields.
- `openai-ads-fixtures.json`: `{ "email": [[in, out]...], "phone": [...], "name": [...] }` including `"(11) 98765-4321" → "5511987654321"`, `"14155552671" → "14155552671"`, `"O'Connor" → "oconnor"`, `"José" → "josé"`, `"  Test@Example.com " → "test@example.com"`.
- `handler.ts`: `runOpenAiCapiCron(deps: CapiDeps): Promise<CapiReport>` with `CapiDeps = { claim(limit: number): Promise<ClaimedRow[]>; isGranted(userId: string): Promise<boolean>; mark(id: number, patch: RowPatch): Promise<void>; post(body: unknown): Promise<{ status: number; retryAfter: string | null }>; now(): Date; send: boolean; configured: boolean }` and `CapiReport = { skipped?: "not_configured" | "switch_off"; sent: number; failed: number; retried: number; deferred: number }`. Batch limit 50.
  - Per row: `isGranted` false (revoked after the claim) → `mark(skipped, last_error 'consent_revoked')`; else POST `{integration_source:"mesaas", events:[event]}`; 2xx → `sent`, `sent_at`; 429 → `pending`, `attempts+1`, `next_attempt_at` from `Retry-After` (seconds or HTTP date) else backoff, then stop the run; other 4xx → `failed`, `last_error = "http_<code>"`; 5xx/throw → `pending`, `attempts+1`, backoff `min(2^attempts minutes, 6h)`; `attempts+1 >= 20` → `failed`.
- `index.ts`: cron auth (Global Constraints), `configured = !!OPENAI_CAPI_KEY && !!OPENAI_PIXEL_ID`, `send = Deno.env.get("OPENAI_CAPI_SEND") === "on"`, wires `claim` to `svc.rpc("openai_ads_claim", {p_limit})`, `mark` to an update filtered by `id` and `status = 'processing'`, `post` to `fetch` with the timeout. Report failures with `reportCronFailure` like `lifecycle-email-cron`.

- [ ] **Step 1: Write failing tests.** `openai-ads_test.ts`: every fixture pair; `buildCapiEvent` for each type (exact object, ids are SHA-256 of the key and user id, amount only with currency, no raw email/phone/name anywhere in `JSON.stringify(event)`). `openai-capi-cron_test.ts`: not configured → `skipped:not_configured`, `claim` never called; switch off → `skipped:switch_off`, `claim` never called; 2xx → `sent`; revoke between claim and POST (`isGranted` false) → no `post`, row `skipped`/`consent_revoked`; 429 with `Retry-After: 120` → pending at now+120s and remaining rows not posted; 400 → `failed`/`http_400`; 503 → `pending`, attempts+1; 503 at attempts 19 → `failed`; thrown timeout → `pending`.
- [ ] **Step 2: Run** `deno test --no-check supabase/functions/__tests__/openai-ads_test.ts supabase/functions/__tests__/openai-capi-cron_test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement the four files.**
- [ ] **Step 4: Run** the two tests, `npm run check:functions`, `npm run test:functions` → PASS.
- [ ] **Step 5: Commit** `feat(edge): openai-capi-cron envia conversões à Conversions API`.

### Task 5: Cron schedule migration

**Files:**
- Create: `supabase/migrations/20261216000002_schedule_openai_capi_cron.sql`

- [ ] **Step 1: Write it** as a copy of `20260803000005_schedule_loops_sync_cron.sql` with job name and path `openai-capi-cron`, schedule `'*/15 * * * *'`, and a header comment: apply only after the function is deployed.
- [ ] **Step 2: Run** `npm run test:db` if Docker is up (or rely on CI) and the migration guard: `ls supabase/migrations | cut -d_ -f1 | sort | uniq -d` → empty.
- [ ] **Step 3: Commit** `chore(cron): agenda o openai-capi-cron`.

### Task 6: Browser: signup metadata, consent sync, pixel ids

**Files:**
- Modify: `apps/crm/src/lib/openaiAdsLoader.ts` (add `signupAdsMetadata`)
- Create: `apps/crm/src/lib/adsConsentSync.ts`
- Modify: `apps/crm/src/context/AuthContext.tsx` (one effect)
- Modify: `apps/crm/src/lib/supabase.ts:244-258` (`signUp` meta type gets `ads?: SignupAds`)
- Modify: `apps/crm/src/pages/login/LoginPage.tsx:~280` (pass `ads`)
- Modify: `apps/crm/src/lib/googleAdsLoader.ts:133-180` (`rememberCheckoutValue`, `reportPurchaseConversion`) and its callers in `CobrancaPage.tsx` (lines ~298, ~324) and `ComecarPage.tsx` (where checkouts start)
- Modify: `apps/crm/src/components/layout/useReverseTrialStart.ts:72`, `apps/crm/src/components/billing/TrialNudgeCard.tsx:90`
- Test: `apps/crm/src/lib/__tests__/adsConsentSync.test.ts`, `apps/crm/src/lib/__tests__/openaiAdsLoader.test.ts`, `apps/crm/src/lib/__tests__/googleAdsLoader.test.ts`, plus a parity test `apps/crm/src/lib/__tests__/openaiAdsParity.test.ts` reading `supabase/functions/_shared/openai-ads-fixtures.json`

**Interfaces:**
- `type SignupAds = { granted: boolean; oppref?: string; obref?: string }`; `signupAdsMetadata(): SignupAds`: `granted = getConsent()?.marketing === true`; when granted, `oppref` = captured click id or `__oppref` cookie, `obref` = `__obref` cookie (omit missing).
- `adsConsentSync.ts`:
  - `SYNCED_KEY = (uid: string) => \`mesaas:ads-consent-synced:${uid}\``, `PENDING_REVOKE_KEY = 'mesaas:ads-consent-pending-revoke'`.
  - `syncAdsConsent(args: { userId: string | null; consent: Consent | null; native: boolean; rpc: (granted: boolean, oppref: string | null, obref: string | null) => Promise<void> }): Promise<void>`:
    - native → return.
    - signed out: consent marketing false (explicit) → write pending revoke `{at: ISO}`; marketing true → clear it; null → nothing.
    - signed in: pending revoke present → `rpc(false, null, null)`, on success clear it and set synced=`false`; then if consent non-null and `String(consent.marketing)` differs from synced → `rpc(marketing, ids…)`, on success store synced. Null consent → no call. Failures leave state untouched (retry next run). All storage access in try/catch.
- `AuthContext`: `useEffect(() => { void syncAdsConsent({ userId, consent, native: isNativeApp(), rpc: (g,o,b) => supabase.rpc('set_ads_consent', {p_granted:g, p_oppref:o, p_obref:b}).then(({error}) => { if (error) throw error; }) }); }, [userId, consent?.marketing, consent === null])` using the existing `useConsent()`.
- `rememberCheckoutValue(cents, currency = 'brl', workspaceId?: string | null)` also stores `CHECKOUT_WORKSPACE_KEY`; `reportPurchaseConversion()` reads it, clears it, and passes `{ eventId: \`subscription:${ws}\` }` to `trackOpenAiAdsEvent` when present.
- Trial calls: `trackOpenAiAdsEvent({...trial_started}, { eventId: \`trial:${ws}\` })` where `ws` is `profile?.conta_id` captured before `startReverseTrial` is awaited; no `ws` → no eventId.

- [ ] **Step 1: Write failing tests.** `adsConsentSync.test.ts`: native → no rpc; signed in + null consent → no rpc (Review Focus 3); signed in + marketing true, nothing synced → `rpc(true, ...)` and synced stored; same again → no rpc; signed out + revoke → pending stored; next sign-in → `rpc(false,null,null)` first and pending cleared; signed out revoke then signed-out grant → pending cleared; rpc rejects → synced unchanged. `openaiAdsLoader.test.ts`: `signupAdsMetadata()` granted with cookies/click id; not granted → `{granted:false}` only. `googleAdsLoader.test.ts`: remembered workspace id → `subscription_created` measured with `event_id = sha256('subscription:ws-1')`; none → no event_id; key cleared after report. Parity: loader normalizers match every fixture pair.
- [ ] **Step 2: Run** `TZ=UTC npx vitest run adsConsentSync openaiAds googleAdsLoader` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same plus `LoginPage AuthContext CobrancaPage ComecarPage useReverseTrialStart TrialNudgeCard` → PASS; the five `tsc` commands → clean; `npx eslint` and `npx prettier --check` on changed files → clean.
- [ ] **Step 5: Commit** `feat(crm): consentimento de anúncios no servidor e ids de deduplicação no pixel`.

### Task 7: Privacy copy, docs and runbook

**Files:**
- Modify: `apps/crm/src/pages/lgpd/LgpdPage.tsx:445`, `apps/crm/src/pages/politica-privacidade/PoliticaPage.tsx:~209`, `apps/crm/src/pages/en/PrivacyPageEn.tsx:55,264`
- Modify: `CLAUDE.md` (env vars `OPENAI_CAPI_KEY`, `OPENAI_PIXEL_ID`, `OPENAI_CAPI_SEND`; add `openai-capi-cron` to the `--no-verify-jwt` list; a Gotchas bullet with the deploy order and rollback from the spec)

- [ ] **Step 1: Copy.** PT (LGPD and Política): add "Esses mesmos eventos também são enviados pelo nosso servidor, com os mesmos dados e o mesmo consentimento. Se você revogar sem estar logado, a revogação vale a partir do próximo login neste navegador." EN: "Our server also sends these same events, with the same data and the same consent. A revoke made while signed out takes effect at your next sign-in in that browser."
- [ ] **Step 2: Run** `TZ=UTC npx vitest run Lgpd Politica PrivacyPage cssSplitBoundary` → PASS; prettier on the files.
- [ ] **Step 3: Commit** `docs: privacidade e CLAUDE.md da Conversions API`.

### Task 8: Full verification

- [ ] **Step 1:** `npm run lint`, `npm run format:check`, the five `tsc` commands, `TZ=UTC npm run test`, `npm run check:functions`, `npm run test:functions`, `bash scripts/test-entitlements.sh` (all suites). Expected: all pass; paste failures verbatim if any.
- [ ] **Step 2:** Do NOT deploy. The deploy order (spec "Deploy order") needs the user: migration → functions with `OPENAI_CAPI_SEND` off (secrets via `--env-file`) → schedule migration → merge → Vercel prod live → synthetic `validate_only` request → switch on.
