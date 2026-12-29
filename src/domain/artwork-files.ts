/**
 * Files on a digitizing order. They follow the rules for attached files (files.ts), sent in parts the same
 * way, with two differences: the office's artwork may also be an iPhone photo (HEIC), kept as it was taken,
 * and one upload has a limit in all.
 */
import { ACCEPT_ATTRIBUTE, MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD, checkFile, checkNameAndSize, safeFileName, type CheckedFile, type FileProblem } from "./files";

export { MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD };

/** All the files of one upload together: ten large phone photos fit. Each file is still at most MAX_FILE_BYTES. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

/**
 * Without JavaScript the page posts every file in one request, which Vercel refuses over about 4.5 MB
 * before it reaches the site.
 */
export const MAX_PLAIN_POST_BYTES = 4 * 1024 * 1024;

/** Artwork from the office, or a finished design from the digitizer. */
export type UploadPurpose = "artwork" | "design";

/** iPhone photos. Most browsers can't show them, so they are listed and downloaded, never shown in the page. */
const PHOTOS: Record<string, string> = { heic: "image/heic", heif: "image/heif" };
/** The brands an iPhone (or another HEIF camera) writes after "ftyp" at the start of the file. */
const PHOTO_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/**
 * What the file picker offers. Naming HEIC tells an iPhone to send the photo as taken, instead of making a
 * JPEG copy of it.
 */
export const ARTWORK_ACCEPT_ATTRIBUTE = `${ACCEPT_ATTRIBUTE},.heic,.heif,image/heic,image/heif`;

const extensionOf = (fileName: string) => (fileName.includes(".") ? (fileName.split(".").at(-1)?.toLowerCase() ?? "") : "");

/** The checks that need only a file's name and size, so they run before anything is sent. */
export function checkOrderFileName(name: string, size: number, purpose: UploadPurpose): CheckedFile | FileProblem {
  const fileName = safeFileName(name);
  const extension = extensionOf(fileName);
  const photo = purpose === "artwork" && Object.hasOwn(PHOTOS, extension) ? PHOTOS[extension] : undefined;
  if (photo === undefined) return checkNameAndSize(name, size);
  if (size === 0) return "empty";
  if (size > MAX_FILE_BYTES) return "size";
  return { kind: "image", contentType: photo, fileName };
}

/**
 * The full check, with the file's first bytes, so a renamed file is caught. `head` may be only the start
 * of the file; `size` is the whole file's size.
 */
export function checkOrderFile(name: string, head: Uint8Array, size: number, purpose: UploadPurpose): CheckedFile | FileProblem {
  const named = checkOrderFileName(name, size, purpose);
  if (typeof named === "string" || !Object.values(PHOTOS).includes(named.contentType)) return checkFile(name, head, size);
  const box = String.fromCharCode(...head.subarray(4, 12));
  return box.startsWith("ftyp") && PHOTO_BRANDS.has(box.slice(4)) ? named : "type";
}

/** Only these open in the page. Everything else, iPhone photos and SVGs included, is downloaded. */
export const showsInPage = (contentType: string) => contentType === "image/png" || contentType === "image/jpeg";

/** Why a whole upload is refused before anything is sent, or null when it may go. */
export function checkUploadTotals(sizes: number[]): "none" | "too-many" | "too-big" | null {
  if (sizes.length === 0) return "none";
  if (sizes.length > MAX_FILES_PER_UPLOAD) return "too-many";
  return sizes.reduce((total, size) => total + size, 0) > MAX_UPLOAD_BYTES ? "too-big" : null;
}
