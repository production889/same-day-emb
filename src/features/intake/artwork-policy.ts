/**
 * Artwork selection policy for the Phase 1 demo.
 *
 * Phase 1 never reads, uploads or stores artwork: only the file's name, size
 * and declared type are inspected, in the browser, and nothing leaves the
 * device. These checks are a usability aid. Declared MIME types and extensions
 * are attacker-controlled, so the real upload service must re-validate content
 * server-side (magic bytes, re-encoding, malware scan) — see docs/SECURITY.md.
 *
 * SVG, AI, EPS and embroidery formats are intentionally absent from the
 * allowlist until server-side sanitisation exists for them.
 */

export interface ArtworkFileMeta {
  name: string;
  size: number;
  type: string;
}

export interface AllowedArtworkType {
  label: string;
  mime: string;
  extensions: readonly string[];
}

export const ARTWORK_POLICY = {
  maxFiles: 3,
  maxBytesPerFile: 10 * 1024 * 1024,
  maxNameLength: 120,
  allowedTypes: [
    { label: "PNG", mime: "image/png", extensions: [".png"] },
    { label: "JPG", mime: "image/jpeg", extensions: [".jpg", ".jpeg"] },
    { label: "PDF", mime: "application/pdf", extensions: [".pdf"] },
  ] as readonly AllowedArtworkType[],
} as const;

export const ARTWORK_ACCEPT_ATTRIBUTE = ARTWORK_POLICY.allowedTypes
  .flatMap((type) => [type.mime, ...type.extensions])
  .join(",");

export const ARTWORK_POLICY_SUMMARY = `PNG, JPG or PDF. Up to ${ARTWORK_POLICY.maxFiles} files, ${formatBytes(
  ARTWORK_POLICY.maxBytesPerFile,
)} each.`;

export interface ArtworkRejection {
  name: string;
  reason: string;
}

export interface ArtworkSelectionResult {
  accepted: ArtworkFileMeta[];
  rejected: ArtworkRejection[];
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

/** Both the declared MIME type and the extension must agree with one allowlist entry. */
export function isAllowedArtworkType(file: ArtworkFileMeta): boolean {
  const extension = extensionOf(file.name);
  return ARTWORK_POLICY.allowedTypes.some(
    (type) => type.mime === file.type && type.extensions.includes(extension),
  );
}

export function validateArtworkSelection(
  existing: readonly ArtworkFileMeta[],
  incoming: readonly ArtworkFileMeta[],
): ArtworkSelectionResult {
  const accepted: ArtworkFileMeta[] = [];
  const rejected: ArtworkRejection[] = [];
  const allowedLabels = ARTWORK_POLICY.allowedTypes.map((type) => type.label).join(", ");

  for (const file of incoming) {
    const name = displayFileName(file.name);
    const isDuplicate = [...existing, ...accepted].some(
      (other) => other.name === file.name && other.size === file.size,
    );

    if (isDuplicate) {
      rejected.push({ name, reason: "Already added." });
    } else if (!isAllowedArtworkType(file)) {
      rejected.push({ name, reason: `File type isn't supported. Use ${allowedLabels}.` });
    } else if (file.size <= 0) {
      rejected.push({ name, reason: "File is empty." });
    } else if (file.size > ARTWORK_POLICY.maxBytesPerFile) {
      rejected.push({
        name,
        reason: `Larger than ${formatBytes(ARTWORK_POLICY.maxBytesPerFile)}.`,
      });
    } else if (existing.length + accepted.length >= ARTWORK_POLICY.maxFiles) {
      rejected.push({
        name,
        reason: `Limit is ${ARTWORK_POLICY.maxFiles} files. Remove one to add this.`,
      });
    } else {
      accepted.push({ name: file.name, size: file.size, type: file.type });
    }
  }

  return { accepted, rejected };
}

/** File names are untrusted text: strip control characters and cap the length. */
export function displayFileName(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").trim();
  const safe = cleaned.length > 0 ? cleaned : "Unnamed file";
  if (safe.length <= ARTWORK_POLICY.maxNameLength) return safe;
  return `${safe.slice(0, ARTWORK_POLICY.maxNameLength - 1)}…`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const megabytes = bytes / (1024 * 1024);
  return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} MB`;
}
