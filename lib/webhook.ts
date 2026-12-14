// Tells EKON's other systems about each submission: a signed POST to A2P_WEBHOOK_URL (Stripe-style signature).
// When A2P_WEBHOOK_BEARER_SECRET is set, the same POST also sends Authorization: Bearer <that secret>
// for receivers that reject the Stripe-style header. Unset, the request is unchanged.
// It never holds up or breaks the client's form: no URL means nothing is sent, and errors are only logged.
import crypto from "node:crypto";
import { countryOf, VOLUMES, type A2PRequest } from "./request.ts";

export const EVENT = "a2p_request.submitted";

const orNull = (v: string | undefined | null) => (v && v.trim() ? v.trim() : null);

/** The payload shape EKON asked for. Fields the form doesn't collect are null. */
export function payload(r: A2PRequest) {
  const country = countryOf(r.state);
  return {
    event: EVENT,
    submissionId: r.submission_id,
    submittedAt: r.submitted_at,
    client: {
      fullName: orNull(`${r.firstName} ${r.lastName}`),
      email: orNull(r.email),
      stripeEmail: null,
      phone: orNull(r.phone),
    },
    business: {
      legalName: orNull(r.llcName),
      dbaName: null,
      // For Canada this holds the 9-digit Business Number (BN); taxIdType says which.
      ein: orNull(r.ein),
      taxIdType: country === "CA" ? "BN" : "EIN",
      entityType: country === "CA" ? "Corporation" : "LLC",
      website: null,
      address: { street: orNull(r.street), city: orNull(r.city), state: orNull(r.state), zip: orNull(r.zip), country },
    },
    a2p: {
      subAccountName: orNull(r.crm_name),
      // "low" (6,000/day, $23.50) or "high" (600,000/day, $67.05); null for requests sent before the pick existed.
      messagingVolume: r.volume === "low" || r.volume === "high" ? r.volume : null,
      messagingVolumeLabel: r.volume === "low" || r.volume === "high" ? `${VOLUMES[r.volume].label} (${VOLUMES[r.volume].line}, ${VOLUMES[r.volume].fee})` : null,
      notes: null,
    },
  };
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`, the same scheme Stripe uses. */
export function sign(body: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  const v1 = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

export type SendResult = { sent: false; reason: string } | { sent: true; status: number; ok: boolean };

/** Sends one payload. Waits at most 5 seconds and never throws. */
export async function send(data: unknown, env: Record<string, string | undefined> = process.env): Promise<SendResult> {
  const url = (env.A2P_WEBHOOK_URL || "").trim();
  if (!url) return { sent: false, reason: "A2P_WEBHOOK_URL isn't set." };
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && !(u.hostname === "localhost" || u.hostname === "127.0.0.1")) return { sent: false, reason: "A2P_WEBHOOK_URL must start with https:// (it carries EINs)." };
  } catch {
    return { sent: false, reason: "A2P_WEBHOOK_URL isn't a valid address." };
  }
  const body = JSON.stringify(data);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // Trimmed: a space or line break pasted into Railway would otherwise change every signature.
  const secret = (env.A2P_WEBHOOK_SECRET || "").trim();
  if (secret) headers["X-Webhook-Signature"] = sign(body, secret);
  // Separate from A2P_WEBHOOK_SECRET (that one also authenticates /api/agent). Trimmed the same way.
  // Only the header is added; the secret is never written to logs.
  const bearer = (env.A2P_WEBHOOK_BEARER_SECRET || "").trim();
  if (bearer) headers["Authorization"] = `Bearer ${bearer}`;
  try {
    const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(5000), redirect: "manual" });
    return { sent: true, status: res.status, ok: res.ok };
  } catch (e) {
    if ((e as Error)?.name === "TimeoutError") return { sent: false, reason: "The webhook didn't answer within 5 seconds." };
    // Name the network error (address not found, refused, certificate problem) so it can be fixed without guessing.
    const c = (e as any)?.cause;
    const code = String(c?.code || c?.message || (e as Error)?.message || "").slice(0, 120);
    const host = (() => { try { return new URL(url).host; } catch { return "the webhook address"; } })();
    const why = /ENOTFOUND|EAI_AGAIN/.test(code) ? `${host} doesn't exist on the internet (check the address for typos)`
      : /ECONNREFUSED/.test(code) ? `${host} refused the connection (is the receiver running and public?)`
      : /CERT|SSL|TLS/i.test(code) ? `${host} has an HTTPS certificate problem`
      : `${host} couldn't be reached`;
    return { sent: false, reason: `Couldn't reach the webhook: ${why}.${code ? ` (${code})` : ""}` };
  }
}

/** Fire and forget after a submission is saved. */
export function notifySubmitted(r: A2PRequest): void {
  send(payload(r)).then((res) => {
    if (res.sent && !res.ok) console.error("[webhook] answered", res.status, "for", r.submission_id);
    if (!res.sent && process.env.A2P_WEBHOOK_URL) console.error("[webhook]", res.reason);
  }).catch((e) => console.error("[webhook]", e));
}

/** A made-up submission for the admin page's "Send test webhook" button. */
export function samplePayload(now = new Date().toISOString()) {
  return payload({
    location_id: "TestLocation0001", submission_id: `test-${crypto.randomUUID()}`, docs: [], crm_name: "EKON Test Sub-account",
    llcName: "Test Home Buyers LLC", ein: "12-3456789", firstName: "Test", lastName: "Client", phone: "(317) 555-0142", email: "test@example.com",
    street: "450 Market St Suite 200", city: "Indianapolis", state: "IN", zip: "46204", volume: "low",
    status: "received", note: "", history: [], submitted_at: now, updated_at: now,
  });
}
