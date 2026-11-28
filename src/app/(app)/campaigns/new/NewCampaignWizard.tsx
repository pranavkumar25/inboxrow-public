"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import {
  ArrowUpTrayIcon,
  PlusIcon,
  TrashIcon,
  CheckIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  RocketLaunchIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  EnvelopeIcon,
  ArrowUturnRightIcon,
  StarIcon,
} from "@heroicons/react/24/outline";
import { RichTextEditor } from "@/components/RichTextEditor";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  SegmentedControl,
  Select,
  Textarea,
  cn,
} from "@/components/ui";

type Role =
  | "ignore"
  | "email"
  | "firstName"
  | "lastName"
  | "company"
  | "jobTitle"
  | "custom";
type Condition = "NO_REPLY" | "NO_OPEN" | "ALWAYS";
type ComposeMode = "single" | "perRecipient";
type Followup = {
  delayDays: number;
  condition: Condition;
  subject: string;
  bodyHtml: string;
  // Per-recipient mode: pull this follow-up's body from a CSV column instead of
  // typing one shared body. "" = use the typed bodyHtml above.
  bodyColumn: string;
};

const STEPS = ["Details", "Contacts", "Compose", "Follow-ups", "Review"];

function guessRole(header: string): Role {
  const h = header.toLowerCase();
  // Per-recipient sequence columns (email_1_subject, email_1_body, …) are wired
  // up in the Compose step — they're not contact attributes, so leave them out
  // of the mapping. This must come before the email check, since "email_1_body"
  // also matches /e-?mail/.
  if (looksLikeSubject(header) || looksLikeBody(header)) return "ignore";
  if (/e-?mail/.test(h)) return "email";
  if (/first.?name|fname|given/.test(h)) return "firstName";
  if (/last.?name|lname|surname/.test(h)) return "lastName";
  if (/company|organi[sz]ation|\borg\b|account/.test(h)) return "company";
  if (/job.?title|jobtitle|\btitle\b|position|designation/.test(h)) return "jobTitle";
  return "custom";
}

// The contact attributes we persist, plus the Ignore / Custom escape hatches.
// Email + First/Last/Company/Job title are the fields we store per contact.
const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "ignore", label: "Don't import" },
  { value: "email", label: "Email" },
  { value: "firstName", label: "First name" },
  { value: "lastName", label: "Last name" },
  { value: "company", label: "Company" },
  { value: "jobTitle", label: "Job title" },
  { value: "custom", label: "Custom field" },
];

// Flatten one CSV cell to a short, tag-free string for the preview grid.
const cellPreview = (v: string | undefined) =>
  (v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// How many CSV rows to show in the upload preview.
const PREVIEW_ROWS = 5;

// Mirrors the server's `z.string().email()` closely enough to catch the rows it
// would reject (blank locals, missing @, no dot in the domain, stray spaces).
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

// Vercel rejects a request body over 4.5 MB with FUNCTION_PAYLOAD_TOO_LARGE.
// In per-recipient mode every contact carries its own rendered HTML, so a real
// list blows past that in one payload — upload in batches well under the cap.
const BATCH_BYTES = 1_500_000;

/**
 * Split contacts into batches whose serialized size stays under BATCH_BYTES.
 * Chunking by byte weight rather than a fixed count is what makes this hold for
 * both a 5 KB plain list and one with a long HTML body per recipient. A single
 * contact heavier than the budget still gets its own batch — better to let the
 * server reject that one row than to silently drop it here.
 */
function batchBySize(
  contacts: Array<Record<string, unknown>>,
): Array<Array<Record<string, unknown>>> {
  const batches: Array<Array<Record<string, unknown>>> = [];
  let current: Array<Record<string, unknown>> = [];
  let bytes = 0;
  for (const c of contacts) {
    const size = JSON.stringify(c).length;
    if (current.length > 0 && bytes + size > BATCH_BYTES) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(c);
    bytes += size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

// ── Per-recipient column detection + merge rendering ───────────────────────
// A header looks like a subject / body column when it (loosely) says so. Body
// detection is limited to "body" so LinkedIn *_message columns aren't mistaken
// for the email body.
const looksLikeSubject = (h: string) => /subject/i.test(h);
const looksLikeBody = (h: string) => /body/i.test(h);

// Trailing number in a header, so email_1_body sorts before email_2_body (0 if none).
const seqIndex = (h: string) => {
  const m = h.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
};

// Normalize a key so {{first_name}}, {{firstName}} and {{First Name}} all match.
const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const ROLE_ALIASES: Record<
  "email" | "firstName" | "lastName" | "company" | "jobTitle",
  string[]
> = {
  email: ["email", "emailaddress"],
  firstName: ["firstname", "first", "fname", "givenname"],
  lastName: ["lastname", "last", "lname", "surname"],
  company: ["company", "companyname", "organization", "organisation", "account"],
  jobTitle: ["jobtitle", "title", "position"],
};

/**
 * Build a normalized {{token}} → value lookup for one CSV row. Every raw header
 * is addressable, and the mapped role columns also answer to their common
 * aliases so a body that says {{first_name}} resolves a `firstName` column.
 */
function rowLookup(
  row: Record<string, string>,
  headers: string[],
  mapping: Record<string, Role>,
): Record<string, string> {
  const lut: Record<string, string> = {};
  for (const h of headers) {
    const v = (row[h] ?? "").toString();
    if (v) lut[normKey(h)] = v;
  }
  for (const h of headers) {
    const role = mapping[h];
    if (!role || role === "ignore" || role === "custom") continue;
    const v = (row[h] ?? "").toString();
    if (!v) continue;
    for (const a of ROLE_ALIASES[role]) lut[a] = v;
  }
  return lut;
}

/** Fill {{tokens}} in a per-row template from its normalized lookup. */
function renderRow(template: string, lut: Record<string, string>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
    const v = lut[normKey(key)];
    return v != null ? v : "";
  });
}

// ── Timezone + send-window scheduling ──────────────────────────────────────
const FALLBACK_TZ = [
  "UTC", "America/New_York", "America/Chicago", "America/Denver",
  "America/Los_Angeles", "America/Sao_Paulo", "Europe/London", "Europe/Berlin",
  "Europe/Paris", "Europe/Moscow", "Asia/Dubai", "Asia/Kolkata",
  "Asia/Singapore", "Asia/Hong_Kong", "Asia/Tokyo", "Australia/Sydney",
  "Pacific/Auckland",
];

// All IANA timezones when the runtime supports it, else a curated shortlist.
// Always includes the passed-in current value so the <select> can show it.
function listTimezones(current: string): string[] {
  let zones: string[] = FALLBACK_TZ;
  try {
    const sv = (Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    }).supportedValuesOf;
    if (typeof sv === "function") {
      const all = sv("timeZone");
      if (all && all.length) zones = all;
    }
  } catch {
    /* keep the curated fallback */
  }
  return zones.includes(current) ? zones : [current, ...zones];
}

// "9:00 AM", "5:00 PM", "12:00 AM" (midnight, incl. the hour-24 window end).
function hourLabel(h: number): string {
  if (h % 24 === 0) return "12:00 AM";
  if (h === 12) return "12:00 PM";
  const m = h % 12 || 12;
  return `${m}:00 ${h < 12 ? "AM" : "PM"}`;
}

export function NewCampaignWizard({
  initial,
  initialContacts,
}: {
  initial?: { name?: string; subject?: string; bodyHtml?: string };
  // Pre-loaded recipients (e.g. from a segment) shaped like a parsed CSV, so
  // they flow through the same mapping / preview / compose pipeline as an upload.
  initialContacts?: {
    source: string;
    headers: string[];
    rows: Record<string, string>[];
  };
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<
    "idle" | "creating" | "uploading" | "provisioning"
  >("idle");
  // Fraction of contact batches uploaded, for the submit button's label.
  const [uploaded, setUploaded] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Step 0 — details
  const [name, setName] = useState(initial?.name ?? "");
  const [fromName, setFromName] = useState("");
  const [fromAlias, setFromAlias] = useState("");
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  );
  const [sendWindowStart, setSendWindowStart] = useState(9);
  const [sendWindowEnd, setSendWindowEnd] = useState(17);
  const [dailyCap, setDailyCap] = useState(500);

  // Step 1 — contacts. Seed from a segment when present; an upload replaces it.
  const [fileName, setFileName] = useState(initialContacts?.source ?? "");
  const [csvHeaders, setCsvHeaders] = useState<string[]>(
    initialContacts?.headers ?? [],
  );
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>(
    initialContacts?.rows ?? [],
  );
  const [mapping, setMapping] = useState<Record<string, Role>>(
    initialContacts
      ? Object.fromEntries(initialContacts.headers.map((h) => [h, guessRole(h)]))
      : {},
  );

  // Step 2 — compose
  const [composeMode, setComposeMode] = useState<ComposeMode>("single");
  const [subject, setSubject] = useState(initial?.subject ?? "");
  const [bodyHtml, setBodyHtml] = useState(initial?.bodyHtml ?? "");
  // Per-recipient mode: which CSV column holds each contact's subject / HTML body.
  const [subjectColumn, setSubjectColumn] = useState("");
  const [bodyColumn, setBodyColumn] = useState("");

  // Step 3 — follow-ups
  const [followups, setFollowups] = useState<Followup[]>([]);

  const mergeFields = useMemo(() => {
    const fields = new Set<string>();
    for (const h of csvHeaders) {
      const role = mapping[h];
      if (!role || role === "ignore") continue;
      fields.add(role === "custom" ? h : role);
    }
    return Array.from(fields);
  }, [csvHeaders, mapping]);

  const emailMapped = csvHeaders.some((h) => mapping[h] === "email");

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const headers = res.meta.fields ?? [];
        const m: Record<string, Role> = {};
        for (const h of headers) m[h] = guessRole(h);
        setCsvHeaders(headers);
        setCsvRows(res.data);
        setMapping(m);

        // Detect a per-recipient email sequence (e.g. email_1_subject,
        // email_1_body, email_2_body …). The first body becomes the initial
        // email; any later body columns are pre-loaded as threaded follow-ups.
        const subjectCols = headers.filter(looksLikeSubject);
        const bodyCols = headers
          .filter(looksLikeBody)
          .sort((a, b) => seqIndex(a) - seqIndex(b));
        const initBody = bodyCols[0] ?? "";
        const initSubject =
          subjectCols.find((s) => seqIndex(s) === seqIndex(initBody)) ??
          subjectCols[0] ??
          "";

        setSubjectColumn(initSubject);
        setBodyColumn(initBody);
        setFollowups(
          bodyCols.slice(1).map((bc) => ({
            delayDays: 3,
            condition: "NO_REPLY" as Condition,
            subject: "",
            bodyHtml: "",
            bodyColumn: bc,
          })),
        );
        setComposeMode(initSubject && initBody ? "perRecipient" : "single");
      },
    });
  }

  /**
   * Build the contact payload from the mapped CSV.
   *
   * Rows whose email cell isn't a real address are collected into `invalid`
   * rather than shipped: the server validates every contact and rejects the
   * WHOLE campaign on one bad address, so a single "n/a" or "John Doe" cell
   * would otherwise block creation with nothing pointing at the offending row.
   */
  function buildContacts() {
    const out: Array<Record<string, unknown>> = [];
    const invalid: string[] = [];
    for (const row of csvRows) {
      const c: Record<string, unknown> = {};
      const fields: Record<string, string> = {};
      for (const h of csvHeaders) {
        const role = mapping[h];
        const val = (row[h] ?? "").toString().trim();
        if (!val || !role || role === "ignore") continue;
        if (role === "custom") fields[h] = val;
        // No dedicated jobTitle column on Contact — persist it in the fields
        // blob under a stable key (the audience sync keeps it as an attribute).
        else if (role === "jobTitle") fields.jobTitle = val;
        else c[role] = val;
      }
      // Per-recipient mode: render each contact's own subject + body (and any
      // per-recipient follow-up bodies) now, so they ship as ready-to-send HTML
      // in fields.__subject / __body / __stepNBody. The campaign template just
      // points at those tokens; the sending engine substitutes them verbatim.
      if (composeMode === "perRecipient" && c.email) {
        const lut = rowLookup(row, csvHeaders, mapping);
        if (subjectColumn) fields.__subject = renderRow(row[subjectColumn] ?? "", lut);
        if (bodyColumn) fields.__body = renderRow(row[bodyColumn] ?? "", lut);
        followups.forEach((f, i) => {
          if (f.bodyColumn) {
            fields[`__step${i + 1}Body`] = renderRow(row[f.bodyColumn] ?? "", lut);
          }
        });
      }
      if (!c.email) continue;
      if (!isEmail(String(c.email))) {
        invalid.push(String(c.email));
        continue;
      }
      if (Object.keys(fields).length) c.fields = fields;
      out.push(c);
    }
    return { contacts: out, invalid };
  }

  const { contactCount, invalidEmails } = useMemo(() => {
    if (!emailMapped) return { contactCount: 0, invalidEmails: [] as string[] };
    const { contacts, invalid } = buildContacts();
    return { contactCount: contacts.length, invalidEmails: invalid };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [csvRows, mapping, emailMapped, composeMode, subjectColumn, bodyColumn, followups]);

  // First contact with an email — the sample used for live per-recipient previews.
  const firstContact = useMemo(() => {
    if (csvRows.length === 0) return null;
    const emailHeader = csvHeaders.find((h) => mapping[h] === "email") ?? "";
    const row = csvRows.find((r) => (r[emailHeader] ?? "").trim());
    return row ? { row, lut: rowLookup(row, csvHeaders, mapping) } : null;
  }, [csvRows, csvHeaders, mapping]);

  // Render one CSV column's template for that first contact (initial + follow-ups).
  const renderColumn = (column: string) =>
    firstContact && column ? renderRow(firstContact.row[column] ?? "", firstContact.lut) : "";

  const preview = useMemo(() => {
    if (composeMode !== "perRecipient" || !firstContact) return null;
    return {
      subject: subjectColumn ? renderRow(firstContact.row[subjectColumn] ?? "", firstContact.lut) : "",
      body: bodyColumn ? renderRow(firstContact.row[bodyColumn] ?? "", firstContact.lut) : "",
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeMode, firstContact, subjectColumn, bodyColumn]);

  // What the Compose step's inbox preview shows. Single mode renders the typed
  // template against the first contact (raw {{tokens}} when none uploaded yet);
  // per-recipient mode shows that contact's own subject + body columns.
  const inboxPreview = useMemo(() => {
    if (composeMode === "perRecipient") {
      return preview ?? { subject: "", body: "" };
    }
    if (firstContact) {
      return {
        subject: renderRow(subject, firstContact.lut),
        body: renderRow(bodyHtml, firstContact.lut),
      };
    }
    return { subject, body: bodyHtml };
  }, [composeMode, preview, firstContact, subject, bodyHtml]);

  const timezones = useMemo(() => listTimezones(timezone), [timezone]);

  const composeReady =
    composeMode === "single"
      ? subject.trim() !== "" && bodyHtml.trim() !== ""
      : subjectColumn !== "" && bodyColumn !== "";

  // An empty window (end <= start) would make the engine never send — block it.
  const windowValid = sendWindowEnd > sendWindowStart;

  const canNext =
    (step === 0 && name.trim().length > 0) ||
    (step === 1 && emailMapped && contactCount > 0) ||
    (step === 2 && composeReady) ||
    (step === 3 && windowValid) ||
    step === 4;

  const submitting = phase !== "idle";

  async function submit() {
    setError(null);
    setUploaded(0);
    setPhase("creating");
    const perRecipient = composeMode === "perRecipient";
    const payload = {
      name,
      fromName: fromName || null,
      fromAlias: fromAlias || null,
      timezone,
      sendWindowStart,
      sendWindowEnd,
      // Clearing the number input leaves NaN in state, which JSON.stringify
      // writes as null and the server rejects — fall back to the default.
      dailyCap: Number.isFinite(dailyCap) ? dailyCap : 500,
      // In per-recipient mode the campaign template just points at the merge
      // tokens we rendered per contact; the engine substitutes them verbatim.
      subject: perRecipient ? "{{__subject}}" : subject,
      bodyHtml: perRecipient ? "{{__body}}" : bodyHtml,
      steps: followups.map((f, i) => ({
        delayDays: Number.isFinite(f.delayDays) ? f.delayDays : 0,
        condition: f.condition,
        subject: f.subject || null,
        bodyHtml:
          perRecipient && f.bodyColumn
            ? `{{__step${i + 1}Body}}`
            : f.bodyHtml || null,
      })),
      // Contacts are uploaded separately, in batches — see below.
      contacts: [],
    };
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        // Never swallow the reason. A non-JSON body (Vercel 504 timeout page,
        // 413 payload-too-large, an HTML 500) used to fall through to a
        // "check required fields" message that had nothing to do with the
        // actual failure — always show the status and whatever the body said.
        const raw = await res.text().catch(() => "");
        let detail = raw.slice(0, 300);
        try {
          const b = JSON.parse(raw);
          if (typeof b.error === "string") detail = b.error;
        } catch {
          // non-JSON body — keep the raw excerpt
        }
        setError(
          `Failed to create campaign (HTTP ${res.status})` +
            (detail ? `: ${detail}` : "."),
        );
        setPhase("idle");
        return;
      }
      const c = await res.json();

      // Upload the audience in size-bounded batches. One payload with a
      // rendered HTML body per recipient exceeds Vercel's 4.5 MB request cap
      // and comes back as FUNCTION_PAYLOAD_TOO_LARGE. Sequential (not parallel)
      // so a large import can't open dozens of concurrent writes.
      const batches = batchBySize(buildContacts().contacts);
      setPhase("uploading");
      for (let i = 0; i < batches.length; i++) {
        setUploaded(i / batches.length);
        const r = await fetch(`/api/campaigns/${c.id}/contacts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contacts: batches[i] }),
        });
        if (!r.ok) {
          const raw = await r.text().catch(() => "");
          let detail = raw.slice(0, 300);
          try {
            const b = JSON.parse(raw);
            if (typeof b.error === "string") detail = b.error;
          } catch {
            // non-JSON body — keep the raw excerpt
          }
          // The campaign exists as a DRAFT with the contacts that did land, so
          // send the user to it rather than stranding them in the wizard.
          setError(
            `Uploaded ${i} of ${batches.length} contact batches, then failed ` +
              `(HTTP ${r.status})${detail ? `: ${detail}` : ""}. ` +
              `The campaign was saved as a draft — open it to retry.`,
          );
          setPhase("idle");
          return;
        }
      }
      setUploaded(1);

      // Auto-provision so the user doesn't need a separate click. Best-effort:
      // if it fails (e.g. Apps Script API not yet enabled), the detail page
      // surfaces a Provision button to retry.
      setPhase("provisioning");
      try {
        await fetch(`/api/campaigns/${c.id}/provision`, { method: "POST" });
      } catch {
        /* detail page handles the un-provisioned state */
      }
      router.push(`/campaigns/${c.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create campaign.");
      setPhase("idle");
    }
  }

  const isComposeSplit = step === 2;

  return (
    <div className="space-y-6">
      {/* Stepper — visited steps are clickable, so backtracking is one click. */}
      <ol className="flex items-center">
        {STEPS.map((s, i) => {
          const done = i < step;
          const active = i === step;
          return (
            <li key={s} className="flex flex-1 items-center last:flex-none">
              <button
                type="button"
                disabled={i > step || submitting}
                onClick={() => setStep(i)}
                className={cn(
                  "flex items-center gap-2 rounded-lg py-1 pr-1 transition-opacity",
                  i > step && "cursor-default",
                  done && "hover:opacity-75",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-all",
                    active && "bg-accent-700 text-white ",
                    done && "bg-accent-700 text-white",
                    !active &&
                      !done &&
                      "border border-line bg-surface text-faint",
                  )}
                >
                  {done ? (
                    <CheckIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  className={cn(
                    "hidden text-body font-medium sm:inline",
                    active ? "text-ink" : "text-faint",
                  )}
                >
                  {s}
                </span>
              </button>
              {i < STEPS.length - 1 && (
                <span
                  className={cn(
                    "mx-2 h-px flex-1 transition-colors",
                    i < step ? "bg-accent-500" : "bg-line",
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>

      <div
        className={cn(
          isComposeSplit &&
            "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]",
        )}
      >
        <Card className="p-6">
          {step === 0 && (
            <div className="space-y-5">
              <Field label="Campaign name">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Q3 outreach"
                  autoFocus
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="From name">
                  <Input
                    value={fromName}
                    onChange={(e) => setFromName(e.target.value)}
                    placeholder="Alex from Acme"
                  />
                </Field>
                <Field label="Send-as alias" hint="Optional — a verified Gmail send-as address.">
                  <Input
                    value={fromAlias}
                    onChange={(e) => setFromAlias(e.target.value)}
                    placeholder="you@yourdomain.com"
                  />
                </Field>
              </div>
              <Field label="Timezone" hint="Controls the send schedule.">
                <Select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  {timezones.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz.replace(/_/g, " ")}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-3 gap-4">
                <Field label="Send from">
                  <Select
                    value={sendWindowStart}
                    onChange={(e) => setSendWindowStart(Number(e.target.value))}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Send until">
                  <Select
                    value={sendWindowEnd}
                    onChange={(e) => setSendWindowEnd(Number(e.target.value))}
                  >
                    {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Daily cap">
                  <Input
                    type="number"
                    min={1}
                    className="tabular-nums"
                    value={dailyCap}
                    onChange={(e) => setDailyCap(Number(e.target.value))}
                  />
                </Field>
              </div>
              {!windowValid && (
                <p className="text-xs leading-relaxed text-red-500">
                  “Send until” must be later than “Send from” — otherwise the
                  window is empty and the campaign would never send.
                </p>
              )}
              <div className="space-y-2 rounded-xl border border-line bg-canvas/60 p-4">
                <p className="text-xs leading-relaxed text-muted">
                  The engine only sends between these hours in the selected
                  timezone — e.g. {hourLabel(sendWindowStart)}–
                  {hourLabel(sendWindowEnd)} {timezone.replace(/_/g, " ")}.
                </p>
                <p className="text-xs leading-relaxed text-faint">
                  Workspace sends ~1,500/day via Apps Script — the script also
                  stops automatically when your Gmail quota is exhausted. Open
                  &amp; click tracking is on so analytics update; it adds a
                  pixel + link redirects that can affect inbox placement, so
                  disable it per campaign in the Sheet Config tab if
                  deliverability matters more.
                </p>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <label
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-canvas/60 px-6 py-10 text-center transition-colors hover:border-accent-500/50 hover:bg-accent-soft/60",
                )}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft text-accent-600">
                  <ArrowUpTrayIcon className="h-5 w-5" strokeWidth={1.5} />
                </span>
                <span className="text-sm font-medium text-ink">
                  {fileName || "Upload contacts (CSV)"}
                </span>
                <span className="text-xs text-faint">
                  An email column is required
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={onFile}
                  className="hidden"
                />
              </label>

              <p className="text-xs text-faint">
                To send a different subject &amp; body to each person, include
                per-recipient columns (e.g.{" "}
                <code className="font-mono">email_1_subject</code>,{" "}
                <code className="font-mono">email_1_body</code>) and pick them
                in the Compose step.{" "}
                <a
                  href="/samples/per-recipient-template.csv"
                  download
                  className="font-medium text-accent-600 hover:underline"
                >
                  Download sample CSV
                </a>
              </p>

              {csvHeaders.length > 0 && (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="text-sm text-muted tabular-nums">
                      Showing {Math.min(csvRows.length, PREVIEW_ROWS)} of{" "}
                      {csvRows.length} rows
                    </p>
                    <p className="text-xs text-faint">
                      Match each column to a contact field. We store Email,
                      First name, Last name, Company &amp; Job title.
                    </p>
                  </div>

                  {/* Spreadsheet-style preview: every column header carries its own
                      field mapping, with a few sample rows underneath so you can
                      see the data you're mapping. Per-recipient sequence columns
                      (email_1_subject, email_1_body …) are flagged "Compose" — they
                      feed the Compose step rather than the contact record. */}
                  <div className="overflow-x-auto rounded-xl border border-line">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-line bg-canvas/60 align-top">
                          {csvHeaders.map((h) => {
                            const isSeq = looksLikeSubject(h) || looksLikeBody(h);
                            return (
                              <th
                                key={h}
                                className="min-w-[168px] px-3 py-2.5 font-normal"
                              >
                                <div className="flex flex-col gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className="truncate font-mono text-[12px] text-faint"
                                      title={h}
                                    >
                                      {h}
                                    </span>
                                    {isSeq && (
                                      <Badge tone="info" className="shrink-0">
                                        Compose
                                      </Badge>
                                    )}
                                  </div>
                                  <select
                                    className="w-full rounded-md border border-line bg-surface px-2 py-1 text-body text-ink focus:border-accent-500 focus:outline-none"
                                    value={mapping[h] ?? "ignore"}
                                    onChange={(e) =>
                                      setMapping((m) => ({
                                        ...m,
                                        [h]: e.target.value as Role,
                                      }))
                                    }
                                  >
                                    {ROLE_OPTIONS.map((o) => (
                                      <option key={o.value} value={o.value}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {csvRows.slice(0, PREVIEW_ROWS).map((row, i) => (
                          <tr
                            key={i}
                            className="border-b border-line/60 last:border-0"
                          >
                            {csvHeaders.map((h) => {
                              const text = cellPreview(row[h]);
                              return (
                                <td
                                  key={h}
                                  className="max-w-[240px] truncate px-3 py-2 text-body text-muted"
                                  title={text}
                                >
                                  {text || <span className="text-faint">—</span>}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {!emailMapped ? (
                    <p className="flex items-center gap-1.5 text-sm text-warning-text">
                      <ExclamationTriangleIcon className="h-4 w-4" strokeWidth={1.5} />
                      Map one column to <strong>Email</strong> to continue.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1.5 text-sm text-muted">
                        <CheckIcon
                          className="h-4 w-4 text-accent-600"
                          strokeWidth={1.5}
                        />
                        <span className="tabular-nums">{contactCount}</span> valid
                        contacts (deduplicated by email on save).
                      </p>
                      {invalidEmails.length > 0 && (
                        <p className="flex items-start gap-1.5 text-sm text-warning-text">
                          <ExclamationTriangleIcon
                            className="mt-0.5 h-4 w-4 shrink-0"
                            strokeWidth={1.5}
                          />
                          <span>
                            <span className="tabular-nums">
                              {invalidEmails.length}
                            </span>{" "}
                            row{invalidEmails.length === 1 ? "" : "s"} skipped —
                            not a valid email address:{" "}
                            {invalidEmails.slice(0, 3).join(", ")}
                            {invalidEmails.length > 3 &&
                              ` +${invalidEmails.length - 3} more`}
                            . Fix the Email column mapping or the CSV to include
                            them.
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              {/* Mode toggle: one shared email vs. per-recipient columns. */}
              <SegmentedControl
                value={composeMode}
                onChange={(m) => setComposeMode(m)}
                options={[
                  { value: "single", label: "Write one email" },
                  { value: "perRecipient", label: "Personalize from CSV" },
                ]}
              />

              {composeMode === "single" ? (
                <>
                  <Field
                    label="Subject"
                    hint={
                      mergeFields.length > 0
                        ? `Tags: ${mergeFields.map((f) => `{{${f}}}`).join(", ")}`
                        : "Upload contacts first to detect merge fields."
                    }
                  >
                    <Input
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Quick question, {{firstName}}"
                    />
                  </Field>
                  <Field label="Body">
                    <RichTextEditor
                      value={bodyHtml}
                      onChange={setBodyHtml}
                      mergeFields={mergeFields}
                      placeholder="Hi {{firstName}}, I noticed {{company}} ..."
                    />
                  </Field>
                </>
              ) : csvHeaders.length === 0 ? (
                <p className="flex items-center gap-1.5 text-sm text-warning-text">
                  <ExclamationTriangleIcon className="h-4 w-4" strokeWidth={1.5} />
                  Upload a CSV in the Contacts step to pick subject &amp; body
                  columns.
                </p>
              ) : (
                <>
                  <p className="text-sm text-muted">
                    Each recipient gets the subject and body from their own
                    row. HTML tags in the body (
                    <code className="font-mono text-[12px]">&lt;p&gt;</code>,{" "}
                    <code className="font-mono text-[12px]">&lt;br&gt;</code>,{" "}
                    <code className="font-mono text-[12px]">&lt;a&gt;</code>)
                    render as formatting, and tokens like{" "}
                    <code className="font-mono text-[12px]">
                      {"{{first_name}}"}
                    </code>{" "}
                    are filled from each row.
                  </p>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Subject column">
                      <Select
                        value={subjectColumn}
                        onChange={(e) => setSubjectColumn(e.target.value)}
                      >
                        <option value="">Select a column…</option>
                        {csvHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Body column (HTML)">
                      <Select
                        value={bodyColumn}
                        onChange={(e) => setBodyColumn(e.target.value)}
                      >
                        <option value="">Select a column…</option>
                        {csvHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                </>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <p className="text-sm text-muted">
                Follow-ups reply within the same thread and are skipped
                automatically for contacts who already replied.
              </p>
              <ol>
                <li className="relative flex gap-3 pb-5">
                  <span
                    className="absolute left-[13px] top-8 h-[calc(100%-24px)] w-px bg-line"
                    aria-hidden
                  />
                  <span className="z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-700 ring-1 ring-inset ring-accent-500/20">
                    <EnvelopeIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </span>
                  <div className="min-w-0 flex-1 pt-1">
                    <div className="eyebrow">
                      Day 0 · everyone
                    </div>
                    <div className="mt-0.5 truncate text-sm font-medium text-ink">
                      {composeMode === "perRecipient"
                        ? subjectColumn
                          ? `Per recipient · ${subjectColumn}`
                          : "Initial email"
                        : subject || "Initial email"}
                    </div>
                  </div>
                </li>

                {followups.map((f, i) => (
                  <li key={i} className="relative flex gap-3 pb-5 last:pb-0">
                    {i < followups.length - 1 && (
                      <span
                        className="absolute left-[13px] top-8 h-[calc(100%-24px)] w-px bg-line"
                        aria-hidden
                      />
                    )}
                    <span className="z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-muted ring-1 ring-inset ring-line">
                      <ArrowUturnRightIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </span>
                    <div className="min-w-0 flex-1 space-y-3 rounded-xl border border-line bg-canvas/60 p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-ink">
                          Follow-up {i + 1}
                        </span>
                        <button
                          onClick={() =>
                            setFollowups((fs) => fs.filter((_, j) => j !== i))
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-faint transition-colors hover:text-signal-600"
                        >
                          <TrashIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Days after previous">
                          <Input
                            type="number"
                            min={0}
                            className="tabular-nums"
                            value={f.delayDays}
                            onChange={(e) =>
                              setFollowups((fs) =>
                                fs.map((x, j) =>
                                  j === i
                                    ? { ...x, delayDays: Number(e.target.value) }
                                    : x,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field label="Condition">
                          <Select
                            value={f.condition}
                            onChange={(e) =>
                              setFollowups((fs) =>
                                fs.map((x, j) =>
                                  j === i
                                    ? {
                                        ...x,
                                        condition: e.target.value as Condition,
                                      }
                                    : x,
                                ),
                              )
                            }
                          >
                            <option value="NO_REPLY">If no reply</option>
                            <option value="NO_OPEN">If not opened</option>
                            <option value="ALWAYS">Always</option>
                          </Select>
                        </Field>
                      </div>
                      <Field label="Subject override" hint="Leave blank to reply in the same thread.">
                        <Input
                          value={f.subject}
                          onChange={(e) =>
                            setFollowups((fs) =>
                              fs.map((x, j) =>
                                j === i ? { ...x, subject: e.target.value } : x,
                              ),
                            )
                          }
                        />
                      </Field>
                      {composeMode === "perRecipient" ? (
                        <div className="space-y-3">
                          <Field label="Body column (HTML, per recipient)">
                            <Select
                              value={f.bodyColumn}
                              onChange={(e) =>
                                setFollowups((fs) =>
                                  fs.map((x, j) =>
                                    j === i
                                      ? { ...x, bodyColumn: e.target.value }
                                      : x,
                                  ),
                                )
                              }
                            >
                              <option value="">Select a column…</option>
                              {csvHeaders.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          {f.bodyColumn && (
                            <div className="space-y-1.5 rounded-lg border border-line bg-surface p-3">
                              <p className="eyebrow">Preview · first contact</p>
                              {renderColumn(f.bodyColumn) ? (
                                <div
                                  className="prose-email max-h-48 overflow-auto text-ink"
                                  dangerouslySetInnerHTML={{
                                    __html: renderColumn(f.bodyColumn),
                                  }}
                                />
                              ) : (
                                <p className="text-sm text-faint">
                                  Empty for this contact.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <Field label="Body">
                          <Textarea
                            className="min-h-[120px] font-mono text-body"
                            value={f.bodyHtml}
                            onChange={(e) =>
                              setFollowups((fs) =>
                                fs.map((x, j) =>
                                  j === i
                                    ? { ...x, bodyHtml: e.target.value }
                                    : x,
                                ),
                              )
                            }
                            placeholder="Just bumping this up, {{firstName}}."
                          />
                        </Field>
                      )}
                    </div>
                  </li>
                ))}
              </ol>

              <Button
                variant="secondary"
                onClick={() =>
                  setFollowups((fs) => [
                    ...fs,
                    {
                      delayDays: 3,
                      condition: "NO_REPLY",
                      subject: "",
                      bodyHtml: "",
                      bodyColumn: "",
                    },
                  ])
                }
              >
                <PlusIcon className="h-4 w-4" strokeWidth={1.5} />
                Add follow-up
              </Button>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Ready to launch
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Creating also sets up sending automatically. Your first
                  campaign asks you to authorize Gmail once, from the campaign
                  page; later campaigns go live straight away.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-canvas/60 p-4">
                  <p className="eyebrow">Campaign</p>
                  <dl className="mt-2 space-y-2 text-sm">
                    <SummaryRow k="Name" v={name} />
                    <SummaryRow
                      k="From"
                      v={`${fromName || "(default)"} <${fromAlias || "primary address"}>`}
                    />
                    <SummaryRow k="Contacts" v={`${contactCount}`} />
                    <SummaryRow
                      k="Schedule"
                      v={`${hourLabel(sendWindowStart)}–${hourLabel(sendWindowEnd)} ${timezone.replace(/_/g, " ")}`}
                    />
                    <SummaryRow k="Daily cap" v={`${dailyCap}/day`} />
                  </dl>
                </div>
                <div className="rounded-xl border border-line bg-canvas/60 p-4">
                  <p className="eyebrow">Sequence</p>
                  <dl className="mt-2 space-y-2 text-sm">
                    {composeMode === "single" ? (
                      <SummaryRow k="Subject" v={subject} />
                    ) : (
                      <>
                        <SummaryRow k="Personalization" v="Per recipient (CSV)" />
                        <SummaryRow k="Subject column" v={subjectColumn} />
                        <SummaryRow k="Body column" v={bodyColumn} />
                      </>
                    )}
                    <SummaryRow
                      k="Steps"
                      v={`Initial + ${followups.length} follow-up${followups.length === 1 ? "" : "s"}`}
                    />
                    {followups.map((f, i) => (
                      <SummaryRow
                        key={i}
                        k={`Follow-up ${i + 1}`}
                        v={`+${f.delayDays}d · ${f.condition.replace("_", " ").toLowerCase()}`}
                      />
                    ))}
                  </dl>
                </div>
              </div>

              {error && (
                <p className="flex items-center gap-1.5 rounded-lg bg-signal-50 px-3 py-2.5 text-sm text-signal-700 ring-1 ring-inset ring-signal-500/20">
                  <ExclamationTriangleIcon
                    className="h-4 w-4 shrink-0"
                    strokeWidth={1.5}
                  />
                  {error}
                </p>
              )}
            </div>
          )}

          {/* Nav */}
          <div className="mt-6 flex items-center justify-between border-t border-line pt-5">
            <Button
              variant="ghost"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0 || submitting}
            >
              <ArrowLeftIcon className="h-4 w-4" strokeWidth={1.5} />
              Back
            </Button>
            <div className="flex items-center gap-4">
              <span className="hidden text-xs text-faint tabular-nums sm:inline">
                Step {step + 1} of {STEPS.length}
              </span>
              {step < STEPS.length - 1 ? (
                <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
                  Next
                  <ArrowRightIcon className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              ) : (
                <Button onClick={submit} disabled={submitting}>
                  {submitting ? (
                    <ArrowPathIcon
                      className="h-4 w-4 animate-spin"
                      strokeWidth={1.5}
                    />
                  ) : (
                    <RocketLaunchIcon className="h-4 w-4" strokeWidth={1.5} />
                  )}
                  {phase === "creating"
                    ? "Creating…"
                    : phase === "uploading"
                      ? `Uploading contacts… ${Math.round(uploaded * 100)}%`
                      : phase === "provisioning"
                        ? "Provisioning…"
                        : "Create & launch"}
                </Button>
              )}
            </div>
          </div>
        </Card>

        {/* Live inbox preview — how the email lands, as a real inbox row. */}
        {isComposeSplit && (
          <div className="sticky top-6 hidden xl:block">
            <InboxPreview
              fromName={fromName || "You"}
              subject={inboxPreview.subject}
              body={inboxPreview.body}
              sampleNote={
                firstContact
                  ? "Rendered for your first contact"
                  : "Upload contacts to fill merge tags"
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Inbox preview ─────────────────────────────────────────────────────
 * The compose step's mirror: the email as the row it will occupy in the
 * recipient's inbox — unread, starred, personal.
 */

function InboxPreview({
  fromName,
  subject,
  body,
  sampleNote,
}: {
  fromName: string;
  subject: string;
  body: string;
  sampleNote: string;
}) {
  const snippet = body
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const initials =
    fromName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "Y";
  const empty = !subject && !snippet;

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface ">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="eyebrow">How it lands</span>
        <span className="text-micro font-medium text-faint">{sampleNote}</span>
      </div>

      {empty ? (
        <p className="px-4 py-10 text-center text-sm text-faint">
          Start typing — your email appears here as an inbox row.
        </p>
      ) : (
        <>
          <div className="relative flex gap-3 bg-accent-50/60 px-4 py-3.5">
            <span
              className="absolute inset-y-0 left-0 w-[3px] bg-accent-600"
              aria-hidden
            />
            <span
              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent-600"
              aria-hidden
            />
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-100 text-xs font-semibold text-accent-700">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-semibold text-ink">
                  {fromName}
                </span>
                <span className="shrink-0 text-micro font-medium text-faint">
                  9:41 AM
                </span>
              </div>
              <div className="truncate text-sm font-medium text-ink">
                {subject || <span className="text-faint">(no subject)</span>}
              </div>
              <div className="truncate text-body text-muted">
                {snippet || <span className="text-faint">(empty body)</span>}
              </div>
            </div>
            <StarIcon
              className="mt-0.5 h-4 w-4 shrink-0 text-signal-500"
              fill="currentColor"
              strokeWidth={1.5}
            />
          </div>

          {body && (
            <div className="max-h-[380px] overflow-y-auto border-t border-line px-4 py-3">
              <div
                className="prose-email text-ink"
                dangerouslySetInnerHTML={{ __html: body }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SummaryRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-muted">{k}</dt>
      <dd className="truncate text-right font-medium text-ink" title={v}>
        {v}
      </dd>
    </div>
  );
}
