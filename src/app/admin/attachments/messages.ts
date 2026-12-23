import { MAX_FILES_PER_UPLOAD, MAX_FILE_BYTES, type FileProblem } from "@/domain/files";

export const MAX_FILE_MB = MAX_FILE_BYTES / 1024 / 1024;

export const TOO_MANY = `Up to ${MAX_FILES_PER_UPLOAD} files at a time.`;

export const PROBLEMS: Record<FileProblem, string> = {
  empty: "Pick a file first.",
  type: "That file type isn't allowed. Use PNG, JPG, PDF, an embroidery file (DST, EMB, PES…) or vector art (AI, EPS, SVG).",
  size: `That file is over ${MAX_FILE_MB} MB. Make it smaller or send a link in the notes.`,
};
