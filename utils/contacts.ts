/**
 * Contact lists in chrome.storage.local, this device only (M4 design §6).
 *
 *   contactLists          ContactList[]   (the index)
 *   contacts:<listId>     Contact[]       (one key per list)
 *   importMappings        { [headerSignature]: Mapping }
 *
 * Rejected rows and unmapped columns are never stored. Delete-all clears
 * everything (NFR14). A list and its index entry are written in one
 * storage.local.set call, so a failed write leaves the previous data intact.
 */
import { openApp, ROUTES } from "./appNav";
import { type Mapping, rememberable, restoreMapping } from "./columnMapping";
import { type InfoCode, type TimeZoneSource, type ValidContact, type WarningCode } from "./contactRules";
import { ianaZone } from "./timeZones";

const WARNINGS: readonly WarningCode[] = ["no_name", "no_company", "bad_website", "bad_profile_url", "shared_mailbox", "domain_mismatch", "formula_start", "location_unclear", "company_place"];
const TEXT_FIELDS = ["firstName", "lastName", "fullName", "company", "title", "website", "profileUrl", "location"] as const;
const ZONE_SOURCES: readonly TimeZoneSource[] = ["time_zone", "location", "country_main", "list_default", "chosen"];
const ISSUE_REASONS = ["several_zones", "ambiguous", "unrecognized", "invalid_time_zone", "remote"] as const;
const INFOS: readonly InfoCode[] = ["personal_address", "address_extracted"];

export type PriorStatus = "sent" | "queued" | "uncertain";

/** What the user's Sheet says about an address (from checkContacts, sender 1.3.0). */
export interface SheetInfo {
  excluded?: true;
  prior?: PriorStatus;
  /** ISO time of that Queue row (sentAt, else updatedAt). */
  at?: string;
  /** Sender 1.7.0: when "Not now" was marked (see utils/notNow.ts). */
  notNowAt?: string;
  /** Sender 1.7.0: the latest time anything was queued or sent to them (with notNowAt). */
  latestAt?: string;
}

export interface Contact extends ValidContact {
  id: string;
  /** Spreadsheet row in the imported file. */
  row: number;
  /** Chosen for campaigns. Never true while excluded. */
  selected: boolean;
  sheet?: SheetInfo;
}

/**
 * never: not checked yet; partial: some batches answered; done: every address
 * checked; unsupported: the sender is older than 1.3.0.
 */
export type SheetCheckState = "never" | "partial" | "done" | "unsupported";

export interface ContactList {
  id: string;
  name: string;
  fileName: string;
  importedAt: string;
  /** IANA zone for contacts whose own columns gave none (§3.2); absent = Sheet fallback. */
  defaultTimeZone?: string;
  counts: { imported: number; warned: number; rejected: number };
  sheetCheck: { state: SheetCheckState; checked: number; at?: string };
  /**
   * Left out of the campaign being prepared, with its contacts' ticks kept
   * for later. Absent = in. A contact is in a campaign only when ticked and
   * its list isn't left out (`inCampaign`).
   */
  leftOut?: true;
  /** The file had ready-made emails (Subject and Body columns): how many, and whether their bodies already end with your signature. */
  readyMade?: { count: number; ownSignature?: true };
  /** Imported as follow-ups to people already emailed (utils/followUps.ts): sent at least 2 business days (setting) after their first email. */
  followUp?: true;
  /** Imported as warm weekend notes (sender 1.14.0): sent only Sat/Sun 10:00–16:00 in the recipient's zone. */
  weekendNote?: true;
}

/** One entry per address (the first in list order): a person in two lists gets one email. */
export function oncePerAddress<T extends { contact: Pick<Contact, "email"> }>(xs: readonly T[]): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(x.contact.email) ? false : (seen.add(x.contact.email), true)));
}

/** The one rule for who is picked for campaigns: ticked, and the list isn't left out. */
export function inCampaign(x: { list: Pick<ContactList, "leftOut">; contact: Pick<Contact, "selected"> }): boolean {
  return x.contact.selected && !x.list.leftOut;
}

/** Raised when the browser refuses the write (storage full). */
export class StorageFullError extends Error {
  constructor() {
    super("Your browser's storage for Striker is full. Delete an old contact list and try again.");
    this.name = "StorageFullError";
  }
}


/** Opens Contacts in the Striker app (M9). */
export async function openContactsPage(): Promise<void> {
  await openApp(ROUTES.contacts);
}

const LISTS_KEY = "contactLists";
const MAPPINGS_KEY = "importMappings";
const contactsKey = (listId: string) => `contacts:${listId}`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";

async function write(items: Record<string, unknown>): Promise<void> {
  try {
    await browser.storage.local.set(items);
  } catch (e) {
    if (/quota/i.test(String((e as Error)?.message ?? e))) throw new StorageFullError();
    throw e;
  }
}

const SHEET_STATES: readonly SheetCheckState[] = ["never", "partial", "done", "unsupported"];

function parseList(v: unknown): ContactList | null {
  if (!isRecord(v) || !isString(v.id) || !isString(v.name) || !isString(v.importedAt)) return null;
  const counts = isRecord(v.counts) ? v.counts : {};
  const num = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 ? (x as number) : 0);
  const sc = isRecord(v.sheetCheck) ? v.sheetCheck : {};
  const state = SHEET_STATES.includes(sc.state as SheetCheckState) ? (sc.state as SheetCheckState) : "never";
  const defaultTimeZone = isString(v.defaultTimeZone) ? ianaZone(v.defaultTimeZone) : null;
  return {
    id: v.id,
    name: v.name,
    fileName: isString(v.fileName) ? v.fileName : "",
    importedAt: v.importedAt,
    ...(defaultTimeZone ? { defaultTimeZone } : {}),
    counts: { imported: num(counts.imported), warned: num(counts.warned), rejected: num(counts.rejected) },
    sheetCheck: isString(sc.at) ? { state, checked: num(sc.checked), at: sc.at } : { state, checked: num(sc.checked) },
    ...(v.leftOut === true ? { leftOut: true as const } : {}),
    ...(isRecord(v.readyMade) && num(v.readyMade.count) > 0 ? { readyMade: { count: num(v.readyMade.count), ...(v.readyMade.ownSignature === true ? { ownSignature: true as const } : {}) } } : {}),
    ...(v.followUp === true ? { followUp: true as const } : {}),
    ...(v.weekendNote === true ? { weekendNote: true as const } : {}),
  };
}

const PRIORS: readonly PriorStatus[] = ["sent", "queued", "uncertain"];

function parseContact(v: unknown): Contact | null {
  if (!isRecord(v) || !isString(v.id) || !isString(v.email) || !Number.isInteger(v.row)) return null;
  const c: Contact = {
    id: v.id,
    row: v.row as number,
    email: v.email,
    emailRaw: isString(v.emailRaw) ? v.emailRaw : v.email,
    warnings: Array.isArray(v.warnings) ? (v.warnings.filter((w) => isString(w) && WARNINGS.includes(w as WarningCode)) as WarningCode[]) : [],
    info: Array.isArray(v.info) ? (v.info.filter((i) => isString(i) && INFOS.includes(i as InfoCode)) as InfoCode[]) : [],
    selected: v.selected === true,
  };
  // Lists imported before 5 Dec 2026 stored "personal_domain" as a warning.
  if (Array.isArray(v.warnings) && v.warnings.includes("personal_domain") && !c.info.includes("personal_address")) c.info.push("personal_address");
  if (isString(v.emailCell) && v.emailCell !== "") c.emailCell = v.emailCell;
  for (const f of TEXT_FIELDS) {
    if (isString(v[f]) && v[f] !== "") c[f] = v[f] as string;
  }
  const zone = isString(v.timeZone) ? ianaZone(v.timeZone) : null;
  if (zone && ZONE_SOURCES.includes(v.timeZoneSource as TimeZoneSource)) {
    c.timeZone = zone;
    c.timeZoneSource = v.timeZoneSource as TimeZoneSource;
  }
  if (isRecord(v.timeZoneIssue) && ISSUE_REASONS.includes(v.timeZoneIssue.reason as (typeof ISSUE_REASONS)[number])) {
    c.timeZoneIssue = {
      ok: false,
      reason: v.timeZoneIssue.reason as (typeof ISSUE_REASONS)[number],
      ...(isString(v.timeZoneIssue.place) ? { place: v.timeZoneIssue.place } : {}),
    };
  }
  if (isRecord(v.sheet)) {
    const s: SheetInfo = {};
    if (v.sheet.excluded === true) s.excluded = true;
    if (PRIORS.includes(v.sheet.prior as PriorStatus)) s.prior = v.sheet.prior as PriorStatus;
    if (isString(v.sheet.at)) s.at = v.sheet.at;
    if (isString(v.sheet.notNowAt)) s.notNowAt = v.sheet.notNowAt;
    if (isString(v.sheet.latestAt)) s.latestAt = v.sheet.latestAt;
    c.sheet = s;
  }
  if (isRecord(v.ready) && isString(v.ready.subject) && isString(v.ready.body) && v.ready.subject && v.ready.body) c.ready = {
      subject: v.ready.subject,
      body: v.ready.body,
      ...(v.ready.ownSignature === true ? { ownSignature: true as const } : {}),
      ...(isString(v.ready.unformatted) && v.ready.unformatted ? { unformatted: v.ready.unformatted } : {}),
    };
  else if (v.readyMissing === "subject" || v.readyMissing === "body") c.readyMissing = v.readyMissing;
  if (Array.isArray(v.extra)) {
    const extra = v.extra.filter((e): e is [string, string] => Array.isArray(e) && e.length === 2 && isString(e[0]) && isString(e[1]) && !!e[0] && !!e[1]).slice(0, 10);
    if (extra.length) c.extra = extra.map(([k, x]) => [k, x]);
  }
  if (c.sheet?.excluded) c.selected = false;
  return c;
}

export async function loadLists(): Promise<ContactList[]> {
  const raw = (await browser.storage.local.get(LISTS_KEY))[LISTS_KEY];
  return Array.isArray(raw) ? raw.map(parseList).filter((l): l is ContactList => l !== null) : [];
}

export async function loadContacts(listId: string): Promise<Contact[]> {
  const raw = (await browser.storage.local.get(contactsKey(listId)))[contactsKey(listId)];
  return Array.isArray(raw) ? raw.map(parseContact).filter((c): c is Contact => c !== null) : [];
}

/** Every stored contact with its list, for cross-list checks. */
export async function loadAllContacts(): Promise<{ list: ContactList; contact: Contact }[]> {
  const out: { list: ContactList; contact: Contact }[] = [];
  for (const list of await loadLists()) {
    // Row order of the imported file (lists in import order).
    for (const contact of [...(await loadContacts(list.id))].sort((a, b) => a.row - b.row)) out.push({ list, contact });
  }
  return out;
}

export interface NewList {
  name: string;
  fileName: string;
  /** Validated contacts with their spreadsheet row. */
  contacts: readonly (ValidContact & { row: number })[];
  rejected: number;
  /** Sheet results already known at import time, by normalised email. */
  sheet?: ReadonlyMap<string, SheetInfo>;
  sheetCheck?: ContactList["sheetCheck"];
  /** Applied to contacts whose own columns gave no zone (§3.2). */
  defaultTimeZone?: string;
  /** Import option: the ready-made bodies already end with your signature (don't add it). */
  ownSignature?: boolean;
  /** Import option: these ready-made emails are follow-ups to people already emailed. */
  followUp?: boolean;
  /** Import option: these ready-made emails are warm weekend notes (handled like follow-ups when importing). */
  weekendNote?: boolean;
}

/**
 * Saves a new list. Contacts the Sheet reports as excluded or already
 * contacted start unselected (§5.1, D2); everyone else starts selected.
 */
export async function saveNewList(input: NewList, now = new Date()): Promise<ContactList> {
  const id = crypto.randomUUID();
  const defaultTimeZone = ianaZone(input.defaultTimeZone) ?? undefined;
  const contacts: Contact[] = input.contacts.map((c) => {
    const sheet = input.sheet?.get(c.email);
    const contact: Contact = { ...withDefaultZone(c, defaultTimeZone), id: crypto.randomUUID(), selected: !sheet?.excluded && !sheet?.prior };
    if (sheet) contact.sheet = { ...sheet };
    return contact;
  });
  const list: ContactList = {
    id,
    name: input.name.trim() || "Contacts",
    fileName: input.fileName,
    importedAt: now.toISOString(),
    ...(defaultTimeZone ? { defaultTimeZone } : {}),
    counts: {
      imported: contacts.length,
      warned: contacts.filter((c) => c.warnings.length > 0).length,
      rejected: input.rejected,
    },
    sheetCheck: input.sheetCheck ?? { state: "never", checked: 0 },
  };
  const lists = await loadLists();
  await write({ [contactsKey(id)]: contacts, [LISTS_KEY]: [...lists, list] });
  return list;
}

export interface ImportResult {
  list: ContactList;
  added: number;
  /** Contacts already stored in another list: updated there and added to this list too. */
  updated: number;
  /** Each stored copy that got the file's data (for drafts in preparation, which follow it). */
  moved: { from: { listId: string; contactId: string }; to: { listId: string; contactId: string }; contact: Contact }[];
}

/** A stored copy with the file's data, keeping its own id, row, tick and Sheet results. */
function refreshed(copy: Contact, data: ValidContact, sheet: SheetInfo | undefined, defaultTimeZone: string | undefined): Contact {
  const next: Contact = { ...withDefaultZone(data, defaultTimeZone), id: copy.id, row: copy.row, selected: copy.selected && !sheet?.excluded };
  const info = sheet ?? copy.sheet;
  if (info) next.sheet = { ...info };
  return next;
}

/**
 * Saves an import (re-import rule, 10 Dec 2026). The new list gets every
 * valid row of its file. An address already stored in other lists stays
 * there too: every stored copy is updated with the file's data (`contacts`
 * already holds the merged values, see mergeContact), keeping its id, tick
 * and Sheet results, and the new list gets its own copy with the same tick.
 * No list is removed. Campaigns pick each address once (routeContacts).
 * One storage write.
 */
export async function saveImport(input: NewList, now = new Date()): Promise<ImportResult> {
  const lists = await loadLists();
  const stored = new Map<string, Contact[]>();
  for (const l of lists) stored.set(l.id, await loadContacts(l.id));
  const firstCopy = new Map<string, Contact>();
  for (const l of lists) for (const c of stored.get(l.id)!) if (!firstCopy.has(c.email)) firstCopy.set(c.email, c);

  const id = crypto.randomUUID();
  const defaultTimeZone = ianaZone(input.defaultTimeZone) ?? undefined;
  const fileData = new Map<string, { data: ValidContact; sheet: SheetInfo | undefined }>();
  let updated = 0;
  const contacts: Contact[] = input.contacts.map((c) => {
    const sheet = input.sheet?.get(c.email);
    const old = firstCopy.get(c.email);
    const { row, ...given } = c;
    const data: ValidContact = given.ready && input.ownSignature ? { ...given, ready: { ...given.ready, ownSignature: true } } : given;
    // Follow-ups are for people already emailed: they start ticked (do-not-contact still wins).
    const secondTouch = !!(input.followUp || input.weekendNote);
    const selected = secondTouch ? !sheet?.excluded && !old?.sheet?.excluded : old ? old.selected && !sheet?.excluded : !sheet?.excluded && !sheet?.prior;
    const contact: Contact = { ...withDefaultZone(data, defaultTimeZone), id: crypto.randomUUID(), row, selected };
    const info = sheet ?? old?.sheet;
    if (info) contact.sheet = { ...info };
    // A follow-up file never changes the stored copies (their first emails stay as they were).
    if (old && !secondTouch) {
      updated++;
      fileData.set(c.email, { data, sheet });
    }
    return contact;
  });
  const list: ContactList = {
    id,
    name: input.name.trim() || "Contacts",
    fileName: input.fileName,
    importedAt: now.toISOString(),
    ...(defaultTimeZone ? { defaultTimeZone } : {}),
    counts: { imported: contacts.length, warned: contacts.filter((c) => c.warnings.length > 0).length, rejected: input.rejected },
    sheetCheck: input.sheetCheck ?? { state: "never", checked: 0 },
  };
  const readyCount = contacts.filter((c) => c.ready).length;
  if (readyCount) list.readyMade = { count: readyCount, ...(input.ownSignature ? { ownSignature: true as const } : {}) };
  if (input.weekendNote && readyCount) list.weekendNote = true;
  else if (input.followUp && readyCount) list.followUp = true;

  const items: Record<string, unknown> = { [contactsKey(id)]: contacts };
  const moved: ImportResult["moved"] = [];
  const nextLists = lists.map((l) => {
    const before = stored.get(l.id)!;
    let touched = false;
    const after = before.map((c) => {
      const f = fileData.get(c.email);
      if (!f) return c;
      touched = true;
      const next = refreshed(c, f.data, f.sheet, l.defaultTimeZone);
      moved.push({ from: { listId: l.id, contactId: c.id }, to: { listId: l.id, contactId: c.id }, contact: next });
      return next;
    });
    if (!touched) return l;
    items[contactsKey(l.id)] = after;
    return { ...l, counts: { ...l.counts, warned: after.filter((c) => c.warnings.length > 0).length } };
  });
  items[LISTS_KEY] = [...nextLists, list];
  await write(items);
  return { list, added: contacts.length - updated, updated, moved };
}

/** The contact with the list default filled in when its own columns gave no zone. */
export function withDefaultZone<C extends ValidContact>(c: C, defaultTimeZone: string | undefined): C {
  if (c.timeZone || !defaultTimeZone) return c;
  return { ...c, timeZone: defaultTimeZone, timeZoneSource: "list_default" };
}

/**
 * recipientTimeZone for a queued email (M7): the contact's stored zone, or
 * undefined so the sender uses FALLBACK_TZ, else the Sheet's time zone.
 */
export function recipientTimeZone(c: Pick<Contact, "timeZone">): string | undefined {
  return c.timeZone && ianaZone(c.timeZone) ? c.timeZone : undefined;
}

/** Where contacts go when their only list is deleted and you keep them. */
export const KEPT_LIST_NAME = "Contacts without a list";

/**
 * Deletes a list from this browser. Contacts also in another list stay
 * there. The others are removed with `removeOnlyHere`, or else kept in
 * "Contacts without a list". Never touches the Sheet (its do-not-contact
 * and contacted records stay as they are).
 */
export async function deleteList(listId: string, opts: { removeOnlyHere?: boolean } = {}, now = new Date()): Promise<{ removed: number; kept: number }> {
  const all = await loadLists();
  const lists = all.filter((l) => l.id !== listId);
  const own = await loadContacts(listId);
  const elsewhere = new Set<string>();
  for (const l of lists) for (const c of await loadContacts(l.id)) elsewhere.add(c.email);
  const onlyHere = own.filter((c) => !elsewhere.has(c.email));
  const items: Record<string, unknown> = {};
  if (onlyHere.length && !opts.removeOnlyHere) {
    let kept = lists.find((l) => l.name === KEPT_LIST_NAME);
    const keptContacts = kept ? await loadContacts(kept.id) : [];
    const contacts = [...keptContacts, ...onlyHere];
    if (!kept) {
      kept = { id: crypto.randomUUID(), name: KEPT_LIST_NAME, fileName: "", importedAt: now.toISOString(), counts: { imported: 0, warned: 0, rejected: 0 }, sheetCheck: { state: "never", checked: 0 } };
      lists.push(kept);
    }
    const i = lists.indexOf(kept);
    lists[i] = { ...kept, counts: { ...kept.counts, imported: contacts.length, warned: contacts.filter((c) => c.warnings.length > 0).length } };
    items[contactsKey(kept.id)] = contacts;
  }
  items[LISTS_KEY] = lists;
  await write(items);
  await browser.storage.local.remove(contactsKey(listId));
  return { removed: opts.removeOnlyHere ? onlyHere.length : 0, kept: opts.removeOnlyHere ? 0 : onlyHere.length };
}

/** How many of a list's contacts are in no other list. */
export async function onlyInList(listId: string): Promise<number> {
  const lists = (await loadLists()).filter((l) => l.id !== listId);
  const elsewhere = new Set<string>();
  for (const l of lists) for (const c of await loadContacts(l.id)) elsewhere.add(c.email);
  return (await loadContacts(listId)).filter((c) => !elsewhere.has(c.email)).length;
}

export async function renameList(listId: string, name: string): Promise<ContactList | null> {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!clean) return null;
  const lists = await loadLists();
  const i = lists.findIndex((l) => l.id === listId);
  if (i < 0) return null;
  lists[i] = { ...lists[i]!, name: clean };
  await browser.storage.local.set({ [LISTS_KEY]: lists });
  return lists[i]!;
}

/** A list as CSV rows (header first), with the columns Striker imports. */
export function listCsvRows(contacts: readonly Contact[]): string[][] {
  // Kept columns (flexible files) follow, in the order first seen.
  const extra = [...new Set(contacts.flatMap((c) => (c.extra ?? []).map(([k]) => k)))];
  return [
    ["Email", "First name", "Last name", "Company", "Job title", "Location", "Time zone", ...extra],
    ...contacts.map((c) => {
      const kept = new Map(c.extra ?? []);
      return [c.emailRaw || c.email, c.firstName ?? "", c.lastName ?? (c.fullName && !c.firstName ? c.fullName : ""), c.company ?? "", c.title ?? "", c.location ?? "", c.timeZone ?? "", ...extra.map((k) => kept.get(k) ?? "")];
    }),
  ];
}

/** Review's inline "First name" (9 Dec 2026): saved on the contact too, so later campaigns have it. */
export async function saveFirstName(listId: string, contactId: string, firstName: string): Promise<boolean> {
  const name = firstName.replace(/\s+/g, " ").trim();
  if (!name) return false;
  const contacts = await loadContacts(listId);
  if (!contacts.some((c) => c.id === contactId)) return false;
  const next = contacts.map((c) => (c.id === contactId ? { ...c, firstName: name, warnings: c.warnings.filter((w) => w !== "no_name") } : c));
  await write({ [contactsKey(listId)]: next });
  return true;
}

/** Recipients' "Location unknown" fix (1.18.0): the zone the user picked, saved on the contact. */
export async function setContactTimeZone(listId: string, contactId: string, zone: string): Promise<boolean> {
  const tz = ianaZone(zone);
  if (!tz) return false;
  const contacts = await loadContacts(listId);
  if (!contacts.some((c) => c.id === contactId)) return false;
  const next = contacts.map((c) => {
    if (c.id !== contactId) return c;
    const { timeZoneIssue: _issue, ...rest } = c;
    return { ...rest, timeZone: tz, timeZoneSource: "chosen" as const };
  });
  await write({ [contactsKey(listId)]: next });
  return true;
}

/** Selects or unselects contacts; excluded contacts stay unselected. */
export async function setSelected(listId: string, contactIds: readonly string[], selected: boolean): Promise<Contact[]> {
  const ids = new Set(contactIds);
  const contacts = (await loadContacts(listId)).map((c) =>
    ids.has(c.id) ? { ...c, selected: selected && !c.sheet?.excluded } : c,
  );
  await write({ [contactsKey(listId)]: contacts });
  return contacts;
}

/** Puts a list in or out of the campaign being prepared; its contacts' ticks never change. */
export async function setListInCampaign(listId: string, on: boolean): Promise<void> {
  const lists = (await loadLists()).map((l) => {
    if (l.id !== listId) return l;
    const { leftOut: _, ...rest } = l;
    return on ? rest : { ...rest, leftOut: true as const };
  });
  await write({ [LISTS_KEY]: lists });
}

/**
 * "Start a campaign with this list": this list is in, every other list is
 * left out, and their ticks stay saved for later. Within the list the
 * user's own ticks stay; if none are ticked, the import defaults come back
 * (everyone except excluded and already contacted addresses). Excluded
 * contacts are never selected. Returns how many are picked.
 */
export async function startCampaignWithList(listId: string): Promise<number> {
  const lists = await loadLists();
  const contacts = await loadContacts(listId);
  const anyTicked = contacts.some((c) => c.selected && !c.sheet?.excluded);
  const target = lists.find((l) => l.id === listId);
  const followUp = !!(target?.followUp || target?.weekendNote);
  const next = anyTicked ? contacts : contacts.map((c) => ({ ...c, selected: !c.sheet?.excluded && (followUp || !c.sheet?.prior) }));
  const updated = lists.map((l) => {
    const { leftOut: _, ...rest } = l;
    return l.id === listId ? rest : { ...rest, leftOut: true as const };
  });
  await write({ [LISTS_KEY]: updated, ...(anyTicked ? {} : { [contactsKey(listId)]: next }) });
  return next.filter((c) => c.selected).length;
}

/**
 * Merges Sheet results for the addresses checked so far (pure). Addresses in
 * `checked` but absent from `matches` have nothing on record. A contact that
 * newly turns out excluded or already contacted is unselected; one the user
 * selected after an earlier warning stays as the user chose (excluded never).
 */
export function mergeSheetResults(
  contacts: readonly Contact[],
  checked: ReadonlySet<string>,
  matches: ReadonlyMap<string, SheetInfo>,
  /** A follow-up list: being emailed before is the point, so only do-not-contact unticks. */
  followUp = false,
): Contact[] {
  return contacts.map((c) => {
    if (!checked.has(c.email)) return c;
    const info = matches.get(c.email);
    const next: Contact = { ...c };
    if (info && (info.excluded || info.prior || info.notNowAt)) next.sheet = { ...info };
    else delete next.sheet;
    const wasFlagged = Boolean(c.sheet?.excluded || c.sheet?.prior);
    if (next.sheet?.excluded) next.selected = false;
    else if (next.sheet?.prior && !wasFlagged && !followUp) next.selected = false;
    return next;
  });
}

/** Saves merged Sheet results and the list's check state. */
export async function saveSheetCheck(
  listId: string,
  checked: ReadonlySet<string>,
  matches: ReadonlyMap<string, SheetInfo>,
  sheetCheck: ContactList["sheetCheck"],
): Promise<{ list: ContactList; contacts: Contact[] } | null> {
  const lists = await loadLists();
  const list = lists.find((l) => l.id === listId);
  if (!list) return null;
  const contacts = mergeSheetResults(await loadContacts(listId), checked, matches, !!(list.followUp || list.weekendNote));
  const updated = { ...list, sheetCheck };
  await write({ [contactsKey(listId)]: contacts, [LISTS_KEY]: lists.map((l) => (l.id === listId ? updated : l)) });
  return { list: updated, contacts };
}

/** Other lists that already hold each address (§5.2, first source). */
export function listsByEmail(
  all: readonly { list: ContactList; contact: Contact }[],
  exceptListId?: string,
): Map<string, ContactList[]> {
  const out = new Map<string, ContactList[]>();
  for (const { list, contact } of all) {
    if (list.id === exceptListId) continue;
    const lists = out.get(contact.email) ?? [];
    if (!lists.some((l) => l.id === list.id)) lists.push(list);
    out.set(contact.email, lists);
  }
  return out;
}

export async function loadRememberedMapping(signature: string, headers: readonly string[]): Promise<Mapping | null> {
  const raw = (await browser.storage.local.get(MAPPINGS_KEY))[MAPPINGS_KEY];
  return isRecord(raw) ? restoreMapping(raw[signature], headers) : null;
}

export async function rememberMapping(signature: string, mapping: Mapping, headers: readonly string[]): Promise<void> {
  const raw = (await browser.storage.local.get(MAPPINGS_KEY))[MAPPINGS_KEY];
  const all = isRecord(raw) ? raw : {};
  await write({ [MAPPINGS_KEY]: { ...all, [signature]: rememberable(mapping, headers) } });
}

/**
 * Marks stored contacts matching a new do-not-contact entry (an address or
 * "@domain") as excluded and unselected, in every list. Returns how many.
 */
export async function markExcluded(value: string): Promise<number> {
  const v = value.trim().toLowerCase();
  const hits = (email: string) => email === v || (v.startsWith("@") && email.endsWith(v));
  let count = 0;
  const items: Record<string, Contact[]> = {};
  for (const list of await loadLists()) {
    const contacts = await loadContacts(list.id);
    let changed = false;
    const next = contacts.map((c) => {
      if (!hits(c.email) || c.sheet?.excluded) return c;
      changed = true;
      count++;
      return { ...c, selected: false, sheet: { ...c.sheet, excluded: true as const } };
    });
    if (changed) items[contactsKey(list.id)] = next;
  }
  if (count) await write(items);
  return count;
}

/**
 * Sender 1.6.0: after a campaign is deleted, what the Sheet now says about
 * its addresses (as checkContacts answers), applied to stored contacts in
 * every list with the same rules as a Sheet check. Returns how many
 * contacts changed.
 */
export async function applySheetResults(
  checked: readonly string[],
  matches: readonly { email: string; excluded?: true; prior?: string; at?: string; notNowAt?: string; latestAt?: string }[],
): Promise<number> {
  const norm = (e: string) => e.trim().toLowerCase();
  const asked = new Set(checked.map(norm));
  const found = new Map<string, SheetInfo>();
  for (const m of matches) {
    const info: SheetInfo = {};
    if (m.excluded === true) info.excluded = true;
    if (PRIORS.includes(m.prior as PriorStatus)) info.prior = m.prior as PriorStatus;
    if (typeof m.at === "string") info.at = m.at;
    if (typeof m.notNowAt === "string") info.notNowAt = m.notNowAt;
    if (typeof m.latestAt === "string") info.latestAt = m.latestAt;
    found.set(norm(m.email), info);
  }
  let count = 0;
  const items: Record<string, Contact[]> = {};
  for (const list of await loadLists()) {
    const contacts = await loadContacts(list.id);
    const mine = contacts.filter((c) => asked.has(norm(c.email)));
    if (mine.length === 0) continue;
    const local = new Map<string, SheetInfo>();
    for (const c of mine) {
      const info = found.get(norm(c.email));
      if (info) local.set(c.email, info);
    }
    const next = mergeSheetResults(contacts, new Set(mine.map((c) => c.email)), local, !!(list.followUp || list.weekendNote));
    const changed = next.filter((c, i) => JSON.stringify(c) !== JSON.stringify(contacts[i])).length;
    if (changed) {
      count += changed;
      items[contactsKey(list.id)] = next;
    }
  }
  if (count) await write(items);
  return count;
}
