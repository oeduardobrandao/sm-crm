import { assert, assertEquals } from "./assert.ts";
import {
  buildCapiEvent,
  type ClaimedRow,
  normalizeAdsEmail,
  normalizeAdsName,
  normalizeAdsPhone,
  sha256Hex,
} from "../_shared/openai-ads.ts";
import fixtures from "../_shared/openai-ads-fixtures.json" with { type: "json" };

Deno.test("normalizers match the shared fixtures", () => {
  for (const [i, o] of fixtures.email) assertEquals(normalizeAdsEmail(i), o, `email ${i}`);
  for (const [i, o] of fixtures.phone) assertEquals(normalizeAdsPhone(i), o, `phone ${i}`);
  for (const [i, o] of fixtures.name) assertEquals(normalizeAdsName(i), o, `name ${i}`);
});

const base: ClaimedRow = {
  id: 1,
  event_key: "registration:u1",
  event_type: "registration_completed",
  user_id: "11111111-1111-1111-1111-111111111111",
  amount_cents: null,
  currency: null,
  occurred_at: "2026-11-28T12:00:00.000Z",
  attempts: 0,
  oppref: "opp-1",
  obref: "ob-1",
  email: "  Ana.Silva@Example.com ",
  nome: "Ana Maria da Silva",
  telefone: "(11) 98765-4321",
};

Deno.test("buildCapiEvent: registration", async () => {
  const e = await buildCapiEvent(base);
  assertEquals(e, {
    id: await sha256Hex("registration:u1"),
    type: "registration_completed",
    timestamp_ms: Date.parse("2026-11-28T12:00:00.000Z"),
    action_source: "web",
    source_url: "https://www.mesaas.com.br/",
    oppref: "opp-1",
    user: {
      obref: "ob-1",
      emails_sha256: [await sha256Hex("ana.silva@example.com")],
      phone_numbers_sha256: [await sha256Hex("5511987654321")],
      external_ids_sha256: [await sha256Hex(base.user_id)],
      first_names_sha256: [await sha256Hex("ana")],
      last_names_sha256: [await sha256Hex("silva")],
    },
    data: { type: "customer_action" },
  });
  const json = JSON.stringify(e).toLowerCase();
  for (const raw of ["ana.silva", "98765", "silva\"", base.user_id]) assert(!json.includes(raw), raw);
});

Deno.test("buildCapiEvent: trial has plan_enrollment without amount", async () => {
  const e = await buildCapiEvent({ ...base, event_key: "trial:w1", event_type: "trial_started" });
  assertEquals(e.data, { type: "plan_enrollment" });
});

Deno.test("buildCapiEvent: subscription carries amount only with currency", async () => {
  const sub = { ...base, event_key: "subscription:w1", event_type: "subscription_created" };
  assertEquals((await buildCapiEvent({ ...sub, amount_cents: 4900, currency: "BRL" })).data, {
    type: "plan_enrollment",
    amount: 4900,
    currency: "BRL",
  });
  assertEquals((await buildCapiEvent({ ...sub, amount_cents: 4900 })).data, { type: "plan_enrollment" });
  assertEquals((await buildCapiEvent({ ...sub, currency: "BRL" })).data, { type: "plan_enrollment" });
});

Deno.test("buildCapiEvent: omits empty fields, single-word name has no last name", async () => {
  const e = await buildCapiEvent({
    ...base,
    oppref: null,
    obref: null,
    email: null,
    telefone: "12",
    nome: "Madonna",
  });
  assertEquals("oppref" in e, false);
  assertEquals(Object.keys(e.user).sort(), ["external_ids_sha256", "first_names_sha256"]);
});
