import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { createSession, LOCATION_ID_RE } from "@/lib/session";
import { openSso, ssoKey, ssoRequired } from "@/lib/ghlSso";

export const dynamic = "force-dynamic";

const OUTSIDE = "This page only opens from inside your CRM. Click your profile picture at the top right of your CRM, then Request A2P.";

const MISSING_EMBED = "Request A2P isn't finished being set up: EMBED_KEY is missing from the hosting variables.";
const SSO_NEEDED = "We couldn't confirm your CRM login. Click your profile picture at the top right of your CRM, then Request A2P, to open it again.";

/** The CRM's menu link (sub-account id + embed key), or HighLevel's signed sign-in, becomes a short-lived session. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const locationId = String(body?.locationId ?? "");
  const k = String(body?.k ?? "");
  if (!LOCATION_ID_RE.test(locationId)) return NextResponse.json({ error: OUTSIDE }, { status: 400 });
  // HighLevel's signed sign-in (lib/ghlSso.ts): a note only the CRM can make, naming the logged-in user's sub-account.
  const sso = body?.sso ? openSso(body.sso, ssoKey()) : null;
  if (sso?.locationId) {
    if (sso.locationId !== locationId) return NextResponse.json({ error: OUTSIDE }, { status: 401 });
  } else {
    const embed = env.embedKey();
    if (embed) {
      if (!safeEqual(k, embed)) {
        await new Promise((r) => setTimeout(r, 400));
        return NextResponse.json({ error: OUTSIDE }, { status: 401 });
      }
    } else if (env.isProd()) {
      return NextResponse.json({ error: MISSING_EMBED }, { status: 500 });
    }
    // Every client can see the menu-link key in their own link, so once SSO_REQUIRED is on it isn't enough alone.
    if (ssoRequired() && ssoKey()) return NextResponse.json({ error: SSO_NEEDED, sso: "required" }, { status: 401 });
  }
  try {
    return NextResponse.json({ token: createSession(locationId) });
  } catch {
    return NextResponse.json({ error: "Request A2P isn't finished being set up: SESSION_SECRET is missing from the hosting variables." }, { status: 500 });
  }
}
