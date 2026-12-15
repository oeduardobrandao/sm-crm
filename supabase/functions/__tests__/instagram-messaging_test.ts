import { assert, assertEquals } from "./assert.ts";
import {
  classifyIgError, COMMENT_WEBHOOK_FIELDS, fetchMessagingUsername, fetchSubscribedFields, IgApiError, replyToComment,
  sendDirectMessage, sendPrivateReply, STORY_WEBHOOK_FIELDS, subscribeToAutomationFields,
} from "../_shared/instagram-messaging.ts";

function fakeFetch(status: number, body: unknown): typeof fetch {
  // deno-lint-ignore no-explicit-any
  return ((input: any, init: any) => {
    fakeFetch.last = { url: String(input), init };
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;
}
// deno-lint-ignore no-explicit-any
fakeFetch.last = null as any;

Deno.test("sendPrivateReply: POST /messages com Bearer e recipient.comment_id", async () => {
  const fetchFn = fakeFetch(200, { message_id: "m1" });
  await sendPrivateReply(
    { fetchFn },
    { igUserId: "17840001", token: "tk", commentId: "c1", message: { text: "oi" } },
  );
  assert(fakeFetch.last.url.endsWith("/17840001/messages"));
  assertEquals(fakeFetch.last.init.headers["Authorization"], "Bearer tk");
  assertEquals(JSON.parse(fakeFetch.last.init.body), {
    recipient: { comment_id: "c1" }, message: { text: "oi" },
  });
});

Deno.test("sendPrivateReply: aceita button template e envia o attachment inteiro", async () => {
  const fetchFn = fakeFetch(200, { message_id: "m2" });
  const message = {
    attachment: {
      type: "template" as const,
      payload: {
        template_type: "button" as const,
        text: "Escolha:",
        buttons: [{ type: "web_url" as const, url: "https://agenda.x", title: "Agendar" }],
      },
    },
  };
  await sendPrivateReply({ fetchFn }, { igUserId: "17840001", token: "tk", commentId: "c1", message });
  assertEquals(JSON.parse(fakeFetch.last.init.body), {
    recipient: { comment_id: "c1" },
    message: {
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text: "Escolha:",
          buttons: [{ type: "web_url", url: "https://agenda.x", title: "Agendar" }],
        },
      },
    },
  });
});

Deno.test("replyToComment devolve o id da reply", async () => {
  const fetchFn = fakeFetch(200, { id: "r9" });
  const out = await replyToComment({ fetchFn }, { commentId: "c1", token: "tk", text: "respondido" });
  assertEquals(out.replyId, "r9");
});

Deno.test("erro 190 vira kind token_expired; 4/9/17/613 viram transient", async () => {
  for (const [code, kind] of [[190, "token_expired"], [4, "transient"], [613, "transient"]] as const) {
    const fetchFn = fakeFetch(400, { error: { message: "x", code } });
    try {
      await sendPrivateReply({ fetchFn }, { igUserId: "1", token: "t", commentId: "c", message: { text: "y" } });
      assert(false, "devia lançar");
    } catch (e) {
      assert(e instanceof IgApiError);
      assertEquals((e as IgApiError).kind, kind);
    }
  }
});

Deno.test("mensagem de 'private reply já enviada' vira kind already_replied", () => {
  const err = new IgApiError("The comment has already received a private reply", { graphCode: 10 });
  assertEquals(classifyIgError(err), "already_replied");
});

Deno.test("fetchSubscribedFields devolve nomes dos campos assinados", async () => {
  const fetchFn = fakeFetch(200, { data: [{ subscribed_fields: ["comments"] }] });
  assertEquals(await fetchSubscribedFields({ fetchFn }, "tk"), ["comments"]);
});

Deno.test("classifyIgError respeita err.kind mesmo com overlap 190 + already_replied", () => {
  const e = new IgApiError("The comment has already received a private reply", { graphCode: 190 });
  assertEquals(e.kind, "already_replied");
  assertEquals(classifyIgError(e), e.kind);
});

Deno.test("subscribeToAutomationFields: POST subscribed_apps com os campos pedidos e Bearer", async () => {
  for (const [fields, query] of [[COMMENT_WEBHOOK_FIELDS, "comments"], [STORY_WEBHOOK_FIELDS, "comments,messages"]] as const) {
    const fetchFn = fakeFetch(200, { success: true });
    await subscribeToAutomationFields({ fetchFn }, "tk", fields);
    assert(fakeFetch.last.url.endsWith(`/me/subscribed_apps?subscribed_fields=${query}`), fakeFetch.last.url);
    assertEquals(fakeFetch.last.init.method, "POST");
    assertEquals(fakeFetch.last.init.headers["Authorization"], "Bearer tk");
  }
});

Deno.test("sendDirectMessage: recipient.id (IGSID) e nunca comment_id", async () => {
  const fetchFn = fakeFetch(200, { message_id: "m3" });
  await sendDirectMessage(
    { fetchFn },
    { igUserId: "17840001", token: "tk", recipientId: "igsid-1", message: { text: "oi" } },
  );
  assert(fakeFetch.last.url.endsWith("/17840001/messages"));
  assertEquals(fakeFetch.last.init.headers["Authorization"], "Bearer tk");
  const body = JSON.parse(fakeFetch.last.init.body);
  assertEquals(body, { recipient: { id: "igsid-1" }, message: { text: "oi" } });
  assert(!("comment_id" in body.recipient));
});

Deno.test("sendDirectMessage: erro do Graph vira IgApiError classificado", async () => {
  const fetchFn = fakeFetch(400, { error: { message: "x", code: 190 } });
  let err: unknown;
  try {
    await sendDirectMessage(
      { fetchFn },
      { igUserId: "1", token: "tk", recipientId: "r", message: { text: "oi" } },
    );
  } catch (e) { err = e; }
  assert(err instanceof IgApiError);
  assertEquals(classifyIgError(err), "token_expired");
});

Deno.test("fetchMessagingUsername: GET só de fields=username, com Bearer e id codificado", async () => {
  const fetchFn = fakeFetch(200, { username: "fulana", id: "igsid-1" });
  assertEquals(await fetchMessagingUsername({ fetchFn }, { igsid: "igsid/1?x", token: "tk" }), "fulana");
  const url = new URL(fakeFetch.last.url);
  assert(url.pathname.endsWith("/igsid%2F1%3Fx"), url.pathname);
  assertEquals(url.search, "?fields=username");
  assertEquals(fakeFetch.last.init.method, "GET");
  assertEquals(fakeFetch.last.init.headers["Authorization"], "Bearer tk");
});

Deno.test("fetchMessagingUsername: campo ausente, vazio ou não-string -> null", async () => {
  for (const body of [{ id: "igsid-1" }, { username: "" }, { username: 7 }, { username: null }]) {
    assertEquals(await fetchMessagingUsername({ fetchFn: fakeFetch(200, body) }, { igsid: "i", token: "tk" }), null);
  }
});

Deno.test("fetchMessagingUsername: prazo de 3 s; erro da Graph lança sem logar a mensagem (traz o id da pessoa)", async () => {
  const timeouts: number[] = [];
  const logged: string[] = [];
  const originalTimeout = AbortSignal.timeout;
  const originalError = console.error;
  AbortSignal.timeout = (ms: number) => {
    timeouts.push(ms);
    return new AbortController().signal;
  };
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  let caught: unknown;
  try {
    await fetchMessagingUsername(
      { fetchFn: fakeFetch(400, { error: { message: "Object with ID 'igsid-1' does not exist", code: 100 } }) },
      { igsid: "igsid-1", token: "tk" },
    ).catch((e) => caught = e);
  } finally {
    AbortSignal.timeout = originalTimeout;
    console.error = originalError;
  }
  assert(caught instanceof IgApiError);
  assertEquals(caught.graphCode, 100);
  assertEquals(timeouts, [3000]);
  assertEquals(logged, []);
});
