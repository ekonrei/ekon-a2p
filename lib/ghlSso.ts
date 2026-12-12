// HighLevel's signed sign-in ("user context"): the CRM page hands over an encrypted note of who is logged in and
// which sub-account is open, sealed with EKON's Marketplace app Shared Secret (Railway variable GHL_SSO_KEY).
// Only someone with that secret can make one, so the sub-account in it can be trusted. A client can only ever get a
// note for the sub-account they are logged in to, which is what stops one client opening another client's apps.
//
// The note is CryptoJS AES with a passphrase (OpenSSL "Salted__" format: EVP_BytesToKey with MD5, AES-256-CBC).
// Decrypted here with Node's own crypto, so no extra package is needed.
import crypto from "node:crypto";

export type SsoUser = { locationId: string | null; userId: string | null; companyId: string | null; type: string | null };

/** Reads a sealed note. null when there is no secret, the note is not sealed with it, or it isn't the CRM's shape. */
export function openSso(payload: unknown, secret: string): SsoUser | null {
  if (!secret || typeof payload !== "string" || payload.length > 20_000) return null;
  try {
    const raw = Buffer.from(payload, "base64");
    if (raw.length < 32 || raw.subarray(0, 8).toString("latin1") !== "Salted__") return null;
    const salt = raw.subarray(8, 16);
    const body = raw.subarray(16);
    // EVP_BytesToKey(MD5): 32-byte key + 16-byte IV.
    const pass = Buffer.from(secret, "utf8");
    let prev = Buffer.alloc(0);
    const out: Buffer[] = [];
    let len = 0;
    while (len < 48) {
      prev = crypto.createHash("md5").update(Buffer.concat([prev, pass, salt])).digest();
      out.push(prev);
      len += prev.length;
    }
    const kiv = Buffer.concat(out);
    const d = crypto.createDecipheriv("aes-256-cbc", kiv.subarray(0, 32), kiv.subarray(32, 48));
    const json = Buffer.concat([d.update(body), d.final()]).toString("utf8");
    const data = JSON.parse(json);
    if (!data || typeof data !== "object") return null;
    const str = (v: unknown) => (typeof v === "string" && v ? v : null);
    if (!str(data.userId)) return null; // every real note names the user
    return { locationId: str(data.activeLocation), userId: str(data.userId), companyId: str(data.companyId), type: str(data.type) };
  } catch {
    return null;
  }
}

/** "true" in SSO_REQUIRED: the plain menu-link key alone no longer opens the app. */
export const ssoRequired = () => /^(1|true|yes|on)$/i.test(String(process.env.SSO_REQUIRED ?? "").trim());

/** EKON's Marketplace app Shared Secret (Railway variable GHL_SSO_KEY). Empty: the signed sign-in is off. */
export const ssoKey = () => String(process.env.GHL_SSO_KEY ?? "").trim();
