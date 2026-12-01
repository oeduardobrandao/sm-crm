/** Longest session token the Hub endpoints read from `x-hub-session`. */
export const MAX_SESSION_LENGTH = 200;

/** Six decimal digits, the only shape `verify_code` forwards to the RPC. */
export const CODE_RE = /^\d{6}$/;

// Largest multiple of 1e6 that fits in a uint32. Draws at or above it are
// rejected, so `% 1e6` maps the accepted range onto 000000..999999 uniformly.
const CODE_SPACE = 1_000_000;
const UNBIASED_LIMIT = Math.floor(0x1_0000_0000 / CODE_SPACE) * CODE_SPACE; // 4294000000

/** 6-digit login code by rejection sampling over 4 random bytes (no modulo bias). */
export function generateLoginCode(randomValues: (n: number) => Uint8Array): string {
  for (;;) {
    const bytes = randomValues(4);
    const n = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
    if (n < UNBIASED_LIMIT) return String(n % CODE_SPACE).padStart(6, "0");
  }
}

export function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Same normalization as the SQL side (`lower(btrim(email))`); null when malformed. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

/** Fixed-code login for Apple's App Review (edge secrets HUB_APP_REVIEW_EMAIL / HUB_APP_REVIEW_CODE). */
export interface AppReviewLogin {
  email: string;
  code: string;
}

/**
 * The review login is on only when both secrets are set and well formed: the email normalised
 * like any typed address, the code six digits after a trim. Anything else turns the path off.
 */
export function parseAppReviewLogin(email: string | undefined, code: string | undefined): AppReviewLogin | null {
  const e = normalizeEmail(email);
  if (!e || typeof code !== "string") return null;
  const c = code.trim();
  if (!CODE_RE.test(c)) return null;
  return { email: e, code: c };
}

/**
 * Logs carry only a fixed message and the PostgREST/Postgres error code: an error message or
 * detail can echo parameters (the code, the session hash).
 */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unknown";
}
