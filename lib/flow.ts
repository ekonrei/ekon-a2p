// The rules for moving a request along, kept apart from the routes so the tests can check them.
import { cleanCrmName, cleanNote, EDITABLE, FIELDS, MAX_DOCS, problems, tidy, type A2PRequest, type Answers, type Field, type Letter, type Status } from "./request.ts";

export const DOCS_NEEDED = "Add your EIN letter (CP 575) or your Articles of Organization. A clear photo or a PDF both work.";

export type SubmitResult = { ok: true; request: A2PRequest } | { ok: false; problems: Partial<Record<Field | "docs", string>>; error: string };

/** Checks before anything is saved: can this client send, and are the answers good? New documents are only needed the first time. */
export function precheck(existing: A2PRequest | null, raw: unknown, newDocs: number, confirmed: boolean): SubmitResult | null {
  if (existing && !EDITABLE.includes(existing.status)) {
    return { ok: false, problems: {}, error: "EKON is already working on your request, so it can't be changed right now." };
  }
  const p: Partial<Record<Field | "docs", string>> = problems(tidy(raw));
  if (!newDocs && !existing?.docs.length) p.docs = DOCS_NEEDED;
  if (newDocs > 5) p.docs = "Upload up to 5 files at a time.";
  if (Object.keys(p).length) return { ok: false, problems: p, error: "A few answers need a look." };
  if (!confirmed) return { ok: false, problems: {}, error: "Tick the box to confirm these details are true and belong to your business." };
  return null;
}

/** The client sends their answers. Allowed for a first request, or after EKON asked for a fix or it wasn't approved. */
export function submit(existing: A2PRequest | null, locationId: string, raw: unknown, crmName: unknown, confirmed: boolean, now: string, docs: Letter[], id: string): SubmitResult {
  const stop = precheck(existing, raw, docs.length, confirmed);
  if (stop) return stop;
  const answers = tidy(raw);
  const history = [...(existing?.history ?? []), { status: "received" as Status, at: now }];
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
  return { request: { status: r.status, note: r.note, submittedAt: r.submitted_at, updatedAt: r.updated_at, history: r.history, answers, docs } };
}
