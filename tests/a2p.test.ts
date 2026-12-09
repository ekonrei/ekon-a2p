import { test } from "node:test";
import assert from "node:assert/strict";
import { problems, tidy } from "../lib/request.ts";
import { clientView, setStatus, submit } from "../lib/flow.ts";
import { shape } from "../lib/store.ts";

const good = {
  llcName: "  Ridgeline Home Buyers LLC ", ein: "123456789", firstName: "Jordan", lastName: "Price", phone: "+1 317 555 0142",
  email: "Jordan@Example.com", street: "450 Market St", city: "Indianapolis", state: "in", zip: "46204",
};
const NOW = "2026-12-09T22:00:00.000Z";

test("tidy puts EIN, phone, email and state in one format", () => {
  const a = tidy(good);
  assert.equal(a.llcName, "Ridgeline Home Buyers LLC");
  assert.equal(a.ein, "12-3456789");
  assert.equal(a.phone, "(317) 555-0142");
  assert.equal(a.email, "jordan@example.com");
  assert.equal(a.state, "IN");
  assert.deepEqual(problems(a), {});
});

test("problems catches each bad answer in plain words", () => {
  const p = problems(tidy({ ...good, ein: "12-345", phone: "555", email: "nope", street: "PO Box 12", state: "ZZ", zip: "4620", llcName: "", firstName: "", lastName: "", city: "" }));
  assert.deepEqual(Object.keys(p).sort(), ["city", "ein", "email", "firstName", "lastName", "llcName", "phone", "state", "street", "zip"]);
  assert.match(p.street!, /PO boxes/);
  assert.equal(problems(tidy({ ...good, street: "P.O. Box 9" })).street?.includes("PO boxes"), true);
  assert.equal(problems(tidy({ ...good, zip: "46204-1234" })).zip, undefined);
});

test("submit needs the confirm tick and good answers", () => {
  assert.equal(submit(null, "loc12345", good, "", false, NOW).ok, false);
  const bad = submit(null, "loc12345", { ...good, ein: "1" }, "", true, NOW);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.problems.ein);
  const r = submit(null, "loc12345", good, "Ridgeline {{x}}", true, NOW);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.request.status, "received");
    assert.equal(r.request.crm_name, "", "unfilled CRM placeholders are dropped");
    assert.deepEqual(r.request.history, [{ status: "received", at: NOW }]);
  }
});

test("a client can only resend after EKON asks for a fix or it isn't approved", () => {
  const first = submit(null, "loc12345", good, "Ridgeline", true, NOW);
  assert.ok(first.ok);
  if (!first.ok) return;
  for (const s of ["received", "submitted", "approved"] as const) {
    assert.equal(submit(setStatus(first.request, s, "", NOW), "loc12345", good, "", true, NOW).ok, false, s);
  }
  const fix = setStatus(first.request, "needs_info", "Name must match the EIN letter.", NOW);
  assert.equal(fix.note, "Name must match the EIN letter.");
  const again = submit(fix, "loc12345", { ...good, llcName: "Ridgeline Home Buyers, LLC" }, "", true, "2026-12-10T00:00:00.000Z");
  assert.ok(again.ok);
  if (again.ok) {
    assert.equal(again.request.note, "");
    assert.equal(again.request.crm_name, "Ridgeline", "keeps the earlier CRM name");
    assert.deepEqual(again.request.history.map((h) => h.status), ["received", "needs_info", "received"]);
  }
});

test("setStatus only adds history when the status changes", () => {
  const r = submit(null, "loc12345", good, "", true, NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(setStatus(r.request, "received", "hi", NOW).history.length, 1);
  assert.equal(setStatus(r.request, "submitted", "", NOW).history.length, 2);
});

test("a stored row reads back the same, and a junk row is made safe", () => {
  const r = submit(null, "loc12345", good, "Ridgeline", true, NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  const row: Record<string, unknown> = { location_id: "loc12345", crm_name: "Ridgeline", status: "received", note: "", history: r.request.history, submitted_at: NOW, updated_at: NOW,
    llc_name: r.request.llcName, ein: r.request.ein, first_name: "Jordan", last_name: "Price", phone: r.request.phone, email: r.request.email, street: "450 Market St", city: "Indianapolis", state: "IN", zip: "46204" };
  assert.deepEqual(shape(row), r.request);
  const junk = shape({ location_id: "x", status: "hacked", history: [{ status: "nope" }, null] });
  assert.equal(junk.status, "received");
  assert.deepEqual(junk.history, []);
});

test("the client view carries their answers and status, nothing else", () => {
  assert.deepEqual(clientView(null), { request: null });
  const r = submit(null, "loc12345", good, "Ridgeline", true, NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  const v = clientView(r.request).request!;
  assert.equal(v.status, "received");
  assert.equal(v.answers.ein, "12-3456789");
  assert.equal((v as any).location_id, undefined);
});
