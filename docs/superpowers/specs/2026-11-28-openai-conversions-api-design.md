# ChatGPT ads: Conversions API (server-side events)

Status: awaiting approval · 2026-11-28 · Part B of the Ads Manager warnings work (Part A = PR #902)

## Intent

Count the ChatGPT-ad conversions the browser pixel misses. The pixel only reports a
subscription when the checkout return page loads in the same browser with the pixel reachable.
It misses tabs closed before the return, checkouts finished on another device, and ad blockers
that block `bzr.openai.com`. Our server already knows when these conversions happen, so it
reports them to OpenAI's Conversions API too. OpenAI deduplicates the two channels by event id.
Clearing the "no recent server-to-server events" warning comes as a side effect; it is not the
goal.

## Goals

- Send `registration_completed`, `trial_started` (reverse trial) and `subscription_created`
  from the server, once per conversion, with the same dedup id the pixel sends.
- Only for people whose consent state would let the pixel fire at the moment of the
  conversion (decision: option A, consent only). A later grant does not release an earlier
  conversion; a later revoke stops anything not yet sent.
- Carry the click id (`oppref`) and the pixel's browser id (`obref`) so OpenAI can attribute
  the conversion to the ad click, plus the person's own hashed email, phone, name and user id.

## Non-goals

- Counting people who declined advertising cookies (option B, "legitimate interest"): rejected,
  it reverses what the banner promises.
- Renewals, upgrades, and a re-subscription after churn: only a workspace's first subscription
  counts (decided). The pixel's re-subscription event carries the same id, so OpenAI drops it too.
- Meta CAPI or Google offline conversions. The outbox could host them later; not now.
- IP address and user agent. Supabase Auth signups never pass through our code, so we don't
  have them at signup, and capturing them would mean a new signup path.

## Anti-goals (failure even if it "works")

- Any event for someone without consent, or claimed after a revoke the server has learned about
  (see "Revoke vs. an event already being sent" for the one bounded window).
- Using one person's consent or identity for another person's conversion.
- Any data about the agency's clients, or any raw (unhashed) contact data, leaving our servers.
- Double counting: a server event that OpenAI cannot pair with the pixel event for the same
  conversion.
- A failing OpenAI call that breaks or delays a Stripe/Pagar.me webhook, a checkout or signup.

## Constraints found in the code

- Cookie consent lives only in the browser (`localStorage consent_v1`, `lib/consent.ts`).
  `profiles.marketing_opt_in` is the e-mail checkbox, not this. The iOS app always records
  `marketing: false` and never loads ad tags (ATT). The US site defaults `marketing: true`
  (`usConsentDefault.ts`, opt-out) unless GPC is on.
- The `oppref` value is never stored. `lib/acquisition.ts` and `workspace_acquisition` keep
  only the param name. The SDK keeps the value in the `__oppref` cookie (30 days) and the
  browser id in `__obref`, both on our origin.
- Subscription history: `workspace_subscriptions` keeps `stripe_subscription_id` /
  `pagarme_subscription_id`, and `ever_subscribed_at` was backfilled for historical Stripe
  subscriptions and is written by Pagar.me (Stripe does not write it going forward).
- `start_reverse_trial` is a SQL RPC called from the browser (`auth.uid()` is the actor).
- `billing-checkout` and `pagarme-checkout` both know the authenticated caller.
- Signup metadata is stripped by BEFORE INSERT triggers (`stash_signup_acquisition` removes
  `acq`, bridged through `acquisition_pending`); the same pattern fits a new `ads` key.
- Edge handlers that mutate state bound their remote I/O (`AbortSignal.timeout`).
- Prod and staging share one Stripe account; only prod has the pixel.

## Approaches considered

1. **Outbox table + cron (chosen).** Billing code and triggers insert one row per conversion
   into `openai_ads_events`, unique by its dedup key. A cron drains the queue, checks consent at
   send time, builds the payload and retries failures. One place for the OpenAI code; webhooks
   only do a local insert. Cost: a table, a function, a cron; events arrive up to ~15 min late.
2. **Inline calls from each webhook.** No queue, but a failed call either loses the event or
   forces a whole-webhook redelivery, the trial RPC cannot call out, and the logic spreads over
   four places.
3. **Triggers calling a function via `pg_net`.** No cron, but failures are silent and retries
   are hard to build.

Picked 1: the only one with reliable retries and a consent check at send time.

## Design

### Consent on the server

**`ads_consent`** (service role only; one row per user):
`user_id uuid PK → auth.users ON DELETE CASCADE`, `granted boolean not null`,
`oppref text null`, `obref text null`, `updated_at timestamptz`.

- **At signup:** new metadata key `ads` (`{ granted, oppref?, obref? }`), stripped from
  `raw_user_meta_data` (and `auth.identities.identity_data`) like `acq`, bridged through a
  pending table if the user row is needed. Values length-capped and charset-checked.
  `granted` = the browser's `getConsent()?.marketing === true` at submit, so a US visitor on
  the default counts as consented exactly as the pixel treats them (decided).
- **While signed in:** RPC `set_ads_consent(p_granted boolean, p_oppref text, p_obref text)`
  (SECURITY DEFINER, `authenticated`, acts on `auth.uid()` only). A revoke sets
  `granted = false` and nulls both ids.
- **Integration point (Codex P2):** a small effect in `AuthContext`, keyed on `userId` and
  `useConsent()`, not `consentEffects` (which has no user lifecycle). It calls the RPC only
  when the device holds an explicit choice (`getConsent()` not null, which includes the US
  default) and its marketing value differs from the value this device last synced for this
  user (`localStorage mesaas:ads-consent-synced:<uid>`), so devices never flip each other on
  every boot; a device only reports its own changes. On failure it keeps the old synced value
  and retries on the next consent change or boot. Never on native (`isNativeApp()`): the app's
  forced "no" is not a user choice and must not revoke what was granted on the web.
- **Amendment (2026-11-30, review of #906), two changes to the rule above:**
  - *A grant made signed in is owed until the server has it.* Before the RPC the device writes
    `mesaas:ads-consent-pending-grant:<uid>` with the `decidedAt` of that exact choice, and
    clears it on success. After a reload the grant is re-sent only for the same user and only
    while the stored consent still has that `decidedAt`, so a choice made signed out (or by
    someone else on the device) never rides it. A failed call (grant or revoke) also retries on
    the bounded timer and on `online`.
  - *An opted-out browser says "no" again.* The server row is per user, so a grant made in
    another browser used to switch conversions back on for a session with marketing off here.
    A browser holding an explicit "no" now re-sends the revoke at every sign-in on it, and
    otherwise once its last revoke (`mesaas:ads-consent-revoke-sent:<uid>`) is older than one
    hour, checked at boot and when the tab becomes visible again; never on every page load.
    This replaces "devices never flip each other": an explicit "no" on a device in use wins,
    and since grants are sent only as changes the other browser does not grant back on boot.
    Costs, accepted: up to one hour in which the other browser's grant stands, and the
    re-sent revoke skips that user's pending events and clears the click ids.
- **No choice on the device** (`getConsent()` null, e.g. a fresh Brazilian browser): never
  syncs. Signing in on a new device never revokes what another device granted.
- **Revoking while signed out (Codex P1, guarantee narrowed):** the browser cannot tell which
  account to update, so a signed-out revoke is stored as a pending revoke on the device
  (`localStorage mesaas:ads-consent-pending-revoke`, with a timestamp) and sent by the effect at
  the next sign-in on that device, before anything else. It is cleared once the RPC succeeds,
  and also when the device later makes an explicit grant (the newer choice wins). Grants made
  while signed out are not applied to whoever signs in next (only signup and signed-in changes
  grant). The guarantee is therefore: a revoke is honored from the moment the server learns it
  (immediately when signed in, at next sign-in otherwise). Events already queued for that user
  are skipped from then on. The privacy text says revoking stops new sending, which holds.

### Outbox

**`openai_ads_events`** (service role only), the outbox and the "sent once" marker:
`id bigserial`, `event_key text UNIQUE` (plain constraint, so `ON CONFLICT` can target it),
`event_type text`, `user_id uuid` (the actor: whose consent and identity apply),
`workspace_id uuid null`, `amount_cents int null`, `currency text null`,
`occurred_at timestamptz`,
`status text` (`pending` | `processing` | `sent` | `skipped` | `failed`),
`claimed_at timestamptz null`, `attempts int default 0` (network attempts only),
`next_attempt_at timestamptz default now()`, `last_error text`, `sent_at timestamptz null`,
`created_at`. No contact data is stored here: identity is read at send time.

Event keys (the pixel sends `sha256(key)` as `event_id`; the server sends the same hash as `id`):

| Event | Key | Enqueued by | `user_id` (actor) |
|---|---|---|---|
| `registration_completed` | `registration:<user_id>` | AFTER INSERT trigger on `auth.users`, non-invited signups only (same rule as acquisition) | the new user |
| `trial_started` | `trial:<workspace_id>` | AFTER UPDATE trigger on `workspaces` when `reverse_trial_started_at` goes from null to a value with `auth.uid()` set (i.e. `start_reverse_trial`) and the start is marked as web (`start_reverse_trial(p_source, p_client => 'web')` sets the transaction-local `mesaas.ads_client = 'web'`), same transaction | `auth.uid()` |
| `subscription_created` | `subscription:<workspace_id>` | AFTER INSERT/UPDATE trigger on `workspace_subscriptions` when a provider subscription id goes from null to a value, in the same transaction as the bind | the new column `workspace_subscriptions.bound_by_user_id`, written in the same statement as the bind: Stripe from `metadata.mesaas_user_id` (set on the Checkout Session by `billing-checkout`), Pagar.me from the authenticated caller |

Trials started in the iOS app are never sent (Apple ATT): the web bundle passes `p_client: 'web'` only when `!isNativeApp()`, and a start without that hint (the app, older bundles, any other value) enqueues nothing, so it fails closed.

- Actor rule (Codex P0): always the person who acted, never a looked-up owner. No actor (an
  admin action, a legacy session without the metadata) → no event.
- **First subscription only (Codex P1):** enqueue only when the workspace had no subscription
  before this one: the row is new (INSERT; one row per workspace), or, on UPDATE, the previous
  row had no `stripe_subscription_id`, no `pagarme_subscription_id` and no
  `ever_subscribed_at`. Any earlier marker blocks it. A Stripe-to-Pagar.me switch
  (`switched_from_stripe_subscription_id` set) never enqueues. A historical workspace that churns and comes
  back is therefore never enqueued, with no seed needed.
- `subscription_created` is enqueued when the subscription is created (trialing or active),
  the same moment the pixel fires on the checkout return. Amount = the plan's charged price in
  minor units (Stripe: price × quantity of the subscription item; Pagar.me: `amount_cents`), in
  the workspace's billing currency.
- **Consent at the moment of the conversion (Codex P1, third review):** the enqueue looks up
  the actor's `ads_consent`; without `granted = true` at that moment the row is written as
  `skipped` (`last_error = 'no_consent'`), so a later grant never releases an earlier
  conversion. Registration reads the consent the same signup just stored. The claim still
  requires `granted = true`, so a later revoke still stops pending rows.
- **Atomic enqueue (Codex P1):** every enqueue is a trigger or runs inside the RPC that makes
  the change, so the conversion and its outbox row commit together. No webhook does a separate
  insert that a crash could skip. The enqueue is `INSERT … ON CONFLICT (event_key) DO NOTHING`
  wrapped in an exception block that raises a WARNING, so a bug in it never rolls back a
  subscription bind, a signup or a trial start.
- The amount and currency for `subscription_created` are written by the provider code in the
  same bind statement (new columns on `workspace_subscriptions` if they don't exist yet), so
  the trigger has them.

### Sender: `openai-capi-cron`

- Edge function, cron auth via `x-cron-secret` compared with `timingSafeEqual` from
  `_shared/crypto.ts` before any database work (Codex P2), deployed `--no-verify-jwt`, scheduled every
  15 minutes by its own migration (after the function is deployed).
- Secrets `OPENAI_CAPI_KEY`, `OPENAI_PIXEL_ID`, and kill switch `OPENAI_CAPI_SEND` (`on` |
  anything else = off, read per run, no deploy to change). Off or keys unset → returns
  `skipped` and touches nothing. Queueing runs regardless, so turning it on later still sends
  what is under 7 days old.
- **Claim (Codex P1):** RPC `openai_ads_claim(p_limit int)` first marks every non-terminal
  row with `occurred_at` older than 6 days 20 hours as `skipped` (margin under OpenAI's
  7 days; expiry is enforced in the database, not only in the sender). It then takes rows with
  `status = 'pending' AND next_attempt_at <= now()`, or `processing` with `claimed_at` older
  than 10 minutes (stale lease), using `FOR UPDATE SKIP LOCKED`, and only those whose user has
  `ads_consent.granted = true`, read with `FOR SHARE` on the consent row in the same
  statement. It sets `processing` + `claimed_at` and returns the rows with their consent ids.
  Rows whose consent was revoked after enqueue are already skipped by `set_ads_consent(false)`.
  Two concurrent runs never get the same row. Every exit path writes a final or `pending`
  state.
- **Revoke vs. an event already being sent (Codex P0, partly accepted):** a revoke committed
  before the claim always wins (the claim reads consent under a row lock). A revoke that lands
  after a row was claimed can't stop that one in-flight request: holding a database lock
  across an HTTP call isn't possible from an edge function. The window is bounded by the
  10-second timeout. `set_ads_consent(false)` also moves the user's `pending` rows to
  `skipped` and the sender re-reads `granted` right before each POST, so the window is that one
  request at most.
  **Amendment (2026-11-30):** that re-read is now the RPC `openai_ads_reserve(p_id)`
  (migration `20261218000001`), called after the event is built and right before the POST. It
  answers true only when the row is still `processing` and consent is still granted, in one
  transaction with a blocking `FOR SHARE` on the consent row (lock order consent, then event,
  the same as `set_ads_consent`). This closes revoke-then-grant-again between claim and send,
  where the old read saw `granted = true` for a row the revoke had already skipped. The
  in-flight window itself stays: when the final status update matches no row, the run counts
  the send as `unrecorded` (response and log, counts only) and leaves the row as the revoke
  or the expiry wrote it.
- For each claimed row, POST `https://bzr.openai.com/v1/events?pid=<OPENAI_PIXEL_ID>` with
  `Authorization: Bearer <OPENAI_CAPI_KEY>`, `Content-Type: application/json` and
  `AbortSignal.timeout(10_000)`. Body (Codex P1, the batch envelope):
  `{ "integration_source": "mesaas", "events": [ <one event> ] }`, where the event is:
     - `id` = sha256 hex of `event_key`; `type`; `timestamp_ms` = `occurred_at`;
       `action_source: "web"`; `source_url: "https://www.mesaas.com.br/"` (origin only);
     - `oppref` from `ads_consent` when present;
     - `user`: `obref`, `emails_sha256`, `phone_numbers_sha256`, `external_ids_sha256`
       (user id), `first_names_sha256`, `last_names_sha256` (one-item lists, omitted if empty);
     - `data`: `{ type: 'customer_action' }`, `{ type: 'plan_enrollment' }`, or
       `{ type: 'plan_enrollment', amount, currency }`.
  Response handling:
  - 2xx → `sent`. 
  - **429, released rows (amendment 2026-11-30):** the rows of the claim that were not
    processed go back to `pending` with the same `next_attempt_at` as the row that got the 429,
    so the batch waits out the `Retry-After`. Rows outside that claim stay due: the next run
    may send one probe request.
  - **429** → `pending`, `next_attempt_at` = `Retry-After` or exponential
     backoff, `attempts + 1`; stop the run (Codex P1).
  - **401/403** (rotated, revoked or mistyped key) → `pending` with backoff, `attempts`
     unchanged (never `failed`; it retries until the 6d20h expiry); stop the run like 429.
  - Other 4xx → `failed` with the code (payload problem; not retried).
  - 408, 5xx, timeout or network → `pending`,
     backoff, `attempts + 1`; after 20 attempts → `failed`.
  - A run with an auth error or any row marked `failed` still answers 200, but is logged and
     sent to triage (`reportCronFailure`) with counts and short codes only: never the key, contact
     data, ids, event keys or hashes.
- Retrying after an ambiguous timeout is safe: OpenAI dedups on the same `id` (first wins).
- One event per request: volume is low and one bad event would fail a whole batch.
- Normalization and hashing in `_shared/openai-ads.ts`, mirroring the browser's
  `normalizeAdsEmail/Phone/Name`; a parity test runs the same fixtures on both sides.
- Never logs contact data, hashes, or the API key; errors go out generic.
- API contract (endpoint, plural `*_sha256` lists, `integration_source`, data types) is from
  OpenAI's docs (developers.openai.com/ads/conversions-api, supported-events). They don't state
  a dedup window. Before switching on, one manual request with `"validate_only": true` and a
  synthetic event (`id` = `validate-<timestamp>`, test identity) checks the key and payload
  shape. It never touches the outbox (Codex P2): a script, not the cron.

### Browser changes

- **Signup** (`LoginPage`): send `ads: { granted, oppref?, obref? }` in the signUp metadata.
  `oppref` from the loader's captured click id or the `__oppref` cookie; `obref` from the
  `__obref` cookie; both only when granted.
- **Consent sync**: the `AuthContext` effect above.
- **Pixel event ids (Codex P1):**
  - `trial_started` in `useReverseTrialStart` and `TrialNudgeCard`: `trial:<workspace_id>`,
    from the active workspace id `useAuth()` already exposes.
  - `subscription_created`: `rememberCheckoutValue` also stores the workspace id the checkout
    was started for (sessionStorage, next to the price), and `reportPurchaseConversion` uses
    that id on the return, never the currently active workspace (Codex P1: a workspace switch
    while the return loads can't pair the wrong events). No stored id → no `eventId` (as
    today); the server event still goes out and simply doesn't pair.
  - The trial id is taken from the workspace the start call was made for, captured before the
    call.
  - `billing-checkout` adds `mesaas_user_id` to the Checkout Session metadata.

### Retention and privacy

- `ads_consent`: ids nulled on revoke; row deleted with the user.
- `openai_ads_events`: no row stays `pending`/`processing` past 7 days (the claim skips it).
  Terminal rows (`sent`/`skipped`/`failed`) are deleted 90 days after `occurred_at` by the cron.
- Privacy pages (LGPD, Política, EN): these events are also sent by our server, with the same
  data and the same consent; a revoke made while signed out takes effect at the next sign-in.
- CLAUDE.md: env vars, deploy order, `--no-verify-jwt` list.

### Deploy order (Codex P1: never send before the browser ids are live)

1. Migration (tables, triggers, RPCs, metadata stripping, trial trigger).
   Must precede the frontend: without the stash trigger an `ads` key would stay in
   `raw_user_meta_data`.
2. Deploy `openai-capi-cron` with secrets (`--env-file`, never the command line),
   `OPENAI_CAPI_SEND` **off**; redeploy `billing-checkout`, `stripe-webhook`,
   `pagarme-checkout`.
3. Cron schedule migration (runs, finds the switch off, does nothing).
4. Merge (frontend) and wait for the Vercel production deploy.
5. One synthetic `validate_only` request, then `OPENAI_CAPI_SEND=on`.

Rollback: `OPENAI_CAPI_SEND` off first, then frontend, then functions; tables can stay.

## Decisions by the product owner

1. US opt-out default counts as consent for server events, same as for the pixel.
2. Only the first subscription per workspace counts; re-subscriptions after churn do not.

## Left to the builder

- Batch size and the exact claim RPC SQL.
- Where in `pagarme-checkout` the first-bind enqueue sits (after the CAS write succeeds).
- Test layout: Deno tests for the sender and payload, a psql entitlement suite for the
  triggers/RPCs/grants, Vitest for the browser changes.
