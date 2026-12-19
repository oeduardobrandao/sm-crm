import { createClient } from "npm:@supabase/supabase-js@2";
import { buildCorsHeaders, resolveAllowedOrigin } from "../_shared/cors.ts";
import { stripe } from "../_shared/stripe.ts";
import {
  buildCheckoutIdempotencyKey,
  checkoutTrialTag,
  resolveCheckoutSource,
  resolveReturnPaths,
} from "../_shared/trial.ts";
import { isWorkspaceOwner } from "../_shared/workspace-role.ts";
import {
  buildCheckoutSessionParams,
  customerCurrencyConflict,
  lockedCurrencyMismatch,
  parseBillingCurrency,
  pendingPagarmeAttemptBlocksCheckout,
  quarantinedAttemptBlocksCheckout,
  resolveCheckoutTrial,
  usdPriceConfigured,
} from "../_shared/billing-logic.ts";
import { createWithOptionalPromotion, resolveCampaignPromotionId } from "../_shared/campaign-discount.ts";
import { STRIPE_TIMEOUT_MS } from "../_shared/stripe-amount.ts";
import { crossProviderCheckoutBlocked } from "../_shared/pagarme-logic.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const PAID_PLANS = ["start", "pro", "max"];

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const headers = { "Content-Type": "application/json", ...corsHeaders };

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401, headers);
    const token = authHeader.replace("Bearer ", "");

    const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: { user }, error: authError } = await svc.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401, headers);

    const { data: profile } = await svc
      .from("profiles").select("conta_id").eq("id", user.id).single();
    if (!profile?.conta_id) return json({ error: "No workspace" }, 400, headers);
    const workspaceId = profile.conta_id as string;

    // Owner is checked against workspace_members for THIS workspace, never
    // against profiles.role. profiles.role is global and switch_workspace
    // rewrites conta_id/active_workspace_id without touching it, so a user who
    // owns workspace A and is an agent in workspace B kept role = 'owner' while
    // working inside B — enough to open a paid subscription charged to a
    // workspace they do not own. This client is service-role, so RLS does not
    // hide the membership row.
    const { data: membership } = await svc
      .from("workspace_members")
      .select("role")
      .eq("user_id", user.id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!isWorkspaceOwner(membership?.role as string | null | undefined)) {
      return json({ error: "Forbidden" }, 403, headers);
    }

    const body = await req.json().catch(() => ({}));
    const planId = String(body.plan_id || "");
    const interval = body.interval === "year" ? "year" : "month";
    if (!PAID_PLANS.includes(planId)) return json({ error: "Invalid plan" }, 400, headers);

    const { data: plan } = await svc
      .from("plans")
      .select("id, stripe_price_id, stripe_price_id_annual, price_usd, price_usd_annual")
      .eq("id", planId).single();

    // Fase 8: Stripe annual à vista now coexists with the Pagar.me 12x (the Fase 2 rejection
    // of interval === 'year' on a pagarme_12x_enabled plan is removed). Monthly is unaffected
    // either way.
    const priceId = interval === "year" ? plan?.stripe_price_id_annual : plan?.stripe_price_id;
    if (!priceId) return json({ error: "Plan price not configured" }, 400, headers);

    // find-or-create Stripe customer for this workspace
    const { data: subRow, error: subRowErr } = await svc
      .from("workspace_subscriptions")
      .select(
        "stripe_customer_id, stripe_subscription_id, status, ever_subscribed_at, pagarme_subscription_id, provider, cancel_at_period_end, current_period_end",
      )
      .eq("workspace_id", workspaceId).maybeSingle();

    // A failed read must DENY, not default to "no row": with the row unknown, both 409
    // guards below would silently pass and a duplicate or cross-provider checkout could
    // open against a live subscription. Fail closed with a generic 500.
    if (subRowErr) {
      console.error("[billing-checkout] subscription read failed:", subRowErr.message);
      return json({ error: "Internal server error" }, 500, headers);
    }

    // Ex-demo workspaces never get the trial; fail closed if the read fails. The reverse-trial
    // columns decide the trial end (resolveCheckoutTrial).
    const { data: trialWs, error: trialWsErr } = await svc
      .from("workspaces")
      .select("demo_created_at, plan_source, reverse_trial_ends_at, reverse_trial_started_at, billing_currency")
      .eq("id", workspaceId)
      .abortSignal(AbortSignal.timeout(10_000)).single();
    if (trialWsErr) {
      console.error("[billing-checkout] workspace read failed:", trialWsErr.message);
      return json({ error: "Internal server error" }, 500, headers);
    }
    // Every refusal below runs with the currency as READ here; it is only locked
    // (billing_currency_lock) right before the Stripe customer, so a refused checkout never
    // locks it. Fail closed on an unknown value.
    const currency = parseBillingCurrency(trialWs?.billing_currency);
    if (!currency) {
      console.error(
        "[billing-checkout] unexpected billing currency:",
        String(trialWs?.billing_currency),
      );
      return json({ error: "Internal server error" }, 500, headers);
    }
    // A workspace mid-subscription belongs in the billing portal, not a second
    // checkout. Without this, a stale tab could open a duplicate subscription
    // against the same customer.
    if (
      subRow?.status === "active" || subRow?.status === "trialing" ||
      subRow?.status === "past_due" || subRow?.status === "unpaid"
    ) {
      return json({ error: "Este workspace já tem uma assinatura ativa." }, 409, headers);
    }

    // A row owned by Pagar.me that is still in force (past_due) or canceled but paid through
    // must not open a Stripe checkout: the resulting checkout.session.completed bind would be
    // DENIED by canWebhookWrite (cross-provider in-force/paid-through beats isAuthorizedBind),
    // leaving a paid Stripe subscription bound to nothing. Refuse up front. active/trialing/
    // past_due/unpaid of ANY provider is already refused above; this only adds the cross-provider
    // paid-through case.
    if (crossProviderCheckoutBlocked("stripe", subRow, new Date())) {
      return json(
        { error: "Este workspace tem uma assinatura parcelada vigente. Gerencie o plano atual em Plano e Cobrança." },
        409,
        headers,
      );
    }

    // Fase 8 cross-provider race narrower: a Pagar.me checkout for this workspace mid-flight
    // (attempt still "pending") might bind any moment now, so opening a Stripe session in
    // parallel risks both providers granting a subscription. Bounded, best-effort read; a
    // read ERROR fails OPEN (proceeds) -- availability over closing a seconds-wide window that
    // the Fase 4 webhook deny+cancel hardening backstops anyway.
    const { data: pendingAttempt, error: pendingAttemptErr } = await svc
      .from("pagarme_checkout_attempts")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("state", "pending")
      .limit(1)
      .abortSignal(AbortSignal.timeout(10_000))
      .maybeSingle();
    if (pendingAttemptErr) {
      console.warn(
        "[billing-checkout] pending pagarme attempt read failed, proceeding (fail-open):",
        pendingAttemptErr.message,
      );
    }
    if (pendingPagarmeAttemptBlocksCheckout(!!pendingAttempt, pendingAttemptErr)) {
      return json(
        {
          error:
            "Outra tentativa de pagamento está em andamento. Aguarde alguns instantes e tente de novo.",
        },
        409,
        headers,
      );
    }

    // Quarentena (spec do switch, decisao 10): cobranca possivelmente nao estornada em
    // revisao manual bloqueia AMBOS os providers. Fail closed no erro de leitura.
    const { data: quarantinedAttempt, error: quarantinedErr } = await svc
      .from("pagarme_checkout_attempts")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("state", "quarantined")
      .limit(1)
      .abortSignal(AbortSignal.timeout(10_000))
      .maybeSingle();
    if (quarantinedErr) {
      console.error(
        "[billing-checkout] quarantined attempt read failed, blocking (fail-closed):",
        quarantinedErr.message,
      );
    }
    if (quarantinedAttemptBlocksCheckout(!!quarantinedAttempt, quarantinedErr)) {
      return json(
        { error: "Encontramos uma cobrança que precisa de revisão. Fale com o suporte." },
        409,
        headers,
      );
    }

    // USD rides the same Stripe price through its currency_options.usd entry. Refuse before
    // any session when either the plan's USD amount (what the app shows) or the Stripe-side
    // option (what Checkout would charge) is missing: Stripe would otherwise reject the
    // pinned currency, or charge an amount the pricing page never showed. BRL makes no
    // extra Stripe call here.
    if (currency === "usd") {
      if (!plan || !usdPriceConfigured(plan, interval)) {
        return json({ error: "Plan price not configured" }, 400, headers);
      }
      const price = await stripe.prices.retrieve(
        priceId,
        { expand: ["currency_options"] },
        { timeout: STRIPE_TIMEOUT_MS },
      );
      if (!price.currency_options?.usd) {
        console.error("[billing-checkout] price without a USD currency option:", priceId);
        return json({ error: "Plan price not configured" }, 400, headers);
      }
    }

    // Lock the workspace's billing currency now that every refusal has passed: from here on a
    // later market change (landing/signup metadata) can never move a workspace that reached
    // Stripe. The RPC sets billing_currency_locked_at when still null and returns the
    // currency. If it is not the one every check above used (changed in between), stop
    // before creating anything.
    const { data: lockedCurrency, error: lockErr } = await svc.rpc("billing_currency_lock", {
      p_workspace_id: workspaceId,
    });
    if (lockErr) {
      console.error("[billing-checkout] billing currency lock failed:", lockErr.message);
      return json({ error: "Internal server error" }, 500, headers);
    }
    if (lockedCurrencyMismatch(currency, lockedCurrency)) {
      console.error(
        "[billing-checkout] billing currency changed before the lock:",
        currency,
        String(lockedCurrency),
      );
      return json(
        {
          error:
            "A moeda de cobrança deste workspace mudou. Recarregue a página e tente de novo.",
        },
        409,
        headers,
      );
    }

    let customerId = subRow?.stripe_customer_id as string | undefined;
    if (customerId) {
      // A Stripe customer is fixed to the currency of its first subscription/invoice and can
      // never be billed in another one: a reused customer in the other currency would fail
      // inside Checkout (or after payment). Refuse up front; support moves the workspace.
      const existing = await stripe.customers.retrieve(customerId, {}, { timeout: STRIPE_TIMEOUT_MS });
      const existingCurrency = "deleted" in existing && existing.deleted ? null : existing.currency;
      if (customerCurrencyConflict(existingCurrency, currency)) {
        console.error(
          "[billing-checkout] customer currency conflict:",
          customerId,
          existingCurrency,
          currency,
        );
        return json(
          {
            error:
              "Não foi possível abrir o checkout na moeda deste workspace. Fale com o suporte.",
          },
          409,
          headers,
        );
      }
    } else {
      const customer = await stripe.customers.create({
        email: user.email ?? undefined,
        metadata: { workspace_id: workspaceId },
      });
      customerId = customer.id;
      await svc.from("workspace_subscriptions").upsert(
        { workspace_id: workspaceId, stripe_customer_id: customerId },
        { onConflict: "workspace_id" },
      );
    }

    // Running reverse trial: first charge on its end date (trial_end, >= Stripe's 48h minimum).
    // Reverse trial used or any earlier subscription: no trial. Otherwise the 30-day card trial.
    // One clock for the trial floor and the hourly idempotency bucket, so the two never
    // straddle an hour boundary (same key, different trial_end = idempotency_error).
    const nowMs = Date.now();
    const trial = resolveCheckoutTrial(trialWs, subRow, new Date(nowMs));
    const source = resolveCheckoutSource(body.source);
    const returnPaths = resolveReturnPaths(source);

    const appBaseUrl = resolveAllowedOrigin(req);
    // Signup came from a campaign with its own discount: pre-apply it. Never blocks the checkout.
    const campaignPromotionId = await resolveCampaignPromotionId(
      !!subRow?.ever_subscribed_at || !!subRow?.stripe_subscription_id || !!subRow?.pagarme_subscription_id,
      {
        readAcquisition: () =>
          svc
            .from("workspace_acquisition")
            .select("first_touch, last_touch")
            .eq("workspace_id", workspaceId)
            .abortSignal(AbortSignal.timeout(5_000))
            .maybeSingle(),
        findPromotionCodeId: async (code) => {
          const found = await stripe.promotionCodes.list(
            { code, active: true, limit: 1 },
            { timeout: STRIPE_TIMEOUT_MS },
          );
          return found.data[0]?.id ?? null;
        },
      },
    );

    const idempotencyKey = buildCheckoutIdempotencyKey(
      workspaceId,
      planId,
      interval,
      source,
      nowMs,
      checkoutTrialTag(trial),
      currency,
    );

    // Currency and locale are always pinned (buildCheckoutSessionParams): without `currency`
    // Checkout picks it from the buyer's location once the price carries a USD option.
    const session = await createWithOptionalPromotion(
      campaignPromotionId,
      (promotionCodeId) =>
        stripe.checkout.sessions.create(
          buildCheckoutSessionParams({
            customerId,
            workspaceId,
            userId: user.id,
            planId,
            priceId,
            trial,
            currency,
            successUrl: `${appBaseUrl}${returnPaths.success}`,
            cancelUrl: `${appBaseUrl}${returnPaths.cancel}`,
            promotionCodeId,
          }),
          {
            // Two tabs racing inside the hour resolve to one session, not two. The
            // source is part of the key because it changes success_url/cancel_url:
            // reusing a key with different parameters is an idempotency_error at
            // Stripe, which would hard-block a user retrying the same plan from a
            // different surface within the hour. The currency and the pre-applied
            // promotion are in it for the same reason.
            idempotencyKey: promotionCodeId ? `${idempotencyKey}_${promotionCodeId}` : idempotencyKey,
          },
        ),
    );

    if (!session.url) throw new Error("Stripe returned no checkout URL");

    // Marketing signal for the checkout_abandoned trigger. Placed AFTER the
    // session exists so only a reachable checkout page is recorded.
    //
    // Log and swallow, never fail the checkout: the Stripe session is already
    // live at this point, so throwing would 500 a user who is one click from
    // paying and push them to start another session. Losing one marketing
    // trigger is by far the cheaper failure. stripe_session_id is UNIQUE, so a
    // retried request reusing a session is a no-op, not a duplicate.
    //
    // supabase-js resolves with { error } on a PostgREST failure rather than
    // throwing, so the error must be checked explicitly -- a bare try/catch
    // alone would silently drop RLS/constraint/FK failures with no log line.
    //
    // abortSignal(10s) is load-bearing even though this now runs in the
    // background: it still consumes the isolate's wall clock, and an
    // unbounded call could stall a later invocation reusing the same warm
    // instance. The timeout forces a stall to surface as an ordinary
    // catchable rejection/error instead of an isolate kill.
    //
    // This write must run via EdgeRuntime.waitUntil and NEVER be awaited
    // before the response below. The Stripe checkout session already exists
    // at this point -- awaiting a slow/unavailable PostgREST insert here
    // would make a user wait (up to the 10s bound) for a checkout URL that
    // already exists and cannot be redirected to, risking an abandoned
    // session and a duplicate Stripe Checkout on retry. Do not "simplify"
    // this back into a plain await.
    const recordCheckoutAttempt = async () => {
      try {
        const { error } = await svc
          .from("checkout_attempts")
          .insert({
            workspace_id: workspaceId,
            stripe_session_id: session.id,
            plan_id: planId,
          })
          .abortSignal(AbortSignal.timeout(10_000));
        if (error) {
          console.error("[billing-checkout] checkout_attempts insert failed:", error.message);
        }
      } catch (e) {
        console.error(
          "[billing-checkout] checkout_attempts insert failed:",
          e instanceof Error ? e.message : String(e),
        );
      }
    };

    // EdgeRuntime is a Supabase Edge Runtime global -- not declared in every
    // type environment, and not guaranteed present in every runtime this
    // module might load in (e.g. local tooling). Feature-detect via
    // globalThis (avoids referencing the bare undeclared identifier, which
    // `deno check` rejects with TS2304) and fall back to the previous
    // awaited form so the write still happens somewhere if the global is
    // ever absent, instead of silently vanishing. The check is deliberately
    // on the waitUntil METHOD, not just the EdgeRuntime object, because a
    // present-but-shapeless global would otherwise 500 a live checkout.
    const edgeRuntime = (
      globalThis as { EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void } }
    ).EdgeRuntime;
    if (typeof edgeRuntime?.waitUntil === "function") {
      edgeRuntime.waitUntil(recordCheckoutAttempt());
    } else {
      await recordCheckoutAttempt();
    }

    return json({ url: session.url }, 200, headers);
  } catch (err) {
    console.error("[billing-checkout] error:", err);
    return json({ error: "Internal server error" }, 500, headers);
  }
});

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers });
}
