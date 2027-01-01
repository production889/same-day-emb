import "server-only";

import { randomUUID } from "node:crypto";

import type { PoolClient } from "pg";

import { autoTitle, digitizerCanSee, mayDo, missingToSend, versionedName, type OrderAction, type OrderStatus } from "@/domain/digitizing";
import { readDst } from "@/domain/dst";
import { checkOrderFile, checkOrderFileName, checkUploadTotals, MAX_FILES_PER_UPLOAD, type UploadPurpose } from "@/domain/artwork-files";
import { designName, extensionOf, SIZE_BOUNDS, STITCH_BOUNDS, type LibrarySort, type LibraryView } from "@/domain/design-library";
import { LIBRARY_OWNER_ID, partCount, partSize, safeFileName, type FileKind, type FileProblem } from "@/domain/files";
import { jobRef } from "@/domain/production";
import { isOfficeRole } from "@/domain/staff";

import { requireAdmin, requireDigitizing, type CurrentUser } from "./auth";
import { pool } from "./db";
import { sendDigitizerEmail, sendOfficeDigitizingEmail } from "./notify";
import { listJobs } from "./production-db";

/**
 * Digitizing orders, their files and the design library. Every exported function checks who is asking
 * itself. The office sees everything. A digitizer only ever gets orders sent to them, through
 * DigitizerOrder, which has no customer, quote or price in it.
 */

// ---------------------------------------------------------------------------
// Reading orders
// ---------------------------------------------------------------------------

/** What anyone who may open the order gets. */
export interface DigitizerOrder {
  id: string;
  number: string;
  status: OrderStatus;
  title: string;
  placement: string | null;
  garment: string | null;
  widthIn: number | null;
  heightIn: number | null;
  due: string | null;
  instructions: string | null;
  updatedAt: string;
  /** The newest version sent back, or null. */
  version: number | null;
}

/** The office also sees whose it is and who is doing it. */
export interface OfficeOrder extends DigitizerOrder {
  quoteId: string | null;
  customerId: string | null;
  customer: string | null;
  jobDue: string | null;
  digitizerId: string | null;
  digitizerName: string | null;
}

interface OrderRow {
  id: string;
  number: string;
  status: OrderStatus;
  title: string;
  placement: string | null;
  garment: string | null;
  width_in: number | null;
  height_in: number | null;
  due: string | null;
  instructions: string | null;
  updated_at: Date;
  version: number | null;
  quote_id: string | null;
  customer_id: string | null;
  customer: string | null;
  job_due: string | null;
  digitizer_id: string | null;
  digitizer_name: string | null;
}

const ORDER_SELECT = `
  SELECT d.id::text, d.number::text, d.status, d.title, d.placement, d.garment, d.width_in, d.height_in, d.due::text, d.instructions, d.updated_at,
    (SELECT max(f.version) FROM digitizing_files f WHERE f.order_id = d.id) AS version,
    d.quote_id::text, d.customer_id::text, coalesce(q.company_name, q.customer_name, c.company, c.name, c.email) AS customer, q.requested_date AS job_due,
    d.digitizer_id::text, s.name AS digitizer_name
  FROM digitizing_orders d
  LEFT JOIN quotes q ON q.id = d.quote_id
  LEFT JOIN customers c ON c.id = d.customer_id
  LEFT JOIN staff s ON s.id = d.digitizer_id`;

/** Copied field by field, so a new column never reaches a digitizer by accident. */
function forDigitizer(row: OrderRow): DigitizerOrder {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    title: row.title,
    placement: row.placement,
    garment: row.garment,
    widthIn: row.width_in,
    heightIn: row.height_in,
    due: row.due,
    instructions: row.instructions,
    updatedAt: row.updated_at.toISOString(),
    version: row.version,
  };
}

const forOffice = (row: OrderRow): OfficeOrder => ({
  ...forDigitizer(row),
  quoteId: row.quote_id,
  customerId: row.customer_id,
  customer: row.customer,
  jobDue: row.job_due,
  digitizerId: row.digitizer_id,
  digitizerName: row.digitizer_name,
});

export interface OrderFile {
  id: string;
  version: number | null;
  file_name: string;
  kind: FileKind;
  content_type: string;
  size: number;
  created_at: Date;
}

export interface OrderEvent {
  id: string;
  created_at: Date;
  kind: string;
  version: number | null;
  author_name: string;
  body: string | null;
}

async function readOrder(id: string): Promise<OrderRow | null> {
  return (await (await pool()).query<OrderRow>(`${ORDER_SELECT} WHERE d.id = $1`, [id])).rows[0] ?? null;
}

const canSee = (user: CurrentUser, row: OrderRow) => isOfficeRole(user.role) || (user.role === "digitizer" && digitizerCanSee({ status: row.status, digitizerId: row.digitizer_id }, user.staffId));

/** The order, if this person may open it. */
async function openOrder(user: CurrentUser, id: string): Promise<OrderRow | null> {
  const row = await readOrder(id);
  return row !== null && canSee(user, row) ? row : null;
}

/** One order with its files and history. `office` is null for a digitizer. Null when it isn't theirs to open. */
export async function getOrder(id: string): Promise<{ order: DigitizerOrder; office: OfficeOrder | null; files: OrderFile[]; events: OrderEvent[] } | null> {
  const user = await requireDigitizing();
  const row = await openOrder(user, id);
  if (row === null) return null;
  const database = await pool();
  const [files, events] = await Promise.all([
    database.query<OrderFile>("SELECT id::text, version, file_name, kind, content_type, size, created_at FROM digitizing_files WHERE order_id = $1 ORDER BY version NULLS FIRST, created_at, file_name", [id]),
    database.query<OrderEvent>("SELECT id::text, created_at, kind, version, author_name, body FROM digitizing_events WHERE order_id = $1 ORDER BY id", [id]),
  ]);
  return { order: forDigitizer(row), office: isOfficeRole(user.role) ? forOffice(row) : null, files: files.rows, events: events.rows };
}

/** Finished orders stay on the board this long. */
const DONE_DAYS = 30;

/** The office's board: every open order and the ones approved lately. Makes orders for new jobs first. */
export async function listOfficeOrders(): Promise<OfficeOrder[]> {
  await requireAdmin();
  await syncOrders();
  const result = await (await pool()).query<OrderRow>(
    `${ORDER_SELECT} WHERE d.status IN ('new', 'sent', 'review', 'revision') OR (d.status = 'approved' AND d.approved_at > now() - make_interval(days => $1))
      ORDER BY d.due NULLS LAST, d.number LIMIT 1000`,
    [DONE_DAYS],
  );
  return result.rows.map(forOffice);
}

/** The signed-in digitizer's own orders. */
export async function listMyOrders(): Promise<DigitizerOrder[]> {
  const user = await requireDigitizing();
  if (user.staffId === null) return [];
  const result = await (await pool()).query<OrderRow>(
    `${ORDER_SELECT} WHERE d.digitizer_id = $1 AND d.status IN ('sent', 'revision', 'review', 'approved') ORDER BY d.due NULLS LAST, d.number LIMIT 500`,
    [user.staffId],
  );
  return result.rows.map(forDigitizer);
}

/** The number beside Digitizing in the menu: for the office, orders to send or review; for a digitizer, their work. */
export async function countDigitizing(user: CurrentUser): Promise<number> {
  const office = isOfficeRole(user.role);
  const result = await (await pool()).query<{ n: number }>(
    office
      ? "SELECT count(*)::int AS n FROM digitizing_orders WHERE status IN ('new', 'review')"
      : "SELECT count(*)::int AS n FROM digitizing_orders WHERE digitizer_id = $1 AND status IN ('sent', 'revision')",
    office ? [] : [user.staffId],
  );
  return result.rows[0]?.n ?? 0;
}

export async function listOrdersForQuote(quoteId: string): Promise<OfficeOrder[]> {
  await requireAdmin();
  return (await (await pool()).query<OrderRow>(`${ORDER_SELECT} WHERE d.quote_id = $1 ORDER BY d.number`, [quoteId])).rows.map(forOffice);
}

export async function listDigitizers(): Promise<Array<{ id: string; name: string; email: string | null }>> {
  await requireAdmin();
  return (await (await pool()).query<{ id: string; name: string; email: string | null }>("SELECT id::text, name, email FROM staff WHERE active AND role = 'digitizer' ORDER BY lower(name)")).rows;
}

// ---------------------------------------------------------------------------
// Making orders
// ---------------------------------------------------------------------------

interface QuoteFields {
  id: string;
  company_name: string | null;
  garment_color: string | null;
  product: string | null;
  placement: string | null;
}

async function insertForQuote(quoteId: string, auto: boolean): Promise<string | null> {
  const database = await pool();
  const quote = (await database.query<QuoteFields>("SELECT id::text, company_name, garment_color, product, placement FROM quotes WHERE id = $1 AND status IN ('approved', 'paid')", [quoteId])).rows[0];
  if (!quote) return null;
  const garment = [quote.garment_color, quote.product].filter(Boolean).join(" ") || null;
  return transaction(async (client) => {
    const id = randomUUID();
    const made = await client.query(
      "INSERT INTO digitizing_orders (id, auto, quote_id, title, placement, garment) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING",
      [id, auto, quoteId, autoTitle(quote.company_name, jobRef(quote.id)), quote.placement, garment],
    );
    if (made.rowCount !== 1) return null;
    // The logo the customer uploaded in the chat goes along. Other files on a quote can hold prices, so staff pick those.
    await client.query(
      `INSERT INTO digitizing_files (id, order_id, file_name, kind, content_type, size, bytes)
       SELECT gen_random_uuid(), $1, file_name, 'image', content_type, length(bytes), bytes FROM quote_files
        WHERE quote_id = $2 AND kind = 'logo' AND content_type IN ('image/png', 'image/jpeg')`,
      [id, quoteId],
    );
    return id;
  });
}

/**
 * Gives every embroidery job that is waiting on its DST an order, and takes away untouched ones whose job no
 * longer needs it (a DST was attached by hand, or the job moved department). Safe to run on every load.
 */
async function syncOrders(): Promise<void> {
  const { jobs } = await listJobs();
  const needed = jobs.filter((job) => job.phase === "waiting" && job.waiting.includes("needs-dst")).map((job) => job.quoteId);
  const database = await pool();
  await database.query("DELETE FROM digitizing_orders WHERE auto AND status = 'new' AND quote_id IS NOT NULL AND quote_id <> ALL($1::uuid[])", [needed]);
  const missing = await database.query<{ id: string }>(
    "SELECT n.id::text FROM unnest($1::uuid[]) AS n(id) WHERE NOT EXISTS (SELECT 1 FROM digitizing_orders d WHERE d.quote_id = n.id)",
    [needed],
  );
  for (const { id } of missing.rows) await insertForQuote(id, true);
}

/**
 * A new order by hand: for a quote (a second logo, say), for a customer, or a sample with no customer at all,
 * named by staff. Null when there is no such quote or customer.
 */
export async function createOrder(owner: { quoteId: string } | { customerId: string } | { sampleTitle: string }): Promise<string | null> {
  await requireAdmin();
  if ("quoteId" in owner) return insertForQuote(owner.quoteId, false);
  const id = randomUUID();
  if ("sampleTitle" in owner) {
    await (await pool()).query("INSERT INTO digitizing_orders (id, title) VALUES ($1, $2)", [id, owner.sampleTitle]);
    return id;
  }
  const made = await (await pool()).query(
    "INSERT INTO digitizing_orders (id, customer_id, title) SELECT $1, c.id, CASE WHEN coalesce(btrim(c.company), '') = '' THEN 'New logo' ELSE left(btrim(c.company), 80) || ' logo' END FROM customers c WHERE c.id = $2",
    [id, owner.customerId],
  );
  return made.rowCount === 1 ? id : null;
}

/** Customers whose name, company or email contains the words, for picking who an order is for. */
export async function findCustomers(words: string): Promise<Array<{ id: string; name: string | null; company: string | null; email: string | null }>> {
  await requireAdmin();
  const result = await (await pool()).query<{ id: string; name: string | null; company: string | null; email: string | null }>(
    `SELECT id::text, name, company, email FROM customers WHERE concat_ws(' ', name, company, email) ILIKE $1 ORDER BY lower(coalesce(company, name, email, '')) LIMIT 25`,
    [likeWords(words)],
  );
  return result.rows;
}

const likeWords = (words: string) => `%${words.trim().replace(/[\\%_]/g, "\\$&").replace(/\s+/g, "%")}%`;

// ---------------------------------------------------------------------------
// Changing orders
// ---------------------------------------------------------------------------

export type OrderResult = "ok" | "ok-not-emailed" | "not-found" | "not-allowed" | "newer-version" | "missing" | "no-digitizer" | "no-dst" | "bad-digitizer";

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Locks the order, checks the person may do this to it now, then does it. The lock means two people pressing
 * buttons at once are handled one after the other, each against what the order really is by then.
 */
async function change<R extends string = OrderResult>(
  user: CurrentUser,
  id: string,
  action: OrderAction,
  work: (client: PoolClient, order: OrderRow) => Promise<R>,
): Promise<{ result: R | "not-found" | "not-allowed"; order: OrderRow | null }> {
  return transaction(async (client) => {
    await client.query("SELECT 1 FROM digitizing_orders WHERE id = $1 FOR UPDATE", [id]);
    const order = (await client.query<OrderRow>(`${ORDER_SELECT} WHERE d.id = $1`, [id])).rows[0];
    if (!order || !canSee(user, order)) return { result: "not-found" as const, order: null };
    if (!mayDo(user.role, action, order.status)) return { result: "not-allowed" as const, order };
    return { result: await work(client, order), order };
  });
}

const record = (client: PoolClient, orderId: string, user: CurrentUser, kind: string, version: number | null = null, body: string | null = null) =>
  client.query("INSERT INTO digitizing_events (order_id, kind, version, author_name, body) VALUES ($1, $2, $3, $4, $5)", [orderId, kind, version, isOfficeRole(user.role) ? "Same Day Embroidery" : user.name, body]);

const setStatus = (client: PoolClient, orderId: string, status: OrderStatus) =>
  client.query(
    `UPDATE digitizing_orders SET status = $2, auto = false, updated_at = now(),
       sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END, approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE NULL END WHERE id = $1`,
    [orderId, status],
  );

export interface OrderDetails {
  digitizerId: string | null;
  title: string;
  placement: string | null;
  garment: string | null;
  widthIn: number | null;
  heightIn: number | null;
  due: string | null;
  instructions: string | null;
}

/** Saves what the digitizer reads. `send` also sends a new order out. Moving a sent order to someone else tells them. */
export async function saveOrder(id: string, details: OrderDetails, send: boolean): Promise<OrderResult> {
  const user = await requireAdmin();
  let tell: "sent" | null = null;
  const { result } = await change(user, id, send ? "send" : "edit", async (client, order) => {
    if (details.digitizerId !== null && details.digitizerId !== order.digitizer_id) {
      const known = await client.query("SELECT 1 FROM staff WHERE id = $1 AND active AND role = 'digitizer'", [details.digitizerId]);
      if (known.rowCount !== 1) return "bad-digitizer";
    }
    // An order that is out always has someone doing it.
    if (order.status !== "new" && details.digitizerId === null) return "no-digitizer";
    await client.query(
      `UPDATE digitizing_orders SET auto = false, updated_at = now(), digitizer_id = $2, title = $3, placement = $4, garment = $5,
         width_in = $6, height_in = $7, due = $8, instructions = $9 WHERE id = $1`,
      [id, details.digitizerId, details.title, details.placement, details.garment, details.widthIn, details.heightIn, details.due, details.instructions],
    );
    if (send) {
      const artwork = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM digitizing_files WHERE order_id = $1 AND version IS NULL", [id]);
      // The details are kept either way, so nothing typed is lost.
      if (missingToSend(details, artwork.rows[0]?.n ?? 0).length > 0) return "missing";
      await setStatus(client, id, "sent");
      await record(client, id, user, "sent");
      tell = "sent";
    } else if ((order.status === "sent" || order.status === "revision") && details.digitizerId !== order.digitizer_id) {
      tell = "sent";
    }
    return "ok";
  });
  return result === "ok" && tell !== null ? emailDigitizer(id, tell, null) : result;
}

export interface NewFile {
  fileName: string;
  kind: FileKind;
  contentType: string;
  bytes: Uint8Array;
}

const insertFile = (client: PoolClient, orderId: string, version: number | null, file: NewFile) =>
  client.query("INSERT INTO digitizing_files (id, order_id, version, file_name, kind, content_type, size, bytes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [
    randomUUID(),
    orderId,
    version,
    file.fileName,
    file.kind,
    file.contentType,
    file.bytes.byteLength,
    Buffer.from(file.bytes),
  ]);

const touch = (client: PoolClient, orderId: string) => client.query("UPDATE digitizing_orders SET auto = false, updated_at = now() WHERE id = $1", [orderId]);

/** The office adds artwork for the digitizer to work from. */
export async function addArtwork(id: string, files: NewFile[]): Promise<OrderResult> {
  const user = await requireAdmin();
  return (
    await change(user, id, "edit", async (client) => {
      for (const file of files) await insertFile(client, id, null, file);
      await touch(client, id);
      return "ok";
    })
  ).result;
}

/** Files on the order's quote or customer that could be the artwork. Staff pick which go to the digitizer. */
export async function listArtworkChoices(order: OfficeOrder): Promise<Array<{ id: string; file_name: string; kind: FileKind }>> {
  await requireAdmin();
  const result = await (await pool()).query<{ id: string; file_name: string; kind: FileKind }>(
    `SELECT a.id::text, a.file_name, a.kind FROM attachments a
      WHERE ((a.owner_type = 'quote' AND a.owner_id = $2::uuid) OR (a.owner_type = 'customer' AND a.owner_id = $3::uuid)) AND a.kind <> 'embroidery'
        AND NOT EXISTS (SELECT 1 FROM digitizing_files f WHERE f.order_id = $1 AND f.version IS NULL AND f.file_name = a.file_name AND f.size = a.size)
      ORDER BY a.created_at DESC LIMIT 50`,
    [order.id, order.quoteId, order.customerId],
  );
  return result.rows;
}

/** Copies chosen files from the order's own quote or customer. Files of anyone else are ignored. */
export async function copyArtwork(id: string, attachmentIds: string[]): Promise<OrderResult> {
  const user = await requireAdmin();
  return (
    await change(user, id, "edit", async (client, order) => {
      await client.query(
        `INSERT INTO digitizing_files (id, order_id, file_name, kind, content_type, size, bytes)
         SELECT gen_random_uuid(), $1, a.file_name, a.kind, a.content_type, a.size, a.bytes FROM attachments a
          WHERE a.id = ANY($2::uuid[]) AND a.kind <> 'embroidery'
            AND ((a.owner_type = 'quote' AND a.owner_id = $3::uuid) OR (a.owner_type = 'customer' AND a.owner_id = $4::uuid))`,
        [id, attachmentIds, order.quote_id, order.customer_id],
      );
      await touch(client, id);
      return "ok";
    })
  ).result;
}

/** Takes artwork off an order. Versions the digitizer sent are never removed. */
export async function removeArtwork(id: string, fileId: string): Promise<OrderResult> {
  const user = await requireAdmin();
  return (
    await change(user, id, "edit", async (client) => {
      const removed = await client.query("DELETE FROM digitizing_files WHERE id = $1 AND order_id = $2 AND version IS NULL", [fileId, id]);
      await touch(client, id);
      return removed.rowCount === 1 ? "ok" : "not-found";
    })
  ).result;
}

/** A finished design comes in: one new version, which must hold a DST the shop's machines can run. */
export async function submitVersion(id: string, files: NewFile[], note: string | null): Promise<OrderResult> {
  const user = await requireDigitizing();
  const designs = files.filter((file) => file.fileName.toLowerCase().endsWith(".dst"));
  const { result } = await change(user, id, "submit", async (client, order) => {
    if (designs.length === 0 || designs.some((file) => readDst(file.bytes) === null)) return "no-dst";
    const version = (order.version ?? 0) + 1;
    for (const file of files) await insertFile(client, id, version, file);
    await setStatus(client, id, "review");
    await record(client, id, user, "submitted", version, note);
    return "ok";
  });
  if (result !== "ok" || isOfficeRole(user.role)) return result;
  return emailOffice(id, "submitted", note);
}

// ---------------------------------------------------------------------------
// Files sent in parts
// ---------------------------------------------------------------------------

/*
 * Vercel refuses a request over about 4.5 MB, so the page sends each file in parts: start it, send its
 * parts, then finish all the files of one upload together. Finishing is what adds them, all or none, under
 * the same checks as any change to the order. Each step checks who is asking and that the order is theirs.
 */

/** Why an upload in parts was refused. FileProblem names the file in `fileName`. */
export type UploadResult = OrderResult | FileProblem | "gone" | "incomplete" | "none" | "too-many" | "too-big";

const actionFor = (purpose: UploadPurpose): OrderAction => (purpose === "design" ? "submit" : "edit");
const starter = (user: CurrentUser) => user.staffId ?? "owner";

/** Starts one file of an upload. Its name, size and the order are checked before any of it is sent. */
export async function startOrderUpload(id: string, purpose: UploadPurpose, name: string, size: number): Promise<{ uploadId: string } | { result: UploadResult }> {
  const user = await requireDigitizing();
  const order = await openOrder(user, id);
  if (order === null) return { result: "not-found" };
  if (!mayDo(user.role, actionFor(purpose), order.status)) return { result: "not-allowed" };
  const checked = checkOrderFileName(name, size, purpose);
  if (typeof checked === "string") return { result: checked };
  const database = await pool();
  await database.query("DELETE FROM digitizing_uploads WHERE created_at < now() - interval '1 day'");
  const uploadId = randomUUID();
  await database.query("INSERT INTO digitizing_uploads (id, order_id, purpose, started_by, file_name, size) VALUES ($1, $2, $3, $4, $5, $6)", [uploadId, id, purpose, starter(user), checked.fileName, size]);
  return { uploadId };
}

/** Keeps one part of a file. Sending the same part again replaces it, so a retry is safe. */
export async function saveOrderUploadPart(id: string, uploadId: string, part: number, bytes: Uint8Array): Promise<"saved" | "wrong-size" | UploadResult> {
  const user = await requireDigitizing();
  if ((await openOrder(user, id)) === null) return "not-found";
  const database = await pool();
  const upload = (await database.query<{ size: number }>("SELECT size FROM digitizing_uploads WHERE id = $1 AND order_id = $2 AND started_by = $3", [uploadId, id, starter(user)])).rows[0];
  if (!upload) return "gone";
  if (part >= partCount(upload.size) || bytes.byteLength !== partSize(upload.size, part)) return "wrong-size";
  await database.query("INSERT INTO digitizing_upload_parts (upload_id, part, bytes) VALUES ($1, $2, $3) ON CONFLICT (upload_id, part) DO UPDATE SET bytes = EXCLUDED.bytes", [uploadId, part, Buffer.from(bytes)]);
  return "saved";
}

interface UploadRow {
  id: string;
  purpose: UploadPurpose;
  started_by: string;
  file_name: string;
  size: number;
  parts: number;
  received: number;
  head: Buffer | null;
}

/**
 * Adds every file of one upload: artwork, or one new version of the design. The files take their uploads'
 * ids, so finishing again after a lost answer adds nothing twice. A refused upload is cleared, so nothing
 * of it is kept.
 */
export async function finishOrderUpload(id: string, purpose: UploadPurpose, uploadIds: string[], note: string | null): Promise<{ result: UploadResult; fileName?: string }> {
  const user = await requireDigitizing();
  const ids = [...new Set(uploadIds)];
  if (ids.length === 0) return { result: "none" };
  if (ids.length > MAX_FILES_PER_UPLOAD) return { result: "too-many" };
  let fileName: string | undefined;
  let added = false;
  const { result } = await change<UploadResult>(user, id, actionFor(purpose), async (client, order) => {
    const uploads = (
      await client.query<UploadRow>(
        `SELECT u.id::text, u.purpose, u.started_by, u.file_name, u.size, count(p.part)::int AS parts, coalesce(sum(length(p.bytes)), 0)::int AS received,
           (SELECT substring(bytes FROM 1 FOR 16) FROM digitizing_upload_parts WHERE upload_id = u.id AND part = 0) AS head
         FROM digitizing_uploads u LEFT JOIN digitizing_upload_parts p ON p.upload_id = u.id
         WHERE u.id = ANY($1::uuid[]) AND u.order_id = $2 GROUP BY u.id ORDER BY array_position($1::uuid[], u.id)`,
        [ids, id],
      )
    ).rows;
    if (uploads.length === 0) {
      const done = await client.query("SELECT 1 FROM digitizing_files WHERE id = ANY($1::uuid[]) AND order_id = $2", [ids, id]);
      return done.rowCount === ids.length ? "ok" : "gone";
    }
    if (uploads.length !== ids.length || uploads.some((upload) => upload.purpose !== purpose || upload.started_by !== starter(user))) return "gone";
    /** Refuses the whole upload and clears it, so nothing of it is kept. */
    const refuseAll = async <P extends UploadResult>(problem: P, name?: string): Promise<P> => {
      fileName = name;
      await client.query("DELETE FROM digitizing_uploads WHERE id = ANY($1::uuid[])", [ids]);
      return problem;
    };
    const totals = checkUploadTotals(uploads.map((upload) => upload.size));
    if (totals !== null) return refuseAll(totals);
    // Kept, so the page could send the missing part again.
    const missing = uploads.find((upload) => upload.head === null || upload.parts !== partCount(upload.size) || upload.received !== upload.size);
    if (missing) {
      fileName = missing.file_name;
      return "incomplete";
    }
    const checked = [];
    for (const upload of uploads) {
      const file = checkOrderFile(upload.file_name, new Uint8Array(upload.head ?? []), upload.size, purpose);
      if (typeof file === "string") return refuseAll(file, upload.file_name);
      checked.push({ upload, file });
    }
    const whole = async (uploadId: string) =>
      (await client.query<{ bytes: Buffer }>("SELECT string_agg(bytes, ''::bytea ORDER BY part) AS bytes FROM digitizing_upload_parts WHERE upload_id = $1", [uploadId])).rows[0]?.bytes ?? Buffer.alloc(0);
    let version: number | null = null;
    if (purpose === "design") {
      const designs = checked.filter(({ file }) => file.fileName.toLowerCase().endsWith(".dst"));
      if (designs.length === 0) return refuseAll("no-dst");
      for (const { upload } of designs) if (readDst(new Uint8Array(await whole(upload.id))) === null) return refuseAll("no-dst", upload.file_name);
      version = (order.version ?? 0) + 1;
    }
    for (const { upload, file } of checked) {
      await client.query(
        `INSERT INTO digitizing_files (id, order_id, version, file_name, kind, content_type, size, bytes)
         SELECT u.id, u.order_id, $2, $3, $4, $5, u.size, (SELECT string_agg(p.bytes, ''::bytea ORDER BY p.part) FROM digitizing_upload_parts p WHERE p.upload_id = u.id)
         FROM digitizing_uploads u WHERE u.id = $1`,
        [upload.id, version, file.fileName, file.kind, file.contentType],
      );
    }
    await client.query("DELETE FROM digitizing_uploads WHERE id = ANY($1::uuid[])", [ids]);
    if (version === null) {
      await touch(client, id);
    } else {
      await setStatus(client, id, "review");
      await record(client, id, user, "submitted", version, note);
    }
    added = true;
    return "ok";
  });
  if (!added || purpose !== "design" || isOfficeRole(user.role)) return { result, fileName };
  return { result: await emailOffice(id, "submitted", note) };
}

/** A message on the order. The other side is emailed. */
export async function addOrderNote(id: string, body: string): Promise<OrderResult> {
  const user = await requireDigitizing();
  const { result } = await change(user, id, "note", async (client) => {
    await record(client, id, user, "note", null, body);
    await client.query("UPDATE digitizing_orders SET updated_at = now() WHERE id = $1", [id]);
    return "ok";
  });
  if (result !== "ok") return result;
  return isOfficeRole(user.role) ? emailDigitizer(id, "note", body) : emailOffice(id, "note", body);
}

/** Sends the design back with what to change. Every earlier version stays. */
export async function requestChanges(id: string, body: string): Promise<OrderResult> {
  const user = await requireAdmin();
  const { result } = await change(user, id, "revise", async (client, order) => {
    if (order.digitizer_id === null) return "no-digitizer";
    await setStatus(client, id, "revision");
    await record(client, id, user, "revision", order.version, body);
    return "ok";
  });
  return result === "ok" ? emailDigitizer(id, "revision", body) : result;
}

/**
 * Approves the version the office was looking at, and puts its files on the quote (or the customer), which is
 * what marks the job's logo as digitized. Refused when a newer version came in meanwhile.
 */
export async function approveOrder(id: string, version: number): Promise<OrderResult> {
  const user = await requireAdmin();
  return (
    await change(user, id, "approve", async (client, order) => {
      if (order.version !== version) return "newer-version";
      const owner = ownerOf(order);
      if (owner !== null) {
        const files = await client.query<{ id: string; file_name: string }>("SELECT id::text, file_name FROM digitizing_files WHERE order_id = $1 AND version = $2 ORDER BY file_name", [id, version]);
        for (const file of files.rows) {
          await client.query(
            `INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes)
             SELECT gen_random_uuid(), $2, $3, $4, kind, content_type, size, bytes FROM digitizing_files WHERE id = $1`,
            [file.id, owner.type, owner.id, versionedName(file.file_name, version)],
          );
        }
      }
      await setStatus(client, id, "approved");
      await record(client, id, user, "approved", version);
      return "ok";
    })
  ).result;
}

const ownerOf = (order: OrderRow): { type: "quote" | "customer"; id: string } | null =>
  order.quote_id !== null ? { type: "quote", id: order.quote_id } : order.customer_id !== null ? { type: "customer", id: order.customer_id } : null;

export async function cancelOrder(id: string): Promise<OrderResult> {
  const user = await requireAdmin();
  const { result, order } = await change(user, id, "cancel", async (client) => {
    await setStatus(client, id, "cancelled");
    await record(client, id, user, "cancelled");
    return "ok";
  });
  // Someone may be working on it, unless it never went out.
  return result === "ok" && order !== null && order.status !== "new" ? emailDigitizer(id, "cancelled", null) : result;
}

export async function reopenOrder(id: string): Promise<OrderResult> {
  const user = await requireAdmin();
  return (
    await change(user, id, "reopen", async (client) => {
      await setStatus(client, id, "new");
      await record(client, id, user, "reopened");
      return "ok";
    })
  ).result;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export interface StoredFile {
  fileName: string;
  kind: FileKind;
  contentType: string;
  bytes: Buffer;
}

/** A file on an order this person may open. */
export async function getOrderFile(fileId: string): Promise<StoredFile | null> {
  const user = await requireDigitizing();
  const row = (await (await pool()).query<{ order_id: string; file_name: string; kind: FileKind; content_type: string; bytes: Buffer }>("SELECT order_id::text, file_name, kind, content_type, bytes FROM digitizing_files WHERE id = $1", [fileId])).rows[0];
  if (!row || (await openOrder(user, row.order_id)) === null) return null;
  return { fileName: row.file_name, kind: row.kind, contentType: row.content_type, bytes: row.bytes };
}

/** The design facts of the DSTs on an order, by file id. */
export async function orderDesigns(orderId: string): Promise<Map<string, NonNullable<ReturnType<typeof readDst>>>> {
  const user = await requireDigitizing();
  const designs = new Map<string, NonNullable<ReturnType<typeof readDst>>>();
  if ((await openOrder(user, orderId)) === null) return designs;
  const result = await (await pool()).query<{ id: string; bytes: Buffer }>("SELECT id::text, bytes FROM digitizing_files WHERE order_id = $1 AND version IS NOT NULL AND lower(file_name) LIKE '%.dst' ORDER BY version DESC LIMIT 20", [orderId]);
  for (const row of result.rows) {
    const design = readDst(row.bytes);
    if (design !== null) designs.set(row.id, design);
  }
  return designs;
}

// ---------------------------------------------------------------------------
// The design library
// ---------------------------------------------------------------------------

export interface LibraryDesign {
  id: string;
  fileName: string;
  addedAt: Date;
  customer: string;
  /** The page the file is kept on. */
  ownerType: "quote" | "customer" | "invoice" | "library";
  ownerId: string;
  isDst: boolean;
  /** Null for a file only its own software can read (EMB, PES…), or a damaged DST. */
  facts: { stitches: number; colors: number; widthMm: number; heightMm: number } | null;
}

interface LibraryRow {
  id: string;
  file_name: string;
  created_at: Date;
  customer: string | null;
  owner_type: "quote" | "customer" | "invoice" | "library";
  owner_id: string;
  known: boolean;
  stitches: number | null;
  colors: number | null;
  width_mm: number | null;
  height_mm: number | null;
}

const LIBRARY_SELECT = `
  SELECT a.id::text, a.file_name, a.created_at, a.owner_type, a.owner_id::text, f.attachment_id IS NOT NULL AS known, f.stitches, f.colors, f.width_mm, f.height_mm,
    nullif(concat_ws(' · ', nullif(coalesce(c.company, q.company_name), ''), nullif(coalesce(c.name, q.customer_name), '')), '') AS customer
  FROM attachments a
  LEFT JOIN quotes q ON a.owner_type = 'quote' AND q.id = a.owner_id
  LEFT JOIN invoices i ON a.owner_type = 'invoice' AND i.id = a.owner_id
  LEFT JOIN customers c ON c.id = CASE WHEN a.owner_type = 'customer' THEN a.owner_id ELSE i.customer_id END
  LEFT JOIN design_facts f ON f.attachment_id = a.id
  WHERE a.kind = 'embroidery'`;

export const LIBRARY_PAGE = 24;

/** Reads the DSTs in these rows that haven't been read before, and keeps what they say. */
async function withFacts(rows: LibraryRow[]): Promise<LibraryDesign[]> {
  const database = await pool();
  for (const row of rows) {
    if (row.known || !row.file_name.toLowerCase().endsWith(".dst")) continue;
    const file = (await database.query<{ bytes: Buffer }>("SELECT bytes FROM attachments WHERE id = $1", [row.id])).rows[0];
    if (!file) continue;
    const design = readDst(file.bytes);
    Object.assign(row, { stitches: design?.stitches ?? null, colors: design?.colors ?? null, width_mm: design?.widthMm ?? null, height_mm: design?.heightMm ?? null });
    await database.query(
      `INSERT INTO design_facts (attachment_id, stitches, colors, width_mm, height_mm)
       SELECT id, $2::int, $3::int, $4::float8, $5::float8 FROM attachments WHERE id = $1 ON CONFLICT (attachment_id) DO NOTHING`,
      [row.id, row.stitches, row.colors, row.width_mm, row.height_mm],
    );
  }
  return rows.map((row) => ({
    id: row.id,
    fileName: row.file_name,
    addedAt: row.created_at,
    customer: row.customer ?? (row.owner_type === "library" ? "No customer" : "No customer name"),
    ownerType: row.owner_type,
    ownerId: row.owner_id,
    isDst: row.file_name.toLowerCase().endsWith(".dst"),
    facts: row.stitches !== null && row.colors !== null && row.width_mm !== null && row.height_mm !== null ? { stitches: row.stitches, colors: row.colors, widthMm: row.width_mm, heightMm: row.height_mm } : null,
  }));
}

/**
 * One design in the library: the embroidery files with the same name kept on the same customer, quote,
 * invoice or library, such as an EMB and its DST. A DST that can be read gives the drawing and the facts.
 */
export interface LibraryItem {
  /** The design's first file: its DST when it has one. Any of its files' ids opens the same design. */
  id: string;
  name: string;
  customer: string;
  ownerType: "quote" | "customer" | "invoice" | "library";
  ownerId: string;
  addedAt: Date;
  files: Array<{ id: string; fileName: string; isDst: boolean; size: number; addedAt: string }>;
  /** The DST the drawing comes from, or null when no DST here can be read. */
  drawingId: string | null;
  facts: { stitches: number; colors: number; widthMm: number; heightMm: number } | null;
}

interface ItemRow {
  lead_id: string;
  lead_name: string;
  owner_type: LibraryItem["ownerType"];
  owner_id: string;
  added_at: Date;
  customer: string | null;
  files: LibraryItem["files"];
  drawing_id: string | null;
  stitches: number | null;
  colors: number | null;
  width_mm: number | null;
  height_mm: number | null;
}

const STEM_SQL = String.raw`lower(btrim(regexp_replace(a.file_name, '\.[^.]*$', '')))`;

/**
 * The designs, as one row each. `having` filters the groups ($1 is always the search words); `order` sorts them.
 * Files are grouped by owner and by name without extension, the way an EMB sits next to its DST.
 */
const ITEMS_SQL = (having: string, order: string, tail = "") => `
  WITH f AS (
    SELECT a.id, a.file_name, a.created_at, a.size, a.owner_type, a.owner_id, ${STEM_SQL} AS stem,
      lower(a.file_name) LIKE '%.dst' AS is_dst, d.stitches, d.colors, d.width_mm, d.height_mm,
      nullif(concat_ws(' · ', nullif(coalesce(c.company, q.company_name), ''), nullif(coalesce(c.name, q.customer_name), '')), '') AS customer,
      concat_ws(' ', a.file_name, c.name, c.company, c.email, q.customer_name, q.company_name, q.customer_email) AS haystack
    FROM attachments a
    LEFT JOIN quotes q ON a.owner_type = 'quote' AND q.id = a.owner_id
    LEFT JOIN invoices i ON a.owner_type = 'invoice' AND i.id = a.owner_id
    LEFT JOIN customers c ON c.id = CASE WHEN a.owner_type = 'customer' THEN a.owner_id ELSE i.customer_id END
    LEFT JOIN design_facts d ON d.attachment_id = a.id
    WHERE a.kind = 'embroidery'
  ), g AS (
    SELECT owner_type, owner_id, stem, max(created_at) AS added_at, max(customer) AS customer,
      (array_agg(id ORDER BY is_dst DESC, (stitches IS NOT NULL) DESC, created_at DESC, id))[1] AS lead_id,
      (array_agg(id ORDER BY created_at DESC, id) FILTER (WHERE is_dst AND stitches IS NOT NULL))[1] AS drawing_id,
      json_agg(json_build_object('id', id::text, 'fileName', file_name, 'isDst', is_dst, 'size', size, 'addedAt', created_at) ORDER BY is_dst DESC, created_at, file_name) AS files,
      bool_or(haystack ILIKE $1) AS hit
    FROM f GROUP BY owner_type, owner_id, stem
  )
  SELECT g.lead_id::text, l.file_name AS lead_name, g.owner_type, g.owner_id::text, g.added_at, g.customer, g.files, g.drawing_id::text,
    d.stitches, d.colors, d.width_mm, d.height_mm
  FROM g JOIN f l ON l.id = g.lead_id LEFT JOIN f d ON d.id = g.drawing_id
  WHERE ${having}
  ORDER BY ${order}, g.lead_id ${tail}`;

const SORT_SQL: Record<LibrarySort, string> = {
  newest: "g.added_at DESC",
  "most-stitches": "d.stitches DESC NULLS LAST",
  "fewest-stitches": "d.stitches ASC NULLS LAST",
  largest: "d.width_mm DESC NULLS LAST",
  smallest: "d.width_mm ASC NULLS LAST",
  "a-z": "lower(btrim(l.file_name)) ASC",
  "z-a": "lower(btrim(l.file_name)) DESC",
};

const toItem = (row: ItemRow): LibraryItem => ({
  id: row.lead_id,
  name: designName(row.lead_name),
  customer: row.customer ?? (row.owner_type === "library" ? "No customer" : "No customer name"),
  ownerType: row.owner_type,
  ownerId: row.owner_id,
  addedAt: row.added_at,
  files: row.files,
  drawingId: row.drawing_id,
  facts: row.stitches !== null && row.colors !== null && row.width_mm !== null && row.height_mm !== null ? { stitches: row.stitches, colors: row.colors, widthMm: row.width_mm, heightMm: row.height_mm } : null,
});

/** Reads the DSTs nobody has read yet, so stitch counts and sizes can be sorted and filtered on. A few hundred at a time. */
async function readNewDsts(): Promise<void> {
  const database = await pool();
  const unread = await database.query<{ id: string; bytes: Buffer }>(
    `SELECT a.id::text, a.bytes FROM attachments a LEFT JOIN design_facts f ON f.attachment_id = a.id
      WHERE a.kind = 'embroidery' AND lower(a.file_name) LIKE '%.dst' AND f.attachment_id IS NULL ORDER BY a.created_at DESC LIMIT 300`,
  );
  for (const row of unread.rows) {
    const design = readDst(row.bytes);
    await database.query(
      `INSERT INTO design_facts (attachment_id, stitches, colors, width_mm, height_mm) VALUES ($1, $2::int, $3::int, $4::float8, $5::float8) ON CONFLICT (attachment_id) DO NOTHING`,
      [row.id, design?.stitches ?? null, design?.colors ?? null, design?.widthMm ?? null, design?.heightMm ?? null],
    );
  }
}

/** The library's designs by file name or customer, sorted and filtered as asked, a page at a time. */
export async function searchLibrary(words: string, view: LibraryView, page: number): Promise<{ designs: LibraryItem[]; more: boolean }> {
  await requireAdmin();
  await readNewDsts();
  const params: unknown[] = [likeWords(words)];
  const having = ["g.hit"];
  const bound = (column: string, [from, below]: [number | null, number | null], fromOp: string, belowOp: string) => {
    if (from !== null) having.push(`${column} ${fromOp} $${params.push(from)}`);
    if (below !== null) having.push(`${column} ${belowOp} $${params.push(below)}`);
  };
  bound("d.stitches", STITCH_BOUNDS[view.stitches], ">=", "<");
  bound("d.width_mm", SIZE_BOUNDS[view.size], ">", "<=");
  const limit = params.push(LIBRARY_PAGE + 1);
  const offset = params.push(page * LIBRARY_PAGE);
  const result = await (await pool()).query<ItemRow>(ITEMS_SQL(having.join(" AND "), SORT_SQL[view.sort], `LIMIT $${limit} OFFSET $${offset}`), params);
  return { designs: result.rows.slice(0, LIBRARY_PAGE).map(toItem), more: result.rows.length > LIBRARY_PAGE };
}

/** The design one of its files belongs to, or null when that file isn't an embroidery file here. */
export async function getLibraryItem(attachmentId: string): Promise<LibraryItem | null> {
  await requireAdmin();
  await readNewDsts();
  const database = await pool();
  const key = (
    await database.query<{ owner_type: string; owner_id: string; stem: string }>(
      `SELECT a.owner_type, a.owner_id::text, ${STEM_SQL} AS stem FROM attachments a WHERE a.id = $1 AND a.kind = 'embroidery'`,
      [attachmentId],
    )
  ).rows[0];
  if (!key) return null;
  const result = await database.query<ItemRow>(ITEMS_SQL("g.owner_type = $2 AND g.owner_id = $3::uuid AND g.stem = $4", "g.added_at"), ["%", key.owner_type, key.owner_id, key.stem]);
  return result.rows[0] ? toItem(result.rows[0]) : null;
}

/** Renames every file of a design, keeping each one's extension. Returns false when there is no such design. */
export async function renameDesign(attachmentId: string, name: string): Promise<boolean> {
  const item = await getLibraryItem(attachmentId);
  const clean = designName(safeFileName(name));
  if (item === null || clean === "" || clean === "file") return false;
  const database = await pool();
  for (const file of item.files) await database.query("UPDATE attachments SET file_name = $2 WHERE id = $1", [file.id, `${clean}${extensionOf(file.fileName)}`]);
  return true;
}

/**
 * Moves a design to another customer, or to the library alone (customerId null). Only a design kept on a
 * customer or in the library moves: one on a quote or an invoice belongs to that job.
 */
export async function moveDesign(attachmentId: string, customerId: string | null): Promise<"ok" | "not-found" | "on-a-job"> {
  const item = await getLibraryItem(attachmentId);
  if (item === null) return "not-found";
  if (item.ownerType !== "customer" && item.ownerType !== "library") return "on-a-job";
  const database = await pool();
  if (customerId !== null && (await database.query("SELECT 1 FROM customers WHERE id = $1", [customerId])).rowCount === 0) return "not-found";
  await database.query("UPDATE attachments SET owner_type = $2, owner_id = $3 WHERE id = ANY($1::uuid[])", [
    item.files.map((file) => file.id),
    customerId === null ? "library" : "customer",
    customerId ?? LIBRARY_OWNER_ID,
  ]);
  return "ok";
}

/** Removes one file of a design. Returns the design's next file to show, or null when none is left. */
export async function removeDesignFile(attachmentId: string): Promise<{ removed: boolean; next: string | null }> {
  const item = await getLibraryItem(attachmentId);
  if (item === null) return { removed: false, next: null };
  await (await pool()).query("DELETE FROM attachments WHERE id = $1", [attachmentId]);
  return { removed: true, next: item.files.find((file) => file.id !== attachmentId)?.id ?? null };
}

/** DSTs already here for the same customer: same email, or the same company name. */
export async function findExisting(order: OfficeOrder): Promise<LibraryDesign[]> {
  await requireAdmin();
  const database = await pool();
  const who = (
    await database.query<{ email: string | null; company: string | null }>(
      `SELECT lower(coalesce(q.customer_email, c.email)) AS email, lower(btrim(coalesce(q.company_name, c.company))) AS company
         FROM digitizing_orders d LEFT JOIN quotes q ON q.id = d.quote_id LEFT JOIN customers c ON c.id = d.customer_id WHERE d.id = $1`,
      [order.id],
    )
  ).rows[0];
  if (!who || (!who.email && !who.company)) return [];
  const result = await database.query<LibraryRow>(
    `${LIBRARY_SELECT} AND lower(a.file_name) LIKE '%.dst' AND (
        ($1::text <> '' AND (lower(c.email) = $1 OR lower(q.customer_email) = $1))
        OR ($2::text <> '' AND (lower(btrim(c.company)) = $2 OR lower(btrim(q.company_name)) = $2)))
      ORDER BY a.created_at DESC LIMIT 12`,
    [who.email ?? "", who.company ?? ""],
  );
  return (await withFacts(result.rows)).filter((design) => design.facts !== null);
}

/** A DST in the library, to draw it. */
export async function getLibraryDst(attachmentId: string): Promise<{ bytes: Buffer } | null> {
  await requireAdmin();
  const result = await (await pool()).query<{ bytes: Buffer }>("SELECT bytes FROM attachments WHERE id = $1 AND kind = 'embroidery' AND lower(file_name) LIKE '%.dst'", [attachmentId]);
  return result.rows[0] ?? null;
}

/** Uses a design that is already here instead of sending the logo out. The order closes with it. */
export async function reuseDesign(id: string, attachmentId: string): Promise<OrderResult> {
  const user = await requireAdmin();
  return (
    await change(user, id, "reuse", async (client, order) => {
      const owner = ownerOf(order);
      const file = (await client.query<{ file_name: string; bytes: Buffer; owner_id: string }>("SELECT file_name, bytes, owner_id::text FROM attachments WHERE id = $1 AND kind = 'embroidery' AND lower(file_name) LIKE '%.dst'", [attachmentId])).rows[0];
      if (!file || owner === null) return "not-found";
      if (readDst(file.bytes) === null) return "no-dst";
      if (file.owner_id !== owner.id) {
        await client.query(
          `INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes)
           SELECT gen_random_uuid(), $2, $3, file_name, kind, content_type, size, bytes FROM attachments WHERE id = $1`,
          [attachmentId, owner.type, owner.id],
        );
      }
      await setStatus(client, id, "approved");
      await record(client, id, user, "reused", null, file.file_name);
      return "ok";
    })
  ).result;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

/** Tells the digitizer. The change is already saved, so a failed email never undoes it: the page says so instead. */
async function emailDigitizer(id: string, about: "sent" | "revision" | "note" | "cancelled", note: string | null): Promise<OrderResult> {
  const row = await readOrder(id);
  if (row === null || row.digitizer_id === null) return "ok-not-emailed";
  const person = (await (await pool()).query<{ name: string; email: string | null }>("SELECT name, email FROM staff WHERE id = $1 AND active AND role = 'digitizer'", [row.digitizer_id])).rows[0];
  if (!person?.email) return "ok-not-emailed";
  const sent = await sendDigitizerEmail({ to: person.email, name: person.name, order: forDigitizer(row), about, note }).catch(() => false);
  return sent ? "ok" : "ok-not-emailed";
}

async function emailOffice(id: string, about: "submitted" | "note", note: string | null): Promise<OrderResult> {
  const row = await readOrder(id);
  if (row === null) return "ok-not-emailed";
  const sent = await sendOfficeDigitizingEmail({ order: forOffice(row), about, note }).catch(() => false);
  return sent ? "ok" : "ok-not-emailed";
}

