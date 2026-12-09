import crypto from "node:crypto";
import { env } from "./env.ts";
import { safeEqual } from "./crypto.ts";

const TTL_SECONDS = 12 * 60 * 60;

/** Its own kind of token: a session from Send Blast, the dashboard or onboarding is refused here, and the other way round. */
const AUDIENCE = "ekon-a2p:v1:";

function sign(kind: string, data: string) {
  return crypto.createHmac("sha256", env.sessionSecret()).update(AUDIENCE + kind + ":" + data).digest("base64url");
}

function make(kind: string, subject: string): string {
  const payload = Buffer.from(JSON.stringify({ s: subject, e: Math.floor(Date.now() / 1000) + TTL_SECONDS })).toString("base64url");
  return `${payload}.${sign(kind, payload)}`;
}

function read(kind: string, req: Request): string | null {
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !safeEqual(sig, sign(kind, payload))) return null;
  try {
    const { s, e } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof s !== "string" || typeof e !== "number" || e < Date.now() / 1000) return null;
    return s;
  } catch {
    return null;
  }
}

/** Bearer token held in memory by the iframe (no cookies: Safari blocks them in iframes). */
export const createSession = (locationId: string) => make("client", locationId);
export const readSession = (req: Request) => read("client", req);
/** EKON's admin page gets its own kind of session, so a client session can never open it. */
export const createAdminSession = () => make("admin", "ekon");
export const readAdminSession = (req: Request) => read("admin", req) === "ekon";

export const LOCATION_ID_RE = /^[A-Za-z0-9]{8,40}$/;
