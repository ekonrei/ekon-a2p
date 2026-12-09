import { NextResponse } from "next/server";
import { clientView, submit } from "@/lib/flow";
import { createSession, readSession } from "@/lib/session";
import { getRequest, saveRequest, StoreError } from "@/lib/store";

export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200, headers?: Record<string, string>) => NextResponse.json(data, { status, headers });

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");

  const locationId = readSession(req);
  if (!locationId) return json({ error: "Your session ended. Reloading.", expired: true }, 401);
  const fresh = { "x-session": createSession(locationId) };

  try {
    if (action === "load") return json(clientView(await getRequest(locationId)), 200, fresh);

    if (action === "submit") {
      const existing = await getRequest(locationId);
      const result = submit(existing, locationId, body?.answers, body?.name, body?.confirmed === true, new Date().toISOString());
      if (!result.ok) return json({ error: result.error, problems: result.problems }, 400, fresh);
      await saveRequest(result.request);
      return json(clientView(result.request), 200, fresh);
    }

    return json({ error: "Unknown request." }, 400, fresh);
  } catch (e) {
    if (e instanceof StoreError) return json({ error: e.message, setup: e.setup }, 503);
    console.error("[a2p]", action, e);
    return json({ error: "Something went wrong on our side. Try again in a minute. If it keeps happening, message EKON support." }, 500);
  }
}
