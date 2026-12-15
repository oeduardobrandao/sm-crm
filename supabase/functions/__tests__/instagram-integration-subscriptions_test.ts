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
// `flag` vale para a flag de story; `automation` (padrão true) para feature_instagram_automation.
// `gets` dá a resposta de cada GET, em ordem (a última se repete).
function fakeConnection(opts: {
  flag: boolean | Error;
  automation?: boolean;
  confirmed?: string[];
  gets?: string[][];
  failPost?: string[];
  failGet?: boolean;
}) {
  const posts: string[] = [];
  const flagReads: string[] = [];
  let getCount = 0;
  const deps = {
    planFeature: (key: string) => {
      flagReads.push(key);
      if (key === "feature_instagram_automation") return Promise.resolve(opts.automation ?? true);
      return opts.flag instanceof Error ? Promise.reject(opts.flag) : Promise.resolve(opts.flag);
    },
    subscribe: (fields: readonly string[]) => {
      posts.push(fields.join(","));
      return opts.failPost?.includes(fields.join(",")) ? Promise.reject(new Error("graph")) : Promise.resolve();
    },
    fetchFields: () => {
      if (opts.failGet) return Promise.reject(new Error("get"));
      const gets = opts.gets ?? [opts.confirmed ?? ["comments", "messages"]];
      return Promise.resolve(gets[Math.min(getCount++, gets.length - 1)]);
    },
    now: () => NOW,
  };
  return { deps, posts, flagReads, gets: () => getCount };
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

Deno.test("subscribeConnectedAccount: sem feature_instagram_automation -> só comments, sem ler a flag de story", async () => {
  // Com a flag de story ligada, mas o workspace não pode enviar nada: a caixa de DMs não é assinada.
  const { deps, posts, flagReads } = fakeConnection({ flag: true, automation: false });
  const out = await subscribeConnectedAccount(deps);
  assertEquals(flagReads, ["feature_instagram_automation"]);
  assertEquals(posts, ["comments"]);
  assertEquals(out.stamps, { comments_subscribed_at: ISO, messages_subscribed_at: null });
});

Deno.test("subscribeConnectedAccount: as duas flags -> lê as duas e pede comments,messages", async () => {
  const { deps, posts, flagReads } = fakeConnection({ flag: true });
  await subscribeConnectedAccount(deps);
  assertEquals(flagReads, ["feature_instagram_automation", "feature_instagram_story_automation"]);
  assertEquals(posts, ["comments,messages"]);
});

Deno.test("subscribeConnectedAccount: GET confirma messages sem comments -> POST só de comments e GET de novo", async () => {
  const { deps, posts, gets } = fakeConnection({ flag: true, gets: [["messages"], ["comments", "messages"]] });
  const { result, logs } = await quietly(() => subscribeConnectedAccount(deps));
  assertEquals(posts, ["comments,messages", "comments"]);
  assertEquals(gets(), 2);
  assertEquals(result.confirmed, ["comments", "messages"]);
  assertEquals(result.stamps, { comments_subscribed_at: ISO, messages_subscribed_at: ISO });
  assertEquals(logs.length, 1);
});

Deno.test("subscribeConnectedAccount: o reparo de comments que falha mantém o que o primeiro GET confirmou", async () => {
  const { deps, posts, gets } = fakeConnection({
    flag: true,
    gets: [["messages"]],
    failPost: ["comments"],
  });
  const { result } = await quietly(() => subscribeConnectedAccount(deps));
  assertEquals(posts, ["comments,messages", "comments"]);
  assertEquals(gets(), 1);
  assertEquals(result.stamps, { comments_subscribed_at: null, messages_subscribed_at: ISO });
});

Deno.test("subscribeConnectedAccount: o reparo só roda com messages confirmado; sem nenhum dos dois, um GET só", async () => {
  const { deps, posts, gets } = fakeConnection({ flag: true, gets: [[]] });
  const out = await subscribeConnectedAccount(deps);
  assertEquals(posts, ["comments,messages"]);
  assertEquals(gets(), 1);
  assertEquals(out.stamps, { comments_subscribed_at: null, messages_subscribed_at: null });
});

Deno.test("subscribeConnectedAccount: POST de comments ou GET que falha sobe para quem chama, sem novo POST", async () => {
  for (const opts of [{ failPost: ["comments"] }, { failGet: true }]) {
    const { deps, posts } = fakeConnection({ flag: false, ...opts });
    await assertRejects(() => subscribeConnectedAccount(deps));
    assertEquals(posts, ["comments"]);
  }
});
