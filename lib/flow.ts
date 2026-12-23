// The rules for moving a request along, kept apart from the routes so the tests can check them.
import { cleanCrmName, cleanNote, countryFrom, EDITABLE, FIELDS, MAX_DOCS, problems, tidy, type A2PRequest, type Answers, type Field, type HistoryLine, type Letter, type Status } from "./request.ts";

export type SubmitResult = { ok: true; request: A2PRequest } | { ok: false; problems: Partial<Record<Field | "docs", string>>; error: string };

/** Checks before anything is saved: can this client send, and are the answers good? Documents are optional (EKON, 2026-12-09). */
export const AGED_TEXT = "Tick the box to confirm your business and its EIN or Business Number are both at least 2 weeks old. Carriers won't approve newer ones.";

/** aged: the client ticked "my LLC and EIN are both at least 2 weeks old" (EKON, 2026-12-10). */
export function precheck(existing: A2PRequest | null, raw: unknown, newDocs: number, confirmed: boolean, aged = true): SubmitResult | null {
  if (existing && !EDITABLE.includes(existing.status)) {
    return { ok: false, problems: {}, error: "EKON is already working on your request, so it can't be changed right now." };
  }
  const p: Partial<Record<Field | "docs", string>> = problems(tidy(raw), countryFrom(raw));
  if (newDocs > 5) p.docs = "Upload up to 5 files at a time.";
  if (Object.keys(p).length) return { ok: false, problems: p, error: "A few answers need a look." };
  if (!aged) return { ok: false, problems: {}, error: AGED_TEXT };
  if (!confirmed) return { ok: false, problems: {}, error: "Tick the box to confirm these details are true and belong to your business." };
  return null;
}

/**
 * The client sends their answers. Allowed for a first request, or after EKON asked for a fix or it wasn't approved.
 * alert: EKON's other system has to hear about it (lib/alerts.ts).
 */
export function submit(existing: A2PRequest | null, locationId: string, raw: unknown, crmName: unknown, confirmed: boolean, now: string, docs: Letter[], id: string, alert = false): SubmitResult {
  const stop = precheck(existing, raw, docs.length, confirmed);
  if (stop) return stop;
  const answers = tidy(raw);
  const line: HistoryLine = { status: "received", at: now, ...(alert ? { told: { ok: false, tries: 0, next: now } } : {}) };
  const history = [...(existing?.history ?? []), line];
  return {
    ok: true,
    request: {
      ...answers,
      location_id: locationId,
      submission_id: id,
      // Files sent with a fix are added to the ones already on file.
      docs: [...(existing?.docs ?? []), ...docs].slice(-MAX_DOCS),
      crm_name: cleanCrmName(crmName) || existing?.crm_name || "",
      status: "received",
      // EKON's old note stays visible to EKON in the history only; a fresh send starts clean.
      note: "",
      history,
      submitted_at: now,
      updated_at: now,
    },
  };
}

/** EKON moves a request to a new status, with an optional note the client reads word for word. */
export function setStatus(r: A2PRequest, status: Status, note: unknown, now: string): A2PRequest {
  const changed = r.status !== status;
  return {
    ...r,
    status,
    note: cleanNote(note),
    history: changed ? [...r.history, { status, at: now }] : r.history,
    updated_at: now,
  };
}

/** What a client sees about their own request. Their answers come back so a fix can start from them. */
export function clientView(r: A2PRequest | null) {
  if (!r) return { request: null };
  const answers = Object.fromEntries(FIELDS.map((f) => [f, r[f]])) as Answers;
  const docs = r.docs.map((d) => ({ name: d.name }));
  return { request: { status: r.status, note: r.note, submittedAt: r.submitted_at, updatedAt: r.updated_at, history: r.history.map((h) => ({ status: h.status, at: h.at })), answers, docs } };
}
