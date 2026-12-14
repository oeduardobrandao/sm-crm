import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { stampSubscriptions, subscribeConnectedAccount } from "../instagram-integration/subscriptions.ts";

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

// subscribeConnectedAccount: `graph` guarda cada POST; `failPost` recusa a lista dada.
function fakeConnection(opts: {
  flag: boolean | Error;
  confirmed?: string[];
  failPost?: string[];
  failGet?: boolean;
}) {
  const posts: string[] = [];
  const deps = {
    storyEnabled: () => opts.flag instanceof Error ? Promise.reject(opts.flag) : Promise.resolve(opts.flag),
    subscribe: (fields: readonly string[]) => {
      posts.push(fields.join(","));
      return opts.failPost?.includes(fields.join(",")) ? Promise.reject(new Error("graph")) : Promise.resolve();
    },
    fetchFields: () =>
      opts.failGet ? Promise.reject(new Error("get")) : Promise.resolve(opts.confirmed ?? ["comments", "messages"]),
    now: () => NOW,
  };
  return { deps, posts };
}

async function quietly<T>(run: () => Promise<T>): Promise<{ result: T; logs: string[] }> {
  const logs: string[] = [];
  const { error, warn } = console;
  console.error = console.warn = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    return { result: await run(), logs };
  } finally {
    Object.assign(console, { error, warn });
  }
}

Deno.test("subscribeConnectedAccount: flag desligada -> POST só de comments e nunca carimba messages", async () => {
  // `messages` confirmado é resto de quando a flag estava ligada.
  const { deps, posts } = fakeConnection({ flag: false, confirmed: ["comments", "messages"] });
  const out = await subscribeConnectedAccount(deps);
  assertEquals(posts, ["comments"]);
  assertEquals(out.requested, ["comments"]);
  assertEquals(out.stamps, { comments_subscribed_at: ISO, messages_subscribed_at: null });
});

Deno.test("subscribeConnectedAccount: flag ligada -> um POST dos dois campos, carimba só o confirmado", async () => {
  for (const [confirmed, messages] of [[["comments", "messages"], ISO], [["comments"], null]] as const) {
    const { deps, posts } = fakeConnection({ flag: true, confirmed: [...confirmed] });
    const out = await subscribeConnectedAccount(deps);
    assertEquals(posts, ["comments,messages"]);
    assertEquals(out.requested, ["comments", "messages"]);
    assertEquals(out.confirmed, [...confirmed]);
    assertEquals(out.stamps, { comments_subscribed_at: ISO, messages_subscribed_at: messages });
  }
});

Deno.test("subscribeConnectedAccount: POST dos dois campos recusado -> cai para comments sozinho", async () => {
  const { deps, posts } = fakeConnection({ flag: true, failPost: ["comments,messages"], confirmed: ["comments"] });
  const { result, logs } = await quietly(() => subscribeConnectedAccount(deps));
  assertEquals(posts, ["comments,messages", "comments"]);
  assertEquals(result.requested, ["comments"]);
  assertEquals(result.stamps, { comments_subscribed_at: ISO, messages_subscribed_at: null });
  assertEquals(logs.length, 1);
});

Deno.test("subscribeConnectedAccount: falha ao ler a flag conta como desligada e vai para o log", async () => {
  const { deps, posts } = fakeConnection({ flag: new Error("db fora") });
  const { result, logs } = await quietly(() => subscribeConnectedAccount(deps));
  assertEquals(posts, ["comments"]);
  assertEquals(result.stamps, { comments_subscribed_at: ISO, messages_subscribed_at: null });
  assertEquals(logs.length, 1);
});

Deno.test("subscribeConnectedAccount: POST de comments ou GET que falha sobe para quem chama, sem novo POST", async () => {
  for (const opts of [{ failPost: ["comments"] }, { failGet: true }]) {
    const { deps, posts } = fakeConnection({ flag: false, ...opts });
    await assertRejects(() => subscribeConnectedAccount(deps));
    assertEquals(posts, ["comments"]);
  }
});
