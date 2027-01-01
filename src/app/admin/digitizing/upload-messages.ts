import { MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD, MAX_PLAIN_POST_BYTES, MAX_UPLOAD_BYTES } from "@/domain/artwork-files";
import type { UploadResult } from "@/server/digitizing-db";

const MB = 1024 * 1024;
export const LIMITS_TEXT = `Up to ${MAX_FILES_PER_UPLOAD} files, ${MAX_FILE_BYTES / MB} MB each and ${MAX_UPLOAD_BYTES / MB} MB in all.`;

/** What the page says when an upload is refused. Nothing of a refused upload is kept. */
export const UPLOAD_PROBLEMS: Record<Exclude<UploadResult, "ok" | "ok-not-emailed">, string> = {
  none: "Pick a file first.",
  empty: "The file is empty.",
  "too-many": `Up to ${MAX_FILES_PER_UPLOAD} files at a time. Nothing was uploaded.`,
  "too-big": `Those files are over ${MAX_UPLOAD_BYTES / MB} MB together. Send them in two goes. Nothing was uploaded.`,
  size: `That file is over ${MAX_FILE_BYTES / MB} MB. Nothing was uploaded.`,
  type: "That file type isn't allowed. Use PNG, JPG, an iPhone photo (HEIC), PDF, an embroidery file or vector art.",
  "no-dst": "Add a DST the machines can read. Nothing was uploaded.",
  incomplete: "Part of a file did not arrive. Nothing was uploaded. Try again.",
  gone: "The upload ran out of time. Nothing was uploaded. Try again.",
  "not-found": "That order couldn't be found any more.",
  "not-allowed": "This order has moved on, so nothing was uploaded. Reload the page to see how it stands.",
  "newer-version": "A newer version just came in. Reload the page.",
  missing: "Something is missing. Reload the page.",
  "no-digitizer": "This order needs a digitizer first.",
  "bad-digitizer": "That digitizer's login is turned off.",
};

/** For the page without JavaScript, which posts every file in one request. */
export const PLAIN_TOO_BIG = `Those files are over ${MAX_PLAIN_POST_BYTES / MB} MB together, which only works with JavaScript on. Nothing was uploaded.`;
