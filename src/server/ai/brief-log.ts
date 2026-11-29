import "server-only";

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { recordQuoteFile } from "@/server/db";

/**
 * Image storage for a chat: data/uploads/<chat id>/ holds the customer's logo
 * and the AI previews, and each file is recorded in the database
 * (src/server/db.ts). Local-only stopgap: move to real file storage before the
 * site goes public.
 */

const UPLOADS_DIR = path.join(process.cwd(), "data", "uploads");
const CONVERSATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function uploadDir(conversationId: string): string {
  // The id is used in a file path, so it must be a plain UUID.
  if (!CONVERSATION_ID_PATTERN.test(conversationId)) throw new Error("Invalid conversation id");
  return path.join(UPLOADS_DIR, conversationId);
}

export async function countMockups(conversationId: string): Promise<number> {
  try {
    return (await readdir(uploadDir(conversationId))).filter((name) => name.startsWith("mockup-")).length;
  } catch {
    return 0;
  }
}

export async function saveMockupFiles(conversationId: string, logoPng: Buffer, mockupJpeg: Buffer): Promise<void> {
  const dir = uploadDir(conversationId);
  await mkdir(dir, { recursive: true });
  const mockupName = `mockup-${(await countMockups(conversationId)) + 1}.jpg`;
  await writeFile(path.join(dir, "logo.png"), logoPng);
  await writeFile(path.join(dir, mockupName), mockupJpeg);
  recordQuoteFile(conversationId, "logo.png", "logo");
  recordQuoteFile(conversationId, mockupName, "mockup");
}

/** Reads one stored image for the back office. The caller checks the admin session and that the file belongs to the quote. */
export async function readUpload(conversationId: string, fileName: string): Promise<Buffer | null> {
  if (!/^(logo\.png|mockup-\d{1,3}\.jpg)$/.test(fileName)) return null;
  try {
    return await readFile(path.join(uploadDir(conversationId), fileName));
  } catch {
    return null;
  }
}
