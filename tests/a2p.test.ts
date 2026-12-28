import { test } from "node:test";
import assert from "node:assert/strict";
import { lastReceived, problems, tidy } from "../lib/request.ts";
import { clientView, precheck, setStatus, submit } from "../lib/flow.ts";
import { shape } from "../lib/store.ts";

const good = {
  llcName: "  Ridgeline Home Buyers LLC ", ein: "123456789", firstName: "Jordan", lastName: "Price", phone: "+1 317 555 0142",
  email: "Jordan@Example.com", street: "450 Market St", city: "Indianapolis", state: "in", zip: "46204", volume: "low",
};
const NOW = "2026-12-09T22:00:00.000Z";
const LET = { path: "loc12345/1.pdf", name: "CP575.pdf", type: "application/pdf", size: 1000 };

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
  const p = problems(tidy({ ...good, ein: "12-345", phone: "555", email: "nope", street: "PO Box 12", state: "ZZ", volume: "huge", zip: "4620", llcName: "", firstName: "", lastName: "", city: "" }));
  assert.deepEqual(Object.keys(p).sort(), ["city", "ein", "email", "firstName", "lastName", "llcName", "phone", "state", "street", "volume", "zip"]);
  assert.match(p.street!, /PO boxes/);
  assert.equal(problems(tidy({ ...good, street: "P.O. Box 9" })).street?.includes("PO boxes"), true);
  assert.equal(problems(tidy({ ...good, zip: "46204-1234" })).zip, undefined);
});

test("the 2-weeks-old tick is required", () => {
  const r = precheck(null, good, 0, true, false);
  assert.ok(r && !r.ok && /2 weeks old/.test(r.error));
  assert.equal(precheck(null, good, 0, true, true), null);
});

test("submit needs the confirm tick and good answers", () => {
  assert.equal(submit(null, "loc12345", good, "", false, NOW, [LET], "id-1").ok, false);
  const bad = submit(null, "loc12345", { ...good, ein: "1" }, "", true, NOW, [LET], "id-1");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.problems.ein);
  const r = submit(null, "loc12345", good, "Ridgeline {{x}}", true, NOW, [LET], "id-1");
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.request.status, "received");
    assert.equal(r.request.crm_name, "", "unfilled CRM placeholders are dropped");
    assert.deepEqual(r.request.history, [{ status: "received", at: NOW }]);
  }
});

test("a client can only resend after EKON asks for a fix or it isn't approved", () => {
  const first = submit(null, "loc12345", good, "Ridgeline", true, NOW, [LET], "id-1");
  assert.ok(first.ok);
  if (!first.ok) return;
  for (const s of ["received", "submitted", "approved"] as const) {
    assert.equal(submit(setStatus(first.request, s, "", NOW), "loc12345", good, "", true, NOW, [LET], "id-1").ok, false, s);
  }
  const fix = setStatus(first.request, "needs_info", "Name must match the EIN letter.", NOW);
  assert.equal(fix.note, "Name must match the EIN letter.");
  const again = submit(fix, "loc12345", { ...good, llcName: "Ridgeline Home Buyers, LLC" }, "", true, "2026-12-10T00:00:00.000Z", [LET], "id-1");
  assert.ok(again.ok);
  if (again.ok) {
    assert.equal(again.request.note, "");
    assert.equal(again.request.crm_name, "Ridgeline", "keeps the earlier CRM name");
    assert.deepEqual(again.request.history.map((h) => h.status), ["received", "needs_info", "received"]);
  }
});

test("setStatus only adds history when the status changes", () => {
  const r = submit(null, "loc12345", good, "", true, NOW, [LET], "id-1");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(setStatus(r.request, "received", "hi", NOW).history.length, 1);
  assert.equal(setStatus(r.request, "submitted", "", NOW).history.length, 2);
});

test("a stored row reads back the same, and a junk row is made safe", () => {
  const r = submit(null, "loc12345", good, "Ridgeline", true, NOW, [LET], "id-1");
  assert.ok(r.ok);
  if (!r.ok) return;
  const row: Record<string, unknown> = { location_id: "loc12345", submission_id: "id-1", docs: [LET], crm_name: "Ridgeline", status: "received", note: "", history: r.request.history, submitted_at: NOW, updated_at: NOW,
    llc_name: r.request.llcName, ein: r.request.ein, first_name: "Jordan", last_name: "Price", phone: r.request.phone, email: r.request.email, street: "450 Market St", city: "Indianapolis", state: "IN", zip: "46204", volume: "low" };
  assert.deepEqual(shape(row), r.request);
  assert.deepEqual(shape({ ...row, docs: LET }).docs, [LET], "a single stored file still reads as a list");
  const junk = shape({ location_id: "x", status: "hacked", history: [{ status: "nope" }, null] });
  assert.equal(junk.status, "received");
  assert.deepEqual(junk.history, []);
});

test("the client view carries their answers and status, nothing else", () => {
  assert.deepEqual(clientView(null), { request: null });
  const r = submit(null, "loc12345", good, "Ridgeline", true, NOW, [LET], "id-1");
  assert.ok(r.ok);
  if (!r.ok) return;
  const v = clientView(r.request).request!;
  assert.equal(v.status, "received");
  assert.equal(v.answers.ein, "12-3456789");
  assert.equal((v as any).location_id, undefined);
});

import { letterProblem, sniff } from "../lib/letter.ts";
import { payload, send, sign } from "../lib/webhook.ts";
import { notTold, tell, tellDue, toldOf, WAIT_MIN } from "../lib/alerts.ts";
import { getRequest, saveRequest } from "../lib/store.ts";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import http from "node:http";

test("documents are optional; files sent with a fix are added to the old ones", () => {
  const none = submit(null, "loc12345", good, "", true, NOW, [], "id-1");
  assert.equal(none.ok, true);
  const six = submit(null, "loc12345", good, "", true, NOW, Array(6).fill(LET), "id-1");
  assert.equal(six.ok, false);
  const first = submit(null, "loc12345", good, "", true, NOW, [LET], "id-1");
  assert.ok(first.ok);
  if (!first.ok) return;
  const ARTS = { ...LET, path: "loc12345/2-0.pdf", name: "Articles.pdf" };
  const keep = submit(setStatus(first.request, "needs_info", "fix", NOW), "loc12345", good, "", true, NOW, [], "id-2");
  assert.ok(keep.ok);
  if (keep.ok) assert.deepEqual(keep.request.docs, [LET]);
  const again = submit(setStatus(first.request, "needs_info", "fix", NOW), "loc12345", good, "", true, NOW, [ARTS], "id-2");
  assert.ok(again.ok);
  if (again.ok) {
    assert.deepEqual(again.request.docs, [LET, ARTS]);
    assert.equal(again.request.submission_id, "id-2");
  }
});

test("only real PDFs and photos pass as the letter", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  assert.equal(sniff(enc("%PDF-1.7 rest"))?.type, "application/pdf");
  assert.equal(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))?.type, "image/jpeg");
  assert.equal(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))?.type, "image/png");
  assert.equal(sniff(enc("\0\0\0\x18ftypheic"))?.type, "image/heic");
  assert.equal(sniff(enc("<html>not a pdf")), null);
  assert.match(letterProblem(enc("hello"), "x.pdf")!, /x.pdf isn't a PDF/);
  assert.match(letterProblem(null)!, /empty/);
  assert.equal(letterProblem(enc("%PDF-1.4")), null);
});

test("webhook payload has the asked-for shape, with nulls for what the form doesn't collect", () => {
  const r = submit(null, "loc12345", good, "Ridgeline", true, NOW, [LET], "sub-1");
  assert.ok(r.ok);
  if (!r.ok) return;
  const p = payload(r.request);
  assert.deepEqual(p, {
    event: "a2p_request.submitted", submissionId: "sub-1", submittedAt: NOW,
    client: { fullName: "Jordan Price", email: "jordan@example.com", stripeEmail: null, phone: "(317) 555-0142" },
    business: { legalName: "Ridgeline Home Buyers LLC", dbaName: null, ein: "12-3456789", taxIdType: "EIN", entityType: "LLC", website: null,
      address: { street: "450 Market St", city: "Indianapolis", state: "IN", zip: "46204", country: "US" } },
    a2p: { subAccountName: "Ridgeline", messagingVolume: "low", messagingVolumeLabel: "Low volume (Up to 6,000 texts a day, $23.50 one-time)", notes: null },
  });
});

test("signature is Stripe-style t=...,v1=HMAC(t.body)", () => {
  const sig = sign('{"a":1}', "shh", 1700000000);
  const v1 = crypto.createHmac("sha256", "shh").update('1700000000.{"a":1}').digest("hex");
  assert.equal(sig, `t=1700000000,v1=${v1}`);
});

test("send skips with no URL, refuses plain http, and delivers a signed body", async () => {
  assert.deepEqual(await send({}, {}), { sent: false, reason: "A2P_WEBHOOK_URL isn't set." });
  assert.equal((await send({}, { A2P_WEBHOOK_URL: "http://example.com/x" })).sent, false);
  let got: { sig: string; auth: string | undefined; body: string } | null = null;
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { got = { sig: String(req.headers["x-webhook-signature"]), auth: req.headers.authorization, body: b }; res.end("ok"); });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as any).port;
  const res = await send({ hi: 1 }, { A2P_WEBHOOK_URL: `http://127.0.0.1:${port}/hook`, A2P_WEBHOOK_SECRET: "shh" });
  srv.close();
  assert.deepEqual(res, { sent: true, status: 200, ok: true });
  const { sig, auth, body } = got!;
  const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sig)!;
  assert.equal(body, '{"hi":1}');
  assert.equal(auth, undefined, "no bearer header unless A2P_WEBHOOK_BEARER_SECRET is set");
  assert.equal(v1, crypto.createHmac("sha256", "shh").update(`${t}.${body}`).digest("hex"));
});

test("A2P_WEBHOOK_BEARER_SECRET sends Authorization Bearer and does not change the Stripe signature", async () => {
  let got: { sig: string | undefined; auth: string | undefined; body: string } | null = null;
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { got = { sig: req.headers["x-webhook-signature"] as string | undefined, auth: req.headers.authorization, body: b }; res.end("ok"); });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as any).port;
  const url = `http://127.0.0.1:${port}/hook`;
  try {
    const blank = await send({ hi: 1 }, { A2P_WEBHOOK_URL: url, A2P_WEBHOOK_SECRET: "shh", A2P_WEBHOOK_BEARER_SECRET: " \n\t " });
    assert.equal(blank.sent, true);
    assert.equal(got!.auth, undefined, "a blank bearer secret adds no Authorization header");
    assert.match(got!.sig || "", /^t=\d+,v1=[0-9a-f]{64}$/);

    const both = await send({ hi: 1 }, { A2P_WEBHOOK_URL: url, A2P_WEBHOOK_SECRET: "shh", A2P_WEBHOOK_BEARER_SECRET: "  receiver-secret  " });
    assert.deepEqual(both, { sent: true, status: 200, ok: true });
    assert.equal(got!.body, '{"hi":1}');
    assert.equal(got!.auth, "Bearer receiver-secret");
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(got!.sig!)!;
    assert.equal(v1, crypto.createHmac("sha256", "shh").update(`${t}.${got!.body}`).digest("hex"));
    assert.notEqual(v1, crypto.createHmac("sha256", "receiver-secret").update(`${t}.${got!.body}`).digest("hex"));

    const bearerOnly = await send({ hi: 1 }, { A2P_WEBHOOK_URL: url, A2P_WEBHOOK_BEARER_SECRET: "receiver-secret" });
    assert.equal(bearerOnly.sent, true);
    assert.equal(got!.auth, "Bearer receiver-secret");
    assert.equal(got!.sig, undefined, "the Stripe header still depends only on A2P_WEBHOOK_SECRET");
  } finally {
    srv.close();
  }
});

test("Canada: Business Number, province and postal code (EKON, 2026-12-10)", () => {
  const ca = { ...good, country: "CA", llcName: "Maple Home Buyers Inc.", ein: "123456789 RT0001", city: "Toronto", state: "on", zip: "m5v3l9" };
  const a = tidy(ca);
  assert.equal(a.ein, "123456789");
  assert.equal(a.zip, "M5V 3L9");
  assert.equal(a.state, "ON");
  assert.deepEqual(problems(a, "CA"), {});
  // A US state or ZIP isn't accepted once Canada is picked, and the words say BN / province / postal code.
  const p = problems(tidy({ ...ca, state: "IN", zip: "46204", ein: "12345" }), "CA");
  assert.match(p.ein!, /Business Number/);
  assert.equal(p.state, "Pick the province.");
  assert.match(p.zip!, /postal code/);
  // precheck uses the picked country.
  assert.equal(precheck(null, ca, 0, true, true), null);
  assert.ok(precheck(null, { ...ca, country: "US" }, 0, true, true));
  const r = submit(null, "locCA1234", ca, "Maple", true, NOW, [], "sub-ca");
  assert.ok(r.ok);
  if (!r.ok) return;
  const pl = payload(r.request);
  assert.equal(pl.business.taxIdType, "BN");
  assert.equal(pl.business.ein, "123456789");
  assert.equal(pl.business.entityType, "Corporation");
  assert.deepEqual(pl.business.address, { street: "450 Market St", city: "Toronto", state: "ON", zip: "M5V 3L9", country: "CA" });
});

test("agent key: Bearer header, falls back to the webhook secret, refuses short or wrong keys", async () => {
  const { agentAllowed } = await import("../lib/agent.ts");
  const env = { A2P_WEBHOOK_SECRET: "whsec_0123456789abcdef" };
  assert.equal(agentAllowed("Bearer whsec_0123456789abcdef", env), true);
  assert.equal(agentAllowed("Bearer nope", env), false);
  assert.equal(agentAllowed(null, env), false);
  assert.equal(agentAllowed("whsec_0123456789abcdef", env), false);
  assert.equal(agentAllowed("Bearer agentkey-0123456789", { ...env, A2P_AGENT_KEY: "agentkey-0123456789" }), true);
  assert.equal(agentAllowed("Bearer whsec_0123456789abcdef", { ...env, A2P_AGENT_KEY: "agentkey-0123456789" }), false);
  assert.equal(agentAllowed("Bearer short", { A2P_WEBHOOK_SECRET: "short" }), false);
});

test("an alert that fails is tried again, survives a restart, shows as failed, and stops once it arrives", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "a2p-"));
  const before = process.env.A2P_LOCAL_STORE;
  process.env.A2P_LOCAL_STORE = path.join(dir, "r.json");
  try {
    const s = submit(null, "locAlert0001", good, "Ridgeline", true, NOW, [], "sub-9", true);
    assert.ok(s.ok);
    if (!s.ok) return;
    await saveRequest(s.request);
    const t0 = Date.parse(NOW), min = 60_000, got: string[] = [];
    let up = false;
    const via = async (d: any) => { got.push(d.submissionId); return up ? { sent: true as const, status: 200, ok: true } : { sent: true as const, status: 503, ok: false }; };
    assert.equal(notTold((await getRequest("locAlert0001"))!), false, "not tried yet: nothing to worry about");
    let r = (await tell("locAlert0001", { now: t0, via }))!;
    assert.equal(notTold(r), true);
    assert.deepEqual(toldOf(r), { ok: false, tries: 1, next: new Date(t0 + min).toISOString(), why: "Your other system answered with error 503." });
    assert.equal(await tellDue({ now: t0 + min / 2, via }), 0, "waits its minute");
    for (let i = 0, t = t0; i < WAIT_MIN.length; i++) { t += WAIT_MIN[i] * min; assert.equal(await tellDue({ now: t, via }), 1); }
    r = (await getRequest("locAlert0001"))!;
    assert.equal(toldOf(r)!.next, null, "gave up after about a day");
    assert.equal(await tellDue({ now: t0 + 99 * 24 * 60 * min, via }), 0);
    assert.equal(JSON.stringify(clientView(r)).includes("told"), false, "the client never sees it");
    // EKON changing the status while a try is under way isn't undone by it.
    up = true;
    r = (await tell("locAlert0001", { force: true, now: t0, via: async (d) => { await saveRequest(setStatus(r, "submitted", "", "2026-12-10T10:00:00.000Z")); return via(d); } }))!;
    assert.equal(r.status, "submitted");
    assert.equal(lastReceived((await getRequest("locAlert0001"))!)!.told!.ok, true);
    assert.equal(notTold(r), false);
    assert.equal(got.length, 2 + WAIT_MIN.length);
  } finally {
    if (before === undefined) delete process.env.A2P_LOCAL_STORE; else process.env.A2P_LOCAL_STORE = before;
  }
});

test("a document that can't be deleted is tried three times, then said out loud", async () => {
  const keep = { store: process.env.A2P_LOCAL_STORE, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, fetch: globalThis.fetch, error: console.error };
  delete process.env.A2P_LOCAL_STORE;
  process.env.SUPABASE_URL = "https://storage.example.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  console.error = () => {};
  let answers: (number | "down")[] = [], calls = 0;
  globalThis.fetch = (async () => { calls++; const a = answers.shift() ?? 200; if (a === "down") throw new Error("down"); return new Response("[]", { status: a }); }) as typeof fetch;
  try {
    const { deleteLetters } = await import("../lib/letter.ts");
    await deleteLetters([]);
    assert.equal(calls, 0);
    answers = ["down", 500, 200];
    await deleteLetters(["loc12345/1.pdf"]);
    assert.equal(calls, 3, "a short hiccup is retried");
    answers = [500, 500, 500]; calls = 0;
    await assert.rejects(deleteLetters(["loc12345/1.pdf"]), /request is still here/);
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = keep.fetch; console.error = keep.error;
    for (const [k, v] of [["A2P_LOCAL_STORE", keep.store], ["SUPABASE_URL", keep.url], ["SUPABASE_SERVICE_ROLE_KEY", keep.key]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
