/** Files staff can attach to an invoice, a quote or a customer. */

/** Vercel accepts request bodies up to about 4.5 MB, so one upload is capped a little under that. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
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

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, index) => bytes[index] === byte);

/** A name that is safe to store and to put in a download header: letters, digits, spaces, dot, dash, underscore. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).at(-1) ?? "";
  const cleaned = base.normalize("NFKD").replace(/[^\w .-]+/g, "").replace(/\s+/g, " ").trim().slice(-120);
  return cleaned.replace(/^\.+/, "") || "file";
}

/**
 * Decides whether a file can be attached, by its extension, and for images and PDFs by its first bytes
 * too, so a renamed file is caught. Returns the stored type, or why it was refused.
 */
export function checkFile(name: string, bytes: Uint8Array): { kind: FileKind; contentType: string; fileName: string } | "type" | "size" | "empty" {
  if (bytes.byteLength === 0) return "empty";
  if (bytes.byteLength > MAX_FILE_BYTES) return "size";
  const fileName = safeFileName(name);
  const extension = fileName.includes(".") ? (fileName.split(".").at(-1)?.toLowerCase() ?? "") : "";
  const type = TYPES[extension];
  if (!type) return "type";
  if (type.contentType === "image/png" && !startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "type";
  if (type.contentType === "image/jpeg" && !startsWith(bytes, [0xff, 0xd8, 0xff])) return "type";
  if (type.kind === "pdf" && !startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "type";
  return { ...type, fileName };
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
