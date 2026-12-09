import { NextResponse } from "next/server";
import { storeOk } from "@/lib/store";

export const dynamic = "force-dynamic";

/** For EKON and Railway: is the app up, can it reach its table, and which settings are missing. Shows no values. */
export async function GET() {
  const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SESSION_SECRET", "EMBED_KEY", "ADMIN_SETUP_KEY"].filter((k) => !process.env[k]);
  const storage = await storeOk();
  return NextResponse.json({ ok: storage && missing.length === 0, storage, missing });
}
