/**
 * Adding many count-sheet rows at once from a CSV file. Nothing here guesses: a row is either ready (every
 * required field written and readable, as the add form would take it) or held with its reasons, and held
 * rows are never saved. The server checks the ready rows against what is already on the shelves, and
 * against removed rows, before anything is saved (src/server/inventory-import-db.ts).
 */

import { CONDITIONS, CONDITION_LABELS, LIMITS, MAX_QTY, normalizeSize, readInventoryInput, type Condition, type InventoryFields } from "./inventory";

export const MAX_IMPORT_BYTES = 1_000_000;
export const MAX_IMPORT_ROWS = 2_000;
export const SOURCE_REF_MAX = 60;

/** The columns a file may have. source_ref, category, color, size, qty and condition must be there. */
export const IMPORT_COLUMNS = ["source_ref", "category", "style", "brand", "color", "size", "qty", "condition", "location", "use_for", "notes", "hold"] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export const REQUIRED_COLUMNS: readonly ImportColumn[] = ["source_ref", "category", "color", "size", "qty", "condition"];

/** Other spellings of a header, as a spreadsheet or the count sheet would write it. */
const HEADER_ALIASES: Record<string, ImportColumn> = {
  ref: "source_ref",
  source: "source_ref",
  sheet_ref: "source_ref",
  item: "style",
  product: "style",
  item_product: "style",
  style_number: "style",
  box: "location",
  location_shelf: "location",
  usefor: "use_for",
  notes_needs_review: "notes",
  hold_reason: "hold",
};

export type ImportFileProblem = "empty" | "not-utf8" | "too-big" | "too-many-rows" | "bad-quotes" | "missing-columns" | "unknown-columns" | "repeated-columns" | "no-rows";
export const FILE_PROBLEM_LABELS: Record<ImportFileProblem, string> = {
  empty: "The file is empty.",
  "not-utf8": "Some letters in the file can't be read (they show as �), so letters like é or Ø would be saved wrong. In the spreadsheet, save it as \"CSV UTF-8\" and try again.",
  "too-big": "The file is over 1 MB. Split it into smaller files.",
  "too-many-rows": `The file has more than ${MAX_IMPORT_ROWS} rows. Split it into smaller files.`,
  "bad-quotes": "A quoted value isn't closed, so the rows can't be read safely. Check the file in a spreadsheet and save it as CSV again.",
  "missing-columns": `The first line must name these columns: ${REQUIRED_COLUMNS.join(", ")}.`,
  "unknown-columns": `The first line names a column this import doesn't know. Allowed: ${IMPORT_COLUMNS.join(", ")}.`,
  "repeated-columns": "A column is named twice in the first line.",
  "no-rows": "The file has a header but no rows.",
};

export type HoldReason =
  | "held-in-file"
  | "no-source-ref"
  | "source-ref-too-long"
  | "source-ref-repeated"
  | "no-category"
  | "no-color"
  | "no-size"
  | "qty-blank"
  | "qty-unclear"
  | "condition-blank"
  | "condition-unclear"
  | "condition-conflict"
  | "reference-not-value"
  | "too-long"
  | "same-in-file"
  | "matches-shelves"
  | "matches-removed"
  | "already-imported";

export const HOLD_LABELS: Record<HoldReason, string> = {
  "held-in-file": "Marked held in the file",
  "no-source-ref": "No source reference (photo and row)",
  "source-ref-too-long": `Source reference over ${SOURCE_REF_MAX} characters`,
  "source-ref-repeated": "Same source reference on another row of the file",
  "no-category": "No category",
  "no-color": "No color",
  "no-size": "No size",
  "qty-blank": "Quantity blank",
  "qty-unclear": "Quantity isn't a whole number from 0 up",
  "condition-blank": "Condition blank (write Not recorded if the sheet left it blank)",
  "condition-unclear": "Condition isn't New, Washed, Damaged or Not recorded",
  "condition-conflict": "Condition says New or Not recorded but the row mentions washed, a stain or damage",
  "reference-not-value": "A value is an arrow, ditto mark, or has a question mark",
  "too-long": "A value is longer than Inventory keeps, so it would be cut",
  "same-in-file": "Possible duplicate: same item, size and box as another row of the file",
  "matches-shelves": "Possible duplicate: same item, size and box as a row already on the shelves",
  "matches-removed": "Possible duplicate: same item, size and box as a removed row",
  "already-imported": "This source reference is already in Inventory",
};

export interface ImportRow {
  /** The row's line in the file, counting the header as line 1, as a spreadsheet numbers it. */
  line: number;
  sourceRef: string;
  /** Exactly what the file says, column by column. */
  raw: Record<ImportColumn, string>;
  /** What would be saved. Null when a required field can't be read. */
  fields: InventoryFields | null;
  holds: HoldReason[];
  /** Free text from the hold column, shown with the reasons. */
  heldNote: string | null;
}

/** Reads CSV text: commas, double-quoted values with "" for a quote, CRLF or LF line ends, a leading BOM. */
export function parseCsv(text: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let wasQuoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') {
      if (cell !== "" || wasQuoted) return null; // a quote in the middle of a value: not a file we can read safely
      quoted = true;
      wasQuoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
      wasQuoted = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      wasQuoted = false;
    } else {
      if (wasQuoted) return null; // text after a closing quote
      cell += char;
    }
  }
  if (quoted) return null;
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
}

const headerKey = (header: string): string => header.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

function readHeader(cells: string[]): { columns: ImportColumn[] } | { problem: ImportFileProblem } {
  const columns: ImportColumn[] = [];
  for (const cell of cells) {
    const key = headerKey(cell);
    const column = (IMPORT_COLUMNS as readonly string[]).includes(key) ? (key as ImportColumn) : HEADER_ALIASES[key];
    if (column === undefined) return { problem: "unknown-columns" };
    if (columns.includes(column)) return { problem: "repeated-columns" };
    columns.push(column);
  }
  if (!REQUIRED_COLUMNS.every((column) => columns.includes(column))) return { problem: "missing-columns" };
  return { columns };
}

/** "New", "not recorded", "unknown" or "Washed" as a condition. Null for anything else; blank is checked first. */
export function readCondition(typed: string): Condition | null {
  const value = typed.trim().toLowerCase();
  const byLabel = CONDITIONS.find((condition) => condition === value || CONDITION_LABELS[condition].toLowerCase() === value);
  return byLabel ?? null;
}

/** An arrow, a ditto mark, "same as" or a question mark: the sheet points somewhere else instead of giving a value. */
const REFERENCE = /[→←↑↓⇧⇩⇦⇨➔➜〃?]|\barrow\b|\bditto\b|\bsame as\b|\bsee (row|above|below)\b|^\s*("+|'+|`+|-+|do\.?)\s*$/i;
/** Words that say the garment isn't new. Checked when the condition says New or Not recorded. */
const NOT_NEW = /\bwash(ed)?\b|\bstain(ed|s)?\b|\bdamage(d)?\b|\bholes?\b|\btorn\b|\bripped\b/i;

/**
 * The same thing on the same shelf: style (or the description, or the category when there is neither),
 * brand, color, size and box, in any case. Condition and count are left out on purpose, so a recount or a
 * second count of the same box is caught.
 */
export function matchKey(fields: Pick<InventoryFields, "category" | "style" | "brand" | "color" | "size" | "location">): string {
  const text = (value: string | null) => (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return [text(fields.style) || text(fields.category), text(fields.brand), text(fields.color), text(fields.size), text(fields.location)].join("|");
}

/** The notes a row is saved with: the file's notes, then its source and the size as written, unless already there. */
export function importNotes(notes: string, sourceRef: string, rawSize: string, savedSize: string): string {
  const parts = [notes.replace(/\s+/g, " ").trim()];
  if (sourceRef && !parts[0]?.toLowerCase().includes(sourceRef.toLowerCase())) parts.push(`Source ${sourceRef}`);
  const size = rawSize.trim();
  if (size && savedSize !== size && !parts.join(" ").includes(`"${size}"`)) parts.push(`size written "${size}"`);
  return parts.filter(Boolean).join("; ");
}

const OVER_LIMIT: Array<[ImportColumn, number]> = [
  ["category", LIMITS.category],
  ["style", LIMITS.style],
  ["brand", LIMITS.brand],
  ["color", LIMITS.color],
  ["size", LIMITS.size],
  ["location", LIMITS.location],
  ["use_for", LIMITS.useFor],
];

function readRow(line: number, raw: Record<ImportColumn, string>): ImportRow {
  const holds: HoldReason[] = [];
  const value = (column: ImportColumn) => raw[column].trim();
  const heldNote = value("hold") || null;
  if (heldNote) holds.push("held-in-file");
  const sourceRef = value("source_ref").replace(/\s+/g, " ");
  if (sourceRef === "") holds.push("no-source-ref");
  else if (sourceRef.length > SOURCE_REF_MAX) holds.push("source-ref-too-long");
  if (value("category") === "") holds.push("no-category");
  if (value("color") === "") holds.push("no-color");
  if (value("size") === "") holds.push("no-size");
  const qty = value("qty");
  if (qty === "") holds.push("qty-blank");
  else if (!/^\d{1,6}$/.test(qty) || Number(qty) > MAX_QTY) holds.push("qty-unclear");
  const conditionText = value("condition");
  const condition = conditionText === "" ? null : readCondition(conditionText);
  if (conditionText === "") holds.push("condition-blank");
  else if (condition === null) holds.push("condition-unclear");
  const described = ["category", "style", "brand", "color", "size", "location"] as const;
  if (described.some((column) => REFERENCE.test(raw[column]))) holds.push("reference-not-value");
  if ((condition === "new" || condition === "unknown") && [...described, "notes", "use_for"].some((column) => NOT_NEW.test(raw[column as ImportColumn]))) holds.push("condition-conflict");
  if (OVER_LIMIT.some(([column, max]) => value(column).replace(/\s+/g, " ").length > max)) holds.push("too-long");

  let fields: InventoryFields | null = null;
  if (condition !== null && !holds.some((hold) => ["no-category", "no-color", "no-size", "qty-blank", "qty-unclear"].includes(hold))) {
    const notes = importNotes(raw.notes, sourceRef, value("size"), normalizeSize(value("size")));
    if (notes.length > LIMITS.notes) holds.push("too-long");
    const read = readInventoryInput({
      category: value("category"),
      style: value("style"),
      brand: value("brand"),
      color: value("color"),
      size: value("size"),
      qty,
      condition,
      location: value("location"),
      useFor: value("use_for"),
      notes,
      flagged: false,
    });
    if ("fields" in read) fields = read.fields;
  }
  return { line, sourceRef, raw, fields, holds: [...new Set(holds)], heldNote };
}

/** Reads a whole file and holds rows that repeat a source reference or the same item in the same box. */
export function readImportFile(text: string): { rows: ImportRow[] } | { problem: ImportFileProblem } {
  if (text.trim() === "") return { problem: "empty" };
  // A file saved in another encoding decodes with replacement characters; saving those would change what the sheet says.
  if (text.includes("\uFFFD")) return { problem: "not-utf8" };
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return { problem: "too-big" };
  const cells = parseCsv(text);
  if (cells === null) return { problem: "bad-quotes" };
  const [header, ...body] = cells;
  if (header === undefined) return { problem: "empty" };
  const read = readHeader(header);
  if ("problem" in read) return read;
  if (body.length === 0) return { problem: "no-rows" };
  if (body.length > MAX_IMPORT_ROWS) return { problem: "too-many-rows" };
  const rows = body.map((values, index) => {
    const raw = Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, ""])) as Record<ImportColumn, string>;
    read.columns.forEach((column, at) => (raw[column] = values[at] ?? ""));
    // Cells past the header's columns can't be placed; hold the row rather than drop what they say.
    const extra = values.slice(read.columns.length).some((value) => value.trim() !== "");
    const row = readRow(index + 2, raw);
    if (extra) row.holds.push("held-in-file");
    if (extra) row.heldNote = [row.heldNote, "more values than columns"].filter(Boolean).join("; ");
    return row;
  });
  const count = <T,>(keys: T[]) => keys.reduce((map, key) => map.set(key, (map.get(key) ?? 0) + 1), new Map<T, number>());
  const refs = count(rows.map((row) => row.sourceRef.toLowerCase()).filter(Boolean));
  const keys = count(rows.flatMap((row) => (row.fields ? [matchKey(row.fields)] : [])));
  for (const row of rows) {
    if (row.sourceRef && (refs.get(row.sourceRef.toLowerCase()) ?? 0) > 1) row.holds.push("source-ref-repeated");
    if (row.fields && (keys.get(matchKey(row.fields)) ?? 0) > 1) row.holds.push("same-in-file");
  }
  return { rows };
}

/** A row can be saved only when nothing holds it and every field was read. */
export const isReady = (row: Pick<ImportRow, "fields" | "holds">): boolean => row.fields !== null && row.holds.length === 0;

export interface ImportTotals {
  rows: number;
  ready: number;
  readyPieces: number;
  readyNotRecorded: number;
  readyZero: number;
  held: number;
  heldPieces: number;
  byReason: Array<{ reason: HoldReason; rows: number }>;
}

export function importTotals(rows: Array<Pick<ImportRow, "fields" | "holds" | "raw">>): ImportTotals {
  const ready = rows.filter(isReady);
  const held = rows.filter((row) => !isReady(row));
  const heldQty = (row: Pick<ImportRow, "raw">) => (/^\d{1,6}$/.test(row.raw.qty.trim()) ? Number(row.raw.qty.trim()) : 0);
  const reasons = new Map<HoldReason, number>();
  for (const row of held) for (const reason of row.holds) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  return {
    rows: rows.length,
    ready: ready.length,
    readyPieces: ready.reduce((sum, row) => sum + (row.fields?.qty ?? 0), 0),
    readyNotRecorded: ready.filter((row) => row.fields?.condition === "unknown").length,
    readyZero: ready.filter((row) => row.fields?.qty === 0).length,
    held: held.length,
    heldPieces: held.reduce((sum, row) => sum + heldQty(row), 0),
    byReason: [...reasons.entries()].map(([reason, count]) => ({ reason, rows: count })).sort((a, b) => b.rows - a.rows),
  };
}
