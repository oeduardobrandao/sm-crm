import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { stampSubscriptions } from "../instagram-integration/subscriptions.ts";

const NOW = new Date("2026-12-14T10:00:00.000Z");
const ISO = NOW.toISOString();

Deno.test("stampSubscriptions: só comments", () => {
  assertEquals(stampSubscriptions(["comments"], NOW), { comments_subscribed_at: ISO, messages_subscribed_at: null });
});
Deno.test("stampSubscriptions: comments e messages", () => {
  assertEquals(stampSubscriptions(["comments", "messages"], NOW), { comments_subscribed_at: ISO, messages_subscribed_at: ISO });
});
Deno.test("stampSubscriptions: só messages", () => {
  assertEquals(stampSubscriptions(["messages"], NOW), { comments_subscribed_at: null, messages_subscribed_at: ISO });
});
Deno.test("stampSubscriptions: vazio e campos alheios", () => {
  assertEquals(stampSubscriptions([], NOW), { comments_subscribed_at: null, messages_subscribed_at: null });
  assertEquals(stampSubscriptions(["feed"], NOW), { comments_subscribed_at: null, messages_subscribed_at: null });
});
