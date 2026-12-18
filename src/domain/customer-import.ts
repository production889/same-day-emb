import { ACCEPTED_EXTENSIONS, MAX_FILES_PER_UPLOAD, MAX_FILE_BYTES } from "./files";

/**
 * Rules for importing a folder of files that are already matched to customers in a spreadsheet.
 * Everything here is pure: the browser uses it to read the folder, the server to match customers.
 */

/** The spreadsheet the import looks for at the top of the chosen folder. */
export const MATCHES_FILE = "_customer-matches.csv";

/** Bytes of files in one request. Vercel refuses bodies over about 4.5 MB, so this equals the cap on one file. */
export const MAX_BATCH_BYTES = MAX_FILE_BYTES;
export const MAX_IMPORT_CUSTOMERS = 2_000;

const COLUMNS = {
  match: "match",
  folder: "folder",
  file: "file",
  current: "same day os customer",
  name: "old system name",
  company: "old system company",
  email: "old system email",
  phone: "old system phone",
} as const;

export interface ImportCandidate {
  key: string;
  /** "Name / Company" of a customer already here, when the spreadsheet names one. */
  current: string | null;
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
}

export interface FolderFile {
  /** Path inside the chosen folder, such as "Lincoln Plumbing/hat.EMB". */
  path: string;
  size: number;
}

export interface ImportGroup<T extends FolderFile> {
  candidate: ImportCandidate;
  files: T[];
}

export interface ImportPlan<T extends FolderFile> {
  groups: Array<ImportGroup<T>>;
  /** Rows marked Sure that cannot be imported, and why. */
  problems: Array<{ path: string; reason: string }>;
  /** Rows not marked Sure. They are left alone. */
  notSure: number;
}

/** Reads CSV text: quoted fields, doubled quotes, and line breaks inside quotes. Comma, semicolon or tab separated. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const separator = [",", ";", "\t"].reduce((best, option) => (firstLine.split(option).length > firstLine.split(best).length ? option : best));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character !== '"') field += character;
      else if (source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (character === '"' && field === "") quoted = true;
    else if (character === separator) {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      rows.push([...row, field.replace(/\r$/, "")]);
      row = [];
      field = "";
    } else field += character;
  }
  if (field !== "" || row.length > 0) rows.push([...row, field.replace(/\r$/, "")]);
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

const squeeze = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
const orNull = (value: string | undefined, max: number) => squeeze(value).slice(0, max) || null;
/** Macs can store accented names in a different but equal form, so both sides are normalized. */
const pathKey = (path: string) => path.normalize("NFC").toLowerCase();

/** Groups the rows marked Sure by customer, with the files found in the folder. Null when the spreadsheet lacks a needed column. */
export function planImport<T extends FolderFile>(rows: string[][], files: T[]): ImportPlan<T> | null {
  const header = (rows[0] ?? []).map((cell) => squeeze(cell).toLowerCase());
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([key, label]) => [key, header.indexOf(label)])) as Record<keyof typeof COLUMNS, number>;
  if (Object.values(at).some((index) => index === -1)) return null;

  const byPath = new Map(files.map((file) => [pathKey(file.path), file]));
  const groups = new Map<string, ImportGroup<T>>();
  const seen = new Set<string>();
  const problems: ImportPlan<T>["problems"] = [];
  let notSure = 0;
  for (const row of rows.slice(1)) {
    if (squeeze(row[at.match]).toLowerCase() !== "sure") {
      notSure += 1;
      continue;
    }
    const path = `${row[at.folder] ?? ""}/${row[at.file] ?? ""}`;
    const current = orNull(row[at.current], 170);
    const email = orNull(row[at.email], 120)?.toLowerCase() ?? null;
    const file = byPath.get(pathKey(path));
    const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
    const reason =
      seen.has(pathKey(path)) ? "Listed twice in the spreadsheet"
      : !file ? "Not found in the folder"
      : !ACCEPTED_EXTENSIONS.includes(extension) ? `.${extension} files are not accepted`
      : file.size === 0 ? "The file is empty"
      : file.size > MAX_FILE_BYTES ? "Over 4 MB"
      : current === null && email === null ? "No customer or email in the spreadsheet"
      : null;
    seen.add(pathKey(path));
    if (reason !== null || !file) {
      problems.push({ path, reason: reason ?? "Not found in the folder" });
      continue;
    }
    const key = current !== null ? `current:${current.toLowerCase()}` : `email:${email}`;
    const group = groups.get(key);
    if (group) {
      group.files.push(file);
      group.candidate.name ??= orNull(row[at.name], 80);
      group.candidate.company ??= orNull(row[at.company], 80);
      group.candidate.phone ??= orNull(row[at.phone], 30);
    } else {
      groups.set(key, {
        candidate: { key, current, name: orNull(row[at.name], 80), company: orNull(row[at.company], 80), email, phone: orNull(row[at.phone], 30) },
        files: [file],
      });
    }
  }
  return { groups: [...groups.values()], problems, notSure };
}

/** Splits files into requests that stay under the size and count limits. */
export function batchFiles<T extends { size: number }>(files: T[]): T[][] {
  const batches: T[][] = [];
  let bytes = 0;
  for (const file of files) {
    const last = batches.at(-1);
    if (last && last.length < MAX_FILES_PER_UPLOAD && bytes + file.size <= MAX_BATCH_BYTES) {
      last.push(file);
      bytes += file.size;
    } else {
      batches.push([file]);
      bytes = file.size;
    }
  }
  return batches;
}

export interface KnownCustomer {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
}

/**
 * - existing: the files go to this customer.
 * - new: a customer is added.
 * - check: probably a mix-up or a duplicate, so a person has to tick it. With a customerId the files go
 *   to that customer; without one a new customer is added.
 * - blocked: cannot be imported.
 */
export type CandidateMatch = { customerId: string | null; message: string; status: "existing" | "new" | "check" | "blocked" };

const same = (a: string | null, b: string | null) => squeeze(a) !== "" && squeeze(a).toLowerCase() === squeeze(b).toLowerCase();
const lastTen = (phone: string | null) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
};
const label = (customer: KnownCustomer) => customer.name ?? customer.company ?? customer.email ?? "a customer with no name";

export function matchCandidate(candidate: ImportCandidate, customers: KnownCustomer[]): CandidateMatch {
  if (candidate.current !== null) {
    const found = customers.filter((customer) => same(candidate.current, customer.name) || same(candidate.current, [customer.name, customer.company].filter(Boolean).join(" / ")));
    if (found.length === 1 && found[0]) return { status: "existing", customerId: found[0].id, message: `Already here: ${label(found[0])}` };
    return { status: "blocked", customerId: null, message: found.length === 0 ? "No customer here has that name" : "More than one customer here has that name" };
  }
  const byEmail = customers.find((customer) => same(customer.email, candidate.email));
  if (byEmail) {
    const agrees = same(byEmail.name, candidate.name) || same(byEmail.company, candidate.company) || (candidate.name === null && candidate.company === null);
    return agrees
      ? { status: "existing", customerId: byEmail.id, message: `Already here: ${label(byEmail)}` }
      : { status: "check", customerId: byEmail.id, message: `This email belongs to ${label(byEmail)}. Ticking this adds the files to them.` };
  }
  const phone = lastTen(candidate.phone);
  const similar = customers.find((customer) => (phone !== null && lastTen(customer.phone) === phone) || same(customer.name, candidate.name));
  if (similar) return { status: "check", customerId: null, message: `Looks like ${label(similar)}, who has a different email. Ticking this adds a second customer.` };
  return { status: "new", customerId: null, message: "New customer" };
}
