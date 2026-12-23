import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { setStatus } from "@/lib/flow";
import { isStatus } from "@/lib/request";
import { createAdminSession, LOCATION_ID_RE, readAdminSession } from "@/lib/session";
import { deleteRequest, getRequest, listAll, saveRequest, StoreError } from "@/lib/store";
import { deleteLetters, readLetter } from "@/lib/letter";
import { tell } from "@/lib/alerts";
import { samplePayload, send } from "@/lib/webhook";

export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

// Wrong keys slow down per caller: 5 tries, then 15 minutes.
const tries = new Map<string, { n: number; until: number }>();
// The caller's address as Railway's edge reports it: x-real-ip, else the LAST x-forwarded-for hop (the one the edge
// added). The first hop is whatever the caller typed, so counting by it let anyone dodge the limit.
const caller = (req: Request) => {
  const real = (req.headers.get("x-real-ip") || "").trim();
  const hops = (req.headers.get("x-forwarded-for") || "").split(",").map((h) => h.trim()).filter(Boolean);
  return (real || hops[hops.length - 1] || "local").slice(0, 64);
};

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");
  try {
    if (action === "signin") {
      const who = caller(req);
      const t = tries.get(who);
      if (t && t.n >= 5 && t.until > Date.now()) return json({ error: "Too many wrong keys. Wait 15 minutes." }, 429);
      const key = env.adminSetupKey();
      if (!key) return json({ error: "ADMIN_SETUP_KEY is missing from the hosting variables." }, 500);
      if (!safeEqual(String(body?.key ?? "").trim(), key)) {
        tries.set(who, { n: (t && t.until > Date.now() ? t.n : 0) + 1, until: Date.now() + 15 * 60000 });
        await new Promise((r) => setTimeout(r, 500));
        return json({ error: "That isn't the EKON setup key." }, 403);
      }
      tries.delete(who);
      return json({ token: createAdminSession() });
    }

    if (!readAdminSession(req)) return json({ error: "Signed out. Enter the setup key again.", expired: true }, 401);

    if (action === "list") return json({ requests: await listAll(), webhook: !!process.env.A2P_WEBHOOK_URL });

    // Sends one made-up submission to A2P_WEBHOOK_URL, so EKON can check the signature and payload end to end.
    if (action === "webhook_test") {
      const data = samplePayload();
      const res = await send(data);
      return json({ result: res, payload: data });
    }

    const locationId = String(body?.locationId ?? "").trim();
    if (!LOCATION_ID_RE.test(locationId)) return json({ error: "Unknown sub-account." }, 400);
    const r = await getRequest(locationId);
    if (!r) return json({ error: "That request is gone. Refresh the list." }, 404);

    // EKON's other system didn't hear about this one: try once more now.
    if (action === "tell") return json({ request: await tell(locationId, { force: true }) });

    if (action === "status") {
      if (!isStatus(body?.status)) return json({ error: "Unknown status." }, 400);
      const next = setStatus(r, body.status, body?.note, new Date().toISOString());
      await saveRequest(next);
      return json({ request: next });
    }

    // A document goes to EKON's browser as a file. It is never sent to the client's side.
    if (action === "doc") {
      const doc = r.docs[Number(body?.index)];
      const bytes = doc ? await readLetter(doc) : null;
      if (!bytes || !doc) return json({ error: "That document isn't on file." }, 404);
      return new NextResponse(bytes as unknown as BodyInit, { headers: { "Content-Type": doc.type || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }

    if (action === "delete") {
      await deleteLetters(r.docs.map((d) => d.path));
      await deleteRequest(locationId);
      return json({ deleted: locationId });
    }

    return json({ error: "Unknown request." }, 400);
  } catch (e) {
    if (e instanceof StoreError) return json({ error: e.message, setup: e.setup }, 503);
    console.error("[admin]", action, e);
    return json({ error: "Something went wrong. Try again in a minute." }, 500);
  }
}
