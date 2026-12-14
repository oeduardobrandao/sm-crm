// Carimbos de assinatura do webhook, um por campo e independentes: `comments`
// confirmado não depende de `messages`, e vice-versa. Puro, com o relógio
// injetável para os testes.
export function stampSubscriptions(
  fields: string[],
  now: Date = new Date(),
): { comments_subscribed_at: string | null; messages_subscribed_at: string | null } {
  const iso = now.toISOString();
  return {
    comments_subscribed_at: fields.includes("comments") ? iso : null,
    messages_subscribed_at: fields.includes("messages") ? iso : null,
  };
}
