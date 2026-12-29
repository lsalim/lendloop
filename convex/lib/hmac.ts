// HMAC-SHA256 signing for requests between Convex and n8n.
//
//   signature = hex(HMAC-SHA256(secret, `${timestamp}.${message}`))
//
// `message` is the raw request body for POST, or the path (with any query)
// for GET. `timestamp` is Unix seconds. Each direction has its own secret.
// Requests older (or newer) than 5 minutes are refused, so a captured request
// can't be replayed later.

export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const SIGNATURE_HEADER = "x-lendloop-signature";
export const MAX_AGE_SECONDS = 5 * 60;

const encoder = new TextEncoder();

function importKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

export async function sign(secret: string, timestamp: string, message: string): Promise<string> {
  const key = await importKey(secret, "sign");
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${message}`)));
}

/** Constant-time check (crypto.subtle.verify), so timing leaks nothing. */
export async function verify(
  secret: string,
  timestamp: string,
  message: string,
  signature: string,
): Promise<boolean> {
  const bytes = fromHex(signature);
  if (bytes === null) return false;
  const key = await importKey(secret, "verify");
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`${timestamp}.${message}`));
}

export function isFresh(timestamp: string, nowMs: number): boolean {
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  return Math.abs(nowMs / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS;
}

/** Headers for a signed request. */
export async function signedHeaders(
  secret: string,
  message: string,
  nowMs: number,
): Promise<Record<string, string>> {
  const timestamp = String(Math.floor(nowMs / 1000));
  return {
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: await sign(secret, timestamp, message),
  };
}

/** True if the request carries a fresh, valid signature over `message`. */
export async function verifyRequest(
  request: Request,
  secret: string,
  message: string,
  nowMs: number,
): Promise<boolean> {
  const timestamp = request.headers.get(TIMESTAMP_HEADER);
  const signature = request.headers.get(SIGNATURE_HEADER);
  if (!timestamp || !signature || !isFresh(timestamp, nowMs)) return false;
  return verify(secret, timestamp, message, signature);
}
