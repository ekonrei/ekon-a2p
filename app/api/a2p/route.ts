import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { clientView, precheck, submit } from "@/lib/flow";
import { letterProblem, saveLetter } from "@/lib/letter";
import { createSession, readSession } from "@/lib/session";
import { getRequest, saveRequest, StoreError } from "@/lib/store";
import { tell } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (data: unknown, status = 200, headers?: Record<string, string>) => NextResponse.json(data, { status, headers });

/** load: JSON. submit: multipart form with "data" (JSON: answers, aged, confirmed, name) and any number of "docs" files. */
async function read(req: Request): Promise<{ action: string; body: any; files: File[] }> {
  if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
    const f = await req.formData().catch(() => null);
    if (!f) return { action: "", body: {}, files: [] };
    let body: any = {};
    try { body = JSON.parse(String(f.get("data") ?? "{}")); } catch { /* bad JSON counts as empty */ }
    const files = f.getAll("docs").filter((x): x is File => x instanceof File && x.size > 0);
    return { action: String(f.get("action") ?? ""), body, files };
  }
  const body = await req.json().catch(() => ({}));
  return { action: String(body?.action ?? ""), body, files: [] };
}

export async function POST(req: Request) {
  const locationId = readSession(req);
  if (!locationId) return json({ error: "Your session ended. Reloading.", expired: true }, 401);
  const fresh = { "x-session": createSession(locationId) };
  const { action, body, files } = await read(req);

  try {
    if (action === "load") return json(clientView(await getRequest(locationId)), 200, fresh);

    if (action === "submit") {
      const existing = await getRequest(locationId);
      const confirmed = body?.confirmed === true;
      // Check everything before the file is stored, so a bad answer never leaves a stray letter behind.
      const stop = precheck(existing, body?.answers, files.length, confirmed, body?.aged === true);
      if (stop && !stop.ok) return json({ error: stop.error, problems: stop.problems }, 400, fresh);
      const all: { bytes: Uint8Array; name: string }[] = [];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) return json({ error: "A few answers need a look.", problems: { docs: `${file.name} is over 10 MB. Try a smaller photo or a PDF.` } }, 400, fresh);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const bad = letterProblem(bytes, file.name);
        if (bad) return json({ error: "A few answers need a look.", problems: { docs: bad } }, 400, fresh);
        all.push({ bytes, name: file.name });
      }
      const docs = [];
      for (const [i, d] of all.entries()) docs.push(await saveLetter(locationId, d.bytes, d.name, i));
      const result = submit(existing, locationId, body?.answers, body?.name, confirmed, new Date().toISOString(), docs, crypto.randomUUID(), !!(process.env.A2P_WEBHOOK_URL || "").trim());
      if (!result.ok) return json({ error: result.error, problems: result.problems }, 400, fresh);
      await saveRequest(result.request);
      // The client doesn't wait for this. A try that fails is made again later (lib/alerts.ts).
      tell(locationId).catch((e) => console.error("[webhook]", (e as Error).message));
      return json(clientView(result.request), 200, fresh);
    }

    return json({ error: "Unknown request." }, 400, fresh);
  } catch (e) {
    if (e instanceof StoreError) return json({ error: e.message, setup: e.setup }, 503);
    console.error("[a2p]", action, e);
    return json({ error: "Something went wrong on our side. Try again in a minute. If it keeps happening, message EKON support." }, 500);
  }
}
