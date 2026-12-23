// Makes sure EKON's other system hears about every request. Each send of the form is tried right away, then again and
// again for about a day. When it still didn't arrive, /admin and EKON's own CRM say so.
//
// What happened is kept on the request itself, on the newest "received" line of its history, so a restart forgets nothing
// and the table stays as it is. Only requests sent since this exists have it. The same send can arrive twice (it got
// there but the answer didn't), always with the same submissionId.
import { lastReceived, type A2PRequest, type Told } from "./request.ts";
import { getRequest, listAll, patchHistory } from "./store.ts";
import { payload, send, type SendResult } from "./webhook.ts";

/** Minutes until the next try after the 1st, 2nd, ... one that failed. After the last one it stops and EKON is told. */
export const WAIT_MIN = [1, 5, 30, 120, 360, 960];
const TICK_MS = 60_000;

type Sender = (data: unknown) => Promise<SendResult>;
const busy = new Set<string>();

/** Where a request's alert stands now. Null: nothing to say (it arrived, EKON already moved it on, or it's from before). */
export function toldOf(r: A2PRequest): Told | null {
  if (r.status !== "received") return null;
  const t = lastReceived(r)?.told;
  return !t || t.ok ? null : t;
}
/** Tried at least once and not there yet: EKON should look at this one by hand. */
export const notTold = (r: A2PRequest) => (toldOf(r)?.tries ?? 0) > 0;

const plain = (res: SendResult) => (res.sent ? `Your other system answered with error ${res.status}.` : res.reason);

/** One try for one request. force: EKON pressed "Send again". Returns the request as it stands after. */
export async function tell(locationId: string, opts: { force?: boolean; now?: number; via?: Sender } = {}): Promise<A2PRequest | null> {
  const now = opts.now ?? Date.now();
  if (busy.has(locationId)) return getRequest(locationId);
  busy.add(locationId);
  try {
    const r = await getRequest(locationId);
    if (!r) return null;
    const t = toldOf(r);
    if (!opts.force && (!t || !t.next || Date.parse(t.next) > now)) return r;
    const res = await (opts.via ?? send)(payload(r));
    const tries = (t?.tries ?? 0) + 1, wait = WAIT_MIN[tries - 1];
    const told: Told = res.sent && res.ok ? { ok: true, tries } : { ok: false, tries, next: wait ? new Date(now + wait * 60_000).toISOString() : null, why: plain(res).slice(0, 300) };
    if (!told.ok) console.error("[webhook]", told.why, "try", tries, "for", r.submission_id);
    return await save(r, told);
  } finally {
    busy.delete(locationId);
  }
}

/** Only the history is written, and only while nobody changed the request meanwhile: EKON's own change always wins. */
async function save(r: A2PRequest, told: Told): Promise<A2PRequest | null> {
  let cur: A2PRequest | null = r;
  for (let i = 0; i < 4 && cur; i++) {
    if (cur.submission_id !== r.submission_id) return cur; // the client sent the form again: that one has its own alert
    const line = lastReceived(cur);
    if (!line) return cur;
    const history = cur.history.map((h) => (h === line ? { ...h, told } : h));
    if (await patchHistory(cur, history)) return { ...cur, history };
    cur = await getRequest(r.location_id);
  }
  return cur;
}

/** Everything that is due. */
export async function tellDue(opts: { now?: number; via?: Sender } = {}): Promise<number> {
  const now = opts.now ?? Date.now();
  const due = (await listAll()).filter((r) => { const t = toldOf(r); return !!t?.next && Date.parse(t.next) <= now; });
  for (const r of due) await tell(r.location_id, opts);
  return due.length;
}

let timer: ReturnType<typeof setInterval> | null = null, running = false;
/** Looks once a minute, on the server only (instrumentation.ts). */
export function startAlerts(): void {
  if (timer || !(process.env.A2P_WEBHOOK_URL || "").trim()) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    tellDue().catch((e) => console.error("[webhook] look", (e as Error).message)).finally(() => { running = false; });
  }, TICK_MS);
  timer.unref?.();
}
