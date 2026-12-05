import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * HMAC signatures for the fs driver's local URLs (`/api/storage/local/<key>`).
 * The signed payload covers the method, key, expiry and (for PUT) the exact
 * content type and length, so a URL can't be reused for other bytes.
 */
export interface LocalSignature {
  method: "GET" | "PUT";
  key: string;
  exp: number;
  contentType?: string;
  contentLength?: number;
}

function payload(s: LocalSignature): string {
  return [s.method, s.key, s.exp, s.contentType ?? "", s.contentLength ?? ""].join("\n");
}

export function signLocal(s: LocalSignature, secret: string): string {
  return createHmac("sha256", secret).update(payload(s)).digest("base64url");
}

export function verifyLocal(s: LocalSignature, sig: string, secret: string, now = Date.now()): boolean {
  if (!Number.isFinite(s.exp) || s.exp * 1000 < now) return false;
  const expected = Buffer.from(signLocal(s, secret));
  const actual = Buffer.from(sig);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
