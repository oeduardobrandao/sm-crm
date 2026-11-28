/**
 * Payload building for the OpenAI ads Conversions API sender (openai-capi-cron).
 *
 * normalizeAds* mirror apps/crm/src/lib/openaiAdsLoader.ts (semantics, not imports);
 * openai-ads-fixtures.json runs through both sides to keep them equal.
 */

/** Columns returned by the `openai_ads_claim` RPC. */
export interface ClaimedRow {
  id: number;
  event_key: string;
  event_type: string;
  user_id: string;
  amount_cents: number | null;
  currency: string | null;
  occurred_at: string;
  attempts: number;
  oppref: string | null;
  obref: string | null;
  email: string | null;
  nome: string | null;
  telefone: string | null;
}

export interface CapiEvent {
  id: string;
  type: string;
  timestamp_ms: number;
  action_source: "web";
  source_url: string;
  oppref?: string;
  user: {
    obref?: string;
    emails_sha256?: string[];
    phone_numbers_sha256?: string[];
    external_ids_sha256: string[];
    first_names_sha256?: string[];
    last_names_sha256?: string[];
  };
  data: { type: string; amount?: number; currency?: string };
}

export const SOURCE_URL = "https://www.mesaas.com.br/";

export function normalizeAdsEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim().toLowerCase();
  return v && v.includes("@") ? v : null;
}

export function normalizeAdsPhone(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (!trimmed.startsWith("+")) {
    digits = digits.replace(/^0+/, "");
    const usLike = digits.length === 11 && digits[0] === "1" && !/^1[1-9]9/.test(digits);
    if ((digits.length === 10 || digits.length === 11) && !usLike) digits = `55${digits}`;
  }
  digits = digits.replace(/^0+/, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function normalizeAdsName(raw: string | null | undefined): string | null {
  const v = raw
    ?.toLowerCase()
    .replace(/[\s!-/:-@[-`{-~]/g, "")
    .trim();
  return v || null;
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function buildCapiEvent(row: ClaimedRow): Promise<CapiEvent> {
  const words = (row.nome ?? "").trim().split(/\s+/).filter(Boolean);
  const hashed = async (v: string | null): Promise<string[] | undefined> => v ? [await sha256Hex(v)] : undefined;

  const emails = await hashed(normalizeAdsEmail(row.email));
  const phones = await hashed(normalizeAdsPhone(row.telefone));
  const first = await hashed(words.length ? normalizeAdsName(words[0]) : null);
  const last = await hashed(words.length > 1 ? normalizeAdsName(words[words.length - 1]) : null);
  const user: CapiEvent["user"] = {
    ...(row.obref ? { obref: row.obref } : {}),
    ...(emails ? { emails_sha256: emails } : {}),
    ...(phones ? { phone_numbers_sha256: phones } : {}),
    external_ids_sha256: [await sha256Hex(row.user_id)],
    ...(first ? { first_names_sha256: first } : {}),
    ...(last ? { last_names_sha256: last } : {}),
  };

  const data: CapiEvent["data"] = {
    type: row.event_type === "registration_completed" ? "customer_action" : "plan_enrollment",
  };
  if (data.type === "plan_enrollment" && row.amount_cents != null && row.currency) {
    data.amount = row.amount_cents;
    data.currency = row.currency;
  }

  const event: CapiEvent = {
    id: await sha256Hex(row.event_key),
    type: row.event_type,
    timestamp_ms: Date.parse(row.occurred_at),
    action_source: "web",
    source_url: SOURCE_URL,
    ...(row.oppref ? { oppref: row.oppref } : {}),
    user,
    data,
  };
  return event;
}
