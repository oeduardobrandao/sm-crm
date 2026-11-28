// Orchestration of the 12x checkout. Deps are injected ({db, gateway, now}) so the whole
// flow is unit-testable without network or env — the serve shell in index.ts provides the
// real ones. Auth/CORS/rate-limit live in index.ts; everything after "the caller is the
// owner of workspaceId and the body parsed" lives here.

import { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { resolveCheckoutTrial } from "../_shared/billing-logic.ts";
import {
  buildRestoreStripeColumns,
  isDefinitiveGatewayReject,
  mapPagarmeTemporalFields,
  normalizePagarmeStatus,
} from "../_shared/pagarme-logic.ts";
import { PagarmeApiError } from "../_shared/pagarme.ts";
import { writeWorkspacePlan } from "../_shared/plan-writer.ts";
import { clearedAmountColumns } from "../_shared/stripe-amount.ts";
import {
  assessStripeSourceSub,
  StripeSwitchGateway,
} from "../_shared/stripe-switch.ts";
import {
  buildAttemptIdempotencyKey,
  buildPagarmeSubscriptionColumns,
  ceilToUtcMidnightDate,
  mapGatewayFailure,
  PagarmeCheckoutRequest,
  pagarmeCheckoutBlocked,
  resolveAmountMirror,
  resolveCheckoutStartAt,
  stripeSwitchSourceEligible,
} from "./logic.ts";
import { PagarmeGateway, PagarmeSubscriptionResponse } from "./gateway.ts";

const STALE_ATTEMPT_MINUTES = 15;

// Every DB call is bounded so a PostgREST hang surfaces as a catchable error inside the
// compensation paths instead of running the isolate into an Edge kill mid-flow (house rule;
// billing-checkout's checkout_attempts insert set the precedent).
const DB_TIMEOUT_MS = 10_000;

export interface CheckoutContext {
  workspaceId: string;
  /** Authenticated user doing the checkout: recorded as the authorized binder. */
  userId: string;
  userEmail: string;
  userName: string | null;
}

export interface CheckoutResult {
  status: number;
  body: unknown;
}

export function createPagarmeCheckoutHandler(deps: {
  db: SupabaseClient;
  gateway: PagarmeGateway;
  now: () => Date;
  /** Porta Stripe do switch. null/ausente = ambiente sem STRIPE_SECRET_KEY: switch 500a. */
  stripeSwitch?: StripeSwitchGateway | null;
}) {
  return async function handle(
    ctx: CheckoutContext,
    reqData: PagarmeCheckoutRequest,
  ): Promise<CheckoutResult> {
    const { db, gateway } = deps;
    const now = deps.now();
    const nowIso = now.toISOString();

    // (1) Plan + server-side gate re-check: the column is the rollout switch, and the
    // frontend gate is advisory. Off means a generic 403 with no detail.
    const { data: plan, error: planErr } = await db
      .from("plans")
      .select(
        "id, price_brl_annual, pagarme_12x_enabled, pagarme_plan_id_annual, pagarme_installment_cents",
      )
      .eq("id", reqData.planId)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
      .single();
    if (planErr) throw new Error(`plan read failed: ${planErr.message}`);
    if (!plan?.pagarme_12x_enabled) {
      return { status: 403, body: { error: "Indisponível." } };
    }
    const configuredInstallmentCents = Number(plan.pagarme_installment_cents);
    if (
      !plan.pagarme_plan_id_annual || plan.price_brl_annual == null ||
      !plan.pagarme_installment_cents || configuredInstallmentCents <= 0
    ) {
      return {
        status: 400,
        body: {
          error: "Plano não configurado para parcelamento. Fale com o suporte.",
          code: "plan_not_configured",
        },
      };
    }

    // (1b) Pagar.me e so Brasil: workspace em dolar nunca chega ao gateway, nem no checkout
    // comum nem no switch. Read com erro nega (fail closed), como as demais leituras.
    const { data: currencyWs, error: currencyWsErr } = await db
      .from("workspaces")
      .select("billing_currency")
      .eq("id", ctx.workspaceId)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
      .single();
    if (currencyWsErr) throw new Error(`workspace currency read failed: ${currencyWsErr.message}`);
    const wsCurrency = (currencyWs as { billing_currency?: string | null } | null)
      ?.billing_currency;
    if (wsCurrency != null && wsCurrency !== "brl") {
      return {
        status: 409,
        body: {
          error: "O parcelamento em 12x não está disponível para este workspace.",
          code: "currency_not_supported",
        },
      };
    }

    // (2) Existing row. A read ERROR must deny, not fall through as "no row": that would
    // skip the 409 and duplicate a live subscription.
    const { data: row, error: rowErr } = await db
      .from("workspace_subscriptions")
      .select(
        "provider, stripe_subscription_id, pagarme_customer_id, pagarme_subscription_id, status, cancel_at_period_end, current_period_end, ever_subscribed_at, billing_interval, plan_id, currency",
      )
      .eq("workspace_id", ctx.workspaceId)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
      .maybeSingle();
    if (rowErr) throw new Error(`subscription read failed: ${rowErr.message}`);

    const GENERIC_500 = {
      error: "Erro ao processar o pagamento. Tente novamente.",
      code: "gateway_error",
    };
    const ROW_CONFLICT_409 = { error: "Este workspace já tem uma assinatura vigente." };

    // ── Switch mensal Stripe -> 12x (spec 2026-08-14). Gate local estrito + verificacao
    // REMOTA como autoridade + plano-fonte, tudo ANTES da reserva: nada remoto foi criado,
    // entao cada saida aqui e um 4xx/5xx limpo sem compensacao. O retrieve read-only antes
    // da reserva e excecao documentada a regra "nenhuma chamada remota antes da reserva"
    // (nao cria recurso; mesma familia da excecao do self-heal abaixo). ──
    const isSwitch = reqData.isSwitch;
    const SWITCH_NOT_ELIGIBLE_409 = {
      status: 409,
      body: {
        error: "A troca está disponível apenas para assinaturas mensais ativas.",
        code: "switch_not_eligible",
      },
    } as const;
    let switchBoundary: Date | null = null;
    let switchSourcePlanId: string | null = null;
    let switchObserved: { status: "active" | "trialing"; cancelAtPeriodEnd: boolean } | null =
      null;
    if (isSwitch) {
      if (!row || !stripeSwitchSourceEligible(row)) return { ...SWITCH_NOT_ELIGIBLE_409 };
      if (!deps.stripeSwitch) {
        console.error("[pagarme-checkout] switch requested but no Stripe gateway configured");
        return { status: 500, body: GENERIC_500 };
      }
      let remoteSub: unknown;
      try {
        remoteSub = await deps.stripeSwitch.retrieveSubscription(
          row.stripe_subscription_id as string,
        );
      } catch (e) {
        console.error(
          "[pagarme-checkout] switch verify failed:",
          e instanceof Error ? e.message : String(e),
        );
        return { status: 500, body: GENERIC_500 };
      }
      const assessed = assessStripeSourceSub(remoteSub, now);
      if (!assessed.ok) {
        if (assessed.code === "boundary_elapsed") {
          return {
            status: 409,
            body: {
              error: "Sua renovação está em processamento. Tente novamente em alguns minutos.",
              code: "switch_not_eligible",
            },
          };
        }
        return { ...SWITCH_NOT_ELIGIBLE_409 };
      }
      switchBoundary = assessed.periodEnd;
      switchObserved = {
        status: assessed.status,
        cancelAtPeriodEnd: assessed.cancelAtPeriodEnd,
      };

      // Plano-fonte NAO nulo antes de criar qualquer coisa: o undo precisa cumprir
      // "continua como estava". workspaces.plan_id (fonte efetiva) primeiro; row.plan_id e
      // fallback (o stripe-webhook grava null para price desconhecido). plan_source manual
      // nao troca em self-service: writeWorkspacePlan preservaria o comp e a copy de
      // concessao imediata viraria mentira (decisao 11).
      const { data: ws, error: wsErr } = await db
        .from("workspaces")
        .select("plan_id, plan_source")
        .eq("id", ctx.workspaceId)
        .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
        .single();
      if (wsErr) throw new Error(`workspace read failed: ${wsErr.message}`);
      if (ws?.plan_source === "manual") {
        return {
          status: 409,
          body: {
            error: "Seu plano é gerenciado pelo suporte. Fale com a gente para trocar.",
            code: "switch_not_eligible",
          },
        };
      }
      const wsPlanId = (ws?.plan_id as string | null) ?? null;
      const rowPlanId = (row.plan_id as string | null) ?? null;
      if (wsPlanId !== rowPlanId) {
        console.warn(
          `[pagarme-checkout] switch source plan divergence for workspace ${ctx.workspaceId}: workspaces=${wsPlanId} row=${rowPlanId}`,
        );
      }
      switchSourcePlanId = wsPlanId ?? rowPlanId;
      if (!switchSourcePlanId) {
        return {
          status: 409,
          body: {
            error: "Não foi possível confirmar seu plano atual. Fale com o suporte.",
            code: "switch_not_eligible",
          },
        };
      }
    }
    // Carve-out: switch eligibility was already fully validated above, so isSwitch here
    // implies eligible and this check only ever fires for the non-switch path. Kept BEFORE
    // the quarantine read below so a plain blocked-row request still short-circuits with
    // zero pagarme_checkout_attempts touches, exactly like before the switch/quarantine gates
    // existed (no DB call needed: pagarmeCheckoutBlocked is a pure check on the row already
    // in hand).
    if (!isSwitch && pagarmeCheckoutBlocked(row, now)) {
      return { status: 409, body: { error: "Este workspace já tem uma assinatura vigente." } };
    }

    // Quarentena (decisao 10): read amigavel para a mensagem; a garantia atomica e o
    // indice unico parcial alargado (a reserva abaixo 23505a se uma quarentena existir).
    const { data: quarantinedAttempt, error: quarantineErr } = await db
      .from("pagarme_checkout_attempts")
      .select("id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("state", "quarantined")
      .limit(1)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
      .maybeSingle();
    if (quarantineErr) throw new Error(`quarantine read failed: ${quarantineErr.message}`);
    if (quarantinedAttempt) {
      return {
        status: 409,
        body: {
          error: "Encontramos uma cobrança que precisa de revisão. Fale com o suporte.",
          code: "quarantined",
        },
      };
    }

    // (3) Self-heal stale reservations, then reserve atomically. A crash between reserving
    // and finishing must not lock the workspace out forever: any pending attempt older than
    // 15 minutes is resolved inline. Resolution is NOT a blind release — an attempt that
    // RECORDED a remote subscription id (create succeeded, bind or compensating cancel
    // failed) is canceled at the gateway FIRST; we never knowingly release a reservation
    // while a known remote subscription may be live. This is a deliberate exception to the
    // "no remote call before the reservation" rule: the stale pending row blocks the
    // reservation insert (partial unique index), it fires only on this rare recovery path,
    // and it involves no card data. Attempts with NO recorded id have nothing to check
    // locally; the Fase 5 remote-side sweep owns that residual.
    const staleBefore = new Date(now.getTime() - STALE_ATTEMPT_MINUTES * 60_000).toISOString();
    const { data: stalePending, error: staleReadErr } = await db
      .from("pagarme_checkout_attempts")
      .select("id, pagarme_subscription_id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("state", "pending")
      .lt("created_at", staleBefore)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    if (staleReadErr) throw new Error(`stale attempt read failed: ${staleReadErr.message}`);
    for (
      const stale of (stalePending ?? []) as Array<
        { id: string; pagarme_subscription_id: string | null }
      >
    ) {
      if (stale.pagarme_subscription_id) {
        try {
          await gateway.cancelSubscription(stale.pagarme_subscription_id);
        } catch (e) {
          // 4xx from the DELETE means the subscription is not in a cancellable state
          // (already canceled or gone) — safe to release — EXCEPT 401/403 (our credentials)
          // and 429 (throttled), which say nothing about the subscription's state. Same
          // split as mapGatewayFailure. Anything else (network, 5xx) means it MAY still be
          // live: keep the reservation blocking instead of expiring.
          const settled = isDefinitiveGatewayReject(e);
          if (!settled) {
            console.error(
              `[pagarme-checkout] stale attempt ${stale.id} holds subscription ${stale.pagarme_subscription_id} and cancel failed; keeping the reservation:`,
              e instanceof Error ? e.message : String(e),
            );
            return {
              status: 409,
              body: {
                error:
                  "Outra tentativa de pagamento está em andamento. Aguarde alguns instantes e tente de novo.",
              },
            };
          }
        }
      }
      // Pinned to state='pending': the row is only expired if untouched since the SELECT (TOCTOU guard).
      const { error: expireErr } = await db
        .from("pagarme_checkout_attempts")
        .update({ state: "expired", updated_at: nowIso })
        .eq("id", stale.id)
        .eq("state", "pending")
        .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
      if (expireErr) throw new Error(`attempt expiry failed: ${expireErr.message}`);
    }

    const { data: attempt, error: reserveErr } = await db
      .from("pagarme_checkout_attempts")
      .insert({ workspace_id: ctx.workspaceId })
      .select("id")
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
      .single();
    if (reserveErr) {
      if (reserveErr.code === "23505") {
        return {
          status: 409,
          body: {
            error: "Outra tentativa de pagamento está em andamento. Aguarde alguns instantes e tente de novo.",
          },
        };
      }
      throw new Error(`attempt reservation failed: ${reserveErr.message}`);
    }
    const attemptId = (attempt as { id: string }).id;

    // Best-effort terminal state for the attempt: a failure to record it only costs an
    // earlier-than-necessary 409 for 15 minutes (the expiry sweep clears it), never money.
    // Structurally best-effort: postgrest-js resolves fetch failures (incl. the abort) as
    // { error } today, but this helper must stay non-throwing even if that convention or
    // the client ever changes — a post-bind throw here would fail a checkout that succeeded.
    const finishAttempt = async (
      state: "succeeded" | "failed" | "quarantined",
      pagarmeSubscriptionId?: string,
    ) => {
      try {
        const { error } = await db
          .from("pagarme_checkout_attempts")
          .update({
            state,
            updated_at: new Date().toISOString(),
            ...(pagarmeSubscriptionId ? { pagarme_subscription_id: pagarmeSubscriptionId } : {}),
          })
          .eq("id", attemptId)
          .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
        if (error) console.error("[pagarme-checkout] attempt update failed:", error.message);
      } catch (e) {
        console.error(
          "[pagarme-checkout] attempt update threw:",
          e instanceof Error ? e.message : String(e),
        );
      }
    };

    // Ex-demo workspaces never get the trial. Separate read: the switch-path workspaces read
    // above is inside `if (isSwitch)`, and the trial is only computed on the non-switch path.
    // A failed read denies (fail closed) rather than granting a trial by default.
    const { data: trialWs, error: trialWsErr } = isSwitch
      ? { data: null, error: null }
      : await db
        .from("workspaces")
        .select("demo_created_at, plan_source, reverse_trial_ends_at, reverse_trial_started_at")
        .eq("id", ctx.workspaceId)
        .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS)).single();
    if (trialWsErr) {
      console.error("[pagarme-checkout] workspace read failed:", trialWsErr.message);
      return { status: 500, body: GENERIC_500 };
    }

    // (3b) Trava a moeda de cobranca (billing_currency_lock), como o billing-checkout faz antes
    // do customer Stripe: depois de toda recusa e antes da primeira chamada Pagar.me, fora do
    // try do gateway (uma falha aqui nao e erro de cartao). Sem isso o Admin conseguiria virar
    // para USD um workspace que paga em reais. O (1b) ja recusou USD, entao o retorno e 'brl';
    // outro valor = a moeda mudou no meio, para antes de criar qualquer coisa.
    const { data: lockedCurrency, error: lockErr } = await db
      .rpc("billing_currency_lock", { p_workspace_id: ctx.workspaceId })
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    if (lockErr) {
      console.error("[pagarme-checkout] billing currency lock failed:", lockErr.message);
      await finishAttempt("failed");
      return { status: 500, body: GENERIC_500 };
    }
    if (lockedCurrency !== "brl") {
      console.error(
        "[pagarme-checkout] billing currency changed before the lock:",
        String(lockedCurrency),
      );
      await finishAttempt("failed");
      return {
        status: 409,
        body: {
          error: "O parcelamento em 12x não está disponível para este workspace.",
          code: "currency_not_supported",
        },
      };
    }

    let stage: "customer" | "card" | "subscription" = "customer";
    try {
      // (4) Trial (checkout comum) OU fronteira do switch. O switch NUNCA consulta
      // resolveTrialDays: o "periodo gratis" dele e o mes Stripe ja pago, e a 1a parcela
      // cai no ceil da fronteira (spec: nao ha gap de acesso; o plano e concedido no bind).
      // Teste reverso em andamento: a 1a parcela cai na data de fim do teste; teste reverso ja
      // usado: cobra agora; nunca teve: os 30 dias do teste com cartao.
      const checkoutTrial = isSwitch ? null : resolveCheckoutTrial(trialWs, row, now);
      const startAt = isSwitch && switchBoundary
        ? ceilToUtcMidnightDate(switchBoundary)
        : checkoutTrial
        ? resolveCheckoutStartAt(checkoutTrial, trialWs?.reverse_trial_ends_at ?? null, now)
        : undefined;

      // (5) Customer upsert: email is unique at Pagar.me, so this is find-or-create. The
      // customer may be shared across this owner's workspaces (1:N by design, never a
      // tenant authority); last-write-wins on the shared profile is accepted.
      const customer = await gateway.upsertCustomer({
        name: ctx.userName?.trim() || ctx.userEmail,
        email: ctx.userEmail,
        document: reqData.document,
        document_type: reqData.documentType,
        type: reqData.customerType,
        phones: {
          mobile_phone: {
            country_code: "55",
            area_code: reqData.phone.ddd,
            number: reqData.phone.number,
          },
        },
      });

      // (6) Card attach WITH billing_address; always use the card id from THIS response,
      // never list/reuse the customer's saved cards (no card crosses workspaces).
      stage = "card";
      const card = await gateway.attachCard(customer.id, reqData.cardToken, reqData.billingAddress);

      // (7) Subscription with the attempt-derived Idempotency-Key: a retry of the same
      // reservation converges on the same remote subscription instead of a duplicate.
      stage = "subscription";
      const subInput = {
        plan_id: plan.pagarme_plan_id_annual as string,
        customer_id: customer.id,
        card_id: card.id,
        installments: 12 as const,
        ...(startAt ? { start_at: startAt } : {}),
        metadata: { workspace_id: ctx.workspaceId, plan_id: reqData.planId },
      };
      const idemKey = buildAttemptIdempotencyKey(attemptId);
      let sub: PagarmeSubscriptionResponse;
      try {
        sub = await gateway.createSubscription(subInput, idemKey);
      } catch (err) {
        const definitiveRejection = err instanceof PagarmeApiError &&
          err.status >= 400 && err.status < 500;
        if (definitiveRejection) throw err; // nothing was created; outer catch maps the decline
        // Ambiguous outcome (timeout / network error / gateway 5xx): the create may have
        // COMMITTED remotely without handing us the id. Marking the attempt failed here would
        // let a retry (new attempt = new Idempotency-Key) mint a second live subscription.
        // Re-POST once with the SAME key: the gateway honors Idempotency-Key (spike criterion
        // 5), so a committed first request returns the same subscription instead of a
        // duplicate, and a lost first request makes this an ordinary create. A second
        // consecutive ambiguous failure falls to the outer catch; that residual window is
        // what the Fase 5 remote-side reconciliation sweep exists for.
        console.error(
          "[pagarme-checkout] ambiguous subscription outcome, retrying with the same key:",
          err instanceof Error ? err.message : String(err),
        );
        sub = await gateway.createSubscription(subInput, idemKey);
      }

      // ── Commit phase. The remote subscription now EXISTS. Every failure path below,
      // up to a committed bind, resolves by CANCELING it (compensation): leaving it alive
      // would let a user retry mint a SECOND subscription, because the idempotency key is
      // per attempt. With the 30-day trial nothing was charged; without it, one charge may
      // need a manual refund — still strictly better than a paid subscription bound to
      // nothing. After a committed bind, failures never cancel. DB failures here RETURN
      // (after compensating) instead of throwing, so the outer catch stays a pure
      // gateway-stage mapper. ──

      // TRUTHFUL-MIRROR RULE (Fase 8 adjudication): the plans row is only a mirror, so the
      // amount bound to workspace_subscriptions and echoed to the client must come from what
      // the gateway actually charged (items[0].pricing_scheme.price on the create response),
      // never from the configured column, whenever that observed total is usable. A drift
      // against the configured pagarme_installment_cents*12 is a CRITICAL alert — ops fixes
      // the stale plan object — but it never fails an already-charged checkout.
      const amountMirror = resolveAmountMirror(sub, configuredInstallmentCents);
      if (amountMirror.source === "fallback") {
        console.warn(
          `[pagarme-checkout] gateway response had no usable observed price for subscription ${sub.id}; falling back to the configured pagarme_installment_cents*12`,
        );
      } else if (amountMirror.driftDetected) {
        console.error(
          `[pagarme-checkout] CRITICAL: price drift between plans row and gateway plan object (plan=${reqData.planId}, configured_total=${configuredInstallmentCents * 12}, observed_total=${amountMirror.amountCents}, subscription=${sub.id})`,
        );
      }

      const failCompensating = async (status: number, body: unknown): Promise<CheckoutResult> => {
        let cancelled = false;
        try {
          await gateway.cancelSubscription(sub.id);
          cancelled = true;
        } catch (e) {
          console.error(
            "[pagarme-checkout] compensating cancel failed:",
            e instanceof Error ? e.message : String(e),
          );
        }
        if (cancelled) {
          await finishAttempt("failed", sub.id);
        } else {
          // The remote subscription may still be live and we could not kill it. Keep the
          // reservation PENDING: releasing it would allow an immediate retry with a new
          // idempotency key against a possibly-live subscription. The 15-minute expiry
          // re-opens checkout; the recorded orphan pointer (and the Fase 5 remote sweep)
          // resolves the remote side.
          console.error(
            `[pagarme-checkout] attempt ${attemptId} left pending: remote subscription ${sub.id} may be live and uncancelled`,
          );
        }
        return { status, body };
      };

      // (8)-(10) Commit window: orphan pointer write, non-live-status check, and the CAS
      // bind. The remote subscription already exists at this point, so EVERY failure in
      // here — checked error or thrown exception — must compensate. postgrest-js currently
      // resolves DB failures as { data, error } instead of rejecting, so the inner catch is
      // a structural guarantee (against .throwOnError(), a client swap, or a library
      // upgrade) rather than a live path today.
      let liveStatus: "trialing" | "active";
      let currentPeriodEnd: string | null;
      try {
        // (8) Orphan pointer — MANDATORY: it is what reconciliation depends on. If it cannot
        // be committed, the only safe outcome is to cancel the remote sub and fail.
        const { error: ptrErr } = await db
          .from("pagarme_checkout_attempts")
          .update({ pagarme_subscription_id: sub.id, updated_at: new Date().toISOString() })
          .eq("id", attemptId)
          .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
        if (ptrErr) {
          console.error("[pagarme-checkout] attempt sub-id write failed:", ptrErr.message);
          return await failCompensating(500, GENERIC_500);
        }

        const normalized = normalizePagarmeStatus(sub.status);

        // (9a) Switch DEVE nascer future->trialing (start_at estritamente futuro). Nascer
        // active = 1a cobranca disparou com a Stripe ainda cobrando: malfuncionamento do
        // gateway. Quarentena duravel (decisao 10): cancela a sub remota e trava NOVAS
        // tentativas nos dois providers ate revisao manual. NUNCA "failed": failed libera
        // retry com nova idempotency key e possivel segunda cobranca.
        if (isSwitch && normalized !== "trialing") {
          console.error(
            `[pagarme-checkout] CRITICAL: switch subscription born ${sub.status} for workspace ${ctx.workspaceId} (subscription ${sub.id}); quarantining checkout`,
          );
          try {
            await gateway.cancelSubscription(sub.id);
          } catch (e) {
            console.error(
              "[pagarme-checkout] CRITICAL: quarantine cancel failed; subscription may be live AND charged:",
              e instanceof Error ? e.message : String(e),
            );
          }
          await finishAttempt("quarantined", sub.id);
          return { status: 500, body: GENERIC_500 };
        }

        // (9) "failed" is the undocumented fourth status: the first charge was refused, no
        // plan was ever granted, so there is nothing to preserve. Any other non-live status
        // at creation (canceled / unknown) gets the same treatment: nothing was granted.
        if (normalized !== "trialing" && normalized !== "active") {
          console.error(`[pagarme-checkout] subscription born non-live (status=${sub.status})`);
          return await failCompensating(400, {
            error: "Cartão recusado. Confira os dados ou tente outro cartão.",
            code: "invalid_card",
          });
        }

        // (10) CAS bind, single statement: provider flip + full amount mirror together
        // (master-plan INVARIANTE; the admin reads the mirror for pagarme rows and never
        // live-fetches). The write is pinned to the ownership coordinates observed at
        // gate-read time — provider plus that provider's registered subscription id —
        // mirroring the Fase 2 stripe-webhook CAS. If a concurrent writer (e.g. a Stripe
        // checkout.session.completed bind) changed the row in between, zero rows match: we
        // compensate and 409 instead of silently clobbering a freshly bound subscription.
        // With no row observed, a plain INSERT (never upsert) makes the concurrent-create
        // case surface as a 23505 instead of an overwrite.
        const temporal = mapPagarmeTemporalFields(sub);
        const columns = buildPagarmeSubscriptionColumns({
          customerId: customer.id,
          subscriptionId: sub.id,
          status: normalized,
          planId: reqData.planId,
          annualPriceCents: amountMirror.amountCents,
          currentPeriodEnd: temporal.current_period_end,
          everSubscribedAt: (row?.ever_subscribed_at as string | null) ?? nowIso,
          nowIso,
          boundByUserId: ctx.userId,
          switchedFromStripeSubscriptionId: isSwitch
            ? (row!.stripe_subscription_id as string)
            : null,
          switchedFromPlanId: isSwitch ? switchSourcePlanId : null,
          switchedFromCancelAtPeriodEnd: isSwitch ? switchObserved!.cancelAtPeriodEnd : null,
          switchedFromTrialing: isSwitch ? row!.status === "trialing" : null,
        });
        if (row) {
          const observedProvider = (row.provider as string | null) ?? "stripe";
          const observedIdColumn = observedProvider === "pagarme"
            ? "pagarme_subscription_id"
            : "stripe_subscription_id";
          const observedId = (row as Record<string, unknown>)[observedIdColumn] ?? null;
          let bind = db
            .from("workspace_subscriptions")
            .update(columns)
            .eq("workspace_id", ctx.workspaceId)
            .eq("provider", observedProvider);
          bind = observedId == null
            ? bind.is(observedIdColumn, null)
            : bind.eq(observedIdColumn, observedId);
          if (isSwitch) {
            // Pin extra do switch: um webhook Stripe concorrente que mudou o status entre o
            // verify e o bind (deleted, renovacao) faz o CAS falhar -> compensa + 409.
            bind = bind.eq("status", row!.status as string);
          }
          const { data: bound, error: bindErr } = await bind
            .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS))
            .select("workspace_id");
          if (bindErr) {
            console.error("[pagarme-checkout] bind update failed:", bindErr.message);
            return await failCompensating(500, GENERIC_500);
          }
          if (!bound?.length) {
            console.error(
              `[pagarme-checkout] ownership changed under checkout for workspace ${ctx.workspaceId}`,
            );
            return await failCompensating(409, ROW_CONFLICT_409);
          }
        } else {
          const { error: insErr } = await db
            .from("workspace_subscriptions")
            .insert({ workspace_id: ctx.workspaceId, ...columns })
            .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
          if (insErr) {
            if (insErr.code === "23505") {
              console.error(
                `[pagarme-checkout] concurrent row create under checkout for workspace ${ctx.workspaceId}`,
              );
              return await failCompensating(409, ROW_CONFLICT_409);
            }
            console.error("[pagarme-checkout] bind insert failed:", insErr.message);
            return await failCompensating(500, GENERIC_500);
          }
        }

        liveStatus = normalized;
        currentPeriodEnd = temporal.current_period_end;
      } catch (err) {
        // A THROWN exception inside the commit window must compensate exactly like a checked
        // error: the remote subscription already exists. postgrest-js currently resolves DB
        // failures as { error } instead of throwing, so this catch is a structural guarantee
        // (against .throwOnError(), a client swap, or a library upgrade), not a live path.
        console.error(
          "[pagarme-checkout] commit window threw:",
          err instanceof Error ? err.message : String(err),
        );
        return await failCompensating(500, GENERIC_500);
      }

      // (11) Effective plan (respects admin comps via plan_source='manual'). POST-BIND: the
      // subscription is live and bound, so a failure here must NOT cancel it, and failing
      // the request would tell the user to retry a checkout that can only 409 now. Log
      // CRITICAL and answer 200; recovery is support/admin (and the Fase 4 webhook).
      try {
        await writeWorkspacePlan(db, ctx.workspaceId, reqData.planId, "pagarme", "subscribed");
      } catch (e) {
        console.error(
          `[pagarme-checkout] CRITICAL: plan grant failed for workspace ${ctx.workspaceId}:`,
          e instanceof Error ? e.message : String(e),
        );
      }
      if (!isSwitch) {
        await finishAttempt("succeeded", sub.id);
        return {
          status: 200,
          body: {
            status: liveStatus,
            trial_ends_at: liveStatus === "trialing" ? currentPeriodEnd : null,
            next_charge_at: currentPeriodEnd,
            installment_amount_cents: amountMirror.installmentAmountCents,
          },
        };
      }

      // (12) Perna Stripe do switch, por ULTIMO. Falha -> ROLLBACK completo em-request
      // (spec pos-review Codex): perto da renovacao, esperar o cron das 06:00 abriria uma
      // janela real de cobranca dupla, nao o residual de segundos aceito. O leg D fica
      // como backstop apenas de CRASH entre o bind e esta perna.
      const switchSuccessBody = {
        status: liveStatus,
        trial_ends_at: null,
        next_charge_at: currentPeriodEnd,
        installment_amount_cents: amountMirror.installmentAmountCents,
        switched: true,
        first_charge_at: currentPeriodEnd,
      };
      try {
        await deps.stripeSwitch!.setCancelAtPeriodEnd(
          row!.stripe_subscription_id as string,
          true,
        );
      } catch (stripeLegErr) {
        console.error(
          "[pagarme-checkout] switch stripe leg failed, rolling back:",
          stripeLegErr instanceof Error ? stripeLegErr.message : String(stripeLegErr),
        );
        // Ordem do undo (pos-review Codex): o remoto restaura PRIMEIRO, os markers locais so
        // sao limpos DEPOIS de confirmado. O timeout da perna e ambiguo -- o true pode ter
        // landado -- entao o valor OBSERVADO no verify e restaurado antes de qualquer outra
        // coisa. Uma troca de pe com os markers intactos e sempre recuperavel pelo leg D (esse
        // e o job dele); uma linha ja flipada de volta SEM os markers fica invisivel para ele.
        // Inverter essa ordem reabriria exatamente o buraco que essa reescrita fecha: bind true
        // landou + restore falha + CAS ja tivesse limpado os markers = assinatura perdida em
        // silencio na fronteira.
        // (i) Restore remoto do cap_end ao valor OBSERVADO no verify, PRIMEIRO.
        try {
          await deps.stripeSwitch!.setCancelAtPeriodEnd(
            row!.stripe_subscription_id as string,
            switchObserved!.cancelAtPeriodEnd,
          );
        } catch (e) {
          console.error(
            `[pagarme-checkout] CRITICAL: rollback aborted: remote restore failed for workspace ${ctx.workspaceId}; switch stands, leg D enforces the stripe cancel:`,
            e instanceof Error ? e.message : String(e),
          );
          await finishAttempt("succeeded", sub.id);
          return { status: 200, body: switchSuccessBody };
        }
        // (ii) Flip-back local SO depois do remoto confirmado. Se o CAS falhar aqui, o remoto
        // ja esta desarmado (cancel_at_period_end restaurado) mas os markers ficam -- leg D
        // re-arma o true na proxima passada (janela ainda aberta) ou cancela + sinaliza reembolso
        // (fronteira ja cruzada); converge nos dois casos.
        const restore = buildRestoreStripeColumns({
          status: switchObserved!.status,
          cancelAtPeriodEnd: switchObserved!.cancelAtPeriodEnd,
          periodEndIso: switchBoundary!.toISOString(),
          sourcePlanId: switchSourcePlanId,
          amountColumns: clearedAmountColumns(),
          nowIso: new Date().toISOString(),
        });
        const { data: rolled, error: rollErr } = await db
          .from("workspace_subscriptions")
          .update(restore)
          .eq("workspace_id", ctx.workspaceId)
          .eq("provider", "pagarme")
          .eq("pagarme_subscription_id", sub.id)
          .eq("status", "trialing")
          .select("workspace_id")
          .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
        if (rollErr || !rolled?.length) {
          console.error(
            `[pagarme-checkout] CRITICAL: switch stands with remote cap_end disarmed for workspace ${ctx.workspaceId}; leg D will re-arm it${rollErr ? `: ${rollErr.message}` : ""}`,
          );
          await finishAttempt("succeeded", sub.id);
          return { status: 200, body: switchSuccessBody };
        }
        // (iii) Re-grant do plano-fonte (falha: CRITICAL, precedente do grant pos-bind).
        try {
          await writeWorkspacePlan(db, ctx.workspaceId, switchSourcePlanId!, "stripe", "subscribed");
        } catch (e) {
          console.error(
            `[pagarme-checkout] CRITICAL: rollback plan re-grant failed for workspace ${ctx.workspaceId}:`,
            e instanceof Error ? e.message : String(e),
          );
        }
        // (iv) DELETE da future sub (nada cobrado). Falha: leg C varre a orfa, ja que o
        // flip-back limpou pagarme_subscription_id (skip_linked desligado).
        try {
          await gateway.cancelSubscription(sub.id);
        } catch (e) {
          console.error(
            "[pagarme-checkout] rollback pagarme cancel failed (leg C sweeps the orphan):",
            e instanceof Error ? e.message : String(e),
          );
        }
        await finishAttempt("failed", sub.id);
        return {
          status: 500,
          body: { error: "Não foi possível concluir a troca. Tente novamente.", code: "gateway_error" },
        };
      }

      await finishAttempt("succeeded", sub.id);
      return { status: 200, body: switchSuccessBody };
    } catch (err) {
      // Ambiguous subscription-stage outcomes (timeout/network/5xx even after the same-key
      // retry) may have a live remote subscription with no recorded id. Releasing the
      // reservation would let an immediate retry (new attempt = new idempotency key) mint a
      // duplicate: leave the attempt PENDING so the partial unique index keeps blocking
      // checkouts (409) until the 15-minute self-heal expiry. The Fase 5 remote-side sweep
      // is the durable resolver. Customer/card-stage failures and definitive 4xx rejections
      // created nothing remotely and release normally.
      const ambiguousCreate = stage === "subscription" &&
        !(err instanceof PagarmeApiError && err.status >= 400 && err.status < 500);
      if (!ambiguousCreate) await finishAttempt("failed");
      // Stage name + message only — NEVER the request body (card/document/address).
      console.error(
        `[pagarme-checkout] ${stage} stage failed:`,
        err instanceof Error ? err.message : String(err),
      );
      return mapGatewayFailure(stage, err);
    }
  };
}
