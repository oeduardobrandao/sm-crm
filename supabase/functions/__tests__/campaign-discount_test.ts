import { assertEquals } from "./assert.ts";
import {
  campaignPromoCode,
  createWithOptionalPromotion,
  resolveCampaignPromotionId,
} from "../_shared/campaign-discount.ts";
import { buildCheckoutSessionParams } from "../_shared/billing-logic.ts";

const QR = { utm_source: "imersao", utm_medium: "qrcode", utm_campaign: "imersao-ia" };

Deno.test("campaignPromoCode reads either touch and needs all three labels", () => {
  assertEquals(campaignPromoCode({ first_touch: QR, last_touch: null }), "MESAAS15");
  assertEquals(
    campaignPromoCode({ first_touch: { utm_source: "google" }, last_touch: QR }),
    "MESAAS15",
  );
  // The QR shown in the earlier class leads to the event page, not to this discount.
  assertEquals(campaignPromoCode({ first_touch: { ...QR, utm_source: "aula" } }), null);
  assertEquals(campaignPromoCode({ first_touch: { utm_campaign: "imersao-ia" } }), null);
  assertEquals(campaignPromoCode({ first_touch: "x", last_touch: 3 }), null);
  assertEquals(campaignPromoCode(null), null);
});

const deps = (over = {}) => ({
  readAcquisition: () => Promise.resolve({ data: { first_touch: QR }, error: null }),
  findPromotionCodeId: (code: string) => Promise.resolve(`promo_${code}`),
  ...over,
});

Deno.test("resolveCampaignPromotionId: only never-subscribed workspaces, and it never throws", async () => {
  assertEquals(await resolveCampaignPromotionId(false, deps()), "promo_MESAAS15");
  assertEquals(await resolveCampaignPromotionId(true, deps()), null);
  assertEquals(
    await resolveCampaignPromotionId(
      false,
      deps({ readAcquisition: () => Promise.resolve({ data: null, error: { message: "x" } }) }),
    ),
    null,
  );
  assertEquals(
    await resolveCampaignPromotionId(
      false,
      deps({ findPromotionCodeId: () => Promise.reject(new Error("stripe down")) }),
    ),
    null,
  );
});

Deno.test("createWithOptionalPromotion retries without the discount only on a refused request", async () => {
  const calls: (string | null)[] = [];
  const out = await createWithOptionalPromotion("promo_1", (id) => {
    calls.push(id);
    return id ? Promise.reject({ type: "StripeInvalidRequestError" }) : Promise.resolve("ok");
  });
  assertEquals(out, "ok");
  assertEquals(calls, ["promo_1", null]);

  let n = 0;
  let message = "";
  await createWithOptionalPromotion("promo_1", () => {
    n++;
    return Promise.reject(new Error("timeout"));
  }).catch((e) => message = (e as Error).message);
  assertEquals(message, "timeout");
  assertEquals(n, 1);
});

Deno.test("a pre-applied promotion replaces the promo code box", () => {
  const params = buildCheckoutSessionParams({
    customerId: "c",
    workspaceId: "w",
    userId: "u",
    planId: "pro",
    priceId: "p",
    trial: { kind: "none" },
    currency: "brl",
    successUrl: "s",
    cancelUrl: "x",
    promotionCodeId: "promo_1",
  }) as Record<string, unknown>;
  assertEquals(params.discounts, [{ promotion_code: "promo_1" }]);
  assertEquals("allow_promotion_codes" in params, false);
});
