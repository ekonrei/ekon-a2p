// One A2P request per CRM sub-account: the client's answers, where it stands, and EKON's note.

export const STATUSES = ["received", "submitted", "needs_info", "approved", "rejected"] as const;
export type Status = (typeof STATUSES)[number];

/** What the client reads for each status. EKON's note shows under it for "needs_info" and "rejected". */
export const STATUS_TEXT: Record<Status, { label: string; tone: "blue" | "warn" | "live" | "stop"; line: string }> = {
  received: { label: "Received", tone: "blue", line: "EKON has your request and will submit it for you, usually within 1 business day." },
  submitted: { label: "Submitted", tone: "blue", line: "EKON sent your registration to the carriers. Approval usually takes 2 to 5 days." },
  needs_info: { label: "Needs a fix", tone: "warn", line: "EKON needs something changed before it can go in. Read the note, fix your answers and send it again." },
  approved: { label: "Approved", tone: "live", line: "You're approved. Your numbers can text now." },
  rejected: { label: "Not approved", tone: "stop", line: "The carriers didn't approve this one. Read EKON's note for what happens next." },
};

/** Statuses where the client can change their answers and send again. */
export const EDITABLE: readonly (Status | null)[] = [null, "needs_info", "rejected"];

export const FIELDS = ["llcName", "ein", "firstName", "lastName", "phone", "email", "street", "city", "state", "zip", "volume"] as const;
export type Field = (typeof FIELDS)[number];
export type Answers = Record<Field, string>;

export const LABELS: Record<Field, string> = {
  llcName: "LLC name",
  ein: "EIN",
  firstName: "First name",
  lastName: "Last name",
  phone: "Phone",
  email: "Email",
  street: "Street address",
  city: "City",
  state: "State",
  zip: "ZIP code",
  volume: "Messaging volume",
};

/** Messaging volume (EKON, 2026-12-10, required). The client picks one; it decides the carrier registration fee. */
export const VOLUMES = {
  low: { label: "Low volume", line: "Up to 6,000 texts a day", fee: "$23.50 one-time" },
  high: { label: "High volume", line: "Up to 600,000 texts a day", fee: "$67.05 one-time" },
} as const;
export type Volume = keyof typeof VOLUMES;
export const volumeText = (v: string) => (v === "low" || v === "high" ? `${VOLUMES[v].label} (${VOLUMES[v].line.replace("Up to ", "").replace(" texts a day", "/day")}, ${VOLUMES[v].fee})` : "Not picked");

/** US or Canada (EKON, 2026-12-10). Not stored on its own: a Canadian province code means Canada (no province code is also a US state code). */
export type Country = "US" | "CA";
export const CA_PROVINCES = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"] as const;
export const countryOf = (state: string): Country => ((CA_PROVINCES as readonly string[]).includes(state) ? "CA" : "US");
/** The country the client picked, else the one their province or state points to. */
export const countryFrom = (raw: unknown): Country => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return r.country === "CA" ? "CA" : r.country === "US" ? "US" : countryOf(String(r.state ?? "").trim().toUpperCase());
};
/** Canada's words where they differ: Business Number (BN) from the CRA, province, postal code. */
const CA_LABELS: Partial<Record<Field, string>> = { llcName: "Business legal name", ein: "Business Number (BN)", state: "Province", zip: "Postal code" };
export const labelFor = (f: Field, c: Country) => (c === "CA" && CA_LABELS[f]) || LABELS[f];
/** "EIN" or "BN", for short labels. */
export const taxIdName = (c: Country) => (c === "CA" ? "BN" : "EIN");

/** A business document the client uploaded (EIN letter / CP 575, 147C, Articles of Organization; in Canada the CRA BN letter or Articles/Certificate of Incorporation), kept in private file storage. */
export type Letter = { path: string; name: string; type: string; size: number };
export const MAX_DOCS = 10;
export const cleanDocs = (v: any): Letter[] =>
  (Array.isArray(v) ? v : v ? [v] : [])
    .filter((d: any) => d && typeof d.path === "string" && d.path)
    .map((d: any) => ({ path: d.path, name: String(d.name ?? "").slice(0, 80), type: String(d.type ?? ""), size: Number(d.size) || 0 }))
    .slice(-MAX_DOCS);

/** Did EKON's other system hear about this send? next: when it's tried again, null once it gave up. */
export type Told = { ok: boolean; tries: number; next?: string | null; why?: string };
export type HistoryLine = { status: Status; at: string; told?: Told };
/** The line for the newest time the client sent the form. */
export const lastReceived = (r: { history: HistoryLine[] }) => r.history.filter((h) => h.status === "received").pop() ?? null;

export type A2PRequest = Answers & {
  location_id: string;
  /** A new id each time the client sends the form (first time and after a fix). */
  submission_id: string;
  /** EIN letter and/or Articles of Organization. At least one is needed. */
  docs: Letter[];
  crm_name: string;
  status: Status;
  note: string;
  history: HistoryLine[];
  submitted_at: string;
  updated_at: string;
};

export const blankAnswers = (): Answers => Object.fromEntries(FIELDS.map((f) => [f, ""])) as Answers;

export const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS",
  "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "PR",
] as const;

const oneLine = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const digits = (v: string) => v.replace(/\D/g, "");

/** Tidies what the client typed: trims, puts the EIN and phone in one format, capitalises the state. */
export function tidy(raw: unknown): Answers {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const c = countryFrom(raw);
  const a = blankAnswers();
  a.llcName = oneLine(r.llcName, 120);
  a.firstName = oneLine(r.firstName, 50);
  a.lastName = oneLine(r.lastName, 50);
  a.email = oneLine(r.email, 120).toLowerCase();
  a.street = oneLine(r.street, 120);
  a.city = oneLine(r.city, 60);
  a.state = oneLine(r.state, 20).toUpperCase();
  a.zip = oneLine(r.zip, 10);
  a.volume = r.volume === "low" || r.volume === "high" ? r.volume : "";
  if (c === "CA") {
    const pc = a.zip.toUpperCase().replace(/\s+/g, "");
    a.zip = /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(pc) ? `${pc.slice(0, 3)} ${pc.slice(3)}` : a.zip.toUpperCase();
    // A BN is 9 digits. People often copy the longer account number (123456789 RT0001): keep only the 9-digit BN.
    const bn = oneLine(r.ein, 25).toUpperCase().replace(/[\s-]/g, "");
    const m = /^(\d{9})(?:[A-Z]{2}\d{4})?$/.exec(bn);
    a.ein = m ? m[1] : oneLine(r.ein, 25);
  } else {
    const ein = digits(oneLine(r.ein, 20));
    a.ein = ein.length === 9 ? `${ein.slice(0, 2)}-${ein.slice(2)}` : oneLine(r.ein, 20);
  }

  let phone = digits(oneLine(r.phone, 25));
  if (phone.length === 11 && phone.startsWith("1")) phone = phone.slice(1);
  a.phone = phone.length === 10 ? `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}` : oneLine(r.phone, 25);
  return a;
}

const PO_BOX = /\b(p\.?\s*o\.?\s*box|post\s+office\s+box)\b/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** Plain-words problems, by field. Empty when the answers can go to EKON. */
export function problems(a: Answers, c: Country = countryOf(a.state)): Partial<Record<Field, string>> {
  const p: Partial<Record<Field, string>> = {};
  const ca = c === "CA";
  if (a.llcName.length < 2) p.llcName = ca ? "Type your business's legal name, exactly as on your CRA Business Number letter." : "Type your LLC's legal name, exactly as on your IRS EIN letter.";
  if (ca ? !/^\d{9}$/.test(a.ein) : digits(a.ein).length !== 9) p.ein = ca ? "A Business Number (BN) is 9 digits, like 123456789." : "An EIN is 9 digits, like 12-3456789.";
  if (!a.firstName) p.firstName = "Type your first name.";
  if (!a.lastName) p.lastName = "Type your last name.";
  if (digits(a.phone).length !== 10) p.phone = "Type a 10-digit phone number.";
  if (!EMAIL.test(a.email)) p.email = "Type an email address you check.";
  if (a.street.length < 4) p.street = "Type the street address of the business.";
  else if (PO_BOX.test(a.street)) p.street = "Carriers don't accept PO boxes. Use a street address.";
  if (!a.city) p.city = "Type the city.";
  if (!a.volume) p.volume = "Pick a messaging volume.";
  if (ca) {
    if (!(CA_PROVINCES as readonly string[]).includes(a.state)) p.state = "Pick the province.";
    if (!/^[A-Z]\d[A-Z] \d[A-Z]\d$/.test(a.zip)) p.zip = "Type the postal code, like K1A 0B1.";
  } else {
    if (!(US_STATES as readonly string[]).includes(a.state)) p.state = "Pick the state.";
    if (!/^\d{5}(-?\d{4})?$/.test(a.zip)) p.zip = "Type a 5-digit ZIP code.";
  }
  return p;
}

/** The note EKON writes for the client: plain text, a few lines at most. */
export const cleanNote = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1000);

export const cleanCrmName = (v: unknown) => {
  const s = oneLine(v, 80);
  return !s || /[{}<>]/.test(s) ? "" : s;
};

export const isStatus = (v: unknown): v is Status => (STATUSES as readonly unknown[]).includes(v);

/** Days since it was sent to EKON (or last changed), for EKON's list. */
export const daysSince = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(iso)) / 86400000));
