// Where A2P requests are kept: one row per CRM sub-account in a2p_requests. Nothing is ever written to the CRM.
import { promises as fs } from "node:fs";
import path from "node:path";
import { env } from "./env.ts";
import { cleanDocs, FIELDS, isStatus, tidy, type A2PRequest, type HistoryLine, type Told } from "./request.ts";

export class StoreError extends Error {
  setup: boolean;
  constructor(message: string, setup = false) {
    super(message);
    this.setup = setup;
  }
}

const TABLE = "a2p_requests";
const COLS = ["location_id", "submission_id", "docs", "crm_name", "status", "note", "history", "submitted_at", "updated_at", "llc_name", "ein", "first_name", "last_name", "phone", "email", "street", "city", "state", "zip", "volume"].join(",");

// The table uses snake_case; the app uses the field names in request.ts.
const DB: Record<(typeof FIELDS)[number], string> = {
  llcName: "llc_name", ein: "ein", firstName: "first_name", lastName: "last_name", phone: "phone", email: "email", street: "street", city: "city", state: "state", zip: "zip", volume: "volume",
};

function useFile(): string | null {
  if (env.localStore()) return path.resolve(env.localStore());
  if (!env.supabaseUrl() && !env.isProd()) return path.resolve(".data/requests.json");
  return null;
}

async function readFile(file: string): Promise<Record<string, any>> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return {};
  }
}

async function rest(pathAndQuery: string, init: RequestInit = {}): Promise<any> {
  const url = env.supabaseUrl();
  const key = env.supabaseKey();
  if (!url || !key) throw new StoreError("Request A2P's storage isn't set up yet. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the hosting variables.", true);
  let res: Response;
  try {
    res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
      ...init,
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch {
    throw new StoreError("Couldn't reach storage. Try again in a moment.");
  }
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 404 || /PGRST205|does not exist|schema cache/i.test(text)) {
      throw new StoreError("One setup step is left: run supabase/a2p_requests.sql in Supabase (see docs/SETUP.md, Part 1). It is safe to run again.", true);
    }
    if (/42501|permission denied/i.test(text)) {
      throw new StoreError("One setup step is left: run supabase/a2p_requests.sql in Supabase again. Its last line lets the app use its own table.", true);
    }
    if (res.status === 401 || res.status === 403) {
      throw new StoreError("The database didn't accept the app's key. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are the same ones Send Blast uses.", true);
    }
    throw new StoreError(`Storage error ${res.status}.`);
  }
  return text ? JSON.parse(text) : null;
}

const iso = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date(0).toISOString());

const told = (t: any): { told?: Told } => (!t || typeof t !== "object" ? {} : {
  told: t.ok === true ? { ok: true, tries: Number(t.tries) || 0 } : { ok: false, tries: Number(t.tries) || 0, next: typeof t.next === "string" ? iso(t.next) : null, ...(t.why ? { why: String(t.why).slice(0, 300) } : {}) },
});

/** A stored row, checked field by field, in the app's shape. */
export function shape(row: any): A2PRequest {
  const answers = tidy(Object.fromEntries(FIELDS.map((f) => [f, row?.[DB[f]] ?? row?.[f]])));
  const history = Array.isArray(row?.history)
    ? row.history.filter((h: any) => h && isStatus(h.status)).map((h: any): HistoryLine => ({ status: h.status, at: iso(h.at), ...told(h.told) })).slice(-50)
    : [];
  return {
    ...answers,
    location_id: String(row?.location_id ?? ""),
    submission_id: String(row?.submission_id ?? ""),
    docs: cleanDocs(row?.docs),
    crm_name: String(row?.crm_name ?? "").slice(0, 80),
    status: isStatus(row?.status) ? row.status : "received",
    note: String(row?.note ?? "").slice(0, 1000),
    history,
    submitted_at: iso(row?.submitted_at),
    updated_at: iso(row?.updated_at),
  };
}

function toRow(r: A2PRequest) {
  const out: Record<string, unknown> = {
    location_id: r.location_id, submission_id: r.submission_id, docs: r.docs, crm_name: r.crm_name, status: r.status, note: r.note, history: r.history, submitted_at: r.submitted_at, updated_at: r.updated_at,
  };
  for (const f of FIELDS) out[DB[f]] = r[f];
  return out;
}

export async function getRequest(locationId: string): Promise<A2PRequest | null> {
  const file = useFile();
  if (file) {
    const row = (await readFile(file))[locationId];
    return row ? shape(row) : null;
  }
  const rows = await rest(`${TABLE}?location_id=eq.${encodeURIComponent(locationId)}&select=${COLS}&limit=1`);
  return Array.isArray(rows) && rows[0] ? shape(rows[0]) : null;
}

export async function saveRequest(r: A2PRequest): Promise<void> {
  const file = useFile();
  if (file) {
    const all = await readFile(file);
    all[r.location_id] = toRow(r);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(all, null, 2));
    return;
  }
  await rest(`${TABLE}?on_conflict=location_id`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(toRow(r)),
  });
}

/** Writes only the history, and only when the request is still the one that was read. False: somebody changed it. */
export async function patchHistory(r: A2PRequest, history: HistoryLine[]): Promise<boolean> {
  const file = useFile();
  if (file) {
    const all = await readFile(file), row = all[r.location_id];
    if (!row || iso(row.updated_at) !== r.updated_at || row.submission_id !== r.submission_id) return false;
    row.history = history;
    await fs.writeFile(file, JSON.stringify(all, null, 2));
    return true;
  }
  const q = `location_id=eq.${encodeURIComponent(r.location_id)}&submission_id=eq.${encodeURIComponent(r.submission_id)}&updated_at=eq.${encodeURIComponent(r.updated_at)}`;
  const rows = await rest(`${TABLE}?${q}&select=location_id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ history }) });
  return Array.isArray(rows) && rows.length > 0;
}

export async function listAll(): Promise<A2PRequest[]> {
  const file = useFile();
  if (file) return Object.values(await readFile(file)).map(shape);
  const rows = await rest(`${TABLE}?select=${COLS}&order=submitted_at.asc&limit=2000`);
  return Array.isArray(rows) ? rows.map(shape) : [];
}

export async function deleteRequest(locationId: string): Promise<void> {
  const file = useFile();
  if (file) {
    const all = await readFile(file);
    delete all[locationId];
    await fs.writeFile(file, JSON.stringify(all, null, 2));
    return;
  }
  await rest(`${TABLE}?location_id=eq.${encodeURIComponent(locationId)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
}

export async function storeOk(): Promise<boolean> {
  if (useFile()) return true;
  try {
    await rest(`${TABLE}?select=location_id&limit=1`);
    return true;
  } catch {
    return false;
  }
}
