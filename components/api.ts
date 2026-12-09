"use client";

// The session lives in memory only. Browsers block cookies inside an embedded page, so none are used.
let token: string | null = null;
let creds: { locationId: string; k: string } | null = null;

export class ApiError extends Error {
  status: number;
  setup: boolean;
  constructor(message: string, status: number, setup = false) {
    super(message);
    this.status = status;
    this.setup = setup;
  }
}

export async function signIn(locationId: string, k: string): Promise<void> {
  creds = { locationId, k };
  const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locationId, k }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) throw new ApiError(data.error || "Couldn't sign in.", res.status);
  token = data.token;
}

export async function call<T = any>(body: Record<string, unknown>, retried = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/a2p", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError("Can't reach EKON right now. Check your connection.", 0);
  }
  const fresh = res.headers.get("x-session");
  if (fresh) token = fresh;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.expired && creds && !retried) {
    await signIn(creds.locationId, creds.k);
    return call<T>(body, true);
  }
  if (!res.ok) throw new ApiError(data.error || "Something went wrong.", res.status, !!data.setup);
  return data as T;
}

let adminToken: string | null = null;
export async function admin<T = any>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json", ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}) }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError("Can't reach the app right now.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || "Something went wrong.", res.status, !!data.setup);
  if (body.action === "signin") adminToken = data.token;
  return data as T;
}
