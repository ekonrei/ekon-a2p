import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { LOCATION_ID_RE } from "@/lib/session";
import { getRequest } from "@/lib/store";

export const dynamic = "force-dynamic";

// The CRM's profile menu (Send Blast repo, public/addons/crm-menu.js) asks from the CRM page itself, on any of its
// addresses. No cookies are read, and the answer is one status word: never the note, the answers or the files.
const HEADERS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: HEADERS });

/** Body: { locationId, k } as plain text JSON, so the browser needs no extra permission request first. */
export async function POST(req: Request) {
  let body: any = null;
  try { body = JSON.parse(await req.text()); } catch { /* handled below */ }
  const locationId = String(body?.locationId ?? "");
  const embed = env.embedKey();
  if (!LOCATION_ID_RE.test(locationId)) return json({ error: "Unknown sub-account." }, 400);
  if (embed ? !safeEqual(String(body?.k ?? ""), embed) : env.isProd()) {
    await new Promise((r) => setTimeout(r, 400));
    return json({ error: "Not allowed." }, 401);
  }
  try {
    return json({ status: (await getRequest(locationId))?.status ?? null });
  } catch (e) {
    console.error("[menu-status]", e);
    return json({ error: "Try again later." }, 503);
  }
}
