import "server-only";

import type { IncomingEmail } from "./invoice-db";

/**
 * Reads new mail from one Gmail mailbox through the Gmail API. Read only: nothing here sends,
 * labels, archives or deletes.
 *
 * Needs GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN (an OAuth grant for the
 * mailbox with the gmail.readonly scope). GMAIL_INTAKE_LABEL picks the label to read and defaults to
 * INBOX. GMAIL_INTAKE_ADDRESS is the mailbox's own address, so the shop's own replies are skipped.
 * See docs/INVOICING.md. Not yet run against a real mailbox.
 */

const TIMEOUT_MS = 20_000;
const MAX_BODY_CHARS = 20_000;
const PAGE_SIZE = 25;
const MAX_PAGES = 4;

export function isGmailConfigured(): boolean {
  return Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN);
}

export function intakeLabel(): string {
  const label = (process.env.GMAIL_INTAKE_LABEL ?? "").trim();
  return /^[\w ./-]{1,80}$/.test(label) ? label : "INBOX";
}

export function intakeAddress(): string {
  return (process.env.GMAIL_INTAKE_ADDRESS ?? "sales@samedayemb.com").trim().toLowerCase();
}

// The two base addresses can be overridden for tests only.
const apiBase = () => `${process.env.GMAIL_BASE_URL ?? "https://gmail.googleapis.com"}/gmail/v1/users/me`;
const tokenUrl = () => process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token";

async function accessToken(): Promise<string> {
  const response = await fetch(tokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: process.env.GMAIL_CLIENT_ID ?? "",
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? "",
      refresh_token: process.env.GMAIL_REFRESH_TOKEN ?? "",
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Google sign-in failed with status ${response.status}`);
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Google sign-in returned no access token");
  return data.access_token;
}

async function get<T>(token: string, path: string): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Gmail request failed with status ${response.status}`);
  return (await response.json()) as T;
}

interface GmailPart {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPart[];
}

interface GmailMessage {
  id?: string;
  threadId?: string;
  internalDate?: string;
  payload?: GmailPart & { headers?: Array<{ name?: string; value?: string }> };
}

const decode = (data: string) => Buffer.from(data, "base64url").toString("utf8");

function findText(part: GmailPart | undefined, mimeType: string): string | null {
  if (!part) return null;
  if (part.mimeType === mimeType && part.body?.data && !part.filename) return decode(part.body.data);
  for (const child of part.parts ?? []) {
    const found = findText(child, mimeType);
    if (found !== null) return found;
  }
  return null;
}

function attachmentNames(part: GmailPart | undefined): string[] {
  if (!part) return [];
  return [...(part.filename ? [part.filename.slice(0, 120)] : []), ...(part.parts ?? []).flatMap(attachmentNames)].slice(0, 20);
}

/** Plain text from an HTML-only email. Tags are dropped; nothing is rendered. */
function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Drops the quoted copy of earlier emails that mail apps add under a reply. */
export function withoutQuotedReply(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  const cut = lines.findIndex((line) => /^On .{5,200} wrote:\s*$/.test(line.trim()) || /^-{2,}\s*Original Message\s*-{2,}$/i.test(line.trim()));
  return (cut >= 0 ? lines.slice(0, cut) : lines)
    .filter((line) => !line.trim().startsWith(">"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "Dana Lee <dana@example.com>" to its two parts. */
export function parseFrom(header: string): { name: string | null; email: string | null } {
  const match = header.match(/^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>\s*$/);
  if (match) return { name: match[1]?.trim().slice(0, 80) || null, email: match[2]?.toLowerCase().slice(0, 120) ?? null };
  const bare = header.trim().toLowerCase();
  return { name: null, email: /^[^\s@<>]+@[^\s@<>]+$/.test(bare) ? bare.slice(0, 120) : null };
}

function toEmail(message: GmailMessage): IncomingEmail | null {
  if (!message.id || !message.threadId) return null;
  const header = (name: string) => message.payload?.headers?.find((entry) => entry.name?.toLowerCase() === name)?.value ?? "";
  const from = parseFrom(header("from"));
  const plain = findText(message.payload, "text/plain");
  const html = plain === null ? findText(message.payload, "text/html") : null;
  const body = withoutQuotedReply(plain ?? (html !== null ? htmlToText(html) : "")).slice(0, MAX_BODY_CHARS);
  const received = Number(message.internalDate);
  return {
    messageId: message.id,
    threadId: message.threadId,
    fromName: from.name,
    fromEmail: from.email,
    subject: header("subject").replace(/\s+/g, " ").trim().slice(0, 200) || null,
    body,
    attachments: attachmentNames(message.payload),
    receivedAt: Number.isFinite(received) && received > 0 ? new Date(received) : new Date(),
  };
}

/**
 * Messages under the intake label that arrived after `since`, oldest first, leaving out ones that
 * `skip` says were already handled and anything the mailbox itself sent.
 */
export async function fetchNewEmails(since: Date, skip: (messageId: string) => Promise<boolean>): Promise<IncomingEmail[]> {
  const token = await accessToken();
  const query = `label:${intakeLabel().replace(/\s+/g, "-")} after:${Math.floor(since.getTime() / 1000)}`;
  const ids: string[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ q: query, maxResults: String(PAGE_SIZE) });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await get<{ messages?: Array<{ id?: string }>; nextPageToken?: string }>(token, `/messages?${params}`);
    for (const entry of list.messages ?? []) if (entry.id && /^[A-Za-z0-9_-]{1,64}$/.test(entry.id)) ids.push(entry.id);
    pageToken = list.nextPageToken;
    if (!pageToken) break;
  }

  const emails: IncomingEmail[] = [];
  const own = intakeAddress();
  for (const id of ids) {
    if (await skip(id)) continue;
    const email = toEmail(await get<GmailMessage>(token, `/messages/${id}?format=full`));
    if (email === null || email.fromEmail === own) continue;
    // Gmail's "after:" works to the day in some cases, so check the exact time too.
    if (email.receivedAt.getTime() < since.getTime()) continue;
    emails.push(email);
  }
  return emails.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
}

// ---------------------------------------------------------------------------
// The county's daily FBN report (see src/server/fbn-leads.ts)
// ---------------------------------------------------------------------------

/** The largest report file read. A real day is a few kilobytes. */
const MAX_REPORT_BYTES = 2_000_000;

export interface FbnReportEmail {
  messageId: string;
  receivedAt: Date;
  /** The CSV text, or null when the email had no usable "FBN Listing.csv". */
  csv: string | null;
}

function findAttachment(part: GmailPart | undefined, name: RegExp): GmailPart | null {
  if (!part) return null;
  if (part.filename && name.test(part.filename.trim()) && part.body?.attachmentId) return part;
  for (const child of part.parts ?? []) {
    const found = findAttachment(child, name);
    if (found) return found;
  }
  return null;
}

/**
 * County report emails from the last `days` days that `skip` does not already know, oldest first. Only an
 * email whose From address and subject are exactly the county's is returned; read only, like the rest of
 * this file.
 */
export async function fetchFbnReports(
  match: { sender: string; subject: RegExp; attachment: RegExp },
  days: number,
  skip: (messageId: string) => Promise<boolean>,
): Promise<FbnReportEmail[]> {
  const token = await accessToken();
  const params = new URLSearchParams({ q: `from:${match.sender} subject:"FBN Listing" newer_than:${days}d`, maxResults: "50" });
  const list = await get<{ messages?: Array<{ id?: string }> }>(token, `/messages?${params}`);
  const reports: FbnReportEmail[] = [];
  for (const entry of list.messages ?? []) {
    const id = entry.id;
    if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || (await skip(id))) continue;
    const message = await get<GmailMessage>(token, `/messages/${id}?format=full`);
    const header = (name: string) => message.payload?.headers?.find((item) => item.name?.toLowerCase() === name)?.value ?? "";
    const from = parseFrom(header("from"));
    if (from.email !== match.sender || !match.subject.test(header("subject").trim())) continue;
    const received = Number(message.internalDate);
    const receivedAt = Number.isFinite(received) && received > 0 ? new Date(received) : new Date();
    const part = findAttachment(message.payload, match.attachment);
    const attachmentId = part?.body?.attachmentId ?? "";
    if (!part || !/^[A-Za-z0-9_-]{1,2000}$/.test(attachmentId) || (part.body?.size ?? 0) > MAX_REPORT_BYTES) {
      reports.push({ messageId: id, receivedAt, csv: null });
      continue;
    }
    const attachment = await get<{ data?: string; size?: number }>(token, `/messages/${id}/attachments/${attachmentId}`);
    const bytes = Buffer.from(attachment.data ?? "", "base64url");
    reports.push({ messageId: id, receivedAt, csv: bytes.length > 0 && bytes.length <= MAX_REPORT_BYTES ? bytes.toString("utf8") : null });
  }
  return reports.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
}
