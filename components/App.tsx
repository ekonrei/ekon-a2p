"use client";

import { useEffect, useState, type ReactNode } from "react";
import { blankAnswers, LABELS, STATUS_TEXT, US_STATES, type Answers, type Field, type Status } from "@/lib/request";
import { ApiError, call, callForm, signIn } from "./api";
import { Icon } from "./icons";

type Mine = { status: Status; note: string; submittedAt: string; updatedAt: string; history: { status: Status; at: string }[]; answers: Answers; docs: { name: string }[] };
type Problems = Partial<Record<Field | "docs", string>>;
type Phase = "boot" | "outside" | "ready" | "fail";

/** Made-up answers for the previews (?demo=form|blank|received|submitted|needs_info|approved|rejected). */
const DEMO_ANSWERS: Answers = {
  llcName: "Ridgeline Home Buyers LLC", ein: "12-3456789", firstName: "Jordan", lastName: "Price", phone: "(317) 555-0142",
  email: "jordan@ridgelinehomebuyers.com", street: "450 Market St Suite 200", city: "Indianapolis", state: "IN", zip: "46204",
};
const DEMO_NOTES: Partial<Record<Status, string>> = {
  needs_info: "The LLC name has to match your EIN letter exactly. Yours says \"Ridgeline Home Buyers, LLC\" with a comma. Please fix it and send again.",
  rejected: "The carriers said the business address doesn't match the LLC's records. Check the address on file with your state, then send again.",
};

export default function App() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [message, setMessage] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [mine, setMine] = useState<Mine | null>(null);
  const [editing, setEditing] = useState(false);
  const [crmName, setCrmName] = useState("");
  const [blank, setBlank] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  useEffect(() => {
    const url = new URLSearchParams(window.location.search);
    if (url.has("demo")) {
      setDemo(true);
      setBlank(url.get("demo") === "blank");
      const s = url.get("demo") as Status;
      if (s && s in STATUS_TEXT) {
        const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
        const history = [{ status: "received" as Status, at: day(3) }];
        if (s !== "received") history.push({ status: "submitted", at: day(2) });
        if (s !== "received" && s !== "submitted") history.push({ status: s, at: day(0) });
        setMine({ status: s, note: DEMO_NOTES[s] ?? "", submittedAt: day(3), updatedAt: day(0), history, answers: DEMO_ANSWERS, docs: [{ name: "CP575-Ridgeline.pdf" }, { name: "Articles of Organization.pdf" }] });
      }
      setPhase("ready");
      return;
    }
    const locationId = url.get("locationId") || url.get("location_id") || "";
    if (!locationId || /[{}]/.test(locationId)) {
      setPhase("outside");
      return;
    }
    setCrmName(url.get("name") || url.get("locationName") || "");
    signIn(locationId, url.get("k") || "")
      .then(() => call<{ request: Mine | null }>({ action: "load" }))
      .then((d) => { setMine(d.request); setPhase("ready"); })
      .catch((e: ApiError) => { setMessage(e.message); setPhase(e.status === 401 || e.status === 400 ? "outside" : "fail"); });
  }, []);

  if (phase === "boot") return <div className="center"><span className="spinner" /></div>;
  if (phase === "outside" || phase === "fail") {
    return (
      <div className="center">
        <div className="ek-card panel rise">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo" src="/logo.png" alt="EKON" />
          <h2>{phase === "outside" ? "Open this from your CRM" : "Couldn't open Request A2P"}</h2>
          <p>{message || "Click Request A2P in your CRM's left menu."}</p>
        </div>
      </div>
    );
  }

  const showForm = !mine || editing;

  return (
    <div className="shell">
      <header className="ek-bar">
        <div className="ek-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="ek-mark" src="/logo.png" alt="EKON" />
          <span className="ek-brand-name">Request A2P</span>
          <span className="ek-brand-by">by EKON</span>
        </div>
        <div className="ek-bar-end">{demo && <span className="ek-pill" data-tone="blue">Preview: nothing is saved</span>}</div>
      </header>
      <main className="ek-page page">
        <div className="stack narrow">
          {showForm
            ? <Form start={mine?.answers ?? (demo && !blank ? DEMO_ANSWERS : blankAnswers())} fix={mine} demo={demo} crmName={crmName}
                onCancel={mine ? () => setEditing(false) : undefined}
                onDone={(m) => { setMine(m); setEditing(false); setCelebrate(true); window.scrollTo({ top: 0 }); }} />
            : <Tracker mine={mine!} celebrate={celebrate} onFix={() => { setEditing(true); setCelebrate(false); window.scrollTo({ top: 0 }); }} />}
          <p className="foot">Questions? Message EKON support.</p>
        </div>
      </main>
    </div>
  );
}

// -------------------------------------------------------------------------------------------
// The form
// -------------------------------------------------------------------------------------------

function Form({ start, fix, demo, crmName, onCancel, onDone }: {
  start: Answers; fix: Mine | null; demo: boolean; crmName: string; onCancel?: () => void; onDone: (m: Mine) => void;
}) {
  const [a, setA] = useState<Answers>(start);
  const [errs, setErrs] = useState<Problems>({});
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [aged, setAged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flying, setFlying] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const set = (f: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setA((x) => ({ ...x, [f]: e.target.value }));
    if (errs[f]) setErrs((x) => ({ ...x, [f]: undefined }));
  };

  /** The send button folds into a paper plane that flies off, then the status screen takes over (about 0.7 s). Skipped for reduced motion. */
  const flyThen = (m: Mine) => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return onDone(m);
    setFlying(true);
    setTimeout(() => onDone(m), 720);
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (demo) {
        const now = new Date().toISOString();
        flyThen({ status: "received", note: "", submittedAt: now, updatedAt: now, history: [...(fix?.history ?? []), { status: "received", at: now }], answers: a, docs: [...(fix?.docs ?? []), ...files.map((f) => ({ name: f.name }))] });
        return;
      }
      const form = new FormData();
      form.set("action", "submit");
      form.set("data", JSON.stringify({ answers: a, aged, confirmed, name: crmName }));
      files.forEach((f) => form.append("docs", f));
      const d = await callForm<{ request: Mine }>(form);
      flyThen(d.request);
    } catch (e) {
      const x = e as ApiError & { problems?: Problems };
      if (x.problems) setErrs(x.problems);
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  // The same checks run here first, so problems show beside each box before anything is sent.
  const pick = (list: FileList | null | undefined) => {
    const add = Array.from(list ?? []);
    if (!add.length) return;
    const next = [...files, ...add].slice(0, 5);
    setFiles(next);
    const big = next.find((f) => f.size > 10 * 1024 * 1024);
    setErrs((x) => ({ ...x, docs: big ? `${big.name} is over 10 MB. Try a smaller photo or a PDF.` : files.length + add.length > 5 ? "Upload up to 5 files at a time." : undefined }));
  };
  const unpick = (i: number) => setFiles((fs) => fs.filter((_, j) => j !== i));

  const check = (e: React.FormEvent) => {
    const p: Problems = localProblems(a);
    const big = files.find((f) => f.size > 10 * 1024 * 1024);
    if (big) p.docs = `${big.name} is over 10 MB. Try a smaller photo or a PDF.`;
    setErrs(p);
    if (Object.keys(p).length) {
      e.preventDefault();
      setErr("A few answers need a look.");
      document.getElementById(`f-${Object.keys(p)[0]}`)?.focus();
      document.getElementById(`f-${Object.keys(p)[0]}`)?.scrollIntoView({ block: "center" });
      return;
    }
    if (!aged) {
      e.preventDefault();
      setErr("Tick the box to confirm your LLC and your EIN are both at least 2 weeks old. Carriers won't approve newer ones.");
      return;
    }
    if (!confirmed) {
      e.preventDefault();
      setErr("Tick the box to confirm these details are true and belong to your business.");
      return;
    }
    return send(e);
  };

  const field = (f: Field, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}, hint?: ReactNode) => (
    <label className="lbl" data-bad={errs[f] ? "" : undefined}>
      <span className="ek-field-label">{LABELS[f]}</span>
      <input id={`f-${f}`} className="ek-input" value={a[f]} onChange={set(f)} aria-invalid={!!errs[f]} {...extra} />
      {errs[f] ? <span className="f-err">{errs[f]}</span> : hint ? <span className="f-hint">{hint}</span> : null}
    </label>
  );

  return (
    <>
      {!fix && (
        <section className="ek-card intro rise">
          <div className="intro-ico">{Icon.shield(22)}</div>
          <div className="intro-main">
            <h1 className="ek-title">Get your texting approved</h1>
            <p>Carriers only deliver business texts from registered numbers. That registration is called A2P. Send EKON your LLC details below and EKON submits it for you.</p>
            <div className="ek-chips">
              <span className="ek-chip">{Icon.tick(14)}Free</span>
              <span className="ek-chip">{Icon.clock(14)}Approval in 2 to 5 days</span>
              <span className="ek-chip">{Icon.key(14)}You need your own LLC and its EIN</span>
            </div>
          </div>
        </section>
      )}
      {fix && fix.note && (
        <div className="ek-notice" data-tone="warn">{Icon.alert(16)}<div className="note-body"><b>EKON's note</b><span>{fix.note}</span></div></div>
      )}

      <form className="stack" onSubmit={check} noValidate>
        <section className="ek-card group rise" style={{ ["--i" as any]: 1 }}>
          <div className="g-head"><span className="g-num">1</span><div><h2 className="ek-h">Your LLC</h2><p className="ek-caption">Type both exactly as they appear on the EIN letter the IRS sent you. Adding the letter helps EKON get the name exactly right.</p></div></div>
          <div className="grid2">
            {field("llcName", { placeholder: "Ridgeline Home Buyers LLC", autoComplete: "organization" })}
            {field("ein", { placeholder: "12-3456789", inputMode: "numeric", autoComplete: "off" }, "9 digits. It's on your IRS EIN letter (CP 575 or 147C).")}
          </div>
          <div className="lbl" data-bad={errs.docs ? "" : undefined}>
            <span className="ek-field-label">Business documents <span className="opt">(optional)</span></span>
            <label id="f-docs" tabIndex={0} className="drop" data-drag={drag || undefined}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}>
              <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,image/webp,.pdf,.jpg,.jpeg,.png,.heic" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
              <span className="drop-ico">{Icon.upload(20)}</span>
              <span className="drop-text">
                <b>{fix?.docs.length ? "Add more documents (only if EKON asked)" : "Upload your EIN letter (CP 575) and/or Articles of Organization, if you have them"}</b>
                <span className="ek-caption">Drag files here or click. You can add several. PDF, JPG, PNG or HEIC, up to 10 MB each. The IRS 147C letter works too.</span>
              </span>
            </label>
            {(files.length > 0 || !!fix?.docs.length) && (
              <ul className="files">
                {fix?.docs.map((d, i) => <li key={`old-${i}`} data-old=""><span className="f-ico">{Icon.done(16)}</span><span className="f-name">{d.name}</span><span className="ek-caption">On file</span></li>)}
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`}><span className="f-ico">{Icon.file(16)}</span><span className="f-name">{f.name}</span><span className="ek-caption">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                    <button type="button" className="ek-link small" onClick={() => unpick(i)}>Remove</button></li>
                ))}
              </ul>
            )}
            {errs.docs && <span className="f-err">{errs.docs}</span>}
          </div>
        </section>

        <section className="ek-card group rise" style={{ ["--i" as any]: 2 }}>
          <div className="g-head"><span className="g-num">2</span><div><h2 className="ek-h">You</h2><p className="ek-caption">The person carriers can reach about this business.</p></div></div>
          <div className="grid2">
            {field("firstName", { autoComplete: "given-name" })}
            {field("lastName", { autoComplete: "family-name" })}
            {field("phone", { placeholder: "(317) 555-0142", inputMode: "tel", autoComplete: "tel" })}
            {field("email", { placeholder: "you@yourbusiness.com", type: "email", autoComplete: "email" })}
          </div>
        </section>

        <section className="ek-card group rise" style={{ ["--i" as any]: 3 }}>
          <div className="g-head"><span className="g-num">3</span><div><h2 className="ek-h">Business address</h2><p className="ek-caption">The LLC's address on file with your state. No PO boxes.</p></div></div>
          <div className="addr">
            <div className="span-all">{field("street", { placeholder: "450 Market St Suite 200", autoComplete: "street-address" })}</div>
            {field("city", { autoComplete: "address-level2" })}
            <label className="lbl" data-bad={errs.state ? "" : undefined}>
              <span className="ek-field-label">{LABELS.state}</span>
              <select id="f-state" className="ek-input" value={a.state} onChange={set("state")} aria-invalid={!!errs.state}>
                <option value="">Pick one</option>
                {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {errs.state && <span className="f-err">{errs.state}</span>}
            </label>
            {field("zip", { placeholder: "46204", inputMode: "numeric", autoComplete: "postal-code" })}
          </div>
        </section>

        <section className="ek-card send rise" style={{ ["--i" as any]: 4 }}>
          <label className="confirm">
            <input type="checkbox" checked={aged} onChange={(e) => setAged(e.target.checked)} />
            <span>My LLC and my EIN are <b>both at least 2 weeks old</b>. Carriers won't approve A2P for a newer LLC or EIN.</span>
          </label>
          <label className="confirm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>These details are true and belong to my business. EKON can use them to register my texting (A2P) for me.</span>
          </label>
          {err && <div className="err">{err}</div>}
          <div className="send-row">
            {onCancel && <button type="button" className="ek-btn ek-btn-quiet ek-btn-lg" onClick={onCancel}>Cancel</button>}
            <span className="send-wrap" data-fly={flying || undefined}>
              <button className="ek-btn ek-btn-primary ek-btn-lg send-btn" disabled={busy || flying}>{busy && !flying && <span className="spinner light" />}{fix ? "Send it again" : "Send to EKON"}</button>
              <span className="plane" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21.5 2.5 10.5 13.5" /><path d="M21.5 2.5 15 21l-4.5-7.5L3 9l18.5-6.5Z" /></svg>
              </span>
            </span>
          </div>
        </section>
      </form>
    </>
  );
}

/** The same checks the server runs, so the client sees them right away. The server's word is final. */
function localProblems(a: Answers): Partial<Record<Field, string>> {
  const d = (v: string) => v.replace(/\D/g, "");
  const p: Partial<Record<Field, string>> = {};
  if (a.llcName.trim().length < 2) p.llcName = "Type your LLC's legal name, exactly as on your IRS EIN letter.";
  if (d(a.ein).length !== 9) p.ein = "An EIN is 9 digits, like 12-3456789.";
  if (!a.firstName.trim()) p.firstName = "Type your first name.";
  if (!a.lastName.trim()) p.lastName = "Type your last name.";
  const ph = d(a.phone);
  if (!(ph.length === 10 || (ph.length === 11 && ph.startsWith("1")))) p.phone = "Type a 10-digit US phone number.";
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(a.email.trim())) p.email = "Type an email address you check.";
  if (a.street.trim().length < 4) p.street = "Type the street address of the business.";
  else if (/\b(p\.?\s*o\.?\s*box|post\s+office\s+box)\b/i.test(a.street)) p.street = "Carriers don't accept PO boxes. Use a street address.";
  if (!a.city.trim()) p.city = "Type the city.";
  if (!a.state) p.state = "Pick the state.";
  if (!/^\d{5}(-?\d{4})?$/.test(a.zip.trim())) p.zip = "Type a 5-digit ZIP code.";
  return p;
}

// -------------------------------------------------------------------------------------------
// After sending: where it stands
// -------------------------------------------------------------------------------------------

const TRACK: { id: string; label: string }[] = [
  { id: "received", label: "Sent to EKON" },
  { id: "submitted", label: "Submitted to carriers" },
  { id: "approved", label: "Approved" },
];

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function Tracker({ mine, celebrate, onFix }: { mine: Mine; celebrate?: boolean; onFix: () => void }) {
  const s = STATUS_TEXT[mine.status];
  // How many steps are finished: sending to EKON is done the moment the client sends.
  const finished = mine.status === "received" ? 1 : mine.status === "submitted" ? 2 : mine.status === "approved" ? 3 : 1;
  const stopped = mine.status === "needs_info" || mine.status === "rejected";
  const lastAt = (id: string) => [...mine.history].reverse().find((h) => h.status === id)?.at;
  const a = mine.answers;
  const rows: [string, string][] = [
    ["LLC name", a.llcName],
    ["EIN", a.ein.replace(/^\d{2}-\d{3}/, "••-•••")],
    ["Name", `${a.firstName} ${a.lastName}`],
    ["Phone", a.phone],
    ["Email", a.email],
    ["Address", `${a.street}, ${a.city}, ${a.state} ${a.zip}`],
    ["Documents", mine.docs.length ? mine.docs.map((d) => d.name).join(", ") : "None on file"],
  ];

  return (
    <>
      <section className="ek-card status rise" data-tone={s.tone}>
        <div className="status-top">
          <span className="ek-label">Your A2P request</span>
          <span className="ek-pill" data-tone={s.tone}>{s.label}</span>
        </div>
        <h1 className="ek-title">{mine.status === "approved" ? "You're approved" : stopped ? s.label : "EKON is on it"}</h1>
        <p className="status-line">{s.line}</p>

        <ol className="track" aria-label="Progress">
          {TRACK.map((t, i) => {
            const state = i < finished ? "done" : i === finished ? (stopped ? "stop" : "current") : "todo";
            const pop = celebrate && i === 0 && mine.status === "received";
            const at = i === 0 ? mine.submittedAt : lastAt(t.id);
            return (
              <li key={t.id} data-state={state} data-pop={pop || undefined}>
                <span className="t-mark">
                  {state === "done"
                    ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path className="t-check" pathLength={1} d="m5 12 5 5 9-10" /></svg>
                    : state === "stop" ? Icon.alert(13) : i + 1}
                  {pop && <span className="sparks" aria-hidden="true">{Array.from({ length: 8 }, (_, k) => <i key={k} style={{ ["--a" as any]: `${k * 45 + 10}deg`, ["--d" as any]: `${(k % 3) * 25}ms` }} />)}</span>}
                </span>
                <span className="t-text"><b>{state === "stop" ? s.label : t.label}</b><span className="ek-caption">{state === "done" && at ? when(at) : state === "current" ? (i === 1 ? "Up next" : "Waiting on carriers") : state === "stop" ? "Your turn" : ""}</span></span>
              </li>
            );
          })}
        </ol>

        {mine.note && <div className="ek-notice" data-tone={stopped ? "warn" : "blue"}>{Icon.alert(16)}<div className="note-body"><b>EKON's note</b><span>{mine.note}</span></div></div>}
        {stopped && <div className="status-do"><button className="ek-btn ek-btn-primary ek-btn-lg" onClick={onFix}>Fix my answers</button></div>}
        {mine.status === "approved" && <p className="ek-caption">Next: open EKON Send Blast and send yourself a test text.</p>}
      </section>

      <section className="ek-card rise" style={{ ["--i" as any]: 1 }}>
        <div className="ek-card-head"><h2 className="ek-h">What you sent</h2><span className="ek-caption">Sent {when(mine.submittedAt)}</span></div>
        <dl className="sent">
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </section>
    </>
  );
}
