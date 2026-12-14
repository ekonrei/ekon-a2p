import { NextResponse } from "next/server";
import { storeOk } from "@/lib/store";

export const dynamic = "force-dynamic";

/** For EKON and Railway: is the app up, can it reach its table, and which settings are missing. Shows no values. */
export async function GET() {
  const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SESSION_SECRET", "EMBED_KEY", "ADMIN_SETUP_KEY"].filter((k) => !process.env[k]);
  const storage = await storeOk();
  // The webhook is optional: it shows here so EKON can see it is switched on. Booleans only — never the secret values.
  return NextResponse.json({ ok: storage && missing.length === 0, storage, missing, webhook: !!process.env.A2P_WEBHOOK_URL, webhookSigned: !!process.env.A2P_WEBHOOK_SECRET, webhookBearer: !!process.env.A2P_WEBHOOK_BEARER_SECRET });
}
