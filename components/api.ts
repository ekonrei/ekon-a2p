"use client";
import { askCrmForSignIn } from "./crmSignIn";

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
  const post = (note: string | null) => fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locationId, k, sso: note }) });
  // The menu-link key first. When the server says the key alone isn't enough (SSO_REQUIRED), ask the CRM page for
  // HighLevel's signed sign-in and send that (components/crmSignIn.ts). It's kept for quiet re-sign-ins.
  let res = await post(ssoNote);
  let data = await res.json().catch(() => ({}));
  if (!res.ok && data.sso === "required") {
    ssoNote = await askCrmForSignIn();
    if (ssoNote) { res = await post(ssoNote); data = await res.json().catch(() => ({})); }
  }
  if (!res.ok || !data.token) { ssoNote = null; throw new ApiError(data.error || "Couldn't sign in.", res.status); }
  token = data.token;
}

/** HighLevel's signed sign-in note, once the CRM handed it over (other EKON apps can be connected with it too). */
let ssoNote: string | null = null;
export const signedNote = () => ssoNote;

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

/** Sends a form with a file. Same session rules as call(). */
export async function callForm<T = any>(form: FormData, retried = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/a2p", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
  } catch {
    throw new ApiError("Can't reach EKON right now. Check your connection.", 0);
  }
  const fresh = res.headers.get("x-session");
  if (fresh) token = fresh;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.expired && creds && !retried) {
    await signIn(creds.locationId, creds.k);
    return callForm<T>(form, true);
  }
  if (!res.ok) throw Object.assign(new ApiError(data.error || "Something went wrong.", res.status, !!data.setup), { problems: data.problems });
  return data as T;
}

/** Fetches a file from the admin API (the EIN letter) as a blob. */
export async function adminBlob(body: Record<string, unknown>): Promise<Blob> {
  const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json", ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}) }, body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error || "Couldn't open the file.", res.status);
  }
  return res.blob();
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
