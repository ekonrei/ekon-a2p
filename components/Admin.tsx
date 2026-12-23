"use client";

import { useCallback, useEffect, useState } from "react";
import { countryOf, daysSince, FIELDS, labelFor, lastReceived, volumeText, STATUS_TEXT, type A2PRequest, type Status } from "@/lib/request";
import { admin, adminBlob, ApiError } from "./api";
import { Icon } from "./icons";

type Filter = "todo" | "carriers" | "fix" | "done" | "all";
const FILTERS: { id: Filter; label: string; has: Status[] }[] = [
  { id: "todo", label: "To submit", has: ["received"] },
  { id: "carriers", label: "With carriers", has: ["submitted"] },
  { id: "fix", label: "Waiting on client", has: ["needs_info", "rejected"] },
  { id: "done", label: "Approved", has: ["approved"] },
  { id: "all", label: "All", has: ["received", "submitted", "needs_info", "rejected", "approved"] },
];

/** What EKON can move a request to, with the button words. */
const MOVES: { to: Status; label: string; tone?: "primary" | "danger" }[] = [
  { to: "submitted", label: "Mark submitted", tone: "primary" },
  { to: "approved", label: "Mark approved", tone: "primary" },
  { to: "needs_info", label: "Ask client for a fix" },
  { to: "rejected", label: "Mark not approved", tone: "danger" },
  { to: "received", label: "Back to To submit" },
];

/** The try to tell EKON's other system that failed, while the request still waits for EKON. */
const untold = (r: A2PRequest) => { const t = r.status === "received" ? lastReceived(r)?.told : null; return t && !t.ok && t.tries > 0 ? t : null; };

const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
const demoRow = (id: string, crm: string, llc: string, first: string, last: string, status: Status, sent: number, note = ""): A2PRequest => ({
  location_id: id, crm_name: crm, llcName: llc, ein: "12-3456789", firstName: first, lastName: last, phone: "(317) 555-0142",
  email: `${first.toLowerCase()}@example.com`, street: "450 Market St Suite 200", city: "Indianapolis", state: "IN", zip: "46204", volume: "low",
  status, note, history: [{ status: "received", at: day(sent) }], submitted_at: day(sent), updated_at: day(0),
  submission_id: `demo-${id}`, docs: [{ path: `${id}/1-0.pdf`, name: "CP575.pdf", type: "application/pdf", size: 182000 }, { path: `${id}/1-1.pdf`, name: "Articles of Organization.pdf", type: "application/pdf", size: 412000 }],
});
/** Made-up requests for the preview (?demo). */
const DEMO: A2PRequest[] = [
  demoRow("aB3dEf9GhJ2kLm4N", "Ridgeline Home Buyers", "Ridgeline Home Buyers LLC", "Jordan", "Price", "received", 2),
  { ...demoRow("Qw7eRt5YuI8oPa1S", "Hoosier Land Co", "Hoosier Land Company LLC", "Casey", "Morgan", "received", 0), volume: "high",
    history: [{ status: "received", at: day(0), told: { ok: false, tries: 2, next: day(0), why: "Your other system answered with error 503." } }] },
  demoRow("Zx2cVb6NmQ9wEr3T", "Cardinal Cash Offers", "Cardinal Cash Offers LLC", "Riley", "Brooks", "submitted", 4),
  demoRow("Lk8jHg4FdS1aPo6I", "Midwest Lot Buyers", "Midwest Lot Buyers LLC", "Avery", "Lane", "needs_info", 5, "The LLC name has to match your EIN letter exactly."),
  demoRow("Mn5bVc1XzA7sDf3G", "Crossroads Properties", "Crossroads Properties LLC", "Taylor", "Reed", "approved", 9),
];

export default function Admin() {
  const [phase, setPhase] = useState<"signin" | "ready">("signin");
  const [demo, setDemo] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState<A2PRequest[]>([]);
  const [filter, setFilter] = useState<Filter>("todo");
  const [open, setOpen] = useState<string | null>(null);
  const [hook, setHook] = useState<boolean | null>(null);
  const [hookMsg, setHookMsg] = useState<{ tone: "live" | "stop"; text: string } | null>(null);
  const [hookBusy, setHookBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.has("demo")) {
      setDemo(true);
      setAll(DEMO);
      setOpen(q.get("open") === "0" ? null : DEMO[0].location_id);
      setPhase("ready");
    }
  }, []);

  const load = useCallback(async () => {
    const d = await admin<{ requests: A2PRequest[]; webhook: boolean }>({ action: "list" });
    setAll(d.requests);
    setHook(d.webhook);
  }, []);

  const signin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await admin({ action: "signin", key });
      await load();
      setKey("");
      setPhase("ready");
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const put = (r: A2PRequest) => setAll((xs) => xs.map((x) => (x.location_id === r.location_id ? r : x)));

  const move = async (r: A2PRequest, to: Status, note: string) => {
    setErr(null);
    if (demo) {
      const now = new Date().toISOString();
      return put({ ...r, status: to, note, history: [...r.history, { status: to, at: now }], updated_at: now });
    }
    try {
      put((await admin<{ request: A2PRequest }>({ action: "status", locationId: r.location_id, status: to, note })).request);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };

  const testHook = async () => {
    setHookBusy(true);
    setHookMsg(null);
    try {
      if (demo) {
        setHookMsg({ tone: "live", text: "Demo: a real test would send one made-up submission to your webhook." });
        return;
      }
      const d = await admin<{ result: { sent: boolean; status?: number; ok?: boolean; reason?: string } }>({ action: "webhook_test" });
      const r = d.result;
      setHookMsg(!r.sent ? { tone: "stop", text: `Not sent: ${r.reason}` }
        : r.ok ? { tone: "live", text: `Sent. Your webhook answered ${r.status}.` }
        : { tone: "stop", text: `Sent, but your webhook answered ${r.status}. Check its signing secret and logs.` });
    } catch (e) {
      setHookMsg({ tone: "stop", text: (e as ApiError).message });
    } finally {
      setHookBusy(false);
    }
  };

  const tellAgain = async (r: A2PRequest) => {
    setErr(null);
    if (demo) return;
    try {
      const next = (await admin<{ request: A2PRequest | null }>({ action: "tell", locationId: r.location_id })).request;
      if (next) put(next);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };

  const remove = async (r: A2PRequest) => {
    setErr(null);
    try {
      if (!demo) await admin({ action: "delete", locationId: r.location_id });
      setAll((xs) => xs.filter((x) => x.location_id !== r.location_id));
      setOpen(null);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };

  if (phase === "signin") {
    return (
      <div className="center">
        <form className="ek-card panel rise" onSubmit={signin}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo" src="/logo.png" alt="EKON" />
          <h2>Request A2P admin</h2>
          <p>Every client's A2P request, ready to copy into HighLevel. For EKON only.</p>
          <label className="lbl"><span className="ek-field-label">EKON setup key</span><input className="ek-input" type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" /></label>
          {err && <div className="err">{err}</div>}
          <button className="ek-btn ek-btn-primary ek-btn-lg" disabled={busy || !key.trim()}>{busy && <span className="spinner light" />}Open</button>
        </form>
      </div>
    );
  }

  const count = (f: Filter) => all.filter((r) => FILTERS.find((x) => x.id === f)!.has.includes(r.status)).length;
  const shown = all
    .filter((r) => FILTERS.find((x) => x.id === filter)!.has.includes(r.status))
    .sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
  const missed = all.filter(untold).length;
  const current = all.find((r) => r.location_id === open) ?? null;

  return (
    <div className="shell">
      <header className="ek-bar">
        <div className="ek-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="ek-mark" src="/logo.png" alt="EKON" />
          <span className="ek-brand-name">Request A2P admin</span>
          <span className="ek-brand-by">by EKON</span>
        </div>
        <div className="ek-bar-end">
          {demo && <span className="ek-pill" data-tone="blue">Demo: made-up clients</span>}
          <button className="ek-btn ek-btn-quiet" onClick={testHook} disabled={hookBusy} title={hook === false ? "A2P_WEBHOOK_URL isn't set in Railway yet." : "Sends one made-up submission to your webhook."}>{hookBusy && <span className="spinner" />}Send test webhook</button>
          {!demo && <button className="ek-btn ek-btn-quiet" onClick={() => load().catch((e) => setErr(e.message))}>Refresh</button>}
        </div>
      </header>
      <main className="ek-page page">
        <div className="ek-panel ek-panel-cols rise" style={{ ["--ek-cols" as any]: 4 }}>
          <div className="ek-kpi"><span className="ek-label">To submit</span><span className="ek-num ek-num-28" data-bad={count("todo") > 0 || undefined}>{count("todo")}</span></div>
          <div className="ek-kpi"><span className="ek-label">With carriers</span><span className="ek-num ek-num-28">{count("carriers")}</span></div>
          <div className="ek-kpi"><span className="ek-label">Waiting on client</span><span className="ek-num ek-num-28">{count("fix")}</span></div>
          <div className="ek-kpi"><span className="ek-label">Approved</span><span className="ek-num ek-num-28">{count("done")}</span></div>
        </div>

        {err && <div className="ek-notice" data-tone="stop">{Icon.alert(16)}<span>{err}</span></div>}
        {hookMsg && <div className="ek-notice" data-tone={hookMsg.tone}>{hookMsg.tone === "live" ? Icon.done(16) : Icon.alert(16)}<span>{hookMsg.text}</span></div>}

        {missed > 0 && <div className="ek-notice" data-tone="stop">{Icon.alert(16)}<span>{missed === 1 ? "1 new request didn't reach your other system." : `${missed} new requests didn't reach your other system.`} {missed === 1 ? "It's" : "They're"} marked Alert failed in the list.</span></div>}

        <div className="admin-grid" data-open={current ? "" : undefined}>
          <section className="ek-panel rise">
            <div className="list-head">
              <div className="ek-seg-ctl" role="group" aria-label="Show">
                {FILTERS.map((f) => <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}<span className="seg-n">{count(f.id)}</span></button>)}
              </div>
            </div>
            <div className="ek-table-wrap">
              <table className="ek-table">
                <thead><tr><th>Client</th><th>Status</th><th>Sent</th><th>Waiting</th></tr></thead>
                <tbody>
                  {shown.map((r) => {
                    const s = STATUS_TEXT[r.status];
                    const wait = daysSince(r.status === "received" ? r.submitted_at : r.updated_at);
                    return (
                      <tr key={r.location_id} className="pick" data-on={open === r.location_id || undefined} onClick={() => setOpen(r.location_id)}>
                        <td><div className="who"><b>{r.crm_name || r.llcName}</b><span className="ek-caption">{[r.llcName, r.volume === "high" ? "High volume" : r.volume === "low" ? "Low volume" : "", countryOf(r.state) === "CA" ? "Canada" : ""].filter(Boolean).join(" · ")}</span></div></td>
                        <td><span className="ek-pill" data-tone={s.tone}>{s.label}</span>{untold(r) && <> <span className="ek-pill" data-tone="stop">Alert failed</span></>}</td>
                        <td>{new Date(r.submitted_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
                        <td>{wait === 0 ? "Today" : <span data-late={r.status === "received" && wait >= 1 ? "" : undefined}>{wait} {wait === 1 ? "day" : "days"}</span>}</td>
                      </tr>
                    );
                  })}
                  {!shown.length && <tr><td colSpan={4} className="muted">{all.length ? "Nothing here right now." : "No requests yet. They appear here when a client sends the Request A2P form."}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {current && <Detail key={current.location_id + current.status} r={current} demo={demo} onClose={() => setOpen(null)} onMove={move} onTell={tellAgain} onDelete={remove} />}
        </div>
      </main>
    </div>
  );
}

function Detail({ r, demo, onClose, onMove, onTell, onDelete }: {
  r: A2PRequest; demo: boolean; onClose: () => void; onMove: (r: A2PRequest, to: Status, note: string) => Promise<void>; onTell: (r: A2PRequest) => Promise<void>; onDelete: (r: A2PRequest) => Promise<void>;
}) {
  const [note, setNote] = useState(r.note);
  const [busy, setBusy] = useState<Status | null>(null);
  const [sure, setSure] = useState(false);
  const [telling, setTelling] = useState(false);
  const miss = untold(r);
  const s = STATUS_TEXT[r.status];
  const needsNote = (to: Status) => (to === "needs_info" || to === "rejected") && !note.trim();
  const c = countryOf(r.state);
  const all = [`Country: ${c === "CA" ? "Canada" : "United States"}`, ...FIELDS.map((f) => `${labelFor(f, c)}: ${f === "volume" ? volumeText(r.volume) : r[f]}`)].join("\n");
  const [letterErr, setLetterErr] = useState<string | null>(null);
  const openDoc = async (index: number) => {
    setLetterErr(null);
    const doc = r.docs[index];
    if (demo || !doc) return setLetterErr(demo ? "Demo: no real file." : "That document isn't on file.");
    try {
      const blob = await adminBlob({ action: "doc", locationId: r.location_id, index });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(r.llcName || "documents").replace(/[^\w.\- ]+/g, "_")} - ${doc.name}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setLetterErr((e as ApiError).message);
    }
  };

  return (
    <aside className="ek-card detail rise">
      <div className="d-head">
        <div className="who"><b>{r.crm_name || r.llcName}</b><span className="ek-caption">Sub-account <Copy text={r.location_id} mono /></span></div>
        <span className="ek-pill" data-tone={s.tone}>{s.label}</span>
        <button className="ek-btn ek-btn-quiet ek-btn-icon" onClick={onClose} aria-label="Close">×</button>
      </div>

      {miss && (
        <div className="ek-notice" data-tone="stop">{Icon.alert(16)}
          <span>Your other system didn't get this request. {miss.why} {miss.next ? "It's tried again by itself." : "It was tried for a day and stopped."}</span>
          <button className="ek-btn" disabled={telling} onClick={async () => { setTelling(true); await onTell(r); setTelling(false); }}>{telling && <span className="spinner" />}Send again</button>
        </div>
      )}

      <div className="d-sec">
        <div className="d-sec-head"><span className="ek-label">Copy into HighLevel</span><Copy text={all} label="Copy all" /></div>
        <dl className="copy-list">
          <div><dt>Country</dt><dd><Copy text={c === "CA" ? "Canada" : "United States"} /></dd></div>
          {FIELDS.map((f) => (
            <div key={f}><dt>{labelFor(f, c)}</dt><dd><Copy text={f === "volume" ? volumeText(r.volume) : r[f]} mono={f === "ein" || f === "zip" || f === "phone"} /></dd></div>
          ))}
        </dl>
        {r.docs.map((d, i) => (
          <div className="letter-row" key={d.path}>
            <span className="letter-ico">{Icon.file(16)}</span>
            <span className="who"><b>{d.name}</b><span className="ek-caption">{(d.size / 1024 / 1024).toFixed(1)} MB</span></span>
            <button className="ek-btn copy-btn" onClick={() => openDoc(i)}>Download</button>
          </div>
        ))}
        {!r.docs.length && <span className="ek-caption">No documents on file.</span>}
        {letterErr && <div className="err">{letterErr}</div>}
      </div>

      <div className="d-sec">
        <span className="ek-label">Move it along</span>
        <label className="lbl"><span className="ek-field-label">Note for the client (they see it word for word)</span>
          <textarea className="ek-input note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Needed when you ask for a fix or mark it not approved." />
        </label>
        <div className="moves">
          {MOVES.filter((m) => m.to !== r.status).map((m) => (
            <button key={m.to} className={`ek-btn ${m.tone === "primary" ? "ek-btn-primary" : m.tone === "danger" ? "ek-btn-danger" : ""}`}
              disabled={!!busy || needsNote(m.to)} title={needsNote(m.to) ? "Write a note first so the client knows what to fix." : undefined}
              onClick={async () => { setBusy(m.to); await onMove(r, m.to, note); setBusy(null); }}>
              {busy === m.to && <span className="spinner light" />}{m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="d-sec">
        <span className="ek-label">History</span>
        <ol className="hist">
          {[...r.history].reverse().map((h, i) => (
            <li key={i}><span className="ek-pill" data-tone={STATUS_TEXT[h.status].tone}>{STATUS_TEXT[h.status].label}</span><span className="ek-caption">{new Date(h.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></li>
          ))}
        </ol>
      </div>

      <div className="d-foot">
        {sure
          ? <><span className="ek-caption">Delete this request for good?</span><button className="ek-btn ek-btn-danger" onClick={() => onDelete(r)}>Yes, delete</button><button className="ek-btn ek-btn-quiet" onClick={() => setSure(false)}>Keep it</button></>
          : <button className="ek-link small" onClick={() => setSure(true)}>Delete request</button>}
      </div>
    </aside>
  );
}

function Copy({ text, label, mono }: { text: string; label?: string; mono?: boolean }) {
  const [done, setDone] = useState(false);
  const go = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Inside the CRM's frame the clipboard can be blocked: fall back to a hidden text box.
      const t = document.createElement("textarea");
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1200);
  };
  return (
    <button type="button" className={`copy${label ? " copy-btn" : ""}${mono ? " mono" : ""}`} onClick={go} title="Click to copy" data-done={done || undefined}>
      {label ?? text}<span className="copy-ico">{done ? Icon.tick(13) : Icon.copy(13)}</span>
    </button>
  );
}
