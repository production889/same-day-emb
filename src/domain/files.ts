/** Files staff can attach to an invoice, a quote or a customer. */

/** The most for one attached file. The browser sends it in parts (see PART_BYTES). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Vercel refuses request bodies over about 4.5 MB before they reach the site, so files are sent in parts under that. */
export const PART_BYTES = 3 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 10;

export type FileKind = "image" | "pdf" | "embroidery" | "vector";

const TYPES: Record<string, { kind: FileKind; contentType: string }> = {
  png: { kind: "image", contentType: "image/png" },
  jpg: { kind: "image", contentType: "image/jpeg" },
  jpeg: { kind: "image", contentType: "image/jpeg" },
  pdf: { kind: "pdf", contentType: "application/pdf" },
  // Embroidery machine and design files.
  dst: { kind: "embroidery", contentType: "application/octet-stream" },
  emb: { kind: "embroidery", contentType: "application/octet-stream" },
  pes: { kind: "embroidery", contentType: "application/octet-stream" },
  exp: { kind: "embroidery", contentType: "application/octet-stream" },
  jef: { kind: "embroidery", contentType: "application/octet-stream" },
  vp3: { kind: "embroidery", contentType: "application/octet-stream" },
  xxx: { kind: "embroidery", contentType: "application/octet-stream" },
  hus: { kind: "embroidery", contentType: "application/octet-stream" },
  vip: { kind: "embroidery", contentType: "application/octet-stream" },
  pxf: { kind: "embroidery", contentType: "application/octet-stream" },
  // Vector art. Always downloaded, never shown in the page: an SVG can carry script.
  ai: { kind: "vector", contentType: "application/octet-stream" },
  eps: { kind: "vector", contentType: "application/octet-stream" },
  svg: { kind: "vector", contentType: "application/octet-stream" },
};

export const ACCEPTED_EXTENSIONS = Object.keys(TYPES);
export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.map((extension) => `.${extension}`).join(",");
/** The owner id of a design kept in the library alone, with no customer, quote or invoice. */
export const LIBRARY_OWNER_ID = "00000000-0000-0000-0000-000000000000";
/** Embroidery machine and design files only (DST, EMB, PES and the rest), for the design library. */
export const EMBROIDERY_EXTENSIONS = ACCEPTED_EXTENSIONS.filter((extension) => TYPES[extension]?.kind === "embroidery");
export const EMBROIDERY_ACCEPT_ATTRIBUTE = EMBROIDERY_EXTENSIONS.map((extension) => `.${extension}`).join(",");

/** How many parts a file of this size is sent in. */
export const partCount = (size: number) => Math.ceil(size / PART_BYTES);
/** The size of one part: all are PART_BYTES except the last. */
export const partSize = (size: number, part: number) => Math.min(PART_BYTES, size - part * PART_BYTES);

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, index) => bytes[index] === byte);

/** A name that is safe to store and to put in a download header: letters, digits, spaces, dot, dash, underscore. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).at(-1) ?? "";
  const cleaned = base.normalize("NFKD").replace(/[^\w .-]+/g, "").replace(/\s+/g, " ").trim().slice(-120);
  return cleaned.replace(/^\.+/, "") || "file";
}

export interface CheckedFile {
  kind: FileKind;
  contentType: string;
  fileName: string;
}
export type FileProblem = "type" | "size" | "empty";

/** The checks that need only a file's name and size, so they can run before anything is sent. */
export function checkNameAndSize(name: string, size: number): CheckedFile | FileProblem {
  if (size === 0) return "empty";
  if (size > MAX_FILE_BYTES) return "size";
  const fileName = safeFileName(name);
  const extension = fileName.includes(".") ? (fileName.split(".").at(-1)?.toLowerCase() ?? "") : "";
  const type = Object.hasOwn(TYPES, extension) ? TYPES[extension] : undefined;
  return type ? { ...type, fileName } : "type";
}

/**
 * Decides whether a file can be attached, by its extension, and for images and PDFs by its first bytes
 * too, so a renamed file is caught. Returns the stored type, or why it was refused. `size` is the whole
 * file's size, when `bytes` is only its start.
 */
export function checkFile(name: string, bytes: Uint8Array, size = bytes.byteLength): CheckedFile | FileProblem {
  const named = checkNameAndSize(name, size);
  if (typeof named === "string") return named;
  if (named.contentType === "image/png" && !startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "type";
  if (named.contentType === "image/jpeg" && !startsWith(bytes, [0xff, 0xd8, 0xff])) return "type";
  if (named.kind === "pdf" && !startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "type";
  return named;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
