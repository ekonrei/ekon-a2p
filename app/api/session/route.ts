import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { createSession, LOCATION_ID_RE } from "@/lib/session";

export const dynamic = "force-dynamic";

const OUTSIDE = "This page only opens from inside your CRM. Use the Request A2P link in the CRM's side menu.";

/** The CRM's menu link opens the page with the sub-account id and the embed key. That pair becomes a short-lived session. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const locationId = String(body?.locationId ?? "");
  const k = String(body?.k ?? "");
  if (!LOCATION_ID_RE.test(locationId)) return NextResponse.json({ error: OUTSIDE }, { status: 400 });
  const embed = env.embedKey();
  if (embed) {
    if (!safeEqual(k, embed)) {
      await new Promise((r) => setTimeout(r, 400));
      return NextResponse.json({ error: OUTSIDE }, { status: 401 });
    }
  } else if (env.isProd()) {
    return NextResponse.json({ error: "Request A2P isn't finished being set up: EMBED_KEY is missing from the hosting variables." }, { status: 500 });
  }
  try {
    return NextResponse.json({ token: createSession(locationId) });
  } catch {
    return NextResponse.json({ error: "Request A2P isn't finished being set up: SESSION_SECRET is missing from the hosting variables." }, { status: 500 });
  }
}
