"use client";
// Asks the CRM page for HighLevel's signed sign-in (lib/ghlSso.ts on the server). Two ways it can come:
//  - HighLevel itself answers REQUEST_USER_DATA (when the page is a Marketplace app page),
//  - EKON's small helper in the CRM's Custom JavaScript answers "ekon-sso-request" (public/addons/ekon-sso.js), for the
//    Custom Menu Links. It only ever answers this app's own address.
// Nothing secret goes out: the note that comes back is sealed, and only the server can open it.
export function askCrmForSignIn(timeoutMs = 3000): Promise<string | null> {
  if (typeof window === "undefined" || window.parent === window) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (v: string | null) => { window.removeEventListener("message", onMsg); if (timer) clearTimeout(timer); resolve(v); };
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { message?: string; type?: string; id?: string; payload?: unknown } | null;
      if (!d || typeof d !== "object") return;
      if (d.message === "REQUEST_USER_DATA_RESPONSE" && typeof d.payload === "string" && d.payload) done(d.payload);
      else if (d.type === "ekon-sso-response" && d.id === id && typeof d.payload === "string" && d.payload) done(d.payload);
    };
    window.addEventListener("message", onMsg);
    try { window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*"); } catch { /* not allowed: wait for the helper */ }
    try { window.parent.postMessage({ type: "ekon-sso-request", id }, "*"); } catch { /* same */ }
    timer = setTimeout(() => done(null), timeoutMs);
  });
}
