// Normaliza uma entrega da Meta em 1 evento POR COMENTÁRIO. `entry` é array;
// cada entry pode trazer vários changes; as fixtures oficiais mostram DUAS
// formas (entry[].changes[] e entry[].field/value) e o parser aceita ambas.
// from/parent_id/text NÃO são garantidos: o processador tem fallback via GET.
// NUNCA lança: payload que não parseia devolve [] (nada durável a persistir).

export interface NormalizedCommentEvent {
  igUserId: string;
  commentId: string;
  mediaId?: string;
  parentId?: string;
  commenterId?: string;
  commenterUsername?: string;
  text?: string;
  timestamp?: string;
  raw: unknown;
}

// Um timestamp cru inválido chegaria ao Postgres como timestamptz inválido e
// viraria evento-veneno (processed_at nunca preenche, sweep retenta para sempre).
export function toValidIso(ts: string): string | undefined {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

// deno-lint-ignore no-explicit-any
function toEvent(igUserId: string, change: any): NormalizedCommentEvent | null {
  const value = change?.value;
  const commentId = value?.id;
  if (typeof commentId !== "string" || !commentId) return null;

  let timestamp: string | undefined;
  const epoch = typeof value.created_time === "number" ? value.created_time
    : typeof value.timestamp === "number" ? value.timestamp : null;

  if (epoch !== null && Number.isFinite(epoch)) {
    const d = new Date(epoch * 1000);
    if (!Number.isNaN(d.getTime())) {
      timestamp = d.toISOString();
    }
  } else if (typeof value.timestamp === "string") {
    timestamp = toValidIso(value.timestamp);
  }

  return {
    igUserId,
    commentId,
    mediaId: typeof value.media?.id === "string" ? value.media.id : undefined,
    parentId: typeof value.parent_id === "string" ? value.parent_id : undefined,
    commenterId: typeof value.from?.id === "string" ? value.from.id : undefined,
    commenterUsername: typeof value.from?.username === "string" ? value.from.username : undefined,
    text: typeof value.text === "string" ? value.text : undefined,
    timestamp,
    raw: change,
  };
}

// deno-lint-ignore no-explicit-any
export function parseWebhookDelivery(body: any): NormalizedCommentEvent[] {
  const out: NormalizedCommentEvent[] = [];
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const igUserId = typeof entry?.id === "string" ? entry.id : String(entry?.id ?? "");
    if (!igUserId) continue;
    const changes = Array.isArray(entry.changes)
      ? entry.changes
      : entry.field !== undefined ? [{ field: entry.field, value: entry.value }] : [];
    for (const change of changes) {
      if (change?.field !== "comments") continue;
      try {
        const ev = toEvent(igUserId, change);
        if (ev) out.push(ev);
      } catch {
        // Poisoned change is skipped; delivery continues
        continue;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Resposta a story (entry[].messaging[]). Fronteira de privacidade: `messaging[]`
// traz TODA DM da conta, então só vira evento a mensagem que responde a um story
// (`message.reply_to.story.id`), com `mid` e sem `is_echo`. O resto (DM comum,
// reação, lida, postback, eco) é descartado aqui, sem escrita nem log.
// A forma do payload vem da doc da Meta (nunca foi vista em staging); o piloto em
// produção a confirma. Toda a normalização fica em `normalizeStoryReply`, o único
// lugar a ajustar.
// ---------------------------------------------------------------------------

export interface StoryReplyRaw {
  kind: "story_reply";
  mid: string;
  sender_id: string;
  story_id: string;
  text: string | null;
  timestamp: string | null; // ISO
}

export interface NormalizedStoryReplyEvent {
  igUserId: string;
  messageMid: string;
  senderId: string;
  storyId: string;
  text?: string;
  timestamp?: string;
  raw: StoryReplyRaw;
}

function nonEmptyString(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

// Faixa plausível de uma DM: fora dela a unidade veio errada (segundos ou
// microssegundos lidos como ms), e um ano de 5 dígitos nem é timestamptz válido.
const MIN_MESSAGE_MS = Date.UTC(2010, 0, 1);
const MAX_MESSAGE_MS = Date.UTC(2100, 0, 1);

// O timestamp do messaging vem em ms; aceita também string ISO/numérica.
function messagingTimestampToIso(ts: unknown): string | null {
  let ms = NaN;
  if (typeof ts === "number") ms = ts;
  else if (typeof ts === "string" && ts) ms = /^\d+$/.test(ts) ? Number(ts) : new Date(ts).getTime();
  return ms >= MIN_MESSAGE_MS && ms < MAX_MESSAGE_MS ? new Date(ms).toISOString() : null;
}

// O jsonb recusa NUL e surrogate solto, e o INSERT da entrega é um só: um texto
// desses derrubaria também os comentários que vieram junto.
function toStorableText(text: string): string {
  return text.replaceAll("\u0000", "").toWellFormed();
}

function buildStoryEvent(igUserId: string, raw: StoryReplyRaw): NormalizedStoryReplyEvent {
  return {
    igUserId,
    messageMid: raw.mid,
    senderId: raw.sender_id,
    storyId: raw.story_id,
    text: raw.text ?? undefined,
    timestamp: raw.timestamp ?? undefined,
    raw,
  };
}

// deno-lint-ignore no-explicit-any
function normalizeStoryReply(igUserId: string, item: any): NormalizedStoryReplyEvent | null {
  const message = item?.message;
  if (!message || typeof message !== "object") return null;
  if (message.is_echo === true) return null;
  const mid = nonEmptyString(message.mid);
  const storyId = nonEmptyString(message.reply_to?.story?.id);
  const senderId = nonEmptyString(item?.sender?.id);
  if (!mid || !storyId || !senderId) return null;
  return buildStoryEvent(igUserId, {
    kind: "story_reply",
    mid,
    sender_id: senderId,
    story_id: storyId,
    text: typeof message.text === "string" ? toStorableText(message.text) : null,
    timestamp: messagingTimestampToIso(item.timestamp),
  });
}

// NUNCA lança: entrega que não parseia devolve [], e um erro inesperado numa entry
// ou num item pula só ele, sem descartar o que já foi coletado.
export function parseStoryReplyDelivery(body: unknown): NormalizedStoryReplyEvent[] {
  const out: NormalizedStoryReplyEvent[] = [];
  // deno-lint-ignore no-explicit-any
  const entries = Array.isArray((body as any)?.entry) ? (body as any).entry : [];
  for (const entry of entries) {
    try {
      const igUserId = typeof entry?.id === "string" ? entry.id : String(entry?.id ?? "");
      if (!igUserId || !Array.isArray(entry?.messaging)) continue;
      for (const item of entry.messaging) {
        try {
          const ev = normalizeStoryReply(igUserId, item);
          if (ev) out.push(ev);
        } catch {
          continue;
        }
      }
    } catch {
      continue;
    }
  }
  return out;
}

// Quantos itens `entry[].messaging[]` a entrega trouxe, de qualquer tipo (o diagnóstico do
// handler compara com as respostas a story reconhecidas). Só conta: não lê nenhum campo
// do item. NUNCA lança.
export function countMessagingItems(body: unknown): number {
  try {
    // deno-lint-ignore no-explicit-any
    const entries = Array.isArray((body as any)?.entry) ? (body as any).entry : [];
    let n = 0;
    for (const entry of entries) {
      if (Array.isArray(entry?.messaging)) n += entry.messaging.length;
    }
    return n;
  } catch {
    return 0;
  }
}

// Re-parse do `raw` já guardado (formato StoryReplyRaw); null para lixo.
export function storyEventFromRaw(igUserId: string, raw: unknown): NormalizedStoryReplyEvent | null {
  try {
    // deno-lint-ignore no-explicit-any
    const r = raw as any;
    if (!igUserId || !r || typeof r !== "object" || r.kind !== "story_reply") return null;
    const mid = nonEmptyString(r.mid);
    const senderId = nonEmptyString(r.sender_id);
    const storyId = nonEmptyString(r.story_id);
    if (!mid || !senderId || !storyId) return null;
    return buildStoryEvent(igUserId, {
      kind: "story_reply",
      mid,
      sender_id: senderId,
      story_id: storyId,
      text: typeof r.text === "string" ? r.text : null,
      timestamp: messagingTimestampToIso(r.timestamp),
    });
  } catch {
    return null;
  }
}
