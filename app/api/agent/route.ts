import { NextResponse } from "next/server";
import { agentAllowed, agentKey, agentView, NEEDS_NOTE, STATUS_LIST } from "@/lib/agent";
import { setStatus } from "@/lib/flow";
import { isStatus } from "@/lib/request";
import { getRequest, listAll, saveRequest, StoreError } from "@/lib/store";

export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

// Wrong keys slow down per caller: 10 tries, then 15 minutes.
const tries = new Map<string, { n: number; until: number }>();
// The caller's address as Railway's edge reports it: x-real-ip, else the LAST x-forwarded-for hop (the one the edge
// added). The first hop is whatever the caller typed, so counting by it let anyone dodge the limit.
const caller = (req: Request) => {
  const real = (req.headers.get("x-real-ip") || "").trim();
  const hops = (req.headers.get("x-forwarded-for") || "").split(",").map((h) => h.trim()).filter(Boolean);
  return (real || hops[hops.length - 1] || "local").slice(0, 64);
};

/**
 * For EKON's assistant (Grok). POST JSON with header "Authorization: Bearer <A2P_AGENT_KEY or A2P_WEBHOOK_SECRET>".
 *   { "action": "list", "status": "received" }                       -> requests (status optional)
 *   { "action": "get", "submissionId": "..." }  or  "locationId"      -> one request
 *   { "action": "status", "submissionId": "...", "status": "approved", "note": "..." }
 * Statuses: received, submitted, needs_info, approved, rejected. needs_info and rejected need a note (the client reads it word for word).
 */
export async function POST(req: Request) {
  const who = caller(req);
  const t = tries.get(who);
  if (t && t.n >= 10 && t.until > Date.now()) return json({ error: "Too many wrong keys. Wait 15 minutes." }, 429);
  if (!agentKey()) return json({ error: "No key is set. Add A2P_AGENT_KEY (or A2P_WEBHOOK_SECRET) in Railway." }, 503);
  if (!agentAllowed(req.headers.get("authorization"))) {
    tries.set(who, { n: (t && t.until > Date.now() ? t.n : 0) + 1, until: Date.now() + 15 * 60000 });
    return json({ error: "Wrong or missing key. Send Authorization: Bearer <key>." }, 401);
  }
  tries.delete(who);

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");
  try {
    if (action === "list") {
      const all = await listAll();
      const want = body?.status;
      if (want && !isStatus(want)) return json({ error: `Unknown status. Use one of: ${STATUS_LIST}.` }, 400);
      return json({ requests: all.filter((r) => !want || r.status === want).map(agentView) });
    }

    const sid = String(body?.submissionId ?? "").trim();
    const loc = String(body?.locationId ?? "").trim();
    if (!sid && !loc) return json({ error: "Send submissionId (from the webhook) or locationId." }, 400);
    const r = loc ? await getRequest(loc) : (await listAll()).find((x) => x.submission_id === sid) ?? null;
    if (!r || (sid && r.submission_id !== sid)) {
      return json({ error: sid ? "No request has that submissionId. The client may have sent a newer one: use locationId or list." : "No request for that locationId." }, 404);
    }

    if (action === "get") return json({ request: agentView(r) });

    if (action === "status") {
      if (!isStatus(body?.status)) return json({ error: `Unknown status. Use one of: ${STATUS_LIST}.` }, 400);
      const note = String(body?.note ?? "").trim();
      if (NEEDS_NOTE.includes(body.status) && !note) return json({ error: "needs_info and rejected need a note. The client reads it word for word." }, 400);
      const next = setStatus(r, body.status, note, new Date().toISOString());
      await saveRequest(next);
      return json({ ok: true, request: agentView(next) });
    }

    return json({ error: "Unknown action. Use list, get or status." }, 400);
  } catch (e) {
    if (e instanceof StoreError) return json({ error: e.message }, 503);
    console.error("[agent]", action, e);
    return json({ error: "Something went wrong. Try again in a minute." }, 500);
  }
}
