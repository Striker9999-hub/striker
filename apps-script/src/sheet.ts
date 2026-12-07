import { escapeCell, unescapeCell } from "./logic/cells";
import {
  CONTACTED_COLUMNS,
  type ContactedEntry,
  EXCLUSION_COLUMNS,
  LOG_COLUMNS,
  type LogEntry,
  QUEUE_COLUMNS,
  type QueueRow,
  SETTINGS_COLUMNS,
  arrayToRow,
  rowToArray,
} from "./logic/rows";
import { OUTCOME_COLUMNS, type OutcomeEntry } from "./logic/outcomes";
import { DEFAULT_SETTINGS_ROWS } from "./logic/settings";
import { withArchive } from "./logic/archive";

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

export const TABS = {
  queue: "Queue",
  log: "SendLog",
  exclusions: "Exclusions",
  settings: "Settings",
  outcomes: "Outcomes",
  contacted: "Contacted",
  /** 1.10.0: old finished Queue rows (logic/archive.ts). */
  archive: "QueueArchive",
} as const;

const HEADERS: Record<string, readonly string[]> = {
  [TABS.queue]: QUEUE_COLUMNS,
  [TABS.log]: LOG_COLUMNS,
  [TABS.exclusions]: EXCLUSION_COLUMNS,
  [TABS.settings]: SETTINGS_COLUMNS,
  [TABS.outcomes]: OUTCOME_COLUMNS,
  [TABS.contacted]: CONTACTED_COLUMNS,
  [TABS.archive]: QUEUE_COLUMNS,
};

/** Only the newest log rows are read (enough for the cap and bounce checks). */
const LOG_TAIL_ROWS = 2000;
/** Plain-text number format, so Sheets never reinterprets values. */
const PLAIN_TEXT = "@";

function spreadsheet(): GoogleAppsScript.Spreadsheet.Spreadsheet {
  return SpreadsheetApp.getActiveSpreadsheet();
}

export function userTimeZone(): string {
  return spreadsheet().getSpreadsheetTimeZone();
}

/** Creates missing tabs and headers and appends missing Settings keys. Idempotent. */
export function ensureSheets(): void {
  for (const [name, header] of Object.entries(HEADERS)) {
    let sheet = spreadsheet().getSheetByName(name);
    if (!sheet) sheet = spreadsheet().insertSheet(name);
    if (sheet.getLastRow() === 0) {
      writeRows(sheet, 1, [header]);
      sheet.setFrozenRows(1);
    } else if (sheet.getLastColumn() < header.length) {
      writeRows(sheet, 1, [header]);
    }
  }
  const settings = tab(TABS.settings);
  const present = new Set(Object.keys(readSettings()));
  const missing = DEFAULT_SETTINGS_ROWS.filter(([key]) => !present.has(key));
  if (missing.length > 0) {
    writeRows(settings, settings.getLastRow() + 1, missing.map((r) => [...r]));
  }
}

function tab(name: string): Sheet {
  const sheet = spreadsheet().getSheetByName(name);
  if (sheet) return sheet;
  ensureSheets();
  return spreadsheet().getSheetByName(name) as Sheet;
}

function writeRows(sheet: Sheet, startRow: number, rows: readonly (readonly string[])[]): void {
  if (rows.length === 0) return;
  const range = sheet.getRange(startRow, 1, rows.length, rows[0].length);
  range.setNumberFormat(PLAIN_TEXT);
  range.setValues(rows.map((r) => r.map(escapeCell)));
}

function readBody(sheet: Sheet, columns: number, fromRow = 2): string[][] {
  const last = sheet.getLastRow();
  if (last < fromRow) return [];
  return sheet
    .getRange(fromRow, 1, last - fromRow + 1, columns)
    .getDisplayValues()
    .map((r) => r.map(unescapeCell));
}

export function readQueue(): QueueRow[] {
  return readBody(tab(TABS.queue), QUEUE_COLUMNS.length).map((v) => arrayToRow(QUEUE_COLUMNS, v));
}

/** 1.10.0: archived Queue rows; none while the tab doesn't exist yet. */
export function readArchive(): QueueRow[] {
  const sheet = spreadsheet().getSheetByName(TABS.archive);
  return sheet ? readBody(sheet, QUEUE_COLUMNS.length).map((v) => arrayToRow(QUEUE_COLUMNS, v)) : [];
}

/** 1.10.0: the Queue plus the archive, for history reads (never for sending). */
export function readAllQueue(): QueueRow[] {
  return withArchive(readQueue(), readArchive());
}

/**
 * 1.10.0: moves the Queue rows `goes` picks to QueueArchive: appended there
 * first, then deleted from the Queue, so an interrupted move leaves a
 * duplicate (readAllQueue keeps the Queue's copy), never a lost row.
 */
export function archiveQueueRows(goes: (row: QueueRow) => boolean): number {
  const rows = readQueue().filter(goes);
  if (rows.length === 0) return 0;
  const archive = tab(TABS.archive);
  writeRows(archive, archive.getLastRow() + 1, rows.map((r) => rowToArray(QUEUE_COLUMNS, r)));
  const ids = new Set(rows.map((r) => r.id));
  return deleteRowsWhere(TABS.queue, (r) => ids.has(r.id ?? ""));
}

/** 1.10.0: puts one changed archived row back in the Queue (Restore of an old cancelled row). */
export function unarchiveQueueRow(row: QueueRow): void {
  appendQueueRows([row]);
  deleteRowsWhere(TABS.archive, (r) => r.id === row.id);
}

/** `index` is the 0-based position in readQueue()'s result. */
export function writeQueueRow(index: number, row: QueueRow): void {
  writeRows(tab(TABS.queue), index + 2, [rowToArray(QUEUE_COLUMNS, row)]);
}

export function appendQueueRows(rows: readonly QueueRow[]): void {
  const sheet = tab(TABS.queue);
  writeRows(sheet, sheet.getLastRow() + 1, rows.map((r) => rowToArray(QUEUE_COLUMNS, r)));
}

export function readLog(): LogEntry[] {
  const sheet = tab(TABS.log);
  const from = Math.max(2, sheet.getLastRow() - LOG_TAIL_ROWS + 1);
  return readBody(sheet, LOG_COLUMNS.length, from).map((v) => arrayToRow(LOG_COLUMNS, v));
}

export function appendLog(entry: LogEntry): void {
  const sheet = tab(TABS.log);
  writeRows(sheet, sheet.getLastRow() + 1, [rowToArray(LOG_COLUMNS, entry)]);
}

export function readExclusions(): string[] {
  return readBody(tab(TABS.exclusions), 1)
    .map((v) => v[0] ?? "")
    .filter((v) => v.trim() !== "");
}

export function appendExclusion(value: string, source: string, nowIso: string): void {
  const sheet = tab(TABS.exclusions);
  writeRows(sheet, sheet.getLastRow() + 1, [[value, nowIso, source]]);
}

export function readOutcomes(): OutcomeEntry[] {
  return readBody(tab(TABS.outcomes), OUTCOME_COLUMNS.length).map((v) => arrayToRow(OUTCOME_COLUMNS, v));
}

export function appendOutcomes(entries: readonly OutcomeEntry[]): void {
  const sheet = tab(TABS.outcomes);
  writeRows(sheet, sheet.getLastRow() + 1, entries.map((e) => rowToArray(OUTCOME_COLUMNS, e)));
}

export function readContacted(): ContactedEntry[] {
  return readBody(tab(TABS.contacted), CONTACTED_COLUMNS.length).map((v) => arrayToRow(CONTACTED_COLUMNS, v));
}

export function appendContacted(entries: readonly ContactedEntry[]): void {
  const sheet = tab(TABS.contacted);
  writeRows(sheet, sheet.getLastRow() + 1, entries.map((e) => rowToArray(CONTACTED_COLUMNS, e)));
}

export type DeletableTab = typeof TABS.queue | typeof TABS.archive | typeof TABS.log | typeof TABS.outcomes | typeof TABS.contacted;
const COLUMNS_OF: Record<DeletableTab, readonly string[]> = {
  [TABS.queue]: QUEUE_COLUMNS,
  [TABS.archive]: QUEUE_COLUMNS,
  [TABS.log]: LOG_COLUMNS,
  [TABS.outcomes]: OUTCOME_COLUMNS,
  [TABS.contacted]: CONTACTED_COLUMNS,
};

/**
 * 1.6.0: deletes the body rows `goes` picks (the whole tab is read, not only
 * the tail) and returns how many went. Rows go bottom-up in runs, so the
 * positions still to delete never move. Sheets refuses to delete every
 * non-frozen row, so a blank row is added first when the data reaches the
 * last row of the grid.
 */
export function deleteRowsWhere(name: DeletableTab, goes: (row: Record<string, string>) => boolean): number {
  const sheet = tab(name);
  const columns = COLUMNS_OF[name];
  const picked: number[] = [];
  readBody(sheet, columns.length).forEach((values, i) => {
    if (goes(arrayToRow(columns, values))) picked.push(i + 2);
  });
  if (picked.length === 0) return 0;
  if (sheet.getMaxRows() <= sheet.getLastRow()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
  for (let end = picked.length - 1; end >= 0; ) {
    let start = end;
    while (start > 0 && picked[start - 1] === picked[start] - 1) start--;
    sheet.deleteRows(picked[start], end - start + 1);
    end = start - 1;
  }
  return picked.length;
}

/** Settings tab as key → value. The first occurrence of a key wins. */
export function readSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of readBody(tab(TABS.settings), 2)) {
    const k = (key ?? "").trim();
    if (k && !(k in out)) out[k] = value ?? "";
  }
  return out;
}

/**
 * Sets Settings values by key: the first row with that key gets the new
 * value (key and note are left alone); missing keys are appended with
 * their default note.
 */
export function writeSettings(values: Readonly<Record<string, string>>): void {
  const sheet = tab(TABS.settings);
  const keys = readBody(sheet, 1).map((r) => (r[0] ?? "").trim());
  const appended: string[][] = [];
  for (const [key, value] of Object.entries(values)) {
    const i = keys.indexOf(key);
    if (i >= 0) {
      const cell = sheet.getRange(i + 2, 2, 1, 1);
      cell.setNumberFormat(PLAIN_TEXT);
      cell.setValues([[escapeCell(value)]]);
    } else {
      appended.push([key, value, DEFAULT_SETTINGS_ROWS.find(([k]) => k === key)?.[2] ?? ""]);
    }
  }
  writeRows(sheet, sheet.getLastRow() + 1, appended);
}
