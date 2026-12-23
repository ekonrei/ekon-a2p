"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { blankAnswers, VOLUMES, volumeText, type Volume, CA_PROVINCES, countryOf, labelFor, problems, STATUS_TEXT, taxIdName, tidy, US_STATES, type Answers, type Country, type Field, type Status } from "@/lib/request";

const PROVINCE_NAMES: Record<string, string> = { AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon" };
import { ApiError, call, callForm, signIn } from "./api";
import { Icon } from "./icons";

type Mine = { status: Status; note: string; submittedAt: string; updatedAt: string; history: { status: Status; at: string }[]; answers: Answers; docs: { name: string }[] };
type Problems = Partial<Record<Field | "docs", string>>;
type Phase = "boot" | "outside" | "ready" | "fail";

/** Made-up answers for the previews (?demo=form|blank|received|submitted|needs_info|approved|rejected). */
const DEMO_ANSWERS: Answers = {
  llcName: "Ridgeline Home Buyers LLC", ein: "12-3456789", firstName: "Jordan", lastName: "Price", phone: "(317) 555-0142",
  email: "jordan@ridgelinehomebuyers.com", street: "450 Market St Suite 200", city: "Indianapolis", state: "IN", zip: "46204", volume: "low",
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
          <p>{message || "Click your profile picture at the top right of your CRM, then Request A2P."}</p>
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
  const [country, setCountry] = useState<Country>(countryOf(start.state));
  const ca = country === "CA";
  const pickCountry = (c: Country) => {
    if (c === country) return;
    setCountry(c);
    setA((x) => ({ ...x, state: "", zip: "" }));
    setErrs((x) => ({ ...x, ein: undefined, state: undefined, zip: undefined, llcName: undefined }));
  };
  const [errs, setErrs] = useState<Problems>({});
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [aged, setAged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flying, setFlying] = useState<{ w: number; h: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [err, setErr] = useState<string | null>(null);

  const set = (f: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setA((x) => ({ ...x, [f]: e.target.value }));
    if (errs[f]) setErrs((x) => ({ ...x, [f]: undefined }));
  };

  /** The send button folds into a paper plane that arcs off with a trail, then the status screen celebrates (about 2 s in all). Skipped for reduced motion. */
  const flyThen = (m: Mine) => {
    const b = btnRef.current;
    if (!b || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return onDone(m);
    setFlying({ w: b.offsetWidth, h: b.offsetHeight });
    setTimeout(() => onDone(m), 980);
  };
  // The plane's flight: from the folded button's centre, a loop out to the right, then a sweep up and away to the top left.
  const flight = flying ? (() => {
    const x = flying.w - flying.h / 2, y = flying.h / 2;
    return `M${x} ${y} C ${x + 60} ${y - 6}, ${x + 70} ${y - 90}, ${x - 30} ${y - 150} S ${x - 250} ${y - 300}, ${x - 330} ${y - 560}`;
  })() : "";

  const [review, setReview] = useState(false);
  const send = async () => {
    setErr(null);
    setBusy(true);
    try {
      if (demo) {
        const now = new Date().toISOString();
        flyThen({ status: "received", note: "", submittedAt: now, updatedAt: now, history: [...(fix?.history ?? []), { status: "received", at: now }], answers: tidy({ ...a, country }), docs: [...(fix?.docs ?? []), ...files.map((f) => ({ name: f.name }))] });
        return;
      }
      const form = new FormData();
      form.set("action", "submit");
      form.set("data", JSON.stringify({ answers: { ...a, country }, aged, confirmed, name: crmName }));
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
    const p: Problems = problems(tidy({ ...a, country }), country);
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
      setErr(ca ? "Tick the box to confirm your business and its Business Number are both at least 2 weeks old. Carriers won't approve newer ones." : "Tick the box to confirm your LLC and your EIN are both at least 2 weeks old. Carriers won't approve newer ones.");
      return;
    }
    if (!confirmed) {
      e.preventDefault();
      setErr("Tick the box to confirm these details are true and belong to your business.");
      return;
    }
    // Last stop before sending: the client reads every answer back against their paperwork (EKON, 2026-12-10).
    e.preventDefault();
    setErr(null);
    setReview(true);
  };
  const reviewRows: [string, string][] = [
    ["Country", ca ? "Canada" : "United States"],
    ...(["llcName", "ein", "firstName", "lastName", "phone", "email", "street", "city", "state", "zip"] as Field[]).map((f) => [labelFor(f, country), f === "state" && ca ? PROVINCE_NAMES[a.state] ?? a.state : a[f].trim()] as [string, string]),
    ["Messaging volume", volumeText(a.volume)],
  ];

  const field = (f: Field, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}, hint?: ReactNode) => (
    <label className="lbl" data-bad={errs[f] ? "" : undefined}>
      <span className="ek-field-label">{labelFor(f, country)}</span>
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
            <p>Carriers only deliver business texts from registered numbers. That registration is called A2P. Send EKON your business details below and EKON submits it for you.</p>
            <div className="ek-chips">
              <span className="ek-chip">{Icon.tick(14)}One-time fee from $23.50</span>
              <span className="ek-chip">{Icon.clock(14)}Approval in 2 to 5 days</span>
              <span className="ek-chip">{Icon.key(14)}You need your own LLC and EIN (or in Canada, your Business Number)</span>
            </div>
          </div>
        </section>
      )}
      {fix && fix.note && (
        <div className="ek-notice" data-tone="warn">{Icon.alert(16)}<div className="note-body"><b>EKON's note</b><span>{fix.note}</span></div></div>
      )}

      <div className="ek-notice exact rise" data-tone="warn">{Icon.alert(18)}<div className="note-body">
        <b>Type everything exactly as it shows on your paperwork</b>
        <span>Same spelling, same capital letters, same punctuation. "Ridgeline Home Buyers, LLC" and "Ridgeline Home Buyers LLC" are different to the carriers, and a mismatch gets your request rejected.</span>
      </div></div>

      {review && (
        <div className="review-back" role="dialog" aria-modal="true" aria-labelledby="review-title" onClick={(e) => { if (e.target === e.currentTarget) setReview(false); }}>
          <div className="ek-card review">
            <div className="review-ico">{Icon.alert(22)}</div>
            <h2 id="review-title" className="ek-title">Does this match your paperwork exactly?</h2>
            <p className="review-line">Check every letter against your {ca ? "CRA Business Number letter" : "IRS EIN letter"}: <b>spelling, capital letters, commas and periods</b>. Carriers reject requests when anything is even a little off.</p>
            <dl className="review-list">
              {reviewRows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}
            </dl>
            <div className="review-do">
              <button type="button" className="ek-btn ek-btn-quiet ek-btn-lg" onClick={() => setReview(false)} autoFocus>Go back and fix</button>
              <button type="button" className="ek-btn ek-btn-primary ek-btn-lg" onClick={() => { setReview(false); send(); }}>Yes, it all matches. Send it</button>
            </div>
          </div>
        </div>
      )}

      <form className="stack" onSubmit={check} noValidate>
        <section className="ek-card group rise" style={{ ["--i" as any]: 1 }}>
          <div className="g-head"><span className="g-num">1</span><div><h2 className="ek-h">{ca ? "Your business" : "Your LLC"}</h2><p className="ek-caption">{ca
            ? "Type both exactly as they appear on your Business Number letter from the CRA. Adding the letter helps EKON get the name exactly right."
            : "Type both exactly as they appear on the EIN letter the IRS sent you. Adding the letter helps EKON get the name exactly right."}</p></div></div>
          <div className="country" role="radiogroup" aria-label="Where is your business registered?">
            <span className="ek-field-label">Where is your business registered?</span>
            <div className="cseg">
              {(["US", "CA"] as Country[]).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={country === c} data-on={country === c || undefined} onClick={() => pickCountry(c)}>
                  {c === "US" ? "United States" : "Canada"}
                </button>
              ))}
            </div>
          </div>
          <div className="grid2">
            {field("llcName", { placeholder: ca ? "Ridgeline Home Buyers Inc." : "Ridgeline Home Buyers LLC", autoComplete: "organization" }, ca ? "Exactly as on your CRA letter, capitals and punctuation included." : "Exactly as on your EIN letter, capitals and punctuation included.")}
            {ca
              ? field("ein", { placeholder: "123456789", inputMode: "numeric", autoComplete: "off" }, "The 9-digit number from the CRA. It's on your Business Number confirmation letter.")
              : field("ein", { placeholder: "12-3456789", inputMode: "numeric", autoComplete: "off" }, "9 digits. It's on your IRS EIN letter (CP 575 or 147C).")}
          </div>
          <div className="lbl" data-bad={errs.docs ? "" : undefined}>
            <span className="ek-field-label">Business documents <span className="opt">(optional)</span></span>
            <label id="f-docs" tabIndex={0} className="drop" data-drag={drag || undefined}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}>
              <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,image/webp,.pdf,.jpg,.jpeg,.png,.heic" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
              <span className="drop-ico">{Icon.upload(20)}</span>
              <span className="drop-text">
                <b>{fix?.docs.length ? "Add more documents (only if EKON asked)" : ca
                  ? "Upload your CRA Business Number letter and/or Articles or Certificate of Incorporation, if you have them"
                  : "Upload your EIN letter (CP 575) and/or Articles of Organization, if you have them"}</b>
                <span className="ek-caption">Drag files here or click. You can add several. PDF, JPG, PNG or HEIC, up to 10 MB each.{ca ? "" : " The IRS 147C letter works too."}</span>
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
          <div className="g-head"><span className="g-num">3</span><div><h2 className="ek-h">Business address</h2><p className="ek-caption">{ca ? "The business's registered address. No PO boxes." : "The LLC's address on file with your state. No PO boxes."}</p></div></div>
          <div className="addr">
            <div className="span-all">{field("street", { placeholder: "450 Market St Suite 200", autoComplete: "street-address" })}</div>
            {field("city", { autoComplete: "address-level2" })}
            <label className="lbl" data-bad={errs.state ? "" : undefined}>
              <span className="ek-field-label">{labelFor("state", country)}</span>
              <select id="f-state" className="ek-input" value={a.state} onChange={set("state")} aria-invalid={!!errs.state}>
                <option value="">Pick one</option>
                {ca ? CA_PROVINCES.map((s) => <option key={s} value={s}>{PROVINCE_NAMES[s]}</option>) : US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {errs.state && <span className="f-err">{errs.state}</span>}
            </label>
            {ca ? field("zip", { placeholder: "K1A 0B1", autoComplete: "postal-code" }) : field("zip", { placeholder: "46204", inputMode: "numeric", autoComplete: "postal-code" })}
          </div>
        </section>

        <section className="ek-card group rise" style={{ ["--i" as any]: 4 }}>
          <div className="g-head"><span className="g-num">4</span><div><h2 className="ek-h">Messaging volume</h2><p className="ek-caption">How many texts a day you may send. Pick one.</p></div></div>
          <div id="f-volume" className="vol" role="radiogroup" aria-label="Messaging volume" aria-invalid={!!errs.volume} tabIndex={-1} data-bad={errs.volume ? "" : undefined}>
            {(Object.keys(VOLUMES) as Volume[]).map((v) => (
              <label key={v} className="vol-opt" data-on={a.volume === v || undefined}>
                <input type="radio" name="volume" value={v} checked={a.volume === v} onChange={set("volume")} />
                <span className="vol-dot" aria-hidden="true" />
                <span className="vol-main"><b>{VOLUMES[v].label}</b><span className="ek-caption">{VOLUMES[v].line}</span></span>
                <span className="vol-fee">{VOLUMES[v].fee}</span>
              </label>
            ))}
          </div>
          {errs.volume && <span className="f-err">{errs.volume}</span>}
        </section>

        <section className="ek-card send rise" style={{ ["--i" as any]: 5 }}>
          <label className="confirm">
            <input type="checkbox" checked={aged} onChange={(e) => setAged(e.target.checked)} />
            {ca
              ? <span>My business and its Business Number are <b>both at least 2 weeks old</b>. Carriers won't approve A2P for a newer business or BN.</span>
              : <span>My LLC and my EIN are <b>both at least 2 weeks old</b>. Carriers won't approve A2P for a newer LLC or EIN.</span>}
          </label>
          <label className="confirm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>These details are true, belong to my business and are <b>spelled exactly like my paperwork</b>. EKON can use them to register my texting (A2P) for me.</span>
          </label>
          {err && <div className="err">{err}</div>}
          <div className="send-row">
            {onCancel && <button type="button" className="ek-btn ek-btn-quiet ek-btn-lg" onClick={onCancel}>Cancel</button>}
            <span className="send-wrap" data-fly={flying ? "" : undefined}
              style={flying ? { ["--w" as any]: `${flying.w}px`, ["--h" as any]: `${flying.h}px`, width: flying.w } : undefined}>
              <button ref={btnRef} className="ek-btn ek-btn-primary ek-btn-lg send-btn" disabled={busy || !!flying}>
                <span className="send-label">{busy && !flying && <span className="spinner light" />}{fix ? "Send it again" : "Send to EKON"}</span>
              </button>
              {flying && <>
                <svg className="trail" aria-hidden="true" width="1" height="1"><defs><linearGradient id="trail-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#2E6BFF" stopOpacity="0" /><stop offset=".55" stopColor="#5E8DFF" stopOpacity=".7" /><stop offset="1" stopColor="#2E6BFF" stopOpacity="1" /></linearGradient></defs>
                  <path d={flight} pathLength={1} /></svg>
                <span className="launch-ring" aria-hidden="true" />
                <span className="plane" aria-hidden="true" style={{ offsetPath: `path("${flight}")` } as any}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21.5 2.5 10.5 13.5" /><path d="M21.5 2.5 15 21l-4.5-7.5L3 9l18.5-6.5Z" /></svg>
                </span>
              </>}
            </span>
          </div>
        </section>
      </form>
    </>
  );
}

// -------------------------------------------------------------------------------------------
// After sending: where it stands
// -------------------------------------------------------------------------------------------

/** Fixed confetti pieces (same every time): where each lands, how far it spins, when it starts, its colour and shape. */
const CONFETTI = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2 + (i % 2 ? 0.18 : -0.12);
  const dist = 58 + ((i * 37) % 46);
  const colors = ["#1554F0", "#2E6BFF", "#5E8DFF", "#94B5FF", "#10B981", "#0E43CE"];
  return {
    x: Math.round(Math.cos(a) * dist * 1.35), y: Math.round(Math.sin(a) * dist * 0.9 - 14), r: ((i * 97) % 540) - 270,
    d: (i % 4) * 18, c: colors[i % colors.length], k: i % 3 === 0 ? "bar" : i % 3 === 1 ? "dot" : "sq",
  };
});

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
  // The big moment (confetti, rings, shine): right after sending, and the first time a client sees they're approved.
  const [approvedNew] = useState(() => {
    if (mine.status !== "approved") return false;
    try {
      const key = `a2p-approved-seen:${mine.updatedAt}`;
      if (!new URLSearchParams(location.search).has("demo") && localStorage.getItem(key)) return false;
      localStorage.setItem(key, "1");
    } catch {}
    return true;
  });
  const party = (celebrate && mine.status === "received") || approvedNew;
  const lastAt = (id: string) => [...mine.history].reverse().find((h) => h.status === id)?.at;
  const a = mine.answers;
  const rows: [string, string][] = [
    [countryOf(a.state) === "CA" ? "Business name" : "LLC name", a.llcName],
    [taxIdName(countryOf(a.state)), a.ein.replace(/^\d{2}-\d{3}/, "••-•••").replace(/^\d{5}(\d{4})$/, "•••••$1")],
    ["Name", `${a.firstName} ${a.lastName}`],
    ["Phone", a.phone],
    ["Email", a.email],
    ["Messaging volume", volumeText(a.volume)],
    ["Address", `${a.street}, ${a.city}, ${a.state} ${a.zip}${countryOf(a.state) === "CA" ? ", Canada" : ""}`],
    ["Documents", mine.docs.length ? mine.docs.map((d) => d.name).join(", ") : "None on file"],
  ];

  return (
    <>
      <section className="ek-card status rise" data-tone={s.tone} data-kind={mine.status} data-celebrate={party ? "" : undefined}>
        {party && <span className="shine" aria-hidden="true" />}
        <div className="status-top">
          <span className="ek-label">Your A2P request</span>
          <span className="ek-pill" data-tone={s.tone}>{s.label}</span>
        </div>
        <div className="status-head">
          {(
            <span className="badge" data-kind={mine.status} aria-hidden="true">
              {mine.status === "submitted" && <i className="orbit" />}
              <i className="halo" />
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                {mine.status === "submitted" ? <g className="b-plane"><path d="M21 3 10.5 13.5" strokeWidth="2.1" /><path d="M21 3 14.5 21l-4-7.5L3 9.5 21 3Z" strokeWidth="2.1" /></g>
                  : mine.status === "needs_info" ? <><path className="b-check" pathLength={1} d="M12 6.5v7" /><path d="M12 17.6h.01" strokeWidth="3.2" /></>
                  : mine.status === "rejected" ? <path className="b-check" pathLength={1} d="M7 7l10 10M17 7 7 17" />
                  : <path className="b-check" pathLength={1} d="m5 12.5 4.6 4.6L19 7.5" />}
              </svg>
              {party && <>
                <i className="ring r1" /><i className="ring r2" />
                <span className="confetti">{CONFETTI.map((c, k) => <i key={k} data-k={c.k} style={{ ["--x" as any]: `${c.x}px`, ["--y" as any]: `${c.y}px`, ["--r" as any]: `${c.r}deg`, ["--d" as any]: `${c.d}ms`, ["--c" as any]: c.c }} />)}</span>
              </>}
            </span>
          )}
          <h1 className="ek-title">{mine.status === "approved" ? "You're approved!" : stopped ? s.label : mine.status === "received" ? (celebrate ? "Sent! EKON is on it" : "EKON is on it") : "With the carriers"}</h1>
        </div>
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
