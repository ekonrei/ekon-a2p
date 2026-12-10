// Lets EKON's own assistant (Grok) read requests and move them along without opening the admin page.
// It signs in with a secret in the Authorization header: A2P_AGENT_KEY, or the webhook secret Grok already has.
import { safeEqual } from "./crypto.ts";
import { STATUSES, type A2PRequest, type Status } from "./request.ts";

export const agentKey = (env: Record<string, string | undefined> = process.env) =>
  (env.A2P_AGENT_KEY || env.A2P_WEBHOOK_SECRET || "").trim();

/** True when the request carries "Authorization: Bearer <key>" with the right key. */
export function agentAllowed(header: string | null, env: Record<string, string | undefined> = process.env): boolean {
  const key = agentKey(env);
  const m = /^Bearer\s+(.+)$/i.exec((header || "").trim());
  return !!key && key.length >= 16 && !!m && safeEqual(m[1].trim(), key);
}

/** Statuses the client must get a note with (they read it to know what to fix). */
export const NEEDS_NOTE: Status[] = ["needs_info", "rejected"];

/** What the assistant sees about one request: everything EKON's admin page shows, minus file storage paths. */
export const agentView = (r: A2PRequest) => {
  const { docs, ...rest } = r;
  return { ...rest, docs: docs.map((d, index) => ({ index, name: d.name, type: d.type, size: d.size })) };
};

export const STATUS_LIST = STATUSES.join(", ");
