import crypto from "node:crypto";

/** Compares two secrets in constant time. This app stores no keys, so it needs no encryption of its own. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
