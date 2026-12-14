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
 * Assina os webhooks da conta que acabou de conectar. Sem a flag do gatilho de story no
 * workspace (ou sem conseguir lê-la) pede só `comments`: `messages` entregaria ao webhook
 * a caixa de DMs inteira da conta. Com a flag pede os dois e, se esse POST falhar, repete
 * só com `comments`, para um problema em `messages` nunca custar a assinatura de
 * comentários. Só carimba campo pedido no POST que passou E confirmado no GET. Lança se o
 * POST de `comments` ou o GET falhar: quem chama trata como não fatal.
 */
export async function subscribeConnectedAccount(deps: {
  storyEnabled: () => Promise<boolean>;
  subscribe: (fields: AutomationWebhookFields) => Promise<void>;
  fetchFields: () => Promise<string[]>;
  now?: () => Date;
}): Promise<{ requested: string[]; confirmed: string[]; stamps: SubscriptionStamps }> {
  let storyEnabled = false;
  try {
    storyEnabled = await deps.storyEnabled();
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

  const confirmed = await deps.fetchFields();
  const granted = requested.filter((field) => confirmed.includes(field));
  return { requested: [...requested], confirmed, stamps: stampSubscriptions(granted, deps.now?.()) };
}
