import { EMBROIDERY_EXTENSIONS, MAX_FILES_PER_UPLOAD, MAX_FILE_BYTES, checkNameAndSize, formatBytes, type FileProblem } from "@/domain/files";

export const MAX_FILE_MB = MAX_FILE_BYTES / 1024 / 1024;

export const TOO_MANY = `Up to ${MAX_FILES_PER_UPLOAD} files at a time.`;

const ALLOWED = "Use PNG, JPG, PDF, an embroidery file (DST, EMB, PES…) or vector art (AI, EPS, SVG).";

export const PROBLEMS: Record<FileProblem, string> = {
  empty: "Pick a file first.",
  type: `That file type isn't allowed. ${ALLOWED}`,
  size: `That file is over ${MAX_FILE_MB} MB. Make it smaller or send a link in the notes.`,
};

/** Why this file can't be sent and what to do about it, worked out before anything is sent. Null when it can. */
export function fileProblem(name: string, size: number, embroideryOnly = false): string | null {
  const checked = checkNameAndSize(name, size);
  if (checked === "empty") return "This file is empty. Export it again, then add it.";
  if (checked === "size") return `Too big: ${formatBytes(size)}, and the limit is ${MAX_FILE_MB} MB. Export a smaller copy, or put a link in the notes.`;
  if (embroideryOnly && (checked === "type" || checked.kind !== "embroidery")) return `Only embroidery files go in the library (${EMBROIDERY_EXTENSIONS.map((extension) => extension.toUpperCase()).join(", ")}).`;
  if (checked !== "type") return null;
  const extension = name.includes(".") ? (name.split(".").at(-1) ?? "").toUpperCase() : "";
  if (extension === "HEIC" || extension === "HEIF") return `${extension} photos aren't accepted. Save it as a JPG or PNG and add it again.`;
  return `${extension ? `${extension.slice(0, 12)} files aren't` : "Files without an ending like .png aren't"} accepted. ${ALLOWED}`;
}

/** "refused" can't be sent as it is. "failed" can be tried again. */
export type UploadStatus = "waiting" | "sending" | "done" | "refused" | "failed";

/** "2 uploaded, 1 uploading, 1 needs a fix." Empty when there is nothing to say. */
export function uploadSummary(statuses: readonly UploadStatus[]): string {
  const count = (...wanted: UploadStatus[]) => statuses.filter((status) => wanted.includes(status)).length;
  const fix = count("refused", "failed");
  const parts = [
    count("done") ? `${count("done")} uploaded` : "",
    count("sending") ? `${count("sending")} uploading` : "",
    count("waiting") ? `${count("waiting")} waiting` : "",
    fix ? `${fix} ${fix === 1 ? "needs" : "need"} a fix` : "",
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : "";
}
