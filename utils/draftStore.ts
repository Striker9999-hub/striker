/**
 * Draft batches (M6 design §11). chrome.storage.local only.
 *
 *   draftBatch:<id>    one batch: its drafts, approval and queue result
 *   draftBatches       id → counts and dates (side panel, Drafts page)
 *   draftCurrent       the open batch (not yet queued), if any
 *   draftUseTemplate   company keys sent to the template although not
 *                      researched (D4)
 *
 * A draft stores a snapshot of the facts and profile items it used, so
 * review shows the evidence even if research is refreshed later. Each
 * write saves the batch and the index together (NFR08).
 */
import { storage } from "wxt/utils/storage";
import { openApp, ROUTES } from "./appNav";
import type { EmailFlag } from "./emailAssembly";
import { contactFields, type Route, type RoutedContact, type TemplateReason } from "./draftRouting";
import type { Contact } from "./contacts";
import type { FactKind, FactLabel } from "./researchSummary";
import { fixAllCaps } from "./nameCase";
import { fillTemplate, TEMPLATE_FIELD_LABELS, type ContactFields, type EmailTemplate, type ListField } from "./template";
import type { ReadyEmail } from "./contactRules";
import { NO_NAME_GREETING } from "./emailAssembly";


/** Opens the campaign's Review step in the Striker app (M9: drafts are reviewed there). */
export async function openDraftsPage(): Promise<void> {
  await openApp(ROUTES.current("review"));
}

export type DraftState = "pending" | "needs_template" | "drafted" | "failed" | "skipped" | "research_later" | "queued";

export const DRAFT_STATE_LABELS: Record<DraftState, string> = {
  pending: "Not drafted yet",
  needs_template: "Needs your template",
  drafted: "Drafted",
  failed: "Couldn't draft",
  skipped: "Skipped",
  research_later: "Research later",
  queued: "Queued",
};

export interface EvidenceFact {
  id: string;
  kind: FactKind;
  text: string;
  quote?: string;
  url?: string;
  publishedAt?: string;
  retrievedAt?: string;
  label: FactLabel;
  reason?: string;
  origin: "research" | "own";
}

export interface EvidenceItem {
  id: string;
  text: string;
}

export interface Connection {
  factId: string;
  profileIds: string[];
  why: string;
}

export interface AiDetails {
  connections: Connection[];
  match: { relevance: string; location: string; unknowns: string[] };
  /** Snapshots of what the draft could use. */
  facts: EvidenceFact[];
  profile: EvidenceItem[];
  /** Flags from the AI checks (unsupported terms, hiring claims, no connection), recomputed on edit. */
  flags: EmailFlag[];
  /** Unsupported terms the user accepted, flag by flag (D12). */
  accepted: string[];
  model: string;
  staleSince?: string;
}

export interface Draft {
  id: string;
  listId: string;
  contactId: string;
  email: string;
  fields: ContactFields;
  company: { key: string; name: string; domain: string | null };
  mode: "ai" | "template";
  templateReason?: TemplateReason;
  staleSince?: string;
  state: DraftState;
  subject: string;
  /** Greeting to closing; signature and opt-out are added when queued. */
  text: string;
  edited: boolean;
  personalLine?: string;
  /** A follow-up from a follow-up list (utils/followUps.ts): sent as a new email; when the first one went out. */
  followUp?: { firstSentAt: string };
  /** A warm weekend note (sender 1.14.0): queued with window "weekend"; when their last email went out. */
  weekendNote?: { lastSentAt: string };
  /** The About you fact the personal line was checked against ("Achievement: …"). */
  personalLineAbout?: string;
  /** Why the personal line was dropped after one rewrite (the email uses the template alone). */
  lineDropped?: string;
  /** A checked AI subject for this company (subjects per company, 9 Dec 2026); replaces the template's. */
  aiSubject?: string;
  /** Which of your subject templates this email uses when there's no AI subject (rotation). */
  subjectPick?: number;
  /** M9 U5: approved in review; the key of the subject and text approved (approvalKey), so any change undoes it. */
  approved?: string;
  /** Why it was skipped or couldn't be drafted. */
  note?: string;
  /** Skipped because the list has no value for this template field (Review asks for it inline). */
  missing?: ListField;
  /** The user chose "Use 'Hello,' instead" for this email: the template's greeting line becomes "Hello,". */
  hello?: true;
  /** From the imported file (template reason "ready"): this subject and body are used instead of your template. */
  ready?: ReadyEmail;
  /** The file had only a subject or only a body for this contact, so Striker wrote the email (Review says which). */
  readyMissing?: "subject" | "body";
  ai?: AiDetails;
}

export interface QueueOutcome {
  added: number;
  duplicates: string[];
  rejected: { id: string; reason: string; message?: string }[];
}

export interface DraftBatch {
  id: string;
  /** Sent with every queued email (the sender groups rows by campaign). */
  campaignId: string;
  createdAt: string;
  updatedAt: string;
  drafts: Draft[];
  approvedAt?: string;
  queuedAt?: string;
  queue?: QueueOutcome;
}

export interface BatchSummary {
  createdAt: string;
  updatedAt: string;
  total: number;
  counts: Partial<Record<DraftState, number>>;
  approvedAt?: string;
  queuedAt?: string;
}

const INDEX_KEY = "draftBatches";
const CURRENT_KEY = "draftCurrent";
const USE_TEMPLATE_KEY = "draftUseTemplate";
const batchKey = (id: string) => `draftBatch:${id}`;
export const DRAFT_STORAGE_KEYS = [INDEX_KEY, CURRENT_KEY, USE_TEMPLATE_KEY] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 20_000) => (typeof v === "string" ? v.slice(0, max) : "");
const STATES: readonly DraftState[] = ["pending", "needs_template", "drafted", "failed", "skipped", "research_later", "queued"];

function summary(b: DraftBatch): BatchSummary {
  const counts: Partial<Record<DraftState, number>> = {};
  for (const d of b.drafts) counts[d.state] = (counts[d.state] ?? 0) + 1;
  const s: BatchSummary = { createdAt: b.createdAt, updatedAt: b.updatedAt, total: b.drafts.length, counts };
  if (b.approvedAt) s.approvedAt = b.approvedAt;
  if (b.queuedAt) s.queuedAt = b.queuedAt;
  return s;
}

function restoreDraft(raw: unknown): Draft | null {
  if (!isRecord(raw) || !str(raw.id, 100) || !str(raw.email, 320) || !STATES.includes(raw.state as DraftState)) return null;
  if (raw.mode !== "ai" && raw.mode !== "template") return null;
  const company = isRecord(raw.company) ? raw.company : {};
  const fields = isRecord(raw.fields) ? raw.fields : {};
  const d: Draft = {
    id: str(raw.id, 100),
    listId: str(raw.listId, 100),
    contactId: str(raw.contactId, 100),
    email: str(raw.email, 320),
    fields: Object.fromEntries((["firstName", "lastName", "company", "title"] as const).filter((k) => str(fields[k], 200)).map((k) => [k, str(fields[k], 200)])),
    company: { key: str(company.key, 400), name: str(company.name, 200), domain: str(company.domain, 253) || null },
    mode: raw.mode,
    state: raw.state as DraftState,
    subject: str(raw.subject, 500),
    text: str(raw.text),
    edited: raw.edited === true,
  };
  if (typeof raw.templateReason === "string") d.templateReason = raw.templateReason as TemplateReason;
  if (str(raw.staleSince, 40)) d.staleSince = str(raw.staleSince, 40);
  if (str(raw.personalLine, 500)) d.personalLine = str(raw.personalLine, 500);
  if (str(raw.personalLineAbout, 400)) d.personalLineAbout = str(raw.personalLineAbout, 400);
  if (str(raw.lineDropped, 500)) d.lineDropped = str(raw.lineDropped, 500);
  if (str(raw.aiSubject, 200)) d.aiSubject = str(raw.aiSubject, 200);
  if (typeof raw.subjectPick === "number" && Number.isInteger(raw.subjectPick) && raw.subjectPick >= 0) d.subjectPick = raw.subjectPick;
  if (str(raw.approved, 20)) d.approved = str(raw.approved, 20);
  if (str(raw.note, 500)) d.note = str(raw.note, 500);
  if (["first_name", "last_name", "company", "job_title"].includes(raw.missing as string)) d.missing = raw.missing as ListField;
  if (raw.hello === true) d.hello = true;
  if (isRecord(raw.followUp) && str(raw.followUp.firstSentAt, 40)) d.followUp = { firstSentAt: str(raw.followUp.firstSentAt, 40) };
  if (isRecord(raw.weekendNote) && str(raw.weekendNote.lastSentAt, 40)) d.weekendNote = { lastSentAt: str(raw.weekendNote.lastSentAt, 40) };
  if (isRecord(raw.ready) && str(raw.ready.subject, 500) && str(raw.ready.body)) d.ready = {
      subject: str(raw.ready.subject, 500),
      body: str(raw.ready.body),
      ...(raw.ready.ownSignature === true ? { ownSignature: true as const } : {}),
      ...(str(raw.ready.unformatted) ? { unformatted: str(raw.ready.unformatted) } : {}),
    };
  if (raw.readyMissing === "subject" || raw.readyMissing === "body") d.readyMissing = raw.readyMissing;
  if (isRecord(raw.ai)) d.ai = raw.ai as unknown as AiDetails;
  return d;
}

export function restoreBatch(raw: unknown): DraftBatch | null {
  if (!isRecord(raw) || !str(raw.id, 100) || !Array.isArray(raw.drafts)) return null;
  const b: DraftBatch = {
    id: str(raw.id, 100),
    campaignId: str(raw.campaignId, 100) || str(raw.id, 100),
    createdAt: str(raw.createdAt, 40),
    updatedAt: str(raw.updatedAt, 40),
    drafts: raw.drafts.map(restoreDraft).filter((d): d is Draft => d !== null),
  };
  if (str(raw.approvedAt, 40)) b.approvedAt = str(raw.approvedAt, 40);
  if (str(raw.queuedAt, 40)) b.queuedAt = str(raw.queuedAt, 40);
  if (isRecord(raw.queue)) b.queue = raw.queue as unknown as QueueOutcome;
  return b;
}

export async function loadBatch(id: string): Promise<DraftBatch | null> {
  return restoreBatch((await browser.storage.local.get(batchKey(id)))[batchKey(id)]);
}

export async function loadBatchIndex(): Promise<Record<string, BatchSummary>> {
  const raw = (await browser.storage.local.get(INDEX_KEY))[INDEX_KEY];
  return isRecord(raw) ? (raw as Record<string, BatchSummary>) : {};
}

/** Saves a batch and its index entry in one write. */
export async function saveBatch(b: DraftBatch, now = new Date()): Promise<DraftBatch> {
  const saved: DraftBatch = { ...b, updatedAt: now.toISOString() };
  const index = await loadBatchIndex();
  await browser.storage.local.set({ [batchKey(b.id)]: saved, [INDEX_KEY]: { ...index, [b.id]: summary(saved) } });
  return saved;
}

export async function loadCurrentBatch(): Promise<DraftBatch | null> {
  const id = (await browser.storage.local.get(CURRENT_KEY))[CURRENT_KEY];
  if (typeof id !== "string") return null;
  const b = await loadBatch(id);
  return b && !b.queuedAt ? b : null;
}

export async function setCurrentBatch(id: string | null): Promise<void> {
  if (id) await browser.storage.local.set({ [CURRENT_KEY]: id });
  else await browser.storage.local.remove(CURRENT_KEY);
}

export async function deleteBatch(id: string): Promise<void> {
  const index = await loadBatchIndex();
  delete index[id];
  await browser.storage.local.remove(batchKey(id));
  await browser.storage.local.set({ [INDEX_KEY]: index });
  const current = (await browser.storage.local.get(CURRENT_KEY))[CURRENT_KEY];
  if (current === id) await setCurrentBatch(null);
}

/** Deletes every batch of one campaign (sender 1.6.0 delete). Returns how many. */
export async function deleteCampaignBatches(campaignId: string): Promise<number> {
  let count = 0;
  for (const id of Object.keys(await loadBatchIndex())) {
    const b = await loadBatch(id);
    if (id !== campaignId && b?.campaignId !== campaignId) continue;
    await deleteBatch(id);
    count++;
  }
  return count;
}

/** Contact ids in batches already queued in the Sheet: never drafted again. */
export async function queuedContactIds(): Promise<Set<string>> {
  return new Set((await queuedContactTimes()).keys());
}

/** Contact id → the latest time a batch with them was queued (for "Not now"). */
export async function queuedContactTimes(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [id, s] of Object.entries(await loadBatchIndex())) {
    if (!s.queuedAt) continue;
    const b = await loadBatch(id);
    for (const d of b?.drafts ?? []) if (d.state === "queued" && s.queuedAt > (out.get(d.contactId) ?? "")) out.set(d.contactId, s.queuedAt);
  }
  return out;
}

export async function loadUseTemplate(): Promise<Set<string>> {
  const raw = (await browser.storage.local.get(USE_TEMPLATE_KEY))[USE_TEMPLATE_KEY];
  return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : []);
}

/** D4: "Use template" for a company that isn't researched (or undo it). */
export async function setUseTemplate(companyKey: string, on: boolean): Promise<Set<string>> {
  const keys = await loadUseTemplate();
  if (on) keys.add(companyKey);
  else keys.delete(companyKey);
  await browser.storage.local.set({ [USE_TEMPLATE_KEY]: [...keys] });
  return keys;
}

/** "Use template for all N unresearched companies" (or its Undo): one write. */
export async function setUseTemplateMany(companyKeys: readonly string[], on: boolean): Promise<Set<string>> {
  const keys = await loadUseTemplate();
  for (const k of companyKeys) {
    if (on) keys.add(k);
    else keys.delete(k);
  }
  await browser.storage.local.set({ [USE_TEMPLATE_KEY]: [...keys] });
  return keys;
}

/** Setting, off by default: companies that aren't researched get the template without asking. */
export const templateUnresearchedItem = storage.defineItem<boolean>("local:alwaysTemplateUnresearched", { fallback: false });

/**
 * Setting, off by default (human-sounding drafts §1): write the whole email
 * with AI. Off means your template plus one checked AI personal line.
 */
export const fullAiDraftsItem = storage.defineItem<boolean>("local:fullAiDrafts", { fallback: false });

export async function loadFullAiDrafts(): Promise<boolean> {
  return (await fullAiDraftsItem.getValue()) === true;
}

export async function loadTemplateUnresearched(): Promise<boolean> {
  return (await templateUnresearchedItem.getValue()) === true;
}

const GREETING_FIELD = /\{first_name\}/;

/**
 * The template with its greeting (the first line that uses {first_name})
 * replaced by "Hello,", for one contact without a first name. Null when
 * the template has no such line.
 */
export function helloTemplate<T extends Pick<EmailTemplate, "body">>(t: T): T | null {
  const lines = t.body.split("\n");
  const i = lines.findIndex((l) => GREETING_FIELD.test(l));
  if (i < 0) return null;
  lines[i] = NO_NAME_GREETING;
  return { ...t, body: lines.join("\n") };
}

/** A template draft for one contact, or the reason it can't be made. */
export function templateDraft(base: Omit<Draft, "mode" | "state" | "subject" | "text" | "edited">, template: EmailTemplate | null, reason: TemplateReason): Draft {
  const { missing: _m, ...rest } = base;
  const d: Draft = { ...rest, mode: "template", templateReason: reason, state: "needs_template", subject: "", text: "", edited: false };
  // A ready-made email from the file stands in for your template (its {placeholders} still use your fallbacks).
  if (reason === "ready" && base.ready) template = { subject: base.ready.subject, subjects: [], body: base.ready.body, fallbacks: template?.fallbacks ?? {}, savedAt: "" };
  if (!template) return { ...d, note: "Save an email template on the Profile page first." };
  const subjects = templateSubjects(template);
  const picked = { ...template, subject: subjects[(base.subjectPick ?? 0) % subjects.length]! };
  const used = (base.hello && !base.fields.firstName && helloTemplate(picked)) || picked;
  const filled = fillTemplate(used, base.fields, base.personalLine ?? "");
  if (!filled.ok) {
    const label = TEMPLATE_FIELD_LABELS[filled.missing];
    const note =
      filled.missing === "first_name" && base.hello
        ? "Your template uses the first name outside the greeting too: type the first name."
        : `No ${label} in your list, and your template needs one.`;
    return { ...d, state: "skipped", missing: filled.missing, note };
  }
  const { note: _n, ...ok } = d;
  return { ...ok, state: "drafted", subject: base.aiSubject || filled.subject, text: filled.body };
}

/** Your main subject, then the others, used in turn so emails don't share one subject. */
export function templateSubjects(t: Pick<EmailTemplate, "subject" | "subjects">): string[] {
  return [t.subject, ...(t.subjects ?? [])].map((x) => x.trim()).filter(Boolean);
}

/** Review: the user typed the missing value for this email (bug fix 9 Dec 2026). */
export function fillMissing(d: Draft, template: EmailTemplate | null, field: ListField, value: string): Draft {
  const v = value.replace(/\s+/g, " ").trim();
  if (!v) return d;
  const key = ({ first_name: "firstName", last_name: "lastName", company: "company", job_title: "title" } as const)[field];
  const { hello: _h, ...base } = baseOf(d);
  return templateDraft({ ...base, fields: { ...d.fields, [key]: v } }, template, d.templateReason ?? "chosen");
}

/** Review: "Use 'Hello,' instead" for this email only. */
export function useHello(d: Draft, template: EmailTemplate | null): Draft {
  return templateDraft({ ...baseOf(d), hello: true }, template, d.templateReason ?? "chosen");
}

/** "Use 'Hello,' for all": the chosen drafts skipped for a missing first name, in one save. */
export async function useHelloMany(batchId: string, draftIds: readonly string[], template: EmailTemplate | null, now = new Date()): Promise<DraftBatch | null> {
  const b = await loadBatch(batchId);
  if (!b) return null;
  const ids = new Set(draftIds);
  return saveBatch({ ...b, drafts: b.drafts.map((d) => (ids.has(d.id) && d.state === "skipped" && d.missing === "first_name" ? useHello(d, template) : d)) }, now);
}

/**
 * After a re-import updated contacts (9 Dec 2026): the drafts in preparation
 * follow them to their new list, with the new names and company. Unedited
 * template drafts are filled again; an AI draft whose details changed loses
 * its approval and says to check it. Queued drafts never change.
 */
export function followContacts(b: DraftBatch, moved: readonly { from: { listId: string; contactId: string }; to: { listId: string; contactId: string }; contact: Pick<Contact, "firstName" | "lastName" | "fullName" | "company" | "title"> }[], template: EmailTemplate | null): DraftBatch {
  const byFrom = new Map(moved.map((m) => [`${m.from.listId}:${m.from.contactId}`, m]));
  let changed = false;
  const drafts = b.drafts.map((d) => {
    const m = byFrom.get(`${d.listId}:${d.contactId}`);
    if (!m || d.state === "queued") return d;
    changed = true;
    const fields = contactFields(m.contact);
    const moved: Draft = { ...d, listId: m.to.listId, contactId: m.to.contactId, fields };
    if (JSON.stringify(fields) === JSON.stringify(d.fields)) return moved;
    if (d.mode === "template" && !d.edited && d.state !== "research_later" && d.note !== SKIPPED_BY_YOU) return templateDraft(baseOf(moved), template, d.templateReason ?? "chosen");
    if (d.state !== "drafted") return moved;
    const { approved: _a, ...rest } = moved;
    return { ...rest, note: "The contact's details changed after this was written: check the name and company, or regenerate." };
  });
  return changed ? { ...b, drafts } : b;
}

/** A new batch from routed contacts (AI ones start pending; template ones are filled at once). */
export function newBatch(
  contacts: readonly (RoutedContact & { route: Exclude<Route, { kind: "left_out" }> })[],
  template: EmailTemplate | null,
  now = new Date(),
  /** Researched companies get the template plus one AI personal line instead of a full AI draft (the default; needs a template). */
  opts: { personalLines?: boolean } = {},
): DraftBatch {
  const id = crypto.randomUUID();
  // Subject rotation: each company starts one further along your subjects, and its next contact takes the next one,
  // so subjects with {company} never repeat across companies or within one (up to the number of subjects).
  const rotate = !!template && templateSubjects(template).length > 1;
  const companyIndex = new Map<string, number>();
  const seen = new Map<string, number>();
  const drafts = contacts.map((c): Draft => {
    if (!companyIndex.has(c.company.key)) companyIndex.set(c.company.key, companyIndex.size);
    const k = seen.get(c.company.key) ?? 0;
    seen.set(c.company.key, k + 1);
    const base = {
      id: crypto.randomUUID(),
      listId: c.listId,
      contactId: c.contactId,
      email: c.email,
      fields: c.fields,
      company: c.company,
      ...(rotate ? { subjectPick: companyIndex.get(c.company.key)! + k } : {}),
      ...(c.readyMissing ? { readyMissing: c.readyMissing } : {}),
      ...(c.followUp ? { followUp: c.followUp } : {}),
      ...(c.weekendNote ? { weekendNote: c.weekendNote } : {}),
    };
    if (c.ready && c.route.kind === "template" && c.route.reason === "ready") return templateDraft({ ...base, ready: c.ready }, template, "ready");
    // Thin research still has a checked fact, which is all one personal line needs.
    if (c.route.kind === "template" && !(opts.personalLines && template && c.route.reason === "thin")) return templateDraft(base, template, c.route.reason);
    if (opts.personalLines && template) return templateDraft(base, template, "personal");
    const d: Draft = { ...base, mode: "ai", state: "pending", subject: "", text: "", edited: false };
    if (c.route.kind === "ai" && c.route.staleSince) d.staleSince = c.route.staleSince;
    return d;
  });
  return { id, campaignId: id, createdAt: now.toISOString(), updatedAt: now.toISOString(), drafts };
}

/** Review: "Undo formatting": the ready-made body exactly as the file had it (one block), filled again; approval is undone. */
export function undoFormatting(d: Draft, template: EmailTemplate | null): Draft {
  if (!d.ready?.unformatted || d.edited || d.state === "queued") return d;
  const { unformatted, ...ready } = d.ready;
  return templateDraft({ ...baseOf(d), ready: { ...ready, body: unformatted } }, template, "ready");
}

/** Replaces one draft in a batch (by id) and saves. */
export async function updateBatchDraft(batchId: string, draftId: string, change: (d: Draft) => Draft, now = new Date()): Promise<DraftBatch | null> {
  const b = await loadBatch(batchId);
  if (!b) return null;
  return saveBatch({ ...b, drafts: b.drafts.map((d) => (d.id === draftId ? change(d) : d)) }, now);
}

// ---------------------------------------------------------------------------
// Review actions (M6 design §9), as pure changes to one draft

function baseOf(d: Draft) {
  const { mode: _m, state: _s, subject: _su, text: _t, edited: _e, ai: _a, note: _n, templateReason: _r, staleSince: _st, approved: _ap, missing: _mi, ...base } = d;
  return base;
}

const SKIPPED_BY_YOU = "Skipped by you.";

/** The user's edits; marked "Edited" and kept on regenerate unless confirmed. */
export function editDraft(d: Draft, subject: string, text: string): Draft {
  return { ...d, subject: subject.replace(/\s+/g, " ").trim(), text: text.replace(/\r\n?/g, "\n").trim(), edited: true };
}

/** D12: accept one unsupported term for this draft. */
export function acceptTerm(d: Draft, term: string): Draft {
  if (!d.ai) return d;
  return { ...d, ai: { ...d.ai, accepted: [...new Set([...d.ai.accepted, term])] } };
}

export function switchToTemplate(d: Draft, template: EmailTemplate | null): Draft {
  return templateDraft(baseOf(d), template, "chosen");
}

/** Fills a waiting or skipped template draft again (after the template changed). */
export function refillTemplate(d: Draft, template: EmailTemplate | null): Draft {
  return templateDraft(baseOf(d), template, d.templateReason ?? "chosen");
}

export function skipDraft(d: Draft): Draft {
  const { approved: _a, ...rest } = d;
  return { ...rest, state: "skipped", note: SKIPPED_BY_YOU };
}

/** FNV-1a of the subject and text: an approval holds only for the exact email approved (U5). */
export function approvalKey(d: Pick<Draft, "subject" | "text">): string {
  let h = 0x811c9dc5;
  const s = `${d.subject}\u0000${d.text}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const isApproved = (d: Draft) => d.state === "drafted" && d.approved === approvalKey(d);

export function approveDraft(d: Draft): Draft {
  return d.state === "drafted" ? { ...d, approved: approvalKey(d) } : d;
}

export function unapproveDraft(d: Draft): Draft {
  const { approved: _a, ...rest } = d;
  return rest;
}

/** "Approve all remaining" (U6): the given drafted emails, in one save. */
export async function approveMany(batchId: string, draftIds: readonly string[], now = new Date()): Promise<DraftBatch | null> {
  const b = await loadBatch(batchId);
  if (!b) return null;
  const ids = new Set(draftIds);
  return saveBatch({ ...b, drafts: b.drafts.map((d) => (ids.has(d.id) ? approveDraft(d) : d)) }, now);
}

/** "Retry research later": out of this batch; research the company again on the Research page. */
export function researchLater(d: Draft): Draft {
  return { ...d, state: "research_later", note: "Left for later: research this company again on the Research page, then draft it in a new batch." };
}

/** Bulk "Use template instead" for the chosen AI drafts, in one save. Queued and left-out drafts are untouched. */
export async function switchManyToTemplate(batchId: string, draftIds: readonly string[], template: EmailTemplate | null, now = new Date()): Promise<DraftBatch | null> {
  const b = await loadBatch(batchId);
  if (!b) return null;
  const ids = new Set(draftIds);
  const canSwitch = (d: Draft) => ids.has(d.id) && d.mode === "ai" && d.state !== "queued" && d.state !== "skipped" && d.state !== "research_later";
  return saveBatch({ ...b, drafts: b.drafts.map((d) => (canSwitch(d) ? switchToTemplate(d, template) : d)) }, now);
}

/** Back into the batch after Skip or Research later. */
export function includeAgain(d: Draft, template: EmailTemplate | null): Draft {
  if (d.mode === "template") return d.edited && d.text ? { ...d, state: "drafted", note: undefined } : refillTemplate(d, template);
  const back: Draft = { ...d, state: d.text ? "drafted" : "pending" };
  delete back.note;
  return back;
}

/** The signature added to this email: none when its ready-made body already ends with yours (import option). */
export function signatureFor(d: Pick<Draft, "ready">, signature: string): string {
  return d.ready?.ownSignature ? "" : fixAllCaps(signature);
}
