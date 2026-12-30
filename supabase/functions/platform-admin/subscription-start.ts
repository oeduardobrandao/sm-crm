// Start date of the subscriptions behind the paying-workspaces list. The mirror has no reliable
// column for it: the Stripe webhook never writes `ever_subscribed_at` and
// `workspace_subscriptions.created_at` is the first checkout, not the current subscription. So
// Stripe rows read `start_date` live, in one paginated list call (never one call per row).

import { loadStripe } from "../_shared/stripe-loader.ts";
import { saoPauloDate } from "../_shared/sao-paulo-date.ts";
import { STRIPE_TIMEOUT_MS } from "../_shared/stripe-amount.ts";
import { withTimeout } from "./pricing.ts";

const MAX_PAGES = 10;

export type StripeSubsListClient = {
  subscriptions: {
    list: (
      params: Record<string, unknown>,
      opts?: { timeout?: number },
    ) => Promise<{ data: Array<{ id: string; start_date?: number | null }>; has_more: boolean }>;
  };
};

/**
 * Stripe subscription id -> start date (YYYY-MM-DD, São Paulo) of every active subscription.
 * Display only, so it never throws: no Stripe client or a failed page returns what was read.
 */
export async function fetchStripeStartDates(
  load: () => Promise<StripeSubsListClient | null> = () =>
    loadStripe() as unknown as Promise<StripeSubsListClient | null>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const stripe = await load();
    if (!stripe) return out;
    let startingAfter: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await withTimeout(
        stripe.subscriptions.list(
          { status: "active", limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) },
          { timeout: STRIPE_TIMEOUT_MS },
        ),
        STRIPE_TIMEOUT_MS,
        "stripe.subscriptions.list",
      );
      for (const s of res.data) {
        if (s.start_date != null) out.set(s.id, saoPauloDate(new Date(s.start_date * 1000)));
      }
      if (!res.has_more || !res.data.length) return out;
      startingAfter = res.data[res.data.length - 1].id;
    }
    console.warn("[platform-admin] subscription start dates: page cap reached");
  } catch (err) {
    console.error("[platform-admin] subscription start dates failed:", (err as Error).message);
  }
  return out;
}

/**
 * Pagar.me rows use `ever_subscribed_at`, which that checkout does write; their
 * stripe_subscription_id, if any, is a leftover from before the switch and is ignored.
 */
export function subscriptionStartedOn(
  row: {
    provider: string | null;
    stripe_subscription_id: string | null;
    ever_subscribed_at?: string | null;
  },
  stripeStarts: Map<string, string>,
): string | null {
  if (row.provider === "pagarme") {
    return row.ever_subscribed_at ? saoPauloDate(new Date(row.ever_subscribed_at)) : null;
  }
  return row.stripe_subscription_id ? (stripeStarts.get(row.stripe_subscription_id) ?? null) : null;
}
