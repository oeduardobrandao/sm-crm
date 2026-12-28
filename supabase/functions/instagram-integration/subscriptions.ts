import { COMMENT_WEBHOOK_FIELDS, STORY_WEBHOOK_FIELDS } from "../_shared/instagram-messaging.ts";
import type { AutomationWebhookFields } from "../_shared/instagram-messaging.ts";

interface SubscriptionStamps {
  comments_subscribed_at: string | null;
  messages_subscribed_at: string | null;
}

// Carimbos de assinatura do webhook, um por campo e independentes: `comments`
// confirmado não depende de `messages`, e vice-versa. Puro, com o relógio
// injetável para os testes.
export function stampSubscriptions(fields: string[], now: Date = new Date()): SubscriptionStamps {
  const iso = now.toISOString();
  return {
    comments_subscribed_at: fields.includes("comments") ? iso : null,
    messages_subscribed_at: fields.includes("messages") ? iso : null,
  };
}

/**
 * Assina os webhooks da conta que acabou de conectar. Sem as duas flags do envio de story
 * no workspace (`feature_instagram_automation` e `feature_instagram_story_automation`), ou
 * sem conseguir lê-las, pede só `comments`. Isso NÃO impede a Meta de entregar as DMs da
 * conta: ela aplica os campos ligados no app a toda conta conectada. O carimbo de `messages`
 * é a nossa adesão: sem ele o webhook descarta a resposta a story sem gravar. Com as duas pede os dois campos; se esse POST falhar, repete só com
 * `comments`, e se o GET confirmar `messages` sem `comments`, repete o POST de `comments`
 * e lê de novo: um problema em `messages` nunca custa a assinatura de comentários. Só
 * carimba campo pedido no POST que passou E confirmado no último GET. Lança se o POST de
 * `comments` ou o primeiro GET falhar: quem chama trata como não fatal.
 */
export async function subscribeConnectedAccount(deps: {
  planFeature: (key: string) => Promise<boolean>;
  subscribe: (fields: AutomationWebhookFields) => Promise<void>;
  fetchFields: () => Promise<string[]>;
  now?: () => Date;
}): Promise<{ requested: string[]; confirmed: string[]; stamps: SubscriptionStamps }> {
  let storyEnabled = false;
  try {
    storyEnabled = await deps.planFeature("feature_instagram_automation") &&
      await deps.planFeature("feature_instagram_story_automation");
  } catch (err) {
    console.error("[IG-CALLBACK] story automation flag unreadable, subscribing to comments only:", err);
  }

  let requested: AutomationWebhookFields = COMMENT_WEBHOOK_FIELDS;
  if (storyEnabled) {
    try {
      await deps.subscribe(STORY_WEBHOOK_FIELDS);
      requested = STORY_WEBHOOK_FIELDS;
    } catch (err) {
      console.error("[IG-CALLBACK] comments,messages subscription failed, retrying with comments only:", err);
    }
  }
  if (requested === COMMENT_WEBHOOK_FIELDS) await deps.subscribe(COMMENT_WEBHOOK_FIELDS);

  let confirmed = await deps.fetchFields();
  if (requested === STORY_WEBHOOK_FIELDS && confirmed.includes("messages") && !confirmed.includes("comments")) {
    console.error("[IG-CALLBACK] subscribed_apps confirmed messages without comments, subscribing to comments again");
    try {
      await deps.subscribe(COMMENT_WEBHOOK_FIELDS);
      confirmed = await deps.fetchFields();
    } catch (err) {
      console.error("[IG-CALLBACK] comments re-subscription failed:", err);
    }
  }
  const granted = requested.filter((field) => confirmed.includes(field));
  return { requested: [...requested], confirmed, stamps: stampSubscriptions(granted, deps.now?.()) };
}
