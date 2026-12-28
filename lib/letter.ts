// The client's business documents (EIN letter / CP 575, 147C, Articles of Organization). Kept in a private Supabase Storage bucket; only EKON's admin page reads it.
import { promises as fs } from "node:fs";
import path from "node:path";
import { env } from "./env.ts";
import { StoreError } from "./store.ts";
import type { Letter } from "./request.ts";

export type { Letter };

export const BUCKET = "a2p-letters";
export const MAX_BYTES = 10 * 1024 * 1024;


/** Works out the real file type from its first bytes, so a renamed file can't pass as a PDF. */
export function sniff(b: Uint8Array): { type: string; ext: string } | null {
  const at = (i: number, s: string) => [...s].every((c, j) => b[i + j] === c.charCodeAt(0));
  if (at(0, "%PDF-")) return { type: "application/pdf", ext: "pdf" };
  if (b[0] === 0x89 && at(1, "PNG")) return { type: "image/png", ext: "png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (at(4, "ftyp") && ["heic", "heix", "mif1", "msf1", "hevc"].some((k) => at(8, k))) return { type: "image/heic", ext: "heic" };
  if (at(0, "RIFF") && at(8, "WEBP")) return { type: "image/webp", ext: "webp" };
  return null;
}

/** Plain-words problem with an uploaded file, or null when it can be kept. */
export function letterProblem(bytes: Uint8Array | null, name = "That file"): string | null {
  if (!bytes || bytes.length === 0) return `${name} is empty.`;
  if (bytes.length > MAX_BYTES) return `${name} is over 10 MB. Try a smaller photo or a PDF.`;
  if (!sniff(bytes)) return `${name} isn't a PDF or a photo (JPG, PNG or HEIC).`;
  return null;
}

const cleanName = (n: string) => n.replace(/[^\w.\- ]+/g, "_").slice(-80) || "ein-letter";

function localDir(): string | null {
  if (env.localStore()) return path.join(path.dirname(path.resolve(env.localStore())), "letters");
  if (!env.supabaseUrl() && !env.isProd()) return path.resolve(".data/letters");
  return null;
}

async function storage(p: string, init: RequestInit): Promise<Response> {
  const url = env.supabaseUrl();
  const key = env.supabaseKey();
  if (!url || !key) throw new StoreError("Request A2P's storage isn't set up yet. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the hosting variables.", true);
  try {
    return await fetch(`${url}/storage/v1/${p}`, {
      ...init,
      headers: { apikey: key, Authorization: `Bearer ${key}`, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(30000),
      cache: "no-store",
    });
  } catch {
    throw new StoreError("Couldn't reach file storage. Try again in a moment.");
  }
}

/** Saves a document under the sub-account's folder. Every file gets its own name, so an older one is never overwritten. */
export async function saveLetter(locationId: string, bytes: Uint8Array, name: string, n = 0): Promise<Letter> {
  const kind = sniff(bytes)!;
  const p = `${locationId}/${Date.now()}-${n}.${kind.ext}`;
  const dir = localDir();
  if (dir) {
    await fs.mkdir(path.join(dir, locationId), { recursive: true });
    await fs.writeFile(path.join(dir, p), bytes);
  } else {
    const res = await storage(`object/${BUCKET}/${p}`, { method: "POST", headers: { "Content-Type": kind.type, "x-upsert": "false" }, body: bytes as unknown as BodyInit });
    if (!res.ok) {
      const t = await res.text();
      if (/bucket not found|not found/i.test(t)) throw new StoreError("One setup step is left: run supabase/a2p_requests.sql in Supabase again. It makes the private folder for business documents.", true);
      throw new StoreError(`Couldn't save your document (storage error ${res.status}).`);
    }
  }
  return { path: p, name: cleanName(name), type: kind.type, size: bytes.length };
}

export async function readLetter(l: Letter): Promise<Uint8Array | null> {
  if (!/^[A-Za-z0-9]{8,40}\/\d+(-\d+)?\.(pdf|png|jpg|heic|webp)$/.test(l.path)) return null;
  const dir = localDir();
  if (dir) {
    try {
      return new Uint8Array(await fs.readFile(path.join(dir, l.path)));
    } catch {
      return null;
    }
  }
  const res = await storage(`object/${BUCKET}/${l.path}`, { method: "GET" });
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

const RETRY_MS = 500;

/** Deletes documents for good. Tries three times, then throws: the caller keeps the request, so no file is left behind that nobody can find. */
export async function deleteLetters(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const dir = localDir();
  if (dir) {
    await Promise.all(paths.map((p) => fs.rm(path.join(dir, p), { force: true })));
    return;
  }
  for (let tries = 1; ; tries++) {
    // A file that is already gone counts as deleted: storage answers 200 without it in the list.
    const res = await storage(`object/${BUCKET}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths }) }).catch(() => null);
    if (res?.ok) return;
    console.error("[letters] delete", res ? `storage error ${res.status}` : "no answer", "try", tries);
    if (tries === 3) throw new StoreError("Couldn't delete this client's documents, so the request is still here too. Try again in a minute.");
    await new Promise((r) => setTimeout(r, RETRY_MS * tries));
  }
}
