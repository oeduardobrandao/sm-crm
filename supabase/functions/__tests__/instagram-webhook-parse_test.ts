import { assertEquals } from "./assert.ts";
import { parseStoryReplyDelivery, parseWebhookDelivery, storyEventFromRaw } from "../instagram-webhook/parse.ts";

const value = (id: string) => ({
  id,
  from: { id: "u1", username: "fulano" },
  media: { id: "media9" },
  text: "quero a promo",
});

Deno.test("forma entry[].changes[]: múltiplas entries e múltiplos changes", () => {
  const out = parseWebhookDelivery({
    object: "instagram",
    entry: [
      { id: "acc1", time: 1723640400, changes: [
        { field: "comments", value: value("c1") },
        { field: "comments", value: value("c2") },
        { field: "mentions", value: { id: "x" } },
      ]},
      { id: "acc2", time: 1723640401, changes: [{ field: "comments", value: value("c3") }] },
    ],
  });
  assertEquals(out.map((e) => [e.igUserId, e.commentId]), [["acc1", "c1"], ["acc1", "c2"], ["acc2", "c3"]]);
  assertEquals(out[0].commenterId, "u1");
  assertEquals(out[0].mediaId, "media9");
});

Deno.test("forma entry[].field/value (fixture de comentário próprio da Meta)", () => {
  const out = parseWebhookDelivery({
    object: "instagram",
    entry: [{ id: "acc1", time: 1723640400, field: "comments", value: value("c4") }],
  });
  assertEquals(out.length, 1);
  assertEquals(out[0].commentId, "c4");
});

Deno.test("payload sem comentários, malformado ou vazio -> []", () => {
  assertEquals(parseWebhookDelivery({ object: "instagram", entry: [] }), []);
  assertEquals(parseWebhookDelivery({}), []);
  assertEquals(parseWebhookDelivery(null), []);
  assertEquals(parseWebhookDelivery({ entry: [{ id: "a", changes: [{ field: "story_insights", value: {} }] }] }), []);
});

Deno.test("value sem from/parent_id não quebra; timestamp epoch vira ISO", () => {
  const out = parseWebhookDelivery({
    entry: [{ id: "acc1", time: 1723640400, changes: [{ field: "comments", value: { id: "c5", created_time: 1723640400 } }] }],
  });
  assertEquals(out[0].commenterId, undefined);
  assertEquals(out[0].timestamp, new Date(1723640400 * 1000).toISOString());
});

Deno.test("timestamp string: ISO válida normaliza, malformada vira undefined", () => {
  const out = parseWebhookDelivery({
    entry: [{ id: "acc1", time: 1723640400, changes: [
      { field: "comments", value: { id: "c_iso", timestamp: "2026-08-14T17:27:00+0000" } },
      { field: "comments", value: { id: "c_bad", timestamp: "not-a-date" } },
    ]}],
  });
  assertEquals(out.length, 2);
  assertEquals(out[0].timestamp, new Date("2026-08-14T17:27:00+0000").toISOString());
  assertEquals(out[1].timestamp, undefined);
});

Deno.test("malformed timestamp (NaN, Infinity, out-of-range): vira undefined; change envenenado não derruba a entrega", () => {
  const out = parseWebhookDelivery({
    entry: [{ id: "acc1", time: 1723640400, changes: [
      { field: "comments", value: { id: "c_nan", created_time: NaN } },
      { field: "comments", value: { id: "c_inf", created_time: 1e20 } },
      { field: "comments", value: { id: "c_valid", created_time: 1723640400 } },
    ]}],
  });
  assertEquals(out.length, 3);
  assertEquals(out[0].timestamp, undefined);
  assertEquals(out[1].timestamp, undefined);
  assertEquals(out[2].timestamp, new Date(1723640400 * 1000).toISOString());
});

// ---------------------------------------------------------------------------
// Resposta a story (entry[].messaging[])
// ---------------------------------------------------------------------------

const storyMsg = (message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  sender: { id: "ig-sender" },
  recipient: { id: "acc1" },
  timestamp: 1723640400000,
  message,
  ...extra,
});
const delivery = (...messaging: unknown[]) => ({ object: "instagram", entry: [{ id: "acc1", time: 1, messaging }] });

Deno.test("story reply com texto: 1 evento, raw exato e sem url", () => {
  const out = parseStoryReplyDelivery(delivery(storyMsg({
    mid: "m1",
    text: "quero!",
    reply_to: { story: { id: "st1", url: "https://cdn/x.jpg" } },
  })));
  assertEquals(out.length, 1);
  assertEquals(out[0].igUserId, "acc1");
  assertEquals(out[0].messageMid, "m1");
  assertEquals(out[0].senderId, "ig-sender");
  assertEquals(out[0].storyId, "st1");
  assertEquals(out[0].text, "quero!");
  assertEquals(out[0].timestamp, "2024-08-14T13:00:00.000Z");
  assertEquals(out[0].raw, {
    kind: "story_reply",
    mid: "m1",
    sender_id: "ig-sender",
    story_id: "st1",
    text: "quero!",
    timestamp: "2024-08-14T13:00:00.000Z",
  });
});

Deno.test("story reply: reação rápida (emoji como texto) gera evento", () => {
  const out = parseStoryReplyDelivery(delivery(storyMsg({ mid: "m2", text: "😍", reply_to: { story: { id: "st1" } } })));
  assertEquals(out.length, 1);
  assertEquals(out[0].text, "😍");
});

Deno.test("story reply: foto (só attachments) gera evento com text null", () => {
  const out = parseStoryReplyDelivery(delivery(storyMsg({
    mid: "m3",
    attachments: [{ type: "image", payload: { url: "https://cdn/p.jpg" } }],
    reply_to: { story: { id: "st1" } },
  })));
  assertEquals(out.length, 1);
  assertEquals(out[0].text, undefined);
  assertEquals(out[0].raw.text, null);
});

Deno.test("messaging: DM comum, eco, reação, lida e story sem id são descartados", () => {
  const out = parseStoryReplyDelivery(delivery(
    storyMsg({ mid: "d1", text: "segredo do cliente" }),
    storyMsg({ mid: "d2", text: "eco", is_echo: true, reply_to: { story: { id: "st1" } } }),
    { sender: { id: "s" }, recipient: { id: "acc1" }, timestamp: 1, reaction: { mid: "m1", action: "react", reaction: "love" } },
    { sender: { id: "s" }, recipient: { id: "acc1" }, timestamp: 1, message_reactions: [{ reaction: "love" }] },
    { sender: { id: "s" }, recipient: { id: "acc1" }, timestamp: 1, read: { mid: "m1" } },
    storyMsg({ mid: "d3", text: "x", reply_to: { story: {} } }),
    storyMsg({ mid: "d4", text: "x", reply_to: { mid: "outra-msg" } }),
  ));
  assertEquals(out, []);
});

Deno.test("messaging: menção em story (attachment story_mention, sem reply_to) é descartada", () => {
  assertEquals(
    parseStoryReplyDelivery(delivery(storyMsg({
      mid: "men1",
      attachments: [{ type: "story_mention", payload: { url: "https://cdn/mencao" } }],
    }))),
    [],
  );
});

Deno.test("messaging não-array, body inválido e entry sem id: []", () => {
  assertEquals(parseStoryReplyDelivery({ entry: [{ id: "acc1", messaging: "x" }] }), []);
  assertEquals(parseStoryReplyDelivery({ entry: [{ id: "acc1", messaging: { a: 1 } }] }), []);
  assertEquals(parseStoryReplyDelivery({ entry: [{ messaging: [storyMsg({ mid: "m", reply_to: { story: { id: "s" } } })] }] }), []);
  assertEquals(parseStoryReplyDelivery(null), []);
  assertEquals(parseStoryReplyDelivery("lixo"), []);
  assertEquals(parseStoryReplyDelivery({ entry: [null, 5, { id: "acc1", messaging: [null, 3] }] }), []);
});

Deno.test("parseWebhookDelivery ignora messaging[] (comentário segue só em changes)", () => {
  assertEquals(parseWebhookDelivery(delivery(storyMsg({ mid: "m", reply_to: { story: { id: "s" } } }))), []);
});

Deno.test("storyEventFromRaw: devolve o mesmo evento e null para lixo", () => {
  const [ev] = parseStoryReplyDelivery(delivery(storyMsg({ mid: "m1", text: "oi", reply_to: { story: { id: "st1" } } })));
  assertEquals(storyEventFromRaw("acc1", ev.raw), ev);
  assertEquals(storyEventFromRaw("acc1", null), null);
  assertEquals(storyEventFromRaw("acc1", "x"), null);
  assertEquals(storyEventFromRaw("acc1", { id: "c1", text: "comentário" }), null);
  assertEquals(storyEventFromRaw("acc1", { ...ev.raw, mid: "" }), null);
  assertEquals(storyEventFromRaw("", ev.raw), null);
});

// Um caractere que o jsonb recusa derrubaria o INSERT único da entrega, e com ele os comentários.
Deno.test("story reply: NUL e surrogate solto saem do text antes de virar raw", () => {
  const out = parseStoryReplyDelivery(delivery(
    storyMsg({ mid: "m1", text: "qu\u0000ero\u0000", reply_to: { story: { id: "st1" } } }),
    storyMsg({ mid: "m2", text: "oi \ud83d", reply_to: { story: { id: "st1" } } }),
    storyMsg({ mid: "m3", text: "oi 😍", reply_to: { story: { id: "st1" } } }),
  ));
  assertEquals(out.map((e) => e.raw.text), ["quero", "oi \ufffd", "oi 😍"]);
  assertEquals(out.map((e) => e.text), ["quero", "oi \ufffd", "oi 😍"]);
});

Deno.test("story reply: timestamp inutilizável ou fora da faixa plausível vira null, sem perder o evento", () => {
  const story = { reply_to: { story: { id: "st1" } } };
  const bad: unknown[] = [
    undefined,
    null,
    "",
    "not-a-date",
    NaN,
    Infinity,
    1e20,
    {},
    1723640400000000, // microssegundos lidos como ms: ano 56589
    "1723640400000000",
    1723640400, // segundos lidos como ms: 1970
    -1,
    "+056589-01-01T00:00:00.000Z",
  ];
  const out = parseStoryReplyDelivery(delivery(
    ...bad.map((timestamp, i) => storyMsg({ mid: `m${i}`, ...story }, { timestamp })),
  ));
  assertEquals(out.length, bad.length);
  assertEquals(out.map((e) => e.raw.timestamp), bad.map(() => null));
  assertEquals(out.map((e) => e.timestamp), bad.map(() => undefined));
});

Deno.test("story reply: timestamp string (ISO e ms em dígitos) vira ISO", () => {
  const story = { reply_to: { story: { id: "st1" } } };
  const out = parseStoryReplyDelivery(delivery(
    storyMsg({ mid: "m1", ...story }, { timestamp: "2024-08-14T13:00:00+0000" }),
    storyMsg({ mid: "m2", ...story }, { timestamp: "1723640400000" }),
  ));
  assertEquals(out.map((e) => e.raw.timestamp), ["2024-08-14T13:00:00.000Z", "2024-08-14T13:00:00.000Z"]);
});

Deno.test("item malformado em messaging[] não derruba a resposta a story nem o comentário da mesma entrega", () => {
  const body = {
    object: "instagram",
    entry: [{
      id: "acc1",
      time: 1,
      changes: [{ field: "comments", value: value("c1") }],
      messaging: [
        null,
        "lixo",
        { message: "x" },
        { sender: null, message: { mid: "m0", reply_to: { story: { id: "st1" } } } },
        { sender: { id: "s" }, message: { mid: 7, reply_to: { story: { id: "st1" } } } },
        storyMsg({ mid: "m1", text: { a: 1 }, reply_to: "x" }),
        storyMsg({ mid: "m2", text: "quero", reply_to: { story: { id: "st1" } } }),
      ],
    }],
  };
  assertEquals(parseStoryReplyDelivery(body).map((e) => e.messageMid), ["m2"]);
  assertEquals(parseWebhookDelivery(body).map((e) => e.commentId), ["c1"]);
});

Deno.test("entry que lança no parse não descarta as respostas a story das outras entries", () => {
  const entry = (id: unknown, mid: string) => ({
    id,
    messaging: [storyMsg({ mid, reply_to: { story: { id: "st1" } } })],
  });
  // String({ toString: 1 }) lança TypeError.
  const out = parseStoryReplyDelivery({ entry: [entry("acc1", "m1"), entry({ toString: 1 }, "m2"), entry("acc2", "m3")] });
  assertEquals(out.map((e) => [e.igUserId, e.messageMid]), [["acc1", "m1"], ["acc2", "m3"]]);
});
