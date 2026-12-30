import { assertEquals } from "./assert.ts";
import { fetchStripeStartDates, subscriptionStartedOn } from "../platform-admin/subscription-start.ts";

const sec = (iso: string) => new Date(iso).getTime() / 1000;

Deno.test("fetchStripeStartDates pages through the list and dates in São Paulo", async () => {
  const seen: unknown[] = [];
  const starts = await fetchStripeStartDates(() =>
    Promise.resolve({
      subscriptions: {
        list: (params: Record<string, unknown>) => {
          seen.push(params.starting_after);
          return Promise.resolve(
            params.starting_after
              ? { data: [{ id: "sub_2", start_date: sec("2026-08-05T12:00:00Z") }], has_more: false }
              // 01:00 UTC is still the previous day in São Paulo.
              : { data: [{ id: "sub_1", start_date: sec("2026-08-05T01:00:00Z") }], has_more: true },
          );
        },
      },
    })
  );
  assertEquals(seen, [undefined, "sub_1"]);
  assertEquals([...starts], [["sub_1", "2026-08-04"], ["sub_2", "2026-08-05"]]);
});

Deno.test("fetchStripeStartDates never throws", async () => {
  assertEquals((await fetchStripeStartDates(() => Promise.resolve(null))).size, 0);
  assertEquals(
    (await fetchStripeStartDates(() =>
      Promise.resolve({ subscriptions: { list: () => Promise.reject(new Error("boom")) } })
    )).size,
    0,
  );
});

Deno.test("subscriptionStartedOn picks the source by provider", () => {
  const starts = new Map([["sub_1", "2026-08-04"]]);
  assertEquals(
    subscriptionStartedOn({ provider: "stripe", stripe_subscription_id: "sub_1", ever_subscribed_at: null }, starts),
    "2026-08-04",
  );
  assertEquals(
    subscriptionStartedOn({ provider: "stripe", stripe_subscription_id: "sub_x", ever_subscribed_at: "2026-07-01T12:00:00Z" }, starts),
    null,
  );
  // Switched from Stripe: the leftover Stripe id is ignored.
  assertEquals(
    subscriptionStartedOn({ provider: "pagarme", stripe_subscription_id: "sub_1", ever_subscribed_at: "2026-09-03T12:00:00Z" }, starts),
    "2026-09-03",
  );
});
